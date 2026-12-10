// Progress data: schema, localStorage, backup (JSON text) and merge. Pure except load/save, which take a Storage.
// data = { v: 1, items: { [itemKey]: stat }, rounds: [{ t, kind, n, ok, med }], log: [attempt], sessions: [session], feel }
//   feel: By feel steps and tempo per Keys setting, see feel.js (absent until the first By feel round).
//   session: see session.js (practice sessions with active time, device and MIDI delay; newest MAX_SESSIONS kept).
//   stat: see adaptive.js; attempt: see stats.js (raw log of every answer, newest MAX_LOG kept).
// Each browser (MIDI browser on iPad, Chrome on Fold) keeps its own copy; backup + merge moves progress across.

import { cleanFeel, mergeFeel } from './feel.js';

export const SCHEMA = 1;
export const STORAGE_KEY = 'piano.data.v1';
// pitch: (exact octave) was missing here until 0.5.0, so exact-octave progress was dropped on every reload.
const KEY_RE = /^(note|pitch|staff|hands|int|chord|prog):[^:]+(:[^:]+){0,2}$/;
export const MAX_SESSIONS = 1500; // about 300 KB; the practice-time total is the sum of these, so it covers about a year
export const MAX_LESSONS = 400; // lesson records (number, blocks, results)
const MAX_ROUNDS = 300;
export const MAX_LOG = 3000; // about 1 MB of JSON at most; oldest attempts drop first

export function emptyData() {
  return { v: SCHEMA, items: {}, rounds: [], log: [], sessions: [], lessons: [] };
}

export function validBackup(o) {
  return !!o && o.v === SCHEMA && typeof o.items === 'object' && o.items !== null && !Array.isArray(o.items) &&
    (o.rounds === undefined || Array.isArray(o.rounds)) && (o.log === undefined || Array.isArray(o.log)) &&
    (o.sessions === undefined || Array.isArray(o.sessions));
}

const num = (x) => (Number.isFinite(x) ? x : 0);
// Keep only known keys and numeric fields; drops junk and anything like "__proto__".
function clean(o) {
  const data = emptyData();
  for (const [k, s] of Object.entries(o.items)) {
    if (!KEY_RE.test(k) || !s || typeof s !== 'object') continue;
    const conf = {};
    for (const [c, n] of Object.entries(s.conf || {})) if (/^\d+$/.test(c) && num(n) > 0) conf[c] = num(n);
    data.items[k] = {
      n: num(s.n), first: num(s.first), err: num(s.err), hints: num(s.hints), streak: num(s.streak),
      avg: num(s.avg), last: num(s.last), box: Math.max(0, Math.min(4, num(s.box))), conf, ...(num(s.up) > 0 ? { up: num(s.up) } : {}),
    };
  }
  for (const r of o.rounds || []) if (r && Number.isFinite(r.t)) data.rounds.push(r);
  for (const a of o.log || []) if (a && Number.isFinite(a.t) && KEY_RE.test(a.key)) data.log.push(a);
  for (const s of o.sessions || []) if (s && Number.isFinite(s.a) && Number.isFinite(s.b) && s.b >= s.a) data.sessions.push(s);
  if (o.est) data.est = 1; // old activity was already turned into estimated sessions (session.js backfillSessions)
  for (const l of o.lessons || []) if (l && Number.isFinite(l.t) && Number.isFinite(l.n) && Array.isArray(l.blocks)) data.lessons.push(l);
  const feel = cleanFeel(o.feel);
  if (feel) data.feel = feel;
  return data;
}

// Merge a backup into local data. Per item the record with the later `last` wins; rounds are united by timestamp.
// Never deletes anything from `local`. Returns { data, added, updated, kept }.
export function mergeData(local, incoming) {
  const inc = clean(incoming);
  const data = { v: SCHEMA, items: { ...local.items }, rounds: [...(local.rounds || [])], log: [...(local.log || [])], sessions: [...(local.sessions || [])], lessons: [...(local.lessons || [])] };
  let added = 0, updated = 0, kept = 0;
  for (const [k, s] of Object.entries(inc.items)) {
    const cur = data.items[k];
    if (!cur) { data.items[k] = s; added++; }
    else if ((s.last || 0) > (cur.last || 0)) { data.items[k] = s; updated++; }
    else kept++;
  }
  const have = new Set(data.rounds.map((r) => r.t));
  for (const r of inc.rounds) if (!have.has(r.t)) data.rounds.push(r);
  data.rounds.sort((a, b) => a.t - b.t);
  data.rounds = data.rounds.slice(-MAX_ROUNDS);
  const seen = new Set(data.log.map((a) => a.t + a.key));
  for (const a of inc.log) if (!seen.has(a.t + a.key)) data.log.push(a);
  data.log.sort((a, b) => a.t - b.t);
  data.log = data.log.slice(-MAX_LOG);
  if (local.est) data.est = 1;
  // Estimated sessions (est: 1) cover the same time as real ones or as each other when two devices estimated the same days:
  // an incoming estimate is dropped if it touches any session here, and an estimate that a real session now covers goes.
  const GAP = 2 * 60000, touches = (x, y) => x.a <= y.b + GAP && x.b >= y.a - GAP;
  const sess = new Set(data.sessions.map((s) => s.a));
  const before = [...data.sessions];
  for (const s of inc.sessions) if (!sess.has(s.a) && !(s.est && before.some((o) => touches(s, o)))) data.sessions.push(s);
  data.sessions = data.sessions.filter((s) => !s.est || !data.sessions.some((o) => !o.est && touches(s, o)));
  data.sessions.sort((a, b) => a.a - b.a);
  data.sessions = data.sessions.slice(-MAX_SESSIONS);
  const les = new Set(data.lessons.map((l) => l.t));
  for (const l of inc.lessons) if (!les.has(l.t)) data.lessons.push(l);
  data.lessons.sort((a, b) => a.t - b.t);
  data.lessons = data.lessons.slice(-MAX_LESSONS);
  const feel = mergeFeel(local.feel, inc.feel);
  if (feel) data.feel = feel;
  return { data, added, updated, kept };
}

// Backup text for "Copy JSON".
export const toBackup = (data) => JSON.stringify(data);

// Pasted text -> clean data, or null if it is not a backup.
export function parseBackup(text) {
  try {
    const o = JSON.parse(text);
    return validBackup(o) ? clean(o) : null;
  } catch {
    return null;
  }
}

// storage = window.localStorage (or any object with getItem/setItem). Never throws.
export function loadData(storage) {
  try {
    return parseBackup(storage.getItem(STORAGE_KEY)) || emptyData();
  } catch {
    return emptyData();
  }
}

// Append one attempt (from attemptEntry in stats.js) to the raw log, keeping the newest MAX_LOG.
export function logAttempt(data, entry) {
  (data.log || (data.log = [])).push(entry);
  if (data.log.length > MAX_LOG) data.log.splice(0, data.log.length - MAX_LOG);
}

// If storage is full, the oldest half of the raw log is dropped and saving is tried again (stats stay intact).
export function saveData(storage, data) {
  if (data.rounds.length > MAX_ROUNDS) data.rounds = data.rounds.slice(-MAX_ROUNDS);
  for (let i = 0; i < 4; i++) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch {
      if (!data.log || !data.log.length) break;
      data.log = data.log.slice(Math.floor(data.log.length / 2) || 1);
    }
  }
  return false; // quota or private mode: the session still works, progress is not kept
}
