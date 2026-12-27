import { NEUTRAL_COMMAND, type PlayerCommand } from '@spf/sim';
import type { InputMessage } from '@spf/protocol';

/** Commands a queue holds before the oldest are dropped, which keeps a client that runs fast from building up delay. */
const MAX_QUEUED = 8;

/**
 * One human's commands, waiting for their tick. Packets arrive late, twice, out of order or not at all, so the queue
 * orders commands by sequence number and hands out exactly one per tick.
 *
 * It starts once it holds `jitterTicks` commands more than the one it hands out, so a packet up to that many ticks late
 * still finds a command waiting. That is the price: the same number of ticks of added delay.
 * When it runs dry it repeats the last command: buttons are held states and the simulation finds the edges itself,
 * so a repeat cannot fire a second pass or shot.
 */
export class InputQueue {
  private readonly pending = new Map<number, PlayerCommand>();
  private nextSeq: number | null = null;
  private last: PlayerCommand = NEUTRAL_COMMAND;
  private buffering = true;

  constructor(private readonly jitterTicks = 2) {}

  push(message: InputMessage): void {
    const first = message.seq - message.commands.length + 1;
    this.nextSeq ??= first;

    message.commands.forEach((command, offset) => {
      const seq = first + offset;
      if (seq >= (this.nextSeq ?? seq) && !this.pending.has(seq)) this.pending.set(seq, command);
    });
  }

  /** The command to simulate this tick. */
  next(): PlayerCommand {
    if (this.buffering && this.pending.size > this.jitterTicks) this.buffering = false;
    if (this.buffering) return this.last;

    while (this.pending.size > MAX_QUEUED) this.take();
    if (this.pending.size === 0) {
      this.buffering = true;
      // Preserve the stride and the press edge, but don't turn a tap into a hold during a stall.
      if (typeof this.last.aim === 'object' && this.last.aim.turn) this.last = { ...this.last, aim: 'repeat' };
      return this.last;
    }

    this.last = this.take();
    return this.last;
  }

  /** Removes the oldest queued command. A lost command leaves a gap, and the queue simply moves on past it. */
  private take(): PlayerCommand {
    let oldest = Infinity;
    for (const seq of this.pending.keys()) oldest = Math.min(oldest, seq);

    const command = this.pending.get(oldest) ?? NEUTRAL_COMMAND;
    this.pending.delete(oldest);
    this.nextSeq = oldest + 1;
    return command;
  }
}
