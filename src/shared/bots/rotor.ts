import type { Aim, Situation } from '../bot.ts';
import {
  CROSS_ARRIVES, FLAME_RADIUS, FLAME_WARNING, HIGH_ARRIVES, PISTON_RADIUS, PISTON_REACH, TOWER_RADIUS, getCurrentSalvo, getHighAngle, getLowAngle, getSafeRadius,
} from '../levels/rotor.ts';
import { clamp, wrap } from '../math.ts';
import { findLanding, followMood } from './mood.ts';

/** In front of the blade she jumps so many seconds before it is there. */
const JUMP_AHEAD = 0.37;
/** A jump that starts now gets into the way of the upper blade for so long. */
const HEAD_IS_HIGH = { from: 0.05, to: 0.6 };
/** On a lifted piston, the upper blade hits her without a jump. */
const LIFTED = 0.3;

/** Seconds until an arm of a blade passes this angle, and how fast it comes. Whoever runs towards it meets it earlier. */
function findPass(getAngle: (courseTime: number) => number, angle: number, turning: number, courseTime: number, betweenArms = Math.PI): { seconds: number; speed: number } {
  const speed = (getAngle(courseTime + 0.1) - getAngle(courseTime)) / 0.1 - turning;
  const way = wrap(Math.sign(speed) * (angle - getAngle(courseTime)), betweenArms);
  return { seconds: speed === 0 ? Infinity : way / Math.abs(speed), speed };
}

export function steerAroundRotor(situation: Situation): Aim {
  const { bot, body, state, courseTime, place } = situation;
  const { position, velocity } = body;
  // The same way of counting as the blades: 0 is at positive x, a quarter turn at negative z.
  const angle = Math.atan2(-position.z, position.x);
  const isAwake = courseTime > bot.dreamsUntil;
  const outer = getSafeRadius(courseTime + 0.4 + bot.skill * 2, state) - 0.9;
  const inner = TOWER_RADIUS + 1.6;
  const turning = (position.z * velocity.x - position.x * velocity.z) / Math.max(4, position.x ** 2 + position.z ** 2);
  const low = findPass(getLowAngle, angle, turning, courseTime, courseTime > CROSS_ARRIVES - 0.5 ? Math.PI / 2 : Math.PI);
  const high = findPass(getHighAngle, angle, turning, courseTime);

  let aim: Aim;
  const flame = isAwake ? getCurrentSalvo(courseTime, state).find(({ x, z, at }) => {
    // Some notice the glow at once, others only when it gets hot.
    const noticedAt = at - FLAME_WARNING * (0.35 + bot.skill * 0.65);
    return courseTime > noticedAt && courseTime < at + 0.1 && Math.hypot(position.x - x, position.z - z) < FLAME_RADIUS + 0.7;
  }) : undefined;
  // Where both blades meet, neither jumping nor standing helps. She walks away from there in time.
  const isPinched = isAwake && courseTime > HIGH_ARRIVES - 2 && low.seconds < 1.7 && Math.abs(high.seconds - low.seconds) < 0.5;
  const isTooFarOut = Math.hypot(position.x, position.z) > outer;
  if (flame) {
    const away = Math.atan2(position.z - flame.z, position.x - flame.x);
    // Away from it, but around it instead of over the edge or into the tower.
    const escape = [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1].map((turn) => ({ x: position.x + Math.cos(away + turn) * 2.6, z: position.z + Math.sin(away + turn) * 2.6 }))
      .find(({ x, z }) => Math.hypot(x, z) < outer && Math.hypot(x, z) > inner) ?? { x: 0, z: 0 };
    aim = { ...escape, mayStop: false, mayJumpOff: false };
  } else if (isPinched || isTooFarOut) {
    // Walking towards the blade that comes first pulls the two apart.
    const turn = isPinched ? Math.sign(low.seconds <= high.seconds ? -low.speed : -high.speed) * (0.35 + bot.skill * 0.3) : 0;
    const radius = clamp(Math.hypot(position.x, position.z), inner, outer - 1);
    aim = { x: Math.cos(angle + turn) * radius, z: -Math.sin(angle + turn) * radius, mayStop: false, mayJumpOff: false };
  } else {
    aim = followMood(situation, {
      // Around the tower instead of through it, and rather outside, where there is room.
      pick(random) {
        const nextAngle = angle + (random() - 0.5) * 1.3;
        // Room for a jump up to the edge, and no pistons once the upper blade is there.
        const most = Math.max(inner + 1, outer - 2.8);
        const outside = PISTON_REACH + PISTON_RADIUS + 0.6;
        const avoidsPistons = courseTime > HIGH_ARRIVES - 2 && bot.skill > 0.5;
        // Close to the edge, every blow is the end. The good ones then rather stay between the tower and the pistons.
        const isTight = avoidsPistons && most < outside + 1.5;
        const least = avoidsPistons && !isTight ? outside : inner;
        const radius = isTight ? inner + 1.3 * random() : least + (most - least) * Math.sqrt(random());
        return { x: Math.cos(nextAngle) * radius, z: -Math.sin(nextAngle) * radius };
      },
      isInside: (x, z) => Math.hypot(x, z) < outer && Math.hypot(x, z) > TOWER_RADIUS + 0.8,
      boldness: 0.3,
    });
  }

  // A jump carries her further than she thinks.
  const landing = findLanding(body);
  if (!body.isGrounded && Math.hypot(landing.x, landing.z) > outer - 0.6) aim = { x: 0, z: 0, mayStop: false, mayJumpOff: false };

  // Everybody misjudges it now and then, more and more with the speed.
  const error = (1 - bot.skill) * 0.08 * Math.sin(courseTime * 1.7 + bot.laneX * 20) + Math.min(0.05, courseTime * 0.001) * Math.sin(courseTime * 2.9 + place);
  const isBladeClose = low.seconds < JUMP_AHEAD + error && courseTime > 1.5;
  const wouldHitHead = courseTime > HIGH_ARRIVES - 0.5 && high.seconds > HEAD_IS_HIGH.from && high.seconds < HEAD_IS_HIGH.to;
  // Off the piston before the upper blade comes.
  if (position.y > LIFTED && courseTime > HIGH_ARRIVES - 1 && high.seconds < 1.1 && isAwake) aim = { ...aim, x: position.x * 1.6, z: position.z * 1.6 };
  return { ...aim, jump: isAwake && ((isBladeClose && !(wouldHitHead && bot.skill > 0.6)) || (aim.jump === true && !wouldHitHead)) };
}
