const selection = { trigger: null, follower: null };
let lastEventAt = null;
let renderedEvents = null;
let latestEvents = [];

const $ = (id) => document.getElementById(id);

function trackNode(track) {
  const wrap = document.createElement('div');
  wrap.className = 'track';

  if (track.art) {
    const img = document.createElement('img');
    img.src = track.art;
    img.alt = '';
    wrap.append(img);
  } else {
    const fallback = document.createElement('div');
    fallback.className = 'art-fallback';
    wrap.append(fallback);
  }

  const text = document.createElement('div');
  text.className = 'track-text';

  const name = document.createElement('div');
  name.className = 'track-name';
  name.textContent = track.name;

  const artist = document.createElement('div');
  artist.className = 'track-artist';
  artist.textContent = track.artist;

  text.append(name, artist);
  wrap.append(text);
  return wrap;
}

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 4000);
}

// ---- tabs ----

const TABS = ['pairs', 'activity'];

function showTab(name) {
  for (const tab of TABS) {
    const active = tab === name;
    $(`tab-${tab}`).setAttribute('aria-selected', String(active));
    $(`tab-${tab}`).tabIndex = active ? 0 : -1;
    $(`panel-${tab}`).hidden = !active;
  }
}

function setupTabs() {
  // The tab lives in the URL hash, so a refresh or bookmark lands on the same one.
  const fromHash = () => (TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : TABS[0]);

  for (const [index, tab] of TABS.entries()) {
    const button = $(`tab-${tab}`);
    button.onclick = () => {
      history.replaceState(null, '', `#${tab}`);
      showTab(tab);
      window.scrollTo(0, 0);
    };
    button.onkeydown = (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      const next = $(`tab-${TABS[(index + step + TABS.length) % TABS.length]}`);
      next.focus();
      next.click();
    };
  }

  window.addEventListener('hashchange', () => showTab(fromHash()));
  showTab(fromHash());
}

// ---- pair builder ----

function setupSlot(slotName) {
  const slot = document.querySelector(`.slot[data-slot="${slotName}"]`);
  const input = slot.querySelector('[data-role="input"]');
  const results = slot.querySelector('[data-role="results"]');
  const chosen = slot.querySelector('[data-role="chosen"]');
  let debounce;

  function clearChoice() {
    selection[slotName] = null;
    chosen.hidden = true;
    chosen.replaceChildren();
    input.hidden = false;
    refreshCreateButton();
  }

  function choose(track) {
    selection[slotName] = track;
    results.hidden = true;
    input.value = '';
    input.hidden = true;

    const clear = document.createElement('button');
    clear.className = 'link';
    clear.textContent = 'Change';
    clear.onclick = clearChoice;

    chosen.replaceChildren(trackNode(track), clear);
    chosen.hidden = false;
    refreshCreateButton();
  }

  input.addEventListener('input', () => {
    clearTimeout(debounce);
    const query = input.value.trim();
    if (!query) {
      results.hidden = true;
      return;
    }
    debounce = setTimeout(async () => {
      const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      const body = await response.json();
      if (!response.ok) {
        showBuilderError(body.error);
        return;
      }
      results.replaceChildren(...body.tracks.map((track) => {
        const button = document.createElement('button');
        button.append(trackNode(track));
        button.onclick = () => choose(track);
        return button;
      }));
      results.hidden = body.tracks.length === 0;
    }, 250);
  });

  document.addEventListener('click', (event) => {
    if (!slot.contains(event.target)) results.hidden = true;
  });
}

function refreshCreateButton() {
  $('create').disabled = !(selection.trigger && selection.follower);
}

function showBuilderError(message) {
  const el = $('builder-error');
  el.textContent = message || '';
  el.hidden = !message;
}

$('create').onclick = async () => {
  showBuilderError('');
  const response = await fetch('/api/rules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(selection),
  });
  const body = await response.json();
  if (!response.ok) {
    showBuilderError(body.error);
    return;
  }
  document.querySelectorAll('.slot [data-role="chosen"] .link').forEach((btn) => btn.click());
  toast('Pair saved');
  loadRules();
};

