// Practice sessions: when the user played, for how long, on what device, and how late MIDI events arrive.
// Pure: callers pass `now` (ms since 1970) and plain values. Kept in data.sessions (store.js), newest MAX_SESSIONS.
//   session = { a: start, b: last activity, ms: active time, keys: key presses, tasks: answered trainer tasks,
//               runs: finished song runs, dev: { w, h, land, os, app }, in: MIDI input name,
//               lag: { n, sum, max } }   lag = receive time - MIDIMessageEvent.timeStamp per MIDI event, ms
//   since 0.25.0 also pk: keys from the real piano (MIDI), pms: piano time (part of ms), pt: last piano key time.
//   Piano time = the time between two keys of the real piano when they are at most PIANO_GAP apart; taps, on-screen keys,
//   letter buttons and longer stretches without a piano key are app time (ms - pms). A session without pms (older, or
//   estimated) is counted as piano time in the report (Viktor 2026-12-12: before Read notes had letter buttons he opened
//   the app only to play the piano); the stored session stays as it was.
// Active time (0.35.0, Viktor 2026-12-12 "считало активность, а не просто открытое"): only his own input moves the clock:
// a key (piano or screen) or a tap. The time between two inputs counts only when it is at most ACTIVE_GAP; a longer
// pause counts nothing. Answers and runs that a drill records by itself on a timer ('task', 'run') never add time, and
// going to the background (sessionAway) cuts the stretch. A pause longer than SESSION_GAP starts a new session.

import { MAX_SESSIONS } from './store.js';

export const SESSION_GAP = 2 * 60000;
export const PIANO_GAP = 60000;
export const ACTIVE_GAP = 60000;
const INPUT = new Set(['pkey', 'key', 'tap']);
const DAY = 86400000;

// Call on every sign of activity. kind: 'pkey' (key of the real piano) | 'key' (on-screen or computer key) | 'tap' |
// 'task' | 'run'. Only pkey / key / tap are his input and move the clock; task and run only count on the open session
// (a drill on a timer records them while he may be away). info = { dev, in } (stored on a new session, refreshed on an
// open one). Returns the open session.
export function touchSession(data, now, kind, info = {}) {
  const list = data.sessions || (data.sessions = []);
  let s = list[list.length - 1];
  const input = INPUT.has(kind) || kind === undefined;
  if (!s || now < s.b || (input && now - s.b > SESSION_GAP)) {
    s = { a: now, b: now, ms: 0, keys: 0, tasks: 0, runs: 0, dev: info.dev || null, in: info.in || '', lag: { n: 0, sum: 0, max: 0 }, pk: 0, pms: 0 };
    list.push(s);
    if (list.length > MAX_SESSIONS) list.splice(0, list.length - MAX_SESSIONS);
  } else if (input) {
    if (!s.w && now - s.b <= ACTIVE_GAP) s.ms += now - s.b;
    delete s.w;
    s.b = now;
    if (info.dev) s.dev = info.dev;
    if (info.in) s.in = info.in;
  }
  if (kind === 'pkey') {
    s.keys++;
    if (s.pms !== undefined) { // a session opened before 0.25.0 stays unsplit
      if (Number.isFinite(s.pt) && now >= s.pt && now - s.pt <= PIANO_GAP) s.pms += now - s.pt;
      s.pt = now;
      s.pk = (s.pk || 0) + 1;
    }
  } else if (kind === 'key') s.keys++;
  else if (kind === 'task') s.tasks++;
  else if (kind === 'run') s.runs++;
  return s;
}

