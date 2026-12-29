import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  COURSE_END, CUSHION_CARRY, FINISH_DISTANCE, MAILBAGS, MAILBAG_PIVOT, MAILBAG_ROPE, RAMP_END, RAMP_HEIGHT, SECTIONS, SOLIDS, START_LINE, WIND_ZONES,
  findFloor, findPlate, getBridgeProgress, getGust,
} from '../shared/course.ts';
import type { CourseState, Solid, SolidLook } from '../shared/course.ts';
import type { Vec3 } from '../shared/math.ts';
import type { Effects } from './effects.ts';
import { createLacquer, setAmbience } from './materials.ts';
import { PALETTE } from './palette.ts';
import { ball, createIsland, join, paint, pill, place, ring, tube } from './shapes.ts';
import { MORNING, Sky } from './sky.ts';
import { createArrows, createBanner, createBulges, createChecks, createStripes, createTiles } from './textures.ts';

const SUITCASE_COLORS = ['#ff6b4a', '#2d5bff', '#ffc22e', '#3ecf9b', '#8a4fe0', '#e8365d'];
/** Half the width of the area around the own pilot that has shadows, in meters. */
const SHADOW_RANGE = 25;
const SHADOW_PIXELS = 2048;
const MOST_CONTACTS = 16;

/** The islands that carry the course: distance, width, depth and height of the top. */
const COURSE_ISLANDS: readonly (readonly [number, number, number, number])[] = [
  [0.5, 9, 10, 0], [20.5, 8, 14.5, 0], [52.7, 7.4, 3.6, 0], [80, 7.6, 5.4, 0], [115, 7.4, 3.2, 0], [145, 9, 8.4, RAMP_HEIGHT],
];

/** Seats of the audience: distance, side and height. A cloud carries each of them. */
const RAFTS: readonly (readonly [number, number, number])[] = [
  [14, 1, 0], [22, -1, 0.6], [42, 1, 0.4], [42, -1, 0.4], [66, -1, 0.8], [66, 1, 0.8], [89, 1, 0.6], [89, -1, 0.6], [128, -1, 4], [128, 1, 4], [146, 1, 6.6], [146, -1, 6.6],
];

interface LittleIsland {
  x: number;
  y: number;
  z: number;
  size: number;
}

/** Little islands with trees and windmills beside the course. */
const LITTLE_ISLANDS: readonly LittleIsland[] = ((): LittleIsland[] => {
  const random = createSequence(5);
  return Array.from({ length: 11 }, (_, index) => ({
    x: (index % 2 ? 1 : -1) * (19 + random() * 20), y: -7 + random() * 13, z: -14 - index * 14 - random() * 6, size: 3.4 + random() * 2.6,
  }));
})();

