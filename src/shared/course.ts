import {
  NO_ROTATION,
  clamp,
  combineRotations,
  createVector,
  hashNumber,
  rotateAroundX,
  rotateAroundY,
  rotateAroundZ,
  smoothStep,
  toLocal,
  wrap,
} from './math.ts';
import type { Pose, Quaternion, Vec3 } from './math.ts';

/*
 * The prototype level "Morgenflug". Everything that moves is a function of the course time,
 * which is the number of seconds since the start signal. Server and browsers therefore agree
 * on every obstacle without sending it. Only what players change is in `CourseState`.
 *
 * The course runs along the negative z axis. `distance` is the way from the start line, so z = -distance.
 */

export type Shape =
  | { kind: 'box'; half: Vec3 }
  | { kind: 'cylinder'; radius: number; halfHeight: number };

export type SolidLook =
  | 'runway' | 'deck' | 'checkpoint' | 'finish' | 'rail' | 'barrier'
  | 'propeller' | 'hub' | 'belt' | 'suitcase' | 'hatch'
  | 'cushion' | 'plate' | 'bridge' | 'beam' | 'windbreak' | 'ramp' | 'tyre' | 'post';

export interface Solid {
  index: number;
  look: SolidLook;
  shape: Shape;
  /** Distance from the center that surely contains the whole shape. */
  reach: number;
  moves: boolean;
  /** Speed of the surface, for conveyor belts. */
  beltSpeed: number;
  /** How hard it throws a pilot it runs into. 0 only pushes. */
  knock: number;
  /** Variant for the look, for example the color of a suitcase. */
  variant: number;
  /** Where it is, or `null` while it is not there. */
  getPose(courseTime: number, state: CourseState): Pose | null;
}

export interface BridgeState {
  /** Progress from 0 to 1 at the course time `since`. */
  progress: number;
  /** Progress per second from then on. */
  rate: number;
  since: number;
}

export interface CourseState {
  /** Course time of the last touch per cushion. */
  cushionTouches: number[];
  bridge: BridgeState;
}

export interface Checkpoint {
  distance: number;
  height: number;
  name: string;
}

export const COURSE_NAME = 'Morgenflug';
export const FALL_HEIGHT = -11;
export const FINISH_DISTANCE = 232;
export const COURSE_END = 246;
export const RAMP_START = 192.2;
export const RAMP_END = 228;
export const RAMP_HEIGHT = 9;
export const BRIDGE_START = 142;
export const BRIDGE_LENGTH = 16;
const BRIDGE_PARTS = 4;
export const BELT_COUNT = 5;
const BELT_START = 56.5;
const BELT_DEPTH = 4.2;
const BELT_STRIP = 1.5;
export const BELT_HALF_WIDTH = 6.5;

export const CHECKPOINTS: readonly Checkpoint[] = [
  { distance: 0, height: 0, name: 'Hangar' },
  { distance: 50.5, height: 0, name: 'Propellergasse geschafft' },
  { distance: 90, height: 0, name: 'Gepäckband geschafft' },
  { distance: 134, height: 0, name: 'Wolkenkissen geschafft' },
  { distance: 187.4, height: 0, name: 'Windgasse geschafft' },
];

export interface Section {
  from: number;
  to: number;
  name: string;
  hint: string;
}

export const SECTIONS: readonly Section[] = [
  { from: 14, to: 48, name: 'Propellergasse', hint: 'Spring über die Blätter' },
  { from: 55, to: 86, name: 'Gepäckband', hint: 'Die Bänder ziehen dich zur Seite' },
  { from: 92, to: 130, name: 'Wolkenkissen', hint: 'Jedes Kissen trägt nur kurz' },
  { from: 131, to: 158, name: 'Kurbelbrücke', hint: 'Stellt euch zusammen auf die Platten' },
  { from: 159, to: 185, name: 'Windgasse', hint: 'Lehn dich gegen die Böen' },
  { from: 190, to: 230, name: 'Reifenhang', hint: 'Ausweichen oder drüberspringen' },
];

/** Three pilots per row and four rows, everybody has the same view of the first obstacle. */
export function getSpawn(checkpointIndex: number, place: number): Vec3 {
  const checkpoint = CHECKPOINTS[checkpointIndex]!;
  const column = place % 4;
  const row = Math.floor(place / 4) % 3;
  const spread = checkpointIndex === 0 ? 3 : 2.1;
  const depth = checkpointIndex === 0 ? 2.8 : 1.1;
  return createVector(
    (column - 1.5) * spread,
    checkpoint.height,
    -(checkpoint.distance + (checkpointIndex === 0 ? 2.5 : 1) - row * depth),
  );
}

