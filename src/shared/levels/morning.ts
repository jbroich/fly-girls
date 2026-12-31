import {
  NO_ROTATION, clamp, combineRotations, createVector, hashNumber, mix, rotateAroundX, rotateAroundY, rotateAroundZ, smoothStep, wrap,
} from '../math.ts';
import type { Pose, Vec3 } from '../math.ts';
import { createLevelState } from '../level.ts';
import type { Checkpoint, Course, Level, LevelState, Section, Touchable } from '../level.ts';
import { sortByDistance } from '../stretches.ts';
import { SolidList } from '../solid.ts';
import type { Solid } from '../solid.ts';

/*
 * "Morgenflug", a race across an airfield at sunrise, wide enough for a hundred pilots.
 * The course runs along the negative z axis. `distance` is the way from the start line, so z = -distance.
 */

/** Everybody waits behind this line for the start signal. */
export const START_LINE = 4.4;
/** From the middle to the edge of the course. */
export const HALF_WIDTH = 8;

const PROPELLER_START = 8;
const DOOR_START = 35;
export const BELT_START = 58.5;
export const BELT_COUNT = 3;
const BELT_DEPTH = 3.6;
const BELT_STRIP = 1.2;
const LYING_SUITCASES = 4;
const WHEELED_SUITCASES = 3;
export const BELT_END = BELT_START + BELT_STRIP * (BELT_COUNT + 1) + BELT_DEPTH * BELT_COUNT;
const CUSHION_START = 78.5;
const CUSHION_END = 99.5;
const STAMP_START = 105;
const STAMP_END = 123.6;
export const BRIDGE_START = 128.6;
export const BRIDGE_LENGTH = 10;
export const BRIDGE_END = BRIDGE_START + BRIDGE_LENGTH;
export const BEAM_LENGTH = 7;
export const FIRST_BEAMS = BRIDGE_END + 2.5;
const BEAM_PAUSE = FIRST_BEAMS + BEAM_LENGTH;
export const SECOND_BEAMS = BEAM_PAUSE + 2.5;
export const BEAM_END = SECOND_BEAMS + BEAM_LENGTH;
export const RAMP_START = BEAM_END + 5.3;
export const RAMP_END = RAMP_START + 20.2;
export const RAMP_HEIGHT = 6;
export const CATAPULT_DISTANCE = RAMP_END + 7.4;
const CATAPULT_EDGE = CATAPULT_DISTANCE + 1.1;
export const FINISH_START = CATAPULT_EDGE + 8.4;
export const FINISH_HEIGHT = 4;
export const FINISH_DISTANCE = FINISH_START + 1.8;
export const COURSE_END = FINISH_START + 17.3;

export const CHECKPOINTS: readonly Checkpoint[] = [
  { distance: 0, height: 0, name: 'Hangar' },
  { distance: 32, height: 0, name: 'Propellergasse geschafft' },
  { distance: 55.5, height: 0, name: 'Hangartore geschafft' },
  { distance: BELT_END + 1.5, height: 0, name: 'Gepäckband geschafft' },
  { distance: CUSHION_END + 2, height: 0, name: 'Wolkenkissen geschafft' },
  { distance: STAMP_END + 1.6, height: 0, name: 'Stempelwerk geschafft' },
  { distance: BEAM_END + 1.6, height: 0, name: 'Windgasse geschafft' },
  { distance: RAMP_END + 1.5, height: RAMP_HEIGHT, name: 'Reifenhang geschafft' },
];

export const SECTIONS: readonly Section[] = [
  { from: PROPELLER_START, to: 30, name: 'Propellergasse', hint: 'Über die unteren Blätter springen, unter den blauen bleiben' },
  { from: DOOR_START, to: 54, name: 'Hangartore', hint: 'Attrappen schlagen zurück' },
  { from: BELT_START, to: BELT_END, name: 'Gepäckband', hint: 'Rollkoffer sind schneller als das Band' },
  { from: CUSHION_START, to: CUSHION_END, name: 'Wolkenkissen', hint: 'Jedes trägt nur kurz, manche treiben' },
  { from: STAMP_START, to: STAMP_END, name: 'Stempelwerk', hint: 'Achte auf den Abdruck, manche wandern' },
  { from: BRIDGE_START - 5, to: BRIDGE_END, name: 'Zugbrücken', hint: 'Sie fahren aus und wieder ein' },
  { from: BRIDGE_END, to: BEAM_END, name: 'Windgasse', hint: 'Die Böen kommen von beiden Seiten' },
  { from: RAMP_START, to: RAMP_END, name: 'Reifenhang', hint: 'Den großen Reifen musst du ausweichen' },
  { from: CATAPULT_DISTANCE - 2, to: FINISH_START, name: 'Katapulte', hint: 'Auf ein Katapult, dann gleiten' },
];

