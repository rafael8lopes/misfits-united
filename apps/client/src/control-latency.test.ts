import { CHARACTERS } from '@spf/content';
import { decodeInput, decodeSnapshot } from '@spf/protocol';
import { NEUTRAL_COMMAND, TICK_RATE, type PlayerCommand } from '@spf/sim';
import { expect, it } from 'vitest';
import { MatchSession } from '../../server/src/match-session';
import { RemoteMatch } from './remote-match';

const frame = 1000 / TICK_RATE;
const count = Number(import.meta.env.VITE_CONTROL_SAMPLES ?? 4);
type Action = 'move' | 'aim' | 'pass' | 'shoot';

/** Two human strikers, real command/snapshot codecs and independent 60 Hz clocks. */
function replay(rtt: number, offset: number, phase: number, predict: boolean, action: Action, stick: boolean) {
  const seats = ([0, 1] as const).map((team) => ({
    team, slot: 4, clientId: String(team), nickname: String(team), character: CHARACTERS[team]!.id,
  }));
  const server = new MatchSession({ seed: 7, matchSeconds: 180, seats });
  const controlled = server.controlled('0')!;
  const start = { controlled, looks: server.looks, nicknames: server.nicknames(), matchSeconds: 180 };
  const up: { at: number; bytes: Uint8Array }[] = [];
  const down: typeof up = [];
  let now = 0;
  let nextStep = offset;
  const client = new RemoteMatch(start, (bytes) => up.push({ at: now + rtt / 2, bytes }), predict);
  const inputAt = 150 + phase;
  for (let tick = 0; tick < inputAt + 35; tick++) {
    now = tick * frame;
    while (nextStep <= now) {
      while (up.length && up[0]!.at <= nextStep) server.receive('0', decodeInput(up.shift()!.bytes));
      server.tick();
      if (server.simulation.tick % 2 === 0) {
        down.push({ at: nextStep + rtt / 2, bytes: server.snapshots(['0']).get('0')! });
      }
      nextStep += frame;
    }
    while (down.length && down[0]!.at <= now) client.ingest(decodeSnapshot(down.shift()!.bytes));
    const elapsed = tick - inputAt;
    const input: PlayerCommand = {
      ...NEUTRAL_COMMAND,
      moveX: action === 'move' && elapsed >= 0 ? (stick ? 0.83 : 1) : 0,
      pass: action === 'pass' && elapsed === 0,
      shoot: (action === 'aim' || action === 'shoot') && elapsed >= -10 && (action === 'aim' || elapsed < 0),
    };
    const aim: PlayerCommand = stick ? { ...input, moveX: 0.32 } : { ...input, aim: { turn: 1, advance: false } };
    client.step(action === 'aim' && elapsed === 0 ? aim : input);
    if (elapsed < 0) continue;
    const view = client.view();
    const me = view.players[controlled]!;
    if (action === 'move' ? me.x > 0.005 : action === 'aim' ? me.facingX > 0.005 : view.balls[0]!.z > 0.01) return elapsed;
  }
  throw new Error('No response to ' + action);
}

it.each([0, 40, 100, 120])('measures movement, aim and confirmed ball motion at %i ms round trip', (rtt) => {
  for (const action of ['move', 'aim', 'pass', 'shoot'] as const) {
    for (const predict of [false, true]) {
      const local = action === 'move' || action === 'aim';
      // Pass and shoot are identical buttons on both devices. Vary clock offsets and both snapshot phases.
      for (const stick of local ? [false, true] : [false]) {
        const samples = Array.from({ length: count }, (_, i) =>
          replay(rtt, (i >> 1) * frame / Math.ceil(count / 2), i % 2, predict, action, stick),
        ).sort((a, b) => a - b);
        if (count >= 100) {
          const ms = (p: number) => Math.round(samples[Math.ceil(count * p) - 1]! * frame);
          console.log(JSON.stringify({ rtt, action, predict, stick, count, median: ms(0.5), p95: ms(0.95), max: ms(1) }));
        }
        if (local && predict) expect(samples.at(-1)).toBe(0);
        else {
          expect(samples[0]).toBeGreaterThanOrEqual(Math.floor(rtt / frame) + 7);
          expect(samples.at(-1)).toBeLessThanOrEqual(Math.ceil(rtt / frame) + 11);
        }
      }
    }
  }
}, 30_000);
