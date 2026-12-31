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

type SignPainter = (context: CanvasRenderingContext2D) => void;
const fillPath = (path: string): SignPainter => (context) => context.fill(new Path2D(path));
const strokePath = (path: string, width: number): SignPainter => (context) => {
  context.lineWidth = width;
  context.lineCap = context.lineJoin = 'round';
  context.stroke(new Path2D(path));
};
const paintPropeller = (blades: number): SignPainter => (context) => {
  for (let blade = 0; blade < blades; blade++) {
    context.save();
    context.translate(50, 50);
    context.rotate((blade * Math.PI * 2) / blades);
    context.beginPath();
    context.ellipse(0, -23, 11, 23, 0, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }
  context.beginPath();
  context.arc(50, 50, 10, 0, Math.PI * 2);
  context.fill();
};

/** What is stitched onto the mats, each drawn into a square of 100 by 100. */
const MOTIFS = {
  propeller: paintPropeller(4),
  wings: fillPath('M50 38 C44 38 40 43 40 50 L6 34 C8 50 18 58 34 60 C38 66 44 68 50 68 C56 68 62 66 66 60 C82 58 92 50 94 34 L60 50 C60 43 56 38 50 38 Z'),
  chevrons: strokePath('M22 52 L50 26 L78 52 M22 78 L50 52 L78 78', 10),
  star: fillPath('M50 10 L61.8 37.8 L92 40.4 L69.1 60.2 L76 89.6 L50 74 L24 89.6 L30.9 60.2 L8 40.4 L38.2 37.8 Z'),
  cloud: fillPath('M30 74 C10 74 8 48 28 46 C28 24 60 20 66 40 C90 36 96 74 72 74 Z'),
  waves: strokePath('M12 36 Q26 22 40 36 T68 36 T96 36 M4 56 Q18 42 32 56 T60 56 T88 56 M12 76 Q26 62 40 76 T68 76 T96 76', 7),
  note: fillPath('M40 16 L80 8 V62 C80 74 58 76 58 64 C58 54 68 52 72 54 V28 L48 33 V76 C48 88 26 90 26 78 C26 68 36 66 40 68 Z'),
  cross: strokePath('M26 26 L74 74 M74 26 L26 74', 9),
} as const satisfies Record<string, SignPainter>;
export type Motif = keyof typeof MOTIFS;

const MAT_SIZE = 512;
/** Edges of the four mats and how far inside the seam runs, in pixels. */
const MAT = { width: MAT_SIZE / 2, seam: 17, stitch: 11, button: 8.5 };

function forEachMat(callback: (left: number, top: number, index: number) => void): void {
  for (const [index, [left, top]] of ([[0, 0], [1, 0], [0, 1], [1, 1]] as const).entries()) callback(left * MAT.width, top * MAT.width, index);
}

function drawSeam(context: CanvasRenderingContext2D, left: number, top: number): void {
  context.lineWidth = 3.4;
  context.lineCap = 'round';
  context.setLineDash([MAT.stitch, MAT.stitch * 0.9]);
  context.beginPath();
  context.roundRect(left + MAT.seam, top + MAT.seam, MAT.width - MAT.seam * 2, MAT.width - MAT.seam * 2, 14);
  context.stroke();
  context.setLineDash([]);
}

/** A motif on every other mat, so that a large floor does not become a wallpaper. */
function drawMotif(context: CanvasRenderingContext2D, motif: Motif, left: number, top: number): void {
  context.save();
  context.translate(left + MAT.width * 0.24, top + MAT.width * 0.24);
  context.scale((MAT.width * 0.52) / 100, (MAT.width * 0.52) / 100);
  MOTIFS[motif](context);
  context.restore();
}

function drawButtons(context: CanvasRenderingContext2D, radius: number, inset: number): void {
  forEachMat((left, top) => {
    for (const [across, down] of [[inset, inset], [MAT.width - inset, inset], [inset, MAT.width - inset], [MAT.width - inset, MAT.width - inset]] as const) {
      context.beginPath();
      context.arc(left + across, top + down, radius, 0, Math.PI * 2);
      context.fill();
    }
  });
}
const BUTTON_INSET = 36;

/** Padded mats in two tones: stitched along their edges, buttoned at the corners, worn a little where everybody runs. */
export const createMats = (base: string, second: string, line: string, motif: Motif | null): THREE.CanvasTexture => createPattern((context, size) => {
  const random = createChance(Number.parseInt(base.slice(1), 16) % 9973);
  forEachMat((left, top, index) => {
    const isFirst = index === 0 || index === 3;
    context.fillStyle = isFirst ? second : base;
    context.fillRect(left, top, MAT.width, MAT.width);
    // Lighter in the middle, where the air pushes it up
    const shine = context.createRadialGradient(left + MAT.width / 2, top + MAT.width / 2, MAT.width * 0.1, left + MAT.width / 2, top + MAT.width / 2, MAT.width * 0.72);
    shine.addColorStop(0, 'rgba(255, 255, 255, 0.09)');
    shine.addColorStop(0.62, 'rgba(255, 255, 255, 0)');
    shine.addColorStop(1, 'rgba(60, 20, 40, 0.2)');
    context.fillStyle = shine;
    context.fillRect(left, top, MAT.width, MAT.width);
    if (motif && isFirst) {
      context.globalAlpha = 0.5;
      context.fillStyle = context.strokeStyle = line;
      drawMotif(context, motif, left, top);
      context.globalAlpha = 1;
    }
    // Scuffs of a thousand boots
    context.lineCap = 'round';
    for (let scuff = 0; scuff < 7; scuff++) {
      const [x, y, angle] = [left + 40 + random() * (MAT.width - 80), top + 40 + random() * (MAT.width - 80), random() * Math.PI];
      const reach = 6 + random() * 15;
      context.strokeStyle = random() > 0.45 ? 'rgba(255, 255, 255, 0.13)' : 'rgba(50, 20, 40, 0.07)';
      context.lineWidth = 1.5 + random() * 3;
      context.beginPath();
      context.moveTo(x, y);
      context.quadraticCurveTo(x + Math.cos(angle) * reach + 5, y + Math.sin(angle) * reach, x + Math.cos(angle) * reach * 2, y + Math.sin(angle) * reach * 2);
      context.stroke();
    }
    context.globalAlpha = 0.72;
    context.strokeStyle = line;
    drawSeam(context, left, top);
    context.globalAlpha = 1;
  });
  context.fillStyle = 'rgba(50, 20, 40, 0.24)';
  drawButtons(context, MAT.button + 2.5, BUTTON_INSET);
  context.fillStyle = line;
  drawButtons(context, MAT.button, BUTTON_INSET);
  context.globalAlpha = 0.5;
  for (const start of [0, size / 2]) {
    context.fillRect(0, start - 2, size, 4);
    context.fillRect(start - 2, 0, 4, size);
  }
  context.globalAlpha = 1;
}, MAT_SIZE);

/** The same row of numbers for the same seed, from 0 to 1. */
function createChance(seed: number): () => number {
  let state = (Math.abs(seed) || 1) * 7919;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

const reliefs = new Map<Motif | null, THREE.DataTexture>();

/** The relief that belongs to the mats: pumped up between the seams, with sunken stitches, raised buttons and motifs. */
export function getMatRelief(motif: Motif | null): THREE.DataTexture {
  const known = reliefs.get(motif);
  if (known) return known;
  const size = MAT_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.fillStyle = '#808080';
  context.fillRect(0, 0, size, size);
  forEachMat((left, top, index) => {
    context.fillStyle = context.strokeStyle = '#a8a8a8';
    if (motif && (index === 0 || index === 3)) drawMotif(context, motif, left, top);
    context.strokeStyle = '#4c4c4c';
    drawSeam(context, left, top);
  });
  context.fillStyle = '#5a5a5a';
  drawButtons(context, MAT.button + 4, BUTTON_INSET);
  context.fillStyle = '#e8e8e8';
  drawButtons(context, MAT.button - 1.5, BUTTON_INSET);
  const drawn = context.getImageData(0, 0, size, size).data;
  // Soft edges, first along the rows and then along the columns
  let heights = Float32Array.from({ length: size * size }, (_, pixel) => drawn[pixel * 4]! / 255);
  const blurAlong = (step: number, getLine: (pixel: number) => number): void => {
    heights = heights.map((height, pixel) => (height * 2 + heights[getLine(pixel - step)]! + heights[getLine(pixel + step)]!) / 4);
  };
  const wrapPixel = (pixel: number): number => (pixel + size * size) % (size * size);
  for (let pass = 0; pass < 2; pass++) for (const step of [1, size]) blurAlong(step, wrapPixel);

  const pixels = new Uint8Array(size * size * 4);
  const bulges = Float32Array.from({ length: size }, (_, place) => {
    const share = ((place + 0.5) / (size / 2)) % 1 * 2 - 1;
    return -Math.sign(share) * (0.16 * Math.abs(share) + 0.84 * Math.abs(share) ** 9) * 0.62;
  });
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      // Canvases begin at the top and textures at the bottom.
      const pixel = (size - 1 - row) * size + column;
      const slopeX = bulges[column]! + (heights[wrapPixel(pixel + 1)]! - heights[wrapPixel(pixel - 1)]!) * 1.7;
      const slopeY = bulges[row]! + (heights[wrapPixel(pixel - size)]! - heights[wrapPixel(pixel + size)]!) * 1.7;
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
  reliefs.set(motif, texture);
  return texture;
}

/** Wet tiles of a bathroom with foam and bubbles on them. */
export const createSoapTiles = (base: string, second: string, line: string): THREE.CanvasTexture => createPattern((context, size) => {
  const random = createChance(41);
  const tiles = 4;
  const width = size / tiles;
  context.fillStyle = line;
  context.fillRect(0, 0, size, size);
  for (let tile = 0; tile < tiles * tiles; tile++) {
    const [left, top] = [(tile % tiles) * width, Math.floor(tile / tiles) * width];
    context.fillStyle = (tile + Math.floor(tile / tiles)) % 2 ? base : second;
    context.beginPath();
    context.roundRect(left + 4, top + 4, width - 8, width - 8, 12);
    context.fill();
    // A bright edge above and a dark one below, like glazed clay
    context.lineWidth = 5;
    context.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    context.beginPath();
    context.moveTo(left + 13, top + width - 17);
    context.lineTo(left + 13, top + 13);
    context.lineTo(left + width - 17, top + 13);
    context.stroke();
    context.strokeStyle = 'rgba(20, 90, 150, 0.16)';
    context.beginPath();
    context.moveTo(left + 17, top + width - 12);
    context.lineTo(left + width - 12, top + width - 12);
    context.lineTo(left + width - 12, top + 17);
    context.stroke();
    if (tile % 5 !== 2) continue;
    context.save();
    context.globalAlpha = 0.6;
    context.fillStyle = context.strokeStyle = '#ffffff';
    context.translate(left + width * 0.22, top + width * 0.22);
    context.scale((width * 0.56) / 100, (width * 0.56) / 100);
    MOTIFS[tile % 2 ? 'cloud' : 'waves'](context);
    context.restore();
  }
  for (let bubble = 0; bubble < 34; bubble++) {
    const [x, y, radius] = [random() * size, random() * size, 3 + random() ** 2 * 17];
    context.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    context.fillStyle = 'rgba(255, 255, 255, 0.2)';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.fillStyle = 'rgba(255, 255, 255, 0.9)';
    context.beginPath();
    context.arc(x - radius * 0.35, y - radius * 0.35, radius * 0.2, 0, Math.PI * 2);
    context.fill();
  }
}, 512);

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
  // Stitched along both edges of every stripe, and a little darker where they meet
  context.lineCap = 'round';
  for (let edge = -size; edge < size * 2.5; edge += size / 2) {
    const drawAlong = (away: number, width: number, color: string, dashes: number[]): void => {
      context.strokeStyle = color;
      context.lineWidth = width;
      context.setLineDash(dashes);
      context.beginPath();
      context.moveTo(edge + away, 0);
      context.lineTo(edge + away - size, size);
      context.stroke();
    };
    drawAlong(0, size * 0.018, 'rgba(40, 20, 50, 0.22)', []);
    for (const side of [-1, 1]) drawAlong(side * size * 0.055, size * 0.012, 'rgba(255, 255, 255, 0.5)', [size * 0.04, size * 0.036]);
  }
  context.setLineDash([]);
}, 512);

