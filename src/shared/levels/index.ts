import type { Level, LevelId } from '../level.ts';
import { CLIMB_LEVEL } from './climb.ts';
import { LANTERNS_LEVEL } from './lanterns.ts';
import { LUGGAGE_LEVEL } from './luggage.ts';
import { MORNING_LEVEL } from './morning.ts';
import { RINGS_LEVEL } from './rings.ts';
import { ROLLERS_LEVEL } from './rollers.ts';
import { ROTOR_LEVEL } from './rotor.ts';
import { SCARF_LEVEL } from './scarf.ts';
import { SIGNAL_LEVEL } from './signal.ts';
import { STORM_LEVEL } from './storm.ts';

export const LEVELS: Record<LevelId, Level> = {
  morning: MORNING_LEVEL, climb: CLIMB_LEVEL,
  rotor: ROTOR_LEVEL, rollers: ROLLERS_LEVEL, scarf: SCARF_LEVEL,
  signal: SIGNAL_LEVEL, luggage: LUGGAGE_LEVEL, rings: RINGS_LEVEL,
  storm: STORM_LEVEL, lanterns: LANTERNS_LEVEL,
};

/** A flight day goes from sunrise into the night: a race, two games and a final. For every round, chance picks one of several levels. */
const FLIGHT_DAY: readonly (readonly LevelId[])[] = [
  ['morning', 'climb'], ['rotor', 'rollers', 'scarf'], ['luggage', 'signal', 'rings'], ['storm', 'lanterns'],
];

export function planFlightDay(random: () => number): LevelId[] {
  return FLIGHT_DAY.map((games) => games[Math.min(games.length - 1, Math.floor(random() * games.length))]!);
}
