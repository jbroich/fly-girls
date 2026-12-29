import {
  NO_ROTATION,
  clamp,
  combineRotations,
  createVector,
  hashNumber,
  rotateAroundX,
  rotateAroundY,
  rotateAroundZ,
  rotateBack,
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
  | 'cushion' | 'plate' | 'bridge' | 'beam' | 'windbreak' | 'ramp' | 'tyre' | 'post' | 'spring' | 'mailbag';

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

/** Everybody waits behind this line for the start signal. */
export const START_LINE = 4.4;
/** The narrow ways through the wind. */
export const BEAMS: readonly number[] = [-3.2, 0, 3.2];
export const COURSE_NAME = 'Morgenflug';
export const FALL_HEIGHT = -11;
export const FINISH_DISTANCE = 141;
export const COURSE_END = 151;
export const RAMP_START = 118.3;
export const RAMP_END = 138.5;
export const RAMP_HEIGHT = 6;
export const BRIDGE_START = 84;
export const BRIDGE_LENGTH = 10;
const BRIDGE_PARTS = 4;
export const BELT_COUNT = 3;
const BELT_START = 34.8;
const BELT_DEPTH = 3.6;
const BELT_STRIP = 1.2;
export const BELT_HALF_WIDTH = 5;

export const CHECKPOINTS: readonly Checkpoint[] = [
  { distance: 0, height: 0, name: 'Hangar' },
  { distance: 31, height: 0, name: 'Propellergasse geschafft' },
  { distance: 52.6, height: 0, name: 'Gepäckband geschafft' },
  { distance: 78, height: 0, name: 'Wolkenkissen geschafft' },
  { distance: 115, height: 0, name: 'Windgasse geschafft' },
];

export interface Section {
  from: number;
  to: number;
  name: string;
  hint: string;
}

export const SECTIONS: readonly Section[] = [
  { from: 8, to: 29, name: 'Propellergasse', hint: 'Spring über die Blätter' },
  { from: 34, to: 50, name: 'Gepäckband', hint: 'Die Bänder ziehen dich zur Seite' },
  { from: 55, to: 74, name: 'Wolkenkissen', hint: 'Jedes Kissen trägt nur kurz' },
  { from: 76, to: 83, name: 'Kurbelbrücke', hint: 'Stellt euch zusammen auf die Platten' },
  { from: 86, to: 94, name: 'Postsäcke', hint: 'Warte, bis der Sack vorbei ist' },
  { from: 95, to: 113, name: 'Windgasse', hint: 'Lehn dich gegen die Böen' },
  { from: 117, to: 138, name: 'Reifenhang', hint: 'Ausweichen oder drüberspringen' },
];

/** Three pilots per row and four rows, everybody has the same view of the first obstacle. */
export function getSpawn(checkpointIndex: number, place: number): Vec3 {
  const checkpoint = CHECKPOINTS[checkpointIndex]!;
  const column = place % 4;
  const row = Math.floor(place / 4) % 3;
  const spread = checkpointIndex === 0 ? 2.1 : 1.7;
  const depth = checkpointIndex === 0 ? 1.9 : 0.95;
  return createVector(
    (column - 1.5) * spread,
    checkpoint.height,
    -(checkpoint.distance + (checkpointIndex === 0 ? 2.4 : 0.6) - row * depth),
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

/**
 * The course gets wilder: within two minutes, obstacles become half as fast again.
 * This is the time they have experienced, so that they speed up without ever jumping.
 */
const WILD_AFTER = 120;
const WILD_EXTRA = 0.5;
export function getObstacleTime(courseTime: number): number {
  const ramp = clamp(courseTime, 0, WILD_AFTER);
  return courseTime + (WILD_EXTRA * ramp ** 2) / (2 * WILD_AFTER) + WILD_EXTRA * Math.max(0, courseTime - WILD_AFTER);
}

// ---------------------------------------------------------------- Mailbags

/** Heavy bags that swing across the bridge. */
export interface Mailbag {
  distance: number;
  speed: number;
  offset: number;
}
export const MAILBAGS: readonly Mailbag[] = [
  { distance: 87, speed: 1.45, offset: 0 },
  { distance: 91.3, speed: 1.7, offset: 1.6 },
];
export const MAILBAG_PIVOT = 9.6;
export const MAILBAG_ROPE = 8.1;
const MAILBAG_SWING = 0.55;

export function getMailbagAngle(mailbag: Mailbag, courseTime: number): number {
  return MAILBAG_SWING * Math.sin(getObstacleTime(courseTime) * mailbag.speed + mailbag.offset);
}

// ---------------------------------------------------------------- Springs

export const SPRINGS: readonly { x: number; distance: number }[] = [
  { x: -3.9, distance: 32.4 },
  { x: 3.9, distance: 32.4 },
  { x: -3.8, distance: 116 },
  { x: 3.8, distance: 116 },
];

// ---------------------------------------------------------------- Cushions

export interface Cushion {
  x: number;
  distance: number;
  height: number;
}

const CUSHION_ROWS = 5;
export const CUSHION_RADIUS = 1.4;
const CUSHION_HALF_HEIGHT = 0.45;
/** How long a cushion carries after the first touch, is gone, and needs to come back. */
export const CUSHION_CARRY = 1.25;
const CUSHION_GONE = 2.3;
const CUSHION_BACK = 3.5;

export const CUSHIONS: readonly Cushion[] = Array.from({ length: CUSHION_ROWS }, (_, row) => {
  const columns = row % 2 === 0 ? [-3.2, 0, 3.2] : [-1.65, 1.65];
  return columns.map((x) => ({
    x,
    distance: 57.7 + row * 3.95,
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
  { x: -3.7, distance: 81.8 },
  { x: 3.7, distance: 81.8 },
  { x: -3.7, distance: 79 },
  { x: 3.7, distance: 79 },
];
export const PLATE_RADIUS = 1.15;

export function findPlate(position: Vec3): number {
  if (position.y < -0.5 || position.y > 2.5) return -1;
  return PLATES.findIndex((plate) => Math.hypot(position.x - plate.x, position.z + plate.distance) < PLATE_RADIUS + 0.2);
}

/** Every number of players gets the bridge out: a third of the group, at most four, work at full speed. */
export function getBridgeRate(occupiedPlates: number, groupSize: number): number {
  const crew = clamp(Math.ceil(groupSize / 3), 1, PLATES.length);
  return Math.min(1, occupiedPlates / crew) / 3.5;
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
  { from: 96.2, to: 103.5, direction: 1, offset: 0 },
  { from: 106, to: 113.3, direction: -1, offset: 2.1 },
];
const WIND_PERIOD = 4.4;
export const WIND_SPEED = 3.3;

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
  addFloor('runway', -7, 8, 12);
  for (const side of [-1, 1]) addBlock('rail', side * 5.7, 0.5, createVector(0.6, 0.9, 14.4));
  addBlock('rail', 0, -6.7, createVector(12, 0.9, 0.6));
  const barrierPose: Pose = { position: createVector(0, 0.8, -START_LINE), rotation: NO_ROTATION };
  add({
    look: 'barrier',
    shape: { kind: 'box', half: createVector(5.4, 0.8, 0.25) },
    getPose: (courseTime) => (courseTime < 0 ? barrierPose : null),
  });

  // Propellergasse
  addFloor('deck', 8, 29, 10.5);
  const propellers = [
    { x: -1.5, distance: 12.6, speed: 1.25, halfLength: 3.7, blades: 1 },
    { x: 1.5, distance: 18.9, speed: -1.4, halfLength: 3.7, blades: 1 },
    { x: 0, distance: 25, speed: 0.95, halfLength: 4.6, blades: 2 },
  ];
  for (const propeller of propellers) {
    addStatic('hub', { kind: 'cylinder', radius: 0.65, halfHeight: 0.6 }, createVector(propeller.x, 0.6, -propeller.distance));
    for (let blade = 0; blade < propeller.blades; blade++) {
      const position = createVector(propeller.x, 0.5, -propeller.distance);
      add({
        look: 'propeller',
        shape: { kind: 'box', half: createVector(propeller.halfLength, 0.2, 0.26) },
        moves: true,
        knock: 6,
        variant: blade,
        getPose: (courseTime) => ({
          position,
          rotation: rotateAroundY(
            // Now faster, now slower: jumping by heart does not work.
            getObstacleTime(courseTime) * propeller.speed + 0.55 * Math.sin(courseTime * 0.9 + propeller.distance) + (blade * Math.PI) / 2,
          ),
        }),
      });
    }
  }
  addFloor('checkpoint', 29, 33.5, 10.5);

  // Gepäckband: belts across the course. Suitcases come out of a hatch and drop off at the other side.
  const beltEnd = BELT_START + BELT_STRIP * (BELT_COUNT + 1) + BELT_DEPTH * BELT_COUNT;
  for (let belt = 0; belt <= BELT_COUNT; belt++) {
    const stripStart = BELT_START + belt * (BELT_STRIP + BELT_DEPTH);
    addFloor('deck', stripStart, stripStart + BELT_STRIP, BELT_HALF_WIDTH * 2);
    if (belt === BELT_COUNT) break;
    const direction = belt % 2 === 0 ? 1 : -1;
    const speed = 1.9 + belt * 0.25;
    const beltStart = stripStart + BELT_STRIP;
    addFloor('belt', beltStart, beltStart + BELT_DEPTH, BELT_HALF_WIDTH * 2, { beltSpeed: direction * speed, variant: belt }, 0, -0.02);
    addBlock('hatch', -direction * (BELT_HALF_WIDTH + 0.3), beltStart + BELT_DEPTH / 2, createVector(1.6, 2.1, BELT_DEPTH - 0.2), 0, { variant: direction });
    const spacing = 6;
    const loop = spacing * 3;
    for (let suitcase = 0; suitcase < 3; suitcase++) {
      const variant = belt * 3 + suitcase;
      const half = createVector(0.55, 0.38 + 0.08 * hashNumber(variant), 0.75);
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
  addFloor('checkpoint', beltEnd, 55, 10.5);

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
  addFloor('checkpoint', 76, BRIDGE_START, 10.5);
  PLATES.forEach((plate, plateIndex) => {
    addStatic('plate', { kind: 'cylinder', radius: PLATE_RADIUS, halfHeight: 0.07 }, createVector(plate.x, 0.07, -plate.distance), { variant: plateIndex });
  });
  const partLength = BRIDGE_LENGTH / BRIDGE_PARTS;
  for (let part = 0; part < BRIDGE_PARTS; part++) {
    add({
      look: 'bridge',
      shape: { kind: 'box', half: createVector(2, 0.25, partLength / 2) },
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

  for (const mailbag of MAILBAGS) {
    add({
      look: 'mailbag',
      shape: { kind: 'cylinder', radius: 0.8, halfHeight: 0.85 },
      moves: true,
      knock: 6,
      getPose: (courseTime) => {
        const angle = getMailbagAngle(mailbag, courseTime);
        return {
          position: createVector(Math.sin(angle) * MAILBAG_ROPE, MAILBAG_PIVOT - Math.cos(angle) * MAILBAG_ROPE, -mailbag.distance),
          rotation: rotateAroundZ(angle),
        };
      },
    });
  }
  for (const spring of SPRINGS) {
    addStatic('spring', { kind: 'cylinder', radius: 1.05, halfHeight: 0.14 }, createVector(spring.x, 0.14, -spring.distance));
  }

  // Windgasse
  addFloor('deck', 94, 96.5, 10.5);
  for (const x of BEAMS) {
    addFloor('beam', 96.5, 103.5, 1.9, { variant: 0 }, x);
    addFloor('beam', 106, 113, 1.9, { variant: 1 }, x);
  }
  addFloor('deck', 103.5, 106, 10.5);
  for (const x of [-4.8, -1.6, 1.6, 4.8]) addBlock('windbreak', x, 104.75, createVector(0.45, 1.6, 1.3));
  addFloor('checkpoint', 113, 117.2, 10.5);

  // Reifenhang
  const rampLength = Math.hypot(RAMP_END - RAMP_START, RAMP_HEIGHT);
  const rampAngle = Math.atan2(RAMP_HEIGHT, RAMP_END - RAMP_START);
  const rampRotation = rotateAroundX(rampAngle);
  addStatic(
    'ramp',
    { kind: 'box', half: createVector(5.2, 0.6, rampLength / 2) },
    createVector(0, RAMP_HEIGHT / 2 - 0.6 * Math.cos(rampAngle), -(RAMP_START + RAMP_END) / 2 - 0.6 * Math.sin(rampAngle)),
    {},
    rampRotation,
  );
  for (const [x, distance] of [[-2.5, 124], [2.5, 124], [0, 129], [-2.5, 133.5], [2.5, 133.5]] as const) {
    addStatic('post', { kind: 'cylinder', radius: 0.28, halfHeight: 1 }, createVector(x, getRampHeight(distance) + 0.8, -distance));
  }
  const tyreRadius = 0.6;
  const tyreSpeed = 5;
  const tyreLoop = 34;
  const tyreTurned = rotateAroundZ(Math.PI / 2);
  for (let lane = 0; lane < 4; lane++) {
    for (let tyre = 0; tyre < 2; tyre++) {
      const variant = lane * 2 + tyre;
      add({
        look: 'tyre',
        shape: { kind: 'cylinder', radius: tyreRadius, halfHeight: 0.45 },
        moves: true,
        knock: 5,
        variant,
        getPose: (courseTime) => {
          const totalWay = getObstacleTime(courseTime) * tyreSpeed + tyre * (tyreLoop / 2) + lane * 7.3 + hashNumber(variant) * 5;
          const round = Math.floor(totalWay / tyreLoop);
          // Some rounds stay empty, so that no lane has a rhythm to learn by heart.
          if (hashNumber(round * 31 + variant * 7) < 0.3) return null;
          const way = totalWay - round * tyreLoop;
          const dropWay = 4;
          const onRamp = way - dropWay;
          const beyondEnd = Math.max(0, onRamp - (rampLength - 1.3)) / tyreSpeed;
          const fallingIn = 5 * (1 - Math.min(1, way / dropWay) ** 2);
          const drop = 13 * beyondEnd ** 2;
          if (drop > 14) return null;
          // Every second tyre comes down in leaps.
          const leap = tyre === 1 && onRamp > 0 && beyondEnd === 0 ? wrap(onRamp, 5) / 5 : 0;
          const leapHeight = 4 * 1.1 * leap * (1 - leap);
          const distance = RAMP_END - 1.5 - Math.max(0, onRamp) * Math.cos(rampAngle);
          return {
            position: createVector(
              (lane - 1.5) * 2.5,
              Math.max(0, getRampHeight(Math.max(distance, RAMP_START))) + tyreRadius / Math.cos(rampAngle) + fallingIn + leapHeight - drop,
              -distance,
            ),
            rotation: combineRotations(rotateAroundX(Math.max(0, onRamp) / tyreRadius), tyreTurned),
          };
        },
      });
    }
  }

  // Finish
  addFloor('finish', RAMP_END, COURSE_END, 12, {}, 0, RAMP_HEIGHT);
  for (const side of [-1, 1]) addBlock('rail', side * 5.7, (RAMP_END + COURSE_END) / 2, createVector(0.6, 0.9, COURSE_END - RAMP_END), RAMP_HEIGHT);
  addBlock('rail', 0, COURSE_END - 0.3, createVector(12, 0.9, 0.6), RAMP_HEIGHT);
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
  const reach = isWandering ? 13 : solid.reach + (isBridge ? BRIDGE_LENGTH : 0);
  for (let stretch = Math.floor((center - reach - 3) / STRETCH_LENGTH); stretch <= Math.floor((center + reach + 3) / STRETCH_LENGTH); stretch++) {
    const list = stretches.get(stretch) ?? [];
    list.push(solid);
    stretches.set(stretch, list);
  }
}

export function findSolidsNear(distance: number): readonly Solid[] {
  return stretches.get(Math.floor(distance / STRETCH_LENGTH)) ?? [];
}

export interface Floor {
  point: Vec3;
  rotation: Quaternion;
}

/** Where somebody at this point would land if she fell straight down. */
export function findFloor(point: Vec3, courseTime: number, state: CourseState): Floor | null {
  let floor: Floor | null = null;
  for (const solid of findSolidsNear(-point.z)) {
    if (solid.knock > 0) continue;
    const pose = solid.getPose(courseTime, state);
    if (!pose) continue;
    const local = toLocal(point, pose);
    const down = rotateBack({ x: 0, y: -1, z: 0 }, pose.rotation);
    if (down.y > -0.5) continue;
    const { shape } = solid;
    const depth = (local.y - (shape.kind === 'box' ? shape.half.y : shape.halfHeight)) / -down.y;
    const [x, z] = [local.x + down.x * depth, local.z + down.z * depth];
    const isAbove = shape.kind === 'box' ? Math.abs(x) <= shape.half.x && Math.abs(z) <= shape.half.z : Math.hypot(x, z) <= shape.radius;
    // A little above the point still counts, because feet sink in when landing.
    if (!isAbove || depth < -0.35 || (floor && point.y - depth <= floor.point.y)) continue;
    floor = { point: { x: point.x, y: point.y - depth, z: point.z }, rotation: pose.rotation };
  }
  return floor;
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