/** Texture coordinates in meters, so that patterns have the same size on every block. */
function mapInMeters(geometry: THREE.BufferGeometry, tileSize: number): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = new Float32Array(position.count * 2);
  for (let vertex = 0; vertex < position.count; vertex++) {
    const [x, y, z] = [position.getX(vertex), position.getY(vertex), position.getZ(vertex)];
    const [nx, ny, nz] = [Math.abs(normal.getX(vertex)), Math.abs(normal.getY(vertex)), Math.abs(normal.getZ(vertex))];
    const [u, v] = ny >= nx && ny >= nz ? [x, -z] : nx >= nz ? [z, y] : [x, y];
    uv.set([u / tileSize, v / tileSize], vertex * 2);
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

function createShell(solid: Solid, tileSize: number): THREE.BufferGeometry {
  const { shape } = solid;
  if (shape.kind === 'cylinder') {
    const edge = Math.min(0.16, shape.halfHeight * 0.8, shape.radius * 0.4);
    const profile = [new THREE.Vector2(0, -shape.halfHeight)];
    for (const [centerY, from] of [[-shape.halfHeight + edge, -Math.PI / 2], [shape.halfHeight - edge, 0]] as const) {
      for (let step = 0; step <= 5; step++) {
        const angle = from + (step / 5) * (Math.PI / 2);
        profile.push(new THREE.Vector2(shape.radius - edge + Math.cos(angle) * edge, centerY + Math.sin(angle) * edge));
      }
    }
    profile.push(new THREE.Vector2(0, shape.halfHeight));
    return new THREE.LatheGeometry(profile, 36);
  }
  const { x, y, z } = shape.half;
  return mapInMeters(new RoundedBoxGeometry(x * 2, y * 2, z * 2, 4, Math.min(0.28, x * 0.8, y * 0.8, z * 0.8)), tileSize);
}

export class World {
  readonly scene = new THREE.Scene();
  private readonly sun = new THREE.DirectionalLight(MORNING.sunColor, MORNING.sunStrength);
  private readonly sky: Sky;
  private readonly movers: { solid: Solid; object: THREE.Object3D }[] = [];
  private readonly materials: Record<SolidLook, THREE.Material>;
  private readonly painted = createLacquer({}, true);
  private readonly beltTextures: { texture: THREE.Texture; speed: number }[] = [];
  private readonly spinners: { object: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[] = [];
  private readonly fans: { object: THREE.Object3D; zone: number; angle: number }[] = [];
  private readonly floaters: { object: THREE.Object3D; height: number; phase: number; drift: number }[] = [];
  private readonly windsocks: THREE.Object3D[] = [];
  private readonly plates: THREE.Mesh[] = [];
  private barrier: THREE.Object3D | null = null;
  private barrierDrop = 0;
  private readonly springs: THREE.Object3D[] = [];
  private readonly contacts = createContacts();
  private gulls!: THREE.InstancedMesh;
  private readonly gullPlaces: { x: number; y: number; z: number; turn: number; size: number; phase: number }[] = [];

  constructor(renderer: THREE.WebGLRenderer) {
    // The sky comes first, because it changes how all materials fade into the distance.
    this.sky = new Sky(renderer, MORNING, [
      ...COURSE_ISLANDS.map(([distance, , , top]) => ({ x: 0, y: top - 9, z: -distance })),
      ...LITTLE_ISLANDS.map(({ x, y, z, size }) => ({ x, y: y - size * 1.4, z })),
    ], RAFTS.map(([distance, side, height]) => ({ x: side * 10.8, y: height, z: -distance })));
    this.scene.add(this.sky.group, this.contacts);
    this.materials = this.createMaterials();
    this.createLight(renderer);
    this.createSolids();
    this.createIslands();
    this.createSigns();
    this.createDecoration();
    this.createAudience();
  }

  private createMaterials(): Record<SolidLook, THREE.Material> {
    const bulges = createBulges();
    const createMat = (base: string, second: string, line: string): THREE.Material =>
      createLacquer({ map: createTiles(base, second, line), normalMap: bulges, clearcoatNormalMap: bulges, roughness: 0.52, clearcoat: 0.85, clearcoatRoughness: 0.2 });
    return {
      runway: createMat('#ff9470', '#ffae8f', '#fff0e2'),
      deck: createMat('#ffbe42', '#ffcf6d', '#fff6dc'),
      checkpoint: createMat('#1fb883', '#3fcd99', '#dcfff2'),
      finish: createMat('#ffb91f', '#ffcd52', '#fffaf0'),
      rail: createLacquer({ map: createStripes(PALETTE.coral, PALETTE.cream) }),
      barrier: createLacquer({ map: createStripes(PALETTE.ink, PALETTE.sun) }),
      propeller: createLacquer({ color: PALETTE.coral }),
      hub: createLacquer({ color: PALETTE.petrol }),
      belt: createLacquer(),
      suitcase: createLacquer(),
      hatch: createLacquer({ map: createStripes(PALETTE.petrol, '#1b7f95') }),
      cushion: createLacquer(),
      plate: createLacquer({ color: PALETTE.coral, emissive: PALETTE.coral, emissiveIntensity: 0.1 }),
      bridge: createLacquer({ map: createStripes('#d9995c', '#c98650'), clearcoat: 0.6, clearcoatRoughness: 0.25 }),
      beam: createMat('#35b6d6', '#5accec', '#f2fdff'),
      windbreak: createLacquer({ map: createStripes(PALETTE.cobalt, PALETTE.cream) }),
      ramp: createMat('#ff7b4f', '#ff936c', '#ffe9d4'),
      tyre: createLacquer({ color: PALETTE.rubber, roughness: 0.6, clearcoat: 0.35 }),
      spring: createLacquer({ color: PALETTE.sun }),
      mailbag: createLacquer({ color: PALETTE.cobalt }),
      post: createLacquer({ map: createStripes(PALETTE.coral, PALETTE.cream) }),
    };
  }

  private createLight(renderer: THREE.WebGLRenderer): void {
    this.scene.fog = new THREE.Fog(MORNING.low, 70, 420);
    this.scene.environment = this.sky.createReflections(renderer);
    this.scene.environmentIntensity = 0.8;
    setAmbience(MORNING);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_PIXELS, SHADOW_PIXELS);
    Object.assign(this.sun.shadow.camera, { left: -SHADOW_RANGE, right: SHADOW_RANGE, top: SHADOW_RANGE, bottom: -SHADOW_RANGE, near: 1, far: 110 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 2.6;
    this.sun.shadow.intensity = 0.86;
    this.scene.add(this.sun, this.sun.target);
  }

  /** Moves the light along with the pilot, but only by whole pixels of the shadow, or its borders would flicker. */
  private updateSun(focus: Vec3): void {
    const direction = this.sky.sunDirection;
    const right = new THREE.Vector3(0, 1, 0).cross(direction).normalize();
    const up = new THREE.Vector3().crossVectors(direction, right);
    const pixel = (SHADOW_RANGE * 2) / SHADOW_PIXELS;
    const center = new THREE.Vector3(focus.x, focus.y, focus.z - 8);
    const target = new THREE.Vector3()
      .addScaledVector(right, Math.round(center.dot(right) / pixel) * pixel)
      .addScaledVector(up, Math.round(center.dot(up) / pixel) * pixel)
      .addScaledVector(direction, center.dot(direction));
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(direction, 55);
  }

  /** A soft dark spot below every pilot shows where she is going to land. */
  private updateContacts(positions: readonly Vec3[], courseTime: number, state: CourseState): void {
    const matrix = new THREE.Matrix4();
    let count = 0;
    for (const position of positions.slice(0, MOST_CONTACTS)) {
      const floor = findFloor({ ...position, y: position.y + 0.05 }, courseTime, state);
      if (!floor) continue;
      const height = Math.max(0, position.y - floor.point.y);
      const size = 1.05 + Math.min(height, 6) * 0.12;
      const rotation = new THREE.Quaternion(...floor.rotation);
      const lift = new THREE.Vector3(0, 0.03, 0).applyQuaternion(rotation);
      this.contacts.setMatrixAt(count, matrix.compose(lift.add(new THREE.Vector3(floor.point.x, floor.point.y, floor.point.z)), rotation, new THREE.Vector3(size, 1, size)));
      count++;
    }
    this.contacts.count = count;
    this.contacts.instanceMatrix.needsUpdate = true;
  }

  private createSolids(): void {
    const still = new Map<SolidLook, THREE.BufferGeometry[]>();
    for (const solid of SOLIDS) {
      if (solid.look === 'plate' || solid.look === 'belt' || solid.look === 'barrier' || solid.look === 'spring' || solid.moves) {
        this.createMover(solid);
        continue;
      }
      const pose = solid.getPose(0, { cushionTouches: [], bridge: { progress: 0, rate: 0, since: 0 } })!;
      const geometry = createShell(solid, solid.look === 'rail' || solid.look === 'post' ? 1.1 : 4);
      const plain = geometry.index ? geometry.toNonIndexed() : geometry;
      plain.applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z), new THREE.Quaternion(...pose.rotation), new THREE.Vector3(1, 1, 1),
      ));
      still.set(solid.look, [...(still.get(solid.look) ?? []), plain]);
    }
    for (const [look, geometries] of still) this.addMesh(mergeGeometries(geometries)!, this.materials[look]);
  }

  private addMesh(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = this.scene): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private createMover(solid: Solid): void {
    const group = new THREE.Group();
    const { shape } = solid;
    let material = this.materials[solid.look];
    if (solid.look === 'belt') {
      const texture = createArrows('#3c5a66', '#ffc22e');
      texture.repeat.x = Math.sign(solid.beltSpeed);
      material = createLacquer({ map: texture, roughness: 0.6, clearcoat: 0.4, clearcoatRoughness: 0.3 });
      this.beltTextures.push({ texture, speed: solid.beltSpeed });
    }
    if (solid.look === 'suitcase' && shape.kind === 'box') {
      this.addMesh(createSuitcase(shape.half, solid.variant), this.painted, group);
    } else if (solid.look === 'tyre' && shape.kind === 'cylinder') {
      this.addMesh(createTyre(shape.radius, shape.halfHeight), this.painted, group);
    } else if (solid.look === 'propeller' && shape.kind === 'box') {
      this.addMesh(createPropeller(shape.half.x), this.painted, group);
    } else if (solid.look === 'mailbag' && shape.kind === 'cylinder') {
      this.addMesh(createMailbag(shape.radius, shape.halfHeight), this.painted, group);
    } else if (solid.look === 'spring' && shape.kind === 'cylinder') {
      this.springs.push(this.addMesh(createSpring(shape.radius, shape.halfHeight), this.painted, group));
    } else if (solid.look === 'cushion' && shape.kind === 'cylinder') {
      this.addMesh(createCushion(shape.radius, shape.halfHeight, solid.variant), this.painted, group);
    } else {
      const mesh = this.addMesh(createShell(solid, solid.look === 'belt' ? 2.1 : 1.6), solid.look === 'plate' ? material.clone() : material, group);
      if (solid.look === 'plate') this.plates.push(mesh);
      if (solid.look === 'barrier') this.barrier = group;
    }
    this.scene.add(group);
    this.movers.push({ solid, object: group });
  }

  /** Grass and rock under the platforms, so that they are islands and not boards in the air. */
  private createIslands(): void {
    const parts: THREE.BufferGeometry[] = [];
    const addIsland = (distance: number, width: number, depth: number, top: number): void => {
      parts.push(createIsland(width, depth, 13, distance, { at: [0, top - 1.15, -distance] }));
      for (let tuft = 0; tuft < 12; tuft++) {
        const angle = (tuft / 12) * Math.PI * 2 + distance;
        // Only beside the course, not on it.
        if (Math.abs(Math.cos(angle)) * width < 6.4) continue;
        parts.push(ball(0.9 + (tuft % 3) * 0.35, tuft % 2 ? '#6fc24f' : '#4fa844', {
          at: [Math.cos(angle) * width * 0.97, top - 1.1, -distance + Math.sin(angle) * depth * 0.97], scale: [1.2, 0.7, 1.2], finish: 'grass',
        }, 14));
      }
    };
    for (const island of COURSE_ISLANDS) addIsland(...island);
    // Scaffolding under everything between the islands
    for (const [from, to, spread] of [[36, 49.5, 4.2], [95.5, 113, 3.2]] as const) {
      for (let distance = from; distance <= to; distance += 4.3) {
        for (const x of [-spread, spread]) parts.push(pill(0.2, 12, '#e6d3ae', { at: [x, -7, -distance] }));
        parts.push(pill(0.13, spread * 2, '#d9b98a', { at: [0, -3, -distance], turn: [0, 0, Math.PI / 2] }));
      }
    }
    for (let distance = 121; distance < 138; distance += 5) {
      for (const x of [-4.2, 4.2]) parts.push(pill(0.22, 12, '#e6d3ae', { at: [x, (distance - 118) * 0.3 - 8, -distance] }));
    }
    this.addMesh(join(parts), this.painted);
  }

  private createSigns(): void {
    const addArch = (text: string, distance: number, width: number, bottom: number, background: string, height = 6.8): void => {
      const posts: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1]) {
        for (let part = 0; part < 9; part++) {
          posts.push(ball(0.46, part % 2 ? PALETTE.cream : PALETTE.coral, { at: [side * (width / 2 + 0.4), bottom + 0.4 + part * (height / 9), -distance] }));
        }
        posts.push(ball(0.34, PALETTE.sun, { at: [side * (width / 2 + 0.4), bottom + height + 0.55, -distance] }));
      }
      this.addMesh(join(posts), this.painted);
      const side = createLacquer({ color: background });
      const front = createLacquer({ map: createBanner(text, background, PALETTE.cream) });
      const banner = new THREE.Mesh(
        new RoundedBoxGeometry(width, 1.5, 0.35, 3, 0.15),
        [0, 1, 2, 3].map(() => side).concat([front, front]),
      );
      banner.position.set(0, bottom + height - 0.1, -distance);
      banner.castShadow = true;
      this.scene.add(banner);
    };
    const [propellers, belts, cushions, bridge, , wind, ramp] = SECTIONS;
    addArch('START', START_LINE, 10.4, 0, PALETTE.coral, 6.6);
    addArch(propellers!.name, 8.6, 9.6, 0, PALETTE.petrol, 8.4);
    addArch(belts!.name, 33, 9.6, 0, PALETTE.petrol);
    addArch(cushions!.name, 54.4, 9.6, 0, PALETTE.petrol);
    addArch(bridge!.name, 76.6, 9.6, 0, PALETTE.petrol);
    addArch(wind!.name, 95, 9.6, 0, PALETTE.petrol);
    addArch(ramp!.name, 116.8, 9.6, 0, PALETTE.petrol);
    addArch('ZIEL', FINISH_DISTANCE, 10.4, RAMP_HEIGHT, PALETTE.coral, 6);

    const line = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 1.6), createLacquer({ map: createChecks(PALETTE.cream, PALETTE.ink) }));
    (line.material.map as THREE.Texture).repeat.set(7, 1);
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, RAMP_HEIGHT + 0.015, -FINISH_DISTANCE);
    line.receiveShadow = true;
    this.scene.add(line);
    const startLine = line.clone();
    startLine.position.set(0, 0.015, -START_LINE);
    this.scene.add(startLine);
  }

  private createDecoration(): void {
    const random = createSequence(6);
    const still: THREE.BufferGeometry[] = [];

    // Fans of the Windgasse
    WIND_ZONES.forEach((zone, zoneIndex) => {
      for (const share of [0.25, 0.75]) {
        const distance = zone.from + (zone.to - zone.from) * share;
        const x = -zone.direction * 7.4;
        still.push(pill(0.35, 9, PALETTE.steel, { at: [x - zone.direction * 0.6, -4, -distance] }));
        still.push(ring(2.1, 0.32, PALETTE.cobalt, { at: [x, 1.7, -distance], turn: [0, Math.PI / 2, 0] }));
        still.push(ball(0.55, PALETTE.petrol, { at: [x - zone.direction * 0.5, 1.7, -distance] }));
        const blades = this.addMesh(join([
          ball(0.42, PALETTE.sun),
          ...[0, 1, 2, 3].map((blade) => pill(0.34, 0.95, blade % 2 ? PALETTE.cream : PALETTE.coral, {
            at: [0, Math.cos((blade * Math.PI) / 2) * 1.05, Math.sin((blade * Math.PI) / 2) * 1.05], turn: [(blade * Math.PI) / 2, 0, 0], scale: [0.35, 1, 1],
          })),
        ]), this.painted);
        blades.position.set(x, 1.7, -distance);
        this.fans.push({ object: blades, zone: zoneIndex, angle: 0 });
      }
    });

    // Gantry that drops the tyres onto the slope
    for (const side of [-1, 1]) still.push(pill(0.3, 8.6, PALETTE.petrol, { at: [side * 5.6, RAMP_HEIGHT + 3.2, -(RAMP_END - 1.5)] }));
    still.push(paint(place(new RoundedBoxGeometry(11.8, 1.3, 2.4, 3, 0.4), { at: [0, RAMP_HEIGHT + 7.2, -(RAMP_END - 1.5)] }), PALETTE.petrol));
    for (const lane of [-3.75, -1.25, 1.25, 3.75]) still.push(tube(0.9, 1, 1, PALETTE.sun, { at: [lane, RAMP_HEIGHT + 6.3, -(RAMP_END - 1.5)] }));

    // Frames that hold the mailbags over the bridge
    for (const mailbag of MAILBAGS) {
      for (const side of [-1, 1]) still.push(pill(0.24, MAILBAG_PIVOT + 6, PALETTE.coral, { at: [side * 6.6, MAILBAG_PIVOT / 2 - 3, -mailbag.distance], turn: [0, 0, side * 0.06] }));
      still.push(pill(0.24, 12.6, PALETTE.cream, { at: [0, MAILBAG_PIVOT + 0.15, -mailbag.distance], turn: [0, 0, Math.PI / 2] }), ball(0.4, PALETTE.sun, { at: [0, MAILBAG_PIVOT + 0.1, -mailbag.distance] }));
    }

    // Windsocks
    for (const [x, distance, bottom] of [[-6.8, 3, -1], [6.8, 7, -1], [-6.4, 31, -1], [6.2, 53, -1], [-6.4, 78, -1], [6.8, 147, 5]] as const) {
      still.push(pill(0.09, 5.4, PALETTE.cream, { at: [x, bottom + 2.8, -distance] }));
      const sock = this.addMesh(join([0, 1, 2, 3].map((part) => tube(0.42 - (part + 1) * 0.065, 0.42 - part * 0.065, 0.55, part % 2 ? PALETTE.cream : PALETTE.coral, {
        at: [0.35 + part * 0.54, 0, 0], turn: [0, 0, -Math.PI / 2],
      }))), this.painted);
      sock.position.set(x, bottom + 5.3, -distance);
      this.windsocks.push(sock);
    }

    // Tower and hangar
    still.push(tube(2, 2.7, 13, PALETTE.cream, { at: [17, 2, -4] }, 24));
    for (const height of [-1, 3, 7]) still.push(tube(2.52 - height * 0.05, 2.62 - height * 0.05, 1.2, PALETTE.coral, { at: [17, height, -4] }, 24));
    still.push(tube(3.5, 2.7, 2.4, '#8fe0ee', { at: [17, 9.6, -4], finish: 'glass' }, 10), tube(1, 3.9, 1.3, PALETTE.coral, { at: [17, 11.5, -4] }, 10), ball(0.5, PALETTE.sun, { at: [17, 12.4, -4] }));
    still.push(createIsland(6, 6, 11, 4, { at: [17, -3.3, -4] }));
    still.push(paint(place(new THREE.CylinderGeometry(6.4, 6.4, 7, 30, 1, false, -Math.PI / 2, Math.PI), { at: [0, -0.2, 11.4], turn: [-Math.PI / 2, 0, 0], scale: [1.25, 1, 1] }), PALETTE.petrol));
    // Its back wall is the picture behind everybody before the start: rays of the morning and the winged propeller.
    for (let ray = 0; ray < 14; ray++) {
      still.push(paint(place(new THREE.CircleGeometry(5.7, 6, (ray / 14) * Math.PI, Math.PI / 14), { at: [0, -0.2, 7.86], turn: [0, Math.PI, 0], scale: [1.25, 1, 1] }), ray % 2 ? '#1f8aa3' : '#2fa3ba', 'cloth'));
    }
    still.push(place(ring(6.05, 0.42, PALETTE.coral, {}, Math.PI), { at: [0, -0.2, 7.9], scale: [1.25, 1, 1] }));
    still.push(ball(0.95, PALETTE.sun, { at: [0, 3.95, 7.8], scale: [1, 1, 0.3] }, 26), ball(0.42, PALETTE.coral, { at: [0, 3.95, 7.5], scale: [1, 1, 0.5] }));
    for (const side of [-1, 1]) {
      for (const [feather, length] of [2.5, 1.9, 1.25].entries()) {
        still.push(pill(0.24, length, PALETTE.cream, { at: [side * (0.85 + length / 2), 4.32 - feather * 0.46, 7.8], turn: [0, 0, side * (Math.PI / 2 + 0.16 - feather * 0.1)], scale: [1, 1, 0.5] }));
      }
    }
    still.push(createIsland(10.5, 7, 14, 9, { at: [0, -1.6, 12.5] }));

    // Little islands with windmills along the way
    LITTLE_ISLANDS.forEach(({ x, y, z, size }, index) => {
      still.push(createIsland(size, size, size * 2.1, index * 1.3, { at: [x, y + 0.5, z] }));
      for (let tree = 0; tree < 3; tree++) {
        const angle = random() * Math.PI * 2;
        const [treeX, treeZ] = [x + Math.cos(angle) * size * 0.62, z + Math.sin(angle) * size * 0.62];
        still.push(pill(0.14, 0.9, PALETTE.wood, { at: [treeX, y + 1.1, treeZ] }), ball(0.85, tree % 2 ? '#3ea865' : '#ffa24d', { at: [treeX, y + 2.2, treeZ], scale: [1, 1.2, 1], finish: 'leather' }));
      }
      if (index % 2 === 0) {
        still.push(tube(0.55, 0.95, 4.6, PALETTE.cream, { at: [x, y + 2.9, z] }), ball(0.72, PALETTE.coral, { at: [x, y + 5.3, z] }));
        const sails = this.addMesh(join([ball(0.28, PALETTE.sun), ...[0, 1, 2, 3].map((sail) => {
          const angle = (sail * Math.PI) / 2;
          return paint(place(new RoundedBoxGeometry(0.75, 2.5, 0.1, 2, 0.05), { at: [Math.sin(angle) * 1.5, Math.cos(angle) * 1.5, 0], turn: [0, 0, -angle] }), sail % 2 ? PALETTE.sun : PALETTE.cream);
        })]), this.painted);
        sails.position.set(x, y + 5.2, z + 0.95);
        this.spinners.push({ object: sails, axis: 'z', speed: 0.7 + random() });
      }
    });
    this.addMesh(join(still), this.painted);

    // Balloons, one of them waits behind the finish
    const balloonPlaces: [number, number, number, number][] = [[0, RAMP_HEIGHT + 8, -(COURSE_END + 9), 1.7], [-24, 12, -44, 1], [28, 15, -80, 1.1], [-31, 18, -125, 1.3], [22, 10, -24, 0.8], [-20, 24, -175, 1.3]];
    balloonPlaces.forEach(([x, y, z, size], index) => {
      const balloon = this.addMesh(createBalloon(index), this.painted);
      balloon.position.set(x, y, z);
      balloon.scale.setScalar(size);
      this.floaters.push({ object: balloon, height: y, phase: index * 1.7, drift: 0 });
    });

    // Biplanes that circle over the course
    for (let index = 0; index < 3; index++) {
      const plane = this.addMesh(createBiplane(index), this.painted);
      const propeller = this.addMesh(pill(0.09, 1.7, PALETTE.wood), this.painted, plane);
      propeller.position.set(0, 0, -1.95);
      this.spinners.push({ object: propeller, axis: 'z', speed: 25 });
      this.floaters.push({ object: plane, height: 17 + index * 6, phase: index * 2.1, drift: 1 });
    }
  }

  /** Seagulls with flying caps on little rafts. They cheer in time with the music. */
  private createAudience(): void {
    const random = createSequence(23);
    const rafts: THREE.BufferGeometry[] = [];
    for (const [distance, side, height] of RAFTS) {
      for (const row of [0, 1]) {
        const x = side * (9.8 + row * 1.6);
        const y = height + row * 1.1;
        rafts.push(paint(place(new RoundedBoxGeometry(1.7, 0.5, 8, 3, 0.2), { at: [x, y - 0.25, -distance] }), row ? PALETTE.sun : PALETTE.coral));
        for (let seat = 0; seat < 6; seat++) {
          this.gullPlaces.push({ x: x + (random() - 0.5) * 0.4, y, z: -distance + (seat - 2.5) * 1.28 + (random() - 0.5) * 0.4, turn: side * (Math.PI / 2) + (random() - 0.5) * 0.7, size: 0.85 + random() * 0.4, phase: Math.floor(random() * 2) });
        }
      }
    }
    this.addMesh(join(rafts), this.painted);
    this.gulls = new THREE.InstancedMesh(createGull(), this.painted, this.gullPlaces.length);
    this.gulls.castShadow = false;
    this.gulls.frustumCulled = false;
    this.scene.add(this.gulls);
  }

  private updateAudience(beat: number, excitement: number): void {
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    this.gullPlaces.forEach((gull, index) => {
      const hop = Math.abs(Math.sin((beat + gull.phase * 0.5) * Math.PI)) * excitement;
      rotation.setFromAxisAngle(up, gull.turn + Math.sin(beat * Math.PI * 0.5 + index) * 0.25 * excitement);
      const stretch = 0.9 + hop * 0.22;
      matrix.compose(new THREE.Vector3(gull.x, gull.y + hop * 0.55, gull.z), rotation, new THREE.Vector3(gull.size / Math.sqrt(stretch), gull.size * stretch, gull.size / Math.sqrt(stretch)));
      this.gulls.setMatrixAt(index, matrix);
    });
    this.gulls.instanceMatrix.needsUpdate = true;
  }

  /** Lets the spring closest to this place jump up. */
  releaseSpring(position: Vec3): void {
    const nearest = this.springs.reduce((best, spring) => (getDistance(spring, position) < getDistance(best, position) ? spring : best));
    nearest.scale.y = 4;
  }

  /** `focus` is where shadows are needed, `eye` is the camera, `beat` counts the beats of the music. */
  update(courseTime: number, state: CourseState, seconds: number, time: number, focus: Vec3, eye: THREE.Vector3, pilotPositions: readonly Vec3[], beat: number, excitement: number): void {
    this.sky.update(time, eye);
    this.updateSun(focus);
    this.updateContacts(pilotPositions, courseTime, state);
    this.updateAudience(beat, excitement);
    for (const spring of this.springs) spring.scale.y += (1 + Math.max(0, 0.25 - (beat % 1)) - spring.scale.y) * Math.min(1, seconds * 9);
    for (const { solid, object } of this.movers) {
      if (object === this.barrier) continue;
      const pose = solid.getPose(courseTime, state);
      object.visible = pose !== null;
      if (!pose) continue;
      object.position.set(pose.position.x, pose.position.y, pose.position.z);
      object.quaternion.set(...pose.rotation);
      if (solid.look === 'cushion') {
        const age = courseTime - state.cushionTouches[solid.variant]!;
        const shake = age > 0.1 && age < CUSHION_CARRY ? Math.sin(age * 50) * 0.05 * (age / CUSHION_CARRY) : 0;
        object.position.x += shake;
        object.rotation.z = shake * 0.6;
        object.position.y += age > 5 ? Math.sin(time * 1.5 + solid.variant) * 0.04 : 0;
      }
    }
    if (this.barrier) {
      this.barrierDrop = courseTime < 0 ? 0 : Math.min(1, this.barrierDrop + seconds * 4);
      this.barrier.position.set(0, 0.8 - this.barrierDrop * 2.4, -START_LINE);
      // Long before a start signal nobody has to be held back, and it would be in the picture.
      this.barrier.visible = this.barrierDrop < 1 && courseTime > -100;
    }
    for (const { texture, speed } of this.beltTextures) texture.offset.x = -((Math.abs(speed) * courseTime) / 2.1) % 1;
    for (const { object, axis, speed } of this.spinners) object.rotation[axis] += speed * seconds;
    for (const fan of this.fans) {
      fan.angle += seconds * (1.5 + 24 * getGust(WIND_ZONES[fan.zone]!, courseTime + 0.45));
      fan.object.rotation.x = fan.angle;
    }
    for (const { object, height, phase, drift } of this.floaters) {
      if (drift === 0) {
        object.position.y = height + Math.sin(time * 0.6 + phase) * 0.6;
        object.rotation.y = Math.sin(time * 0.2 + phase) * 0.4;
        continue;
      }
      const angle = time * 0.17 + phase;
      object.position.set(Math.cos(angle) * 34, height + Math.sin(angle * 3) * 2, -70 + Math.sin(angle) * 85);
      object.rotation.set(0, Math.atan2(Math.sin(angle) * 34, -Math.cos(angle) * 85), 0.35, 'YXZ');
    }
    this.windsocks.forEach((sock, index) => sock.rotation.set(0, 0.5 + Math.sin(time * 1.3 + index) * 0.35, -0.12 + Math.sin(time * 2.7 + index) * 0.08));
    const occupied = new Set(pilotPositions.map((position) => findPlate(position)));
    const isBridgeOut = getBridgeProgress(state.bridge, courseTime) >= 1;
    this.plates.forEach((plate, index) => {
      const isActive = isBridgeOut || occupied.has(index);
      const material = plate.material as THREE.MeshPhysicalMaterial;
      material.color.set(isActive ? PALETTE.mint : PALETTE.coral);
      material.emissive.set(isActive ? PALETTE.mint : PALETTE.coral);
      material.emissiveIntensity = isActive ? 0.55 : 0.15 + Math.sin(time * 5) * 0.1;
      plate.position.y = occupied.has(index) ? -0.05 : 0;
    });
  }

  addWindStreaks(effects: Effects, courseTime: number, seconds: number, focus: Vec3): void {
    for (const zone of WIND_ZONES) {
      if (Math.abs(-focus.z - (zone.from + zone.to) / 2) > 45) continue;
      if (Math.random() > getGust(zone, courseTime) * seconds * 60) continue;
      effects.addWind({ x: -zone.direction * 6.6, y: 0.3 + Math.random() * 2.4, z: -(zone.from + Math.random() * (zone.to - zone.from)) }, zone.direction);
    }
  }
}

