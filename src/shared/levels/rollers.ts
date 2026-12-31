import type { Vec3 } from '../math.ts';
import { combineRotations, createVector, hashNumber, rotateAroundX, rotateAroundZ, smoothStep, sumUp, wrap } from '../math.ts';
import { ONLY_START, createLevelState } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';

/*
 * "Rollfeld": an airfield that takes its name at its word. Huge rollers lie side by side, neighbors turn
 * against each other and all of them get faster. Now and then one of them changes its direction, and the
 * outer ones break away. Whoever does not keep running goes over the edge.
 */

export const ROLLER_COUNT = 6;
export const ROLLER_RADIUS = 6.5;
export const ROLLER_WIDTH = 6;
const BUMPERS_PER_ROLLER = 3;
const ROUND_SECONDS = 55;
const BUMPER_LIFT = 0.3;
const ACCELERATION = 0.049;
/** The rollers need a moment to get going. */
const START_SECONDS = 2.5;
const TURN_SECONDS = 1.5;
/** The lamps at the edge of a roller blink so long before it turns the other way. */
export const TURN_WARNING = 1.8;

export function getRollerX(roller: number): number {
  return (roller - (ROLLER_COUNT - 1) / 2) * ROLLER_WIDTH;
}

/** Small groups only get the rollers in the middle. */
export function countRollers(groupSize: number): number {
  return groupSize > 45 ? 6 : groupSize > 12 ? 4 : 2;
}

export function isRollerUsed(roller: number, groupSize: number): boolean {
  return Math.abs(roller - (ROLLER_COUNT - 1) / 2) < countRollers(groupSize) / 2;
}

const FIRST_LEAVE = 23;
const LEAVE_PAUSE = 16;
/** Smaller groups lose their only pair later. */
const SMALL_GROUP_EXTRA = 9;
/** Before a roller breaks away, it shakes and glows for so long. */
export const LEAVE_WARNING = 3;
/** So long it can still be seen while it falls. */
const LEAVE_FALL = 1.7;

/** Course time at which a roller breaks away: the outermost ones first, until the two in the middle are left. */
export function getLeaveTime(roller: number, groupSize: number): number {
  const place = Math.floor(Math.abs(roller - (ROLLER_COUNT - 1) / 2));
  const pairs = countRollers(groupSize) / 2;
  return place === 0 ? Infinity : FIRST_LEAVE + (pairs < 3 ? SMALL_GROUP_EXTRA : 0) + (pairs - 1 - place) * LEAVE_PAUSE;
}

/** Whether a roller carries somebody at this time. */
export function isRollerThere(roller: number, courseTime: number, groupSize: number): boolean {
  return isRollerUsed(roller, groupSize) && courseTime < getLeaveTime(roller, groupSize);
}

/** How far a roller has fallen, or `null` when it is gone. */
function getRollerDrop(roller: number, courseTime: number, groupSize: number): number | null {
  if (!isRollerUsed(roller, groupSize)) return null;
  const age = courseTime - getLeaveTime(roller, groupSize);
  return age > LEAVE_FALL ? null : 10 * Math.max(0, age) ** 2;
}

const getFirstDirection = (roller: number): number => (roller % 2 === 0 ? 1 : -1);
/** When each roller changes its direction, never two neighbors at the same time. */
export const TURNS: readonly (readonly number[])[] = Array.from({ length: ROLLER_COUNT }, (_, roller) => [12 + ((roller * 5) % 7) * 1.7, 32 + ((roller * 3) % 7) * 1.9]);
const getFirstSpeed = (roller: number): number => 1.4 + (roller % 3) * 0.25;

/** How fast the surface runs at the top, in meters per second. Positive means towards positive z. */
export function getSurfaceSpeed(roller: number, courseTime: number): number {
  if (courseTime < 0) return 0;
  const direction = TURNS[roller]!.reduce((sign, at) => sign * (1 - 2 * smoothStep(at - TURN_SECONDS / 2, at + TURN_SECONDS / 2, courseTime)), getFirstDirection(roller));
  return direction * (getFirstSpeed(roller) * (1 - Math.exp(-courseTime / START_SECONDS)) + ACCELERATION * courseTime);
}
const sums = Array.from({ length: ROLLER_COUNT }, (_, roller) => sumUp((seconds) => getSurfaceSpeed(roller, seconds), ROUND_SECONDS + 10));

export function getRollerAngle(roller: number, courseTime: number): number {
  return sums[roller]!(courseTime) / ROLLER_RADIUS;
}

/** Height of the surface so far beside the top. */
export function getRollerHeight(z: number): number {
  return Math.sqrt(Math.max(0, ROLLER_RADIUS ** 2 - z ** 2)) - ROLLER_RADIUS;
}

