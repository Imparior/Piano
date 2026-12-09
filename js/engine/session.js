// Practice sessions: when the user played, for how long, on what device, and how late MIDI events arrive.
// Pure: callers pass `now` (ms since 1970) and plain values. Kept in data.sessions (store.js), newest MAX_SESSIONS.
//   session = { a: start, b: last activity, ms: active time, keys: key presses, tasks: answered trainer tasks,
//               runs: finished song runs, dev: { w, h, land, os, app }, in: MIDI input name,
//               lag: { n, sum, max } }   lag = receive time - MIDIMessageEvent.timeStamp per MIDI event, ms
// A pause longer than SESSION_GAP starts a new session; shorter pauses count as active time.

import { MAX_SESSIONS } from './store.js';

export const SESSION_GAP = 2 * 60000;
const DAY = 86400000;

// Call on every sign of activity. kind: 'key' | 'task' | 'run' | undefined. info = { dev, in } (stored on a new
// session, refreshed on an open one). Returns the open session.
export function touchSession(data, now, kind, info = {}) {
  const list = data.sessions || (data.sessions = []);
  let s = list[list.length - 1];
  if (!s || now - s.b > SESSION_GAP || now < s.b) {
    s = { a: now, b: now, ms: 0, keys: 0, tasks: 0, runs: 0, dev: info.dev || null, in: info.in || '', lag: { n: 0, sum: 0, max: 0 } };
    list.push(s);
    if (list.length > MAX_SESSIONS) list.splice(0, list.length - MAX_SESSIONS);
  } else {
    s.ms += now - s.b;
    s.b = now;
    if (info.dev) s.dev = info.dev;
    if (info.in) s.in = info.in;
  }
  if (kind === 'key') s.keys++;
  else if (kind === 'task') s.tasks++;
  else if (kind === 'run') s.runs++;
  return s;
}

// One MIDI event arrived `lag` ms after its own timestamp. Values outside 0..2000 ms mean the device clock is on
// another base (seen with Bluetooth MIDI on Android): they are counted in `off`, not in the delay figures.
export function sessionLag(s, lag) {
  if (!s || !Number.isFinite(lag)) return;
  const l = s.lag || (s.lag = { n: 0, sum: 0, max: 0 });
  if (lag < -5 || lag > 2000) { l.off = (l.off || 0) + 1; return; }
  lag = Math.max(0, lag);
  l.n++;
  l.sum = Math.round((l.sum + lag) * 10) / 10;
  l.max = Math.max(l.max, Math.round(lag));
}

// Local calendar day number of a timestamp. tzMin = Date#getTimezoneOffset() (minutes, UTC - local).
export const dayOf = (t, tzMin = 0) => Math.floor((t - tzMin * 60000) / DAY);
export const dayLabel = (d) => new Date(d * DAY).toISOString().slice(0, 10);

// Active time per local day: [{ day: 'YYYY-MM-DD', ms, sessions, keys, tasks, runs }], oldest first.
export function dayStats(sessions = [], tzMin = 0) {
  const by = new Map();
  for (const s of sessions) {
    const d = dayOf(s.a, tzMin);
    const o = by.get(d) || { day: dayLabel(d), ms: 0, sessions: 0, keys: 0, tasks: 0, runs: 0 };
    o.ms += s.ms || 0; o.sessions++; o.keys += s.keys || 0; o.tasks += s.tasks || 0; o.runs += s.runs || 0;
    by.set(d, o);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

// From any practice timestamps (sessions, rounds, song runs): { days: distinct practice days, streak: days in a
// row ending today or yesterday, today: practiced today }.
export function dayStreak(times, now, tzMin = 0) {
  const set = new Set(times.map((t) => dayOf(t, tzMin)));
  const today = dayOf(now, tzMin);
  let d = set.has(today) ? today : today - 1, streak = 0;
  while (set.has(d)) { streak++; d--; }
  return { days: set.size, streak, today: set.has(today) };
}
