// Attempt archive (plan "Learn vs Perform", stage W2-D): every song attempt in full, raw keys included, in IndexedDB.
//
// localStorage (songprogress.js, key piano.songs.v1) keeps what the app reads at once: the summaries and the newest
// MAX_RUNS runs, whose raw keys are thinned past SONG_BUDGET. The archive keeps every run as it was logged, append only:
// nothing in it is thinned, trimmed or rewritten except by a newer copy of the same attempt (same id) that adds fields.
// A thinned copy never replaces the raw keys the archive holds.
//
//   openArchive(indexedDB)   -> Promise<archive | null> (null: no IndexedDB here; the app keeps working as before)
//   memoryArchive()          the same interface over a Map (tests, and the fallback nothing depends on)
//   archive.put(entries)     -> { added, updated, addedIds }  (by id; raw keys are never lost to a thinned copy; the
//                            entries are copied when put is called, so changing them afterwards changes nothing)
//   archive.all({ since, until, song }) -> entries, oldest first (until exclusive)
//   archive.getMany(ids)     -> entries of those ids that it holds (backup sync: the days of new tries)
//   archive.ids()            -> Set of ids;  archive.count();  archive.del(ids);  archive.getKV(k) / setKV(k, v)
//   archive.scanKV(prefix)   -> [[key, value]] of the kv pairs whose key starts with prefix;  setKVs([[k, v], ...])
//   historyOf(archived, log) the full history: archive and log joined by id, the log's fields win, raw keys restored
//   liveHistory()            the same history kept in memory for the screens that judge bars (map, lessons, joins)
//   lostTries(archived, log, foreign) tries the archive holds and the stored text lost (the app was killed before the save)
//
// Database piano.archive v1: store `attempts` (keyPath id, indexes t and song), store `kv` (backups of whole texts).

import { attemptId } from './attempts.js';

export const ARC_DB = 'piano.archive';
export const ARC_VERSION = 1;
export const ARC_STORE = 'attempts';
export const ARC_KV = 'kv';

const hasKeys = (e) => !!e && Array.isArray(e.keys) && e.keys.length > 0;
const plain = (o) => JSON.parse(JSON.stringify(o));
const withId = (e) => (e.id ? e : { ...e, id: attemptId(e) });
const snap = (entries) => (entries || []).filter(Boolean).map((e) => plain(withId(e)));

// The archived copy of one attempt after a newer copy arrives: the newer fields win, but raw keys and per-note
// offsets the archive holds stay when the newer copy lost them (thinned). The marks of a thinned copy are left out.
export function mergeArc(old, e) {
  if (!old) { const x = { ...e }; if (hasKeys(x)) { delete x.thin; delete x.nk; } delete x.ak; return x; }
  const x = { ...old, ...e };
  if (!hasKeys(e) && hasKeys(old)) { x.keys = old.keys; if (old.dev) x.dev = old.dev; }
  if (hasKeys(x)) { delete x.thin; delete x.nk; }
  delete x.ak;
  return x;
}

// Full history: archived attempts joined with the log by id (old runs without an id: time + range + hands). The log's
// copy wins its fields (it may be newer), the archive gives back raw keys that the log thinned. Oldest first.
export function historyOf(archived = [], log = []) {
  const m = new Map();
  for (const a of archived) if (a && a.id) m.set(a.id, a);
  for (const e of log) {
    if (!e) continue;
    const id = attemptId(e);
    m.set(id, m.has(id) ? mergeArc(m.get(id), { ...e, id }) : e);
  }
  return [...m.values()].sort((a, b) => (a.t || 0) - (b.t || 0));
}

// Log entries the archive does not have yet (by id). have = Set of archived ids.
export const pendingFor = (log, have) => (log || []).filter((e) => e && !have.has(attemptId(e)));