export function createCourseState(): CourseState {
  return {
    cushionTouches: CUSHIONS.map(() => -1000),
    bridge: { progress: 0, rate: 0, since: 0 },
  };
}

export function getBridgeProgress(bridge: BridgeState, courseTime: number): number {
  return clamp(bridge.progress + bridge.rate * Math.max(0, courseTime - bridge.since), 0, 1);
}

// ---------------------------------------------------------------- Cushions

export interface Cushion {
  x: number;
  distance: number;
  height: number;
}

const CUSHION_ROWS = 7;
export const CUSHION_RADIUS = 1.55;
const CUSHION_HALF_HEIGHT = 0.45;
/** How long a cushion carries after the first touch, is gone, and needs to come back. */
export const CUSHION_CARRY = 0.85;
const CUSHION_GONE = 1.9;
const CUSHION_BACK = 3.2;

export const CUSHIONS: readonly Cushion[] = Array.from({ length: CUSHION_ROWS }, (_, row) => {
  const columns = row % 2 === 0 ? [-4.4, 0, 4.4] : [-2.2, 2.2];
  return columns.map((x) => ({
    x,
    distance: 97.6 + row * 5.1,
    height: Math.sin(row * 1.1) * 0.35,
  }));
}).flat();

export function isCushionReady(state: CourseState, cushionIndex: number, courseTime: number): boolean {
  const age = courseTime - state.cushionTouches[cushionIndex]!;
  return age < 0 || age > CUSHION_BACK;
}

function getCushionDrop(age: number): number | null {
  if (age < 0 || age >= CUSHION_BACK + 0.6) return 0;
  if (age < CUSHION_CARRY) return -0.28 * smoothStep(0, 0.15, age);
  if (age < CUSHION_GONE) return -0.28 - 14 * (age - CUSHION_CARRY) ** 2;
  if (age < CUSHION_BACK) return null;
  return -3 * (1 - smoothStep(CUSHION_BACK, CUSHION_BACK + 0.6, age));
}

// ---------------------------------------------------------------- Plates of the bridge

export const PLATES: readonly { x: number; distance: number }[] = [
  { x: -4.4, distance: 138.6 },
  { x: 4.4, distance: 138.6 },
  { x: -4.4, distance: 135 },
  { x: 4.4, distance: 135 },
];
export const PLATE_RADIUS = 1.25;

export function findPlate(position: Vec3): number {
  if (position.y < -0.5 || position.y > 2.5) return -1;
  return PLATES.findIndex((plate) => Math.hypot(position.x - plate.x, position.z + plate.distance) < PLATE_RADIUS + 0.2);
}

/** Every number of players gets the bridge out: a third of the group, at most four, work at full speed. */
export function getBridgeRate(occupiedPlates: number, groupSize: number): number {
  const crew = clamp(Math.ceil(groupSize / 3), 1, PLATES.length);
  return Math.min(1, occupiedPlates / crew) / 4.5;
}

// ---------------------------------------------------------------- Wind

export interface WindZone {
  from: number;
  to: number;
  /** 1 blows to the right. */
  direction: number;
  offset: number;
}

export const WIND_ZONES: readonly WindZone[] = [
  { from: 161.5, to: 172, direction: 1, offset: 0 },
  { from: 175, to: 185.5, direction: -1, offset: 2.1 },
];
const WIND_PERIOD = 4.4;
export const WIND_SPEED = 5.2;

/** Strength from 0 to 1. The fans need more than half a second to start, which is the warning. */
export function getGust(zone: WindZone, courseTime: number): number {
  const phase = wrap(courseTime + zone.offset, WIND_PERIOD);
  return smoothStep(1.5, 2.3, phase) * (1 - smoothStep(3.7, 4.2, phase));
}

export function getWind(position: Vec3, courseTime: number): number {
  const distance = -position.z;
  for (const zone of WIND_ZONES) {
    if (distance > zone.from && distance < zone.to && position.y > -3) {
      return zone.direction * WIND_SPEED * getGust(zone, courseTime);
    }
  }
  return 0;
}

// ---------------------------------------------------------------- Solids

