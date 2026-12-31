import { NO_ROTATION, combineRotations, createVector, hashNumber, mix, rotateAroundX, rotateAroundY, rotateBack, rotateVector, smoothStep, wrap } from '../math.ts';
import type { Pose, Quaternion, Vec3 } from '../math.ts';
import { ONLY_START, createLevelState } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import type { Solid } from '../solid.ts';
import { SolidList } from '../solid.ts';

/*
 * "Flipper": a pinball table as large as a square. It leans towards its open end, more and more, and steel
 * balls roll down between the bumpers. The flippers throw up again whoever has slid too far down, and
 * ejectors below the table throw everybody into the air who stands on them when they fire.
 *
 * Places on the table are x and z as if it lay flat. The way of the balls is worked out in the beginning,
 * with nothing but sums and roots, so that it is the same on every machine.
 */

export const TABLE_HALF = { x: 11, z: 15 };
export const PINBALL_SECONDS = 55;

const DEGREE = Math.PI / 180;
/** From these times on the table leans more. */
export const TILTS: readonly { at: number; angle: number }[] = [
  { at: 0, angle: 8 * DEGREE }, { at: 13, angle: 12 * DEGREE }, { at: 27, angle: 15.5 * DEGREE }, { at: 41, angle: 18.5 * DEGREE },
];
const TILT_SECONDS = 1.2;
const SLIDE = 14;

export function getTiltAngle(courseTime: number): number {
  return TILTS.slice(1).reduce((angle, tilt, before) => angle + (tilt.angle - TILTS[before]!.angle) * smoothStep(tilt.at, tilt.at + TILT_SECONDS, courseTime), TILTS[0]!.angle);
}

/** How fast the table pulls down whoever stands on it. */
export function getPull(courseTime: number): number {
  return Math.sin(getTiltAngle(courseTime)) * SLIDE;
}

// The same two moments are asked for again and again: this step of the physics and the one before.
const rotations: { at: number; rotation: Quaternion }[] = [{ at: NaN, rotation: NO_ROTATION }, { at: NaN, rotation: NO_ROTATION }];
let oldest = 0;
export function getTableRotation(courseTime: number): Quaternion {
  const known = rotations.find(({ at }) => at === courseTime);
  if (known) return known.rotation;
  const rotation = rotateAroundX(getTiltAngle(courseTime));
  rotations[oldest] = { at: courseTime, rotation };
  oldest = 1 - oldest;
  return rotation;
}

/** From a place on the table into the world. */
export function toTable(x: number, y: number, z: number, courseTime: number): Vec3 {
  return rotateVector({ x, y, z }, getTableRotation(courseTime));
}

export function findTableHeight(z: number, courseTime: number): number {
  return -z * Math.tan(getTiltAngle(courseTime));
}

// ---------------------------------------------------------------- Bumpers

export interface Bumper {
  x: number;
  z: number;
  radius: number;
}
export const BUMPERS: readonly Bumper[] = [
  { x: 0, z: -8.6, radius: 1.35 }, { x: -5, z: -5.2, radius: 1.35 }, { x: 5, z: -5.2, radius: 1.35 }, { x: 0, z: -1.4, radius: 1.35 }, { x: -6.6, z: 1.6, radius: 0.95 }, { x: 6.6, z: 1.6, radius: 0.95 },
];
export const BUMPER_HEIGHT = 1.7;

/** Rubber walls at the sides that lead towards the flippers. */
export interface Sling {
  x: number;
  z: number;
  /** Half of its length. */
  half: number;
  side: 1 | -1;
}
const SLING_ANGLE = 0.95;
export const SLINGS: readonly Sling[] = ([-1, 1] as const).map((side) => ({ x: side * 9.35, z: 7.3, half: 2.35, side }));

// ---------------------------------------------------------------- Flippers

/** They hang on pivots at the sides, rest pointing down to the middle, and beat upwards one after the other. */
export const FLIPPER_LENGTH = 5.4;
export const FLIPPER_PIVOT = { x: 7.6, z: 10.6 };
const FLIPPER_REST = -0.42;
const FLIPPER_SWEEP = 0.95;
const FLIPPER_CYCLE = 3.2;
const FLIPPER_UP = 0.24;
const FLIPPER_HOLD = 0.12;
const FLIPPER_BACK = 0.4;

