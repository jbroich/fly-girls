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

export function createBanner(text: string, background: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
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
