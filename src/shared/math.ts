export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Unit quaternion as x, y, z, w. */
export type Quaternion = readonly [number, number, number, number];

export interface Pose {
  position: Vec3;
  rotation: Quaternion;
}

export const NO_ROTATION: Quaternion = [0, 0, 0, 1];

export function createVector(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function rotateAroundX(angle: number): Quaternion {
  return [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];
}

export function rotateAroundY(angle: number): Quaternion {
  return [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];
}

export function rotateAroundZ(angle: number): Quaternion {
  return [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];
}

/** The rotation that applies `second` first and `first` afterwards. */
export function combineRotations(first: Quaternion, second: Quaternion): Quaternion {
  const [ax, ay, az, aw] = first;
  const [bx, by, bz, bw] = second;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function rotateVector(vector: Vec3, rotation: Quaternion): Vec3 {
  const [qx, qy, qz, qw] = rotation;
  const tx = 2 * (qy * vector.z - qz * vector.y);
  const ty = 2 * (qz * vector.x - qx * vector.z);
  const tz = 2 * (qx * vector.y - qy * vector.x);
  return {
    x: vector.x + qw * tx + qy * tz - qz * ty,
    y: vector.y + qw * ty + qz * tx - qx * tz,
    z: vector.z + qw * tz + qx * ty - qy * tx,
  };
}

export function rotateBack(vector: Vec3, rotation: Quaternion): Vec3 {
  return rotateVector(vector, [-rotation[0], -rotation[1], -rotation[2], rotation[3]]);
}

export function toLocal(point: Vec3, pose: Pose): Vec3 {
  return rotateBack(
    { x: point.x - pose.position.x, y: point.y - pose.position.y, z: point.z - pose.position.z },
    pose.rotation,
  );
}

export function toWorld(point: Vec3, pose: Pose): Vec3 {
  const rotated = rotateVector(point, pose.rotation);
  return {
    x: rotated.x + pose.position.x,
    y: rotated.y + pose.position.y,
    z: rotated.z + pose.position.z,
  };
}

export function clamp(amount: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, amount));
}

export function mix(from: number, to: number, share: number): number {
  return from + (to - from) * share;
}

export function smoothStep(from: number, to: number, amount: number): number {
  const share = clamp((amount - from) / (to - from), 0, 1);
  return share * share * (3 - 2 * share);
}

/** Remainder that is never negative, so that repeating obstacles also run before the start. */
export function wrap(amount: number, length: number): number {
  return ((amount % length) + length) % length;
}

export function moveTowards(current: number, target: number, step: number): number {
  return Math.abs(target - current) <= step ? target : current + Math.sign(target - current) * step;
}

export function turnTowards(current: number, target: number, share: number): number {
  const difference = wrap(target - current + Math.PI, Math.PI * 2) - Math.PI;
  return current + difference * share;
}

/** The same pseudo-random number between 0 and 1 for the same seed on every machine. */
export function hashNumber(seed: number): number {
  let bits = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  bits = Math.imul(bits ^ (bits >>> 13), 0xc2b2ae35);
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296;
}

const SUM_STEPS_PER_SECOND = 60;
/**
 * Adds up a speed that changes over time. The result says how far something has come at any moment, the same
 * on every machine. After `seconds` it goes on with its last speed.
 */
export function sumUp(getSpeed: (seconds: number) => number, seconds: number): (courseTime: number) => number {
  const sums = new Float64Array(seconds * SUM_STEPS_PER_SECOND + 1);
  for (let step = 1; step < sums.length; step++) sums[step] = sums[step - 1]! + getSpeed((step - 0.5) / SUM_STEPS_PER_SECOND) / SUM_STEPS_PER_SECOND;
  return (courseTime) => {
    if (courseTime <= 0) return 0;
    const place = courseTime * SUM_STEPS_PER_SECOND;
    const index = Math.min(Math.floor(place), sums.length - 2);
    return mix(sums[index]!, sums[index + 1]!, place - index);
  };
}
