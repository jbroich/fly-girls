// Shows any place of the course without playing: window.show(distance, height, back, courseTime, x)
import '@fontsource-variable/unbounded/wght.css';
import * as THREE from 'three';
import { createCourseState, getRampHeight } from '../src/shared/course.ts';
import { Effects } from '../src/client/effects.ts';
import { Picture } from '../src/client/picture.ts';
import { PilotFigure } from '../src/client/pilot.ts';
import { World } from '../src/client/world.ts';

await document.fonts.load('800 40px "Unbounded Variable"');
const canvas = document.querySelector('canvas')!;
const picture = new Picture(canvas, { preserveDrawingBuffer: true });
picture.resize(innerWidth, innerHeight);
picture.renderer.info.autoReset = false;
const camera = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, 0.1, 700);
const world = new World(picture.renderer);
picture.prepare(world.scene, camera);
const effects = new Effects(world.scene);
const figures = Array.from({ length: 6 }, (_, index) => {
  const figure = new PilotFigure({ color: [0, 1, 2, 3, 4, 6][index]!, hair: index, skin: index % 5 }, `P${index}`, index === 0);
  figure.addTo(world.scene);
  return figure;
});

function show(distance: number, height: number, back: number, courseTime: number, side: number, isFront = false, areActing = false): void {
  const state = createCourseState();
  if (distance > 84) state.bridge = { progress: 1, rate: 0, since: 0 };
  else if (distance > 78) state.bridge = { progress: 0.55, rate: 0, since: 0 };
  const floor = distance > 138 ? 6 : getRampHeight(distance);
  const positions = figures.map((_, index) => ({ x: (index - 2.5) * 1.5, y: getRampHeight(distance - index % 2), z: -(distance - (index % 2)) }));
  for (let step = 0; step < 25; step++) {
    figures.forEach((figure, index) => figure.update({
      position: { ...positions[index]!, y: positions[index]!.y + (areActing && index > 0 && index < 3 ? 1.2 : 0) },
      velocity: { x: 0, y: areActing ? -1 : 0, z: areActing && index < 5 ? -5 : 0 }, facing: isFront ? Math.PI : areActing ? -0.9 : 0,
      action: areActing ? (['move', 'glide', 'dive', 'shove', 'stagger'] as const)[index % 5]! : 'move', isGrounded: !(areActing && index > 0 && index < 3), isCheering: index === 5, isDancing: isFront || courseTime < -100 || index === 5,
    }, 1 / 60, step / 60, 0.4 + index * 0.3));
  }
  for (let step = 0; step < 30; step++) {
    world.addWindStreaks(effects, courseTime, 1 / 30, { x: 0, y: 0, z: -distance });
    effects.update(1 / 60);
  }
  camera.position.set(side, floor + height, -(distance - back));
  camera.lookAt(0, floor + 0.9, -(distance + (Math.abs(back) > 6 ? 5 : 0)));
  world.update(courseTime, state, 1 / 60, courseTime, { x: 0, y: floor, z: -distance }, camera.position, positions, 0.4, 1);
  picture.renderer.info.reset();
  picture.render(world.scene, camera, 1 / 60);
}
/** Looks from any point to any other: window.look([x, y, z], [x, y, z], courseTime) */
function look(eye: [number, number, number], target: [number, number, number], courseTime = 5): void {
  camera.position.set(...eye);
  camera.lookAt(...target);
  world.update(courseTime, createCourseState(), 1 / 60, courseTime, { x: target[0], y: 0, z: target[2] }, camera.position, [], 0.4, 1);
  picture.render(world.scene, camera, 1 / 60);
}
Object.assign(window, { show, look, world, info: () => ({ ...picture.renderer.info.render, programs: picture.renderer.info.programs?.length }) });
