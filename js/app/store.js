// js/app/store.js: Storage, the attempt archive and the shared state: cfg, data, prog, library, fingering.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import { SHCHEDRYK } from '../songs/shchedryk.js';
import { NUVOLE } from '../songs/nuvole.js';
import { LESSON_SONGS, WARMUPS, DRILLS, CIRCLE } from '../songs/lessonsongs.js';
import * as V from '../views.js';
import { ST } from './state.js';

export const $ = (id) => document.getElementById(id);

export const appEl = $('app');


/* ---------- storage ---------- */
export const SKEY = 'piano.settings';

export const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };

// 0.50.3: a failed save is said (settings, fingering, songs), at most once in 30 s: it used to be swallowed without a word.
let writeSaid = 0;

export const write = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) {
    const t = Date.now();
    if (t - writeSaid > 30000) { writeSaid = t; try { toast('Storage is full or blocked: this change was not saved'); } catch (_e) { /* the screen is not up yet */ } }
    return false;
  }
};

const DEFAULTS = { metro: { sound: 'beep', sub: 'auto', cin: 'auto', src: 'phone', vol: { click: 1, sub: 0.6, voice: 1, rh: 1, lh: 1 } }, guide: { len: 30, type: 'normal' }, theme: 'graphite', lesLen: 20, lesKind: 'full', autoNext: true, breakOffer: true, round: 20, window: 250, blackNames: 'both', lastKind: 'note', read: { clef: 'Auto', len: 20, input: 'Course', plen: 10 }, notes: { keys: 'White', octave: 'Any', span: 'wide', prompt: 'Letter', hands: 'One', mode: 'classic', zone: 'all', len: '20' }, feel: { keys: 'White', kind: 'notes' }, rhythm: { src: 'course', drop: 'drop', sub: 'on' }, intervals: { max: 7, dir: 'Up', prompt: 'Name' }, chords: { major: true, minor: true, dom7: true, mode: 'Single' }, sesDone: 0, midiIn: null, midiOut: null, pianoMetro: false, mainSong: '', rec: { mode: 'off', q: 'high', full: true, keep: 30, weekly: true, lim: 10, when: 'ask' }, flow: { on: false, mode: 'free', loop: false, guide: { click: true, accent: true, eighth: true, voice: true, piano: false, hand: 'B', beats: true, cin: 1, vol: 0.4 }, bpm: {} }, song: { hands: 'R', hide: false, metro: false, mode: 'notes', tempo: {}, solid: 3, lview: 'staff', cview: 'staff', view: 'staff', guides: true } };

const mergeDeep = (a, b) => { const o = { ...a }; for (const k in b) o[k] = a[k] && typeof a[k] === 'object' && b[k] && typeof b[k] === 'object' ? mergeDeep(a[k], b[k]) : b[k]; return o; };

// 0.50.3: the stored texts as they were when the page opened (before any migration of this version), for the automatic copy
export const LIB_KEY = 'piano.songs.lib';

let bootRaw = {};

for (const k of [E.STORAGE_KEY, E.SONG_KEY, SKEY, E.FINGERS_KEY, E.PEDAL_KEY, LIB_KEY]) { try { const v = localStorage.getItem(k); if (v != null) bootRaw[k] = v; } catch (_) { /* blocked */ } }

export const cfg = mergeDeep(DEFAULTS, read(SKEY, {}));

ST.data = E.emptyData();

try { ST.data = E.loadData(localStorage); } catch (_) { /* storage blocked: run without saving */ }

export const saveCfg = () => write(SKEY, cfg);

export const replaceCfg = (o) => { for (const k of Object.keys(cfg)) delete cfg[k]; Object.assign(cfg, mergeDeep(DEFAULTS, o)); }; // cfg is const: changed in place

if (cfg.song.hints !== undefined) { cfg.song.hide = cfg.song.hints === 2; delete cfg.song.hints; } // 0.2.0 had a 3-step hint setting

delete cfg.song.rhythm; // 0.2.x toggle of the hold check in wait mode; 0.5.0 has the modes Notes and Rhythm instead

// 0.26.0 Songs on the staff (Viktor 2026-12-11, "Строить, по умолчанию Staff"): Rhythm's stored Timeline becomes Staff once; Blank stays
if (!cfg.song.sv) { if (cfg.song.view !== 'blank') cfg.song.view = 'staff'; cfg.song.sv = 1; }

