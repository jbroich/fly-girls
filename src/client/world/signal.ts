import * as THREE from 'three';
import {
  FIELD_SIDE, SIGNAL_LEVEL, SIGNS, TILE_COUNT, TILE_SIZE, areSignsVisible, getCall, getField, getShownSign, isTileRight, isTileUsed,
} from '../../shared/levels/signal.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, join, pill, place, ring, tube } from '../shapes.ts';
import { EVENING } from '../sky.ts';
import { createMats, createSignPicture, getMatRelief } from '../textures.ts';
import { ArenaPlace } from './arena.ts';
import { createIsland } from './islands.ts';
import { createShell } from './place.ts';
import type { Moment } from './place.ts';

const COVER_COLOR = new THREE.Color('#2a5668');
const WARNING_COLOR = new THREE.Color(2.6, 0.5, 0.25);
const SIGN_COLORS = SIGNS.map(({ color }) => new THREE.Color(color));
/** High enough that the camera never gets into it. */
const CUBE_HEIGHT = 15;
/** The same sign once more on boards above the front rows, where everybody looks anyway. They hang in front of the poles. */
const BOARD = { away: 19.2, y: 8.6, size: 5 };

export class SignalPlace extends ArenaPlace {
  readonly weather = EVENING;
  private readonly tiles: THREE.InstancedMesh;
  private readonly floats: THREE.InstancedMesh;
  /** One mesh per sign, because each has its own picture. */
  private readonly pictures: THREE.InstancedMesh[];
  private readonly cube = new THREE.Group();
  private readonly screens: THREE.Mesh[] = [];
  private readonly screenMaterials: THREE.Material[];
  private readonly darkScreen = createGlow('#17323f', 1);

