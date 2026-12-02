import { buildSnapshot, encodeSnapshot, type InputMessage } from '@spf/protocol';
import {
  BotDriver,
  captureLooks,
  lineupsFromPicks,
  playerIndex,
  Simulation,
  type PlayerCommand,
  type PlayerLook,
  type SimEvent,
  type TeamId,
} from '@spf/sim';
import { InputQueue } from './input-queue';
import type { Seat } from './lobby';

export interface MatchSetup {
  readonly seed: number;
  readonly matchSeconds: number;
  readonly seats: readonly Seat[];
}

interface Human {
  readonly index: number;
  readonly team: TeamId;
  readonly queue: InputQueue;
  readonly nickname: string;
}

/**
 * The authoritative match. It runs the same simulation and bots as offline play and feeds each human seat from its
 * input queue. When a human leaves, the bots take that character over from the next tick.
 */
export class MatchSession {
  readonly simulation: Simulation;
  /** The commands the last tick simulated, for every player. Tests replay them to check the result. */
  lastCommands: readonly PlayerCommand[] = [];
  private readonly bots: BotDriver;
  private readonly humans = new Map<string, Human>();
  private events: SimEvent[] = [];

  constructor(setup: MatchSetup) {
    this.simulation = new Simulation({ seed: setup.seed, matchSeconds: setup.matchSeconds, lineups: lineupsFromPicks(setup.seed, setup.seats) });
    this.bots = new BotDriver(setup.seed);
    for (const seat of setup.seats) {
      const index = playerIndex(this.simulation, seat.team, seat.slot);
      this.humans.set(seat.clientId, { index, team: seat.team, queue: new InputQueue(), nickname: seat.nickname });
    }
  }

  get ended(): boolean {
    return this.simulation.phase === 'ended';
  }

  /** How many humans are still playing. */
  get playing(): number {
    return this.humans.size;
  }

  /** The index of the character a client controls, or null for a spectator. */
  controlled(clientId: string): number | null {
    return this.humans.get(clientId)?.index ?? null;
  }

  looks(): PlayerLook[] {
    return captureLooks(this.simulation);
  }

  /** The nickname of the human playing each character, by player index. Null where a bot plays. */
  nicknames(): (string | null)[] {
    const names = this.simulation.players.map((): string | null => null);
    for (const human of this.humans.values()) names[human.index] = human.nickname;
    return names;
  }

  receive(clientId: string, input: InputMessage): void {
    this.humans.get(clientId)?.queue.push(input);
  }

  /** The seat goes back to the bots. */
  drop(clientId: string): void {
    this.humans.delete(clientId);
  }

  tick(): void {
    const commands = new Map<number, PlayerCommand>();
    for (const human of this.humans.values()) commands.set(human.index, human.queue.next());

    this.lastCommands = this.bots.commands(this.simulation, commands);
    this.events.push(...this.simulation.step(this.lastCommands));
  }

  /** One snapshot for each recipient, all holding the events since the last call. Spectators watch as the first team. */
  snapshots(recipients: Iterable<string>): Map<string, Uint8Array> {
    const out = new Map<string, Uint8Array>();
    const events = this.events;
    this.events = [];

    for (const clientId of recipients) {
      const human = this.humans.get(clientId);
      out.set(clientId, encodeSnapshot(buildSnapshot(this.simulation, events, human ?? { team: 0, index: 0 })));
    }
    return out;
  }
}