export function getCourseHeight(distance: number): number {
  if (distance > CATAPULT_EDGE) return mix(RAMP_HEIGHT, FINISH_HEIGHT, clamp((distance - CATAPULT_EDGE) / (FINISH_START - CATAPULT_EDGE), 0, 1));
  return clamp((distance - RAMP_START) / (RAMP_END - RAMP_START), 0, 1) * RAMP_HEIGHT;
}

export const START_COLUMNS = 10;

/** Ten pilots per row, everybody has the same view of the first obstacle. */
function getSpawn(checkpointIndex: number, place: number): Vec3 {
  const checkpoint = CHECKPOINTS[checkpointIndex]!;
  if (checkpointIndex === 0) {
    const row = Math.floor(place / START_COLUMNS);
    return createVector(((place % START_COLUMNS) - (START_COLUMNS - 1) / 2) * 1.45, 0, (row % 10) * 1.3 - 2.9);
  }
  // Closer together than at the start, because springs stand at the edges of some platforms.
  return createVector(((place % 8) - 3.5) * 0.95, checkpoint.height, -(checkpoint.distance + 0.6 - (Math.floor(place / 8) % 2)));
}

/**
 * The course gets wilder: shortly before the time is up, obstacles are two thirds faster.
 * This is the time they have experienced, so that they speed up without ever jumping.
 */
const WILD_AFTER = 60;
const WILD_EXTRA = 0.65;
export function getObstacleTime(courseTime: number): number {
  const ramp = clamp(courseTime, 0, WILD_AFTER);
  return courseTime + (WILD_EXTRA * ramp ** 2) / (2 * WILD_AFTER) + WILD_EXTRA * Math.max(0, courseTime - WILD_AFTER);
}

// ---------------------------------------------------------------- Propellers

/** Low blades have to be jumped over. A high one passes above everybody who stays on the ground, and only hits who jumps. */
const LOW_BLADE = 0.5;
export const HIGH_BLADE = 2.2;
/** Two hubs per row, so that nobody gets past without a blade. The ones in the middle turn on two floors. */
export const PROPELLERS = [
  { x: -4, distance: 13, speed: 1.2, halfLength: 3.7, blades: 1, height: LOW_BLADE },
  { x: 4, distance: 13, speed: -1.2, halfLength: 3.7, blades: 1, height: LOW_BLADE },
  { x: -4, distance: 19.8, speed: 1.35, halfLength: 3.7, blades: 1, height: LOW_BLADE },
  { x: -4, distance: 19.8, speed: -0.85, halfLength: 3.4, blades: 1, height: HIGH_BLADE },
  { x: 4, distance: 19.8, speed: -1.3, halfLength: 3.7, blades: 1, height: LOW_BLADE },
  { x: 4, distance: 19.8, speed: 0.95, halfLength: 3.4, blades: 1, height: HIGH_BLADE },
  { x: -4, distance: 26.6, speed: -1.05, halfLength: 3.7, blades: 2, height: LOW_BLADE },
  { x: 4, distance: 26.6, speed: 1, halfLength: 3.7, blades: 2, height: LOW_BLADE },
] as const;

// ---------------------------------------------------------------- Doors

export const DOOR_WALLS: readonly number[] = [DOOR_START + 4.5, DOOR_START + 10.5, DOOR_START + 16.5];
/** How many of the doors in each wall can be opened. */
const REAL_DOORS: readonly number[] = [2, 2, 1];
export const DOORS_PER_WALL = 6;
const DOOR_PITCH = 2.6;
export const DOOR_HALF = createVector(1.1, 1.35, 0.14);

export function getDoorX(door: number): number {
  return (door - (DOORS_PER_WALL - 1) / 2) * DOOR_PITCH;
}

let doorsFor = NaN;
let realDoors: readonly boolean[] = [];

/** Which doors only look like one is different in every round. Doors of all walls are counted one after the other. */
export function isRealDoor(door: number, seed: number): boolean {
  if (seed !== doorsFor) {
    doorsFor = seed;
    realDoors = DOOR_WALLS.flatMap((_, wall) => {
      const chances = Array.from({ length: DOORS_PER_WALL }, (_, index) => hashNumber(seed * 17 + wall * 101 + index * 7));
      const limit = [...chances].sort((first, second) => second - first)[REAL_DOORS[wall]! - 1]!;
      return chances.map((chance) => chance >= limit);
    });
  }
  return realDoors[door]!;
}

/** How far a dummy shoots out when somebody runs into it, and when it can do so again. */
const KICK_REACH = 1.05;
const KICK_SECONDS = 0.16;
const KICK_AGAIN = 1.5;
/** Afterwards it stays a little open, so that everybody else can see that there is no way. */
const DUMMY_GAP = 0.14;

