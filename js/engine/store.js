// Progress data: schema, localStorage, backup (JSON text) and merge. Pure except load/save, which take a Storage.
// data = { v: 2, items: { [itemKey]: stat }, rounds: [{ t, kind, n, ok, med, ni, oki }], log: [attempt], sessions: [session], lessons, feel, mig }
//   feel: By feel steps and tempo per Keys setting, see feel.js (absent until the first By feel round).
//   session: see session.js (practice sessions with active time, device and MIDI delay; newest MAX_SESSIONS kept).
//   stat: see adaptive.js (legacy counters plus ind = independent attempts); attempt: see stats.js (raw log, dep = why it is dependent).
//   mig: [{ from, to, t, log, items, bak }] one entry per schema migration done on this data.
// Each browser (MIDI browser on iPad, Chrome on Fold) keeps its own copy; backup + merge moves progress across.
// Schema 2 (0.15.0): fields this version does not know are kept as they are (a newer version may have written them);
// only prototype-like keys are refused. Version 1 data (and old JSON backups) are migrated on load: see migrateData().

import { cleanFeel, mergeFeel } from './feel.js';
import { depReasons } from './adaptive.js';
import { baseKey } from './tasks.js';

export const SCHEMA = 2;
export const STORAGE_KEY = 'piano.data.v1'; // the key keeps its name; the schema version is data.v
export const DATA_BACKUP_KEY = 'piano.data.v1.pre2'; // the untouched version 1 text, copied once before the first migration
// Item and log keys: a kind, a colon, then no spaces (note:5, chord:major:E♭, pitch:60, prog:C, and kinds a later version adds).
const KEY_RE = /^[a-z][a-z0-9]*:\S{1,60}$/;
const BAD = new Set(['__proto__', 'constructor', 'prototype']);
export const MAX_SESSIONS = 1500; // about 300 KB; the practice-time total is the sum of these, so it covers about a year
export const MAX_LESSONS = 400; // lesson records (number, blocks, results)
const MAX_ROUNDS = 300;
export const MAX_LOG = 3000; // about 1 MB of JSON at most; oldest attempts drop first

export function emptyData() {
  return { v: SCHEMA, items: {}, rounds: [], log: [], sessions: [], lessons: [] };
}

// Version 1 (0.1.0 to 0.14.0) and version 2 are accepted; a newer version is refused (it may mean something else).
export function validBackup(o) {
  return !!o && (o.v === 1 || o.v === SCHEMA) && typeof o.items === 'object' && o.items !== null && !Array.isArray(o.items) &&
    (o.rounds === undefined || Array.isArray(o.rounds)) && (o.log === undefined || Array.isArray(o.log)) &&
    (o.sessions === undefined || Array.isArray(o.sessions));
}

const num = (x) => (Number.isFinite(x) ? x : 0);
// A JSON value copied without prototype-like keys (anything parsed from text is plain data already).
function safe(v, depth = 0) {
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
  if (depth > 12) return undefined;
  if (Array.isArray(v)) return v.map((x) => safe(x, depth + 1));
  const o = {};
  for (const k of Object.keys(v)) if (!BAD.has(k)) { const x = safe(v[k], depth + 1); if (x !== undefined) o[k] = x; }
  return o;
}
// Fields that only a full stats export adds (stats.js); a restore from that file does not store them.
const EXPORT_ONLY = new Set(['format', 'version', 'exportedAt', 'fields', 'engine', 'settings', 'summary', 'days']);
const ITEM_DERIVED = new Set(['label', 'kind', 'accuracy', 'indAccuracy', 'mastery', 'weight']);
const KNOWN = new Set(['v', 'items', 'rounds', 'log', 'sessions', 'lessons', 'feel', 'est', 'mig', 'cut']);

