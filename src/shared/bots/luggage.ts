import { RUN_SPEED } from '../body.ts';
import type { Aim, Situation } from '../bot.ts';
import { COLUMN_COUNT, COLUMN_WIDTH, CRATE_HALF_DEPTH, FIELD_HALF, WALL_SLOTS, findColumn, getColumnX, getPieceAt, getWall, getWallSpeed } from '../levels/luggage.ts';
import type { Wall } from '../levels/luggage.ts';
import { clamp, hashNumber } from '../math.ts';
import { followMood } from './mood.ts';

export function steerInLuggage(situation: Situation): Aim {
  const { bot, body, state, courseTime, place } = situation;
  const { position } = body;
  const speed = getWallSpeed(courseTime);
  // Behind the middle there is more time to see what comes.
  const homeZ = 1 + ((place * 0.618) % 1) * 5 - 1.5;
  const next = findNextWall(position.z, courseTime);
  const way = next ? position.z - next.z - CRATE_HALF_DEPTH : Infinity;
  // The pieces are far away in the beginning, and not everybody looks up at once.
  const seesAt = Math.max(5.5 + bot.skill * 4.5, speed * (0.8 + bot.skill * 0.9));
  if (!next || way > seesAt) {
    return followMood(situation, {
      pick: (random) => ({ x: clamp(position.x + (random() - 0.5) * 9, -FIELD_HALF.x + 1, FIELD_HALF.x - 1), z: homeZ + (random() - 0.5) * 6 }),
      isInside: (x, z) => Math.abs(x) < FIELD_HALF.x - 0.6 && z > -4 && z < FIELD_HALF.z - 2,
      boldness: 0.8,
    });
  }
  if (bot.stage !== next.number) {
    bot.stage = next.number;
    bot.target = chooseColumn(situation, next, way / speed);
  }
  const x = bot.stage === next.number ? getColumnX(bot.target) + (hashNumber(place * 3 + next.number) - 0.5) * 0.5 : position.x;
  const arrivesAt = courseTime + Math.max(0, way) / speed;
  const piece = getPieceAt(next.number, findColumn(position.x), arrivesAt, state);
  const isLow = piece === 'low';
  const isHigh = piece === 'high';
  // High enough when the piece arrives, more or less.
  const closing = Math.max(1, speed - body.velocity.z);
  const jumpAhead = 0.42 + closing * (0.24 + (1 - bot.skill) * 0.2 * Math.sin(courseTime * 3 + place));
  const jump = isLow && way > -0.2 && way < jumpAhead && courseTime > bot.dreamsUntil;
  // In front of a high piece she backs away to win time.
  const isLate = isHigh && way < 2.5;
  // In the right column she still cannot keep her feet still.
  const swing = Math.sin(courseTime * (1.6 + bot.cheek) + place) * 1.8;
  return { x, z: isLate ? position.z + 2 : homeZ + swing, mayStop: true, mayJumpOff: false, jump };
}

function findNextWall(z: number, courseTime: number): Wall | null {
  let next: Wall | null = null;
  for (let slot = 0; slot < WALL_SLOTS; slot++) {
    const wall = getWall(slot, courseTime);
    if (wall && wall.z - CRATE_HALF_DEPTH < z + 0.4 && (!next || wall.z > next.z)) next = wall;
  }
  return next;
}

/** The closest way through that she still reaches in time. */
function chooseColumn({ bot, body, state, courseTime, neighbors }: Situation, wall: Wall, seconds: number): number {
  let best = findColumn(body.position.x);
  let bestCost = Infinity;
  for (let column = 0; column < COLUMN_COUNT; column++) {
    // Whoever is not that good is wrong about where a trunk on wheels will be.
    const piece = getPieceAt(wall.number, column, courseTime + seconds + (bot.random() - 0.5) * (1 - bot.skill) * 1.6, state);
    const away = Math.abs(getColumnX(column) - body.position.x);
    const crowd = neighbors.filter((other) => Math.abs(other.position.x - getColumnX(column)) < COLUMN_WIDTH / 2).length;
    const cost = away + (piece === 'high' ? 40 : piece === 'low' ? 1.5 : 0) + Math.max(0, away / RUN_SPEED - seconds) * 10 + crowd * 0.5 + bot.random() * (3.5 - bot.skill * 1.5);
    if (cost >= bestCost) continue;
    bestCost = cost;
    best = column;
  }
  return best;
}
