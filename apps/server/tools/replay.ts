/** Run the same full match without wall-clock pacing or network jitter. */
import { CHARACTERS } from '@spf/content';
import { CONTENT_FINGERPRINT, encodeInput, MESSAGE, PROTOCOL_VERSION } from '@spf/protocol';
import { hashSnapshot, NEUTRAL_COMMAND, TICK_RATE } from '@spf/sim';
import { RoomCore } from '../src/room-core';
import { Monitoring } from '../src/observability/monitoring';

const metrics = process.argv.includes('--metrics') ? (await import('../src/observability/metrics')).createMetrics() : undefined;
const monitoring = new Monitoring(metrics);

const players = process.argv.includes('--full') ? 8 : 2;
const recipients = players === 8 ? 12 : 3;
function summary(samples: number[]) {
  samples.sort((a, b) => a - b);
  const mean = samples.reduce((a, b) => a + b) / samples.length;
  const p99 = samples[Math.ceil(samples.length * 0.99) - 1]!;
  return { meanMs: +mean.toFixed(5), p99Ms: +p99.toFixed(5) };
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
    const joined = room.join(id, { nickname: 'Test ' + id, version: PROTOCOL_VERSION, fingerprint: CONTENT_FINGERPRINT });
    if (!joined.ok) throw new Error(joined.code);
    if (i < players)
      room.message(id, MESSAGE.seat, { team: i % 2, slot: 1 + Math.floor(i / 2), character: CHARACTERS[Math.floor(i / 2)]!.id });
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
    const packet = encodeInput({
      seq,
      commands: [{ ...NEUTRAL_COMMAND, moveZ: Math.floor(seq / 120) % 2 ? 1 : -1, sprint: seq % 90 < 45 }],
    });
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
