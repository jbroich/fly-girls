import {
  CHECKPOINTS, FALL_HEIGHT, findSolidsNear, getSpawn, getWind, isCushionReady,
} from './course.ts';
import type { CourseState, Solid } from './course.ts';
import { clamp, moveTowards, rotateVector, toLocal, toWorld, turnTowards } from './math.ts';
import type { Pose, Vec3 } from './math.ts';

/* How a pilot moves. Browsers use it for their own pilot, the room for the bots. */

export const STEP = 1 / 60;
export const RUN_SPEED = 8;
const GRAVITY = 26;
const JUMP_SPEED = 10;
const GLIDE_SECONDS = 0.85;
const GLIDE_FALL_SPEED = 1.7;
const DIVE_SPEED = 11.5;
const TUMBLE_SECONDS = 0.95;
const MAX_FALL_SPEED = 24;
export const BODY_RADIUS = 0.42;
/** Three balls on top of each other are the body. */
const BALL_HEIGHTS = [0.42, 0.8, 1.15];
export const BODY_HEIGHT = 1.57;

export type Action = 'move' | 'glide' | 'dive' | 'tumble' | 'respawn';
export const ACTIONS: readonly Action[] = ['move', 'glide', 'dive', 'tumble', 'respawn'];

export interface Controls {
  /** Direction in the world, length at most 1. */
  moveX: number;
  moveZ: number;
  jump: boolean;
  dive: boolean;
}

export interface Neighbor {
  position: Vec3;
}

export type BodyEvent = 'jump' | 'land' | 'hit' | 'glide' | 'dive' | 'fall' | 'respawn' | 'bounce';

export interface Body {
  /** Between the feet. */
  position: Vec3;
  velocity: Vec3;
  facing: number;
  action: Action;
  actionSeconds: number;
  isGrounded: boolean;
  groundSolid: Solid | null;
  groundNormal: Vec3;
  glideSeconds: number;
  secondsSinceGround: number;
  secondsSinceJumpPress: number;
  wasJumpHeld: boolean;
  wasDiveHeld: boolean;
  hasDived: boolean;
  checkpointIndex: number;
  place: number;
  events: BodyEvent[];
  /** Cushions that were touched for the first time since the last step. */
  touchedCushions: number[];
}

export function createBody(place: number): Body {
  return {
    position: getSpawn(0, place),
    velocity: { x: 0, y: 0, z: 0 },
    facing: 0,
    action: 'move',
    actionSeconds: 0,
    isGrounded: true,
    groundSolid: null,
    groundNormal: { x: 0, y: 1, z: 0 },
    glideSeconds: GLIDE_SECONDS,
    secondsSinceGround: 0,
    secondsSinceJumpPress: 1,
    wasJumpHeld: false,
    wasDiveHeld: false,
    hasDived: false,
    checkpointIndex: 0,
    place,
    events: [],
    touchedCushions: [],
  };
}

function setAction(body: Body, action: Action): void {
  body.action = action;
  body.actionSeconds = 0;
}

/** Speed of the solid at a point of its surface. */
function getSolidVelocity(solid: Solid, pose: Pose, point: Vec3, courseTime: number, state: CourseState): Vec3 {
  if (!solid.moves) return { x: solid.beltSpeed, y: 0, z: 0 };
  const earlierPose = solid.getPose(courseTime - STEP, state);
  if (!earlierPose) return { x: 0, y: 0, z: 0 };
  const earlierPoint = toWorld(toLocal(point, pose), earlierPose);
  const velocity = {
    x: (point.x - earlierPoint.x) / STEP,
    y: (point.y - earlierPoint.y) / STEP,
    z: (point.z - earlierPoint.z) / STEP,
  };
  // An obstacle that starts over jumps back, which is not a movement.
  return Math.hypot(velocity.x, velocity.y, velocity.z) > 60 ? { x: 0, y: 0, z: 0 } : velocity;
}

interface Contact {
  normal: Vec3;
  depth: number;
}

