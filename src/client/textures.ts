import * as THREE from 'three';
import { PALETTE } from './palette.ts';

type Painter = (context: CanvasRenderingContext2D, size: number) => void;

function createPattern(paintPattern: Painter, size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paintPattern(canvas.getContext('2d')!, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Padded mats in two tones with seams between them. */
export const createTiles = (base: string, second: string, line: string): THREE.CanvasTexture => createPattern((context, size) => {
  context.fillStyle = base;
  context.fillRect(0, 0, size, size);
  context.fillStyle = second;
  context.fillRect(0, 0, size / 2, size / 2);
  context.fillRect(size / 2, size / 2, size / 2, size / 2);
  context.fillStyle = line;
  context.globalAlpha = 0.55;
  for (const start of [0, size / 2]) {
    context.fillRect(0, start, size, 3);
    context.fillRect(start, 0, 3, size);
  }
});

/** The relief that belongs to the tiles: every mat is pumped up and bulges between its seams. */
export function createBulges(size = 256): THREE.DataTexture {
  const pixels = new Uint8Array(size * size * 4);
  const getSlope = (place: number): number => {
    const share = ((place + 0.5) / (size / 2)) % 1 * 2 - 1;
    return -Math.sign(share) * (0.16 * Math.abs(share) + 0.84 * Math.abs(share) ** 9);
  };
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const [slopeX, slopeY] = [getSlope(column) * 0.62, getSlope(row) * 0.62];
      const length = Math.hypot(slopeX, slopeY, 1);
      pixels.set([(-slopeX / length) * 127 + 128, (-slopeY / length) * 127 + 128, 127 / length + 128, 255], (row * size + column) * 4);
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export const createStripes = (first: string, second: string): THREE.CanvasTexture => createPattern((context, size) => {
  context.fillStyle = first;
  context.fillRect(0, 0, size, size);
  context.fillStyle = second;
  for (let offset = -size; offset < size * 2; offset += size) {
    context.beginPath();
    context.moveTo(offset, 0);
    context.lineTo(offset + size / 2, 0);
    context.lineTo(offset - size / 2, size);
    context.lineTo(offset - size, size);
    context.fill();
  }
});

/** Arrows that point to +u. */
export const createArrows = (base: string, arrow: string): THREE.CanvasTexture => createPattern((context, size) => {
  context.fillStyle = base;
  context.fillRect(0, 0, size, size);
  context.strokeStyle = arrow;
  context.lineWidth = size * 0.13;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(size * 0.36, size * 0.24);
  context.lineTo(size * 0.64, size * 0.5);
  context.lineTo(size * 0.36, size * 0.76);
  context.stroke();
});

export const createChecks = (first: string, second: string): THREE.CanvasTexture => createPattern((context, size) => {
  context.fillStyle = first;
  context.fillRect(0, 0, size, size);
  context.fillStyle = second;
  context.fillRect(0, 0, size / 2, size / 2);
  context.fillRect(size / 2, size / 2, size / 2, size / 2);
});

/** What a stamp leaves on the floor: a frame of hazard stripes around the winged propeller. */
export const createPrint = (): THREE.CanvasTexture => createPattern((context, size) => {
  const edge = size * 0.09;
  context.save();
  context.beginPath();
  context.rect(0, 0, size, size);
  context.rect(edge, edge, size - edge * 2, size - edge * 2);
  context.clip('evenodd');
  context.fillStyle = PALETTE.sun;
  context.fillRect(0, 0, size, size);
  context.strokeStyle = PALETTE.ink;
  context.lineWidth = size * 0.055;
  for (let offset = -size; offset < size * 2; offset += size * 0.16) {
    context.beginPath();
    context.moveTo(offset, 0);
    context.lineTo(offset + size, size);
    context.stroke();
  }
  context.restore();
  context.strokeStyle = context.fillStyle = 'rgba(201, 58, 78, 0.85)';
  context.lineWidth = size * 0.035;
  context.beginPath();
  context.arc(size / 2, size / 2, size * 0.3, 0, Math.PI * 2);
  context.stroke();
  for (const turn of [0, 1, 2, 3]) {
    context.save();
    context.translate(size / 2, size / 2);
    context.rotate((turn * Math.PI) / 2 + Math.PI / 4);
    context.beginPath();
    context.ellipse(0, -size * 0.13, size * 0.055, size * 0.12, 0, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }
}, 512);

type SignPainter = (context: CanvasRenderingContext2D) => void;
const fillPath = (path: string): SignPainter => (context) => context.fill(new Path2D(path));

/** The signs of the Funkzeichen in the order of `SIGNS`, each drawn into a square of 100 by 100. */
const SIGN_PAINTERS: readonly SignPainter[] = [
  (context) => {
    for (const turn of [0, 1, 2]) {
      context.save();
      context.translate(50, 50);
      context.rotate((turn * Math.PI * 2) / 3);
      context.beginPath();
      context.ellipse(0, -23, 11, 23, 0, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
    context.beginPath();
    context.arc(50, 50, 10, 0, Math.PI * 2);
    context.fill();
  },
  (context) => {
    context.beginPath();
    for (const [x, y, radius] of [[31, 57, 17], [51, 43, 22], [70, 57, 17]] as const) {
      context.moveTo(x + radius, y);
      context.arc(x, y, radius, 0, Math.PI * 2);
    }
    context.rect(31, 56, 39, 18);
    context.fill();
  },
  fillPath('M50 10 L61.8 37.8 L92 40.4 L69.1 60.2 L76 89.6 L50 74 L24 89.6 L30.9 60.2 L8 40.4 L38.2 37.8 Z'),
  fillPath('M50 86 C20 62 11 48 11 34 C11 20 22 13 32 13 C41 13 47 18 50 25 C53 18 59 13 68 13 C78 13 89 20 89 34 C89 48 80 62 50 86 Z'),
  fillPath('M58 7 L21 56 H45 L37 93 L79 40 H53 Z'),
  fillPath('M20 82 C10 40 40 12 86 14 C88 60 62 88 28 76 L60 44 L24 72 Z'),
];

/** Draws a sign in white over the whole area of a canvas. */
export function drawSign(context: CanvasRenderingContext2D, sign: number, size: number): void {
  context.save();
  context.scale(size / 100, size / 100);
  context.fillStyle = '#ffffff';
  SIGN_PAINTERS[sign]!(context);
  context.restore();
}

/** A white sign, on a color or on nothing. */
export const createSignPicture = (sign: number, background: string | null): THREE.CanvasTexture => createPattern((context, size) => {
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, size, size);
  }
  context.translate(size * 0.12, size * 0.12);
  drawSign(context, sign, size * 0.76);
});

export function createBanner(text: string, background: string, color: string, width = 1024): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 160;
  const context = canvas.getContext('2d')!;
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = PALETTE.sun;
  context.fillRect(0, 0, canvas.width, 12);
  context.fillRect(0, canvas.height - 12, canvas.width, 12);
  context.fillStyle = color;
  let fontSize = 92;
  do {
    context.font = `800 ${fontSize}px "Unbounded Variable", sans-serif`;
    fontSize -= 4;
  } while (context.measureText(text).width > canvas.width - 90);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, canvas.width / 2, canvas.height / 2 + 6);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
