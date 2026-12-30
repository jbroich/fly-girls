import type { Level } from './level.ts';
import type { PilotView } from './protocol.ts';

/* Who is ahead and who gets further. Used by the room and by the display. */

/** Which part of the pilots gets further after each round of a flight day. */
const PASSING_SHARES = [0.6, 0.6, 0.55];
/** A race on its own is over once so many have arrived. */
const RACE_SHARE = 0.6;

/** How many get further. In the last round there is only one winner, unless it is a race. */
export function getQuota(level: Level, round: number, rounds: number, groupSize: number): number {
  const isLast = round >= rounds - 1;
  if (isLast && !level.course) return 1;
  const share = isLast ? RACE_SHARE : (PASSING_SHARES[round] ?? RACE_SHARE);
  // A flight day must not be over before the last round.
  return Math.min(groupSize, Math.max(2, Math.ceil(groupSize * share)));
}

export interface Standing {
  view: PilotView;
  /** How far she is along the course, only matters in a race. */
  distance: number;
}

/** Smaller is better, the same number shares a place. */
function getOrder({ view, distance }: Standing, isRace: boolean): number {
  if (!isRace) return view.outAfter === null ? 0 : view.rank;
  return view.finishedAfter !== null ? view.rank - 1e6 : -distance;
}

/** The place of every pilot, starting with 1. */
export function rankPilots(isRace: boolean, standings: readonly Standing[]): Map<number, number> {
  const sorted = standings.map((standing) => ({ id: standing.view.id, order: getOrder(standing, isRace) })).sort((first, second) => first.order - second.order);
  const ranks = new Map<number, number>();
  let rank = 1;
  sorted.forEach(({ id, order }, index) => {
    if (index > 0 && order !== sorted[index - 1]!.order) rank = index + 1;
    ranks.set(id, rank);
  });
  return ranks;
}
