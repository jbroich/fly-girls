import type { LevelId, LevelState } from './level.ts';

export const MAX_PILOTS = 100;
export const COLOR_COUNT = 12;
export const HAIR_COUNT = 6;
export const SKIN_COUNT = 5;

export interface PilotLook {
  color: number;
  hair: number;
  skin: number;
}

/** A whole flight day in which some have to leave after every round, or one game for practice. */
export type Plan = 'day' | LevelId;
export const PLANS: readonly Plan[] = ['day', 'morning', 'climb', 'wash', 'rotor', 'rollers', 'scarf', 'pinball', 'signal', 'luggage', 'rings', 'alarm', 'storm', 'lanterns', 'snake'];
/** More than any level has things that react to a touch. */
export const MOST_TOUCHABLES = 700;
export type Phase = 'lobby' | 'countdown' | 'running' | 'results' | 'closed';

export interface Settings {
  plan: Plan;
  /** How many fly at least. Bots take the places that no person needs. */
  crowd: number;
}

export interface PilotView {
  id: number;
  name: string;
  look: PilotLook;
  isHost: boolean;
  isBot: boolean;
  isOnline: boolean;
  /** Whether she is still part of the flight day. Everybody else watches until the next one. */
  isIn: boolean;
  /** Place on the start grid. */
  place: number;
  checkpointIndex: number;
  /** What she has collected in this round: rings, or 1 if she wears a scarf or has an alarm clock. */
  score: number;
  /** Seconds after the start signal when she arrived, or had all rings. */
  finishedAfter: number | null;
  /** Seconds after the start signal when she fell off. */
  outAfter: number | null;
  /**
   * Her place in the round, 0 until it is certain. Nobody who has left can be overtaken anymore,
   * so for them it is also the place in the flight day.
   */
  rank: number;
  /** Points from this flight day and from the whole evening: how many others she has left behind. */
  gained: number;
  points: number;
  /** Won the last flight day and wears the golden wings. */
  isChampion: boolean;
}

export interface RoomView {
  phase: Phase;
  settings: Settings;
  /** The games of this flight day. */
  levels: readonly LevelId[];
  /** What the next flight day begins with. Known early, because browsers need time to build it. */
  firstLevel: LevelId;
  level: LevelId;
  /** Round of the flight day, starting with 0. */
  round: number;
  /** Whether the results are those of the whole flight day. */
  isDayOver: boolean;
  /** Decides about everything random in this round. */
  seed: number;
  /** How many take part in this round, and how many of them get further even if they do not make it. */
  groupSize: number;
  reserve: number;
  pilots: PilotView[];
  /** Server time of the start signal and of the end of the round, in milliseconds. */
  startsAt: number;
  endsAt: number;
  /** Server time when the next round starts by itself, or `null`. */
  nextAt: number | null;
  /** Rounds that were played to the end. */
  runCount: number;
  /** With a hub, the evening ends by submitting the result. */
  hasHub: boolean;
  returnUrl: string | null;
}

/** x, y, z, velocity x, y, z, facing, index of the action, 1 if grounded */
export type Motion = [number, number, number, number, number, number, number, number, number];

/** What is different in the room since the last message. */
export interface RoomChange {
  room: Partial<Omit<RoomView, 'pilots'>>;
  /** Only the changed parts of a pilot, or all of them if she is new. */
  pilots: [pilotId: number, change: Partial<PilotView>][];
  goneIds: number[];
}

export type ServerMessage =
  | { type: 'welcome'; pilotId: number; now: number; room: RoomView; state: LevelState }
  | { type: 'change'; change: RoomChange }
  | { type: 'motions'; now: number; motions: [pilotId: number, ...Motion][] }
  /** A cushion gives way or a door bursts open. */
  | { type: 'touch'; index: number; courseTime: number }
  /** The part of the level state that has changed. */
  | { type: 'state'; change: Partial<LevelState> }
  /** Arrived or fell off, and which place that is. */
  | { type: 'news'; about: 'finish' | 'out'; pilotId: number; rank: number }
  | { type: 'pong'; sentAt: number; now: number };

export type ClientMessage =
  | { type: 'motion'; motion: Motion }
  | { type: 'touch'; index: number }
  /** Blows a gust from the own cloud, in the night. */
  | { type: 'puff' }
  | { type: 'profile'; name: string; look: PilotLook }
  | { type: 'settings'; settings: Settings }
  | { type: 'start' }
  | { type: 'close' }
  | { type: 'ping'; sentAt: number };

function isCount(candidate: unknown, limit: number): candidate is number {
  return Number.isInteger(candidate) && (candidate as number) >= 0 && (candidate as number) < limit;
}

export function cleanName(name: string): string {
  return name.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 16);
}

function isRecord(candidate: unknown): candidate is Record<string, unknown> {
  return typeof candidate === 'object' && candidate !== null;
}

/** Everything from a browser is checked here. Anything else than a valid message becomes `null`. */
export function readClientMessage(text: string): ClientMessage | null {
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(message)) return null;
  switch (message.type) {
    case 'motion': {
      const { motion } = message;
      if (!Array.isArray(motion) || motion.length !== 9) return null;
      if (!motion.every((part) => Number.isFinite(part) && Math.abs(part) < 2000)) return null;
      return { type: 'motion', motion: motion as Motion };
    }
    case 'touch':
      return isCount(message.index, MOST_TOUCHABLES) ? { type: 'touch', index: message.index } : null;
    case 'profile': {
      const { name, look } = message;
      if (typeof name !== 'string' || !isRecord(look)) return null;
      if (!isCount(look.color, COLOR_COUNT) || !isCount(look.hair, HAIR_COUNT) || !isCount(look.skin, SKIN_COUNT)) return null;
      return { type: 'profile', name: cleanName(name), look: { color: look.color, hair: look.hair, skin: look.skin } };
    }
    case 'settings': {
      const { settings } = message;
      if (!isRecord(settings) || !PLANS.includes(settings.plan as Plan)) return null;
      if (!isCount(settings.crowd, MAX_PILOTS + 1)) return null;
      return { type: 'settings', settings: { plan: settings.plan as Plan, crowd: settings.crowd } };
    }
    case 'puff':
      return { type: 'puff' };
    case 'start':
      return { type: 'start' };
    case 'close':
      return { type: 'close' };
    case 'ping':
      return Number.isFinite(message.sentAt) ? { type: 'ping', sentAt: message.sentAt as number } : null;
    default:
      return null;
  }
}