export function getFlipperSeconds(side: 1 | -1, courseTime: number): number {
  return wrap(courseTime + (side > 0 ? FLIPPER_CYCLE / 2 : 0), FLIPPER_CYCLE);
}

/** From 0 at rest to 1 at the end of a beat. */
export function getFlipperShare(side: 1 | -1, courseTime: number): number {
  if (courseTime < 0) return 0;
  const seconds = getFlipperSeconds(side, courseTime);
  return seconds < FLIPPER_UP ? seconds / FLIPPER_UP : 1 - smoothStep(FLIPPER_UP + FLIPPER_HOLD, FLIPPER_UP + FLIPPER_HOLD + FLIPPER_BACK, seconds);
}

/** Angle above the line from the pivot to the middle. */
function getFlipperAngle(side: 1 | -1, courseTime: number): number {
  return FLIPPER_REST + FLIPPER_SWEEP * getFlipperShare(side, courseTime);
}

// ---------------------------------------------------------------- Ejectors

/** A round plate in the table that lights up, fills with light and then throws up whoever is on it. */
export interface Ejector {
  x: number;
  z: number;
  at: number;
}
export const EJECTOR_RADIUS = 1.75;
export const EJECTOR_WARNING = 1.35;
const FIRST_EJECTION = 9;
const EJECTION_PAUSE = 3.4;
const EJECTION_COUNT = Math.floor((PINBALL_SECONDS - FIRST_EJECTION) / EJECTION_PAUSE) + 1;
export const MOST_EJECTORS = 5;

let ejectionsFor = NaN;
let ejections: readonly (readonly Ejector[])[] = [];

/** The ejectors that fire next, or have just fired. */
export function getEjectors(courseTime: number, { seed }: LevelState): readonly Ejector[] {
  if (seed !== ejectionsFor) {
    ejectionsFor = seed;
    ejections = Array.from({ length: EJECTION_COUNT }, (_, ejection) => {
      const ejectors: Ejector[] = [];
      const count = Math.min(MOST_EJECTORS, 2 + Math.floor(ejection / 3));
      // Places that have room beside the bumpers and beside each other
      for (let attempt = 0; attempt < 60 && ejectors.length < count; attempt++) {
        const chance = seed * 37 + ejection * 53 + attempt * 3;
        const [x, z] = [(hashNumber(chance) - 0.5) * (TABLE_HALF.x * 2 - 4.4), mix(-12.5, 5, hashNumber(chance + 1))];
        const hasRoom = BUMPERS.every((bumper) => Math.hypot(bumper.x - x, bumper.z - z) > bumper.radius + EJECTOR_RADIUS + 0.2)
          && ejectors.every((other) => Math.hypot(other.x - x, other.z - z) > EJECTOR_RADIUS * 2 + 0.4);
        if (hasRoom) ejectors.push({ x, z, at: FIRST_EJECTION + ejection * EJECTION_PAUSE });
      }
      return ejectors;
    });
  }
  return ejections[Math.max(0, Math.ceil((courseTime - 0.6 - FIRST_EJECTION) / EJECTION_PAUSE))] ?? [];
}

function getBlast(point: Vec3, courseTime: number, seconds: number, state: LevelState): Vec3 | null {
  for (const { x, z, at } of getEjectors(courseTime, state)) {
    if (courseTime < at || courseTime - at >= seconds) continue;
    const place = rotateBack(point, getTableRotation(courseTime));
    const away = { x: place.x - x, z: place.z - z };
    const distance = Math.hypot(away.x, away.z);
    // Always a good piece downhill as well
    if (distance < EJECTOR_RADIUS && place.y > -0.5 && place.y < 2) return { x: (away.x / (distance || 1)) * 4, y: 10, z: 3.5 + (away.z / (distance || 1)) * 3 };
  }
  return null;
}

// ---------------------------------------------------------------- Balls

