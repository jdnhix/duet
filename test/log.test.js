import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duet-test-'));
process.env.DUET_DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const line = (minute, level, message) =>
  `2026-01-01T00:${String(minute).padStart(2, '0')}:00.000Z [${level}] ${message}\n`;
fs.writeFileSync(path.join(dir, 'duet.log'), [
  line(0, 'fired', 'Queued B after A'),
  line(1, 'fired', 'Queued B after A'),
  line(2, 'error', 'fetch failed'),
  line(3, 'error', 'fetch failed'),
].join(''));
const { log, recentEvents } = await import('../src/log.js');

test('folds repeated problems from history but keeps each queued song', () => {
  const [problem, ...queued] = recentEvents();
  assert.equal(problem.count, 2);
  assert.equal(problem.firstAt, '2026-01-01T00:02:00.000Z');
  assert.equal(problem.at, '2026-01-01T00:03:00.000Z');
  assert.equal(queued.length, 2);
});

test('keeps folding live, and a different event starts a new run', () => {
  log('error', 'fetch failed');
  assert.equal(recentEvents()[0].count, 3);
  assert.equal(recentEvents()[0].firstAt, '2026-01-01T00:02:00.000Z');

  log('error', 'something else');
  log('error', 'fetch failed');
  assert.equal(recentEvents()[0].count, undefined);
  assert.equal(recentEvents().length, 5);
  assert.equal(fs.readFileSync(path.join(dir, 'duet.log'), 'utf8').trim().split('\n').length, 7);
});

test('a long outage does not push queued songs out', () => {
  for (let i = 0; i < 500; i += 1) log('error', 'still down');
  assert.equal(recentEvents().filter((event) => event.level === 'fired').length, 2);
});
