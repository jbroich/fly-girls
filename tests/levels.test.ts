import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STEP, createBody, stepBody } from '../src/shared/body.ts';
import { hasFloor } from '../src/shared/level.ts';
import type { Level } from '../src/shared/level.ts';
import { LEVELS, planFlightDay } from '../src/shared/levels/index.ts';
import { COLUMN_COUNT, getPiece, getPieceAt, getRollingPiece, getRollingShare } from '../src/shared/levels/luggage.ts';
import { DOOR_WALLS, FINISH_START, HALF_WIDTH, ISLANDS, LAWN_DROP, getLawnReach } from '../src/shared/levels/morning.ts';
import { REST_DECK } from '../src/shared/levels/rings.ts';
import { ROLLER_COUNT, TURNS, countRollers, getLeaveTime, getSurfaceSpeed, isRollerThere, isRollerUsed } from '../src/shared/levels/rollers.ts';
import {
  CROSS_ARRIVES, LOW_BLADE, PISTON_COUNT, RING_RADII, getCrossHeight, getLowAngle, getLowSpeed, getOuterRing, getPistonAngle, getPistonHeight, getRingAge, getSafeRadius, getSalvos,
} from '../src/shared/levels/rotor.ts';
import type { Flame } from '../src/shared/levels/rotor.ts';
import { CALLS, TILE_COUNT, areSignsVisible, getCall, getField, getShownSign, getTilePlace, isTileUsed } from '../src/shared/levels/signal.ts';
import type { PilotView } from '../src/shared/protocol.ts';
import { getReserve, hasMadeIt } from '../src/shared/ranking.ts';

const IDLE = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };
const GROUP_SIZES = [1, 2, 3, 8, 9, 16, 17, 20, 36, 37, 60, 100];
const levels: readonly Level[] = Object.values(LEVELS);
const arenas = levels.filter((level) => level.course === null);

for (const level of levels) {
  test(`${level.id}: everybody stands safely until the start signal with some space around her, in every group size`, () => {
    for (const groupSize of GROUP_SIZES) {
      const state = level.createState(5, groupSize);
      const places = Array.from({ length: groupSize }, (_, place) => level.getSpawn(0, place, state));
      places.forEach((place, index) => {
        const body = createBody(level, state, index);
        for (let time = -2; time < -STEP; time += STEP) stepBody(level, body, IDLE, time, state, []);
        assert.ok(body.isGrounded && Math.hypot(body.position.x - place.x, body.position.y - place.y, body.position.z - place.z) < 0.4, `place ${index} of ${groupSize}`);
        for (const other of places.slice(0, index)) assert.ok(Math.hypot(other.x - place.x, other.z - place.z) > 0.8, `place ${index} of ${groupSize} is taken`);
      });
    }
  });
}

/** Where a fall means that a pilot is out. */
const deadly = levels.filter(({ goal }) => goal === 'stay' || goal === 'last');

test('a fall is the end where staying up is what counts', () => {
  assert.equal(deadly.length, 8);
  for (const level of deadly) {
    const state = level.createState(5, 36);
    const body = createBody(level, state, 3);
    body.position = { x: 60, y: 0, z: 0 };
    for (let time = 0; time < 5; time += STEP) stepBody(level, body, IDLE, time, state, []);
    assert.ok(body.isOut, level.id);
  }
});

test('whoever falls while hunting scarves or rings lands on the field again, wherever that is', () => {
  for (const level of arenas.filter((arena) => !deadly.includes(arena))) {
    for (const groupSize of [4, 60]) {
      const state = level.createState(5, groupSize);
      for (let place = 0; place < 12; place++) {
        const body = createBody(level, state, place);
        body.position = { x: 60, y: 0, z: 0 };
        let time = 3 + place * 2.7;
        const until = time + 7;
        for (; time < until; time += STEP) stepBody(level, body, IDLE, time, state, []);
        assert.ok(!body.isOut && body.position.y > -3 && Math.hypot(body.position.x, body.position.z) < 25, `${level.id}, place ${place} of ${groupSize}`);
      }
    }
  }
});

