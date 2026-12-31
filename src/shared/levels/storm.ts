import { NO_ROTATION, clamp, combineRotations, createVector, hashNumber, mix, rotateAroundX, rotateAroundZ, rotateVector, smoothStep, wrap } from '../math.ts';
import type { Pose, Quaternion, Vec3 } from '../math.ts';
import { ONLY_START, createLevelState, getRingPlace } from '../level.ts';
import type { Level, LevelState, Tilt } from '../level.ts';
import { SolidList } from '../solid.ts';
import type { Solid } from '../solid.ts';

/*
 * "Gewitternacht": a raft under an airship, at night, in a thunderstorm. It leans to where most pilots
 * stand, lightning burns it away mat by mat, and whoever stays on it longest wins. Pilots who fell off
 * circle it on small clouds and blow gusts across it.
 */

/** Distance from the middle of one mat to the next. */
export const MAT_SIZE = 2.3;
const MAT_HALF = 1.12;
const MAT_HALF_HEIGHT = 0.3;
export const RIDER_RADIUS = 14.5;
export const RIDER_HEIGHT = 2.6;
/** The mark on a mat appears so long before the lightning. */
export const WARNING_SECONDS = 1.35;
const FIRST_STRIKE = 4.5;
const PUFF_SPEED = 13;
const PUFF_LEAD = 0.35;
const PUFF_PUSH = 8.5;
const GUST_PERIOD = 8;

export interface Mat {
  x: number;
  z: number;
  column: number;
  row: number;
}

/** Sizes of the raft: for how many pilots, how many mats from the middle to the edge, and which mats belong to it. */
const SIZES = [{ group: 8, reach: 2.5, limit: 5 }, { group: 36, reach: 3.5, limit: 10.5 }, { group: Infinity, reach: 4.6, limit: 20.5 }] as const;

function findSize(groupSize: number): (typeof SIZES)[number] {
  return SIZES.find((size) => groupSize <= size.group)!;
}

/** All mats of the biggest raft in the shape of a circle. */
export const MATS: readonly Mat[] = Array.from({ length: 81 }, (_, index) => ({ column: (index % 9) - 4, row: Math.floor(index / 9) - 4 }))
  .filter(({ column, row }) => column ** 2 + row ** 2 <= SIZES[2].limit)
  .map(({ column, row }) => ({ column, row, x: column * MAT_SIZE, z: row * MAT_SIZE }));

export function isMatUsed(mat: Mat, groupSize: number): boolean {
  return mat.column ** 2 + mat.row ** 2 <= findSize(groupSize).limit;
}

export function getRaftRadius(groupSize: number): number {
  return findSize(groupSize).reach * MAT_SIZE;
}

// ---------------------------------------------------------------- Lightning

export interface Strike {
  mat: number;
  at: number;
}

let plannedFor = NaN;
let plannedStrikes: readonly Strike[] = [];
let strikeTimes: readonly number[] = [];

/** All flashes of a round. Rather from the outside to the inside, faster and faster, until nothing is left. */
export function getStrikes(state: LevelState): readonly Strike[] {
  const key = state.seed * SIZES.length + SIZES.indexOf(findSize(state.groupSize));
  if (key === plannedFor) return plannedStrikes;
  plannedFor = key;
  const order = MATS
    .map((mat, index) => ({ mat, index, rank: (Math.hypot(mat.column, mat.row) / findSize(state.groupSize).reach) * 0.62 + hashNumber(state.seed * 13 + index * 7) * 0.7 }))
    .filter(({ mat }) => isMatUsed(mat, state.groupSize))
    .sort((first, second) => second.rank - first.rank);
  const [firstPause, lastPause] = order.length < 30 ? [3, 1.5] : order.length < 40 ? [2.5, 0.95] : [1.5, 0.65];
  let at = FIRST_STRIKE;
  plannedStrikes = order.map(({ index }, count) => {
    const strike = { mat: index, at };
    at += mix(firstPause!, lastPause!, count / order.length);
    return strike;
  });
  const times = MATS.map(() => Infinity);
  for (const strike of plannedStrikes) times[strike.mat] = strike.at;
  strikeTimes = times;
  return plannedStrikes;
}

/** Seconds since the lightning hit the mat, negative before. */
export function getMatAge(mat: number, courseTime: number, state: LevelState): number {
  getStrikes(state);
  return courseTime - strikeTimes[mat]!;
}

// ---------------------------------------------------------------- Leaning

const LEAN_SPEED = 1.1;
export const STEEPEST_LEAN = 0.23;

