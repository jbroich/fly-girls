import { hashNumber } from '../math.ts';
import { BESIDE, TILE, TILES, WARNING_SECONDS, countSnakes, getFirstBite, getRingLimit, getWaySeconds, isTileFree } from '../levels/snake.ts';
import type { Pilot, Round } from './round.ts';

/* Where the snakes of the Luftschlange go: always after somebody, but not after the same one for long. */

const HUNT_SECONDS = 3.2;
/** One of so many who are closest. */
const HUNTED_COUNT = 3;
const LONGEST_LEAP = TILE * 7;

export function moveSnakes(round: Round): void {
  const { state, courseTime } = round;
  if (courseTime < 0) return;
  for (let snake = 0; snake < countSnakes(state.groupSize); snake++) {
    let [last, before] = findLastTiles(round, snake);
    // Two tiles ahead are enough for everybody to see where it goes.
    for (let steps = 0; steps < 4; steps++) {
      if (last < 0) {
        if (courseTime < getFirstBite(snake) - WARNING_SECONDS) break;
        last = chooseEntry(round, snake);
        bite(round, snake, last, getFirstBite(snake));
        continue;
      }
      const lastAt = Math.max(getBiteOf(round, snake, last), courseTime - 0.5);
      if (lastAt > courseTime + WARNING_SECONDS) break;
      const next = chooseNext(round, snake, last, before, lastAt);
      if (next < 0) break;
      bite(round, snake, next, lastAt + getWaySeconds(TILES[last]!, TILES[next]!, lastAt));
      [last, before] = [next, last];
    }
  }
}

const getBiteOf = ({ state }: Round, snake: number, tile: number): number => state.touches[snake * TILES.length + tile]!;

function findLastTiles(round: Round, snake: number): [number, number] {
  let [last, before] = [-1, -1];
  for (let tile = 0; tile < TILES.length; tile++) {
    const at = getBiteOf(round, snake, tile);
    if (at < 0) continue;
    if (last < 0 || at > getBiteOf(round, snake, last)) [last, before] = [tile, last];
    else if (before < 0 || at > getBiteOf(round, snake, before)) before = tile;
  }
  return [last, before];
}

function bite({ state, announce }: Round, snake: number, tile: number, courseTime: number): void {
  const index = snake * TILES.length + tile;
  state.touches[index] = courseTime;
  announce({ type: 'touch', index, courseTime });
}

/** Every snake comes from another side. */
function chooseEntry({ state }: Round, snake: number): number {
  const angle = (hashNumber(state.seed * 7) + snake / countSnakes(state.groupSize)) * Math.PI * 2;
  const reach = getRingLimit(state.groupSize) * TILE;
  const getAway = ({ x, z, ring }: (typeof TILES)[number]): number => (ring === getRingLimit(state.groupSize) ? Math.hypot(Math.cos(angle) * reach - x, Math.sin(angle) * reach - z) : Infinity);
  return TILES.reduce((best, tile, index) => (getAway(tile) < getAway(TILES[best]!) ? index : best), 0);
}

/** Whom it is after right now. */
function findHunted({ flying, courseTime, state }: Round, snake: number, tile: number): { x: number; z: number } {
  const { x, z } = TILES[tile]!;
  const getAway = ({ motion }: Pilot): number => Math.hypot(motion[0] - x, motion[2] - z);
  const standing = flying.filter(({ view, motion }) => view.outAfter === null && motion[1] > -1.5).sort((first, second) => getAway(first) - getAway(second));
  if (standing.length === 0) return { x: 0, z: 0 };
  const choice = Math.floor(hashNumber(state.seed * 3 + Math.floor(courseTime / HUNT_SECONDS) * 11 + snake) * Math.min(HUNTED_COUNT, standing.length));
  const { motion } = standing[choice]!;
  return { x: motion[0], z: motion[2] };
}

function chooseNext(round: Round, snake: number, last: number, before: number, lastAt: number): number {
  const { state, courseTime, random } = round;
  const hunted = findHunted(round, snake, last);
  const from = TILES[last]!;
  const isFree = (tile: number): boolean => tile !== last && isTileFree(tile, courseTime, lastAt + getWaySeconds(from, TILES[tile]!, lastAt), state);
  const countWaysOn = (tile: number): number => BESIDE[tile]!.filter(isFree).length;
  const getAway = (tile: number): number => Math.hypot(TILES[tile]!.x - hunted.x, TILES[tile]!.z - hunted.z);
  const findBest = (tiles: readonly number[], getCost: (tile: number) => number): number => {
    const costs = tiles.map((tile) => ({ tile, cost: getCost(tile) }));
    return costs.reduce((best, other) => (other.cost < best.cost ? other : best), { tile: -1, cost: Infinity }).tile;
  };
  const isStraight = (tile: number): boolean => before >= 0 && TILES[tile]!.x - from.x === from.x - TILES[before]!.x && TILES[tile]!.z - from.z === from.z - TILES[before]!.z;
  const next = findBest(BESIDE[last]!.filter(isFree), (tile) => getAway(tile) + (countWaysOn(tile) === 0 ? 3.5 : 0) - (isStraight(tile) ? 0.5 : 0) + random() * 1.6);
  if (next >= 0) return next;
  // Nothing left around it, so it leaps to another place, from where it can go on if possible.
  const getLeap = (tile: number): number => Math.hypot(TILES[tile]!.x - from.x, TILES[tile]!.z - from.z);
  const distant = TILES.flatMap((_, tile) => (isFree(tile) ? [tile] : []));
  const close = distant.filter((tile) => getLeap(tile) < LONGEST_LEAP);
  return findBest(close.length > 0 ? close : distant, (tile) => getAway(tile) + getLeap(tile) * 0.35 - countWaysOn(tile) * 1.2 + random());
}
