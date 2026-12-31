import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS } from '../src/shared/body.ts';
import { FINISH_DISTANCE, MORNING_LEVEL, getCourseHeight } from '../src/shared/levels/morning.ts';
import { MAX_PILOTS, readClientMessage } from '../src/shared/protocol.ts';
import type { Motion } from '../src/shared/protocol.ts';
import { applyChange } from '../src/shared/change.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from './support.ts';

const at = (x: number, y: number, z: number, action = 'move'): Motion => [x, y, z, 0, 0, 0, 0, ACTIONS.findIndex((name) => name === action), 1];

for (const crowd of [2, 5, 12, 60]) {
  test(`the race can be finished with ${crowd} pilots`, () => {
    // One person who only watches, the others are bots.
    const stage = createStage({ plan: 'morning', crowd }, { seed: crowd });
    stage.send(stage.addPerson('Mia', true), { type: 'start' });
    stage.wait(TIMES.countdownSeconds + 1);
    for (let second = 0; second < MORNING_LEVEL.seconds && stage.room.getPhase() !== 'results'; second++) stage.wait(1);
    const { phase, pilots, reserve } = stage.room.createView();
    assert.equal(phase, 'results');
    const bots = pilots.filter((pilot) => pilot.isBot);
    assert.equal(bots.length, crowd - 1);
    const arrived = bots.filter((pilot) => pilot.finishedAfter !== null);
    assert.ok(arrived.length >= Math.min(bots.length, reserve), `${arrived.length} of ${bots.length} arrived`);
    assert.ok(arrived.every((pilot) => pilot.finishedAfter! > 40));
    assert.deepEqual(new Set(arrived.map((pilot) => pilot.rank)).size, arrived.length, 'everybody who arrives has her own place');
  });
}

test('everybody knows early what the next flight day begins with, so that browsers can prepare it', () => {
  const stage = createStage({ plan: 'day', crowd: 4 }, { seed: 5 });
  const mia = stage.addPerson('Mia', true);
  const first = stage.room.createView().firstLevel;
  stage.send(mia, { type: 'start' });
  assert.equal(stage.room.createView().levels[0], first);
  assert.equal(stage.room.createView().level, first);
  while (stage.room.getPhase() !== 'results' || !stage.room.createView().isDayOver) stage.wait(1);
  stage.send(mia, { type: 'settings', settings: { plan: 'storm', crowd: 4 } });
  assert.equal(stage.room.createView().firstLevel, 'storm');
  stage.send(mia, { type: 'settings', settings: { plan: 'day', crowd: 4 } });
  const next = stage.room.createView().firstLevel;
  stage.send(mia, { type: 'settings', settings: { plan: 'day', crowd: 8 } });
  assert.equal(stage.room.createView().firstLevel, next, 'more pilots do not change the plan');
  stage.send(mia, { type: 'start' });
  assert.equal(stage.room.createView().level, next);
});

