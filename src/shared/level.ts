import type { Quaternion, Vec3 } from './math.ts';
import { rotateAroundX, rotateBack, toLocal } from './math.ts';
import type { Solid } from './solid.ts';

/*
 * What a level is for physics, bots, room and picture. Everything that moves is a function of the course
 * time, which is the number of seconds since the start signal, and of the state of the level. Server and
 * browsers therefore agree on every obstacle, and only what players change has to be sent.
 */

export type LevelId = 'morning' | 'rotor' | 'rollers' | 'signal' | 'luggage' | 'storm';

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

/** The way of a race, for the display and the camera. */
export interface Course {
  sections: readonly Section[];
  startLine: number;
  finishDistance: number;
  /** Height of the floor at a distance from the start. */
  getHeight(distance: number): number;
  /** Where the pilot stands and watches who arrived after so many others. */
  getRestPlace(order: number): Vec3;
}

/** Something that reacts to being touched, for example a cushion that gives way or a door that bursts open. */
export interface Touchable {
  position: Vec3;
  /** Whether it only reacts to somebody who stands on it. */
  isFloor: boolean;
  isReady(courseTime: number, state: LevelState): boolean;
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
  /** Course time of the last touch per touchable thing. */
  touches: number[];
  tilt: Tilt;
  puffs: Puff[];
}

export function createLevelState(seed = 1, groupSize = 2, change: Partial<LevelState> = {}): LevelState {
  return {
    seed, groupSize, touches: [], tilt: { fromX: 0, fromZ: 0, toX: 0, toZ: 0, since: 0 }, puffs: [], ...change,
  };
}

export interface Level {
  id: LevelId;
  name: string;
  /** One line that explains what to do. */
  task: string;
  /** What helps in the first seconds. */
  hint: string;
  /** The clock of a round. Whoever has not arrived by then is out, and whoever has not fallen gets further. */
  seconds: number;
  /** Whether the round goes on until only one is left, for the final. */
  isLastOneWinning: boolean;
  /** Whoever gets below has fallen off. */
  fallHeight: number;
  checkpoints: readonly Checkpoint[];
  /** How fast a slope of 45 degrees would pull somebody down, in meters per second. */
  slide: number;
  /** The way of a race, or `null` where a fall is the end. */
  course: Course | null;
  /** From this far away the camera looks at a round place in the beginning. */
  viewReach: number;
  /** How steeply the camera looks down at the pilots, in radians. */
  viewPitch: number;
  touchables: readonly Touchable[];
  solids: readonly Solid[];
  createState(seed: number, groupSize: number): LevelState;
  /** Where somebody starts or, in a race, comes back. */
  getSpawn(checkpointIndex: number, place: number, state: LevelState): Vec3;
  /** Direction in which a pilot looks at the start. */
  getFacing(place: number, state: LevelState): number;
  /** The solids that could touch a pilot at this point. */
  findSolidsNear(point: Vec3): readonly Solid[];
  getWind(point: Vec3, courseTime: number, state: LevelState): { x: number; z: number };
  /** A blow that hits the point within the last step. */
  getBlast?(point: Vec3, courseTime: number, seconds: number, state: LevelState): Vec3 | null;
}

export interface Floor {
  point: Vec3;
  rotation: Quaternion;
}

/** Height of the surface of a roller that lies across the x axis, or `null` beside it. */
function findRollerHeight(point: Vec3, center: Vec3, { radius, halfHeight }: { radius: number; halfHeight: number }, along: number): number | null {
  const beside = point.z - center.z;
  if (Math.abs(along) > halfHeight || Math.abs(beside) > radius * 0.85) return null;
  return center.y + Math.sqrt(radius ** 2 - beside ** 2);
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
    const { shape } = solid;
    if (shape.kind === 'cylinder' && Math.abs(down.y) < 0.1) {
      const height = findRollerHeight(point, pose.position, shape, local.y);
      if (height === null || point.y - height < -0.35 || (floor && height <= floor.point.y)) continue;
      floor = { point: { x: point.x, y: height, z: point.z }, rotation: rotateAroundX(Math.asin((point.z - pose.position.z) / shape.radius)) };
      continue;
    }
    if (down.y > -0.5) continue;
    const depth = (local.y - (shape.kind === 'box' ? shape.half.y : shape.halfHeight)) / -down.y;
    const [x, z] = [local.x + down.x * depth, local.z + down.z * depth];
    const isAbove = shape.kind === 'box' ? Math.abs(x) <= shape.half.x && Math.abs(z) <= shape.half.z : Math.hypot(x, z / (shape.stretch ?? 1)) <= shape.radius;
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
      : Math.hypot(local.x, local.z / (shape.stretch ?? 1)) < shape.radius && Math.abs(local.y) < shape.halfHeight + 0.4;
    if (isAbove) return true;
  }
  return false;
}

/**
 * Places in rings from the outside to the inside, for a group that starts on something round.
 * `keepClear` is half the width of a lane along the x axis where nobody stands.
 */
export function getRingPlace(place: number, outerRadius: number, spacing = 1.25, keepClear = 0): { x: number; z: number; angle: number } {
  let index = place;
  for (let radius = outerRadius; ; radius -= spacing) {
    const usedRadius = Math.max(radius, 0.01);
    const margin = keepClear > 0 ? Math.asin(Math.min(0.99, keepClear / usedRadius)) : 0;
    const arc = Math.PI * 2 - margin * 4;
    const capacity = Math.max(1, Math.floor((arc * usedRadius) / spacing));
    if (index >= capacity && radius > spacing) {
      index -= capacity;
      continue;
    }
    // Two halves, one on each side of the clear lane.
    const along = (((index % capacity) + 0.5) / capacity) * arc;
    const angle = along < arc / 2 ? Math.PI * 0.5 - margin - along : Math.PI * 0.5 - margin * 3 - along;
    return { x: Math.sin(angle) * usedRadius, z: Math.cos(angle) * usedRadius, angle };
  }
}

/** Checkpoints of a level that has only one place. */
export const ONLY_START: readonly Checkpoint[] = [{ distance: 0, height: 0, name: 'Start' }];
