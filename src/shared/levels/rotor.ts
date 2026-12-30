import { NO_ROTATION, createVector, rotateAroundY, smoothStep } from '../math.ts';
import { ONLY_START, createLevelState, getRingPlace } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';

/*
 * "Luftschraube": everybody stands on a round platform while a huge airscrew that lies on its back sweeps
 * across it. One blade has to be jumped over, a second one flies above the heads and only catches those who
 * jump. They get faster, and the platform loses its rings from the outside to the inside.
 */

/** Edges of the rings from the inside to the outside. */
export const RING_RADII: readonly number[] = [5.2, 8, 11, 14.5];
const FIRST_DROP = 24;
const DROP_PAUSE = 21;
export const DROP_WARNING = 2.6;
const DISC_HALF_HEIGHT = 0.5;
export const TOWER_RADIUS = 1.5;
export const BLADE_HALF_LENGTH = 15.4;
export const BLADE_HALF = { y: 0.2, z: 0.28 };
export const LOW_BLADE = 0.55;
export const HIGH_BLADE = 1.98;
/** The lower blade lies in the lane that everybody leaves free, and needs a moment to get going. */
const START_SECONDS = 2.2;
/** The upper one hangs high above everybody at first. */
export const HIGH_ARRIVES = 11;

/** Index of the outermost ring for a group of this size. */
export function getOuterRing(groupSize: number): number {
  return groupSize > 45 ? 3 : groupSize > 14 ? 2 : 1;
}

/** Seconds since a ring has let go, negative before. The innermost one always stays. */
export function getRingAge(ring: number, courseTime: number, state: LevelState): number {
  return ring === 0 ? -Infinity : courseTime - (FIRST_DROP + (getOuterRing(state.groupSize) - ring) * DROP_PAUSE);
}

/** Radius that still carries in so many seconds. */
export function getSafeRadius(courseTime: number, state: LevelState): number {
  for (let ring = getOuterRing(state.groupSize); ring > 0; ring--) if (getRingAge(ring, courseTime, state) < 0) return RING_RADII[ring]!;
  return RING_RADII[0]!;
}

export function getLowAngle(courseTime: number): number {
  const seconds = Math.max(0, courseTime);
  return 0.58 * (seconds - START_SECONDS * (1 - Math.exp(-seconds / START_SECONDS))) + 0.008 * seconds ** 2;
}

export function getHighAngle(courseTime: number): number {
  const seconds = Math.max(0, courseTime);
  return 1 - 0.42 * seconds - 0.004 * seconds ** 2;
}

export function getHighHeight(courseTime: number): number {
  return HIGH_BLADE + 5 * (1 - smoothStep(HIGH_ARRIVES - 3, HIGH_ARRIVES - 0.1, courseTime));
}

const list = new SolidList();
RING_RADII.forEach((radius, ring) => list.add({
  look: 'disc',
  shape: { kind: 'cylinder', radius, halfHeight: DISC_HALF_HEIGHT },
  moves: true,
  variant: ring,
  getPose: (courseTime, state) => {
    if (ring > getOuterRing(state.groupSize)) return null;
    const age = getRingAge(ring, courseTime, state);
    if (age > 1.4) return null;
    return { position: createVector(0, -DISC_HALF_HEIGHT - (age > 0 ? 13 * age ** 2 : 0), 0), rotation: NO_ROTATION };
  },
}));
list.addStatic('tower', { kind: 'cylinder', radius: TOWER_RADIUS, halfHeight: 1.7 }, createVector(0, 1.7, 0));
const bladeHalf = createVector(BLADE_HALF_LENGTH, BLADE_HALF.y, BLADE_HALF.z);
list.add({
  look: 'rotor', shape: { kind: 'box', half: bladeHalf }, moves: true, knock: 3.5, variant: 0,
  getPose: (courseTime) => ({ position: createVector(0, LOW_BLADE, 0), rotation: rotateAroundY(getLowAngle(courseTime)) }),
});
list.add({
  look: 'rotor', shape: { kind: 'box', half: bladeHalf }, moves: true, knock: 3, variant: 1,
  getPose: (courseTime) => (courseTime < HIGH_ARRIVES ? null : { position: createVector(0, HIGH_BLADE, 0), rotation: rotateAroundY(getHighAngle(courseTime)) }),
});

export const ROTOR_LEVEL: Level = {
  id: 'rotor',
  name: 'Luftschraube',
  task: 'Spring über das Blatt und bleib oben',
  hint: 'Unteres Blatt: springen. Oberes Blatt: unten bleiben',
  seconds: 120,
  fallHeight: -9,
  checkpoints: ONLY_START,
  slide: 0,
  course: null,
  viewReach: 34,
  touchables: [],
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize),
  getSpawn(_, place, state) {
    const { x, z } = getRingPlace(place, RING_RADII[getOuterRing(state.groupSize)]! - 1.6, 1.3, 1.4);
    return createVector(x, 0, z);
  },
  getFacing: (place, state) => getRingPlace(place, RING_RADII[getOuterRing(state.groupSize)]! - 1.6, 1.3, 1.4).angle,
  findSolidsNear: () => list.solids,
  getWind: () => ({ x: 0, z: 0 }),
};
