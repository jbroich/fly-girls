import * as THREE from 'three';
import { BALLS, BUMPERS, BUMPER_HEIGHT, EJECTOR_RADIUS, EJECTOR_WARNING, MOST_EJECTORS, PINBALL_LEVEL, SLINGS, TABLE_HALF, TILTS, getBall, getBallDrop, getBumperHits, getEjectors, getTableRotation } from '../../shared/levels/pinball.ts';
import { clamp, hashNumber } from '../../shared/math.ts';
import type { Solid } from '../../shared/solid.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, join, pill, ring, tube } from '../shapes.ts';
import { EVENING } from '../sky.ts';
import type { Weather } from '../sky.ts';
import { ArenaPlace } from './arena.ts';
import { createIsland } from './islands.ts';
import { createFlipper, createPopBumper, createSling, createSteelBall } from './novelties.ts';
import { createHalo, fadeAlongY } from './place.ts';
import type { Moment } from './place.ts';

/** The blue hour, in which all lamps come on. */
const ARCADE_DUSK: Weather = {
  ...EVENING, high: '#161a63', middle: '#6a3fb0', low: '#ff8f9e', glow: '#ff5f8a', sunDirection: [-0.45, 0.72, 0.42], sunColor: '#ffd6c4', sunStrength: 3.1, ambience: 1.05,
  cloudLight: '#e4a4d8', cloudShade: '#43379c', cloudGlow: '#ff7aa0', stars: 0.6,
};
const DARK = new THREE.Color('#5b2a4a');
const LAMP_COLORS = ['#ff4f8b', '#ffd23a', '#19c4ff', '#7dff9a'].map((color) => new THREE.Color(color));
/** Lamps along the walls, in two rows that run after each other. */
const LAMPS_PER_SIDE = 16;
/** So long a bumper glows after a hit. */
const GLOW_SECONDS = 0.45;

export class PinballPlace extends ArenaPlace {
  readonly weather = ARCADE_DUSK;
  /** Everything that leans together with the table. */
  private readonly table = new THREE.Group();
  private readonly balls: THREE.Object3D[] = [];
  private readonly lastPlaces: ({ x: number; z: number } | null)[] = BALLS.map(() => null);
  private readonly bumpers: THREE.Object3D[] = [];
  private readonly rings: THREE.InstancedMesh;
  private readonly halos: THREE.InstancedMesh;
  private readonly lamps: THREE.InstancedMesh;
  private readonly tiltLamps: THREE.InstancedMesh;
  /** A ring of light under every ball, so that nobody overlooks one in a crowd. */
  private readonly spots: THREE.InstancedMesh;
  /** The ejectors: a ring, the light that fills it, and the blow upwards. */
  private readonly ejectorRings: THREE.InstancedMesh;
  private readonly ejectorCores: THREE.InstancedMesh;
  private readonly ejectorColumns: THREE.InstancedMesh;
  private ejectedAt = -1;
  /** The hits are asked for in order, so the next one is always close to the last one. */
  private nextHit = 0;
  private lastTime = 0;
  private readonly hitAt: number[] = BUMPERS.map(() => -10);

  constructor() {
    super(PINBALL_LEVEL, { seatsAt: 29, islandsAt: 52, height: 1.6, podium: { x: 0, y: 0, z: 50 }, feet: [{ x: 0, y: -16, z: 0 }], drop: 6 });
    this.createSolids();
    this.group.add(this.table);
    this.createTable();
    const rings = BUMPERS.map(({ radius }) => radius);
    this.rings = this.addToTable(new THREE.TorusGeometry(1, 0.13, 10, 32).rotateX(Math.PI / 2), createGlow('#ffffff', 1), rings.length);
    this.halos = this.addToTable(fadeAlongY(new THREE.CylinderGeometry(1.55, 1.05, 1.5, 28, 1, true).translate(0, 0.75, 0), (share) => (1 - share) ** 1.8), createHalo('#ffb0d0', 0.7), rings.length);
    this.lamps = this.addToTable(new THREE.SphereGeometry(0.17, 10, 8), createGlow('#ffffff', 1), LAMPS_PER_SIDE * 2);
    this.tiltLamps = this.addToTable(new THREE.SphereGeometry(0.42, 14, 10), createGlow('#ffffff', 1), TILTS.length);
    this.spots = this.addToTable(new THREE.RingGeometry(1.05, 1.42, 36).rotateX(-Math.PI / 2), createGlow('#ff3a2a', 1.7, { transparent: true, opacity: 0.85, depthWrite: false }), BALLS.length);
    this.ejectorRings = this.addToTable(new THREE.RingGeometry(EJECTOR_RADIUS * 0.82, EJECTOR_RADIUS, 40).rotateX(-Math.PI / 2).translate(0, 0.05, 0), createGlow('#ffe14a', 1.9), MOST_EJECTORS);
    this.ejectorCores = this.addToTable(new THREE.CircleGeometry(EJECTOR_RADIUS * 0.84, 36).rotateX(-Math.PI / 2).translate(0, 0.035, 0), createGlow('#fff7b0', 1.5, { transparent: true, opacity: 0.7, depthWrite: false }), MOST_EJECTORS);
    this.ejectorColumns = this.addToTable(fadeAlongY(new THREE.CylinderGeometry(EJECTOR_RADIUS * 0.7, EJECTOR_RADIUS * 0.95, 4.6, 26, 1, true).translate(0, 2.3, 0), (share) => (1 - share) ** 1.5), createHalo('#fff08a', 1.4), MOST_EJECTORS);
    this.createStage(this.podium, { wall: '#8a2f8f', rays: '#a945a4', frame: '#ffd23a', hull: 'violet' });
    this.createSurroundings();
  }