function findContact(center: Vec3, solid: Solid, pose: Pose): Contact | null {
  const local = toLocal(center, pose);
  const { shape } = solid;
  const nearest = { ...local };
  let isInside = false;
  if (shape.kind === 'box') {
    nearest.x = clamp(local.x, -shape.half.x, shape.half.x);
    nearest.y = clamp(local.y, -shape.half.y, shape.half.y);
    nearest.z = clamp(local.z, -shape.half.z, shape.half.z);
    isInside = nearest.x === local.x && nearest.y === local.y && nearest.z === local.z;
  } else {
    const fromAxis = Math.hypot(local.x, local.z);
    const shrink = fromAxis > shape.radius ? shape.radius / fromAxis : 1;
    nearest.x = local.x * shrink;
    nearest.z = local.z * shrink;
    nearest.y = clamp(local.y, -shape.halfHeight, shape.halfHeight);
    isInside = fromAxis <= shape.radius && nearest.y === local.y;
  }
  if (isInside) return findWayOut(local, solid, pose);
  const away = { x: local.x - nearest.x, y: local.y - nearest.y, z: local.z - nearest.z };
  const distance = Math.hypot(away.x, away.y, away.z);
  if (distance >= BODY_RADIUS || distance === 0) return null;
  const normal = rotateVector({ x: away.x / distance, y: away.y / distance, z: away.z / distance }, pose.rotation);
  return { normal, depth: BODY_RADIUS - distance };
}

/** The center is inside the solid: leave it through the closest side. */
function findWayOut(local: Vec3, solid: Solid, pose: Pose): Contact {
  const { shape } = solid;
  const sideX = Math.sign(local.x) || 1;
  const sideY = Math.sign(local.y) || 1;
  const sideZ = Math.sign(local.z) || 1;
  const exits: { normal: Vec3; depth: number }[] = [];
  if (shape.kind === 'box') {
    exits.push({ normal: { x: sideX, y: 0, z: 0 }, depth: shape.half.x - Math.abs(local.x) });
    exits.push({ normal: { x: 0, y: sideY, z: 0 }, depth: shape.half.y - Math.abs(local.y) });
    exits.push({ normal: { x: 0, y: 0, z: sideZ }, depth: shape.half.z - Math.abs(local.z) });
  } else {
    const fromAxis = Math.hypot(local.x, local.z) || 1;
    exits.push({ normal: { x: local.x / fromAxis, y: 0, z: local.z / fromAxis }, depth: shape.radius - fromAxis });
    exits.push({ normal: { x: 0, y: sideY, z: 0 }, depth: shape.halfHeight - Math.abs(local.y) });
  }
  const nearestExit = exits.reduce((best, exit) => (exit.depth < best.depth ? exit : best));
  return { normal: rotateVector(nearestExit.normal, pose.rotation), depth: nearestExit.depth + BODY_RADIUS };
}

function respawn(body: Body): void {
  const spawn = getSpawn(body.checkpointIndex, body.place);
  body.position = { x: spawn.x, y: spawn.y + 5, z: spawn.z };
  body.velocity = { x: 0, y: 0, z: 0 };
  body.facing = 0;
  body.glideSeconds = GLIDE_SECONDS;
  body.isGrounded = false;
  body.groundSolid = null;
  setAction(body, 'respawn');
  body.events.push('respawn');
}

export function knockOver(body: Body, push: Vec3): void {
  body.velocity.x = push.x;
  body.velocity.y = push.y;
  body.velocity.z = push.z;
  body.isGrounded = false;
  setAction(body, 'tumble');
  body.events.push('hit');
}

