import { RUN_SPEED, canShove } from '../body.ts';
import type { Neighbor } from '../body.ts';
import { hasSomebodyInFront } from '../bot.ts';
import type { Aim, Situation } from '../bot.ts';
import { MATS, MAT_SIZE, WARNING_SECONDS, findMat, getLean, getMatAge, getRaftRadius, getSlip, isMatUsed } from '../levels/storm.ts';
import type { LevelState } from '../level.ts';
import { followMood } from './mood.ts';

/** Only some go after others, and nobody right away, so that the final does not end before it has begun. */
const CHEEKY = 0.6;
const PEACE_SECONDS = 9;

/** Seconds until the mat is gone, 0 if it already is or never was. */
function getSecondsLeft(mat: number, courseTime: number, state: LevelState): number {
  return mat >= 0 && isMatUsed(MATS[mat]!, state.groupSize) ? Math.max(0, -getMatAge(mat, courseTime, state)) : 0;
}

/** She only knows about a flash once its mark is there. The better she is, the earlier she notices. */
function isMatSafe(mat: number, { state, courseTime, bot }: Situation): boolean {
  const left = getSecondsLeft(mat, courseTime, state);
  return left > 0 && left > WARNING_SECONDS * (0.35 + bot.skill * 0.6);
}

export function steerInStorm(situation: Situation): Aim {
  const { bot, body, state, courseTime, neighbors } = situation;
  const { position } = body;
  const here = findMat(position);
  const isHereSafe = isMatSafe(here, situation);
  const isTargetSafe = bot.target >= 0 && isMatSafe(bot.target, situation);
  if (!isTargetSafe || (isHereSafe && bot.random() < 0.036)) bot.target = chooseMat(situation, here, isHereSafe);

  const rival = isHereSafe && body.isGrounded ? findVictim(situation) : null;
  if (rival) {
    return { x: rival.position.x, z: rival.position.z, mayStop: false, mayJumpOff: false, shove: hasSomebodyInFront(body, neighbors) && bot.random() < 0.12 };
  }
  const target = MATS[bot.target];
  // Nothing left: she jumps and glides as long as she can.
  if (!target) return { x: position.x * 0.5, z: position.z * 0.5, mayStop: false };
  if (isHereSafe && Math.hypot(target.x - position.x, target.z - position.z) < MAT_SIZE * 1.3) {
    // Around her favorite mat she keeps moving, but only where the raft holds.
    return followMood(situation, {
      pick: (random) => ({ x: target.x + (random() - 0.5) * MAT_SIZE * 2, z: target.z + (random() - 0.5) * MAT_SIZE * 2 }),
      isInside: (x, z) => isMatSafe(findMat({ x, y: 0, z }), situation) && Math.hypot(x, z) < getRaftRadius(state.groupSize) - 0.8,
      boldness: 0.08,
    });
  }
  // Aims a little uphill, so that the slope does not pull her away from there.
  const slip = getSlip(state, courseTime);
  return { x: target.x - slip.x * 0.35, z: target.z - slip.z * 0.35, mayStop: isHereSafe, shove: undefined };
}

function chooseMat(situation: Situation, here: number, isHereSafe: boolean): number {
  const { bot, body, state, courseTime, neighbors } = situation;
  const lean = getLean(state, courseTime);
  const radius = getRaftRadius(state.groupSize);
  let best = -1;
  let bestCost = Infinity;
  MATS.forEach((mat, index) => {
    if (!isMatSafe(index, situation)) return;
    const way = Math.hypot(mat.x - body.position.x, mat.z - body.position.z);
    // Further than this, no jump gets her there from a mat that is about to break.
    if (!isHereSafe && way > MAT_SIZE * 2.6) return;
    const crowd = neighbors.filter((neighbor) => neighbor.action !== 'ride' && Math.hypot(neighbor.position.x - mat.x, neighbor.position.z - mat.z) < 1.3).length;
    const cost = way * (isHereSafe ? 0.5 : 1.3)
      + (Math.hypot(mat.x, mat.z) / radius) * 3 * bot.skill
      + (lean.x * mat.x + lean.z * mat.z) * 1.6 * bot.skill
      + crowd * 1.1 + bot.random() * 3 + (index === here ? 0.5 : 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = index;
    }
  });
  return best;
}

/** Somebody close to an edge or on a marked mat is a tempting sight. */
function findVictim({ bot, body, state, courseTime, neighbors }: Situation): Neighbor | null {
  if (!canShove(body, courseTime) || bot.cheek < CHEEKY || courseTime < PEACE_SECONDS) return null;
  const { position } = body;
  for (const neighbor of neighbors) {
    if (neighbor.action !== 'move' || Math.abs(neighbor.position.y - position.y) > 1) continue;
    const away = { x: neighbor.position.x - position.x, z: neighbor.position.z - position.z };
    const distance = Math.hypot(away.x, away.z);
    if (distance > 2 + bot.cheek * 1.6 || distance < 0.1) continue;
    const behind = {
      ...position, x: neighbor.position.x + (away.x / distance) * RUN_SPEED * 0.45, z: neighbor.position.z + (away.z / distance) * RUN_SPEED * 0.45,
    };
    if (getSecondsLeft(findMat(behind), courseTime, state) < 0.8) return neighbor;
  }
  return null;
}