test('nobody can just stand still until the end', () => {
  for (const level of deadly) {
    const state = level.createState(5, 20);
    const standing = Array.from({ length: 20 }, (_, place) => createBody(level, state, place));
    for (let time = 0; time < 75; time += STEP) for (const body of standing) stepBody(level, body, IDLE, time, state, []);
    const remaining = standing.filter((body) => !body.isOut).length;
    assert.ok(remaining <= 2, `${level.id}: ${remaining} of 20 are still there`);
  }
});

test('the rings of the airscrew drop one after the other from the outside', () => {
  for (const groupSize of [4, 60]) {
    const state = LEVELS.rotor.createState(1, groupSize);
    let last = getOuterRing(groupSize);
    let drops = 0;
    for (let time = 0; time < LEVELS.rotor.seconds; time += 0.5) {
      const ring = RING_RADII.indexOf(getSafeRadius(time, state));
      assert.ok(ring === last || ring === last - 1);
      if (ring !== last) drops++;
      last = ring;
    }
    assert.equal(drops, 2);
    assert.ok(getRingAge(0, LEVELS.rotor.seconds, state) < 0, 'the middle always stays');
  }
});

test('when the tower corrects itself, it says so, and leaves as much time as after any other call', () => {
  const corrected = CALLS.filter(({ correctedAt }) => correctedAt !== null);
  assert.ok(corrected.length >= 3 && CALLS[0]!.correctedAt === null, 'the first call is always right');
  assert.deepEqual(LEVELS.signal.calls!.map(({ at }) => at), corrected.map(({ correctedAt }) => correctedAt));
  for (let seed = 1; seed < 20; seed++) {
    const state = LEVELS.signal.createState(seed, 30);
    for (const call of CALLS) {
      const { called } = getField(call, state);
      assert.equal(getShownSign(call, call.fallsAt - 0.1, state), called);
      if (call.correctedAt === null) assert.equal(getShownSign(call, call.calledAt, state), called);
      else {
        assert.notEqual(getShownSign(call, call.calledAt, state), called);
        assert.ok(call.fallsAt - call.correctedAt >= 1.7);
      }
    }
  }
});

test('for every call there is a tile with the right sign, within reach of everybody', () => {
  for (let seed = 1; seed < 60; seed++) {
    for (const groupSize of [4, 36]) {
      const state = LEVELS.signal.createState(seed, groupSize);
      for (const call of CALLS) {
        const { signs, called } = getField(call, state);
        const tiles = Array.from({ length: TILE_COUNT }, (_, tile) => tile).filter((tile) => isTileUsed(tile, groupSize));
        const right = tiles.filter((tile) => signs[tile] === called);
        assert.ok(right.length > 0 && right.length < tiles.length, `seed ${seed}, call ${call.index}`);
        assert.ok(call.fallsAt - call.calledAt >= 1.7);
        // The signs could be seen for a while before they are covered.
        assert.ok(areSignsVisible((call.startsAt + call.calledAt) / 2));
        assert.equal(getCall(call.calledAt), call);
      }
    }
  }
  assert.ok(Math.hypot(getTilePlace(0).x, getTilePlace(0).z) < 15);
});

test('every wall of luggage has a way through, and never less than before', () => {
  for (let seed = 1; seed < 60; seed++) {
    const state = LEVELS.luggage.createState(seed, 36);
    for (let wall = 0; wall < 40; wall++) {
      const pieces = Array.from({ length: COLUMN_COUNT }, (_, column) => getPiece(wall, column, state));
      assert.ok(pieces.includes('gap'), `seed ${seed}, wall ${wall}`);
      assert.ok(pieces.filter((piece) => piece !== 'high').length >= 2);
    }
  }
});

