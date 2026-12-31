import type { Level, LevelId } from '../level.ts';
import { ALARM_LEVEL } from './alarm.ts';
import { CLIMB_LEVEL } from './climb.ts';
import { LANTERNS_LEVEL } from './lanterns.ts';
import { LUGGAGE_LEVEL } from './luggage.ts';
import { MORNING_LEVEL } from './morning.ts';
import { PINBALL_LEVEL } from './pinball.ts';
import { RINGS_LEVEL } from './rings.ts';
import { ROLLERS_LEVEL } from './rollers.ts';
import { ROTOR_LEVEL } from './rotor.ts';
import { SCARF_LEVEL } from './scarf.ts';
import { SIGNAL_LEVEL } from './signal.ts';
import { SNAKE_LEVEL } from './snake.ts';
import { STORM_LEVEL } from './storm.ts';
import { WASH_LEVEL } from './wash.ts';

export const LEVELS: Record<LevelId, Level> = {
  morning: MORNING_LEVEL, climb: CLIMB_LEVEL, wash: WASH_LEVEL,
  rotor: ROTOR_LEVEL, rollers: ROLLERS_LEVEL, scarf: SCARF_LEVEL, pinball: PINBALL_LEVEL,
  signal: SIGNAL_LEVEL, luggage: LUGGAGE_LEVEL, rings: RINGS_LEVEL, alarm: ALARM_LEVEL,
  storm: STORM_LEVEL, lanterns: LANTERNS_LEVEL, snake: SNAKE_LEVEL,
};

/** A flight day goes from sunrise into the night: a race, two games and a final. For every round, chance picks one of several levels. */
const FLIGHT_DAY: readonly (readonly LevelId[])[] = [
  ['morning', 'climb', 'wash'], ['rotor', 'rollers', 'scarf', 'pinball'], ['luggage', 'signal', 'rings', 'alarm'], ['storm', 'lanterns', 'snake'],
];

export function planFlightDay(random: () => number): LevelId[] {
  return FLIGHT_DAY.map((games) => games[Math.min(games.length - 1, Math.floor(random() * games.length))]!);
}
