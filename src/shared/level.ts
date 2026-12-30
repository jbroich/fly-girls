import type { Quaternion, Vec3 } from './math.ts';
import { rotateBack, toLocal } from './math.ts';
import type { Solid } from './solid.ts';

/*
 * What a level is for physics, bots, room and picture. Everything that moves is a function of the course
 * time, which is the number of seconds since the start signal, and of the state of the level. Server and
 * browsers therefore agree on every obstacle, and only what players change has to be sent.
 */

export type LevelId = 'morning' | 'evening' | 'storm';

export interface Checkpoint {
  distance: number;
  height: number;
  name: string;
}

export interface Section {
  from: number;
  to: number;
  name: string;
  hint: string;
}

/** A parcel of the Abendpost. */
export interface Parcel {
  id: number;
  isBig: boolean;
  /** Who carries it, 0 if it lies somewhere. */
  holder: number;
  x: number;
  y: number;
  z: number;
  /** Course time from which it can be taken. Until then it is still on its way. */
  freeAt: number;
}

/** How the raft of the Gewitternacht leans: from one slope to the next one since a course time. */
export interface Tilt {
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  since: number;
}

/** A gust that a pilot who fell off blows across the raft. */
export interface Puff {
  angle: number;
  at: number;
}

/** What players change. Every level only uses its own part. */
export interface LevelState {
  /** Decides about everything random in this round. */
  seed: number;
  groupSize: number;
  /** Course time of the last touch per cushion. */
  cushionTouches: number[];
  parcels: Parcel[];
  tilt: Tilt;
  puffs: Puff[];
}

export function createLevelState(seed = 1, groupSize = 2, change: Partial<LevelState> = {}): LevelState {
  return {
    seed, groupSize, cushionTouches: [], parcels: [], tilt: { fromX: 0, fromZ: 0, toX: 0, toZ: 0, since: 0 }, puffs: [], ...change,
  };
}

export interface Level {
  id: LevelId;
  name: string;
  /** One line that explains what to do. */
  task: string;
  /** Longest duration of a round. */
  seconds: number;
  /** Whoever gets below has fallen off. */
  fallHeight: number;
  checkpoints: readonly Checkpoint[];
  /** How fast a slope of 45 degrees would pull somebody down, in meters per second. */
  slide: number;
  /** Whether a fall ends the round for a pilot. */
  isKnockout: boolean;
  solids: readonly Solid[];
  createState(seed: number, groupSize: number): LevelState;
  /** Where somebody starts, and with a course time where she comes back. */
  getSpawn(checkpointIndex: number, place: number, state: LevelState, courseTime?: number): Vec3;
  /** Direction in which a pilot looks at the start. */
  getFacing(place: number, state: LevelState): number;
  /** The solids that could touch a pilot at this point. */
  findSolidsNear(point: Vec3): readonly Solid[];
  getWind(point: Vec3, courseTime: number, state: LevelState): { x: number; z: number };
  /** Notes that somebody stands on a solid. Returns whether everybody has to know. */
  touch?(solid: Solid, courseTime: number, state: LevelState): boolean;
  /** A blow that hits the point within the last step. */
  getBlast?(point: Vec3, courseTime: number, seconds: number, state: LevelState): Vec3 | null;
}

export interface Floor {
  point: Vec3;
  rotation: Quaternion;
}

/** Where somebody at this point would land if she fell straight down. */
export function findFloor(level: Level, point: Vec3, courseTime: number, state: LevelState): Floor | null {
  let floor: Floor | null = null;
  for (const solid of level.findSolidsNear(point)) {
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
export function hasFloor(level: Level, point: Vec3, courseTime: number, state: LevelState): boolean {
  for (const solid of level.findSolidsNear(point)) {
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
