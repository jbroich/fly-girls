import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RUN_SPEED, STEP, createBody, stepBody } from '../src/shared/body.ts';
import type { Controls } from '../src/shared/body.ts';
import { findFloor } from '../src/shared/level.ts';
import { CHECKPOINTS, DUCK_COUNT, FOAM_COUNT, GROUND, HILL_END, HILL_START, JETS, ROOF_BRUSHES, SOAP_END, SOAP_START, WASH_LEVEL, getDuckRest, getDuckShake, getDuckX, getFoam, getJetRest, getJetStrength, getRoofRest, getWashHeight } from '../src/shared/levels/wash.ts';

const STILL: Controls = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };
const state = WASH_LEVEL.createState(1, 10);

/** Only what stands still, for what is about the ground. */
const EMPTY = { ...WASH_LEVEL, findSolidsNear: () => WASH_LEVEL.solids.filter(({ moves }) => !moves) };

function place(distance: number, x = 0): ReturnType<typeof createBody> {
  const body = createBody(WASH_LEVEL, state, 0);
  body.position = { x, y: getWashHeight(distance) + 0.02, z: -distance };
  return body;
}

test('nobody can stop on soap, and it carries down the slope', () => {
  const body = place(SOAP_START + 2);
  for (let time = 0; time < 2; time += STEP) stepBody(EMPTY, body, STILL, time, state, []);
  assert.ok(-body.position.z > SOAP_START + 6, 'she stands still, but slides down');
  const before = body.position.z;
  for (let time = 2; time < 2.6; time += STEP) stepBody(EMPTY, body, { ...STILL, moveZ: 1 }, time, state, []);
  assert.ok(body.position.z < before, 'turning around takes a while');
  const swift = place(SOAP_START + 1);
  let fastest = 0;
  for (let time = 0; time < 4 && -swift.position.z < SOAP_END; time += STEP) {
    stepBody(EMPTY, swift, { ...STILL, moveZ: -1 }, time, state, []);
    fastest = Math.max(fastest, -swift.velocity.z);
  }
  assert.ok(fastest > RUN_SPEED * 1.5, `faster than running, ${fastest}`);
  assert.ok(-swift.position.z >= SOAP_END);
});

test('everybody can climb the hill of foam', () => {
  const body = place(HILL_START - 1);
  let time = 0;
  while (-body.position.z < HILL_END && time < 20) stepBody(EMPTY, body, { ...STILL, moveZ: -1 }, (time += STEP), state, []);
  assert.ok(time < 9, `took ${time} seconds`);
});

test('the floor is where the course says, from the start to the finish', () => {
  const pool = [CHECKPOINTS[2]!.distance + 8, CHECKPOINTS[3]!.distance - 2.5] as const;
  for (let distance = 1; distance < WASH_LEVEL.course!.finishDistance + 5; distance += 0.5) {
    if (distance > pool[0] && distance < pool[1]) continue;
    const point = { x: 6, y: getWashHeight(distance) + 0.6, z: -distance };
    const floor = findFloor(EMPTY, point, 0, state);
    assert.ok(floor && Math.abs(floor.point.y - getWashHeight(distance)) < 0.12, `distance ${distance}: ${floor?.point.y}`);
  }
});

test('ducks appear and vanish only where nobody can stand on them', () => {
  for (let duck = 0; duck < DUCK_COUNT; duck++) {
    for (let time = 0; time < 30; time += STEP) {
      const [before, after] = [getDuckX(duck, time), getDuckX(duck, time + STEP)];
      if (Math.abs(after - before) > 1) assert.ok(Math.abs(before) > 12.5 && Math.abs(after) > 12.5);
    }
  }
});

test('a duck shakes before it dives, and never gives way without that', () => {
  const ducks = WASH_LEVEL.solids.filter(({ look }) => look === 'duck');
  ducks.forEach((solid, duck) => {
    let shaken = 0;
    for (let time = 0; time < 20; time += 0.05) {
      shaken = getDuckShake(duck, time) > 0 ? shaken + 0.05 : getDuckRest(duck, time) > 0 ? 0 : shaken;
      const isBelow = solid.getPose(time, state)!.position.y < GROUND - 1.2;
      if (isBelow) assert.ok(getDuckRest(duck, time) === 0 && (time < 3 || shaken > 0.8), `duck ${duck} at ${time}`);
    }
  });
  for (let time = 0; time < 20; time += 0.2) assert.ok(ducks.filter((_, duck) => getDuckRest(duck, time) > 0.5).length >= DUCK_COUNT / 2, 'most ducks carry');
});

test('water comes and goes, and says so before', () => {
  for (const jet of JETS) {
    for (let time = 0; time < 9; time += 0.02) {
      const rest = getJetRest(jet, time);
      if (rest > 0.05) assert.equal(getJetStrength(jet, time), 0, 'as long as she has time, there is no water');
      if (rest > 0.3) assert.equal(getJetStrength(jet, time + 0.25), 0);
    }
    const [x, y, z] = [0, GROUND + 0.5, -jet.distance];
    const winds = Array.from({ length: 30 }, (_, step) => WASH_LEVEL.getWind({ x, y, z }, step * 0.1, state).x * jet.side);
    assert.ok(Math.max(...winds) > RUN_SPEED * 1.5 && Math.min(...winds) === 0);
  }
});

test('there is always a moment to get below the rollers, and always room between the balls of foam', () => {
  for (const brush of ROOF_BRUSHES.keys()) {
    const rests = Array.from({ length: 80 }, (_, step) => getRoofRest(brush, step * 0.05));
    assert.ok(Math.max(...rests) > 1.2 && Math.min(...rests) === 0);
  }
  for (let time = 0; time < 30; time += 0.5) {
    const balls = Array.from({ length: FOAM_COUNT }, (_, ball) => getFoam(ball, time)).filter((foam) => foam !== null);
    assert.ok(balls.every(({ x, distance }) => Math.abs(x) < 7 && distance <= HILL_END && distance > HILL_START - 1));
  }
});
