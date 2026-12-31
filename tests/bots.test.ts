import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBody } from '../src/shared/body.ts';
import { createBot, getLeastSkill } from '../src/shared/bot.ts';
import { createMotion, moveFlock } from '../src/shared/flock.ts';
import type { Level } from '../src/shared/level.ts';
import { LEVELS } from '../src/shared/levels/index.ts';
import { createRandom, createStage } from './support.ts';

const TICK_SECONDS = 0.05;
/** Slower than this, a pilot looks as if she was waiting for something. */
const STANDING_SPEED = 0.6;

interface Play {
  /** Share of those who have not fallen. */
  survived: number;
  /** When they fell, in seconds. */
  falls: number[];
  /** Share of the time in which a bot on the field did not move. */
  standing: number;
}

function letBotsPlay(level: Level, groupSize: number, seed: number): Play {
  const random = createRandom(seed);
  const state = level.createState(seed * 31, groupSize);
  const birds = Array.from({ length: groupSize }, (_, place) => {
    const body = createBody(level, state, place);
    return { id: place + 1, place, brain: createBot(random), body, motion: createMotion(body), score: 0 };
  });
  const falls: number[] = [];
  let [standing, all] = [0, 0];
  for (let time = 0; time < level.seconds;) {
    const flying = birds.filter(({ body }) => !body.isOut);
    if (flying.length === 0) break;
    const before = flying.map(({ body }) => ({ body, ...body.position }));
    time = moveFlock({ level, state, birds: flying, from: time, to: time + TICK_SECONDS + 1e-4, onEvents: (_, body, at) => body.events.includes('out') && falls.push(at) });
    if (time < 2) continue;
    for (const { body, x, z } of before) {
      all++;
      if (Math.hypot(body.position.x - x, body.position.z - z) < STANDING_SPEED * TICK_SECONDS) standing++;
    }
  }
  return { survived: 1 - falls.length / groupSize, falls, standing: standing / all };
}

for (const level of [LEVELS.rotor, LEVELS.rollers, LEVELS.pinball, LEVELS.signal, LEVELS.luggage]) {
  test(`${level.id}: bots keep moving, some fall early and late, and some are still up at the end`, () => {
    const plays = [1, 2, 3].map((seed) => letBotsPlay(level, 40, seed));
    const survived = plays.reduce((sum, play) => sum + play.survived, 0) / plays.length;
    assert.ok(survived > 0.12 && survived < 0.75, `${Math.round(survived * 100)} % survive`);
    for (const { falls, standing } of plays) {
      assert.ok(standing < 0.3, `${Math.round(standing * 100)} % of the time somebody stands still`);
      assert.ok(falls.some((at) => at < level.seconds * 0.45), 'nobody falls early');
      assert.ok(falls.some((at) => at > level.seconds * 0.6), 'nobody falls late');
    }
  });
}

for (const plan of ['morning', 'wash'] as const) {
  test(`${plan}: about half of a big group arrive in time, and nobody far ahead of the clock`, () => {
    const stage = createStage({ plan, crowd: 60 }, { seed: 2 });
    stage.send(stage.addPerson('Mia', true), { type: 'start' });
    for (let second = 0; second < 120 && stage.room.getPhase() !== 'results'; second++) stage.wait(1);
    const arrivals = stage.room.createView().pilots.flatMap(({ finishedAfter }) => finishedAfter ?? []);
    assert.ok(arrivals.length > 60 * 0.35 && arrivals.length < 60 * 0.75, `${arrivals.length} of 60`);
    assert.ok(Math.min(...arrivals) > LEVELS[plan].seconds * 0.5, `the first after ${Math.min(...arrivals)} seconds`);
  });
}

test('rivals get better from round to round, and a final only has good ones', () => {
  const rounds = [getLeastSkill(LEVELS.morning, 0), getLeastSkill(LEVELS.rotor, 1), getLeastSkill(LEVELS.luggage, 2), getLeastSkill(LEVELS.storm, 3)];
  assert.deepEqual([...rounds].sort((first, second) => first - second), rounds);
  assert.equal(getLeastSkill(LEVELS.storm, 0), rounds[3], 'also if it is the only game');
  for (let seed = 1; seed < 50; seed++) {
    const { skill } = createBot(createRandom(seed), rounds[3]);
    assert.ok(skill >= rounds[3]! && skill <= 1);
  }
});

test('lanterns: the final takes a while in every group size, and bots hop on all the time', () => {
  for (const [groupSize, least] of [[4, 40], [10, 30], [18, 24]] as const) {
    const plays = [1, 2, 3].map((seed) => letBotsPlay(LEVELS.lanterns, groupSize, seed));
    for (const { falls, standing } of plays) {
      assert.ok(standing < 0.3, `${Math.round(standing * 100)} % of the time somebody stands still`);
      assert.ok(falls.at(-2)! > least, `${groupSize} pilots: over after ${falls.at(-2)} seconds`);
    }
  }
});

test('storm: the final takes a while, and bots do not wait for the lightning', () => {
  const plays = [1, 2, 3].map((seed) => letBotsPlay(LEVELS.storm, 14, seed));
  for (const { falls, standing } of plays) {
    assert.ok(standing < 0.3);
    assert.ok(falls.at(-2)! > 24, `over after ${falls.at(-2)} seconds`);
  }
});
