import type { Aim, Situation } from '../bot.ts';
import { HIGH_ARRIVES, TOWER_RADIUS, getHighAngle, getLowAngle, getSafeRadius } from '../levels/rotor.ts';
import { clamp, wrap } from '../math.ts';

/** In front of the blade she jumps so many seconds before it is there. */
const JUMP_AHEAD = 0.37;
/** A jump that starts now gets into the way of the upper blade for so long. */
const HEAD_IS_HIGH = { from: 0.05, to: 0.6 };

/** Seconds until one half of a blade passes this angle, and how fast it turns. */
function findPass(getAngle: (courseTime: number) => number, angle: number, courseTime: number): { seconds: number; speed: number } {
  const speed = (getAngle(courseTime + 0.1) - getAngle(courseTime)) / 0.1;
  const way = wrap(Math.sign(speed) * (angle - getAngle(courseTime)), Math.PI);
  return { seconds: speed === 0 ? Infinity : way / Math.abs(speed), speed };
}

export function steerAroundRotor(situation: Situation): Aim {
  const { bot, body, state, courseTime, place } = situation;
  const { position } = body;
  // The same way of counting as the blades: 0 is at positive x, a quarter turn at negative z.
  const angle = Math.atan2(-position.z, position.x);
  const edge = getSafeRadius(courseTime + 0.6 + bot.skill * 1.6, state);
  // In the middle the blade is too slow to jump over, at the edge a shove is the end.
  const radius = clamp(edge * (0.52 + 0.33 * ((place * 0.618) % 1)), TOWER_RADIUS + 1.4, edge - 0.9);
  const low = findPass(getLowAngle, angle, courseTime);
  const high = findPass(getHighAngle, angle, courseTime);

  // Where both blades meet, neither jumping nor standing helps. She walks away from there in time.
  const isPinched = courseTime > HIGH_ARRIVES - 2 && low.seconds < 1.7 && Math.abs(high.seconds - low.seconds) < 0.5 && courseTime > bot.dreamsUntil;
  // Walking towards the blade that comes first pulls the two apart.
  const turn = isPinched ? Math.sign(low.seconds <= high.seconds ? -low.speed : -high.speed) * (0.35 + bot.skill * 0.3) : Math.sin(bot.laneX * 9 + courseTime * 0.2) * 0.12;
  const target = { x: Math.cos(angle + turn) * radius, z: -Math.sin(angle + turn) * radius };

  // Everybody misjudges it now and then, more and more with the speed.
  const error = (1 - bot.skill) * 0.16 * Math.sin(courseTime * 1.7 + bot.laneX * 20) + Math.min(0.09, courseTime * 0.0012) * Math.sin(courseTime * 2.9 + place);
  const isBladeClose = low.seconds < JUMP_AHEAD + error && courseTime > 1.5;
  const wouldHitHead = courseTime > HIGH_ARRIVES - 0.5 && high.seconds > HEAD_IS_HIGH.from && high.seconds < HEAD_IS_HIGH.to;
  return { ...target, mayStop: true, mayJumpOff: false, jump: isBladeClose && courseTime > bot.dreamsUntil && !(wouldHitHead && bot.skill > 0.6) };
}
