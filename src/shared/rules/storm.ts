import { getPuffPause, getRiderAngle, lean } from '../levels/storm.ts';
import type { Pilot, Round } from './round.ts';

/** So long somebody may lose the connection without falling off the raft. */
const GRACE_MILLISECONDS = 8000;
const LAST_MOMENT_SECONDS = 2;
const PUFF_SECONDS = 4;

/** The room calls this when a pilot has fallen below the clouds. */
export function takeOut(pilot: Pilot, round: Round): void {
  if (pilot.view.outAfter !== null) return;
  pilot.view.outAfter = Math.max(0, round.courseTime);
  pilot.puffedAt = round.courseTime;
  const remaining = round.pilots.filter(({ view }) => view.outAfter === null).length;
  round.announce({ type: 'news', about: 'out', pilotId: pilot.view.id, worth: remaining + 1 });
  round.announceRoom();
}

/** Blows a gust across the raft. Returns whether she had enough breath. */
export function blowPuff(pilot: Pilot, round: Round): boolean {
  const { state, courseTime } = round;
  const riderCount = round.pilots.filter(({ view }) => view.outAfter !== null && view.isOnline).length;
  // A little early is fine, the message was on its way.
  if (pilot.view.outAfter === null || courseTime < pilot.puffedAt + getPuffPause(riderCount) - 0.2) return false;
  pilot.puffedAt = courseTime;
  state.puffs = [...state.puffs.filter((puff) => courseTime - puff.at < PUFF_SECONDS), { angle: getRiderAngle(pilot.view.place, courseTime), at: courseTime }];
  round.announce({ type: 'state', change: { puffs: state.puffs } });
  return true;
}

/** The raft leans to where most pilots stand, and the last one on it wins. */
export function judgeStorm(round: Round): void {
  const { state, courseTime, pilots } = round;
  for (const pilot of pilots) {
    if (!pilot.view.isOnline && round.now - pilot.offlineSince > GRACE_MILLISECONDS) takeOut(pilot, round);
  }
  const remaining = pilots.filter(({ view }) => view.outAfter === null);
  if (remaining.length <= (pilots.length > 1 ? 1 : 0)) round.endWithin(LAST_MOMENT_SECONDS);

  const standing = remaining.filter(({ motion }) => motion[8] === 1).map(({ motion }) => ({ x: motion[0], y: motion[1], z: motion[2] }));
  const tilt = lean(state, courseTime, standing);
  if (courseTime - state.tilt.since > 0.1 && Math.hypot(tilt.toX - state.tilt.toX, tilt.toZ - state.tilt.toZ) > 0.004) {
    state.tilt = tilt;
    round.announce({ type: 'state', change: { tilt } });
  }

  // Bots take turns, otherwise it would never stop blowing.
  const restingBots = pilots.filter((pilot) => pilot.bot && pilot.view.outAfter !== null);
  const lastBotPuff = Math.max(-Infinity, ...restingBots.map((pilot) => pilot.puffedAt));
  if (restingBots.length > 0 && courseTime - lastBotPuff > 3.2 && round.random() < 0.04) blowPuff(restingBots[Math.floor(round.random() * restingBots.length)]!, round);
}
