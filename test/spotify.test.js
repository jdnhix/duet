import assert from 'node:assert/strict';
import test from 'node:test';
import { nextQueuedUri } from '../src/spotify.js';

test('reads the first upcoming track', () => {
  const queue = { currently_playing: { uri: 'A' }, queue: [{ uri: 'B' }, { uri: 'C' }] };
  assert.equal(nextQueuedUri(queue), 'B');
});

test('answers null for an empty queue', () => {
  assert.equal(nextQueuedUri({ currently_playing: { uri: 'A' }, queue: [] }), null);
});

test('answers null when playback is quiet', () => {
  assert.equal(nextQueuedUri(null), null);
});
