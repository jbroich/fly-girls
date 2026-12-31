import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BEAMS, BEAM_END, BRIDGE_END, BRIDGE_START, CATAPULT_DISTANCE, COURSE_END, CUSHION_CARRY, DOORS_PER_WALL, DOOR_HALF, DOOR_WALLS, FINISH_DISTANCE, FINISH_HEIGHT, FINISH_START,
  FIRST_BEAMS, FIRST_DOOR, HALF_WIDTH, ISLANDS, LAWN_DROP, MAILBAGS, MAILBAG_PIVOT, MAILBAG_ROPE, MORNING_LEVEL, RAMP_END, RAMP_HEIGHT, RAMP_START, SECTIONS, STAMPS,
  STAMP_HALF, START_LINE, TYRE_LANES, WIND_ZONES, getDoorKick, getGust, getGustDirection, getStampHeight, getStampX, getTyreLaneX, isRealDoor, isStampTrembling,
} from '../../shared/levels/morning.ts';
import { clamp, moveTowards } from '../../shared/math.ts';
import type { Vec3 } from '../../shared/math.ts';
import type { Solid } from '../../shared/solid.ts';
import { createLacquer } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, buildOnce, buildSimple, join, paint, pill, place, ring, tube } from '../shapes.ts';
import { MORNING } from '../sky.ts';
import type { CloudPlan, Raft } from '../sky.ts';
import { createChecks, createPrint } from '../textures.ts';
import { createIsland, getIsletDepth } from './islands.ts';
import type { Hull, Islet } from './islands.ts';
import { getMarkingMaterial } from './markings.ts';
import { createMorningMarkings, createMorningProps } from './morning-details.ts';
import { Place, createMaterial, createSequence, createShell } from './place.ts';
import type { Moment } from './place.ts';
import { createBalloon, createBiplane, createCushion, createDoor, createDoorCoil, createSpring, createStamp } from './toys.ts';

/** The audience sits too high for anybody to jump up to it. */
const SEAT_HEIGHT = 2.3;
/** Seats of the audience: distance, side and height. A cloud carries each of them. */
const RAFTS: readonly Raft[] = ([
  [14, 1, 0], [24, -1, 0], [45, 1, 0], [45, -1, 0], [66, -1, 0], [66, 1, 0], [89, 1, 0], [89, -1, 0], [115, 1, 0], [133, -1, 0],
  [173, -1, 3.4], [173, 1, 3.4], [FINISH_START + 6, 1, FINISH_HEIGHT], [FINISH_START + 6, -1, FINISH_HEIGHT],
] as const).map(([distance, side, height]) => ({ x: side * 15.6, y: height + SEAT_HEIGHT, z: -distance, turn: side > 0 ? Math.PI : 0 }));

/** Too far away from the lawn for a jump. */
const TOWER_X = 26;

/** The camera stays in front of this plane. */
const HANGAR_WALL = 13.7;

/** Something large that becomes transparent while it stands between the camera and the pilot. */
interface Screen {
  materials: THREE.Material[];
  z: number;
  isInTheWay(focus: Vec3): boolean;
}
const FADED_OPACITY = 0.12;

/** Small islands on both sides of the course. They look at whoever comes along. */
const ISLETS: readonly Islet[] = ((): Islet[] => {
  const random = createSequence(5);
  return Array.from({ length: 14 }, (_, index) => {
    const side = index % 2 ? 1 : -1;
    const size = 4.6 + random() * 2.4;
    return { x: side * (24 + size + random() * 14), y: -5 + random() * 12, z: -14 - index * 15 - random() * 6, size, turn: Math.atan2(-side * 0.75, 0.65) };
  });
})();
const COURSE_HULL_HEIGHT = 8.5;
const COURSE_HULLS: readonly Hull[] = ['cobalt', 'coral', 'violet', 'mint'];

