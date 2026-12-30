/** Summarise the JSON lines emitted by the opt-in Playwright control measurements. */
import { readFileSync } from 'node:fs';

const groups = new Map();
for (const path of process.argv.slice(2)) {
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.startsWith('{"mode":')) continue;
    const run = JSON.parse(line);
    for (const action of ['move', 'aim', 'shot']) {
      const key = [run.mode, run.device, run.mode === 'offline' ? 0 : run.delay, action].join(' ');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(run[action]);
    }
  }
}

if (!groups.size) throw new Error('Pass one or more logs recorded with SPF_E2E_REPORT=1');
const percentile = (samples, field, p) => {
  const values = samples.map((sample) => sample[field]).sort((a, b) => a - b);
  return Number(values[Math.ceil(values.length * p) - 1].toFixed(2));
};
console.table(Array.from(groups, ([group, samples]) => ({
  group, count: samples.length, medianMs: percentile(samples, 'ms', 0.5), p95Ms: percentile(samples, 'ms', 0.95),
  p95Frames: percentile(samples, 'frames', 0.95), p95FromEventMs: percentile(samples, 'eventMs', 0.95),
})));
