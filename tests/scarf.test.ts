import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVELS } from '../src/shared/levels/index.ts';
import type { Motion } from '../src/shared/protocol.ts';
import { getReserve, hasMadeIt } from '../src/shared/ranking.ts';
import type { Pilot, Round } from '../src/shared/rules/round.ts';
import { countScarves, handOutScarves, passScarves } from '../src/shared/rules/scarf.ts';
import { ACTIONS } from '../src/shared/body.ts';
import { createStage } from './support.ts';

/** Looks to -z like everybody at first. */
function createPilot(id: number, x: number, z: number, action: (typeof ACTIONS)[number] = 'move', score = 0): Pilot {
  const motion: Motion = [x, 0, z, 0, 0, 0, 0, ACTIONS.indexOf(action), 0] as unknown as Motion;
  return { view: { id, score, outAfter: null, finishedAfter: null }, motion, safeUntil: -1 } as unknown as Pilot;
}

function judge(flying: Pilot[], courseTime = 10): number[] {
  passScarves({ flying, courseTime } as unknown as Round);
  return flying.map(({ view }) => view.score);
}

test('there are fewer scarves than pilots, but more than the reserve', () => {
  for (const [groupSize, count] of [[2, 1], [3, 2], [10, 5], [14, 7], [60, 28], [100, 46]] as const) {
    assert.equal(countScarves(groupSize), count);
    if (groupSize > 4) assert.ok(count > getReserve(LEVELS.scarf, false, groupSize), `${groupSize} pilots`);
    const flying = Array.from({ length: groupSize }, (_, id) => createPilot(id, id, 0));
    handOutScarves(flying);
    assert.equal(flying.filter(({ view }) => view.score === 1).length, count);
  }
});

test('a shove takes the scarf of whoever is in front of the arms', () => {
  assert.deepEqual(judge([createPilot(1, 0, 0, 'shove'), createPilot(2, 0.2, -1.4, 'move', 1)]), [1, 0]);
  assert.deepEqual(judge([createPilot(1, 0, 0, 'move'), createPilot(2, 0.2, -1.4, 'move', 1)]), [0, 1], 'only standing there');
  assert.deepEqual(judge([createPilot(1, 0, 0, 'shove'), createPilot(2, 0, 1.4, 'move', 1)]), [0, 1], 'behind her');
  assert.deepEqual(judge([createPilot(1, 0, 0, 'shove'), createPilot(2, 0, -3, 'move', 1)]), [0, 1], 'too far away');
  assert.deepEqual(judge([createPilot(1, 0, 0, 'shove', 1), createPilot(2, 0, -1.4, 'move', 1)]), [1, 1], 'nobody wears two');
});

test('a fresh scarf is safe for a moment, so that the thief can get away', () => {
  const [thief, victim] = [createPilot(1, 0, 0, 'shove'), createPilot(2, 0, -1.4, 'move', 1)];
  assert.deepEqual(judge([thief, victim]), [1, 0]);
  // Now the other way round
  const revenge = (courseTime: number): number[] => {
    thief.motion = createPilot(1, 0, 0).motion;
    victim.motion = createPilot(2, 0, 1.4, 'shove').motion;
    return judge([thief, victim], courseTime);
  };
  assert.deepEqual(revenge(11), [1, 0]);
  assert.deepEqual(revenge(12), [0, 1]);
});

test('whoever falls loses the scarf to the closest one without', () => {
  assert.deepEqual(judge([createPilot(1, 9, 0, 'respawn', 1), createPilot(2, 0, 0), createPilot(3, 6, 0), createPilot(4, 8, 0, 'move', 1)]), [0, 0, 1, 1]);
  assert.deepEqual(judge([createPilot(1, 9, 0, 'respawn', 1), createPilot(2, 0, 0, 'move', 1)]), [1, 1], 'nobody could take it');
});

test('scarves change their owners all the time, none gets lost, and in the end those with one get further', () => {
  const stage = createStage({ plan: 'scarf', crowd: 40 }, { seed: 6 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  let before = '';
  let changes = 0;
  for (let step = 0; step < 1500 && stage.room.getPhase() !== 'results'; step++) {
    stage.wait(0.05);
    const { pilots, phase } = stage.room.createView();
    if (phase !== 'running') continue;
    assert.equal(pilots.reduce((sum, { score }) => sum + score, 0), countScarves(40));
    const owners = pilots.filter(({ score }) => score > 0).map(({ id }) => id).join();
    if (before && owners !== before) changes++;
    before = owners;
  }
  const { pilots, phase, reserve } = stage.room.createView();
  assert.equal(phase, 'results');
  assert.ok(changes > 60, `${changes} changes`);
  assert.equal(pilots.filter((pilot) => hasMadeIt(LEVELS.scarf, pilot, reserve)).length, countScarves(40));
});
