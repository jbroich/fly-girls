import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RUN_SPEED, STEP, createBody, stepBody } from '../src/shared/body.ts';
import type { Body, Controls, Neighbor } from '../src/shared/body.ts';
import { findFloor } from '../src/shared/level.ts';
import type { Level, LevelState } from '../src/shared/level.ts';
import {
  CUSHIONS, CUSHION_CARRY, MORNING_LEVEL, SPRINGS, START_LINE, WIND_ZONES, getBridgeProgress, getGust, getObstacleTime, getRampHeight, isBridgeSafe,
} from '../src/shared/levels/morning.ts';

const IDLE: Controls = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };

const createState = (): LevelState => MORNING_LEVEL.createState(1, 2);

function placeBody(x: number, y: number, distance: number, level: Level = MORNING_LEVEL): Body {
  const body = createBody(level, level.createState(1, 2), 0);
  body.position = { x, y, z: -distance };
  body.isGrounded = false;
  return body;
}

function simulate(body: Body, controls: Partial<Controls>, seconds: number, from = 0, state = createState()): string[] {
  const events: string[] = [];
  for (let step = 0; step < seconds / STEP; step++) {
    stepBody(MORNING_LEVEL, body, { ...IDLE, ...controls }, from + step * STEP, state, []);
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
  const body = placeBody(0, 0, 1.5);
  simulate(body, { moveZ: -1 }, 2, -4);
  assert.ok(-body.position.z < START_LINE);
  simulate(body, { moveZ: -1 }, 1.2, 0);
  assert.ok(-body.position.z > START_LINE + 3);
});

test('gliding carries further than a plain jump', () => {
  const jumpAndMeasure = (holdSeconds: number): number => {
    const body = placeBody(1.5, 0, 30);
    simulate(body, {}, 0.2);
    const start = -body.position.z;
    const state = createState();
    for (let step = 0; step < 240; step++) {
      stepBody(MORNING_LEVEL, body, { ...IDLE, moveZ: -1, jump: step * STEP < holdSeconds }, 0, state, []);
      if (step > 5 && body.position.y < 0) break;
    }
    return -body.position.z - start;
  };
  assert.ok(jumpAndMeasure(3) > jumpAndMeasure(0.1) + 1.5);
});

test('a propeller throws whoever stands in its way', () => {
  // Starts half a second after the blade has passed, otherwise she would stand inside it.
  const body = placeBody(-1.5 + 2.6, 0, 12.6);
  assert.ok(simulate(body, {}, 5, 0.7).includes('hit'));
});

test('a belt carries sideways until the pilot drops off and comes back at the checkpoint', () => {
  const body = placeBody(2, 0.2, 37.8);
  body.checkpointIndex = 1;
  const events = simulate(body, {}, 7);
  assert.ok(events.includes('fall'));
  assert.ok(Math.abs(-body.position.z - 31) < 3);
});

test('a cushion gives way after a while and comes back', () => {
  const cushion = CUSHIONS[1]!;
  const state = createState();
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
  const careless = placeBody(0, 0.1, 100);
  careless.checkpointIndex = 3;
  assert.ok(simulate(careless, {}, 3.2, gustAt).includes('fall'));
  const careful = placeBody(0, 0.1, 100);
  const state = createState();
  for (let step = 0; step < 150; step++) {
    stepBody(MORNING_LEVEL, careful, { ...IDLE, moveX: Math.max(-1, Math.min(1, -careful.position.x * 3 - 0.5 * getGust(zone, gustAt + step * STEP))) }, gustAt + step * STEP, state, []);
  }
  assert.ok(careful.isGrounded);
});

