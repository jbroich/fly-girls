import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Conductor, PIECES, getBarSeconds, getBeat, getPlaceInRecording } from '../src/client/conductor.ts';
import type { MusicMoment, PieceName } from '../src/client/conductor.ts';

const NAMES = Object.keys(PIECES) as PieceName[];

function createMoment(change: Partial<MusicMoment>): MusicMoment {
  return { isFlying: true, round: 0, isLastOneWinning: false, isHurried: false, courseTime: 0, time: 0, ...change };
}

function isWhole(count: number): boolean {
  return Math.abs(count - Math.round(count)) < 1e-6;
}

test('bass and drums come in with the start signal of every round', () => {
  for (const [round, drop] of [[0, 4], [1, 32], [2, 44], [3, 4]] as const) {
    const { name, position } = new Conductor().findCue(createMoment({ round }));
    assert.equal(name, 'race');
    assert.ok(Math.abs(position - drop * getBarSeconds('race')) < 1e-9);
  }
  assert.deepEqual(new Conductor().findCue(createMoment({ round: 3, isLastOneWinning: true })), { name: 'finale', position: 4 * getBarSeconds('finale') });
});

test('the countdown fits into the quiet bars before', () => {
  for (const [round, isLastOneWinning] of [[0, false], [1, false], [2, false], [3, true]] as const) {
    const conductor = new Conductor();
    const early = conductor.findCue(createMoment({ round, isLastOneWinning, courseTime: -7 }));
    const start = conductor.findCue(createMoment({ round, isLastOneWinning }));
    assert.ok(early.position > 0);
    assert.ok(Math.abs(start.position - early.position - 7) < 1e-9);
  }
});

test('the end of a loop goes on at its start, without losing a beat', () => {
  for (const name of NAMES) {
    const { loopStart, loopEnd } = PIECES[name];
    const bar = getBarSeconds(name);
    assert.ok(Math.abs(getPlaceInRecording({ name, position: loopEnd * bar + 0.5 }) - (loopStart * bar + 0.5)) < 1e-9);
    assert.equal(getPlaceInRecording({ name, position: 1 }), 1);
    const late = 600;
    assert.ok(getPlaceInRecording({ name, position: late }) < loopEnd * bar);
    assert.ok(isWhole((getBeat({ name, position: late }) - getBeat({ name, position: getPlaceInRecording({ name, position: late }) })) / 4));
  }
});

test('the finale takes over in the last seconds of a race, on a beat', () => {
  const conductor = new Conductor();
  assert.equal(conductor.findCue(createMoment({ courseTime: 80 })).name, 'race');
  const beat = getBarSeconds('race') / 4;
  let courseTime = 80.01;
  let cue = conductor.findCue(createMoment({ courseTime, isHurried: true }));
  while (cue.name === 'race') cue = conductor.findCue(createMoment({ courseTime: (courseTime += 0.001), isHurried: true }));
  assert.ok(courseTime - 80.01 <= beat + 0.002);
  assert.ok(courseTime % beat < 0.002);
  assert.ok(cue.position - 4 * getBarSeconds('finale') < 0.002);
  const later = conductor.findCue(createMoment({ courseTime: courseTime + 10, isHurried: true }));
  assert.ok(Math.abs(later.position - cue.position - 10) < 1e-9);
  // The next race starts with its own music again.
  conductor.findCue(createMoment({ isFlying: false }));
  assert.equal(conductor.findCue(createMoment({ courseTime: -7 })).name, 'race');
});

test('the main theme goes on after a round, with a new phrase', () => {
  const conductor = new Conductor();
  assert.deepEqual(conductor.findCue(createMoment({ isFlying: false, time: 100 })), { name: 'main', position: 0 });
  assert.equal(conductor.findCue(createMoment({ isFlying: false, time: 110 })).position, 10);
  conductor.findCue(createMoment({ courseTime: 5, time: 120 }));
  const { position } = conductor.findCue(createMoment({ isFlying: false, time: 200 }));
  assert.ok(position >= 10);
  assert.ok(isWhole(position / (4 * getBarSeconds('main'))));
});
