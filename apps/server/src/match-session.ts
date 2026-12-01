import { CHARACTERS } from '@spf/content';
import { buildSnapshot, encodeSnapshot, type InputMessage } from '@spf/protocol';
import {
  BotDriver,
  OUTFIELD_SLOTS,
  Rng,
  Simulation,
  type Lineups,
  type PlayerCommand,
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

/** Players are numbered team by team, five to a team, goalkeeper first. */
const playerIndex = (team: TeamId, slot: number): number => team * (OUTFIELD_SLOTS + 1) + slot;

/** Humans keep the characters they picked. Bots get the rest of the roster in a seed-dependent order. */
export function lineupsFrom(seats: readonly Seat[], seed: number): Lineups {
  const rng = new Rng(seed ^ 0x51ed270b);
  const lineup = (team: TeamId): string[] => {
    const chosen = seats.filter((seat) => seat.team === team);
    const spare = CHARACTERS.map((character) => character.id).filter((id) => !chosen.some((seat) => seat.character === id));
    for (let i = spare.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [spare[i], spare[j]] = [spare[j] as string, spare[i] as string];
    }
    return Array.from({ length: OUTFIELD_SLOTS }, (_, at) => chosen.find((seat) => seat.slot === at + 1)?.character ?? (spare.pop() as string));
  };
  return [lineup(0), lineup(1)];
}

interface Human {
  readonly index: number;
  readonly team: TeamId;
  readonly queue: InputQueue;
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
    this.simulation = new Simulation({ seed: setup.seed, matchSeconds: setup.matchSeconds, lineups: lineupsFrom(setup.seats, setup.seed) });
    this.bots = new BotDriver(setup.seed);
    for (const seat of setup.seats) {
      this.humans.set(seat.clientId, { index: playerIndex(seat.team, seat.slot), team: seat.team, queue: new InputQueue() });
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

  looks(): { team: TeamId; keeper: boolean; characterId: string }[] {
    return this.simulation.players.map((player) => ({ team: player.team, keeper: player.role === 'keeper', characterId: player.characterId }));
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
