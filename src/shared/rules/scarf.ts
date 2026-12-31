import { ACTIONS } from '../body.ts';
import type { Motion } from '../protocol.ts';
import type { Pilot, Round } from './round.ts';

/* The Schaljagd: a shove takes the scarf of whoever is hit, and a fall loses it. There are always as many as in the beginning. */

/** This part of the group wears one, so the others have to leave. */
const SCARF_SHARE = 0.56;
/** Whoever has just got a scarf can get away with it. */
const SAFE_SECONDS = 1.6;
/** A little further than a shove, because the others are seen where they were a moment ago. */
const GRAB_REACH = 2.1;
const GRAB_HEIGHT = 1.3;

export function countScarves(groupSize: number): number {
  return Math.max(1, Math.min(groupSize - 1, Math.round(groupSize * SCARF_SHARE)));
}

/** The first ones of a shuffled group start with a scarf. */
export function handOutScarves(flying: readonly Pilot[]): void {
  flying.slice(0, countScarves(flying.length)).forEach(({ view }) => (view.score = 1));
}

export function passScarves({ flying, courseTime }: Round): void {
  for (const pilot of flying) {
    const action = ACTIONS[pilot.motion[7]];
    if (action === 'shove' && pilot.view.score === 0) {
      const victim = findVictim(pilot, flying, courseTime);
      if (victim) pass(victim, pilot, courseTime);
    }
    if (action === 'respawn' && pilot.view.score > 0) {
      const finder = findClosest(pilot, flying.filter((other) => other.view.score === 0 && ACTIONS[other.motion[7]] !== 'respawn'));
      if (finder) pass(pilot, finder, courseTime);
    }
  }
}

function pass(from: Pilot, to: Pilot, courseTime: number): void {
  from.view.score = 0;
  to.view.score = 1;
  to.safeUntil = courseTime + SAFE_SECONDS;
}

export function measure([x, , z]: Motion, [otherX, , otherZ]: Motion): number {
  return Math.hypot(otherX - x, otherZ - z);
}

export function findClosest({ motion }: Pilot, others: readonly Pilot[]): Pilot | null {
  let closest: Pilot | null = null;
  for (const other of others) if (!closest || measure(motion, other.motion) < measure(motion, closest.motion)) closest = other;
  return closest;
}

/** Whoever wears a scarf right in front of her arms. */
function findVictim(pilot: Pilot, flying: readonly Pilot[], courseTime: number): Pilot | null {
  const [x, y, z, , , , facing] = pilot.motion;
  return findClosest(pilot, flying.filter(({ view, motion, safeUntil }) => {
    if (view.score === 0 || courseTime < safeUntil || Math.abs(motion[1] - y) > GRAB_HEIGHT) return false;
    const distance = measure(pilot.motion, motion);
    const inFront = (-Math.sin(facing) * (motion[0] - x) - Math.cos(facing) * (motion[2] - z)) / Math.max(distance, 0.01);
    return distance < GRAB_REACH && inFront > 0.35;
  }));
}
