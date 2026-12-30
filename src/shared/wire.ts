import type { Motion, ServerMessage } from './protocol.ts';

/*
 * Movements are by far the most that is sent: a hundred pilots, twenty times per second. As text they would
 * be five times as long, so they travel as bytes. Everything else stays readable JSON.
 */

export type Motions = Extract<ServerMessage, { type: 'motions' }>;

const HEADER_BYTES = 8;
const PILOT_BYTES = 14;
/** Steps in which places and speeds are sent: one centimeter, and a fifth of a meter per second. */
const PLACE_STEP = 0.01;
const SPEED_STEP = 0.2;
const FACING_STEP = (Math.PI * 2) / 65536;
const MOST_CENTIMETERS = 32767;

export function encodeMotions({ now, motions }: Motions): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(HEADER_BYTES + motions.length * PILOT_BYTES);
  const view = new DataView(bytes.buffer);
  view.setFloat64(0, now);
  motions.forEach(([pilotId, x, y, z, velocityX, velocityY, velocityZ, facing, action, isGrounded], index) => {
    const at = HEADER_BYTES + index * PILOT_BYTES;
    view.setUint16(at, pilotId);
    [x, y, z].forEach((place, axis) => view.setInt16(at + 2 + axis * 2, Math.max(-MOST_CENTIMETERS, Math.min(MOST_CENTIMETERS, Math.round(place / PLACE_STEP)))));
    [velocityX, velocityY, velocityZ].forEach((speed, axis) => view.setInt8(at + 8 + axis, Math.max(-127, Math.min(127, Math.round(speed / SPEED_STEP)))));
    view.setInt16(at + 11, Math.round(facing / FACING_STEP) & 0xffff);
    view.setUint8(at + 13, action * 2 + isGrounded);
  });
  return bytes;
}

export function decodeMotions(buffer: ArrayBuffer): Motions {
  const view = new DataView(buffer);
  const count = Math.floor((buffer.byteLength - HEADER_BYTES) / PILOT_BYTES);
  return {
    type: 'motions',
    now: view.getFloat64(0),
    motions: Array.from({ length: count }, (_, index): [number, ...Motion] => {
      const at = HEADER_BYTES + index * PILOT_BYTES;
      const readPlace = (axis: number): number => view.getInt16(at + 2 + axis * 2) * PLACE_STEP;
      const readSpeed = (axis: number): number => view.getInt8(at + 8 + axis) * SPEED_STEP;
      const status = view.getUint8(at + 13);
      return [
        view.getUint16(at), readPlace(0), readPlace(1), readPlace(2), readSpeed(0), readSpeed(1), readSpeed(2),
        view.getInt16(at + 11) * FACING_STEP, status >> 1, status & 1,
      ];
    }),
  };
}
