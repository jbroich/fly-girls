import * as THREE from 'three';
import { mix, smoothStep } from '../shared/math.ts';
import { PALETTE } from './palette.ts';

/* Words like in a comic, right where something happens. */

const LOOKS = {
  ouch: ['AUTSCH!', PALETTE.coral], oof: ['UFF!', PALETTE.coral], smack: ['ZACK!', PALETTE.sun], pow: ['WUMMS!', PALETTE.sun], bonk: ['BONK!', PALETTE.mint],
  boing: ['BOING!', PALETTE.mint], one: ['+1', PALETTE.sun], two: ['+2', '#ff7da0'], hot: ['HEISS!', PALETTE.coral], away: ['WEG DAMIT!', PALETTE.mint], ringing: ['RIIING!', PALETTE.sun], splash: ['PLATSCH!', '#7fdcf5'],
} as const;
export type Word = keyof typeof LOOKS;
const WORDS = Object.keys(LOOKS) as Word[];

const CAPACITY = 14;
const SECONDS = 0.95;
const WIDTH = 384;
const HEIGHT = 224;

/** A jagged burst with the word in front of it. */
function createPicture([text, color]: readonly [string, string]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d')!;
  context.translate(WIDTH / 2, HEIGHT / 2);
  context.lineJoin = 'round';
  const spikes = 14;
  context.beginPath();
  for (let corner = 0; corner < spikes * 2; corner++) {
    const angle = (corner / (spikes * 2)) * Math.PI * 2;
    const away = corner % 2 ? 0.74 : 0.92 + (corner % 3) * 0.035;
    context.lineTo(Math.cos(angle) * away * (WIDTH / 2 - 8), Math.sin(angle) * away * (HEIGHT / 2 - 8));
  }
  context.closePath();
  context.fillStyle = PALETTE.cream;
  context.fill();
  context.strokeStyle = PALETTE.ink;
  context.lineWidth = 9;
  context.stroke();
  context.rotate(-0.09);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  let size = 104;
  do context.font = `900 ${(size -= 4)}px "Unbounded Variable", sans-serif`;
  while (context.measureText(text).width > WIDTH * 0.68);
  context.lineWidth = size * 0.26;
  context.strokeText(text, 0, size * 0.04);
  context.fillStyle = color;
  context.fillText(text, 0, size * 0.04);
  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  return picture;
}

interface Shout {
  sprite: THREE.Sprite;
  from: THREE.Vector3;
  /** Seconds since it was said. */
  age: number;
  size: number;
}

export class Words {
  private readonly pictures = new Map<Word, THREE.CanvasTexture>(WORDS.map((word) => [word, createPicture(LOOKS[word])]));
  private readonly shouts: Shout[];

  constructor(scene: THREE.Scene) {
    this.shouts = Array.from({ length: CAPACITY }, (_, index) => {
      // With every word in use from the beginning, all pictures are loaded before the first flight.
      const material = new THREE.SpriteMaterial({ map: this.pictures.get(WORDS[index % WORDS.length]!)!, depthTest: false, transparent: true, fog: false, toneMapped: false });
      const sprite = new THREE.Sprite(material);
      sprite.renderOrder = 20;
      sprite.visible = false;
      scene.add(sprite);
      return { sprite, from: new THREE.Vector3(), age: Infinity, size: 1 };
    });
  }

  say(word: Word, { x, y, z }: THREE.Vector3Like, size = 1): void {
    const shout = this.shouts.reduce((oldest, other) => (other.age > oldest.age ? other : oldest));
    Object.assign(shout, { age: 0, size });
    shout.from.set(x + (Math.random() - 0.5) * 0.5, y + 2, z);
    shout.sprite.material.map = this.pictures.get(word)!;
    shout.sprite.material.rotation = (Math.random() - 0.5) * 0.35;
  }

  update(seconds: number, eye: THREE.Vector3): void {
    for (const shout of this.shouts) {
      shout.age += seconds;
      const { sprite, from, age, size } = shout;
      sprite.visible = age < SECONDS;
      if (!sprite.visible) continue;
      // Slams in, stays for a moment and floats away. Far away it is a bit larger, so that it can still be read.
      const grown = age < 0.1 ? mix(0.3, 1.25, age / 0.1) : mix(1.25, 1, smoothStep(0.1, 0.22, age));
      const width = size * grown * Math.max(1.5, eye.distanceTo(from) * 0.2);
      sprite.position.copy(from);
      sprite.position.y += age * 0.9;
      sprite.scale.set(width, (width * HEIGHT) / WIDTH, 1);
      sprite.material.opacity = 1 - smoothStep(SECONDS * 0.7, SECONDS, age);
    }
  }
}
