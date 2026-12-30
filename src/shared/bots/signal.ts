import type { Aim, Situation } from '../bot.ts';
import { FIELD_SIDE, TILE_COUNT, TILE_SIZE, findTile, getCall, getField, getTilePlace, isTileRight, isTileUsed } from '../levels/signal.ts';
import { hashNumber } from '../math.ts';
import { followMood } from './mood.ts';

export function steerBySignal(situation: Situation): Aim {
  const { bot, body, state, courseTime, place, neighbors } = situation;
  const { position } = body;
  const call = getCall(courseTime);
  // Everybody needs a moment to understand the sign, some longer than others.
  const understoodAt = call.calledAt + 0.35 + (1 - bot.skill) * 0.9 + hashNumber(place * 7 + call.index) * 0.3;
  if (courseTime < understoodAt || courseTime > call.backAt) {
    // Meanwhile she looks around on the field.
    const reach = (state.groupSize > 16 ? FIELD_SIDE : FIELD_SIDE - 2) * TILE_SIZE * 0.42;
    const isInside = (x: number, z: number): boolean => Math.max(Math.abs(x), Math.abs(z)) < reach;
    return followMood(situation, { pick: (random) => ({ x: (random() - 0.5) * 1.8 * reach, z: (random() - 0.5) * 1.8 * reach }), isInside, boldness: 0.35 });
  }
  if (bot.stage !== call.index) {
    bot.stage = call.index;
    bot.target = chooseTile(situation);
  }
  const target = getTilePlace(bot.target);
  // Only the first ones get a place in the middle of the tile.
  const isCrowded = neighbors.filter((other) => findTile(other.position) === bot.target).length > 3;
  const spread = isCrowded ? 0.5 : 0.85;
  const isOnTarget = findTile(position) === bot.target;
  // Once she is there, the fight for the tile begins.
  if (isOnTarget && body.isGrounded) {
    const reach = TILE_SIZE / 2 - 0.55;
    return followMood(situation, {
      pick: (random) => ({ x: target.x + (random() - 0.5) * 2 * reach, z: target.z + (random() - 0.5) * 2 * reach }),
      isInside: (x, z) => Math.max(Math.abs(x - target.x), Math.abs(z - target.z)) < reach + 0.15,
      boldness: 0.04,
    });
  }
  return {
    x: target.x + (hashNumber(place * 5) - 0.5) * 2 * spread, z: target.z + (hashNumber(place * 9) - 0.5) * 2 * spread,
    mayStop: true,
    // Shortly before the end, a jump over the heads is the last chance.
    mayJumpOff: !isOnTarget,
  };
}

/** Rather a close tile. Whoever does not remember the signs well takes a wrong one. */
function chooseTile({ bot, body, state, courseTime }: Situation): number {
  const call = getCall(courseTime);
  const { signs, called } = getField(call, state);
  const isMistaken = bot.random() < (call.isCovered ? 0.12 : 0.02) * (1.5 - bot.skill);
  let best = Math.max(0, findTile(body.position));
  let bestCost = Infinity;
  for (let tile = 0; tile < TILE_COUNT; tile++) {
    if (!isTileUsed(tile, state.groupSize)) continue;
    if (isMistaken ? signs[tile] !== (called + 1) % 6 : !isTileRight(tile, call, state)) continue;
    const { x, z } = getTilePlace(tile);
    const cost = Math.hypot(x - body.position.x, z - body.position.z) + bot.random() * 4;
    if (cost >= bestCost) continue;
    bestCost = cost;
    best = tile;
  }
  return best;
}
