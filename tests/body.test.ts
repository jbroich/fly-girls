import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_SHOVE, RUN_SPEED, SHOVE_COOLDOWN, STEP, canShove, createBody, stepBody } from '../src/shared/body.ts';
import type { Body, Controls, Neighbor } from '../src/shared/body.ts';
import { findFloor } from '../src/shared/level.ts';
import type { Level, LevelState } from '../src/shared/level.ts';
import {
  BEAMS, BRIDGES, CUSHIONS, CUSHION_CARRY, DOORS_PER_WALL, DOOR_WALLS, FIRST_BEAMS, FIRST_DOOR, HIGH_BLADE, MORNING_LEVEL, PROPELLERS, SPRINGS, STAMPS, START_LINE, WIND_ZONES,
  getBridgeProgress, getCourseHeight, getCushionX, getDoorKick, getDoorX, getGust, getGustDirection, getObstacleTime, getStampHeight, getStampX, isBridgeSafe, isRealDoor, isStampSafe,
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
    const body = placeBody(1.5, 0, -12);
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
  const body = placeBody(-4 + 2.6, 0, 13);
  assert.ok(simulate(body, {}, 5, 0.7).includes('hit'));
});

test('a belt carries sideways until the pilot drops off and comes back at the checkpoint', () => {
  // Without suitcases, because they would throw her off the belt.
  const empty: Level = { ...MORNING_LEVEL, findSolidsNear: (point) => MORNING_LEVEL.findSolidsNear(point).filter(({ look }) => look !== 'suitcase') };
  const body = placeBody(2, 0.2, 61.5);
  body.checkpointIndex = 2;
  const state = createState();
  const events: string[] = [];
  for (let time = 0; time < 12; time += STEP) {
    stepBody(empty, body, IDLE, time, state, []);
    events.push(...body.events);
  }
  assert.ok(events.includes('fall'));
  assert.ok(Math.abs(-body.position.z - 56) < 3, `came back at ${-body.position.z}`);
});

test('suitcases on wheels overtake the belt and throw over whoever rides on it', () => {
  const wheeled = MORNING_LEVEL.solids.find(({ look, shape }) => look === 'suitcase' && shape.kind === 'box' && shape.half.y > 0.8)!;
  const state = createState();
  let time = 5;
  while (Math.abs((wheeled.getPose(time, state)?.position.x ?? 9) + 5) > 0.2) time += STEP;
  const { position } = wheeled.getPose(time, state)!;
  const body = placeBody(position.x + 2.4, 0.05, -position.z);
  body.checkpointIndex = 2;
  assert.ok(simulate(body, {}, 1.4, time, state).includes('hit'));
});

test('a high blade passes above whoever stands, and hits whoever jumps', () => {
  const high = PROPELLERS.find(({ height }) => height === HIGH_BLADE)!;
  const above = MORNING_LEVEL.solids.filter((solid) => solid.look !== 'propeller' || solid.getPose(0, createState())!.position.y === HIGH_BLADE);
  const level: Level = { ...MORNING_LEVEL, findSolidsNear: () => above };
  const wait = (jump: boolean): boolean => {
    const body = placeBody(high.x + 2.4, 0, high.distance);
    const state = createState();
    for (let step = 0; step < 360; step++) {
      // A new press for every jump
      stepBody(level, body, { ...IDLE, jump: jump && step % 50 < 25 }, 4 + step * STEP, state, []);
      if (body.events.includes('hit')) return true;
    }
    return false;
  };
  assert.ok(!wait(false));
  assert.ok(wait(true));
});

test('a cushion gives way after a while and comes back', () => {
  const cushion = CUSHIONS[1]!;
  const state = createState();
  const body = placeBody(cushion.x, cushion.height + 0.3, cushion.distance);
  simulate(body, {}, 0.5, 0, state);
  assert.ok(body.isGrounded);
  assert.ok(simulate(body, {}, 4, 0.5, state).includes('fall'));
  const second = placeBody(cushion.x, cushion.height + 0.3, cushion.distance);
  simulate(second, {}, 0.5, 6, state);
  assert.ok(second.isGrounded);
});

test('a drifting cushion takes along whoever stands on it', () => {
  const index = CUSHIONS.findIndex(({ row }) => row === 1);
  const cushion = CUSHIONS[index]!;
  let from = 0;
  while (getCushionX(index, from + 1.2) - getCushionX(index, from) < 0.8) from += 0.1;
  const start = getCushionX(index, from);
  const body = placeBody(start, cushion.height + 0.05, cushion.distance);
  body.checkpointIndex = 3;
  simulate(body, {}, 1.2, from);
  assert.ok(body.position.x - start > 0.6, `only ${body.position.x - start}`);
});

