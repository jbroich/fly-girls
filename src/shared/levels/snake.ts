import { NO_ROTATION, clamp, createVector, hashNumber, mix } from '../math.ts';
import type { Pose, Vec3 } from '../math.ts';
import { ONLY_START, createLevelState } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';
import type { Solid } from '../solid.ts';

/*
 * "Luftschlange": the third final. A dance floor hangs in the sky, and snakes made of paper eat it up, one
 * tile after the other. The room decides where a snake goes and tells it a moment ahead (`rules/snake.ts`);
 * from the bites alone, everybody works out where every part of it is.
 */

/** Width of a tile. */
export const TILE = 2.2;
export const TILE_HALF_HEIGHT = 0.28;
const RING_COUNT = 7;
export const SNAKE_COUNT = 3;
export const SNAKE_SECONDS = 76;
const NEVER = -100;

export interface Tile {
  x: number;
  z: number;
  column: number;
  row: number;
  /** Distance from the middle, counted in tiles. The corners are cut off. */
  ring: number;
}
const getRing = (column: number, row: number): number => Math.ceil(Math.max(Math.abs(column), Math.abs(row), (Math.abs(column) + Math.abs(row)) * 0.7) - 1e-9);

const SIDE = RING_COUNT * 2 + 1;
export const TILES: readonly Tile[] = Array.from({ length: SIDE * SIDE }, (_, index) => {
  const [column, row] = [(index % SIDE) - RING_COUNT, Math.floor(index / SIDE) - RING_COUNT];
  return { x: column * TILE, z: row * TILE, column, row, ring: getRing(column, row) };
}).filter(({ ring }) => ring <= RING_COUNT);
const numbers = new Map(TILES.map(({ column, row }, index) => [getCell(column, row), index]));

function getCell(column: number, row: number): number {
  return (column + 50) * 101 + row + 50;
}

/** How many rings of tiles a group gets. */
export function getRingLimit(groupSize: number): number {
  return groupSize > 40 ? 7 : groupSize > 14 ? 6 : groupSize > 3 ? 5 : 4;
}

export function countSnakes(groupSize: number): number {
  return groupSize > 40 ? 3 : groupSize > 8 ? 2 : 1;
}

/** The tile at a place, or -1 beside all of them. */
export function findTile(x: number, z: number): number {
  return numbers.get(getCell(Math.round(x / TILE), Math.round(z / TILE))) ?? -1;
}

const AROUND = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
/** The up to four tiles beside every tile. */
export const BESIDE: readonly (readonly number[])[] = TILES.map(({ column, row }) => AROUND.flatMap(([columns, rows]) => numbers.get(getCell(column + columns, row + rows)) ?? []));

// ---------------------------------------------------------------- Bites

/** The head has to be above a tile before it is gone. */
export const BITE_DELAY = 0.12;
/** So long a tile trembles before the head arrives. The room has to decide at least that early. */
export const WARNING_SECONDS = 1.15;
/** In the beginning, tiles grow back after this time. */
const GROW_SECONDS = 9;
export const LAST_GROWING = 28;
/** From here on tiles also fall by themselves, from the outside to the inside. */
const FIRST_DECAY = 38;
const LAST_DECAY = 72;

/** When this tile is or was eaten last, by whichever snake. */
function getBite(tile: number, { touches }: LevelState): number {
  let bite = NEVER;
  for (let snake = 0; snake < SNAKE_COUNT; snake++) bite = Math.max(bite, touches[snake * TILES.length + tile]!);
  return bite;
}

function growsBack(bite: number): boolean {
  return bite + BITE_DELAY < LAST_GROWING;
}

/** Course time at which a tile falls by itself. */
function getDecay(tile: number, { seed, groupSize }: LevelState): number {
  const limit = getRingLimit(groupSize);
  const order = (limit - TILES[tile]!.ring) / (limit + 1);
  return FIRST_DECAY + (LAST_DECAY - FIRST_DECAY) * (order * 0.85 + hashNumber(seed * 13 + tile) * 0.15);
}

export function isTileUsed(tile: number, groupSize: number): boolean {
  return tile >= 0 && TILES[tile]!.ring <= getRingLimit(groupSize);
}

