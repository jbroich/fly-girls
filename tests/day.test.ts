import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PILOTS } from '../src/shared/protocol.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from './support.ts';

test('a hundred start, after every round a part has to leave, and one wins the flight day', () => {
  const stage = createStage({ plan: 'day', crowd: MAX_PILOTS }, { seed: 3 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  const sizes: number[] = [];
  const outBefore = new Map<number, number>();
  for (let round = 0; round < 4; round++) {
    stage.wait(TIMES.countdownSeconds + 0.5);
    const during = stage.room.createView();
    assert.equal(during.phase, 'running');
    assert.equal(during.pilots.filter((pilot) => pilot.isIn).length, during.groupSize);
    sizes.push(during.groupSize);
    for (let second = 0; second < 200 && stage.room.getPhase() !== 'results'; second++) stage.wait(1);
    const view = stage.room.createView();
    assert.equal(view.phase, 'results');
    assert.equal(view.isDayOver, round === 3);
    assert.equal(view.nextAt === null, round === 3);
    for (const { id, isIn, rank } of view.pilots) {
      if (isIn) continue;
      // Nobody gets back in, and her place stays.
      assert.equal(outBefore.get(id) ?? rank, rank);
      assert.ok(rank > view.quota);
      outBefore.set(id, rank);
    }
    if (round < 3) stage.wait(TIMES.breakSeconds);
  }
  assert.deepEqual(sizes, [100, 60, 36, 20]);

  const { pilots } = stage.room.createView();
  const champions = pilots.filter((pilot) => pilot.isChampion);
  assert.equal(champions.length, 1);
  assert.equal(champions[0]!.rank, 1);
  assert.equal(champions[0]!.points, 99);
  assert.ok(pilots.every((pilot) => pilot.points === 100 - pilot.rank));

  // The next day starts with everybody, but the evening goes on.
  stage.send(mia, { type: 'start' });
  const next = stage.room.createView();
  assert.deepEqual([next.level, next.groupSize], ['morning', 100]);
  assert.ok(next.pilots.every((pilot) => pilot.isIn && pilot.rank === 0));
  assert.ok(next.pilots.some((pilot) => pilot.isChampion && pilot.points === 99));
});