function getDistance(object: THREE.Object3D, position: Vec3): number {
  const { x, z } = object.parent!.position;
  return Math.hypot(x - position.x, z - position.z);
}

function createContacts(): THREE.InstancedMesh {
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: 'varying vec2 place; void main(){ place = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 place; void main(){ float near = max(0.0, 1.0 - dot(place, place)); gl_FragColor = vec4(0.05, 0.08, 0.16, 0.5 * near * near); }',
  }), MOST_CONTACTS);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}

function createMailbag(radius: number, halfHeight: number): THREE.BufferGeometry {
  return join([
    ball(radius, PALETTE.cobalt, { at: [0, -halfHeight * 0.18, 0], scale: [1, 1.02, 1] }, 24),
    tube(radius * 0.42, radius * 0.78, halfHeight * 0.9, PALETTE.cobalt, { at: [0, halfHeight * 0.62, 0] }),
    ring(radius * 0.46, 0.09, PALETTE.sun, { at: [0, halfHeight * 0.98, 0], turn: [Math.PI / 2, 0, 0] }),
    tube(radius * 0.6, radius * 0.36, 0.3, '#5b80ff', { at: [0, halfHeight * 1.15, 0] }),
    // An envelope on both sides
    ...[-1, 1].flatMap((side) => [
      paint(place(new RoundedBoxGeometry(radius * 0.95, radius * 0.62, 0.12, 2, 0.05), { at: [0, -0.1, side * radius * 0.95] }), PALETTE.cream),
      ball(0.11, PALETTE.coral, { at: [0, -0.08, side * (radius * 0.95 + 0.08)], scale: [1, 1, 0.5] }, 12),
    ]),
    pill(0.055, MAILBAG_ROPE - halfHeight, PALETTE.wood, { at: [0, MAILBAG_ROPE / 2 + halfHeight * 0.4, 0] }),
  ]);
}

