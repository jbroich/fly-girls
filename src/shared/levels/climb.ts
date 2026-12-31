import { NO_ROTATION, clamp, createVector, hashNumber, mix, rotateAroundY, smoothStep, wrap } from '../math.ts';
import type { Vec3 } from '../math.ts';
import { createLevelState } from '../level.ts';
import type { Checkpoint, Course, Level, LevelState, Section } from '../level.ts';
import { SolidList } from '../solid.ts';
import { sortByDistance } from '../stretches.ts';

/*
 * "Wolkenflucht": a race upwards, because a thundercloud rises from below. Whoever falls comes back at her
 * last checkpoint, unless the cloud has already swallowed it. So the clock of this round can be seen.
 */

export const HALF_WIDTH = 7.5;
const START_END = 5;
const PLATFORM_LENGTH = 5;

// ---------------------------------------------------------------- Werkzeugschrank

/** Steps higher than a jump. The way up leads over drawers that open and close. */
export const CABINET_STEPS = 4;
export const CABINET_START = 9;
export const STEP_DEPTH = 4.8;
export const STEP_HEIGHT = 2.2;
export const DRAWER_COLUMNS = 5;
export const DRAWER_PITCH = 3;
/** Height of the top of a drawer above the step it belongs to. */
export const DRAWER_TOP = 1.1;
export const DRAWER_REACH = 1.9;
const DRAWER_HALF = createVector(1.22, 0.42, 1);
const DRAWER_CYCLE = 4.6;
const DRAWER_OPEN_SECONDS = 2.7;
const DRAWER_SLIDE = 0.45;

export const CABINET_END = CABINET_START + CABINET_STEPS * STEP_DEPTH + 2.6;
const CABINET_TOP = CABINET_STEPS * STEP_HEIGHT;

export function getStepFront(step: number): number {
  return CABINET_START + step * STEP_DEPTH;
}

export function getDrawerX(column: number): number {
  return (column - (DRAWER_COLUMNS - 1) / 2) * DRAWER_PITCH;
}

/** Seconds since this drawer began to open, up to a whole cycle. Neighbours never open together. */
function getDrawerSeconds(step: number, column: number, courseTime: number): number {
  return wrap(courseTime + ((column * 2) % DRAWER_COLUMNS) * (DRAWER_CYCLE / DRAWER_COLUMNS) + step * 1.3, DRAWER_CYCLE);
}

/** How far a drawer is open, from 0 to 1. */
export function getDrawerOpening(step: number, column: number, courseTime: number): number {
  const seconds = getDrawerSeconds(step, column, courseTime);
  return smoothStep(0, DRAWER_SLIDE, seconds) * (1 - smoothStep(DRAWER_OPEN_SECONDS, DRAWER_OPEN_SECONDS + DRAWER_SLIDE, seconds));
}

/** Seconds until a drawer closes, or 0 if it is not open. */
export function getDrawerRest(step: number, column: number, courseTime: number): number {
  const seconds = getDrawerSeconds(step, column, courseTime);
  return seconds < DRAWER_SLIDE * 0.5 ? 0 : Math.max(0, DRAWER_OPEN_SECONDS - seconds);
}

// ---------------------------------------------------------------- Plattenteller

/** Records that turn, each row a jump higher than the one before. An arm lies across every record and turns with it. */
export interface RecordDisc {
  x: number;
  distance: number;
  top: number;
  /** Radians per second. */
  speed: number;
  row: number;
}
export const RECORD_RADIUS = 3.1;
export const RECORD_RISE = 1;
const RECORD_ROWS = 3;
const FIRST_RECORDS = CABINET_END + 0.8 + RECORD_RADIUS;
const RECORD_PITCH = 6.1;
export const RECORDS: readonly RecordDisc[] = Array.from({ length: RECORD_ROWS }, (_, row) => (
  (row % 2 === 0 ? [-6.5, 0, 6.5] : [-3.3, 3.3]).map((x, column) => ({
    x, row, distance: FIRST_RECORDS + row * RECORD_PITCH, top: CABINET_TOP + (row + 1) * RECORD_RISE,
    speed: (1.05 + row * 0.2) * ((column + row) % 2 ? -1 : 1),
  }))
)).flat();
export const ARM_HALF = createVector(1.5, 0.28, 0.24);
const RECORDS_END = FIRST_RECORDS + (RECORD_ROWS - 1) * RECORD_PITCH + RECORD_RADIUS + 0.9;
const RECORDS_TOP = CABINET_TOP + (RECORD_ROWS + 1) * RECORD_RISE;

