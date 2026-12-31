import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALARM_LEVEL, WAVES, getWave } from '../src/shared/levels/alarm.ts';
import { TIMES } from '../src/shared/room.ts';
import { countClocks } from '../src/shared/rules/alarm.ts';
import { createStage } from './support.ts';

test('some get a clock, and whoever still has one when it rings is out', () => {
  const stage = createStage({ plan: 'alarm', crowd: 30 }, { seed: 2 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  stage.wait(TIMES.countdownSeconds + 1);
  const count = (): { clocks: number; left: number } => {
    const flying = stage.room.createView().pilots.filter(({ outAfter }) => outAfter === null);
    return { clocks: flying.filter(({ score }) => score > 0).length, left: flying.length };
  };
  let { left } = count();
  assert.equal(count().clocks, 0);
  for (const { from, rings } of WAVES) {
    stage.wait(from + 1 - stage.room.getCourseTime());
    const expected = countClocks(left);
    assert.deepEqual(count(), { clocks: expected, left }, 'nobody leaves before it rings');
    stage.wait(rings - 0.3 - stage.room.getCourseTime());
    assert.deepEqual(count(), { clocks: expected, left }, 'a clock is passed on, not lost');
    stage.wait(0.8);
    left -= expected;
    if (stage.room.getPhase() === 'running') assert.deepEqual(count(), { clocks: 0, left });
  }
  stage.wait(5);
  const { phase, pilots } = stage.room.createView();
  assert.equal(phase, 'results');
  assert.ok(pilots.every(({ isIn, outAfter }) => isIn === (outAfter === null)));
});

test('touching somebody passes the clock on, and it does not come straight back', () => {
  const stage = createStage({ plan: 'alarm', crowd: 2 }, { seed: 4 });
  const [mia, ida] = [stage.addPerson('Mia', true), stage.addPerson('Ida', false)];
  stage.send(mia, { type: 'start' });
  stage.wait(TIMES.countdownSeconds + WAVES[0]!.from + 0.2);
  const findHolder = (): number => stage.room.createView().pilots.find(({ score }) => score > 0)!.id;
  const holder = findHolder();
  const other = holder === mia ? ida : mia;
  const { place } = stage.room.createView().pilots.find(({ id }) => id === holder)!;
  const { x, z } = ALARM_LEVEL.getSpawn(0, place, ALARM_LEVEL.createState(1, 2));
  // In small steps, because nobody can be everywhere at once
  const from = ALARM_LEVEL.getSpawn(0, 1 - place, ALARM_LEVEL.createState(1, 2));
  for (let step = 1; step <= 60; step++) {
    const share = Math.min(1, step / 50);
    stage.send(other, { type: 'motion', motion: [from.x + (x + 0.9 - from.x) * share, 0, from.z + (z - from.z) * share, 0, 0, 0, 0, 0, 1] });
    stage.wait(0.05);
    if (findHolder() !== holder) break;
  }
  assert.equal(findHolder(), other, 'caught');
  stage.wait(1.2);
  assert.equal(findHolder(), other, 'the other one has a moment to run away');
  stage.wait(1.5);
  assert.equal(findHolder(), holder, 'and then it can come back');
});

test('there is a pause after every ringing, and whoever has a clock is a little faster', () => {
  for (const [index, { from, rings }] of WAVES.entries()) {
    assert.ok(rings - from >= 5.5 && from - (WAVES[index - 1]?.rings ?? 0) >= 2);
    assert.equal(getWave((from + rings) / 2), WAVES[index]);
    assert.equal(getWave(rings + 0.5), null);
  }
  assert.ok(WAVES.at(-1)!.rings < ALARM_LEVEL.seconds);
  assert.ok(ALARM_LEVEL.getPace!(1) > 1.1 && ALARM_LEVEL.getPace!(1) < 1.3 && ALARM_LEVEL.getPace!(0) === 1);
});
