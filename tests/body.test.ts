import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RUN_SPEED, STEP, createBody, stepBody } from '../src/shared/body.ts';
import type { Body, Controls } from '../src/shared/body.ts';
import { CUSHIONS, WIND_ZONES, createCourseState, getGust } from '../src/shared/course.ts';

const IDLE: Controls = { moveX: 0, moveZ: 0, jump: false, dive: false };

function placeBody(x: number, y: number, distance: number): Body {
  const body = createBody(0);
  body.position = { x, y, z: -distance };
  body.isGrounded = false;
  return body;
}

function simulate(body: Body, controls: Partial<Controls>, seconds: number, from = 0, state = createCourseState()): string[] {
  const events: string[] = [];
  for (let step = 0; step < seconds / STEP; step++) {
    stepBody(body, { ...IDLE, ...controls }, from + step * STEP, state, []);
    events.push(...body.events);
  }
  return events;
}

test('a pilot stands still on the runway', () => {
  const body = placeBody(0, 0.5, 0);
  simulate(body, {}, 2, -5);
  assert.ok(body.isGrounded);
  assert.ok(Math.abs(body.position.y) < 0.05);
  assert.ok(Math.abs(body.position.x) < 0.01);
});

test('the barrier holds everybody back until the start signal', () => {
  const body = placeBody(0, 0, 4);
  simulate(body, { moveZ: -1 }, 2, -4);
  assert.ok(-body.position.z < 7);
  simulate(body, { moveZ: -1 }, 1, 0);
  assert.ok(-body.position.z > 10);
});

test('gliding carries further than a plain jump', () => {
  const jumpAndMeasure = (holdSeconds: number): number => {
    const body = placeBody(6.4, 0, 48);
    simulate(body, {}, 0.2);
    const start = -body.position.z;
    const state = createCourseState();
    for (let step = 0; step < 240; step++) {
      stepBody(body, { ...IDLE, moveZ: -1, jump: step * STEP < holdSeconds }, 0, state, []);
      if (step > 5 && body.position.y < 0) break;
    }
    return -body.position.z - start;
  };
  assert.ok(jumpAndMeasure(3) > jumpAndMeasure(0.1) + 2);
});

test('a propeller throws whoever stands in its way', () => {
  // Starts half a second after the blade has passed, otherwise she would stand inside it.
  const body = placeBody(-2.1 + 3, 0, 21.5);
  assert.ok(simulate(body, {}, 4, 0.5).includes('hit'));
});

test('a belt carries sideways until the pilot drops off and comes back at the checkpoint', () => {
  const body = placeBody(3, 0.2, 60);
  body.checkpointIndex = 1;
  const events = simulate(body, {}, 6);
  assert.ok(events.includes('fall'));
  assert.ok(Math.abs(-body.position.z - 51) < 4);
});

test('a cushion gives way after a while and comes back', () => {
  const cushion = CUSHIONS[1]!;
  const state = createCourseState();
  const body = placeBody(cushion.x, cushion.height + 0.3, cushion.distance);
  simulate(body, {}, 0.5, 0, state);
  assert.ok(body.isGrounded);
  assert.ok(simulate(body, {}, 2.5, 0.5, state).includes('fall'));
  const second = placeBody(cushion.x, cushion.height + 0.3, cushion.distance);
  simulate(second, {}, 0.5, 6, state);
  assert.ok(second.isGrounded);
});

test('leaning against the wind keeps a pilot on the beam', () => {
  const zone = WIND_ZONES[0]!;
  let gustAt = 0;
  while (getGust(zone, gustAt) < 0.1) gustAt += 0.05;
  const careless = placeBody(0, 0.1, 167);
  careless.checkpointIndex = 3;
  assert.ok(simulate(careless, {}, 2.5, gustAt).includes('fall'));
  const careful = placeBody(0, 0.1, 167);
  const state = createCourseState();
  for (let step = 0; step < 150; step++) {
    stepBody(careful, { ...IDLE, moveX: Math.max(-1, Math.min(1, -careful.position.x * 3 - 0.3 * getGust(zone, gustAt + step * STEP))) }, gustAt + step * STEP, state, []);
  }
  assert.ok(careful.isGrounded);
});

test('jumping onto a helmet throws a pilot up', () => {
  const body = placeBody(0, 2.2, 0);
  const state = createCourseState();
  let highest = 0;
  for (let step = 0; step < 90; step++) {
    stepBody(body, { ...IDLE, jump: true }, -5, state, [{ position: { x: 0.1, y: 0, z: 0 } }]);
    highest = Math.max(highest, body.position.y);
  }
  assert.ok(highest > 3.5);
});

test('nobody gets faster than running by steering diagonally', () => {
  const body = placeBody(0, 0, 0);
  simulate(body, { moveX: 1, moveZ: -1 }, 0.5, -9);
  assert.ok(Math.hypot(body.velocity.x, body.velocity.z) < RUN_SPEED + 0.01);
});
