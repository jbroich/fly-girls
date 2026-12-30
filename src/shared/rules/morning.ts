import { hasReached } from '../body.ts';
import { FINISH_DISTANCE, RAMP_HEIGHT } from '../levels/morning.ts';
import type { Round } from './round.ts';

/** What remains for the others once half of them have arrived. */
export const LAST_CALL_SECONDS = 25;
/** Nobody wants to watch bots for long. */
const BOTS_ONLY_SECONDS = 6;

/** The race: checkpoints one after the other, then the finish. */
export function judgeMorning(round: Round): void {
  let hasChanged = false;
  const active = round.pilots.filter(({ view }) => view.isOnline || view.finishedAfter !== null);
  for (const { view, motion } of active) {
    if (view.finishedAfter !== null) continue;
    const position = { x: motion[0], y: motion[1], z: motion[2] };
    const next = round.level.checkpoints[view.checkpointIndex + 1];
    if (next) {
      if (motion[8] !== 1 || !hasReached(position, next)) continue;
      view.checkpointIndex++;
    } else {
      if (-position.z < FINISH_DISTANCE || position.y < RAMP_HEIGHT - 0.8) continue;
      view.finishedAfter = round.courseTime;
      const place = active.filter((other) => other.view.finishedAfter !== null).length;
      round.announce({ type: 'news', about: 'finish', pilotId: view.id, worth: place });
    }
    hasChanged = true;
  }
  if (!hasChanged) return;
  const missing = active.filter(({ view }) => view.finishedAfter === null);
  if (missing.length === 0) round.endWithin(2);
  else if (missing.every(({ view }) => view.isBot) && active.some(({ view }) => !view.isBot)) round.endWithin(BOTS_ONLY_SECONDS);
  else if (missing.length <= active.length / 2) round.endWithin(LAST_CALL_SECONDS);
  round.announceRoom();
}
