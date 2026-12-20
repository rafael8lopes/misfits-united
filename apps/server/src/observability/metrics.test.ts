import { CHARACTERS } from '@spf/content';
import { joinOptions, MESSAGE } from '@spf/protocol';
import { afterEach, expect, it, vi } from 'vitest';
import { RoomCore } from '../room-core';
import { createMetrics } from './metrics';
import { Monitoring } from './monitoring';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function fixture() {
  const metrics = createMetrics();
  const outbox = { json: vi.fn(), bytes: vi.fn() };
  const room = new RoomCore({ code: 'TEST', outbox, monitoring: new Monitoring(metrics), matchSeconds: 1, newSeed: () => 7 });
  const start = () => room.message('a', MESSAGE.start, {});
  room.join('a', joinOptions('Test'));
  room.message('a', MESSAGE.seat, { team: 0, slot: 1, character: CHARACTERS[0]!.id });
  return { room, metrics, outbox, start };
}

it('separates late callbacks, simulation, snapshot construction and sending, in seconds', async () => {
  vi.useFakeTimers();
  const { room, metrics, outbox, start } = fixture();
  room.step();
  start();
  const session = room.match!;
  const tick = session.tick.bind(session);
  vi.spyOn(session, 'tick').mockImplementation(() => {
    tick();
    vi.advanceTimersByTime(1);
  });
  vi.spyOn(session, 'snapshots').mockImplementation(() => {
    vi.advanceTimersByTime(4);
    return new Map([['a', new Uint8Array(10)]]);
  });
  outbox.bytes.mockImplementation(() => vi.advanceTimersByTime(2));
  room.step();
  vi.advanceTimersByTime(49);
  room.step();
  const text = await metrics.registry.metrics();
  expect(text).toContain('spf_tick_interval_seconds_count 1\n');
  expect(text).toContain('spf_tick_interval_seconds_sum 0.05\n');
  expect(text).toContain('spf_step_seconds_count 2\n');
  expect(text).toContain('spf_step_seconds_sum 0.008\n');
  expect(text).toContain('spf_simulation_seconds_sum 0.002\n');
  expect(text).toContain('spf_snapshot_build_seconds_sum 0.004\n');
  expect(text).toContain('spf_step_seconds_bucket{le="0.01667"} 2');
  const idle = await createMetrics().registry.metrics();
  expect(idle).toContain('spf_server_info 1');
  expect(idle).toContain('spf_step_seconds_count 0');
});

it('does not count the idle gap on rematch or abandon a game twice on disposal', async () => {
  vi.useFakeTimers();
  const { room, metrics, start } = fixture();
  start();
  let ticks = 0;
  while (!room.match?.ended && ticks < 10000) {
    room.step();
    vi.advanceTimersByTime(16);
    ticks++;
  }
  expect(room.match?.ended).toBe(true);
  room.step();
  room.message('a', MESSAGE.rematch, {});
  vi.advanceTimersByTime(60000);
  start();
  room.step();
  room.dispose();
  room.dispose();
  const text = await metrics.registry.metrics();
  expect(text).toContain('spf_step_seconds_count ' + (ticks + 1) + '\n');
  expect(text).toContain('spf_tick_interval_seconds_count ' + (ticks - 1) + '\n');
  expect(text).toContain('spf_match_events_total{outcome="started"} 2');
  expect(text).toContain('spf_match_events_total{outcome="completed"} 1');
  expect(text).toContain('spf_match_events_total{outcome="abandoned"} 1');
  expect(text).toContain('spf_active_matches 0');
});

it('counts and rethrows unexpected errors once, ignoring malformed packets', async () => {
  const { room, metrics, start } = fixture();
  start();
  const error = new Error('redaction-sentinel');
  vi.spyOn(room.match!, 'tick').mockImplementation(() => {
    throw error;
  });
  room.input('a', new Uint8Array(0));
  expect(() => room.step()).toThrow(error);
  const text = await metrics.registry.metrics();
  expect(text).toContain('spf_server_errors_total{operation="step"} 1');
  expect(text).toContain('spf_server_errors_total{operation="input"} 0');
  expect(text).not.toContain(error.message);
});
