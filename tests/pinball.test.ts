import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STEP, createBody, stepBody } from '../src/shared/body.ts';
import type { Controls } from '../src/shared/body.ts';
import { BALLS, BUMPERS, EJECTOR_RADIUS, EJECTOR_WARNING, MOST_EJECTORS, PINBALL_LEVEL, PINBALL_SECONDS, TABLE_HALF, TILTS, findTableHeight, getBall, getBumperHits, getEjectors, getPull, getTiltAngle, toTable } from '../src/shared/levels/pinball.ts';

const STILL: Controls = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };

test('the balls roll the same way for everybody with the same seed, and differently in the next round', () => {
  const way = (seed: number): (number | undefined)[] => {
    const state = PINBALL_LEVEL.createState(seed, 30);
    return Array.from({ length: 60 }, (_, second) => getBall(second % BALLS.length, second * 0.9, state)?.x);
  };
  const first = way(5);
  assert.notDeepEqual(way(6), first);
  assert.deepEqual(way(5), first);
});

test('ejectors can be seen in time, lie beside the bumpers, and throw up whoever is on them', () => {
  const state = PINBALL_LEVEL.createState(4, 30);
  const times = new Set<number>();
  for (let time = 0; time < PINBALL_SECONDS; time += 0.25) {
    const ejectors = getEjectors(time, state);
    assert.ok(ejectors.length <= MOST_EJECTORS);
    if (ejectors[0]) times.add(ejectors[0].at);
  }
  const sorted = [...times].sort((first, second) => first - second);
  assert.ok(sorted.length > 10);
  sorted.forEach((at, index) => {
    if (index > 0) assert.ok(at - sorted[index - 1]! > EJECTOR_WARNING + 0.6);
    for (const { x, z } of getEjectors(at - 0.5, state)) {
      assert.ok(BUMPERS.every((bumper) => Math.hypot(bumper.x - x, bumper.z - z) > bumper.radius + EJECTOR_RADIUS));
      const hit = (away: number): boolean => PINBALL_LEVEL.getBlast!(toTable(x + away, 0.02, z, at), at + STEP / 2, STEP, state) !== null;
      assert.ok(hit(0.5) && !hit(EJECTOR_RADIUS + 0.1));
    }
  });
});

test('balls stay between the walls and outside of the bumpers, and never jump', () => {
  for (const seed of [1, 2, 3]) {
    const state = PINBALL_LEVEL.createState(seed, 30);
    BALLS.forEach(({ radius, from }, ball) => {
      let last: { x: number; z: number } | null = null;
      let seconds = 0;
      for (let time = 0; time < PINBALL_SECONDS; time += STEP) {
        const place = getBall(ball, time, state);
        if (place) {
          seconds += STEP;
          assert.ok(time >= from - STEP);
          assert.ok(Math.abs(place.x) <= TABLE_HALF.x && place.z > -TABLE_HALF.z);
          for (const bumper of BUMPERS) assert.ok(Math.hypot(place.x - bumper.x, place.z - bumper.z) > bumper.radius + radius - 0.35);
          if (last) assert.ok(Math.hypot(place.x - last.x, place.z - last.z) < 0.6, `ball ${ball} at ${time}`);
        }
        last = place;
      }
      assert.ok(seconds > (PINBALL_SECONDS - from) * 0.5, `ball ${ball} is in play most of the time, ${seconds}`);
    });
    assert.ok(getBumperHits(state).length > 25, 'it has to ring');
  }
});

test('the table leans more and more, but everybody can still run up', () => {
  const angles = TILTS.map(({ at }) => getTiltAngle(at + 2));
  assert.deepEqual([...angles].sort((first, second) => first - second), angles);
  assert.ok(getPull(PINBALL_SECONDS) < 5);
  assert.deepEqual(PINBALL_LEVEL.calls!.map(({ at }) => at), TILTS.slice(1).map(({ at }) => at));
  const state = PINBALL_LEVEL.createState(1, 30);
  const empty = { ...PINBALL_LEVEL, findSolidsNear: () => PINBALL_LEVEL.solids.filter(({ look }) => look === 'table') };
  const body = createBody(PINBALL_LEVEL, state, 0);
  body.position = { x: 9, y: findTableHeight(10, 50), z: 10 };
  for (let time = 50; time < 54; time += STEP) stepBody(empty, body, { ...STILL, moveZ: -1 }, time, state, []);
  assert.ok(body.position.z < 6, `got up to ${body.position.z}`);
});