/** Seconds since a tile has gone, negative as long as it is there. */
export function getGoneAge(tile: number, courseTime: number, state: LevelState): number {
  const bite = getBite(tile, state);
  const decay = getDecay(tile, state);
  if (bite === NEVER) return courseTime - decay;
  const gone = bite + BITE_DELAY;
  const isBack = growsBack(bite) && courseTime >= gone + GROW_SECONDS;
  return courseTime - (isBack ? decay : Math.min(gone, decay));
}

/** Seconds since it has grown back, or `null` if it never has. */
export function getGrownAge(tile: number, courseTime: number, state: LevelState): number | null {
  const bite = getBite(tile, state);
  if (bite === NEVER || !growsBack(bite)) return null;
  const age = courseTime - bite - BITE_DELAY - GROW_SECONDS;
  return age < 0 ? null : age;
}

/** Whether it carries now, and will still do so for the given time. */
export function isTileSafe(tile: number, courseTime: number, state: LevelState, seconds = 0): boolean {
  return isTileUsed(tile, state.groupSize) && getGoneAge(tile, courseTime, state) + seconds < 0;
}

/** Whether a snake may choose this tile: it is there, and none of them is already on the way. */
export function isTileFree(tile: number, courseTime: number, arrivesAt: number, state: LevelState): boolean {
  const bite = getBite(tile, state);
  return isTileUsed(tile, state.groupSize) && getGoneAge(tile, courseTime, state) < 0 && getDecay(tile, state) > arrivesAt && (bite === NEVER || bite + BITE_DELAY + GROW_SECONDS < courseTime);
}

// ---------------------------------------------------------------- Snakes

const SLOWEST = 4;
const FASTEST = 7.2;
/** In a leap from one tile to a distant one they are faster. */
const LEAP_SPEED = 1.6;
const LEAP_DISTANCE = TILE * 1.6;
export const HEAD_RADIUS = 1.05;
export const SEGMENT_RADIUS = 0.6;
export const SEGMENT_COUNT = 13;
const FIRST_SEGMENTS = 5;
const SEGMENT_DISTANCE = 1.05;
const SEGMENT_HEIGHT = 0.8;
/** No part of a snake is further behind its head than this. */
const TRAIL_SECONDS = 7;

/** When the head of a snake arrives at its first tile. */
export function getFirstBite(snake: number): number {
  return 1.6 + snake * 1.9;
}

/** How long a snake takes from one tile to another. */
export function getWaySeconds(from: Tile, to: Tile, courseTime: number): number {
  const distance = Math.hypot(to.x - from.x, to.z - from.z);
  const speed = mix(SLOWEST, FASTEST, clamp(courseTime / 62, 0, 1));
  return distance / (distance > LEAP_DISTANCE ? speed * LEAP_SPEED : speed);
}

/** They grow while they eat. */
export function countSegments(courseTime: number): number {
  return Math.min(SEGMENT_COUNT, FIRST_SEGMENTS + Math.max(0, courseTime) / 4.5);
}

export interface SnakePart {
  position: Vec3;
  /** Direction in which it moves. */
  facing: number;
}
export interface SnakeShape {
  head: SnakePart;
  segments: readonly SnakePart[];
}

interface Stop {
  x: number;
  y: number;
  z: number;
  at: number;
  /** Length of the way up to here. */
  distance: number;
}

/** The tiles a snake has been to lately and those it is on the way to, in order. */
function findStops(snake: number, courseTime: number, { touches }: LevelState): Stop[] {
  const stops: Stop[] = [];
  for (let tile = 0; tile < TILES.length; tile++) {
    const at = touches[snake * TILES.length + tile]!;
    if (at > courseTime - TRAIL_SECONDS && at !== NEVER) stops.push({ x: TILES[tile]!.x, y: 0, z: TILES[tile]!.z, at, distance: 0 });
  }
  stops.sort((first, second) => first.at - second.at);
  const first = stops[0];
  if (first && first.at <= getFirstBite(snake)) {
    // It comes up out of the clouds, from beyond the edge.
    const away = Math.hypot(first.x, first.z) || 1;
    const entry = Array.from({ length: 9 }, (_, step) => 9 - step).map((step): Stop => ({
      x: first.x + (first.x / away) * step * TILE * 0.8, y: -(step ** 1.7) * 0.42, z: first.z + (first.z / away) * step * TILE * 0.8, at: first.at - step * 0.42, distance: 0,
    }));
    stops.unshift(...entry);
  }
  for (let index = 1; index < stops.length; index++) {
    const [before, stop] = [stops[index - 1]!, stops[index]!];
    stop.distance = before.distance + Math.hypot(stop.x - before.x, stop.y - before.y, stop.z - before.z);
  }
  return stops;
}