// ---------------------------------------------------------------- Hebebühnen

export const LIFT_COLUMNS = 5;
const LIFT_PITCH = 3.1;
export const LIFT_HALF = createVector(1.42, 0.35, 1.75);
export const LIFT_RISE = 6.4;
const LIFT_HOLD = 1.5;
const LIFT_MOVE = 1.7;
const LIFT_CYCLE = 2 * (LIFT_HOLD + LIFT_MOVE);
export const LIFT_START = RECORDS_END + PLATFORM_LENGTH;
export const LIFT_END = LIFT_START + LIFT_HALF.z * 2 + 0.3;
export const LIFT_DISTANCE = (LIFT_START + LIFT_END) / 2;
const LIFT_TOP = RECORDS_TOP + LIFT_RISE;

export function getLiftX(column: number): number {
  return (column - (LIFT_COLUMNS - 1) / 2) * LIFT_PITCH;
}

function getLiftSeconds(column: number, courseTime: number): number {
  return wrap(courseTime + ((column * 2) % LIFT_COLUMNS) * (LIFT_CYCLE / LIFT_COLUMNS), LIFT_CYCLE);
}

/** How high a lift is, from 0 to 1. It waits at both ends. */
export function getLiftShare(column: number, courseTime: number): number {
  const seconds = getLiftSeconds(column, courseTime);
  return smoothStep(LIFT_HOLD, LIFT_HOLD + LIFT_MOVE, seconds) - smoothStep(LIFT_CYCLE - LIFT_MOVE, LIFT_CYCLE, seconds);
}

/** Seconds until a lift leaves the ground, or 0 if it is not there. */
export function getLiftRest(column: number, courseTime: number): number {
  const seconds = getLiftSeconds(column, courseTime);
  return seconds < LIFT_HOLD ? LIFT_HOLD - seconds : 0;
}

// ---------------------------------------------------------------- Gebläse

/** Fans below two gaps. Their air carries pilots up to the next platform, but they take breaks. */
export interface Fan {
  x: number;
  distance: number;
  /** Where the fan itself is and how high its air reaches. */
  bottom: number;
  top: number;
  phase: number;
}
export const FAN_RADIUS = 1.75;
const FAN_SPEED = 9.5;
const FAN_RISE = 3.2;
const FAN_GAP = 6;
const FAN_LEDGE = 4;
const FAN_CYCLE = 5;
const FAN_ON_SECONDS = 3.7;
export const FAN_START = LIFT_END + PLATFORM_LENGTH + 0.5;
export const FAN_LEDGES: readonly { from: number; to: number; top: number }[] = [
  { from: FAN_START + FAN_GAP, to: FAN_START + FAN_GAP + FAN_LEDGE, top: LIFT_TOP + FAN_RISE },
  { from: FAN_START + 2 * FAN_GAP + FAN_LEDGE, to: FAN_START + 2 * FAN_GAP + FAN_LEDGE + PLATFORM_LENGTH + 1, top: LIFT_TOP + 2 * FAN_RISE },
];
export const FANS: readonly Fan[] = [0, 1].flatMap((row) => (row === 0 ? [-5, 0, 5] : [-3.2, 3.2]).map((x, column) => ({
  x, distance: FAN_LEDGES[row]!.from - FAN_GAP / 2, bottom: LIFT_TOP + row * FAN_RISE - 3.4, top: LIFT_TOP + (row + 1) * FAN_RISE + 1.7,
  phase: column * 1.65 + row * 0.9,
})));
const FANS_TOP = FAN_LEDGES[1]!.top;

/** How strongly a fan blows, from 0 to 1. */
export function getFanStrength(fan: Fan, courseTime: number): number {
  const seconds = wrap(courseTime + fan.phase, FAN_CYCLE);
  return smoothStep(0, 0.35, seconds) * (1 - smoothStep(FAN_ON_SECONDS, FAN_ON_SECONDS + 0.35, seconds));
}

/** Seconds until a fan takes its next break, or 0 during one. */
export function getFanRest(fan: Fan, courseTime: number): number {
  return Math.max(0, FAN_ON_SECONDS - wrap(courseTime + fan.phase, FAN_CYCLE));
}

