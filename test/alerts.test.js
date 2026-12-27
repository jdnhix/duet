import assert from 'node:assert/strict';
import test from 'node:test';
import { createOutageMonitor } from '../src/alerts.js';

const MINUTE = 60_000;

function setup({ delivers = true } = {}) {
  const state = { at: 0, sent: [], delivers };
  const monitor = createOutageMonitor({
    now: () => state.at,
    send: async (message) => { state.sent.push(message); return state.delivers; },
  });
  const failFor = async (minutes) => {
    for (let i = 0; i <= minutes; i += 1) {
      await monitor.failure('fetch failed');
      if (i < minutes) state.at += MINUTE;
    }
  };
  return { state, monitor, failFor };
}

test('stays quiet through a short blip', async () => {
  const { state, monitor, failFor } = setup();
  await failFor(9);
  monitor.success();
  assert.deepEqual(state.sent, []);
});

test('alerts once per outage, then on recovery', async () => {
  const { state, monitor, failFor } = setup();
  await failFor(30);
  assert.equal(state.sent.length, 1);
  assert.match(state.sent[0], /10 minutes[^]*fetch failed/);
  monitor.success();
  monitor.success();
  assert.equal(state.sent.length, 2);
  assert.match(state.sent[1], /working again after 30 minutes/);
});

test('does not mistake sleep for an outage', async () => {
  const { state, monitor } = setup();
  await monitor.failure('fetch failed');
  state.at += 480 * MINUTE;
  await monitor.failure('fetch failed');
  monitor.success();
  assert.deepEqual(state.sent, []);
});

test('keeps trying an alert that could not be delivered', async () => {
  const { state, failFor } = setup({ delivers: false });
  await failFor(12);
  assert.equal(state.sent.length, 3);
  state.delivers = true;
  await failFor(5);
  assert.equal(state.sent.length, 4);
});