test('gusts come from both sides, and never turn around while they blow', () => {
  for (const zone of WIND_ZONES) {
    const directions = new Set<number>();
    for (let time = 0; time < 40; time += 0.05) {
      if (getGust(zone, time) === 0) continue;
      directions.add(getGustDirection(zone, time));
      if (getGust(zone, time + 0.05) > 0) assert.equal(getGustDirection(zone, time + 0.05), getGustDirection(zone, time));
    }
    assert.equal(directions.size, 2);
  }
});

test('leaning against the wind keeps a pilot on the beam', () => {
  const zone = WIND_ZONES[0]!;
  let gustAt = 0;
  while (getGust(zone, gustAt) < 0.1) gustAt += 0.05;
  const careless = placeBody(BEAMS[2]!, 0.1, FIRST_BEAMS + 3.5);
  careless.checkpointIndex = 5;
  assert.ok(simulate(careless, {}, 4, gustAt).includes('fall'));
  const careful = placeBody(BEAMS[2]!, 0.1, FIRST_BEAMS + 3.5);
  const state = createState();
  for (let step = 0; step < 150; step++) {
    stepBody(MORNING_LEVEL, careful, { ...IDLE, moveX: Math.max(-1, Math.min(1, -careful.position.x * 3 - 0.5 * getGustDirection(zone, gustAt + step * STEP) * getGust(zone, gustAt + step * STEP))) }, gustAt + step * STEP, state, []);
  }
  assert.ok(careful.isGrounded);
});

