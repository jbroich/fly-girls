import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVELS } from '../src/shared/levels/index.ts';
import { MAX_PILOTS } from '../src/shared/protocol.ts';
import { hasMadeIt } from '../src/shared/ranking.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from './support.ts';

test('a hundred start, whoever does not make it has to leave, and one wins the flight day without anybody pressing a button', () => {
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
    for (const pilot of view.pilots) {
      const { id, isIn, rank, place } = pilot;
      if (place < view.groupSize && round < 3) assert.equal(isIn, hasMadeIt(LEVELS[view.level], pilot, view.reserve));
      if (isIn) continue;
      // Nobody gets back in, and her place stays.
      assert.equal(outBefore.get(id) ?? rank, rank);
      assert.ok(rank > view.reserve);
      outBefore.set(id, rank);
    }
    if (round < 3) stage.wait(TIMES.breakSeconds);
  }
  assert.equal(sizes[0], 100);
  // Every round costs a good part of them, but the final still has a crowd.
  for (const [round, size] of sizes.slice(1).entries()) assert.ok(size < sizes[round]! * 0.92 && size >= sizes[round]! * 0.25, sizes.join());
  assert.ok(sizes[3]! >= 4, sizes.join());

  const { pilots } = stage.room.createView();
  const champions = pilots.filter((pilot) => pilot.isChampion);
  assert.equal(champions.length, 1);
  assert.equal(champions[0]!.rank, 1);
  assert.equal(champions[0]!.points, 99);
  assert.ok(pilots.every((pilot) => pilot.points === 100 - pilot.rank));

  // The next day starts with everybody, but the evening goes on.
  stage.send(mia, { type: 'start' });
  const next = stage.room.createView();
  assert.deepEqual([LEVELS[next.level].goal, next.groupSize], ['arrive', 100]);
  assert.ok(next.pilots.every((pilot) => pilot.isIn && pilot.rank === 0));
  assert.ok(next.pilots.some((pilot) => pilot.isChampion && pilot.points === 99));
});