  private addToTable(geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
    const mesh = this.addInstances(geometry, material, count);
    mesh.castShadow = mesh.receiveShadow = false;
    this.table.add(mesh);
    return mesh;
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    const { look, shape, variant } = solid;
    if (shape.kind === 'cylinder') {
      if (look === 'popbumper') return createPopBumper(shape.radius, BUMPER_HEIGHT, variant);
      return look === 'steelball' ? createSteelBall(shape.radius) : super.createSpecial(solid);
    }
    const { x, y, z } = shape.half;
    if (look === 'sling') return createSling(shape.half);
    if (look === 'flipper') return createFlipper(shape.half, variant);
    if (look === 'table') return join([block(x * 2 + 0.9, y * 2 - 0.1, z * 2 + 0.6, 0.3, '#3b1f63', { at: [0, -0.08, 0] })]);
    if (look !== 'tablewall') return super.createSpecial(solid);
    const isLong = z > x;
    return join([block(x * 2, y * 2 - 0.2, z * 2, 0.18, '#c4365f', { at: [0, -0.1, 0] }), isLong ? pill(0.26, z * 2 - 0.5, PALETTE.sun, { at: [0, y - 0.18, 0], turn: [Math.PI / 2, 0, 0] }) : pill(0.26, x * 2 - 0.5, PALETTE.sun, { at: [0, y - 0.18, 0], turn: [0, 0, Math.PI / 2] })]);
  }

  protected override createMover(solid: Solid): THREE.Object3D {
    const object = super.createMover(solid);
    if (solid.look === 'steelball') this.balls.push(object.children[0]!);
    if (solid.look === 'popbumper') this.bumpers.push(object.children[0]!);
    return object;
  }