function buildSolids(): Solid[] {
  const solids: Solid[] = [];

  function add(solid: Partial<Solid> & Pick<Solid, 'look' | 'shape' | 'getPose'>): void {
    const { shape } = solid;
    const reach = shape.kind === 'box'
      ? Math.hypot(shape.half.x, shape.half.y, shape.half.z)
      : Math.hypot(shape.radius, shape.halfHeight);
    solids.push({ moves: false, beltSpeed: 0, knock: 0, variant: 0, ...solid, reach, index: solids.length });
  }

  function addStatic(look: SolidLook, shape: Shape, position: Vec3, extra: Partial<Solid> = {}, rotation: Quaternion = NO_ROTATION): void {
    const pose: Pose = { position, rotation };
    add({ look, shape, getPose: () => pose, ...extra });
  }

  /** A floor whose top is at `top`. */
  function addFloor(look: SolidLook, from: number, to: number, width: number, extra: Partial<Solid> = {}, x = 0, top = 0): void {
    addStatic(look, { kind: 'box', half: createVector(width / 2, 0.6, (to - from) / 2) }, createVector(x, top - 0.6, -(from + to) / 2), extra);
  }

  function addBlock(look: SolidLook, x: number, distance: number, size: Vec3, bottom = 0, extra: Partial<Solid> = {}): void {
    addStatic(look, { kind: 'box', half: createVector(size.x / 2, size.y / 2, size.z / 2) }, createVector(x, bottom + size.y / 2, -distance), extra);
  }

  // Hangar with the starting gate, which disappears with the start signal.
  addFloor('runway', -11, 14, 16);
  for (const side of [-1, 1]) addBlock('rail', side * 7.7, 1.5, createVector(0.6, 0.9, 24));
  addBlock('rail', 0, -10.7, createVector(16, 0.9, 0.6));
  const barrierPose: Pose = { position: createVector(0, 0.8, -7), rotation: NO_ROTATION };
  add({
    look: 'barrier',
    shape: { kind: 'box', half: createVector(7.4, 0.8, 0.25) },
    getPose: (courseTime) => (courseTime < 0 ? barrierPose : null),
  });

  // Propellergasse
  addFloor('deck', 14, 47, 14);
  const propellers = [
    { x: -2.1, distance: 21.5, speed: 1.55, halfLength: 4.9, blades: 1 },
    { x: 2.1, distance: 30.5, speed: -1.75, halfLength: 4.9, blades: 1 },
    { x: 0, distance: 40.5, speed: 1.15, halfLength: 6.3, blades: 2 },
  ];
  for (const propeller of propellers) {
    addStatic('hub', { kind: 'cylinder', radius: 0.75, halfHeight: 0.65 }, createVector(propeller.x, 0.65, -propeller.distance));
    for (let blade = 0; blade < propeller.blades; blade++) {
      const position = createVector(propeller.x, 0.62, -propeller.distance);
      add({
        look: 'propeller',
        shape: { kind: 'box', half: createVector(propeller.halfLength, 0.24, 0.3) },
        moves: true,
        knock: 7,
        variant: blade,
        getPose: (courseTime) => ({
          position,
          rotation: rotateAroundY(courseTime * propeller.speed + (blade * Math.PI) / 2),
        }),
      });
    }
  }
  addFloor('checkpoint', 47, 54, 14);

  // Gepäckband: belts across the course. Suitcases come out of a hatch and drop off at the other side.
  const beltEnd = BELT_START + BELT_STRIP * (BELT_COUNT + 1) + BELT_DEPTH * BELT_COUNT;
  for (let belt = 0; belt <= BELT_COUNT; belt++) {
    const stripStart = BELT_START + belt * (BELT_STRIP + BELT_DEPTH);
    addFloor('deck', stripStart, stripStart + BELT_STRIP, BELT_HALF_WIDTH * 2);
    if (belt === BELT_COUNT) break;
    const direction = belt % 2 === 0 ? 1 : -1;
    const speed = 2.5 + belt * 0.25;
    const beltStart = stripStart + BELT_STRIP;
    addFloor('belt', beltStart, beltStart + BELT_DEPTH, BELT_HALF_WIDTH * 2, { beltSpeed: direction * speed, variant: belt }, 0, -0.02);
    addBlock('hatch', -direction * (BELT_HALF_WIDTH + 0.3), beltStart + BELT_DEPTH / 2, createVector(1.8, 2.4, BELT_DEPTH - 0.2), 0, { variant: direction });
    const spacing = 7.4;
    const loop = spacing * 3;
    for (let suitcase = 0; suitcase < 3; suitcase++) {
      const variant = belt * 3 + suitcase;
      const half = createVector(0.62, 0.5 + 0.12 * hashNumber(variant), 0.85);
      const distance = beltStart + BELT_DEPTH / 2 + (hashNumber(variant + 50) - 0.5) * 2;
      add({
        look: 'suitcase',
        shape: { kind: 'box', half },
        moves: true,
        variant,
        getPose: (courseTime) => {
          const way = wrap(courseTime * speed + suitcase * spacing + belt * 2.3, loop);
          const beyondEdge = Math.max(0, way - BELT_HALF_WIDTH * 2 - 0.5) / speed;
          const drop = 11 * beyondEdge ** 2;
          if (drop > 14) return null;
          return {
            position: createVector(direction * (way - BELT_HALF_WIDTH - 0.1), half.y - 0.02 - drop, -distance),
            rotation: rotateAroundZ(-direction * Math.min(beyondEdge * 1.6, 2)),
          };
        },
      });
    }
  }
  addFloor('checkpoint', beltEnd, 94, 13);

  // Wolkenkissen
  CUSHIONS.forEach((cushion, cushionIndex) => {
    add({
      look: 'cushion',
      shape: { kind: 'cylinder', radius: CUSHION_RADIUS, halfHeight: CUSHION_HALF_HEIGHT },
      moves: true,
      variant: cushionIndex,
      getPose: (courseTime, state) => {
        const drop = getCushionDrop(courseTime - state.cushionTouches[cushionIndex]!);
        if (drop === null) return null;
        return {
          position: createVector(cushion.x, cushion.height - CUSHION_HALF_HEIGHT + drop, -cushion.distance),
          rotation: NO_ROTATION,
        };
      },
    });
  });

  // Kurbelbrücke
  addFloor('checkpoint', 131, BRIDGE_START, 13);
  PLATES.forEach((plate, plateIndex) => {
    addStatic('plate', { kind: 'cylinder', radius: PLATE_RADIUS, halfHeight: 0.07 }, createVector(plate.x, 0.07, -plate.distance), { variant: plateIndex });
  });
  const partLength = BRIDGE_LENGTH / BRIDGE_PARTS;
  for (let part = 0; part < BRIDGE_PARTS; part++) {
    add({
      look: 'bridge',
      shape: { kind: 'box', half: createVector(2.1, 0.25, partLength / 2) },
      moves: true,
      variant: part,
      getPose: (courseTime, state) => {
        const progress = getBridgeProgress(state.bridge, courseTime);
        const way = Math.min(progress * BRIDGE_LENGTH, (part + 1) * partLength);
        // Pushed in, the parts lie under the platform and do not disturb it.
        const depth = way < 0.01 ? -1.3 : -0.27 - part * 0.012;
        return { position: createVector(0, depth, -(BRIDGE_START - partLength / 2 + way)), rotation: NO_ROTATION };
      },
    });
  }

  // Windgasse
  addFloor('deck', 158, 162, 13);
  for (const x of [-4.4, 0, 4.4]) {
    addFloor('beam', 162, 172, 2, { variant: 0 }, x);
    addFloor('beam', 175, 185, 2, { variant: 1 }, x);
  }
  addFloor('deck', 172, 175, 13);
  for (const x of [-6, -2.2, 2.2, 6]) addBlock('windbreak', x, 173.5, createVector(0.5, 1.7, 1.6));
  addFloor('checkpoint', 185, 190, 13);

  // Reifenhang
  const rampLength = Math.hypot(RAMP_END - RAMP_START, RAMP_HEIGHT);
  const rampAngle = Math.atan2(RAMP_HEIGHT, RAMP_END - RAMP_START);
  const rampRotation = rotateAroundX(rampAngle);
  addStatic(
    'ramp',
    { kind: 'box', half: createVector(6, 0.6, rampLength / 2) },
    createVector(0, RAMP_HEIGHT / 2 - 0.6 * Math.cos(rampAngle), -(RAMP_START + RAMP_END) / 2 - 0.6 * Math.sin(rampAngle)),
    {},
    rampRotation,
  );
  for (const [x, distance] of [[-3, 203], [3, 203], [0, 212], [-3, 220], [3, 220]] as const) {
    addStatic('post', { kind: 'cylinder', radius: 0.32, halfHeight: 1.1 }, createVector(x, getRampHeight(distance) + 0.8, -distance));
  }
  const tyreRadius = 0.8;
  const tyreSpeed = 8.2;
  const tyreLoop = 58;
  const tyreTurned = rotateAroundZ(Math.PI / 2);
  for (let lane = 0; lane < 4; lane++) {
    for (let tyre = 0; tyre < 2; tyre++) {
      const variant = lane * 2 + tyre;
      add({
        look: 'tyre',
        shape: { kind: 'cylinder', radius: tyreRadius, halfHeight: 0.55 },
        moves: true,
        knock: 6,
        variant,
        getPose: (courseTime) => {
          const totalWay = courseTime * tyreSpeed + tyre * (tyreLoop / 2) + lane * 11.7 + hashNumber(variant) * 5;
          const round = Math.floor(totalWay / tyreLoop);
          // Some rounds stay empty, so that no lane has a rhythm to learn by heart.
          if (hashNumber(round * 31 + variant * 7) < 0.3) return null;
          const way = totalWay - round * tyreLoop;
          const dropWay = 5;
          const onRamp = way - dropWay;
          const beyondEnd = Math.max(0, onRamp - (rampLength - 1.5)) / tyreSpeed;
          const fallingIn = 5 * (1 - Math.min(1, way / dropWay) ** 2);
          const drop = 13 * beyondEnd ** 2;
          if (drop > 14) return null;
          const distance = RAMP_END - 1.5 - Math.max(0, onRamp) * Math.cos(rampAngle);
          return {
            position: createVector(
              (lane - 1.5) * 3,
              Math.max(0, getRampHeight(Math.max(distance, RAMP_START))) + tyreRadius / Math.cos(rampAngle) + fallingIn - drop,
              -distance,
            ),
            rotation: combineRotations(rotateAroundX(Math.max(0, onRamp) / tyreRadius), tyreTurned),
          };
        },
      });
    }
  }

  // Finish
  addFloor('finish', RAMP_END, COURSE_END, 15, {}, 0, RAMP_HEIGHT);
  for (const side of [-1, 1]) addBlock('rail', side * 7.2, (RAMP_END + COURSE_END) / 2, createVector(0.6, 0.9, COURSE_END - RAMP_END), RAMP_HEIGHT);
  addBlock('rail', 0, COURSE_END - 0.3, createVector(15, 0.9, 0.6), RAMP_HEIGHT);
  return solids;
}