test('a trunk on wheels opens one gap while it closes another one, so there is always a way through', () => {
  let count = 0;
  for (let seed = 1; seed < 30; seed++) {
    const state = LEVELS.luggage.createState(seed, 36);
    for (let wall = 0; wall < 30; wall++) {
      const rolling = getRollingPiece(wall, state);
      if (!rolling) continue;
      count++;
      assert.ok(wall >= 3 && Math.abs(rolling.column - rolling.other) === 1);
      assert.ok(getPiece(wall, rolling.column, state) === 'high' && getPiece(wall, rolling.other, state) === 'gap');
      let [own, other] = [0, 0];
      for (let time = 20; time < 30; time += 0.05) {
        const share = getRollingShare(wall, time);
        assert.ok(share >= 0 && share <= 1 && Math.abs(getRollingShare(wall, time + 0.05) - share) < 0.2, 'it drives and never jumps');
        const pieces = Array.from({ length: COLUMN_COUNT }, (_, column) => getPieceAt(wall, column, time, state));
        assert.ok(pieces.includes('gap') || pieces.includes('low'));
        if (pieces[rolling.column] === 'gap') own++;
        if (pieces[rolling.other] === 'gap') other++;
      }
      assert.ok(own > 30 && other > 30, 'both gaps are open for a while');
    }
  }
  assert.ok(count > 200, 'most walls have one');
});

test('for those who are through there is a place with some space for each', () => {
  for (const level of [LEVELS.climb, LEVELS.rings]) {
    const places = Array.from({ length: 60 }, (_, order) => level.getRestPlace!(order));
    places.forEach((place, order) => {
      if (level.course) assert.ok(-place.z > level.course.finishDistance + 2 && hasFloor(level, place, 5, level.createState(1, 100)), `place ${order}`);
      else assert.ok(Math.abs(place.x - REST_DECK.x) < REST_DECK.width / 2 && Math.abs(place.z - REST_DECK.z) < REST_DECK.depth / 2, `place ${order}`);
      assert.ok(places.slice(0, order).every((other) => Math.hypot(other.x - place.x, other.z - place.z) > 1));
    });
  }
});

test('those who have arrived stand behind the finish, each in her own place', () => {
  const course = LEVELS.morning.course!;
  const places = Array.from({ length: 60 }, (_, order) => LEVELS.morning.getRestPlace!(order));
  places.forEach((place, order) => {
    assert.ok(-place.z > course.finishDistance + 2);
    assert.ok(hasFloor(LEVELS.morning, place, 5, LEVELS.morning.createState(1, 100)), `place ${order}`);
    assert.ok(places.slice(0, order).every((other) => Math.hypot(other.x - place.x, other.z - place.z) > 1));
  });
  assert.ok(course.finishDistance > FINISH_START);
});

test('a flight day starts with a race and ends with a final, in between the games change, and every level has its turn', () => {
  const plans = [0, 0.3, 0.6, 0.99].map((chance) => planFlightDay(() => chance));
  for (const plan of plans) {
    assert.equal(plan.length, 4);
    assert.equal(LEVELS[plan[0]!].goal, 'arrive');
    assert.equal(LEVELS[plan.at(-1)!].goal, 'last');
    assert.ok(plan.slice(1, -1).every((id) => LEVELS[id].goal !== 'last'));
    assert.equal(new Set(plan).size, 4);
  }
  assert.deepEqual(new Set(plans.flat()), new Set(Object.keys(LEVELS)));
});

