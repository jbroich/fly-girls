import { hasReached } from '../body.ts';
import type { Course } from '../level.ts';
import type { Pilot, Round } from './round.ts';

/** If so many have arrived and only bots are missing, nobody has to watch until the clock runs out. */
const ENOUGH_ARRIVED = 0.6;
const BOTS_ONLY_SECONDS = 10;
/** Enough to see who arrived last. */
const LAST_MOMENT_SECONDS = 2;

/** Checkpoints one after the other, then the finish. Whoever has not arrived when the clock runs out has to leave. */
export function judgeRace(round: Round, course: Course): void {
  const { flying } = round;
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
  const isOnlyBots = missing.every(({ view }) => view.isBot || !view.isOnline) && flying.some(({ view }) => !view.isBot);
  if (missing.length === 0) round.endWithin(LAST_MOMENT_SECONDS);
  else if (isOnlyBots && arrived >= flying.length * ENOUGH_ARRIVED) round.endWithin(BOTS_ONLY_SECONDS);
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
