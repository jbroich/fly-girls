import * as THREE from 'three';
import {
  HEAD_RADIUS, SEGMENT_COUNT, SEGMENT_RADIUS, SNAKE_COUNT, SNAKE_LEVEL, TILE, TILES, TILE_HALF_HEIGHT, WARNING_SECONDS, countSegments, getGoneAge, getGrownAge, getSnake, isTileUsed,
} from '../../shared/levels/snake.ts';
import { clamp, hashNumber } from '../../shared/math.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, join, pill } from '../shapes.ts';
import { STORM } from '../sky.ts';
import type { Weather } from '../sky.ts';
import { ArenaPlace } from './arena.ts';
import { createBlower, createDanceTile, createSnakeFold, createSnakeHead } from './novelties.ts';
import type { Moment } from './place.ts';

/** A night in magenta and turquoise. */
const PARTY_NIGHT: Weather = {
  ...STORM, high: '#120a3e', middle: '#4a1f86', low: '#d0489a', glow: '#ff6fae', sunDirection: [0.42, 0.74, 0.46], sunColor: '#ffe0f0', sunStrength: 2.7, ambience: 1.05,
  cloudLight: '#c88ae0', cloudShade: '#33206e', cloudGlow: '#ff7ac0',
};
/** Two shades per ring of the floor, so that everybody sees how far the edge is. */
const TILE_COLORS = [['#ffd23a', '#ffe17a'], ['#ff9a4a', '#ffb46e'], ['#ff6f9f', '#ff93b8'], ['#b97cff', '#cda0ff'], ['#5fa8ff', '#8ac2ff'], ['#3fd8c8', '#74e8dc'], ['#6fe08a', '#98ecac'], ['#ffd23a', '#ffe17a']]
  .map((colors) => colors.map((color) => new THREE.Color(color)));
const ALERT = new THREE.Color(1.5, 0.05, 0.04);
const SNAKE_COLORS = [['#7dff5a', '#ffe23a'], ['#ff8a2a', '#ff4f8b'], ['#3fd8ff', '#c07cff']].map((colors) => colors.map((color) => new THREE.Color(color)));
/** So long a tile that has been eaten can still be seen. */
const CRUMBLE_SECONDS = 0.7;
const GROW_SECONDS = 0.45;
const CONFETTI_COUNT = 160;

export class SnakePlace extends ArenaPlace {
  readonly weather = PARTY_NIGHT;
  private readonly tiles: THREE.InstancedMesh;
  /** Those that a snake is on the way to. They glow. */
  private readonly alerts: THREE.InstancedMesh;
  private readonly folds: THREE.InstancedMesh;
  private readonly heads: THREE.InstancedMesh;
  private readonly tongues: THREE.InstancedMesh;
  private readonly confetti: THREE.InstancedMesh;
  private readonly mirrorBall: THREE.Object3D;

  constructor() {
    super(SNAKE_LEVEL, { seatsAt: 27, islandsAt: 50, height: 0.6, podium: { x: 0, y: 0, z: 47 }, feet: [], drop: 4 });
    const tile = createDanceTile(TILE, TILE_HALF_HEIGHT);
    this.tiles = this.addInstances(tile, createLacquer({ emissive: '#8a5cff', emissiveIntensity: 0.05 }, true), TILES.length);
    this.alerts = this.addInstances(tile, createGlow('#ffffff', 1, { vertexColors: true }), TILES.length);
    this.tiles.castShadow = this.alerts.castShadow = this.alerts.receiveShadow = false;
    this.folds = this.addInstances(createSnakeFold(SEGMENT_RADIUS), painted, SNAKE_COUNT * SEGMENT_COUNT);
    this.heads = this.addInstances(createSnakeHead(HEAD_RADIUS), painted, SNAKE_COUNT);
    this.tongues = this.addInstances(createBlower(), painted, SNAKE_COUNT);
    this.confetti = this.addInstances(new THREE.PlaneGeometry(0.34, 0.2), createGlow('#ffffff', 1, { side: THREE.DoubleSide }), CONFETTI_COUNT);
    this.confetti.castShadow = this.confetti.receiveShadow = false;
    for (let flake = 0; flake < CONFETTI_COUNT; flake++) this.confetti.setColorAt(flake, TILE_COLORS[flake % 7]![0]!);
    this.mirrorBall = this.addMesh(createMirrorBall());
    this.mirrorBall.position.set(0, 17, -9);
    this.mirrorBall.castShadow = false;
    this.addSpinner(this.mirrorBall, 'y', 0.5);
    this.createStage(this.podium, { wall: '#6a2fb0', rays: '#8445c8', frame: '#ff4f8b', hull: 'violet' });
    this.createSurroundings();
  }

