import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHECKPOINTS, FINISH_DISTANCE, RAMP_END, RAMP_HEIGHT, getBridgeRate } from '../src/shared/course.ts';
import { readClientMessage } from '../src/shared/protocol.ts';
import type { Motion } from '../src/shared/protocol.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from './support.ts';

function createMotionAt(distance: number, height = 0): Motion {
  return [0, height, -distance, 0, 0, 0, 0, 0, 1];
}

for (const groupSize of [2, 3, 5, 8, 12]) {
  test(`a group of ${groupSize} can finish the level`, () => {
    // One person who only watches, the others are bots.
    const stage = createStage({ mode: 'squad', bots: groupSize - 1 }, { seed: groupSize });
    const watcher = stage.addPerson('Mia', true);
    stage.send(watcher, { type: 'start' });
    stage.wait(TIMES.countdownSeconds + TIMES.runSeconds + 1);
    const view = stage.room.createView();
    assert.equal(view.phase, 'results');
    const bots = view.pilots.filter((pilot) => pilot.isBot);
    assert.equal(bots.length, groupSize - 1);
    const arrived = bots.filter((pilot) => pilot.finishedAfter !== null).length;
    assert.ok(arrived >= Math.ceil(bots.length * 0.8), `${arrived} of ${bots.length} arrived`);
    assert.ok(bots.every((pilot) => pilot.finishedAfter === null || pilot.finishedAfter > 23));
  });
}

test('the bridge moves for every group size, and a third of the group makes it fastest', () => {
  for (let groupSize = 1; groupSize <= 12; groupSize++) {
    assert.ok(getBridgeRate(1, groupSize) > 0);
    assert.equal(getBridgeRate(4, groupSize), getBridgeRate(Math.min(4, Math.ceil(groupSize / 3)), groupSize));
  }
  assert.equal(getBridgeRate(0, 5), 0);
});

test('only the host starts, and the next person takes over when she is gone', () => {
  const stage = createStage({ mode: 'squad', bots: 0 });
  const host = stage.addPerson('Mia', true);
  const guest = stage.addPerson('Jonas');
  stage.send(guest, { type: 'start' });
  assert.equal(stage.room.getPhase(), 'lobby');
  stage.room.disconnectPilot(host);
  stage.send(guest, { type: 'start' });
  assert.equal(stage.room.getPhase(), 'countdown');
});

test('a thirteenth person finds no place, bots make room', () => {
  const stage = createStage({ mode: 'squad', bots: 11 });
  for (let count = 0; count < 12; count++) stage.addPerson(`P${count}`);
  assert.equal(stage.room.createView().pilots.length, 12);
  assert.equal(stage.room.createView().pilots.filter((pilot) => pilot.isBot).length, 0);
  assert.equal(stage.room.addPilot('Zu viel', false), null);
});

test('jumping to the finish does not count, walking there does', () => {
  const stage = createStage({ mode: 'race', bots: 0 });
  const mia = stage.addPerson('Mia', true);
  const jonas = stage.addPerson('Jonas');
  stage.send(mia, { type: 'start' });
  stage.wait(TIMES.countdownSeconds + 0.1);
  stage.send(mia, { type: 'motion', motion: createMotionAt(FINISH_DISTANCE + 1, RAMP_HEIGHT) });
  assert.equal(stage.room.createView().pilots[0]!.finishedAfter, null);

  let distance = 0;
  stage.wait(32, () => {
    distance += 0.25;
    const height = distance > RAMP_END ? RAMP_HEIGHT : 0;
    stage.send(mia, { type: 'motion', motion: createMotionAt(distance, height) });
  });
  const view = stage.room.createView();
  assert.equal(view.pilots[0]!.checkpointIndex, CHECKPOINTS.length - 1);
  assert.ok(view.pilots[0]!.finishedAfter! > 25);
  // The first arrival calls the last pilots only when enough have arrived: one of two is not enough.
  assert.equal(view.goal, 2);
  stage.room.disconnectPilot(jonas);
  stage.wait(0.1);
  assert.equal(stage.room.getPhase(), 'results');
  assert.equal(stage.room.createView().pilots[0]!.points, 12);
});

test('invalid messages are ignored', () => {
  for (const text of [
    '', 'null', '[]', '{"type":"motion","motion":[1,2]}', '{"type":"motion","motion":[1,2,3,4,5,6,7,8,null]}',
    '{"type":"motion","motion":[1e9,0,0,0,0,0,0,0,0]}', '{"type":"settings","settings":{"mode":"x","bots":1}}',
    '{"type":"settings","settings":{"mode":"race","bots":50}}', '{"type":"profile","name":"a","look":{"color":99,"hair":0,"skin":0}}',
    '{"type":"cushion","index":-1}', '{"type":"unknown"}',
  ]) assert.equal(readClientMessage(text), null, text);
  const profile = readClientMessage('{"type":"profile","name":"  A\\u0000\\n very long name indeed  ","look":{"color":1,"hair":0,"skin":0}}');
  assert.equal(profile?.type === 'profile' && profile.name, 'A very long name');
});
