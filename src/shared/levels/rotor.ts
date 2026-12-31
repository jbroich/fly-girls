import { NO_ROTATION, createVector, hashNumber, mix, rotateAroundY, smoothStep, sumUp } from '../math.ts';
import type { Vec3 } from '../math.ts';
import { ONLY_START, createLevelState, getRingPlace } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';

/*
 * "Luftschraube": everybody stands on the nose of a giant plane that flies straight up, and its airscrew
 * sweeps across them. One blade has to be jumped over, a second one flies above the heads, and later a third
 * one turns below, across the first. The pistons of the engine pump up and down in between, it backfires
 * through the floor, the lower blades reverse now and then, and the nose loses its rings from the outside in.
 */

/** Edges of the rings from the inside to the outside. */
export const RING_RADII: readonly number[] = [8.9, 12, 15.2, 18.4];
const ROUND_SECONDS = 60;
const FIRST_DROP = 21;
const DROP_PAUSE = 20;
/** A small group starts on a smaller nose, so it keeps the outermost ring for longer. */
const SMALL_GROUP_EXTRA = 8;
export const DROP_WARNING = 2.6;
const DISC_HALF_HEIGHT = 0.5;
export const TOWER_RADIUS = 1.9;
export const BLADE_HALF_LENGTH = 19.4;
export const BLADE_HALF = { y: 0.2, z: 0.3 };
export const LOW_BLADE = 0.55;
export const HIGH_BLADE = 1.98;
/** The lower blade lies in the lane that everybody leaves free, and needs a moment to get going. */
const START_SECONDS = 2.2;
/** The upper one hangs high above everybody at first. */
export const HIGH_ARRIVES = 12;
/** From here on, there are two blades below that cross each other, so everybody has to jump twice as often. */
export const CROSS_ARRIVES = 25;
/** The lower blade turns the other way from here on. */
export const REVERSALS: readonly number[] = [16, 28, 39, 49];
const REVERSAL_SECONDS = 1.6;
export const REVERSAL_WARNING = 1.8;

/** Index of the outermost ring for a group of this size. */
export function getOuterRing(groupSize: number): number {
  return groupSize > 36 ? 3 : 2;
}

/** Seconds since a ring has let go, negative before. The innermost one always stays. */
export function getRingAge(ring: number, courseTime: number, state: LevelState): number {
  const outer = getOuterRing(state.groupSize);
  return ring === 0 ? -Infinity : courseTime - (FIRST_DROP + (outer === 2 ? SMALL_GROUP_EXTRA : 0) + (outer - ring) * DROP_PAUSE);
}

/** Radius that still carries in so many seconds. */
export function getSafeRadius(courseTime: number, state: LevelState): number {
  for (let ring = getOuterRing(state.groupSize); ring > 0; ring--) if (getRingAge(ring, courseTime, state) < 0) return RING_RADII[ring]!;
  return RING_RADII[0]!;
}

// ---------------------------------------------------------------- Blades

/** Radians per second, negative after a reversal. */
export function getLowSpeed(courseTime: number): number {
  const direction = REVERSALS.reduce((sign, at) => sign * (1 - 2 * smoothStep(at - REVERSAL_SECONDS / 2, at + REVERSAL_SECONDS / 2, courseTime)), 1);
  return direction * (0.6 + 0.008 * courseTime) * (1 - Math.exp(-courseTime / START_SECONDS));
}
const sumLow = sumUp(getLowSpeed, ROUND_SECONDS + 10);

export function getLowAngle(courseTime: number): number {
  return sumLow(courseTime);
}

/** The second one below comes down from above as well, a quarter turn away from the first. */
export function getCrossHeight(courseTime: number): number {
  return LOW_BLADE + 6.5 * (1 - smoothStep(CROSS_ARRIVES - 3, CROSS_ARRIVES - 0.1, courseTime));
}

export function getHighAngle(courseTime: number): number {
  const seconds = Math.max(0, courseTime);
  return 1 - 0.42 * seconds - 0.0055 * seconds ** 2;
}

export function getHighHeight(courseTime: number): number {
  return HIGH_BLADE + 5 * (1 - smoothStep(HIGH_ARRIVES - 3, HIGH_ARRIVES - 0.1, courseTime));
}

// ---------------------------------------------------------------- Pistons

export const PISTON_COUNT = 7;
export const PISTON_RADIUS = 1.6;
export const PISTON_REACH = 6.3;
const PISTON_LIFT = 1.4;
const PISTON_HALF_HEIGHT = 1.2;

export function getPistonAngle(piston: number): number {
  return (piston / PISTON_COUNT) * Math.PI * 2 + 0.35;
}

/** Highest in the middle between two blades, and flat in time before the next one. With twice the blades, they pump twice as often. */
export function getPistonHeight(piston: number, courseTime: number): number {
  const angle = getPistonAngle(piston) - getLowAngle(courseTime);
  const lift = mix(Math.sin(angle) ** 2, Math.sin(2 * angle) ** 2, smoothStep(CROSS_ARRIVES - 2.6, CROSS_ARRIVES - 0.6, courseTime));
  return 0.02 + PISTON_LIFT * lift * smoothStep(1, 5, courseTime);
}

// ---------------------------------------------------------------- Backfires

/** A flame that shoots through the floor and throws up whoever stands there. */
export interface Flame {
  x: number;
  z: number;
  at: number;
}
export const FLAME_RADIUS = 1.9;
export const FLAME_WARNING = 1.5;
const FIRST_SALVO = 7;
const SALVO_PAUSE = 3.3;
const SALVO_COUNT = Math.floor((ROUND_SECONDS - FIRST_SALVO) / SALVO_PAUSE) + 1;