test('whoever is there in time or still up at the end gets further, everybody else is out', () => {
  const fly = (change: Partial<PilotView>): PilotView => ({ finishedAfter: null, outAfter: null, rank: 50, ...change }) as PilotView;
  const reserve = getReserve(LEVELS.morning, false, 100);
  assert.equal(hasMadeIt(LEVELS.morning, fly({ finishedAfter: 80 }), reserve), true, 'arrived late, but in time');
  assert.equal(hasMadeIt(LEVELS.morning, fly({}), reserve), false, 'still on the way');
  for (const level of arenas.filter((arena) => arena.goal === 'stay')) {
    assert.equal(hasMadeIt(level, fly({}), reserve), true, `${level.id}: still up`);
    assert.equal(hasMadeIt(level, fly({ outAfter: 50 }), reserve), false, `${level.id}: fallen`);
  }
  assert.equal(hasMadeIt(LEVELS.scarf, fly({ score: 1 }), getReserve(LEVELS.scarf, false, 60)), true, 'wears a scarf');
  assert.equal(hasMadeIt(LEVELS.scarf, fly({ score: 0 }), getReserve(LEVELS.scarf, false, 60)), false, 'without a scarf');
  assert.equal(hasMadeIt(LEVELS.rings, fly({ finishedAfter: 40, score: 7 }), getReserve(LEVELS.rings, false, 60)), true, 'has all rings');
  assert.equal(hasMadeIt(LEVELS.rings, fly({ score: 6 }), getReserve(LEVELS.rings, false, 60)), false, 'one ring is missing');
  assert.equal(hasMadeIt(LEVELS.storm, fly({ rank: 2 }), getReserve(LEVELS.storm, true, 20)), false);
  assert.equal(hasMadeIt(LEVELS.storm, fly({ rank: 1 }), getReserve(LEVELS.storm, true, 20)), true);
});

test('a small group does not shrink to a final without rivals', () => {
  assert.deepEqual([4, 8, 14, 20, 40, 100].map((groupSize) => getReserve(LEVELS.luggage, false, groupSize)), [2, 3, 6, 6, 10, 25]);
  assert.equal(getReserve(LEVELS.luggage, true, 14), 1, 'as the last round, it has one winner');
});

test('even if a round goes badly for everybody, enough are left for the final', () => {
  for (const groupSize of [2, 3, 5, 12, 60, 100]) {
    let left = groupSize;
    for (const id of planFlightDay(() => 0).slice(0, -1)) {
      left = getReserve(LEVELS[id], false, left);
      assert.ok(left >= 2, `${groupSize} pilots, ${id}`);
    }
  }
});

test('the lower blade turns around now and then, without a jump', () => {
  const directions = new Set<number>();
  for (let time = 0; time < LEVELS.rotor.seconds; time += 0.05) {
    const speed = (getLowAngle(time + 0.05) - getLowAngle(time)) / 0.05;
    assert.ok(Math.abs(speed - getLowSpeed(time + 0.025)) < 0.05, `at ${time}`);
    if (Math.abs(speed) > 0.3) directions.add(Math.sign(speed));
  }
  assert.equal(directions.size, 2);
});

test('the second lower blade comes down in time and only counts once it is there', () => {
  const blade = LEVELS.rotor.solids.find(({ look, variant }) => look === 'rotor' && variant === 2)!;
  const state = LEVELS.rotor.createState(1, 40);
  assert.equal(blade.getPose(CROSS_ARRIVES - 0.05, state), null);
  assert.ok(Math.abs(blade.getPose(CROSS_ARRIVES + 0.05, state)!.position.y - LOW_BLADE) < 0.01);
  assert.ok(getCrossHeight(CROSS_ARRIVES - 3) > 5 && Math.abs(getCrossHeight(CROSS_ARRIVES) - LOW_BLADE) < 0.01);
  assert.ok(LEVELS.rotor.calls!.some(({ at }) => at < CROSS_ARRIVES - 2 && at > CROSS_ARRIVES - 4), 'it is called out');
});

test('a piston is flat whenever a blade passes over it', () => {
  for (let time = 5; time < LEVELS.rotor.seconds; time += 0.02) {
    for (let piston = 0; piston < PISTON_COUNT; piston++) {
      const angle = getPistonAngle(piston) - getLowAngle(time);
      const isBelow = Math.abs(Math.sin(angle)) < 0.05 || (time > CROSS_ARRIVES && Math.abs(Math.cos(angle)) < 0.05);
      if (isBelow) assert.ok(getPistonHeight(piston, time) < 0.06, `piston ${piston} at ${time}`);
    }
  }
});

