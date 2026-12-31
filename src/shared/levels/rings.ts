import { clamp, createVector, hashNumber, smoothStep, wrap } from '../math.ts';
import type { Vec3 } from '../math.ts';
import { ONLY_START, createLevelState } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';

/*
 * "Ringflug": golden rings hang over a group of islands. They can only be reached in the air: with a jump
 * on the isle or over a gap, a spring or the rising air in the middle. Whoever has enough of them is through,
 * and every ring is gone for a while once somebody has it.
 */

export const RING_GOAL = 7;
/** Radius of a ring as it is drawn. */
export const RING_SIZE = 1.5;
/** So close the middle of a pilot has to come to the middle of a ring. More than what is drawn, because nobody can judge that in the air. */
export const RING_REACH = 1.95;
/** A ring that somebody has taken comes back after so many seconds: the more pilots, the sooner. */
const RING_BACK = { earliest: 2.8, latest: 14, sharedBy: 270 };
const NEVER = -100;

export const ISLE_COUNT = 6;
export const MIDDLE_RADIUS = 6.2;
export const ISLE_RADIUS = 4.8;
export const ISLE_REACH = 14;
/** Every second one is a jump higher. */
const ISLE_LIFT = 0.9;
/** Rising air in the middle. */
export const WELL_RADIUS = 2;
export const WELL_TOP = 6.6;
const WELL_SPEED = 10;
const WELL_CYCLE = 5.2;
const WELL_ON_SECONDS = 3.4;
/** How far outside of the middle of an isle its spring is. */
export const PAD_REACH = ISLE_REACH + 1.7;
export const PAD_LAUNCH = 14.6;
/** How far outside of the middle the ring above an isle is. */
export const HOP_REACH = ISLE_REACH - 1.9;

/** How strongly the air rises in the middle, from 0 to 1. It takes breaks, so that nobody stays up there. */
export function getWellStrength(courseTime: number): number {
  if (courseTime < 0) return 0;
  const seconds = wrap(courseTime, WELL_CYCLE);
  return smoothStep(0, 0.4, seconds) * (1 - smoothStep(WELL_ON_SECONDS, WELL_ON_SECONDS + 0.4, seconds));
}

export interface Isle {
  x: number;
  z: number;
  top: number;
  radius: number;
}
export function getIsleAngle(isle: number): number {
  return ((isle - 0.5) / ISLE_COUNT) * Math.PI * 2;
}
/** The middle comes first, then the others around it. */
export const ISLES: readonly Isle[] = [
  { x: 0, z: 0, top: 0, radius: MIDDLE_RADIUS },
  ...Array.from({ length: ISLE_COUNT }, (_, isle) => ({
    x: Math.cos(getIsleAngle(isle)) * ISLE_REACH, z: -Math.sin(getIsleAngle(isle)) * ISLE_REACH, top: (isle % 2) * ISLE_LIFT, radius: ISLE_RADIUS,
  })),
];

export type RingKind = 'hop' | 'gap' | 'side' | 'spring' | 'well' | 'high';
export interface Ring {
  kind: RingKind;
  x: number;
  y: number;
  z: number;
  worth: number;
  /** The angle around the y axis in which somebody flies through it, or `null` if that is upwards and the ring lies flat. */
  way: number | null;
  /** The isles it hangs between, or twice the same one. */
  from: number;
  to: number;
}

function createRing(kind: RingKind, angle: number, away: number, y: number, from: number, to: number, worth = 1): Ring {
  // Rings beside each other are flown through around the middle, all others away from it.
  const way = kind === 'spring' || kind === 'well' ? null : angle + (kind === 'side' ? 0 : Math.PI / 2);
  return { kind, x: Math.cos(angle) * away, y, z: -Math.sin(angle) * away, worth, way, from, to };
}

export const RINGS: readonly Ring[] = [
  // Over every isle, for a jump on the spot
  ...Array.from({ length: ISLE_COUNT }, (_, isle) => createRing('hop', getIsleAngle(isle), HOP_REACH, (isle % 2) * ISLE_LIFT + 3.2, isle + 1, isle + 1)),
  // On the way from the middle to every isle
  ...Array.from({ length: ISLE_COUNT }, (_, isle) => createRing('gap', getIsleAngle(isle), (MIDDLE_RADIUS + ISLE_REACH - ISLE_RADIUS) / 2, 2.2 + (isle % 2) * 0.5, 0, isle + 1)),
  // From one isle to the next one
  ...Array.from({ length: ISLE_COUNT }, (_, isle) => createRing('side', getIsleAngle(isle + 0.5), ISLE_REACH * Math.cos(Math.PI / ISLE_COUNT), 2.6, isle + 1, ((isle + 1) % ISLE_COUNT) + 1)),
  // Above the springs
  ...Array.from({ length: ISLE_COUNT }, (_, isle) => createRing('spring', getIsleAngle(isle), PAD_REACH, (isle % 2) * ISLE_LIFT + 4.4, isle + 1, isle + 1)),
  // In the rising air, and the ones worth twice as much around it
  createRing('well', 0, 0, 4.2, 0, 0),
  ...Array.from({ length: 3 }, (_, ring) => createRing('high', (ring / 3) * Math.PI * 2 + 0.5, 4.6, 6.9, 0, 0, 2)),
];