// 0.49.1 (Viktor 2026-12-14, "Я просил чтобы ноты по дефолту были а не таймлайн"): the 0.26.0 migration forgot Learn: a stored Timeline in Learn (lview) becomes Staff once; his own toggle sticks after that
if (!cfg.song.sv2) { if (cfg.song.lview === 'tl') cfg.song.lview = 'staff'; cfg.song.sv2 = 1; }

// 0.29.0 Shchedryk = Viktor's MIDI arrangement (quarter 84, not 120): the tempo and left-hand pattern set for the old
// arrangement move with its runs to `shchedryk-v1` (songprogress retireOldShchedryk), once
if (!cfg.song.shch2) { for (const o of [cfg.song.tempo, cfg.song.lh]) if (o) for (const k of Object.keys(o)) if (k === 'shchedryk' || k.startsWith('shchedryk~')) { o[E.RETIRED_SHCH + k.slice(9)] = o[k]; delete o[k]; } cfg.song.shch2 = 1; }

// 0.32.0 rhythm course: Practice › Rhythm opens on Course once where it was on the old default, Basics
if (!cfg.rhythm.rc0) { if (cfg.rhythm.src === 'basics') cfg.rhythm.src = 'course'; cfg.rhythm.rc0 = 1; } // a source picked on purpose (Shchedryk, Random) stays

// 0.31.0 Staff course: Practice › Read notes opens on the Course once; Piano and Buttons stay one tap away
if (!cfg.read.c30) { cfg.read.input = 'Course'; cfg.read.c30 = 1; }

if (cfg.intervals.max === 3) cfg.intervals.max = 4; else if (cfg.intervals.max === 5) cfg.intervals.max = 7; // the choice is by interval name now

/* songs: built-in + imported (own key), practice progress (own key) */
[SHCHEDRYK, NUVOLE, ...LESSON_SONGS, ...WARMUPS, ...DRILLS, ...CIRCLE].forEach((s) => { s.builtin = true; });

NUVOLE.songOnly = true; // 2026-12-15: only in Songs for learning on his own; never in Today, sessions, the skill map, the generator or the path

ST.lib = read(LIB_KEY, []).filter((x) => E.validSong(x)).map(E.fingerSong); // songs imported before 0.27.1 have no fingers

export const realSongs = () => [SHCHEDRYK, NUVOLE, ...LESSON_SONGS.filter((s) => !s.alias), ...ST.lib]; // what the Songs screen lists

export const planSongs = () => allSongs().filter((s) => !s.songOnly || s.id === cfg.mainSong); // what lessons, sessions, the skill map and the path may use; a "Songs only" piece he made his main piece is one of them (0.55.0)

export const allSongs = () => [...realSongs(), ...LESSON_SONGS.filter((s) => s.alias), ...WARMUPS, ...CIRCLE, ...DRILLS]; // plus the old "· chords" songs, warm-ups and lesson drills, which open in the same player

// A song by id, with its left-hand pattern (0.20.0, accomp.js): 'ode~chord1' = Ode with Chord on beat 1; a piece with
// patterns opens with the pattern picked for it (cfg.song.lh); the old 'ode2' / 'jingle2' open their piece with that pattern.
const lhPick = (id) => (cfg.song.lh || {})[id];

// Personal fingering (0.37.0, fingers.js): its own key; put on every song the player opens (n.pf, never stored in the
// song itself). A change resets no progress: MIDI cannot tell the finger, so fingers are not part of any statistic.
ST.fp = (() => { const v = read(E.FINGERS_KEY, null); return E.validFingers(v) ? v : E.emptyFingers(); })();

export const saveFp = () => write(E.FINGERS_KEY, ST.fp);

export const fpOn = (s) => E.applyFingers(ST.fp, s);

// Optional pedal practice (0.89.0, pedal.js): his own places per bar, their own key, like the fingering.
ST.pe = (() => { const v = read(E.PEDAL_KEY, null); return E.validPedalEdits(v) ? v : E.emptyPedalEdits(); })();

export const savePe = () => { ST.peRev = (ST.peRev || 0) + 1; return write(E.PEDAL_KEY, ST.pe); };

