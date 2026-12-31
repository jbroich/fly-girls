import * as THREE from 'three';
import { BALCONY_TOP, SCARF_LEVEL, SQUARES, getSquareIndex } from '../../shared/levels/scarf.ts';
import { MAX_PILOTS } from '../../shared/protocol.ts';
import type { Solid } from '../../shared/solid.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, dome, join, ring, tube } from '../shapes.ts';
import { NOON } from '../sky.ts';
import type { Weather } from '../sky.ts';
import { ArenaPlace } from './arena.ts';
import { createBalcony, createBuoy, createGoldenCollar, createGoldenTail, createRoundFloor, createTurnstileArm } from './gadgets.ts';
import { createIsland } from './islands.ts';
import { CHALK, circleMarkings, scatterAround } from './floor-details.ts';
import { Markings, getMarkingMaterial } from './markings.ts';
import { createSequence } from './place.ts';
import type { Moment } from './place.ts';
import { createSpring } from './toys.ts';

/** Bright midday with a touch of rose, for a square full of colors. */
const SQUARE_NOON: Weather = {
  ...NOON, high: '#1f63d8', middle: '#66bdf4', low: '#ffe3ea', glow: '#ffd0a8', sunDirection: [0.52, 0.78, 0.4], cloudLight: '#fff6f4', cloudShade: '#8a92e4', cloudGlow: '#ffb9b0',
};
const NECK_HEIGHT = 0.83;

export class ScarfPlace extends ArenaPlace {
  readonly weather = SQUARE_NOON;
  /** What belongs to the small and to the large square. */
  private readonly squares: THREE.Group[] = [];
  private readonly springs: THREE.Object3D[] = [];
  private readonly collars: THREE.InstancedMesh;
  private readonly tails: THREE.InstancedMesh;
  /** Golden rings at the feet, so that a scarf can be found in a crowd. */
  private readonly spots: THREE.InstancedMesh;

  constructor() {
    super(SCARF_LEVEL, { seatsAt: 25, islandsAt: 50, height: 1.4, podium: { x: 0, y: 0, z: 45 }, feet: [{ x: -5, y: -13, z: 0 }, { x: 5, y: -13, z: 0 }] });
    this.createSolids();
    SQUARES.forEach(({ radius, carousel }, size) => {
      const group = new THREE.Group();
      this.addMesh(join([
        createRoundFloor(radius, 1, size ? { rim: [PALETTE.coral, PALETTE.cream], band: ['#6fcfe8', '#58bfdc'], middle: [PALETTE.petrol, '#1b7f95'] } : { rim: [PALETTE.mint, PALETTE.cream], band: ['#a99bf7', '#9888f0'], middle: [PALETTE.coral, '#ff8a6d'] }),
        ring(radius - 0.05, 0.16, PALETTE.sun, { at: [0, -0.5, 0], turn: [Math.PI / 2, 0, 0] }),
        createIsland({ width: radius * 0.94, depth: radius * 0.94, height: 9, hull: size ? 'cobalt' : 'coral', at: [0, -0.7, 0], hasLawn: false }),
        ring(carousel + 0.25, 0.2, PALETTE.petrol, { at: [0, 0.02, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.6] }),
      ]), painted, group);
      const markings = new Markings();
      circleMarkings(markings, 'chevrons', { count: Math.round(carousel * 3), radius: carousel + 1.5, size: [1.15, 1.4], color: CHALK, strength: 0.75 });
      circleMarkings(markings, 'dash', { count: Math.round(radius * 4), radius: radius * 0.8, size: [0.13, 0.8], color: CHALK, strength: 0.8 });
      circleMarkings(markings, 'wings', { count: 8, radius: radius * 0.68, size: [2.3, 2.3], color: CHALK, strength: 0.45, isOutwards: true, start: 0.39 });
      circleMarkings(markings, 'star', { count: 12, radius: radius * 0.91, size: [1.1, 1.1], color: PALETTE.ink, strength: 0.22, isOutwards: true });
      scatterAround(markings, Math.round(radius * 1.9), createSequence(size + 5), '#1f5a78', carousel + 2.6, radius * 0.78);
      this.addMesh(markings.build(), getMarkingMaterial(), group).castShadow = false;
      this.squares.push(group);
      this.group.add(group);
    });
    const cloth = createLacquer({ emissive: '#ff8a00', emissiveIntensity: 0.3 }, true);
    this.collars = this.addInstances(createGoldenCollar(), cloth, MAX_PILOTS);
    this.tails = this.addInstances(createGoldenTail(), cloth, MAX_PILOTS);
    this.spots = this.addInstances(new THREE.RingGeometry(0.52, 0.72, 32).rotateX(-Math.PI / 2), createGlow('#ffb400', 1.25, { transparent: true, opacity: 0.85, depthWrite: false }), MAX_PILOTS);
    this.spots.castShadow = this.spots.receiveShadow = false;
    this.collars.count = this.tails.count = this.spots.count = 0;
    this.createStage(this.podium, { wall: '#f0559a', rays: '#ff7db4', frame: PALETTE.sun, hull: 'violet' });
    this.createSurroundings([{ x: 0, y: -11.2, z: 0, size: 7.5, turn: 0 }]);
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    const { look, shape, variant } = solid;
    if (shape.kind === 'box') {
      if (look === 'balcony') return createBalcony(shape.half, BALCONY_TOP, variant);
      return look === 'turnstile' ? createTurnstileArm(shape.half) : super.createSpecial(solid);
    }
    const { radius, halfHeight } = shape;
    if (look === 'spring') return createSpring(radius, halfHeight);
    if (look === 'buoy') return createBuoy(radius, halfHeight, variant);
    if (look === 'carousel') {
      const bulbs = Math.round(radius * 5);
      return join([
        createRoundFloor(radius, 0.4, { rim: [PALETTE.petrol, PALETTE.cream], band: ['#ff8a6d', PALETTE.coral], middle: [PALETTE.sun, '#ffd766'] }).translate(0, halfHeight, 0),
        tube(radius * 0.94, radius * 0.94, halfHeight * 2 - 0.35, PALETTE.petrol, { at: [0, -0.18, 0] }, 40),
        ...Array.from({ length: bulbs }, (_, bulb) => ball(0.12, bulb % 2 ? '#fff0b8' : PALETTE.coral, { at: [Math.cos((bulb / bulbs) * Math.PI * 2) * radius * 0.95, 0, -Math.sin((bulb / bulbs) * Math.PI * 2) * radius * 0.95] }, 8)),
        dome(0.35, Math.PI / 2, PALETTE.cream, { at: [0, halfHeight, 0], scale: [1, 0.35, 1] }, 18),
      ]);
    }
    if (look === 'hub') return join([tube(radius, radius * 1.25, halfHeight * 2, PALETTE.petrol, {}, 20), ball(radius * 1.1, PALETTE.sun, { at: [0, halfHeight, 0] }, 16)]);
    return super.createSpecial(solid);
  }

