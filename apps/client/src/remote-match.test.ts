import { buildSnapshot, decodeInput, decodeSnapshot, encodeSnapshot, type MatchStartMessage, type Snapshot } from '@spf/protocol';
import { BotDriver, captureLooks, captureView, NEUTRAL_COMMAND, randomLineup, Rng, Simulation, type SimEvent, type ViewState } from '@spf/sim';
import { describe, expect, it } from 'vitest';
import { blendViews } from './blend';
import { INTERPOLATION_TICKS, RemoteMatch } from './remote-match';

const CONTROLLED = 2;

interface Recording {
  readonly snapshots: Snapshot[];
  /** The true view at every tick, indexed by tick - 1. */
  readonly views: ViewState[];
  readonly start: MatchStartMessage;
}

/** A server's side of a short match: a snapshot every second tick, as it would send them. */
function record(seconds: number, seed = 4): Recording {
  const rng = new Rng(seed);
  const sim = new Simulation({ seed, matchSeconds: seconds, lineups: [randomLineup(rng), randomLineup(rng)] });
  const bots = new BotDriver(seed);
  const snapshots: Snapshot[] = [];
  const views: ViewState[] = [];
  let events: SimEvent[] = [];

  const over = (): boolean => sim.phase === 'ended';
  while (!over()) {
    events.push(...sim.step(bots.commands(sim)));
    views.push(captureView(sim));
    if (sim.tick % 2 === 0 || over()) {
      snapshots.push(decodeSnapshot(encodeSnapshot(buildSnapshot(sim, events, { team: 0, index: CONTROLLED }))));
      events = [];
    }
  }
  return { snapshots, views, start: { controlled: CONTROLLED, matchSeconds: seconds, looks: captureLooks(sim), nicknames: [] } };
}

const recording = record(10);

/** Plays the recording to a client over a connection that delays every snapshot by `delay` ticks. */
function play(rec: Recording, delay: number, until: number, spectate = false) {
  const sent: Uint8Array[] = [];
  const match = new RemoteMatch(spectate ? { ...rec.start, controlled: null } : rec.start, (packet) => sent.push(packet));
  const events: SimEvent[] = [];
  const views: ViewState[] = [];
  let next = 0;

  for (let tick = 1; tick <= until; tick++) {
    while (rec.snapshots[next] && rec.snapshots[next]!.tick + delay <= tick) match.ingest(rec.snapshots[next++]!);
    events.push(...match.step({ ...NEUTRAL_COMMAND, moveX: tick / 1000 }));
    if (next > 0) views.push(match.view());
  }
  return { match, sent, events, views };
}

describe('RemoteMatch', () => {
  it('draws the match a few ticks behind the newest snapshot, smoothly', () => {
    const { match, views } = play(recording, 2, 400);
    expect(match.controlled).toBe(CONTROLLED);
    expect(match.team).toBe(0);

    // The newest snapshot is tick 398. The picture should show the world as it was INTERPOLATION_TICKS earlier.
    const distance = (a: ViewState, b: ViewState): number => a.players.reduce((sum, p, i) => sum + Math.hypot(p.x - b.players[i]!.x, p.z - b.players[i]!.z), 0);
    const shown = views.at(-1)!;
    expect(distance(shown, recording.views[398 - INTERPOLATION_TICKS - 1]!)).toBeLessThan(1);
    expect(distance(shown, recording.views[398 - 1]!)).toBeGreaterThan(2);

    const steps = views.slice(-60).map((view, i, all) => (i === 0 ? 0 : Math.hypot(view.players[CONTROLLED]!.x - all[i - 1]!.players[CONTROLLED]!.x, view.players[CONTROLLED]!.z - all[i - 1]!.players[CONTROLLED]!.z)));
    expect(Math.max(...steps)).toBeLessThan(0.5);
  });

  it('sends one input packet per tick with the last three commands and a rising sequence number', () => {
    const { sent } = play(recording, 2, 10);
    expect(sent).toHaveLength(10);
    const last = decodeInput(sent[9]!);
    expect(last.seq).toBe(10);
    expect(last.commands).toHaveLength(3);
    expect(last.commands[2]!.moveX).toBeCloseTo(10 / 1000, 1);
    expect(decodeInput(sent[0]!).commands).toHaveLength(1);
  });

  it('returns each event once, in the tick of the picture that shows it', () => {
    const { events } = play(recording, 2, recording.snapshots.at(-1)!.tick + 30);
    const sentEvents = recording.snapshots.flatMap((snapshot) => snapshot.events);
    expect(events).toHaveLength(sentEvents.length);
    expect(events.map((event) => event.type)).toEqual(sentEvents.map((event) => event.type));
  });

  it('reports the result only once the picture has played out to the final whistle', () => {
    const final = recording.snapshots.at(-1)!;
    const early = play(recording, 2, final.tick - 20);
    expect(early.match.result()).toBeNull();

    const late = play(recording, 2, final.tick + 60);
    expect(late.match.result()).toEqual({ score: final.status.score, winner: final.status.winner, goldenGoal: final.status.goldenGoal });
    expect(late.match.hud()).toMatchObject({ phase: 'ended', team: 0, spectating: false });
  });

  it('ignores a snapshot that arrives after a newer one, or twice', () => {
    const at = recording.snapshots.findIndex((snapshot) => snapshot.events.length > 0 && snapshot.tick > 20);
    const [before, late, after] = recording.snapshots.slice(at - 1, at + 2) as [Snapshot, Snapshot, Snapshot];
    const match = new RemoteMatch(recording.start, () => undefined);
    const events: SimEvent[] = [];
    for (const snapshot of [before, after, late, after]) match.ingest(snapshot);
    for (let i = 0; i < 60; i++) events.push(...match.step(NEUTRAL_COMMAND));

    expect(events).toHaveLength(before.events.length + after.events.length);
  });

  it('jumps back into step after a long stall instead of racing to catch up', () => {
    const match = new RemoteMatch(recording.start, () => undefined);
    for (const snapshot of recording.snapshots.slice(0, 30)) match.ingest(snapshot);
    for (let i = 0; i < 20; i++) match.step(NEUTRAL_COMMAND);
    for (const snapshot of recording.snapshots.slice(30, 120)) match.ingest(snapshot);
    match.step(NEUTRAL_COMMAND);
    const newest = recording.snapshots[119]!;
    const shown = match.view().balls[0]!;
    const truth = recording.views[newest.tick - INTERPOLATION_TICKS - 1]!.balls[0]!;
    expect(Math.hypot(shown.x - truth.x, shown.z - truth.z)).toBeLessThan(1);
  });

  it('watches without sending input when it has no character', () => {
    const { sent, match } = play(recording, 2, 100, true);
    expect(sent).toHaveLength(0);
    expect(match.controlled).toBeNull();
    expect(match.hud()).toMatchObject({ spectating: true });
  });
});