export function findSong(id) {
  if (id == null) return null;
  const [b, p] = String(id).split('~');
  const s = allSongs().find((x) => x.id === b);
  if (!s) return null;
  if (s.alias) { const base = allSongs().find((x) => x.id === s.alias.base); return fpOn(base ? E.withPattern(base, s.alias.pat) : s); }
  return fpOn(E.hasPatterns(s) ? E.withPattern(s, p || lhPick(b) || s.lhp.pat0) : s);
}

allSongs().forEach(fpOn);

const barsOf = (id) => { const s = findSong(id); return s ? E.bars(s) : null; };

ST.prog = E.emptyProgress();

try { ST.prog = E.loadProgress(localStorage, barsOf); } catch (_) { /* storage blocked */ } // schema 1 is migrated to 2 here (backup copy kept)

// 0.63.0 Nuvole Bianche = Viktor's score MIDI (12/8, 102 bars): loadProgress moved the old piece's runs to
// `nuvole-bianche-v1` (songprogress retireOldNuvole, prog.ret.nuvole); its Guided sittings, left hand memory record, tempo
// and pattern setting follow them here, once (ret.nuvole.data). The archive's attempts follow in arcBoot.
if (ST.prog.ret && ST.prog.ret.nuvole && !ST.prog.ret.nuvole.data) {
  try {
    const n = E.retireSongData(ST.data, 'nuvole-bianche', E.RETIRED_NUV) + E.retireSongCfg(cfg.song, 'nuvole-bianche', E.RETIRED_NUV);
    if (n) { E.saveData(localStorage, ST.data); write(SKEY, cfg); }
    ST.prog.ret.nuvole.data = 1;
    E.saveProgress(localStorage, ST.prog);
  } catch (_) { /* storage blocked: the next start does it */ }
}

// 0.50.3: a stale window (the other one saved after this one loaded) takes in what the other stored BEFORE it saves, and the
// flag is cleared only after that merge worked; when the merge cannot be done nothing is saved (the other copy is kept).
const mergeStoredProg = () => {
  try {
    const raw = localStorage.getItem(E.SONG_KEY);
    if (raw == null || raw === '') return true;
    const o = JSON.parse(raw);
    if (!o || typeof o.songs !== 'object' || o.songs === null) return false;
    if (!(o.up >= 3)) E.retireOldNuvole(o); // a window still on 0.62.x saved: its old Nuvole Bianche runs join nuvole-bianche-v1
    ST.prog = E.mergeSongProgress(ST.prog, o, E.MAX_RUNS).prog;
    for (const sg of Object.values(ST.prog.songs)) if (sg && !sg.bars) sg.bars = {};
    return true;
  } catch (_) { return false; }
};

export const saveProg = () => {
  let merged = true;
  if (ST.stale) { merged = mergeStoredProg(); if (merged) merged = mergeStored(); }
  if (!merged) { toast('Another window of the app saved progress and it could not be read: nothing was saved here'); return; }
  if (!E.saveProgress(localStorage, ST.prog, arcKept)) toast('Storage is full: progress was not saved'); else ST.stale = false;
  archivePending();
  hist.touch(); // a new try, or old ones thinned or merged: the readers join the history again
  histHooks.forEach((f) => f());
};

/* ---------- attempt archive (0.39.0, plan "Learn vs Perform" W2-D) ----------
   Every song attempt, raw keys included, goes to IndexedDB (archive.js); localStorage keeps the summaries and the
   newest runs, whose keys are thinned past the budget, archived ones first (ak: 1 = the keys are in the archive).
   Without IndexedDB the app works as before (newest 2000 runs) and Settings says so. */
export let arc = null; // archive handle, null while opening or when this browser has none

export const arcIds = new Set(); // ids of the attempts the archive holds

export const arcInfo = { state: 'opening', n: 0, persisted: null, mig: null };

/* One reader for the map, the lessons and the joins: the archive (read once) joined with the phone log, so a bar he learned
   stays learned after its tries left the log. Until the archive is read, the log alone. Never written back to storage. */
export const hist = E.liveHistory();
export const songLog = () => hist.read(ST.prog.log || []);
export const histKey = () => { const l = ST.prog.log || [], e = l[l.length - 1]; return hist.rev + ':' + l.length + (e ? ':' + e.t : ''); };
let histDone = null;
export const histReady = new Promise((r) => { histDone = r; });
export let histLoaded = false;
const histRead = () => { if (histLoaded) return; histLoaded = true; histDone(); };
// Every write to the archive (new tries, restore, sync, undo) also reaches the history in memory.
// Called whenever tries are stored or arrive (a run, a Restore, a sync pull): the Flow records catch up.
export const histHooks = [];
const keepHist = (a) => a && { ...a, put: (list) => { hist.add(list); histHooks.forEach((f) => f()); return a.put(list); }, del: (ids) => { hist.drop(ids); return a.del(ids); } };