// Known fields checked, unknown fields kept, junk and anything like "__proto__" dropped. The schema version stays as it came.
function clean(o) {
  const data = emptyData();
  data.v = o.v;
  for (const [k, s] of Object.entries(o.items)) {
    if (BAD.has(k) || !KEY_RE.test(k) || !s || typeof s !== 'object' || Array.isArray(s)) continue;
    const conf = {};
    for (const [c, n] of Object.entries(s.conf || {})) if (/^\d+$/.test(c) && num(n) > 0) conf[c] = num(n);
    const rest = {};
    for (const f of Object.keys(s)) if (!BAD.has(f) && !ITEM_DERIVED.has(f) && !['n', 'first', 'err', 'hints', 'streak', 'avg', 'last', 'box', 'conf', 'up', 'ind'].includes(f)) rest[f] = safe(s[f]);
    const ind = s.ind && typeof s.ind === 'object' ? { n: num(s.ind.n), first: num(s.ind.first), last: num(s.ind.last) } : null;
    data.items[k] = {
      ...rest,
      n: num(s.n), first: num(s.first), err: num(s.err), hints: num(s.hints), streak: num(s.streak),
      avg: num(s.avg), last: num(s.last), box: Math.max(0, Math.min(4, num(s.box))), conf, ...(num(s.up) > 0 ? { up: num(s.up) } : {}),
      ...(ind ? { ind } : {}),
    };
  }
  for (const r of o.rounds || []) if (r && Number.isFinite(r.t)) data.rounds.push(safe(r));
  for (const a of o.log || []) if (a && Number.isFinite(a.t) && typeof a.key === 'string' && KEY_RE.test(a.key)) data.log.push(safe(a));
  for (const s of o.sessions || []) if (s && Number.isFinite(s.a) && Number.isFinite(s.b) && s.b >= s.a) data.sessions.push(safe(s));
  if (o.est) data.est = 1; // old activity was already turned into estimated sessions (session.js backfillSessions)
  for (const l of o.lessons || []) if (l && Number.isFinite(l.t) && Number.isFinite(l.n) && Array.isArray(l.blocks)) data.lessons.push(safe(l));
  const feel = cleanFeel(o.feel);
  if (feel) data.feel = feel;
  if (Array.isArray(o.mig)) data.mig = safe(o.mig);
  if (o.cut && Number.isFinite(o.cut.n)) data.cut = { n: o.cut.n, t: num(o.cut.t) };
  for (const k of Object.keys(o)) if (!KNOWN.has(k) && !BAD.has(k) && !EXPORT_ONLY.has(k)) data[k] = safe(o[k]);
  return data;
}

/* ---------- schema 2 migration ---------- */
const SAME_GAP = 30 * 60000; // replay: the previous entry counts as the same round within this time
const RUN_GAP = 3 * 60000; // replay: a stretch of one mode with pauses under this is one round

// dep for every entry of an old log, from what the log holds. Pure; the log must be oldest first.
//   again: the entry says so (again = 1)
//   same:  the previous entry of the same mode had the same item (base) key, less than 30 min before
//   hint:  hints or Listen were used and there was no wrong key (a wrong key with hints: the hint came after it, as the app gives them)
//   teach: the entry sits in a stretch of at least 3 entries of one mode, pauses under 3 min, with fewer than 3 different items
export function replayDeps(log) {
  const out = log.map(() => []);
  let prev = null;
  log.forEach((a, i) => {
    const r = out[i];
    if (a.again) r.push('again');
    if (prev && prev.mode === a.mode && baseKey(prev.key) === baseKey(a.key) && a.t - prev.t < SAME_GAP) r.push('same');
    if (((a.hints || 0) > 0 || (a.listens || 0) > 0) && !(a.errs > 0)) r.push('hint');
    prev = a;
  });
  for (let i = 0; i < log.length;) {
    let j = i + 1;
    while (j < log.length && log[j].mode === log[i].mode && log[j].t - log[j - 1].t < RUN_GAP) j++;
    const keys = new Set(log.slice(i, j).map((a) => baseKey(a.key)));
    if (j - i >= 3 && keys.size < 3) for (let k = i; k < j; k++) out[k].push('teach');
    i = j;
  }
  return out.map((r) => depReasons({ again: r.includes('again'), same: r.includes('same'), hint: r.includes('hint'), teach: r.includes('teach') }));
}

