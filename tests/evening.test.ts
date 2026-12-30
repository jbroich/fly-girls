import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS } from '../src/shared/body.ts';
import type { Action } from '../src/shared/body.ts';
import type { Parcel } from '../src/shared/level.ts';
import { EVENING_LEVEL, countParcels, getBeamAngle, getMailboxPosition, getOpenMailbox, getParcelWorth } from '../src/shared/levels/evening.ts';
import type { Motion } from '../src/shared/protocol.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from './support.ts';

/** Two people on the square, and what everybody knows about the parcels. */
function createTown() {
  const stage = createStage({ plan: 'evening', crowd: 0 }, { seed: 4 });
  const mia = stage.addPerson('Mia', true);
  const jonas = stage.addPerson('Jonas');
  stage.send(mia, { type: 'start' });
  const { seed, groupSize } = stage.room.createView();
  const state = EVENING_LEVEL.createState(seed, groupSize);
  stage.wait(TIMES.countdownSeconds + 0.1);
  const places = new Map<number, Motion>();
  /** Walks in steps that the room believes. */
  const walk = (pilotId: number, x: number, z: number): void => {
    const [fromX, , fromZ] = places.get(pilotId) ?? [EVENING_LEVEL.getSpawn(0, getView(pilotId).place, state).x, 0, EVENING_LEVEL.getSpawn(0, getView(pilotId).place, state).z];
    const steps = Math.ceil(Math.hypot(x - fromX!, z - fromZ!) / 0.4);
    for (let step = 1; step <= steps; step++) {
      places.set(pilotId, [fromX! + ((x - fromX!) * step) / steps, 0, fromZ! + ((z - fromZ!) * step) / steps, 0, 0, 0, 0, 0, 1]);
      stage.wait(0.05, () => stage.send(pilotId, { type: 'motion', motion: places.get(pilotId)! }));
    }
  };
  const act = (pilotId: number, action: Action): void => {
    const motion = [...places.get(pilotId)!] as Motion;
    motion[7] = ACTIONS.indexOf(action);
    stage.send(pilotId, { type: 'motion', motion });
    stage.wait(0.05);
  };
  const getView = (pilotId: number) => stage.room.createView().pilots.find((pilot) => pilot.id === pilotId)!;
  const getParcels = (): Parcel[] => stage.messages.flatMap(({ message }) => (message.type === 'state' && message.change.parcels ? [message.change.parcels] : [])).at(-1) ?? state.parcels;
  return { stage, mia, jonas, state, walk, act, getView, getParcels };
}

test('a parcel is picked up, delivered at the open mailbox and counts', () => {
  const { stage, mia, state, walk, getView, getParcels } = createTown();
  const parcel = getParcels()[0]!;
  walk(mia, parcel.x, parcel.z);
  assert.equal(getParcels()[0]!.holder, mia);
  const closed = getMailboxPosition((getOpenMailbox(stage.room.getCourseTime(), state) + 1) % 4);
  // Straight through the air would not work for a real pilot, the room only cares about the place.
  walk(mia, closed.x * 0.5, closed.z * 0.5);
  assert.equal(getView(mia).score, 0);
  for (let attempt = 0; attempt < 6 && getView(mia).score === 0; attempt++) {
    const open = getMailboxPosition(getOpenMailbox(stage.room.getCourseTime() + 2, state));
    walk(mia, open.x, open.z);
  }
  assert.equal(getView(mia).score, getParcelWorth({ ...parcel, isBig: false }));
  assert.equal(getParcels().length, countParcels(2));
  assert.ok(getParcels()[0]!.freeAt > stage.room.getCourseTime(), 'the next one comes by parachute');
});

test('a shove makes the carrier drop her parcel, and the other one can take it', () => {
  const { stage, mia, jonas, walk, act, getParcels } = createTown();
  const parcel = { ...getParcels()[0]! };
  walk(mia, parcel.x, parcel.z);
  walk(jonas, parcel.x + 0.6, parcel.z);
  assert.equal(getParcels()[0]!.holder, mia);
  act(mia, 'stagger');
  const dropped = { ...getParcels()[0]! };
  assert.equal(dropped.holder, 0);
  assert.ok(Math.hypot(dropped.x - parcel.x, dropped.z - parcel.z) < 1.5, 'it stays where it can be stolen');
  walk(jonas, dropped.x, dropped.z);
  stage.wait(0.3);
  assert.equal(getParcels()[0]!.holder, jonas);
});

test('whoever falls with a parcel loses it to the square', () => {
  const { stage, mia, walk, getParcels } = createTown();
  const parcel = getParcels()[0]!;
  walk(mia, parcel.x, parcel.z);
  stage.send(mia, { type: 'motion', motion: [parcel.x, -5, parcel.z, 0, 0, 0, 0, 0, 0] });
  stage.wait(0.05);
  assert.equal(getParcels()[0]!.holder, 0);
  assert.ok(Math.hypot(getParcels()[0]!.x, getParcels()[0]!.z) < 6);
});

test('the beam points at the open mailbox and turns to the next one in time', () => {
  const state = EVENING_LEVEL.createState(9, 12);
  let changes = 0;
  for (let time = 0; time < EVENING_LEVEL.seconds; time += 0.5) {
    const open = getMailboxPosition(getOpenMailbox(time, state));
    if (getOpenMailbox(time + 0.5, state) !== getOpenMailbox(time, state)) changes++;
    if (time % 13 > 9.5) continue;
    const angle = getBeamAngle(time, state);
    assert.ok(Math.hypot(Math.sin(angle) - open.x / Math.hypot(open.x, open.z), Math.cos(angle) - open.z / Math.hypot(open.x, open.z)) < 0.01, `at ${time}`);
  }
  assert.ok(changes >= 7);
});

for (const crowd of [3, 16]) {
  test(`bots deliver parcels with ${crowd} pilots, and nobody can take all of them`, () => {
    const stage = createStage({ plan: 'evening', crowd }, { seed: crowd });
    stage.send(stage.addPerson('Mia', true), { type: 'start' });
    stage.wait(TIMES.countdownSeconds + EVENING_LEVEL.seconds + 0.2);
    const { phase, pilots } = stage.room.createView();
    assert.equal(phase, 'results');
    const total = pilots.reduce((sum, pilot) => sum + pilot.score, 0);
    assert.ok(total >= 12, `${total} points`);
    if (crowd > 8) assert.ok(Math.max(...pilots.map((pilot) => pilot.score)) < total * 0.4);
  });
}
