import type { Checkpoint, Level, LevelState } from './level.ts';
import { clamp, moveTowards, rotateVector, toLocal, toWorld, turnTowards } from './math.ts';
import type { Pose, Vec3 } from './math.ts';
import type { Solid } from './solid.ts';

/* How a pilot moves. Browsers use it for their own pilot, the room for the bots. */

export const STEP = 1 / 60;
/** Slow and heavy: pilots waddle, need a moment to get going and run a curve instead of turning on the spot. */
export const RUN_SPEED = 6;
export const GRAVITY = 25;
const JUMP_SPEED = 8.6;
const GROUND_ACCELERATION = 20;
/** Stopping is quicker than starting, otherwise small platforms feel like ice. */
const BRAKE_ACCELERATION = 34;
const AIR_ACCELERATION = 13;
const TURN_SHARE = 0.13;
const GLIDE_SECONDS = 0.55;
const GLIDE_FALL_SPEED = 1.7;
const DIVE_SPEED = 9;
/** Lying on the belly after a dive, until she is up again. */
const DIVE_REST_SECONDS = 0.95;
/** The arms push during the first part, then she has to catch her balance. */
const SHOVE_SECONDS = 0.45;
/** After a shove, the arms usually need so long until they can push again. */
export const SHOVE_COOLDOWN = 4;
/** On the start grid everybody stands within reach, so nobody can shove in the first moment. */
export const FIRST_SHOVE = 3;
const SHOVE_REACH = 1.75;
const SHOVE_PUSH = 8;
const STAGGER_SECONDS = 0.6;
/** Nobody can be shoved again before she stands. */
const SHOVE_PROTECTION_SECONDS = 1.3;
/** Running into each other faster than this makes both bounce back. */
const BUMP_SPEED = 2.4;
const TACKLE_SPEED = 5;
const TUMBLE_SECONDS = 1.25;
const MAX_FALL_SPEED = 24;
/** How quickly rising air takes a pilot along, much stronger than gravity. */
const UPDRAFT_ACCELERATION = 65;
export const BODY_RADIUS = 0.42;
/** Three balls on top of each other are the body. */
const BALL_HEIGHTS = [0.42, 0.8, 1.15];
export const BODY_HEIGHT = 1.57;

/** `ride`: she no longer takes part, because she has fallen off or arrived. */
export type Action = 'move' | 'glide' | 'dive' | 'tumble' | 'respawn' | 'shove' | 'stagger' | 'ride';
export const ACTIONS: readonly Action[] = ['move', 'glide', 'dive', 'tumble', 'respawn', 'shove', 'stagger', 'ride'];

export interface Controls {
  /** Direction in the world, length at most 1. */
  moveX: number;
  moveZ: number;
  jump: boolean;
  dive: boolean;
  shove: boolean;
}

export interface Neighbor {
  id: number;
  position: Vec3;
  velocity: Vec3;
  facing: number;
  action: Action;
  /** Rings, or 1 for a scarf. */
  score: number;
}

export type BodyEvent = 'jump' | 'land' | 'hit' | 'glide' | 'dive' | 'fall' | 'respawn' | 'bounce' | 'bump' | 'spring' | 'shove' | 'shoved' | 'out';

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
  wasShoveHeld: boolean;
  secondsSinceShove: number;
  shoveCooldown: number;
  secondsSinceShoved: number;
  hasDived: boolean;
  checkpointIndex: number;
  place: number;
  /** How fast she runs, 1 is as usual. */
  pace: number;
  /** Has fallen off where a fall is the end, or has arrived. She does not move anymore. */
  isOut: boolean;
  events: BodyEvent[];
  /** Touchable things that have reacted to her in the last step. */
  touched: number[];
}

export function createBody(level: Level, state: LevelState, place: number): Body {
  return {
    position: { ...level.getSpawn(0, place, state) },
    velocity: { x: 0, y: 0, z: 0 },
    facing: level.getFacing(place, state),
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
    wasShoveHeld: false,
    secondsSinceShove: SHOVE_COOLDOWN,
    shoveCooldown: level.shoveCooldown ?? SHOVE_COOLDOWN,
    secondsSinceShoved: 10,
    hasDived: false,
    checkpointIndex: 0,
    place,
    pace: 1,
    isOut: false,
    events: [],
    touched: [],
  };
}