/** Seconds until a ring is back, 0 while it is there. */
export function getRingWait(ring: number, courseTime: number, { touches, groupSize }: LevelState): number {
  const age = courseTime - touches[ring]!;
  return age < 0 ? 0 : Math.max(0, clamp(RING_BACK.sharedBy / groupSize, RING_BACK.earliest, RING_BACK.latest) - age);
}

export function isRingThere(ring: number, courseTime: number, state: LevelState): boolean {
  return getRingWait(ring, courseTime, state) === 0;
}

/** The isle below a point, or -1 above a gap. */
export function findIsle({ x, z }: { x: number; z: number }): number {
  return ISLES.findIndex((isle) => Math.hypot(x - isle.x, z - isle.z) < isle.radius + 0.2);
}

const list = new SolidList();
ISLES.forEach(({ x, z, top, radius }, isle) => list.addStatic('plaza', { kind: 'cylinder', radius, halfHeight: 0.5 }, createVector(x, top - 0.5, z), { variant: isle }));
for (let isle = 0; isle < ISLE_COUNT; isle++) {
  const angle = getIsleAngle(isle);
  list.addStatic('spring', { kind: 'cylinder', radius: 1.05, halfHeight: 0.14 }, createVector(Math.cos(angle) * PAD_REACH, ISLES[isle + 1]!.top + 0.14, -Math.sin(angle) * PAD_REACH), { launch: { up: PAD_LAUNCH, forward: 0 } });
}

/** Rows of places on an isle, away from its spring and from the rising air. */
function getPlacesOn(isle: number): readonly Vec3[] {
  const { x, z, top, radius } = ISLES[isle]!;
  const places: Vec3[] = [];
  for (let row = -5; row <= 5; row++) {
    for (let column = -5; column <= 5; column++) {
      const place = createVector(x + column * 1.25 + (row % 2) * 0.6, top, z + row * 1.1);
      if (Math.hypot(place.x - x, place.z - z) > radius - 0.7) continue;
      if (isle === 0 ? Math.hypot(place.x, place.z) < WELL_RADIUS + 0.8 : Math.hypot(place.x, place.z) > PAD_REACH - 1.8) continue;
      places.push(place);
    }
  }
  return places.sort((first, second) => Math.hypot(first.x, first.z) - Math.hypot(second.x, second.z));
}
const STARTS: readonly Vec3[] = ((): Vec3[] => {
  const perIsle = ISLES.map((_, isle) => [...getPlacesOn(isle)]);
  const starts: Vec3[] = [];
  // One on every isle, then the next one on every isle
  while (perIsle.some((places) => places.length > 0)) for (const places of perIsle) if (places.length > 0) starts.push(places.shift()!);
  return starts;
})();

const REST_COLUMNS = 13;
/** The deck for those who are through. */
export const REST_DECK = { x: 0, y: 6, z: -29, width: 18, depth: 7 };

export const RINGS_LEVEL: Level = {
  id: 'rings',
  name: 'Ringflug',
  task: `Flieg durch die Ringe, ${RING_GOAL} bringen dich weiter`,
  hint: 'Springen, Sprungfedern und der Aufwind in der Mitte',
  goal: 'rings',
  seconds: 55,
  checkpoints: ONLY_START,
  slide: 0,
  course: null,
  viewReach: 38,
  viewPitch: 0.32,
  touchables: [],
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize, { touches: RINGS.map(() => NEVER) }),
  getSpawn: (_, place) => ({ ...STARTS[place % STARTS.length]! }),
  getFallHeight: () => -7,
  getComeback(_, place, courseTime) {
    const starts = STARTS.slice(0, 40);
    return { ...starts[Math.floor(hashNumber(place * 17 + Math.floor(courseTime)) * starts.length)]! };
  },
  getRestPlace: (order) => createVector(
    REST_DECK.x + ((order % REST_COLUMNS) - (REST_COLUMNS - 1) / 2) * 1.25, REST_DECK.y, REST_DECK.z + REST_DECK.depth / 2 - 0.8 - (Math.floor(order / REST_COLUMNS) % 5) * 1.2,
  ),
  // Towards the middle
  getFacing(place) {
    const { x, z } = STARTS[place % STARTS.length]!;
    return Math.hypot(x, z) < MIDDLE_RADIUS ? Math.atan2(-x, -z) : Math.atan2(x, z);
  },
  findSolidsNear: () => list.solids,
  getWind: () => ({ x: 0, z: 0 }),
  getUpdraft: ({ x, y, z }, courseTime) => (
    Math.hypot(x, z) > WELL_RADIUS || y < -1 || y > WELL_TOP + 0.6 ? 0 : WELL_SPEED * getWellStrength(courseTime) * clamp((WELL_TOP - y) / 1.8, 0, 1)
  ),
};