/** How far a dummy stands out of its wall, in meters. */
export function getDoorKick(door: number, courseTime: number, state: LevelState): number {
  const touchedAt = state.touches[FIRST_DOOR + door]!;
  if (touchedAt === NEVER || isRealDoor(door, state.seed)) return 0;
  const age = courseTime - touchedAt;
  return DUMMY_GAP * smoothStep(0, KICK_SECONDS, age) + (KICK_REACH - DUMMY_GAP) * smoothStep(0, KICK_SECONDS, age) * (1 - smoothStep(0.5, 1.2, age));
}

// ---------------------------------------------------------------- Cushions

export interface Cushion {
  x: number;
  distance: number;
  height: number;
  row: number;
}

const CUSHION_ROWS = 5;
export const CUSHION_RADIUS = 1.35;
const CUSHION_HALF_HEIGHT = 0.45;
/** How long a cushion carries after the first touch, is gone, and needs to come back. */
export const CUSHION_CARRY = 1.8;
const CUSHION_GONE = 2.15;
const CUSHION_BACK = 2.2;
const NEVER = -1000;

export const CUSHIONS: readonly Cushion[] = Array.from({ length: CUSHION_ROWS }, (_, row) => {
  const count = row % 2 === 0 ? 6 : 5;
  return Array.from({ length: count }, (_, column) => ({
    x: (column - (count - 1) / 2) * 2.9,
    distance: CUSHION_START + 2.7 + row * 3.95,
    height: Math.sin(row * 1.1) * 0.35,
    row,
  }));
}).flat();

/** Every second row drifts from side to side. */
export function getCushionX(cushionIndex: number, courseTime: number): number {
  const { x, row } = CUSHIONS[cushionIndex]!;
  return row % 2 ? x + 0.9 * Math.sin(courseTime * 1.05 + row) : x;
}

export function isCushionReady(state: LevelState, cushionIndex: number, courseTime: number): boolean {
  const age = courseTime - state.touches[cushionIndex]!;
  return age < 0 || age > CUSHION_BACK;
}

/** Whether somebody who arrives then still finds something to stand on. */
export function isCushionThere(state: LevelState, cushionIndex: number, courseTime: number): boolean {
  const age = courseTime - state.touches[cushionIndex]!;
  return age < CUSHION_CARRY - 0.35 || age > CUSHION_BACK + 0.35;
}

function getCushionDrop(age: number): number | null {
  if (age < 0 || age >= CUSHION_BACK + 0.6) return 0;
  if (age < CUSHION_CARRY) return -0.28 * smoothStep(0, 0.15, age);
  if (age < CUSHION_GONE) return -0.28 - 14 * (age - CUSHION_CARRY) ** 2;
  if (age < CUSHION_BACK) return null;
  return -3 * (1 - smoothStep(CUSHION_BACK, CUSHION_BACK + 0.6, age));
}

/** Doors follow after the cushions in the list of touchable things. */
export const FIRST_DOOR = CUSHIONS.length;

const touchables: readonly Touchable[] = [
  ...CUSHIONS.map((cushion, index): Touchable => ({
    position: createVector(cushion.x, cushion.height, -cushion.distance), isFloor: true,
    isReady: (courseTime, state) => isCushionReady(state, index, courseTime),
  })),
  ...DOOR_WALLS.flatMap((distance, wall) => Array.from({ length: DOORS_PER_WALL }, (_, index): Touchable => {
    const door = wall * DOORS_PER_WALL + index;
    return {
      position: createVector(getDoorX(index), 0, -distance), isFloor: false,
      isReady: (courseTime, state) => {
        const touchedAt = state.touches[FIRST_DOOR + door]!;
        return touchedAt === NEVER || (!isRealDoor(door, state.seed) && courseTime - touchedAt > KICK_AGAIN);
      },
    };
  })),
];

// ---------------------------------------------------------------- Stamps

/** A rubber stamp as big as a car. It hangs up there, trembles, comes down and leaves its mark. */
export interface Stamp {
  /** Where it hangs in the middle of its way. */
  x: number;
  /** How far it wanders to both sides on its rail. */
  sway: number;
  distance: number;
  offset: number;
}
export const STAMP_HALF = 2.2;
const STAMP_LIFT = 4.6;
const STAMP_PERIOD = 2.8;
const STAMP_TREMBLES = 0.85;
const STAMP_FALLS = 1.3;
const STAMP_HITS = 1.42;
const STAMP_RISES = 1.95;
export const STAMPS: readonly Stamp[] = [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => ({
  x: (column - 1) * 5.2, sway: row * (row % 2 ? 1.5 : -0.95), distance: STAMP_START + 3.5 + row * 5.8, offset: (row * 1.1 + column * 0.95) % STAMP_PERIOD,
})));

function getStampPhase(stamp: Stamp, courseTime: number): number {
  return wrap(getObstacleTime(courseTime) + stamp.offset, STAMP_PERIOD);
}

