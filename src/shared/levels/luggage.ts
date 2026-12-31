import { NO_ROTATION, clamp, createVector, hashNumber, smoothStep, wrap } from '../math.ts';
import { ONLY_START, createLevelState } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';

/*
 * "Sperrgepäck": everybody stands on a belt that runs towards the edge, and out of a scanner come whole walls
 * of luggage that knock over whoever is in their way. Every wall has a few gaps and a few low pieces to jump
 * over. Later, a trunk on wheels drives to and fro in every wall and closes one gap while it opens another
 * one. The belt shifts up several times, and with every gear there are fewer ways through.
 */

export const COLUMN_COUNT = 7;
export const COLUMN_WIDTH = 2;
export const FIELD_HALF = { x: (COLUMN_COUNT * COLUMN_WIDTH) / 2, z: 12 };
/** Walls come out of the scanner here, on their way to positive z. */
export const SCANNER_Z = -FIELD_HALF.z - 0.4;
const WALL_FROM = SCANNER_Z - 3;
export const WALL_SPACING = 12;
export const WALL_SLOTS = 4;
export const CRATE_HALF_DEPTH = 0.75;
export const LOW_HEIGHT = 0.95;
export const HIGH_HEIGHT = 2.9;
/** Crates only throw somebody over if they come fast enough, and in every gear they do. */
const KNOCK = 1.8;
/** The floor runs in the same direction as the walls, but much slower. */
export const DRIFT_SHARE = 0.36;

export interface Gear {
  at: number;
  /** How fast the walls come, in meters per second. */
  speed: number;
}
export const GEARS: readonly Gear[] = [{ at: 0, speed: 3.4 }, { at: 13, speed: 4.2 }, { at: 27, speed: 5.1 }, { at: 41, speed: 6 }];

export type Piece = 'gap' | 'low' | 'high';

/** Number of the gear at a time, starting with 0. */
export function getGear(courseTime: number): number {
  return Math.max(0, GEARS.findLastIndex(({ at }) => courseTime >= at));
}

export function getWallSpeed(courseTime: number): number {
  return GEARS[getGear(courseTime)]!.speed;
}

/** How fast the floor carries everybody towards the edge. */
export function getDrift(courseTime: number): number {
  return courseTime < 0 ? 0 : getWallSpeed(courseTime) * DRIFT_SHARE;
}

/** How far the first wall has come since the start. */
export function getWallWay(courseTime: number): number {
  return GEARS.reduce((way, { at, speed }, gear) => way + speed * clamp(courseTime - at, 0, (GEARS[gear + 1]?.at ?? Infinity) - at), 0);
}

export interface Wall {
  /** Counts all walls of a round. */
  number: number;
  z: number;
}

/** Where the wall of a slot is, or `null` before its first turn. */
export function getWall(slot: number, courseTime: number): Wall | null {
  const way = getWallWay(courseTime) - slot * WALL_SPACING;
  if (way <= 0) return null;
  const loop = WALL_SLOTS * WALL_SPACING;
  return { number: slot + WALL_SLOTS * Math.floor(way / loop), z: WALL_FROM + (way % loop) };
}

let piecesFor = NaN;
const piecesOfWalls: (readonly Piece[])[] = [];

export function getPiece(wall: number, column: number, state: LevelState): Piece {
  if (piecesFor !== state.seed) {
    piecesFor = state.seed;
    piecesOfWalls.length = rollingOfWalls.length = 0;
  }
  return (piecesOfWalls[wall] ??= createPieces(wall, state.seed))[column]!;
}

function createPieces(wall: number, seed: number): readonly Piece[] {
  const chances = Array.from({ length: COLUMN_COUNT }, (_, index) => hashNumber(seed * 19 + wall * 71 + index * 5));
  const gaps = wall < 4 ? 3 : 2;
  const lows = wall < 10 ? 2 : 1;
  return chances.map((chance) => {
    const rank = chances.filter((other) => other > chance).length;
    return rank < gaps ? 'gap' : rank < gaps + lows ? 'low' : 'high';
  });
}

/** From this wall on, one of the tall pieces of every wall is on wheels. */
const FIRST_ROLLING = 3;
const ROLLING_PERIOD = 2.8;
/** So long it needs from one column to the other, and then stays there. */
const ROLLING_MOVE = 0.55;

/** A tall piece that drives between its own column and a gap beside it. */
export interface RollingPiece {
  column: number;
  /** The column of the gap that it closes. */
  other: number;
}
const rollingOfWalls: (RollingPiece | null)[] = [];

export function getRollingPiece(wall: number, state: LevelState): RollingPiece | null {
  const isKnown = piecesFor === state.seed && wall in rollingOfWalls;
  if (isKnown) return rollingOfWalls[wall]!;
  const isPiece = (column: number, piece: Piece): boolean => column >= 0 && column < COLUMN_COUNT && getPiece(wall, column, state) === piece;
  const chances = Array.from({ length: COLUMN_COUNT }, (_, column) => [-1, 1].map((side) => ({ column, other: column + side }))).flat()
    .filter(({ column, other }) => isPiece(column, 'high') && isPiece(other, 'gap'));
  const chosen = wall < FIRST_ROLLING ? undefined : chances[Math.floor(hashNumber(state.seed * 29 + wall * 13) * chances.length)];
  return (rollingOfWalls[wall] = chosen ?? null);
}

