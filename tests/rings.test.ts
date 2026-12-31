import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, STEP, createBody, stepBody } from '../src/shared/body.ts';
import { ISLES, RINGS, RINGS_LEVEL, RING_GOAL, RING_REACH, WELL_TOP, findIsle, getRingWait, getWellStrength, isRingThere } from '../src/shared/levels/rings.ts';
import type { ServerMessage } from '../src/shared/protocol.ts';
import { collectRings } from '../src/shared/rules/rings.ts';
import type { Pilot, Round } from '../src/shared/rules/round.ts';
import { createStage } from './support.ts';

const IDLE = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };

function createRound(ring: number, scores: number[]): { round: Round; messages: ServerMessage[] } {
  const { x, y, z } = RINGS[ring]!;
  const flying = scores.map((score, id) => ({
    view: { id, score, rank: 0, finishedAfter: null, outAfter: null, isBot: false, isOnline: true }, motion: [x, y - 0.8, z, 0, 0, 0, 0, ACTIONS.indexOf('move'), 0],
  })) as unknown as Pilot[];
  const messages: ServerMessage[] = [];
  const round = { state: RINGS_LEVEL.createState(1, 30), courseTime: 10, flying, announce: (message: ServerMessage) => messages.push(message), endWithin: () => {} } as unknown as Round;
  return { round, messages };
}

test('a ring belongs to the first one who flies through, and comes back after a while', () => {
  const { round, messages } = createRound(0, [0, 0]);
  collectRings(round);
  assert.deepEqual(round.flying.map(({ view }) => view.score), [1, 0]);
  assert.deepEqual(messages, [{ type: 'touch', index: 0, courseTime: 10 }]);
  const wait = getRingWait(0, 10, round.state);
  assert.ok(wait > 1 && wait < 15);
  assert.ok(!isRingThere(0, 10 + wait - 0.1, round.state));
  assert.ok(isRingThere(0, 10 + wait + 0.1, round.state));
  round.courseTime = 10 + wait + 0.1;
  collectRings(round);
  assert.equal(round.flying[0]!.view.score, 2);
});

test('rings high up count twice, and with enough of them a pilot is through', () => {
  const high = RINGS.findIndex(({ worth }) => worth === 2);
  assert.ok(RINGS[high]!.y > 5);
  const { round, messages } = createRound(high, [RING_GOAL - 1]);
  collectRings(round);
  const { score, finishedAfter, rank } = round.flying[0]!.view;
  assert.deepEqual([score, finishedAfter, rank], [RING_GOAL, 10, 1]);
  assert.ok(messages.some((message) => message.type === 'news' && message.about === 'finish'));
  assert.equal(new Set(RINGS.map(({ x, y, z }) => [x, y, z].map((share) => share.toFixed(1)).join())).size, RINGS.length);
});

test('the wind in the middle lifts pilots to the high rings, but takes breaks', () => {
  const state = RINGS_LEVEL.createState(1, 30);
  const strengths = Array.from({ length: 600 }, (_, tick) => getWellStrength(tick / 10));
  assert.ok(strengths.some((strength) => strength === 1) && strengths.some((strength) => strength === 0));
  let blows = 5;
  while (getWellStrength(blows) > 0) blows += 0.05;
  while (getWellStrength(blows) === 0) blows += 0.05;
  const body = createBody(RINGS_LEVEL, state, 0);
  body.position = { x: 0, y: ISLES[0]!.top, z: 0 };
  let highest = 0;
  for (let time = blows; time < blows + 3; time += STEP) {
    stepBody(RINGS_LEVEL, body, IDLE, time, state, []);
    highest = Math.max(highest, body.position.y);
  }
  assert.ok(highest > WELL_TOP - 2.5, `only up to ${highest}`);
});

test('some of a group collect enough rings in time and some do not', () => {
  const stage = createStage({ plan: 'rings', crowd: 40 }, { seed: 2 });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  for (let second = 0; second < 90 && stage.room.getPhase() !== 'results'; second++) stage.wait(1);
  const { pilots, reserve } = stage.room.createView();
  const through = pilots.filter(({ finishedAfter }) => finishedAfter !== null);
  assert.ok(through.length > 40 * 0.3 && through.length < 40 * 0.85, `${through.length} of 40`);
  assert.ok(through.every(({ score }) => score === RING_GOAL) && pilots.every((pilot) => through.includes(pilot) || pilot.score < RING_GOAL));
  // Whoever is not through is ranked by her rings.
  const missing = pilots.filter((pilot) => !through.includes(pilot)).sort((first, second) => first.rank - second.rank);
  for (const [index, { score }] of missing.slice(1).entries()) assert.ok(score <= missing[index]!.score);
  assert.ok(reserve <= through.length);
});

test('a ring over an isle takes one jump on the spot, but nobody has it while she only runs below', () => {
  const state = RINGS_LEVEL.createState(1, 30);
  for (const { x, y, z, from } of RINGS.filter(({ kind }) => kind === 'hop')) {
    const body = createBody(RINGS_LEVEL, state, 0);
    body.position = { x, y: ISLES[from]!.top, z };
    let nearest = Infinity;
    for (let time = 5; time < 6; time += STEP) {
      stepBody(RINGS_LEVEL, body, { ...IDLE, jump: time > 5.1 && time < 5.4 }, time, state, []);
      nearest = Math.min(nearest, Math.abs(body.position.y + 0.8 - y));
    }
    assert.ok(nearest < RING_REACH - 0.8, `misses it by ${nearest}`);
    assert.ok(y - ISLES[from]!.top - 0.8 > RING_REACH + 0.3);
  }
});

test('a jump off an isle along the arrows leads through the ring and onto the next isle, also if it is a bit crooked', () => {
  const state = RINGS_LEVEL.createState(1, 30);
  for (const { kind, x, y, z, from, to } of RINGS) {
    if (kind !== 'gap' && kind !== 'side') continue;
    for (const [start, end] of [[from, to], [to, from]] as const) {
      const here = ISLES[start]!;
      const length = Math.hypot(x - here.x, z - here.z);
      const [wayX, wayZ] = [(x - here.x) / length, (z - here.z) / length];
      for (const beside of [-0.8, 0, 0.8]) {
        const body = createBody(RINGS_LEVEL, state, 0);
        const runUp = here.radius - 2.2;
        body.position = { x: here.x + wayX * runUp - wayZ * beside, y: here.top, z: here.z + wayZ * runUp + wayX * beside };
        let nearest = Infinity;
        for (let time = 5; time < 7; time += STEP) {
          const isAtEdge = Math.hypot(body.position.x - here.x, body.position.z - here.z) > here.radius - 0.5;
          // Holds the button, which also opens her wings.
          stepBody(RINGS_LEVEL, body, { ...IDLE, moveX: wayX, moveZ: wayZ, jump: isAtEdge || !body.isGrounded }, time, state, []);
          nearest = Math.min(nearest, Math.hypot(body.position.x - x, body.position.y + 0.8 - y, body.position.z - z));
          if (body.isGrounded && findIsle(body.position) === end) break;
        }
        assert.ok(nearest < RING_REACH, `${kind} ${start}-${end}, ${beside} beside: misses it by ${nearest}`);
        assert.equal(findIsle(body.position), end, `${kind} ${start}-${end}, ${beside} beside: does not arrive`);
      }
    }
  }
});
