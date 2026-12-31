import type { Body } from '../body.ts';
import type { Bot } from '../bot.ts';
import type { Level, LevelState } from '../level.ts';
import type { Motion, PilotView, ServerMessage } from '../protocol.ts';

/** A pilot as the room knows her. */
export interface Pilot {
  view: PilotView;
  motion: Motion;
  motionAt: number;
  /** Course time of her last puff. */
  puffedAt: number;
  /** Until this course time nobody can take her scarf, or give her a clock. */
  safeUntil: number;
  /** Since when she has her alarm clock. */
  heldSince: number;
  /** Server time since when she is gone. */
  offlineSince: number;
  bot: { brain: Bot; body: Body } | null;
}

/** What the rules of a level get to see and may do, about twenty times per second. */
export interface Round {
  level: Level;
  state: LevelState;
  courseTime: number;
  now: number;
  /** So many get further in any case. */
  reserve: number;
  /** Everybody, also those who only watch. */
  pilots: readonly Pilot[];
  /** Everybody who started into this round. */
  flying: readonly Pilot[];
  random(): number;
  announce(message: ServerMessage): void;
  /** Ends the round after so many seconds at the latest. */
  endWithin(seconds: number): void;
}