function getUpdraft(point: Vec3, courseTime: number): number {
  for (const fan of FANS) {
    if (Math.hypot(point.x - fan.x, point.z + fan.distance) > FAN_RADIUS || point.y < fan.bottom || point.y > fan.top + 0.6) continue;
    return FAN_SPEED * getFanStrength(fan, courseTime) * clamp((fan.top - point.y) / 1.6, 0, 1);
  }
  return 0;
}

// ---------------------------------------------------------------- Boxhandschuhe

/** Stairs with a glove for every step that shoots out from the side. */
export interface Glove {
  step: number;
  side: 1 | -1;
  distance: number;
  height: number;
  phase: number;
}
const STAIR_COUNT = 5;
const STAIR_DEPTH = 3.4;
export const STAIR_RISE = 1;
const STAIRS_START = FAN_LEDGES[1]!.to;
const GLOVE_CYCLE = 3.1;
/** The glove trembles, shoots, stays and creeps back. */
export const GLOVE_WARNING = 0.55;
const GLOVE_SHOT = 0.42;
const GLOVE_STAY = 0.2;
const GLOVE_BACK = 0.8;
const GLOVE_REACH = HALF_WIDTH * 2 - 2.6;
export const GLOVE_HALF = createVector(1, 0.6, 0.85);
export const GLOVES: readonly Glove[] = Array.from({ length: STAIR_COUNT }, (_, step) => ({
  step, side: step % 2 ? -1 : 1, distance: STAIRS_START + (step + 0.62) * STAIR_DEPTH, height: FANS_TOP + (step + 1) * STAIR_RISE, phase: hashNumber(step * 17 + 3) * GLOVE_CYCLE,
}));

/** Seconds since this glove began to tremble. */
export function getGloveSeconds(glove: Glove, courseTime: number): number {
  return wrap(courseTime + glove.phase, GLOVE_CYCLE);
}

/** How far a glove reaches over its step, from 0 to 1. */
export function getGloveShare(glove: Glove, courseTime: number): number {
  const seconds = getGloveSeconds(glove, courseTime) - GLOVE_WARNING;
  if (seconds < 0) return 0;
  return seconds < GLOVE_SHOT ? seconds / GLOVE_SHOT : 1 - smoothStep(GLOVE_SHOT + GLOVE_STAY, GLOVE_SHOT + GLOVE_STAY + GLOVE_BACK, seconds);
}

export function getStair(distance: number): number {
  return Math.floor((distance - STAIRS_START) / STAIR_DEPTH);
}

export function getStairFront(step: number): number {
  return STAIRS_START + step * STAIR_DEPTH;
}
export const STAIRS_END = STAIRS_START + STAIR_COUNT * STAIR_DEPTH;
export const SUMMIT = FANS_TOP + STAIR_COUNT * STAIR_RISE;
export const FINISH_DISTANCE = STAIRS_END + 1.5;
export const COURSE_END = STAIRS_END + 16.5;

// ---------------------------------------------------------------- The cloud

export const CLIMB_SECONDS = 60;
const CLOUD_START = -9;
const CLOUD_WAITS = 9;
/** It arrives at the top together with the end of the clock. */
export function getCloudHeight(courseTime: number): number {
  const share = clamp((courseTime - CLOUD_WAITS) / (CLIMB_SECONDS - CLOUD_WAITS), 0, 1);
  return mix(CLOUD_START, SUMMIT - 0.8, share ** 1.12);
}

// ---------------------------------------------------------------- Level

export const CHECKPOINTS: readonly Checkpoint[] = [
  { distance: 0, height: 0, name: 'Boden' },
  { distance: getStepFront(CABINET_STEPS - 1) + 3.4, height: CABINET_TOP, name: 'Werkzeugschrank geschafft' },
  { distance: RECORDS_END + 2.6, height: RECORDS_TOP, name: 'Plattenteller geschafft' },
  { distance: LIFT_END + 2.6, height: LIFT_TOP, name: 'Hebebühnen geschafft' },
  { distance: FAN_LEDGES[1]!.from + 2.6, height: FANS_TOP, name: 'Gebläse geschafft' },
];

