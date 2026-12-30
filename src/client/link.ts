import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { DEFAULT_SETTINGS, Room } from '../shared/room.ts';
import { decodeMotions } from '../shared/wire.ts';

export interface Link {
  send(message: ClientMessage): void;
}

export type LinkStatus = 'open' | 'lost' | 'refused' | 'replaced';

/** A whole room in this browser, for practice with bots. */
export function openPractice(name: string, receive: (message: ServerMessage) => void): Link {
  const room = new Room({
    now: () => performance.now(),
    random: Math.random,
    send: (_, message) => receive(structuredClone(message)),
    hasHub: false,
    returnUrl: null,
    settings: DEFAULT_SETTINGS,
  });
  const pilotId = room.addPilot(name, true)!;
  // The caller first needs the link.
  queueMicrotask(() => room.connectPilot(pilotId));
  setInterval(() => room.update(), 50);
  return { send: (message) => room.receive(pilotId, message) };
}

/** The server of the group. Comes back by itself after a lost connection. */
export function openServer(receive: (message: ServerMessage) => void, onStatus: (status: LinkStatus) => void): Link {
  let socket: WebSocket | null = null;
  let attempts = 0;
  const connect = (): void => {
    const address = new URL('ws', location.href);
    address.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    address.hash = '';
    const next = new WebSocket(address);
    next.binaryType = 'arraybuffer';
    socket = next;
    next.onopen = () => {
      attempts = 0;
      onStatus('open');
    };
    next.onmessage = (event) => {
      const content = event.data as string | ArrayBuffer;
      receive(typeof content === 'string' ? (JSON.parse(content) as ServerMessage) : decodeMotions(content));
    };
    next.onclose = (event) => {
      if (event.code === 4001) return onStatus('replaced');
      attempts++;
      onStatus(attempts > 6 ? 'refused' : 'lost');
      if (attempts <= 6) setTimeout(connect, Math.min(5000, 400 * 2 ** attempts));
    };
  };
  connect();
  return {
    send(message) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
  };
}
