import type { Level, LevelId } from '../level.ts';
import { LUGGAGE_LEVEL } from './luggage.ts';
import { MORNING_LEVEL } from './morning.ts';
import { ROLLERS_LEVEL } from './rollers.ts';
import { ROTOR_LEVEL } from './rotor.ts';
import { SIGNAL_LEVEL } from './signal.ts';
import { STORM_LEVEL } from './storm.ts';

export const LEVELS: Record<LevelId, Level> = {
  morning: MORNING_LEVEL, rotor: ROTOR_LEVEL, rollers: ROLLERS_LEVEL, signal: SIGNAL_LEVEL, luggage: LUGGAGE_LEVEL, storm: STORM_LEVEL,
};

/** A flight day goes from sunrise into the night. For the rounds in between, chance picks one of several games. */
const FLIGHT_DAY: readonly (readonly LevelId[])[] = [['morning'], ['rotor', 'rollers'], ['luggage', 'signal'], ['storm']];

export function planFlightDay(random: () => number): LevelId[] {
  return FLIGHT_DAY.map((games) => games[Math.min(games.length - 1, Math.floor(random() * games.length))]!);
}
