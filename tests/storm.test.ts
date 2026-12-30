import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, STEP, createBody, stepBody } from '../src/shared/body.ts';
import type { Body } from '../src/shared/body.ts';
import { hasFloor } from '../src/shared/level.ts';
import type { LevelState } from '../src/shared/level.ts';
import { MATS, STORM_LEVEL, WARNING_SECONDS, getLean, getPuffPause, getRiderAngle, getStrikes, isMatUsed, lean } from '../src/shared/levels/storm.ts';
import type { Motion } from '../src/shared/protocol.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from './support.ts';

const IDLE = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };

function simulate(body: Body, state: LevelState, from: number, seconds: number): string[] {
  const events: string[] = [];
  for (let step = 0; step < seconds / STEP && !body.isOut; step++) {
    stepBody(STORM_LEVEL, body, IDLE, from + step * STEP, state, []);
    events.push(...body.events);
  }
  return events;
}

function placeOnMat(state: LevelState, mat: number, spares = 0): Body {
  const body = createBody(STORM_LEVEL, state, 0, spares);
  body.position = { x: MATS[mat]!.x + 0.3, y: 0.05, z: MATS[mat]!.z };
  return body;
}

test('everybody starts on the raft, in every group size', () => {
  for (const groupSize of [1, 2, 8, 9, 24]) {
    const state = STORM_LEVEL.createState(5, groupSize);
    for (let place = 0; place < groupSize; place++) assert.ok(hasFloor(STORM_LEVEL, STORM_LEVEL.getSpawn(0, place, state), 0, state), `place ${place} of ${groupSize}`);
  }
});

test('lightning takes every mat once, with more and more haste, and the last pilot has nothing left', () => {
  for (const groupSize of [6, 20]) {
    const state = STORM_LEVEL.createState(11, groupSize);
    const strikes = getStrikes(state);
    assert.equal(new Set(strikes.map((strike) => strike.mat)).size, MATS.filter((mat) => isMatUsed(mat, groupSize)).length);
    assert.ok(strikes[0]!.at - WARNING_SECONDS > 3);
    const pauses = strikes.slice(1).map((strike, index) => strike.at - strikes[index]!.at);
    assert.ok(pauses[0]! > pauses.at(-1)! + 1);
    assert.ok(strikes.at(-1)!.at < STORM_LEVEL.seconds - 5);
  }
});

test('whoever stands where lightning strikes is thrown off her feet, beside it nothing happens', () => {
  const state = STORM_LEVEL.createState(3, 20);
  const { mat, at } = getStrikes(state)[0]!;
  const hit = placeOnMat(state, mat);
  assert.ok(simulate(hit, state, at - 0.5, 1).includes('hit'));
  const safe = placeOnMat(state, getStrikes(state).at(-1)!.mat);
  assert.ok(!simulate(safe, state, at - 0.5, 1).includes('hit'));
});

test('a fall is the end, except with a spare parachute', () => {
  const state = STORM_LEVEL.createState(3, 20);
  const { mat, at } = getStrikes(state)[0]!;
  const fallOff = (spares: number): Body => {
    const body = placeOnMat(state, mat, spares);
    body.position.y = -3;
    simulate(body, state, at + 2, 4);
    return body;
  };
  assert.ok(fallOff(0).isOut);
  const saved = fallOff(1);
  assert.ok(!saved.isOut);
  assert.ok(saved.isGrounded && Math.abs(saved.position.y) < 1);
});

test('the raft leans to where most pilots stand, but never too far', () => {
  const state = STORM_LEVEL.createState(1, 12);
  const right = Array.from({ length: 12 }, () => ({ x: 6, y: 0, z: 0 }));
  state.tilt = lean(state, 0, right);
  assert.ok(getLean(state, 5).x > 0.1);
  assert.ok(getLean(state, 5).x < 0.35);
  const before = getLean(state, 5);
  state.tilt = lean(state, 5, []);
  assert.ok(Math.abs(getLean(state, 5).x - before.x) < 1e-9, 'without a jump');
  assert.ok(Math.abs(getLean(state, 12).x) < 0.09);

  // A steep raft pulls everybody down.
  state.tilt = { fromX: 0.23, fromZ: 0, toX: 0.23, toZ: 0, since: 0 };
  const body = placeOnMat(state, MATS.findIndex(({ x, z }) => x === 0 && z === 0));
  simulate(body, state, 1, 1);
  assert.ok(body.position.x > 1.5);
});