/** Whether her arms are ready to push. */
export function canShove(body: Body, courseTime: number): boolean {
  return courseTime >= FIRST_SHOVE && body.secondsSinceShove >= body.shoveCooldown;
}

/** Seconds until her arms are ready, and which share of the wait is over. */
export function getShoveWait(body: Body, courseTime: number): { seconds: number; share: number } {
  const seconds = Math.max(body.shoveCooldown - body.secondsSinceShove, FIRST_SHOVE - courseTime, 0);
  return { seconds, share: 1 - clamp(seconds / body.shoveCooldown, 0, 1) };
}

function setAction(body: Body, action: Action): void {
  body.action = action;
  body.actionSeconds = 0;
}

/** Speed of the solid at a point of its surface. */
function getSolidVelocity(solid: Solid, pose: Pose, point: Vec3, courseTime: number, state: LevelState): Vec3 {
  if (!solid.moves) return { x: solid.beltSpeed, y: 0, z: solid.getDrift?.(courseTime) ?? 0 };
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
    const fromAxis = Math.hypot(local.x, local.z / (shape.stretch ?? 1));
    const shrink = fromAxis > shape.radius ? shape.radius / fromAxis : 1;
    nearest.x = local.x * shrink;
    nearest.z = local.z * shrink;
    nearest.y = clamp(local.y, -shape.halfHeight, shape.halfHeight);
    isInside = fromAxis <= shape.radius && nearest.y === local.y;
  }
  if (isInside) return flatten(findWayOut(local, solid, pose), solid);
  const away = { x: local.x - nearest.x, y: local.y - nearest.y, z: local.z - nearest.z };
  const distance = Math.hypot(away.x, away.y, away.z);
  if (distance >= BODY_RADIUS || distance === 0) return null;
  const normal = rotateVector({ x: away.x / distance, y: away.y / distance, z: away.z / distance }, pose.rotation);
  return flatten({ normal, depth: BODY_RADIUS - distance }, solid);
}

/** Whatever sweeps across a floor must push to the side. Downwards, it would press her through the floor. */
function flatten(contact: Contact, solid: Solid): Contact {
  const { normal, depth } = contact;
  if (solid.knock === 0 || normal.y >= 0) return contact;
  const length = Math.hypot(normal.x, normal.z);
  return { normal: length > 0.01 ? { x: normal.x / length, y: 0, z: normal.z / length } : { x: 1, y: 0, z: 0 }, depth };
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
    if (sideY > 0 || solid.knock === 0) exits.push({ normal: { x: 0, y: sideY, z: 0 }, depth: shape.half.y - Math.abs(local.y) });
    exits.push({ normal: { x: 0, y: 0, z: sideZ }, depth: shape.half.z - Math.abs(local.z) });
  } else {
    const fromAxis = Math.hypot(local.x, local.z) || 1;
    exits.push({ normal: { x: local.x / fromAxis, y: 0, z: local.z / fromAxis }, depth: shape.radius - fromAxis });
    exits.push({ normal: { x: 0, y: sideY, z: 0 }, depth: shape.halfHeight - Math.abs(local.y) });
  }
  const nearestExit = exits.reduce((best, exit) => (exit.depth < best.depth ? exit : best));
  return { normal: rotateVector(nearestExit.normal, pose.rotation), depth: nearestExit.depth + BODY_RADIUS };
}