export function stepBody(body: Body, controls: Controls, courseTime: number, state: CourseState, neighbors: readonly Neighbor[]): void {
  body.events.length = 0;
  body.touchedCushions.length = 0;
  body.actionSeconds += STEP;
  body.secondsSinceGround = body.isGrounded ? 0 : body.secondsSinceGround + STEP;
  body.secondsSinceJumpPress = controls.jump && !body.wasJumpHeld ? 0 : body.secondsSinceJumpPress + STEP;

  if (body.action === 'tumble' && body.actionSeconds > TUMBLE_SECONDS && (body.isGrounded || body.actionSeconds > 2)) setAction(body, 'move');
  if (body.action === 'dive' && ((body.isGrounded && body.actionSeconds > 0.55) || body.actionSeconds > 1.4)) setAction(body, 'move');
  if (body.action === 'respawn' && body.isGrounded) setAction(body, 'move');

  const { velocity } = body;
  const canSteer = body.action === 'move' || body.action === 'glide' || body.action === 'respawn';
  const wind = getWind(body.position, courseTime);
  let carrierX = 0;
  let carrierZ = 0;
  if (body.isGrounded && body.groundSolid) {
    const pose = body.groundSolid.getPose(courseTime, state);
    if (pose) {
      const carrier = getSolidVelocity(body.groundSolid, pose, body.position, courseTime, state);
      carrierX = carrier.x;
      carrierZ = carrier.z;
    }
  }

  // Running
  const length = Math.hypot(controls.moveX, controls.moveZ);
  const scale = (length > 1 ? 1 / length : 1) * RUN_SPEED;
  if (canSteer) {
    const acceleration = body.isGrounded ? 62 : 30;
    velocity.x = moveTowards(velocity.x, controls.moveX * scale + carrierX + wind, acceleration * STEP);
    velocity.z = moveTowards(velocity.z, controls.moveZ * scale + carrierZ, acceleration * STEP);
    if (length > 0.15) body.facing = turnTowards(body.facing, Math.atan2(-controls.moveX, -controls.moveZ), 0.22);
  } else {
    const friction = body.isGrounded ? 9 : 1.5;
    velocity.x = moveTowards(velocity.x, carrierX + wind, friction * STEP);
    velocity.z = moveTowards(velocity.z, carrierZ, friction * STEP);
  }

  // Jumping also works shortly before landing and shortly after an edge.
  if (canSteer && body.action !== 'respawn' && body.secondsSinceJumpPress < 0.13 && body.secondsSinceGround < 0.1) {
    velocity.y = JUMP_SPEED;
    body.isGrounded = false;
    body.secondsSinceGround = 1;
    body.secondsSinceJumpPress = 1;
    body.events.push('jump');
  }

  // Diving goes further than running, but the pilot lies on her belly afterwards.
  if (canSteer && body.action !== 'respawn' && controls.dive && !body.wasDiveHeld && !body.hasDived) {
    velocity.x = -Math.sin(body.facing) * DIVE_SPEED;
    velocity.z = -Math.cos(body.facing) * DIVE_SPEED;
    velocity.y = Math.max(velocity.y, body.isGrounded ? 5 : 3.5);
    body.isGrounded = false;
    body.hasDived = true;
    setAction(body, 'dive');
    body.events.push('dive');
  }

  // Gliding: hold the jump button while falling.
  if (body.action === 'move' && !body.isGrounded && controls.jump && velocity.y < 0 && body.secondsSinceGround > 0.15 && body.glideSeconds > 0) {
    setAction(body, 'glide');
    body.events.push('glide');
  }
  if (body.action === 'glide') {
    body.glideSeconds -= STEP;
    if (!controls.jump || body.glideSeconds <= 0 || body.isGrounded) setAction(body, 'move');
  }

  velocity.y -= GRAVITY * STEP;
  const isFloating = body.action === 'glide' || body.action === 'respawn';
  const fallLimit = isFloating ? (body.action === 'respawn' ? 5 : GLIDE_FALL_SPEED) : MAX_FALL_SPEED;
  velocity.y = Math.max(velocity.y, -fallLimit);
  if (body.isGrounded && body.groundNormal.y < 0.999) {
    // Follow the slope instead of hopping down it.
    const { groundNormal } = body;
    velocity.y = -(groundNormal.x * velocity.x + groundNormal.z * velocity.z) / groundNormal.y - 1;
  }

  body.position.x += velocity.x * STEP;
  body.position.y += velocity.y * STEP;
  body.position.z += velocity.z * STEP;

  const wasGrounded = body.isGrounded;
  const fallSpeed = -velocity.y;
  collideWithCourse(body, courseTime, state);
  collideWithNeighbors(body, neighbors, controls);
  if (body.isGrounded) {
    body.glideSeconds = GLIDE_SECONDS;
    if (body.action !== 'dive') body.hasDived = false;
    if (!wasGrounded && fallSpeed > 3) body.events.push('land');
  }

  if (body.position.y < FALL_HEIGHT) {
    body.events.push('fall');
    respawn(body);
  }
  passCheckpoints(body);
  body.wasJumpHeld = controls.jump;
  body.wasDiveHeld = controls.dive;
}

