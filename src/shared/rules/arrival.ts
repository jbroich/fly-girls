import type { Pilot, Round } from './round.ts';

/* Arriving, where that is what counts: at the finish of a race, or with enough rings. */

/** If so many have arrived and only bots are missing, nobody has to watch until the clock runs out. */
const ENOUGH_ARRIVED = 0.6;
const BOTS_ONLY_SECONDS = 10;
/** Enough to see who arrived last. */
const LAST_MOMENT_SECONDS = 2;

export function arrive(pilot: Pilot, round: Round): void {
  pilot.view.finishedAfter = round.courseTime;
  pilot.view.rank = round.flying.filter(({ view }) => view.finishedAfter !== null).length;
  round.announce({ type: 'news', about: 'finish', pilotId: pilot.view.id, rank: pilot.view.rank });
}

/** Ends the round early once nobody can arrive anymore, or nobody who does is worth the wait. */
export function endOnceArrived(round: Round): void {
  const { flying } = round;
  const missing = flying.filter(({ view }) => view.finishedAfter === null && view.outAfter === null);
  const arrivedCount = flying.filter(({ view }) => view.finishedAfter !== null).length;
  if (missing.length === 0) return round.endWithin(LAST_MOMENT_SECONDS);
  const isOnlyBots = missing.every(({ view }) => view.isBot || !view.isOnline) && flying.some(({ view }) => !view.isBot);
  if (isOnlyBots && arrivedCount >= flying.length * ENOUGH_ARRIVED) round.endWithin(BOTS_ONLY_SECONDS);
}
