// Runs the baseline test files a fixed number of times in one worker and checks the number of passed tests.
// The file list is fixed, so tests that are added later do not change the measured work.
//   node gmt/jest.mjs 10
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const repeats = Number(process.argv[2] ?? 1);
const files = readFileSync(new URL('./test-files.txt', import.meta.url), 'utf8').trim().split('\n');
const { tests } = JSON.parse(readFileSync(new URL('./expected.json', import.meta.url), 'utf8'));
const out = '/tmp/gmt-jest.json';
let passed = 0;
for (let i = 0; i < repeats; i++) {
  const { status, stderr } = spawnSync(
    process.execPath,
    ['node_modules/jest/bin/jest.js', '--runInBand', '--coverage=false', '--cacheDirectory=/tmp/jest-cache',
      '--json', `--outputFile=${out}`, '--runTestsByPath', ...files],
    { encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  const result = JSON.parse(readFileSync(out, 'utf8'));
  if (status !== 0 || result.numPassedTests !== tests) {
    console.error(stderr.slice(-4000));
    console.error(`Expected ${tests} passed tests, got ${result.numPassedTests}. Exit code ${status}.`);
    process.exit(1);
  }
  passed += result.numPassedTests;
}
// GMT reads custom metrics from lines "<timestamp in microseconds> <name>=<value>".
console.log(`${Date.now() * 1000} tests_passed=${passed}`);