// The history the screens read (map, lessons, joins): the archived attempts, read once, joined with the phone log. The log
// keeps only the newest MAX_RUNS tries and thins their raw keys, so a screen that reads the log alone forgets bars he knows.
// read(log) returns the same array until something changes (add, drop, touch, or the log got longer), oldest first. A log
// entry that still has its keys is returned as itself (later changes to it are seen); a thinned one gets its keys back.
export function liveHistory() {
  const rows = new Map(); // id -> archived copy
  const joined = new WeakMap(); // thinned log entry -> { a, x }
  let rev = 0, last = null;
  const touch = () => { rev++; };
  const copy = (e) => ({ ...e, id: attemptId(e) });
  return {
    get rev() { return rev; },
    get size() { return rows.size; },
    // Copies are taken when called (thinLog later replaces e.keys, the copy keeps the old array).
    add(entries) { for (const e of entries || []) if (e) { const x = copy(e); rows.set(x.id, mergeArc(rows.get(x.id), x)); } touch(); },
    // The first read of the archive: what was added while it was being read is the newer copy and wins.
    load(entries) { for (const e of entries || []) if (e) { const x = copy(e), now = rows.get(x.id); rows.set(x.id, now ? mergeArc(x, now) : x); } touch(); },
    drop(ids) { for (const id of ids || []) rows.delete(id); touch(); },
    touch,
    read(log = []) {
      if (!rows.size) return log;
      if (last && last.log === log && last.n === log.length && last.end === log[log.length - 1] && last.rev === rev) return last.list;
      const seen = new Set(), list = [];
      for (const e of log) {
        if (!e) continue;
        const id = attemptId(e), a = rows.get(id);
        seen.add(id);
        if (hasKeys(e) || !hasKeys(a)) { list.push(e); continue; }
        let j = joined.get(e);
        if (!j || j.a !== a) joined.set(e, (j = { a, x: mergeArc(a, { ...e, id }) }));
        list.push(j.x);
      }
      for (const [id, a] of rows) if (!seen.has(id)) list.push(a);
      list.sort((x, y) => (x.t || 0) - (y.t || 0));
      last = { log, n: log.length, end: log[log.length - 1], rev, list };
      return list;
    },
  };
}

// localStorage reaches the disk later than the archive: after a crash or a dead battery the app starts from an older text.
// The lost tries are those the archive holds, newer than the newest own try of that text, that are not in it. foreign = ids
// of tries pulled from another device (they arrive with that device's progress, not through this).
export function lostTries(archived, log, foreign = new Set()) {
  const have = new Set();
  let newest = 0;
  for (const e of log || []) if (e) { const id = attemptId(e); have.add(id); if (!foreign.has(id)) newest = Math.max(newest, e.t || 0); }
  return (archived || []).filter((e) => e && (e.t || 0) > newest && !have.has(attemptId(e)) && !foreign.has(attemptId(e))).sort((a, b) => (a.t || 0) - (b.t || 0));
}

// In memory, for tests. Same interface as the IndexedDB archive.
export function memoryArchive() {
  const m = new Map(), kv = new Map();
  return {
    kind: 'memory',
    async put(entries) {
      const list = snap(entries);
      let added = 0, updated = 0;
      const addedIds = [];
      for (const e of list) {
        const old = m.get(e.id), x = plain(mergeArc(old, e));
        if (!old) { added++; addedIds.push(e.id); } else if (JSON.stringify(old) !== JSON.stringify(x)) updated++; else continue;
        m.set(e.id, x);
      }
      return { added, updated, addedIds };
    },
    async all({ since = 0, until = Infinity, song = null } = {}) { return [...m.values()].filter((e) => (e.t || 0) >= since && (e.t || 0) < until && (!song || e.song === song)).sort((a, b) => (a.t || 0) - (b.t || 0)).map(plain); },
    async getMany(ids) { return [...(ids || [])].filter((id) => m.has(id)).map((id) => plain(m.get(id))); },
    async ids() { return new Set(m.keys()); },
    async count() { return m.size; },
    async del(ids) { let n = 0; for (const id of ids || []) if (m.delete(id)) n++; return n; },
    async getKV(k) { return kv.has(k) ? kv.get(k) : null; },
    async setKV(k, v) { kv.set(k, v); return true; },
    async scanKV(prefix) { return [...kv].filter(([k]) => k.startsWith(prefix)); },
    async setKVs(pairs) { for (const [k, v] of pairs || []) kv.set(k, v); return true; },
  };
}

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('abort')); });

