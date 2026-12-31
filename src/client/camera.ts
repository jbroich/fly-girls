import * as THREE from 'three';
import type { Level } from '../shared/level.ts';
import { clamp, mix, smoothStep } from '../shared/math.ts';
import type { Vec3 } from '../shared/math.ts';
import type { Input } from './input.ts';
import type { PilotPose } from './pilot.ts';
import type { Place } from './world/place.ts';

/* Where the camera is and what it looks at. */

/** Course time at which the title of the level is gone. */
export const TITLE_ENDS = -3.2;
const TITLE_STARTS = -7;
/** The look around the place turns into the view of the own pilot in between, without any cut. */
const COMING_BACK = { from: -4.6, to: -1.7 };

/** How to follow a pilot. */
export interface Following {
  isWatching: boolean;
  /** Whoever falls below this height is not followed any further. */
  lowest: number;
}

export class Director {
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 700);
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
    this.camera.fov = (this.isPortrait() ? 68 : 60) + rush * 9;
    this.camera.updateProjectionMatrix();
  }

  /** Before a flight: the own pilot in the middle of the picture, the others behind her. */
  showMenu({ x, y, z }: Vec3): void {
    this.setView(0);
    const sway = Math.sin(performance.now() / 3200);
    const isPortrait = this.isPortrait();
    this.position.set(x + sway * 0.55, y + (isPortrait ? 1.75 : 1.35), z - (isPortrait ? 5.6 : 3.7));
    // On a phone, the lower half belongs to the buttons.
    this.focus.set(x, y + (isPortrait ? -0.62 : 0.8), z);
    this.look();
  }

  /** The winners: first close to the best one, then back until the steps and the crowd are in the picture. */
  showWinners({ x, y, z }: Vec3, seconds: number): void {
    this.setView(0);
    const share = smoothStep(1.1, 2.9, seconds);
    const angle = Math.sin(seconds * 0.35) * 0.16 + mix(-0.5, 0, smoothStep(0, 2, seconds));
    const reach = mix(3.3, this.isPortrait() ? 8.6 : 6.4, share);
    this.position.set(x + Math.sin(angle) * reach, y + mix(1.6, 2.7, share), z - Math.cos(angle) * reach);
    this.focus.set(x, y + mix(2.3, this.isPortrait() ? 0.9 : 1.7, share), z);
    this.look();
  }

  /** The end of a round: once around somebody who is dancing, or around the empty place. */
  showCheer(level: Level, { x, y, z }: Vec3, seconds: number, isClose: boolean): void {
    this.setView(0);
    // Beside a course there is no room for the camera, so it only sways behind her.
    const angle = level.course ? Math.sin(seconds) * 0.4 : this.input.yaw + 0.2 + seconds * 0.4;
    const reach = (isClose ? 5.4 : level.viewReach * 0.55) + (this.isPortrait() ? 1.8 : 0);
    const ease = 1 - Math.exp(-seconds * 3);
    this.position.lerp(new THREE.Vector3(x + Math.sin(angle) * reach, y + reach * (isClose ? 0.36 : 0.45), z + Math.cos(angle) * reach), ease);
    this.focus.lerp(new THREE.Vector3(x, y + (isClose ? 0.9 : 0), z), ease);
    this.look();
  }

  private look(): void {
    this.camera.position.copy(this.position);
    this.camera.lookAt(this.focus);
  }

  /** Before the start: around the place, and from there behind the own pilot. */
  showStart(pose: PilotPose, place: Place, courseTime: number, seconds: number, following: Following): void {
    const share = smoothStep(COMING_BACK.from, COMING_BACK.to, courseTime);
    this.follow(pose, place, seconds, following);
    if (share >= 1) return;
    const position = this.camera.position.clone();
    const rotation = this.camera.quaternion.clone();
    this.showPlace(place.level, courseTime);
    this.camera.position.lerp(position, share);
    this.camera.quaternion.slerp(rotation, share);
  }

  /** Along the course from the finish to the grid, or once around. */
  showPlace(level: Level, courseTime: number): void {
    const share = smoothStep(TITLE_STARTS, TITLE_ENDS, courseTime);
    if (level.course) {
      const { startLine, finishDistance, getHeight } = level.course;
      const distance = mix(finishDistance + 4, -startLine, share);
      const height = getHeight(distance) + mix(13, 10, share);
      this.camera.position.set(Math.sin(share * Math.PI * 2) * 10, height, -distance + 12);
      this.camera.lookAt(0, height - 11, -distance - 9);
    } else {
      const angle = this.input.yaw + (1 - share) * 2.6;
      const reach = mix(level.viewReach * 0.86, level.viewReach * 0.5, share);
      // High above the stands first, and down only once it is inside of them.
      this.camera.position.set(Math.sin(angle) * reach, mix(level.viewReach * 0.5, 6.5, share ** 2), Math.cos(angle) * reach);
      this.camera.lookAt(0, 0, 0);
    }
  }

  /** From behind her cloud across the whole raft. */
  showRider({ position: { x, y, z } }: PilotPose, seconds: number): void {
    this.setView(0);
    const outwards = this.isPortrait() ? 1.52 : 1.36;
    const follow = 1 - Math.exp(-5 * seconds);
    this.position.lerp(new THREE.Vector3(x * outwards, y + 4.2, z * outwards), follow);
    this.focus.lerp(new THREE.Vector3(x * 0.12, 0.2, z * 0.12), follow);
    this.look();
  }

  /** Behind a pilot. Whoever watches sees a bit more of what is around her. */
  follow(pose: PilotPose, place: Place, seconds: number, { isWatching, lowest }: Following): void {
    const { position, velocity } = pose;
    const isRound = place.level.course === null;
    const portrait = this.isPortrait();
    const follow = 1 - Math.exp(-(isWatching ? 6 : 16) * seconds);
    const isFarAway = !isWatching && this.focus.distanceTo(new THREE.Vector3(position.x, position.y, position.z)) > 14;
    this.focus.x = mix(this.focus.x, position.x, isFarAway ? 1 : follow);
    this.focus.z = mix(this.focus.z, position.z, isFarAway ? 1 : follow);
    this.focus.y = mix(this.focus.y, Math.max(position.y, lowest) + 1.3, isFarAway ? 1 : 1 - Math.exp(-7 * seconds));
    const speed = Math.hypot(velocity.x, velocity.y * 0.6, velocity.z);
    this.rush = mix(this.rush, isWatching ? 0 : clamp((speed - 5) / 8, 0, 1), 1 - Math.exp(-5 * seconds));
    const reach = (portrait ? 8.8 : 6.2) + (isRound ? 1 : 0) + (isWatching ? 2.2 : 0) + this.rush * 0.8;
    const { yaw, pitch } = this.input;
    this.position.set(
      this.focus.x + Math.sin(yaw) * Math.cos(pitch) * reach,
      this.focus.y + Math.sin(pitch) * reach + 0.6,
      this.focus.z + Math.cos(yaw) * Math.cos(pitch) * reach,
    );
    place.keepInside(this.position);
    this.camera.position.copy(this.position);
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
