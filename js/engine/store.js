// Progress data: schema, localStorage, backup (JSON text) and merge. Pure except load/save, which take a Storage.
// data = { v: 2, items: { [itemKey]: stat }, rounds: [{ t, kind, n, ok, med, ni, oki }], log: [attempt], sessions: [session], lessons, feel, mig }
//   feel: By feel steps and tempo per Keys setting, see feel.js (absent until the first By feel round).
//   session: see session.js (practice sessions with active time, device and MIDI delay; newest MAX_SESSIONS kept).
//   stat: see adaptive.js (legacy counters plus ind = independent attempts); attempt: see stats.js (raw log, dep = why it is dependent).
//   mig: [{ from, to, t, log, items, bak }] one entry per schema migration done on this data.
// Each browser (MIDI browser on iPad, Chrome on Fold) keeps its own copy; backup + merge moves progress across.
// Schema 2 (0.16.0): fields this version does not know are kept as they are (a newer version may have written them);
// only prototype-like keys are refused. Version 1 data (and old JSON backups) are migrated on load: see migrateData().

import { mergeKc } from './keycourse.js';
import { cleanFeel, mergeFeel } from './feel.js';
import { mergeChf } from './chfeel.js';
import { mergeShift } from './shifts.js';
import { mergeRc } from './rcourse.js';
import { mergeRt, mergeRtap } from './rtplan.js';
import { mergeReadp } from './read.js';
import { mergeSread } from './sread.js';
import { mergeLhm } from './lhmap.js';
import { mergeExplain } from './explain.js';
import { depReasons } from './adaptive.js';
import { baseKey } from './tasks.js';

