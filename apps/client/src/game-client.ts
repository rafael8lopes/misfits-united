import { Client, Protocol, Room, type FetchFn } from '@colyseus/sdk';
import { MESSAGE, ReservationSchema } from '@spf/protocol';
import { endpointFor } from './official-server';

export const MAX_FRAME_BYTES = 16 * 1024;
export const MAX_RESERVATION_BYTES = 4096;

let cooldown: { origin: string; until: number } | undefined;

function retryMessage(seconds: number): string {
  return `Game server busy. Try again in ${seconds} seconds.`;
}

// Count decoded bytes as they arrive. Content-Length may be missing or describe compressed bytes.
export const fetchReservation: FetchFn = async (url, init) => {
  const origin = new URL(url.toString()).origin;
  if (cooldown?.origin === origin) {
    const seconds = Math.ceil((cooldown.until - performance.now()) / 1000);
    if (seconds > 0) throw new Error(retryMessage(seconds));
  }
  const response = await fetch(url, { ...init, redirect: 'error' });
  if (response.status === 429 || response.status === 503) {
    const seconds = Number(response.headers.get('Retry-After')) || 60;
    const delay = Math.min(60, Math.max(1, Math.ceil(seconds)));
    cooldown = { origin, until: performance.now() + delay * 1000 };
    await response.body?.cancel();
    throw new Error(retryMessage(delay));
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty matchmaking response.');
  const bytes = new Uint8Array(MAX_RESERVATION_BYTES);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > bytes.length) {
      await reader.cancel();
      throw new Error('Matchmaking response too large.');
    }
    bytes.set(value, length);
    length += value.length;
  }
  const body: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'error' in body ? body.error : null;
    throw new Error(typeof message === 'string' && message.length <= 256 ? message : 'Could not join this room.');
  }
  const result = ReservationSchema.safeParse(body);
  if (!result.success) throw new Error('Invalid matchmaking response.');
  return Response.json(result.data);
};

// Colyseus 0.18 uses a fixstr for these short ASCII message names. Reject
// unexpected types before the SDK unpacks their MessagePack bodies.
function messageHeader(code: number, name: string) {
  return Uint8Array.of(code, 0xa0 | name.length, ...new TextEncoder().encode(name));
}

const headers = [
  messageHeader(Protocol.ROOM_DATA, MESSAGE.lobby),
  messageHeader(Protocol.ROOM_DATA, MESSAGE.matchStart),
  messageHeader(Protocol.ROOM_DATA, MESSAGE.error),
  messageHeader(Protocol.ROOM_DATA_BYTES, MESSAGE.snapshot),
];

export function validFrame(data: unknown): data is ArrayBuffer {
  if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength > MAX_FRAME_BYTES) return false;
  const bytes = new Uint8Array(data);
  switch (bytes[0]) {
    case Protocol.JOIN_ROOM: {
      // Only a reconnect token, the "none" serializer and zero reflection bytes.
      // No server-defined schemas or optional handshake sections are used.
      const size = bytes[1] ?? 0;
      if (!size || size > 64 || bytes.length !== size + 8) return false;
      const token = new TextDecoder().decode(bytes.subarray(2, 2 + size));
      const suffix = bytes.subarray(2 + size);
      return /^[A-Za-z0-9_-]+$/.test(token) && suffix[0] === 4 && suffix[5] === 0 && new TextDecoder().decode(suffix.subarray(1, 5)) === 'none';
    }
    case Protocol.ERROR:
      return bytes.length >= 3 && bytes.length <= 1024;
    case Protocol.PING:
    case Protocol.LEAVE_ROOM:
      return bytes.length === 1;
    default:
      return headers.some((header) => bytes.length > header.length && header.every((value, i) => value === bytes[i]));
  }
}

// The game uses explicit messages, never Colyseus schema state.
export class GameRoom<T> extends Room<unknown, T> {
  protected override onMessageCallback(event: MessageEvent): void {
    if (!validFrame(event.data)) {
      this.connection.close(4000, 'Invalid game frame');
      return;
    }
    try {
      super.onMessageCallback(event);
    } catch {
      // A valid envelope can still contain truncated or corrupt MessagePack.
      this.connection.close(4000, 'Invalid game payload');
    }
  }
}

export class GameClient extends Client {
  constructor(server: string) {
    super(server, { urlBuilder: endpointFor(server), fetchFn: fetchReservation });
  }

  protected override createRoom<T>(name: string) {
    return new GameRoom<T>(name);
  }
}
