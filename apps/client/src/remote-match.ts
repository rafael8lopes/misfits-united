import { findCharacter } from '@spf/content';
import { encodeInput, MAX_INPUT_COMMANDS, type MatchStartMessage, type Snapshot } from '@spf/protocol';
import { OUTFIELD_SLOTS, type PlayerCommand, type SimEvent, type TeamId, type ViewState } from '@spf/sim';
import { blendViews } from './blend';
import { buildHud } from './hud';
import type { MatchResult, MatchSource } from './match-source';
import type { PlayerLook } from './match-view';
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
/** Commands sent in every packet. A lost packet then costs nothing, because the next one repeats them. */
const REPEATED_COMMANDS = 3;

/** A match played on a server. It shows what the server sends and sends back what the player presses. */
export class RemoteMatch implements MatchSource {
  readonly looks: readonly PlayerLook[];
  readonly controlled: number | null;
  readonly team: TeamId;
  readonly pausable = false;
  private readonly snapshots: Snapshot[] = [];
  private readonly sent: PlayerCommand[] = [];
  private renderTick: number | null = null;
  private shownTick = -1;
  private seq = 0;

  constructor(
    start: MatchStartMessage,
    private readonly send: (packet: Uint8Array) => void,
  ) {
    this.looks = start.looks;
    this.controlled = start.controlled;
    this.team = (start.controlled === null ? 0 : (start.looks[start.controlled]?.team ?? 0)) as TeamId;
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
    const first = snapshots[0];
    if (!first || this.renderTick === null) throw new Error('No snapshot has arrived yet');

    const at = Math.max(this.indexAt(this.renderTick), 0);
    const before = snapshots[at] ?? first;
    const after = snapshots[at + 1] ?? before;
    const span = after.tick - before.tick;
    return span > 0 ? blendViews(before.view, after.view, Math.min(1, Math.max(0, (this.renderTick - before.tick) / span))) : before.view;
  }

  hud(): HudState {
    const shown = this.shown() ?? this.snapshots[0];
    const me = this.controlled === null ? undefined : this.looks[this.controlled];
    if (!shown) throw new Error('No snapshot has arrived yet');

    const character = me ? findCharacter(me.characterId) : undefined;
    return buildHud(shown.status, shown.self, {
      team: this.team,
      slot: this.controlled === null ? 0 : this.controlled % (OUTFIELD_SLOTS + 1),
      characterId: me?.characterId ?? '',
      signatureId: character?.signature ?? null,
      star: this.controlled === null ? false : (shown.view.players[this.controlled]?.star ?? false),
      spectating: this.controlled === null,
    });
  }

  result(): MatchResult | null {
    const shown = this.shown();
    if (!shown || shown.status.phase !== 'ended') return null;
    return { score: shown.status.score, winner: shown.status.winner, goldenGoal: shown.status.goldenGoal };
  }

  private sendInput(input: PlayerCommand): void {
    if (this.controlled === null) return;
    this.sent.push(input);
    if (this.sent.length > MAX_INPUT_COMMANDS) this.sent.shift();
    this.send(encodeInput({ seq: ++this.seq, commands: this.sent.slice(-REPEATED_COMMANDS) }));
  }

  /** Moves the drawn moment forward one tick, steering gently toward `INTERPOLATION_TICKS` behind the newest snapshot. */
  private advance(newest: Snapshot): void {
    // After the final whistle nothing more is coming, so the picture plays out to the last snapshot.
    const target = newest.status.phase === 'ended' ? newest.tick : newest.tick - INTERPOLATION_TICKS;
    const first = this.snapshots[0]?.tick ?? target;

    if (this.renderTick === null) return;

    const next = this.renderTick + 1;
    const gap = target - next;
    this.renderTick = Math.abs(gap) > RESYNC_TICKS ? target : next + gap * CATCH_UP;
    this.renderTick = Math.min(Math.max(this.renderTick, first), newest.tick);
  }

  /** The latest snapshot the picture has reached. */
  private shown(): Snapshot | undefined {
    if (this.renderTick === null) return undefined;
    return this.snapshots[Math.max(this.indexAt(this.renderTick), 0)];
  }

  /** Index of the last snapshot at or before `tick`, or -1. */
  private indexAt(tick: number): number {
    let found = -1;
    this.snapshots.forEach((snapshot, index) => {
      if (snapshot.tick <= tick) found = index;
    });
    return found;
  }
}