function createSpring(radius: number, halfHeight: number): THREE.BufferGeometry {
  return join([
    tube(radius, radius, halfHeight * 1.2, PALETTE.petrol, { at: [0, -halfHeight * 0.3, 0] }, 28),
    tube(radius * 0.84, radius * 0.88, halfHeight * 1.7, PALETTE.sun, { at: [0, halfHeight * 0.15, 0] }, 28),
    tube(radius * 0.5, radius * 0.5, 0.03, PALETTE.coral, { at: [0, halfHeight, 0] }, 24),
    tube(radius * 0.24, radius * 0.24, 0.04, PALETTE.cream, { at: [0, halfHeight + 0.01, 0] }, 20),
  ]);
}

/** Looks to -z like the pilots. */
function createGull(): THREE.BufferGeometry {
  return join([
    ball(0.42, '#ffffff', { at: [0, 0.42, 0], scale: [0.92, 1, 1], finish: 'cloth' }, 12),
    ball(0.3, '#ffffff', { at: [0, 0.86, -0.06], finish: 'cloth' }, 12),
    ball(0.31, PALETTE.wood, { at: [0, 0.93, 0], scale: [1, 0.8, 1] }, 10),
    ...[-1, 1].flatMap((side) => [
      ball(0.11, PALETTE.steel, { at: [side * 0.4, 0.5, 0.04], scale: [0.7, 2.2, 1.6], turn: [0, 0, side * 0.5], finish: 'cloth' }, 8),
      ball(0.045, '#1c2a30', { at: [side * 0.12, 0.88, -0.32] }, 6),
      ball(0.08, PALETTE.sun, { at: [side * 0.13, 1.1, -0.2], scale: [1, 1, 0.5] }, 6),
    ]),
    paint(place(new THREE.ConeGeometry(0.085, 0.26, 8), { at: [0, 0.78, -0.42], turn: [-Math.PI / 2, 0, 0] }), '#ff9a3d'),
  ]);
}

