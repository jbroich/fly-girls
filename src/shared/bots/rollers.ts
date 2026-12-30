import type { Aim, Situation } from '../bot.ts';
import { BUMPERS, ROLLER_RADIUS, ROLLER_WIDTH, findRoller, getBumperAngle, getRollerX, getSurfaceSpeed, isRollerUsed } from '../levels/rollers.ts';
import { clamp } from '../math.ts';

export function steerOnRollers(situation: Situation): Aim {
  const { bot, body, state, courseTime } = situation;
  const { position } = body;
  const here = findRoller(position.x);
  if (bot.stage < 0) bot.stage = here;
  // Now and then she thinks that it must be easier somewhere else.
  if (bot.random() < 0.004) bot.stage = clamp(here + (bot.random() < 0.5 ? -1 : 1), 0, 5);
  if (!isRollerUsed(bot.stage, state.groupSize)) bot.stage = here;

  const speed = getSurfaceSpeed(here, courseTime);
  const direction = Math.sign(speed);
  // A little beyond the top, so that there is some room when something goes wrong.
  const reserve = (0.3 + bot.skill * 1.1) * -direction;
  let x = getRollerX(bot.stage) + clamp(bot.laneX * 0.7, -ROLLER_WIDTH / 2 + 0.7, ROLLER_WIDTH / 2 - 0.7);
  let jump = false;
  if (courseTime > bot.dreamsUntil) {
    for (const bumper of BUMPERS) {
      if (bumper.roller !== here) continue;
      // Way along the surface until it is where she is
      const way = (Math.asin(clamp(position.z / ROLLER_RADIUS, -1, 1)) - getBumperAngle(bumper, courseTime)) * ROLLER_RADIUS * direction;
      const beside = position.x - bumper.x;
      if (way < -0.6 || way > 6 || Math.abs(beside) > bumper.half.x + 0.55) continue;
      // With enough time she walks around it, otherwise she jumps.
      if (way > 2.6 && bot.skill > 0.55 && Math.abs(beside) > bumper.half.x - 0.7) x = position.x + Math.sign(beside);
      jump ||= way > 0 && way < 0.95 + Math.abs(speed) * (0.16 + bot.skill * 0.06);
    }
  }
  return { x, z: reserve, mayStop: true, jump };
}
