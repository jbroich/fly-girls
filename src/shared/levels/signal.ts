import { NO_ROTATION, clamp, createVector, hashNumber, smoothStep } from '../math.ts';
import type { Vec3 } from '../math.ts';
import { ONLY_START, createLevelState } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';
import type { Solid } from '../solid.ts';

/*
 * "Funkzeichen": a field of tiles with signs. The tower shows one of them, and shortly after all tiles with
 * another sign fall away. There are fewer right ones every time, and later the signs are covered as soon as
 * the tower calls, so everybody has to remember them. And now and then the tower corrects itself.
 */

export interface Sign {
  name: string;
  color: string;
}
export const SIGNS: readonly Sign[] = [
  { name: 'Propeller', color: '#ff6b4a' }, { name: 'Wolke', color: '#4aa8ff' }, { name: 'Stern', color: '#ffc22e' },
  { name: 'Herz', color: '#f0559a' }, { name: 'Blitz', color: '#8a5cf0' }, { name: 'Blatt', color: '#35c27f' },
];

export const FIELD_SIDE = 7;
export const TILE_SIZE = 3.1;
const TILE_HALF_HEIGHT = 0.35;
export const TILE_COUNT = FIELD_SIDE ** 2;
const CALL_COUNT = 8;
const GONE_SECONDS = 2.1;
const BACK_SECONDS = 0.9;
const TREMBLE_SECONDS = 0.3;
/** From this call on, the signs are covered when the tower calls. */
const COVERED_FROM = 3;
const RIGHT_SHARES = [0.38, 0.33, 0.28, 0.24, 0.2, 0.17, 0.14, 0.12];

export interface Call {
  index: number;
  /** Course times: the signs are there, the tower calls, the wrong tiles fall, they come back. */
  startsAt: number;
  calledAt: number;
  fallsAt: number;
  backAt: number;
  isCovered: boolean;
  /** When the tower takes back a wrong sign and shows the right one, or `null` if it is right at once. */
  correctedAt: number | null;
}
/** In these calls, the tower first shows a wrong sign for so long. */
const CORRECTED_CALLS: readonly number[] = [2, 4, 6, 7];
const WRONG_SECONDS = 1.25;

export const CALLS: readonly Call[] = ((): Call[] => {
  const calls: Call[] = [];
  let startsAt = 0;
  for (let index = 0; index < CALL_COUNT; index++) {
    const calledAt = startsAt + Math.max(2, 3.4 - index * 0.25);
    const correctedAt = CORRECTED_CALLS.includes(index) ? calledAt + WRONG_SECONDS : null;
    const fallsAt = (correctedAt ?? calledAt) + Math.max(1.7, 3.7 - index * 0.35);
    const backAt = fallsAt + GONE_SECONDS;
    calls.push({ index, startsAt, calledAt, fallsAt, backAt, isCovered: index >= COVERED_FROM, correctedAt });
    startsAt = backAt + BACK_SECONDS;
  }
  return calls;
})();

export function getCall(courseTime: number): Call {
  return CALLS.findLast((call) => call.startsAt <= courseTime) ?? CALLS[0]!;
}

export function getTilePlace(tile: number): Vec3 {
  const middle = (FIELD_SIDE - 1) / 2;
  return createVector(((tile % FIELD_SIDE) - middle) * TILE_SIZE, 0, (Math.floor(tile / FIELD_SIDE) - middle) * TILE_SIZE);
}

/** Small groups only get the inner field. */
export function isTileUsed(tile: number, groupSize: number): boolean {
  if (groupSize > 16) return true;
  const { x, z } = getTilePlace(tile);
  return Math.max(Math.abs(x), Math.abs(z)) < TILE_SIZE * 2.5;
}

interface Field {
  /** The sign of every tile. */
  signs: readonly number[];
  called: number;
  /** What the tower shows before it corrects itself. */
  wrong: number;
}
let fieldsFor = NaN;
let fields: readonly Field[] = [];

/** The signs of all calls of a round, the same on every machine. */
export function getField(call: Call, state: LevelState): Field {
  const key = state.seed * 2 + (state.groupSize > 16 ? 1 : 0);
  if (key !== fieldsFor) {
    fieldsFor = key;
    const tiles = Array.from({ length: TILE_COUNT }, (_, tile) => tile).filter((tile) => isTileUsed(tile, state.groupSize));
    fields = CALLS.map(({ index }) => {
      const called = Math.floor(hashNumber(state.seed * 31 + index * 11) * SIGNS.length);
      const rightCount = Math.max(1, Math.round(tiles.length * (RIGHT_SHARES[index] ?? 0)));
      const order = [...tiles].sort((first, second) => hashNumber(state.seed * 7 + index * 97 + first) - hashNumber(state.seed * 7 + index * 97 + second));
      const signs = Array.from({ length: TILE_COUNT }, (_, tile) => (called + 1 + Math.floor(hashNumber(state.seed * 5 + index * 53 + tile * 3) * (SIGNS.length - 1))) % SIGNS.length);
      for (const tile of order.slice(0, rightCount)) signs[tile] = called;
      return { signs, called, wrong: (called + 1 + Math.floor(hashNumber(state.seed * 13 + index * 3) * (SIGNS.length - 1))) % SIGNS.length };
    });
  }
  return fields[call.index]!;
}

