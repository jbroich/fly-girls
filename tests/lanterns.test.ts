import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, STEP, createBody, stepBody } from '../src/shared/body.ts';
import {
  BESIDE, BURN_SECONDS, FLOOR_COUNT, FLOOR_DISTANCE, LANTERNS, LANTERNS_LEVEL, findFloorBelow, findLantern, getBurnAge, isLanternSafe, isLanternUsed,
} from '../src/shared/levels/lanterns.ts';
import { MOST_TOUCHABLES } from '../src/shared/protocol.ts';
import type { Motion } from '../src/shared/protocol.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from './support.ts';

const IDLE = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };

test('every lantern is found at its place, has its neighbors, and fits into a message', () => {
  assert.ok(LANTERNS.length <= MOST_TOUCHABLES);
  LANTERNS.forEach(({ x, y, z, floor }, index) => {
    assert.equal(findLantern(floor, x + 0.5, z - 0.5), index);
    assert.equal(findFloorBelow(y), floor);
    assert.ok(BESIDE[index]!.length >= 3);
    for (const other of BESIDE[index]!) assert.ok(BESIDE[other]!.includes(index) && Math.abs(Math.hypot(LANTERNS[other]!.x - x, LANTERNS[other]!.z - z) - 2.44) < 0.02);
  });
});

test('a lantern burns as soon as somebody stands on it, and drops her to the floor below', () => {
  const state = LANTERNS_LEVEL.createState(1, 16);
  const body = createBody(LANTERNS_LEVEL, state, 0);
  const first = findLantern(0, body.position.x, body.position.z);
  for (let time = -2; time < -STEP; time += STEP) stepBody(LANTERNS_LEVEL, body, IDLE, time, state, []);
  assert.ok(getBurnAge(first, -STEP, state) < 0, 'nothing burns before the start');
  const landings: { at: number; floor: number }[] = [];
  for (let time = 0; time < 12 && !body.isOut; time += STEP) {
    const floorBefore = landings.at(-1)?.floor ?? 0;
    stepBody(LANTERNS_LEVEL, body, IDLE, time, state, []);
    const floor = findFloorBelow(body.position.y);
    if (body.isGrounded && floor !== floorBefore) landings.push({ at: time, floor });
  }
  assert.ok(getBurnAge(first, 0.1, state) >= 0);
  assert.deepEqual(landings.map(({ floor }) => floor), [1, 2, 3]);
  assert.ok(landings[0]!.at > BURN_SECONDS && landings[0]!.at < BURN_SECONDS + 1.6, `lands after ${landings[0]!.at}`);
  assert.ok(body.isOut, 'below the last floor there is nothing');
});

test('a jump leads to the next lantern but one', () => {
  const state = LANTERNS_LEVEL.createState(1, 16);
  const body = createBody(LANTERNS_LEVEL, state, 0);
  body.position = { x: 0, y: 0, z: 0 };
  body.facing = 0;
  for (let time = 1; time < 2.6; time += STEP) stepBody(LANTERNS_LEVEL, body, { ...IDLE, moveZ: -1, jump: time > 1.4 }, time, state, []);
  assert.ok(body.position.y > -0.5 && body.position.z < -5, `${body.position.y}, ${body.position.z}`);
});

test('lanterns go out by themselves, so that every final comes to an end, the lowest floor last', () => {
  for (const groupSize of [2, 7, 16, 40, 100]) {
    const state = LANTERNS_LEVEL.createState(3, groupSize);
    const used = LANTERNS.map((_, index) => index).filter((index) => isLanternUsed(index, groupSize));
    assert.ok(used.filter((index) => LANTERNS[index]!.floor === 0).length >= groupSize);
    const countSafe = (floor: number, time: number): number => used.filter((index) => LANTERNS[index]!.floor === floor && isLanternSafe(index, time, state)).length;
    assert.equal(countSafe(0, 25), used.length / FLOOR_COUNT);
    const ends = Array.from({ length: FLOOR_COUNT }, (_, floor) => {
      let time = 25;
      while (countSafe(floor, time) > 0) time += 0.5;
      return time;
    });
    for (const [floor, end] of ends.slice(1).entries()) assert.ok(end > ends[floor]!, ends.join());
    assert.ok(ends.at(-1)! < LANTERNS_LEVEL.seconds, ends.join());
  }
  assert.ok(FLOOR_DISTANCE > 4);
});

test('the last one has won, even if she falls right after the one before', () => {
  const stage = createStage({ plan: 'lanterns', crowd: 2 }, { seed: 1 });
  const [mia, lena] = [stage.addPerson('Mia', true), stage.addPerson('Lena')];
  stage.send(mia, { type: 'start' });
  stage.wait(TIMES.countdownSeconds + 1);
  const fallen: Motion = [0, -21, 0, 0, 0, 0, 0, ACTIONS.indexOf('ride'), 0];
  stage.send(lena, { type: 'motion', motion: fallen });
  stage.wait(0.5);
  stage.send(mia, { type: 'motion', motion: fallen });
  stage.wait(3);
  const { phase, pilots } = stage.room.createView();
  assert.equal(phase, 'results');
  const [first, second] = [mia, lena].map((id) => pilots.find((pilot) => pilot.id === id)!);
  assert.deepEqual([first!.rank, first!.outAfter], [1, null]);
  assert.equal(second!.rank, 2);
  assert.ok(second!.outAfter !== null);
});
