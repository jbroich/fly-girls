import type { Aim, Situation } from '../bot.ts';
import { BUMPERS, ROLLER_COUNT, ROLLER_RADIUS, ROLLER_WIDTH, findRoller, getBumperAngle, getRollerX, getSurfaceSpeed, isRollerThere } from '../levels/rollers.ts';
import { clamp } from '../math.ts';
import { followMood } from './mood.ts';

/** Further from the top than this, only running back helps. */
const SAFE_REACH = 2.1;

export function steerOnRollers(situation: Situation): Aim {
  const { bot, body, state, courseTime } = situation;
  const { position } = body;
  const here = findRoller(position.x);
  // The good ones have already seen the lamps blink and turn around in time.
  const speed = getSurfaceSpeed(here, courseTime + (courseTime > bot.dreamsUntil ? bot.skill * 0.7 : -0.3));
  const direction = Math.sign(speed);
  // Some only leave a roller that glows when it is almost too late.
  const until = courseTime + 0.5 + bot.skill * 2.2;
  const canGoTo = (x: number): boolean => Math.abs(x) < (ROLLER_COUNT * ROLLER_WIDTH) / 2 - 0.6 && isRollerThere(findRoller(x), until, state.groupSize) && isRollerThere(findRoller(x + Math.sign(x) * 0.6), until, state.groupSize);
  const mustLeave = !canGoTo(position.x);
  const isInTrouble = Math.abs(position.z) > SAFE_REACH;

  let aim = isInTrouble ? { x: position.x, z: 0, mayStop: false, mayJumpOff: false } : followMood(situation, {
    pick(random) {
      // Along the rollers from one to the next, sometimes a little further.
      const x = position.x + (random() - 0.5) * 11;
      return { x: canGoTo(x) ? x : getRollerX(here) + (random() - 0.5) * 4, z: (random() - 0.5) * 1.6 };
    },
    isInside: (x, z) => canGoTo(x) && Math.abs(z) < SAFE_REACH,
    boldness: 0.1,
  });
  if (mustLeave) aim = { ...aim, x: position.x - Math.sign(position.x) * 3, mayStop: false };
  // A little beyond the top, so that there is some room when something goes wrong.
  aim.z = clamp(aim.z - direction * (0.2 + bot.skill * 0.9), -SAFE_REACH, SAFE_REACH);

  let mustJump = false;
  if (courseTime > bot.dreamsUntil) {
    for (const bumper of BUMPERS) {
      if (bumper.roller !== here) continue;
      // Way along the surface until it is where she is
      const way = (Math.asin(clamp(position.z / ROLLER_RADIUS, -1, 1)) - getBumperAngle(bumper, courseTime)) * ROLLER_RADIUS * direction;
      const beside = position.x - bumper.x;
      if (way < -0.6 || way > 6 || Math.abs(beside) > bumper.half.x + 0.55) continue;
      // With enough time she walks around it, otherwise she jumps.
      if (way > 2.6 && bot.skill > 0.55 && Math.abs(beside) > bumper.half.x - 0.7) aim = { ...aim, x: position.x + Math.sign(beside) };
      mustJump ||= way > 0 && way < 0.95 + Math.abs(speed) * (0.16 + bot.skill * 0.06);
    }
  }
  return { ...aim, jump: mustJump || aim.jump === true };
}
