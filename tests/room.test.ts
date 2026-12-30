import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS } from '../src/shared/body.ts';
import { FINISH_DISTANCE, MORNING_LEVEL, RAMP_END, RAMP_HEIGHT } from '../src/shared/levels/morning.ts';
import { MAX_PILOTS, readClientMessage } from '../src/shared/protocol.ts';
import type { Motion } from '../src/shared/protocol.ts';
import { getFeathers } from '../src/shared/ranking.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from './support.ts';

const at = (x: number, y: number, z: number, action = 'move'): Motion => [x, y, z, 0, 0, 0, 0, ACTIONS.findIndex((name) => name === action), 1];

for (const crowd of [2, 5, 12, 24]) {
  test(`the race can be finished with ${crowd} pilots`, () => {
    // One person who only watches, the others are bots.
    const stage = createStage({ plan: 'morning', crowd }, { seed: crowd });
    stage.send(stage.addPerson('Mia', true), { type: 'start' });
    stage.wait(TIMES.countdownSeconds + MORNING_LEVEL.seconds + 1);
    const view = stage.room.createView();
    assert.equal(view.phase, 'results');
    const bots = view.pilots.filter((pilot) => pilot.isBot);
    assert.equal(bots.length, crowd - 1);
    const arrived = bots.filter((pilot) => pilot.finishedAfter !== null).length;
    assert.ok(arrived >= Math.ceil(bots.length * 0.6), `${arrived} of ${bots.length} arrived`);
    assert.ok(bots.every((pilot) => pilot.finishedAfter === null || pilot.finishedAfter > 23));
  });
}

test('a flight day has three rounds that follow by themselves, and one champion at the end', () => {
  const stage = createStage({ plan: 'day', crowd: 16 }, { seed: 3 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  const levels: string[] = [];
  let gained = 0;
  for (let round = 0; round < 3; round++) {
    stage.wait(TIMES.countdownSeconds + 1);
    const during = stage.room.createView();
    levels.push(during.level);
    // The best so far have a second try in the final.
    const spares = during.pilots.filter((pilot) => pilot.spares > 0);
    assert.equal(spares.length, round === 2 ? 2 : 0);
    if (round === 2) {
      const most = Math.max(...during.pilots.map((pilot) => pilot.feathers));
      assert.ok(spares.some((pilot) => pilot.feathers === most));
    }
    for (let second = 0; second < 170 && stage.room.getPhase() !== 'results'; second++) stage.wait(1);
    const view = stage.room.createView();
    assert.equal(view.isDayOver, round === 2);
    assert.equal(view.nextAt === null, round === 2);
    gained += view.pilots.find((pilot) => pilot.id === mia)!.gained;
    const best = view.pilots.find((pilot) => pilot.rank === 1)!;
    assert.equal(best.gained, getFeathers(1, round === 2));
    if (round < 2) stage.wait(TIMES.breakSeconds);
  }
  assert.deepEqual(levels, ['morning', 'evening', 'storm']);
  const view = stage.room.createView();
  assert.equal(view.runCount, 3);
  const champions = view.pilots.filter((pilot) => pilot.isChampion);
  assert.equal(champions.length, 1);
  assert.equal(champions[0]!.feathers, Math.max(...view.pilots.map((pilot) => pilot.feathers)));
  assert.equal(view.pilots.find((pilot) => pilot.id === mia)!.feathers, gained);

  // The next day starts from zero, but the evening goes on.
  stage.send(mia, { type: 'start' });
  const next = stage.room.createView();
  assert.equal(next.level, 'morning');
  assert.ok(next.pilots.every((pilot) => pilot.feathers === 0));
  assert.equal(next.pilots.find((pilot) => pilot.id === mia)!.points, gained);
  assert.ok(next.pilots.some((pilot) => pilot.isChampion));
});

test('during a flight day, settings stay and nobody has to wait for the host', () => {
  const stage = createStage({ plan: 'day', crowd: 4 }, { seed: 2 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  while (stage.room.getPhase() !== 'results') stage.wait(1);
  stage.send(mia, { type: 'settings', settings: { plan: 'storm', crowd: 24 } });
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
  stage.send(mia, { type: 'motion', motion: at(0, RAMP_HEIGHT, -FINISH_DISTANCE - 1) });
  assert.equal(getMia().finishedAfter, null);

  let distance = 0;
  stage.wait(32, () => {
    distance += 0.25;
    stage.send(mia, { type: 'motion', motion: at(0, distance > RAMP_END ? RAMP_HEIGHT : 0, -distance) });
  });
  assert.equal(getMia().checkpointIndex, MORNING_LEVEL.checkpoints.length - 1);
  assert.ok(getMia().finishedAfter! > 25);
  stage.room.disconnectPilot(jonas);
  stage.wait(26);
  assert.equal(stage.room.getPhase(), 'results');
  assert.equal(getMia().rank, 1);
  assert.equal(getMia().points, getFeathers(1, false));
  assert.equal(stage.room.createView().pilots.find((pilot) => pilot.id === jonas)!.gained, 0, 'whoever is not there gets nothing');
});

test('once only bots are missing, nobody waits for long', () => {
  const stage = createStage({ plan: 'morning', crowd: 12 }, { seed: 5 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  let distance = 0;
  let arrivedAt = 0;
  for (let step = 0; step < 4000 && stage.room.getPhase() !== 'results'; step++) {
    stage.wait(0.05);
    if (stage.room.getPhase() !== 'running') continue;
    distance = Math.min(FINISH_DISTANCE + 2, distance + 0.45);
    stage.send(mia, { type: 'motion', motion: at(0, distance > RAMP_END ? RAMP_HEIGHT : 0, -distance) });
    if (arrivedAt === 0 && distance > FINISH_DISTANCE + 1) arrivedAt = stage.room.getCourseTime();
  }
  assert.ok(stage.room.getCourseTime() - arrivedAt < 10);
});

test('invalid messages are ignored', () => {
  for (const text of [
    '', 'null', '[]', '{"type":"motion","motion":[1,2]}', '{"type":"motion","motion":[1,2,3,4,5,6,7,8,null]}',
    '{"type":"motion","motion":[1e9,0,0,0,0,0,0,0,0]}', '{"type":"settings","settings":{"plan":"x","crowd":1}}',
    '{"type":"settings","settings":{"plan":"day","crowd":50}}', '{"type":"profile","name":"a","look":{"color":99,"hair":0,"skin":0}}',
    '{"type":"cushion","index":-1}', '{"type":"unknown"}',
  ]) assert.equal(readClientMessage(text), null, text);
  const profile = readClientMessage('{"type":"profile","name":"  A\\u0000\\n very long name indeed  ","look":{"color":1,"hair":0,"skin":0}}');
  assert.equal(profile?.type === 'profile' && profile.name, 'A very long name');
});
