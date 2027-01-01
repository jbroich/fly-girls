import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SceneGuide } from '../src/client/scene.ts';
import type { RoomView } from '../src/shared/protocol.ts';

/** Only what the scenes depend on. */
function createView(change: Partial<RoomView>): RoomView {
  return { phase: 'lobby', level: 'morning', startsAt: 0, isDayOver: true, ...change } as RoomView;
}

test('a new flight day out of a running round is a new picture, also if it is a flight again', () => {
  const guide = new SceneGuide();
  const watched = createView({ phase: 'running', level: 'rotor', startsAt: 60_000, isDayOver: false });
  assert.ok(guide.follow(watched, 0));
  assert.ok(!guide.follow(watched, 0), 'nothing changes during a round');
  assert.ok(guide.follow(createView({ phase: 'countdown', level: 'wash', startsAt: 90_000, isDayOver: false }), 0));
  assert.equal(guide.scene, 'flight');
  assert.ok(!guide.follow(createView({ phase: 'running', level: 'wash', startsAt: 90_000, isDayOver: false }), 0), 'the start signal is no new flight');
});

test('the same game once more starts from the beginning as well', () => {
  const guide = new SceneGuide();
  guide.follow(createView({ phase: 'running', level: 'rotor', startsAt: 10_000 }), 0);
  assert.ok(guide.follow(createView({ phase: 'countdown', level: 'rotor', startsAt: 50_000 }), 0));
});

test('a round leads to cheers, the curtain and the next flight, and the last one to the ceremony', () => {
  const guide = new SceneGuide();
  const scenes: unknown[] = [];
  const follow = (view: Partial<RoomView>, secondsSinceEnd = 0): void => {
    if (guide.follow(createView(view), secondsSinceEnd)) scenes.push(guide.scene);
  };
  follow({});
  follow({ phase: 'countdown', isDayOver: false });
  follow({ phase: 'results', isDayOver: false }, 0.1);
  follow({ phase: 'results', isDayOver: false }, 4);
  follow({ phase: 'countdown', level: 'storm', startsAt: 1, isDayOver: false });
  follow({ phase: 'results', level: 'storm', startsAt: 1 }, 0.1);
  follow({ phase: 'results', level: 'storm', startsAt: 1 }, 4);
  guide.isAtHangar = true;
  follow({ phase: 'results', level: 'storm', startsAt: 1 }, 9);
  follow({ phase: 'countdown', startsAt: 2 });
  assert.deepEqual(scenes, ['menu', 'flight', 'cheer', 'curtain', 'flight', 'cheer', 'ceremony', 'menu', 'flight']);
  assert.ok(!guide.isAtHangar);
});