// Version 1 -> 2, in place, on clean data. Additive: no old field changes value.
//   log entries get dep (and mig: 1, the dep was replayed); items get ind from the independent entries of the log
//   (By feel entries never fed items, so they do not here either); lesson records get course: 1.
// Data already at version 2 is returned untouched, so running it twice changes nothing.
export function migrateData(data, now = Date.now(), bak = false) {
  if (data.v === SCHEMA) return data;
  const log = [...data.log].sort((a, b) => a.t - b.t);
  const deps = replayDeps(log);
  const ind = {};
  log.forEach((a, i) => {
    if (deps[i]) a.dep = deps[i];
    a.mig = 1;
    if (deps[i] || a.mode === 'feel' || !data.items[a.key]) return;
    const x = ind[a.key] || (ind[a.key] = { n: 0, first: 0, last: 0 });
    x.n++;
    if (a.first) x.first++;
    x.last = Math.max(x.last, a.t);
  });
  data.log = log;
  for (const [k, s] of Object.entries(data.items)) if (!s.ind) s.ind = ind[k] || { n: 0, first: 0, last: 0 };
  for (const l of data.lessons) if (l.course === undefined) l.course = 1;
  data.v = SCHEMA;
  (data.mig || (data.mig = [])).push({ from: 1, to: SCHEMA, t: now, log: log.length, items: Object.keys(ind).length, bak: bak ? 1 : 0 });
  return data;
}

// Merge a backup into local data. Per item the record with the later `last` wins; rounds are united by timestamp.
// Never deletes anything from `local`. Returns { data, added, updated, kept }.
export function mergeData(local, incoming) {
  const inc = migrateData(clean(incoming));
  const data = { ...local, v: SCHEMA, items: { ...local.items }, rounds: [...(local.rounds || [])], log: [...(local.log || [])], sessions: [...(local.sessions || [])], lessons: [...(local.lessons || [])] };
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
  for (const k of Object.keys(inc)) if (!KNOWN.has(k) && data[k] === undefined) data[k] = inc[k]; // fields of a newer version
  return { data, added, updated, kept };
}

// Backup text for "Copy JSON".
export const toBackup = (data) => JSON.stringify(data);

// Pasted text -> clean data at the current schema (old backups are migrated), or null if it is not a backup.
export function parseBackup(text, now = Date.now()) {
  try {
    const o = JSON.parse(text);
    return validBackup(o) ? migrateData(clean(o), now) : null;
  } catch {
    return null;
  }
}

// storage = window.localStorage (or any object with getItem/setItem). Never throws.
// Version 1 text: copied once, untouched, to DATA_BACKUP_KEY, then migrated and written back. Version 2 only adds fields,
// so even when the copy does not fit (mig.bak = 0) nothing of the old data is lost.
export function loadData(storage, now = Date.now()) {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    const o = JSON.parse(raw);
    if (!validBackup(o)) return emptyData();
    if (o.v === SCHEMA) return clean(o);
    let bak = false;
    try {
      if (storage.getItem(DATA_BACKUP_KEY) === null) storage.setItem(DATA_BACKUP_KEY, raw);
      bak = storage.getItem(DATA_BACKUP_KEY) !== null;
    } catch { /* full: the old text stays under STORAGE_KEY until a save succeeds */ }
    const data = migrateData(clean(o), now, bak);
    if (bak) saveData(storage, data);
    return data;
  } catch {
    return emptyData();
  }
}

// Append one attempt (from attemptEntry in stats.js) to the raw log, keeping the newest MAX_LOG.
export function logAttempt(data, entry) {
  (data.log || (data.log = [])).push(entry);
  if (data.log.length > MAX_LOG) data.log.splice(0, data.log.length - MAX_LOG);
}

// If storage is full, the oldest half of the raw log is dropped and saving is tried again (item stats, ind included,
// stay intact). Never silent: data.cut = { n: entries dropped so far, t: last time } is stored with the data, and
// the return value says what happened: true saved, 'cut' saved after dropping old log entries, false not saved.
export function saveData(storage, data) {
  if (data.rounds.length > MAX_ROUNDS) data.rounds = data.rounds.slice(-MAX_ROUNDS);
  let cut = 0;
  const was = data.cut;
  for (let i = 0; i < 4; i++) {
    try {
      if (cut) data.cut = { n: ((was && was.n) || 0) + cut, t: Date.now() };
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
      return cut ? 'cut' : true;
    } catch {
      if (!data.log || !data.log.length) break;
      const k = Math.floor(data.log.length / 2) || 1;
      data.log = data.log.slice(k);
      cut += k;
    }
  }
  if (cut) { if (was) data.cut = was; else delete data.cut; }
  return false; // quota or private mode: the session still works, progress is not kept
}
