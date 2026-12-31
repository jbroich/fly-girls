import * as THREE from 'three';
import { ALARM_LEVEL, FACES, WAVES, getFaceIndex, getWave } from '../../shared/levels/alarm.ts';
import { clamp } from '../../shared/math.ts';
import { MAX_PILOTS } from '../../shared/protocol.ts';
import type { Solid } from '../../shared/solid.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, buildSimple, dome, join, pill, place, ring, tube } from '../shapes.ts';
import { MORNING } from '../sky.ts';
import type { Weather } from '../sky.ts';
import { ArenaPlace } from './arena.ts';
import { CHALK, circleMarkings, scatterAround } from './floor-details.ts';
import { createIsland } from './islands.ts';
import { Markings, getMarkingMaterial } from './markings.ts';
import { createAlarmClock, createBell, createClockHand, createCog } from './novelties.ts';
import { createSequence } from './place.ts';
import type { Moment } from './place.ts';
import { createSpring } from './toys.ts';

/** Far too early in the morning. */
const SUNRISE: Weather = {
  ...MORNING, high: '#3d6fd0', middle: '#9fb4f0', low: '#ffe0c0', glow: '#ff9f6a', sunDirection: [0.6, 0.6, 0.45], sunColor: '#ffe6bc', cloudLight: '#fff3e6', cloudShade: '#8f8fe0', cloudGlow: '#ffb08a',
};
const HEAD_HEIGHT = 2.25;
const RIM_STEPS = 72;

export class AlarmPlace extends ArenaPlace {
  readonly weather = SUNRISE;
  /** What belongs to the small and to the large clock. */
  private readonly faces: THREE.Group[] = [];
  private readonly springs: THREE.Object3D[] = [];
  private readonly bells: THREE.Object3D[] = [];
  private readonly clocks: THREE.InstancedMesh;
  /** Red rings at the feet, so that everybody sees from whom to run away. */
  private readonly spots: THREE.InstancedMesh;
  /** Around the rim runs a light that shows how much time is left. */
  private readonly fuse: THREE.InstancedMesh;