// The app went to the background (phone locked, another app): the time until his next input is not counted, and the
// piano stretch ends there.
export function sessionAway(data) {
  const s = (data.sessions || [])[(data.sessions || []).length - 1];
  if (!s || s.est) return;
  s.w = 1;
  delete s.pt;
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

// Old activity -> estimated sessions. Before 0.5.0 nothing measured time, but every answer, round, lesson and song run was
// saved with its end time and how long it took. Each becomes a span [start, end] (an answer's start is its time to answer, a
// run's start is its length, each at most a few minutes); spans closer than SESSION_GAP form one session, whose active time
// is end - start (the same rule as live: pauses under 2 minutes count). Anything near a real session is left to it.
//   data = { sessions, log, rounds, lessons }, runs = prog.log (song runs). Returns sessions { ..., est: 1 }, oldest first.
const MAX_ANSWER_SPAN = SESSION_GAP, MAX_RUN_SPAN = 10 * 60000;
export function estimateSessions(data, runs = []) {
  const spans = [];
  for (const a of data.log || []) if (Number.isFinite(a.t)) spans.push({ s: a.t - Math.min(Math.max(a.ms || 0, 0), MAX_ANSWER_SPAN), e: a.t, task: 1 });
  for (const r of runs) if (Number.isFinite(r.t)) spans.push({ s: r.t - Math.min(Math.max(r.ms || 0, 0), MAX_RUN_SPAN), e: r.t, run: r.ab ? 0 : 1 });
  for (const r of data.rounds || []) if (Number.isFinite(r.t)) spans.push({ s: r.t, e: r.t });
  for (const l of data.lessons || []) if (Number.isFinite(l.t)) spans.push({ s: l.t, e: l.t });
  const real = (data.sessions || []).filter((x) => !x.est);
  const free = spans.filter((x) => !real.some((r) => x.s <= r.b + SESSION_GAP && x.e >= r.a - SESSION_GAP)).sort((x, y) => x.s - y.s);
  const out = [];
  let cur = null;
  for (const x of free) {
    if (cur && x.s - cur.b <= SESSION_GAP) { cur.b = Math.max(cur.b, x.e); }
    else { cur = { a: x.s, b: x.e, ms: 0, keys: 0, tasks: 0, runs: 0, dev: null, in: '', lag: { n: 0, sum: 0, max: 0 }, est: 1 }; out.push(cur); }
    cur.tasks += x.task || 0; cur.runs += x.run || 0;
  }
  for (const o of out) o.ms = Math.round(o.b - o.a);
  return out;
}

// Once per device: add the estimated sessions. Returns how many were added (0 if already done). Sets data.est.
export function backfillSessions(data, runs = []) {
  if (data.est) return 0;
  const add = estimateSessions(data, runs);
  data.est = 1;
  if (add.length) {
    data.sessions = [...(data.sessions || []), ...add].sort((x, y) => x.a - y.a).slice(-MAX_SESSIONS);
  }
  return add.length;
}

// Practice time of tries put back after a crash: the sessions were saved apart from the tries, so only what reaches past
// them is added. A try that starts soon after the last session ended lengthens it; others form estimated sessions.
export function recoverTime(data, runs = []) {
  const sessions = (data.sessions || (data.sessions = []));
  const rest = [];
  let added = 0;
  for (const r of [...runs].sort((x, y) => x.t - y.t)) {
    if (!Number.isFinite(r.t) || sessions.some((s) => r.t >= s.a && r.t <= s.b)) continue;
    const start = r.t - Math.min(Math.max(r.ms || 0, 0), MAX_RUN_SPAN);
    const s = sessions.find((x) => !x.est && r.t > x.b && start - x.b <= SESSION_GAP);
    if (!s) { rest.push(r); continue; }
    const add = start - s.b <= ACTIVE_GAP ? r.t - s.b : r.t - start;
    s.ms += add; added += add; s.b = r.t;
    if (!r.ab) s.runs = (s.runs || 0) + 1;
  }
  const more = estimateSessions({ sessions }, rest);
  if (more.length) data.sessions = [...sessions, ...more].sort((x, y) => x.a - y.a).slice(-MAX_SESSIONS);
  return added + more.reduce((n, x) => n + x.ms, 0);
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
//   days (newest first, only days with practice): { day, ms, sessions, keys, tasks, runs, n, ok, lessons, estMs }
//   estMs = part of ms estimated from old saved answers (sessions with est: 1); estimatedMs = the same over all days.
//   n / ok = answers and first-try answers in finished rounds that day (null when no round was finished).
//   pianoMs / splitMs (per day, total, and weekPianoMs / weekSplitMs) = piano time, and the time of sessions that measure it
//   (0.25.0+); app time = splitMs - pianoMs. Sessions that do not measure it (before 0.25.0, estimated) count as piano
//   time (Viktor 2026-12-12), so splitMs = ms and nothing is left "not split"; oldMs = that part of pianoMs.
export function practiceReport(data, now = 0, tzMin = 0) {
  const ss = (data.sessions || []).filter((s) => s.ms > 0 || s.keys || s.tasks || s.runs); // one lone tap is not practice
  const base = dayStats(ss, tzMin);
  const by = new Map(base.map((d) => [d.day, { ...d, n: 0, ok: 0, lessons: 0, estMs: 0, pianoMs: 0, splitMs: 0 }]));
  const old = (x) => x.est || !Number.isFinite(x.pms);
  const pms = (x) => (old(x) ? x.ms || 0 : Math.min(x.pms, x.ms || 0));
  for (const x of ss) {
    const o = by.get(dayLabel(dayOf(x.a, tzMin)));
    if (x.est) o.estMs += x.ms || 0;
    o.splitMs += x.ms || 0; o.pianoMs += pms(x);
  }
  const get = (t) => {
    const day = dayLabel(dayOf(t, tzMin));
    if (!by.has(day)) by.set(day, { day, ms: 0, sessions: 0, keys: 0, tasks: 0, runs: 0, n: 0, ok: 0, lessons: 0, estMs: 0, pianoMs: 0, splitMs: 0 });
    return by.get(day);
  };
  for (const r of data.rounds || []) { const o = get(r.t), i = r.ni !== undefined; o.n += (i ? r.ni : r.n) || 0; o.ok += (i ? r.oki : r.ok) || 0; } // independent answers where the round has them (0.16.0)
  for (const l of data.lessons || []) get(l.t).lessons++;
  const days = [...by.values()].sort((a, b) => (a.day < b.day ? 1 : -1)).map((d) => ({ ...d, n: d.n || null, ok: d.n ? d.ok : null }));
  const totalMs = ss.reduce((a, s) => a + (s.ms || 0), 0);
  const times = [...ss.map((s) => s.a), ...(data.rounds || []).map((r) => r.t), ...(data.lessons || []).map((l) => l.t)];
  const st = dayStreak(times, now, tzMin);
  const wk = dayOf(now, tzMin) - 6; // today and the 6 days before
  const weekMs = ss.reduce((a, s) => a + (dayOf(s.a, tzMin) >= wk ? s.ms || 0 : 0), 0);
  const estimatedMs = ss.reduce((a, s) => a + (s.est ? s.ms || 0 : 0), 0);
  const sum = (f, wkOnly) => ss.reduce((a, s) => a + (!wkOnly || dayOf(s.a, tzMin) >= wk ? f(s) : 0), 0);
  const sms = (s) => s.ms || 0;
  return { totalMs, estimatedMs, oldMs: sum((s) => (old(s) ? s.ms || 0 : 0)), pianoMs: sum(pms), splitMs: sum(sms), weekPianoMs: sum(pms, true), weekSplitMs: sum(sms, true), sessions: ss.length, since: days.length ? days[days.length - 1].day : null, activeDays: days.length, streak: st.streak, today: st.today, weekMs, days };
}