export function findRoller(x: number): number {
  return Math.max(0, Math.min(ROLLER_COUNT - 1, Math.round(x / ROLLER_WIDTH + (ROLLER_COUNT - 1) / 2)));
}

/** A beam across a part of a roller that comes around with it and has to be jumped over. */
export interface Bumper {
  roller: number;
  x: number;
  half: Vec3;
  /** Angle from the top at the start. */
  place: number;
}
export const BUMPERS: readonly Bumper[] = Array.from({ length: ROLLER_COUNT * BUMPERS_PER_ROLLER }, (_, index) => {
  const [roller, bumper] = [Math.floor(index / BUMPERS_PER_ROLLER), index % BUMPERS_PER_ROLLER];
  const chance = hashNumber(roller * 13 + bumper * 5 + 3);
  const half = createVector(1 + chance * 0.8, 0.6, 0.32);
  const side = (bumper % 2 ? 1 : -1) * (0.4 + 0.6 * hashNumber(roller * 7 + bumper));
  return {
    roller, half,
    x: getRollerX(roller) + side * (ROLLER_WIDTH / 2 - half.x - 0.2),
    // None of them is close to the top when everybody stands there.
    place: 1.35 + bumper * 1.75 + chance * 0.3,
  };
});

/** Angle between the top and a bumper right now, positive on the side of positive z. */
export function getBumperAngle({ roller, place }: Bumper, courseTime: number): number {
  return wrap(getRollerAngle(roller, courseTime) + place + Math.PI, Math.PI * 2) - Math.PI;
}

const lying = rotateAroundZ(Math.PI / 2);
const list = new SolidList();
for (let roller = 0; roller < ROLLER_COUNT; roller++) {
  list.add({
    look: 'roller', shape: { kind: 'cylinder', radius: ROLLER_RADIUS, halfHeight: ROLLER_WIDTH / 2 - 0.03 }, moves: true, variant: roller,
    getPose: (courseTime, state) => {
      const drop = getRollerDrop(roller, courseTime, state.groupSize);
      return drop === null ? null : { position: createVector(getRollerX(roller), -ROLLER_RADIUS - drop, 0), rotation: combineRotations(rotateAroundX(getRollerAngle(roller, courseTime)), lying) };
    },
  });
}
BUMPERS.forEach(({ roller, x, half, place }, variant) => list.add({
  look: 'bumper', shape: { kind: 'box', half }, moves: true, variant,
  getPose: (courseTime, state) => {
    const drop = getRollerDrop(roller, courseTime, state.groupSize);
    if (drop === null) return null;
    const angle = getRollerAngle(roller, courseTime) + place;
    const reach = ROLLER_RADIUS + BUMPER_LIFT;
    return { position: createVector(x, Math.cos(angle) * reach - ROLLER_RADIUS - drop, Math.sin(angle) * reach), rotation: rotateAroundX(angle) };
  },
}));

const solidsOfRoller = Array.from({ length: ROLLER_COUNT }, (_, roller) => list.solids.filter((solid) => {
  const owner = solid.look === 'roller' ? solid.variant : BUMPERS[solid.variant]!.roller;
  return Math.abs(owner - roller) <= 1;
}));

const ROWS = [0, -1.1, 1.1, -2.1, 2.1];

function getSpawn(_: number, place: number, state: LevelState) {
  const width = countRollers(state.groupSize) * ROLLER_WIDTH - 1.6;
  const columns = Math.max(1, Math.min(state.groupSize, Math.floor(width / 1.05)));
  const z = ROWS[Math.floor(place / columns) % ROWS.length]!;
  return createVector((((place % columns) + 0.5) / columns - 0.5) * width, getRollerHeight(z) + 0.02, z);
}

export const ROLLERS_LEVEL: Level = {
  id: 'rollers',
  name: 'Rollfeld',
  task: 'Lauf gegen die Walzen an, bis die Zeit um ist',
  hint: 'Blinkt der Pfeil, dreht sie um. Glüht die Walze, fällt sie ab',
  goal: 'stay',
  seconds: ROUND_SECONDS,
  checkpoints: ONLY_START,
  slide: 4.5,
  course: null,
  viewReach: 36,
  viewPitch: 0.5,
  touchables: [],
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize),
  getSpawn,
  // Everybody looks against the way her roller turns.
  getFallHeight: () => -13,
  getComeback: () => null,
  getFacing: (place, state) => (getFirstDirection(findRoller(getSpawn(0, place, state).x)) > 0 ? 0 : Math.PI),
  findSolidsNear: (point) => solidsOfRoller[findRoller(point.x)]!,
  getWind: () => ({ x: 0, z: 0 }),
};