test('backfires come through the floor that is still there, and throw pilots up', () => {
  for (const groupSize of [4, 60]) {
    const state = LEVELS.rotor.createState(8, groupSize);
    for (const [{ x, z, at }] of getSalvos(state) as [Flame][]) {
      assert.ok(hasFloor(LEVELS.rotor, { x, y: 0, z }, at, state), `at ${at}`);
      const body = createBody(LEVELS.rotor, state, 0);
      body.position = { x: x + 0.3, y: 0, z };
      stepBody(LEVELS.rotor, body, IDLE, at + STEP / 2, state, []);
      assert.ok(body.velocity.y > 8, `at ${at}`);
    }
  }
});

test('rollers turn around one by one', () => {
  for (let roller = 0; roller < ROLLER_COUNT; roller++) {
    for (const at of TURNS[roller]!) {
      assert.ok(getSurfaceSpeed(roller, at - 1) * getSurfaceSpeed(roller, at + 1) < 0);
      for (const other of [roller - 1, roller + 1]) for (const otherAt of TURNS[other] ?? []) assert.ok(Math.abs(otherAt - at) > 1.5, `${roller} and ${other}`);
    }
  }
});

test('the outer rollers break away in pairs, and the two in the middle stay', () => {
  for (const groupSize of [6, 30, 100]) {
    const used = Array.from({ length: ROLLER_COUNT }, (_, roller) => roller).filter((roller) => isRollerUsed(roller, groupSize));
    const count = (time: number): number => used.filter((roller) => isRollerThere(roller, time, groupSize)).length;
    assert.equal(count(0), countRollers(groupSize));
    assert.equal(count(LEVELS.rollers.seconds), 2);
    const state = LEVELS.rollers.createState(1, groupSize);
    for (const roller of used) {
      const at = getLeaveTime(roller, groupSize);
      assert.equal(at, getLeaveTime(ROLLER_COUNT - 1 - roller, groupSize));
      if (at === Infinity) continue;
      const solid = LEVELS.rollers.solids.find(({ look, variant }) => look === 'roller' && variant === roller)!;
      assert.ok(Math.abs(solid.getPose(at - 0.1, state)!.position.y - solid.getPose(0, state)!.position.y) < 0.001);
      assert.ok(solid.getPose(at + 1, state)!.position.y < solid.getPose(0, state)!.position.y - 5);
      assert.equal(solid.getPose(at + 3, state), null);
    }
  }
});

test('the lawn beside the course carries, and one jump leads back up', () => {
  const level = LEVELS.morning;
  const state = level.createState(1, 100);
  for (const { distance, top } of ISLANDS) {
    for (const side of [-1, 1]) {
      const body = createBody(level, state, 0);
      body.position = { x: side * (HALF_WIDTH + 1.4), y: top + 1, z: -distance };
      let time = 5;
      for (; time < 7; time += STEP) stepBody(level, body, IDLE, time, state, []);
      assert.ok(body.isGrounded && Math.abs(body.position.y - top + LAWN_DROP) < 0.05, `falls through the lawn at ${distance}`);
      for (; time < 8.2; time += STEP) stepBody(level, body, { ...IDLE, moveX: -side, jump: time > 7.2 && time < 7.5 }, time, state, []);
      assert.ok(Math.abs(body.position.x) < HALF_WIDTH && body.position.y > top - 0.05, `does not get up at ${distance}`);
    }
  }
});

test('nobody gets around the walls of doors on the lawn', () => {
  const level = LEVELS.morning;
  const state = level.createState(1, 100);
  for (const wall of DOOR_WALLS) {
    for (const side of [-1, 1]) {
      for (let x = HALF_WIDTH + 0.6; x < getLawnReach(wall); x += 0.5) {
        const body = createBody(level, state, 0);
        body.checkpointIndex = 1;
        body.position = { x: side * x, y: -LAWN_DROP, z: -(wall - 2) };
        for (let time = 5; time < 9 && body.action !== 'respawn'; time += STEP) stepBody(level, body, { ...IDLE, moveZ: -1, jump: time % 1 < 0.8 }, time, state, []);
        assert.ok(-body.position.z < wall, `${side * x} at ${wall}`);
      }
    }
  }
});