function respawn(level: Level, body: Body, place: Vec3, state: LevelState): void {
  body.position = { x: place.x, y: place.y + 5, z: place.z };
  body.velocity = { x: 0, y: 0, z: 0 };
  body.facing = level.getFacing(body.place, state);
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

export function stepBody(level: Level, body: Body, controls: Controls, courseTime: number, state: LevelState, neighbors: readonly Neighbor[]): void {
  body.events.length = 0;
  body.touched.length = 0;
  if (body.isOut) return;
  body.actionSeconds += STEP;
  body.secondsSinceShove += STEP;
  body.secondsSinceShoved += STEP;
  body.secondsSinceGround = body.isGrounded ? 0 : body.secondsSinceGround + STEP;
  body.secondsSinceJumpPress = controls.jump && !body.wasJumpHeld ? 0 : body.secondsSinceJumpPress + STEP;

  if (body.action === 'tumble' && body.actionSeconds > TUMBLE_SECONDS && (body.isGrounded || body.actionSeconds > 2)) setAction(body, 'move');
  if (body.action === 'dive' && ((body.isGrounded && body.actionSeconds > DIVE_REST_SECONDS) || body.actionSeconds > 1.8)) setAction(body, 'move');
  if (body.action === 'shove' && body.actionSeconds > SHOVE_SECONDS) setAction(body, 'move');
  if (body.action === 'stagger' && body.actionSeconds > STAGGER_SECONDS) setAction(body, 'move');
  if (body.action === 'respawn' && body.isGrounded) setAction(body, 'move');

  const { velocity } = body;
  const wind = level.getWind(body.position, courseTime, state);
  let carrierX = 0;
  let carrierZ = 0;
  if (body.isGrounded && body.groundSolid) {
    const pose = body.groundSolid.getPose(courseTime, state);
    if (pose) {
      const carrier = getSolidVelocity(body.groundSolid, pose, body.position, courseTime, state);
      carrierX = carrier.x;
      carrierZ = carrier.z;
    }
    // Before the start signal nobody can hold on to anything, so nothing slips yet.
    if (courseTime >= 0) {
      carrierX += body.groundNormal.x * level.slide;
      carrierZ += body.groundNormal.z * level.slide;
    }
  }

  const blast = body.action === 'respawn' ? null : level.getBlast?.(body.position, courseTime, STEP, state);
  if (blast) knockOver(body, blast);

  const canSteer = body.action === 'move' || body.action === 'glide' || body.action === 'respawn' || body.action === 'shove';

  // Running
  const length = Math.hypot(controls.moveX, controls.moveZ);
  // On the parachute she can only steer a little, so that nobody lands beside the platform.
  const scale = (length > 1 ? 1 / length : 1) * RUN_SPEED * body.pace * (body.action === 'respawn' ? 0.2 : 1);
  if (canSteer) {
    const isBraking = (velocity.x - carrierX) * controls.moveX + (velocity.z - carrierZ) * controls.moveZ <= 0
      || Math.hypot(velocity.x - carrierX, velocity.z - carrierZ) > length * RUN_SPEED * body.pace;
    const acceleration = body.isGrounded ? (isBraking ? BRAKE_ACCELERATION : GROUND_ACCELERATION) * (body.groundSolid?.grip ?? 1) : AIR_ACCELERATION;
    velocity.x = moveTowards(velocity.x, controls.moveX * scale + carrierX + wind.x, acceleration * STEP);
    velocity.z = moveTowards(velocity.z, controls.moveZ * scale + carrierZ + wind.z, acceleration * STEP);
    if (length > 0.15) body.facing = turnTowards(body.facing, Math.atan2(-controls.moveX, -controls.moveZ), TURN_SHARE);
  } else {
    const friction = body.isGrounded ? (body.action === 'stagger' ? 14 : 9) : 1.5;
    velocity.x = moveTowards(velocity.x, carrierX + wind.x, friction * STEP);
    velocity.z = moveTowards(velocity.z, carrierZ + wind.z, friction * STEP);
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

  // Shoving: a step forward with both arms. Whoever stands there notices it herself, see `collideWithNeighbors`.
  if (body.action === 'move' && controls.shove && !body.wasShoveHeld && canShove(body, courseTime)) {
    velocity.x -= Math.sin(body.facing) * 3;
    velocity.z -= Math.cos(body.facing) * 3;
    body.secondsSinceShove = 0;
    setAction(body, 'shove');
    body.events.push('shove');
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
  const updraft = body.action === 'respawn' ? 0 : (level.getUpdraft?.(body.position, courseTime, state) ?? 0);
  if (updraft > 0 && updraft > velocity.y) {
    velocity.y = moveTowards(velocity.y, updraft, UPDRAFT_ACCELERATION * STEP);
    body.glideSeconds = GLIDE_SECONDS;
    body.hasDived = false;
    if (velocity.y > 0) body.isGrounded = false;
  }
  if (body.isGrounded && body.groundNormal.y < 0.999) {
    // Follow the slope instead of hopping down it.
    const { groundNormal } = body;
    velocity.y = -(groundNormal.x * velocity.x + groundNormal.z * velocity.z) / groundNormal.y;
    // Only the place is pressed onto the slope. As a speed, it would push her down the hill.
    body.position.x -= groundNormal.x * STEP;
    body.position.y -= groundNormal.y * STEP;
    body.position.z -= groundNormal.z * STEP;
  }

  body.position.x += velocity.x * STEP;
  body.position.y += velocity.y * STEP;
  body.position.z += velocity.z * STEP;

  const wasGrounded = body.isGrounded;
  const fallSpeed = -velocity.y;
  collideWithCourse(level, body, courseTime, state);
  collideWithNeighbors(body, neighbors, controls);
  if (body.action === 'tumble' && body.isGrounded && !wasGrounded && fallSpeed > 5) {
    // Whoever was thrown hops over the floor like a ball, a little lower each time.
    velocity.y = fallSpeed * 0.5;
    body.isGrounded = false;
    body.events.push('land');
  }
  if (body.isGrounded) {
    body.glideSeconds = GLIDE_SECONDS;
    if (body.action !== 'dive') body.hasDived = false;
    if (!wasGrounded && fallSpeed > 3) body.events.push('land');
  }

  if (body.position.y < level.getFallHeight(courseTime, body.checkpointIndex)) {
    body.events.push('fall');
    const comeback = level.getComeback(body.checkpointIndex, body.place, courseTime, state);
    if (!comeback) {
      body.isOut = true;
      body.events.push('out');
      return;
    }
    respawn(level, body, comeback, state);
  }
  const next = level.checkpoints[body.checkpointIndex + 1];
  if (next && body.isGrounded && hasReached(body.position, next)) body.checkpointIndex++;
  body.wasJumpHeld = controls.jump;
  body.wasDiveHeld = controls.dive;
  body.wasShoveHeld = controls.shove;
}

function collideWithCourse(level: Level, body: Body, courseTime: number, state: LevelState): void {
  const { position, velocity } = body;
  body.isGrounded = false;
  body.groundSolid = null;
  const solids = level.findSolidsNear(position);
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
        const touchable = level.touchables[solid.touchable];
        // A door that bursts open does not stop her.
        if (touchable && !touchable.isFloor && touchable.isReady(courseTime, state)) {
          noteTouch(body, solid.touchable, courseTime, state);
          break;
        }
        const { normal, depth } = contact;
        const contactPoint = {
          x: center.x + normal.x * (depth - BODY_RADIUS), y: center.y + normal.y * (depth - BODY_RADIUS), z: center.z + normal.z * (depth - BODY_RADIUS),
        };
        const solidVelocity = getSolidVelocity(solid, pose, contactPoint, courseTime, state);
        const isStanding = normal.y > 0.6;
        const pushSpeed = solidVelocity.x * normal.x + solidVelocity.y * normal.y + solidVelocity.z * normal.z;
        // Once she has been thrown over, it passes above her instead of sweeping her along.
        if (solid.knock > 0 && body.action === 'tumble' && pushSpeed > 2) break;
        hasContact = true;
        position.x += normal.x * depth;
        position.y += normal.y * depth;
        position.z += normal.z * depth;
        if (solid.knock > 0 && !isStanding && pushSpeed > 2 && body.action !== 'respawn') {
          const flat = Math.hypot(normal.x, normal.z) || 1;
          const strength = solid.knock + pushSpeed * 0.4;
          knockOver(body, { x: (normal.x / flat) * strength, y: 6, z: (normal.z / flat) * strength });
          return;
        }
        const towards = (velocity.x - solidVelocity.x) * normal.x + (velocity.y - solidVelocity.y) * normal.y + (velocity.z - solidVelocity.z) * normal.z;
        if (towards < 0) {
          velocity.x -= normal.x * towards;
          velocity.y -= normal.y * towards;
          velocity.z -= normal.z * towards;
        }
        if (touchable && isStanding && touchable.isReady(courseTime, state)) noteTouch(body, solid.touchable, courseTime, state);
        if (solid.bounce > 0 && !isStanding && towards < -2) {
          velocity.x += normal.x * solid.bounce;
          velocity.z += normal.z * solid.bounce;
          body.events.push('bump');
        }
        if (isStanding && velocity.y < 4) {
          body.isGrounded = true;
          body.groundSolid = solid;
          body.groundNormal = normal;
          if (solid.launch && body.action !== 'respawn') {
            velocity.y = solid.launch.up;
            if (solid.launch.forward) velocity.z = Math.min(velocity.z, -solid.launch.forward);
            body.isGrounded = false;
            body.secondsSinceGround = 1;
            body.glideSeconds = GLIDE_SECONDS;
            body.hasDived = false;
            setAction(body, 'move');
            body.events.push('spring');
            return;
          }
        }
      }
    }
    if (!hasContact) return;
  }
}

