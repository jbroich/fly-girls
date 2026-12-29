// Shows any place of the course without playing: window.show(distance, height, back, courseTime, x)
import '@fontsource-variable/unbounded/wght.css';
import * as THREE from 'three';
import { createCourseState, getRampHeight } from '../src/shared/course.ts';
import { Effects } from '../src/client/effects.ts';
import { PilotFigure } from '../src/client/pilot.ts';
import { World } from '../src/client/world.ts';

await document.fonts.load('800 40px "Unbounded Variable"');
const canvas = document.querySelector('canvas')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.NeutralToneMapping;
const camera = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, 0.1, 700);
const world = new World(renderer);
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
  world.update(courseTime, state, 1 / 60, courseTime, { x: 0, y: floor, z: -distance }, positions, 0.4, 1);
  camera.position.set(side, floor + height, -(distance - back));
  camera.lookAt(0, floor + 0.9, -(distance + (Math.abs(back) > 6 ? 5 : 0)));
  renderer.render(world.scene, camera);
}
Object.assign(window, { show, info: () => renderer.info.render });
