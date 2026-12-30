import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS } from '../src/shared/body.ts';
import type { Motion } from '../src/shared/protocol.ts';
import { decodeMotions, encodeMotions } from '../src/shared/wire.ts';
import type { Motions } from '../src/shared/wire.ts';

test('movements arrive as they were sent, and are much shorter than text', () => {
  const motions = Array.from({ length: 100 }, (_, index): [number, ...Motion] => [
    index * 37, index - 50, index * 0.07 - 11, -index * 2.17, index * 0.1 - 5, -24, 13.9, index * 0.2 - 10, index % ACTIONS.length, index % 2,
  ]);
  const message: Motions = { type: 'motions', now: 1_767_000_123_456.5, motions };
  const bytes = encodeMotions(message);
  const arrived = decodeMotions(bytes.buffer);
  assert.equal(arrived.now, message.now);
  assert.equal(arrived.motions.length, 100);
  arrived.motions.forEach((moved, index) => {
    const [id, x, y, z, velocityX, velocityY, velocityZ, facing, action, isGrounded] = moved;
    const sent = motions[index]!;
    assert.deepEqual([id, action, isGrounded], [sent[0], sent[8], sent[9]]);
    [x, y, z].forEach((place, axis) => assert.ok(Math.abs(place - sent[axis + 1]!) < 0.006));
    [velocityX, velocityY, velocityZ].forEach((speed, axis) => assert.ok(Math.abs(speed - sent[axis + 4]!) < 0.11));
    const turn = facing - sent[7]!;
    assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.001);
  });
  assert.ok(bytes.length * 4 < JSON.stringify(message).length);
});

test('nobody in the air means a short message', () => {
  assert.deepEqual(decodeMotions(encodeMotions({ type: 'motions', now: 5, motions: [] }).buffer), { type: 'motions', now: 5, motions: [] });
});
