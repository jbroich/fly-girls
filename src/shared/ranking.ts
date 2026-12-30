import type { Level } from './level.ts';
import type { PilotView } from './protocol.ts';

/* Who is ahead and who gets further. Used by the room and by the display. */

/** This part gets further in any case, even if a round goes badly for almost everybody. */
const RESERVE_SHARE = 0.25;

/** How many of the best get further although they have not made it. In the last game there is one winner. */
export function getReserve(level: Level, isLastRound: boolean, groupSize: number): number {
  if (level.isLastOneWinning || isLastRound) return 1;
  // A flight day must not be over before the last round.
  return Math.min(groupSize, Math.max(2, Math.ceil(groupSize * RESERVE_SHARE)));
}

/** Who gets further: whoever has arrived in time, or has not fallen until the end. */
export function hasMadeIt(level: Level, { finishedAfter, outAfter, rank }: PilotView, reserve: number): boolean {
  if (rank > 0 && rank <= reserve) return true;
  if (level.isLastOneWinning) return false;
  return level.course ? finishedAfter !== null : outAfter === null;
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