export class MorningPlace extends Place {
  readonly weather = MORNING;
  readonly clouds: CloudPlan = {
    isRound: false,
    feet: [
      ...ISLANDS.map(({ distance, top }) => ({ x: 0, y: top - 12.5, z: -distance })),
      ...ISLETS.map(({ x, y, z, size }) => ({ x, y: y - getIsletDepth(size), z })),
    ],
    rafts: RAFTS,
  };
  readonly podium = { x: 0, y: FINISH_HEIGHT, z: -(FINISH_DISTANCE + 7.4) };
  protected override readonly ropeLength = MAILBAG_ROPE;
  private readonly fans: { object: THREE.Object3D; zone: number; side: number; angle: number }[] = [];
  private readonly floaters: { object: THREE.Object3D; height: number; phase: number; drift: number }[] = [];
  private readonly windsocks: THREE.Object3D[] = [];
  private barrier: THREE.Object3D | null = null;
  private barrierDrop = 0;
  private readonly springs: THREE.Object3D[] = [];
  private readonly doors: { object: THREE.Object3D; coil: THREE.Mesh; position: Vec3; door: number }[] = [];
  private readonly stamps: { object: THREE.Mesh; print: THREE.Mesh; carriage: THREE.Mesh; wasDown: boolean }[] = [];
  private readonly screens: Screen[] = [];

  constructor() {
    super(MORNING_LEVEL);
    this.createSolids();
    this.createIslands();
    this.createSigns();
    this.createWalls();
    this.createStamps();
    this.createDecoration();
    this.addMesh(join(buildSimple(createMorningProps))).castShadow = false;
    this.addMesh(createMorningMarkings(), getMarkingMaterial()).castShadow = false;
    this.createAudience(RAFTS);
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    const { shape } = solid;
    if (solid.look === 'door') return buildSimple(() => createDoor(DOOR_HALF));
    if (shape.kind !== 'cylinder') return super.createSpecial(solid);
    if (solid.look === 'spring') return createSpring(shape.radius, shape.halfHeight);
    if (solid.look === 'cushion') return createCushion(shape.radius, shape.halfHeight, solid.variant);
    return super.createSpecial(solid);
  }

  protected override createMover(solid: Solid): THREE.Object3D {
    const object = super.createMover(solid);
    if (solid.look === 'spring') this.springs.push(object.children[0]!);
    if (solid.look === 'barrier') this.barrier = object;
    // Behind every door waits a coil, but only the ones of the dummies ever come out.
    if (solid.look === 'door') this.doors.push({ object, coil: this.addMesh(buildSimple(createDoorCoil)), position: { ...this.level.touchables[solid.touchable]!.position }, door: solid.touchable - FIRST_DOOR });
    return object;
  }

  /** Grass and rock under the platforms, so that they are islands and not boards in the air. */
  private createIslands(): void {
    const parts: THREE.BufferGeometry[] = [];
    ISLANDS.forEach(({ distance, width, depth, top }, index) => {
      parts.push(createIsland({ width, depth, height: COURSE_HULL_HEIGHT, hull: COURSE_HULLS[index % COURSE_HULLS.length]!, at: [0, top - LAWN_DROP, -distance] }));
    });
    this.createIslets(ISLETS, ISLANDS.map(({ distance, width, depth, top }) => ({ x: 0, y: top - COURSE_HULL_HEIGHT - 1.75, z: -distance, size: Math.min(width, depth + 2), turn: 0 })));
    // Scaffolding under everything between the islands
    for (const [from, to, spread] of [[62, 72, 6.6], [BRIDGE_END + 1, FIRST_BEAMS, 6.6], [FIRST_BEAMS + 8, FIRST_BEAMS + 9, 6.6]] as const) {
      for (let distance = from; distance <= to; distance += 4.3) {
        for (const x of [-spread, 0, spread]) parts.push(pill(0.22, 12, '#e6d3ae', { at: [x, -7, -distance] }));
        parts.push(pill(0.14, spread * 2, '#d9b98a', { at: [0, -3, -distance], turn: [0, 0, Math.PI / 2] }));
      }
    }
    for (const x of BEAMS) for (const distance of [FIRST_BEAMS + 3.5, BEAM_END - 3.5]) parts.push(pill(0.16, 9, '#e6d3ae', { at: [x, -5.8, -distance] }));
    for (let distance = RAMP_START + 4; distance < RAMP_END - 1; distance += 5) {
      for (const x of [-6.4, 0, 6.4]) parts.push(pill(0.24, 12, '#e6d3ae', { at: [x, (distance - RAMP_START) * 0.3 - 8, -distance] }));
    }
    // There is nothing below that their shadows could fall on.
    this.addMesh(join(parts)).castShadow = false;
  }

