import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STEP, createBody, stepBody } from '../src/shared/body.ts';
import type { Body, Controls } from '../src/shared/body.ts';
import {
  CABINET_STEPS, CHECKPOINTS, CLIMB_LEVEL, CLIMB_SECONDS, DRAWER_COLUMNS, FANS, FAN_LEDGES, FINISH_DISTANCE, GLOVES, LIFT_COLUMNS, MARBLE_COUNT, MARBLE_RADIUS, RECORDS, SUMMIT,
  getClimbHeight, getCloudHeight, getDrawerRest, getFanRest, getFanStrength, getFanX, getGloveShare, getLiftRest, getMarble, getRecordAngle,
} from '../src/shared/levels/climb.ts';
import { createStage } from './support.ts';

const IDLE: Controls = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };

function fly(body: Body, controls: Partial<Controls>, seconds: number, from: number): number {
  const state = CLIMB_LEVEL.createState(1, 40);
  let time = from;
  for (; time < from + seconds; time += STEP) stepBody(CLIMB_LEVEL, body, { ...IDLE, ...controls }, time, state, []);
  return time;
}

/** Longest time without anything that is true for at least one of `count`. */
function measureLongestWait(count: number, isPossible: (index: number, time: number) => boolean): number {
  let [wait, longest] = [0, 0];
  for (let time = 0; time < CLIMB_SECONDS; time += 0.05) {
    const hasWay = Array.from({ length: count }, (_, index) => index).some((index) => isPossible(index, time));
    wait = hasWay ? 0 : wait + 0.05;
    longest = Math.max(longest, wait);
  }
  return longest;
}

test('there is always a way up before long: a drawer, a lift and a fan', () => {
  for (let step = 0; step < CABINET_STEPS; step++) assert.ok(measureLongestWait(DRAWER_COLUMNS, (column, time) => getDrawerRest(step, column, time) > 0.6) < 1.2, `drawers of step ${step}`);
  assert.ok(measureLongestWait(LIFT_COLUMNS, (column, time) => getLiftRest(column, time) > 0.4) < 1.6, 'lifts');
  for (const row of [FANS.slice(0, 3), FANS.slice(3)]) assert.ok(measureLongestWait(row.length, (fan, time) => getFanRest(row[fan]!, time) > 1) < 2, 'fans');
});

test('there is always a moment to get up every stair, also between two gloves', () => {
  for (let step = 0; step < 5; step++) {
    const gloves = GLOVES.filter((glove) => glove.step === step);
    assert.equal(gloves.length, step < 2 ? 1 : 2);
    assert.ok(measureLongestWait(1, (_, time) => [0, 0.2, 0.4, 0.6].every((ahead) => gloves.every((glove) => getGloveShare(glove, time + ahead) < 0.1))) < 2.6, `stair ${step}`);
  }
});

test('marbles hop from step to step without a jump, and never sink into a step', () => {
  for (let marble = 0; marble < MARBLE_COUNT; marble++) {
    for (let time = 0; time < 30; time += STEP) {
      const [before, after] = [getMarble(marble, time), getMarble(marble, time + STEP)];
      if (!before || !after || before.x !== after.x || before.distance < after.distance) continue;
      // In the slot at the bottom it may fall as fast as it wants.
      if (before.distance < 6.7) continue;
      assert.ok(Math.abs(after.y - before.y) < 0.4 && before.distance - after.distance < 0.1, `marble ${marble} at ${time}`);
      assert.ok(before.y - MARBLE_RADIUS > getClimbHeight(before.distance) - 0.05, `marble ${marble} at ${time}: ${before.y}`);
    }
  }
});

test('records turn on without a jump, although somebody scratches', () => {
  for (const record of RECORDS) {
    const steps = Array.from({ length: 1800 }, (_, step) => (getRecordAngle(record, (step + 1) * STEP) - getRecordAngle(record, step * STEP)) / STEP);
    assert.ok(Math.max(...steps.map(Math.abs)) < 3, 'nobody is thrown off by the turn itself');
    assert.ok(steps.some((speed) => speed > 0.3) && steps.some((speed) => speed < -0.3), 'it turns both ways');
  }
});