  constructor() {
    super(ALARM_LEVEL, { seatsAt: 26, islandsAt: 50, height: 1.4, podium: { x: 0, y: 0, z: 46 }, feet: [{ x: 0, y: -14, z: 0 }] });
    this.createSolids();
    FACES.forEach(({ radius }, size) => {
      const group = new THREE.Group();
      const reach = radius + 0.5;
      this.addMesh(join([
        tube(reach, reach * 0.93, 1.5, PALETTE.coral, { at: [0, -0.78, 0] }, 64), ring(reach, 0.24, PALETTE.sun, { at: [0, -0.35, 0], turn: [Math.PI / 2, 0, 0] }),
        // Two bells and a hammer like on every alarm clock, but as large as houses. They hang behind the upper edge.
        ...[-1, 1].flatMap((side) => [
          pill(0.42, 4.6, PALETTE.steel, { at: [side * reach * 0.42, 1.2, -reach - 1.2], turn: [-0.5, 0, 0] }), place(createGiantBell(reach * 0.3), { at: [side * reach * 0.42, 3.4, -reach - 2.6], turn: [-0.35, 0, -side * 0.3] }),
        ]),
        createIsland({ width: reach * 0.9, depth: reach * 0.9, height: 9.5, hull: 'petrol', at: [0, -1.2, 0], hasLawn: false }),
      ]), painted, group);
      const face = new THREE.Mesh(new THREE.CircleGeometry(reach - 0.02, 72).rotateX(-Math.PI / 2), createLacquer({ map: createFacePicture(), roughness: 0.62, clearcoat: 0.3, clearcoatRoughness: 0.4 }));
      face.position.y = 0.006;
      face.receiveShadow = true;
      group.add(face);
      const markings = new Markings();
      circleMarkings(markings, 'propeller', { count: 4, radius: radius * 0.6, size: [1.7, 1.7], color: '#c9772f', strength: 0.35, isOutwards: true, start: Math.PI / 4 });
      circleMarkings(markings, 'arrow', { count: 12, radius: radius * 0.44, size: [0.7, 0.7], color: CHALK, strength: 0.75, start: 0.26 });
      scatterAround(markings, Math.round(radius * 1.1), createSequence(size + 21), '#7a3f1c', radius * 0.55, radius * 0.92, 0.008);
      this.addMesh(markings.build(), getMarkingMaterial(), group).castShadow = false;
      this.addMesh(join(buildSimple(() => Array.from({ length: 24 }, (_, screw) => ball(0.16, PALETTE.sun, { at: [Math.cos((screw / 24) * Math.PI * 2 + 0.13) * (radius + 0.18), 0.02, Math.sin((screw / 24) * Math.PI * 2 + 0.13) * (radius + 0.18)], scale: [1, 0.4, 1] }, 9)))), painted, group).castShadow = false;
      this.faces.push(group);
      this.group.add(group);
    });
    this.clocks = this.addInstances(createAlarmClock(), createLacquer({ emissive: '#ff2a10', emissiveIntensity: 0.05 }, true), MAX_PILOTS);
    this.spots = this.addInstances(new THREE.RingGeometry(0.55, 0.82, 32).rotateX(-Math.PI / 2), createGlow('#ff3018', 1.5, { transparent: true, opacity: 0.85, depthWrite: false }), MAX_PILOTS);
    this.fuse = this.addInstances(new THREE.SphereGeometry(0.2, 8, 6), createGlow('#ffffff', 1), RIM_STEPS);
    this.spots.castShadow = this.spots.receiveShadow = this.fuse.castShadow = this.fuse.receiveShadow = false;
    this.clocks.count = this.spots.count = 0;
    this.createStage(this.podium, { wall: '#3d7fe0', rays: '#5c98ee', frame: PALETTE.sun, hull: 'coral' });
    this.createSurroundings();
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    const { look, shape, variant } = solid;
    if (shape.kind === 'box') {
      if (look === 'clockhand') return createClockHand(shape.half, variant % 2 === 0);
      if (look !== 'clockrim') return super.createSpecial(solid);
      const { x, y, z } = shape.half;
      // Low bars instead of a wall, so that the picture stays open
      return join([
        ...[-0.92, 0.02, 0.9].map((height, bar) => pill(0.13, z * 2, bar === 1 ? PALETTE.cream : PALETTE.coral, { at: [0, y * height, 0], turn: [Math.PI / 2, 0, 0] })), tube(0.17, 0.2, y * 2, PALETTE.petrol, { at: [x * 0.1, 0, -z] }, 12), ball(0.27, PALETTE.sun, { at: [x * 0.1, y + 0.05, -z] }, 12),
      ]);
    }
    const { radius, halfHeight } = shape;
    switch (look) {
      case 'cog': return createCog(radius, halfHeight, variant);
      case 'bell': return createBell(radius, halfHeight * 2, variant);
      case 'spring': return createSpring(radius, halfHeight);
      case 'clockhub': return join([tube(radius * 0.8, radius, halfHeight * 2, PALETTE.petrol, {}, 28), dome(radius * 0.85, Math.PI / 2, PALETTE.sun, { at: [0, halfHeight * 0.9, 0], scale: [1, 0.7, 1] }, 24), ring(radius * 0.92, 0.12, PALETTE.cream, { at: [0, halfHeight * 0.5, 0], turn: [Math.PI / 2, 0, 0] })]);
      default: return super.createSpecial(solid);
    }
  }

  /** Which of the two clocks is used is only known in the round, so even what stands still is drawn on its own. */
  protected override isSingle(): boolean {
    return true;
  }

  protected override createMover(solid: Solid): THREE.Object3D {
    const object = super.createMover(solid);
    if (solid.look === 'spring') this.springs.push(object);
    if (solid.look === 'bell') this.bells.push(object.children[0]!);
    // The picture lies on top of the round floor.
    if (solid.look === 'clockface') object.children[0]!.visible = false;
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
    const { state, seconds, time, beat, poses, scores, courseTime } = moment;
    const size = getFaceIndex(state.groupSize);
    this.faces.forEach((face, index) => (face.visible = index === size));
    for (const { children: [spring] } of this.springs) spring!.scale.y += (1 + Math.max(0, 0.25 - (beat % 1)) - spring!.scale.y) * Math.min(1, seconds * 9);
    const wave = getWave(courseTime);
    const left = wave ? wave.rings - courseTime : Infinity;
    const isRinging = WAVES.some(({ rings }) => courseTime >= rings && courseTime < rings + 1);
    for (const [index, bell] of this.bells.entries()) bell.rotation.z = isRinging ? Math.sin(time * 60 + index) * 0.1 : 0;
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    // The less time is left, the wilder they shake.
    const hurry = clamp(1 - left / 7, 0, 1);
    let count = 0;
    for (const [id, { position }] of poses) {
      if (!scores.get(id) || count >= MAX_PILOTS) continue;
      const pulse = 1 + (0.08 + hurry * 0.2) * Math.sin(time * (9 + hurry * 22) + id);
      rotation.setFromEuler(new THREE.Euler(0, time * 2.2 + id, Math.sin(time * (26 + hurry * 30) + id) * (0.08 + hurry * 0.3)));
      this.clocks.setMatrixAt(count, matrix.compose(new THREE.Vector3(position.x, position.y + HEAD_HEIGHT + Math.abs(Math.sin(time * 7 + id)) * 0.12, position.z), rotation, new THREE.Vector3(pulse, pulse, pulse).multiplyScalar(1.25)));
      this.spots.setMatrixAt(count, matrix.makeScale(pulse * 1.05, 1, pulse * 1.05).setPosition(position.x, position.y + 0.05, position.z));
      count++;
    }
    this.clocks.count = this.spots.count = count;
    this.clocks.instanceMatrix.needsUpdate = this.spots.instanceMatrix.needsUpdate = true;
    this.updateFuse(size, wave ? left / (wave.rings - wave.from) : 0, time, isRinging);
  }

