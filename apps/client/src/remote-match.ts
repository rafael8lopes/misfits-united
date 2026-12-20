import { encodeInput, REPEATED_COMMANDS, type MatchStartMessage, type Snapshot } from '@spf/protocol';
import { clamp, type PlayerCommand, type PlayerLook, type SimEvent, type TeamId, type ViewState } from '@spf/sim';
import { blendViews } from './blend';
import { buildHud } from './hud';
import type { MatchResult, MatchSource } from './match-source';
import type { HudState } from './store';

/**
 * How far behind the newest snapshot the picture is drawn. Snapshots come every other tick, so this is about three
 * of them, which keeps the picture smooth when one arrives late. It is also the delay a player sees on top of the
 * network's (A23).
 */
export const INTERPOLATION_TICKS = 6;
/** Beyond this the picture has fallen too far out of step to catch up smoothly, so it jumps. */
const RESYNC_TICKS = 12;
/** How much of the gap to the target the picture closes each tick. */
const CATCH_UP = 0.05;
const SNAPSHOTS_KEPT = 90;

/** A match played on a server. It shows what the server sends and sends back what the player presses. */
export class RemoteMatch implements MatchSource {
  readonly looks: readonly PlayerLook[];
  readonly nicknames: readonly (string | null)[];
  readonly controlled: number | null;
  readonly team: TeamId;
  readonly pausable = false;
  private readonly snapshots: Snapshot[] = [];
  private readonly sent: PlayerCommand[] = [];
  private renderTick: number | null = null;
  private shownTick = -1;
  private seq = 0;
  private connected = true;

  constructor(
    start: MatchStartMessage,
    private readonly send: (packet: Uint8Array) => void,
  ) {
    this.looks = start.looks;
    this.nicknames = start.nicknames;
    this.controlled = start.controlled;
    this.team = start.controlled === null ? 0 : (start.looks[start.controlled]?.team ?? 0);
  }

  /** A snapshot arrived from the server. */
  ingest(snapshot: Snapshot): void {
    const newest = this.snapshots.at(-1);
    if (newest && snapshot.tick <= newest.tick) return;
    this.snapshots.push(snapshot);
    if (this.snapshots.length > SNAPSHOTS_KEPT) this.snapshots.shift();
    // The first snapshot is enough to draw a picture, before the first tick runs.
    this.renderTick ??= snapshot.tick;
  }

  step(input: PlayerCommand): readonly SimEvent[] {
    this.sendInput(input);

    const newest = this.snapshots.at(-1);
    if (!newest) return [];
    this.advance(newest);

    const shown = this.shown();
    if (!shown || shown.tick <= this.shownTick) return [];
    // Events belong to the picture they happened in, so the sound and the camera shake line up with it.
    const events = this.snapshots.filter((snapshot) => snapshot.tick > this.shownTick && snapshot.tick <= shown.tick).flatMap((snapshot) => snapshot.events);
    this.shownTick = shown.tick;
    return events;
  }

  view(): ViewState {
    const { snapshots } = this;
    const at = this.shownIndex();
    const before = snapshots[at];
    if (!before || this.renderTick === null) throw new Error('No snapshot has arrived yet');
    const after = snapshots[at + 1];
    if (!after) return before.view;
    const amount = (this.renderTick - before.tick) / (after.tick - before.tick);
    return blendViews(before.view, after.view, clamp(amount, 0, 1));
  }

  hud(): HudState {
    const shown = this.shown();
    if (!shown) throw new Error('No snapshot has arrived yet');
    const me = this.controlled === null ? undefined : this.looks[this.controlled];
    const star = this.controlled !== null && !!shown.view.players[this.controlled]?.star;
    return buildHud(shown.status, shown.self, me, star);
  }

  result(): MatchResult | null {
    const shown = this.shown();
    if (!shown || shown.status.phase !== 'ended') return null;
    return { score: shown.status.score, winner: shown.status.winner, goldenGoal: shown.status.goldenGoal };
  }

  /** Redundant commands must never cross a connection gap. */
  setConnected(connected: boolean): void {
    this.connected = connected;
    if (!connected) this.sent.length = 0;
  }

  private sendInput(input: PlayerCommand): void {
    if (!this.connected || this.controlled === null) return;
    this.sent.push(input);
    if (this.sent.length > REPEATED_COMMANDS) this.sent.shift();
    this.send(encodeInput({ seq: ++this.seq, commands: this.sent }));
  }

  /** Moves the drawn moment forward one tick, steering gently toward `INTERPOLATION_TICKS` behind the newest snapshot. */
  private advance(newest: Snapshot): void {
    // After the final whistle nothing more is coming, so the picture plays out to the last snapshot.
    if (this.renderTick === null) return;
    const target = newest.status.phase === 'ended' ? newest.tick : newest.tick - INTERPOLATION_TICKS;
    const first = this.snapshots[0]?.tick ?? target;

    const next = this.renderTick + 1;
    const gap = target - next;
    const adjusted = Math.abs(gap) > RESYNC_TICKS ? target : next + gap * CATCH_UP;
    this.renderTick = clamp(adjusted, first, newest.tick);
  }

  /** The latest snapshot the picture has reached. */
  private shown(): Snapshot | undefined {
    return this.snapshots[this.shownIndex()];
  }

  /** After a stall the previous picture may have fallen out of the buffer. Start at the oldest remaining one. */
  private shownIndex(): number {
    if (this.renderTick === null) return -1;
    let at = this.snapshots.length - 1;
    while (at > 0 && this.snapshots[at]!.tick > this.renderTick) at--;
    return at;
  }
}
