import { buildSnapshot, decodeSnapshot, encodeSnapshot, quantiseCommand, type Snapshot } from '@spf/protocol';
import {
  BALL, captureLooks, DEFAULT_ARENA, NEUTRAL_COMMAND, PLAYER, Simulation, type PlayerCommand,
} from '@spf/sim';
import { describe, expect, it } from 'vitest';
import { RemoteMatch } from './remote-match';

const run = { ...NEUTRAL_COMMAND, moveX: 1, sprint: true };
const turn: PlayerCommand = { ...NEUTRAL_COMMAND, shoot: true, aim: { turn: 1, advance: false } };
const charge: PlayerCommand = { ...turn, aim: { turn: 0, advance: false } };

function setup(team: 0 | 1 = 0) {
  const sim = new Simulation({ seed: 7, startPhase: 'playing' });
  const controlled = team * 5 + 4;
  const start = { controlled, looks: captureLooks(sim), nicknames: [], matchSeconds: 180 };
  const sent: Uint8Array[] = [];
  const match = new RemoteMatch(start, (packet) => sent.push(packet));
  const snapshot = (lastAppliedSeq: number | null, tick = sim.tick): Snapshot =>
    decodeSnapshot(encodeSnapshot({ ...buildSnapshot(sim, [], { team, index: controlled, lastAppliedSeq }), tick }));
  const me = () => match.view().players[controlled]!;
  return { sim, controlled, start, sent, match, snapshot, me, player: sim.players[controlled]! };
}