/** A whole row wanders together, so there is always the same room between its stamps. */
export function getStampX({ x, sway }: Stamp, courseTime: number): number {
  return x + sway * Math.sin(courseTime * 0.95);
}

export function getStampHeight(stamp: Stamp, courseTime: number): number {
  const phase = getStampPhase(stamp, courseTime);
  if (phase < STAMP_FALLS) return STAMP_LIFT;
  if (phase < STAMP_HITS) return STAMP_LIFT * (1 - ((phase - STAMP_FALLS) / (STAMP_HITS - STAMP_FALLS)) ** 2);
  return STAMP_LIFT * smoothStep(STAMP_RISES, STAMP_PERIOD, phase);
}

/** Whether it is about to come down, which everybody can see. */
export function isStampTrembling(stamp: Stamp, courseTime: number): boolean {
  const phase = getStampPhase(stamp, courseTime);
  return phase > STAMP_TREMBLES && phase < STAMP_FALLS;
}

/** Whether nobody is hit who is below it from now on for so many seconds. */
export function isStampSafe(stamp: Stamp, courseTime: number, seconds: number): boolean {
  for (let ahead = 0; ahead <= seconds; ahead += 0.1) if (getStampHeight(stamp, courseTime + ahead) < 2.2) return false;
  return true;
}

function getStampBlast(point: Vec3, courseTime: number, seconds: number): Vec3 | null {
  if (point.y > 2.5 || point.y < -1) return null;
  for (const stamp of STAMPS) {
    const away = { x: point.x - getStampX(stamp, courseTime), z: point.z + stamp.distance };
    if (Math.abs(away.x) > STAMP_HALF + 0.25 || Math.abs(away.z) > STAMP_HALF + 0.25) continue;
    const phase = getStampPhase(stamp, courseTime);
    if (phase < STAMP_HITS || getStampPhase(stamp, courseTime - seconds) >= STAMP_HITS) continue;
    // Squeezed out at the closest side
    return Math.abs(away.x) > Math.abs(away.z) ? { x: Math.sign(away.x) * 8, y: 5, z: 0 } : { x: 0, y: 5, z: (Math.sign(away.z) || 1) * 8 };
  }
  return null;
}

// ---------------------------------------------------------------- Drawbridges

const BRIDGE_PARTS = 4;
const BRIDGE_PERIOD = 7;
export const BRIDGE_HALF_WIDTH = 1.75;
/** Three bridges beside each other. They come out one after the other. */
export const BRIDGES: readonly { x: number; offset: number }[] = [{ x: -5.2, offset: 0 }, { x: 0, offset: 2.4 }, { x: 5.2, offset: 4.7 }];

/** From 0, pushed in, to 1, all the way across. */
export function getBridgeProgress(bridge: number, courseTime: number): number {
  const phase = wrap(courseTime + BRIDGES[bridge]!.offset, BRIDGE_PERIOD);
  return smoothStep(0.4, 1.7, phase) * (1 - smoothStep(5.2, 6.4, phase));
}

/** Whether somebody who steps onto the bridge now gets across. */
export function isBridgeSafe(bridge: number, courseTime: number): boolean {
  const phase = wrap(courseTime + BRIDGES[bridge]!.offset, BRIDGE_PERIOD);
  return phase > 1.6 && phase < 3.9;
}

/** Heavy bags that swing across all three bridges. */
export interface Mailbag {
  distance: number;
  speed: number;
  offset: number;
}
export const MAILBAGS: readonly Mailbag[] = [
  { distance: BRIDGE_START + 2.3, speed: 1.05, offset: 0 },
  { distance: BRIDGE_START + 5.1, speed: 1.3, offset: 1.6 },
  { distance: BRIDGE_START + 7.9, speed: 1.16, offset: 3.7 },
];
export const MAILBAG_PIVOT = 12;
export const MAILBAG_ROPE = 10.5;
const MAILBAG_SWING = 0.72;

export function getMailbagAngle(mailbag: Mailbag, courseTime: number): number {
  return MAILBAG_SWING * Math.sin(getObstacleTime(courseTime) * mailbag.speed + mailbag.offset);
}

// ---------------------------------------------------------------- Wind

/** The narrow ways through the wind. */
export const BEAMS: readonly number[] = [-6.4, -3.2, 0, 3.2, 6.4];

export interface WindZone {
  from: number;
  to: number;
  offset: number;
}

export const WIND_ZONES: readonly WindZone[] = [
  { from: FIRST_BEAMS - 0.3, to: FIRST_BEAMS + BEAM_LENGTH, offset: 0 },
  { from: SECOND_BEAMS, to: BEAM_END + 0.3, offset: 2.1 },
];
const WIND_PERIOD = 4.4;
export const WIND_SPEED = 3.6;

/** Strength from 0 to 1. The fans need more than half a second to start, which is the warning. */
export function getGust(zone: WindZone, courseTime: number): number {
  const phase = wrap(courseTime + zone.offset, WIND_PERIOD);
  return smoothStep(1.5, 2.3, phase) * (1 - smoothStep(3.7, 4.2, phase));
}

