import { ACTIONS } from '../body.ts';
import { WAVES } from '../levels/alarm.ts';
import type { Pilot, Round } from './round.ts';
import { findClosest, measure } from './scarf.ts';
import { judgeSurvival, takeOut } from './survival.ts';

/* The Weckeralarm: whoever has a clock passes it on by catching somebody, and is out if she still has it when it rings. */

/** This part of those who are left gets a clock in every wave, but always at least one. */
const CLOCK_SHARE = 0.15;
/** So close somebody has to be to be caught, and a little further away in front of arms that push. */
const CATCH_REACH = 1.25;
const SHOVE_REACH = 2.1;
const CATCH_HEIGHT = 1.2;
/** Whoever has just got rid of one does not get it back at once, and nobody passes it on in the same moment. */
const SAFE_SECONDS = 2;
const HOLD_SECONDS = 0.6;

const isFlying = ({ view }: Pilot): boolean => view.outAfter === null;

export function countClocks(remaining: number): number {
  return Math.max(1, Math.round(remaining * CLOCK_SHARE));
}

export function passClocks(round: Round): void {
  const { state, courseTime, flying } = round;
  WAVES.forEach(({ from, rings }, wave) => {
    const [begun, rung] = [wave, wave + WAVES.length];
    if (courseTime >= from && state.touches[begun]! < 0) {
      handOutClocks(round);
      note(round, begun);
    }
    if (courseTime >= rings && state.touches[rung]! < 0) {
      for (const pilot of flying) {
        if (isFlying(pilot) && pilot.view.score > 0) takeOut(pilot, round);
        pilot.view.score = 0;
      }
      note(round, rung);
    }
  });
  for (const holder of flying) {
    if (!isFlying(holder) || holder.view.score === 0 || courseTime < holder.heldSince + HOLD_SECONDS) continue;
    const caught = findCaught(holder, flying, courseTime);
    if (!caught) continue;
    holder.view.score = 0;
    holder.safeUntil = courseTime + SAFE_SECONDS;
    giveClock(caught, courseTime);
  }
  judgeSurvival(round);
}

function note({ state, courseTime, announce }: Round, index: number): void {
  state.touches[index] = courseTime;
  announce({ type: 'touch', index, courseTime });
}

function giveClock(pilot: Pilot, courseTime: number): void {
  pilot.view.score = 1;
  pilot.heldSince = courseTime;
}

function handOutClocks({ flying, courseTime, random }: Round): void {
  const left = flying.filter(isFlying);
  // The last one has nobody to pass it on to.
  if (left.length < 2) return;
  for (let count = countClocks(left.length); count > 0; count--) giveClock(left.splice(Math.floor(random() * left.length), 1)[0]!, courseTime);
}

function findCaught(holder: Pilot, flying: readonly Pilot[], courseTime: number): Pilot | null {
  const [x, y, z, , , , facing, action] = holder.motion;
  const isShoving = ACTIONS[action] === 'shove';
  return findClosest(holder, flying.filter((other) => {
    const { view, motion, safeUntil } = other;
    if (other === holder || !isFlying(other) || view.score > 0 || courseTime < safeUntil || Math.abs(motion[1] - y) > CATCH_HEIGHT || ACTIONS[motion[7]] === 'respawn') return false;
    const distance = measure(holder.motion, motion);
    if (distance < CATCH_REACH) return true;
    const inFront = (-Math.sin(facing) * (motion[0] - x) - Math.cos(facing) * (motion[2] - z)) / Math.max(distance, 0.01);
    return isShoving && distance < SHOVE_REACH && inFront > 0.35;
  }));
}
