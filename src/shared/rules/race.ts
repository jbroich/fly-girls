import { hasReached } from '../body.ts';
import type { Course } from '../level.ts';
import type { Pilot, Round } from './round.ts';

/** What remains for the others once half of all places are taken. */
export const LAST_CALL_SECONDS = 25;
/** So long people who have arrived watch when only bots are still on their way. */
const BOTS_ONLY_SECONDS = 20;
/** Enough to see who took the last place. */
const PLACES_GONE_SECONDS = 2;

/** Checkpoints one after the other, then the finish. The round is over when all places are taken. */
export function judgeRace(round: Round, course: Course): void {
  const { flying, quota } = round;
  let arrived = flying.filter(({ view }) => view.finishedAfter !== null).length;
  const before = arrived;
  for (const pilot of flying) {
    if (pilot.view.finishedAfter !== null || !hasMovedOn(pilot, round, course)) continue;
    pilot.view.finishedAfter = round.courseTime;
    pilot.view.rank = ++arrived;
    round.announce({ type: 'news', about: 'finish', pilotId: pilot.view.id, rank: arrived });
  }
  if (arrived === before) return;
  const missing = flying.filter(({ view }) => view.finishedAfter === null);
  if (arrived >= quota || missing.length === 0) round.endWithin(PLACES_GONE_SECONDS);
  else if (arrived >= quota / 2) {
    const isOnlyBots = missing.every(({ view }) => view.isBot || !view.isOnline) && flying.some(({ view }) => !view.isBot);
    round.endWithin(isOnlyBots ? BOTS_ONLY_SECONDS : LAST_CALL_SECONDS);
  }
}

/** Notes the next checkpoint. Returns whether she has crossed the finish line. */
function hasMovedOn({ view, motion }: Pilot, { level }: Round, course: Course): boolean {
  const position = { x: motion[0], y: motion[1], z: motion[2] };
  const next = level.checkpoints[view.checkpointIndex + 1];
  if (next) {
    if (motion[8] === 1 && hasReached(position, next)) view.checkpointIndex++;
    return false;
  }
  return -position.z >= course.finishDistance && position.y > course.getHeight(course.finishDistance) - 0.8;
}
