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

// Local calendar day number of a timestamp. tzMin = Date#getTimezoneOffset() (minutes, UTC - local), or a function
// t => offset, so a day that began before a clock change (summer time) still lands on the right date.
export const dayOf = (t, tzMin = 0) => Math.floor((t - (typeof tzMin === 'function' ? tzMin(t) : tzMin) * 60000) / DAY);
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

// Practice report for the Progress screen, from data.sessions (active time), data.rounds (answers) and data.lessons.
// A session belongs to the day it started. Time is active time only: pauses over SESSION_GAP are not counted.
//   { totalMs, sessions, since: 'YYYY-MM-DD' | null, activeDays, streak, today, weekMs, days }
//   days (newest first, only days with practice): { day, ms, sessions, keys, tasks, runs, n, ok, lessons }
//   n / ok = answers and first-try answers in finished rounds that day (null when no round was finished).
export function practiceReport(data, now = 0, tzMin = 0) {
  const base = dayStats(data.sessions || [], tzMin);
  const by = new Map(base.map((d) => [d.day, { ...d, n: 0, ok: 0, lessons: 0 }]));
  const get = (t) => {
    const day = dayLabel(dayOf(t, tzMin));
    if (!by.has(day)) by.set(day, { day, ms: 0, sessions: 0, keys: 0, tasks: 0, runs: 0, n: 0, ok: 0, lessons: 0 });
    return by.get(day);
  };
  for (const r of data.rounds || []) { const o = get(r.t); o.n += r.n || 0; o.ok += r.ok || 0; }
  for (const l of data.lessons || []) get(l.t).lessons++;
  const days = [...by.values()].sort((a, b) => (a.day < b.day ? 1 : -1)).map((d) => ({ ...d, n: d.n || null, ok: d.n ? d.ok : null }));
  const ss = data.sessions || [];
  const totalMs = ss.reduce((a, s) => a + (s.ms || 0), 0);
  const times = [...ss.map((s) => s.a), ...(data.rounds || []).map((r) => r.t), ...(data.lessons || []).map((l) => l.t)];
  const st = dayStreak(times, now, tzMin);
  const wk = dayOf(now, tzMin) - 6; // today and the 6 days before
  const weekMs = ss.reduce((a, s) => a + (dayOf(s.a, tzMin) >= wk ? s.ms || 0 : 0), 0);
  return { totalMs, sessions: ss.length, since: days.length ? days[days.length - 1].day : null, activeDays: days.length, streak: st.streak, today: st.today, weekMs, days };
}