function noteTouch(body: Body, touchable: number, courseTime: number, state: LevelState): void {
  state.touches[touchable] = courseTime;
  body.touched.push(touchable);
}

function collideWithNeighbors(body: Body, neighbors: readonly Neighbor[], controls: Controls): void {
  if (body.action === 'respawn') return;
  const { position, velocity } = body;
  for (const neighbor of neighbors) {
    if (neighbor.action === 'ride') continue;
    const awayX = position.x - neighbor.position.x;
    const awayZ = position.z - neighbor.position.z;
    const above = position.y - neighbor.position.y;
    const distance = Math.hypot(awayX, awayZ);
    if (isShovedBy(body, neighbor, awayX, awayZ, distance)) {
      getShoved(body, neighbor.facing);
      return;
    }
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
    // How fast the two come together, seen from this pilot.
    const closing = -((velocity.x - neighbor.velocity.x) * directionX + (velocity.z - neighbor.velocity.z) * directionZ);
    if (neighbor.action === 'dive' && closing > TACKLE_SPEED && body.action !== 'tumble') {
      knockOver(body, { x: directionX * 6, y: 5, z: directionZ * 6 });
      return;
    }
    if (closing > BUMP_SPEED && body.action !== 'tumble') {
      velocity.x += directionX * closing * 0.75;
      velocity.z += directionZ * closing * 0.75;
      body.events.push('bump');
    }
  }
}

function isShovedBy(body: Body, neighbor: Neighbor, awayX: number, awayZ: number, distance: number): boolean {
  if (neighbor.action !== 'shove' || body.secondsSinceShoved < SHOVE_PROTECTION_SECONDS || body.action === 'tumble') return false;
  if (distance > SHOVE_REACH || Math.abs(body.position.y - neighbor.position.y) > 1.1) return false;
  // Only in front of the arms, about 65 degrees to each side.
  const inFront = (-Math.sin(neighbor.facing) * awayX - Math.cos(neighbor.facing) * awayZ) / Math.max(distance, 0.01);
  return inFront > 0.42;
}

function getShoved(body: Body, direction: number): void {
  body.velocity.x = -Math.sin(direction) * SHOVE_PUSH;
  body.velocity.y = 3.4;
  body.velocity.z = -Math.cos(direction) * SHOVE_PUSH;
  body.isGrounded = false;
  body.secondsSinceShoved = 0;
  setAction(body, 'stagger');
  body.events.push('shoved');
}

export function hasReached(position: Vec3, checkpoint: Checkpoint): boolean {
  return -position.z >= checkpoint.distance - 2.5 && position.y > checkpoint.height - 0.8 && Math.abs(position.x) < 10;
}