function arcKept(e) { return !!arc && arcIds.has(E.attemptId(e)); }

function archivePending() {
  if (!arc) return;
  const list = E.pendingFor(ST.prog.log, arcIds);
  if (!list.length) return;
  for (const e of list) if (!e.id) e.id = E.attemptId(e);
  list.forEach((e) => arcIds.add(e.id)); // put copies them now: a thinning before it finishes cannot drop their keys
  arc.put(list).then(() => { arcInfo.n = arcIds.size; }).catch(() => { list.forEach((e) => arcIds.delete(e.id)); });
}

// Automatic copy (0.50.3): the last 5 copies of every stored text in the archive (IndexedDB kv, 5 fixed slots used in turn),
// taken before a Restore and before the first start of a new app version (where the stored schemas may be migrated).
// Never read back by the app by itself: a safety net only. A failure here never stops the work it guards.
const SNAP_SLOTS = 5;

export async function snapshot(why, raw) {
  if (!arc) return false;
  try {
    const src = raw || (() => { const o = {}; for (const k of [E.STORAGE_KEY, E.SONG_KEY, SKEY, E.FINGERS_KEY, E.PEDAL_KEY, LIB_KEY]) { const v = localStorage.getItem(k); if (v != null) o[k] = v; } return o; })();
    if (!Object.keys(src).length) return false;
    const n = ((await arc.getKV('piano.snap.next')) | 0) % SNAP_SLOTS;
    await arc.setKV('piano.snap.' + n, { t: Date.now(), why, v: V.APP_VERSION, raw: src });
    await arc.setKV('piano.snap.next', n + 1);
    return true;
  } catch (_) { return false; }
}

// The app was killed before the last save reached the disk: the tries the archive holds come back into the log, the
// counters and the practice time. bootLog = the log as it was at start (a try played while this runs must not hide them).
async function takeBack(rows, bootLog) {
  const foreign = new Set((await arc.getKV(E.SYNC_FOREIGN_KV)) || []);
  const have = new Set((ST.prog.log || []).map((e) => E.attemptId(e)));
  const lost = E.lostTries(rows, bootLog, foreign).filter((e) => !have.has(E.attemptId(e)));
  if (!lost.length) return 0;
  E.restoreTries(ST.prog, lost, barsOf, cfg.song.solid);
  ST.prog.log.sort((a, b) => (a.t || 0) - (b.t || 0));
  saveProg();
  if (E.recoverTime(ST.data, lost)) saveData();
  return lost.length;
}