export const SCHEMA = 2;
export const STORAGE_KEY = 'piano.data.v1'; // the key keeps its name; the schema version is data.v
export const DATA_BACKUP_KEY = 'piano.data.v1.pre2'; // the untouched version 1 text, copied once before the first migration
export const DATA_BAD_KEY = 'piano.data.v1.bad'; // stored text that could not be read (cut, or written by a newer version): kept here, never overwritten by an empty start
// Item and log keys: a kind, a colon, then no spaces (note:5, chord:major:E♭, pitch:60, prog:C, and kinds a later version adds).
const KEY_RE = /^[a-z][a-z0-9]*:\S{1,60}$/;
const BAD = new Set(['__proto__', 'constructor', 'prototype']);
export const MAX_SESSIONS = 1500; // about 300 KB; the practice-time total is the sum of these, so it covers about a year
export const MAX_LESSONS = 400; // lesson records (number, blocks, results)
const MAX_ROUNDS = 300;
// 0.49.0: a stats file carries derived fields next to the stored ones (history.js songExport); they are recomputed on
// every read, so a restore leaves them out (an inferred stage in particular must stay inferred).
const DERIVED = ['sit', 'depth', 'reached', 'empty', 'endRead', 'hintN', 'hintMs', 'ev2'];
function stripDerived(e) {
  const x = { ...e };
  for (const k of DERIVED) delete x[k];
  if (x.stageInferred) delete x.stage;
  delete x.stageInferred;
  if (x.names === 'unknown') delete x.names;
  return x;
}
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
// songs = the song library and song progress of a full stats export: it lives in its own storage key (songprogress.js),
// stored inside the task data it was up to a megabyte of dead weight on every save (code review 2026-12-11).
const EXPORT_ONLY = new Set(['format', 'version', 'exportedAt', 'fields', 'engine', 'settings', 'summary', 'days', 'time', 'songs']);
const ITEM_DERIVED = new Set(['label', 'kind', 'accuracy', 'indAccuracy', 'mastery', 'weight']);
const KNOWN = new Set(['v', 'items', 'rounds', 'log', 'sessions', 'lessons', 'feel', 'est', 'mig', 'cut']);
// merged field by field on Restore (mergeData); on load they are kept as they are, like every field clean() does not know
const MERGED = new Set(['skills', 'harmony', 'pat', 'shift', 'readp', 'sread', 'rc', 'kc', 'explain', 'lhm', 'guide', 'rt', 'rtap', 'flow']);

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
  // The drills' own state (0.18.0 to 0.22.0). Until 0.22.4 a backup's copy was taken only when this device had none at
  // all, and a fresh device already has an empty skills object, so a Restore lost the ladders, tempos and skill states.
  const shift = mergeShift(local.shift, inc.shift);
  if (shift) data.shift = shift;
  const readp = mergeReadp(local.readp, inc.readp);
  if (readp) data.readp = readp;
  const sread = mergeSread(local.sread, inc.sread); // Staff course (0.31.0): the higher help stage per note
  if (sread) data.sread = sread;
  const explain = mergeExplain(local.explain, inc.explain); // terms he has met, language, help level (0.51.0)
  if (explain) data.explain = explain;
  const pat = mergePat(local.pat, inc.pat);
  if (pat) data.pat = pat;
  const rc = mergeRc(local.rc, inc.rc); // rhythm course ladders (0.32.0)
  if (rc) data.rc = rc;
  const skills = mergeSkills(local.skills, inc.skills);
  if (skills) data.skills = skills;
  const harmony = mergeHarmony(local.harmony, inc.harmony);
  if (harmony) data.harmony = harmony;
  const kc = mergeKc(local.kc, inc.kc); // keyboard course levels (0.30.0)
  if (kc) data.kc = kc;
  const lhm = mergeLhm(local.lhm, inc.lhm); // left hand memory (0.51.0)
  if (lhm) data.lhm = lhm;
  const rt = mergeRt(local.rt, inc.rt); // Rhythm Trainer counters per piece:bars:hands (0.69.0)
  if (rt) data.rt = rt;
  const rtap = mergeRtap(local.rtap, inc.rtap); // its last Tap runs (0.69.0)
  if (rtap) data.rtap = rtap;
  const guide = mergeGuide(local.guide, inc.guide); // Guided Learning sittings per piece (0.59.0)
  if (guide) data.guide = guide;
  const flow = mergeFlow(local.flow, inc.flow); // Flow: trainer steps per bar line, hints put off (0.79.0)
  if (flow) data.flow = flow;
  for (const k of Object.keys(inc)) if (!KNOWN.has(k) && !MERGED.has(k) && data[k] === undefined) data[k] = inc[k]; // fields of a newer version
  return { data, added, updated, kept };
}

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
// Two keyed tables: a key only one side has is taken, a key both have goes to pick(mine, theirs).
function mergeTable(a, b, pick) {
  if (!isObj(a) || !isObj(b)) return isObj(a) ? a : isObj(b) ? b : null;
  const out = { ...a };
  for (const [k, y] of Object.entries(b)) { if (BAD.has(k)) continue; out[k] = k in a ? pick(a[k], y) : y; }
  return out;
}
// Flow: s["piece|hands|16>17"] = { step, t, w, ok: [days], ctx }: the record of the later time wins, the days with a good
// try of both are kept. off[key] = until when a hint is put off: the later one.
export function mergeFlow(a, b) {
  if (!isObj(a) || !isObj(b)) return isObj(a) ? a : isObj(b) ? b : null;
  const out = { ...b, ...a };
  const rec = (x, y) => {
    if (!isObj(x) || !isObj(y)) return isObj(x) ? x : y;
    const w = num(y.t) > num(x.t) ? y : x, ok = [...new Set([...(Array.isArray(x.ok) ? x.ok : []), ...(Array.isArray(y.ok) ? y.ok : [])])].sort();
    return ok.length ? { ...w, ok } : w;
  };
  const s = mergeTable(a.s, b.s, rec), off = mergeTable(a.off, b.off, (x, y) => (num(y) > num(x) ? y : x));
  if (s) out.s = s;
  if (off) out.off = off;
  return out;
}
// Rhythm patterns: per pattern the record with more runs (the same count: the later last run).
export const mergePat = (a, b) => mergeTable(a, b, (x, y) => (!isObj(x) ? y : !isObj(y) ? x : num(y.n) > num(x.n) || (num(y.n) === num(x.n) && num(y.last && y.last.t) > num(x.last && x.last.t)) ? y : x));
// Skill states (skills.js: s = I Introduced, P Practiced, R Retained; t = time of the newest evidence, i = first seen):
// a state reached on either device is kept, so of two records the one that is further wins, and of two equally far
// the later one. Only a real step back wins over a higher state: a failed cold check (fail) after the other record's
// last evidence. (The app runs seedSkills on the merged data right after, which can only add.)
const SKILL_RANK = { I: 1, P: 2, R: 3 };
export const mergeSkills = (a, b) => mergeTable(a, b, (x, y) => {
  if (!isObj(x) || !isObj(y)) return isObj(x) ? x : y;
  const at = (o) => num(o.t || o.i), late = at(y) > at(x) ? y : x, early = late === x ? y : x;
  return (SKILL_RANK[late.s] || 0) >= (SKILL_RANK[early.s] || 0) || num(late.fail) > at(early) ? late : early;
});
// Harmony drills: chord steps and Build a chord by the higher step (now), pairs and chains by the later round (t),
// the last changes of a direction by the longer list.
export function mergeHarmony(a, b) {
  if (!isObj(a) || !isObj(b)) return isObj(a) ? a : isObj(b) ? b : null;
  const out = { ...b, ...a };
  const step = (x, y) => (isObj(x) && isObj(y) ? (num(y.now) > num(x.now) || (num(y.now) === num(x.now) && num(y.t) > num(x.t)) ? y : x) : isObj(x) ? x : y);
  // the record played later wins; a Practiced mark (p) of either side is never lost
  const pass = (x, y) => { if (!isObj(x) || !isObj(y)) return isObj(x) ? x : y; const w = num(y.t) > num(x.t) ? y : x, p = Math.max(num(x.p), num(y.p)); return p && !w.p ? { ...w, p } : w; };
  for (const [f, pick] of [['ch', step], ['pairs', pass], ['chains', pass], ['dirs', (x, y) => (Array.isArray(x) && Array.isArray(y) ? (y.length > x.length ? y : x) : Array.isArray(x) ? x : y)]]) {
    const m = mergeTable(a[f], b[f], pick);
    if (m) out[f] = m;
  }
  if (isObj(a.build) || isObj(b.build)) out.build = step(a.build, b.build);
  if (isObj(a.feel) || isObj(b.feel)) out.feel = mergeChf(a.feel, b.feel); // Chords by feel ladder (0.24.0)
  return out;
}