/** Radius and the moment at which each of them comes into play. */
export const BALLS: readonly { radius: number; from: number }[] = [
  { radius: 0.62, from: 0.8 }, { radius: 0.62, from: 2.2 }, { radius: 0.62, from: 4 }, { radius: 0.62, from: 7 }, { radius: 0.8, from: 11 }, { radius: 0.8, from: 15 },
  { radius: 0.8, from: 19 }, { radius: 0.62, from: 23 }, { radius: 1.15, from: 27 }, { radius: 0.8, from: 32 }, { radius: 0.8, from: 36 }, { radius: 1.15, from: 40 },
];
const BALL_STEP = 1 / 60;
const BALL_STEPS = Math.ceil((PINBALL_SECONDS + 3) / BALL_STEP);
const BALL_FASTEST = 14;
const BALL_BACK_SECONDS = 1.1;
/** How fast a ball rolls faster and faster, for every tilt. */
const BALL_PULL = [5.8, 7.4, 9, 10.6];

interface Hit {
  bumper: number;
  at: number;
}
interface Game {
  seed: number;
  /** x and z of every ball after every step, `NaN` while it is not on the table. */
  ways: readonly Float64Array[];
  hits: readonly Hit[];
}

let game: Game | null = null;
function getGame(seed: number): Game {
  if (game?.seed !== seed) game = playBalls(seed);
  return game!;
}

function playBalls(seed: number): Game {
  const hits: Hit[] = [];
  const ways = BALLS.map((ball, index) => rollBall(ball, index, seed, hits));
  return { seed, ways, hits: hits.sort((first, second) => first.at - second.at) };
}

function rollBall({ radius, from }: (typeof BALLS)[number], index: number, seed: number, hits: Hit[]): Float64Array {
  const way = new Float64Array(BALL_STEPS * 2).fill(NaN);
  let launches = 0;
  let next = from;
  let [x, z, speedX, speedZ] = [0, 0, 0, 0];
  let isInPlay = false;
  for (let step = 0; step < BALL_STEPS; step++) {
    const time = step * BALL_STEP;
    if (!isInPlay) {
      if (time < next) continue;
      const luck = (what: number): number => hashNumber(seed * 7 + index * 131 + launches * 17 + what);
      [x, z] = [(luck(1) - 0.5) * (TABLE_HALF.x * 2 - 4), -TABLE_HALF.z + radius + 0.5];
      [speedX, speedZ] = [(luck(2) - 0.5) * 7, 2.5 + luck(3) * 2.5];
      launches++;
      isInPlay = true;
    }
    speedZ += BALL_PULL[TILTS.findLastIndex(({ at }) => time >= at)]! * BALL_STEP;
    x += speedX * BALL_STEP;
    z += speedZ * BALL_STEP;
    const wall = TABLE_HALF.x - 0.4 - radius;
    if (x > wall || x < -wall) {
      x = x > 0 ? wall : -wall;
      speedX = -speedX * 0.8;
    }
    if (z < -TABLE_HALF.z + radius + 0.4 && speedZ < 0) speedZ = -speedZ * 0.6;
    BUMPERS.forEach((bumper, number) => {
      const [awayX, awayZ] = [x - bumper.x, z - bumper.z];
      const distance = Math.sqrt(awayX * awayX + awayZ * awayZ);
      const least = bumper.radius + radius;
      if (distance >= least || distance === 0) return;
      const [normalX, normalZ] = [awayX / distance, awayZ / distance];
      x = bumper.x + normalX * least;
      z = bumper.z + normalZ * least;
      const towards = speedX * normalX + speedZ * normalZ;
      if (towards >= 0) return;
      // Bumpers do not only give back what they get.
      speedX -= normalX * (towards * 1.7 - 3.4);
      speedZ -= normalZ * (towards * 1.7 - 3.4);
      hits.push({ bumper: number, at: time });
    });
    for (const sling of SLINGS) {
      const away = getSlingDistance(sling, x, z);
      if (away === null || away.distance >= radius + 0.35) continue;
      const towards = speedX * away.normalX + speedZ * away.normalZ;
      if (towards >= 0) continue;
      speedX -= away.normalX * (towards * 1.75 - 2.2);
      speedZ -= away.normalZ * (towards * 1.75 - 2.2);
    }
    for (const side of [-1, 1] as const) {
      // A beat that hits a ball sends it back up.
      const isBeating = getFlipperSeconds(side, time) < FLIPPER_UP;
      const along = FLIPPER_PIVOT.x - side * x;
      if (!isBeating || speedZ < 0 || along < 0.2 || along > FLIPPER_LENGTH + 0.4 || z < FLIPPER_PIVOT.z - 1.4 || z > FLIPPER_PIVOT.z + 2.4) continue;
      speedZ = -(7.5 + along * 0.9);
      speedX = -side * (along - 3) * 1.6;
    }
    const speed = Math.sqrt(speedX * speedX + speedZ * speedZ);
    if (speed > BALL_FASTEST) {
      speedX *= BALL_FASTEST / speed;
      speedZ *= BALL_FASTEST / speed;
    }
    if (z > TABLE_HALF.z + 4.5) {
      isInPlay = false;
      next = time + BALL_BACK_SECONDS;
      continue;
    }
    way[step * 2] = x;
    way[step * 2 + 1] = z;
  }
  return way;
}

