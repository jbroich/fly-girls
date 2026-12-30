import type { LevelId, LevelState } from './level.ts';

export const MAX_PILOTS = 24;
export const COLOR_COUNT = 12;
export const HAIR_COUNT = 6;
export const SKIN_COUNT = 5;

export interface PilotLook {
  color: number;
  hair: number;
  skin: number;
}

/** A whole flight day with all levels, or always the same one. */
export type Plan = 'day' | LevelId;
export const PLANS: readonly Plan[] = ['day', 'morning', 'evening', 'storm'];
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
  /** Place on the start grid. */
  place: number;
  checkpointIndex: number;
  /** Seconds after the start signal when she arrived. */
  finishedAfter: number | null;
  /** Seconds after the start signal when she fell off for good. */
  outAfter: number | null;
  /** Parcels she delivered, a big one counts more. */
  score: number;
  /** How often she may still come back after falling off. */
  spares: number;
  /** Place in the last round, 0 during a round. */
  rank: number;
  /** Feathers from the last round, from this flight day and from the whole evening. */
  gained: number;
  feathers: number;
  points: number;
  /** Won the last flight day and wears the golden wings. */
  isChampion: boolean;
}

export interface RoomView {
  phase: Phase;
  settings: Settings;
  level: LevelId;
  /** Round of the flight day, starting with 0. */
  round: number;
  rounds: number;
  /** Whether the results are those of the whole flight day. */
  isDayOver: boolean;
  /** Decides about everything random in this round. */
  seed: number;
  groupSize: number;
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

export type ServerMessage =
  | { type: 'welcome'; pilotId: number; now: number; room: RoomView }
  | { type: 'room'; room: RoomView }
  | { type: 'motions'; now: number; motions: [pilotId: number, ...Motion][] }
  | { type: 'cushion'; index: number; courseTime: number }
  /** The part of the level state that has changed. */
  | { type: 'state'; change: Partial<LevelState> }
  /** Arrived, delivered or fell off. `worth` is the place or the number of parcels. */
  | { type: 'news'; about: 'finish' | 'delivery' | 'out' | 'spare'; pilotId: number; worth: number }
  | { type: 'pong'; sentAt: number; now: number };

export type ClientMessage =
  | { type: 'motion'; motion: Motion }
  | { type: 'cushion'; index: number }
  /** Blows a gust from the own cloud, in a level where she has fallen off. */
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
    case 'cushion':
      return isCount(message.index, 100) ? { type: 'cushion', index: message.index } : null;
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