// Backup text for "Copy JSON". extra (0.23.1, Viktor 2026-12-11 "Да"): { songs: { progress, lib }, settings }: the song
// progress (its own storage key, songprogress.js), the imported songs and the settings go along, so a backup restores
// everything. A full stats export carries the same two fields, so it restores the same way.
export const toBackup = (data, extra = null) => JSON.stringify(extra ? { ...data, ...extra } : data);

// The song progress, imported songs and settings of a pasted backup or full stats file (null where it has none).
export function backupExtras(text) {
  try {
    const o = JSON.parse(text);
    if (!validBackup(o)) return null;
    const sg = isObj(o.songs) ? o.songs : {};
    const progress = isObj(sg.progress) && sg.progress.v === 2 && isObj(sg.progress.songs) ? safe(sg.progress) : null;
    const lib = Array.isArray(sg.lib) ? safe(sg.lib).filter((x) => isObj(x) && typeof x.id === 'string') : null;
    const fingers = isObj(sg.fingers) && sg.fingers.v === 1 && isObj(sg.fingers.s) ? safe(sg.fingers) : null; // personal fingering (0.37.0)
    // 0.39.0: the archived attempts of a backup file or a stats file (song runs with raw keys, archive.js)
    const attempts = Array.isArray(sg.attempts) ? safe(sg.attempts).filter((e) => isObj(e) && Number.isFinite(e.t) && typeof e.song === 'string' && typeof e.range === 'string').map(stripDerived) : null;
    const pedal = isObj(sg.pedal) && sg.pedal.v === 1 && isObj(sg.pedal.s) ? safe(sg.pedal) : null; // pedal places per bar (0.89.0)
    return { progress, lib, fingers, pedal, attempts, settings: isObj(o.settings) ? safe(o.settings) : null };
  } catch {
    return null;
  }
}

// Song progress from a backup (schema of songprogress.js). Per song the side with more runs wins its counters and bar
// summaries: both are built from the same runs and cannot be added up. The run log is the union of both (same time and
// song = one run), newest max kept. Nothing newer on this device is lost: a song this device played more stays as it is.
const sumRuns = (o, d = 0) => { if (!o || typeof o !== 'object' || d > 8) return 0; let n = 0; for (const [k, v] of Object.entries(o)) n += k === 'runs' && Number.isFinite(v) ? v : sumRuns(v, d + 1); return n; };
const lastOf = (o, d = 0) => { if (!o || typeof o !== 'object' || d > 8) return 0; let t = 0; for (const [k, v] of Object.entries(o)) t = Math.max(t, k === 'last' && Number.isFinite(v) ? v : lastOf(v, d + 1)); return t; };
export function mergeSongProgress(a, b, max = 2000) {
  if (!isObj(b) || !isObj(b.songs)) return { prog: a, songs: 0, runs: 0 };
  const out = { ...a, songs: { ...(a.songs || {}) } };
  let songs = 0;
  for (const [id, y] of Object.entries(b.songs)) {
    if (BAD.has(id) || !isObj(y)) continue;
    const x = out.songs[id];
    const take = !isObj(x) || sumRuns(y) > sumRuns(x) || (sumRuns(y) === sumRuns(x) && lastOf(y) > lastOf(x));
    if (take && JSON.stringify(x) !== JSON.stringify(y)) { out.songs[id] = { ...y, bars: isObj(y.bars) ? y.bars : {} }; songs++; }
  }
  const seen = new Set((a.log || []).map((e) => e.t + '|' + e.song));
  const add = (Array.isArray(b.log) ? b.log : []).filter((e) => isObj(e) && Number.isFinite(e.t) && !seen.has(e.t + '|' + e.song));
  out.log = [...(a.log || []), ...add].sort((p, q) => p.t - q.t).slice(-max);
  return { prog: out, songs, runs: add.length };
}