  constructor() {
    super(SIGNAL_LEVEL, { seatsAt: 21, islandsAt: 45, height: 1.4, podium: { x: 0, y: 0, z: 40 }, feet: [{ x: 0, y: -16, z: 0 }] });
    // One stitched mat per tile. It is white and takes on the color of the sign.
    const [map, relief] = [createMats('#ffffff', '#ffffff', '#ffffff', null), getMatRelief(null).clone()];
    for (const texture of [map, relief]) texture.offset.set(0.25, 0.25);
    this.tiles = this.addInstances(createShell(SIGNAL_LEVEL.solids[0]!, TILE_SIZE * 2), createLacquer({ map, normalMap: relief, clearcoatNormalMap: relief, roughness: 0.62, clearcoat: 0.55, clearcoatRoughness: 0.35 }), TILE_COUNT);
    this.floats = this.addInstances(join([
      ...[-1, 0, 1].map((x) => pill(0.24, TILE_SIZE - 0.9, x ? PALETTE.cream : PALETTE.petrol, { at: [x, -0.42, 0], turn: [Math.PI / 2, 0, 0] })),
      // Screws in the corners and lamps along the edges
      ...[-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [
        ball(0.15, PALETTE.sun, { at: [x * TILE_SIZE * 0.42, 0.35, z * TILE_SIZE * 0.42], scale: [1, 0.35, 1] }, 9), block(0.2, 0.02, 0.045, 0.01, PALETTE.ink, { at: [x * TILE_SIZE * 0.42, 0.4, z * TILE_SIZE * 0.42], turn: [0, x * z * 0.7, 0] }, 1),
      ])),
      ...[0, 1, 2, 3].flatMap((side) => [-0.9, 0, 0.9].map((along) => place(ball(0.1, '#fff0c0', { at: [along, 0, TILE_SIZE / 2 - 0.05], finish: 'glass' }, 7), { turn: [0, (side * Math.PI) / 2, 0] }))),
    ]), painted, TILE_COUNT);
    const picture = new THREE.PlaneGeometry(TILE_SIZE * 0.8, TILE_SIZE * 0.8).rotateX(-Math.PI / 2);
    this.pictures = SIGNS.map((_, sign) => {
      const mesh = this.addInstances(picture, createLacquer({ map: createSignPicture(sign, null), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }), TILE_COUNT);
      mesh.castShadow = false;
      return mesh;
    });
    this.screenMaterials = SIGNS.map(({ color }, sign) => createGlow('#ffffff', 1.25, { map: createSignPicture(sign, color) }));
    this.createCube();
    this.createBoards();
    this.addMesh(join([
      createIsland({ width: 8, depth: 8, height: 8, hull: 'violet', at: [0, -10.2, 0], hasLawn: false }),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([x, z]) => pill(0.35, 9, '#e6d3ae', { at: [x! * 5, -6.4, z! * 5] })),
    ]));
    this.createStage(this.podium, { wall: '#5a49c8', rays: '#7766de', frame: PALETTE.coral, hull: 'coral' });
    this.createSurroundings([{ x: 0, y: -19.4, z: 0, size: 7, turn: 0 }]);
  }

  /** The radio cube above the field shows the sign to all four sides. */
  private createCube(): void {
    const size = 4.2;
    this.addMesh(join([
      block(size + 0.7, size + 0.7, size + 0.7, 0.5, PALETTE.petrol), block(size + 1.1, 0.5, size + 1.1, 0.2, PALETTE.sun, { at: [0, size / 2 + 0.5, 0] }),
      tube(0.12, 0.2, 2.6, PALETTE.steel, { at: [0, size / 2 + 1.9, 0] }), ball(0.4, PALETTE.coral, { at: [0, size / 2 + 3.3, 0] }),
      ring(1.1, 0.08, PALETTE.sun, { at: [0, size / 2 + 2.6, 0], turn: [Math.PI / 2, 0, 0] }), ring(0.7, 0.08, PALETTE.sun, { at: [0, size / 2 + 2.1, 0], turn: [Math.PI / 2, 0, 0] }),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([x, z]) => [ball(0.95, '#fff1e4', { at: [x! * 2.1, -size / 2 - 0.5, z! * 2.1], scale: [1.2, 0.7, 1.2], finish: 'fluff' }, 14), ball(0.7, '#fff1e4', { at: [x! * 2.9, -size / 2 - 0.3, z! * 1.2], finish: 'fluff' }, 12)]),
    ]), painted, this.cube);
    for (let side = 0; side < 4; side++) {
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(size, size), this.darkScreen);
      const angle = (side * Math.PI) / 2;
      screen.position.set(Math.sin(angle) * (size / 2 + 0.37), 0, Math.cos(angle) * (size / 2 + 0.37));
      screen.rotation.y = angle;
      this.screens.push(screen);
      this.cube.add(screen);
    }
    this.group.add(this.cube);
  }

  private createBoards(): void {
    const { away, y, size } = BOARD;
    const parts: THREE.BufferGeometry[] = [];
    // None in front of the podium
    for (let side = 1; side < 4; side++) {
      const angle = (side * Math.PI) / 2;
      const [x, z] = [Math.sin(angle), Math.cos(angle)];
      parts.push(
        block(size + 0.9, size + 0.9, 0.7, 0.3, PALETTE.petrol, { at: [x * away, y, z * away], turn: [0, angle, 0] }), block(size + 1.5, 0.5, 1, 0.2, PALETTE.sun, { at: [x * away, y + size / 2 + 0.6, z * away], turn: [0, angle, 0] }),
        ...[-1.6, 1.6].map((place) => pill(0.28, 9, PALETTE.steel, { at: [x * (away + 0.4) + z * place, y - 7, z * (away + 0.4) - x * place] })),
      );
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(size, size), this.darkScreen);
      screen.position.set(x * (away - 0.4), y, z * (away - 0.4));
      screen.rotation.y = angle + Math.PI;
      this.screens.push(screen);
      this.group.add(screen);
    }
    this.addMesh(join(parts));
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, state, time } = moment;
    const isPlaying = courseTime > -100;
    const call = getCall(courseTime);
    const { signs, called } = getField(call, state);
    const areVisible = !isPlaying || areSignsVisible(courseTime);
    const isCalled = isPlaying && courseTime > call.calledAt && courseTime < call.backAt;
    const matrix = new THREE.Matrix4();
    const lifted = new THREE.Matrix4();
    const nothing = new THREE.Matrix4().makeScale(0, 0, 0);
    const color = new THREE.Color();
    for (const picture of this.pictures) picture.count = 0;
    // Shortly before the fall, the wrong ones flicker.
    const warning = isCalled && courseTime < call.fallsAt + 0.3 ? clampShare((courseTime - (call.fallsAt - 0.5)) / 0.8) : 0;
    for (let tile = 0; tile < TILE_COUNT; tile++) {
      const pose = isPlaying ? SIGNAL_LEVEL.solids[tile]!.getPose(courseTime, state) : SIGNAL_LEVEL.solids[tile]!.getPose(-1, state);
      if (!pose || !isTileUsed(tile, state.groupSize)) {
        this.tiles.setMatrixAt(tile, nothing);
        this.floats.setMatrixAt(tile, nothing);
        continue;
      }
      const shake = warning > 0 && !isTileRight(tile, call, state) ? Math.sin(time * 60 + tile) * 0.05 * warning : 0;
      matrix.makeTranslation(pose.position.x + shake, pose.position.y + Math.sin(time * 1.4 + tile) * 0.012, pose.position.z);
      this.tiles.setMatrixAt(tile, matrix);
      this.floats.setMatrixAt(tile, matrix);
      const sign = signs[tile]!;
      const isRight = sign === called;
      color.copy(areVisible || (isCalled && courseTime > call.fallsAt) ? SIGN_COLORS[sign]! : COVER_COLOR);
      if ((tile + Math.floor(tile / FIELD_SIDE)) % 2 && !areVisible) color.multiplyScalar(0.86);
      if (warning > 0 && !isRight) color.lerp(WARNING_COLOR, warning * (0.5 + 0.5 * Math.sin(time * 34)) * 0.7);
      this.tiles.setColorAt(tile, color);
      if (!areVisible) continue;
      const picture = this.pictures[sign]!;
      picture.setMatrixAt(picture.count++, lifted.makeTranslation(pose.position.x + shake, pose.position.y + 0.365, pose.position.z));
    }
    for (const mesh of [this.tiles, this.floats, ...this.pictures]) mesh.instanceMatrix.needsUpdate = true;
    this.tiles.instanceColor!.needsUpdate = true;

    this.cube.position.set(0, CUBE_HEIGHT + Math.sin(time * 0.8) * 0.25, 0);
    this.cube.rotation.y = Math.sin(time * 0.3) * 0.12;
    // While it corrects itself, the picture flickers for a moment.
    const isFlickering = call.correctedAt !== null && Math.abs(courseTime - call.correctedAt) < 0.22 && Math.sin(time * 70) > 0;
    const shown = isCalled ? getShownSign(call, courseTime, state) : 0;
    for (const screen of this.screens) screen.material = isCalled && !isFlickering ? this.screenMaterials[shown]! : this.darkScreen;
  }
}

const clampShare = (share: number): number => Math.min(1, Math.max(0, share));
