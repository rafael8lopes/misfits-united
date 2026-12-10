import { afterEach, describe, expect, it, vi } from 'vitest';
import { Protocol, Room } from '@colyseus/sdk';
import { fetchReservation, GameRoom, MAX_FRAME_BYTES, MAX_RESERVATION_BYTES, validFrame } from './game-client';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('matchmaking response', () => {
  const valid = { name: 'match', roomId: 'ABCD', sessionId: 'abc-123', processId: 'server_1' };
  const url = 'https://game.example/matchmake/create/match';

  it('passes validated fields to the SDK and refuses redirects', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ ...valid, extra: true }));
    vi.stubGlobal('fetch', fetch);
    expect(await (await fetchReservation(url)).json()).toEqual(valid);
    expect(fetch).toHaveBeenCalledWith(url, { redirect: 'error' });
  });

  it.each([{ ...valid, roomId: '../x' }, { ...valid, sessionId: 'x&extra=y' }, { ...valid, processId: {} }, null])(
    'rejects malformed reservations',
    async (body) => {
      vi.stubGlobal('fetch', async () => Response.json(body));
      await expect(fetchReservation(url)).rejects.toThrow('Invalid matchmaking');
    },
  );

  it('honors a matchmaking cooldown for the rejected origin', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '5' } })).mockResolvedValue(Response.json(valid));
    vi.stubGlobal('fetch', fetch);
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    const endpoint = 'https://busy.example/matchmake/create/match';
    await expect(fetchReservation(endpoint)).rejects.toThrow('5 seconds');
    clock.mockReturnValue(2000);
    await expect(fetchReservation(endpoint)).rejects.toThrow('3 seconds');
    expect(fetch).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(5000);
    expect(await (await fetchReservation(endpoint)).json()).toEqual(valid);
  });

  it('cancels a chunked body over the limit even when Content-Length lies', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_RESERVATION_BYTES));
        controller.enqueue(new Uint8Array(1));
      },
      cancel,
    });
    vi.stubGlobal('fetch', async () => new Response(stream, { headers: { 'Content-Length': '1' } }));
    await expect(fetchReservation(url)).rejects.toThrow('too large');
    expect(cancel).toHaveBeenCalled();
  });
});

class TestRoom extends GameRoom<unknown> {
  receive(data: unknown) {
    this.onMessageCallback(new MessageEvent('message', { data }));
  }
}

it('closes on oversized, empty or non-binary frames before SDK decoding', () => {
  const decode = vi.spyOn(Room.prototype, 'onMessageCallback' as never);
  const room = new TestRoom('match');
  const close = vi.fn();
  Object.assign(room, { connection: { close } });
  for (const data of [new ArrayBuffer(MAX_FRAME_BYTES + 1), new ArrayBuffer(0), 'text']) room.receive(data);
  expect(close).toHaveBeenCalledTimes(3);
  expect(decode).not.toHaveBeenCalled();
});

describe('Colyseus frames', () => {
  const ascii = (text: string) => new TextEncoder().encode(text);
  const join = Uint8Array.of(Protocol.JOIN_ROOM, 3, ...ascii('abc'), 4, ...ascii('none'), 0);

  it('only accepts the expected serializer with no additional sections', () => {
    expect(validFrame(join.buffer)).toBe(true);
    expect(validFrame(join.slice(0, -1).buffer)).toBe(false);
    expect(validFrame(Uint8Array.of(...join, 1, 255).buffer)).toBe(false);
    expect(validFrame(Uint8Array.of(Protocol.JOIN_ROOM, 3, ...ascii('abc'), 6, ...ascii('schema'), 0).buffer)).toBe(false);
  });

  it('rejects unknown message names, state updates and incorrect encodings', () => {
    expect(validFrame(Uint8Array.of(Protocol.ROOM_DATA, 0xa5, ...ascii('lobby'), 0x80).buffer)).toBe(true);
    expect(validFrame(Uint8Array.of(Protocol.ROOM_DATA, 0xa5, ...ascii('other'), 0x80).buffer)).toBe(false);
    expect(validFrame(Uint8Array.of(Protocol.ROOM_DATA_BYTES, 0xa5, ...ascii('lobby'), 0x80).buffer)).toBe(false);
    expect(validFrame(Uint8Array.of(Protocol.ROOM_STATE, 0).buffer)).toBe(false);
  });

  it('closes on a truncated MessagePack body', () => {
    const room = new TestRoom('match');
    const close = vi.fn();
    Object.assign(room, { connection: { close } });
    room.receive(Uint8Array.of(Protocol.ROOM_DATA, 0xa5, ...ascii('lobby'), 0x81).buffer);
    expect(close).toHaveBeenCalledWith(4000, 'Invalid game payload');
  });
});
