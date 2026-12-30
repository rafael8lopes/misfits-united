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
  readonly nickname: string;
  queue: InputQueue;
  lastAppliedSeq: number | null;
  /** Connection lost: the bots play the seat until the human is back or gives it up. */
  away: boolean;
}

/**
 * The authoritative match. It runs the same simulation and bots as offline play and feeds each human seat from its
 * input queue. When a human leaves, or drops and has not come back, the bots take that character over from the next tick.
 */
export class MatchSession {
  readonly simulation: Simulation;
  readonly looks: readonly PlayerLook[];
  /** The commands the last tick simulated, for every player. Tests replay them to check the result. */
  lastCommands: readonly PlayerCommand[] = [];
  private readonly bots: BotDriver;
  private readonly humans = new Map<string, Human>();
  private events: SimEvent[] = [];

  constructor(setup: MatchSetup) {
    this.simulation = new Simulation({ seed: setup.seed, matchSeconds: setup.matchSeconds, lineups: lineupsFromPicks(setup.seed, setup.seats) });
    this.looks = captureLooks(this.simulation);
    this.bots = new BotDriver(setup.seed);
    for (const seat of setup.seats) {
      const index = playerIndex(this.simulation, seat.team, seat.slot);
      this.humans.set(seat.clientId, { index, team: seat.team, queue: new InputQueue(), lastAppliedSeq: null, nickname: seat.nickname, away: false });
    }
  }

  get ended(): boolean {
    return this.simulation.phase === 'ended';
  }

  /** How many humans still hold a seat, including any who are away and may come back. */
  get playing(): number {
    return this.humans.size;
  }

  /** The index of the character a client controls, or null for a spectator. */
  controlled(clientId: string): number | null {
    return this.humans.get(clientId)?.index ?? null;
  }

  /** The nickname of the human playing each character, by player index. Null where a bot plays. */
  nicknames(): (string | null)[] {
    const names = this.simulation.players.map((): string | null => null);
    for (const human of this.humans.values()) names[human.index] = human.nickname;
    return names;
  }

  receive(clientId: string, input: InputMessage): void {
    const human = this.humans.get(clientId);
    if (human && !human.away) human.queue.push(input);
  }

  /** The seat goes back to the bots. */
  drop(clientId: string): void {
    const human = this.humans.get(clientId);
    if (human) this.simulation.releaseControl(human.index);
    this.humans.delete(clientId);
  }

  /** The connection is lost. The bots play the seat from the next tick and the commands waiting are thrown away. */
  setAway(clientId: string): void {
    const human = this.humans.get(clientId);
    if (!human) return;
    this.simulation.releaseControl(human.index);
    human.lastAppliedSeq = null;
    human.away = true;
    human.queue = new InputQueue();
  }

  /** The human is back. Their commands drive the character again once the jitter buffer has refilled. */
  setBack(clientId: string): void {
    const human = this.humans.get(clientId);
    if (!human?.away) return;
    this.simulation.releaseControl(human.index);
    human.away = false;
  }

  tick(): void {
    const commands = new Map<number, PlayerCommand>();
    for (const human of this.humans.values()) if (!human.away) commands.set(human.index, human.queue.next());

    this.lastCommands = this.bots.commands(this.simulation, commands);
    const playing = this.simulation.phase === 'playing';
    this.events.push(...this.simulation.step(this.lastCommands));
    for (const human of this.humans.values()) {
      if (!playing) human.lastAppliedSeq = null;
      else if (!human.away && human.queue.selectedSeq !== null) human.lastAppliedSeq = human.queue.selectedSeq;
    }
  }

  /** Reconnecting clients get the current state without consuming the next batch of events. */
  snapshotFor(clientId: string, events: readonly SimEvent[] = []): Uint8Array {
    const human = this.humans.get(clientId);
    const viewer = human && !human.away
      ? { index: human.index, team: human.team, lastAppliedSeq: human.lastAppliedSeq, gaps: human.queue.gaps }
      : { team: human?.team ?? 0, index: human?.index ?? 0 };
    return encodeSnapshot(buildSnapshot(this.simulation, events, viewer));
  }

  /** One snapshot for each recipient, all holding the events since the last call. Spectators watch as the first team. */
  snapshots(recipients: Iterable<string>): Map<string, Uint8Array> {
    const out = new Map<string, Uint8Array>();
    for (const id of recipients) out.set(id, this.snapshotFor(id, this.events));
    this.events = [];
    return out;
  }
}
