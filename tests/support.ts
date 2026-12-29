import type { ClientMessage, ServerMessage, Settings } from '../src/shared/protocol.ts';
import { Room } from '../src/shared/room.ts';

export function createRandom(seed: number): () => number {
  let state = seed * 7919 + 1;
  const next = (): number => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
  for (let round = 0; round < 5; round++) next();
  return next;
}

/** A room whose clock only moves when the test says so. */
export function createStage(settings: Settings, options: { hasHub?: boolean; seed?: number } = {}) {
  let milliseconds = 1_000_000;
  const messages: { pilotId: number; message: ServerMessage }[] = [];
  const closings: number[] = [];
  const room = new Room({
    now: () => milliseconds,
    random: createRandom(options.seed ?? 1),
    send: (pilotId, message) => messages.push({ pilotId, message }),
    onClose: () => closings.push(milliseconds),
    hasHub: options.hasHub ?? false,
    returnUrl: null,
    settings,
  });
  return {
    room, messages, closings,
    addPerson(name: string, isHost = false): number {
      const pilotId = room.addPilot(name, isHost)!;
      room.connectPilot(pilotId);
      return pilotId;
    },
    send: (pilotId: number, message: ClientMessage) => room.receive(pilotId, message),
    wait(seconds: number, whileWaiting?: () => void): void {
      for (let step = 0; step < Math.round(seconds * 20); step++) {
        milliseconds += 50;
        whileWaiting?.();
        room.update();
      }
    },
  };
}