/** The slope of the raft in radians. Positive x means that the side at positive x is lower. */
export function getLean({ tilt }: LevelState, courseTime: number): { x: number; z: number } {
  const share = 1 - Math.exp(-LEAN_SPEED * Math.max(0, courseTime - tilt.since));
  // The storm shakes it more and more.
  const swell = courseTime < 0 ? 0.01 : 0.02 + 0.05 * smoothStep(0, 60, courseTime);
  return {
    x: mix(tilt.fromX, tilt.toX, share) + Math.sin(courseTime * 0.9) * swell,
    z: mix(tilt.fromZ, tilt.toZ, share) + Math.sin(courseTime * 0.67 + 1) * swell,
  };
}

/** The new tilt once pilots stand at these places. */
export function lean(state: LevelState, courseTime: number, standing: readonly Vec3[]): Tilt {
  const share = 1 - Math.exp(-LEAN_SPEED * Math.max(0, courseTime - state.tilt.since));
  const radius = getRaftRadius(state.groupSize);
  // Many pilots lean it more than one, but not as many times as they are.
  const strength = standing.length ? 0.34 / (standing.length ** 0.72 * radius) : 0;
  const sum = standing.reduce((total, { x, z }) => ({ x: total.x + x, z: total.z + z }), { x: 0, z: 0 });
  const steepness = Math.hypot(sum.x, sum.z) * strength;
  const limit = steepness > STEEPEST_LEAN ? STEEPEST_LEAN / steepness : 1;
  return {
    fromX: mix(state.tilt.fromX, state.tilt.toX, share), fromZ: mix(state.tilt.fromZ, state.tilt.toZ, share),
    toX: sum.x * strength * limit, toZ: sum.z * strength * limit, since: courseTime,
  };
}

let turnedFor: { state: LevelState; tilt: Tilt; courseTime: number } | null = null;
let turned: Quaternion = NO_ROTATION;

/** All mats share the rotation, so it is only calculated once per moment. */
export function getRaftRotation(state: LevelState, courseTime: number): Quaternion {
  if (turnedFor?.state === state && turnedFor.tilt === state.tilt && turnedFor.courseTime === courseTime) return turned;
  const { x, z } = getLean(state, courseTime);
  turnedFor = { state, tilt: state.tilt, courseTime };
  turned = combineRotations(rotateAroundZ(-x), rotateAroundX(z));
  return turned;
}

function getMatPose(mat: number, courseTime: number, state: LevelState): Pose | null {
  const { x, z } = MATS[mat]!;
  if (!isMatUsed(MATS[mat]!, state.groupSize)) return null;
  const age = getMatAge(mat, courseTime, state);
  if (age > 1.3) return null;
  const rotation = getRaftRotation(state, courseTime);
  const position = rotateVector({ x, y: -MAT_HALF_HEIGHT, z }, rotation);
  if (age > 0) {
    position.y -= 15 * age ** 2;
    return { position, rotation: combineRotations(rotation, rotateAroundX(age * 1.4 * (hashNumber(mat) > 0.5 ? 1 : -1))) };
  }
  return { position, rotation };
}

// ---------------------------------------------------------------- Wind

/** Strength and direction of the gusts of the storm. */
export function getStormGust(courseTime: number, state: LevelState): { x: number; z: number; strength: number } {
  if (courseTime < 0) return { x: 0, z: 0, strength: 0 };
  const round = Math.floor(courseTime / GUST_PERIOD);
  const phase = wrap(courseTime, GUST_PERIOD);
  const strength = smoothStep(4, 5, phase) * (1 - smoothStep(6.8, 7.6, phase));
  const angle = hashNumber(state.seed * 3 + round * 17) * Math.PI * 2;
  return { x: Math.sin(angle), z: Math.cos(angle), strength };
}

/** Whoever fell off circles the raft, all of them at the same distance from each other. */
export function getRiderAngle(place: number, courseTime: number): number {
  // The golden angle spreads any number of them evenly.
  return place * 2.39996 + courseTime * 0.1;
}

/** The more pilots blow, the longer each one has to catch her breath. */
export function getPuffPause(riderCount: number): number {
  return Math.min(9, 2.2 + riderCount * 0.3);
}

export function getRiderPosition(angle: number): Vec3 {
  return createVector(Math.sin(angle) * RIDER_RADIUS, RIDER_HEIGHT, Math.cos(angle) * RIDER_RADIUS);
}