/** A belt of ribbed rubber with arrows that point to +u. */
export const createArrows = (base: string, arrow: string): THREE.CanvasTexture => createPattern((context, size) => {
  const random = createChance(17);
  context.fillStyle = base;
  context.fillRect(0, 0, size, size);
  for (let rib = 0; rib < 16; rib++) {
    const left = (rib / 16) * size;
    context.fillStyle = 'rgba(8, 20, 30, 0.3)';
    context.fillRect(left, 0, size * 0.014, size);
    context.fillStyle = 'rgba(255, 255, 255, 0.09)';
    context.fillRect(left + size * 0.014, 0, size * 0.01, size);
  }
  // Scratches of heavy luggage, and the rivets of a joint
  for (let scratch = 0; scratch < 16; scratch++) {
    context.fillStyle = `rgba(255, 255, 255, ${0.05 + random() * 0.09})`;
    context.fillRect(random() * size * 0.8, random() * size, size * (0.05 + random() * 0.14), size * 0.006);
  }
  for (let rivet = 0; rivet < 6; rivet++) {
    for (const [away, color] of [[1.5, 'rgba(8, 20, 30, 0.45)'], [0, '#8fa7b0']] as const) {
      context.fillStyle = color;
      context.beginPath();
      context.arc(size * 0.94 + away, ((rivet + 0.5) / 6) * size + away, size * 0.014, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.strokeStyle = arrow;
  context.lineWidth = size * 0.13;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(size * 0.36, size * 0.24);
  context.lineTo(size * 0.64, size * 0.5);
  context.lineTo(size * 0.36, size * 0.76);
  context.stroke();
  context.lineWidth = size * 0.012;
  context.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  context.stroke();
}, 512);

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

/** The signs of the Funkzeichen in the order of `SIGNS`, each drawn into a square of 100 by 100. */
const SIGN_PAINTERS: readonly SignPainter[] = [
  paintPropeller(3),
  (context) => {
    context.beginPath();
    for (const [x, y, radius] of [[31, 57, 17], [51, 43, 22], [70, 57, 17]] as const) {
      context.moveTo(x + radius, y);
      context.arc(x, y, radius, 0, Math.PI * 2);
    }
    context.rect(31, 56, 39, 18);
    context.fill();
  },
  MOTIFS.star,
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

/** What can be painted or stuck onto a floor. Each fills one square of the sheet, up is where it points to. */
const MARKING_PAINTERS = {
  arrow: strokePath('M20 58 L50 30 L80 58', 15),
  chevrons: strokePath('M18 40 L50 12 L82 40 M18 65 L50 37 L82 65 M18 90 L50 62 L82 90', 11),
  wings: MOTIFS.wings,
  propeller: MOTIFS.propeller,
  star: MOTIFS.star,
  /** The end of a runway */
  keys: (context) => {
    for (let key = 0; key < 6; key++) context.fillRect(3 + key * 16.6, 4, 10, 92);
  },
  hazard: (context) => {
    context.save();
    context.beginPath();
    context.rect(0, 0, 100, 100);
    context.clip();
    for (let stripe = -1; stripe < 5; stripe++) {
      context.beginPath();
      context.moveTo(stripe * 25, 100);
      context.lineTo(stripe * 25 + 12.5, 100);
      context.lineTo(stripe * 25 + 37.5, 0);
      context.lineTo(stripe * 25 + 25, 0);
      context.fill();
    }
    context.restore();
  },
  dash: (context) => context.fillRect(0, 12, 100, 76),
  target: (context) => {
    for (const [radius, width] of [[43, 8], [25, 7]] as const) {
      context.lineWidth = width;
      context.beginPath();
      context.arc(50, 50, radius, 0, Math.PI * 2);
      context.stroke();
    }
    context.beginPath();
    context.arc(50, 50, 8, 0, Math.PI * 2);
    context.fill();
  },
  /** What tyres leave behind */
  skid: (context) => {
    for (const side of [24, 76]) {
      const fade = context.createLinearGradient(0, 0, 0, 100);
      for (const [place, strength] of [[0, 0], [0.3, 0.9], [0.75, 0.7], [1, 0]] as const) fade.addColorStop(place, `rgba(255, 255, 255, ${strength})`);
      context.fillStyle = fade;
      for (let groove = -1; groove <= 1; groove++) context.fillRect(side + groove * 6 - 2.2, 0, 4.4, 100);
    }
  },
  splat: (context) => {
    context.beginPath();
    for (const [x, y, radius] of [[50, 50, 24], [30, 40, 13], [68, 34, 14], [70, 64, 15], [40, 70, 14], [14, 30, 6], [86, 20, 5], [90, 74, 6], [24, 86, 7], [60, 90, 4.5]] as const) {
      context.moveTo(x + radius, y);
      context.arc(x, y, radius, 0, Math.PI * 2);
    }
    context.fill();
  },
  /** Prints of two boots */
  steps: (context) => {
    for (const [x, y] of [[34, 28], [66, 72]] as const) {
      for (const [away, width, height] of [[-9, 8, 12], [11, 6.5, 6.5]] as const) {
        context.beginPath();
        context.ellipse(x, y + away, width, height, 0, 0, Math.PI * 2);
        context.fill();
      }
    }
  },
  /** A hatch for the mechanics */
  hatch: (context) => {
    context.globalAlpha = 0.3;
    context.beginPath();
    context.roundRect(5, 5, 90, 90, 12);
    context.fill();
    context.globalAlpha = 1;
    context.lineWidth = 4;
    context.stroke();
    for (let slot = 0; slot < 4; slot++) {
      context.beginPath();
      context.roundRect(27, 27 + slot * 13, 46, 6, 3);
      context.fill();
    }
    for (const [x, y] of [[16, 16], [84, 16], [16, 84], [84, 84]] as const) {
      context.beginPath();
      context.arc(x, y, 4.5, 0, Math.PI * 2);
      context.fill();
    }
  },
  /** A patch, sewn on in a hurry */
  patch: (context) => {
    context.globalAlpha = 0.5;
    context.beginPath();
    context.roundRect(14, 18, 72, 64, 12);
    context.fill();
    context.globalAlpha = 1;
    context.lineWidth = 3.4;
    for (let stitch = 0; stitch < 6; stitch++) {
      const along = 22 + stitch * 11.2;
      for (const [fromX, fromY, toX, toY] of [[along, 12, along, 25], [along, 75, along, 88]] as const) {
        context.beginPath();
        context.moveTo(fromX, fromY);
        context.lineTo(toX, toY);
        context.stroke();
      }
    }
    for (let stitch = 0; stitch < 5; stitch++) {
      const along = 28 + stitch * 11;
      for (const x of [8, 79]) {
        context.beginPath();
        context.moveTo(x, along);
        context.lineTo(x + 13, along);
        context.stroke();
      }
    }
  },
  /** A soft shadow under whatever stands there */
  shade: (context) => {
    const fade = context.createRadialGradient(50, 50, 8, 50, 50, 50);
    fade.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    fade.addColorStop(1, 'rgba(255, 255, 255, 0)');
    context.fillStyle = fade;
    context.fillRect(0, 0, 100, 100);
  },
} as const satisfies Record<string, SignPainter>;
export type Marking = keyof typeof MARKING_PAINTERS;
export const MARKINGS = Object.keys(MARKING_PAINTERS) as readonly Marking[];
/** So many markings lie next to each other on the sheet. */
export const MARKING_COLUMNS = 4;

/** All markings in white on one sheet, so that one draw call is enough for all of a level. */
export const createMarkingSheet = (): THREE.CanvasTexture => createPattern((context, size) => {
  const width = size / MARKING_COLUMNS;
  MARKINGS.forEach((marking, index) => {
    context.save();
    context.translate((index % MARKING_COLUMNS) * width + width * 0.03, Math.floor(index / MARKING_COLUMNS) * width + width * 0.03);
    context.scale((width * 0.94) / 100, (width * 0.94) / 100);
    context.fillStyle = context.strokeStyle = '#ffffff';
    (MARKING_PAINTERS[marking] as SignPainter)(context);
    context.restore();
  });
}, 1024);

/** Knitted, with stripes near its end and a fringe. The end is at the bottom of the picture. */
export const createScarfCloth = (color: string): THREE.CanvasTexture => {
  const texture = createPattern((context, size) => {
    context.fillStyle = color;
    context.fillRect(0, 0, size, size);
    const isLight = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.75;
    const accent = isLight ? PALETTE.coral : PALETTE.cream;
    context.fillStyle = accent;
    for (const [from, height] of [[0.62, 0.05], [0.7, 0.1], [0.83, 0.05]] as const) context.fillRect(0, from * size, size, height * size);
    // Rows of stitches
    context.strokeStyle = 'rgba(60, 20, 40, 0.16)';
    context.lineWidth = size * 0.012;
    for (let row = 0; row < 30; row++) {
      context.beginPath();
      for (let stitch = 0; stitch <= 12; stitch++) context.lineTo((stitch / 12) * size, ((row + (stitch % 2) * 0.55) / 30) * size);
      context.stroke();
    }
    for (let thread = 0; thread < 7; thread++) context.clearRect(((thread + 0.32) / 6.6) * size, size * 0.91, size * 0.055, size * 0.09);
  }, 128);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
};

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
