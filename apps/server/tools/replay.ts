/** Run the same full match without wall-clock pacing or network jitter. */
import { joinOptions, MESSAGE } from '@spf/protocol';
import { hashSnapshot, TICK_RATE } from '@spf/sim';
import { RoomCore } from '../src/room-core';
import { Monitoring } from '../src/observability/monitoring';
import { inputPacket, roomSize, seatFor } from './scenario';

const metrics = process.argv.includes('--metrics') ? (await import('../src/observability/metrics')).createMetrics() : undefined;
const monitoring = new Monitoring(metrics);

const { players, recipients } = roomSize(process.argv.includes('--full'));

function summary(samples: number[]) {
  samples.sort((a, b) => a - b);
  const mean = samples.reduce((a, b) => a + b) / samples.length;
  const p99 = samples[Math.ceil(samples.length * 0.99) - 1]!;
  return { meanMs: +mean.toFixed(5), p99Ms: +p99.toFixed(5), overBudget: samples.filter((ms) => ms > 1000 / TICK_RATE).length };
}

function play() {
  let bytes = 0;
  let packets = 0;
  const room = new RoomCore({
    code: 'TEST',
    newSeed: () => 7,
    monitoring,
    outbox: {
      json() {},
      bytes(_id, _type, payload) {
        bytes += payload.byteLength;
        packets++;
        metrics?.snapshotBytes.inc(payload.byteLength);
        metrics?.snapshotsSent.inc();
      },
    },
  });
  for (let i = 0; i < recipients; i++) {
    const id = String(i);
    const joined = room.join(id, joinOptions('Test ' + id));
    if (!joined.ok) throw new Error(joined.code);
    if (i < players) room.message(id, MESSAGE.seat, seatFor(i));
    if (i) room.message(id, MESSAGE.ready, { ready: true });
  }
  room.message('0', MESSAGE.start, {});
  const match = room.match;
  if (!match || match.playing !== players) throw new Error('Expected a running match');
  const simulation: number[] = [];
  const step: number[] = [];
  const tick = match.tick.bind(match);
  match.tick = () => {
    const start = performance.now();
    tick();
    simulation.push(performance.now() - start);
  };
  for (let seq = 1; !match.ended && seq <= 40000; seq++) {
    const packet = inputPacket(seq);
    for (let i = 0; i < players; i++) room.input(String(i), packet);
    const start = performance.now();
    room.step();
    step.push(performance.now() - start);
  }
  if (!match.ended) throw new Error('Match timed out');
  const seconds = step.length / TICK_RATE;
  return {
    hash: hashSnapshot(match.simulation.snapshot()),
    players,
    recipients,
    ticks: step.length,
    packetsPerSecond: packets / recipients / seconds,
    bytesPerSecond: Math.round(bytes / recipients / seconds),
    simulation: summary(simulation),
    step: summary(step),
  };
}

play(); // Warm up the simulation and codec.
for (let run = 0; run < 3; run++) console.log(JSON.stringify(play()));