  private updateFuse(size: number, share: number, time: number, isRinging: boolean): void {
    const reach = FACES[size]!.radius + 0.62;
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    for (let step = 0; step < RIM_STEPS; step++) {
      // Burns away like the hand of a clock, starting at the top
      const angle = (step / RIM_STEPS) * Math.PI * 2;
      this.fuse.setMatrixAt(step, matrix.makeTranslation(Math.sin(angle) * reach, 2.42, -Math.cos(angle) * reach));
      const isLit = step / RIM_STEPS < share;
      if (isRinging) color.set('#ff3018').multiplyScalar(1.4 + Math.sin(time * 40 + step) * 0.9);
      else if (isLit) color.set(share < 0.35 ? '#ff4a20' : '#ffc22e').multiplyScalar(1.5);
      else color.set('#54406e');
      this.fuse.setColorAt(step, color);
    }
    this.fuse.instanceMatrix.needsUpdate = this.fuse.instanceColor!.needsUpdate = true;
  }
}

function createGiantBell(radius: number): THREE.BufferGeometry {
  return join([
    dome(radius, Math.PI / 2, PALETTE.sun, {}, 34), ring(radius, 0.26, PALETTE.cream, { turn: [Math.PI / 2, 0, 0] }), tube(radius * 0.98, radius * 0.98, 0.1, '#c9821a', {}, 34), ball(0.5, PALETTE.ink, { at: [0, radius + 0.3, 0] }, 14),
  ]);
}

/** The face of a clock, seen from above. Twelve is far away from the camera. */
function createFacePicture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;
  const middle = size / 2;
  const fillCircle = (share: number, color: string): void => {
    context.fillStyle = color;
    context.beginPath();
    context.arc(middle, middle, middle * share, 0, Math.PI * 2);
    context.fill();
  };
  fillCircle(1, '#0f5c6e');
  fillCircle(0.955, '#f6deb4');
  // Twelve pieces like of a cake, in two shades
  for (let hour = 0; hour < 12; hour += 2) {
    context.beginPath();
    context.moveTo(middle, middle);
    context.arc(middle, middle, middle * 0.955, (hour / 12) * Math.PI * 2, ((hour + 1) / 12) * Math.PI * 2);
    context.closePath();
    context.fillStyle = '#f3c98a';
    context.fill();
  }
  fillCircle(0.52, '#8fd4ff');
  fillCircle(0.49, '#a4d8f4');
  fillCircle(0.27, '#ff9d8a');
  fillCircle(0.245, '#ffa893');
  for (let minute = 0; minute < 60; minute++) {
    const angle = (minute / 60) * Math.PI * 2;
    const isHour = minute % 5 === 0;
    context.strokeStyle = isHour ? '#e8365d' : '#0f5c6e';
    context.lineWidth = isHour ? 13 : 5;
    context.lineCap = 'round';
    context.beginPath();
    for (const share of [0.93, isHour ? 0.87 : 0.9]) context.lineTo(middle + Math.sin(angle) * middle * share, middle - Math.cos(angle) * middle * share);
    context.stroke();
  }
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = `900 ${size * 0.105}px "Unbounded Variable", sans-serif`;
  context.fillStyle = '#16323d';
  for (let hour = 1; hour <= 12; hour++) {
    const angle = (hour / 12) * Math.PI * 2;
    context.fillText(String(hour), middle + Math.sin(angle) * middle * 0.71, middle - Math.cos(angle) * middle * 0.71);
  }
  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = 8;
  return picture;
}