  private createSigns(): void {
    const addArch = (text: string, distance: number, bottom: number, background: string, height = 7.2): void => {
      const width = HALF_WIDTH * 2;
      const posts: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1]) {
        for (let part = 0; part < 9; part++) {
          posts.push(ball(0.5, part % 2 ? PALETTE.cream : PALETTE.coral, { at: [side * (width / 2 + 0.5), bottom + 0.4 + part * (height / 9), -distance] }));
        }
        posts.push(ball(0.38, PALETTE.sun, { at: [side * (width / 2 + 0.5), bottom + height + 0.55, -distance] }));
      }
      posts.push(pill(0.14, width + 0.4, PALETTE.cream, { at: [0, bottom + height - 0.1, -distance], turn: [0, 0, Math.PI / 2] }));
      this.addMesh(join(posts));
      this.addBanner(text, 10.6, { x: 0, y: bottom + height - 0.1, z: -distance }, background);
    };
    addArch('START', START_LINE, 0, PALETTE.coral, 6.8);
    // Behind a tall section the sign stands a little further ahead, so that nothing covers it.
    const places = [8.6, 33.4, 57.2, 77.4, 104.2, BRIDGE_START - 0.8, 0, BEAM_END + 3.4, CATAPULT_DISTANCE - 2.2];
    SECTIONS.forEach((section, index) => {
      if (places[index]) addArch(section.name, places[index]!, index === 8 ? RAMP_HEIGHT : 0, PALETTE.petrol, index === 0 ? 8.6 : 7.4);
    });
    addArch('ZIEL', FINISH_DISTANCE, FINISH_HEIGHT, PALETTE.coral, 6.4);

    const line = new THREE.Mesh(new THREE.PlaneGeometry(15.2, 1.6), createLacquer({ map: createChecks(PALETTE.cream, PALETTE.ink) }));
    (line.material.map as THREE.Texture).repeat.set(10, 1);
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, FINISH_HEIGHT + 0.015, -FINISH_DISTANCE);
    line.receiveShadow = true;
    this.group.add(line);
    const startLine = line.clone();
    startLine.position.set(0, 0.015, -START_LINE);
    this.group.add(startLine);
  }

  /** Every wall of doors has its own materials, because each of them fades on its own. */
  private createWalls(): void {
    const state = this.level.createState(1, 2);
    DOOR_WALLS.forEach((distance, wall) => {
      const wallMaterial = createMaterial('wall');
      const doorMaterial = createLacquer({}, true);
      wallMaterial.transparent = doorMaterial.transparent = true;
      const parts = this.level.solids.filter((solid) => solid.look === 'wall' && solid.variant === wall).map((solid) => {
        const { x, y, z } = solid.getPose(0, state)!.position;
        return createShell(solid, 4).translate(x, y, z);
      });
      this.addMesh(mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)))!, wallMaterial);
      for (const { object, door } of this.doors) {
        if (Math.floor(door / DOORS_PER_WALL) === wall) (object.children[0] as THREE.Mesh).material = doorMaterial;
      }
      this.screens.push({ materials: [wallMaterial, doorMaterial], z: -distance, isInTheWay: () => true });
    });
  }

  /** The stamps hang in a frame above their own prints, so everybody sees where they come down. */
  private createStamps(): void {
    const geometry = createStamp(STAMP_HALF);
    const mark = new THREE.PlaneGeometry(STAMP_HALF * 2 + 0.3, STAMP_HALF * 2 + 0.3).rotateX(-Math.PI / 2);
    const print = createLacquer({ map: createPrint(), transparent: true, polygonOffset: true, polygonOffsetFactor: -1 });
    const frame: THREE.BufferGeometry[] = [];
    const carriage = join([tube(0.6, 0.6, 1.3, PALETTE.sun, { at: [0, 10.3, 0] }), block(2.2, 0.5, 1.5, 0.2, PALETTE.coral, { at: [0, 11.1, 0] }), ...[-0.7, 0.7].map((x) => ball(0.3, PALETTE.cream, { at: [x, 11.1, 0], scale: [1, 1, 2.8] }, 12))]);
    for (const { x, distance } of STAMPS) {
      const material = createLacquer({ transparent: true }, true);
      const stamp = this.addMesh(geometry, material);
      stamp.position.set(x, 5, -distance);
      this.screens.push({ materials: [material], z: -distance, isInTheWay: (focus) => stamp.position.y < 4.2 && Math.abs(focus.x - stamp.position.x) < STAMP_HALF + 1.6 });
      const place = this.addMesh(mark, print);
      place.castShadow = false;
      place.position.set(x, 0.012, -distance);
      const wheels = this.addMesh(carriage);
      wheels.position.set(x, 0, -distance);
      this.stamps.push({ object: stamp, print: place, carriage: wheels, wasDown: false });
    }
    for (const distance of new Set(STAMPS.map((stamp) => stamp.distance))) {
      for (const side of [-1, 1]) frame.push(pill(0.3, 14, PALETTE.petrol, { at: [side * (HALF_WIDTH + 0.7), 3.6, -distance] }));
      frame.push(block(HALF_WIDTH * 2 + 2.2, 0.8, 1.1, 0.3, PALETTE.petrol, { at: [0, 10.6, -distance] }));
    }
    this.addMesh(join(frame));
  }

  private createDecoration(): void {
    const still: THREE.BufferGeometry[] = [];

    // Fans of the Windgasse
    WIND_ZONES.forEach((zone, zoneIndex) => {
      for (const [share, side] of [[0.25, -1], [0.75, -1], [0.25, 1], [0.75, 1]] as const) {
        const distance = zone.from + (zone.to - zone.from) * share;
        const x = side * 10.2;
        still.push(pill(0.35, 9, PALETTE.steel, { at: [x + side * 0.6, -4, -distance] }));
        still.push(ring(2.1, 0.32, side > 0 ? PALETTE.cobalt : PALETTE.coral, { at: [x, 1.7, -distance], turn: [0, Math.PI / 2, 0] }));
        still.push(ball(0.55, PALETTE.petrol, { at: [x + side * 0.5, 1.7, -distance] }));
        const blades = this.addMesh(join([
          ball(0.42, PALETTE.sun),
          ...[0, 1, 2, 3].map((blade) => pill(0.34, 0.95, blade % 2 ? PALETTE.cream : PALETTE.coral, {
            at: [0, Math.cos((blade * Math.PI) / 2) * 1.05, Math.sin((blade * Math.PI) / 2) * 1.05], turn: [(blade * Math.PI) / 2, 0, 0], scale: [0.35, 1, 1],
          })),
        ]));
        blades.position.set(x, 1.7, -distance);
        this.fans.push({ object: blades, zone: zoneIndex, side, angle: 0 });
      }
    });

    // Gantry that drops the tyres onto the slope
    for (const side of [-1, 1]) still.push(pill(0.3, 8.6, PALETTE.petrol, { at: [side * 8.4, RAMP_HEIGHT + 3.2, -(RAMP_END - 1.5)] }));
    still.push(block(17.4, 1.3, 2.4, 0.4, PALETTE.petrol, { at: [0, RAMP_HEIGHT + 7.2, -(RAMP_END - 1.5)] }));
    for (let lane = 0; lane < TYRE_LANES; lane++) still.push(tube(0.9, 1, 1, PALETTE.sun, { at: [getTyreLaneX(lane), RAMP_HEIGHT + 6.3, -(RAMP_END - 1.5)] }));

    // Frames that hold the mailbags over the bridges
    for (const mailbag of MAILBAGS) {
      for (const side of [-1, 1]) still.push(pill(0.26, MAILBAG_PIVOT + 6, PALETTE.coral, { at: [side * 9.6, MAILBAG_PIVOT / 2 - 3, -mailbag.distance], turn: [0, 0, side * 0.06] }));
      still.push(pill(0.26, 18.6, PALETTE.cream, { at: [0, MAILBAG_PIVOT + 0.15, -mailbag.distance], turn: [0, 0, Math.PI / 2] }), ball(0.42, PALETTE.sun, { at: [0, MAILBAG_PIVOT + 0.1, -mailbag.distance] }));
    }

    // Windsocks
    for (const [x, distance, bottom] of [[-9.6, 3, -1], [9.6, 7, -1], [-9.4, 33, -1], [9.4, 57, -1], [-9.4, 102, -1], [9.4, 160, -1], [9.6, FINISH_START + 2, FINISH_HEIGHT - 1]] as const) {
      still.push(pill(0.09, 5.4, PALETTE.cream, { at: [x, bottom + 2.8, -distance] }));
      const sock = this.addMesh(join([0, 1, 2, 3].map((part) => tube(0.42 - (part + 1) * 0.065, 0.42 - part * 0.065, 0.55, part % 2 ? PALETTE.cream : PALETTE.coral, {
        at: [0.35 + part * 0.54, 0, 0], turn: [0, 0, -Math.PI / 2],
      }))));
      sock.position.set(x, bottom + 5.3, -distance);
      this.windsocks.push(sock);
    }

    // Tower and hangar
    still.push(tube(2, 2.7, 13, PALETTE.cream, { at: [TOWER_X, 2, -4] }, 24));
    for (const height of [-1, 3, 7]) still.push(tube(2.52 - height * 0.05, 2.62 - height * 0.05, 1.2, PALETTE.coral, { at: [TOWER_X, height, -4] }, 24));
    still.push(tube(3.5, 2.7, 2.4, '#8fe0ee', { at: [TOWER_X, 9.6, -4], finish: 'glass' }, 10), tube(1, 3.9, 1.3, PALETTE.coral, { at: [TOWER_X, 11.5, -4] }, 10), ball(0.5, PALETTE.sun, { at: [TOWER_X, 12.4, -4] }));
    still.push(createIsland({ width: 6, depth: 6, height: 7, hull: 'mint', at: [TOWER_X, -2.8, -4] }));
    // The hangar. Its back wall is the picture behind everybody before the start: rays of the morning and the winged propeller.
    const back = 14.5;
    still.push(paint(place(new THREE.CylinderGeometry(7.6, 7.6, 8, 30, 1, false, -Math.PI / 2, Math.PI), { at: [0, -0.2, back + 4.1], turn: [-Math.PI / 2, 0, 0], scale: [1.3, 1, 1] }), PALETTE.petrol));
    for (let ray = 0; ray < 14; ray++) {
      still.push(paint(place(new THREE.CircleGeometry(6.9, 6, (ray / 14) * Math.PI, Math.PI / 14), { at: [0, -0.2, back + 0.06], turn: [0, Math.PI, 0], scale: [1.3, 1, 1] }), ray % 2 ? '#1f8aa3' : '#2fa3ba', 'cloth'));
    }
    still.push(place(ring(7.25, 0.46, PALETTE.coral, {}, Math.PI), { at: [0, -0.2, back + 0.1], scale: [1.3, 1, 1] }));
    still.push(ball(1.1, PALETTE.sun, { at: [0, 4.75, back], scale: [1, 1, 0.3] }, 26), ball(0.48, PALETTE.coral, { at: [0, 4.75, back - 0.3], scale: [1, 1, 0.5] }));
    for (const side of [-1, 1]) {
      for (const [feather, length] of [2.9, 2.2, 1.45].entries()) {
        still.push(pill(0.28, length, PALETTE.cream, { at: [side * (0.98 + length / 2), 5.17 - feather * 0.53, back], turn: [0, 0, side * (Math.PI / 2 + 0.16 - feather * 0.1)], scale: [1, 1, 0.5] }));
      }
    }

    this.addMesh(join(still));

    // Balloons between the islands, one of them waits behind the finish
    const balloonPlaces: [number, number, number, number][] = [[0, FINISH_HEIGHT + 8, -(COURSE_END + 9), 1.7], [-28, 12, -62, 1], [32, 15, -110, 1.1], [-35, 18, -152, 1.3], [27, 10, -50, 0.8], [-24, 24, -232, 1.3]];
    balloonPlaces.forEach(([x, y, z, size], index) => {
      const balloon = this.addMesh(buildOnce(`balloon ${index % 4}`, () => createBalloon(index)));
      balloon.position.set(x, y, z);
      balloon.scale.setScalar(size);
      this.floaters.push({ object: balloon, height: y, phase: index * 1.7, drift: 0 });
    });

    // Biplanes that circle over the course
    for (let index = 0; index < 3; index++) {
      const plane = this.addMesh(buildOnce(`biplane ${index}`, () => createBiplane(index)));
      const propeller = this.addMesh(pill(0.09, 1.7, PALETTE.wood), undefined, plane);
      propeller.position.set(0, 0, -1.95);
      this.addSpinner(propeller, 'z', 25);
      this.floaters.push({ object: plane, height: 17 + index * 6, phase: index * 2.1, drift: 1 });
    }
  }

  /** Lets the spring closest to this place jump up. */
  override releaseSpring(position: Vec3): void {
    const nearest = this.springs.reduce((best, spring) => (getDistance(spring, position) < getDistance(best, position) ? spring : best));
    nearest.scale.y = 4;
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, state, seconds, time, beat, focus, effects } = moment;
    for (const spring of this.springs) spring.scale.y += (1 + Math.max(0, 0.25 - (beat % 1)) - spring.scale.y) * Math.min(1, seconds * 9);
    for (const { solid, object } of this.movers) {
      if (solid.look !== 'cushion') continue;
      const age = courseTime - state.touches[solid.variant]!;
      const shake = age > 0.1 && age < CUSHION_CARRY ? Math.sin(age * 50) * 0.05 * (age / CUSHION_CARRY) : 0;
      object.position.x += shake;
      object.rotation.z = shake * 0.6;
      object.position.y += age > 5 ? Math.sin(time * 1.5 + solid.variant) * 0.04 : 0;
    }
    if (this.barrier) {
      this.barrierDrop = courseTime < 0 ? 0 : Math.min(1, this.barrierDrop + seconds * 4);
      this.barrier.position.set(0, 0.8 - this.barrierDrop * 2.4, -START_LINE);
      // Long before a start signal nobody has to be held back, and it would be in the picture.
      this.barrier.visible = this.barrierDrop < 1 && courseTime > -100;
    }
    this.updateDoors(moment);
    this.updateScreens(moment);
    this.updateStamps(moment);
    for (const fan of this.fans) {
      const zone = WIND_ZONES[fan.zone]!;
      const isBlowing = getGustDirection(zone, courseTime + 0.45) === -fan.side;
      fan.angle += seconds * (1 + (isBlowing ? 26 * getGust(zone, courseTime + 0.45) : 0));
      fan.object.rotation.x = fan.angle;
    }
    for (const { object, height, phase, drift } of this.floaters) {
      if (drift === 0) {
        object.position.y = height + Math.sin(time * 0.6 + phase) * 0.6;
        object.rotation.y = Math.sin(time * 0.2 + phase) * 0.4;
        continue;
      }
      const angle = time * 0.17 + phase;
      object.position.set(Math.cos(angle) * 38, height + Math.sin(angle * 3) * 2, -100 + Math.sin(angle) * 115);
      object.rotation.set(0, Math.atan2(Math.sin(angle) * 38, -Math.cos(angle) * 115), 0.35, 'YXZ');
    }
    this.windsocks.forEach((sock, index) => sock.rotation.set(0, 0.5 + Math.sin(time * 1.3 + index) * 0.35, -0.12 + Math.sin(time * 2.7 + index) * 0.08));
    for (const zone of WIND_ZONES) {
      if (Math.abs(-focus.z - (zone.from + zone.to) / 2) > 45) continue;
      if (Math.random() > getGust(zone, courseTime) * seconds * 60) continue;
      const direction = getGustDirection(zone, courseTime);
      effects.addWind({ x: -direction * 8.6, y: 0.3 + Math.random() * 2.4, z: -(zone.from + Math.random() * (zone.to - zone.from)) }, direction);
    }
  }

  /** Whoever stands in the last row has the wall of the hangar right behind her. */
  override keepInside(camera: THREE.Vector3): void {
    const behind = camera.z - HANGAR_WALL;
    if (behind <= 0) return;
    camera.z = HANGAR_WALL;
    camera.y += behind * 0.7;
  }

  /** A real door falls over and stays on the floor like a mat, which shows everybody the way. A dummy shoots out on its coil. */
  private updateDoors({ courseTime, state, effects }: Moment): void {
    for (const { object, coil, position, door } of this.doors) {
      const kick = getDoorKick(door, courseTime, state);
      coil.visible = kick > 0.05;
      if (coil.visible) {
        coil.position.set(position.x, position.y, position.z - 0.15);
        coil.scale.z = kick;
        const swing = kick > 0.2 ? Math.sin(courseTime * 38) * 0.06 : 0;
        object.rotation.set(0, 0.12 + swing, 0.05 - swing);
        object.visible = true;
        continue;
      }
      if (!isRealDoor(door, state.seed)) continue;
      const age = courseTime - state.touches[FIRST_DOOR + door]!;
      const share = state.touches[FIRST_DOOR + door]! > 0 ? clamp(age / 0.28, 0, 1) ** 2 : 0;
      object.visible = true;
      const angle = (-Math.PI / 2) * share;
      object.rotation.set(angle, 0, 0);
      object.position.set(position.x, Math.cos(angle) * DOOR_HALF.y - share * 0.05, position.z + Math.sin(angle) * DOOR_HALF.y);
      if (share > 0 && age < 0.05) effects.addDust({ x: position.x, y: 0.4, z: position.z }, 3, 1.6);
    }
  }

  private updateScreens({ eye, focus, seconds }: Moment): void {
    for (const { materials, z, isInTheWay } of this.screens) {
      const isHiding = eye.z > z && focus.z < z - 0.7 && isInTheWay(focus);
      for (const material of materials) {
        material.opacity = moveTowards(material.opacity, isHiding ? FADED_OPACITY : 1, seconds * 5);
        // Seen through, it must not hide what lies behind it.
        material.depthWrite = material.opacity > 0.9;
      }
    }
  }

  private updateStamps({ courseTime, effects, focus }: Moment): void {
    STAMPS.forEach((stamp, index) => {
      const entry = this.stamps[index]!;
      const height = getStampHeight(stamp, courseTime);
      const shake = isStampTrembling(stamp, courseTime) ? Math.sin(courseTime * 70) * 0.09 : 0;
      const x = getStampX(stamp, courseTime);
      entry.object.position.set(x + shake, height, -stamp.distance);
      entry.print.position.x = entry.carriage.position.x = x;
      const isDown = height < 0.05;
      if (isDown && !entry.wasDown && Math.abs(focus.z + stamp.distance) < 40) {
        for (const [across, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) effects.addDust({ x: x + across * STAMP_HALF, y: 0, z: -stamp.distance + z * STAMP_HALF }, 4, 1.9);
      }
      entry.wasDown = isDown;
    });
  }
}

function getDistance(object: THREE.Object3D, position: Vec3): number {
  const { x, z } = object.parent!.position;
  return Math.hypot(x - position.x, z - position.z);
}
