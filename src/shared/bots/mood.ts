import { GRAVITY, RUN_SPEED, SHOVE_COOLDOWN, canShove } from '../body.ts';
import type { Body, Neighbor } from '../body.ts';
import { hasSomebodyInFront } from '../bot.ts';
import type { Aim, Situation } from '../bot.ts';

/* What bots do while nothing threatens them. Nobody just stands around and waits for the clock. */

export interface Mood {
  /** Strolling around, going after somebody, or hopping for fun. */
  kind: 'roam' | 'hunt' | 'hop';
  until: number;
  x: number;
  z: number;
  preyId: number;
}

export function createMood(): Mood {
  return { kind: 'roam', until: 0, x: 0, z: 0, preyId: -1 };
}

/** Where she may be right now. */
export interface Playground {
  /** A place she would like to go to next. */
  pick(random: () => number): { x: number; z: number };
  isInside(x: number, z: number): boolean;
  /** How gladly pilots go after each other here, 1 where a shove is rarely the end. */
  boldness: number;
}

const REACHED = 0.7;

export function followMood(situation: Situation, playground: Playground): Aim {
  const { bot, body, courseTime, neighbors } = situation;
  const { mood } = bot;
  const { position, velocity } = body;
  const landing = findLanding(body);
  if (!body.isGrounded && playground.isInside(position.x, position.z) && !playground.isInside(landing.x, landing.z)) {
    // A jump carries her further than she thinks, so she steers against it.
    return { x: position.x - velocity.x, z: position.z - velocity.z, mayStop: false, mayJumpOff: false, jump: false, shove: false };
  }
  let prey = mood.kind === 'hunt' ? neighbors.find((neighbor) => neighbor.id === mood.preyId) : undefined;
  const hasLostPrey = mood.kind === 'hunt' && (!prey || prey.action === 'ride' || prey.action === 'tumble' || !canShove(body, courseTime));
  const hasArrived = mood.kind !== 'hunt' && Math.hypot(mood.x - position.x, mood.z - position.z) < REACHED;
  if (courseTime > mood.until || hasLostPrey || hasArrived || !playground.isInside(mood.x, mood.z)) {
    changeMood(situation, playground);
    prey = mood.kind === 'hunt' ? neighbors.find((neighbor) => neighbor.id === mood.preyId) : undefined;
  }
  if (prey) {
    // Where the other one is going to be, but not further than the floor.
    const aim = { x: prey.position.x + prey.velocity.x * 0.2, z: prey.position.z + prey.velocity.z * 0.2 };
    if (playground.isInside(aim.x, aim.z)) return { ...aim, mayStop: false, mayJumpOff: false, shove: hasSomebodyInFront(body, neighbors) && bot.random() < 0.4 };
  }
  return { x: mood.x, z: mood.z, mayStop: false, mayJumpOff: false, jump: mood.kind === 'hop' && bot.random() < 0.3, shove: false };
}

/** Where she comes down if she keeps her speed, on a floor at height 0. Helmets throw pilots far. */
export function findLanding({ position, velocity }: Body): { x: number; z: number } {
  const seconds = Math.min(1.3, (velocity.y + Math.sqrt(velocity.y ** 2 + 2 * GRAVITY * Math.max(0, position.y))) / GRAVITY);
  return { x: position.x + velocity.x * seconds, z: position.z + velocity.z * seconds };
}

function changeMood({ bot, body, courseTime, neighbors }: Situation, playground: Playground): void {
  const { mood, random } = bot;
  const chance = random();
  const isReady = body.secondsSinceShove > SHOVE_COOLDOWN && canShove(body, courseTime);
  const prey = isReady && chance < (0.1 + bot.cheek * 0.4) * playground.boldness ? findPrey(body.position, neighbors) : null;
  const { x, z } = playground.pick(random);
  Object.assign(mood, {
    kind: prey ? 'hunt' : chance > 0.88 ? 'hop' : 'roam', preyId: prey?.id ?? -1, x: prey?.position.x ?? x, z: prey?.position.z ?? z,
    until: courseTime + (prey ? 2.2 : 1 + random() * 1.8),
  });
}

function findPrey({ x, z }: { x: number; z: number }, neighbors: readonly Neighbor[]): Neighbor | null {
  let nearest: Neighbor | null = null;
  let best = RUN_SPEED;
  for (const neighbor of neighbors) {
    if (neighbor.action !== 'move' && neighbor.action !== 'shove') continue;
    const distance = Math.hypot(neighbor.position.x - x, neighbor.position.z - z);
    if (distance >= best) continue;
    best = distance;
    nearest = neighbor;
  }
  return nearest;
}
