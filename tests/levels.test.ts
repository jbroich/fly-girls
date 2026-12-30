import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STEP, createBody, stepBody } from '../src/shared/body.ts';
import { hasFloor } from '../src/shared/level.ts';
import type { Level } from '../src/shared/level.ts';
import { LEVELS, planFlightDay } from '../src/shared/levels/index.ts';
import { COLUMN_COUNT, getPiece } from '../src/shared/levels/luggage.ts';
import { FINISH_START } from '../src/shared/levels/morning.ts';
import { RING_RADII, getOuterRing, getRingAge, getSafeRadius } from '../src/shared/levels/rotor.ts';
import { CALLS, TILE_COUNT, areSignsVisible, getCall, getField, getTilePlace, isTileUsed } from '../src/shared/levels/signal.ts';
import { getQuota } from '../src/shared/ranking.ts';

const IDLE = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };
const GROUP_SIZES = [1, 2, 3, 8, 9, 16, 17, 20, 36, 37, 60, 100];
const levels: readonly Level[] = Object.values(LEVELS);
const arenas = levels.filter((level) => level.course === null);

for (const level of levels) {
  test(`${level.id}: everybody stands safely until the start signal with some space around her, in every group size`, () => {
    for (const groupSize of GROUP_SIZES) {
      const state = level.createState(5, groupSize);
      const places = Array.from({ length: groupSize }, (_, place) => level.getSpawn(0, place, state));
      places.forEach((place, index) => {
        const body = createBody(level, state, index);
        for (let time = -2; time < -STEP; time += STEP) stepBody(level, body, IDLE, time, state, []);
        assert.ok(body.isGrounded && Math.hypot(body.position.x - place.x, body.position.y - place.y, body.position.z - place.z) < 0.4, `place ${index} of ${groupSize}`);
        for (const other of places.slice(0, index)) assert.ok(Math.hypot(other.x - place.x, other.z - place.z) > 0.8, `place ${index} of ${groupSize} is taken`);
      });
    }
  });
}

test('a fall is the end in every arena', () => {
  for (const level of arenas) {
    const state = level.createState(5, 36);
    const body = createBody(level, state, 3);
    body.position = { x: 60, y: 0, z: 0 };
    for (let time = 0; time < 5; time += STEP) stepBody(level, body, IDLE, time, state, []);
    assert.ok(body.isOut, level.id);
  }
});

test('nobody can just stand still until the end', () => {
  for (const level of arenas) {
    const state = level.createState(5, 20);
    const standing = Array.from({ length: 20 }, (_, place) => createBody(level, state, place));
    for (let time = 0; time < 75; time += STEP) for (const body of standing) stepBody(level, body, IDLE, time, state, []);
    const remaining = standing.filter((body) => !body.isOut).length;
    assert.ok(remaining <= 2, `${level.id}: ${remaining} of 20 are still there`);
  }
});

test('the rings of the airscrew drop one after the other from the outside', () => {
  const state = LEVELS.rotor.createState(1, 60);
  let last = RING_RADII[getOuterRing(60)]!;
  for (let time = 0; time < LEVELS.rotor.seconds; time += 0.5) {
    const radius = getSafeRadius(time, state);
    assert.ok(radius <= last);
    last = radius;
  }
  assert.equal(last, RING_RADII[0], 'the middle always stays');
  assert.ok(getRingAge(0, LEVELS.rotor.seconds, state) < 0);
});

test('for every call there is a tile with the right sign, within reach of everybody', () => {
  for (let seed = 1; seed < 60; seed++) {
    for (const groupSize of [4, 36]) {
      const state = LEVELS.signal.createState(seed, groupSize);
      for (const call of CALLS) {
        const { signs, called } = getField(call, state);
        const tiles = Array.from({ length: TILE_COUNT }, (_, tile) => tile).filter((tile) => isTileUsed(tile, groupSize));
        const right = tiles.filter((tile) => signs[tile] === called);
        assert.ok(right.length > 0 && right.length < tiles.length, `seed ${seed}, call ${call.index}`);
        assert.ok(call.fallsAt - call.calledAt >= 1.7);
        // The signs could be seen for a while before they are covered.
        assert.ok(areSignsVisible((call.startsAt + call.calledAt) / 2));
        assert.equal(getCall(call.calledAt), call);
      }
    }
  }
  assert.ok(Math.hypot(getTilePlace(0).x, getTilePlace(0).z) < 15);
});

test('every wall of luggage has a way through, and never less than before', () => {
  for (let seed = 1; seed < 60; seed++) {
    const state = LEVELS.luggage.createState(seed, 36);
    for (let wall = 0; wall < 40; wall++) {
      const pieces = Array.from({ length: COLUMN_COUNT }, (_, column) => getPiece(wall, column, state));
      assert.ok(pieces.includes('gap'), `seed ${seed}, wall ${wall}`);
      assert.ok(pieces.filter((piece) => piece !== 'high').length >= 2);
    }
  }
});

test('those who have arrived stand behind the finish, each in her own place', () => {
  const course = LEVELS.morning.course!;
  const places = Array.from({ length: 60 }, (_, order) => course.getRestPlace(order));
  places.forEach((place, order) => {
    assert.ok(-place.z > course.finishDistance + 2);
    assert.ok(hasFloor(LEVELS.morning, place, 5, LEVELS.morning.createState(1, 100)), `place ${order}`);
    assert.ok(places.slice(0, order).every((other) => Math.hypot(other.x - place.x, other.z - place.z) > 1));
  });
  assert.ok(course.finishDistance > FINISH_START);
});

test('a flight day starts with the race and ends on the raft, and in between the games change', () => {
  const plans = [0, 0.3, 0.6, 0.99].map((chance) => planFlightDay(() => chance));
  for (const plan of plans) {
    assert.equal(plan.length, 4);
    assert.equal(plan[0], 'morning');
    assert.equal(plan.at(-1), 'storm');
    assert.equal(new Set(plan).size, 4);
  }
  assert.ok(new Set(plans.map((plan) => plan.join())).size > 1);
});

test('after every round a part has to leave, and only one wins', () => {
  const plan = planFlightDay(() => 0);
  let remaining = 100;
  const sizes = plan.map((id, round) => (remaining = getQuota(LEVELS[id], round, plan.length, remaining)));
  assert.deepEqual(sizes, [60, 36, 20, 1]);
  for (const groupSize of [2, 3, 5]) {
    let left = groupSize;
    plan.slice(0, -1).forEach((id, round) => {
      left = getQuota(LEVELS[id], round, plan.length, left);
      assert.ok(left >= 2, `${groupSize} pilots, round ${round}: nobody would be left for the final`);
    });
  }
});
