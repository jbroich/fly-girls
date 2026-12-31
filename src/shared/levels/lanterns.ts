import { NO_ROTATION, createVector, hashNumber } from '../math.ts';
import type { Vec3 } from '../math.ts';
import { ONLY_START, createLevelState } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';
import type { Solid } from '../solid.ts';

/*
 * "Lampionnacht": the other final. Four floors of paper lanterns hang above each other in the night. A
 * lantern lights up as soon as somebody steps on it, burns out, and leaves a hole. Below the last floor there
 * is nothing. Later the lanterns burn out by themselves, so that it always comes to an end.
 */

export const FLOOR_COUNT = 4;
export const FLOOR_DISTANCE = 5.2;
/** From the middle of a lantern to the middle of one of its sides. */
export const LANTERN_INSIDE = 1.22;
const LANTERN_HALF_HEIGHT = 0.3;
/** Seconds from the first step until it lets go, and until it is gone from the picture. */
export const BURN_SECONDS = 1.1;
export const BURNT_SECONDS = 1.7;
const RING_COUNT = 7;
const LANTERNS_SECONDS = 80;
/** From here on they also burn out without anybody, from the outside to the inside. */
const FIRST_DECAY = 32;
const LAST_DECAY = 76;
const NEVER = -100;

export interface Lantern {
  x: number;
  y: number;
  z: number;
  floor: number;
  /** Distance from the middle, counted in lanterns. */
  ring: number;
  /** Place in the grid. */
  column: number;
  row: number;
}

const COLUMN_WIDTH = LANTERN_INSIDE * 2;
const ROW_DEPTH = COLUMN_WIDTH * Math.sin(Math.PI / 3);

export const LANTERNS: readonly Lantern[] = Array.from({ length: FLOOR_COUNT }, (_, floor) => floor).flatMap((floor) => {
  const lanterns: Lantern[] = [];
  for (let row = -RING_COUNT; row <= RING_COUNT; row++) {
    for (let column = -RING_COUNT; column <= RING_COUNT; column++) {
      const ring = Math.max(Math.abs(row), Math.abs(column), Math.abs(row + column));
      if (ring <= RING_COUNT) lanterns.push({ x: (column + row / 2) * COLUMN_WIDTH, y: -floor * FLOOR_DISTANCE, z: row * ROW_DEPTH, floor, ring, column, row });
    }
  }
  return lanterns;
});

const numbers = new Map(LANTERNS.map(({ floor, column, row }, index) => [getCell(floor, column, row), index]));
function getCell(floor: number, column: number, row: number): number {
  return floor * 10_000 + (column + 20) * 100 + row + 20;
}

/** How many rings of lanterns a group gets. */
export function getRingLimit(groupSize: number): number {
  return groupSize > 28 ? 7 : groupSize > 14 ? 6 : groupSize > 6 ? 5 : 4;
}

/** The lantern at a place of a floor, or -1 beside all of them. */
export function findLantern(floor: number, x: number, z: number): number {
  // To the closest one of a grid of hexagons: round all three directions and correct the worst one.
  const row = z / ROW_DEPTH;
  const column = x / COLUMN_WIDTH - row / 2;
  const third = -row - column;
  let [nearColumn, nearRow, nearThird] = [Math.round(column), Math.round(row), Math.round(third)];
  const [offColumn, offRow, offThird] = [Math.abs(nearColumn - column), Math.abs(nearRow - row), Math.abs(nearThird - third)];
  if (offColumn > offRow && offColumn > offThird) nearColumn = -nearRow - nearThird;
  else if (offRow > offThird) nearRow = -nearColumn - nearThird;
  return numbers.get(getCell(floor, nearColumn, nearRow)) ?? -1;
}

export function findFloorBelow(height: number): number {
  return Math.min(FLOOR_COUNT - 1, Math.max(0, Math.ceil((-height - 0.6) / FLOOR_DISTANCE)));
}

const AROUND = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]] as const;
/** The up to six lanterns beside every lantern. */
export const BESIDE: readonly (readonly number[])[] = LANTERNS.map(({ floor, column, row }) => (
  AROUND.flatMap(([columns, rows]) => numbers.get(getCell(floor, column + columns, row + rows)) ?? [])
));

/** Course time at which a lantern burns out by itself. */
function getDecay(index: number, { seed, groupSize }: LevelState): number {
  const { ring, floor } = LANTERNS[index]!;
  const limit = getRingLimit(groupSize);
  // The upper floor goes first, and the middle of the lowest one last.
  const order = ((limit - ring) / (limit + 1) + floor * 0.55) / (1 + (FLOOR_COUNT - 1) * 0.55);
  return FIRST_DECAY + (LAST_DECAY - FIRST_DECAY) * Math.min(1, order * 0.86 + hashNumber(seed * 13 + index) * 0.14);
}

