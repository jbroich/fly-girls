import type { Level, LevelId } from '../level.ts';
import { EVENING_LEVEL } from './evening.ts';
import { MORNING_LEVEL } from './morning.ts';
import { STORM_LEVEL } from './storm.ts';

export const LEVELS: Record<LevelId, Level> = { morning: MORNING_LEVEL, evening: EVENING_LEVEL, storm: STORM_LEVEL };

/** A flight day goes from sunrise into the night. The last round decides. */
export const FLIGHT_DAY: readonly LevelId[] = ['morning', 'evening', 'storm'];
