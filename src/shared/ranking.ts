import type { Goal, Level } from './level.ts';
import type { PilotView } from './protocol.ts';

/* Who is ahead and who gets further. Used by the room and by the display. */

/** This part gets further in any case, even if a round goes badly for almost everybody. */
const RESERVE_SHARE = 0.25;
/** A small group keeps more of its pilots, up to so many, because a final needs rivals. */
const COMPANY = { count: 6, share: 0.45 };

/** How many of the best get further although they have not made it. In the last game there is one winner. */
export function getReserve(level: Level, isLastRound: boolean, groupSize: number): number {
  if (level.goal === 'last' || isLastRound) return 1;
  // A flight day must not be over before the last round.
  const company = Math.min(COMPANY.count, Math.floor(groupSize * COMPANY.share));
  return Math.min(groupSize, Math.max(2, company, Math.ceil(groupSize * RESERVE_SHARE)));
}

/** Who gets further: whoever has done what the level asks for, and the best ones in any case. */
export function hasMadeIt(level: Level, { finishedAfter, outAfter, rank, score }: PilotView, reserve: number): boolean {
  if (rank > 0 && rank <= reserve) return true;
  switch (level.goal) {
    case 'last': return false;
    case 'stay': case 'alarm': return outAfter === null;
    case 'scarf': return score > 0;
    default: return finishedAfter !== null;
  }
}

export interface Standing {
  view: PilotView;
  /** How far she is along the course, only matters in a race. */
  distance: number;
}

/** Those who have arrived are ahead of everybody on the way, and those are ahead of everybody who has left. */
const ARRIVED = -1e6;
const LEFT = 1e6;

/** Smaller is better, the same number shares a place. */
function getOrder({ view, distance }: Standing, goal: Goal): number {
  if (view.outAfter !== null) return LEFT + view.rank;
  if (view.finishedAfter !== null) return ARRIVED + view.rank;
  if (goal === 'arrive') return -distance;
  return goal === 'scarf' || goal === 'rings' ? -view.score : 0;
}

/** The place of every pilot, starting with 1. */
export function rankPilots(goal: Goal, standings: readonly Standing[]): Map<number, number> {
  const sorted = standings.map((standing) => ({ id: standing.view.id, order: getOrder(standing, goal) })).sort((first, second) => first.order - second.order);
  const ranks = new Map<number, number>();
  let rank = 1;
  sorted.forEach(({ id, order }, index) => {
    if (index > 0 && order !== sorted[index - 1]!.order) rank = index + 1;
    ranks.set(id, rank);
  });
  return ranks;
}
