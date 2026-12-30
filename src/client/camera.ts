import * as THREE from 'three';
import type { Level } from '../shared/level.ts';
import { clamp, mix, smoothStep } from '../shared/math.ts';
import type { Vec3 } from '../shared/math.ts';
import type { Input } from './input.ts';
import type { PilotPose } from './pilot.ts';
import type { Place } from './world/place.ts';

/* Where the camera is and what it looks at. */

/** Course time at which the look around the place is over and the camera comes to the own pilot. */
export const TITLE_ENDS = -3.2;
const TITLE_STARTS = -7;

export class Director {
  readonly camera = new THREE.PerspectiveCamera(56, 1, 0.1, 700);
  private readonly input: Input;
  private readonly isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly focus = new THREE.Vector3(0, 1, 0);
  private readonly position = new THREE.Vector3(0, 5, 12);
  private shake = 0;
  /** How fast everything looks, from 0 to 1. */
  private rush = 0;

  constructor(input: Input) {
    this.input = input;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.setView(0);
  }

  isPortrait(): boolean {
    return this.camera.aspect < 0.8;
  }

  shakeBy(strength: number): void {
    this.shake = Math.max(this.shake, strength);
  }

  private setView(rush: number): void {
    this.camera.fov = (this.isPortrait() ? 66 : 56) + rush * 9;
    this.camera.updateProjectionMatrix();
  }

  /** The panel covers the left side or, on a phone, the lower part. The group stands in what remains. */
  showGroup(base: Vec3, isResult: boolean): void {
    this.setView(0);
    const sway = Math.sin(performance.now() / 4000) * 0.25;
    const distance = (this.isPortrait() ? 6.6 : 5.2) + (isResult ? 1.6 : 0);
    const shift = this.isPortrait() ? 0 : Math.min(1.9, this.camera.aspect * 0.95);
    this.position.set(base.x + sway + shift * 0.4, base.y + (isResult ? 2.7 : 2.2), base.z - distance);
    this.focus.set(base.x + shift, base.y + (this.isPortrait() ? -0.75 : 1.1) + (isResult ? 0.35 : 0), base.z);
    this.camera.position.copy(this.position);
    this.camera.lookAt(this.focus);
  }

  /** Before the start: along the course from the finish to the grid, or once around the place. */
  showPlace(level: Level, courseTime: number, own: Vec3): void {
    const share = smoothStep(TITLE_STARTS, TITLE_ENDS, courseTime);
    if (level.course) {
      const { startLine, finishDistance, getHeight } = level.course;
      const distance = mix(finishDistance + 4, -startLine, share);
      const height = getHeight(distance) + mix(13, 10, share);
      this.camera.position.set(Math.sin(share * Math.PI * 2) * 10, height, -distance + 12);
      this.camera.lookAt(0, height - 11, -distance - 9);
    } else {
      const angle = this.input.yaw + (1 - share) * 2.6;
      const reach = mix(level.viewReach, level.viewReach * 0.55, share);
      this.camera.position.set(Math.sin(angle) * reach, mix(level.viewReach * 0.56, 9, share), Math.cos(angle) * reach);
      this.camera.lookAt(0, 0, 0);
    }
    this.position.copy(this.camera.position);
    this.focus.set(own.x, own.y + 1.2, own.z);
  }

  /** From behind her cloud across the whole raft. */
  showRider({ position: { x, y, z } }: PilotPose, seconds: number): void {
    this.setView(0);
    const outwards = this.isPortrait() ? 1.52 : 1.36;
    const follow = 1 - Math.exp(-5 * seconds);
    this.position.lerp(new THREE.Vector3(x * outwards, y + 4.2, z * outwards), follow);
    this.focus.lerp(new THREE.Vector3(x * 0.12, 0.2, z * 0.12), follow);
    this.camera.position.copy(this.position);
    this.camera.lookAt(this.focus);
  }

  /** Behind a pilot. Whoever watches sees a bit more of what is around her. */
  follow(pose: PilotPose, place: Place, seconds: number, isWatching: boolean, isStarting: boolean): void {
    const { position, velocity } = pose;
    const isRound = place.level.course === null;
    const portrait = this.isPortrait();
    const follow = 1 - Math.exp(-(isWatching ? 6 : 16) * seconds);
    const isFarAway = !isWatching && this.focus.distanceTo(new THREE.Vector3(position.x, position.y, position.z)) > 14;
    this.focus.x = mix(this.focus.x, position.x, isFarAway ? 1 : follow);
    this.focus.z = mix(this.focus.z, position.z, isFarAway ? 1 : follow);
    this.focus.y = mix(this.focus.y, Math.max(position.y, -4) + 1.3, isFarAway ? 1 : 1 - Math.exp(-7 * seconds));
    const speed = Math.hypot(velocity.x, velocity.y * 0.6, velocity.z);
    this.rush = mix(this.rush, isWatching ? 0 : clamp((speed - 5) / 8, 0, 1), 1 - Math.exp(-5 * seconds));
    const reach = (portrait ? 9.4 : 6.6) + (isRound ? 1.9 : 0) + (isWatching ? 2.4 : 0) + this.rush * 0.8;
    const { yaw, pitch } = this.input;
    this.position.set(
      this.focus.x + Math.sin(yaw) * Math.cos(pitch) * reach,
      this.focus.y + Math.sin(pitch) * reach + 0.6,
      this.focus.z + Math.cos(yaw) * Math.cos(pitch) * reach,
    );
    place.keepInside(this.position);
    if (isStarting) this.camera.position.lerp(this.position, 1 - Math.exp(-6 * seconds));
    else this.camera.position.copy(this.position);
    if (!this.isCalm) {
      // Hits shake the picture, speed widens it.
      this.shake = Math.max(0, this.shake - seconds * 1.4);
      const strength = this.shake ** 2 * 1.6;
      this.camera.position.x += Math.sin(performance.now() * 0.071) * strength;
      this.camera.position.y += Math.sin(performance.now() * 0.093) * strength;
      this.setView(this.rush);
    }
    // The bar for watching covers the lower part, so the pilot has to be a bit higher in the picture.
    this.camera.lookAt(this.focus.x - Math.sin(yaw) * 2, this.focus.y + (isWatching ? -0.7 : 0.5), this.focus.z - Math.cos(yaw) * 2);
  }
}