/** Where a gust blows to, 1 is to the right. Nobody knows before the fans start. */
export function getGustDirection(zone: WindZone, courseTime: number): 1 | -1 {
  return hashNumber(Math.floor((courseTime + zone.offset) / WIND_PERIOD) * 13 + zone.from) > 0.5 ? 1 : -1;
}

function getWind(point: Vec3, courseTime: number): { x: number; z: number } {
  const distance = -point.z;
  for (const zone of WIND_ZONES) {
    if (distance > zone.from && distance < zone.to && point.y > -3) return { x: getGustDirection(zone, courseTime) * WIND_SPEED * getGust(zone, courseTime), z: 0 };
  }
  return { x: 0, z: 0 };
}

// ---------------------------------------------------------------- Springs

/** Whoever dares to step on one saves a part of the way. */
export const SPRINGS: readonly { x: number; distance: number }[] = [56.8, BELT_END + 2.7, BEAM_END + 3]
  .flatMap((distance) => [-6.7, 6.7].map((x) => ({ x, distance })));
/** Everybody has to use one of these to get across the last gap. */
export const CATAPULTS: readonly number[] = [-6.3, -3.15, 0, 3.15, 6.3];

// ---------------------------------------------------------------- Islands

/** The islands that carry the course. `width` and `depth` lead from the middle to the edge. In front of a gap, none of them sticks out. */
export interface Island {
  distance: number;
  width: number;
  depth: number;
  top: number;
}
export const ISLANDS: readonly Island[] = ([
  [-2, 13, 15, 0], [19, 11.5, 11, 0], [46, 12, 14, 0], [75.6, 11, 2.8, 0], [102.8, 11, 3.6, 0], [116, 11.5, 11, 0], [160.2, 11, 2.7, 0], [187.4, 11, 4.2, RAMP_HEIGHT],
  [FINISH_START + 9, 12.5, 10.5, FINISH_HEIGHT],
] as const).map(([distance, width, depth, top]) => ({ distance, width, depth, top }));
/** The lawn lies a small step below the course. Whoever falls off lands there and jumps up again. */
export const LAWN_DROP = 0.55;
const HEDGE_DEPTH = 0.9;
/** Higher than anybody can jump from the course. */
const HEDGE_TOP = 2.1;

/** From the middle of the course to the edge of the lawn, or 0 where there is none. */
export function getLawnReach(distance: number): number {
  return Math.max(0, ...ISLANDS.map((island) => island.width * Math.sqrt(Math.max(0, 1 - ((distance - island.distance) / island.depth) ** 2))));
}

// ---------------------------------------------------------------- Solids

export const TYRE_LANES = 6;
export function getTyreLaneX(lane: number): number {
  return (lane - (TYRE_LANES - 1) / 2) * 2.5;
}

