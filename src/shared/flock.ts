import { ACTIONS, STEP, stepBody } from './body.ts';
import type { Body, Controls, Neighbor } from './body.ts';
import { STEPS_PER_THOUGHT, steerBot } from './bot.ts';
import type { Bot } from './bot.ts';
import type { Level, LevelState } from './level.ts';
import type { Motion } from './protocol.ts';

/*
 * Moves all bots of a round. A hundred pilots cannot look at a hundred others sixty times per second, so
 * everybody only knows those in the cells around her. And bots think less often than they move.
 */

const CELL_SIZE = 3;
const NO_CONTROLS: Controls = { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false };

export interface Bird {
  id: number;
  place: number;
  /** Without a brain she is a person, who moves herself. */
  brain: Bot | null;
  body: Body | null;
  motion: Motion;
  /** Rings, or 1 for a scarf. */
  score: number;
}

interface Member extends Bird {
  neighbor: Neighbor;
  controls: Controls;
}

/** Everybody close to a point, found by the cells of a grid. */
export class NeighborGrid<Entry extends { neighbor: Neighbor }> {
  private readonly cells = new Map<number, Entry[]>();

  constructor(entries: readonly Entry[]) {
    for (const entry of entries) {
      const cell = getCell(entry.neighbor.position.x, entry.neighbor.position.z);
      const list = this.cells.get(cell);
      if (list) list.push(entry);
      else this.cells.set(cell, [entry]);
    }
  }

  /** At least everybody within three meters, except for the one with this ID. */
  find(x: number, z: number, exceptId: number): Neighbor[] {
    const found: Neighbor[] = [];
    for (let column = -1; column <= 1; column++) {
      for (let row = -1; row <= 1; row++) {
        const list = this.cells.get(getCell(x + column * CELL_SIZE, z + row * CELL_SIZE));
        if (list) for (const { neighbor } of list) if (neighbor.id !== exceptId) found.push(neighbor);
      }
    }
    return found;
  }
}

function getCell(x: number, z: number): number {
  return Math.floor(x / CELL_SIZE) * 10_000 + Math.floor(z / CELL_SIZE);
}

export interface Flight {
  level: Level;
  state: LevelState;
  from: number;
  to: number;
  birds: readonly Bird[];
  /** Called after every step for a bot that something has happened to. */
  onEvents(bird: Bird, body: Body, courseTime: number): void;
}

/** Moves the bots in fixed steps and returns the course time they have reached. */
export function moveFlock({ level, state, from, to, birds, onEvents }: Flight): number {
  const members = birds.map((bird): Member => ({
    ...bird, controls: bird.brain?.controls ?? NO_CONTROLS, neighbor: bird.body ? createNeighbor(bird, bird.body) : readNeighbor(bird),
  }));
  const everybody = members.map((member) => member.neighbor);
  let courseTime = from;
  let grid = new NeighborGrid(members);
  for (let step = 0; courseTime + STEP <= to; step++) {
    courseTime += STEP;
    // Within a few steps, nobody gets out of the cells around her.
    if (step % STEPS_PER_THOUGHT === 0 && step > 0) grid = new NeighborGrid(members);
    for (const member of members) {
      const { brain, body } = member;
      if (!brain || !body || body.isOut) continue;
      const neighbors = grid.find(body.position.x, body.position.z, member.id);
      brain.steps++;
      if (courseTime < 0) brain.controls = NO_CONTROLS;
      // A third of them in every step, so that no step takes long.
      else if ((brain.steps + member.id) % STEPS_PER_THOUGHT === 0) {
        brain.controls = steerBot({ level, state, bot: brain, body, pilotId: member.id, place: member.place, score: member.score, courseTime, neighbors, everybody });
      }
      body.pace = level.getPace?.(member.score) ?? 1;
      stepBody(level, body, brain.controls, courseTime, state, neighbors);
      Object.assign(member.neighbor, { facing: body.facing, action: body.isOut ? 'ride' : body.action });
      member.neighbor.position = body.position;
      if (body.events.length > 0 || body.touched.length > 0) onEvents(member, body, courseTime);
    }
  }
  return courseTime;
}

function createNeighbor({ id, score }: Bird, body: Body): Neighbor {
  return { id, score, position: body.position, velocity: body.velocity, facing: body.facing, action: body.isOut ? 'ride' : body.action };
}

export function readNeighbor({ id, score, motion: [x, y, z, velocityX, velocityY, velocityZ, facing, action] }: Pick<Bird, 'id' | 'score' | 'motion'>): Neighbor {
  return { id, score, position: { x, y, z }, velocity: { x: velocityX, y: velocityY, z: velocityZ }, facing, action: ACTIONS[action] ?? 'move' };
}

export function createMotion(body: Body): Motion {
  const round = (amount: number): number => Math.round(amount * 1000) / 1000;
  const { position, velocity } = body;
  return [
    round(position.x), round(position.y), round(position.z),
    round(velocity.x), round(velocity.y), round(velocity.z),
    round(body.facing), ACTIONS.indexOf(body.isOut ? 'ride' : body.action), body.isGrounded ? 1 : 0,
  ];
}