export function getRampHeight(distance: number): number {
  return clamp((distance - RAMP_START) / (RAMP_END - RAMP_START), 0, 1) * RAMP_HEIGHT;
}

export const SOLIDS: readonly Solid[] = buildSolids();

/** The solids by stretches of the course, so that a pilot is only compared with what is close. */
const STRETCH_LENGTH = 8;
const stretches = new Map<number, Solid[]>();
for (const solid of SOLIDS) {
  const pose = solid.getPose(-1, createCourseState());
  const isWandering = solid.look === 'tyre';
  const center = isWandering ? (RAMP_START + RAMP_END) / 2 : -(pose?.position.z ?? 0);
  const isBridge = solid.look === 'bridge';
  const reach = isWandering ? 24 : solid.reach + (isBridge ? BRIDGE_LENGTH : 0);
  for (let stretch = Math.floor((center - reach - 3) / STRETCH_LENGTH); stretch <= Math.floor((center + reach + 3) / STRETCH_LENGTH); stretch++) {
    const list = stretches.get(stretch) ?? [];
    list.push(solid);
    stretches.set(stretch, list);
  }
}

export function findSolidsNear(distance: number): readonly Solid[] {
  return stretches.get(Math.floor(distance / STRETCH_LENGTH)) ?? [];
}

/** Whether there is something to stand on at most one step below the point. */
export function hasFloor(point: Vec3, courseTime: number, state: CourseState): boolean {
  for (const solid of findSolidsNear(-point.z)) {
    if (solid.knock > 0) continue;
    const pose = solid.getPose(courseTime, state);
    if (!pose) continue;
    const local = toLocal({ x: point.x, y: point.y - 0.3, z: point.z }, pose);
    const { shape } = solid;
    const isAbove = shape.kind === 'box'
      ? Math.abs(local.x) < shape.half.x && Math.abs(local.z) < shape.half.z && Math.abs(local.y) < shape.half.y + 0.4
      : Math.hypot(local.x, local.z) < shape.radius && Math.abs(local.y) < shape.halfHeight + 0.4;
    if (isAbove) return true;
  }
  return false;
}