/** Sine and cosine written down, because machines do not agree on their last digits. */
const SLING_WAY = { x: 0.5816830894638836, z: 0.8134155047893737 };
/** How far a place is from the inner side of a rubber wall, or `null` beside it. */
function getSlingDistance({ x: middleX, z: middleZ, half, side }: Sling, x: number, z: number): { distance: number; normalX: number; normalZ: number } | null {
  const [awayX, awayZ] = [x - middleX, z - middleZ];
  const along = -side * awayX * SLING_WAY.x + awayZ * SLING_WAY.z;
  if (along > half || along < -half) return null;
  const [normalX, normalZ] = [-side * SLING_WAY.z, -SLING_WAY.x];
  const distance = awayX * normalX + awayZ * normalZ;
  return distance < -0.6 ? null : { distance, normalX, normalZ };
}

/** Where a ball is on the table, or `null` while it is not in play. */
export function getBall(ball: number, courseTime: number, { seed }: LevelState): { x: number; z: number } | null {
  if (courseTime < 0) return null;
  const way = getGame(seed).ways[ball]!;
  const place = courseTime / BALL_STEP;
  const step = Math.floor(place);
  if (step + 1 >= BALL_STEPS) return null;
  const [x, z, nextX, nextZ] = [way[step * 2]!, way[step * 2 + 1]!, way[step * 2 + 2]!, way[step * 2 + 3]!];
  if (Number.isNaN(x) || Number.isNaN(nextX)) return null;
  return { x: mix(x, nextX, place - step), z: mix(z, nextZ, place - step) };
}

/** Every time a ball meets a bumper, in the order in which it happens. */
export function getBumperHits({ seed }: LevelState): readonly Hit[] {
  return getGame(seed).hits;
}

/** A ball that rolls over the open end drops into the clouds. */
export function getBallDrop(z: number): number {
  const beyond = Math.max(0, z - TABLE_HALF.z);
  return beyond ** 2 * 0.55;
}

// ---------------------------------------------------------------- Level

const list = new SolidList();
const TOP = 0;
function addOnTable(solid: Partial<Solid> & Pick<Solid, 'look' | 'shape'>, x: number, y: number, z: number, turn = 0): void {
  const own = rotateAroundY(turn);
  let known: { rotation: Quaternion; pose: Pose } | null = null;
  list.add({
    moves: true, ...solid,
    getPose(courseTime) {
      const rotation = getTableRotation(courseTime);
      if (known?.rotation !== rotation) known = { rotation, pose: { position: rotateVector({ x, y, z }, rotation), rotation: turn === 0 ? rotation : combineRotations(rotation, own) } };
      return known.pose;
    },
  });
}
addOnTable({ look: 'table', shape: { kind: 'box', half: createVector(TABLE_HALF.x, 0.6, TABLE_HALF.z) } }, 0, TOP - 0.6, 0);
for (const side of [-1, 1]) addOnTable({ look: 'tablewall', shape: { kind: 'box', half: createVector(0.4, 1.2, TABLE_HALF.z) } }, side * (TABLE_HALF.x + 0.1), 0.9, 0);
addOnTable({ look: 'tablewall', shape: { kind: 'box', half: createVector(TABLE_HALF.x + 0.5, 1.2, 0.4) } }, 0, 0.9, -TABLE_HALF.z - 0.1);
BUMPERS.forEach(({ x, z, radius }, variant) => addOnTable({ look: 'popbumper', shape: { kind: 'cylinder', radius, halfHeight: BUMPER_HEIGHT / 2 }, bounce: 8.5, variant }, x, BUMPER_HEIGHT / 2, z));
SLINGS.forEach(({ x, z, half, side }, variant) => addOnTable({ look: 'sling', shape: { kind: 'box', half: createVector(half, 0.7, 0.35) }, bounce: 6, variant }, x, 0.7, z, side * SLING_ANGLE));