  private createTable(): void {
    const field = new THREE.Mesh(new THREE.PlaneGeometry(TABLE_HALF.x * 2, TABLE_HALF.z * 2).rotateX(-Math.PI / 2), createLacquer({ map: createPlayfield(), roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }));
    field.receiveShadow = true;
    field.position.y = 0.012;
    this.table.add(field);
    const top = -TABLE_HALF.z - 1.6;
    // The upright box at the upper end, as on every table, and the arms that lean everything
    this.addMesh(join([
      block(17, 7.4, 1.5, 0.5, '#3b1f63', { at: [0, 4.4, top] }), block(15.6, 6, 0.3, 0.2, '#ff4f8b', { at: [0, 4.6, top + 0.72] }), block(15, 5.4, 0.3, 0.2, '#241452', { at: [0, 4.6, top + 0.8] }),
      ...[-1, 1].flatMap((side) => [
        ball(0.7, PALETTE.sun, { at: [side * 8, 8.3, top] }, 18), pill(0.34, 7, PALETTE.steel, { at: [side * 7.4, -4, -8] }), ball(0.8, PALETTE.coral, { at: [side * 7.4, -1.1, -8] }, 16),
        // Stars at both sides of the sign
        ...[0, 1, 2, 3, 4].map((ray) => pill(0.13, 0.5, '#ffd23a', { at: [side * 6 + Math.sin((ray / 5) * Math.PI * 2) * 0.42, 3 + Math.cos((ray / 5) * Math.PI * 2) * 0.42, top + 1], turn: [0, 0, -(ray / 5) * Math.PI * 2] })),
      ]),
      tube(3.2, 2.4, 1.1, PALETTE.petrol, { at: [0, -1.6, 0] }, 34), ball(2, PALETTE.steel, { at: [0, -2.4, 0] }, 26),
    ]), painted, this.table);
    const sign = this.addBanner('FLIPPER', 12.4, { x: 0, y: 5.9, z: top + 1 }, '#ff4f8b');
    this.table.add(sign);
    // What carries the ball joint
    this.addMesh(join([createIsland({ width: 8.5, depth: 8.5, height: 9, hull: 'violet', at: [0, -7.4, 0], hasLawn: false }), tube(1.5, 2.2, 4.2, PALETTE.petrol, { at: [0, -5.4, 0] }, 28), ring(1.7, 0.24, PALETTE.sun, { at: [0, -3.8, 0], turn: [Math.PI / 2, 0, 0] })]));
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, state, seconds, time, beat, effects } = moment;
    this.table.quaternion.set(...getTableRotation(courseTime));
    const isPlaying = courseTime > -100;
    const matrix = new THREE.Matrix4();
    this.noteHits(moment, isPlaying);
    this.updateEjectors(moment, isPlaying);
    BALLS.forEach(({ radius }, index) => {
      // They roll as far as they go.
      const place = isPlaying ? getBall(index, courseTime, state) : null;
      const last = this.lastPlaces[index];
      const inside = this.balls[index]!;
      if (place && last && Math.hypot(place.x - last.x, place.z - last.z) < 2) {
        const [awayX, awayZ] = [place.x - last.x, place.z - last.z];
        const way = Math.hypot(awayX, awayZ);
        if (way > 0.0001) inside.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(awayZ / way, 0, -awayX / way), way / radius));
        if (seconds > 0 && way / seconds > 7 && getBallDrop(place.z) === 0 && Math.random() < 0.25) effects.addSparks(this.toWorld(place.x, 0.1, place.z), 1);
      }
      this.lastPlaces[index] = place;
      const size = place && Math.abs(place.z) < TABLE_HALF.z ? radius * (1 + 0.1 * Math.sin(time * 14 + index)) : 0;
      this.spots.setMatrixAt(index, matrix.makeScale(size, 1, size).setPosition(place?.x ?? 0, 0.04, place?.z ?? 0));
    });
    const color = new THREE.Color();
    BUMPERS.forEach(({ x, z, radius }, index) => {
      const glow = Math.max(0, 1 - (time - this.hitAt[index]!) / GLOW_SECONDS);
      const own = LAMP_COLORS[index % LAMP_COLORS.length]!;
      const size = radius * (0.92 + glow * 0.16);
      this.rings.setMatrixAt(index, matrix.makeScale(size, 1 + glow, size).setPosition(x, 0.95, z));
      this.rings.setColorAt(index, color.copy(own).multiplyScalar(0.75 + 0.25 * Math.max(0, 1 - (beat % 1) * 2) + glow * 2));
      this.halos.setMatrixAt(index, matrix.makeScale(radius * (glow > 0 ? 1 : 0), glow, radius * (glow > 0 ? 1 : 0)).setPosition(x, 0.2, z));
      this.bumpers[index]!.scale.set(1 + glow * 0.09, 1 - glow * 0.12, 1 + glow * 0.09);
    });
    for (let lamp = 0; lamp < LAMPS_PER_SIDE * 2; lamp++) {
      const [side, step] = [lamp % 2 ? 1 : -1, lamp >> 1];
      this.lamps.setMatrixAt(lamp, matrix.makeTranslation(side * (TABLE_HALF.x + 0.1), 2.05, -TABLE_HALF.z + 1 + (step / (LAMPS_PER_SIDE - 1)) * (TABLE_HALF.z * 2 - 2)));
      const isLit = (step + Math.floor(beat * 2)) % 4 === 0;
      this.lamps.setColorAt(lamp, color.copy(LAMP_COLORS[step % LAMP_COLORS.length]!).multiplyScalar(isLit ? 2.2 : 0.4));
    }
    // One more lamp for every time the table has leaned further
    const level = isPlaying ? TILTS.findLastIndex(({ at }) => courseTime >= at) : -1;
    TILTS.forEach((_, index) => {
      this.tiltLamps.setMatrixAt(index, matrix.makeTranslation((index - (TILTS.length - 1) / 2) * 1.9, 3.2, -TABLE_HALF.z - 0.55));
      this.tiltLamps.setColorAt(index, index <= level ? color.set('#ff3b30').multiplyScalar(index === level ? 1.7 + Math.sin(time * 9) * 0.7 : 1.7) : color.copy(DARK));
    });
    for (const mesh of [this.rings, this.halos, this.lamps, this.tiltLamps, this.spots]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private updateEjectors({ courseTime, state, effects }: Moment, isPlaying: boolean): void {
    const ejectors = isPlaying ? getEjectors(courseTime, state) : [];
    const age = ejectors.length ? courseTime - ejectors[0]!.at : -Infinity;
    const count = age > -EJECTOR_WARNING && age < 0.45 ? ejectors.length : 0;
    this.ejectorRings.count = this.ejectorCores.count = count;
    this.ejectorColumns.count = age > 0 ? count : 0;
    const filled = clamp(1 + age / EJECTOR_WARNING, 0.02, 1);
    const height = age > 0 ? Math.min(1, age * 16) * (1 - clamp((age - 0.15) / 0.3, 0, 1)) : 0;
    const matrix = new THREE.Matrix4();
    ejectors.slice(0, count).forEach(({ x, z, at }, index) => {
      this.ejectorRings.setMatrixAt(index, matrix.makeTranslation(x, 0, z));
      this.ejectorCores.setMatrixAt(index, matrix.makeScale(filled, 1, filled).setPosition(x, 0, z));
      this.ejectorColumns.setMatrixAt(index, matrix.makeScale(1, Math.max(0.01, height), 1).setPosition(x, 0, z));
      if (age > 0 && this.ejectedAt !== at) effects.addSparks(this.toWorld(x, 0.6, z), 14);
    });
    if (age > 0) this.ejectedAt = ejectors[0]!.at;
    for (const mesh of [this.ejectorRings, this.ejectorCores, this.ejectorColumns]) mesh.instanceMatrix.needsUpdate = true;
  }

  private toWorld(x: number, y: number, z: number): THREE.Vector3 {
    return new THREE.Vector3(x, y, z).applyQuaternion(this.table.quaternion);
  }

  private noteHits({ courseTime, state, time, effects }: Moment, isPlaying: boolean): void {
    if (!isPlaying || courseTime < 0) {
      this.nextHit = this.lastTime = 0;
      return;
    }
    const hits = getBumperHits(state);
    if (courseTime < this.lastTime || this.lastTime === 0) this.nextHit = hits.findIndex(({ at }) => at > courseTime);
    this.lastTime = courseTime;
    while (this.nextHit >= 0 && (hits[this.nextHit]?.at ?? Infinity) <= courseTime) {
      const { bumper } = hits[this.nextHit++]!;
      this.hitAt[bumper] = time;
      const { x, z, radius } = BUMPERS[bumper]!;
      effects.addSparks(this.toWorld(x + (hashNumber(this.nextHit) - 0.5) * radius, 1.2, z + radius * 0.6), 5);
    }
  }
}