// ---- rules ----

async function loadRules() {
  const response = await fetch('/api/rules');
  const { rules, cycles } = await response.json();

  $('rule-count').textContent = rules.length || '';
  const container = $('rules');

  if (!rules.length) {
    container.innerHTML = '<p class="muted">No pairs yet. Add one above.</p>';
    return;
  }

  container.replaceChildren(...rules.map((rule) => {
    const row = document.createElement('div');
    row.className = `rule${rule.enabled ? '' : ' disabled'}`;

    const arrow = document.createElement('span');
    arrow.className = 'rule-arrow';
    arrow.textContent = '→';

    const right = document.createElement('div');
    right.className = 'follower';
    right.append(trackNode(rule.follower));
    if (cycles.includes(rule.id)) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.title = 'This pair is part of a loop. Duet runs it once per chain, then stops.';
      badge.textContent = 'loop';
      right.append(badge);
    }

    const fired = document.createElement('span');
    fired.className = 'fired-count';
    fired.textContent = rule.firedCount ? `Queued ${rule.firedCount}\u00d7` : 'Not queued yet';
    if (rule.lastFiredAt) fired.title = `Last queued ${new Date(rule.lastFiredAt).toLocaleString()}`;

    const toggle = document.createElement('button');
    toggle.className = 'switch';
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', String(rule.enabled));
    toggle.setAttribute('aria-label', `${rule.trigger.name} pair enabled`);
    toggle.title = rule.enabled ? 'Disable' : 'Enable';
    toggle.onclick = async () => {
      await fetch(`/api/rules/${rule.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !rule.enabled }),
      });
      loadRules();
    };

    const remove = document.createElement('button');
    remove.className = 'link danger remove';
    remove.textContent = '✕';
    remove.title = 'Delete';
    remove.setAttribute('aria-label', `Delete ${rule.trigger.name} pair`);
    remove.onclick = async () => {
      if (!confirm(`Delete this pair?\n\n${rule.trigger.name} → ${rule.follower.name}`)) return;
      await fetch(`/api/rules/${rule.id}`, { method: 'DELETE' });
      loadRules();
    };

    row.append(trackNode(rule.trigger), arrow, right, fired, toggle, remove);
    return row;
  }));
}

// ---- status polling ----

function renderAccount(status) {
  const el = $('account');

  if (!status.configured) {
    el.innerHTML = '<span class="pill">Add SPOTIFY_CLIENT_ID to .env</span>';
    return;
  }
  if (!status.authed) {
    el.innerHTML = '<a class="connect" href="/api/login">Connect Spotify</a>';
    return;
  }

  const name = status.profile?.name || 'Spotify';
  // Spotify doesn't always report the plan, so only warn when it says it isn't Premium.
  const free = status.profile?.product && status.profile.product !== 'premium';
  el.innerHTML = '';

  const pill = document.createElement('span');
  pill.className = 'pill';
  pill.innerHTML = '<span class="dot on"></span>';
  const label = document.createElement('span');
  label.className = 'pill-name';
  label.textContent = free ? `${name} - Premium required` : name;
  pill.append(label);

  const out = document.createElement('button');
  out.className = 'link';
  out.textContent = 'Disconnect';
  out.onclick = async () => {
    await fetch('/api/logout', { method: 'POST' });
    refreshStatus();
  };

  el.append(pill, out);
}

const PAIR_STATUS = {
  queueing: (name) => `Queuing ${name}\u2026`,
  queued: (name) => `Queued ${name} to play next`,
  'already-next': (name) => `${name} is already up next`,
  loop: (name) => `Paired with ${name}, which already played in this chain`,
  failed: (name) => `Couldn't queue ${name}`,
  waiting: (name) => `Paired with ${name}, starting the next time this plays`,
};

function renderNowPlaying(nowPlaying) {
  const card = $('now');
  const body = $('now-body');

  if (!nowPlaying) {
    body.className = 'now-body muted';
    body.textContent = 'Nothing playing';
    card.classList.remove('is-trigger', 'is-failed');
    return;
  }

  body.className = 'now-body';
  body.replaceChildren(trackNode(nowPlaying));

  const { pair } = nowPlaying;
  card.classList.toggle('is-trigger', Boolean(pair) && pair.state !== 'failed');
  card.classList.toggle('is-failed', pair?.state === 'failed');

  const note = document.createElement('span');
  note.className = 'now-note';
  const paused = nowPlaying.isPlaying ? '' : 'Paused \u00b7 ';
  note.textContent = paused + (pair ? PAIR_STATUS[pair.state](pair.follower) : 'No pair');
  body.append(note);
}

function dayLabel(at) {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (at.toDateString() === today.toDateString()) return 'Today';
  if (at.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return at.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

const FILTERS = {
  all: { levels: null, empty: 'Nothing yet. Play a song on Spotify.' },
  queued: { levels: ['fired'], empty: 'No songs queued recently.' },
  problems: { levels: ['error', 'warn'], empty: 'No recent problems.' },
};
let filter = localStorage.getItem('duet-filter');
if (!Object.hasOwn(FILTERS, filter)) filter = 'all';

function setupFilters() {
  const buttons = [...$('filters').children];
  const mark = () => buttons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
  });
  for (const button of buttons) {
    button.onclick = () => {
      filter = button.dataset.filter;
      localStorage.setItem('duet-filter', filter);
      mark();
      drawEvents(latestEvents);
    };
  }
  mark();
}

function repeatNote(event) {
  const first = new Date(event.firstAt);
  const sameDay = first.toDateString() === new Date(event.at).toDateString();
  const since = first.toLocaleString(undefined, {
    ...(sameDay ? {} : { month: 'short', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });
  const note = document.createElement('span');
  note.className = 'repeat';
  note.textContent = ` ${event.count}\u00d7 since ${since}`;
  return note;
}

function drawEvents(allEvents) {
  const { levels, empty } = FILTERS[filter];
  const events = levels ? allEvents.filter((event) => levels.includes(event.level)) : allEvents;
  if (!events.length) {
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = empty;
    $('events').replaceChildren(note);
    return;
  }

  let lastDay = null;
  $('events').replaceChildren(...events.flatMap((event) => {
    const at = new Date(event.at);
    const row = document.createElement('div');
    row.className = `event ${event.level}`;

    const time = document.createElement('time');
    time.dateTime = event.at;
    time.title = at.toLocaleString();
    time.textContent = at.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    });

    const text = document.createElement('span');
    text.textContent = event.message;
    if (event.count) text.append(repeatNote(event));

    row.append(time, text);

    const day = dayLabel(at);
    if (day === lastDay) return [row];
    lastDay = day;
    const heading = document.createElement('h3');
    heading.className = 'day';
    heading.textContent = day;
    return [heading, row];
  }));
}

function renderEvents(events) {
  latestEvents = events;
  // Redraw only on change, so polling doesn't disturb scrolling or selected text. The date is
  // part of the key because the Today heading goes stale at midnight.
  const key = JSON.stringify([new Date().toDateString(), events]);
  if (key !== renderedEvents) {
    drawEvents(events);
    renderedEvents = key;
  }

  const newest = events[0];
  if (newest && newest.level === 'fired' && newest.at !== lastEventAt) {
    if (lastEventAt !== null) {
      toast(newest.message);
      loadRules(); // its count just went up
    }
    lastEventAt = newest.at;
  } else if (newest && lastEventAt === null) {
    lastEventAt = newest.at;
  }
}

async function refreshStatus() {
  try {
    const status = await (await fetch('/api/status')).json();
    renderAccount(status);
    renderNowPlaying(status.nowPlaying);
    renderEvents(status.events || []);
  } catch {
    // Server restarting; the next poll picks it up.
  }
}

setupTabs();
setupFilters();
setupSlot('trigger');
setupSlot('follower');
loadRules();
refreshStatus();
setInterval(refreshStatus, 2000);