for (const side of [-1, 1] as const) {
  list.add({
    look: 'flipper', shape: { kind: 'box', half: createVector(FLIPPER_LENGTH / 2, 0.55, 0.42) }, moves: true, knock: 3.4, variant: side,
    getPose(courseTime) {
      const angle = getFlipperAngle(side, courseTime);
      const middle = toTable(side * (FLIPPER_PIVOT.x - (Math.cos(angle) * FLIPPER_LENGTH) / 2), 0.55, FLIPPER_PIVOT.z - (Math.sin(angle) * FLIPPER_LENGTH) / 2, courseTime);
      return { position: middle, rotation: combineRotations(getTableRotation(courseTime), rotateAroundY(side * -angle)) };
    },
  });
}
BALLS.forEach(({ radius }, ball) => list.add({
  look: 'steelball', shape: { kind: 'cylinder', radius, halfHeight: radius }, moves: true, knock: 2.8, variant: ball,
  getPose(courseTime, state) {
    const place = getBall(ball, courseTime, state);
    return place && { position: toTable(place.x, radius - getBallDrop(place.z), place.z, courseTime), rotation: getTableRotation(courseTime) };
  },
}));

const START_COLUMNS = 10;
const START_SPACING = { x: 1.55, z: 1.3 };
/** Rows across the middle of the table, but nobody starts inside of a bumper. */
const STARTS: readonly { x: number; z: number }[] = ((): { x: number; z: number }[] => {
  const starts: { x: number; z: number }[] = [];
  for (let row = 0; starts.length < 100; row++) {
    // From the middle of the table one row further down, one further up, and so on
    const z = (row % 2 ? 1 : -1) * Math.ceil(row / 2) * START_SPACING.z - 1;
    for (let column = 0; column < START_COLUMNS; column++) {
      const x = (column - (START_COLUMNS - 1) / 2 + (row % 2) * 0.4 - 0.2) * START_SPACING.x;
      if (BUMPERS.every((bumper) => Math.hypot(bumper.x - x, bumper.z - z) > bumper.radius + 0.75)) starts.push({ x, z });
    }
  }
  return starts;
})();

export const PINBALL_LEVEL: Level = {
  id: 'pinball',
  name: 'Flipper',
  task: 'Bleib auf dem Tisch und weich den Kugeln aus',
  hint: 'Lauf bergauf und runter von den Platten, die aufleuchten',
  calls: TILTS.slice(1).map(({ at }) => ({ at, text: 'Tilt!', line: 'Der Tisch kippt weiter' })),
  goal: 'stay',
  seconds: PINBALL_SECONDS,
  checkpoints: ONLY_START,
  slide: SLIDE,
  course: null,
  viewReach: 34,
  viewPitch: 0.42,
  touchables: [],
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize),
  getSpawn(_, place) {
    const { x, z } = STARTS[place % STARTS.length]!;
    return createVector(x, findTableHeight(z, 0), z);
  },
  getFallHeight: () => -13,
  getComeback: () => null,
  // Uphill, from where the balls come
  getFacing: () => 0,
  findSolidsNear: () => list.solids,
  getWind: () => ({ x: 0, z: 0 }),
  getBlast,
};