function createSequence(seed: number): () => number {
  let state = seed * 7919;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function createSuitcase(half: Vec3, variant: number): THREE.BufferGeometry {
  const color = SUITCASE_COLORS[variant % SUITCASE_COLORS.length]!;
  const box = (x: number, y: number, z: number, radius: number): THREE.BufferGeometry => new RoundedBoxGeometry(x * 2, y * 2, z * 2, 3, radius);
  return join([
    paint(box(half.x, half.y, half.z, 0.16), color),
    ...[-0.5, 0.5].map((share) => paint(place(box(half.x + 0.025, half.y + 0.025, 0.07, 0.04), { at: [0, 0, half.z * share] }), PALETTE.wood)),
    ring(0.2, 0.055, PALETTE.ink, { at: [0, half.y, 0], turn: [0, Math.PI / 2, 0] }, Math.PI),
    ball(0.24, PALETTE.cream, { at: [half.x, 0.06, 0], scale: [0.12, 1, 1] }),
    ball(0.24, PALETTE.sun, { at: [-half.x, -0.05, half.z * 0.1], scale: [0.12, 0.8, 1.1] }),
  ]);
}

/** Around the y axis, as the cylinder of the course. */
function createTyre(radius: number, halfHeight: number): THREE.BufferGeometry {
  const thickness = radius * 0.34;
  return join([
    ring(radius - thickness, thickness, PALETTE.rubber, { turn: [Math.PI / 2, 0, 0], scale: [1, 1, halfHeight / thickness] }),
    ...Array.from({ length: 12 }, (_, tread) => {
      const angle = (tread / 12) * Math.PI * 2;
      return paint(place(new RoundedBoxGeometry(0.12, halfHeight * 1.5, 0.16, 1, 0.04), { at: [Math.cos(angle) * radius * 0.97, 0, Math.sin(angle) * radius * 0.97], turn: [0, -angle, 0] }), '#22303a');
    }),
    tube(radius * 0.5, radius * 0.5, halfHeight * 1.3, PALETTE.sun),
    ...[0, 1, 2].map((spoke) => paint(place(new RoundedBoxGeometry(radius * 0.95, halfHeight * 1.45, 0.14, 1, 0.05), { turn: [0, (spoke * Math.PI) / 3, 0] }), PALETTE.coral)),
  ]);
}

function createPropeller(halfLength: number): THREE.BufferGeometry {
  const parts = [tube(0.6, 0.72, 0.5, PALETTE.sun, { at: [0, 0.32, 0] }), ball(0.5, PALETTE.coral, { at: [0, 0.6, 0], scale: [1, 0.75, 1] })];
  for (const side of [-1, 1]) {
    for (let part = 0; part < 4; part++) {
      const length = halfLength / 4;
      parts.push(paint(place(new RoundedBoxGeometry(length * 1.03, 0.48, 0.46 + part * 0.07, 3, 0.18), { at: [side * (part + 0.5) * length, 0, 0] }), part % 2 ? PALETTE.cream : PALETTE.coral));
    }
  }
  return join(parts);
}

function createCushion(radius: number, halfHeight: number, variant: number): THREE.BufferGeometry {
  const accent = [PALETTE.coral, PALETTE.sun, PALETTE.cobalt, PALETTE.mint][variant % 4]!;
  return join([
    tube(radius * 0.93, radius * 0.86, halfHeight * 1.8, '#fffaf0', { at: [0, -halfHeight * 0.08, 0] }, 30),
    ring(radius * 0.86, halfHeight * 0.52, accent, { turn: [Math.PI / 2, 0, 0], at: [0, halfHeight * 0.35, 0] }),
    tube(radius * 0.45, radius * 0.45, 0.02, accent, { at: [0, halfHeight * 0.85, 0] }, 24),
    ...Array.from({ length: 7 }, (_, puff) => {
      const angle = (puff / 7) * Math.PI * 2;
      return ball(radius * 0.43, '#ffffff', { at: [Math.cos(angle) * radius * 0.62, -halfHeight * 1.15, Math.sin(angle) * radius * 0.62], scale: [1, 0.75, 1], finish: 'fluff' }, 14);
    }),
  ]);
}

function createBalloon(variant: number): THREE.BufferGeometry {
  const colors = [[PALETTE.coral, PALETTE.cream], [PALETTE.sun, PALETTE.cobalt], [PALETTE.mint, PALETTE.cream], ['#8a4fe0', PALETTE.sun]][variant % 4]!;
  const parts: THREE.BufferGeometry[] = [];
  for (let slice = 0; slice < 12; slice++) {
    parts.push(paint(place(new THREE.SphereGeometry(3, 5, 18, (slice / 12) * Math.PI * 2, Math.PI / 6 + 0.01), { scale: [1, 1.12, 1], at: [0, 1.5, 0] }), colors[slice % 2]!));
  }
  parts.push(tube(0.95, 0.75, 0.8, PALETTE.wood, { at: [0, -3.9, 0] }), ring(0.95, 0.1, PALETTE.cream, { at: [0, -3.5, 0], turn: [Math.PI / 2, 0, 0] }));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) parts.push(pill(0.035, 1.9, PALETTE.ink, { at: [x * 0.8, -2.5, z * 0.8], turn: [z * 0.18, 0, -x * 0.18] }));
  return join(parts);
}

