import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRedirectUri } from '../src/config.js';

test('redirects to the loopback address by default', () => {
  assert.equal(buildRedirectUri(undefined, 8787), 'http://127.0.0.1:8787/callback');
  assert.equal(buildRedirectUri('', 9000), 'http://127.0.0.1:9000/callback');
});

test('redirects to the public URL when set', () => {
  assert.equal(buildRedirectUri('https://duet.example.ts.net', 8787), 'https://duet.example.ts.net/callback');
  assert.equal(buildRedirectUri('https://duet.example.ts.net/', 8787), 'https://duet.example.ts.net/callback');
});
