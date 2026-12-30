import { getPuffPause, getRiderAngle, lean } from '../levels/storm.ts';
import type { PilotView } from '../protocol.ts';
import type { Pilot, Round } from './round.ts';

/* What is special about the Gewitternacht: the raft leans, and those who have left blow gusts across it. */

const PUFF_SECONDS = 4;

/** Whether she sits on a small cloud. People who left in an earlier round also get one, because blowing is more fun than watching. */
export function isRider(view: PilotView): boolean {
  return view.isOnline && (view.outAfter !== null || (!view.isIn && !view.isBot));
}

/** Blows a gust across the raft. Returns whether she had enough breath. */
export function blowPuff(pilot: Pilot, round: Round): boolean {
  const { state, courseTime } = round;
  const riderCount = round.pilots.filter(({ view }) => isRider(view)).length;
  // A little early is fine, the message was on its way.
  if (!isRider(pilot.view) || courseTime < pilot.puffedAt + getPuffPause(riderCount) - 0.2) return false;
  pilot.puffedAt = courseTime;
  state.puffs = [...state.puffs.filter((puff) => courseTime - puff.at < PUFF_SECONDS), { angle: getRiderAngle(pilot.view.place, courseTime), at: courseTime }];
  round.announce({ type: 'state', change: { puffs: state.puffs } });
  return true;
}

export function moveRaft(round: Round): void {
  const { state, courseTime, flying } = round;
  const standing = flying.filter(({ view, motion }) => view.outAfter === null && motion[8] === 1).map(({ motion }) => ({ x: motion[0], y: motion[1], z: motion[2] }));
  const tilt = lean(state, courseTime, standing);
  if (courseTime - state.tilt.since > 0.1 && Math.hypot(tilt.toX - state.tilt.toX, tilt.toZ - state.tilt.toZ) > 0.004) {
    state.tilt = tilt;
    round.announce({ type: 'state', change: { tilt } });
  }

  // Bots take turns, otherwise it would never stop blowing.
  const restingBots = flying.filter((pilot) => pilot.bot && pilot.view.outAfter !== null);
  const lastBotPuff = Math.max(-Infinity, ...restingBots.map((pilot) => pilot.puffedAt));
  if (restingBots.length > 0 && courseTime - lastBotPuff > 3.2 && round.random() < 0.04) blowPuff(restingBots[Math.floor(round.random() * restingBots.length)]!, round);
}