function findIndex(stops: readonly Stop[], amount: number, key: 'at' | 'distance'): number {
  let index = stops.length - 2;
  while (index > 0 && stops[index]![key] > amount) index--;
  return index;
}

/** How far the head has come at this moment. */
function findDistance(stops: readonly Stop[], courseTime: number): number {
  const index = findIndex(stops, courseTime, 'at');
  const [from, to] = [stops[index]!, stops[index + 1]!];
  return mix(from.distance, to.distance, clamp((courseTime - from.at) / (to.at - from.at), 0, 1));
}

/** The place after so many meters of the way. Holes are crossed in an arc. */
function findPlace(stops: readonly Stop[], distance: number): Vec3 {
  const index = findIndex(stops, distance, 'distance');
  const [from, to] = [stops[index]!, stops[index + 1]!];
  const length = to.distance - from.distance;
  const share = clamp((distance - from.distance) / length, 0, 1);
  const place = createVector(mix(from.x, to.x, share), mix(from.y, to.y, share), mix(from.z, to.z, share));
  if (length > LEAP_DISTANCE && from.y === 0 && to.y === 0) place.y += 4 * Math.min(3.4, length * 0.34) * share * (1 - share);
  return place;
}

/** Round where the way has corners, but never faster than the snake. */
const CORNER = 0.65;
function findPart(stops: readonly Stop[], distance: number, sunk: number): SnakePart {
  const [back, here, ahead] = [findPlace(stops, distance - CORNER), findPlace(stops, distance), findPlace(stops, distance + CORNER)];
  return {
    position: createVector((back.x + ahead.x) / 4 + here.x / 2, (back.y + ahead.y) / 4 + here.y / 2 - sunk, (back.z + ahead.z) / 4 + here.z / 2),
    facing: Math.atan2(back.x - ahead.x, back.z - ahead.z),
  };
}

function createShape(snake: number, courseTime: number, state: LevelState): SnakeShape | null {
  if (snake >= countSnakes(state.groupSize) || courseTime < 0) return null;
  const stops = findStops(snake, courseTime, state);
  if (stops.length < 2) return null;
  // With nothing left to eat it sinks back into the clouds.
  const idle = Math.max(0, courseTime - stops.at(-1)!.at - 0.3);
  if (idle > 3) return null;
  const getSunk = (behind: number): number => 7 * Math.max(0, idle - behind * 0.06) ** 2;
  const headDistance = findDistance(stops, courseTime);
  const count = Math.ceil(countSegments(courseTime));
  const segments: SnakePart[] = [];
  for (let segment = 0; segment < count; segment++) {
    const distance = headDistance - HEAD_RADIUS * 0.55 - (segment + 0.6) * SEGMENT_DISTANCE;
    if (distance < 0) break;
    segments.push(findPart(stops, distance, getSunk(segment + 1)));
  }
  return { head: findPart(stops, headDistance, getSunk(0)), segments };
}

// The physics ask for the same few moments again and again, once for every part of every snake.
interface Known {
  touches: readonly number[] | null;
  at: number;
  shapes: (SnakeShape | null | undefined)[];
}
const known: Known[] = Array.from({ length: 4 }, () => ({ touches: null, at: NaN, shapes: [] }));
let oldest = 0;

/** Where all parts of a snake are, or `null` while it is not there. */
export function getSnake(snake: number, courseTime: number, state: LevelState): SnakeShape | null {
  let entry = known.find(({ at, touches }) => at === courseTime && touches === state.touches);
  if (!entry) {
    entry = known[oldest]!;
    oldest = (oldest + 1) % known.length;
    Object.assign(entry, { at: courseTime, touches: state.touches, shapes: [] });
  }
  const shape = entry.shapes[snake];
  if (shape !== undefined) return shape;
  return (entry.shapes[snake] = createShape(snake, courseTime, state));
}

// ---------------------------------------------------------------- Level