  override update(moment: Moment): void {
    super.update(moment);
    this.updateTiles(moment);
    this.updateSnakes(moment);
    this.updateConfetti(moment.time);
  }

  private updateTiles({ courseTime, state, time, beat, effects, poses }: Moment): void {
    const isPlaying = courseTime > -100;
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    let [quiet, alert] = [0, 0];
    TILES.forEach(({ x, z, ring, column, row }, tile) => {
      const age = isPlaying ? getGoneAge(tile, courseTime, state) : -10;
      if (!isTileUsed(tile, state.groupSize) || age > CRUMBLE_SECONDS) return;
      const own = TILE_COLORS[ring % TILE_COLORS.length]![(column + row) & 1]!;
      if (age < -WARNING_SECONDS) {
        const grown = isPlaying ? getGrownAge(tile, courseTime, state) : null;
        const size = grown === null ? 1 : Math.min(1, grown / GROW_SECONDS);
        // The floor lights up in rings with the beat.
        const pulse = Math.max(0, 1 - Math.abs(((beat * 1.5) % 9) - ring) * 1.2) * 0.35;
        this.tiles.setMatrixAt(quiet, matrix.makeScale(size, size, size).setPosition(x, -TILE_HALF_HEIGHT, z));
        this.tiles.setColorAt(quiet++, color.copy(own).multiplyScalar(1.12 + pulse));
        return;
      }
      // Trembles more and more, then the snake has it.
      const danger = clamp(1 + age / WARNING_SECONDS, 0, 1);
      const gone = clamp(age / CRUMBLE_SECONDS, 0, 1);
      position.set(x + Math.sin(time * 61 + tile) * 0.05 * danger, -TILE_HALF_HEIGHT - gone ** 2 * 3.4, z + Math.cos(time * 53 + tile) * 0.05 * danger);
      rotation.setFromEuler(new THREE.Euler(gone * (hashNumber(tile) - 0.5) * 2.4, 0, gone * (hashNumber(tile * 3) - 0.5) * 2.4));
      this.alerts.setMatrixAt(alert, matrix.compose(position, rotation, scale.setScalar(1 - gone * 0.8)));
      const blink = 0.55 + 0.45 * Math.sin(time * (16 + danger * 22));
      this.alerts.setColorAt(alert++, color.copy(own).lerp(ALERT, gone > 0 ? 1 : 0.6 + 0.4 * blink));
      if (gone > 0 && gone < 0.12) effects.addSparks({ x, y: 0.1, z }, 2);
    });
    // Whoever is still up when all is over dances on the last one, wherever she is.
    for (const pose of poses.values()) {
      if (!isPlaying || !pose.isDancing || quiet >= TILES.length) continue;
      this.tiles.setMatrixAt(quiet, matrix.makeTranslation(pose.position.x, pose.position.y - TILE_HALF_HEIGHT - 0.01, pose.position.z));
      this.tiles.setColorAt(quiet++, TILE_COLORS[0]![0]!);
    }
    this.tiles.count = quiet;
    this.alerts.count = alert;
    for (const mesh of [this.tiles, this.alerts]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private updateSnakes({ courseTime, state, time, beat }: Moment): void {
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();
    let [folds, heads] = [0, 0];
    for (let snake = 0; snake < SNAKE_COUNT; snake++) {
      const shape = courseTime > -100 ? getSnake(snake, courseTime, state) : null;
      if (!shape) continue;
      const colors = SNAKE_COLORS[snake]!;
      const { head, segments } = shape;
      const length = countSegments(courseTime);
      segments.forEach(({ position: { x, y, z }, facing }, index) => {
        // Waves run through the paper, and the tail gets thinner.
        const swell = 1 + Math.sin(time * 9 - index * 0.9) * 0.07;
        const thin = clamp((length - index) * 0.45, 0, 1);
        position.set(x, y + 0.62 + Math.sin(time * 7 - index * 0.8) * 0.06, z);
        this.folds.setMatrixAt(folds, matrix.compose(position, rotation.setFromEuler(new THREE.Euler(0, facing, 0)), scale.set(swell * thin, swell * thin, 1.12 * Math.max(0.3, thin))));
        this.folds.setColorAt(folds++, colors[index % 2]!);
      });
      const chew = Math.abs(Math.sin(time * 9 + snake));
      position.set(head.position.x, head.position.y + 0.95 + chew * 0.1, head.position.z);
      rotation.setFromEuler(new THREE.Euler(chew * 0.1 - 0.05, head.facing, Math.sin(time * 4 + snake) * 0.1, 'YXZ'));
      this.heads.setMatrixAt(heads, matrix.compose(position, rotation, scale.set(1 + chew * 0.05, 1 - chew * 0.05, 1)));
      this.heads.setColorAt(heads, colors[0]!);
      // The blower shoots out with every second beat.
      const blow = Math.max(0.12, Math.sin(((beat / 2 + snake * 0.4) % 1) * Math.PI) ** 3);
      const mouth = new THREE.Vector3(0, -HEAD_RADIUS * 0.24, -HEAD_RADIUS * 1.15).applyQuaternion(rotation).add(position);
      this.tongues.setMatrixAt(heads++, matrix.compose(mouth, rotation, scale.set(1, 1, blow * 2.1)));
    }
    this.folds.count = folds;
    this.heads.count = this.tongues.count = heads;
    for (const mesh of [this.folds, this.heads, this.tongues]) mesh.instanceMatrix.needsUpdate = true;
    for (const mesh of [this.folds, this.heads]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private updateConfetti(time: number): void {
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    for (let flake = 0; flake < CONFETTI_COUNT; flake++) {
      const height = 26 - ((time * (1.1 + hashNumber(flake) * 1.2) + hashNumber(flake * 3) * 38) % 38);
      const [angle, away] = [hashNumber(flake * 5) * Math.PI * 2, 8 + hashNumber(flake * 7) * 30];
      rotation.setFromEuler(new THREE.Euler(time * (1.4 + hashNumber(flake * 11)) + flake, time * 0.9 + flake, 0));
      this.confetti.setMatrixAt(flake, matrix.compose(new THREE.Vector3(Math.cos(angle) * away + Math.sin(time * 0.9 + flake) * 0.8, height, Math.sin(angle) * away), rotation, one));
    }
    this.confetti.instanceMatrix.needsUpdate = true;
  }
}

/** A giant mirror ball, held by three balloons. */
function createMirrorBall(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [ball(2.5, '#7a6ab8', { finish: 'metal' }, 22)];
  const rows = 11;
  for (let row = 0; row < rows; row++) {
    const lift = ((row + 0.5) / rows - 0.5) * Math.PI;
    const count = Math.max(4, Math.round(Math.cos(lift) * 22));
    for (let mirror = 0; mirror < count; mirror++) {
      const angle = ((mirror + (row % 2) * 0.5) / count) * Math.PI * 2;
      const color = ['#e8f4ff', '#ffb0dc', '#a8e8ff', '#fff0b0'][(mirror * 3 + row) % 4]!;
      parts.push(ball(0.36, color, { at: [Math.cos(lift) * Math.sin(angle) * 2.5, Math.sin(lift) * 2.5, Math.cos(lift) * Math.cos(angle) * 2.5], turn: [-lift, angle, 0], scale: [0.95, 0.95, 0.24], finish: 'metal' }, 6));
    }
  }
  parts.push(pill(0.07, 4, PALETTE.cream, { at: [0, 4.3, 0] }), ...[0, 1, 2].map((balloon) => {
    const angle = (balloon / 3) * Math.PI * 2;
    return ball(1.7, [PALETTE.coral, PALETTE.sun, PALETTE.mint][balloon]!, { at: [Math.sin(angle) * 1.5, 7.6, Math.cos(angle) * 1.5], scale: [1, 1.2, 1] }, 18);
  }));
  return join(parts);
}
