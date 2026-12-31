import { hasReached } from '../body.ts';
import type { Course } from '../level.ts';
import { arrive, endOnceArrived } from './arrival.ts';
import type { Pilot, Round } from './round.ts';

/** Checkpoints one after the other, then the finish. Whoever has not arrived when the clock runs out has to leave. */
export function judgeRace(round: Round, course: Course): void {
  for (const pilot of round.flying) {
    const { finishedAfter, outAfter } = pilot.view;
    if (finishedAfter === null && outAfter === null && hasMovedOn(pilot, round, course)) arrive(pilot, round);
  }
  endOnceArrived(round);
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
