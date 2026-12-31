import type { Level, LevelState } from '../shared/level.ts';
import { WAVES, getWave } from '../shared/levels/alarm.ts';
import { FINISH_DISTANCE, GLOVES, GLOVE_WARNING, getGloveSeconds } from '../shared/levels/climb.ts';
import { STAMPS, getStampHeight } from '../shared/levels/morning.ts';
import { BUMPERS, getBumperHits, getEjectors } from '../shared/levels/pinball.ts';
import { LEAVE_WARNING, ROLLER_COUNT, TURNS, TURN_WARNING, getLeaveTime, isRollerThere, isRollerUsed } from '../shared/levels/rollers.ts';
import { DROP_WARNING, REVERSALS, REVERSAL_WARNING, RING_RADII, getCurrentSalvo, getOuterRing, getRingAge } from '../shared/levels/rotor.ts';
import { CALLS } from '../shared/levels/signal.ts';
import { WALL_SPACING, getWallWay } from '../shared/levels/luggage.ts';
import { BITE_DELAY, SNAKE_COUNT, TILES } from '../shared/levels/snake.ts';
import { MATS, WARNING_SECONDS, getStrikes } from '../shared/levels/storm.ts';
import { JETS, JET_WARNING, ROOF_BRUSHES, getJetRest, getRoofRest } from '../shared/levels/wash.ts';
import { clamp } from '../shared/math.ts';
import type { Vec3 } from '../shared/math.ts';
import type { Sound } from './sound.ts';

/* What a place sounds like. Everything follows the course time, so nothing has to be sent for it. */

export interface Ears {
  level: Level;
  state: LevelState;
  /** Everything after `from` and up to `to` is new. */
  from: number;
  to: number;
  /** Where the camera looks. */
  focus: Vec3;
  sound: Sound;
  shakeBy(strength: number): void;
}

/** The cloud makes itself heard, more and more often. */
const THUNDER_AT: readonly number[] = [9, 21, 32, 41, 48, 54, 58];