  /** Which of the two squares is used is only known in the round, so even what stands still is drawn on its own. */
  protected override isSingle(solid: Solid): boolean {
    return solid.look !== 'plaza';
  }

  protected override createMover(solid: Solid): THREE.Object3D {
    const object = super.createMover(solid);
    if (solid.look === 'spring') this.springs.push(object);
    return object;
  }

  override releaseSpring({ x, z }: { x: number; z: number }): void {
    const nearest = this.springs.filter((spring) => spring.visible).reduce((best, spring) => (
      Math.hypot(spring.position.x - x, spring.position.z - z) < Math.hypot(best.position.x - x, best.position.z - z) ? spring : best
    ));
    nearest.children[0]!.scale.y = 4;
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { state, seconds, beat, time, poses, scores } = moment;
    this.squares.forEach((square, size) => (square.visible = getSquareIndex(state.groupSize) === size));
    for (const { children: [spring] } of this.springs) spring!.scale.y += (1 + Math.max(0, 0.25 - (beat % 1)) - spring!.scale.y) * Math.min(1, seconds * 9);
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    let count = 0;
    for (const [id, { position, facing, velocity, action }] of poses) {
      if (!scores.get(id) || count >= MAX_PILOTS) continue;
      const isLying = action === 'tumble' || action === 'dive';
      const neck = new THREE.Vector3(position.x, position.y + (isLying ? 0.5 : NECK_HEIGHT), position.z);
      this.collars.setMatrixAt(count, matrix.compose(neck, rotation.setFromEuler(new THREE.Euler(0, facing, 0, 'YXZ')), one));
      // The faster she is, the more it flies.
      const speed = Math.hypot(velocity.x, velocity.z);
      const hang = Math.max(-0.12, 0.62 - speed * 0.13) + Math.sin(time * 11 + id) * 0.14 + velocity.y * 0.05;
      const length = 1.35 + Math.min(0.6, speed * 0.09);
      neck.x += Math.sin(facing) * 0.22;
      neck.z += Math.cos(facing) * 0.22;
      this.tails.setMatrixAt(count, matrix.compose(neck, rotation.setFromEuler(new THREE.Euler(hang, facing + Math.sin(time * 8 + id * 2) * 0.22, 0, 'YXZ')), new THREE.Vector3(1.2, 1.2, length)));
      const pulse = 1 + Math.max(0, 0.18 - (beat % 1) * 0.5);
      this.spots.setMatrixAt(count, matrix.makeScale(pulse, 1, pulse).setPosition(position.x, position.y + 0.05, position.z));
      count++;
    }
    for (const mesh of [this.collars, this.tails, this.spots]) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