const SECTIONS: readonly Section[] = [
  { from: CABINET_START, to: CABINET_END, name: 'Werkzeugschrank', hint: 'Über die offenen Schubladen nach oben' },
  { from: CABINET_END + 1, to: RECORDS_END, name: 'Plattenteller', hint: 'Von Platte zu Platte springen' },
  { from: LIFT_START, to: LIFT_END, name: 'Hebebühnen', hint: 'Warte, bis eine unten ist' },
  { from: FAN_START, to: FAN_LEDGES[1]!.from, name: 'Gebläse', hint: 'Spring in den Aufwind und lehn dich nach vorn' },
  { from: STAIRS_START, to: STAIRS_END, name: 'Boxtreppe', hint: 'Warte, bis der Handschuh zurückfährt' },
];

export function getClimbHeight(distance: number): number {
  if (distance >= STAIRS_START) return FANS_TOP + clamp(getStair(distance) + 1, 0, STAIR_COUNT) * STAIR_RISE;
  if (distance >= FAN_LEDGES[1]!.from) return FANS_TOP;
  if (distance >= FAN_LEDGES[0]!.from) return FAN_LEDGES[0]!.top;
  if (distance >= LIFT_DISTANCE) return LIFT_TOP;
  if (distance >= RECORDS_END) return RECORDS_TOP;
  if (distance >= CABINET_END) return CABINET_TOP + clamp(Math.floor((distance - CABINET_END) / RECORD_PITCH) + 1, 1, RECORD_ROWS) * RECORD_RISE;
  return clamp(Math.floor((distance - CABINET_START) / STEP_DEPTH) + 1, 0, CABINET_STEPS) * STEP_HEIGHT;
}

const list = new SolidList();
const WIDTH = HALF_WIDTH * 2;
list.addFloor('runway', -15, START_END, WIDTH);
list.addFloor('deck', START_END, CABINET_START, WIDTH);
for (const side of [-1, 1]) list.addBlock('rail', side * (HALF_WIDTH - 0.3), -3.4, createVector(0.6, 0.9, 22));
list.addBlock('rail', 0, -14.7, createVector(WIDTH, 0.9, 0.6));
const barrierPose = { position: createVector(0, 0.8, 0), rotation: NO_ROTATION };
list.add({ look: 'barrier', shape: { kind: 'box', half: createVector(HALF_WIDTH - 0.6, 0.8, 0.25) }, getPose: (courseTime) => (courseTime < 0 ? barrierPose : null) });

for (let step = 0; step < CABINET_STEPS; step++) {
  const [from, to] = [getStepFront(step), step === CABINET_STEPS - 1 ? CABINET_END : getStepFront(step + 1)];
  list.addBlock('cabinet', 0, (from + to) / 2, createVector(WIDTH, (step + 1) * STEP_HEIGHT + 0.6, to - from), -0.6, { variant: step });
  for (let column = 0; column < DRAWER_COLUMNS; column++) {
    list.add({
      look: 'drawer', shape: { kind: 'box', half: DRAWER_HALF }, moves: true, variant: step * DRAWER_COLUMNS + column,
      getPose: (courseTime) => ({
        position: createVector(getDrawerX(column), step * STEP_HEIGHT + DRAWER_TOP - DRAWER_HALF.y, -(from + DRAWER_HALF.z - 0.06 - DRAWER_REACH * getDrawerOpening(step, column, courseTime))),
        rotation: NO_ROTATION,
      }),
    });
  }
}

RECORDS.forEach(({ x, distance, top, speed }, index) => {
  list.add({
    look: 'record', shape: { kind: 'cylinder', radius: RECORD_RADIUS, halfHeight: 0.35 }, moves: true, variant: index,
    getPose: (courseTime) => ({ position: createVector(x, top - 0.35, -distance), rotation: rotateAroundY(courseTime * speed) }),
  });
  list.add({
    look: 'arm', shape: { kind: 'box', half: ARM_HALF }, moves: true, variant: index,
    getPose: (courseTime) => {
      const angle = courseTime * speed;
      return { position: createVector(x + Math.cos(angle) * ARM_HALF.x, top + ARM_HALF.y, -distance - Math.sin(angle) * ARM_HALF.x), rotation: rotateAroundY(angle) };
    },
  });
});
list.addFloor('checkpoint', RECORDS_END, LIFT_START, WIDTH, {}, 0, RECORDS_TOP);

