import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LevelState } from '../src/shared/level.ts';
import { HEAD_RADIUS, LAST_GROWING, SNAKE_COUNT, SNAKE_LEVEL, SNAKE_SECONDS, TILE, TILES, WARNING_SECONDS, countSnakes, findTile, getGoneAge, getSnake, isTileSafe, isTileUsed } from '../src/shared/levels/snake.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from './support.ts';

/** What a browser knows: only what the room has announced. */
function playRound(crowd: number, seed: number, onTick: (courseTime: number, state: LevelState, bites: readonly { index: number; courseTime: number }[]) => void): void {
  const stage = createStage({ plan: 'snake', crowd }, { seed });
  const mia = stage.addPerson('Mia', true);
  stage.send(mia, { type: 'start' });
  const { seed: levelSeed, groupSize } = stage.room.createView();
  const state = SNAKE_LEVEL.createState(levelSeed, groupSize);
  stage.wait(TIMES.countdownSeconds);
  while (stage.room.getPhase() === 'running' && stage.room.getCourseTime() < SNAKE_SECONDS - 1) {
    stage.messages.length = 0;
    stage.wait(0.05);
    const bites = stage.messages.flatMap(({ message }) => (message.type === 'touch' ? [message] : []));
    for (const { index, courseTime } of bites) state.touches[index] = courseTime;
    onTick(stage.room.getCourseTime(), state, bites);
  }
}

test('every bite is announced long enough before, and no tile is eaten twice at once', () => {
  let count = 0;
  playRound(30, 3, (now, state, bites) => {
    for (const { index, courseTime } of bites) {
      count++;
      assert.ok(courseTime - now > WARNING_SECONDS * 0.6, `${courseTime - now} seconds before`);
      assert.ok(isTileUsed(index % TILES.length, state.groupSize));
      assert.ok(getGoneAge(index % TILES.length, now, state) < 0, 'it is still there');
    }
  });
  assert.ok(count > 100, `${count} bites`);
});

test('a snake moves without jumps, and its parts stay together', () => {
  const last = new Map<number, { x: number; y: number; z: number }>();
  playRound(12, 5, (now, state) => {
    for (let snake = 0; snake < SNAKE_COUNT; snake++) {
      const shape = getSnake(snake, now, state);
      assert.equal(shape === null || snake < countSnakes(state.groupSize), true);
      if (!shape) continue;
      const { position } = shape.head;
      const before = last.get(snake);
      if (before && position.y > -1) assert.ok(Math.hypot(position.x - before.x, position.z - before.z) < 0.9, `at ${now}`);
      last.set(snake, position);
      let ahead = position;
      for (const part of shape.segments) {
        assert.ok(Math.hypot(part.position.x - ahead.x, part.position.y - ahead.y, part.position.z - ahead.z) < HEAD_RADIUS + 1.6);
        ahead = part.position;
      }
    }
  });
});

test('in the beginning the floor grows back, and in the end nothing of it is left', () => {
  const state = SNAKE_LEVEL.createState(1, 12);
  const tile = findTile(0, 0);
  state.touches[tile] = 5;
  assert.deepEqual([4, 6, 13, 15].map((time) => isTileSafe(tile, time, state)), [true, false, false, true]);
  state.touches[TILES.length + tile] = LAST_GROWING + 1;
  assert.deepEqual([LAST_GROWING, LAST_GROWING + 2, LAST_GROWING + 12].map((time) => isTileSafe(tile, time, state)), [true, false, false]);
  const untouched = SNAKE_LEVEL.createState(2, 100);
  assert.ok(TILES.every((_, index) => isTileSafe(index, 30, untouched)));
  assert.ok(TILES.every((_, index) => !isTileSafe(index, SNAKE_SECONDS - 2, untouched)));
});

test('everybody has a tile, also those who only watch', () => {
  for (const groupSize of [1, 4, 12, 40, 100]) {
    const state = SNAKE_LEVEL.createState(1, groupSize);
    for (let place = 0; place < 100; place++) {
      const { x, z } = SNAKE_LEVEL.getSpawn(0, place, state);
      assert.ok(isTileUsed(findTile(x, z), groupSize), `place ${place} of ${groupSize}`);
      assert.ok(Math.hypot(x, z) < TILE * 9);
    }
  }
});
