import type { Pilot, Round } from './round.ts';

/** So long somebody may lose the connection without falling off. */
const GRACE_MILLISECONDS = 8000;
/** Enough to see who fell last. */
const LAST_MOMENT_SECONDS = 1.5;

/** The room calls this when a pilot has fallen where that is the end. */
export function takeOut(pilot: Pilot, round: Round): void {
  if (pilot.view.outAfter !== null || !round.flying.includes(pilot)) return;
  pilot.view.rank = round.flying.filter(({ view }) => view.outAfter === null).length;
  pilot.view.outAfter = Math.max(0, round.courseTime);
  pilot.puffedAt = round.courseTime;
  round.announce({ type: 'news', about: 'out', pilotId: pilot.view.id, rank: pilot.view.rank });
}

/** Whoever falls is out. Everybody else gets further when the clock runs out, so a round never ends because of the first falls. */
export function judgeSurvival(round: Round): void {
  const { flying, reserve } = round;
  for (const pilot of flying) {
    if (!pilot.view.isOnline && round.now - pilot.offlineSince > GRACE_MILLISECONDS) takeOut(pilot, round);
  }
  const remaining = flying.filter(({ view }) => view.outAfter === null).length;
  // Only the reserve is left, and they get further anyway. Alone, one flies as long as one can.
  if (remaining <= Math.min(reserve, flying.length - 1)) round.endWithin(LAST_MOMENT_SECONDS);
}
