import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Level, LevelState } from '../../shared/level.ts';
import type { Vec3 } from '../../shared/math.ts';
import type { Solid, SolidLook } from '../../shared/solid.ts';
import type { Effects } from '../effects.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import type { PilotPose } from '../pilot.ts';
import { ball, buildCoarse, buildOnce, buildSimple, dome, join, paint, pill, place, ring } from '../shapes.ts';
import type { CloudPlan, Raft, Weather } from '../sky.ts';
import { createArrows, createBanner, createMats, createSoapTiles, createStripes, getMatRelief } from '../textures.ts';
import type { Motif } from '../textures.ts';
import { Islets, createIsland } from './islands.ts';
import type { Hull, Islet } from './islands.ts';
import { Markings, getMarkingMaterial } from './markings.ts';
import { createBolts, createCrate, createLampPost, createLoudspeaker, createSpotlight, createTyreStack, put } from './props.ts';
import { createCheerFlag, createGull, createHedge, createMailbag, createPropeller, createSuitcase, createTyre } from './toys.ts';

/* What the places of all levels have in common. */

/** Everything a place needs to know to move. */
export interface Moment {
  courseTime: number;
  state: LevelState;
  seconds: number;
  /** Runs all the time, also between the rounds. */
  time: number;
  /** Counts the beats of the music. */
  beat: number;
  excitement: number;
  /** The pilot in the middle of the picture, or where the group stands. */
  focus: Vec3;
  /** Where the camera is. */
  eye: THREE.Vector3;
  poses: ReadonlyMap<number, PilotPose>;
  /** What everybody has collected: rings, or 1 for a scarf. */
  scores: ReadonlyMap<number, number>;
  ownId: number;
  effects: Effects;
}