test('a fan carries a pilot above the next ledge, and nobody hangs in the air while it takes a break', () => {
  const state = CLIMB_LEVEL.createState(1, 40);
  FANS.forEach((fan, index) => {
    const ledge = FAN_LEDGES[index < 3 ? 0 : 1]!;
    const place = (time: number): Body => Object.assign(createBody(CLIMB_LEVEL, state, 0), { position: { x: getFanX(fan, time), y: ledge.top - 3, z: -fan.distance }, checkpointIndex: 3 });
    let blows = 20;
    while (getFanStrength(fan, blows) > 0 || getFanStrength(fan, blows + 0.3) === 0) blows += 0.05;
    const rising = place(blows + 0.35);
    let highest = -Infinity;
    for (let time = blows + 0.35; time < blows + 2.2; time += STEP) {
      // Whoever flies has to follow a fan that drives away.
      stepBody(CLIMB_LEVEL, rising, { ...IDLE, moveX: Math.max(-1, Math.min(1, (getFanX(fan, time + 0.2) - rising.position.x) * 2)) }, time, state, []);
      highest = Math.max(highest, rising.position.y);
    }
    assert.ok(highest > ledge.top + 0.3, `fan ${index} only reaches ${highest - ledge.top}`);
    let rests = blows;
    while (getFanStrength(fan, rests) === 0) rests += 0.05;
    while (getFanStrength(fan, rests) > 0) rests += 0.05;
    const falling = place(rests);
    for (let time = rests; time < rests + 0.4; time += STEP) stepBody(CLIMB_LEVEL, falling, IDLE, time, state, []);
    assert.ok(falling.position.y < ledge.top - 3.5, `fan ${index} still carries`);
  });
});

test('the cloud rises all the time and reaches the top together with the end of the clock', () => {
  for (let time = 0; time < CLIMB_SECONDS; time += 0.5) assert.ok(getCloudHeight(time + 0.5) >= getCloudHeight(time));
  assert.ok(getCloudHeight(0) < -5);
  assert.ok(getCloudHeight(CLIMB_SECONDS - 5) < SUMMIT - 1);
  assert.ok(getCloudHeight(CLIMB_SECONDS) > SUMMIT - 1.5);
  CHECKPOINTS.forEach(({ distance, height }, index) => {
    assert.ok(Math.abs(getClimbHeight(distance) - height) < 0.6, `checkpoint ${index}`);
    if (index > 0) assert.ok(height > CHECKPOINTS[index - 1]!.height);
  });
  assert.equal(getClimbHeight(FINISH_DISTANCE), SUMMIT);
});

test('whoever falls comes back at the checkpoint, until the cloud has swallowed it', () => {
  const state = CLIMB_LEVEL.createState(1, 40);
  CHECKPOINTS.forEach(({ distance, height }, checkpointIndex) => {
    const drop = (): Body => Object.assign(createBody(CLIMB_LEVEL, state, 7), { position: { x: 14, y: height, z: -distance }, checkpointIndex });
    const early = drop();
    fly(early, {}, 6, 0);
    assert.ok(!early.isOut && early.isGrounded && early.position.y > height - 0.1, `checkpoint ${checkpointIndex}`);
    if (checkpointIndex === CHECKPOINTS.length - 1) return;
    let covered = 0;
    while (getCloudHeight(covered) < height) covered += 0.1;
    const late = drop();
    fly(late, {}, 3, covered);
    assert.ok(late.isOut, `checkpoint ${checkpointIndex}`);
  });
});

test('about half of a big group get to the top in time, the first ones after a while', () => {
  const stage = createStage({ plan: 'climb', crowd: 60 }, { seed: 4 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  for (let second = 0; second < 100 && stage.room.getPhase() !== 'results'; second++) stage.wait(1);
  const { pilots } = stage.room.createView();
  const arrivals = pilots.flatMap(({ finishedAfter }) => finishedAfter ?? []);
  assert.ok(arrivals.length > 60 * 0.35 && arrivals.length < 60 * 0.75, `${arrivals.length} of 60`);
  assert.ok(Math.min(...arrivals) > 22, `the first after ${Math.min(...arrivals)} seconds`);
});