/** Where it is, from 0 in its own column to 1 in the gap. */
export function getRollingShare(wall: number, courseTime: number): number {
  const seconds = wrap(courseTime + wall * 0.9, ROLLING_PERIOD);
  return smoothStep(0, ROLLING_MOVE, seconds) - smoothStep(ROLLING_PERIOD / 2, ROLLING_PERIOD / 2 + ROLLING_MOVE, seconds);
}

/** What stands in a column at this time. A piece on wheels blocks both of its columns while it drives. */
export function getPieceAt(wall: number, column: number, courseTime: number, state: LevelState): Piece {
  const rolling = getRollingPiece(wall, state);
  if (!rolling || (column !== rolling.column && column !== rolling.other)) return getPiece(wall, column, state);
  const share = getRollingShare(wall, courseTime);
  return (column === rolling.column ? share : 1 - share) > 0.9 ? 'gap' : 'high';
}

export function getColumnX(column: number): number {
  return (column - (COLUMN_COUNT - 1) / 2) * COLUMN_WIDTH;
}

const list = new SolidList();
list.addSlab('deck', 0, 0, FIELD_HALF.x * 2, FIELD_HALF.z * 2, { getDrift });
for (const side of [-1, 1]) list.addBlock('rail', side * (FIELD_HALF.x + 0.25), 0, createVector(0.5, 0.8, FIELD_HALF.z * 2));
list.addBlock('hatch', 0, -SCANNER_Z, createVector(FIELD_HALF.x * 2 + 1, 5, 0.5));
for (let slot = 0; slot < WALL_SLOTS; slot++) {
  for (let column = 0; column < COLUMN_COUNT; column++) {
    for (const [index, height] of [LOW_HEIGHT, HIGH_HEIGHT].entries()) {
      list.add({
        look: 'crate',
        // A little narrower than it looks, so that nobody is knocked over by a corner she has only brushed.
        shape: { kind: 'box', half: createVector(COLUMN_WIDTH / 2 - 0.16, height / 2, CRATE_HALF_DEPTH) },
        moves: true,
        knock: KNOCK,
        variant: (slot * COLUMN_COUNT + column) * 2 + index,
        getPose: (courseTime, state) => {
          const wall = getWall(slot, courseTime);
          if (!wall || getPiece(wall.number, column, state) !== (index === 0 ? 'low' : 'high')) return null;
          const beyond = Math.max(0, wall.z - FIELD_HALF.z - CRATE_HALF_DEPTH) / getWallSpeed(courseTime);
          const drop = 12 * beyond ** 2;
          if (drop > 14) return null;
          const rolling = getRollingPiece(wall.number, state);
          const x = getColumnX(column) + (rolling?.column === column ? (getColumnX(rolling.other) - getColumnX(column)) * getRollingShare(wall.number, courseTime) : 0);
          return { position: createVector(x, height / 2 + 0.01 - drop, wall.z), rotation: NO_ROTATION };
        },
      });
    }
  }
}

const solidsOfColumn = Array.from({ length: COLUMN_COUNT }, (_, column) => list.solids.filter((solid) => (
  solid.look !== 'crate' || Math.abs((Math.floor(solid.variant / 2) % COLUMN_COUNT) - column) <= 2
)));

/** The column of crates somebody at this place belongs to. */
export function findColumn(x: number): number {
  return clamp(Math.round(x / COLUMN_WIDTH + (COLUMN_COUNT - 1) / 2), 0, COLUMN_COUNT - 1);
}

export const LUGGAGE_LEVEL: Level = {
  id: 'luggage',
  name: 'Sperrgepäck',
  task: 'Finde die Lücke, bevor dich das Gepäck runterschiebt',
  hint: 'Durch die Lücken laufen. Gelbe Koffer fahren hin und her',
  calls: GEARS.slice(1).map(({ at }, index) => ({ at, text: `Gang ${index + 2}!`, line: 'Das Band wird schneller' })),
  goal: 'stay',
  seconds: 55,
  checkpoints: ONLY_START,
  slide: 0,
  course: null,
  viewReach: 32,
  viewPitch: 0.42,
  touchables: [],
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize),
  getSpawn(_, place, state) {
    const columns = Math.min(10, Math.max(1, state.groupSize));
    return createVector(((place % columns) - (columns - 1) / 2) * 1.3, 0, 1 + ((Math.floor(place / columns) % 10) - 4) * 1.25);
  },
  getFallHeight: () => -10,
  getComeback: () => null,
  // Towards the scanner
  getFacing: () => 0,
  findSolidsNear: (point) => solidsOfColumn[findColumn(point.x)]!,
  getWind: () => ({ x: 0, z: 0 }),
};