test('jumping onto a helmet throws a pilot up', () => {
  const body = placeBody(0, 2.2, 0);
  const state = createState();
  let highest = 0;
  for (let step = 0; step < 90; step++) {
    stepBody(MORNING_LEVEL, body, { ...IDLE, jump: true }, -5, state, [{ id: 2, position: { x: 0.1, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, facing: 0, action: 'move', score: 0 }]);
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
  return { id: 2, position: { x: body.position.x, y: body.position.y, z: body.position.z + behind }, velocity: { x: 0, y: 0, z: 0 }, facing, action: 'shove', score: 0 };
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

test('holding the button shoves once, and afterwards the arms need a long pause', () => {
  const body = placeBody(0, 0, 0);
  assert.equal(simulate(body, { shove: true }, 9, 10).filter((event) => event === 'shove').length, 1);

  const quick = placeBody(0, 0, 0);
  const state = createState();
  const shoves: number[] = [];
  for (let step = 0; step * STEP < 10; step++) {
    const courseTime = 10 + step * STEP;
    stepBody(MORNING_LEVEL, quick, { ...IDLE, shove: step % 10 < 5 }, courseTime, state, []);
    if (quick.events.includes('shove')) shoves.push(courseTime);
    assert.equal(canShove(quick, courseTime), quick.secondsSinceShove >= SHOVE_COOLDOWN);
  }
  assert.equal(shoves.length, 3);
  assert.ok(shoves.slice(1).every((time, index) => time - shoves[index]! >= SHOVE_COOLDOWN));
});

test('nobody can shove while everybody stands close together at the start', () => {
  const body = placeBody(0, 0, 0);
  const state = createState();
  let firstShove = 0;
  for (let time = -3; time < 6 && firstShove === 0; time += STEP) {
    stepBody(MORNING_LEVEL, body, { ...IDLE, shove: Math.floor(time * 6) % 2 === 0 }, time, state, []);
    if (body.events.includes('shove')) firstShove = time;
  }
  assert.ok(firstShove >= FIRST_SHOVE && firstShove < FIRST_SHOVE + 0.5);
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
  body.checkpointIndex = 2;
  assert.ok(simulate(body, {}, 0.5).includes('spring'));
  while (!body.isGrounded) simulate(body, { moveZ: -1 }, 0.05, 0.5);
  // The first belt ends at 63.3.
  assert.ok(-body.position.z > 62.9, `landed at ${-body.position.z}`);
});

test('the floor below a pilot is found on platforms, slopes and cushions, and not where there is none', () => {
  const state = createState();
  const findHeight = (x: number, y: number, distance: number): number | undefined => findFloor(MORNING_LEVEL, { x, y, z: -distance }, 5, state)?.point.y;
  assert.equal(findHeight(0, 3, 2), 0);
  assert.equal(findHeight(40, 3, 2), undefined);
  assert.equal(findHeight(0, -4, 2), undefined, 'a platform above her head is not a floor');
  const onSlope = findFloor(MORNING_LEVEL, { x: 0.9, y: 8, z: -170 }, 5, state)!;
  assert.ok(Math.abs(onSlope.point.y - getCourseHeight(170)) < 0.05);
  assert.notDeepEqual(onSlope.rotation, [0, 0, 0, 1]);
  const { x, distance } = CUSHIONS[0]!;
  const height = findHeight(x, 3, distance)!;
  assert.ok(Math.abs(height) < 0.6);
  state.touches[0] = 5 - CUSHION_CARRY - 0.6;
  assert.ok((findHeight(x, 3, distance) ?? -Infinity) < height - 0.3, 'a cushion that gives way takes the floor along');
});

test('obstacles speed up without a jump', () => {
  let previous = getObstacleTime(-1);
  for (let time = -0.95; time < 180; time += 0.05) {
    const current = getObstacleTime(time);
    assert.ok(current - previous >= 0.0499 && current - previous < 0.0826);
    previous = current;
  }
});

test('whoever steps on a drawbridge in time gets across, and at some moments a bridge is gone', () => {
  BRIDGES.forEach((_, bridge) => {
    let least = 1;
    for (let time = 0; time < 20; time += 0.1) {
      least = Math.min(least, getBridgeProgress(bridge, time));
      if (!isBridgeSafe(bridge, time)) continue;
      for (let ahead = 0; ahead < 1.2; ahead += 0.1) assert.ok(getBridgeProgress(bridge, time + ahead) > 0.95, `bridge ${bridge} at ${time} + ${ahead}`);
    }
    assert.ok(least < 0.05);
  });
});

test('every wall has doors that burst open and dummies that throw everybody back', () => {
  for (let seed = 1; seed < 40; seed++) {
    DOOR_WALLS.forEach((_, wall) => {
      const real = Array.from({ length: DOORS_PER_WALL }, (_, door) => isRealDoor(wall * DOORS_PER_WALL + door, seed)).filter(Boolean).length;
      assert.ok(real >= 1 && real < DOORS_PER_WALL, `seed ${seed}, wall ${wall}: ${real}`);
    });
  }
  const state = createState();
  const distance = DOOR_WALLS[0]!;
  for (let door = 0; door < DOORS_PER_WALL; door++) {
    const body = placeBody(getDoorX(door), 0, distance - 2.5);
    body.checkpointIndex = 1;
    const events = simulate(body, { moveZ: -1 }, 1.1, 5, state);
    const isThrough = -body.position.z > distance + 1;
    assert.equal(isThrough, isRealDoor(door, state.seed), `door ${door} at ${-body.position.z}`);
    assert.equal(events.includes('hit'), !isThrough, `door ${door}`);
    // A dummy stays a little open for everybody to see, and is ready for the next one soon.
    assert.equal(getDoorKick(door, 30, state) > 0.1, !isThrough);
    assert.equal(MORNING_LEVEL.touchables[FIRST_DOOR + door]!.isReady(30, state), !isThrough);
  }
});

test('a stamp flattens whoever stands below it, and leaves enough time to run through', () => {
  const stamp = STAMPS[0]!;
  let comesDownAt = 5;
  while (getStampHeight(stamp, comesDownAt) > 0.1) comesDownAt += STEP;
  assert.equal(getStampX(stamp, comesDownAt), stamp.x, 'the first row hangs still');
  const body = placeBody(stamp.x, 0, stamp.distance);
  body.checkpointIndex = 4;
  assert.ok(simulate(body, {}, 1, comesDownAt - 0.8).includes('hit'));
  for (const candidate of STAMPS) {
    let safe = 0;
    for (let time = 0; time < 30; time += 0.1) if (isStampSafe(candidate, time, 0.8)) safe++;
    assert.ok(safe > 60, `only ${safe / 10} of 30 s`);
  }
});

test('whoever comes back at a checkpoint lands there safely, whatever her place is', () => {
  for (const [index, checkpoint] of MORNING_LEVEL.checkpoints.entries()) {
    for (let place = 0; place < 100; place += 3) {
      const body = placeBody(0, -20, checkpoint.distance);
      body.checkpointIndex = index;
      body.place = place;
      const events = simulate(body, {}, 3.5, index === 0 ? -5 : 1);
      assert.equal(events.filter((event) => event === 'fall').length, 1, `checkpoint ${index}, place ${place}`);
      assert.ok(!events.includes('spring') && !events.includes('hit') && body.isGrounded, `checkpoint ${index}, place ${place}: ${events.join()}`);
    }
  }
});
