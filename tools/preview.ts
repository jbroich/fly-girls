// Shows any place of a level without playing: window.view({ level, eye, target, courseTime, pilots, state })
import '@fontsource-variable/unbounded/wght.css';
import * as THREE from 'three';
import type { LevelId, LevelState } from '../src/shared/level.ts';
import { getRiderAngle, getRiderPosition } from '../src/shared/levels/storm.ts';
import { LEVELS } from '../src/shared/levels/index.ts';
import { Crowd } from '../src/client/crowd.ts';
import { Effects } from '../src/client/effects.ts';
import { Picture } from '../src/client/picture.ts';
import { PilotFigure, createPose } from '../src/client/pilot.ts';
import type { PilotPose } from '../src/client/pilot.ts';
import { World } from '../src/client/world/world.ts';

type Point = [number, number, number];
interface View {
  level: LevelId;
  eye: Point;
  target: Point;
  courseTime?: number;
  groupSize?: number;
  /** So many pilots on the start grid. */
  grid?: number;
  /** Pilots at these places. Whatever a pose says beyond that is taken as well. */
  pilots?: (Partial<PilotPose> & { at: Point })[];
  /** So many pilots ride on clouds around the raft. */
  riders?: number;
  state?: Partial<LevelState>;
  beat?: number;
  /** Those of the pilots who wear a scarf, by their place in the list. */
  scarves?: number[];
}

await document.fonts.load('800 40px "Unbounded Variable"');
const canvas = document.querySelector('canvas')!;
const picture = new Picture(canvas, { preserveDrawingBuffer: true });
picture.resize(innerWidth, innerHeight);
picture.renderer.info.autoReset = false;
const camera = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, 0.1, 700);
const world = new World(picture.renderer);
picture.prepare(world.scene, camera);
const effects = new Effects(world.scene);
const figures = Array.from({ length: 100 }, (_, index) => (
  new PilotFigure(world.scene, { color: index % 12, hair: index % 6, skin: index % 5 }, `P${index}`, index === 0, index === 5)
));
const crowd = new Crowd(world.scene);

function view({ level, eye, target, courseTime = 5, groupSize = 16, pilots = [], grid = 0, riders = 0, state: change = {}, beat = 0.4, scarves = [] }: View): void {
  const state = Object.assign(LEVELS[level].createState(7, groupSize), change);
  const poses = new Map<number, PilotPose>();
  pilots.forEach(({ at: [x, y, z], ...pose }, index) => poses.set(index + 1, createPose({ x, y, z }, pose)));
  for (let place = 0; place < grid; place++) poses.set(poses.size + 1, createPose(LEVELS[level].getSpawn(0, place, state), { facing: LEVELS[level].getFacing(place, state) }));
  for (let rider = 0; rider < riders; rider++) {
    const angle = getRiderAngle(rider, courseTime);
    poses.set(poses.size + 1, createPose(getRiderPosition(angle), { action: 'ride', facing: angle, isBlowing: rider % 3 === 0 }));
  }
  world.show(level);
  crowd.begin();
  figures.forEach((figure, index) => {
    const pose = poses.get(index + 1);
    figure.setScarfVisible(pose !== undefined && index < 14);
    for (let step = 0; step < 25; step++) figure.update(pose ?? createPose({ x: 0, y: -100, z: 0 }), 1 / 60, step / 60, beat + index * 0.3);
    if (pose) crowd.add(figure, index < 14);
  });
  crowd.finish();
  camera.position.set(...eye);
  camera.lookAt(...target);
  const moment = { courseTime, state, seconds: 1 / 30, time: courseTime + 20, beat, excitement: 1, focus: { x: target[0], y: 0, z: target[2] }, eye: camera.position, poses, scores: new Map(scarves.map((place) => [place + 1, 1])), ownId: 1, effects };
  for (let step = 0; step < 12; step++) {
    world.update({ ...moment, courseTime: courseTime - (12 - step) / 30 });
    effects.update(1 / 30);
  }
  world.update(moment);
  picture.renderer.info.reset();
  picture.render(world.scene, camera, 1 / 60);
}
Object.assign(window, { view, world, THREE, info: () => ({ ...picture.renderer.info.render, programs: picture.renderer.info.programs?.length }) });