// Imported songs: union by id, a song this device has stays as it is.
export function mergeLib(a = [], b = []) {
  const have = new Set(a.map((x) => x.id));
  const add = (b || []).filter((x) => isObj(x) && !have.has(x.id));
  return { lib: [...a, ...add], added: add.length };
}

// Settings from a backup: they replace this device's, except what belongs to this device (MIDI ports, the measured
// key delay, the piano metronome link). Returns the new settings object.
export const DEVICE_SETTINGS = ['midiIn', 'midiOut', 'lat', 'pianoMetro'];
export function mergeSettings(local, inc) {
  if (!isObj(inc)) return local;
  const deep = (x, y) => { const o = { ...x }; for (const k of Object.keys(y)) if (!BAD.has(k)) o[k] = isObj(x[k]) && isObj(y[k]) ? deep(x[k], y[k]) : y[k]; return o; };
  const out = deep(local, inc);
  for (const k of DEVICE_SETTINGS) { if (k in local) out[k] = local[k]; else delete out[k]; }
  return out;
}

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
    let o = null;
    try { o = JSON.parse(raw); } catch { /* cut or not JSON: handled as unreadable below */ }
    if (!validBackup(o)) {
      // Text that is there but cannot be read (cut JSON, written by a newer version after a rollback, a wrong field
      // type): the app starts empty and its first save would overwrite that text for good, so it is copied aside
      // first (the newest unreadable text wins; no screen shows it yet, it is there for a rescue by hand).
      if (typeof raw === 'string' && raw.length > 2) { try { storage.setItem(DATA_BAD_KEY, raw); } catch { /* full: nothing more to do */ } }
      return emptyData();
    }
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
  const was = data.cut, full = data.log;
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
  // nothing was stored: the log in memory stays whole (until 0.22.4 it stayed cut to a sixteenth, and the next save
  // that fitted stored that short log without a cut note)
  if (cut) { data.log = full; if (was) data.cut = was; else delete data.cut; }
  return false; // quota or private mode: the session still works, progress is not kept
}

// data.guide = { <songId>: { days: { <day>: { blocks: [...] } }, last } }. Restore: every block of both devices, once
// (same time, kind and bars), per day; the later `last` wins; any other field stays as this device has it.
export function mergeGuide(a, b) {
  if (!isObj(a)) return isObj(b) ? b : null;
  if (!isObj(b)) return a;
  const out = { ...a };
  for (const [id, y] of Object.entries(b)) {
    if (BAD.has(id) || !isObj(y)) continue;
    const x = out[id];
    if (!isObj(x)) { out[id] = y; continue; }
    const days = { ...(isObj(x.days) ? x.days : {}) };
    for (const [d, v] of Object.entries(isObj(y.days) ? y.days : {})) {
      if (BAD.has(d) || !isObj(v) || !Array.isArray(v.blocks)) continue;
      const cur = isObj(days[d]) && Array.isArray(days[d].blocks) ? days[d].blocks : [];
      const key = (q) => [q.t, q.kind, q.from, q.to].join('|');
      const seen = new Set(cur.map(key));
      const add = v.blocks.filter((q) => isObj(q) && Number.isFinite(q.t) && !seen.has(key(q)));
      days[d] = { ...(isObj(days[d]) ? days[d] : {}), blocks: [...cur, ...add].sort((p, q) => p.t - q.t) };
    }
    out[id] = { ...x, days, last: Math.max(+x.last || 0, +y.last || 0) };
  }
  return out;
}
