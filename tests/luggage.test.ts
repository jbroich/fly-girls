import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STEP, createBody, stepBody } from '../src/shared/body.ts';
import type { Body } from '../src/shared/body.ts';
import { FIELD_HALF, GEARS, LUGGAGE_LEVEL, WALL_SLOTS, WALL_SPACING, getColumnX, getDrift, getPiece, getWall, getWallSpeed } from '../src/shared/levels/luggage.ts';

const IDLE = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };
const state = LUGGAGE_LEVEL.createState(3, 30);

/** Puts somebody on the belt and lets time pass until `isDone`. */
function stand(x: number, z: number, from: number, isDone: (body: Body, time: number) => boolean): Body {
  const body = createBody(LUGGAGE_LEVEL, state, 0);
  body.position = { x, y: 0, z };
  for (let time = from; time < from + 20 && !isDone(body, time); time += STEP) stepBody(LUGGAGE_LEVEL, body, IDLE, time, state, []);
  return body;
}

test('the belt shifts up several times, calls it out, and never lets a wall jump', () => {
  for (const [index, { at, speed }] of GEARS.entries()) {
    if (index === 0) continue;
    assert.ok(speed > GEARS[index - 1]!.speed && at > GEARS[index - 1]!.at && at < LUGGAGE_LEVEL.seconds);
    assert.ok(getDrift(at + 1) > getDrift(at - 1));
  }
  assert.deepEqual(LUGGAGE_LEVEL.calls!.map(({ at }) => at), GEARS.slice(1).map(({ at }) => at));
  for (let time = 0; time < LUGGAGE_LEVEL.seconds; time += STEP) {
    for (let slot = 0; slot < WALL_SLOTS; slot++) {
      const [before, after] = [getWall(slot, time), getWall(slot, time + STEP)];
      if (!before || !after || before.number !== after.number) continue;
      const moved = after.z - before.z;
      assert.ok(moved > 0 && moved < getWallSpeed(time + STEP) * STEP + 0.001);
    }
  }
  assert.equal(getDrift(-2), 0, 'nobody drifts before the start');
});

test('the floor carries whoever stands still to the edge', () => {
  const until = (6 - 0) / getDrift(0);
  assert.ok(until > 2 && until < 8);
  const column = Array.from({ length: 7 }, (_, index) => index).find((index) => getPiece(0, index, state) === 'gap')!;
  const body = stand(getColumnX(column), 4, 0, (_, time) => time > 2);
  assert.ok(Math.abs(body.position.z - 4 - 2 * getDrift(0)) < 0.4, `now at ${body.position.z}`);
  assert.ok(stand(getColumnX(column), FIELD_HALF.z - 3, 0, ({ isOut }) => isOut).isOut);
});

test('a crate knocks pilots over and then passes, but not if she only brushes its corner', () => {
  const high = Array.from({ length: 7 }, (_, index) => index).find((index) => getPiece(0, index, state) === 'high')!;
  let hits = 0;
  const hit = stand(getColumnX(high), 0, 0, (body) => (hits += body.events.includes('hit') ? 1 : 0) > 0 && body.action === 'move');
  assert.equal(hits, 1);
  assert.ok(!hit.isOut && getWall(0, 0.1)!.z < hit.position.z && WALL_SPACING > 8);
  const gap = Array.from({ length: 7 }, (_, index) => index).find((index) => getPiece(0, index, state) === 'gap')!;
  for (const side of [-1, 1]) {
    const brushed = stand(getColumnX(gap) + side * 0.6, 0, 0, (body, time) => body.events.includes('hit') || time > 6);
    assert.ok(!brushed.events.includes('hit'), 'knocked over beside a crate');
  }
});
