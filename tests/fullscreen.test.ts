import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FullScreen, isMeantForGame } from '../src/client/fullscreen.ts';
import type { Display } from '../src/client/fullscreen.ts';

interface Setting {
  fullScreen: FullScreen;
  choices: boolean[];
  countRequests(): number;
  isFull(): boolean;
  /** What Escape, a gesture or the system does, without asking the page. */
  leaveFromOutside(): void;
  refuseNext(): void;
}

function createSetting({ isAvailable = true, isWindowed = false } = {}): Setting {
  let isFull = false;
  let requests = 0;
  let isRefusing = false;
  const choices: boolean[] = [];
  const change = (next: boolean): void => {
    isFull = next;
    fullScreen.noticeChange();
  };
  const display: Display = {
    isAvailable,
    isFull: () => isFull,
    async enter() {
      requests++;
      await Promise.resolve();
      if (isRefusing) {
        isRefusing = false;
        throw new TypeError('Not allowed');
      }
      change(true);
    },
    async leave() {
      change(false);
    },
  };
  const fullScreen = new FullScreen(display, isWindowed, (choice) => choices.push(choice));
  return { fullScreen, choices, countRequests: () => requests, isFull: () => isFull, leaveFromOutside: () => change(false), refuseNext: () => (isRefusing = true) };
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test('the first touch takes the whole screen, and only once', async () => {
  const { fullScreen, isFull, countRequests } = createSetting();
  fullScreen.enterByItself();
  fullScreen.enterByItself();
  await settle();
  fullScreen.enterByItself();
  assert.ok(isFull());
  assert.equal(countRequests(), 1);
});

test('whoever leaves with Escape stays outside until a new flight day', async () => {
  const { fullScreen, isFull, leaveFromOutside, choices } = createSetting();
  fullScreen.enterByItself();
  await settle();
  leaveFromOutside();
  fullScreen.enterByItself();
  await settle();
  assert.ok(!isFull());
  fullScreen.forgetLeaving();
  fullScreen.enterByItself();
  await settle();
  assert.ok(isFull());
  assert.deepEqual(choices, [], 'Escape is no choice for the next visit');
});

test('the button decides for good', async () => {
  const { fullScreen, isFull, choices } = createSetting();
  fullScreen.enterByItself();
  await settle();
  await fullScreen.toggle();
  fullScreen.forgetLeaving();
  fullScreen.enterByItself();
  await settle();
  assert.ok(!isFull());
  await fullScreen.toggle();
  assert.ok(isFull());
  assert.deepEqual(choices, [true, false]);
});

test('whoever has chosen the window on the last visit keeps it', async () => {
  const { fullScreen, countRequests } = createSetting({ isWindowed: true });
  fullScreen.enterByItself();
  await settle();
  assert.equal(countRequests(), 0);
});

test('a refusal does not keep the next touch from trying again', async () => {
  const { fullScreen, isFull, refuseNext } = createSetting();
  refuseNext();
  fullScreen.enterByItself();
  await settle();
  assert.ok(!isFull());
  fullScreen.enterByItself();
  await settle();
  assert.ok(isFull());
});

test('nothing happens where the browser does not offer it', async () => {
  const { fullScreen, countRequests } = createSetting({ isAvailable: false });
  fullScreen.enterByItself();
  await fullScreen.toggle();
  assert.equal(countRequests(), 0);
});

test('only keys for the game count, no shortcuts', () => {
  const press = (key: string, change = {}): boolean => isMeantForGame({ key, repeat: false, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...change });
  for (const key of ['Enter', ' ', 'w', 'ArrowUp']) assert.ok(press(key), key);
  for (const key of ['Escape', 'Tab', 'F5', 'F12', 'AudioVolumeUp']) assert.ok(!press(key), key);
  assert.ok(!press('r', { ctrlKey: true }));
  assert.ok(!press('w', { repeat: true }));
});