export async function arcBoot() {
  const bootLog = [...(ST.prog.log || [])];
  try { arc = keepHist(await E.openArchive()); } catch (_) { arc = null; }
  if (!arc) { arcInfo.state = 'none'; histRead(); return; }
  let rows = null;
  try { rows = await arc.all(); hist.load(rows); } catch (_) { /* the screens go on with the log alone */ }
  histRead();
  try {
    const was = await arc.getKV('piano.snap.ver');
    if (was !== V.APP_VERSION) { if (await snapshot('before the first start of ' + V.APP_VERSION, bootRaw)) await arc.setKV('piano.snap.ver', V.APP_VERSION); }
  } catch (_) { /* the copy is a safety net only */ }
  const bootSong = bootRaw && bootRaw[E.SONG_KEY]; // the progress text as it was at start (0.63.0 may have saved since)
  bootRaw = null;
  try {
    (await arc.ids()).forEach((id) => arcIds.add(id));
    // 0.63.0: archived attempts of the old Nuvole Bianche (arr = a hash that is not the new arrangement's) move to
    // nuvole-bianche-v1 with the log, once per browser; attempts of the new piece stay
    if (!(await arc.getKV('piano.ret.nuvole'))) {
      const nv = findSong('nuvole-bianche'), h = nv ? E.songHash(nv) : null;
      const old = h ? (await arc.all({ song: 'nuvole-bianche' })).filter((e) => e && e.arr !== h) : [];
      if (old.length) await arc.put(old.map((e) => ({ ...e, song: E.RETIRED_NUV })));
      await arc.setKV('piano.ret.nuvole', { t: Date.now(), n: old.length });
    }
    if (ST.prog.sch !== E.PROG_SCH) {
      // once: the stored text as it was, then every run as it was, then the schema 3 fields (additive)
      const raw = bootSong || localStorage.getItem(E.SONG_KEY);
      if (raw && !(await arc.getKV(E.SONG_V2_BAK))) await arc.setKV(E.SONG_V2_BAK, raw);
      await arc.put(ST.prog.log);
      ST.prog.log.forEach((e) => arcIds.add(E.attemptId(e)));
      const t0 = Date.now();
      while (ST.prog.sch !== E.PROG_SCH) { E.migrateAttempts(ST.prog, findSong, t0, 60); await new Promise((r) => setTimeout(r, 0)); } // in slices: keys stay live
      await arc.put(ST.prog.log);
      arcInfo.mig = ST.prog.m3;
      saveProg();
    } else archivePending();
    // a first start with the archive has nothing to give back (bootLog was just copied into it)
    if (rows) { try { arcInfo.back = await takeBack(rows, bootLog); } catch (err) { console.warn('take back', err); } }
    arcInfo.n = await arc.count();
    arcInfo.state = 'on';
  } catch (_) { arcInfo.state = 'error'; }
  try { if (navigator.storage && navigator.storage.persist) arcInfo.persisted = await navigator.storage.persist(); } catch (_) { /* not offered */ }
}

// The whole history: the archive joined with the log (raw keys the log thinned come back from the archive).
export async function songHistory() { return E.historyOf(arc ? await arc.all() : [], ST.prog.log); }

export const th = () => ({ solidStreak: cfg.song.solid });

ST.sessDirty = false; // keys were played since data was last saved

ST.stale = false; // another window of the app saved after this one loaded (see the storage listener in the input hub)

// Never silent: a full storage either drops the oldest answers of the raw log (item stats stay) or saves nothing.
// A stale window (another window saved after this one loaded, see the storage listener) that saves while a drill runs
// in it first takes in what the other one stored (mergeData never deletes): neither window wipes the other's answers.
const mergeStored = () => { try { Object.assign(ST.data, E.mergeData(ST.data, E.loadData(localStorage)).data); return true; } catch (_) { return false; } };

export const saveData = () => { ST.sessDirty = false; if (ST.stale) mergeStored(); try { const r = E.saveData(localStorage, ST.data); if (r === false) toast('Storage is full: progress was not saved'); else { ST.stale = false; if (r === 'cut') toast('Storage is full: the oldest answers of the log were dropped, your stats are kept'); } } catch (_) { /* ignore */ } };

try { if (!ST.data.est) { E.backfillSessions(ST.data, ST.prog.log || []); saveData(); } } catch (_) { /* never block the app */ } // once: time before 0.5.0 from saved answers

// once: the skill map is placed from the history (Practiced at most; cold checks count from now on)
try { if (!ST.data.skills || !Object.keys(ST.data.skills).length) { E.seedSkills(ST.data, { prog: E.skillProg(ST.prog, planSongs()), songs: planSongs(), now: Date.now(), tzMin: new Date().getTimezoneOffset() }); saveData(); } } catch (_) { /* never block the app */ }

export const setPath = (o, path, v) => { const p = path.split('.'); const last = p.pop(); p.forEach((k) => (o = o[k])); o[last] = v; };

export const getPath = (o, path) => path.split('.').reduce((a, k) => a[k], o);


/* ---------- state ---------- */
export const S = { screen: '', midi: null, round: null, ptab: 'notes', det: false, sheet: null, mergeInfo: '', undo: null, log: [], newVersion: false, lesDone: null, pv: null, ses: { on: false, block: 0, blocks: [], res: [], bEnd: 0 }, arcInfo };

export const held = new Map(); // midi -> { t, vel, src } for every key currently down (piano, screen, QWERTY)

export const t0 = performance.now();

ST.kb = null; ST.kbInput = null; let toastTm = 0;


cfg.theme = 'graphite'; // dark only (Viktor, 2026-12-09)

document.documentElement.dataset.pal = cfg.theme;

export function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTm);
  toastTm = setTimeout(() => (el.hidden = true), 1800);
}
