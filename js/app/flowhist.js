// js/app/flowhist.js: the Flow record of every stored try (0.79.0, engine flowstats.js). Old tries are read again from
// their raw keys, never rewritten: the records live apart, in the archive (IndexedDB kv 'flow:<engine v>:<try id>'), and
// are computed once, newest first, in a worker, only while nothing is being played. Without IndexedDB they are computed
// again in each session; without a worker, in small slices between frames.
import * as E from '../engine/index.js';
import { S, arc, findSong, histHooks, histReady, songLog } from './store.js';
import { BUSY } from './today.js';
import { armed, running } from './songcore.js';

const PREFIX = 'flow:' + E.FLOW.v + ':', BATCH = 20, SLICE_MS = 8, WAIT_MS = 4000;
const records = new Map(); // try id -> record

// maxMain = the longest the main thread was held by one step here (ms); since = the oldest try with a record
export const flowInfo = { state: 'idle', done: 0, computed: 0, maxMain: 0, worker: null };

let cacheRead = false, job = null, again = false, tm = 0, wanted = 0, worker = null, seq = 0, noWorker = false;
const sent = new Set(), waiting = new Map();

const has = (e) => !!e && Array.isArray(e.keys) && e.keys.length > 0 && typeof e.range === 'string';
const step = (fn) => { const t = performance.now(), r = fn(); flowInfo.maxMain = Math.max(flowInfo.maxMain, performance.now() - t); return r; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// a run is going (or armed), or a drill screen is open: wait, unless someone asked for the records now
const busy = () => !wanted && (S.screen === 'song' ? !!(S.sp && (S.sp.live || running(S.sp) || armed(S.sp))) : BUSY.includes(S.screen));

function startWorker() {
  if (worker || noWorker || typeof Worker === 'undefined') return worker;
  try {
    worker = new Worker(new URL('./flowworker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (ev) => { const w = waiting.get(ev.data.n); if (w) { waiting.delete(ev.data.n); w(ev.data.out); } };
    worker.onerror = (ev) => { // an old browser, or the script could not load: the slices below do the work
      if (ev && ev.preventDefault) ev.preventDefault();
      noWorker = true; worker = null; sent.clear(); flowInfo.worker = false;
      for (const w of waiting.values()) w(null);
      waiting.clear();
    };
    flowInfo.worker = true;
  } catch (_) { noWorker = true; flowInfo.worker = false; }
  return worker;
}

const copyOf = (o) => JSON.parse(JSON.stringify(o));

function inWorker(rows) {
  const w = startWorker();
  if (!w) return null;
  return step(() => {
    const songs = [];
    for (const id of new Set(rows.map((e) => e.song))) if (!sent.has(id)) { const s = findSong(id); songs.push([id, s ? copyOf(s) : null]); sent.add(id); }
    const n = ++seq, p = new Promise((r) => waiting.set(n, r));
    w.postMessage({ n, songs, rows });
    return p;
  });
}

async function inSlices(rows) {
  const out = [];
  let t = performance.now();
  for (const e of rows) {
    if (performance.now() - t > SLICE_MS) { await sleep(16); while (busy()) await sleep(WAIT_MS); t = performance.now(); }
    out.push(step(() => { try { return E.flowRec(e, findSong(e.song)); } catch (_) { return null; } }));
  }
  return out;
}

// The tries of the history whose record is missing or was made from fewer keys, newest first. A piece the app does not
// have (yet) is left for later: it may arrive with a sync or a Restore.
const todo = () => step(() => {
  const known = new Map(), here = (id) => { if (!known.has(id)) known.set(id, !!findSong(id)); return known.get(id); };
  return songLog().filter((e) => { if (!has(e)) return false; const r = records.get(E.attemptId(e)); return (!r || r.sig !== E.flowSig(e)) && here(e.song); }).reverse();
});

async function run() {
  await histReady;
  if (!cacheRead) {
    cacheRead = true;
    try { if (arc) for (const [, r] of await arc.scanKV(PREFIX)) if (r && r.id) records.set(r.id, r); } catch (_) { /* computed again */ }
  }
  flowInfo.state = 'working';
  sent.clear(); // a piece may have been imported again since the last round
  for (let list = todo(), at = 0; at < list.length; at += BATCH) {
    while (busy()) await sleep(WAIT_MS);
    const rows = list.slice(at, at + BATCH);
    const out = (await inWorker(rows)) || (await inSlices(rows));
    const pairs = [];
    // "nothing to read" is kept for this session only: the piece may come back as it was
    step(() => out.forEach((r) => { if (!r) return; records.set(r.id, r); if (!r.skip) pairs.push([PREFIX + r.id, r]); flowInfo.computed++; }));
    try { if (arc && pairs.length) await arc.setKVs(pairs); } catch (_) { /* kept in memory for this session */ }
    await sleep(wanted ? 0 : 30);
  }
  flowInfo.done = records.size;
  flowInfo.state = 'idle';
}

// One round at a time; tries that came while it ran get one more round.
function start() {
  if (job) { again = true; return job; }
  job = run().catch((err) => { flowInfo.state = 'error'; console.warn('flow history', err); }).finally(() => { job = null; if (again) { again = false; flowKick(); } });
  return job;
}

// Tries were stored or arrived: catch up in a moment (at once when someone is waiting for the records).
export function flowKick(ms = WAIT_MS) {
  clearTimeout(tm);
  tm = setTimeout(() => { if (busy()) flowKick(); else start(); }, ms);
}

// The records already computed, without waiting (the lesson planner).
export const flowKnown = () => songLog().filter(has).map((e) => records.get(E.attemptId(e))).filter(Boolean);

// Every record of the tries the history has now, the missing ones computed first. For screens that show them and export.
export async function flowRecords() {
  wanted++;
  try {
    if (job) await job;
    await start();
  } finally { wanted--; }
  return songLog().filter(has).map((e) => records.get(E.attemptId(e))).filter(Boolean);
}

histHooks.push(() => flowKick());
histReady.then(() => flowKick(1500));