/** The picture under the glass: rays, targets, arrows and a runway of lights. The lower edge is the open end. */
function createPlayfield(): THREE.CanvasTexture {
  const [width, height] = [1024, Math.round((1024 * TABLE_HALF.z) / TABLE_HALF.x)];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext('2d')!;
  const scale = width / (TABLE_HALF.x * 2);
  const toPicture = (x: number, z: number): [number, number] => [(x + TABLE_HALF.x) * scale, (z + TABLE_HALF.z) * scale];
  const ground = context.createLinearGradient(0, 0, 0, height);
  for (const [at, color] of [[0, '#2a3fc4'], [0.45, '#6a37c8'], [0.78, '#d6408a'], [1, '#ff7a4a']] as const) ground.addColorStop(at, color);
  context.fillStyle = ground;
  context.fillRect(0, 0, width, height);
  // Rays from the middle bumper
  const [middleX, middleY] = toPicture(0, -5);
  for (let ray = 0; ray < 24; ray += 2) {
    context.beginPath();
    context.moveTo(middleX, middleY);
    for (const turn of [ray, ray + 1]) context.lineTo(middleX + Math.cos((turn / 24) * Math.PI * 2) * height, middleY + Math.sin((turn / 24) * Math.PI * 2) * height);
    context.closePath();
    context.fillStyle = 'rgba(255, 255, 255, 0.075)';
    context.fill();
  }
  const drawCircle = (x: number, z: number, radius: number, color: string, line = 0): void => {
    context.beginPath();
    context.arc(...toPicture(x, z), radius * scale, 0, Math.PI * 2);
    if (line) {
      context.lineWidth = line * scale;
      context.strokeStyle = color;
      context.stroke();
    } else {
      context.fillStyle = color;
      context.fill();
    }
  };
  for (const [index, { x, z, radius }] of BUMPERS.entries()) {
    drawCircle(x, z, radius + 0.75, ['#ffd23a', '#fff3dc'][index % 2]!);
    drawCircle(x, z, radius + 0.5, '#2a1656');
    drawCircle(x, z, radius + 1.15, 'rgba(255, 243, 220, 0.5)', 0.12);
  }
  // Two lanes of arrows that point up, where it is safe
  const drawArrow = (x: number, z: number, size: number, color: string): void => {
    const [left, top] = toPicture(x, z);
    context.fillStyle = color;
    context.beginPath();
    for (const [across, along] of [[0, -1], [0.9, 0.1], [0.36, 0.1], [0.36, 1], [-0.36, 1], [-0.36, 0.1], [-0.9, 0.1]] as const) context.lineTo(left + across * size * scale, top + along * size * scale);
    context.closePath();
    context.fill();
  };
  for (const side of [-1, 1]) for (let arrow = 0; arrow < 4; arrow++) drawArrow(side * 3.6, 9.2 - arrow * 2.3, 0.72, ['#ffd23a', '#ffb84a', '#ff9f6a', '#ff8a8a'][arrow]!);
  for (let lamp = 0; lamp < 7; lamp++) drawCircle(0, 11.6 - lamp * 1.5, 0.42, lamp % 2 ? '#fff3dc' : '#ffd23a');
  for (const { x, z, side } of SLINGS) for (let step = 0; step < 3; step++) drawCircle(x - side * (2.1 + step * 0.9), z + 1.3 + step * 0.9, 0.3, '#19c4ff');
  // Rows of inserts, stars and numbers like on a real table, and screws along the edges
  const write = (text: string, x: number, z: number, size: number, color: string, turn = 0): void => {
    context.save();
    context.translate(...toPicture(x, z));
    context.rotate(turn);
    context.font = `800 ${size * scale}px "Unbounded Variable", sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineWidth = size * scale * 0.16;
    context.lineJoin = 'round';
    context.strokeStyle = 'rgba(42, 22, 86, 0.75)';
    context.strokeText(text, 0, 0);
    context.fillStyle = color;
    context.fillText(text, 0, 0);
    context.restore();
  };
  const reach = TABLE_HALF.x - 0.7;
  for (const side of [-1, 1]) {
    write(side < 0 ? '2×' : '3×', side * 6.6, 1.4, 1.3, '#fff3dc', side * -0.2);
    write('TILT', side * (reach - 0.2), -2.5, 0.8, '#ffd23a', side * Math.PI / 2);
    for (let insert = 0; insert < 5; insert++) {
      drawCircle(side * (5.1 + insert * 0.42), 5.4 - insert * 0.95, 0.31, 'rgba(42, 22, 86, 0.65)');
      drawCircle(side * (5.1 + insert * 0.42), 5.4 - insert * 0.95, 0.22, ['#ff6b4a', '#ffd23a', '#3ecf9b', '#19c4ff', '#ff85b8'][insert]!);
    }
    for (let screw = 0; screw < 12; screw++) {
      drawCircle(side * reach, -TABLE_HALF.z + 1.4 + screw * 2.2, 0.17, '#2a1656');
      drawCircle(side * reach, -TABLE_HALF.z + 1.4 + screw * 2.2, 0.12, '#c9d4e6');
    }
  }
  write('FLY GIRLS', 0, 2.1, 1.25, '#ffd23a');
  write('EXTRABALL', 0, 3.5, 0.62, '#fff3dc');
  for (const [x, z, size] of [[-2.2, 6.4, 0.9], [2.2, 6.4, 0.9], [-7, 8.6, 0.8], [7, 8.6, 0.8], [0, -11.4, 1.1]] as const) write('★', x, z, size, '#ffd23a');
  context.lineWidth = scale * 0.12;
  context.strokeStyle = 'rgba(255, 243, 220, 0.55)';
  for (const away of [4.4, 5]) {
    context.beginPath();
    context.ellipse(...toPicture(0, 2.6), (away + 1.6) * scale, (away - 2.4) * scale, 0, 0, Math.PI * 2);
    context.stroke();
  }
  // Hazard stripes at the end where the floor stops
  const [, edge] = toPicture(0, TABLE_HALF.z - 1.1);
  for (let stripe = -1; stripe < 26; stripe++) {
    context.fillStyle = stripe % 2 ? '#16323d' : '#ffc22e';
    context.beginPath();
    for (const [across, down] of [[0, 0], [1, 0], [0.4, 1], [-0.6, 1]] as const) context.lineTo((stripe + across) * (width / 24), edge + down * (height - edge));
    context.closePath();
    context.fill();
  }
  context.lineWidth = scale * 0.3;
  context.strokeStyle = '#fff3dc';
  context.strokeRect(scale * 0.55, scale * 0.55, width - scale * 1.1, height - scale * 2.1);
  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = 8;
  return picture;
}