/** The sign that the tower shows after a call. */
export function getShownSign(call: Call, courseTime: number, state: LevelState): number {
  const { called, wrong } = getField(call, state);
  return call.correctedAt !== null && courseTime < call.correctedAt ? wrong : called;
}

export function isTileRight(tile: number, call: Call, state: LevelState): boolean {
  const { signs, called } = getField(call, state);
  return signs[tile] === called;
}

/** How far a tile has sunk, or `null` while it is gone. */
export function getTileDrop(tile: number, courseTime: number, state: LevelState): number | null {
  const call = getCall(courseTime);
  if (courseTime < call.fallsAt || isTileRight(tile, call, state)) return 0;
  if (courseTime > call.backAt) return 6 * (1 - smoothStep(call.backAt, call.backAt + BACK_SECONDS - 0.1, courseTime));
  const age = courseTime - call.fallsAt - TREMBLE_SECONDS;
  return age < 0 ? 0 : age > 0.9 ? null : 15 * age ** 2;
}

/** Whether the signs can be seen right now. */
export function areSignsVisible(courseTime: number): boolean {
  const call = getCall(courseTime);
  return !call.isCovered || courseTime < call.calledAt || courseTime > call.fallsAt;
}

const list = new SolidList();
for (let tile = 0; tile < TILE_COUNT; tile++) {
  const place = getTilePlace(tile);
  list.add({
    look: 'tile', shape: { kind: 'box', half: createVector(TILE_SIZE / 2 - 0.06, TILE_HALF_HEIGHT, TILE_SIZE / 2 - 0.06) }, moves: true, variant: tile,
    getPose: (courseTime, state) => {
      const drop = isTileUsed(tile, state.groupSize) ? getTileDrop(tile, courseTime, state) : null;
      return drop === null ? null : { position: createVector(place.x, -TILE_HALF_HEIGHT - drop, place.z), rotation: NO_ROTATION };
    },
  });
}

export function findTile(point: Vec3): number {
  const middle = (FIELD_SIDE - 1) / 2;
  const [column, row] = [Math.round(point.x / TILE_SIZE + middle), Math.round(point.z / TILE_SIZE + middle)];
  return column < 0 || row < 0 || column >= FIELD_SIDE || row >= FIELD_SIDE ? -1 : row * FIELD_SIDE + column;
}

const neighborsOfCell = new Map<number, Solid[]>();
for (let column = -1; column <= FIELD_SIDE; column++) {
  for (let row = -1; row <= FIELD_SIDE; row++) {
    neighborsOfCell.set(row * 100 + column, list.solids.filter((_, tile) => Math.abs((tile % FIELD_SIDE) - column) <= 1 && Math.abs(Math.floor(tile / FIELD_SIDE) - row) <= 1));
  }
}

function findSolidsNear(point: Vec3): readonly Solid[] {
  const middle = (FIELD_SIDE - 1) / 2;
  return neighborsOfCell.get(Math.round(point.z / TILE_SIZE + middle) * 100 + Math.round(point.x / TILE_SIZE + middle)) ?? [];
}

export const SIGNAL_LEVEL: Level = {
  id: 'signal',
  name: 'Funkzeichen',
  task: 'Stell dich auf das Zeichen, das der Tower funkt',
  hint: 'Merk dir, wo welches Zeichen liegt',
  calls: CALLS.flatMap(({ correctedAt }) => (correctedAt === null ? [] : [{ at: correctedAt, text: 'Korrektur!', line: 'Der Tower meint ein anderes Zeichen' }])),
  goal: 'stay',
  seconds: CALLS.at(-1)!.backAt,
  checkpoints: ONLY_START,
  slide: 0,
  course: null,
  viewReach: 34,
  viewPitch: 0.45,
  touchables: [],
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize),
  getSpawn(_, place, state) {
    const columns = Math.ceil(Math.sqrt(state.groupSize));
    const width = (state.groupSize > 16 ? FIELD_SIDE : FIELD_SIDE - 2) * TILE_SIZE - 2.4;
    const spacing = columns > 1 ? clamp(width / (columns - 1), 0, 2) : 0;
    const middle = (columns - 1) / 2;
    return createVector(((place % columns) - middle) * spacing, 0, (Math.floor(place / columns) - middle) * spacing);
  },
  getFallHeight: () => -10,
  getComeback: () => null,
  getFacing: () => 0,
  findSolidsNear,
  getWind: () => ({ x: 0, z: 0 }),
};
