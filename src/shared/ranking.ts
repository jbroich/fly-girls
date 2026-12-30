import type { LevelId } from './level.ts';
import type { PilotView } from './protocol.ts';

/* Who is ahead, during a round and at its end. Used by the room and by the display. */

export interface Standing {
  view: PilotView;
  /** How far she is along the course, only matters in a race. */
  distance: number;
}

/** Negative if the first one is ahead, 0 if both share a place. */
function compareStandings(level: LevelId, first: Standing, second: Standing): number {
  const [one, two] = [first.view, second.view];
  switch (level) {
    case 'morning':
      if (one.finishedAfter !== null || two.finishedAfter !== null) return (one.finishedAfter ?? 1e6) - (two.finishedAfter ?? 1e6);
      return two.checkpointIndex - one.checkpointIndex || second.distance - first.distance;
    case 'evening':
      return two.score - one.score;
    case 'storm':
      return (two.outAfter ?? 1e6) - (one.outAfter ?? 1e6);
  }
}

/** The place of every pilot, starting with 1. Pilots who are equally good share one. */
export function rankPilots(level: LevelId, standings: readonly Standing[]): Map<number, number> {
  return new Map(standings.map((standing) => [
    standing.view.id, 1 + standings.filter((other) => compareStandings(level, other, standing) < 0).length,
  ]));
}

const FEATHERS = [20, 17, 15, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 4, 3, 3, 2, 2];
/** The last round of a flight day counts more, so that nobody has won or lost before. */
export const FINAL_FACTOR = 2;

export function getFeathers(rank: number, isFinal: boolean): number {
  return rank < 1 ? 0 : (FEATHERS[rank - 1] ?? 1) * (isFinal ? FINAL_FACTOR : 1);
}

/** How many pilots begin the final with a spare parachute. */
export function countSpares(groupSize: number): number {
  return Math.max(1, Math.round(groupSize / 8));
}