export function playPlace({ level, state, from, to, focus, sound, shakeBy }: Ears): void {
  const isNow = (at: number): boolean => at > from && at <= to;
  switch (level.id) {
    case 'morning': {
      const isDown = (time: number, stamp: (typeof STAMPS)[number]): boolean => getStampHeight(stamp, time) < 0.05;
      const nearest = Math.min(...STAMPS.filter((stamp) => isDown(to, stamp) && !isDown(from, stamp)).map((stamp) => Math.abs(focus.z + stamp.distance)));
      if (nearest > 16) return;
      sound.play('stamp');
      return shakeBy(clamp(0.32 - nearest * 0.018, 0.05, 0.3));
    }
    case 'climb': {
      // Gloves within reach, and thunder from below all the way
      const isPunching = GLOVES.some((glove) => Math.abs(focus.z + glove.distance) < 9 && getGloveSeconds(glove, from) < GLOVE_WARNING && getGloveSeconds(glove, to) >= GLOVE_WARNING);
      if (isPunching) sound.play('punch');
      if (-focus.z < FINISH_DISTANCE && THUNDER_AT.some(isNow)) {
        sound.play('thunder');
        shakeBy(0.12);
      }
      return;
    }
    case 'rotor': {
      if (REVERSALS.some((at) => isNow(at - REVERSAL_WARNING))) sound.play('warn');
      const flame = getCurrentSalvo(from, state)[0];
      if (flame && isNow(flame.at)) {
        sound.play('backfire');
        shakeBy(0.16);
      }
      for (let ring = 1; ring <= getOuterRing(state.groupSize) && ring < RING_RADII.length; ring++) {
        const dropsAt = to - getRingAge(ring, to, state);
        if (isNow(dropsAt - DROP_WARNING)) sound.play('warn');
        if (!isNow(dropsAt)) continue;
        sound.play('drop');
        shakeBy(0.3);
      }
      return;
    }
    case 'rollers':
      for (let roller = 0; roller < ROLLER_COUNT; roller++) {
        if (isRollerThere(roller, to, state.groupSize) && TURNS[roller]!.some((at) => isNow(at - TURN_WARNING))) sound.play('switch');
        // They break away in pairs, so once is enough.
        if (roller % 2 || !isRollerUsed(roller, state.groupSize)) continue;
        if (isNow(getLeaveTime(roller, state.groupSize) - LEAVE_WARNING)) sound.play('warn');
        if (!isNow(getLeaveTime(roller, state.groupSize))) continue;
        sound.play('drop');
        shakeBy(0.35);
      }
      return;
    case 'luggage':
      // A wall drops onto the belt
      if (Math.floor((getWallWay(to) - 3) / WALL_SPACING) === Math.floor((getWallWay(from) - 3) / WALL_SPACING)) return;
      sound.play('crate');
      return shakeBy(0.16);
    case 'signal':
      for (const call of CALLS) {
        if (isNow(call.calledAt)) sound.play('signal');
        if (call.correctedAt !== null && isNow(call.correctedAt)) sound.play('switch');
        if (isNow(call.fallsAt)) sound.play('drop');
      }
      return;
    case 'storm':
      // Crackling before lightning strikes, and thunder afterwards
      for (const strike of getStrikes(state)) {
        if (isNow(strike.at - WARNING_SECONDS)) sound.play('warn');
        if (!isNow(strike.at)) continue;
        sound.play('thunder');
        const { x, z } = MATS[strike.mat]!;
        shakeBy(clamp(0.6 - Math.hypot(focus.x - x, focus.z - z) * 0.045, 0.15, 0.5));
      }
      return;
    case 'wash': {
      // Water that starts to flow, and the rollers that come down
      const isFlowing = JETS.some((jet) => Math.abs(focus.z + jet.distance) < 9 && getJetRest(jet, from) > 0 && getJetRest(jet, from) <= JET_WARNING && getJetRest(jet, to) === 0);
      if (isFlowing) sound.play('splash', { loudness: 0.7 });
      const isComingDown = ROOF_BRUSHES.some((distance, brush) => Math.abs(focus.z + distance) < 9 && getRoofRest(brush, from) > 0 && getRoofRest(brush, to) === 0);
      if (!isComingDown) return;
      sound.play('stamp', { loudness: 0.6 });
      return shakeBy(0.12);
    }
    case 'pinball': {
      if (isNow(getEjectors(from, state)[0]?.at ?? -1)) {
        sound.play('backfire', { loudness: 0.7 });
        shakeBy(0.14);
      }
      const hit = getBumperHits(state).find(({ at }) => isNow(at));
      if (!hit) return;
      const { x, z } = BUMPERS[hit.bumper]!;
      return sound.play('pling', { loudness: clamp(1.1 - Math.hypot(focus.x - x, focus.z - z) * 0.05, 0.25, 1), higher: hit.bumper * 2 });
    }
    case 'alarm': {
      if (WAVES.some(({ rings }) => isNow(rings))) {
        sound.play('alarm');
        return shakeBy(0.55);
      }
      const wave = getWave(to);
      if (!wave) return;
      // The ticking gets faster and faster.
      const countTicks = (at: number): number => Math.floor(9 * Math.log2(10 / Math.max(0.6, wave.rings - at)) * 1.6);
      if (countTicks(to) > countTicks(Math.max(from, wave.from))) sound.play('tock', { loudness: clamp(1.25 - (wave.rings - to) * 0.08, 0.4, 1.2) });
      return;
    }
    case 'snake':
      for (let index = 0; index < SNAKE_COUNT * TILES.length; index++) {
        if (!isNow(state.touches[index]! + BITE_DELAY)) continue;
        const { x, z } = TILES[index % TILES.length]!;
        const loudness = clamp(1 - Math.hypot(focus.x - x, focus.z - z) * 0.075, 0, 0.8);
        if (loudness > 0.05) sound.play('crunch', { loudness });
        if (loudness > 0.5) shakeBy(0.08);
      }
      if (Math.floor(to / 5.5) !== Math.floor(from / 5.5)) sound.play('blower', { loudness: 0.5 });
      return;
    default:
  }
}
