import { DISCORD_WEBHOOK_URL } from './config.js';
import { log } from './log.js';

const lastSent = new Map();

/** Post to Discord. Resolves to whether it was delivered; never throws. */
export async function sendAlert(message, { attempts = 3, retryMs = 5000 } = {}) {
  if (!DISCORD_WEBHOOK_URL) return false;

  let problem;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(DISCORD_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'Duet', content: message, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) return true;
      problem = `Discord answered ${response.status}`;
    } catch (error) {
      problem = error.message;
    }
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, retryMs));
  }
  // The webhook URL is a secret, so it stays out of the log.
  log('warn', `Could not send a Discord alert: ${problem}`);
  return false;
}

/** Send at most one alert per key in the given window. */
export function sendAlertThrottled(key, message, everyMs = 24 * 60 * 60_000) {
  if (Date.now() - (lastSent.get(key) ?? -Infinity) < everyMs) return;
  lastSent.set(key, Date.now());
  sendAlert(message);
}

/**
 * Turns a stream of poll results into one alert when failures persist and one when they end.
 * Brief blips stay quiet. minFailures keeps a machine waking from sleep from counting the
 * hours it was asleep as an outage.
 */
export function createOutageMonitor({
  send, afterMs = 10 * 60_000, minFailures = 5, now = Date.now,
}) {
  let since = null;
  let failures = 0;
  let announced = false;
  let sending = false;

  const isOutage = () => since !== null && failures >= minFailures && now() - since >= afterMs;

  return {
    async failure(reason) {
      since ??= now();
      failures += 1;
      if (!isOutage() || announced || sending) return;

      // With the network down the alert can't get out either, so later failures try again.
      const started = since;
      const minutes = Math.round((now() - since) / 60_000);
      sending = true;
      const delivered = await send(`\u26a0\ufe0f Duet hasn't been able to reach Spotify for ${minutes} minutes, so pairs aren't being queued. It will keep trying.\nLast error: ${reason}`);
      sending = false;
      if (since === started) announced = delivered;
    },

    success() {
      const ended = announced || isOutage();
      const minutes = since === null ? 0 : Math.round((now() - since) / 60_000);
      since = null;
      failures = 0;
      announced = false;
      if (ended) send(`\u2705 Duet is working again after ${minutes} minutes.`);
    },
  };
}
