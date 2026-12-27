import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

// Everything below runs against a scratch data folder and a fake network.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duet-test-'));
process.env.DUET_DATA_DIR = dir;
process.env.SPOTIFY_CLIENT_ID = 'test';
process.env.DISCORD_WEBHOOK_URL = 'https://discord.test/hook';
process.env.DUET_PUBLIC_URL = 'https://duet.example.ts.net';
const tokensFile = path.join(dir, 'tokens.json');
const saveTokens = (expiresAt) => fs.writeFileSync(tokensFile, JSON.stringify({
  access_token: 'a', refresh_token: 'r', expires_at: expiresAt,
}));
saveTokens(Date.now() + 3_600_000);
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const spotify = { playing: null, queue: [], queueStatus: 204 };
const alerts = [];
const reply = (status, body) => new Response(body ? JSON.stringify(body) : null, { status });
globalThis.fetch = async (url, options = {}) => {
  const target = String(url);
  if (target.startsWith('https://discord.test')) {
    alerts.push(JSON.parse(options.body).content);
    return reply(204);
  }
  if (target.includes('/api/token')) return reply(400, { error: 'invalid_grant' });
  if (target.includes('/me/player/queue') && options.method === 'POST') {
    return reply(spotify.queueStatus, spotify.queueStatus === 204 ? null : { error: { message: 'no' } });
  }
  if (target.endsWith('/me/player/queue')) return reply(200, { queue: spotify.queue });
  if (target.endsWith('/me/player')) return reply(200, { is_playing: true, progress_ms: 0, item: spotify.playing });
  throw new Error(`Unexpected request: ${target}`);
};

const { addRule, listRules } = await import('../src/rules.js');
const watcher = await import('../src/watcher.js');
const { getAccessToken, isAuthed } = await import('../src/auth.js');

const track = (id) => ({ uri: `spotify:track:${id}`, id, type: 'track', name: id, artist: 'x', artists: [] });

async function play(id) {
  spotify.playing = track(id);
  watcher.start();
  for (let i = 0; i < 100; i += 1) {
    const now = watcher.getNowPlaying();
    if (now?.uri === spotify.playing.uri && now.pair?.state !== 'queueing') break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await new Promise((resolve) => setTimeout(resolve, 20));
  watcher.stop();
  return watcher.getNowPlaying().pair;
}

test('reports and counts a queued partner', async () => {
  const { id } = addRule({ trigger: track('a1'), follower: track('a2') });
  assert.deepEqual(await play('a1'), { state: 'queued', follower: 'a2' });
  const rule = listRules().find((candidate) => candidate.id === id);
  assert.equal(rule.firedCount, 1);
  assert.ok(rule.lastFiredAt);
});

test('reports a partner that was already next, without counting it', async () => {
  const { id } = addRule({ trigger: track('b1'), follower: track('b2') });
  spotify.queue = [track('b2')];
  assert.deepEqual(await play('b1'), { state: 'already-next', follower: 'b2' });
  spotify.queue = [];
  assert.equal(listRules().find((rule) => rule.id === id).firedCount, undefined);
});

test('reports a refusal and alerts once', async () => {
  const { id } = addRule({ trigger: track('c1'), follower: track('c2') });
  addRule({ trigger: track('d1'), follower: track('d2') });
  spotify.queueStatus = 403;
  assert.deepEqual(await play('c1'), { state: 'failed', follower: 'c2' });
  assert.deepEqual(await play('d1'), { state: 'failed', follower: 'd2' });
  spotify.queueStatus = 204;
  assert.equal(listRules().find((rule) => rule.id === id).firedCount, undefined);
  assert.equal(alerts.filter((text) => text.includes('refused')).length, 1);
});

test('reports no pair, then waiting when one is added mid-song', async () => {
  assert.equal(await play('e1'), null);
  addRule({ trigger: track('e1'), follower: track('e2') });
  assert.deepEqual(watcher.getNowPlaying().pair, { state: 'waiting', follower: 'e2' });
});

test('alerts with a reconnect link when Spotify signs Duet out', async () => {
  await assert.rejects(getAccessToken({ force: true }), /refresh failed/);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(isAuthed(), false);
  assert.match(alerts.at(-1), /signed out[^]*https:\/\/duet\.example\.ts\.net\//);
});
