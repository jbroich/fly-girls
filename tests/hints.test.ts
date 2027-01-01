import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HintReader } from '../src/client/ui/hints.ts';

test('a hint goes away once it has been read, also if the pilot stays where she is', () => {
  const reader = new HintReader();
  assert.equal(reader.read('Jump', '1', 3), 'Jump');
  assert.equal(reader.read('Jump', '1', 7), 'Jump');
  for (let courseTime = 8; courseTime < 23; courseTime++) assert.equal(reader.read('Jump', '1', courseTime), '');
});

test('whoever is stuck gets to read it again', () => {
  const reader = new HintReader();
  reader.read('Jump', '1', 3);
  assert.equal(reader.read('Jump', '1', 24), 'Jump');
  assert.equal(reader.read('Jump', '1', 30), '');
});

test('the next place has its own hint, and a new round starts from the beginning', () => {
  const reader = new HintReader();
  reader.read('Jump', '1', 3);
  assert.equal(reader.read('Duck', '1', 10), 'Duck');
  assert.equal(reader.read('', '1', 11), '');
  assert.equal(reader.read('Jump', '1', 12), '');
  assert.equal(reader.read('Jump', '2', 1), 'Jump');
});