for (let column = 0; column < LIFT_COLUMNS; column++) {
  list.add({
    look: 'lift', shape: { kind: 'box', half: LIFT_HALF }, moves: true, variant: column,
    getPose: (courseTime) => ({
      position: createVector(getLiftX(column), RECORDS_TOP - LIFT_HALF.y + LIFT_RISE * getLiftShare(column, courseTime), -LIFT_DISTANCE), rotation: NO_ROTATION,
    }),
  });
}
list.addFloor('checkpoint', LIFT_END, FAN_START, WIDTH, {}, 0, LIFT_TOP);

list.addFloor('deck', FAN_LEDGES[0]!.from, FAN_LEDGES[0]!.to, WIDTH, {}, 0, FAN_LEDGES[0]!.top);
list.addFloor('checkpoint', FAN_LEDGES[1]!.from, FAN_LEDGES[1]!.to, WIDTH, {}, 0, FANS_TOP);

for (const glove of GLOVES) {
  const { step, side, distance, height } = glove;
  list.addFloor('deck', getStairFront(step), getStairFront(step + 1), WIDTH, { variant: step }, 0, height);
  list.add({
    look: 'glove', shape: { kind: 'box', half: GLOVE_HALF }, moves: true, knock: 1.5, variant: step,
    getPose: (courseTime) => ({
      position: createVector(side * (HALF_WIDTH + 1.6 - GLOVE_REACH * getGloveShare(glove, courseTime)), height + 0.85, -distance), rotation: NO_ROTATION,
    }),
  });
}
list.addFloor('finish', STAIRS_END, COURSE_END, WIDTH, {}, 0, SUMMIT);
for (const side of [-1, 1]) list.addBlock('rail', side * (HALF_WIDTH - 0.3), (STAIRS_END + COURSE_END) / 2, createVector(0.6, 0.9, COURSE_END - STAIRS_END), SUMMIT);
list.addBlock('rail', 0, COURSE_END - 0.3, createVector(WIDTH, 0.9, 0.6), SUMMIT);

const START_COLUMNS = 10;
function getSpawn(checkpointIndex: number, place: number): Vec3 {
  if (checkpointIndex === 0) return createVector(((place % START_COLUMNS) - (START_COLUMNS - 1) / 2) * 1.35, 0, 1.5 + (Math.floor(place / START_COLUMNS) % 10) * 1.25);
  const { distance, height } = CHECKPOINTS[checkpointIndex]!;
  return createVector((hashNumber(place * 13 + checkpointIndex) - 0.5) * (WIDTH - 5), height, -(distance - 1 + hashNumber(place * 7) * 1.6));
}

const createState = (seed: number, groupSize: number): LevelState => createLevelState(seed, groupSize);

export const CLIMB_COURSE: Course = { sections: SECTIONS, startLine: 0, finishDistance: FINISH_DISTANCE, getHeight: getClimbHeight };

const REST_COLUMNS = 11;
/** Low enough to see somebody fall, and not so low that it takes long. */
const FALL_DEPTH = 7.5;

export const CLIMB_LEVEL: Level = {
  id: 'climb',
  name: 'Wolkenflucht',
  task: 'Klettere nach oben, bevor dich die Wolke holt',
  hint: '',
  goal: 'arrive',
  seconds: CLIMB_SECONDS,
  checkpoints: CHECKPOINTS,
  slide: 0,
  course: CLIMB_COURSE,
  viewReach: 0,
  viewPitch: 0.3,
  touchables: [],
  solids: list.solids,
  createState,
  getSpawn,
  getFallHeight: (courseTime, checkpointIndex) => Math.max(getCloudHeight(courseTime), CHECKPOINTS[checkpointIndex]!.height - FALL_DEPTH),
  getComeback: (checkpointIndex, place, courseTime) => (getCloudHeight(courseTime) > CHECKPOINTS[checkpointIndex]!.height - 0.5 ? null : getSpawn(checkpointIndex, place)),
  getRestPlace: (order) => createVector(((order % REST_COLUMNS) - (REST_COLUMNS - 1) / 2) * 1.2, SUMMIT, -(FINISH_DISTANCE + 5 + (Math.floor(order / REST_COLUMNS) % 8) * 1.1)),
  getFacing: () => 0,
  findSolidsNear: sortByDistance(list.solids, createState(1, 2)),
  getWind: () => ({ x: 0, z: 0 }),
  getUpdraft,
};