/** Seconds since a lantern has begun to burn, negative before. */
export function getBurnAge(index: number, courseTime: number, state: LevelState): number {
  const touchedAt = state.touches[index]!;
  const decaysAt = getDecay(index, state);
  return courseTime - (touchedAt === NEVER ? decaysAt : Math.min(touchedAt, decaysAt));
}

export function isLanternUsed(index: number, groupSize: number): boolean {
  return LANTERNS[index]!.ring <= getRingLimit(groupSize);
}

/** Whether it carries, and will still do so for the given time. */
export function isLanternSafe(index: number, courseTime: number, state: LevelState, seconds = 0): boolean {
  return index >= 0 && isLanternUsed(index, state.groupSize) && getBurnAge(index, courseTime + seconds, state) < BURN_SECONDS;
}

const list = new SolidList();
LANTERNS.forEach(({ x, y, z }, index) => {
  const pose = { position: createVector(x, y - LANTERN_HALF_HEIGHT, z), rotation: NO_ROTATION };
  // A little wider than the side, so that the corners between three of them are closed.
  list.add({
    look: 'lantern', shape: { kind: 'cylinder', radius: LANTERN_INSIDE * 1.09, halfHeight: LANTERN_HALF_HEIGHT }, touchable: index, variant: index,
    getPose: (courseTime, state) => (isLanternSafe(index, courseTime, state) ? pose : null),
  });
});

/** The solids around a place, looked up in squares of this size. */
const LOOKUP_SIZE = 2.5;
const solidsAround = new Map<number, readonly Solid[]>();
function findSolidsNear({ x, y, z }: Vec3): readonly Solid[] {
  const floor = findFloorBelow(y);
  const [column, row] = [Math.round(x / LOOKUP_SIZE), Math.round(z / LOOKUP_SIZE)];
  const key = getCell(floor, column, row);
  let near = solidsAround.get(key);
  if (!near) {
    near = list.solids.filter((_, index) => {
      const lantern = LANTERNS[index]!;
      return lantern.floor === floor && Math.hypot(lantern.x - column * LOOKUP_SIZE, lantern.z - row * LOOKUP_SIZE) < LOOKUP_SIZE * Math.SQRT1_2 + LANTERN_INSIDE * 1.1 + 0.6;
    });
    solidsAround.set(key, near);
  }
  return near;
}

/** Every second lantern first, so that nobody steps on the one of somebody else at once. */
function getStarts(groupSize: number): readonly Lantern[] {
  const used = LANTERNS.filter(({ floor, ring }) => floor === 0 && ring <= getRingLimit(groupSize));
  const getOrder = ({ column, row }: Lantern): number => ((column - row) % 3 + 3) % 3;
  return [...used].sort((first, second) => getOrder(first) - getOrder(second));
}

export const LANTERNS_LEVEL: Level = {
  id: 'lanterns',
  name: 'Lampionnacht',
  task: 'Bleib in Bewegung, jeder Lampion trägt nur einmal',
  hint: 'Jeder Schritt zündet einen Lampion an, dann brennt er durch',
  goal: 'last',
  seconds: LANTERNS_SECONDS,
  checkpoints: ONLY_START,
  slide: 0,
  course: null,
  viewReach: 30,
  viewPitch: 0.52,
  touchables: LANTERNS.map(({ x, y, z }, index) => ({
    position: createVector(x, y, z), isFloor: true,
    isReady: (courseTime, state) => courseTime >= 0 && getBurnAge(index, courseTime, state) < 0,
  })),
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize, { touches: LANTERNS.map(() => NEVER) }),
  getSpawn(_, place, state) {
    const starts = getStarts(state.groupSize);
    const { x, z } = starts[place % starts.length]!;
    // Where there are more pilots than lanterns, two share one.
    const beside = place >= starts.length ? 0.45 : 0;
    return createVector(x + beside, 0, z);
  },
  getFallHeight: () => -(FLOOR_COUNT - 1) * FLOOR_DISTANCE - 6,
  getComeback: () => null,
  getFacing(place, state) {
    const { x, z } = LANTERNS_LEVEL.getSpawn(0, place, state);
    return Math.atan2(x, z);
  },
  findSolidsNear,
  getWind: () => ({ x: 0, z: 0 }),
};