// IndexedDB. Resolves null when there is none, it is blocked (private mode, an old browser) or opening fails.
export function openArchive(idb = typeof indexedDB !== 'undefined' ? indexedDB : null, IDBKeyRange0 = typeof IDBKeyRange !== 'undefined' ? IDBKeyRange : null) {
  return new Promise((resolve) => {
    if (!idb) { resolve(null); return; }
    let r;
    try { r = idb.open(ARC_DB, ARC_VERSION); } catch (_) { resolve(null); return; }
    const tm = setTimeout(() => resolve(null), 8000); // never hold the app on a stuck open
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(ARC_STORE)) { const s = db.createObjectStore(ARC_STORE, { keyPath: 'id' }); s.createIndex('t', 't'); s.createIndex('song', 'song'); }
      if (!db.objectStoreNames.contains(ARC_KV)) db.createObjectStore(ARC_KV);
    };
    r.onsuccess = () => { clearTimeout(tm); resolve(idbArchive(r.result, IDBKeyRange0)); };
    r.onerror = () => { clearTimeout(tm); resolve(null); };
    r.onblocked = () => { clearTimeout(tm); resolve(null); };
  });
}

function idbArchive(db, KR) {
  const st = (mode, name = ARC_STORE) => { const tx = db.transaction(name, mode); return { tx, s: tx.objectStore(name) }; };
  return {
    kind: 'idb',
    async put(entries) {
      const list = snap(entries);
      if (!list.length) return { added: 0, updated: 0, addedIds: [] };
      const { tx, s } = st('readwrite');
      let added = 0, updated = 0;
      const addedIds = [];
      for (const e of list) {
        const g = s.get(e.id);
        g.onsuccess = () => {
          const old = g.result, x = plain(mergeArc(old, e));
          if (old && JSON.stringify(old) === JSON.stringify(x)) return;
          if (old) updated++; else { added++; addedIds.push(e.id); }
          s.put(x);
        };
      }
      await done(tx);
      return { added, updated, addedIds };
    },
    async all({ since = 0, until = Infinity, song = null } = {}) {
      const { s } = st('readonly');
      const range = !KR ? null : since && until < Infinity ? KR.bound(since, until, false, true) : since ? KR.lowerBound(since) : until < Infinity ? KR.upperBound(until, true) : null;
      const out = await req(range ? s.index('t').getAll(range) : s.getAll());
      return out.filter((e) => (e.t || 0) >= since && (e.t || 0) < until && (!song || e.song === song)).sort((a, b) => (a.t || 0) - (b.t || 0));
    },
    async getMany(ids) {
      const { tx, s } = st('readonly');
      const out = [];
      for (const id of ids || []) { const g = s.get(id); g.onsuccess = () => { if (g.result) out.push(g.result); }; }
      await done(tx);
      return out;
    },
    async ids() { const { s } = st('readonly'); return new Set(await req(s.getAllKeys())); },
    async count() { const { s } = st('readonly'); return req(s.count()); },
    async del(ids) { const { tx, s } = st('readwrite'); let n = 0; for (const id of ids || []) { s.delete(id); n++; } await done(tx); return n; },
    async getKV(k) { const { s } = st('readonly', ARC_KV); const v = await req(s.get(k)); return v == null ? null : v; },
    async setKV(k, v) { const { tx, s } = st('readwrite', ARC_KV); s.put(v, k); await done(tx); return true; },
    async scanKV(prefix) {
      const { s } = st('readonly', ARC_KV), range = KR ? KR.bound(prefix, prefix + '\uffff') : null;
      const [keys, vals] = await Promise.all([req(s.getAllKeys(range)), req(s.getAll(range))]);
      return keys.map((k, i) => [k, vals[i]]).filter(([k]) => String(k).startsWith(prefix));
    },
    async setKVs(pairs) { const { tx, s } = st('readwrite', ARC_KV); for (const [k, v] of pairs || []) s.put(v, k); await done(tx); return true; },
  };
}