function createBiplane(variant: number): THREE.BufferGeometry {
  const color = [PALETTE.coral, PALETTE.cobalt, PALETTE.sun][variant % 3]!;
  const wing = (y: number): THREE.BufferGeometry => paint(place(new RoundedBoxGeometry(6, 0.16, 1.1, 2, 0.08), { at: [0, y, -0.6] }), PALETTE.cream);
  return join([
    ball(0.62, color, { scale: [1, 1, 2.9] }), wing(0.85), wing(-0.35), ball(0.3, PALETTE.sun, { at: [0, 0, -1.8] }),
    ...[-1, 1].flatMap((side) => [pill(0.05, 1, PALETTE.wood, { at: [side * 1.9, 0.25, -0.6] }), ball(0.26, PALETTE.rubber, { at: [side * 0.55, -0.95, -0.7], scale: [0.5, 1, 1] })]),
    paint(place(new RoundedBoxGeometry(2, 0.12, 0.6, 2, 0.06), { at: [0, 0.15, 1.6] }), PALETTE.cream),
    paint(place(new RoundedBoxGeometry(0.12, 0.9, 0.6, 2, 0.06), { at: [0, 0.6, 1.65] }), color),
    ball(0.28, '#f2b98c', { at: [0, 0.62, 0.15] }), ball(0.3, PALETTE.petrol, { at: [0, 0.7, 0.2] }),
  ]);
}