function buildSolids(): readonly Solid[] {
  const list = new SolidList();
  const width = HALF_WIDTH * 2;

  for (const { distance, width: lawnWidth, depth, top } of ISLANDS) {
    list.addStatic('lawn', { kind: 'cylinder', radius: lawnWidth, halfHeight: 0.5, stretch: depth / lawnWidth }, createVector(0, top - LAWN_DROP - 0.5, -distance));
  }
  // Hedges, so that nobody runs around an obstacle on the lawn
  for (const distance of new Set([...PROPELLERS, ...STAMPS].map((obstacle) => obstacle.distance).concat(DOOR_WALLS))) {
    const reach = getLawnReach(distance) + 0.5 - HALF_WIDTH;
    if (reach < 0.8) continue;
    for (const side of [-1, 1]) list.addBlock('hedge', side * (HALF_WIDTH + reach / 2), distance, createVector(reach, HEDGE_TOP + LAWN_DROP, HEDGE_DEPTH), -LAWN_DROP);
  }

  // Hangar with the starting gate, which disappears with the start signal.
  list.addFloor('runway', -14, PROPELLER_START, width);
  for (const side of [-1, 1]) list.addBlock('rail', side * (HALF_WIDTH - 0.3), -3, createVector(0.6, 0.9, 21.4));
  list.addBlock('rail', 0, -13.7, createVector(width, 0.9, 0.6));
  const barrierPose: Pose = { position: createVector(0, 0.8, -START_LINE), rotation: NO_ROTATION };
  list.add({
    look: 'barrier',
    shape: { kind: 'box', half: createVector(HALF_WIDTH - 0.6, 0.8, 0.25) },
    getPose: (courseTime) => (courseTime < 0 ? barrierPose : null),
  });

  // Propellergasse
  list.addFloor('deck', PROPELLER_START, 30, width);
  for (const propeller of PROPELLERS) {
    if (propeller.height === LOW_BLADE) {
      const top = PROPELLERS.some(({ x, distance, height }) => height === HIGH_BLADE && x === propeller.x && distance === propeller.distance) ? HIGH_BLADE + 0.3 : 1.2;
      list.addStatic('hub', { kind: 'cylinder', radius: 0.65, halfHeight: top / 2 }, createVector(propeller.x, top / 2, -propeller.distance));
    }
    for (let blade = 0; blade < propeller.blades; blade++) {
      const position = createVector(propeller.x, propeller.height, -propeller.distance);
      list.add({
        look: 'propeller',
        shape: { kind: 'box', half: createVector(propeller.halfLength, 0.2, 0.26) },
        moves: true,
        knock: 6,
        variant: propeller.height === HIGH_BLADE ? 2 : blade,
        getPose: (courseTime) => ({
          position,
          rotation: rotateAroundY(
            // Now faster, now slower: jumping by heart does not work.
            getObstacleTime(courseTime) * propeller.speed + 0.55 * Math.sin(courseTime * 0.9 + propeller.distance + propeller.x + propeller.height) + (blade * Math.PI) / 2,
          ),
        }),
      });
    }
  }
  list.addFloor('checkpoint', 30, DOOR_START, width);

  // Hangartore: three walls of doors. Some burst open, others are only painted on.
  list.addFloor('deck', DOOR_START, 54, width);
  DOOR_WALLS.forEach((distance, wall) => {
    list.addBlock('wall', 0, distance, createVector(width, 1.3, 0.7), DOOR_HALF.y * 2, { variant: wall });
    for (let pillar = 0; pillar <= DOORS_PER_WALL; pillar++) list.addBlock('wall', getDoorX(pillar) - DOOR_PITCH / 2, distance, createVector(0.4, DOOR_HALF.y * 2, 0.7), 0, { variant: wall });
    for (let index = 0; index < DOORS_PER_WALL; index++) {
      const door = wall * DOORS_PER_WALL + index;
      const pose: Pose = { position: createVector(getDoorX(index), DOOR_HALF.y, -distance), rotation: NO_ROTATION };
      list.add({
        look: 'door',
        shape: { kind: 'box', half: DOOR_HALF },
        moves: true,
        bounce: 3.5,
        knock: 1.5,
        touchable: FIRST_DOOR + door,
        variant: door,
        getPose: (courseTime, state) => {
          if (state.touches[FIRST_DOOR + door] === NEVER) return pose;
          if (isRealDoor(door, state.seed)) return null;
          return { position: { ...pose.position, z: getDoorKick(door, courseTime, state) - distance }, rotation: NO_ROTATION };
        },
      });
    }
  });
  list.addFloor('checkpoint', 54, BELT_START, width);

  // Gepäckband: belts across the course. Suitcases come out of a hatch and drop off at the other side.
  for (let belt = 0; belt <= BELT_COUNT; belt++) {
    const stripStart = BELT_START + belt * (BELT_STRIP + BELT_DEPTH);
    list.addFloor('deck', stripStart, stripStart + BELT_STRIP, width);
    if (belt === BELT_COUNT) break;
    const direction = belt % 2 === 0 ? 1 : -1;
    const speed = 2.9 + belt * 0.4;
    const beltStart = stripStart + BELT_STRIP;
    list.addFloor('belt', beltStart, beltStart + BELT_DEPTH, width, { beltSpeed: direction * speed, variant: belt }, 0, -0.02);
    list.addBlock('hatch', -direction * (HALF_WIDTH + 0.3), beltStart + BELT_DEPTH / 2, createVector(1.6, 2.1, BELT_DEPTH - 0.2), 0, { variant: direction });
    // One lane for those that lie on the belt, and one for tall ones on wheels that overtake them.
    const wheeledLane = belt % 2 ? -0.95 : 0.95;
    for (let suitcase = 0; suitcase < LYING_SUITCASES + WHEELED_SUITCASES; suitcase++) {
      const isWheeled = suitcase >= LYING_SUITCASES;
      const count = isWheeled ? WHEELED_SUITCASES : LYING_SUITCASES;
      const spacing = isWheeled ? 7.6 : 5.6;
      const pace = isWheeled ? speed + 2.4 : speed;
      const variant = belt * (LYING_SUITCASES + WHEELED_SUITCASES) + suitcase;
      const half = isWheeled ? createVector(0.6, 1, 0.62) : createVector(0.55, 0.38 + 0.08 * hashNumber(variant), 0.7);
      const distance = beltStart + BELT_DEPTH / 2 + (isWheeled ? wheeledLane : -wheeledLane);
      list.add({
        look: 'suitcase',
        shape: { kind: 'box', half },
        moves: true,
        knock: isWheeled ? 3 : 1.6,
        variant,
        getPose: (courseTime) => {
          const way = wrap(courseTime * pace + (suitcase % LYING_SUITCASES) * spacing + belt * 2.3, spacing * count);
          const beyondEdge = Math.max(0, way - width - 0.5) / pace;
          const drop = 11 * beyondEdge ** 2;
          if (drop > 14) return null;
          return {
            position: createVector(direction * (way - HALF_WIDTH - 0.1), half.y - 0.02 - drop, -distance),
            rotation: rotateAroundZ(-direction * Math.min(beyondEdge * 1.6, 2)),
          };
        },
      });
    }
  }
  list.addFloor('checkpoint', BELT_END, CUSHION_START, width);

  // Wolkenkissen
  CUSHIONS.forEach((cushion, cushionIndex) => {
    list.add({
      look: 'cushion',
      shape: { kind: 'cylinder', radius: CUSHION_RADIUS, halfHeight: CUSHION_HALF_HEIGHT },
      moves: true,
      touchable: cushionIndex,
      variant: cushionIndex,
      getPose: (courseTime, state) => {
        const drop = getCushionDrop(courseTime - state.touches[cushionIndex]!);
        if (drop === null) return null;
        return {
          position: createVector(getCushionX(cushionIndex, courseTime), cushion.height - CUSHION_HALF_HEIGHT + drop, -cushion.distance),
          rotation: NO_ROTATION,
        };
      },
    });
  });
  list.addFloor('checkpoint', CUSHION_END, STAMP_START, width);

  // Stempelwerk. Only a stamp that is down is in the way. It reaches below the floor, so that whoever was under it leaves to the side.
  list.addFloor('deck', STAMP_START, STAMP_END, width);
  STAMPS.forEach((stamp, variant) => {
    list.add({
      look: 'stamp',
      shape: { kind: 'box', half: createVector(STAMP_HALF, 5, STAMP_HALF) },
      moves: true,
      variant,
      getPose: (courseTime) => {
        const height = getStampHeight(stamp, courseTime);
        if (height > 1.7 || getStampPhase(stamp, courseTime) < STAMP_HITS) return null;
        return { position: createVector(getStampX(stamp, courseTime), height + 1.5, -stamp.distance), rotation: NO_ROTATION };
      },
    });
  });

  // Zugbrücken
  list.addFloor('checkpoint', STAMP_END, BRIDGE_START, width);
  const partLength = BRIDGE_LENGTH / BRIDGE_PARTS;
  BRIDGES.forEach(({ x }, bridge) => {
    for (let part = 0; part < BRIDGE_PARTS; part++) {
      list.add({
        look: 'bridge',
        shape: { kind: 'box', half: createVector(BRIDGE_HALF_WIDTH, 0.25, partLength / 2) },
        moves: true,
        variant: part,
        getPose: (courseTime) => {
          const progress = getBridgeProgress(bridge, courseTime);
          const way = Math.min(progress * BRIDGE_LENGTH, (part + 1) * partLength);
          // Pushed in, the parts lie under the platform and do not disturb it.
          const depth = way < 0.01 ? -1.3 : -0.27 - part * 0.012;
          return { position: createVector(x, depth, -(BRIDGE_START - partLength / 2 + way)), rotation: NO_ROTATION };
        },
      });
    }
  });
  for (const mailbag of MAILBAGS) {
    list.add({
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

  // Windgasse
  list.addFloor('deck', BRIDGE_END, FIRST_BEAMS, width);
  for (const x of BEAMS) {
    list.addFloor('beam', FIRST_BEAMS, BEAM_PAUSE, 1.9, { variant: 0 }, x);
    list.addFloor('beam', SECOND_BEAMS, BEAM_END, 1.6, { variant: 1 }, x);
  }
  list.addFloor('deck', BEAM_PAUSE, SECOND_BEAMS, width);
  for (const x of [-4.8, -1.6, 1.6, 4.8]) list.addBlock('windbreak', x, (BEAM_PAUSE + SECOND_BEAMS) / 2, createVector(0.45, 1.6, 1.3));
  list.addFloor('checkpoint', BEAM_END, RAMP_START - 1.1, width);
  for (const spring of SPRINGS) {
    list.addStatic('spring', { kind: 'cylinder', radius: 1.05, halfHeight: 0.14 }, createVector(spring.x, 0.14, -spring.distance), { launch: { up: 14.5, forward: 8.5 } });
  }

  // Reifenhang
  const rampLength = Math.hypot(RAMP_END - RAMP_START, RAMP_HEIGHT);
  const rampAngle = Math.atan2(RAMP_HEIGHT, RAMP_END - RAMP_START);
  list.addStatic(
    'ramp',
    { kind: 'box', half: createVector(HALF_WIDTH - 0.2, 0.6, rampLength / 2) },
    createVector(0, RAMP_HEIGHT / 2 - 0.6 * Math.cos(rampAngle), -(RAMP_START + RAMP_END) / 2 - 0.6 * Math.sin(rampAngle)),
    {},
    rotateAroundX(rampAngle),
  );
  for (const [x, along] of [[-5, 5.7], [0, 5.7], [5, 5.7], [-2.5, 10.7], [2.5, 10.7], [-5, 15.2], [0, 15.2], [5, 15.2]] as const) {
    const distance = RAMP_START + along;
    list.addStatic('post', { kind: 'cylinder', radius: 0.28, halfHeight: 1 }, createVector(x, getCourseHeight(distance) + 0.8, -distance));
  }
  const tyreSpeed = 5.6;
  const tyreLoop = 34;
  const tyreTurned = rotateAroundZ(Math.PI / 2);
  // Now and then a tyre as tall as a pilot comes down instead of a small one. Nobody jumps over that.
  const tyres = Array.from({ length: TYRE_LANES }, (_, lane) => [[lane, 0, false], [lane, 0, true], [lane, 1, false]] as const).flat();
  tyres.forEach(([lane, tyre, isGiant]) => {
    const variant = lane * 2 + tyre;
    const tyreRadius = isGiant ? 1.15 : 0.6;
    list.add({
      look: 'tyre',
      shape: { kind: 'cylinder', radius: tyreRadius, halfHeight: isGiant ? 0.62 : 0.45 },
      moves: true,
      knock: isGiant ? 7 : 5,
      variant,
      getPose: (courseTime) => {
        const totalWay = getObstacleTime(courseTime) * tyreSpeed + tyre * (tyreLoop / 2) + lane * 7.3 + hashNumber(variant) * 5;
        const round = Math.floor(totalWay / tyreLoop);
        // Some rounds stay empty, so that no lane has a rhythm to learn by heart.
        const luck = hashNumber(round * 31 + variant * 7);
        if (luck < 0.2 || (tyre === 0 && luck > 0.7) !== isGiant) return null;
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
            getTyreLaneX(lane),
            Math.max(0, getCourseHeight(Math.max(distance, RAMP_START))) + tyreRadius / Math.cos(rampAngle) + fallingIn + leapHeight - drop,
            -distance,
          ),
          rotation: combineRotations(rotateAroundX(Math.max(0, onRamp) / tyreRadius), tyreTurned),
        };
      },
    });
  });

  // Katapulte and the finish on the other side of the gap
  list.addFloor('checkpoint', RAMP_END, CATAPULT_DISTANCE - 1.9, width, {}, 0, RAMP_HEIGHT);
  list.addFloor('deck', CATAPULT_DISTANCE - 1.9, CATAPULT_EDGE, width, {}, 0, RAMP_HEIGHT);
  for (const x of CATAPULTS) {
    list.addStatic('spring', { kind: 'cylinder', radius: 1.05, halfHeight: 0.14 }, createVector(x, RAMP_HEIGHT + 0.14, -CATAPULT_DISTANCE), { launch: { up: 17, forward: 12 } });
  }
  list.addFloor('finish', FINISH_START, COURSE_END, width, {}, 0, FINISH_HEIGHT);
  for (const side of [-1, 1]) list.addBlock('rail', side * (HALF_WIDTH - 0.3), (FINISH_START + COURSE_END) / 2, createVector(0.6, 0.9, COURSE_END - FINISH_START), FINISH_HEIGHT);
  list.addBlock('rail', 0, COURSE_END - 0.3, createVector(width, 0.9, 0.6), FINISH_HEIGHT);
  return list.solids;
}

const solids = buildSolids();

function createState(seed: number, groupSize: number): LevelState {
  return createLevelState(seed, groupSize, { touches: touchables.map(() => NEVER) });
}

const REST_COLUMNS = 12;
export const MORNING_COURSE: Course = {
  sections: SECTIONS,
  startLine: START_LINE,
  finishDistance: FINISH_DISTANCE,
  getHeight: getCourseHeight,
};

export const MORNING_LEVEL: Level = {
  id: 'morning',
  name: 'Morgenflug',
  task: 'Lauf ins Ziel, bevor die Zeit um ist',
  hint: '',
  goal: 'arrive',
  seconds: 90,
  checkpoints: CHECKPOINTS,
  slide: 0,
  course: MORNING_COURSE,
  viewReach: 0,
  viewPitch: 0.33,
  touchables,
  solids,
  createState,
  getSpawn,
  getFallHeight: () => -11,
  getComeback: (checkpointIndex, place) => getSpawn(checkpointIndex, place),
  getRestPlace: (order) => createVector(((order % REST_COLUMNS) - (REST_COLUMNS - 1) / 2) * 1.2, FINISH_HEIGHT, -(FINISH_DISTANCE + 5.4 + (Math.floor(order / REST_COLUMNS) % 8) * 1.1)),
  getFacing: () => 0,
  findSolidsNear: sortByDistance(solids, createState(1, 2)),
  getWind,
  getBlast: getStampBlast,
};
