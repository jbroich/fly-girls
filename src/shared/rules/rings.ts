import { ACTIONS } from '../body.ts';
import { RINGS, RING_GOAL, RING_REACH, isRingThere } from '../levels/rings.ts';
import { arrive, endOnceArrived } from './arrival.ts';
import type { Round } from './round.ts';

/** Height of the middle of a pilot above her feet. */
const MIDDLE = 0.8;

/** Whoever flies through a ring has it, and it comes back after a while. With enough of them she is through. */
export function collectRings(round: Round): void {
  const { state, courseTime, flying } = round;
  for (const pilot of flying) {
    const { view, motion } = pilot;
    if (view.finishedAfter !== null || ACTIONS[motion[7]] === 'respawn') continue;
    const index = RINGS.findIndex(({ x, y, z }, ring) => (
      isRingThere(ring, courseTime, state) && Math.hypot(motion[0] - x, motion[1] + MIDDLE - y, motion[2] - z) < RING_REACH
    ));
    if (index < 0) continue;
    state.touches[index] = courseTime;
    round.announce({ type: 'touch', index, courseTime });
    view.score = Math.min(RING_GOAL, view.score + RINGS[index]!.worth);
    if (view.score >= RING_GOAL) arrive(pilot, round);
  }
  endOnceArrived(round);
}