/** How far the front of a puff has come from its cloud, or `null` if it is not there. */
export function getPuffWay(at: number, courseTime: number): number | null {
  const age = courseTime - at - PUFF_LEAD;
  const way = age * PUFF_SPEED;
  return age < 0 || way > RIDER_RADIUS * 2 ? null : way;
}

function getWind(point: Vec3, courseTime: number, state: LevelState): { x: number; z: number } {
  const gust = getStormGust(courseTime, state);
  const speed = 2.4 + smoothStep(0, 60, courseTime) * 1.8;
  const wind = { x: gust.x * gust.strength * speed, z: gust.z * gust.strength * speed };
  // It sweeps across the mats, so jumping over it helps.
  if (point.y > 1.3) return wind;
  for (const puff of state.puffs) {
    const way = getPuffWay(puff.at, courseTime);
    if (way === null) continue;
    const direction = { x: -Math.sin(puff.angle), z: -Math.cos(puff.angle) };
    const from = getRiderPosition(puff.angle);
    const along = (point.x - from.x) * direction.x + (point.z - from.z) * direction.z;
    const beside = Math.abs((point.x - from.x) * direction.z - (point.z - from.z) * direction.x);
    if (Math.abs(along - way) > 1.7 || beside > 1.5) continue;
    wind.x += direction.x * PUFF_PUSH;
    wind.z += direction.z * PUFF_PUSH;
  }
  return wind;
}

// ---------------------------------------------------------------- Level

const list = new SolidList();
MATS.forEach((_, mat) => list.add({
  look: 'raft',
  shape: { kind: 'box', half: createVector(MAT_HALF, MAT_HALF_HEIGHT, MAT_HALF) },
  moves: true,
  variant: mat,
  getPose: (courseTime, state) => getMatPose(mat, courseTime, state),
}));

const neighborsOfCell = new Map<number, Solid[]>();
const getCell = (column: number, row: number): number => column * 100 + row;
for (let column = -6; column <= 6; column++) {
  for (let row = -6; row <= 6; row++) {
    neighborsOfCell.set(getCell(column, row), list.solids.filter((_, mat) => Math.abs(MATS[mat]!.column - column) <= 1 && Math.abs(MATS[mat]!.row - row) <= 1));
  }
}

function findSolidsNear(point: Vec3): readonly Solid[] {
  return neighborsOfCell.get(getCell(Math.round(point.x / MAT_SIZE), Math.round(point.z / MAT_SIZE))) ?? [];
}

export function findMat(point: Vec3): number {
  const [column, row] = [Math.round(point.x / MAT_SIZE), Math.round(point.z / MAT_SIZE)];
  return MATS.findIndex((mat) => mat.column === column && mat.row === row);
}

const getStart = (place: number, state: LevelState): ReturnType<typeof getRingPlace> => getRingPlace(place, getRaftRadius(state.groupSize) * 0.74);

export const STORM_LEVEL: Level = {
  id: 'storm',
  name: 'Gewitternacht',
  task: 'Bleib auf dem Floß, bis alle anderen unten sind',
  hint: 'Runter von den Matten, die aufleuchten',
  goal: 'last',
  seconds: 110,
  checkpoints: ONLY_START,
  slide: 15,
  course: null,
  viewReach: 33,
  viewPitch: 0.5,
  touchables: [],
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize),
  getSpawn(_, place, state) {
    const { x, z } = getStart(place, state);
    return createVector(x, 0.12, z);
  },
  // Everybody looks to the middle.
  getFallHeight: () => -9,
  getComeback: () => null,
  getFacing: (place, state) => getStart(place, state).angle,
  findSolidsNear,
  getWind,
  getBlast(point, courseTime, seconds, state) {
    if (point.y < -2.5 || point.y > 3.5) return null;
    const mat = findMat(point);
    if (mat < 0 || !isMatUsed(MATS[mat]!, state.groupSize)) return null;
    const age = getMatAge(mat, courseTime, state);
    if (age < 0 || age >= seconds) return null;
    const away = { x: point.x - MATS[mat]!.x, z: point.z - MATS[mat]!.z };
    const distance = Math.hypot(away.x, away.z) || 1;
    return { x: (away.x / distance) * 6, y: 8.5, z: (away.z / distance) * 6 };
  },
};

/** The slope a pilot feels, limited for bots that lean against it. */
export function getSlip(state: LevelState, courseTime: number): { x: number; z: number } {
  const { x, z } = getLean(state, courseTime);
  return { x: clamp(x, -0.3, 0.3) * STORM_LEVEL.slide, z: clamp(z, -0.3, 0.3) * STORM_LEVEL.slide };
}
