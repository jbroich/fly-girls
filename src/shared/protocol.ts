import type { BridgeState } from './course.ts';

export const MAX_PILOTS = 12;
export const COLOR_COUNT = 12;
export const HAIR_COUNT = 6;
export const SKIN_COUNT = 5;

export interface PilotLook {
  color: number;
  hair: number;
  skin: number;
}

export type Mode = 'squad' | 'race';
export type Phase = 'lobby' | 'countdown' | 'running' | 'results' | 'closed';

export interface Settings {
  mode: Mode;
  bots: number;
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
  /** Seconds after the start signal. */
  finishedAfter: number | null;
  falls: number;
  points: number;
}

export interface RoomView {
  phase: Phase;
  settings: Settings;
  pilots: PilotView[];
  /** Server time of the start signal and of the end of the run, in milliseconds. */
  startsAt: number;
  endsAt: number;
  /** How many have to arrive so that the squadron makes it. */
  goal: number;
  /** Runs that were played to the end. */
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
  | { type: 'bridge'; bridge: BridgeState }
  | { type: 'finish'; pilotId: number; rank: number }
  | { type: 'pong'; sentAt: number; now: number };

export type ClientMessage =
  | { type: 'motion'; motion: Motion }
  | { type: 'cushion'; index: number }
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
      if (!isRecord(settings) || (settings.mode !== 'squad' && settings.mode !== 'race')) return null;
      if (!isCount(settings.bots, MAX_PILOTS)) return null;
      return { type: 'settings', settings: { mode: settings.mode, bots: settings.bots } };
    }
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