function collideWithCourse(body: Body, courseTime: number, state: CourseState): void {
  const { position, velocity } = body;
  body.isGrounded = false;
  body.groundSolid = null;
  const solids = findSolidsNear(-position.z);
  for (let round = 0; round < 3; round++) {
    let hasContact = false;
    for (const solid of solids) {
      const pose = solid.getPose(courseTime, state);
      if (!pose) continue;
      const centerDistance = Math.hypot(position.x - pose.position.x, position.y + 0.8 - pose.position.y, position.z - pose.position.z);
      if (centerDistance > solid.reach + 1.3) continue;
      for (const height of BALL_HEIGHTS) {
        const center = { x: position.x, y: position.y + height, z: position.z };
        const contact = findContact(center, solid, pose);
        if (!contact) continue;
        hasContact = true;
        const { normal, depth } = contact;
        position.x += normal.x * depth;
        position.y += normal.y * depth;
        position.z += normal.z * depth;
        const contactPoint = {
          x: center.x - normal.x * BODY_RADIUS, y: center.y - normal.y * BODY_RADIUS, z: center.z - normal.z * BODY_RADIUS,
        };
        const solidVelocity = getSolidVelocity(solid, pose, contactPoint, courseTime, state);
        const isStanding = normal.y > 0.6;
        const pushSpeed = solidVelocity.x * normal.x + solidVelocity.y * normal.y + solidVelocity.z * normal.z;
        if (solid.knock > 0 && !isStanding && pushSpeed > 2 && body.action !== 'tumble' && body.action !== 'respawn') {
          const flat = Math.hypot(normal.x, normal.z) || 1;
          const strength = solid.knock + pushSpeed * 0.45;
          knockOver(body, { x: (normal.x / flat) * strength, y: 6.5, z: (normal.z / flat) * strength });
          return;
        }
        const towards = (velocity.x - solidVelocity.x) * normal.x + (velocity.y - solidVelocity.y) * normal.y + (velocity.z - solidVelocity.z) * normal.z;
        if (towards < 0) {
          velocity.x -= normal.x * towards;
          velocity.y -= normal.y * towards;
          velocity.z -= normal.z * towards;
        }
        if (isStanding && velocity.y < 4) {
          body.isGrounded = true;
          body.groundSolid = solid;
          body.groundNormal = normal;
          if (solid.look === 'cushion' && isCushionReady(state, solid.variant, courseTime)) {
            state.cushionTouches[solid.variant] = courseTime;
            body.touchedCushions.push(solid.variant);
          }
        }
      }
    }
    if (!hasContact) return;
  }
}

function collideWithNeighbors(body: Body, neighbors: readonly Neighbor[], controls: Controls): void {
  if (body.action === 'respawn') return;
  const { position, velocity } = body;
  for (const neighbor of neighbors) {
    const awayX = position.x - neighbor.position.x;
    const awayZ = position.z - neighbor.position.z;
    const above = position.y - neighbor.position.y;
    const distance = Math.hypot(awayX, awayZ);
    const minimum = BODY_RADIUS * 2;
    if (distance >= minimum || Math.abs(above) >= BODY_HEIGHT) continue;
    if (above > BODY_HEIGHT * 0.55 && velocity.y < 0) {
      // A helmet is a trampoline: groups get each other higher than anybody alone.
      velocity.y = controls.jump ? 13 : 8;
      body.glideSeconds = GLIDE_SECONDS;
      if (body.action === 'glide') setAction(body, 'move');
      body.events.push('bounce');
      continue;
    }
    const share = (minimum - distance) * 0.35;
    const directionX = distance > 0.01 ? awayX / distance : 1;
    const directionZ = distance > 0.01 ? awayZ / distance : 0;
    position.x += directionX * share;
    position.z += directionZ * share;
  }
}

function passCheckpoints(body: Body): void {
  const next = CHECKPOINTS[body.checkpointIndex + 1];
  if (next && body.isGrounded && hasReached(body.position, next.distance, next.height)) body.checkpointIndex++;
}

export function hasReached(position: Vec3, distance: number, height: number): boolean {
  return -position.z >= distance - 2.5 && position.y > height - 0.8 && Math.abs(position.x) < 9;
}