describe('local movement and aim', () => {
  it.each([0, 1] as const)('replays rounded inputs without drift or resending for team %i', (team) => {
    const { sim, controlled, sent, match, snapshot, me, player } = setup(team);
    Object.assign(player, { x: -6, z: 6, stamina: 4, stumble: 4, recovery: 3 });
    Object.assign(player.effects, { slippery: 11, slow: 18, speedBurst: 27 });
    const recorded = [snapshot(null)];
    match.ingest(recorded[0]!);
    let largest = 0;
    let aboveOneCentimetre = 0;
    for (let i = 0; i < 240; i++) {
      if (i >= 8 && i % 2 === 0) match.ingest(recorded[i - 8]!);
      const input = { ...run, moveX: i % 90 < 45 ? 0.864 : -0.864, moveZ: 0.06 };
      match.step(input);
      const commands = sim.players.map((_, at) => at === controlled ? quantiseCommand(input) : NEUTRAL_COMMAND);
      sim.step(commands);
      recorded.push(snapshot(i + 1));
      const error = Math.hypot(me().x - player.x, me().z - player.z);
      largest = Math.max(largest, error);
      if (error > 0.01) aboveOneCentimetre++;
      expect(me().facingX).toBeCloseTo(player.facingX, 4);
    }
    if (import.meta.env.VITE_CONTROL_SAMPLES) console.log({ team, largest, aboveOneCentimetre });
    expect(largest).toBeLessThan(0.015);
    expect(sent).toHaveLength(240);
  });

  it('uses the newer server tick even if no input was consumed and ignores older state', () => {
    const { match, snapshot, me, player } = setup();
    const before = snapshot(null);
    match.ingest(before);
    match.step(run);
    expect(me().x).toBeGreaterThan(0);
    player.down = player.downTicks = 10;
    player.carriedBallId = null;
    player.x = 8;
    match.ingest(snapshot(null, 2));
    match.ingest(before);
    match.step(run);
    expect(me()).toMatchObject({ x: 8, down: true, carrying: false });
    expect(match.view().localBall).toBeUndefined();
  });

  it('never applies a local step to a spectator, the rest of the team or a countdown', () => {
    const { match, snapshot, start, player, me } = setup();
    const first = snapshot(null);
    const spectator = new RemoteMatch({ ...start, controlled: null }, () => { throw new Error('spectator sent input'); });
    spectator.ingest(first);
    spectator.step(run);
    expect(spectator.view()).toEqual(first.view);
    match.ingest({ ...first, status: { ...first.status, phase: 'countdown' }, motion: null });
    match.step(run);
    expect(me().x).toBe(player.x);
    match.ingest(snapshot(1, 2));
    match.step(run);
    expect(me().x).toBe(player.x);
    expect(match.view().players[1]).toEqual(first.view.players[1]);
  });

  it('keeps other players and kick events on the buffered timeline during local movement', () => {
    const { match, snapshot, sim, me } = setup();
    match.ingest(snapshot(null));
    match.step(NEUTRAL_COMMAND);
    sim.players[1]!.x = 8;
    const kick = { type: 'kick', playerId: 1, kind: 'pass', speed: 10 } as const;
    match.ingest({ ...snapshot(1, 4), events: [kick] });
    expect(match.step(run)).toEqual([]);
    expect(me().x).toBeGreaterThan(0);
    expect(match.view().players[1]!.x).toBe(0);
    const events = [];
    for (let tick = 6; tick <= 20; tick += 2) {
      match.ingest(snapshot(1, tick));
      events.push(...match.step(NEUTRAL_COMMAND));
    }
    expect(match.view().players[1]!.x).toBe(8);
    expect(events).toEqual([kick]);
  });

  it('suspends on history overflow and waits for fresh state across a drop', () => {
    const { match, snapshot, me } = setup();
    match.ingest(snapshot(null));
    for (let i = 0; i < 40; i++) match.step(run);
    expect(me().x).toBe(0);
    match.ingest(snapshot(40, 42));
    match.step(turn);
    expect(me().charging).toBe(true);
    match.setConnected(false);
    match.step(run);
    match.setConnected(true);
    match.step(run);
    expect(me()).toMatchObject({ x: 0, charging: false });
    match.ingest(snapshot(null, 44));
    match.step(run);
    expect(me().x).toBeGreaterThan(0);
    expect(me().charging).toBe(false);
  });

  it('matches the second ball by ID through a sprint, board clamp, reversal and expiry', () => {
    const { match, player, snapshot, me } = setup();
    player.x = DEFAULT_ARENA.halfWidth - PLAYER.radius;
    const first = snapshot(null);
    const regular = { ...first.view.balls[0]!, id: 77, x: -7 };
    match.ingest({ ...first, view: { ...first.view, balls: [regular, ...first.view.balls] } });
    match.step(run);
    expect(match.view().balls[0]).toEqual(regular);
    expect(match.view().balls[1]!.x).toBeCloseTo(DEFAULT_ARENA.halfWidth - BALL.radius);
    match.step({ ...run, moveX: -1 });
    expect(match.view().balls[1]!.x).toBeCloseTo(me().x - PLAYER.carryDistance);
    match.step({ ...NEUTRAL_COMMAND, pass: true });
    expect(match.view().localBall?.attached).toBe(false);
    player.carriedBallId = null;
    const expired = snapshot(3, 2);
    match.ingest({ ...expired, view: { ...expired.view, balls: [regular] } });
    match.step(NEUTRAL_COMMAND);
    expect(match.view().localBall).toBeUndefined();
    expect(me().carrying).toBe(false);
  });

  it.each([1, 3])('holds the reached %i degree angle through release and hands off once to the real kick', (ticks) => {
    const { sim, controlled, match, snapshot, me } = setup();
    match.ingest(snapshot(null));
    const step = (command: PlayerCommand) => {
      match.step(command);
      return sim.step(sim.players.map((_, i) => i === controlled ? command : NEUTRAL_COMMAND));
    };
    step(turn);
    for (let i = 1; i < ticks; i++) step(charge);
    const kick = step(run);
    const angle = ticks * Math.PI / 180;
    expect(me().facingX).toBeCloseTo(Math.sin(angle), 6);
    expect(Math.atan2(sim.balls[0]!.vx, sim.balls[0]!.vz)).toBeCloseTo(angle, 6);
    const held = match.view().balls[0];
    step(run);
    expect(me().facingX).toBe(1);
    expect(match.view().balls[0]).toEqual(held);
    expect(match.view().localBall?.attached).toBe(false);
    match.ingest({ ...snapshot(sim.tick), events: kick });
    const events = [];
    for (let i = 0; i < 14; i++) {
      events.push(...match.step(run));
      expect(me().carrying).toBe(false);
      expect(match.view().balls).toHaveLength(1);
      expect(match.view().localBall?.attached).not.toBe(true);
      sim.step([]);
      match.ingest(snapshot(sim.tick));
    }
    expect(match.view().localBall).toBeUndefined();
    expect(events.filter((event) => event.type === 'kick')).toHaveLength(1);
  });

  it('resumes on a rejected pass and cancels a release when a steal wins first', () => {
    const { match, snapshot, player, me } = setup();
    match.ingest(snapshot(null));
    match.step({ ...run, pass: true });
    expect(me().carrying).toBe(false);
    match.ingest(snapshot(1, 2));
    match.step(NEUTRAL_COMMAND);
    expect(match.view().localBall?.attached).toBe(true);
    match.step(turn);
    match.step(NEUTRAL_COMMAND);
    player.carriedBallId = null;
    match.ingest(snapshot(2, 4));
    match.step(run);
    expect(match.view().localBall).toBeUndefined();
    expect(me()).toMatchObject({ carrying: false, charging: false });
  });
});
