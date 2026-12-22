// Fixed-iteration benchmark for the energy measurement. Every case runs a fixed number of iterations
// with inputs that change per iteration, so caching one constant result cannot win.
//   node gmt/bench.mjs                 run the plan in gmt/expected.json and verify every output
//   node gmt/bench.mjs calibrate 1500  set the iterations to about 1500 ms CPU time per case (baseline only)
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { cases } from './cases.mjs';

const file = new URL('./expected.json', import.meta.url);
const expected = JSON.parse(readFileSync(file, 'utf8'));

async function run(fn, iterations) {
  const first = await fn(0);
  let sum = 0;
  for (let i = 0; i < iterations; i++) {
    const out = await fn(i);
    sum = (sum + (typeof out === 'number' ? out : out.length)) % 2147483647;
  }
  return `${createHash('sha256').update(String(first)).digest('hex').slice(0, 16)}-${sum}`;
}

if (process.argv[2] === 'calibrate') {
  // The fastest of three rounds counts, because the clock speed of a busy computer changes between rounds.
  const target = Number(process.argv[3]);
  const cost = Object.create(null);
  for (let round = 0; round < 3; round++) {
    for (const [name, fn] of Object.entries(cases)) {
      let n = 1;
      let ms = 0;
      while (ms < 300) {
        n *= 2;
        const start = process.cpuUsage();
        await run(fn, n);
        ms = process.cpuUsage(start).user / 1000;
      }
      cost[name] = Math.min(cost[name] ?? Infinity, ms / n);
    }
  }
  expected.benchmark = {};
  for (const [name, fn] of Object.entries(cases)) {
    const iterations = Math.max(1, Math.round(target / cost[name]));
    expected.benchmark[name] = { iterations, check: await run(fn, iterations) };
  }
  writeFileSync(file, `${JSON.stringify(expected, null, 2)}\n`);
} else {
  let operations = 0;
  let failed = 0;
  for (const [name, { iterations, check }] of Object.entries(expected.benchmark)) {
    const start = process.cpuUsage();
    const got = await run(cases[name], iterations);
    console.log(`${name}: ${iterations} iterations, ${Math.round(process.cpuUsage(start).user / 1000)} ms CPU`);
    if (got !== check) {
      failed++;
      console.error(`OUTPUT CHANGED in ${name}. Expected ${check}, got ${got}`);
    }
    operations += iterations;
  }
  if (failed) process.exit(1);
  // GMT reads custom metrics from lines "<timestamp in microseconds> <name>=<value>".
  console.log(`${Date.now() * 1000} benchmark_operations=${operations}`);
}