describe('blendViews', () => {
  const view = recording.views[300]!;
  const moved = (dx: number): ViewState => ({ ...view, players: view.players.map((p) => ({ ...p, x: p.x + dx })), balls: view.balls.map((b) => ({ ...b, x: b.x + dx })) });

  it('moves everything the given fraction of the way', () => {
    const blended = blendViews(view, moved(2), 0.25);
    expect(blended.players[3]!.x).toBeCloseTo(view.players[3]!.x + 0.5);
    expect(blended.balls[0]!.x).toBeCloseTo(view.balls[0]!.x + 0.5);
  });

  it('matches reordered balls by id and keeps spawned or removed balls only on their side of the midpoint', () => {
    const ball = view.balls[0]!;
    const before = { ...view, balls: [{ ...ball, id: 1, x: 0 }, { ...ball, id: 2, x: 7 }] };
    const after = { ...view, balls: [{ ...ball, id: 3, x: 8 }, { ...ball, id: 1, x: 2 }] };
    const positions = (t: number) => blendViews(before, after, t).balls.map(({ id, x }) => [id, x]);
    expect(positions(0.25)).toEqual([[1, 0.5], [2, 7]]);
    expect(positions(0.75)).toEqual([[3, 8], [1, 1.5]]);
  });

  it('does not slide across the pitch after a reset or when a player turns invisible', () => {
    const jumped = blendViews(view, moved(20), 0.4);
    expect(jumped.players[3]!.x).toBeCloseTo(view.players[3]!.x);
    expect(jumped.balls[0]!.x).toBeCloseTo(view.balls[0]!.x);

    const vanishing: ViewState = { ...view, players: view.players.map((p, i) => (i === 3 ? { ...p, invisible: true, x: 0, z: 0 } : p)) };
    expect(blendViews(view, vanishing, 0.4).players[3]).toEqual(view.players[3]);
    expect(blendViews(view, vanishing, 0.6).players[3]!.invisible).toBe(true);
  });
});

it('resumes with fresh input and a continuous packet sequence after a drop', () => {
  const sent: Uint8Array[] = [];
  const match = new RemoteMatch(recording.start, (packet) => sent.push(packet));
  match.step(NEUTRAL_COMMAND);
  match.setConnected(false);
  match.step({ ...NEUTRAL_COMMAND, moveX: 1 });
  expect(sent).toHaveLength(1);
  match.setConnected(true);
  match.step(NEUTRAL_COMMAND);
  const resumed = decodeInput(sent[1]!);
  expect(resumed.seq).toBe(2);
  expect(resumed.commands).toEqual(decodeInput(sent[0]!).commands);
});
