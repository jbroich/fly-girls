import { RUN_SPEED } from '../body.ts';
import type { Aim, Situation } from '../bot.ts';
import { SNAKE_COUNT, TILE, TILES, WARNING_SECONDS, findTile, getGoneAge, getSnake, isTileSafe } from '../levels/snake.ts';
import type { SnakeShape } from '../levels/snake.ts';
import { hashNumber } from '../math.ts';

/** So far she can jump over a hole. */
const JUMP_REACH = TILE * 2.1;
const LOOK_REACH = TILE * 2.9;

/** Always on the way to where there is much floor and no snake. */
export function steerFromSnake(situation: Situation): Aim {
  const { bot, body, courseTime, state } = situation;
  const { position } = body;
  const snakes = Array.from({ length: SNAKE_COUNT }, (_, snake) => getSnake(snake, courseTime, state)).filter((snake) => snake !== null);
  const target = TILES[bot.target];
  const hasArrived = target !== undefined && Math.hypot(target.x - position.x, target.z - position.z) < 0.6;
  const isGood = target !== undefined && isTileSafe(bot.target, courseTime, state, courseTime < bot.dreamsUntil ? 0 : 0.35);
  if ((!isGood || hasArrived || courseTime > bot.mood.until) && body.isGrounded) {
    bot.target = chooseTile(situation, snakes);
    // The more skill, the more often she looks around.
    bot.mood.until = courseTime + 0.25 + (1 - bot.skill) * 0.9 * bot.random();
  }
  const next = TILES[bot.target];
  if (!next) return { x: position.x * 0.8, z: position.z * 0.8, mayStop: false, mayJumpOff: true, mayGlide: true };
  const here = findTile(position.x, position.z);
  const isSinking = here >= 0 && getGoneAge(here, courseTime, state) > -0.25;
  return {
    x: next.x, z: next.z, mayStop: !body.isGrounded, mayJumpOff: true, mayGlide: true,
    jump: (courseTime > bot.dreamsUntil && isBodyAhead(situation, snakes, next)) || isSinking || bot.random() < 0.004 + bot.cheek * 0.006,
  };
}

function chooseTile(situation: Situation, snakes: readonly SnakeShape[]): number {
  const { bot, body, courseTime, state, neighbors, pilotId } = situation;
  const { position, velocity } = body;
  const isSafe = (tile: number, seconds: number): boolean => isTileSafe(tile, courseTime, state, seconds);
  let best = -1;
  let bestCost = Infinity;
  TILES.forEach(({ x, z, column, row }, tile) => {
    const way = Math.hypot(x - position.x, z - position.z);
    if (way > LOOK_REACH || way < 0.7) return;
    const seconds = way / RUN_SPEED;
    // Those who dream do not see which tiles tremble.
    if (!isSafe(tile, courseTime < bot.dreamsUntil ? 0 : seconds + 0.25) || !isReachable(situation, x, z, way)) return;
    let room = 0;
    for (const [columns, rows] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) if (isSafe(findTile((column + columns) * TILE, (row + rows) * TILE), WARNING_SECONDS)) room++;
    let danger = 0;
    for (const { head, segments } of snakes) {
      danger += 5 / (0.6 + Math.hypot(head.position.x - x, head.position.z - z));
      for (const { position: part } of segments) if (Math.hypot(part.x - x, part.z - z) < 1.2) danger += 0.7;
    }
    const turn = 1 - ((x - position.x) * velocity.x + (z - position.z) * velocity.z) / (way * Math.max(1, Math.hypot(velocity.x, velocity.z)));
    const rivals = neighbors.filter((other) => Math.hypot(other.position.x - x, other.position.z - z) < 1.3).length;
    const cost = danger * (0.5 + bot.skill) - room * (0.1 + bot.skill * 0.3) + turn * 0.5 + rivals * 0.5 + hashNumber(pilotId * 7 + tile) * 0.8 + bot.random() * (1.8 - bot.skill);
    if (cost >= bestCost) return;
    bestCost = cost;
    best = tile;
  });
  return best;
}

/** Whether the holes on the way there are small enough to jump over. */
function isReachable({ courseTime, state, body: { position } }: Situation, x: number, z: number, way: number): boolean {
  let hole = 0;
  for (let done = 0.4; done < way; done += 0.4) {
    const tile = findTile(position.x + ((x - position.x) * done) / way, position.z + ((z - position.z) * done) / way);
    hole = isTileSafe(tile, courseTime, state, done / RUN_SPEED) ? 0 : hole + 0.4;
    if (hole > JUMP_REACH - 1) return false;
  }
  return true;
}

function isBodyAhead({ body: { position } }: Situation, snakes: readonly SnakeShape[], next: { x: number; z: number }): boolean {
  const way = Math.hypot(next.x - position.x, next.z - position.z) || 1;
  const ahead = { x: position.x + ((next.x - position.x) / way) * 1.1, z: position.z + ((next.z - position.z) / way) * 1.1 };
  return snakes.some(({ segments }) => segments.some(({ position: part }) => Math.hypot(part.x - ahead.x, part.z - ahead.z) < 0.9));
}