export function createSequence(seed: number): () => number {
  let state = seed * 7919;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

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

export function createShell(solid: Pick<Solid, 'shape'>, tileSize: number): THREE.BufferGeometry {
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

/** Light in the air: only adds brightness and hides nothing. */
export function createHalo(color: string, strength = 1): THREE.MeshBasicMaterial {
  return createGlow(color, strength, { vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
}

/** Lets a geometry fade out along its y axis, for halos. */
export function fadeAlongY(geometry: THREE.BufferGeometry, getStrength: (share: number) => number): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const position = geometry.getAttribute('position');
  const colors = Float32Array.from({ length: position.count * 3 }, (_, index) => getStrength((position.getY(Math.floor(index / 3)) - min.y) / (max.y - min.y)));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

const materials = new Map<SolidLook, THREE.Material>();

export function createMaterial(look: SolidLook): THREE.Material {
  const createMat = (base: string, second: string, line: string, motif: Motif | null): THREE.Material => {
    const relief = getMatRelief(motif);
    return createLacquer({ map: createMats(base, second, line, motif), normalMap: relief, clearcoatNormalMap: relief, roughness: 0.52, clearcoat: 0.85, clearcoatRoughness: 0.2 });
  };
  switch (look) {
    case 'runway': return createMat('#ff9470', '#ffae8f', '#fff0e2', 'propeller');
    case 'deck': return createMat('#ffbe42', '#ffcf6d', '#fff6dc', 'wings');
    case 'checkpoint': return createMat('#1fb883', '#3fcd99', '#dcfff2', 'cloud');
    case 'finish': return createMat('#ffb91f', '#ffcd52', '#fffaf0', 'star');
    case 'ramp': return createMat('#ff7b4f', '#ff936c', '#ffe9d4', 'chevrons');
    case 'beam': return createMat('#35b6d6', '#5accec', '#f2fdff', 'waves');
    case 'wall': return createMat('#2f7fe0', '#4c98f0', '#e8f3ff', null);
    case 'cabinet': return createMat('#e2574c', '#ee6b5c', '#ffe3d6', 'note');
    case 'soap': return createLacquer({ map: createSoapTiles('#6fd3f4', '#93e1fa', '#f4fdff'), roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03 });
    case 'raft': return createMat('#ffffff', '#e9ecff', '#b9c4f5', null);
    case 'rail': case 'post': return createLacquer({ map: createStripes(PALETTE.coral, PALETTE.cream) });
    case 'barrier': return createLacquer({ map: createStripes(PALETTE.ink, PALETTE.sun) });
    case 'windbreak': return createLacquer({ map: createStripes(PALETTE.cobalt, PALETTE.cream) });
    case 'hatch': return createLacquer({ map: createStripes(PALETTE.petrol, '#1b7f95') });
    case 'bridge': return createLacquer({ map: createStripes('#d9995c', '#c98650'), clearcoat: 0.6, clearcoatRoughness: 0.25 });
    case 'hub': return createLacquer({ color: PALETTE.petrol });
    default: return painted;
  }
}

export function getMaterial(look: SolidLook): THREE.Material {
  const material = materials.get(look) ?? createMaterial(look);
  materials.set(look, material);
  return material;
}

interface GullPlace {
  x: number;
  y: number;
  z: number;
  turn: number;
  size: number;
  phase: number;
}

/** Looks that are never merged into the standing parts, because every piece moves or has its own picture. */
const SINGLE_LOOKS: readonly SolidLook[] = ['belt', 'barrier', 'spring'];
/** How many gulls sit on a raft, and how large they are. */
export interface Stand {
  rows: number;
  seats: number;
  size: number;
}
const SMALL_STAND: Stand = { rows: 2, seats: 6, size: 1 };
const FLAG_EVERY = 3;
/** A sign that is closer to the camera than this covers most of the picture, above all on a phone. */
const SIGN_CLEARANCE = 12;
const CHEER_COLORS = [PALETTE.coral, PALETTE.sun, PALETTE.mint, PALETTE.cobalt, '#b58cff'];

/** Backs and bolts for the benches, and at both ends whatever belongs beside a stand. Seen from the middle of its first row, the course lies along x. */
function createStandFittings(rows: number, seats: number, variant: number): THREE.BufferGeometry[] {
  const half = (seats * 1.28 + 0.4) / 2;
  const [back, top] = [-((rows - 1) * 1.6 - 1), (rows - 1) * 1.1];
  const parts: THREE.BufferGeometry[] = [];
  for (let row = 0; row < rows; row++) {
    const [x, y] = [1 - row * 1.6, row * 1.1];
    parts.push(...createBolts([x + 0.86, y - 0.25, -half + 0.4], [x + 0.86, y - 0.25, half - 0.4], seats, Math.PI / 2, PALETTE.cream, 0.1));
    // Beams that carry the row above
    for (const z of [-half + 0.7, half - 0.7]) parts.push(pill(0.11, 1.1 * row + 0.8, PALETTE.petrol, { at: [x - 0.3, y / 2 - 0.7, z] }));
  }
  // A rail behind the last row with a string of pennants
  for (const z of [-half, 0, half]) parts.push(pill(0.07, 1.5, PALETTE.cream, { at: [back - 0.95, top + 0.55, z] }), ball(0.14, PALETTE.sun, { at: [back - 0.95, top + 1.42, z] }, 8));
  parts.push(pill(0.055, half * 2, PALETTE.cream, { at: [back - 0.95, top + 0.95, 0], turn: [Math.PI / 2, 0, 0] }));
  const ends = [
    put(createLoudspeaker(variant % 2 ? PALETTE.petrol : '#7a45d8'), [0.2, -0.5, 0], Math.PI / 2, 1.15), put(createLampPost(3.4), [0, -0.5, 0], Math.PI / 2, 1.1),
    [...put(createCrate(0.95), [0.2, -0.5, 0], 0.3), ...put(createCrate(0.65, '#e8bf86'), [0.15, 0.45, 0.05], 0.9)], put(createTyreStack(4), [0.2, -0.5, 0], 0, 1.05),
  ];
  parts.push(...put(ends[variant % 4]!, [0.4, 0, half + 0.85]), ...put(ends[(variant + 1) % 4]!, [0.4, 0, -half - 0.85]));
  return parts;
}

/** Moving things that a place draws itself, all of a kind together or in a way of its own. */
const OWN_LOOKS: readonly SolidLook[] = ['raft', 'tile', 'crate', 'disc', 'stamp', 'wall', 'lawn', 'plaza', 'lantern', 'dancetile', 'snakehead', 'snakebody'];

export abstract class Place {
  abstract readonly weather: Weather;
  abstract readonly clouds: CloudPlan;
  /** Where the winners stand afterwards. The camera looks at them from negative z. */
  abstract readonly podium: Vec3;
  readonly group = new THREE.Group();
  readonly level: Level;
  protected readonly movers: { solid: Solid; object: THREE.Object3D }[] = [];
  private readonly beltTextures: { texture: THREE.Texture; speed: number }[] = [];
  private readonly courseSigns: THREE.Mesh[] = [];
  private readonly spinners: { object: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[] = [];
  private readonly gullPlaces: GullPlace[] = [];
  private gulls: THREE.InstancedMesh | null = null;
  /** What every third gull waves */
  private cheerFlags: THREE.InstancedMesh | null = null;
  private islets: Islets | null = null;

  constructor(level: Level) {
    this.level = level;
    this.group.visible = false;
  }

  /** Looks of a level that are more than their shape. Returns `null` for all others. */
  protected createSpecial(solid: Solid): THREE.BufferGeometry | null {
    const { shape, look, variant } = solid;
    if (look === 'suitcase' && shape.kind === 'box') return buildSimple(() => createSuitcase(shape.half, variant));
    if (look === 'tyre' && shape.kind === 'cylinder') return createTyre(shape.radius, shape.halfHeight);
    if (look === 'hedge' && shape.kind === 'box') return buildSimple(() => createHedge(shape.half));
    if (look === 'propeller' && shape.kind === 'box') return buildSimple(() => createPropeller(shape.half.x, variant === 2));
    if (look === 'mailbag' && shape.kind === 'cylinder') return createMailbag(shape.radius, shape.halfHeight, this.ropeLength);
    return null;
  }

  protected readonly ropeLength: number = 0;

  /** Whether something that stands still is drawn on its own anyway. */
  protected isSingle(solid: Solid): boolean {
    return SINGLE_LOOKS.includes(solid.look);
  }

  /** Everything that stands still becomes one mesh per material, everything else its own object. */
  protected createSolids(): void {
    const still = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const state = this.level.createState(1, 2);
    for (const solid of this.level.solids) {
      if (OWN_LOOKS.includes(solid.look)) continue;
      if (solid.moves || this.isSingle(solid)) {
        this.createMover(solid);
        continue;
      }
      const pose = solid.getPose(0, state)!;
      const special = this.createSpecial(solid);
      const geometry = special ?? createShell(solid, solid.look === 'rail' || solid.look === 'post' ? 1.1 : 4);
      const plain = geometry.index ? geometry.toNonIndexed() : geometry;
      plain.applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z), new THREE.Quaternion(...pose.rotation), new THREE.Vector3(1, 1, 1),
      ));
      const material = special ? painted : getMaterial(solid.look);
      still.set(material, [...(still.get(material) ?? []), plain]);
    }
    for (const [material, geometries] of still) this.addMesh(mergeGeometries(geometries)!, material);
  }

  protected createMover(solid: Solid): THREE.Object3D {
    const group = new THREE.Group();
    const special = this.createSpecial(solid);
    if (special) this.addMesh(special, painted, group);
    else if (solid.look === 'belt') {
      const texture = createArrows('#3c5a66', '#ffc22e');
      texture.repeat.x = Math.sign(solid.beltSpeed);
      this.addMesh(createShell(solid, 2.1), createLacquer({ map: texture, roughness: 0.6, clearcoat: 0.4, clearcoatRoughness: 0.3 }), group);
      this.beltTextures.push({ texture, speed: solid.beltSpeed });
    } else this.addMesh(createShell(solid, 1.6), getMaterial(solid.look), group);
    this.group.add(group);
    this.movers.push({ solid, object: group });
    return group;
  }

  protected addMesh(geometry: THREE.BufferGeometry, material: THREE.Material = painted, parent: THREE.Object3D = this.group): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** Many of the same thing in one draw call. */
  protected addInstances(geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  /** An island in front of a round place, where everybody meets after the round. The camera has the back wall behind them. */
  protected createStage({ x, y, z }: Vec3, colors: { wall: string; rays: string; frame: string; hull: Hull }): void {
    const parts = [createIsland({ width: 13.5, depth: 9.5, height: 9, hull: colors.hull, at: [x, y - 0.66, z + 3] }), dome(9.2, Math.PI / 2, colors.wall, { at: [x, y - 0.6, z + 12.6], scale: [1.15, 0.92, 0.5] }, 36)];
    for (let ray = 0; ray < 14; ray++) {
      parts.push(paint(place(new THREE.CircleGeometry(8.4, 6, (ray / 14) * Math.PI, Math.PI / 14), { at: [x, y - 0.5, z + 9.3], turn: [0, Math.PI, 0], scale: [1.15, 0.92, 1] }), ray % 2 ? colors.rays : colors.wall, 'cloth'));
    }
    parts.push(place(ring(8.7, 0.46, colors.frame, {}, Math.PI), { at: [x, y - 0.5, z + 9.3], scale: [1.15, 0.92, 1] }));
    parts.push(ball(1.15, PALETTE.sun, { at: [x, y + 5.1, z + 9.1], scale: [1, 1, 0.3] }, 26), ball(0.5, PALETTE.coral, { at: [x, y + 5.1, z + 8.75], scale: [1, 1, 0.5] }));
    for (const side of [-1, 1]) {
      for (const [feather, length] of [3, 2.3, 1.5].entries()) {
        parts.push(pill(0.29, length, PALETTE.cream, { at: [x + side * (1 + length / 2), y + 5.5 - feather * 0.56, z + 9.1], turn: [0, 0, side * (Math.PI / 2 + 0.16 - feather * 0.1)], scale: [1, 1, 0.5] }));
      }
    }
    // Bulbs around the arch, lamps that shine onto the winners and loudspeakers on both sides
    parts.push(...buildSimple(() => [
      ...Array.from({ length: 23 }, (_, bulb) => {
        const angle = ((bulb + 0.5) / 23) * Math.PI;
        return ball(0.2, '#ffefb5', { at: [x + Math.cos(angle) * 8.7 * 1.15, y - 0.5 + Math.sin(angle) * 8.7 * 0.92, z + 8.86], finish: 'glass' }, 9);
      }),
      ...[-1, 1].flatMap((side) => [
        ...put(createLoudspeaker(PALETTE.petrol), [x + side * 8.6, y, z + 7.4], Math.PI - side * 0.35, 1.25), ...put(createLoudspeaker(PALETTE.cobalt), [x + side * 8.6, y + 2.75, z + 7.4], Math.PI - side * 0.35, 0.9),
        ...[2.3, 4.3].flatMap((away, lamp) => put(createSpotlight(lamp ? PALETTE.coral : PALETTE.mint), [x + side * away, y + 6.35 - lamp * 0.9, z + 8.5], Math.PI - side * 0.3, 1.1)),
      ]),
      ...createBolts([x - 9.8, y - 0.24, z - 3.62], [x + 9.8, y - 0.24, z - 3.62], 15, Math.PI, PALETTE.sun, 0.14),
    ]));
    this.addMesh(join(parts));
    this.addMesh(createShell({ shape: { kind: 'box', half: { x: 10.5, y: 0.4, z: 7 } } }, 4), getMaterial('runway')).position.set(x, y - 0.4, z + 3.4);
    const markings = new Markings().add('star', { at: [x, y, z + 1.6], size: [6, 6], color: '#fff8ec', strength: 0.5, turn: Math.PI });
    for (const side of [-1, 1]) markings.add('wings', { at: [x + side * 6.7, y, z + 0.6], size: [3.6, 3.6], color: '#fff8ec', strength: 0.45, turn: Math.PI });
    this.addMesh(markings.build(), getMarkingMaterial()).castShadow = false;
  }

  /** Small islands with something on them. `engines` are propellers below larger islands that stand still. */
  protected createIslets(islets: readonly Islet[], engines: readonly Islet[] = []): void {
    this.islets = new Islets(islets, engines);
    this.group.add(this.islets.group);
  }

  protected addSpinner(object: THREE.Object3D, axis: 'x' | 'y' | 'z', speed: number): void {
    this.spinners.push({ object, axis, speed });
  }

  protected addBanner(text: string, width: number, position: Vec3, background: string, turn = 0): THREE.Mesh {
    const side = createLacquer({ color: background });
    const front = createLacquer({ map: createBanner(text, background, PALETTE.cream) });
    const banner = new THREE.Mesh(new RoundedBoxGeometry(width, 1.5, 0.35, 3, 0.15), [0, 1, 2, 3].map(() => side).concat([front, front]));
    banner.position.set(position.x, position.y, position.z);
    banner.rotation.y = turn;
    banner.castShadow = true;
    this.group.add(banner);
    return banner;
  }

  /** A sign over the course. From far away it says what comes next, from close by it would hide exactly that. */
  protected hangSign(text: string, width: number, position: Vec3, background: string): void {
    this.courseSigns.push(this.addBanner(text, width, position, background));
  }

  private foldSigns({ eye, seconds }: Moment): void {
    for (const sign of this.courseSigns) {
      const isInTheWay = Math.abs(eye.z - sign.position.z) < SIGN_CLEARANCE;
      sign.scale.y += ((isInTheWay ? 0 : 1) - sign.scale.y) * Math.min(1, seconds * 10);
      sign.visible = sign.scale.y > 0.03;
    }
  }

  /** Seagulls with flying caps on little rafts. They cheer in time with the music. `turn` leads from the seats to the course. */
  protected createAudience(rafts: readonly Raft[], { rows, seats, size }: Stand = SMALL_STAND): void {
    const random = createSequence(23);
    const benches: THREE.BufferGeometry[] = [];
    for (const [index, raft] of rafts.entries()) {
      benches.push(...buildSimple(() => put(createStandFittings(rows, seats, index), [raft.x, raft.y, raft.z], raft.turn, size)));
      const [away, along] = [new THREE.Vector2(-Math.cos(raft.turn), Math.sin(raft.turn)), new THREE.Vector2(Math.sin(raft.turn), Math.cos(raft.turn))];
      for (let row = 0; row < rows; row++) {
        const [x, y, z] = [raft.x + away.x * (row * 1.6 * size - 1), raft.y + row * 1.1 * size, raft.z + away.y * (row * 1.6 * size - 1)];
        benches.push(paint(place(new RoundedBoxGeometry(1.7 * size, 0.5 * size, (seats * 1.28 + 0.4) * size, 3, 0.2), { at: [x, y - 0.25 * size, z], turn: [0, raft.turn, 0] }), [PALETTE.coral, PALETTE.sun, PALETTE.mint][row % 3]!));
        for (let seat = 0; seat < seats; seat++) {
          const place = ((seat - (seats - 1) / 2) * 1.28 + (random() - 0.5) * 0.4) * size;
          this.gullPlaces.push({
            x: x + along.x * place + away.x * (random() - 0.5) * 0.4, y, z: z + along.y * place + away.y * (random() - 0.5) * 0.4,
            turn: raft.turn - Math.PI / 2 + (random() - 0.5) * 0.7, size: (0.85 + random() * 0.4) * size, phase: Math.floor(random() * 2),
          });
        }
      }
    }
    this.addMesh(join(benches));
    this.gulls = new THREE.InstancedMesh(buildOnce('gull', () => buildCoarse(0.8, createGull, false)), painted, this.gullPlaces.length);
    this.gulls.frustumCulled = false;
    this.group.add(this.gulls);
    this.cheerFlags = new THREE.InstancedMesh(buildOnce('cheer flag', createCheerFlag), painted, Math.ceil(this.gullPlaces.length / FLAG_EVERY));
    this.cheerFlags.frustumCulled = false;
    const tint = new THREE.Color();
    for (let flag = 0; flag < this.cheerFlags.count; flag++) this.cheerFlags.setColorAt(flag, tint.set(CHEER_COLORS[flag % CHEER_COLORS.length]!));
    this.group.add(this.cheerFlags);
  }

  private updateAudience({ beat, excitement }: Moment): void {
    if (!this.gulls) return;
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const swing = new THREE.Matrix4();
    this.gullPlaces.forEach((gull, index) => {
      const hop = Math.abs(Math.sin((beat + gull.phase * 0.5) * Math.PI)) * excitement;
      rotation.setFromAxisAngle(up, gull.turn + Math.sin(beat * Math.PI * 0.5 + index) * 0.25 * excitement);
      const stretch = 0.9 + hop * 0.22;
      matrix.compose(new THREE.Vector3(gull.x, gull.y + hop * 0.55 * gull.size, gull.z), rotation, new THREE.Vector3(gull.size / Math.sqrt(stretch), gull.size * stretch, gull.size / Math.sqrt(stretch)));
      this.gulls!.setMatrixAt(index, matrix);
      if (index % FLAG_EVERY > 0) return;
      const wave = Math.sin((beat + gull.phase) * Math.PI + index) * (0.2 + 0.45 * excitement);
      this.cheerFlags!.setMatrixAt(index / FLAG_EVERY, matrix.multiply(swing.makeRotationZ(wave).setPosition(0.44, 0.45, -0.1)));
    });
    this.gulls.instanceMatrix.needsUpdate = this.cheerFlags!.instanceMatrix.needsUpdate = true;
  }

  update(moment: Moment): void {
    const { courseTime, state, seconds } = moment;
    this.updateAudience(moment);
    this.foldSigns(moment);
    this.islets?.update(moment.time, moment.beat);
    for (const { solid, object } of this.movers) {
      const pose = solid.getPose(courseTime, state);
      object.visible = pose !== null;
      if (!pose) continue;
      object.position.set(pose.position.x, pose.position.y, pose.position.z);
      object.quaternion.set(...pose.rotation);
    }
    for (const { texture, speed } of this.beltTextures) texture.offset.x = -((Math.abs(speed) * courseTime) / 2.1) % 1;
    for (const { object, axis, speed } of this.spinners) object.rotation[axis] += speed * seconds;
  }

  /** How bright lightning is right now, from 0 to 1. */
  getFlash(_moment: Moment): number {
    return 0;
  }

  /** A pilot was thrown up here. */
  releaseSpring(_position: Vec3): void {}

  /** Whether somebody can stand here in the picture after the round. */
  hasRoomAt(_position: Vec3, _state: LevelState): boolean {
    return true;
  }

  /** Keeps the camera on this side of the walls. */
  keepInside(_camera: THREE.Vector3): void {}
}
