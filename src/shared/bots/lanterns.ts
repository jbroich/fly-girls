import { RUN_SPEED } from '../body.ts';
import type { Aim, Situation } from '../bot.ts';
import { BESIDE, BURN_SECONDS, FLOOR_COUNT, FLOOR_DISTANCE, LANTERNS, getBurnAge, findFloorBelow, findLantern, isLanternSafe } from '../levels/lanterns.ts';
import { hashNumber } from '../math.ts';

/** How long a lantern has to last to be worth a step. */
const STEP_SECONDS = 0.45;

/** Never stands still: always on to the next lantern that has not been lit, and rather where there are many of them. */
export function steerOverLanterns(situation: Situation): Aim {
  const { bot, body, state, courseTime } = situation;
  const { position } = body;
  const floor = findFloorBelow(position.y);
  const here = findLantern(floor, position.x, position.z);
  const target = LANTERNS[bot.target];
  const isTargetGood = target?.floor === floor && isFresh(bot.target, situation);
  const hasArrived = target !== undefined && Math.hypot(target.x - position.x, target.z - position.z) < 0.45;
  // Some take a little too long to look for the next one.
  if ((!isTargetGood || hasArrived) && courseTime > bot.nextThought - 2 && courseTime > bot.mood.until) {
    bot.target = chooseLantern(situation, floor, here);
    bot.mood.until = courseTime + (1 - bot.skill) * 0.55 * bot.random();
  }
  const next = LANTERNS[bot.target];
  if (!next || next.floor !== floor) {
    // Nothing left here. Falling down one floor is better than nothing.
    return { x: position.x * 0.6, z: position.z * 0.6, mayStop: false, mayJumpOff: floor < FLOOR_COUNT - 1, jump: false };
  }
  // Whoever hops from one to the next needs fewer of them than somebody who runs, and gliding buys time.
  const isHopping = bot.skill > 0.5 || bot.cheek > 0.6;
  const left = here >= 0 ? BURN_SECONDS - getBurnAge(here, courseTime, state) : 0;
  return { x: next.x, z: next.z, mayStop: isHopping, mayJumpOff: true, mayGlide: isHopping && position.y > -floor * FLOOR_DISTANCE + 0.3, jump: isHopping && left < 0.3 + bot.random() * 0.4 };
}

function isFresh(index: number, { state, courseTime }: Situation): boolean {
  return isLanternSafe(index, courseTime, state, STEP_SECONDS);
}

function chooseLantern(situation: Situation, floor: number, here: number): number {
  const { bot, body, state, courseTime, pilotId, neighbors } = situation;
  const { position, velocity } = body;
  // Those beside her, those one further, and in need everything within a jump
  const near = new Set(here >= 0 ? BESIDE[here]!.flatMap((index) => [index, ...BESIDE[index]!]) : []);
  if (here < 0) LANTERNS.forEach((lantern, index) => lantern.floor === floor && Math.hypot(lantern.x - position.x, lantern.z - position.z) < 5 && near.add(index));
  near.delete(here);
  let best = -1;
  let bestCost = Infinity;
  for (const index of near) {
    if (!isFresh(index, situation)) continue;
    const { x, z } = LANTERNS[index]!;
    const way = Math.hypot(x - position.x, z - position.z);
    // How much is left around it. The better she is, the more she cares.
    const left = BESIDE[index]!.filter((other) => isLanternSafe(other, courseTime, state, way / RUN_SPEED + 1)).length;
    // And whether it goes on behind them, so that she does not run into a dead end.
    const beyond = new Set(BESIDE[index]!.flatMap((other) => (isFresh(other, situation) ? BESIDE[other]! : [])).filter((other) => other !== here && isFresh(other, situation))).size;
    const turn = 1 - ((x - position.x) * velocity.x + (z - position.z) * velocity.z) / (Math.max(0.1, way) * Math.max(1, Math.hypot(velocity.x, velocity.z)));
    const rivals = neighbors.filter((other) => Math.hypot(other.position.x - x, other.position.z - z) < 1.2).length;
    const cost = way * 0.9 - left * (0.15 + bot.skill * 0.5) - beyond * bot.skill * 0.16 + turn * 0.5 + rivals * 0.6 + hashNumber(pilotId * 7 + index) * 0.8 + bot.random() * (1.4 - bot.skill);
    if (cost >= bestCost) continue;
    bestCost = cost;
    best = index;
  }
  return best;
}