test('jumping onto a helmet throws a pilot up', () => {
  const body = placeBody(0, 2.2, 0);
  const state = createState();
  let highest = 0;
  for (let step = 0; step < 90; step++) {
    stepBody(MORNING_LEVEL, body, { ...IDLE, jump: true }, -5, state, [{ id: 2, position: { x: 0.1, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, facing: 0, action: 'move' }]);
    highest = Math.max(highest, body.position.y);
  }
  assert.ok(highest > 2.8);
});

test('nobody gets faster than running by steering diagonally', () => {
  const body = placeBody(0, 0, 0);
  simulate(body, { moveX: 1, moveZ: -1 }, 0.5, -9);
  assert.ok(Math.hypot(body.velocity.x, body.velocity.z) < RUN_SPEED + 0.01);
});

/** Somebody right behind the pilot, looking to the finish. */
function createShover(body: Body, behind: number, facing = 0): Neighbor {
  return { id: 2, position: { x: body.position.x, y: body.position.y, z: body.position.z + behind }, velocity: { x: 0, y: 0, z: 0 }, facing, action: 'shove' };
}

test('a shove sends whoever stands in front of the arms forward, and she cannot steer for a moment', () => {
  const body = placeBody(0, 0, 0);
  simulate(body, {}, 0.3, -5);
  const start = -body.position.z;
  const state = createState();
  stepBody(MORNING_LEVEL, body, IDLE, -5, state, [createShover(body, 1.2)]);
  assert.ok(body.events.includes('shoved'));
  assert.equal(body.action, 'stagger');
  simulate(body, { moveZ: 1 }, 0.5, -5, state);
  assert.ok(-body.position.z - start > 1.5);
  simulate(body, {}, 1, -5, state);
  assert.equal(body.action, 'move');
});

test('a shove misses pilots behind the arms, too far away or just shoved', () => {
  const state = createState();
  const isShoved = (behind: number, facing: number): boolean => {
    const body = placeBody(0, 0, 0);
    simulate(body, {}, 0.3, -5);
    stepBody(MORNING_LEVEL, body, IDLE, -5, state, [createShover(body, behind, facing)]);
    return body.events.includes('shoved');
  };
  assert.ok(isShoved(1.2, 0));
  assert.ok(!isShoved(1.2, Math.PI));
  assert.ok(!isShoved(2.2, 0));

  const body = placeBody(0, 0, 0);
  simulate(body, {}, 0.3, -5);
  let shoves = 0;
  for (let step = 0; step < 60; step++) {
    stepBody(MORNING_LEVEL, body, IDLE, -5, state, [createShover(body, 1.2)]);
    if (body.events.includes('shoved')) shoves++;
  }
  assert.equal(shoves, 1);
});

test('holding the button shoves once, and the arms need a pause', () => {
  const body = placeBody(0, 0, 0);
  assert.equal(simulate(body, { shove: true }, 3, -5).filter((event) => event === 'shove').length, 1);
  const quick = placeBody(0, 0, 0);
  const state = createState();
  let shoves = 0;
  for (let step = 0; step < 120; step++) {
    stepBody(MORNING_LEVEL, quick, { ...IDLE, shove: step % 10 < 5 }, -5, state, []);
    if (quick.events.includes('shove')) shoves++;
  }
  assert.ok(shoves <= 2);
});

test('pilots are heavy: they need a moment to get going and to turn around', () => {
  const body = placeBody(0, 0, 0);
  simulate(body, {}, 0.3, -5);
  simulate(body, { moveZ: -1 }, 0.1, -5);
  assert.ok(-body.velocity.z < RUN_SPEED * 0.5);
  simulate(body, { moveZ: -1 }, 0.4, -5);
  assert.ok(-body.velocity.z > RUN_SPEED * 0.95);
  simulate(body, { moveZ: 1 }, 0.1, -5);
  assert.ok(body.velocity.z < 0);
});

test('nobody can leave the platform on the parachute', () => {
  const body = placeBody(0, -20, 60);
  body.checkpointIndex = 2;
  const events = simulate(body, { moveZ: -1 }, 1.3);
  assert.ok(events.includes('respawn'));
  assert.ok(!events.slice(events.indexOf('respawn') + 1).includes('fall'));
  assert.ok(body.isGrounded);
});

test('a spring throws a pilot over the first belt', () => {
  const spring = SPRINGS[0]!;
  const body = placeBody(spring.x, 1, spring.distance);
  body.checkpointIndex = 1;
  assert.ok(simulate(body, {}, 0.5).includes('spring'));
  while (!body.isGrounded) simulate(body, { moveZ: -1 }, 0.05, 0.5);
  // The first belt ends at 39.6.
  assert.ok(-body.position.z > 39.2, `landed at ${-body.position.z}`);
});

test('the floor below a pilot is found on platforms, slopes and cushions, and not where there is none', () => {
  const state = createState();
  const findHeight = (x: number, y: number, distance: number): number | undefined => findFloor(MORNING_LEVEL, { x, y, z: -distance }, 5, state)?.point.y;
  assert.equal(findHeight(0, 3, 2), 0);
  assert.equal(findHeight(40, 3, 2), undefined);
  assert.equal(findHeight(0, -4, 2), undefined, 'a platform above her head is not a floor');
  const onSlope = findFloor(MORNING_LEVEL, { x: 0.9, y: 8, z: -126 }, 5, state)!;
  assert.ok(Math.abs(onSlope.point.y - getRampHeight(126)) < 0.05);
  assert.notDeepEqual(onSlope.rotation, [0, 0, 0, 1]);
  const { x, distance } = CUSHIONS[0]!;
  const height = findHeight(x, 3, distance)!;
  assert.ok(Math.abs(height) < 0.6);
  state.cushionTouches[0] = 5 - CUSHION_CARRY - 0.6;
  assert.ok((findHeight(x, 3, distance) ?? -Infinity) < height - 0.3, 'a cushion that gives way takes the floor along');
});

test('obstacles speed up without a jump', () => {
  let previous = getObstacleTime(-1);
  for (let time = -0.95; time < 180; time += 0.05) {
    const current = getObstacleTime(time);
    assert.ok(current - previous >= 0.0499 && current - previous < 0.0751);
    previous = current;
  }
});

test('the drawbridge comes out by itself, and whoever steps on it in time gets across', () => {
  for (let time = 0; time < 20; time += 0.1) {
    if (!isBridgeSafe(time)) continue;
    // Seven meters take less than a second and a half.
    for (let ahead = 0; ahead < 1.2; ahead += 0.1) assert.ok(getBridgeProgress(time + ahead) > 0.95, `at ${time} + ${ahead}`);
  }
  assert.ok(getBridgeProgress(6.9) < 0.05);
});

test('with something in her arms a pilot is slower and cannot shove', () => {
  const body = placeBody(0, 0, 0);
  body.pace = 0.66;
  const events = simulate(body, { moveZ: -1, shove: true }, 1, -9);
  assert.ok(!events.includes('shove'));
  assert.ok(Math.hypot(body.velocity.x, body.velocity.z) < RUN_SPEED * 0.67);
});

test('whoever comes back at a checkpoint lands there safely, whatever her place is', () => {
  for (const [index, checkpoint] of MORNING_LEVEL.checkpoints.entries()) {
    for (let place = 0; place < 24; place++) {
      const body = placeBody(0, -20, checkpoint.distance);
      body.checkpointIndex = index;
      body.place = place;
      const events = simulate(body, {}, 3.5, index === 0 ? -5 : 1);
      assert.equal(events.filter((event) => event === 'fall').length, 1, `checkpoint ${index}, place ${place}`);
      assert.ok(!events.includes('spring') && !events.includes('hit') && body.isGrounded, `checkpoint ${index}, place ${place}: ${events.join()}`);
    }
  }
});
