import type { Server } from '@colyseus/core';
import { decodeSnapshot, encodeInput, MESSAGE, REPEATED_COMMANDS, type Snapshot } from '@spf/protocol';
import { NEUTRAL_COMMAND, Rng, type PlayerCommand } from '@spf/sim';
import type { Outbox, RoomCore } from './room-core';

/** Let the OS assign a free port without releasing it between discovery and use. */
export async function listenForTest(server: Server): Promise<string> {
  await server.listen(0, '127.0.0.1');
  const address = server.transport.server?.address();
  if (!address || typeof address === 'string') throw new Error('Missing test port');
  return `http://127.0.0.1:${address.port}`;
}

export interface NetworkConditions {
  /** One way, in simulation ticks. */
  readonly delayTicks: number;
  /** Extra random delay, in ticks. Packets can overtake each other. */
  readonly jitterTicks: number;
  /** Chance that a packet from a client never arrives. */
  readonly loss: number;
}

export const PERFECT: NetworkConditions = { delayTicks: 0, jitterTicks: 0, loss: 0 };

interface Packet<T> {
  readonly at: number;
  readonly item: T;
}

/** A one-way pipe with delay, jitter and loss, measured in ticks. An ordered pipe never lets a packet overtake another. */
class Pipe<T> {
  private packets: Packet<T>[] = [];
  private latest = 0;

  constructor(
    private readonly rng: Rng,
    private readonly conditions: NetworkConditions,
    private readonly ordered = false,
  ) {}

  send(now: number, item: T): void {
    if (this.rng.next() < this.conditions.loss) return;
    const at = now + this.conditions.delayTicks + this.rng.next() * this.conditions.jitterTicks;
    this.latest = this.ordered ? Math.max(at, this.latest) : at;
    this.packets.push({ at: this.latest, item });
  }

  /** What has arrived by `now`, earliest first. */
  arrived(now: number): T[] {
    const due = this.packets.filter((packet) => packet.at <= now).sort((a, b) => a.at - b.at);
    this.packets = this.packets.filter((packet) => packet.at > now);
    return due.map((packet) => packet.item);
  }
}

/** A player's script: a held direction that changes now and then, and buttons pressed at random. */
function scriptedCommand(rng: Rng, held: PlayerCommand, tick: number): PlayerCommand {
  const turn = tick % 30 === 0;
  const angle = rng.next() * Math.PI * 2;
  const base = turn ? { moveX: Math.cos(angle), moveZ: Math.sin(angle) } : { moveX: held.moveX, moveZ: held.moveZ };
  return {
    ...base,
    sprint: rng.next() < 0.5,
    pass: rng.next() < 0.08,
    shoot: rng.next() < 0.12,
    power: rng.next() < 0.02,
    signature: rng.next() < 0.02,
  };
}

/**
 * A client with a script instead of a keyboard. It sends each tick's command with the last two repeated. What it
 * sends can be lost and reordered, like UDP. What it receives arrives in order and complete, like a WebSocket.
 */
export class FakeClient {
  readonly sent: PlayerCommand[] = [];
  readonly snapshots: Snapshot[] = [];
  readonly messages: { type: string; payload: unknown }[] = [];
  private readonly rng: Rng;
  private readonly up: Pipe<Uint8Array>;
  private readonly down: Pipe<{ type: string; payload: unknown }>;

  constructor(
    readonly id: string,
    seed: number,
    conditions: NetworkConditions,
  ) {
    this.rng = new Rng(seed);
    this.up = new Pipe(new Rng(seed + 1), conditions);
    this.down = new Pipe(new Rng(seed + 2), { ...conditions, loss: 0 }, true);
  }

  /** The server sent something. It arrives after the downlink delay. */
  receive(now: number, type: string, payload: unknown): void {
    this.down.send(now, { type, payload });
  }

  /** Plays one tick: reads what has arrived, then sends the next input. `play` is false before the match starts. */
  tick(now: number, core: RoomCore, play: boolean): void {
    for (const { type, payload } of this.down.arrived(now)) {
      if (type === MESSAGE.snapshot) this.snapshots.push(decodeSnapshot(payload as Uint8Array));
      else this.messages.push({ type, payload });
    }

    if (play) {
      this.sent.push(scriptedCommand(this.rng, this.sent.at(-1) ?? NEUTRAL_COMMAND, this.sent.length));
      const commands = this.sent.slice(-REPEATED_COMMANDS);
      this.up.send(now, encodeInput({ seq: this.sent.length, commands }));
    }
    for (const bytes of this.up.arrived(now)) core.input(this.id, bytes);
  }
}

/** Connects clients to a room core. Everything the room sends goes through the client's downlink. */
export class FakeNetwork implements Outbox {
  readonly clients = new Map<string, FakeClient>();
  now = 0;

  json(clientId: string, type: string, payload: unknown): void {
    this.clients.get(clientId)?.receive(this.now, type, payload);
  }

  bytes = this.json;

  add(client: FakeClient): FakeClient {
    this.clients.set(client.id, client);
    return client;
  }
}
