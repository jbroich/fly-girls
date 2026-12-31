import { NO_ROTATION, clamp, createVector, hashNumber } from '../math.ts';
import { ONLY_START, createLevelState } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';

/*
 * "Sperrgepäck": out of a scanner come whole walls of luggage and push everybody towards the edge. Every wall
 * has a few gaps and a few low pieces to jump over, and with time there are fewer of them and they come faster.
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
const FIRST_SPEED = 3;
const ACCELERATION = 0.045;

export type Piece = 'gap' | 'low' | 'high';

export function getWallSpeed(courseTime: number): number {
  return FIRST_SPEED + ACCELERATION * Math.max(0, courseTime);
}

export interface Wall {
  /** Counts all walls of a round. */
  number: number;
  z: number;
}

/** Where the wall of a slot is, or `null` before its first turn. */
export function getWall(slot: number, courseTime: number): Wall | null {
  const seconds = Math.max(0, courseTime);
  const way = FIRST_SPEED * seconds + (ACCELERATION * seconds ** 2) / 2 - slot * WALL_SPACING;
  if (way <= 0) return null;
  const loop = WALL_SLOTS * WALL_SPACING;
  return { number: slot + WALL_SLOTS * Math.floor(way / loop), z: WALL_FROM + (way % loop) };
}

let piecesFor = NaN;
const piecesOfWalls: (readonly Piece[])[] = [];

export function getPiece(wall: number, column: number, state: LevelState): Piece {
  if (piecesFor !== state.seed) {
    piecesFor = state.seed;
    piecesOfWalls.length = 0;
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

export function getColumnX(column: number): number {
  return (column - (COLUMN_COUNT - 1) / 2) * COLUMN_WIDTH;
}

const list = new SolidList();
list.addSlab('deck', 0, 0, FIELD_HALF.x * 2, FIELD_HALF.z * 2);
for (const side of [-1, 1]) list.addBlock('rail', side * (FIELD_HALF.x + 0.25), 0, createVector(0.5, 0.8, FIELD_HALF.z * 2));
list.addBlock('hatch', 0, -SCANNER_Z, createVector(FIELD_HALF.x * 2 + 1, 5, 0.5));
for (let slot = 0; slot < WALL_SLOTS; slot++) {
  for (let column = 0; column < COLUMN_COUNT; column++) {
    for (const [index, height] of [LOW_HEIGHT, HIGH_HEIGHT].entries()) {
      list.add({
        look: 'crate',
        shape: { kind: 'box', half: createVector(COLUMN_WIDTH / 2 - 0.03, height / 2, CRATE_HALF_DEPTH) },
        moves: true,
        variant: (slot * COLUMN_COUNT + column) * 2 + index,
        getPose: (courseTime, state) => {
          const wall = getWall(slot, courseTime);
          if (!wall || getPiece(wall.number, column, state) !== (index === 0 ? 'low' : 'high')) return null;
          const beyond = Math.max(0, wall.z - FIELD_HALF.z - CRATE_HALF_DEPTH) / getWallSpeed(courseTime);
          const drop = 12 * beyond ** 2;
          return drop > 14 ? null : { position: createVector(getColumnX(column), height / 2 + 0.01 - drop, wall.z), rotation: NO_ROTATION };
        },
      });
    }
  }
}

const solidsOfColumn = Array.from({ length: COLUMN_COUNT }, (_, column) => list.solids.filter((solid) => (
  solid.look !== 'crate' || Math.abs((Math.floor(solid.variant / 2) % COLUMN_COUNT) - column) <= 1
)));

/** The column of crates somebody at this place belongs to. */
export function findColumn(x: number): number {
  return clamp(Math.round(x / COLUMN_WIDTH + (COLUMN_COUNT - 1) / 2), 0, COLUMN_COUNT - 1);
}

export const LUGGAGE_LEVEL: Level = {
  id: 'luggage',
  name: 'Sperrgepäck',
  task: 'Finde die Lücke, bevor dich das Gepäck runterschiebt',
  hint: 'Durch die Lücken laufen, über die flachen Koffer springen',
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