const list = new SolidList();
TILES.forEach(({ x, z }, tile) => {
  const pose = { position: createVector(x, -TILE_HALF_HEIGHT, z), rotation: NO_ROTATION };
  list.add({
    look: 'dancetile', shape: { kind: 'box', half: createVector(TILE / 2, TILE_HALF_HEIGHT, TILE / 2) }, variant: tile,
    getPose: (courseTime, state) => (isTileSafe(tile, courseTime, state) ? pose : null),
  });
});
const parts: Solid[] = [];
for (let snake = 0; snake < SNAKE_COUNT; snake++) {
  const addPart = (solid: Omit<Parameters<SolidList['add']>[0], 'getPose'>, height: number, find: (shape: SnakeShape) => SnakePart | undefined): void => {
    list.add({
      moves: true, variant: snake, ...solid,
      getPose(courseTime, state): Pose | null {
        const shape = getSnake(snake, courseTime, state);
        const part = shape && find(shape);
        return part ? { position: createVector(part.position.x, part.position.y + height, part.position.z), rotation: NO_ROTATION } : null;
      },
    });
    parts.push(list.solids.at(-1)!);
  };
  addPart({ look: 'snakehead', shape: { kind: 'cylinder', radius: HEAD_RADIUS, halfHeight: 0.85 }, knock: 2.6 }, 0.9, ({ head }) => head);
  for (let segment = 0; segment < SEGMENT_COUNT; segment++) {
    // Its back throws up whoever lands on it, so that nobody can ride on it until the end.
    addPart({ look: 'snakebody', shape: { kind: 'cylinder', radius: SEGMENT_RADIUS, halfHeight: SEGMENT_HEIGHT / 2 }, bounce: 4.5, launch: { up: 10, forward: 0 } }, SEGMENT_HEIGHT / 2 + 0.03, ({ segments }) => segments[segment]);
  }
}

/** The tiles around every tile, and all parts of the snakes. */
const solidsAround = new Map<number, readonly Solid[]>();
function findSolidsNear({ x, z }: Vec3): readonly Solid[] {
  const [column, row] = [clamp(Math.round(x / TILE), -RING_COUNT - 2, RING_COUNT + 2), clamp(Math.round(z / TILE), -RING_COUNT - 2, RING_COUNT + 2)];
  const key = getCell(column, row);
  let near = solidsAround.get(key);
  if (!near) {
    const tiles = [-1, 0, 1].flatMap((rows) => [-1, 0, 1].flatMap((columns) => numbers.get(getCell(column + columns, row + rows)) ?? []));
    near = [...tiles.map((tile) => list.solids[tile]!), ...parts];
    solidsAround.set(key, near);
  }
  return near;
}

/** Every second tile first, so that everybody has room in the beginning. */
const starts = [...TILES].sort((first, second) => Math.abs((first.column + first.row) % 2) - Math.abs((second.column + second.row) % 2) || first.ring - second.ring);
function getStart(place: number, groupSize: number): Vec3 {
  const used = starts.filter(({ ring }) => ring < getRingLimit(groupSize));
  // Spread over the whole floor instead of all in the middle
  const half = used.filter(({ column, row }) => (column + row) % 2 === 0);
  const pool = groupSize <= half.length ? half : used;
  // People who only watch have a place beyond the group.
  const tile = pool[(place * Math.max(1, Math.floor(pool.length / groupSize))) % pool.length]!;
  return createVector(tile.x, 0, tile.z);
}

export const SNAKE_LEVEL: Level = {
  id: 'snake',
  name: 'Luftschlange',
  task: 'Bleib oben, die Schlange frisst den Boden auf',
  hint: 'Rote Kacheln frisst sie als Nächstes',
  calls: [{ at: LAST_GROWING, text: 'Kohldampf!', line: 'Ab jetzt wächst nichts mehr nach' }],
  goal: 'last',
  seconds: SNAKE_SECONDS,
  checkpoints: ONLY_START,
  slide: 0,
  course: null,
  viewReach: 32,
  viewPitch: 0.52,
  touchables: [],
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize, { touches: Array.from({ length: TILES.length * SNAKE_COUNT }, () => NEVER) }),
  getSpawn: (_, place, state) => getStart(place, state.groupSize),
  getFallHeight: () => -8,
  getComeback: () => null,
  getFacing(place, state) {
    const { x, z } = getStart(place, state.groupSize);
    return Math.atan2(x, z);
  },
  findSolidsNear,
  getWind: () => ({ x: 0, z: 0 }),
};