let flamesFor = NaN;
let salvos: readonly (readonly Flame[])[] = [];

/** All flames of a round, those that burn together in one list. */
export function getSalvos(state: LevelState): readonly (readonly Flame[])[] {
  const outer = getOuterRing(state.groupSize);
  const key = state.seed * 4 + outer;
  if (key === flamesFor) return salvos;
  flamesFor = key;
  salvos = Array.from({ length: SALVO_COUNT }, (_, salvo) => {
    const at = FIRST_SALVO + salvo * SALVO_PAUSE;
    const reach = getSafeRadius(at, state) - 1.6;
    return Array.from({ length: outer + 1 + Math.floor(salvo / 5) }, (_, flame) => {
      const chance = state.seed * 23 + salvo * 41 + flame * 7;
      const angle = hashNumber(chance) * Math.PI * 2;
      // One of them always burns close to the tower, where the blades are slow. Nobody can wait there for the end.
      const away = flame === 0 ? 3.2 + 1.6 * hashNumber(chance + 3) : 3.4 + (reach - 3.4) * Math.sqrt(hashNumber(chance + 3));
      return { x: Math.cos(angle) * away, z: Math.sin(angle) * away, at };
    });
  });
  return salvos;
}

/** The flames that burn next, or have just burned. */
export function getCurrentSalvo(courseTime: number, state: LevelState): readonly Flame[] {
  return getSalvos(state)[Math.max(0, Math.ceil((courseTime - 0.6 - FIRST_SALVO) / SALVO_PAUSE))] ?? [];
}

function getBlast(point: Vec3, courseTime: number, seconds: number, state: LevelState): Vec3 | null {
  if (point.y < -0.5 || point.y > 2.6) return null;
  for (const { x, z, at } of getCurrentSalvo(courseTime, state)) {
    if (courseTime < at || courseTime - at >= seconds) continue;
    const away = { x: point.x - x, z: point.z - z };
    const distance = Math.hypot(away.x, away.z);
    if (distance < FLAME_RADIUS) return { x: (away.x / (distance || 1)) * 5.5, y: 10.5, z: (away.z / (distance || 1)) * 5.5 };
  }
  return null;
}

// ---------------------------------------------------------------- Level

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
for (let piston = 0; piston < PISTON_COUNT; piston++) {
  const [x, z] = [Math.cos(getPistonAngle(piston)) * PISTON_REACH, -Math.sin(getPistonAngle(piston)) * PISTON_REACH];
  list.add({
    look: 'piston', shape: { kind: 'cylinder', radius: PISTON_RADIUS, halfHeight: PISTON_HALF_HEIGHT }, moves: true, variant: piston,
    getPose: (courseTime) => ({ position: createVector(x, getPistonHeight(piston, courseTime) - PISTON_HALF_HEIGHT, z), rotation: NO_ROTATION }),
  });
}
const bladeHalf = createVector(BLADE_HALF_LENGTH, BLADE_HALF.y, BLADE_HALF.z);
list.add({
  look: 'rotor', shape: { kind: 'box', half: bladeHalf }, moves: true, knock: 3, variant: 0,
  getPose: (courseTime) => ({ position: createVector(0, LOW_BLADE, 0), rotation: rotateAroundY(getLowAngle(courseTime)) }),
});
list.add({
  look: 'rotor', shape: { kind: 'box', half: bladeHalf }, moves: true, knock: 2.4, variant: 1,
  getPose: (courseTime) => (courseTime < HIGH_ARRIVES ? null : { position: createVector(0, HIGH_BLADE, 0), rotation: rotateAroundY(getHighAngle(courseTime)) }),
});
list.add({
  look: 'rotor', shape: { kind: 'box', half: bladeHalf }, moves: true, knock: 3, variant: 2,
  getPose: (courseTime) => (courseTime < CROSS_ARRIVES ? null : { position: createVector(0, LOW_BLADE, 0), rotation: rotateAroundY(getLowAngle(courseTime) + Math.PI / 2) }),
});

const getStart = (place: number, state: LevelState): ReturnType<typeof getRingPlace> => getRingPlace(place, RING_RADII[getOuterRing(state.groupSize)]! - 2, 1.4, 1.4);

export const ROTOR_LEVEL: Level = {
  id: 'rotor',
  name: 'Luftschraube',
  task: 'Halt dich auf der Nase, bis die Zeit um ist',
  hint: 'Rot-weißes Blatt: springen. Lila Blatt: unten bleiben',
  calls: [
    ...REVERSALS.map((at) => ({ at: at - REVERSAL_WARNING, text: 'Andersrum!', line: 'Die Blätter wechseln die Richtung' })),
    { at: CROSS_ARRIVES - 3, text: 'Kreuzblatt!', line: 'Unten kommt ein zweites Blatt dazu' },
  ].sort((first, second) => first.at - second.at),
  goal: 'stay',
  seconds: ROUND_SECONDS,
  checkpoints: ONLY_START,
  slide: 0,
  course: null,
  viewReach: 38,
  viewPitch: 0.4,
  touchables: [],
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize),
  getSpawn(_, place, state) {
    const { x, z } = getStart(place, state);
    return createVector(x, 0, z);
  },
  getFallHeight: () => -9,
  getComeback: () => null,
  getFacing: (place, state) => getStart(place, state).angle,
  findSolidsNear: () => list.solids,
  getWind: () => ({ x: 0, z: 0 }),
  getBlast,
};