test('during a flight day, settings stay and nobody has to wait for the host', () => {
  const stage = createStage({ plan: 'day', crowd: 4 }, { seed: 2 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  while (stage.room.getPhase() !== 'results') stage.wait(1);
  stage.send(mia, { type: 'settings', settings: { plan: 'storm', crowd: 50 } });
  assert.equal(stage.room.createView().settings.plan, 'day');
  assert.equal(stage.room.createView().pilots.length, 4);
  stage.room.disconnectPilot(mia);
  stage.wait(TIMES.breakSeconds + 5);
  assert.equal(stage.room.getPhase(), 'results', 'without anybody there, the next round waits');
  stage.room.connectPilot(mia);
  stage.wait(0.1);
  assert.equal(stage.room.getPhase(), 'countdown');
});

test('only the host starts, and the next person takes over when she is gone', () => {
  const stage = createStage({ plan: 'day', crowd: 0 });
  const host = stage.addPerson('Mia', true);
  const guest = stage.addPerson('Jonas');
  stage.send(guest, { type: 'start' });
  assert.equal(stage.room.getPhase(), 'lobby');
  stage.room.disconnectPilot(host);
  stage.send(guest, { type: 'start' });
  assert.equal(stage.room.getPhase(), 'countdown');
});

test('bots fill the places that are free and make room for people', () => {
  const stage = createStage({ plan: 'day', crowd: 16 });
  const countBots = (): number => stage.room.createView().pilots.filter((pilot) => pilot.isBot).length;
  assert.equal(countBots(), 16);
  for (let count = 0; count < 20; count++) stage.addPerson(`P${count}`);
  assert.equal(countBots(), 0);
  while (stage.room.createView().pilots.length < MAX_PILOTS) stage.addPerson('Noch eine');
  assert.equal(stage.room.addPilot('Zu viel', false), null);
  const view = stage.room.createView();
  assert.equal(new Set(view.pilots.map((pilot) => pilot.place)).size, MAX_PILOTS);
});

test('jumping to the finish does not count, walking there does', () => {
  const stage = createStage({ plan: 'morning', crowd: 0 });
  const mia = stage.addPerson('Mia', true);
  const jonas = stage.addPerson('Jonas');
  const getMia = () => stage.room.createView().pilots.find((pilot) => pilot.id === mia)!;
  stage.send(mia, { type: 'start' });
  stage.wait(TIMES.countdownSeconds + 0.1);
  stage.send(mia, { type: 'motion', motion: at(0, getCourseHeight(FINISH_DISTANCE), -FINISH_DISTANCE - 1) });
  assert.equal(getMia().finishedAfter, null);

  let distance = 0;
  stage.wait(44, () => {
    distance += 0.25;
    stage.send(mia, { type: 'motion', motion: at(0, getCourseHeight(distance), -distance) });
  });
  assert.equal(getMia().checkpointIndex, MORNING_LEVEL.checkpoints.length - 1);
  assert.ok(getMia().finishedAfter! > 35);
  assert.equal(getMia().rank, 1);
  stage.room.disconnectPilot(jonas);
  stage.wait(10);
  assert.equal(stage.room.getPhase(), 'running', 'the others have until the end of the time');
  stage.wait(MORNING_LEVEL.seconds);
  assert.equal(stage.room.getPhase(), 'results');
  const jonasView = stage.room.createView().pilots.find((pilot) => pilot.id === jonas)!;
  assert.equal(getMia().points, 1, 'one point for everybody she has left behind');
  assert.equal(jonasView.points, 0);
});

test('whoever has arrived does not move anymore, but sees how the others get along', () => {
  const stage = createStage({ plan: 'morning', crowd: 6 }, { seed: 4 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  stage.wait(TIMES.countdownSeconds + 0.1);
  let distance = 0;
  const getMia = () => stage.room.createView().pilots.find((pilot) => pilot.id === mia)!;
  while (getMia().finishedAfter === null) {
    distance += 0.6;
    stage.send(mia, { type: 'motion', motion: at(0, getCourseHeight(distance), -distance) });
    stage.wait(0.05);
  }
  const { finishedAfter, rank } = getMia();
  stage.messages.length = 0;
  stage.wait(2, () => stage.send(mia, { type: 'motion', motion: at(0, 0, 0) }));
  assert.equal(stage.room.getPhase(), 'running');
  assert.deepEqual([getMia().finishedAfter, getMia().rank], [finishedAfter, rank]);
  const motions = stage.messages.flatMap(({ message }) => (message.type === 'motions' ? [message.motions] : []));
  assert.ok(motions.length > 30);
  assert.ok(motions.every((moved) => moved.length === 5 && moved.every(([id]) => id !== mia)));
});

test('once most have arrived and only bots are missing, nobody waits for long', () => {
  const stage = createStage({ plan: 'morning', crowd: 12 }, { seed: 5 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  let distance = 0;
  let mostArrivedAt = 0;
  for (let step = 0; step < 4000 && stage.room.getPhase() !== 'results'; step++) {
    stage.wait(0.05);
    if (stage.room.getPhase() !== 'running') continue;
    distance = Math.min(FINISH_DISTANCE + 2, distance + 0.16);
    stage.send(mia, { type: 'motion', motion: at(0, getCourseHeight(distance), -distance) });
    const arrived = stage.room.createView().pilots.filter((pilot) => pilot.finishedAfter !== null);
    if (mostArrivedAt === 0 && arrived.length >= 12 * 0.6 && arrived.some((pilot) => pilot.id === mia)) mostArrivedAt = stage.room.getCourseTime();
  }
  assert.equal(stage.room.getPhase(), 'results');
  assert.ok(mostArrivedAt > 0, 'most of them arrive');
  assert.ok(stage.room.getCourseTime() - mostArrivedAt < 11);
});

test('whoever comes during a flight day watches until the next one', () => {
  const stage = createStage({ plan: 'day', crowd: 5 }, { seed: 6 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  stage.wait(TIMES.countdownSeconds + 2);
  const lena = stage.addPerson('Lena');
  const getLena = () => stage.room.createView().pilots.find((pilot) => pilot.id === lena)!;
  assert.equal(getLena().isIn, false);
  stage.send(lena, { type: 'motion', motion: at(0, 0, -FINISH_DISTANCE - 1) });
  stage.wait(1);
  assert.equal(getLena().finishedAfter, null);
  assert.equal(stage.room.createView().groupSize, 5);
});

test('once no person is left, the host can start a new flight day right away, but not before', () => {
  const stage = createStage({ plan: 'day', crowd: 12 }, { seed: 7 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  stage.wait(TIMES.countdownSeconds + 2);
  stage.send(mia, { type: 'start' });
  assert.equal(stage.room.getPhase(), 'running', 'she is still flying');
  // She stands still in the race and is out afterwards.
  while (stage.room.getPhase() === 'running') stage.wait(1);
  const after = stage.room.createView();
  assert.equal(after.isDayOver, false);
  assert.equal(after.pilots.find((pilot) => pilot.id === mia)!.isIn, false);
  stage.wait(TIMES.breakSeconds + TIMES.countdownSeconds + 2);
  assert.equal(stage.room.createView().round, 1);
  stage.send(mia, { type: 'start' });
  const next = stage.room.createView();
  assert.deepEqual([next.phase, next.round, next.level, next.groupSize], ['countdown', 0, 'morning', 12]);
  assert.ok(next.pilots.every((pilot) => pilot.isIn));
});

test('the differences lead to the same room that the server has', () => {
  const stage = createStage({ plan: 'day', crowd: 16 }, { seed: 9 });
  const mia = stage.addPerson('Mia', true);
  stage.addPerson('Jonas');
  stage.send(mia, { type: 'start' });
  while (stage.room.createView().round < 1) stage.wait(1);
  const own = stage.messages.filter(({ pilotId }) => pilotId === mia).map(({ message }) => message);
  const [welcome, ...others] = own;
  assert.ok(welcome?.type === 'welcome', 'nothing comes before the room itself');
  const { room } = others.reduce((known, message) => (message.type === 'change' ? { room: applyChange(known.room, message.change) } : known), { room: welcome.room });
  const byId = (view: typeof room) => ({ ...view, pilots: [...view.pilots].sort((first, second) => first.id - second.id) });
  assert.deepEqual(byId(room), byId(stage.room.createView()));
  const largest = Math.max(...others.filter((message) => message.type === 'change').map((message) => JSON.stringify(message).length));
  assert.ok(largest < JSON.stringify(welcome.room).length);
});

test('invalid messages are ignored', () => {
  for (const text of [
    '', 'null', '[]', '{"type":"motion","motion":[1,2]}', '{"type":"motion","motion":[1,2,3,4,5,6,7,8,null]}',
    '{"type":"motion","motion":[1e9,0,0,0,0,0,0,0,0]}', '{"type":"settings","settings":{"plan":"x","crowd":1}}',
    '{"type":"settings","settings":{"plan":"day","crowd":101}}', '{"type":"profile","name":"a","look":{"color":99,"hair":0,"skin":0}}',
    '{"type":"touch","index":-1}', '{"type":"touch","index":999}', '{"type":"unknown"}',
  ]) assert.equal(readClientMessage(text), null, text);
  const profile = readClientMessage('{"type":"profile","name":"  A\\u0000\\n very long name indeed  ","look":{"color":1,"hair":0,"skin":0}}');
  assert.equal(profile?.type === 'profile' && profile.name, 'A very long name');
});
