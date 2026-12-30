import type { Body } from '../body.ts';
import type { Bot } from '../bot.ts';
import type { Level, LevelState } from '../level.ts';
import type { Motion, PilotView, ServerMessage } from '../protocol.ts';

/** A pilot as the room knows her. */
export interface Pilot {
  view: PilotView;
  motion: Motion;
  motionAt: number;
  /** Course time from which she can take a parcel again. */
  handsFreeAt: number;
  /** Course time of her last puff. */
  puffedAt: number;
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
  pilots: readonly Pilot[];
  random(): number;
  announce(message: ServerMessage): void;
  /** Tells everybody that something about the pilots has changed. */
  announceRoom(): void;
  /** Ends the round after so many seconds at the latest. */
  endWithin(seconds: number): void;
}