test('fallen pilots blow the others away, but not all the time, and nobody else can', () => {
  const stage = createStage({ plan: 'storm', crowd: 0 });
  const [mia, jonas, lena] = [stage.addPerson('Mia', true), stage.addPerson('Jonas'), stage.addPerson('Lena')];
  stage.send(mia, { type: 'start' });
  stage.wait(TIMES.countdownSeconds + 1);
  const countPuffs = (): number => stage.messages.filter(({ pilotId, message }) => pilotId === lena && message.type === 'state' && message.change.puffs).length;
  stage.send(mia, { type: 'puff' });
  assert.equal(countPuffs(), 0, 'only from a cloud');
  const rider: Motion = [0, -9, 0, 0, 0, 0, 0, ACTIONS.indexOf('ride'), 0];
  stage.send(jonas, { type: 'motion', motion: rider });
  const jonasView = stage.room.createView().pilots.find((pilot) => pilot.id === jonas)!;
  assert.ok(jonasView.outAfter! > 0.9);
  stage.wait(getPuffPause(1));
  stage.send(jonas, { type: 'puff' });
  stage.send(jonas, { type: 'puff' });
  assert.equal(countPuffs(), 1);
  const puffAt = stage.room.getCourseTime();

  // Somebody in its way is pushed to the other side.
  const { groupSize, seed } = stage.room.createView();
  const state = STORM_LEVEL.createState(seed, groupSize);
  const angle = getRiderAngle(jonasView.place, puffAt);
  state.puffs = [{ angle, at: puffAt }];
  const body = placeOnMat(state, MATS.findIndex(({ x, z }) => x === 0 && z === 0));
  body.position.x = 0;
  let furthest = 0;
  for (let step = 0; step < 150; step++) {
    stepBody(STORM_LEVEL, body, IDLE, puffAt + step * STEP, state, []);
    furthest = Math.max(furthest, -body.position.x * Math.sin(angle) - body.position.z * Math.cos(angle));
  }
  assert.ok(furthest > 0.6, `pushed ${furthest.toFixed(2)} m`);
});

test('the last pilot on the raft wins, the others rank by how long they stayed', () => {
  const stage = createStage({ plan: 'storm', crowd: 0 });
  const people = [stage.addPerson('Mia', true), stage.addPerson('Jonas'), stage.addPerson('Lena')];
  stage.send(people[0]!, { type: 'start' });
  stage.wait(TIMES.countdownSeconds + 1);
  const rider: Motion = [0, -9, 0, 0, 0, 0, 0, ACTIONS.indexOf('ride'), 0];
  stage.send(people[1]!, { type: 'motion', motion: rider });
  stage.wait(3);
  // Lena loses the connection and does not come back.
  stage.room.disconnectPilot(people[2]!);
  stage.wait(5);
  assert.equal(stage.room.getPhase(), 'running');
  stage.wait(6);
  assert.equal(stage.room.getPhase(), 'results');
  const ranks = new Map(stage.room.createView().pilots.map((pilot) => [pilot.id, pilot.rank]));
  assert.equal(ranks.get(people[0]!), 1);
  assert.equal(ranks.get(people[1]!), 2);
});

for (const crowd of [2, 7, 24]) {
  test(`the storm always ends with ${crowd} bots`, () => {
    const stage = createStage({ plan: 'storm', crowd }, { seed: crowd + 1 });
    const mia = stage.addPerson('Mia', true);
    stage.send(mia, { type: 'start' });
    stage.wait(TIMES.countdownSeconds + 1);
    // She falls right away, so that only bots remain.
    stage.send(mia, { type: 'motion', motion: [0, -9, 0, 0, 0, 0, 0, ACTIONS.indexOf('ride'), 0] });
    for (let second = 0; second < 110 && stage.room.getPhase() !== 'results'; second++) stage.wait(1);
    const { phase, pilots } = stage.room.createView();
    assert.equal(phase, 'results');
    assert.ok(pilots.filter((pilot) => pilot.outAfter === null).length <= 1);
    assert.ok(pilots.some((pilot) => pilot.rank === 1));
  });
}
