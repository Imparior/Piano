// App shell: state, storage, routing, input hub (MIDI / screen / QWERTY), training flow.
import * as E from './engine/index.js';
import { createMidi } from './midi.js';
import { createPianoMetro } from './pianometro.js';
import { buildKeyboard, attachPointers, rangeForWidth, QWERTY } from './keyboard.js';
import * as V from './views.js';
import * as DV from './drillviews.js';
import * as RV from './rcview.js';
import * as UPD from './updatescreen.js';
import * as SV from './songview.js';
import * as LP from './lpview.js';
import * as HV from './harmonyview.js';
import * as STF from './staffview.js';
import * as KV from './keysview.js';
import * as DSR from './sreadview.js';
import * as LV from './lhview.js';
import * as XV from './explainview.js';
import * as BK from './backup.js';
import * as GV from './guideview.js';
import { createBreakWatch } from './engine/breakwatch.js';
import { SHCHEDRYK } from './songs/shchedryk.js';
import { NUVOLE } from './songs/nuvole.js';
import { LESSON_SONGS, WARMUPS, DRILLS, CIRCLE } from './songs/lessonsongs.js';

const $ = (id) => document.getElementById(id);
const appEl = $('app');

/* ---------- storage ---------- */
const SKEY = 'piano.settings';
const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };
// 0.50.3: a failed save is said (settings, fingering, songs), at most once in 30 s: it used to be swallowed without a word.
let writeSaid = 0;
const write = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) {
    const t = Date.now();
    if (t - writeSaid > 30000) { writeSaid = t; try { toast('Storage is full or blocked: this change was not saved'); } catch (_e) { /* the screen is not up yet */ } }
    return false;
  }
};
const DEFAULTS = { guide: { len: 30, type: 'normal' }, theme: 'graphite', lesLen: 20, autoNext: true, breakOffer: true, round: 20, window: 250, blackNames: 'both', lastKind: 'note', read: { clef: 'Auto', len: 20, input: 'Course', plen: 10 }, notes: { keys: 'White', octave: 'Any', span: 'wide', prompt: 'Letter', hands: 'One', mode: 'classic', zone: 'all', len: '20' }, feel: { keys: 'White', kind: 'notes' }, rhythm: { src: 'course', drop: 'drop', sub: 'on' }, intervals: { max: 7, dir: 'Up', prompt: 'Name' }, chords: { major: true, minor: true, dom7: true, mode: 'Single' }, sesDone: 0, midiIn: null, midiOut: null, pianoMetro: false, mainSong: '', song: { hands: 'R', hide: false, metro: false, mode: 'notes', tempo: {}, solid: 3, lview: 'staff', cview: 'staff', view: 'staff', guides: true } };
const mergeDeep = (a, b) => { const o = { ...a }; for (const k in b) o[k] = a[k] && typeof a[k] === 'object' && b[k] && typeof b[k] === 'object' ? mergeDeep(a[k], b[k]) : b[k]; return o; };
// 0.50.3: the stored texts as they were when the page opened (before any migration of this version), for the automatic copy
const LIB_KEY = 'piano.songs.lib';
let bootRaw = {};
for (const k of [E.STORAGE_KEY, E.SONG_KEY, SKEY, E.FINGERS_KEY, LIB_KEY]) { try { const v = localStorage.getItem(k); if (v != null) bootRaw[k] = v; } catch (_) { /* blocked */ } }
const cfg = mergeDeep(DEFAULTS, read(SKEY, {}));
let data = E.emptyData();
try { data = E.loadData(localStorage); } catch (_) { /* storage blocked: run without saving */ }
const saveCfg = () => write(SKEY, cfg);
const replaceCfg = (o) => { for (const k of Object.keys(cfg)) delete cfg[k]; Object.assign(cfg, mergeDeep(DEFAULTS, o)); }; // cfg is const: changed in place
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
let lib = read(LIB_KEY, []).filter((x) => E.validSong(x)).map(E.fingerSong); // songs imported before 0.27.1 have no fingers
const realSongs = () => [SHCHEDRYK, NUVOLE, ...LESSON_SONGS.filter((s) => !s.alias), ...lib]; // what the Songs screen lists
const planSongs = () => allSongs().filter((s) => !s.songOnly || s.id === cfg.mainSong); // what lessons, sessions, the skill map and the path may use; a "Songs only" piece he made his main piece is one of them (0.55.0)
const allSongs = () => [...realSongs(), ...LESSON_SONGS.filter((s) => s.alias), ...WARMUPS, ...CIRCLE, ...DRILLS]; // plus the old "· chords" songs, warm-ups and lesson drills, which open in the same player
// A song by id, with its left-hand pattern (0.20.0, accomp.js): 'ode~chord1' = Ode with Chord on beat 1; a piece with
// patterns opens with the pattern picked for it (cfg.song.lh); the old 'ode2' / 'jingle2' open their piece with that pattern.
const lhPick = (id) => (cfg.song.lh || {})[id];
// Personal fingering (0.37.0, fingers.js): its own key; put on every song the player opens (n.pf, never stored in the
// song itself). A change resets no progress: MIDI cannot tell the finger, so fingers are not part of any statistic.
let fp = (() => { const v = read(E.FINGERS_KEY, null); return E.validFingers(v) ? v : E.emptyFingers(); })();
const saveFp = () => write(E.FINGERS_KEY, fp);
const fpOn = (s) => E.applyFingers(fp, s);
function findSong(id) {
  if (id == null) return null;
  const [b, p] = String(id).split('~');
  const s = allSongs().find((x) => x.id === b);
  if (!s) return null;
  if (s.alias) { const base = allSongs().find((x) => x.id === s.alias.base); return fpOn(base ? E.withPattern(base, s.alias.pat) : s); }
  return fpOn(E.hasPatterns(s) ? E.withPattern(s, p || lhPick(b) || s.lhp.pat0) : s);
}
allSongs().forEach(fpOn);
const barsOf = (id) => { const s = findSong(id); return s ? E.bars(s) : null; };
let prog = E.emptyProgress();
try { prog = E.loadProgress(localStorage, barsOf); } catch (_) { /* storage blocked */ } // schema 1 is migrated to 2 here (backup copy kept)
// 0.50.3: a stale window (the other one saved after this one loaded) takes in what the other stored BEFORE it saves, and the
// flag is cleared only after that merge worked; when the merge cannot be done nothing is saved (the other copy is kept).
const mergeStoredProg = () => {
  try {
    const raw = localStorage.getItem(E.SONG_KEY);
    if (raw == null || raw === '') return true;
    const o = JSON.parse(raw);
    if (!o || typeof o.songs !== 'object' || o.songs === null) return false;
    prog = E.mergeSongProgress(prog, o, E.MAX_RUNS).prog;
    for (const sg of Object.values(prog.songs)) if (sg && !sg.bars) sg.bars = {};
    return true;
  } catch (_) { return false; }
};
const saveProg = () => {
  let merged = true;
  if (stale) { merged = mergeStoredProg(); if (merged) merged = mergeStored(); }
  if (!merged) { toast('Another window of the app saved progress and it could not be read: nothing was saved here'); return; }
  if (!E.saveProgress(localStorage, prog, arcKept)) toast('Storage is full: progress was not saved'); else stale = false;
  archivePending();
};
/* ---------- attempt archive (0.39.0, plan "Learn vs Perform" W2-D) ----------
   Every song attempt, raw keys included, goes to IndexedDB (archive.js); localStorage keeps the summaries and the
   newest runs, whose keys are thinned past the budget, archived ones first (ak: 1 = the keys are in the archive).
   Without IndexedDB the app works as before (newest 2000 runs) and Settings says so. */
let arc = null; // archive handle, null while opening or when this browser has none
const arcIds = new Set(); // ids of the attempts the archive holds
const arcInfo = { state: 'opening', n: 0, persisted: null, mig: null };
function arcKept(e) { return !!arc && arcIds.has(E.attemptId(e)); }
function archivePending() {
  if (!arc) return;
  const list = E.pendingFor(prog.log, arcIds);
  if (!list.length) return;
  for (const e of list) if (!e.id) e.id = E.attemptId(e);
  list.forEach((e) => arcIds.add(e.id)); // put copies them now: a thinning before it finishes cannot drop their keys
  arc.put(list).then(() => { arcInfo.n = arcIds.size; }).catch(() => { list.forEach((e) => arcIds.delete(e.id)); });
}
// Automatic copy (0.50.3): the last 5 copies of every stored text in the archive (IndexedDB kv, 5 fixed slots used in turn),
// taken before a Restore and before the first start of a new app version (where the stored schemas may be migrated).
// Never read back by the app by itself: a safety net only. A failure here never stops the work it guards.
const SNAP_SLOTS = 5;
async function snapshot(why, raw) {
  if (!arc) return false;
  try {
    const src = raw || (() => { const o = {}; for (const k of [E.STORAGE_KEY, E.SONG_KEY, SKEY, E.FINGERS_KEY, LIB_KEY]) { const v = localStorage.getItem(k); if (v != null) o[k] = v; } return o; })();
    if (!Object.keys(src).length) return false;
    const n = ((await arc.getKV('piano.snap.next')) | 0) % SNAP_SLOTS;
    await arc.setKV('piano.snap.' + n, { t: Date.now(), why, v: V.APP_VERSION, raw: src });
    await arc.setKV('piano.snap.next', n + 1);
    return true;
  } catch (_) { return false; }
}
async function arcBoot() {
  try { arc = await E.openArchive(); } catch (_) { arc = null; }
  if (!arc) { arcInfo.state = 'none'; return; }
  try {
    const was = await arc.getKV('piano.snap.ver');
    if (was !== V.APP_VERSION) { if (await snapshot('before the first start of ' + V.APP_VERSION, bootRaw)) await arc.setKV('piano.snap.ver', V.APP_VERSION); }
  } catch (_) { /* the copy is a safety net only */ }
  bootRaw = null;
  try {
    (await arc.ids()).forEach((id) => arcIds.add(id));
    if (prog.sch !== E.PROG_SCH) {
      // once: the stored text as it was, then every run as it was, then the schema 3 fields (additive)
      const raw = localStorage.getItem(E.SONG_KEY);
      if (raw && !(await arc.getKV(E.SONG_V2_BAK))) await arc.setKV(E.SONG_V2_BAK, raw);
      await arc.put(prog.log);
      prog.log.forEach((e) => arcIds.add(E.attemptId(e)));
      const t0 = Date.now();
      while (prog.sch !== E.PROG_SCH) { E.migrateAttempts(prog, findSong, t0, 60); await new Promise((r) => setTimeout(r, 0)); } // in slices: keys stay live
      await arc.put(prog.log);
      arcInfo.mig = prog.m3;
      saveProg();
    } else archivePending();
    arcInfo.n = await arc.count();
    arcInfo.state = 'on';
  } catch (_) { arcInfo.state = 'error'; }
  try { if (navigator.storage && navigator.storage.persist) arcInfo.persisted = await navigator.storage.persist(); } catch (_) { /* not offered */ }
}
// The whole history: the archive joined with the log (raw keys the log thinned come back from the archive).
async function songHistory() { return E.historyOf(arc ? await arc.all() : [], prog.log); }
const th = () => ({ solidStreak: cfg.song.solid });
let sessDirty = false; // keys were played since data was last saved
let stale = false; // another window of the app saved after this one loaded (see the storage listener in the input hub)
// Never silent: a full storage either drops the oldest answers of the raw log (item stats stay) or saves nothing.
// A stale window (another window saved after this one loaded, see the storage listener) that saves while a drill runs
// in it first takes in what the other one stored (mergeData never deletes): neither window wipes the other's answers.
const mergeStored = () => { try { Object.assign(data, E.mergeData(data, E.loadData(localStorage)).data); return true; } catch (_) { return false; } };
const saveData = () => { sessDirty = false; if (stale) mergeStored(); try { const r = E.saveData(localStorage, data); if (r === false) toast('Storage is full: progress was not saved'); else { stale = false; if (r === 'cut') toast('Storage is full: the oldest answers of the log were dropped, your stats are kept'); } } catch (_) { /* ignore */ } };
try { if (!data.est) { E.backfillSessions(data, prog.log || []); saveData(); } } catch (_) { /* never block the app */ } // once: time before 0.5.0 from saved answers
// once: the skill map is placed from the history (Practiced at most; cold checks count from now on)
try { if (!data.skills || !Object.keys(data.skills).length) { E.seedSkills(data, { prog: E.skillProg(prog, planSongs()), songs: planSongs(), now: Date.now(), tzMin: new Date().getTimezoneOffset() }); saveData(); } } catch (_) { /* never block the app */ }
const setPath = (o, path, v) => { const p = path.split('.'); const last = p.pop(); p.forEach((k) => (o = o[k])); o[last] = v; };
const getPath = (o, path) => path.split('.').reduce((a, k) => a[k], o);

/* ---------- state ---------- */
const S = { screen: '', midi: null, round: null, ptab: 'notes', sheet: null, mergeInfo: '', undo: null, log: [], newVersion: false, lesDone: null, pv: null, ses: { on: false, block: 0, blocks: [], res: [], bEnd: 0 }, arcInfo };
const held = new Map(); // midi -> { t, vel, src } for every key currently down (piano, screen, QWERTY)
const t0 = performance.now();
let kb = null, kbInput = null, toastTm = 0;

cfg.theme = 'graphite'; // dark only (Viktor, 2026-12-09)
document.documentElement.dataset.pal = cfg.theme;

/* ---------- MIDI ---------- */
// Metronome on piano (0.13.0, trial): a Roland piano's own metronome clicks instead of the app (Settings > Piano).
const pm = createPianoMetro({
  send: (b) => midi.sendSysex(b),
  log: (text) => addLog(text),
  onChange: () => {
    if (S.screen === 'settings') show('settings');
    else if (S.screen === 'song' && S.sp) { // the Click source control next to the Metronome switch (0.23.0)
      if (!timed() && SC().metro && ((metroTm && pianoClick()) || (metroPiano && !pianoClick()))) metro(true);
      dirty = true; paintSong();
    }
  },
});
let pmKey = '';
// (Re)asks the piano who it is when SysEx is on and the input or output changed; switches the link off with the option.
function pmLink(m) {
  const key = cfg.pianoMetro && m.sysex && m.inputId && m.outputId ? m.inputId + '|' + m.outputId : '';
  if (key === pmKey) return;
  pmKey = key;
  if (key) pm.hello(); else pm.reset();
}
// 0.49.3 (Viktor 2026-12-14, "И в ритме метроном все ещё в телефоне"): Piano click means the piano clicks and the phone never
// does, in every timed screen (song, rhythm course, Rhythm patterns, Changes on the beat). Until 0.49.1 a piano that had not
// answered who it is (lost answer over Bluetooth, asked before the link was up) silently gave the click back to the phone,
// the rhythm course fell back to the phone after 2.5 s, and Rhythm patterns and Changes never used the piano at all.
// Piano click is on when it is chosen and a piano is connected with piano control (SysEx) and an output; the app clicks
// only without a piano.
const pianoClick = () => !!(cfg.pianoMetro && S.midi && S.midi.sysex && S.midi.outputId && V.midiOk(S.midi));
let pmBy = null; // the screen object whose beat the piano gives now (a rhythm run, a demo bar, a round of changes)
// Starts the piano's metronome for `by`: asks the piano again when it gave no answer, and sends the messages anyway.
function pmGo(bpm, perBar, by = null) {
  if (!pianoClick()) return false;
  const st = pm.state();
  if (st.phase === 'none' && !st.mine) { pmKey = ''; pmLink(midi.state()); }
  const ok = pm.start(bpm, perBar, true);
  pmBy = ok ? by : pmBy;
  return ok;
}
// Stops it if `by` (or anyone, without `by`) started it.
function pmFree(by) { if (!pmBy || (by && pmBy !== by)) return; pmBy = null; pm.stop(); }
// The piano's estimated beat, or null; t on performance.now(), bm ms per beat.
const pmGrid = (bm) => { const g = pm.grid(); return g && Math.abs(g.bm - bm) < 0.5 ? g : null; };
const PM_UNSURE = 'The piano did not confirm its metronome. No click? Check Settings › Piano';
const PM_NONE = 'The piano did not start its metronome: count yourself, or check Settings › Piano';
S.pm = () => pm.state();
const midi = createMidi({
  onNote: (n) => { note(n.midi, n.on, 'midi', n.vel, n.t); if (n.on) E.sessionLag(data.sessions[data.sessions.length - 1], n.lag); },
  onLog: (text) => { addLog(text); if (S.screen === 'play') paintPlay(); },
  onSysex: (d, t) => pm.handle(d, t),
  onPedal: (down, t) => songPedal(down, t), // CC64 (0.20.0): the Pedal observation in Rhythm and Performance
  onChange: (m) => {
    // the piano went away or another input took over: its keys that were down are let go (their note-off never
    // comes, and a key left "down" swallows its next press and blocks the right answer as a wrong key)
    const was = S.midi && S.midi.inputId, gone = was && (m.inputId !== was || !(m.inputs || []).some((x) => x.id === was && x.connected !== false));
    S.midi = m;
    if (gone) [...held].filter(([, h]) => h.src === 'midi').forEach(([k]) => note(k, false, 'midi'));
    pmLink(m);
    if (['home', 'connect', 'settings'].includes(S.screen)) show(S.screen); else updateChips();
  },
  store: { get: (k) => cfg[k], set: (k, v) => { cfg[k] = v; saveCfg(); } },
});
S.midi = midi.state();

/* ---------- log ---------- */
const stamp = (t) => ((t - t0) / 1000).toFixed(3);
function addLog(text, t = performance.now()) {
  S.log.unshift(stamp(t) + '  ' + text);
  if (S.log.length > 200) S.log.pop();
}

/* ---------- practice sessions (active time, device, MIDI delay) ---------- */
let sessTm = 0;
const osName = () => { const u = navigator.userAgent; return /Android/.test(u) ? 'android' : /iPad|iPhone|iPod/.test(u) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : /Windows/.test(u) ? 'windows' : /Mac/.test(u) ? 'mac' : 'other'; };
function touch(kind) {
  E.touchSession(data, Date.now(), kind, { dev: { w: window.innerWidth, h: window.innerHeight, land: window.innerWidth > window.innerHeight, os: osName(), app: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true }, in: S.midi && V.midiOk(S.midi) ? V.midiName(S.midi) : '' });
  if (kind !== 'key' && kind !== 'pkey' && kind !== 'tap') return;
  sessDirty = true;
  clearTimeout(sessTm);
  sessTm = setTimeout(saveData, 20000); // free play and songs do not save data.* by themselves
}

// Any tap or click counts as presence in every mode (reading a hint, picking a lesson block, free play); a pause over 1 min between inputs is not counted (session.js ACTIVE_GAP).
document.addEventListener('pointerdown', () => touch('tap'), true);

/* ---------- input hub ---------- */
function note(m, on, src = 'screen', vel = 64, t = performance.now()) {
  if (on) {
    // a second note-on from the piano for a key that is still down means its note-off was lost: let it go first
    if (held.has(m)) { if (src !== 'midi' || held.get(m).src !== 'midi') return; note(m, false, 'midi', 0, t); }
    held.set(m, { t, vel, src });
    touch(src === 'midi' ? 'pkey' : 'key'); // only keys of the real piano count as piano time (0.25.0)
    addLog(`ON   ${E.noteName(m)} ${m} v${vel}${src === 'midi' ? '' : ' (' + src + ')'}`, t);
  } else {
    const h = held.get(m);
    if (!h) return;
    held.delete(m);
    addLog(`OFF  ${E.noteName(m)} ${m} held ${Math.round(t - h.t)} ms`, t);
  }
  if (S.sheet === 'why' && S.why) whyKey(m, on, src); // the explanation is open: the task waits, the keys answer its "Your turn"
  else if (S.screen === 'train') trainKey(m, on, t, vel);
  else if (S.screen === 'play') paintPlay();
  else if (S.screen === 'song') songKey(m, on, t, vel);
  else if (S.screen === 'feel') feelKey(m, on, t);
  else if (S.screen === 'beat') beatKey(m, on, t);
  else if (S.screen === 'rhy') rhyKey(m, on, t);
  else if (S.screen === 'rcx') rcKey(m, on, t);
  else if (cal && cal.st === 'tap' && S.screen !== 'song') { if (on) calKey(t); } // the delay calibration opened outside Songs (rhythm course)
  else if (S.screen === 'shift') shKey(m, on, t);
  else if (S.screen === 'moves') mvKey(m, on, t);
  else if (S.screen === 'keys') kcKey(m, on, t, src);
  else if (S.screen === 'lhm') lhmKey(m, on, t, src);
  else if (S.screen === 'chfeel') cfKey(m, on, t);
  else if (S.screen === 'readp') { rp2Key(m, on, t); if (on && m >= 0 && src !== 'midi') tones([m]); } // the piano sounds by itself: sent back to it, every note struck twice and was cut after 0.6 s
  else if (S.screen === 'check') ckKey(m, on, t);
  else if (S.screen === 'sread' || S.screen === 'srintro') { if (S.screen === 'sread') srKey(m, on, t); else srIntroKey(m, on); if (on && m >= 0 && src !== 'midi') tones([m]); }
}

document.addEventListener('keydown', (e) => { // Read notes: the keys C D E F G A B answer too (desktop)
  if (S.sheet === 'why' || S.screen !== 'read' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName) || !/^[a-gA-G]$/.test(e.key)) return;
  readAnswer(e.key.toUpperCase());
});
document.addEventListener('keydown', (e) => { // Rhythm patterns: Space stands in for a piano key
  if (S.sheet === 'why' || (S.screen !== 'rhy' && S.screen !== 'rcx') || e.code !== 'Space' || /^(TEXTAREA|INPUT|SELECT|BUTTON)$/.test(e.target.tagName)) return;
  e.preventDefault();
  if (!e.repeat) (S.screen === 'rcx' ? rcKey : rhyKey)(-1, true, performance.now());
});
document.addEventListener('keyup', (e) => { if (S.screen === 'rhy' && e.code === 'Space') rhyKey(-1, false, performance.now()); if (S.screen === 'rcx' && e.code === 'Space') rcKey(-1, false, performance.now()); });
const qDown = new Set();
document.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName)) return;
  const m = QWERTY[e.code];
  if (m === undefined || qDown.has(m)) return;
  e.preventDefault();
  qDown.add(m);
  note(m, true, 'keyboard');
});
document.addEventListener('keyup', (e) => {
  const m = QWERTY[e.code];
  if (m !== undefined && qDown.has(m)) { qDown.delete(m); note(m, false, 'keyboard'); }
});
const releaseVirtual = () => { qDown.forEach((m) => note(m, false, 'keyboard')); qDown.clear(); if (kbInput) kbInput.releaseAll(); };
window.addEventListener('blur', releaseVirtual);
// The app goes to the background (phone locked, another app) and comes back. Everything that runs on a clock stops
// while it is away: timers and frames are throttled or halted there, and what they would do on return (a burst of
// clicks, chords marked as missed, a minute that ran out) is not his playing. One handler for all drills.
const away = { metro: false, t: 0 };
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    releaseVirtual();
    away.t = performance.now();
    if (S.screen === 'feel') feelPause();
    if (S.screen === 'shift') shPause();
    if (S.screen === 'moves') mvPause();
    if (S.screen === 'chfeel') cfPause();
    if (S.screen === 'rhy') rhyPause();
  if (S.screen === 'rcx') rcAbort();
    if (S.screen === 'rcx') rcAbort();
    // Changes on the beat: no pause here, beatLoop starts the round over after a frame gap (BEAT_GAP)
    if (S.screen === 'song' && S.sp && (running(S.sp) || armed(S.sp))) { startRun(); paintSong(); }
    away.metro = S.screen === 'song' && metroOn();
    if (away.metro) metro(false); // the app's own click too, not only the piano's
    pm.stop();
    E.sessionAway(data); // the time away is not practice, even a short look at another app (kept in memory; saved with the next save)
    flushSession();
    return;
  }
  const gone = away.t ? performance.now() - away.t : 0;
  away.t = 0;
  if (stale) { staleReload(); return; }
  if (away.metro && S.screen === 'song' && S.sp) metro(true);
  away.metro = false;
  // (the one-minute check keeps its own clock: ckSync)
});
// Two windows of the app on one device (the installed app and a browser tab) each hold their own copy of the progress
// and save all of it: the stale one would wipe what the other recorded. A window that learns the other one saved
// loads again as soon as nothing runs in it; while a drill runs here it goes on and reloads when the drill is left.
const busyNow = () => BUSY.includes(S.screen) || S.ses.on;
function staleReload() { if (!stale || busyNow()) return false; flushSession = () => {}; location.reload(); return true; }
window.addEventListener('storage', (e) => {
  if (e.storageArea !== localStorage || (e.key !== E.STORAGE_KEY && e.key !== E.SONG_KEY) || e.newValue === e.oldValue) return;
  stale = true;
  if (document.hidden) staleReload(); // in the background: at once; in view: with his next tap, or when it comes back
});
document.addEventListener('pointerdown', (e) => { if (stale && !busyNow()) { e.preventDefault(); e.stopPropagation(); staleReload(); } }, true);
window.addEventListener('pagehide', () => { if (S.screen === 'song') abandon('left'); pm.stop(); flushSession(); });
let flushSession = () => { if (sessDirty) saveData(); };

/* ---------- audio (Listen) ---------- */
let actx = null;
function tones(midis, gap = 0) {
  if (gap) { midis.forEach((m, i) => setTimeout(() => tones([m]), i * gap)); return; } // one after the other
  const mapped = midis.every((m) => midi.sendNote(m, 600));
  if (mapped && midis.length) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const now = actx.currentTime;
    midis.forEach((m) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'triangle';
      o.frequency.value = 440 * Math.pow(2, (m - 69) / 12);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.25 / midis.length + 0.05, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
      o.connect(g).connect(actx.destination);
      o.start(now);
      o.stop(now + 1);
    });
  } catch (_) { toast('No sound output available'); }
}

/* ---------- helpers ---------- */
// Soft break offer (W3 K): a small card that never blocks; Settings › Training switches it off.
const bw = createBreakWatch();
function breakFeed(r) {
  if (!cfg.breakOffer) return;
  if (bw.feed(r, Date.now())) {
    let el = $('breakOffer');
    if (!el) { el = document.createElement('div'); el.id = 'breakOffer'; document.body.appendChild(el); }
    el.innerHTML = '<span>Your playing got a bit worse. A short break may help.</span><button type="button" data-bo="1">OK</button>';
    el.hidden = false;
    el.querySelector('button').onclick = () => { el.hidden = true; };
    setTimeout(() => { el.hidden = true; }, 20000);
  }
}
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTm);
  toastTm = setTimeout(() => (el.hidden = true), 1800);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* fall through */ }
  const ta = $('sheetText');
  if (ta) { ta.removeAttribute('readonly'); ta.select(); const ok = document.execCommand && document.execCommand('copy'); ta.setAttribute('readonly', ''); return !!ok; }
  return false;
}
function updateChips() {
  document.querySelectorAll('[data-chip]').forEach((c) => {
    const ok = V.midiOk(S.midi);
    c.firstElementChild.className = 'dot' + (ok ? '' : ' off');
    c.lastElementChild.textContent = ok ? V.midiName(S.midi) : 'No piano';
  });
  if (S.screen === 'play') $('pstat').textContent = V.playStatus(S.midi);
}

/* ---------- screens ---------- */
const BODY = {
  home: () => V.vHome(S, data, cfg, todayInfo()),
  sesdone: () => V.vSesDone(S, S.sesDone, E.recordRows(S.sesDone.rec, allSongs())),
  skills: () => V.vSkills(S, mapInfo()),
  history: () => V.vHistory(S, histInfo()),
  path: () => V.vPath(S, E.pathState({ items: data.items, prog, songs: realSongs().filter((s) => !s.songOnly), th: th() })),
  lessons: () => V.vLessons(S, todayInfo()),
  warmups: () => V.vWarmups(S, E.warmupGroups([...WARMUPS.slice(0, 4), E.circleNext(CIRCLE, prog, th()), ...WARMUPS.slice(4)])),
  lesdone: () => V.vLessonDone(S, S.lesDone),
  guide: () => { const x = gdStartInfo(); return x ? GV.vGuideStart(x) : ''; },
  guidedone: () => { const x = gdDoneInfo(); return x ? GV.vGuideDone(x) : ''; },
  connect: () => V.vConnect(S),
  train: () => V.vTrain(S, cfg),
  read: () => V.vRead(S, cfg),
  readdone: () => V.vReadDone(S, cfg, data),
  summary: () => V.vSummary(S, cfg),
  practice: () => V.vPractice(S, cfg, data, drillInfo()),
  feel: () => V.vFeel(S),
  feeldone: () => V.vFeelDone(S, cfg.blackNames),
  rhy: () => DV.vRhy(S),
  rhydone: () => DV.vRhyDone(S),
  rcx: () => RV.vRc(S, data, window.innerWidth),
  rcxdone: () => RV.vRc(S, data, window.innerWidth), // 0.41.0: the result is on the theme screen
  shift: () => DV.vShift(S),
  shiftdone: () => DV.vShiftDone(S),
  moves: () => DV.vMoves(S),
  movesdone: () => DV.vMovesDone(S),
  chfeel: () => DV.vChf(S),
  chfeeldone: () => DV.vChfDone(S),
  readp: () => DV.vReadP(S),
  sread: () => DSR.vSread(S),
  srintro: () => DSR.vSreadIntro(S),
  sreaddone: () => DSR.vSreadDone(S),
  readpdone: () => DV.vReadPDone(S),
  check: () => DV.vCheck(S),
  keys: () => KV.vKc(S),
  keysdone: () => KV.vKcDone(S),
  lhm: () => LV.vLhm(S, lhmModel()),
  checkdone: () => DV.vCheckDone(S),
  play: () => V.vPlay(S),
  progress: () => V.vProgress(S, data, cfg),
  settings: () => V.vSettings(S, cfg),
  songs: () => SV.vSongs(S, realSongs().map((s) => findSong(s.id)), { main: (s) => !!mainPiece() && mainPiece().id === (s.base || s.id), model: (s) => E.stripModel(s, PV(s)), next: (s) => E.nextStep(s, PV(s), Date.now(), { tzMin: tzNow() }), perf: songPerfLine, lh: songLhLine, gl: (s) => scored(s) && !s.warm }),
  song: () => { S.pianoClick = pianoClick(); const P = S.sp; return SV.vSong(S, { ...cfg, song: SC() }, V.chip(S.midi), { mode: smode(), stage: stageNow(P), scored: scored(P.song), model: scored(P.song) ? E.stripModel(P.song, PV(P.song)) : null, lh: lhInfo(P.song), sec: P.sec, perfAll: P.perfAll, view: sview(), lat: latMs(), ladder: ladInfo(), guide: gdInfo(), guideHtml: gdInfo() ? GV.guideCard(gdInfo()) : '', gl: scored(P.song) && !P.song.warm && !S.ses.on && !gdOn(), mapOpen: !!cfg.song.map, kbCan: V.midiOk(S.midi), kbOff: kbOff(), mem: memInfo(P), nxp: nxSlot(P) }); },
  hsum: () => HV.vHSum(S.hsum, E.H_BUILD),
  beat: () => HV.vBeat(S.beat, V.chip(S.midi)),
  bsum: () => HV.vBeatSum(S.bsum, E.H_RULES.beat),
};
const banner = () => (S.newVersion ? '<div class="banner" style="margin-top:8px"><div class="g">New version · tap to update</div><button class="btn" data-act="reload">Update</button></div>' : '');

function unmount() {
  releaseVirtual();
  if (S.round) clearTimeout(S.round.tm);
  if (S.read) clearTimeout(S.read.tm);
  if (S.screen === 'song') abandon('left');
  cancelAnimationFrame(songRaf);
  stopListen();
  appStop(S.sp);
  metro(false);
  if (S.sp) { clearTimeout(S.sp.tm); if (S.screen === 'song' && S.sp.pm) { S.sp.pm = false; pm.stop(); } }
  if (S.screen === 'feel') feelPause();
  if (S.screen === 'beat') beatStop();
  if (S.screen === 'rhy') rhyPause();
  if (S.screen === 'shift') shPause();
  if (S.screen === 'moves') mvPause();
  if (S.screen === 'chfeel') cfPause();
  if (S.screen === 'check') ckStop();
  if (S.screen === 'lhm') clearTimeout(lhTm);
  if (S.rp2) clearTimeout(S.rp2.tm);
  if (S.sr) clearTimeout(S.sr.tm);
  kb = null; kbInput = null;
}

function show(name) {
  if (!BODY[name]) name = 'home';
  if (name === 'song' && !S.sp) name = 'songs';
  if (name === 'lesdone' && !S.lesDone) name = 'home';
  if (name === 'sesdone' && !S.sesDone) name = 'home';
  if ((name === 'read' && (!S.read || S.read.finished)) || (name === 'readdone' && !(S.read && S.read.finished))) name = 'home';
  if ((name === 'feel' && (!S.feel || S.feel.finished)) || (name === 'feeldone' && !S.feelSum)) name = 'practice';
  if ((name === 'rhy' && (!S.rr || S.rr.done)) || (name === 'rhydone' && !S.rpSum)) name = 'practice';
  if (name === 'rcxdone') name = 'rcx';
  if (name === 'rcx' && !S.rc) name = 'practice';
  if ((name === 'shift' && (!S.sh || S.sh.finished)) || (name === 'shiftdone' && !S.shSum)) name = 'practice';
  if ((name === 'moves' && (!S.mv || S.mv.finished)) || (name === 'movesdone' && !S.mvSum)) name = 'practice';
  if ((name === 'chfeel' && (!S.cf || S.cf.finished)) || (name === 'chfeeldone' && !S.cfSum)) name = 'practice';
  if ((name === 'readp' && (!S.rp2 || S.rp2.finished)) || (name === 'readpdone' && !S.rpdSum)) name = 'practice';
  if ((name === 'sread' && (!S.sr || S.sr.finished)) || (name === 'srintro' && (!S.sri || S.sri.finished)) || (name === 'sreaddone' && !S.srSum)) name = 'practice';
  if ((name === 'check' && (!S.ck || S.ck.done)) || (name === 'checkdone' && !S.ckSum)) name = 'practice';
  if (name === 'lhm' && !S.lh) name = S.sp ? 'song' : 'songs';
  if ((name === 'keys' && (!S.kc || S.kc.finished)) || (name === 'keysdone' && !S.kcSum)) name = 'practice';
  if ((name === 'train' && (!S.round || S.round.finished)) || (name === 'summary' && !(S.round && S.round.finished))) name = 'home';
  if ((name === 'hsum' && !S.hsum) || (name === 'bsum' && !S.bsum) || (name === 'beat' && (!S.beat || S.beat.done))) name = 'practice';
  if (S.screen === 'beat' && name !== 'beat' && S.beat) { S.beat.done = true; pmFree(S.beat); } // leaving a round of changes ends it, nothing is counted
  const sc = appEl.querySelector('.scroll');
  const keep = sc && S.screen === name ? sc.scrollTop : 0;
  eyeOff(true); // the eye never stays on across a screen
  unmount();
  if (name !== 'warmups') stopPreview();
  S.screen = name;
  document.title = 'Piano';
  appEl.innerHTML = V.shell(name, BODY[name](), banner(), S.ses.on && SES_SCREENS.includes(name) && inSes(sesObj(name)) ? V.sesStrip(S.ses, name === 'song' && S.sp ? S.sp.hands : null, { ladc: name === 'song' && !!ladInfo() }) : '');
  paintSesTime();
  const sc2 = appEl.querySelector('.scroll');
  if (sc2 && keep) sc2.scrollTop = keep;
  paintSheet();
  if (name === 'song') mountSong();
  if (name === 'read') { if (!S.read.task) readNext(); else paintRead(); }
  if (name === 'train') { mountKb(); if (!S.round.task) nextTask(); else { fitKb(S.round.task); paintTrain(); } }
  if (name === 'play') { mountKb(); paintPlay(); }
  if (name === 'feel') { if (S.feel.started) feelPaint(); else feelCount(); }
  if (name === 'beat') { mountKb(); beatPaint(); beatLoop(); }
  if (name === 'skills' && S.mapTrack) { const el = $('tr-' + S.mapTrack); S.mapTrack = ''; if (el) el.scrollIntoView({ block: 'start' }); }
  if (name === 'rhy') rhyMount();
  if (name === 'rcx') rcMount();
  if (name === 'shift') { if (S.sh.started) shPaint(); else shCount(); }
  if (name === 'moves') { if (S.mv.started) mvPaint(); else mvCount(); }
  if (name === 'chfeel') { if (S.cf.started) cfPaint(); else cfCount(); }
  if (name === 'readp') { if (!S.rp2.ph) rp2Next(); else { rp2Kb(); rp2Paint(); } }
  if (name === 'sread') { if (!S.sr.t) srNextTask(); else { srMountKb(srKbRange(E.srUnit(S.sr.unit))); srPaint(); } }
  if (name === 'srintro') { kb = null; srIntroPaint(); }
  if (name === 'check') ckMount();
  if (name === 'keys') { mountKb(); if (!S.kc.task) kcNextTask(); else { kcKb(); kcPaint(); } }
  if (name === 'lhm') lhmMount();
  if (S.bk) S.bk.screen(); // backup (S1): a sitting or run that just ended syncs a few seconds later
}
let goHash = ''; // the hash go() asked for last: any other hash change is Back / Forward
function go(name) {
  S.sheet = null;
  if (location.hash === '#/' + name) show(name); else { goHash = '#/' + name; location.hash = goHash; }
}
// Back (browser, Android) changes the hash without go(): a sheet that was open belongs to the screen he left and
// closes. The session's own sheets stay: they wait for an answer.
window.addEventListener('hashchange', () => {
  if (location.hash !== goHash && S.sheet && !['lesnext', 'early', 'stepback', 'prereq'].includes(S.sheet)) S.sheet = null;
  show(location.hash.replace('#/', '') || 'home');
});

function paintSheet() {
  if (S.sheet !== 'songcal' && cal) calStop(); // the delay calibration ends with its sheet
  if (S.sheet !== 'songpat' && listen && listen.pat) stopListen(); // the picker's Listen ends with its sheet
  const bg = (h) => `<div class="sheetbg" data-act="sheet" data-v="" data-bg><div class="sheet">${h}</div></div>`;
  if (S.sheet === 'why' && S.why) { whyPaint(); return; }
  if (S.sheet === 'songbar' && S.sp && S.barInfo) { $('sheet').innerHTML = bg(SV.barSheet(S.sp.song, S.barInfo)); return; }
  if (S.sheet === 'gdmore' && gdOn()) { $('sheet').innerHTML = bg(GV.moreSheet({ clock: GV.sitClock(G), paused: G.paused })); return; }
  if (S.sheet === 'gdwhy' && gdOn()) { $('sheet').innerHTML = bg(GV.whySheet(gdWhyInfo())); return; }
  if (S.sheet === 'songcal' && cal) { $('sheet').innerHTML = bg(calSheetHtml()); return; }
  if (S.sheet === 'songhow') { $('sheet').innerHTML = bg(STF.howToHtml()); const K = STF.HOWTO_KEYS, h = $('hkb'); if (h) buildKeyboard(h, K.lo, K.hi, 110).paint(K.states, K.labels, {}); return; }
  if (S.sheet === 'songpat' && S.sp && S.sp.song.base) { $('sheet').innerHTML = bg(SV.patSheet(lhBase(S.sp.song), patStates(S.sp.song), S.sp.song.pat, S.patSel || S.sp.song.pat)); return; }
  if (S.sheet === 'songchords' && S.sp && S.sp.song.base) { $('sheet').innerHTML = bg(chordSheetHtml(S.sp.song)); return; }
  const ss = sesSheet();
  $('sheet').innerHTML = ss ? `<div class="sheetbg"${ss.bg ? ' data-act="sheet" data-v="" data-bg' : ''}><div class="sheet">${ss.html}</div></div>` : S.sheet === 'songimp' && S.imp ? `<div class="sheetbg" data-act="sheet" data-v="" data-bg><div class="sheet">${SV.vImportSheet(S)}</div></div>` : V.vSheet(S, data);
}

// Sheets of Today, the session, the skill map and history.
function sesSheet() {
  const k = S.sheet, ses = S.ses;
  if (ses.on && ['lesnext', 'early', 'stepback', 'prereq'].includes(k)) {
    const b = ses.blocks[ses.block], nx = ses.blocks[ses.block + 1];
    if (k === 'lesnext') return { html: V.vSesNext(ses, sesLine(b)) };
    if (k === 'early') return { html: V.vSesEarly(ses, b.early || sesLine(b), Math.max(1, Math.round((ses.bEnd - (ses.sheetAt || performance.now())) / 60000)), nx && nx.p.part !== 'free' ? nx : null, b.earlyCap, nx) };
    if (k === 'stepback') return { html: V.vSesStep(stepOptions(b), S.pick || 0) };
    if (k === 'prereq') { const p = prereqFor(b); return p ? { html: V.vSesPrereq(p) } : null; }
  }
  if (k === 'skill' && S.skillSel) { const x = skillInfo(S.skillSel); return x ? { html: V.vSkillSheet(x), bg: true } : null; }
  if (k === 'oldrec') { const rec = (data.lessons || [])[S.oldSel]; return rec ? { html: V.vOldSheet(rec, (E.LESSONS.find((l) => l.n === rec.n) || {}).title || ''), bg: true } : null; }
  return null;
}

function mountKb(range, plain) {
  const host = $('kbw');
  const [lo, hi] = range || rangeForWidth(host.clientWidth || 360);
  // song keyboard: keep it about 150 px tall whatever the range
  const whites = [...Array(hi - lo + 1)].filter((_, i) => [0, 2, 4, 5, 7, 9, 11].includes((lo + i) % 12)).length;
  const px = Math.max(110, Math.min(170, window.innerHeight * 0.26));
  kb = buildKeyboard(host, lo, hi, range && !plain ? Math.round((px * whites * 24) / (host.clientWidth || 600)) : 130);
  kbInput = attachPointers(host, () => kb && kb.svg, (m, on) => note(m, on, 'screen'));
}
let rz = 0;
window.addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    if (S.screen === 'song') { if (!kbInput || !kbInput.busy()) mountSong(true); return; }
    if (!kb || kbInput.busy()) return;
    const [lo, hi] = rangeForWidth($('kbw').clientWidth);
    if (lo !== kb.lo || hi !== kb.hi) { mountKb(); if (S.screen === 'train' && S.round && S.round.task) fitKb(S.round.task); S.screen === 'train' ? paintTrain() : S.screen === 'beat' ? beatPaintKb() : paintPlay(); }
  }, 150);
});

/* ---------- free play ---------- */
function paintPlay() {
  if (!kb) return;
  const o = {};
  held.forEach((_, m) => (o[m] = 'held'));
  const labels = {};
  // the notes are named the way the found chord is written: E♭ G B♭, not D♯ G A♯
  const c = E.detectChord([...held.keys()]);
  const sp = c ? Object.fromEntries(E.chordNames(c.root, c.type).map((n) => [E.parseName(n).pc, n])) : {};
  const nameOf = (m) => sp[m % 12] || E.SHARP[m % 12];
  held.forEach((_, m) => (labels[m] = nameOf(m)));
  kb.paint(o, labels);
  $('pc').textContent = E.chordLabel(c) || '—';
  const names = [...held.keys()].sort((a, b) => a - b).map((m) => `<span class="chip">${nameOf(m)}${E.octaveOf(m)}</span>`).join('');
  $('ph').innerHTML = names || '<span class="meta">Play any keys. Names appear here.</span>';
  $('pl').textContent = S.log.slice(0, 12).join('\n') || 'Waiting for events…';
  $('pstat').textContent = V.playStatus(S.midi);
}

/* ---------- training ---------- */
const TIMES = () => [...(data.sessions || []).map((s) => s.a), ...data.rounds.map((r) => r.t), ...(prog.log || []).map((r) => r.t)];
// opts.teach: the round is a teaching repeat (a lesson's New block); a round of fewer than 3 different items is one too.
// Its answers are logged as dependent (dep teach) and never move an item up.
function startRound(kind, list, opts = {}) {
  if (kind === 'read') return readStart();
  let pools;
  // Kinds are never shuffled one by one: a list is grouped by kind, a weak round gets one pool per kind, a mixed round
  // takes its trainers in runs of 5-8 tasks (R.run), and the screen says what the run is ("Now: chords").
  if (kind === 'again') pools = [E.groupKeys(list || [])];
  else if (kind === 'weak') { const w = E.weakest(data.items, 10); pools = [...new Set(w.map(E.groupOf))].map((g) => w.filter((k) => E.groupOf(k) === g)); }
  else if (kind === 'mix') pools = E.mixPools(cfg);
  else if (kind === 'staff') pools = [E.readPool(cfg.read.clef)];
  else pools = [E.poolFor(kind, cfg)];
  pools = pools.filter((p) => p.length);
  if (!pools.length) { toast('Nothing to practice. Turn on at least one option.'); return; }
  if (['note', 'interval', 'chord', 'weak'].includes(kind)) { cfg.lastKind = kind; saveCfg(); }
  // pi: which pool is next (mixed rounds take the trainers in turn); queue: missed tasks that come back two tasks later
  const distinct = new Set(pools.flat().map(E.baseKey)).size;
  // A Weak spot round is no longer than three tasks per weak item: one weak item was asked ten times in a row (2026-12-11).
  const total = kind === 'again' ? pools[0].length : kind === 'weak' ? Math.min(cfg.round, Math.max(3, distinct * 3)) : cfg.round, groups = kind === 'again' ? new Set(pools[0].map(E.groupOf)).size : pools.length;
  const pi0 = kind === 'mix' ? Math.floor(Math.random() * pools.length) : 0;
  const runLen = E.runLength(total, groups), even = kind !== 'again' && pools.some((x) => itemsOf(x) < 2);
  S.round = newRound({ avoid: opts.avoid || null, teach: !!opts.teach || distinct < 3, check: !!opts.check, keys: !!opts.keys, kind, pools, multi: groups > 1, runLen, even, run: { pi: pi0, left: runOf({ even, runLen }, pools[pi0]) }, list: kind === 'again' ? pools[0] : null, total });
  if (S.screen === 'train') show('train'); else go('train');
}
// Each kind comes as one block (a run), as long as every kind has two or more items. A kind with a single item would be
// asked a whole run in a row (one weak note five times, 2026-12-11): then every kind gives each of its items once and
// the kinds take turns, so all items get the same number of tries and none comes twice in a row.
const itemsOf = (pool) => new Set(pool.map(E.baseKey)).size;
const runOf = (R, pool) => (R.even ? Math.min(R.runLen, itemsOf(pool)) : R.runLen);
const newRound = (o) => ({ teach: false, check: false, same: false, dep: null, hintBeforeErr: false, multi: false, runLen: 99, run: { pi: 0, left: 99 }, list: null, results: [], queue: [], served: 0, task: null, m: E.createMatcher({ windowMs: cfg.window }), t0: 0, hint: 0, hs: 0, had: 0, pt: 0, flat: false, listens: 0, errs: 0, wrong: [], fb: '', fbc: '', done: false, show: null, again: false, finished: false, tm: 0, avoid: null, ...o });

// Harmony drills (stage 4): chord steps 1-4 and Build a chord are rounds of this trainer with a fixed task list.
// R.h = { kind: 'chord' | 'build', id, step }. Steps 1-2 are teaching rounds (keys shown, not scored).
function hRound(kind, id, step) {
  const h = E.hState(data);
  // Build a chord: the tasks missed in the round before come first; triads stay on white keys until "Major or minor
  // third" is passed (a session can start the triad step early)
  const L = kind === 'chord' ? E.stepTasks(h, id, step) : { keys: E.buildTasks(step, undefined, undefined, { first: ((h.build.res || [])[step - 1] || {}).miss || [], white: (h.build.now || 1) < 5 }), teach: false };
  S.round = newRound({ kind: kind === 'chord' ? 'chord' : 'build', h: { kind, id, step }, teach: L.teach, list: [...L.keys], pools: [L.keys], total: L.keys.length, prevRep: null });
  if (S.screen === 'train') show('train'); else go('train');
}
const hCap = (R) => (R.h.kind === 'chord' ? R.h.id + ' · step ' + R.h.step + ' · ' + HV.STEP_T[R.h.step - 1] : 'Build a chord · ' + E.H_BUILD[R.h.step - 1].t);
const hTitle = (T) => (T.kind === 'build' ? T.title + ' ' + T.sub : T.h === 'shape' ? T.title + ' · ' + (T.hand === 'l' ? 'left' : 'right') + ' hand' : T.h ? T.title : E.itemLabel(T.key, cfg.blackNames));

const counted = (R) => R.results.filter((r) => !r.again).length;
function nextTask() {
  const R = S.round;
  clearTimeout(R.tm);
  const n = counted(R);
  if (S.ses.over && sesOwn(R)) return sesBlockDone(); // the block's time is up: stop between two tasks
  if (n >= R.total) return finishRound();
  let key, again = false;
  if (R.multi && !R.list && R.run.left <= 0) { R.run.pi++; R.run.left = runOf(R, R.pools[R.run.pi % R.pools.length]); } // the next kind starts
  const pool0 = R.list ? null : R.pools[R.run.pi % R.pools.length], curG = E.groupOf(R.list ? R.list[n] : pool0[0]);
  // a missed task comes back inside a run of its own kind, never right after the same item (it waits one more task)
  const prevB = R.avoid ? E.baseKey(R.avoid) : null;
  // (harmony rounds compare the exact task: every Build a chord task of a step has the same base key, so a missed one
  // never came back although the screen said it would; and it does not jump in right before its own place in the list)
  const q = R.queue.findIndex((x) => x.at <= R.served && (!R.multi || E.groupOf(x.key) === curG) && (R.teach || (R.h ? x.key !== R.avoid && x.key !== R.list[n] : E.baseKey(x.key) !== prevB)));
  if (R.multi && !R.list) R.run.left--;
  if (q >= 0) { key = R.queue.splice(q, 1)[0].key; again = true; }
  else if (R.list) {
    // a check round never serves the same item twice in a row when a later task differs: swap that one in (a lesson's New block keeps its order)
    // (not in harmony rounds: their list is already spread by root, and the swap turned "Major or minor third" into a strict major, minor, major, minor)
    if (!R.teach && !R.h && E.baseKey(R.list[n]) === prevB) { const j = R.list.findIndex((k, i) => i > n && E.baseKey(k) !== prevB); if (j > 0) [R.list[n], R.list[j]] = [R.list[j], R.list[n]]; }
    key = R.list[n];
  } else {
    const pool = pool0;
    // progressions: one key at a time until it is settled (C, then G, then F), then mix; never twice in a row
    const fresh = pool[0].startsWith('prog:') ? pool.find((k) => !(data.items[k] && data.items[k].box >= 2)) : null;
    key = (fresh !== prevB && fresh) || E.pickItem(pool, data.items, { avoid: R.avoid, unlock: R.kind !== 'weak', open: pool[0].startsWith('pitch:') ? 5 : undefined });
  }
  R.same = prevB !== null && E.baseKey(key) === prevB; // only where the pool has one item, or in a New block
  if (R.h) { R.same = R.prevRep === key; R.prevRep = key; } // harmony: build:third@52 then build:third@55 are different tasks
  R.served++;
  R.avoid = key;
  R.task = E.makeTask(key, cfg);
  R.m.startTask(R.task, [...held.keys()]);
  R.hint = 0; R.hs = 0; R.had = 0; clearTimeout(R.pt); clearTimeout(R.wt); R.flash = 0; R.wpend = false; R.played = null; R.stuck = null; R.listens = 0; R.errs = 0; R.wrong = []; R.fb = ''; R.fbc = ''; R.done = false; R.show = null; R.again = again; R.hintBeforeErr = false; R.dep = null; R.u = 0; if (R.keys && !R.h) R.hs = 3; /* a teaching repeat of a session: the key is lit (the sheet says so) */
  R.flat = isFlatTask(R.task);
  R.t0 = performance.now();
  fitKb(R.task);
  paintTrain();
  whyGate(R);
}

// Exact-key tasks: slide the on-screen keyboard by whole octaves so the target keys are on it.
function fitKb(task) {
  if (!kb || S.screen !== 'train' || (kbInput && kbInput.busy())) return;
  const ex = task.steps.filter((s) => s.exact || s.hv === 'hands').flatMap((s) => s.disp);
  let [lo, hi] = rangeForWidth($('kbw').clientWidth || 360);
  if (ex.length) { const a = Math.min(...ex), b = Math.max(...ex); while (a < lo && lo > 21) { lo -= 12; hi -= 12; } while (b > hi && hi < 108) { lo += 12; hi += 12; } }
  if (lo !== kb.lo || hi !== kb.hi) mountKb([lo, hi], true);
}

// Names on the screen follow the task: E♭ major says E♭, never D♯. Exact tasks add the octave.
const isFlatTask = (T) => (T.prog ? /♭/.test(T.steps.map((x) => x.tones).join(' ')) : T.kind === 'chord' ? /♭/.test(T.tones || '') : T.kind === 'interval' ? /♭/.test(T.answer || '') : cfg.blackNames === 'flat');
const nameOf = (R, st, m, oct = false) => ((st.lab || {})[m % 12] || (R.flat ? E.FLAT : E.SHARP)[m % 12]) + (oct ? E.octaveOf(m) : '');
const toWord = (n) => (n === 1 ? 'one octave' : n === 2 ? 'two octaves' : n + ' octaves');

// What to say after a wrong key: where the answer is (single notes), what does not belong (chords), what to press (pairs).
function wrongText(R, st, m, r) {
  const T = R.task, N = (k, oct = st.exact) => nameOf(R, st, k, oct);
  if (r.reason === 'bass') return 'Right notes, but ' + ((st.lab || {})[st.bass] || E.SHARP[st.bass]) + ' must be the lowest';
  if (st.hv === 'pair') { // the third step of an interval: name every wrong key and the two to press
    const v = R.m.view(), bad = Object.keys(v).filter((k) => v[k] === 'bad').map(Number);
    if (!bad.includes(m)) bad.push(m);
    const [a, b] = st.disp.map((k) => (st.hintLab || {})[k]);
    return 'That is ' + bad.sort((x, y) => x - y).map((k) => N(k, true)).join(' + ') + '. Press the two lit keys, ' + a + ' and ' + b + ', at the same time.';
  }
  if (st.ids.length > 2 && st.exact && st.hv === 'chord') { // a chord in exact octaves: a right letter in another octave
    const want = st.ids.find((id) => id % 12 === m % 12);
    if (want !== undefined) { const d = Math.round((want - m) / 12); return 'Right note, wrong octave. ' + N(want, true) + ' is ' + toWord(Math.abs(d)) + ' to the ' + (d > 0 ? 'right' : 'left') + '.'; }
  }
  if (st.ids.length > 2) {
    const title = st.name || T.title;
    return N(m, false) + ' is not in ' + title + (R.errs >= 2 && (st.tones || T.tones) ? ' · ' + title + ' is ' + (st.tones || T.tones) + ' (counts as a hint)' : '');
  }
  const pc = m % 12, black = !E.isWhite(m);
  if (st.any) { // first note of an interval, any octave: how to find the letter
    const want = st.ids[0];
    return 'That is ' + N(m, true) + '. First find ' + E.article(E.SHARP[want]) + ': ' + E.landmark(want, 'it');
  }
  const want = st.exact ? st.ids[0] : null;
  if (st.exact && pc === want % 12) { // right letter, other octave
    const d = Math.round((want - m) / 12);
    return 'Right note, wrong octave. ' + N(want, true) + ' is ' + toWord(Math.abs(d)) + ' to the ' + (d > 0 ? 'right' : 'left') + '.';
  }
  let best = want;
  if (best === null) for (let k = m - 6; k <= m + 6; k++) if (E.pcOf(k) === st.ids[0] && (best === null || Math.abs(k - m) < Math.abs(best - m))) best = k;
  const subj = T.kind === 'note' && T.title ? T.title.split(' / ')[0] : T.kind === 'interval' ? 'Your second note' : 'The note';
  const side = best > m ? 'right' : 'left', dist = Math.abs(best - m), tw = E.isWhite(best);
  let where;
  if (dist > 12) where = 'more than an octave to the ' + side;
  else if (black && tw && dist === 1) where = 'the white key just to the ' + side;
  else if (!black && !tw && dist === 1) where = 'the black key just to the ' + side;
  else if (!black && tw) { let wk = 0; for (let k = Math.min(m, best) + 1; k <= Math.max(m, best); k++) if (E.isWhite(k)) wk++; where = wk + (wk === 1 ? ' white key' : ' white keys') + ' to the ' + side; }
  else where = dist + ' keys to the ' + side + ' (black keys count)';
  return 'That is ' + N(m) + (black ? ' (black key)' : '') + '. ' + subj + ' is ' + where + '.';
}

// A chord that is only partly down says how many keys are missing; letting go says to hold them.
function chordNudge(R) {
  clearTimeout(R.pt);
  const st = R.m.step;
  if (!st || (st.hv !== 'chord' && st.hv !== 'hands') || R.done || R.show) return;
  const v = R.m.view();
  if (!Object.keys(v).some((k) => v[k] === 'ok') || Object.keys(v).some((k) => v[k] === 'bad')) return;
  const mine = R.task, k = R.m.stepIndex;
  R.pt = setTimeout(() => {
    if (S.round !== R || R.task !== mine || R.m.stepIndex !== k || R.done || R.show || S.screen !== 'train') return;
    const w = R.m.view(), have = [...new Set(Object.keys(w).filter((x) => w[x] === 'ok').map((x) => +x % 12))];
    if (!have.length || Object.keys(w).some((x) => w[x] === 'bad') || have.length >= st.ids.length && st.hv !== 'hands') return;
    if (st.hv === 'hands') { R.fb = 'One ' + st.one + ' is down. Keep it down and play ' + E.article(st.one) + ' in another octave with your other hand.'; R.fbc = 'warn'; paintTrain(); return; }
    const n = st.ids.length, miss = n - have.length, title = st.name || R.task.title, names = have.map((p) => (st.lab || {})[p] || E.SHARP[p]);
    R.fb = n > 3 ? have.length + ' of ' + n + ' keys. ' + title + ' has ' + (n === 4 ? 'four' : n) + ' notes: add ' + (miss === 1 ? 'one more' : miss + ' more') + '.'
      : have.length + ' of ' + n + ' keys: ' + names.join(' and ') + '. ' + title + ' has ' + (miss === 1 ? 'one more note' : miss + ' more notes') + '. Keep them down and add ' + (miss === 1 ? 'it' : 'them') + '.';
    R.fbc = 'warn';
    paintTrain();
  }, 1000);
}

function trainKey(m, on, t, vel) {
  const R = S.round;
  if (!R || !R.task || R.finished || R.show) return;
  const st = R.m.step;
  const r = on ? R.m.press(m, t, vel) : R.m.release(m, t);
  // 0.28.0: the wrong key stays red on the keyboard until the next key or the next task (it used to show only while held)
  if (on && r.type !== 'ghost') R.stuck = r.type === 'wrong' ? m : null;
  if (r.type === 'wrong') {
    if (!R.errs) R.hintBeforeErr = hintsOf(R) > 0; // a hint or Listen already used: this attempt was not alone
    R.errs++;
    if (r.id !== undefined) R.wrong.push(st.exact && R.task.kind === 'chord' ? r.id % 12 : r.id); // what was pressed instead, as a note letter
    clearTimeout(R.pt);
    if (R.h || R.task.h) hWrong(R, m, r); // a harmony task says what was played, also inside a Weak spot round
    else { R.fb = wrongText(R, st, m, r); R.fbc = 'bad'; }
    if (!R.h) {
      if (st.hv === 'chord' && R.errs >= 2 && R.hs < 1) { R.hs = 1; R.hint = Math.max(R.hint, 1); } // naming the tones is a hint
      if (R.errs === 3 && R.hs < 3) { R.hs = 3; R.hint = 3; } // third miss: show the key (the message above says what to play)
    }
  } else if (r.type === 'step') { // the hint text stays after the wrong key is let go: it says where to look
    R.fb = ''; R.fbc = ''; R.hs = 0; R.had = 0; clearTimeout(R.pt); clearTimeout(R.wt); R.flash = 0;
    if (R.task.kind === 'interval') fitKb(R.task); // the next notes are counted from the key that was pressed
  } else if (r.type === 'done') {
    clearTimeout(R.pt);
    stepDone(t);
  } else if (r.type === 'ok') {
    R.had++;
    const v = R.m.view();
    if (R.fbc && !Object.keys(v).some((k) => v[k] === 'bad')) { R.fb = ''; R.fbc = ''; } // the old message goes with the first good key
    chordNudge(R);
  } else if (r.type === 'release' && st.hv === 'chord' && R.had && R.fbc !== 'bad' && !R.wpend && !Object.keys(R.m.view()).length) {
    R.had = 0; clearTimeout(R.pt);
    R.fb = st.ids.length === 2 ? 'Keep both keys down: they must sound together.' : 'Keep the keys down: all notes of the chord must sound together.'; R.fbc = 'warn';
  } else if (r.type === 'release') chordNudge(R);
  paintTrain();
}

// One place that stores an answered or skipped task: item stats plus the raw attempt log.
// dep: why the answer does not show what is known alone (E.depReasons); a hint counts only when it came before any wrong key.
function record(res) {
  const R = S.round;
  R.dep = E.depReasons({ again: R.again, same: R.same, hint: res.hints > 0 && (!R.errs || R.hintBeforeErr), teach: R.teach, explain: !!R.u });
  res.dep = R.dep;
  E.recordAnswer(data.items, R.task.key, res);
  breakFeed({ ok: !!res.first, ms: res.ms });
  const ent = E.attemptEntry({ task: R.task, res, trace: R.m.trace, shownAt: R.t0, now: Date.now(), mode: R.h ? 'harmony' : inSes(R) ? 'session' : ['weak', 'mix', 'again'].includes(R.kind) ? R.kind : 'practice' });
  if (R.h) { ent.dep = [...(R.dep || [])]; ent.hs = R.h.kind + ':' + (R.h.id ? R.h.id + ':' : '') + R.h.step; }
  if (R.u) ent.u = 1; // "? I don't understand" was opened: not a wrong answer, a task that was not understood
  { const cz = res.errs ? E.causeOf(R.task, res.wrong) : null; if (cz) ent.cause = cz; }
  E.logAttempt(data, ent);
  touch('task');
  saveData();
}
const hintsOf = (R) => Math.max(R.hint, R.listens ? 1 : 0); // Listen plays the answer: it is a hint

function stepDone(t) {
  const R = S.round, key = R.task.key;
  const ms = Math.max(0, t - R.t0);
  const hints = hintsOf(R);
  const first = !R.errs && !hints;
  const tm = E.answerTiming(R.m.trace, R.t0, R.m.step.ids.length);
  record({ ms, errs: R.errs, hints, listens: R.listens, skipped: false, wrong: R.wrong, span: tm.span, again: R.again });
  const gap = tm.gaps.length ? Math.max(...tm.gaps) : 0; // ms between the keys of a chord
  R.results.push({ key, rep: R.task.rep || key, title: R.h ? hTitle(R.task) : E.itemLabel(key, cfg.blackNames), ms, errs: R.errs, hints, first, skipped: false, again: R.again, gap, dep: R.dep, teach: R.teach });
  if (R.errs && !R.again && !R.teach && !R.check) R.queue.push({ at: R.served + 2, key: R.task.rep || key }); // a check asks each item once
  R.done = true; clearTimeout(R.wt); R.flash = 0;
  { const v = R.m.view(); R.played = Object.keys(v).filter((k) => v[k] === 'ok').map(Number); }
  R.fb = R.h ? (R.teach ? 'Right · learning step, with help' : (R.dep || []).length ? 'Right · ' + (R.dep.includes('hint') ? 'after a hint' : R.dep.includes('again') ? 'second try' : 'same task again') + ', not counted' : !first ? 'Right · ' + V.fmt(ms) + ' · not first try' : V.fmt(ms) + (R.h.kind === 'chord' && R.h.step === 4 ? (ms < E.H_RULES.mixed.each ? ' · under 3 s' : ' · first try, over 3 s') : ' · first try'))
    : 'Correct · ' + V.fmt(ms) + (first ? ' · first try' : '') + (key.startsWith('chord:') && tm.span > E.CHORD_SPAN_MS ? ' · next time press it in one move' : '');
  R.fbc = 'ok';
  if (cfg.autoNext) {
    const mine = R;
    R.tm = setTimeout(() => { if (S.round === mine && S.screen === 'train') nextTask(); }, 1000);
  }
}

// Skip: store it, then show and play the answer before moving on.
function skip() {
  const R = S.round;
  if (R.done || R.show) return nextTask();
  const key = R.task.key, hints = hintsOf(R);
  record({ ms: 0, errs: R.errs, hints, listens: R.listens, skipped: true, wrong: R.wrong, again: R.again });
  R.results.push({ key, rep: R.task.rep || key, title: R.h ? hTitle(R.task) : E.itemLabel(key, cfg.blackNames), ms: 0, errs: Math.max(1, R.errs), hints, first: false, skipped: true, again: R.again, dep: R.dep, teach: R.teach });
  if (!R.again && !R.teach && !R.check) R.queue.push({ at: R.served + 2, key: R.task.rep || key });
  const st = R.task.prog ? R.m.step : R.task.steps[R.task.steps.length - 1];
  R.show = st;
  tones(st.disp);
  R.fb = (R.h ? 'Skipped · here it is: ' : 'Answer: ') + st.disp.map((m) => (st.hintLab || {})[m] || E.SHARP[m % 12]).join(' – ') + (R.h && !R.teach ? '. It comes back later' : '');
  R.fbc = R.h ? 'bad' : '';
  const mine = R;
  R.tm = setTimeout(() => { if (S.round === mine && S.screen === 'train') nextTask(); }, 2300);
  paintTrain();
}

function listenTask() {
  const R = S.round, st = R.show || R.m.step;
  if (R.check && !R.done && !R.show) return; // Listen plays the answer: not in a check
  if (R.task.kind === 'interval') tones(R.task.steps[2].disp, 450); else tones(st.disp);
  if (!R.done && !R.show) { R.listens++; R.fb = 'Listen counts as a hint for this task.'; R.fbc = ''; paintTrain(); }
}

function finishRound() {
  const R = S.round;
  R.finished = true;
  if (R.h) return hFinish(R);
  const own = R.results.filter((r) => !r.again), ind = R.results.filter((r) => !r.dep);
  data.rounds.push({ t: Date.now(), kind: R.kind, n: own.length, ok: own.filter((r) => r.first).length, med: E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms)), ni: ind.length, oki: ind.filter((r) => r.first).length });
  data.rounds = data.rounds.slice(-300);
  saveData();
  if (inSes(R)) return sesBlockDone(); // in a session the next block follows, the session has its own summary
  go('summary');
}

// The hint ladder. Only the answer is ever orange; every step also writes a line in the message field (hintLine).
//   notes:     1 outline of the black-key group next to the answer, 2 letters on the white keys, 3 the key
//   intervals: 1 the rule in words, 2 the keys counted 1, 2, 3 from the first note, 3 the second key
//   chords:    1 the notes in words, 2 letters on the white keys, 3 the keys of the chord
function trainView() {
  const R = S.round, st = R.show || R.m.step, o = {}, labels = {}, h = R.show ? 3 : R.hs;
  // a Build a chord task keeps its own spelling (a minor third up from F is A♭, it was labelled G♯3 after the answer)
  const lab = (m) => (R.task.h && (st.hintLab || {})[m]) || nameOf(R, st, m, !!(st.exact || st.any || st.hv === 'hands'));
  if (st.root !== undefined) { o[st.root] = 'root'; labels[st.root] = (st.hintLab || {})[st.root]; }
  if (R.task.h === 'build' && R.task.root !== undefined) { o[R.task.root] = 'root'; labels[R.task.root] = (st.hintLab || {})[R.task.root]; } // Build a chord in a Weak spot round: the given note is lit
  if ((st.hv === 'land' || st.hv === 'hands') && h >= 1 && h < 3) { // outline the black keys that surround the answer
    for (const m0 of st.disp) {
      const c = Math.floor(m0 / 12) * 12;
      for (const pc of E.groupSize(m0) === 2 ? [1, 3] : [6, 8, 10]) if (c + pc >= kb.lo && c + pc <= kb.hi) o[c + pc] = 'grp';
    }
  }
  if (h === 2 && (st.hv === 'land' || st.hv === 'chord' || st.hv === 'hands')) for (let m = kb.lo; m <= kb.hi; m++) if (E.isWhite(m)) labels[m] = m % 12 === 0 ? 'C' + E.octaveOf(m) : E.SHARP[m % 12];
  if (st.hv === 'count' && h >= 2) (st.count || []).forEach((c) => { o[c.m] = 'cnt'; labels[c.m] = String(c.n); });
  if (R.task.band !== undefined && st.hv === 'chord' && !R.done && !R.show && h < 3) for (let m = 12 * (R.task.band + 1); m < 12 * (R.task.band + 2); m++) if (m >= kb.lo && m <= kb.hi) o[m] = 'band'; // the octave to play in
  if (h >= 3 || st.hv === 'pair') { st.disp.forEach((m) => (o[m] = 'tgt')); Object.assign(labels, st.hintLab); }
  const v = R.m.view();
  for (const m in v) { o[m] = v[m]; labels[m] = lab(+m); }
  if (R.stuck != null && !R.show && !R.done && [undefined, 'grp', 'band', 'cnt'].includes(o[R.stuck])) { o[R.stuck] = 'bad'; labels[R.stuck] = lab(R.stuck); }
  return [o, labels];
}
const hintLine = (R, st) => (R.hs && !R.done && !R.show && (st.hints || [])[R.hs - 1] ? (R.keys ? '' : 'Hint ' + R.hs + ' · ') + st.hints[R.hs - 1] : ''); // a teaching repeat shows the key: no hint number

function paintTrain() {
  const R = S.round;
  if (S.screen !== 'train' || !R || !R.task || !kb) return;
  if (R.h) return hPaint(R);
  const T = R.task, st = R.show || R.m.step, open = R.hs || R.done || R.show;
  $('tk').textContent = (R.again ? 'Again · ' : '') + (R.multi ? 'Now: ' + E.GROUP_LABEL[E.groupOf(T.key)] : T.k);
  const withStaff = T.staff && (T.kind === 'note' || cfg.intervals.prompt === 'Staff');
  const sb = $('tstaff'), sk = withStaff ? T.key + T.title : '';
  if (sb.dataset.k !== sk) { sb.dataset.k = sk; sb.innerHTML = withStaff ? V.staff(T.staff, T.kind === 'note' && T.clef ? T.clef : 'grand') : ''; }
  const tt = $('tt');
  if (T.h === 'chord') tt.innerHTML = hesc(T.title) + kindWord(T);
  else tt.textContent = T.prog ? st.name : T.title || (R.done || R.show ? T.answer : '');
  tt.className = 'big' + (T.kind === 'interval' || T.prog || withStaff ? ' sm' : '');
  $('tp').innerHTML = T.prog ? T.prog.map((c, i) => `<span class="${R.done || i < R.m.stepIndex ? 'done' : i === R.m.stepIndex ? 'cur' : ''}">${c}</span>`).join('') : '';
  const tones = st.tones || T.tones;
  $('ts').textContent = T.prog ? (open ? tones + ' · ' : '') + 'chord ' + (R.m.stepIndex + 1) + ' of ' + T.prog.length + ' · ' + T.sub
    : T.kind === 'chord' ? (open ? tones + ' · ' : '') + T.sub
      : T.kind === 'interval' ? (R.done ? T.summary : st.say) : T.sub;
  const f = $('tf'), hl = R.fb ? '' : hintLine(R, st);
  const how = !R.fb && !hl && !R.done && !R.show && T.h && T.how ? T.how + (T.gen ? '. ' + T.gen : '') : ''; // a harmony task in a Weak spot round: what to play, in one line
  f.className = 'fb ' + (hl ? 'hint' : how ? '' : R.fbc);
  f.textContent = R.fb || hl || how || ' ';
  const n = counted(R);
  $('pbar').style.width = (n / R.total) * 100 + '%';
  $('pcount').textContent = Math.min(n + (R.again || R.done || R.show ? 0 : 1), R.total) + ' / ' + R.total; // the number of the task on the screen (it used to jump ahead once the task was answered)
  $('hintBtn').textContent = 'Hint' + (R.hs ? ' · ' + (T.h ? (R.hs >= 3 ? 2 : 1) + '/2' : R.hs + '/3') : '');
  $('whyBtn').hidden = !!R.check || !E.typeOf(R.task) || R.done || !!R.show; $('hintBtn').hidden = !!R.check || !!R.keys; $('listenBtn').hidden = !!R.check && !R.done && !R.show;
  $('nextBtn').hidden = !((R.done && !cfg.autoNext) || R.show);
  const own = R.results.filter((r) => !r.again);
  const firsts = own.filter((r) => r.first).length;
  const acc = own.length ? Math.round((firsts / own.length) * 100) + '%' : '—';
  const med = E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms));
  $('sAcc').textContent = 'Accuracy ' + acc;
  $('sMed').textContent = 'Median ' + (med ? V.fmt(med) : '—');
  $('sAcc2').textContent = acc;
  $('alog').innerHTML = V.answersLog(R.results);
  const [o, labels] = trainView();
  kb.paint(o, labels);
}


/* ---------- Harmony drills: chord steps, Build a chord, chords on the beat (redesign stage 4) ---------- */
cfg.harmony = { cmode: 'steps', bmode: 'build', hand: 'l', every: 2, ...(cfg.harmony || {}) };
// What the Practice screen lists (Chords › Steps / Changes, Build a chord). A cold-check line only once the skill map runs.
// Step 6 "In a piece": a piece with left-hand patterns is taken with whole chords ("Chord on beat 1"), whatever pattern
// is picked for it in Songs; its left-hand runs are stored under that variant's id, which is what pieceDone reads.
const hSongs = () => realSongs().filter((s) => !s.songOnly).map((s) => (E.hasPatterns(s) && s.lhp.pats.includes('chord1') ? E.withPattern(s, 'chord1') : s));
S.hmodel = () => {
  const H = E.hModel(data, { songs: hSongs(), prog });
  let closed = false;
  for (const c of H.chords) {
    // the bars of the piece had a clean Learn run: the sixth step is done (nothing ever set it before)
    if (c.now === 6 && c.pieceDone && E.stepSixDone(E.hState(data), c.id)) { c.now = 7; c.res = E.hState(data).ch[c.id].res; closed = true; }
    const sk = (data.skills || {})['ha.name.' + E.hChordKey(c.id).slice(6)]; if (sk && 'PR'.includes(sk.s) && c.now >= 5) c.cold = 'Cold check: tomorrow, then in 4+ days. The first try of the day counts.';
  }
  if (closed) saveData();
  return H;
};

// A wrong answer in a harmony task: wait a moment for the rest of the chord, then say what was played and what is right.
// The answer lights up for a while (it is a retry from now on, so it is not counted anyway); it also comes back later.
function hWrong(R, m, r) {
  const T = R.task, si = R.m.stepIndex, mine = T, n0 = R.m.trace.length; // the wrong press is the last event of the trace
  clearTimeout(R.wt);
  R.wpend = true;
  const say = () => {
    R.wpend = false;
    if (S.round !== R || R.task !== mine || R.done || R.show) return;
    // the keys down with the wrong one (since the task began), and the ones pressed right after it
    const down = new Set();
    R.m.trace.forEach((e, i) => { if (e[2] > 0) down.add(e[1]); else if (i < n0) down.delete(e[1]); });
    const keys = [...down, m];
    // the single notes of steps 3 and 4 are plain tasks: they get the trainer's own text (hWrongText threw on them)
    const text = T.h ? E.hWrongText(T, keys, si, r.reason) : wrongText(R, R.m.step || T.steps[0], m, r).replace(/\.$/, '');
    R.fb = text + (R.h && !T.show ? '. Try again; it also comes back later' : '');
    R.fbc = 'bad';
    if (R.h && !T.show) { R.flash = performance.now() + 2600; R.wt = setTimeout(() => { if (S.round === R && R.task === mine) { R.flash = 0; paintTrain(); } }, 2650); }
    paintTrain();
  };
  if (r.reason === 'bass' || T.h === 'tone' || !T.h) say(); else R.wt = setTimeout(say, 160);
}
const fitOct = (ms) => { if (!kb || !ms.length) return ms; let s = 0; while (ms[0] + s < kb.lo) s += 12; while (ms[ms.length - 1] + s > kb.hi && ms[0] + s - 12 >= kb.lo) s -= 12; return ms.map((m) => m + s); };
// Keyboard of a harmony task: the keys stay hidden unless the step teaches them, a hint lights them or after a miss.
function hView(R) {
  const T = R.task, st = R.show || R.m.step, o = {}, lab = {}, fg = {}, hl = st.hintLab || {};
  const lit = T.show || R.hs >= 3 || !!R.show || (R.flash && performance.now() < R.flash);
  const disp = st.exact ? st.disp : fitOct(st.disp), dl = Object.fromEntries(disp.map((m, i) => [m, hl[st.disp[i]]]));
  if (T.root !== undefined) { o[T.root] = 'root'; lab[T.root] = hl[T.root]; }
  if (T.h === 'tone' && !R.done && !R.show) {
    const all = T.steps[T.steps.length - 1].ids, i = R.m.stepIndex;
    all.forEach((m, j) => { o[m] = i >= all.length ? 'tgt' : j < i ? 'ok' : j === i ? 'tgt' : 'cnt'; lab[m] = hl[m]; });
  } else if (R.done && !st.exact && R.played && R.played.length && R.played.every((m) => m >= kb.lo && m <= kb.hi)) {
    // an any-octave answer: the keys he played stay green (the app used to light the same chord in a second octave)
    R.played.forEach((m) => { o[m] = 'ok'; lab[m] = (st.lab || {})[m % 12] || E.SHARP[m % 12]; });
  } else if (lit || R.done) disp.forEach((m) => { o[m] = m === T.root ? 'root' : R.done ? 'ok' : 'tgt'; lab[m] = dl[m]; });
  if (T.fingers && lit) Object.assign(fg, T.fingers);
  const v = R.m.view(), names = st.lab || {};
  for (const m in v) { o[m] = v[m]; lab[m] = hl[m] || names[m % 12] || E.SHARP[m % 12]; }
  if (R.stuck != null && !R.show && !R.done && (o[R.stuck] == null || o[R.stuck] === 'cnt' || o[R.stuck] === 'band')) { o[R.stuck] = 'bad'; lab[R.stuck] = hl[R.stuck] || names[R.stuck % 12] || E.SHARP[R.stuck % 12]; }
  return [o, lab, fg];
}
// The word under a big letter in a chord round: "F chord" or "F note", so a chord and a single note never look the same.
const kindWord = (T) => (T.kind === 'chord' || T.what === 'triad' ? '<span class="tkind">chord</span>' : T.kind === 'note' ? '<span class="tkind">note</span>' : '');
function hPaint(R) {
  const T = R.task, st = R.show || R.m.step;
  // a task of another chord or a single note mixed into this chord's round: the header must not name this round's
  // chord over another letter (Viktor 2026-12-13: "C · step 4 · Mixed · Play the chord" over a big F)
  const mixIn = R.h.kind === 'chord' && T.chord !== R.h.id;
  $('tk').textContent = (R.again ? 'Again · ' : '') + (mixIn ? 'Mixed in · ' + (T.kind === 'chord' ? 'play another chord' : T.kind === 'build' ? 'build a chord from its root' : 'play one note') : hCap(R) + ' · ' + T.k);
  $('th').innerHTML = HV.handTag(T.hand);
  $('tstaff').innerHTML = '';
  const tt = $('tt');
  tt.innerHTML = hesc(T.title) + kindWord(T);
  tt.className = 'big' + (T.title.length > 4 ? ' sm' : '');
  const si = R.m.stepIndex;
  $('tp').innerHTML = T.chips ? T.chips.map((c, j) => `<span class="${R.done || j < si ? 'done' : j === si ? 'cur' : ''}">${c}</span>`).join('')
    : T.rep4 !== undefined ? ['L1', 'L2', 'R1', 'R2'].map((c, j) => `<span class="${j < T.rep4 || (R.done && j === T.rep4) ? 'done' : j === T.rep4 ? 'cur' : ''}">${c}</span>`).join('') : '';
  $('ts').textContent = T.h === 'tone' ? (R.done ? T.sub : st.say) : T.kind === 'note' ? 'one key · any octave' : T.sub;
  const hl = !R.fb && R.hs && !R.done && !R.show ? (st.hints || [])[R.hs - 1] || '' : '';
  const f = $('tf');
  // Build a chord: what to play, in one line; until the step is passed the rule itself stands next to it (a session
  // starts the round without the setup screen, so "Third up from B3" alone said nothing to a first-timer)
  const gen = T.gen && ((R.h.kind === 'build' && (E.hState(data).build.now || 1) <= R.h.step) || mixIn) ? '. ' + T.gen : '';
  const mixHow = !mixIn ? '' : T.kind === 'chord' ? 'Another chord you know, mixed in with ' + R.h.id + '.' : 'One key, not a chord.';
  const how = !R.fb && !hl && !R.done && !R.show && (T.how || mixHow) ? (T.how ? T.how + gen : mixHow) : '';
  f.className = 'fb ' + (hl ? 'hint' : how ? '' : R.fbc);
  f.textContent = R.fb || hl || how || ' ';
  const n = counted(R);
  $('pbar').style.width = (n / R.total) * 100 + '%';
  $('pcount').textContent = Math.min(n + (R.again || R.done || R.show ? 0 : 1), R.total) + ' / ' + R.total;
  const hb = $('hintBtn');
  hb.textContent = R.hs ? 'Hint ' + (R.hs >= 3 ? 2 : 1) + '/2' : 'Hint';
  hb.disabled = !!T.show || R.hs >= 3 || R.done || !!R.show;
  $('whyBtn').hidden = !!R.check || !E.typeOf(R.task) || R.done || !!R.show;
  $('nextBtn').hidden = !((R.done && !cfg.autoNext) || R.show);
  const own = R.results.filter((r) => !(r.dep && r.dep.length) && !r.again && !r.teach), firsts = own.filter((r) => r.first).length;
  const med = E.median(own.filter((r) => r.first).map((r) => r.ms));
  $('sAcc').textContent = own.length ? firsts + '/' + own.length + ' first try' : R.teach ? 'Learning step: not scored' : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) : '';
  $('sAcc2').textContent = own.length ? firsts + '/' + own.length : '—';
  $('sAccL').textContent = 'first try, counted answers';
  $('alog').innerHTML = HV.hAnswers(R.results);
  const [o, labels, fg] = hView(R);
  kb.paint(o, labels, fg);
}
// Hint: harmony tasks have two (the rule in words, then the keys lit); the other trainers three.
function hintTask() {
  const R = S.round;
  if (!R || R.done || R.show || R.check) return; // a check of a session: first tries, no hints
  // a harmony task inside a Weak spot round has the same two (its second rung was an empty line over lettered white keys)
  if (R.h || R.task.h) { if (R.task.show || R.hs >= 3) return; R.hs = R.hs ? 3 : 1; R.hint = Math.max(R.hint, R.hs); R.fb = ''; R.fbc = ''; clearTimeout(R.wt); paintTrain(); return; }
  if (R.hs < 3) { R.hs++; R.hint = Math.max(R.hint, R.hs); R.fb = ''; R.fbc = ''; paintTrain(); }
}
function hFinish(R) {
  const h = E.hState(data), res = R.results.map((r) => ({ ok: r.first, ms: r.ms, dep: r.dep || [], teach: !!r.teach, again: r.again, title: r.title, rep: r.rep }));
  const M = R.h.kind === 'chord' ? E.finishSteps(h, R.h.id, R.h.step, res, Date.now()) : E.finishBuild(h, R.h.step, res, Date.now());
  if (M.pass) { if (R.h.kind === 'build') S.hbsel = 0; else S.hssel = 0; } // Practice shows the step that just opened, not the passed one with Start on it
  M.what = R.h.kind === 'chord' ? R.h.id + ' · step ' + R.h.step + ' · ' + HV.STEP_T[R.h.step - 1] : 'Build a chord · ' + E.H_BUILD[R.h.step - 1].t;
  const own = R.results.filter((r) => !(r.dep && r.dep.length) && !r.again);
  data.rounds.push({ t: Date.now(), kind: R.kind, n: R.results.filter((r) => !r.again).length, ok: R.results.filter((r) => !r.again && r.first).length, med: E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms)), ni: own.length, oki: own.filter((r) => r.first).length, hs: M.what });
  data.rounds = data.rounds.slice(-300);
  saveData();
  S.hsum = M;
  if (sesOwn(R)) return sesDrillDone(M.what + ': ' + (M.teach ? 'done' : M.first + ' of ' + M.n + ' first try'));
  go('hsum');
}
// Start a chord step: 1-4 are task rounds, 5 is on the beat, 6 opens the piece in Songs (left hand, Learn).
function hStep(id, step) {
  if (step <= 4) return hRound('chord', id, step);
  if (step === 5) return beatStart('step5', id);
  const c = S.hmodel().chords.find((x) => x.id === id);
  if (!c || !c.piece) { toast('None of your pieces uses ' + id + ' yet'); return; }
  if (c.piece.need) { toast(c.piece.title + ' also has ' + c.piece.need.join(' and ') + ': step 6 opens when ' + (c.piece.need.length > 1 ? 'they reach' : 'it reaches') + ' step 3'); return; }
  openSong(c.piece.song, c.piece.ph, 'L', { from: c.piece.from, to: c.piece.to, mode: 'notes', hide: false, metro: false });
}
function hAct(a, v, t) {
  const H = () => S.hmodel();
  switch (a) {
    case 'h-toast': toast(v); break;
    case 'h-csel': S.hsel = +v; S.hssel = 0; show('practice'); if (window.innerWidth < 600) { const c = $('ccard'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); } break;
    case 'h-ssel': S.hssel = +v; show('practice'); break;
    case 'h-psel': S.hpsel = v.startsWith('c') ? v : +v; show('practice'); break;
    case 'h-bsel': S.hbsel = +v; show('practice'); break;
    case 'h-cstart': hStep(t.dataset.id, +v); break;
    case 'h-bdstart': S.hbsel = +v; hRound('build', null, +v); break;
    case 'h-beat': { const M = H(); if (v === 'chain') beatStart('chain', M.chains[+t.dataset.i].seq); else { const p = M.pairs[+t.dataset.i]; beatStart('pair', [p.a, p.b]); } break; }
    case 'h-again': { const M = S.hsum; if (M) hRound(M.kind, M.id, M.step); break; }
    case 'h-bagain': { const M = S.bsum; if (M) beatStart(M.type, M.type === 'pair' ? M.key.split('-') : M.type === 'chain' ? M.key.split('>') : M.key); break; }
    case 'h-bend': { const D = S.beat; if (D && D.marks.length > 1 && !D.done) beatEnd(); else { beatStop(); go('practice'); } break; }
    case 'h-bhint': { const D = S.beat; if (D && !D.done) { D.hint = true; beatKbShow(); beatPaint(); } break; }
    case 'h-close': beatStop(); if (S.beat) { S.beat.done = true; pmFree(S.beat); } go('practice'); break;
    case 'h-back': go('practice'); break;
  }
}

// ---- chords on the beat: Chord changes (pairs, chains) and chord step 5 ----
// The click runs from Start; the first right chord sets the start (snapped to the nearest click, as Songs start C);
// then chord i is due on beat b0 + i * every. A landing = every key of the chord down (root lowest); keys held from
// the chord before count when they belong to the new one (common tones), stray old keys being let go are ignored.
let beatRaf = 0, beatTm = 0;
function beatStop() { cancelAnimationFrame(beatRaf); clearTimeout(beatTm); }
// o: { hand, every } for a caller that wants its own; a session always plays the course form (left hand, a chord
// every 2 beats), the Hand / Chord every switches of Practice are for free rounds.
function beatStart(type, arg, o = {}) {
  beatStop();
  const set = S.ses.on ? { hand: 'l', every: 2 } : { hand: cfg.harmony.hand, every: +cfg.harmony.every };
  const P = E.beatPlan(E.hState(data), type, arg, { ...set, ...o });
  try { audio(); latGuess(); } catch (_) { /* no sound: the dots still show the beat */ }
  const bm = 60000 / P.bpm;
  // lat: the delay between the click that is heard and the key the app gets (tap calibration, as Songs Rhythm): every key time is moved back by it
  if (S.beat) pmFree(S.beat);
  S.beat = { ...P, beatMs: bm, tol: E.beatTol(bm), lat: latMs().ms, marks: [], i: 0, started: false, t0: performance.now() + 400, b0: 0, beatN: -1, sched: -1, last: null, done: false, hint: false, fresh: new Map(), prev: [], rel: new Map(), landT: 0, frame: 0 };
  beatPm(S.beat);
  if (S.screen === 'beat') show('beat'); else go('beat');
}
const beatDue = (D, i) => D.t0 + (D.b0 + i * D.every) * D.beatMs;
// Piano click (0.49.3): the piano's metronome gives the beat of the changes (a bar = one chord's beats); the phone does not click.
const beatPer = (D) => (D.every >= 2 && D.every <= 6 ? D.every : 4);
function beatPm(D) {
  D.pm = Number.isInteger(D.bpm) && pmGo(D.bpm, beatPer(D), D) ? { since: performance.now(), on: 0 } : null;
  if (D.pm) D.lat = 0; // the piano's clicks and keys share its delay
  D.pmNote = D.pm && !pm.state().ready ? PM_UNSURE : '';
}
function beatPmWait(D, now) {
  const M = D.pm;
  if (!M || M.on || D.started) return;
  const g = pmGrid(D.beatMs);
  if (g) { M.on = 1; D.t0 = g.t + Math.max(0, Math.ceil((now + 400 - g.t) / D.beatMs)) * D.beatMs; D.sched = Math.floor((now - D.t0) / D.beatMs); }
  else if (now - M.since > 2500) { M.on = 2; D.pmNote = PM_NONE; beatPaint(); }
  else D.t0 = Math.max(D.t0, now + 400);
}
const BEAT_GAP = 1200; // ms without a frame = the app was in the background (frames stop there)
function beatLoop() {
  const D = S.beat;
  const f = () => {
    if (S.screen !== 'beat' || !D || D.done || S.beat !== D) return;
    const now = performance.now();
    // Back from the background (screen locked, a call, another app): the round starts over. It used to mark every
    // chord that had been due as missed, count the round and fire all the skipped clicks at once.
    if (D.frame && now - D.frame > BEAT_GAP) {
      const was = D.started;
      Object.assign(D, { marks: [], i: 0, started: false, t0: now + 400, b0: 0, beatN: -1, sched: -1, last: was ? { k: 'paused' } : D.last, fresh: new Map(), prev: [], rel: new Map(), landT: 0 });
      if (D.pm) beatPm(D); // the piano's metronome was stopped while away
      beatPaint();
    }
    D.frame = now;
    beatPmWait(D, now);
    const b = Math.floor((now - D.t0) / D.beatMs);
    // schedule the next click a little ahead so the audio clock places it exactly (never a click that is already a beat old)
    while (D.sched < b + 1) { D.sched++; const at = D.t0 + D.sched * D.beatMs; if (D.sched >= 0 && at > now - D.beatMs && !D.pm) clickAt(at, D.started && (((D.sched - D.b0) % D.every) + D.every) % D.every === 0); }
    if (b !== D.beatN) { D.beatN = b; const el = $('bdots'); if (el) el.innerHTML = HV.beatDots(D, b); }
    if (D.kbOpen && D.type !== 'step5' && now >= (D.kbUntil || 0)) beatPaintKb(); // the two beats with keys are over
    if (D.started && D.i < D.seq.length && now - (D.lat || 0) > beatDue(D, D.i) + E.lateLimit(D.beatMs, D.every)) {
      D.marks[D.i] = { k: 'miss' }; D.last = { k: 'miss', c: D.seq[D.i] }; D.i++; D.fresh = new Map(); beatPaint();
      if (D.i >= D.seq.length) { beatTm = setTimeout(beatEnd, 600); return; }
    }
    beatRaf = requestAnimationFrame(f);
  };
  beatRaf = requestAnimationFrame(f);
}
const beatNames = (id) => E.hNotes(id).names.join(' ');
function beatWrongText(id, keys, r) {
  const ks = [...keys].sort((a, b) => a - b);
  if (r.wrong === 'bass') return id + ' with ' + E.SHARP[ks[0] % 12] + ' at the bottom · the root ' + E.hNotes(id).names[0] + ' goes at the bottom';
  return E.beatPlayedText(id, ks); // 0.28.0: names what was played ('You played C E♭ G (Cm, red) · C is C E G: E, not E♭')
}
function beatKey(m, on, t) {
  const D = S.beat;
  if (!D || D.done) return;
  t -= D.lat || 0;
  if (!on) { D.rel.set(m, t); beatPaintKb(); return; }
  D.fresh.set(m, t);
  const n = D.seq.length;
  if (D.started && D.i >= n) return;
  const target = D.started ? D.seq[D.i] : D.seq[0], pcs = E.hPcs(target);
  const keys = [...held.keys()].filter((k) => D.fresh.has(k) || (D.type !== 'step5' && D.started && pcs.includes(k % 12)));
  const r = E.landCheck(target, keys, D.hand);
  if (!r) { beatPaintKb(); return; }
  if (!D.started) {
    if (r !== 'ok') { D.last = { k: 'wrong0', c: target, text: beatWrongText(target, keys, r), keys: [...keys] }; D.fresh = new Map(); beatKbShow(); beatPaint(); return; }
    D.started = true; D.b0 = Math.round((t - D.t0) / D.beatMs); D.marks[0] = { k: 'start' }; D.i = 1; D.last = { k: 'start', c: target };
    beatLand(keys, t); beatPaint(); return;
  }
  const off = t - beatDue(D, D.i), RB = E.H_RULES.beat;
  let j = r === 'ok' ? E.judgeOff(off, D.beatMs) : off < -RB.early * D.beatMs ? null : 'wrong', far = false;
  // The right chord far before its beat is early, and the screen says so. It used to be dropped without a word and then
  // shown as "missed its beat" (or as late for the beat before). Not for step 5 when it is a second strike right after
  // a landing (a bounce), or the late arrival of a landing that was just marked missed (one slip, not two).
  if (j === null && r === 'ok') {
    const prev = D.marks[D.i - 1];
    if (D.type !== 'step5' || (t - D.landT >= RB.bounce && !(prev && prev.k === 'miss'))) { j = 'early'; far = true; }
  }
  if (j === null) { beatPaintKb(); return; } // not taken as this chord
  let ms = 0;
  if (j !== 'wrong') { // change time: from the last key of the chord before let go to the whole new chord down
    const ups = D.prev.filter((k) => !keys.includes(k) && D.rel.has(k)).map((k) => D.rel.get(k));
    const from = ups.length ? Math.max(...ups) : Math.min(...keys.filter((k) => D.fresh.has(k)).map((k) => D.fresh.get(k)));
    ms = Number.isFinite(from) ? Math.max(0, Math.round(t - from)) : 0;
  }
  const mk = j === 'wrong' ? { k: 'wrong', off, ms: 0 } : { k: j, off, ms, ...(far ? { far: 1 } : {}) };
  D.marks[D.i] = mk; D.last = { ...mk, c: target, from: D.seq[D.i - 1], text: j === 'wrong' ? beatWrongText(target, keys, r) : '', ...(j === 'wrong' ? { keys: [...keys] } : {}) }; D.i++;
  if (j === 'wrong') beatKbShow();
  beatLand(keys, t);
  beatPaint();
  if (D.i >= n) { clearTimeout(beatTm); beatTm = setTimeout(beatEnd, 700); }
}
function beatLand(keys, t) { const D = S.beat; D.prev = [...keys]; D.fresh = new Map(); D.rel = new Map(); D.landT = t; }
// Changes (0.24.0, Viktor 2026-12-11 "Как советуешь": no keys during the run, for all pairs and chains): the keyboard
// is hidden while the click runs and shows for two beats after a wrong chord or a Hint (D.kbUntil). Step 5 keeps it.
const BEAT_KB_BEATS = 2;
function beatKbShow() { const D = S.beat; if (D) D.kbUntil = performance.now() + BEAT_KB_BEATS * D.beatMs; }
function beatPaintKb() {
  const D = S.beat;
  if (!kb || !D || S.screen !== 'beat') return;
  const o = {}, lab = {}, L = D.last;
  const open = D.type === 'step5' || performance.now() < (D.kbUntil || 0), blk = $('kbblk');
  if (blk) blk.classList.toggle('kbhide', !open);
  D.kbOpen = open;
  const show = open && (D.type === 'step5' ? D.hint || (L && (L.k === 'wrong' || L.k === 'wrong0')) : true);
  const target = D.started ? (D.i < D.seq.length ? D.seq[D.i] : null) : D.seq[0];
  if (show && target) { const { midis, names } = E.hNotes(target, D.hand === 'r' ? 4 : 3); fitOct(midis).forEach((m, i) => { o[m] = 'cnt'; lab[m] = names[i]; }); }
  const cur = L && L.c ? E.hPcs(L.c) : [];
  // 0.28.0: for the two beats after a wrong chord the keys played stay on the keyboard: wrong ones red, right ones green,
  // the missing tone marked (it used to show E♭ red only while it was held)
  const rev = {};
  if (open && L && (L.k === 'wrong' || L.k === 'wrong0') && L.keys && L.keys.length) {
    const { byPc } = E.beatPlayed(L.c, L.keys), lo = Math.min(...L.keys), { midis, names } = E.hNotes(L.c, Math.floor(lo / 12) - 1);
    for (const m of L.keys) { rev[m] = cur.includes(m % 12) ? 'ok' : 'bad'; lab[m] = byPc.get(m % 12) || E.SHARP[m % 12]; }
    midis.forEach((m, i) => { if (!L.keys.some((k) => k % 12 === m % 12) && m >= kb.lo && m <= kb.hi) { rev[m] = 'tgt'; lab[m] = names[i]; } });
    Object.assign(o, rev);
  }
  held.forEach((_, m) => { if (rev[m] === 'ok' || rev[m] === 'bad') return; o[m] = cur.includes(m % 12) || (target && E.hPcs(target).includes(m % 12)) ? 'held' : 'bad'; lab[m] = E.SHARP[m % 12]; });
  kb.paint(o, lab);
}
function beatPaint() {
  const D = S.beat, el = $('chg');
  if (!el || !D) return;
  const nCh = D.seq.length - 1, done = Math.max(0, D.i - 1);
  $('pbar').style.width = Math.round((done / nCh) * 100) + '%';
  $('pcount').textContent = (D.type === 'step5' ? 'landing ' : 'change ') + Math.min(done + (D.started ? 1 : 0), nCh) + '/' + nCh;
  el.innerHTML = HV.beatPanel(D, Object.fromEntries(D.seq.map((c) => [c, c + ' is ' + beatNames(c) + ' · play it on any click to start'])));
  const dots = $('bdots'); if (dots) dots.innerHTML = HV.beatDots(D, D.beatN);
  const ch = D.marks.slice(1).filter(Boolean), on = ch.filter((m) => m.k === 'ok').length, med = E.median(ch.filter((m) => m.ms > 0).map((m) => m.ms));
  $('sOn').textContent = ch.length ? on + '/' + ch.length : '—';
  // one chord (step 5): how far from the click the landings are; the change time means nothing there (it read "0,0 s")
  const offs = ch.filter((m) => Number.isFinite(m.off) && m.k !== 'wrong').map((m) => Math.abs(m.off));
  $('sMs').textContent = D.type === 'step5' ? (offs.length ? Math.round(E.median(offs)) + ' ms' : '—') : med ? V.fmt(med) : '—';
  $('bhint').textContent = D.hint ? 'Hint shown · round not counted' : 'Hint';
  beatPaintKb();
}
function beatEnd() {
  const D = S.beat;
  if (!D || D.done) return;
  D.done = true; beatStop(); pmFree(D);
  const M = E.finishBeat(E.hState(data), D, D.marks, { hint: D.hint, now: Date.now() });
  for (const e of M.entries) E.logAttempt(data, e);
  if (M.entries.length) touch('task');
  saveData();
  S.bsum = M;
  if (sesOwn(D)) return sesDrillDone(M.title + ': ' + (M.counts ? M.on + ' of ' + M.n + ' on the beat' + (M.next > M.bpm ? ' · next time ' + M.next + ' bpm' : '') : 'not counted'));
  go('bsum');
}

/* ---------- read notes: the staff, answered with letter buttons, no piano ---------- */
const READ_GO = 450, READ_GO_SHOWN = 2600; // ms before the next note: after a right answer, after the answer was shown
function readStart(list, opts = {}) {
  const pool = list ? [...list] : E.readPool(cfg.read.clef);
  if (!pool.length) { toast('Nothing to practice.'); return; }
  S.read = { check: !!opts.check, teach: new Set(pool).size < 3, same: false, dep: null, pool, list: list || null, total: list ? pool.length : cfg.read.len, results: [], queue: [], served: 0, task: null, avoid: null, tm: 0, finished: false, errs: 0, wrong: [], t0: 0, done: false, show: false, again: false, fb: '', fbc: '', marks: {}, intro: '' };
  if (S.screen === 'read') show('read'); else go('read');
}
const readCounted = (R) => R.results.filter((r) => !r.again).length;
function readNext() {
  const R = S.read;
  clearTimeout(R.tm);
  const n = readCounted(R);
  if (n >= R.total) return readFinish();
  let key, again = false;
  const q = R.queue.findIndex((x) => x.at <= R.served && x.key !== R.avoid); // never the same note twice in a row
  if (q >= 0) { key = R.queue.splice(q, 1)[0].key; again = true; }
  else if (R.list) {
    if (R.list[n] === R.avoid) { const j = R.list.findIndex((k, i) => i > n && k !== R.avoid); if (j > 0) [R.list[n], R.list[j]] = [R.list[j], R.list[n]]; }
    key = R.list[n];
  } else key = E.pickItem(R.pool, data.items, { avoid: R.avoid });
  R.same = key === R.avoid;
  R.served++;
  R.avoid = key;
  R.task = E.makeReadTask(key);
  R.intro = E.stageIntro(data.items, key); // a stage met for the first time says how its lines are named
  R.errs = 0; R.wrong = []; R.done = false; R.show = false; R.skipped = false; R.again = again; R.fb = ''; R.fbc = ''; R.marks = {};
  R.t0 = performance.now();
  paintRead();
}
function readRecord(res) {
  const R = S.read;
  R.dep = E.depReasons({ again: R.again, same: R.same, teach: R.teach }); // no hints here: the answer is shown only after two wrong letters
  res.dep = R.dep;
  E.recordAnswer(data.items, R.task.key, res);
  E.logAttempt(data, E.attemptEntry({ task: R.task, res, trace: [], shownAt: R.t0, now: Date.now(), mode: 'read' }));
  touch('task');
  saveData();
}
function readReveal() { // the answer is shown: only its letter is highlighted, the line says where the note sits
  const R = S.read, T = R.task;
  R.show = true;
  R.fb = `It is ${T.letter}: ${T.where}. Tap ${T.letter} to go on.`; R.fbc = '';
}
function readAnswer(letter) {
  const R = S.read;
  if (!R || !R.task || R.finished || R.done || S.screen !== 'read') return;
  const T = R.task, r = E.answerRead(T, letter);
  if (R.skipped) { if (r.ok) readNext(); return; } // after "Don't know" the answer is stored already: the right letter goes on
  if (R.marks[letter]) return;
  if (!r.ok) {
    R.errs++; R.wrong.push(r.id); R.marks[letter] = 'bad';
    if (R.errs >= 2) { readReveal(); R.fb = `Not ${letter}. ` + R.fb; } else { R.fb = `Not ${letter}. Try again.`; R.fbc = 'bad'; }
    paintRead();
    return;
  }
  const ms = Math.max(0, performance.now() - R.t0), first = !R.errs;
  readRecord({ ms, errs: R.errs, hints: 0, skipped: false, wrong: R.wrong, again: R.again });
  R.results.push({ key: T.key, title: E.itemLabel(T.key, cfg.blackNames), ms, errs: R.errs, hints: 0, first, skipped: false, again: R.again, dep: R.dep });
  if (R.errs && !R.again && !R.check) R.queue.push({ at: R.served + 2, key: T.key });
  R.done = true; R.marks[letter] = 'ok';
  R.fb = 'Correct · ' + V.fmt(ms) + (first ? ' · first try' : ''); R.fbc = 'ok';
  const mine = R;
  R.tm = setTimeout(() => { if (S.read === mine && S.screen === 'read') readNext(); }, R.errs ? 900 : READ_GO);
  paintRead();
}
function readSkip() {
  const R = S.read;
  if (!R || !R.task || R.finished || R.done || S.screen !== 'read') return;
  if (R.skipped) return readNext();
  const T = R.task;
  readRecord({ ms: 0, errs: R.errs, hints: 0, skipped: true, wrong: R.wrong, again: R.again });
  R.results.push({ key: T.key, title: E.itemLabel(T.key, cfg.blackNames), ms: 0, errs: Math.max(1, R.errs), hints: 0, first: false, skipped: true, again: R.again, dep: R.dep });
  if (!R.again && !R.check) R.queue.push({ at: R.served + 2, key: T.key });
  R.skipped = true; // already stored: a tap on the letter only moves on
  readReveal();
  const mine = R;
  R.tm = setTimeout(() => { if (S.read === mine && S.screen === 'read') readNext(); }, READ_GO_SHOWN);
  paintRead();
}
function readFinish() {
  const R = S.read, own = R.results.filter((r) => !r.again), ind = R.results.filter((r) => !r.dep);
  R.finished = true;
  data.rounds.push({ t: Date.now(), kind: 'read', n: own.length, ok: own.filter((r) => r.first).length, med: E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms)), ni: ind.length, oki: ind.filter((r) => r.first).length });
  data.rounds = data.rounds.slice(-300);
  saveData();
  go('readdone');
}
function paintRead() {
  const R = S.read;
  if (S.screen !== 'read' || !R || !R.task) return;
  const T = R.task, ck = R.served + T.key;
  $('rk').textContent = (R.again ? 'Again · ' : '') + (R.intro ? 'New · ' + E.READ_STAGES[T.stage].title : 'Name this note');
  const sb = $('rstaff');
  if (sb.dataset.k !== ck) { sb.dataset.k = ck; sb.innerHTML = V.staff(T.staff, T.clef); }
  $('rs').textContent = R.intro && !R.done ? R.intro : '';
  const f = $('rf');
  f.className = 'fb ' + R.fbc;
  f.textContent = R.fb || ' ';
  document.querySelectorAll('#rpad .lt').forEach((b) => {
    const l = b.dataset.v;
    b.className = 'lt' + (R.marks[l] ? ' ' + R.marks[l] : R.show && l === T.letter ? ' tgt' : '');
    b.disabled = !!R.done || (!!R.marks[l] && !R.skipped);
  });
  $('rskip').disabled = !!R.done || R.show;
  const n = readCounted(R);
  $('pbar').style.width = (n / R.total) * 100 + '%';
  $('pcount').textContent = Math.min(n + (R.again ? 0 : 1), R.total) + ' / ' + R.total;
  const own = R.results.filter((r) => !r.again), firsts = own.filter((r) => r.first).length;
  const acc = own.length ? Math.round((firsts / own.length) * 100) + '%' : '—';
  const med = E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms));
  $('rAcc').textContent = 'Accuracy ' + acc;
  $('rMed').textContent = 'Median ' + (med ? V.fmt(med) : '—');
  $('sAcc2').textContent = acc;
  $('alog').innerHTML = V.answersLog(R.results);
}

/* ---------- By feel: notes on a beat, without looking (0.12.0) ---------- */
// One note per beat at most: the ring is the time limit. A right key before the ring closes is clean and the next note
// comes OK_NEXT ms later (0.29.2, Viktor 2026-12-12 "я нажал правильно, и все равно жду загрузки": until then it waited
// for the end of the beat, up to 2 s at 30 bpm). Same in Moves, Groups of four, Chords by feel and Shifts.
// Too late or a wrong key: the name turns red and a small keyboard shows the key for two beats; the note returns two later.
let feelRaf = 0, feelTm = 0;
const feelBeat = () => 60000 / S.feel.bpm;
const OK_NEXT = 150; // ms the green answer stays before the next note, chord or move (long enough to see it, not to wait)
const okDue = (D) => D.st === 'ok' && performance.now() - D.okT >= OK_NEXT;
const FEEL_GRACE = 90; // ms: a brushed neighbour key is forgiven when the right key follows this fast
const FEEL_EXTRA = 10; // missed notes that come back: at most this many on top of the round
// Nobody plays: after IDLE_N notes (or moves, in Shifts) in a row that ran out without any key, and at least IDLE_MS
// without one, the round waits on its pause sheet. Until 0.22.4 a round left alone ran to its end by itself: every
// note was stored as missed, the tempo stepped back and the minutes counted as practice time.
const IDLE_N = 3, IDLE_MS = 8000;
const idleStop = (D) => D.idle >= IDLE_N && performance.now() - D.keyT >= IDLE_MS;
function feelStop() { cancelAnimationFrame(feelRaf); clearTimeout(feelTm); if (S.feel) clearTimeout(S.feel.graceTm); }
// force (a session's choice, as shStart): the step the skill asks for, also when the Practice ladder has not opened it
// yet; feelFinish opens nothing from a step above the ladder.
function feelStart(step, force) {
  feelStop();
  const keys = cfg.feel.keys === 'All' ? 'All' : 'White', lad = E.feelLadder(data.feel, keys);
  step = Math.max(0, Math.min(step || 0, force ? E.LADDER.length - 1 : lad.open - 1));
  S.feelSel = step;
  const q = E.feelRound(step, keys);
  S.feel = { step, keys, bpm: E.feelStep(lad, step).bpm, q, i: 0, total: q.length, res: [], st: 'count', count: 3, paused: false, started: false, finished: false, cur: null, frac: 0, ms: 0, wrong: null, grace: null, graceTm: 0, idle: 0, keyT: performance.now(), away: false };
  if (S.screen === 'feel') show('feel'); else go('feel');
}
function feelCount() {
  const D = S.feel;
  D.started = true; D.st = 'count';
  feelPaint(true);
  const tick = () => { if (D.paused || S.feel !== D || S.screen !== 'feel') return; if (D.count <= 1) return feelNext(); D.count--; feelPaint(true); feelTm = setTimeout(tick, feelBeat()); };
  feelTm = setTimeout(tick, feelBeat());
}
function feelNext() {
  const D = S.feel;
  feelStop();
  if (D.i >= D.q.length) return feelDone(true);
  D.cur = D.q[D.i++]; D.st = 'wait'; D.t0 = performance.now(); D.frac = 0; D.ms = 0; D.wrong = null; D.grace = null;
  feelPaint(true);
  feelLoop();
}
function feelLoop() {
  const D = S.feel;
  const f = () => {
    if (D.paused || S.feel !== D || S.screen !== 'feel') return;
    const t = performance.now() - D.t0, b = feelBeat();
    D.frac = Math.min(1, t / b);
    const p = $('prg');
    if (p) { p.setAttribute('stroke-dashoffset', V.FEEL_C * (1 - D.frac)); if (D.st === 'wait') p.setAttribute('class', 'pr' + (D.frac > 0.75 ? ' warn' : '')); }
    if (okDue(D)) return feelNext();
    if (t >= b) { if (D.st === 'wait' && !D.grace) return feelMiss(null); if (D.st === 'ok') return feelNext(); }
    feelRaf = requestAnimationFrame(f);
  };
  feelRaf = requestAnimationFrame(f);
}
function feelKey(m, on, t) {
  const D = S.feel;
  if (on && D) { D.idle = 0; D.keyT = performance.now(); } // any key, also one after the note ran out: somebody is playing
  if (!on || !D || D.paused || D.finished || D.st !== 'wait' || t < D.t0) return;
  const ms = t - D.t0;
  if (m === D.cur.m) {
    clearTimeout(D.graceTm); D.grace = null;
    D.ms = ms; D.st = 'ok'; D.okT = performance.now();
    feelRecord({ ok: true, ms });
    feelPaint();
    return;
  }
  if (D.grace) return;
  D.grace = { m, ms };
  D.graceTm = setTimeout(() => { if (S.feel === D && D.st === 'wait' && D.grace) feelMiss(D.grace.m, D.grace.ms); }, FEEL_GRACE);
}
function feelMiss(wrong, ms) {
  const D = S.feel;
  feelStop();
  const late = wrong == null;
  D.grace = null;
  D.st = late ? 'late' : 'bad'; D.wrong = late ? null : wrong; D.ms = late ? feelBeat() : ms; D.frac = Math.min(1, D.ms / feelBeat());
  feelRecord({ ok: false, late, ms: D.ms, wrong: late ? null : wrong });
  if (D.q.length < E.FEEL.ROUND + FEEL_EXTRA) D.q = E.feelRequeue(D.q, D.i - 1, D.step, D.keys);
  D.total = D.q.length;
  if (late) D.idle++;
  if (late && idleStop(D)) { D.away = true; feelPaint(); return feelPause(); }
  feelPaint();
  feelTm = setTimeout(() => { if (S.feel === D && !D.paused) feelNext(); }, OK_NEXT);
}
function feelRecord(res) {
  const D = S.feel, x = D.cur;
  D.res.push({ m: x.m, ok: res.ok, ms: res.ms, late: !!res.late, again: !!x.again });
  E.logAttempt(data, E.feelAttempt({ m: x.m, res, step: D.step, bpm: D.bpm, again: x.again, now: Date.now() }));
  // the answer also goes to the exact-key stats (redesign stage 5: By feel results count for the note, a missed note comes back as dep again).
  // Not a note that only ran out of time: slow but right is not an error of the key (stage 1 rule); as an error it made the
  // exact-octave keys look weaker the faster the By feel tempo was. The log entry above keeps it (late: 1).
  if (!res.late) E.recordAnswer(data.items, 'pitch:' + x.m, { ms: res.ms, errs: res.ok ? 0 : 1, hints: 0, skipped: false, wrong: res.wrong != null ? [res.wrong] : [], dep: x.again ? ['again'] : [] });
  touch('task'); // saved at the end of the round (or on pause / close), so the ring never waits for storage
}
function feelPaint(pulse) {
  const D = S.feel, el = $('feel');
  if (!el || S.screen !== 'feel' || !D) return;
  el.innerHTML = V.feelCard(D, cfg.blackNames);
  if (pulse) { const r = $('ring'); if (r) { r.classList.remove('beat'); void r.offsetWidth; r.classList.add('beat'); } }
  const done = D.res.length, clean = D.res.filter((r) => r.ok).length, fast = D.res.filter((r) => r.ok && r.ms < E.FEEL.UNDER).length;
  const med = E.median(D.res.filter((r) => r.ok).map((r) => r.ms));
  $('pbar').style.width = Math.round((done / D.total) * 100) + '%';
  $('pcount').textContent = Math.min(done + 1, D.total) + '/' + D.total;
  $('sAcc').textContent = done ? clean + '/' + done + ' clean' : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) : '';
  $('sAcc2').textContent = done ? clean + '/' + done : '—';
  $('sFast').textContent = done ? fast + '/' + done : '—';
  if (done) $('alog').innerHTML = V.feelLog(D.res, cfg.blackNames);
  const pb = $('pauseBtn');
  if (pb) pb.disabled = !!D.paused;
}
function feelPause() {
  const D = S.feel;
  if (!D || D.finished || D.paused || !D.started) return;
  feelStop();
  if (D.grace) { const g = D.grace; feelMiss(g.m, g.ms); feelStop(); }
  D.paused = true;
  flushSession();
  feelPaint();
}
function feelResume() {
  const D = S.feel;
  if (!D || !D.paused) return;
  D.paused = false; D.away = false; D.idle = 0; D.keyT = performance.now();
  if (D.st === 'count') { D.count = 3; return feelCount(); }
  if (D.st === 'wait' || D.st === 'ok') { D.t0 = performance.now() - (D.frac || 0) * feelBeat(); feelPaint(); feelLoop(); return; }
  feelPaint();
  feelTm = setTimeout(() => { if (S.feel === D && !D.paused) feelNext(); }, feelBeat());
}
function feelClose() {
  const D = S.feel;
  feelStop();
  if (D) D.finished = true;
  if (sessDirty || (D && D.res.length)) saveData();
  go('practice');
}
// complete = false: ended from the pause sheet; stored, but never a clean round
function feelDone(complete) {
  const D = S.feel;
  feelStop();
  D.finished = true;
  const r = E.feelFinish(data, D.keys, D.step, D.bpm, D.res, complete);
  const ok = D.res.filter((x) => x.ok).length, own = D.res.filter((x) => !x.again);
  // ni / oki: the notes of the round without the ones that came back after a miss (the honest first-try numbers of Progress)
  data.rounds.push({ t: Date.now(), kind: 'feel', n: D.res.length, ok, med: r.med, bpm: D.bpm, step: D.step, ni: own.length, oki: own.filter((x) => x.ok).length });
  data.rounds = data.rounds.slice(-300);
  saveData();
  if (r.unlock != null) S.feelSel = r.unlock;
  // Missed or slow: one entry per key (its worst answer), missed keys first, then the slowest. Until 0.22.4 the list was
  // the first six in playing order, so a missed key could be absent from it.
  const worst = new Map();
  for (const x of D.res) { const w = worst.get(x.m); if (!w || (w.ok && !x.ok) || (w.ok === x.ok && x.ms > w.ms)) worst.set(x.m, x); }
  const slowList = [...worst.values()].filter((x) => !x.ok || x.ms >= E.FEEL.FAST + 50).sort((a, b) => a.ok - b.ok || b.ms - a.ms).slice(0, 6);
  S.feelSum = { ...r, step: D.step, keys: D.keys, open: E.feelLadder(data.feel, D.keys).open, n: D.res.length, ok, slowList };
  go('feeldone');
}

/* ---------- Moves and Groups of four (0.24.0): Notes › By feel › Task Moves (moves.js) ---------- */
// One note per beat as By feel, but each note is a move from the note before ("↑ third from E4"). A wrong key or too late
// = miss: the name turns red and a small keyboard shows the move for two beats; the move comes back later and the next
// one counts from the note that was asked. Groups of four: four names at once, one note per beat; the next note may be
// played early (reading ahead), each by the end of its own beat; a wrong key or a late note ends the group, it comes back.
let mvRaf = 0, mvTm = 0;
const mvBeat = () => 60000 / S.mv.bpm;
function mvStop() { cancelAnimationFrame(mvRaf); clearTimeout(mvTm); if (S.mv) clearTimeout(S.mv.graceTm); }
// force: a session starts the step its skill needs even when the ladder has not opened it
function mvStart(step, force) {
  mvStop();
  const lad = E.moveLadder(data.feel);
  step = Math.max(0, Math.min(step || 0, force ? E.MOVE_STEPS.length - 1 : lad.open - 1));
  S.moveSel = step;
  const grp = !!E.MOVE_STEPS[step].group;
  S.mv = { step, grp, bpm: E.moveStep(lad, step, data.feel).bpm, G: E.moveGen(step), total: grp ? E.MOVE.GROUPS : E.MOVE.ROUND, served: 0, extra: 0, res: [], st: 'count', count: 3, paused: false, started: false, finished: false, cur: null, frac: 0, ms: 0, wrong: null, grace: null, graceTm: 0, idle: 0, keyT: performance.now(), away: false, k: 0, lastKey: 0, nms: [], beatIx: -1, endAt: 0 };
  if (S.screen === 'moves') show('moves'); else go('moves');
}
function mvCount() {
  const D = S.mv;
  D.started = true; D.st = 'count';
  mvPaint(true);
  const tick = () => { if (D.paused || S.mv !== D || S.screen !== 'moves') return; if (D.count <= 1) return mvNext(); D.count--; mvPaint(true); mvTm = setTimeout(tick, mvBeat()); };
  mvTm = setTimeout(tick, mvBeat());
}
function mvNext() {
  const D = S.mv;
  mvStop();
  if (D.served >= D.total) return mvDone(true);
  D.cur = D.grp ? E.groupNext(D.G) : E.moveNext(D.G);
  D.served++;
  D.st = 'wait'; D.t0 = performance.now(); D.frac = 0; D.ms = 0; D.wrong = null; D.grace = null; D.k = 0; D.lastKey = D.t0; D.nms = []; D.beatIx = 0; D.endAt = 0;
  mvPaint(true);
  mvLoop();
}
function mvLoop() {
  const D = S.mv;
  const f = () => {
    if (D.paused || S.mv !== D || S.screen !== 'moves') return;
    const now = performance.now(), t = now - D.t0, b = mvBeat();
    if (D.grp) {
      const ix = Math.floor(t / b);
      if (D.st === 'wait' && t >= (D.k + 1) * b && !D.grace) return mvMiss(null);
      if (okDue(D)) return mvNext();
      if (ix !== D.beatIx) { D.beatIx = ix; mvPaint(true); }
      D.frac = Math.min(1, (t - D.k * b) / b);
    } else {
      D.frac = Math.min(1, t / b);
      const p = $('prg');
      if (p) { p.setAttribute('stroke-dashoffset', V.FEEL_C * (1 - D.frac)); if (D.st === 'wait') p.setAttribute('class', 'pr' + (D.frac > 0.75 ? ' warn' : '')); }
      if (okDue(D)) return mvNext();
      if (t >= b) { if (D.st === 'wait' && !D.grace) return mvMiss(null); if (D.st === 'ok') return mvNext(); }
    }
    mvRaf = requestAnimationFrame(f);
  };
  mvRaf = requestAnimationFrame(f);
}
function mvKey(m, on, t) {
  const D = S.mv;
  if (on && D) { D.idle = 0; D.keyT = performance.now(); } // see IDLE_N
  if (!on || !D || D.paused || D.finished || D.st !== 'wait' || t < D.t0) return;
  const want = D.grp ? D.cur.notes[D.k] : D.cur.m;
  if (m === want) {
    clearTimeout(D.graceTm); D.grace = null;
    if (!D.grp) { D.ms = t - D.t0; D.st = 'ok'; D.okT = performance.now(); mvRecord({ ok: true, ms: D.ms }); mvPaint(); return; }
    const b = mvBeat(), due = D.t0 + D.k * b, ms = Math.round(t - (t >= due ? Math.max(due, D.lastKey) : D.lastKey));
    D.nms.push(Math.max(0, ms)); D.lastKey = t; D.k++;
    if (D.k >= D.cur.notes.length) { D.st = 'ok'; D.okT = performance.now(); mvRecord({ ok: true }); }
    mvPaint();
    return;
  }
  if (D.grace) return;
  D.grace = { m, ms: t - D.t0 };
  D.graceTm = setTimeout(() => { if (S.mv === D && D.st === 'wait' && D.grace) mvMiss(D.grace.m); }, FEEL_GRACE);
}
function mvMiss(wrong) {
  const D = S.mv;
  mvStop();
  const late = wrong == null;
  D.grace = null;
  D.st = late ? 'late' : 'bad'; D.wrong = late ? null : wrong;
  if (!D.grp) { D.ms = late ? mvBeat() : 0; D.frac = 1; }
  mvRecord({ ok: false, late, wrong: late ? null : wrong });
  if (D.extra < (D.grp ? E.MOVE.GEXTRA : E.MOVE.EXTRA) && (D.grp || D.cur.mv)) { if (D.grp) E.groupMissed(D.G, D.cur); else E.moveMissed(D.G, D.cur.mv); D.extra++; D.total++; }
  if (late) D.idle++;
  if (late && idleStop(D)) { D.away = true; mvPaint(); return mvPause(); }
  mvPaint();
  mvTm = setTimeout(() => { if (S.mv === D && !D.paused) mvNext(); }, OK_NEXT);
}
function mvRecord(res) {
  const D = S.mv, x = D.cur;
  if (D.grp) D.res.push({ notes: x.notes, mvs: x.mvs, ok: res.ok, k: D.k, nms: D.nms.slice(), ms: E.median(D.nms), late: !!res.late, wrong: res.wrong != null ? res.wrong : null, again: !!x.again });
  else D.res.push({ m: x.m, from: x.from, mv: x.mv, ok: res.ok, ms: res.ok ? res.ms : 0, late: !!res.late, wrong: res.wrong != null ? res.wrong : null, again: !!x.again });
  touch('task'); // saved at the end of the round (or on pause / close)
}
function mvPaint(pulse) {
  const D = S.mv, el = $('feel');
  if (!el || S.screen !== 'moves' || !D) return;
  const gs = data.skills && data.skills['kb.groups'];
  el.innerHTML = DV.movesCard(D, !(gs && (gs.s === 'P' || gs.s === 'R'))); // arrows under the group names until the skill is Practiced
  if (pulse) { const r = $('ring'); if (r) { r.classList.remove('beat'); void r.offsetWidth; r.classList.add('beat'); } }
  const done = D.res.length, clean = D.res.filter((r) => r.ok).length;
  const okMs = D.grp ? D.res.flatMap((r) => r.nms) : D.res.filter((r) => r.ok).map((r) => r.ms), med = E.median(okMs), fast = okMs.filter((x) => x < E.MOVE.UNDER).length;
  $('pbar').style.width = Math.round((done / D.total) * 100) + '%';
  $('pcount').textContent = (D.grp ? 'group ' : '') + Math.min(done + 1, D.total) + '/' + D.total;
  $('sAcc').textContent = done ? clean + '/' + done + (D.grp ? ' groups clean' : ' clean') : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) + (D.grp ? ' a note' : '') : '';
  $('sAcc2').textContent = done ? clean + '/' + done : '—';
  $('sFast').textContent = okMs.length ? fast + '/' + okMs.length : '—';
  if (done) $('alog').innerHTML = DV.movesLog(D.res);
  const pb = $('pauseBtn');
  if (pb) pb.disabled = !!D.paused;
}
function mvPause() {
  const D = S.mv;
  if (!D || D.finished || D.paused || !D.started) return;
  mvStop();
  if (D.grace) { const g = D.grace; mvMiss(g.m); mvStop(); }
  D.paused = true; D.pausedAt = performance.now();
  flushSession();
  mvPaint();
}
function mvResume() {
  const D = S.mv;
  if (!D || !D.paused) return;
  const gap = performance.now() - (D.pausedAt || performance.now());
  D.paused = false; D.away = false; D.idle = 0; D.keyT = performance.now();
  if (D.st === 'count') { D.count = 3; return mvCount(); }
  if (D.st === 'wait' || D.st === 'ok') { D.t0 += gap; D.lastKey += gap; if (D.endAt) D.endAt += gap; mvPaint(); mvLoop(); return; }
  mvPaint();
  mvTm = setTimeout(() => { if (S.mv === D && !D.paused) mvNext(); }, mvBeat());
}
function mvClose() {
  const D = S.mv;
  mvStop();
  if (D) D.finished = true;
  if (sessDirty || (D && D.res.length)) saveData();
  go('practice');
}
// complete = false: ended from the pause sheet; stored, but never a clean round, no log entry for the skill map
function mvDone(complete) {
  const D = S.mv;
  mvStop();
  D.finished = true;
  const r = E.movesFinish(data, D.step, D.bpm, D.res, complete);
  if (complete) E.logAttempt(data, E.movesEntry({ step: D.step, bpm: D.bpm, res: D.res, now: Date.now() }));
  saveData();
  if (r.unlock != null) S.moveSel = r.unlock;
  S.mvSum = { ...r, step: D.step, grp: D.grp, open: E.moveLadder(data.feel).open, rounds: D.res.length, okAll: D.res.filter((x) => x.ok).length, groups: D.grp ? null : E.moveGroups(D.res), missed: D.grp ? D.res.filter((x) => !x.ok) : null };
  if (sesOwn(D)) return sesDrillDone('Moves: ' + S.mvSum.okAll + ' of ' + D.res.length + (D.grp ? ' groups' : ' notes') + ' clean');
  go('movesdone');
}

/* ---------- Keyboard course (0.33.0): Practice › Notes › Learn, and the Keyboard blocks of Today (keycourse.js) ---------- */
// One key at a time, no clock. A new key is shown first (name + lit key + where it is); its help fades per key: name
// only, then no keys on the screen and another place, then mixed with what he knows. A wrong key shows both keys (the
// one he played red, the right one lit) and one line why; the task waits for the right key. Show lights the key (that
// try does not count); Listen plays it (the same). Every try is logged with its level (lv) and its dep.
let kcTm = 0;
const KC_OK_MS = 450, KC_FIX_MS = 1100; // after a right first try the next key comes almost at once
function kcStart(step, o = {}) {
  clearTimeout(kcTm);
  E.kcPlace(data, { now: Date.now(), tzMin: tzNow() });
  const open = E.kcOpen(data), last = E.KC_STEPS.length - 1;
  step = Math.max(0, Math.min(Number.isFinite(step) ? step : open, last));
  if (!o.force && !E.kcStepOpen(data, step)) step = Math.min(open, last); // a locked step opens after the one before
  S.kcSel = step;
  S.kcSum = null;
  S.kc = Object.assign(E.kcRound(data, step, { focus: o.keys || null, check: !!o.check, total: o.check ? Math.max(2, o.n || 2) : E.KC.ROUND }), { rd: Date.now(), res: [], task: null, finished: false, near: 60 });
  if (S.screen === 'keys') show('keys'); else go('keys');
}
function kcNextTask() {
  const R = S.kc;
  clearTimeout(kcTm);
  if (!R || R.finished) return;
  if (S.ses.over && sesOwn(R)) return sesBlockDone(); // the block's time is up: stop between two keys
  if (R.n >= R.total) return kcDone();
  const T = E.kcNext(data, R);
  if (!T) return kcDone();
  const same = R.hist[R.hist.length - 1] === T.key;
  R.hist.push(T.key); R.n++;
  R.task = { ...T, same, st: 'wait', errs: 0, hint: false, lit: T.lv === 1, wrong: [], marks: {}, fb: '', fbc: '', t0: performance.now() };
  kcKb();
  kcPaint();
}
// The keys on the screen: around the key asked (an exact key: its octave in view), hidden from level 3 on while he
// plays the piano (back after a miss or Show). Without a piano the on-screen keys stay: they are the only input.
function kcKb() {
  const R = S.kc, host = $('kbw');
  if (!host || !R || !R.task) return;
  const T = R.task, tg = E.kcTarget(T.key, R.near);
  let [lo, hi] = rangeForWidth(host.clientWidth || 360);
  const oct = Math.round((hi - lo + 1) / 12), a = Math.min(...tg), b = Math.max(...tg);
  while (a < lo && lo > 24) { lo -= 12; hi -= 12; }
  while (b > hi && hi < 107) { lo += 12; hi += 12; }
  if (oct < 1) return;
  if (!kb || kb.lo !== lo || kb.hi !== hi) mountKb([lo, hi], true);
}
const kcPiano = () => V.midiOk(S.midi);
const kcHidden = (T) => T.lv >= 3 && !T.lit && !T.errs && kcPiano();
function kcPaint() {
  const R = S.kc;
  if (S.screen !== 'keys' || !R || !R.task) return;
  const T = R.task, s = E.KC_STEPS[R.step], name = E.kcName(T.key, T.spell);
  $('tk').textContent = R.check ? 'Check · first try · no help' : 'Step ' + (R.step + 1) + ' · ' + s.t + (T.intro ? ' · new' : '');
  $('tt').textContent = name;
  $('tt').className = 'big' + (name.length > 7 ? ' sm' : '');
  const any = T.key.startsWith('note:') || T.key.startsWith('kgrp:');
  $('ts').textContent = T.st === 'ok' ? ' ' : T.errs ? 'Now press the lit key' : T.lit ? (T.key.startsWith('kgrp:') ? 'Press a lit black key' : 'Press the lit key') + (any ? ' · any octave' : '')
    : T.lv >= 4 ? (any ? 'Any octave' : 'Find it') : T.lv === 3 ? (any && T.oct !== null && T.oct !== undefined ? 'Find it in another octave than last time' : 'Find it · no keys on the screen') : 'Find it' + (any ? ' · any octave' : '');
  const x = $('tx');
  x.textContent = T.lit || T.hint ? E.kcExplain(T.key) : '';
  const f = $('tf'); f.className = 'fb ' + T.fbc; f.textContent = T.fb || ' ';
  const blk = $('kbblk'); if (blk) blk.classList.toggle('kbhide', kcHidden(T));
  if (kb) {
    const marks = { ...T.marks };
    if ((T.lit || T.hint) && T.st === 'wait') for (const m of E.kcTarget(T.key, R.near)) if (!marks[m]) marks[m] = 'tgt';
    kb.paint(marks, {});
  }
  $('kcshow').disabled = T.st !== 'wait' || T.lit || T.hint;
  $('kclisten').disabled = T.key.startsWith('kgrp:');
  $('kclv').innerHTML = KV.kcLevelBox(T);
  const own = R.res.filter((r) => !r.dep.length);
  $('sAcc2').textContent = own.length ? own.filter((r) => r.first).length + '/' + own.length : '—';
  $('pbar').style.width = Math.round((Math.min(R.n, R.total) / R.total) * 100) + '%';
  $('pcount').textContent = Math.min(R.n, R.total) + '/' + R.total;
  if (R.res.length) $('alog').innerHTML = KV.kcLog(R.res);
}
function kcKey(m, on, t) {
  const R = S.kc;
  if (!on || !R || R.finished || !R.task || R.task.st !== 'wait' || S.screen !== 'keys' || t < R.task.t0) return;
  const T = R.task, j = E.kcJudge(T.key, m, { lv: T.lv, oct: T.oct });
  if (j === 'place') { T.fb = 'Right note, the same octave as last time: find ' + E.kcName(T.key, T.spell) + ' in another octave'; T.fbc = 'warn'; T.marks = { [m]: 'ok' }; kcPaint(); return; }
  if (j === 'bad') {
    T.errs++; T.wrong.push(m); T.lit = true;
    T.marks = { [m]: 'bad' };
    for (const x of E.kcTarget(T.key, m)) T.marks[x] = 'tgt'; // both keys: his red, the right one lit
    T.fb = E.kcWrongText(T.key, m, R.near); T.fbc = 'bad';
    kcKb(); kcPaint();
    return;
  }
  const ms = Math.max(0, t - T.t0), first = !T.errs && !T.hint;
  const dep = R.check ? E.kcDep({ lv: 4, hint: T.hint, same: T.same }) : E.kcDep({ lv: T.lv, hint: T.hint, same: T.same });
  const ch = E.kcAnswer(data, T.key, { first, hint: T.hint, m, now: Date.now() });
  if (!T.key.startsWith('kgrp:')) E.recordAnswer(data.items, T.key, { ms, errs: T.errs, hints: T.hint ? 1 : 0, skipped: false, wrong: T.wrong, dep: dep.length ? dep : null });
  E.logAttempt(data, E.kcEntry({ key: T.key, lv: R.check ? 4 : T.lv, spell: T.spell, rd: R.rd, ms, errs: T.errs, hint: T.hint, wrong: T.wrong, dep, m, now: Date.now() }));
  R.res.push({ key: T.key, lv: T.lv, spell: T.spell, first, dep, ms, from: ch.from, to: ch.to, hint: T.hint });
  R.near = m;
  T.st = 'ok'; T.marks = { [m]: 'ok' }; T.fbc = 'ok';
  T.fb = ch.to > ch.from ? 'Right · ' + (ch.to === 4 ? 'learned: it now comes mixed with the others' : 'next time: ' + KV.LV_TEXT[ch.to].toLowerCase())
    : first ? (T.lv >= 4 ? 'Right · ' + V.fmt(ms) : 'Right') : T.hint ? 'Right · after Show, not counted' : 'Right · not first try: the help comes back for a while';
  touch('task');
  saveData();
  kcPaint();
  kcTm = setTimeout(() => { if (S.kc === R && !R.finished && S.screen === 'keys') kcNextTask(); }, first ? KC_OK_MS : KC_FIX_MS);
}
function kcShow() {
  const R = S.kc, T = R && R.task;
  if (!T || T.st !== 'wait' || T.lit) return;
  T.hint = true;
  T.fb = ''; T.fbc = '';
  kcPaint();
}
function kcListen() {
  const R = S.kc, T = R && R.task;
  if (!T || T.key.startsWith('kgrp:')) return;
  tones([E.kcTarget(T.key, R.near)[0]]);
  if (T.st === 'wait' && !T.lit) { T.hint = true; kcPaint(); } // hearing the answer is a hint, as in the other trainers
}
function kcDone() {
  const R = S.kc;
  clearTimeout(kcTm);
  R.finished = true;
  const was = R.step, open = E.kcOpen(data);
  const sum = E.kcSummary(R.res);
  data.rounds.push({ t: Date.now(), kind: 'keys', step: R.step, n: sum.n, ok: sum.ok, ni: sum.n, oki: sum.ok, ...(R.check ? { check: 1 } : {}) });
  data.rounds = data.rounds.slice(-300);
  saveData();
  syncSk(true);
  S.kcSum = { ...sum, step: was, opened: E.kcStepDone(data, was) && open > was && !R.check ? open : null, taught: R.res.filter((r) => r.dep.includes('teach')).length, hints: R.res.filter((r) => r.hint).length };
  if (sesOwn(R)) return sesDrillDone('Keyboard: ' + sum.ok + ' of ' + sum.n + ' first try' + (sum.up.length ? ' · ' + sum.up.length + ' with less help' : ''));
  go('keysdone');
}
function kcClose() {
  const R = S.kc;
  clearTimeout(kcTm);
  if (R) R.finished = true;
  if (sessDirty || (R && R.res.length)) saveData();
  S.ptab = 'notes';
  go('practice');
}

/* ---------- Left hand memory (0.56.0, guided learning thread C, mockup "Left hand memory", Viktor 2026-12-15 plan) ---------- */
// The left-hand position of every bar of a fragment, read from the real notes (engine/lhmap.js), and seven exercises on it:
// Whole left hand, With app right hand and Right with app left call the existing Learn and Join hands; Only the changes,
// What comes next, Start anywhere and Rebuild from memory are helper tasks answered on the piano, no clock. They are logged in
// data.lhm and never touch a bar's notes status. A wrong key shows his key red and the right position lit and the task waits;
// Hint and Listen light / play the answer (that try does not count). Rebuild shows nothing until the try is over.
let lhTm = 0;
const LH_OK_MS = 450, LH_FIX_MS = 1100;
const lhmOk = () => { const P = S.sp; return !!P && !S.ses.on && !P.song.warm && !P.song.scale && E.sliceNotes(P.song, P.from, P.to, 'L').length > 0; }; // the bars on screen have a left hand
function lhmInit(song, bar, ex) {
  const map = E.lhBars(song, E.bars(song)), fr = E.lhBlockOf(map, bar);
  if (!fr) return false;
  const ch = E.lhChanges(map, fr.from, fr.to);
  S.lh = { song, map, fr, ch, ex: ex || 'next', sel: Math.max(fr.from, Math.min(fr.to - 1, bar)), T: null, at: ch.length ? E.lhChangeAt(ch, bar) : null, prev: -1, note: '' };
  return true;
}
function lhmOpen() {
  const P = S.sp;
  if (!P || !lhmOk() || !lhmInit(P.song, P.from)) return;
  go('lhm');
}
const lhmEnd = () => { clearTimeout(lhTm); };
function lhmBack() { lhmEnd(); go(S.sp ? 'song' : 'songs'); }
const lhmCap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const lhmStep = () => ({ errs: 0, hint: false, lit: false, got: [], lastT: null, marks: {}, fb: '', fbc: '', st: 'wait', t0: performance.now() });
const lhmWant = () => { const T = S.lh && S.lh.T; return T && T.want && T.cur ? T.want[T.ex === 'next' ? 0 : T.k].keys : []; };
function lhmLearned() {
  const L = S.lh;
  try { const m = E.stripModel(L.song, PV(L.song)); return (bar) => ((m.rows.L[bar] || {}).lv || 0) >= 1; } catch (_) { return () => true; }
}
// A new task for the exercise now on (the bar tapped on the strip, L.at, decides where it starts).
function lhmTask() {
  const L = S.lh, at = L.at;
  clearTimeout(lhTm);
  L.T = null; L.at = null;
  if (E.lhEx(L.ex).kind === 'open') return;
  const rnd = Math.random;
  const t = L.ex === 'chg' ? E.lhChangesTask(L.ch, at == null ? 0 : at) : L.ex === 'next' ? E.lhNextTask(L.ch, rnd, L.prev, at)
    : L.ex === 'rand' ? E.lhStartTask(L.ch, rnd, lhmLearned(), L.prev, at) : E.lhRebuildTask(L.ch, rnd, L.prev, at);
  if (!t) { L.T = { ex: L.ex, none: true }; return; }
  L.prev = t.i;
  L.T = { ...t, k: L.ex === 'chg' ? t.k0 : 0, res: [], presses: [], st: 'play', cur: lhmStep(), note: L.note || '' };
  L.note = '';
}
function lhmMount() {
  const L = S.lh;
  if (!L) return;
  const cur = document.querySelector('.lhs [aria-pressed=true]');
  if (cur) { const box = cur.parentNode; box.scrollLeft = cur.offsetLeft - box.offsetLeft - (box.clientWidth - cur.offsetWidth) / 2; }
  if (E.lhEx(L.ex).kind === 'open') { kb = null; kbInput = null; return; }
  const ks = L.map.slice(L.fr.from, L.fr.to).flatMap((b) => b.keys);
  let lo = Math.min(...ks) - 2, hi = Math.max(...ks) + 2;
  const white = (m) => [0, 2, 4, 5, 7, 9, 11].includes(((m % 12) + 12) % 12), whites = () => { let n = 0; for (let m = lo; m <= hi; m++) if (white(m)) n++; return n; };
  while (!white(lo)) lo--;
  while (!white(hi)) hi++;
  for (let i = 0; whites() < 15 && i < 12; i++) { if (i % 2) { hi++; while (!white(hi)) hi++; } else { lo--; while (!white(lo)) lo--; } }
  lo = Math.max(21, lo); hi = Math.min(108, hi);
  mountKb([lo, hi], true);
  if (!L.T) lhmTask();
  lhmPaint();
}
function lhmStrip() { // the counts under the bars move after an answer; the strip keeps its place
  const el = $('lhs');
  if (!el || !S.lh) return;
  const h = LV.lhStripHtml(lhmModel().strip);
  if (el.dataset.k !== h) { const x = el.scrollLeft; el.dataset.k = h; el.innerHTML = h; el.scrollLeft = x; }
}
function lhmPaint() {
  const L = S.lh, T = L && L.T;
  if (S.screen !== 'lhm' || !T || !$('lhk')) return;
  lhmStrip();
  const nm = (k) => E.lhKeysName(k, L.song), c = T.cur;
  let k = '', big = '', s = '', fb = '', fbc = '', marks = {};
  if (T.none) { k = E.lhEx(L.ex).label; big = 'One position'; s = 'The left hand does not move here. Pick other bars with the arrows.'; } else if (T.ex === 'seq') {
    const n = T.want.length;
    k = 'Rebuild from memory';
    big = `${n} positions`;
    if (T.st === 'play') { const h = E.lhHits(T.presses).length; s = `From bar ${T.want[0].bar + 1}: play ${n} positions in order. Nothing is shown.${h ? ' ' + Math.min(h, n) + ' of ' + n + ' played.' : ''}`; fb = T.note; fbc = 'warn'; } else {
      const ok = T.score.rows.filter((r) => r.ok).length;
      s = `Bars ${E.lhBarsText(T.want[0].bar, T.want[n - 1].bars[T.want[n - 1].bars.length - 1])}`;
      fb = ok === n ? 'All right, from memory' : `${ok} of ${n} right`; fbc = ok === n ? 'ok' : 'warn';
    }
  } else {
    const want = T.want[T.ex === 'next' ? 0 : T.k], more = c.lit ? 'Press the lit keys' : '';
    marks = {};
    if (T.ex === 'next') for (const m of T.shown.keys) marks[m] = 'lh2';
    if (c.lit) for (const m of want.keys) marks[m] = 'tgt';
    Object.assign(marks, c.marks);
    if (T.ex === 'chg') { k = `Only the changes · ${T.k + 1} of ${T.want.length}`; big = lhmCap(E.lhChangeBars(want)); s = more || 'Play the first sound of this bar'; }
    else if (T.ex === 'next') { k = 'What comes next'; big = `${lhmCap(E.lhChangeBars(T.shown))}: ${nm(T.shown.keys)}`; s = more || `What comes in ${E.lhChangeBars(want)}?`; }
    else { k = `Start anywhere · ${T.k + 1} of ${T.want.length}`; big = T.k === 0 ? `Start at bar ${want.bar + 1}` : lhmCap(E.lhChangeBars(want)); s = more || (T.k === 0 ? 'Play its first sound, then go on bar by bar. No keys are shown.' + (T.learned ? '' : ' No bar is learned yet: any bar.') : 'Go on'); }
    fb = c.fb || T.note; fbc = c.fb ? c.fbc : 'warn';
    if (c.st === 'ok') marks = Object.fromEntries(want.keys.map((m) => [m, 'ok']));
  }
  $('lhk').textContent = k; $('lhbig').textContent = big; $('lhs2').textContent = s;
  const f = $('lhfb'); f.className = 'fb ' + fbc; f.textContent = fb || ' ';
  const hint = $('lhhint'), lis = $('lhlisten'), nx = $('lhnext');
  if (kb) kb.paint(marks, {});
  if (T.none) { hint.disabled = lis.disabled = nx.disabled = true; $('lhres').innerHTML = ''; return; }
  nx.disabled = false;
  if (T.ex === 'seq') { hint.textContent = T.st === 'play' ? 'Done' : 'Again'; hint.disabled = false; lis.disabled = T.st === 'play'; $('lhres').innerHTML = T.st === 'result' ? LV.lhResult(T.score.rows.map((r, i) => ({ ok: r.ok, bar: lhmCap(E.lhChangeBars(T.want[i])), name: nm(r.want), got: r.got ? nm(r.got) : null }))) : ''; }
  else { hint.textContent = 'Hint'; hint.disabled = c.st !== 'wait' || c.lit; lis.disabled = false; $('lhres').innerHTML = ''; }
}
function lhmKey(m, on, t, src) {
  const L = S.lh, T = L && L.T;
  if (!on || !T || T.none || S.screen !== 'lhm') return;
  if (src !== 'midi' && m >= 0) tones([m]); // the piano sounds by itself; a tap on the screen keys does not
  if (T.ex === 'seq') {
    if (T.st !== 'play') return;
    T.presses.push({ m, t });
    clearTimeout(lhTm);
    lhTm = setTimeout(() => lhmSeqCheck(false), E.LHM.CHORD_MS + 40);
    lhmPaint();
    return;
  }
  const c = T.cur, want = lhmWant();
  if (c.st !== 'wait') return;
  if (E.lhStale(c.lastT, t)) { c.got = []; c.marks = {}; }
  c.lastT = t;
  if (!c.got.includes(m)) c.got.push(m);
  const j = E.lhJudge(want, c.got);
  if (j.st === 'bad') {
    c.errs++; c.lit = true; c.got = []; c.marks = Object.fromEntries(j.bad.map((x) => [x, 'bad']));
    c.fb = `${E.lhKeysName(j.bad, L.song)} is not in it. It is ${E.lhKeysName(want, L.song)}.`; c.fbc = 'bad';
    lhmPaint();
    return;
  }
  if (j.st === 'part') { c.marks = Object.fromEntries(j.have.map((x) => [x, 'ok'])); c.fb = ''; c.fbc = ''; lhmPaint(); return; }
  lhmRight();
}
function lhmRight() {
  const L = S.lh, T = L.T, c = T.cur, w = T.want[T.ex === 'next' ? 0 : T.k];
  const first = !c.errs && !c.hint, ms = Math.max(0, Math.round(performance.now() - c.t0));
  E.lhRecord(data, L.song.id, { t: Date.now(), ex: T.ex, bar: w.bar, ok: first, hint: c.hint, errs: c.errs, ms });
  T.res.push({ bar: w.bar, first, hint: c.hint, errs: c.errs });
  c.st = 'ok'; c.fbc = 'ok';
  c.fb = first ? 'Right, from memory' : c.hint ? 'Right · after the hint, not counted' : 'Right · not first try';
  touch('task');
  saveData();
  lhmPaint();
  lhTm = setTimeout(lhmAdvance, first ? LH_OK_MS : LH_FIX_MS);
}
function lhmAdvance() {
  const L = S.lh, T = L && L.T;
  clearTimeout(lhTm);
  if (!T || T.none || S.screen !== 'lhm') return;
  if (T.ex === 'next' || T.ex === 'seq') { lhmTask(); lhmPaint(); return; }
  T.k++;
  if (T.k >= T.want.length) { // a pass is over: the next one starts at once, with its count
    const ok = T.res.filter((r) => r.first).length;
    L.note = T.res.length ? `Last pass: ${ok} of ${T.res.length} first try.` : '';
    L.at = T.ex === 'chg' ? 0 : null;
    lhmTask();
  } else T.cur = lhmStep();
  lhmPaint();
}
function lhmSeqCheck(force) {
  const L = S.lh, T = L && L.T;
  if (!T || T.ex !== 'seq' || T.st !== 'play' || S.screen !== 'lhm') return;
  if (!force && E.lhHits(T.presses).length < T.want.length) return;
  clearTimeout(lhTm);
  T.score = E.lhScoreRebuild(T.want.map((w) => w.keys), T.presses);
  T.st = 'result';
  const now = Date.now();
  T.score.rows.forEach((r, i) => E.lhRecord(data, L.song.id, { t: now + i, ex: 'seq', bar: T.want[i].bar, ok: r.ok, hint: false, errs: r.ok ? 0 : 1, ms: 0 }));
  touch('task');
  saveData();
  lhmPaint();
}
function lhmHint() {
  const L = S.lh, T = L && L.T;
  if (!T || T.none) return;
  if (T.ex === 'seq') { if (T.st === 'play') lhmSeqCheck(true); else { T.st = 'play'; T.presses = []; T.score = null; lhmPaint(); } return; }
  const c = T.cur;
  if (c.st !== 'wait' || c.lit) return;
  c.hint = true; c.lit = true; c.fb = E.lhKeysName(lhmWant(), L.song); c.fbc = 'hint';
  lhmPaint();
}
function lhmListen() {
  const L = S.lh, T = L && L.T;
  if (!T || T.none) return;
  if (T.ex === 'seq') { if (T.st === 'result') T.want.forEach((w, i) => setTimeout(() => { if (S.lh === L && S.screen === 'lhm') tones(w.keys); }, i * 650)); return; }
  tones(lhmWant());
  if (T.cur.st === 'wait' && !T.cur.lit) { T.cur.hint = true; lhmPaint(); } // hearing the answer is a hint, as in the other trainers
}
function lhmSkip() { const T = S.lh && S.lh.T; if (!T || T.none) return; if (T.ex === 'chg' || T.ex === 'rand') { if (T.cur) T.cur.st = 'skip'; lhmAdvance(); } else { lhmTask(); lhmPaint(); } }
function lhmModel() {
  const L = S.lh, song = L.song, bl = E.lhBlocks(L.map), bi = bl.findIndex((x) => x.from === L.fr.from), R = E.patterns(song, 'R'), played = L.map.slice(L.fr.from, L.fr.to).filter((b) => b.played);
  const strip = played.map((b) => { const st = E.lhStat(data, song.id, b.bar); return { bar: b.bar, name: E.lhKeysName(b.first, song), more: b.pos.length - 1, letter: b.letter, rep: b.repeat >= 0 ? b.repeat + 1 : 0, sel: b.bar === L.sel, known: E.lhKnown(data, song.id, b.bar), asked: st.n, ok: st.ok }; });
  const rc = new Set(played.map((b) => R.bar[b.bar]).filter((x) => x >= 0)).size, lc = new Set(played.map((b) => b.cls).filter((x) => x >= 0)).size, where = E.lhBarsText(L.fr.from, L.fr.to - 1);
  const note = !rc ? 'The left hand plays alone here.' : rc === 1 ? `The right hand plays the same bar through ${where}. Only the left hand changes.` : `The right hand has ${rc} different bars in ${where}, the left hand ${lc}.`;
  const x = E.lhEx(L.ex);
  return { title: song.title || 'Left hand', midi: S.midi, block: { text: 'bars ' + where, prev: bi > 0, next: bi >= 0 && bi < bl.length - 1 }, strip, note, ex: E.LHM_EX.map((e) => ({ id: e.id, label: e.label, on: e.id === L.ex })),
    open: x.kind === 'open' ? { k: x.label, title: 'Bars ' + where, line: x.line, btn: x.id === 'all' ? 'Open Learn, left hand' : 'Open Join hands' } : null };
}
// The three exercises that call what already exists: Learn with the left hand, Join hands (you left + app right, you right + app left).
function lhmOpenEx() {
  const L = S.lh, x = E.lhEx(L.ex);
  if (!L || x.kind !== 'open') return;
  lhmEnd();
  openSong(L.song.id, 0, x.id === 'rl' ? 'R' : 'L', { from: L.fr.from, to: L.fr.to, mode: 'notes' });
  if (x.join && lhmOk()) joinPick(x.join);
}
function lhmAct(a, v) {
  const L = S.lh;
  switch (a) {
    case 'lhm-open': lhmOpen(); break;
    case 'lhm-back': lhmBack(); break;
    case 'lhm-bar': { const b = +v; L.sel = b; L.at = E.lhChangeAt(L.ch, b); L.T = null; if (E.lhEx(L.ex).kind === 'open' || L.ex === 'next') tones(L.map[b].first); show('lhm'); break; }
    case 'lhm-ex': L.ex = v; L.T = null; L.at = L.ch.length ? E.lhChangeAt(L.ch, L.sel) : null; show('lhm'); break;
    case 'lhm-block': { const bl = E.lhBlocks(L.map), i = bl.findIndex((x) => x.from === L.fr.from) + +v; if (!bl[i]) break; L.fr = bl[i]; L.ch = E.lhChanges(L.map, L.fr.from, L.fr.to); L.sel = L.fr.from; L.at = 0; L.T = null; L.prev = -1; show('lhm'); break; }
    case 'lhm-hint': lhmHint(); break;
    case 'lhm-listen': lhmListen(); break;
    case 'lhm-next': lhmSkip(); break;
    case 'lhm-open-ex': lhmOpenEx(); break;
    default: break;
  }
}

/* ---------- Chords by feel (0.24.0): Practice › Chords › By feel (chfeel.js) ---------- */
// The chord name and the next one, no keys: a chord every two beats (move on the first, land on the second, as Shifts).
// A landing = every key of the chord within the chord window; a miss shows the keys with fingers for two beats and the
// chord comes back later in the round.
let cfRaf = 0, cfTm = 0;
const cfBeat = () => 60000 / S.cf.bpm;
function cfStop() { cancelAnimationFrame(cfRaf); clearTimeout(cfTm); if (S.cf) clearTimeout(S.cf.winTm); }
// also = chords the skill map has Practiced by name (a Today session); returns false when there are not two chords
function cfStart(step, force, also = []) {
  cfStop();
  const lad = E.chfLadder(data);
  step = Math.max(0, Math.min(step || 0, force ? E.CHF_STEPS.length - 1 : lad.open - 1));
  const q = E.chfRound(data, step, Math.random, also);
  if (q.length < 2) { toast('Chords by feel needs ' + E.CHF.NEED + ' chords Practiced in Steps'); return false; }
  S.chfSel = step;
  S.cf = { step, bpm: E.chfStep(lad, step, data).bpm, q, i: 0, extra: 0, res: [], st: 'count', count: 3, paused: false, started: false, finished: false, cur: null, prev: null, frac: 0, ms: 0, pressed: [], why: '', win: null, winTm: 0, idle: 0, keyT: performance.now(), away: false, also };
  if (S.screen === 'chfeel') show('chfeel'); else go('chfeel');
  return true;
}
function cfCount() {
  const D = S.cf;
  D.started = true; D.st = 'count';
  cfPaint(true);
  const tick = () => { if (D.paused || S.cf !== D || S.screen !== 'chfeel') return; if (D.count <= 1) return cfNext(); D.count--; cfPaint(true); cfTm = setTimeout(tick, cfBeat()); };
  cfTm = setTimeout(tick, cfBeat());
}
function cfNext() {
  const D = S.cf;
  cfStop();
  if (D.i >= D.q.length) return cfDone(true);
  D.prev = D.cur; D.cur = D.q[D.i++]; D.st = 'wait'; D.t0 = performance.now(); D.frac = 0; D.ms = 0; D.pressed = []; D.win = null; D.why = '';
  cfPaint(true);
  cfLoop();
}
function cfLoop() {
  const D = S.cf, mv = E.chordMs(D.bpm);
  const f = () => {
    if (D.paused || S.cf !== D || S.screen !== 'chfeel') return;
    const t = performance.now() - D.t0;
    D.frac = Math.min(1, t / mv);
    const p = $('prg');
    if (p) { p.setAttribute('stroke-dashoffset', V.FEEL_C * (1 - D.frac)); if (D.st === 'wait') p.setAttribute('class', 'pr' + (D.frac > 0.75 ? ' warn' : '')); }
    if (okDue(D)) return cfNext();
    if (t >= mv) { if (D.st === 'wait' && !D.win) return cfJudge(null); if (D.st === 'ok') return cfNext(); }
    cfRaf = requestAnimationFrame(f);
  };
  cfRaf = requestAnimationFrame(f);
}
function cfKey(m, on, t) {
  const D = S.cf;
  if (on && D) { D.idle = 0; D.keyT = performance.now(); } // see IDLE_N
  if (!on || !D || D.paused || D.finished || D.st !== 'wait' || t < D.t0) return;
  if (!D.win) { D.win = { t, keys: [m] }; D.winTm = setTimeout(() => { if (S.cf === D && D.st === 'wait' && D.win) cfJudge(D.win); }, Math.max(E.CHF.WINDOW, cfg.window || 0)); }
  else D.win.keys.push(m);
  if (D.win.keys.length >= D.cur.keys.length && E.chfJudge(D.cur, D.win.keys).ok) { clearTimeout(D.winTm); cfJudge(D.win); }
}
function cfJudge(win) {
  const D = S.cf, x = D.cur, mv = E.chordMs(D.bpm);
  const j = win ? E.chfJudge(x, win.keys) : { ok: false, why: 'late', text: '' };
  D.win = null;
  D.ms = win ? win.t - D.t0 : mv;
  D.pressed = win ? win.keys : [];
  D.why = j.text;
  D.st = j.ok ? 'ok' : win ? 'bad' : 'late'; D.okT = performance.now();
  D.res.push({ ok: j.ok, ms: D.ms, why: j.why, from: D.prev ? D.prev.id + (E.CHF_STEPS[D.step].octs.length > 1 ? D.prev.oct : '') : '', to: x.id + (E.CHF_STEPS[D.step].octs.length > 1 ? x.oct : ''), late: !win, again: !!x.again });
  touch('task');
  if (!j.ok && D.extra < E.CHF.EXTRA) { const q = E.chfRequeue(D.q, D.i - 1); if (q.length > D.q.length) { D.q = q; D.extra++; } }
  if (!win) D.idle++;
  if (!win && idleStop(D)) { D.away = true; cfPaint(); return cfPause(); }
  cfPaint();
  if (!j.ok) { cfStop(); cfTm = setTimeout(() => { if (S.cf === D && !D.paused) cfNext(); }, OK_NEXT); }
}
function cfPaint(pulse) {
  const D = S.cf, el = $('feel');
  if (!el || S.screen !== 'chfeel' || !D) return;
  el.innerHTML = DV.chfCard(D);
  if (pulse) { const r = $('ring'); if (r) { r.classList.remove('beat'); void r.offsetWidth; r.classList.add('beat'); } }
  const done = D.res.length, clean = D.res.filter((r) => r.ok).length, med = E.median(D.res.filter((r) => r.ok).map((r) => r.ms));
  $('pbar').style.width = Math.round((done / D.q.length) * 100) + '%';
  $('pcount').textContent = Math.min(done + 1, D.q.length) + '/' + D.q.length;
  $('sAcc').textContent = done ? clean + '/' + done + ' landed' : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) : '';
  $('sAcc2').textContent = done ? clean + '/' + done : '—';
  if (done) $('alog').innerHTML = DV.chfLog(D.res);
  const pb = $('pauseBtn');
  if (pb) pb.disabled = !!D.paused;
}
function cfPause() {
  const D = S.cf;
  if (!D || D.finished || D.paused || !D.started) return;
  cfStop();
  if (D.win) cfJudge(D.win);
  cfStop();
  D.paused = true;
  flushSession();
  cfPaint();
}
function cfResume() {
  const D = S.cf;
  if (!D || !D.paused) return;
  D.paused = false; D.away = false; D.idle = 0; D.keyT = performance.now();
  if (D.st === 'count') { D.count = 3; return cfCount(); }
  if (D.st === 'wait' || D.st === 'ok') { D.t0 = performance.now() - (D.frac || 0) * E.chordMs(D.bpm); cfPaint(); cfLoop(); return; }
  cfPaint();
  cfTm = setTimeout(() => { if (S.cf === D && !D.paused) cfNext(); }, cfBeat());
}
function cfClose() {
  const D = S.cf;
  cfStop();
  if (D) D.finished = true;
  if (sessDirty || (D && D.res.length)) saveData();
  S.ptab = 'chords';
  go('practice');
}
function cfDone(complete) {
  const D = S.cf;
  cfStop();
  D.finished = true;
  const r = E.chfFinish(data, D.step, D.bpm, D.res, complete);
  if (complete) E.logAttempt(data, E.chfEntry({ step: D.step, bpm: D.bpm, res: D.res, now: Date.now() }));
  saveData();
  if (r.unlock != null) S.chfSel = r.unlock;
  S.cfSum = { ...r, step: D.step, rounds: D.res.length, open: E.chfLadder(data).open };
  if (sesOwn(D)) return sesDrillDone('Chords by feel: ' + r.hits + ' of ' + D.res.length + ' landed');
  go('chfeeldone');
}

/* ---------- Rhythm and Keyboard drills (redesign stage 5, mockup W1-F approved 2026-12-10) ---------- */
// Rhythm patterns, Shifts, Read notes on the piano, Notes one-minute check. Engines: patterns.js, shifts.js, read.js, feel.js.
// Screens: js/drillviews.js. Drill results go to data.log as { kind: 'drill', key: 'pat:<id>' | 'shift:<id>' } (skills.js reads them).
function drillAct(a, v) {
  if (a && a.startsWith('rc-') && rcAct(a, v)) return true;
  switch (a) {
    case 'rp-pat': S.rpSel = S.rpSel || {}; S.rpSel[cfg.rhythm.src] = +v; show('practice'); return true;
    case 'rp-bpm': { const p = rpCur(); if (!p) return true; const pat = data.pat || (data.pat = {}); const s = pat[p.id] || (pat[p.id] = { bpm: E.PAT.START, n: 0, pass: 0, best: 0 }); s.bpm = Math.max(E.PAT.MIN, Math.min(E.PAT.MAX, (s.bpm || E.PAT.START) + +v)); s.pass = 0; saveData(); show('practice'); return true; }
    case 'rp-new': S.rpRnd = E.randomPattern(data); show('practice'); return true;
    case 'rp-listen': { const p = rpCur(); if (p) rpListen(p, rpBpm(p)); return true; }
    case 'rp-start': { const p = rpCur(); if (p) rpStart(p); return true; }
    case 'rp-again': rpStart(S.rr ? S.rr.p : rpCur()); return true;
    case 'rp-nextpat': { const list = rpList(), i = list.findIndex((x) => x.id === S.rpSum.p.id); if (i >= 0 && list[i + 1]) { S.rpSel = S.rpSel || {}; S.rpSel[cfg.rhythm.src] = i + 1; rpStart(list[i + 1]); } else go('practice'); return true; }
    case 'rp-pause': rhyPause(); return true;
    case 'rp-close': rhyStop(); if (S.rr) S.rr.done = true; go('practice'); return true;
    case 'rp-back': S.ptab = 'rhythm'; go('practice'); return true;
    case 'sh-step': { const lad = E.shiftLadder(data.shift); if (+v >= lad.open) toast('Opens after a round with at most 1 miss at ' + E.SHIFT.GOAL + ' bpm on step ' + lad.open); else { S.shiftSel = +v; show('practice'); } return true; }
    case 'sh-start': shStart(+v); return true;
    case 'sh-pause': shPause(); return true;
    case 'sh-resume': shResume(); return true;
    case 'sh-end': if (S.sh.res.length) shDone(false); else shClose(); return true;
    case 'sh-close': shClose(); return true;
    case 'sh-back': S.ptab = 'notes'; go('practice'); return true;
    case 'mv-step': { const lad = E.moveLadder(data.feel); if (+v >= lad.open) toast('Opens after a round with at most ' + E.MOVE.SLIP + ' miss at ' + E.MOVE.GOAL + ' bpm on step ' + lad.open); else { S.moveSel = +v; show('practice'); } return true; }
    case 'mv-start': mvStart(+v); return true;
    case 'mv-pause': mvPause(); return true;
    case 'mv-resume': mvResume(); return true;
    case 'mv-end': if (S.mv.res.length) mvDone(false); else mvClose(); return true;
    case 'mv-close': mvClose(); return true;
    case 'mv-back': S.ptab = 'notes'; go('practice'); return true;
    case 'kc-step': { const open = E.kcOpen(data); if (!E.kcStepOpen(data, +v)) toast('Opens when step ' + (open + 1) + ' is done'); else { S.kcSel = +v; show('practice'); } return true; }
    case 'kc-start': kcStart(+v); return true;
    case 'kc-show': kcShow(); return true;
    case 'kc-listen': kcListen(); return true;
    case 'kc-close': kcClose(); return true;
    case 'kc-back': S.ptab = 'notes'; S.kcSum = null; go('practice'); return true;
    case 'kc-feel': S.ptab = 'notes'; cfg.notes.mode = 'feel'; cfg.feel.kind = 'notes'; saveCfg(); go('practice'); return true;
    case 'cf-step': { const lad = E.chfLadder(data); if (+v >= lad.open) toast(+v === E.CHF_STEPS.length - 1 && !E.chfChords(data, +v) ? 'Opens when G7, Dm or Em is Practiced in Steps' : 'Opens after a round with at most ' + E.CHF.SLIP + ' miss at ' + E.CHF.GOAL + ' bpm on step ' + lad.open); else { S.chfSel = +v; show('practice'); } return true; }
    case 'cf-start': cfStart(+v); return true;
    case 'cf-pause': cfPause(); return true;
    case 'cf-resume': cfResume(); return true;
    case 'cf-end': if (S.cf.res.length) cfDone(false); else cfClose(); return true;
    case 'cf-close': cfClose(); return true;
    case 'cf-back': S.ptab = 'chords'; go('practice'); return true;
    case 'cf-steps': { const i = E.H_CHORDS.findIndex((c) => c.id === v); cfg.harmony.cmode = 'steps'; saveCfg(); if (i >= 0) S.hsel = i; show('practice'); return true; }
    case 'rp2-step': { const lad = E.readpLadder(data.readp); if (+v >= lad.open) toast('Opens after a round with 9 of 10 right first try on step ' + lad.open); else { S.readpSel = +v; show('practice'); } return true; }
    case 'rp2-start': rp2Start(+v); return true;
    case 'rp2-again': rp2Start(S.rp2.step, S.rp2.res.filter((r) => !r.first).map((r) => r.ph)); return true;
    case 'rp2-show': rp2Show(); return true;
    case 'rp2-next': rp2Next(); return true;
    case 'rp2-close': rp2Close(); return true;
    case 'rp2-back': S.ptab = 'read'; go('practice'); return true;
    case 'ck-start': ckStart(); return true;
    case 'ck-skip': ckSkip(); return true;
    case 'ck-close': ckStop(); if (S.ck) S.ck.done = true; if (sessDirty) saveData(); go('practice'); return true;
    case 'ck-back': S.ptab = 'notes'; go('practice'); return true;
  }
  return false;
}
const drillInfo = () => { if (S.ptab === 'read' && cfg.read.input === 'Course') return { course: courseInfo() }; if (S.ptab !== 'rhythm') return {}; if (cfg.rhythm.src === 'course') { if (E.rcMigrate(data, Date.now())) saveData(); return { rc: { course: E.rcCourse(data), sel: S.rcSel, lat: latMs(), song: SHCHEDRYK } }; } const list = rpList(), sel = rpSelIx(list), p = list[sel]; return { rhy: { list, sel, bpm: p ? rpBpm(p) : E.PAT.START } }; };

/* Rhythm patterns: one key, the click from Start, the first key sets bar 1 on the nearest click (start rule C). */
let rhyRaf = 0;
const piecePats = () => S.piecePats || (S.piecePats = E.piecePatterns(SHCHEDRYK));
function rpList() {
  const src = cfg.rhythm.src;
  const note = (p) => { const s = data.pat && data.pat[p.id]; return s && s.last ? (s.last.pass ? 'last run passed' : 'not yet · ' + Math.round((s.last.on / Math.max(1, s.last.total)) * 100) + ' % on the beat') : 'not tried'; };
  const best = (p) => (data.pat && data.pat[p.id] && data.pat[p.id].best) || 0;
  if (src === 'piece') { let first = true; return piecePats().map((p) => { const ok = E.patPassed(data, p.id), st = ok ? 'pass' : first ? ((first = false), 'now') : 'open'; return { ...p, st, best: best(p), note: note(p) }; }); }
  if (src === 'random') { if (!S.rpRnd) S.rpRnd = E.randomPattern(data); return S.rpRnd ? [{ ...S.rpRnd, st: 'open', best: best(S.rpRnd), note: note(S.rpRnd) }] : []; }
  const st = E.basicsState(data);
  return E.BASICS.map((p, i) => ({ ...p, ...st[i], best: best(p), note: note(p) }));
}
function rpSelIx(list) {
  const k = cfg.rhythm.src;
  let i = S.rpSel && S.rpSel[k];
  if (i == null || i >= list.length) { i = list.findIndex((x) => x.st === 'now'); if (i < 0) i = list.findIndex((x) => x.st === 'open'); if (i < 0) i = 0; }
  return i;
}
const rpCur = () => { const list = rpList(); return list[rpSelIx(list)] || null; };
const rpBpm = (p) => E.patBpm(data, p.id);
function blip(at, f, dur, vol) {
  const a = audio(), o = a.createOscillator(), g = a.createGain();
  o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(a.destination);
  o.start(at); o.stop(at + dur + 0.02);
}
const beepAt = (at, one) => blip(at, one ? 1600 : 1000, 0.05, one ? 0.35 : 0.2);
// Listen is kept as the playing Listen (as in Songs): a second tap, Start, another pattern or leaving the screen stops
// it (stopListen closes the audio context, which cuts what is still scheduled). Until 0.22.4 nothing could stop it:
// Listen then Start gave two click tracks, two taps two demos.
const rpListenBtn = () => { const b = document.querySelector('[data-act="rp-listen"]'); if (b) b.textContent = listen && listen.rp ? 'Stop' : 'Listen'; };
function rpListen(p, bpm) {
  const was = listen && listen.rp;
  stopListen();
  if (was) { rpListenBtn(); return; }
  let a;
  try { a = audio(); } catch (_) { toast('No sound output available'); return; }
  const beat = 60 / bpm, bars = E.patRunBars(p, Math.max(2, p.bars.length));
  const mine = (listen = { tms: [], raf: 0, rp: 1 });
  const play = (t, clicks) => {
    bars.forEach((b, bi) => {
      if (clicks) for (let k = 0; k < p.sig; k++) beepAt(t + (bi * p.sig + k) * beat, k === 0);
      for (const [st, ln] of b) tone(72, t + (bi * p.sig + st) * beat, ln * beat * 0.9, 0.16);
    });
    mine.tms.push(setTimeout(() => { if (listen === mine) { if (mine.pm) pmFree(mine); listen = null; rpListenBtn(); } }, ((t - a.currentTime) + bars.length * p.sig * beat + 0.4) * 1000));
  };
  rpListenBtn();
  // Piano click (0.49.3): the piano clicks one bar in, the app plays the pattern from the piano's next bar
  if (!(Number.isInteger(bpm) && pmGo(bpm, p.sig, mine))) return play(a.currentTime + 0.15, true);
  mine.pm = true;
  const since = performance.now(), bm = beat * 1000;
  const wait = () => {
    if (listen !== mine) return;
    const g = pmGrid(bm);
    if (!g) { if (performance.now() - since > 2500) play(a.currentTime + 0.15, false); else mine.tms.push(setTimeout(wait, 40)); return; }
    const bar = p.sig * bm, k = Math.max(0, Math.ceil((performance.now() + 150 - g.t) / bar));
    play(a.currentTime + (g.t + k * bar - performance.now()) / 1000, false);
  };
  wait();
}
// o.drop (a session's choice) overrides the Metronome setting; Again keeps a session run in its session.
// lat: the calibrated delay between the click you hear and the key the app gets (Settings, as in Songs › Rhythm): key
// times are shifted back by it, so a note played with the click is on the beat also over Bluetooth (0.22.5).
function rpStart(p, o = {}) {
  if (!p) return;
  stopListen();
  try { audio(); latGuess(); } catch (_) { toast('No sound output available'); }
  rhyStop();
  if (S.rr) pmFree(S.rr);
  const keep = S.rr && S.rr.sesRun && S.rr.p.id === p.id && S.ses.on ? S.rr.sesRun : null;
  const bpm = rpBpm(p), drop = o.drop !== undefined ? !!o.drop : keep ? S.rr.drop : cfg.rhythm.drop !== 'steady';
  S.rr = { sesRun: keep, p, bpm, beat: 60000 / bpm, drop, quiet: E.quietBars(drop), lat: latMs().ms || 0, clickT0: performance.now() + 700, next: 0, t0: null, J: null, presses: [], extraAt: [], down: new Map(), fb: null, started: false, paused: false, done: false, now: 0 };
  // 0.49.3: Piano click: the piano's metronome clicks (never the phone); the click grid is its estimated beat, its delay is the notes' delay
  const D = S.rr;
  D.pm = Number.isInteger(bpm) && pmGo(bpm, p.sig, D) ? { since: performance.now(), on: 0, off: 0 } : null;
  if (D.pm) D.lat = 0;
  if (S.screen === 'rhy') show('rhy'); else go('rhy');
}
function rhyStop() { cancelAnimationFrame(rhyRaf); rhyRaf = 0; }
function rhyMount() {
  const tap = $('tap');
  if (tap) {
    tap.addEventListener('pointerdown', (e) => { e.preventDefault(); tap.classList.add('dn'); rhyKey(-1, true, performance.now()); });
    const up = () => { if (!tap.classList.contains('dn')) return; tap.classList.remove('dn'); rhyKey(-1, false, performance.now()); };
    tap.addEventListener('pointerup', up); tap.addEventListener('pointercancel', up); tap.addEventListener('pointerleave', up);
  }
  S.rr.started = true;
  rhyPaint();
  if (!S.rr.paused && !S.rr.done) rhyLoop();
}
function rhyLoop() {
  rhyStop();
  const f = () => {
    const D = S.rr;
    if (!D || D.done || D.paused || S.screen !== 'rhy') return;
    const now = performance.now(), sig = D.p.sig, total = E.PAT.RUN_BARS * sig;
    D.now = now;
    if (D.pm) rhyPiano(D, now);
    // clicks, scheduled ahead on the audio clock: accent on beat 1; none in the quiet bars; none after the last bar
    if (actx && !D.pm) while (D.clickT0 + D.next * D.beat < now + 150) {
      const tc = D.clickT0 + D.next * D.beat, k = D.next++;
      let one = k % sig === 0, quiet = false, after = false;
      if (D.t0 != null) { const b = Math.round((tc - D.t0) / D.beat), bi = Math.floor(b / sig); one = ((b % sig) + sig) % sig === 0; quiet = D.quiet.includes(bi); after = b >= total; }
      if (!quiet && !after) beepAt(actx.currentTime + Math.max(0, (tc - now) / 1000), one);
    }
    if (D.t0 == null && now - D.clickT0 > 60000) { rhyPause(); return; } // a minute of clicks and no key: stop
    if (D.J) { D.J.tick(now - D.lat); if ((now - D.t0) / D.beat > total + 0.6) return rhyFinish(); }
    rhyPaint();
    rhyRaf = requestAnimationFrame(f);
  };
  rhyRaf = requestAnimationFrame(f);
}
// Piano click in Rhythm patterns: the clicks wait on the piano's first estimated beat; its metronome goes off for the quiet
// bars and on again (toggle one round trip early) for the bars after them, and off after the last bar.
function rhyPiano(D, now) {
  const M = D.pm, sig = D.p.sig, bar = sig * D.beat, total = E.PAT.RUN_BARS * sig;
  if (!M.on) {
    const g = pmGrid(D.beat);
    if (g) { if (D.t0 == null) D.clickT0 = g.t; M.on = 1; }
    else if (now - M.since > 2500) { M.on = 2; if (D.t0 == null) D.clickT0 = now + 300; D.fb = ['m', PM_NONE]; }
    else if (D.t0 == null) D.clickT0 = Math.max(D.clickT0, now + 300);
  }
  if (D.t0 == null) return;
  if (D.quiet.length) {
    const q0 = D.t0 + Math.min(...D.quiet) * bar, q1 = D.t0 + (Math.max(...D.quiet) + 1) * bar;
    if (!M.off && now >= q0 - 30) { M.off = 1; pmFree(D); }
    if (M.off === 1 && q1 < D.t0 + total * D.beat && now >= q1 - pm.state().est - 20) { M.off = 2; pmGo(D.bpm, sig, D); }
  }
  if (now >= D.t0 + total * D.beat - 30) pmFree(D);
}
const lenWords = (d) => (d === 0.5 ? 'half a beat' : d === 1 ? '1 beat' : String(d).replace('.', ',') + ' beats');
function rhyKey(m, on, t) {
  const D = S.rr;
  if (!D || D.done || D.paused || S.screen !== 'rhy') return;
  t -= D.lat || 0;
  if (on) {
    if (m < 0) tone(72, audio().currentTime, 0.2, 0.12); // the tap pad has no sound of its own
    if (D.t0 == null) { D.t0 = E.snapStart(D.p, t, D.clickT0, D.beat); D.J = E.runJudge(D.p, D.t0, D.beat); }
    D.presses.push(t);
    const r = D.J.press(0, t);
    D.down.set(m, r.type === 'note');
    if (r.type === 'extra') { D.extraAt.push((t - D.t0) / D.beat); D.fb = ['bad', 'Extra note']; }
    else if (r.type === 'note') D.fb = r.s.j === 'ok' ? ['ok', 'On the beat'] : r.s.j === 'early' ? ['warn', 'A little early'] : ['warn', 'A little late'];
  } else {
    const was = D.down.get(m);
    D.down.delete(m);
    if (!was || !D.J) return;
    const s = D.J.release(0, t);
    if (s && s.short && s.j !== 'miss') D.fb = ['warn', 'Too short: hold for ' + lenWords(s.n.d)];
  }
}
function rhyPaint() {
  const D = S.rr, el = $('rbars');
  if (!D || !el || S.screen !== 'rhy') return;
  const now = D.now || performance.now(), sig = D.p.sig, pos = D.t0 == null ? -1 : (now - D.t0) / D.beat, bi = D.t0 == null ? -1 : Math.floor(pos / sig), quietNow = D.quiet.includes(bi);
  el.innerHTML = DV.rhyBarsHtml(D, pos);
  const mst = $('mst');
  if (D.t0 == null || !D.quiet.length || bi < Math.min(...D.quiet)) { mst.className = 'mstate on'; mst.textContent = 'Click on'; }
  else if (quietNow) { mst.className = 'mstate off'; mst.textContent = 'No click · keep the tempo'; }
  else { mst.className = 'mstate back'; mst.textContent = 'Click is back'; }
  const bpos = D.t0 == null ? (now - D.clickT0) / D.beat : pos, beatIdx = Math.floor(bpos), inBeat = bpos - beatIdx;
  const bt = $('rbeats');
  bt.className = 'rbeats' + (quietNow ? ' quiet' : '');
  [...bt.children].forEach((x, k) => { const on = !quietNow && bpos >= 0 && ((beatIdx % sig) + sig) % sig === k && inBeat < 0.35; x.className = (on ? 'on' : '') + (k === 0 ? ' one' : ''); });
  const fl = $('rfl');
  if (D.t0 == null && D.pm && D.pm.on === 2) { fl.className = 'fl warn'; fl.textContent = PM_NONE; }
  else if (D.t0 == null) { fl.className = 'fl m'; fl.textContent = bpos < 0 ? 'Get ready: the click starts now' : D.pm && !pm.state().ready ? PM_UNSURE : 'Listen to the click. Come in on beat 1 of any bar'; }
  else if (quietNow) { fl.className = 'fl warn'; fl.textContent = 'No click: count in your head, keep going'; }
  else if (D.fb) { fl.className = 'fl ' + D.fb[0]; fl.textContent = D.fb[1]; }
  const st = D.J ? D.J.states.filter((s) => s.j) : [], on = st.filter((s) => s.j === 'ok').length, held = st.filter((s) => s.j !== 'miss' && s.rel !== null && !s.short).length;
  $('rk1').textContent = st.length ? `${on}/${st.length}` : '—';
  $('rk2').textContent = st.length ? `${held}/${st.length}` : '—';
  $('rprog').style.width = (D.t0 == null ? 0 : Math.min(100, (pos / (E.PAT.RUN_BARS * sig)) * 100)) + '%';
  $('rcount').textContent = D.t0 == null ? 'waiting' : `bar ${Math.min(E.PAT.RUN_BARS, Math.max(1, bi + 1))} of ${E.PAT.RUN_BARS}`;
  $('rpause').innerHTML = DV.rhyPauseHtml(D);
}
// Pause stops the run: a run that was stopped is not stored (only finished runs count).
// A run that is not on screen yet is not paused: Start again and the next run of a session block make the new run
// while the old screen is still open, and leaving that screen (unmount) paused the NEW run at once: "Stopped ·
// Nothing was played yet" for good (0.22.0 to 0.22.4).
function rhyPause() {
  const D = S.rr;
  if (!D || D.done || !D.started) return;
  rhyStop();
  pmFree(D);
  D.paused = true;
  if (sessDirty) saveData();
  rhyPaint();
}
function rhyFinish() {
  const D = S.rr;
  rhyStop();
  pmFree(D);
  D.done = true;
  D.J.tick(performance.now() + 1e7);
  const sc = E.scoreRun(D.p, D.J, { bpm: D.bpm, quiet: D.quiet, presses: D.presses });
  const r = E.patFinish(data, D.p, sc, { bpm: D.bpm, drop: D.drop, now: Date.now() });
  if (D.lat) r.entry.lat = Math.round(D.lat);
  E.logAttempt(data, r.entry);
  touch('task');
  saveData();
  const list = rpList(), i = list.findIndex((x) => x.id === D.p.id);
  S.rpSum = { p: D.p, sc, r, bpm: D.bpm, drop: D.drop, hasNext: i >= 0 && i < list.length - 1 && list[i + 1].st !== 'lock' };
  if (sesOwn(D)) {
    // near: on the beat enough, failed only by one missed note or one extra key over what passes; no "Slower" for it
    const over = Math.max(0, sc.missed - E.RHYTHM_PASS.maxMiss) + Math.max(0, sc.extra - E.RHYTHM_PASS.maxExtra);
    const near = !sc.pass && sc.total > 0 && sc.onBeat >= E.RHYTHM_PASS.onBeatPass * sc.total - 1e-9 && over <= 1;
    D.sesRun.res = { pass: !!sc.pass, near };
    return sesDrillDone(D.p.name + ': ' + (sc.pass ? 'pass · ' + sc.onBeat + ' of ' + sc.total + ' on the beat' : 'not yet · ' + E.patWhy(sc)));
  }
  go('rhydone');
}

/* ---------- Rhythm course (0.41.0): themes taught in five steps, real rhythm notes with the count ---------- */
// Engine: js/engine/rcourse.js (themes, plan, matching, score, steps, tempo). Screens: js/rcview.js. Timing: the Web
// Audio clock is the musical clock. Clicks, & clicks and the app's notes are scheduled on it 0.2 s ahead (a 40 ms timer
// only refills the schedule, it never sets a beat); the lit count follows the time the speaker plays now
// (getOutputTimestamp); a key's time (performance.now / MIDI timeStamp) is put on the same clock, and the calibrated
// delay (cfg.lat, Practice › Rhythm › Delay) is taken off before it is judged, so the system's delay is never his error.
// Entry point for other screens (piece lessons): rcStart(id, { step, sesRun, back }) or a Today run
// { type: 'rc', ex: E.RC_SHCH_ONE_KEY } (the Shchedryk motif theme).
// S.rc = { u (theme), step, plan, st: idle | wake | nosound | run | res | done (a session run that ended) | stopped,
//          res (the last judged run, or { listen }), which, presses, M, t0, ... }
let rcRaf = 0, rcTm = 0;
const RC_LOOK = 0.2;
const rcOffs = [];
// performance.now() minus the audio clock (ms): the smallest of the last samples (currentTime moves in steps, so a
// sample taken just before a step is late by up to one step)
function rcOff() {
  const a = actx;
  if (!a) return 0;
  rcOffs.push(performance.now() - a.currentTime * 1000);
  if (rcOffs.length > 40) rcOffs.shift();
  return Math.min(...rcOffs);
}
// The audio-clock time (s) the speaker plays now.
function rcNow() {
  const a = actx;
  if (!a) return 0;
  if (a.state !== 'running') return a.currentTime; // a stopped clock: the count stops too (never moves on in silence)
  try { const ts = a.getOutputTimestamp && a.getOutputTimestamp(); if (ts && ts.contextTime > 0) return ts.contextTime + (performance.now() - ts.performanceTime) / 1000; } catch (_) { /* not there */ }
  return a.currentTime - (a.outputLatency || 0);
}
const rcTrack = (o) => { if (S.rc) (S.rc.nodes || (S.rc.nodes = [])).push(o); return o; };
// The click (research: a woodblock is easier to follow than a beep): two short partials, beat 1 louder and higher.
function rcClick(at, k) {
  const a = actx, parts = k === 'one' ? [[1250, 0.5], [2500, 0.18]] : k === 'and' ? [[760, 0.1], [1520, 0.035]] : [[900, 0.3], [1800, 0.1]];
  for (const [f, v] of parts) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(v, at + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
    o.connect(g).connect(a.destination); o.start(at); o.stop(at + 0.06); rcTrack(o);
  }
}
// The app's notes, piano-like: harmonics, a fast attack and decay; a long note sounds to its full value.
function rcTone(m, at, dur, vol = 0.2) {
  const a = actx, f0 = 440 * Math.pow(2, ((m || 67) - 69) / 12), out = a.createGain();
  out.gain.setValueAtTime(0.0001, at); out.gain.exponentialRampToValueAtTime(vol, at + 0.005);
  out.gain.exponentialRampToValueAtTime(vol * 0.45, at + 0.25);
  out.gain.setValueAtTime(vol * 0.45, at + 0.26); out.gain.exponentialRampToValueAtTime(vol * 0.25, at + Math.max(0.3, dur - 0.05));
  out.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.08);
  out.connect(a.destination);
  for (const [h, v] of [[1, 1], [2, 0.35], [3, 0.15], [4, 0.06]]) { const o = a.createOscillator(), g = a.createGain(); o.type = h === 1 ? 'triangle' : 'sine'; o.frequency.value = f0 * h; g.gain.value = v; o.connect(g).connect(out); o.start(at); o.stop(at + dur + 0.1); rcTrack(o); }
}
// The tap pad sounds while it is held (a long note is heard as long).
let rcPadNote = null;
function rcPadOn() {
  try {
    rcPadOff();
    const a = audio(), t = a.currentTime, f0 = 440 * Math.pow(2, (67 - 69) / 12), g = a.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.005); g.gain.exponentialRampToValueAtTime(0.06, t + 0.6); g.connect(a.destination);
    const os = [[1, 1], [2, 0.35], [3, 0.12]].map(([h, v]) => { const o = a.createOscillator(), gg = a.createGain(); o.type = h === 1 ? 'triangle' : 'sine'; o.frequency.value = f0 * h; gg.gain.value = v; o.connect(gg).connect(g); o.start(t); return o; });
    rcPadNote = { g, os };
  } catch (_) { /* no sound */ }
}
function rcPadOff() {
  if (!rcPadNote || !actx) { rcPadNote = null; return; }
  const t = actx.currentTime, n = rcPadNote; rcPadNote = null;
  try { n.g.gain.cancelScheduledValues(t); n.g.gain.setValueAtTime(Math.max(0.0001, n.g.gain.value), t); n.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08); n.os.forEach((o) => o.stop(t + 0.1)); } catch (_) { /* over */ }
}
function rcTimers() { cancelAnimationFrame(rcRaf); clearTimeout(rcTm); rcRaf = 0; rcTm = 0; }
// Silences everything still scheduled (Close, Stop, a new run).
function rcHush() {
  rcTimers();
  const R = S.rc;
  if (R) { clearTimeout(R.wtm); clearTimeout(R.pmTm); clearTimeout(R.pmTm2); R.pm = null; R.demo = false; pmFree(R); if (R.nodes) { for (const o of R.nodes) { try { o.stop(); o.disconnect(); } catch (_) { /* over */ } } R.nodes = []; } }
}
// The plan of the step on screen (listen = the app plays the reading bars: "Listen first").
function rcPlanNow(listen = false) {
  const R = S.rc;
  R.plan = E.rcPlan(R.u, { step: listen ? 'listen' : R.step === 'which' ? 'hear' : R.step, bpm: E.rcState(data, R.u).bpm, song: SHCHEDRYK });
}
// o: { step, check, sesRun, back }. id: a theme, or an old (0.32.0) exercise id of it.
function rcStart(id, o = {}) {
  const u = E.rcUnit(id);
  if (!u) return;
  stopListen();
  rcHush();
  try { audio(); latGuess(); } catch (_) { toast('No sound output available'); }
  if (E.rcMigrate(data, Date.now())) saveData();
  const lat = latMs();
  S.rcSong = SHCHEDRYK;
  S.rc = { u: u.id, step: o.step || E.rcStepNow(data, u.id), plan: null, sesRun: o.sesRun || null, check: !!o.check, st: 'idle', res: null, which: null, subOn: cfg.rhythm.sub !== 'off', presses: [], M: null, t0: null, h: 0, app: 0,
    lat: lat.ms || 0, latGuess: lat.guess, fb: null, nodes: [], back: o.back || (S.ses.on && o.sesRun ? 'home' : 'practice'), o, dirty: false, mt: 0, paint: {} };
  rcPlanNow();
  S.rcSel = u.id;
  if (S.screen === 'rcx') show('rcx'); else go('rcx');
}
// Another step of the same theme (a chip, Next).
function rcStep(step) {
  const R = S.rc;
  if (!R) return;
  rcHush(); rcPadOff();
  R.step = step; R.res = null; R.which = null; R.fb = null; R.st = 'idle'; R.presses = []; R.M = null; R.t0 = null;
  rcPlanNow();
  show('rcx');
}
function rcMount() {
  const R = S.rc, tap = $('rctap');
  if (tap) {
    tap.addEventListener('pointerdown', (e) => { e.preventDefault(); tap.classList.add('dn'); rcKey(-1, true, performance.now()); });
    const up = () => { if (!tap.classList.contains('dn')) return; tap.classList.remove('dn'); rcKey(-1, false, performance.now()); };
    tap.addEventListener('pointerup', up); tap.addEventListener('pointercancel', up); tap.addEventListener('pointerleave', up);
  }
  if (R.step === 'which' && !R.which) { rcWhichNew(); return; }
  rcPaint();
}
function rcBegin() {
  const R = S.rc;
  let a;
  try { a = audio(); } catch (_) { toast('No sound output available'); return; }
  rcHush();
  // 0.35.1 (Viktor 2026-12-12, "Нет метронома звука"): a run never starts on a stopped sound clock. Give resume() a moment
  // (it is async even inside the tap), then ask for one tap that turns the sound on.
  if (a.state !== 'running') {
    R.st = 'wake'; R.fb = null;
    const w = R.wake = {};
    const go2 = () => { if (S.rc === R && R.wake === w && R.st === 'wake' && actx === a && a.state === 'running') { R.wake = null; rcBegin(); } };
    try { const r = a.resume(); if (r && r.then) r.then(go2, () => {}); } catch (_) { /* the tap below */ }
    setTimeout(() => { if (S.rc === R && R.wake === w && R.st === 'wake') { R.st = 'nosound'; show('rcx'); } }, 600);
    show('rcx');
    return;
  }
  R.wake = null;
  const P = R.plan, beat = P.beatMs / 1000;
  rcOffs.length = 0; rcOff();
  R.ct = a.currentTime; R.ctAt = performance.now();
  // 0.41.2: with Piano click (Settings › Piano) the piano's own metronome gives the beat, like song Rhythm: its clicks are not
  // heard from the app. Its first click is only estimated (toggle send time + round trip), so the count-in ends on that grid.
  if (R.latApp == null) R.latApp = R.lat;
  const bpmI = Math.round(60000 / P.beatMs);
  R.pm = null; R.lat = R.latApp;
  let ci = P.count * P.sig;
  // 0.49.3: with Piano click the phone never clicks (beats, & clicks): a piano that did not confirm is still used (note on screen).
  if (Math.abs(60000 / P.beatMs - bpmI) < 0.01 && pmGo(bpmI, P.sig, R)) {
    ci = Math.max(P.count, 1) * P.sig;
    R.pm = { since: performance.now(), ci, bpm: bpmI, q0: P.quiet.length ? Math.min(...P.quiet) * P.sig : Infinity, q1: P.quiet.length ? (Math.max(...P.quiet) + 1) * P.sig : Infinity }; // quiet beats q0..q1: the piano is off
    R.lat = 0; // the piano's clicks and notes share its delay
    R.t0 = null;
  } else R.t0 = a.currentTime + 0.4 + ci * beat;
  R.h = -ci * 2; // next half beat to schedule
  R.app = 0; R.presses = []; R.M = null; R.res = R.res && R.res.listen && P.step === 'hear' ? R.res : null; R.st = 'run'; R.dirty = true; R.paint = {};
  R.fb = ['m', 'Count-in: ' + (P.sig === 3 ? '1 2 3' : '1 2 3 4') + (P.listen ? ', then listen' : ', come in on 1')];
  if (R.pm && !pm.state().ready) R.fb = ['m', PM_UNSURE];
  show('rcx');
  rcPump();
  const tick = () => { rcPump(); if (S.rc === R && R.st === 'run') rcTm = setTimeout(tick, 40); };
  rcTm = setTimeout(tick, 40);
  const f = () => { if (S.screen !== 'rcx' || S.rc !== R || R.st !== 'run') return; rcPaint(); rcRaf = requestAnimationFrame(f); };
  rcRaf = requestAnimationFrame(f);
}
// Fills the schedule up to RC_LOOK ahead of the audio clock; ends the run when the speaker is past its last bar.
function rcPump() {
  const R = S.rc, a = actx;
  if (!R || R.st !== 'run' || !a) return;
  // The sound stopped during the run (Android took the audio away), or its clock stands still: stop, ask for a tap.
  if (a.currentTime !== R.ct) { R.ct = a.currentTime; R.ctAt = performance.now(); }
  if (a.state !== 'running' || (!document.hidden && performance.now() - R.ctAt > 1000)) { rcHush(); R.st = 'nosound'; R.fb = null; show('rcx'); return; }
  const P = R.plan, beat = P.beatMs / 1000, end = P.nBars * P.sig, horizon = a.currentTime + RC_LOOK;
  rcOff();
  if (R.pm && R.t0 == null) { // waiting for the piano's first click
    const g = pmGrid(P.beatMs);
    if (g) {
      let t0 = (g.t + R.pm.ci * P.beatMs - rcOff()) / 1000;
      while (t0 < a.currentTime + 0.1) t0 += P.sig * beat; // late: the count-in gets a bar longer
      R.t0 = t0;
      if (R.pm.q0 < Infinity) {
        // the click drops out for the quiet bars (the piano's metronome off), and the piano starts again for the bars after
        // them, its toggle sent one round trip early so that its first click lands on the beat (estimated, like the start)
        const at = (b) => (R.t0 + b * beat) * 1000 + rcOff() - performance.now();
        R.pmTm = setTimeout(() => { if (S.rc === R && R.pm) pmFree(R); }, Math.max(0, at(R.pm.q0) - 30));
        if (R.pm.q1 < end) R.pmTm2 = setTimeout(() => { if (S.rc === R && R.pm && R.st === 'run') pmGo(R.pm.bpm, P.sig, R); }, Math.max(0, at(R.pm.q1) - pm.state().est - 20));
      }
    } else if (performance.now() - R.pm.since > 2500) { // no estimated beat (the piano says its metronome is off): no click at all, never the phone's
      R.t0 = a.currentTime + 0.4 + P.count * P.sig * beat; R.h = -P.count * P.sig * 2;
      R.fb = ['m', PM_NONE];
    } else return;
  }
  while (R.t0 + (R.h / 2) * beat < horizon && R.h < end * 2) {
    const h = R.h++, at = R.t0 + (h / 2) * beat, b = Math.floor(h / 2), bar = Math.floor(b / P.sig), whole = h % 2 === 0;
    if (at < a.currentTime - 0.01) continue; // never a click that is already late (after a stall)
    if (b >= 0 && P.quiet.includes(bar)) continue;
    if (R.pm) continue; // Piano click: the piano clicks the beats; the phone makes no & clicks either
    if (whole) rcClick(at, (((b % P.sig) + P.sig) % P.sig) === 0 ? 'one' : 'beat');
    else if (P.sub && R.subOn) rcClick(at, 'and');
  }
  while (R.app < P.app.length && R.t0 + P.app[R.app].t * beat < horizon) {
    const n = P.app[R.app++], at = R.t0 + n.t * beat;
    if (at >= a.currentTime - 0.01) rcTone(n.m, at, n.d * beat * 0.95);
  }
  if ((rcNow() - R.t0) / beat > end + 0.3) rcEnd();
}
const rcPos = (R) => (R.t0 == null ? null : (rcNow() - R.t0) / (R.plan.beatMs / 1000));
function rcMatchNow(R, pos) {
  const P = R.plan;
  return E.rcMatch(P.exp, R.presses, { beatMs: P.beatMs, win: P.win, any: P.anyKey, hold: P.hold, upTo: pos == null ? -Infinity : pos * P.beatMs - P.beatMs / 2 });
}
const rcCnt = (P, beats) => ((((Math.floor(beats + 1e-6) % P.sig) + P.sig) % P.sig) + 1);
function rcKey(m, on, t) {
  if (cal && cal.st === 'tap') { if (on) calKey(t); return; }
  const R = S.rc;
  if (!R || S.screen !== 'rcx') return;
  if (m < 0) { if (on) rcPadOn(); else rcPadOff(); } // the tap pad has no sound of its own
  if (R.st !== 'run' || R.plan.listen || R.t0 == null) return;
  const P = R.plan, rel = t - (rcOff() + R.t0 * 1000) - R.lat;
  if (on) {
    if (rel < -P.beatMs * 0.6) return; // count-in
    if (P.roles && P.roles[Math.floor((rel + P.beatMs / 2) / (P.beatMs * P.sig))] === 'app') return; // the app's bar: listen
    R.presses.push({ t: rel, m: P.anyKey ? 0 : m, raw: m, up: null });
    R.M = rcMatchNow(R, rcPos(R));
    const j = R.presses.length - 1, i = R.M.notes.findIndex((n) => n.p === j), x = R.M.notes[i];
    R.fb = !x ? ['bad', P.anyKey ? 'Extra press: nothing to play here' : 'Not this key'] : x.kind === 'ok' ? ['ok', P.hold && P.exp[i].d >= E.RC.HOLD_MIN ? 'On time · now hold it' : 'On time'] : x.kind === 'early' ? ['warn', 'A little early'] : ['warn', 'A little late'];
  } else {
    let j = -1;
    for (let k = R.presses.length - 1; k >= 0; k--) if (R.presses[k].raw === m && R.presses[k].up == null) { R.presses[k].up = rel; j = k; break; }
    if (j >= 0) {
      R.M = rcMatchNow(R, rcPos(R));
      const i = R.M.notes.findIndex((n) => n.p === j);
      if (i >= 0 && R.M.notes[i].short) { const n = P.exp[i]; R.fb = ['warn', `Let go on ${rcCnt(P, rel / P.beatMs)}: hold until ${rcCnt(P, n.t + n.d)} comes`]; }
    }
  }
  R.dirty = true;
}
function rcPaint() {
  const R = S.rc;
  if (!R || S.screen !== 'rcx' || R.step === 'which') return;
  const P = R.plan, pos = R.st === 'run' ? rcPos(R) : null;
  if (R.st === 'run' && (R.dirty || performance.now() - R.mt > 120)) { R.M = rcMatchNow(R, pos); R.dirty = false; R.mt = performance.now(); }
  const big = $('rcbig');
  if (big) {
    const c = RV.bigCount(P, pos), k = c.n + '|' + c.w + '|' + c.cls;
    if (R.paint.big !== k) { R.paint.big = k; big.className = 'rcbig2' + c.cls; big.innerHTML = `<div class="n">${c.n}</div><div class="w">${c.w}</div>`; }
  }
  if (R.st === 'run') {
    const box = $('rcstaff'), ss = RV.staffState(P, { pos, M: R.M, presses: R.presses });
    const key = JSON.stringify([ss.lit, ss.res, ss.extra.length, Object.entries(ss.fill).map(([k, f]) => k + ':' + Math.round(f.v * 24) + f.c[6])]);
    if (box && R.paint.staff !== key) { R.paint.staff = key; box.innerHTML = RV.staffHtml(P, ss, window.innerWidth); }
  }
  const fb = $('rcfb');
  if (fb) { const t = R.fb ? R.fb[1] : ' ', c = 'rcfb ' + (R.fb ? R.fb[0] : 'm'); if (fb.textContent !== t) fb.textContent = t; if (fb.className !== c) fb.className = c; }
}
// Stopped before its end (the app hidden, a session sheet): nothing is stored.
function rcAbort() {
  const R = S.rc;
  if (!R || (R.st !== 'run' && R.st !== 'wake')) return;
  rcHush(); rcPadOff();
  R.st = 'stopped'; R.fb = ['m', 'Stopped: a run cut short is not stored'];
  rcPlanNow();
  if (S.screen === 'rcx') show('rcx');
}
function rcEnd() {
  const R = S.rc;
  rcTimers();
  if (!R || R.st !== 'run') return;
  clearTimeout(R.pmTm); clearTimeout(R.pmTm2); R.pm = null; pmFree(R);
  const P = R.plan, ses = sesOwn(R);
  rcPadOff();
  if (P.listen) {
    if (P.step === 'hear') {
      E.rcHeard(data, R.u, Date.now()); touch('task'); saveData();
      R.res = { listen: true };
      if (ses) R.sesRun.res = { pass: true, ex: R.u, step: 'hear' };
    }
    R.st = ses && P.step === 'hear' ? 'done' : 'idle'; R.fb = null;
    rcPlanNow();
    show('rcx');
    return;
  }
  if (!R.presses.length) { R.st = 'idle'; R.fb = ['m', 'Nothing was played: the run is not counted']; show('rcx'); return; }
  const M = E.rcMatch(P.exp, R.presses, { beatMs: P.beatMs, win: P.win, any: P.anyKey, hold: P.hold });
  const sc = E.rcScore(M, P, R.presses);
  const r = E.rcFinish(data, P, sc, M, R.presses, { now: Date.now(), lat: R.lat, check: R.check });
  E.logAttempt(data, r.entry);
  touch('task');
  saveData();
  R.res = { plan: P, sc, r, M, presses: R.presses.slice(), lat: Math.round(R.lat), latGuess: R.latGuess };
  R.fb = null;
  R.st = ses ? 'done' : 'res';
  if (ses) R.sesRun.res = { pass: sc.pass, ex: R.u, step: P.step };
  show('rcx');
}
// Which one: the app plays one bar of a pair, he taps the picture.
function rcWhichNew() {
  const R = S.rc, k = R.which ? R.which.k + 1 : Math.floor(Math.random() * 3);
  const q = E.rcWhichAsk(R.u, k);
  R.which = { ...q, pick: null, play: 'ask', wr: E.rcState(data, R.u).wr || 0, done: false };
  show('rcx');
  clearTimeout(R.wtm);
  R.wtm = setTimeout(() => { if (S.rc === R && R.which && R.step === 'which') rcPlayBar(R.which.pair[R.which.ans], null); }, 350);
}
// One bar with its click; then(): the next bar (Play both). With Piano click (0.49.3) the piano clicks: it counts one bar in,
// the app plays the rhythm on the piano's next bar, and its metronome stops after the last bar.
function rcPlayBar(pat, slot, then = null, chain = false) {
  const R = S.rc;
  let a;
  try { a = audio(); } catch (_) { return; }
  const p = E.RC_PATS[pat], bpm = E.rcState(data, R.u).bpm, beat = 60 / bpm, bm = beat * 1000;
  const keep = chain && R.demo && pmBy === R;
  if (!keep) rcHush();
  const fin = () => { if (R.demo) { R.demo = false; pmFree(R); } if (S.rc === R && R.which && R.step === 'which') { R.which.play = null; show('rcx'); } };
  const play = (t0, clicks) => {
    if (clicks) for (let b = 0; b < p.sig; b++) rcClick(t0 + b * beat, b === 0 ? 'one' : 'beat');
    for (const [t, d, r] of p.bar) if (!r) rcTone(67, t0 + t * beat, d * beat * 0.95);
    clearTimeout(R.wtm);
    R.wtm = setTimeout(() => { if (then && S.rc === R && R.which) then(); else fin(); }, Math.max(0, (t0 - a.currentTime) * 1000) + p.sig * bm + 250);
  };
  if (R.which) { R.which.play = slot; show('rcx'); }
  if (!keep && !(Number.isInteger(bpm) && pmGo(bpm, p.sig, R))) return play(a.currentTime + 0.15, true);
  R.demo = true;
  const since = performance.now();
  const wait = () => {
    if (!R.demo) return;
    const g = pmGrid(bm);
    if (!g) { if (performance.now() - since > 2500) play(a.currentTime + 0.15, false); else R.wtm = setTimeout(wait, 40); return; }
    const bar = p.sig * bm, k = Math.max(0, Math.ceil((performance.now() + 150 - g.t) / bar)); // the piano's first bar 0.15 s away or later
    play((g.t + k * bar - rcOff()) / 1000, false);
  };
  wait();
}
function rcAct(a, v) {
  const R = S.rc;
  switch (a) {
    case 'rc-unit': case 'rc-start': rcStart(v); return true;
    case 'rc-step': if (R) rcStep(v); return true;
    case 'rc-go': case 'rc-again': if (R && R.st !== 'run') { rcPlanNow(); rcBegin(); } return true;
    case 'rc-listen': if (R && R.st !== 'run') { rcPlanNow(true); rcBegin(); } return true;
    case 'rc-stop': if (R) { rcHush(); rcPadOff(); R.st = 'idle'; R.fb = ['m', 'Stopped: a run cut short is not stored']; rcPlanNow(); show('rcx'); } return true;
    case 'rc-cont': if (R && sesOwn(R)) sesDrillDone(''); return true;
    case 'rc-pick': {
      const W = R && R.which;
      if (!W || W.pick != null) return true;
      W.pick = +v;
      const x = E.rcWhichPick(data, R.u, W.pick === W.ans, Date.now());
      W.wr = x.wr; W.done = x.done;
      saveData();
      if (x.done) { R.st = sesOwn(R) ? 'done' : 'idle'; if (sesOwn(R)) R.sesRun.res = { pass: true, ex: R.u, step: 'which' }; }
      show('rcx');
      return true;
    }
    case 'rc-replay': if (R && R.which) rcPlayBar(R.which.pair[R.which.ans], null); return true;
    case 'rc-both': if (R && R.which) { const W = R.which; rcPlayBar(W.pair[0], 0, () => { if (S.rc === R && R.which === W) rcPlayBar(W.pair[1], 1, null, true); }); } return true;
    case 'rc-wnext': if (R) rcWhichNew(); return true;
    case 'rc-sound': // inside the tap: resume() is allowed to start the sound; the run starts from its count-in
      if (!R) return true;
      if (actx && actx.state === 'closed') actx = null;
      try { audio(); } catch (_) { toast('No sound output available'); return true; }
      R.st = 'wake'; rcBegin(); return true;
    case 'rc-sub': if (R) { R.subOn = !R.subOn; cfg.rhythm.sub = R.subOn ? 'on' : 'off'; saveCfg(); const b = $('rcsub'); if (b) { b.classList.toggle('pri', R.subOn); b.setAttribute('aria-pressed', R.subOn); } } return true;
    case 'rc-cal': calStart(); return true;
    case 'rc-close': case 'rc-back':
      rcHush(); rcPadOff();
      if (R && R.st !== 'done') R.st = 'stopped';
      if (!R || R.back === 'practice') { S.ptab = 'rhythm'; cfg.rhythm.src = 'course'; }
      go(R && R.back ? R.back : 'practice'); return true;
  }
  return false;
}

/* Shifts: a move every two beats; the landing is judged on the keys that go down together (chord window). */
let shRaf = 0, shTm = 0;
const shBeat = () => 60000 / S.sh.bpm;
function shStop() { cancelAnimationFrame(shRaf); clearTimeout(shTm); if (S.sh) clearTimeout(S.sh.winTm); }
// force: a session starts the step its skill needs even when the ladder has not opened it (the skill map decides there)
function shStart(step, force) {
  shStop();
  const lad = E.shiftLadder(data.shift);
  step = Math.max(0, Math.min(step || 0, force ? E.SHIFT_STEPS.length - 1 : lad.open - 1));
  S.shiftSel = step;
  S.sh = { step, bpm: E.shiftStep(lad, step).bpm, q: E.shiftRound(step), i: 0, res: [], st: 'count', count: 3, paused: false, started: false, finished: false, cur: null, prev: null, frac: 0, ms: 0, pressed: [], why: '', win: null, winTm: 0, idle: 0, keyT: performance.now(), away: false };
  if (S.screen === 'shift') show('shift'); else go('shift');
}
function shCount() {
  const D = S.sh;
  D.started = true; D.st = 'count';
  shPaint(true);
  const tick = () => { if (D.paused || S.sh !== D || S.screen !== 'shift') return; if (D.count <= 1) return shNext(); D.count--; shPaint(true); shTm = setTimeout(tick, shBeat()); };
  shTm = setTimeout(tick, shBeat());
}
function shNext() {
  const D = S.sh;
  shStop();
  if (D.i >= D.q.length) return shDone(true);
  D.prev = D.cur; D.cur = D.q[D.i++]; D.st = 'wait'; D.t0 = performance.now(); D.frac = 0; D.ms = 0; D.pressed = []; D.win = null; D.why = '';
  shPaint(true);
  shLoop();
}
function shLoop() {
  const D = S.sh, mv = E.moveMs(D.bpm);
  const f = () => {
    if (D.paused || S.sh !== D || S.screen !== 'shift') return;
    const t = performance.now() - D.t0;
    D.frac = Math.min(1, t / mv);
    const p = $('prg');
    if (p) { p.setAttribute('stroke-dashoffset', V.FEEL_C * (1 - D.frac)); if (D.st === 'wait') p.setAttribute('class', 'pr' + (D.frac > 0.75 ? ' warn' : '')); }
    if (okDue(D)) return shNext();
    if (t >= mv) { if (D.st === 'wait' && !D.win) return shJudge(null); if (D.st === 'ok') return shNext(); }
    shRaf = requestAnimationFrame(f);
  };
  shRaf = requestAnimationFrame(f);
}
function shKey(m, on, t) {
  const D = S.sh;
  if (on && D) { D.idle = 0; D.keyT = performance.now(); } // see IDLE_N
  if (!on || !D || D.paused || D.finished || D.st !== 'wait' || t < D.t0) return;
  if (!D.win) { D.win = { t, keys: [m] }; D.winTm = setTimeout(() => { if (S.sh === D && D.st === 'wait' && D.win) shJudge(D.win); }, Math.max(E.SHIFT.WINDOW, cfg.window || 0)); }
  else D.win.keys.push(m);
  if (D.win.keys.length >= D.cur.keys.length && E.judgeLanding(D.cur, D.win.keys).ok) { clearTimeout(D.winTm); shJudge(D.win); }
}
function shJudge(win) {
  const D = S.sh, x = D.cur, mv = E.moveMs(D.bpm);
  const j = win ? E.judgeLanding(x, win.keys) : { ok: false, why: 'late', text: '' };
  D.win = null;
  D.ms = win ? win.t - D.t0 : mv;
  D.pressed = win ? win.keys : [];
  D.why = j.text;
  D.st = j.ok ? 'ok' : win ? 'bad' : 'late'; D.okT = performance.now();
  D.res.push({ ok: j.ok, ms: D.ms, why: j.why, move: D.prev ? E.moveText(D.prev, x) : 'Start · ' + x.title, late: !win });
  touch('task');
  if (!win) D.idle++;
  if (!win && idleStop(D)) { D.away = true; shPaint(); return shPause(); }
  shPaint();
  if (!j.ok) { shStop(); shTm = setTimeout(() => { if (S.sh === D && !D.paused) shNext(); }, OK_NEXT); }
}
function shPaint(pulse) {
  const D = S.sh, el = $('feel');
  if (!el || S.screen !== 'shift' || !D) return;
  el.innerHTML = DV.shiftCard(D);
  if (pulse) { const r = $('ring'); if (r) { r.classList.remove('beat'); void r.offsetWidth; r.classList.add('beat'); } }
  const done = D.res.length, clean = D.res.filter((r) => r.ok).length, med = E.median(D.res.filter((r) => r.ok).map((r) => r.ms));
  $('pbar').style.width = Math.round((done / D.q.length) * 100) + '%';
  $('pcount').textContent = Math.min(done + 1, D.q.length) + '/' + D.q.length;
  $('sAcc').textContent = done ? clean + '/' + done + ' clean' : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) : '';
  $('sAcc2').textContent = done ? clean + '/' + done : '—';
  if (done) $('alog').innerHTML = DV.shiftLog(D.res);
  const pb = $('pauseBtn');
  if (pb) pb.disabled = !!D.paused;
}
function shPause() {
  const D = S.sh;
  if (!D || D.finished || D.paused || !D.started) return;
  shStop();
  if (D.win) shJudge(D.win);
  shStop();
  D.paused = true;
  flushSession();
  shPaint();
}
function shResume() {
  const D = S.sh;
  if (!D || !D.paused) return;
  D.paused = false; D.away = false; D.idle = 0; D.keyT = performance.now();
  if (D.st === 'count') { D.count = 3; return shCount(); }
  if (D.st === 'wait' || D.st === 'ok') { D.t0 = performance.now() - (D.frac || 0) * E.moveMs(D.bpm); shPaint(); shLoop(); return; }
  shPaint();
  shTm = setTimeout(() => { if (S.sh === D && !D.paused) shNext(); }, shBeat());
}
function shClose() {
  const D = S.sh;
  shStop();
  if (D) D.finished = true;
  if (sessDirty) saveData();
  S.ptab = 'notes';
  go('practice');
}
// complete = false: ended from the pause sheet; shown, but not stored as a series for the skill map, opens nothing
function shDone(complete) {
  const D = S.sh;
  shStop();
  D.finished = true;
  const r = E.shiftFinish(data, D.step, D.bpm, D.res, complete);
  if (complete) E.logAttempt(data, E.shiftEntry({ step: D.step, bpm: D.bpm, res: D.res, now: Date.now() }));
  saveData();
  if (r.unlock != null) S.shiftSel = r.unlock;
  S.shSum = { ...r, step: D.step, n: D.res.length, open: E.shiftLadder(data.shift).open };
  if (sesOwn(D)) return sesDrillDone('Shifts: ' + D.res.filter((x) => x.ok).length + ' of ' + D.res.length + ' moves clean');
  go('shiftdone');
}

/* Read notes on the piano: one note or a phrase on the staff, played left to right, exact octave; a wrong key waits. */
const RP2_GO = 1200;
function rp2Items(step) {
  if (step === 3) {
    const ode = LESSON_SONGS.find((s) => s.id === 'ode');
    // the melody = the top key of each right-hand onset (Shchedryk's thirds read as their upper line); names spelled as
    // in the piece (F♯ in Shchedryk, not G♭)
    const top = (s) => s.notes.filter((n) => n.h === 'R' && !s.notes.some((x) => x.h === 'R' && Math.abs(x.t - n.t) < 1e-6 && x.m > n.m)).sort((a, b) => a.t - b.t);
    const of = (s) => { const bl = E.bars(s)[0].len; return E.melodyChunks(s.id, top(s), bl, !!s.flats).map((c) => ({ ...c, notes: c.notes.map((n) => ({ ...n, name: E.songLabel(s, n.m) })), clef: 'treble', title: s.title.split(' (')[0] + ' · ' + c.title })); };
    return [...(ode ? of(ode) : []), ...of(SHCHEDRYK)];
  }
  return null;
}
function rp2Phrase(step, avoid, served, seen) {
  const ms = E.makePhrase(step, { clef: cfg.read.clef, avoid, served, seen });
  const notes = ms.map((m) => ({ m, name: E.noteName(m) }));
  const clef = step === 0 ? (cfg.read.clef === 'Treble' ? 'treble' : cfg.read.clef === 'Bass' ? 'bass' : E.clefOf(ms[0])) : cfg.read.clef === 'Bass' ? 'bass' : 'treble';
  return { id: E.phraseId(ms), notes, clef, barAt: [], title: notes.map((n) => n.name).join(' ') };
}
// n phrases of a step, made in advance (a session's cold check)
function rp2List(step, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(rp2Phrase(step, out.length ? out[out.length - 1].id : null, i, out.map((x) => x.id)));
  return out;
}
function rp2Start(step, list, force) {
  const lad = E.readpLadder(data.readp);
  step = Math.max(0, Math.min(step || 0, force ? 2 : lad.open - 1));
  S.readpSel = step;
  let mel = null;
  if (step === 3) { mel = rp2Items(3).sort(() => Math.random() - 0.5); }
  const total = list ? list.length : step === 3 ? Math.min(cfg.read.plen, mel.length) : cfg.read.plen;
  S.rp2 = { step, list: list || null, mel, total, res: [], queue: [], served: 0, ph: null, k: 0, errAt: new Set(), errs: 0, wrong: [], mix: [], per: [], t0: 0, tNote: 0, st: 'wait', shown: false, again: false, avoid: null, tm: 0, finished: false, fb: '', fbc: '' };
  if (S.screen === 'readp') show('readp'); else go('readp');
}
const rp2Counted = (R) => R.res.filter((r) => !r.again).length;
function rp2Next() {
  const R = S.rp2;
  if (!R || R.finished) return;
  clearTimeout(R.tm);
  if (S.ses.on && S.ses.over && sesOwn(R)) return sesBlockDone(); // the block's time is up: stop between two phrases
  const n = rp2Counted(R);
  if (n >= R.total) return rp2Finish();
  let ph, again = false;
  const q = R.queue.findIndex((x) => x.at <= R.served && x.ph.id !== R.avoid);
  if (q >= 0) { ph = R.queue.splice(q, 1)[0].ph; again = true; }
  else if (R.list) ph = R.list[n];
  else if (R.mel) ph = R.mel[n % R.mel.length];
  else ph = rp2Phrase(R.step, R.avoid, R.served, R.res.map((x) => x.id));
  R.served++; R.avoid = ph.id; R.ph = ph; R.again = again;
  R.k = 0; R.errAt = new Set(); R.errs = 0; R.wrong = []; R.mix = []; R.per = []; R.st = 'wait'; R.shown = false; R.wrongNow = null; R.fb = ''; R.fbc = '';
  R.t0 = R.tNote = performance.now();
  rp2Kb();
  rp2Paint();
}
// the keyboard covers the phrase: from the C at or below its lowest note, at least two octaves
function rp2Kb() {
  const ms = S.rp2.ph.notes.map((n) => n.m), lo = Math.max(21, Math.floor(Math.min(...ms) / 12) * 12 - 12), hi = Math.min(108, Math.max(lo + 35, Math.floor(Math.max(...ms) / 12) * 12 + 11)); // three octaves, as in the mockup: the keys stay small enough to keep the buttons on screen
  if (!kb || kb.lo !== lo || kb.hi !== hi) mountKb([lo, hi], true);
  // On a short and wide screen (Fold open) the keys are kept low and the keyboard narrower, centred as in the mockup,
  // so that "Don't know" stays on screen; until 0.22.4 it sat below the fold there.
  if (kb && kb.svg) { const vb = kb.svg.viewBox.baseVal, h = Math.max(110, Math.min(200, window.innerHeight * 0.22)); kb.svg.style.maxWidth = Math.round((h * vb.width) / vb.height) + 'px'; kb.svg.style.margin = '0 auto'; }
}
function rp2Key(m, on, t) {
  const R = S.rp2;
  if (!on || !R || R.finished || !R.ph || R.st === 'done' || S.screen !== 'readp') return;
  const want = R.ph.notes[R.k].m;
  if (m === want) {
    R.per.push(t - R.tNote); R.tNote = t; R.k++; R.wrongNow = null;
    if (R.k >= R.ph.notes.length) return rp2Done(t);
    R.st = 'wait'; R.fb = ''; R.fbc = '';
  } else {
    R.errs++; R.errAt.add(R.k); R.wrong.push(m); R.mix.push([want, m]); R.wrongNow = m; R.st = 'bad';
    R.fb = `You played ${E.noteName(m, /♭/.test(R.ph.notes[R.k].name) ? 'flat' : 'sharp')}. Look again: line or space? It waits for the right key`; R.fbc = 'bad';
  }
  rp2Paint();
}
function rp2Show() {
  const R = S.rp2;
  if (!R || R.finished || R.st === 'done' || R.shown) return;
  R.shown = true;
  R.fb = R.again ? 'Names shown. Play it now' : 'Names shown. Play it now; it comes back later in the round'; R.fbc = 'warn';
  rp2Paint();
}
function rp2Done(t) {
  const R = S.rp2, ph = R.ph, ms = t - R.t0, first = !R.errs && !R.shown;
  const dep = R.again ? ['again'] : [];
  const res = { ms, errs: R.errs, shown: R.shown, again: R.again, wrong: R.wrong, per: R.per, dep, t1: R.per[0] };
  E.logAttempt(data, E.phraseAttempt({ id: ph.id, notes: ph.notes.map((n) => n.m), res, step: R.step, now: Date.now() }));
  // each note of the phrase also goes to the staff note stats (a right key is a right name too)
  ph.notes.forEach((n, i) => {
    const key = 'staff:' + n.m;
    if (!E.isReadKey(key)) return;
    const bad = R.errAt.has(i);
    E.recordAnswer(data.items, key, { ms: R.per[i] || 0, errs: bad ? 1 : 0, hints: R.shown ? 1 : 0, skipped: false, wrong: bad ? R.mix.filter((x, k) => x[0] === n.m).map((x) => x[1]) : [], dep });
  });
  R.res.push({ ph, id: ph.id, title: ph.title, first, again: R.again, ms, per: R.per, mix: R.mix, notes: ph.notes, skipped: false });
  if (!first && !R.again && !R.list) R.queue.push({ at: R.served + 2, ph });
  touch('task');
  R.st = 'done';
  R.fb = (first ? 'Right first try' : 'Done · not counted as first try') + ' · ' + V.fmt(ms / ph.notes.length) + ' per note'; R.fbc = first ? 'ok' : 'warn';
  rp2Paint();
  const mine = R;
  R.tm = setTimeout(() => { if (S.rp2 === mine && S.screen === 'readp' && mine.st === 'done') rp2Next(); }, RP2_GO);
}
function rp2Paint() {
  const R = S.rp2;
  if (S.screen !== 'readp' || !R || !R.ph) return;
  const ph = R.ph, one = ph.notes.length === 1;
  $('rk').textContent = (R.again ? 'Again · ' : '') + (ph.title && ph.title.includes('·') ? ph.title : one ? 'Play this note · exact octave' : 'Phrase · ' + ph.notes.length + ' notes · ' + ph.clef + ' clef');
  $('rstaff').innerHTML = DV.phraseStaff(ph.notes, R.k, R.wrongNow, ph.barAt, R.shown, ph.clef);
  $('rs').textContent = one ? '' : ph.barAt.length ? 'Play the melody left to right. Rhythm does not count here' : 'Play the notes left to right, exact octave';
  const f = $('rf'); f.className = 'fb ' + R.fbc; f.textContent = R.fb || ' ';
  const marks = {}, labels = {};
  if (R.wrongNow != null) marks[R.wrongNow] = 'bad';
  ph.notes.slice(0, R.k).forEach((n) => { marks[n.m] = marks[n.m] || 'ok'; });
  if (R.shown) ph.notes.slice(R.k).forEach((n) => { labels[n.m] = n.name.replace(/\d/, ''); });
  if (kb) kb.paint(marks, labels);
  $('rshow').disabled = R.st === 'done' || R.shown;
  $('rnext').hidden = R.st !== 'done';
  const n = rp2Counted(R), own = R.res.filter((r) => !r.again), firsts = own.filter((r) => r.first).length;
  $('pbar').style.width = (n / R.total) * 100 + '%';
  $('pcount').textContent = Math.min(n + (R.again || R.st === 'done' ? 0 : 1), R.total) + '/' + R.total;
  const med = E.median(R.res.flatMap((r) => r.per));
  $('sAcc2').textContent = own.length ? firsts + '/' + own.length : '—';
  $('sAccL').textContent = R.step === 0 ? 'notes right first try' : 'phrases right first try';
  $('sMed2').textContent = med ? V.fmt(med) : '—';
  $('alog').innerHTML = DV.readpLog(R.res);
}
function rp2Close() {
  const R = S.rp2;
  if (R) { clearTimeout(R.tm); R.finished = true; }
  if (sessDirty || (R && R.res.length)) saveData();
  S.ptab = 'read';
  go('practice');
}
function rp2Finish() {
  const R = S.rp2;
  clearTimeout(R.tm);
  R.finished = true;
  const r = R.list ? { n: R.res.filter((x) => !x.again).length, first: R.res.filter((x) => !x.again && x.first).length, unlock: null } : E.readpFinish(data, R.step, R.res, true);
  const own = R.res.filter((x) => !x.again), per = R.res.flatMap((x) => x.per);
  data.rounds.push({ t: Date.now(), kind: 'readp', n: own.length, ok: own.filter((x) => x.first).length, med: E.median(per), ni: own.length, oki: own.filter((x) => x.first).length, step: R.step });
  data.rounds = data.rounds.slice(-300);
  saveData();
  if (r.unlock != null) S.readpSel = r.unlock;
  const slow = R.res.flatMap((x) => x.notes.map((n, i) => ({ name: n.name, ms: x.per[i] || 0 }))).filter((x) => x.ms > 3000).sort((a, b) => b.ms - a.ms);
  if (sesOwn(R)) return sesDrillDone('Read on the piano: ' + own.filter((x) => x.first).length + ' of ' + own.length + ' first try');
  S.rpdSum = { step: R.step, n: own.length, first: own.filter((x) => x.first).length, share: own.length ? own.filter((x) => x.first).length / own.length : 0, unlock: r.unlock, open: E.readpLadder(data.readp).open, notes: per.length, med: E.median(per), mix: E.mixUps(R.res), slow, again: R.res.some((x) => !x.first) };
  go('readpdone');
}

/* Staff course (0.31.0, Viktor 2026-12-12 "Обучение чтению нотного стана с нуля"): explanations, then notes one by one
   on the piano with six help stages (sread.js), reading drills; a wrong key shows both notes on the staff and keys. */
const SR_GO = { ok: 800, bad: 1500 };
const srDay = () => E.dayOf(Date.now(), tzNow());
const srOpts = () => ({ skillState: (id) => E.skillState(data, id), ready: (id) => { const s = E.skillOf(id); return !s || E.skillReady(data, s); } });
function courseInfo() {
  syncSk();
  E.srSeed(data, { practiced: (id) => E.isPracticed(data, id) });
  const units = E.srCourse(data, srOpts());
  const pp = srPoolNow();
  return { units, sel: S.srSel && units.some((u) => u.id === S.srSel) ? S.srSel : E.srCurrent(data, srOpts()), seen: E.srState(data).intro, piece: pp ? pp.notes.length : 0 };
}
// The keys a unit plays on: three octaves around its staff (four for both clefs).
const SR_KB = { treble: [48, 83], bass: [36, 71], both: [36, 83] };
const srKbRange = (u) => (u.kind === 'clefs' || u.kind === 'grand' || u.kind === 'octs' || u.kind === 'two' || u.kind === 'piece' || u.clefs ? SR_KB.both : SR_KB[u.clef || 'treble']);
// Notes from your piece (0.45.0): the notes the attempt engine flags in a piece (wrong keys, hints, long pauses), read
// from the logged tries of all hands. Cached by the log length so Today redraws stay cheap.
let srPoolC = { k: '', v: null };
function srPoolOf(s) {
  try {
    const log = prog.log || [], k = s.id + '|' + log.length + '|' + (log.length ? log[log.length - 1].t : 0);
    if (srPoolC.k === k) return srPoolC.v;
    const bs = E.bars(s), c = mst(s), T = { notes: [], hesBeats: [], hintSpots: [] };
    for (const h of ['R', 'L', 'B']) { const x = E.trouble(c.list, s, { hands: h, status: c.status, barList: bs }); T.notes.push(...x.notes); T.hesBeats.push(...x.hesBeats); T.hintSpots.push(...x.hintSpots); }
    srPoolC = { k, v: E.srPiecePool(s, T, bs) };
    return srPoolC.v;
  } catch (_) { return null; }
}
// The piece he played last (a real song with tries in the log).
function srPoolNow() {
  const mp = mainPiece();
  if (mp) return srPoolOf(mp);
  const log = prog.log || [], real = realSongs().filter((s) => !s.songOnly);
  for (let i = log.length - 1; i >= 0; i--) { const s = real.find((x) => x.id === log[i].song); if (s) return srPoolOf(s); }
  return null;
}
function srMountKb(range) {
  if (!kb || kb.lo !== range[0] || kb.hi !== range[1]) mountKb(range, true);
  if (kb && kb.svg) { const vb = kb.svg.viewBox.baseVal, h = Math.max(110, Math.min(190, window.innerHeight * 0.22)); kb.svg.style.maxWidth = Math.round((h * vb.width) / vb.height) + 'px'; kb.svg.style.margin = '0 auto'; }
}
// Start a unit: the explanations it still needs come first (not in a check).
function srStart(unitId, o = {}) {
  if (unitId === 'pc' && !o.pool) { const p = srPoolNow(); if (!p || !p.notes.length) { toast('No trouble notes in your piece yet'); return; } o = { ...o, pool: p.notes.slice(0, 12) }; }
  syncSk();
  E.srSeed(data, { practiced: (id) => E.isPracticed(data, id) });
  const u = E.srUnit(unitId) || E.srUnit(E.srCurrent(data, srOpts()));
  const due = o.check ? [] : E.srIntrosDue(E.srState(data), u.id);
  if (due.length && !o.noIntro) { srIntroStart(due, { unit: u.id, o }); return; }
  srBegin(u.id, o);
}
function srBegin(unitId, o = {}) {
  const u = E.srUnit(unitId), drill = E.SR_DRILLS.includes(u.kind);
  const R = { tasks: [], day: srDay(), check: !!o.check, pool: o.pool || null, help: !o.check && drill && E.srDrillHelp(data, E.srDK(u)), helpLeft: 0, streak: 0 };
  S.srSel = u.id;
  S.sr = { unit: u.id, R, total: drill ? E.SREAD.DRILL_N : o.check ? Math.max(2, o.n || 3) : E.SREAD.ROUND, res: [], t: null, k: 0, errs: 0, wrong: [], wrongNow: null, shown: false, st: 'wait', tm: 0, fb: '', fbc: '', t0: 0, finished: false, sesRun: o.sesRun || sesNow || null, mix: [], ups: [], downs: [] };
  if (S.screen === 'sread') show('sread'); else go('sread');
}
// Answers that count: without help. A drill round goes on until DRILL_N of them (at most DRILL_MAX tasks).
const srOwn = (X) => X.res.filter((r) => !(r.dep && r.dep.length));
function srDone() { const X = S.sr, u = E.srUnit(X.unit); return E.SR_DRILLS.includes(u.kind) && !X.R.check ? srOwn(X).length >= X.total || X.res.length >= E.SREAD.DRILL_MAX : X.res.length >= X.total; }
function srNextTask() {
  const X = S.sr;
  if (!X || X.finished) return;
  clearTimeout(X.tm);
  if (S.ses.on && S.ses.over && sesOwn(X)) return sesBlockDone(); // the block's time is up: stop between two tasks
  if (srDone()) return srFinish();
  const t = E.srNext(data, X.unit, X.R);
  X.R.tasks.push(t);
  Object.assign(X, { t, k: 0, errs: 0, wrong: [], wrongNow: null, shown: false, st: 'wait', fb: '', fbc: '', t0: performance.now(), got: new Map() });
  srMountKb(srKbRange(E.srUnit(X.unit)));
  srPaint();
  if (t.intro) tones([t.m]); // a new note: hear it once
}
const srName = (m, t) => (t && t.kind === 'keysig' ? t.name : t && t.kind === 'acc' ? t.names[t.ms.indexOf(m)] || E.noteName(m) : E.noteName(m));
const srLabel = (nm) => nm.replace('♮', '');
// The staff of the task as drawn now: done notes green, the wanted one in the accent once its name is shown, a wrong
// key as a red note at the height it was played, both named.
function srStaffHtml(X) {
  const t = X.t, help = t.hl <= 2 || X.shown, bad = X.wrongNow, badCol = (m) => ({ m, name: E.noteName(m, /♭/.test(srName(t.m || 0, t)) ? 'flat' : 'sharp'), cls: 'bad', shift: 20, label: E.noteName(m), labelY: undefined });
  const lab = (i, m) => (help || bad != null || X.st === 'done' || i < X.k ? srLabel(srName(m, t)) : '');
  if (t.kind === 'note' || t.kind === 'grand') {
    const col = [{ m: t.m, staff: t.clef, cls: X.st === 'done' ? 'ok' : bad != null || help ? 'tgt' : '', label: lab(0, t.m) }];
    if (bad != null) col.push({ ...badCol(bad), staff: t.clef, label: srLabel(E.noteName(bad)) });
    return DSR.srStaff({ clef: t.kind === 'grand' ? 'grand' : t.clef, cols: [col] });
  }
  if (t.kind === 'line' || t.kind === 'acc') {
    const ms = t.kind === 'line' ? t.notes.map((x) => x.m) : t.ms;
    const cols = ms.map((m, i) => { const c = [{ m, name: t.kind === 'acc' ? t.names[i] : undefined, cls: i < X.k || X.st === 'done' ? 'ok' : i === X.k && (bad != null || help) ? 'tgt' : '', label: lab(i, m) }]; if (i === X.k && bad != null && X.st !== 'done') c.push(badCol(bad)); return c; });
    return DSR.srStaff({ clef: t.clef, cols, caret: X.st === 'done' ? null : X.k });
  }
  if (t.kind === 'octs') {
    const cols = t.ms.map((m, i) => { const c = [{ m, staff: E.clefOf(m), cls: i < X.k || X.st === 'done' ? 'ok' : i === X.k && (bad != null || help) ? 'tgt' : '', label: lab(i, m) }]; if (i === X.k && bad != null && X.st !== 'done') c.push({ ...badCol(bad), staff: E.clefOf(bad) }); return c; });
    return DSR.srStaff({ clef: 'grand', cols, caret: X.st === 'done' ? null : X.k, aria: 'The same note in several octaves' });
  }
  if (t.kind === 'two') {
    const col = t.parts.map((p) => ({ m: p.m, staff: p.clef, cls: X.st === 'done' || X.got.has(p.m) ? 'ok' : help || bad != null ? 'tgt' : '', label: help || bad != null || X.st === 'done' ? E.noteName(p.m) : '' }));
    if (bad != null && X.st !== 'done') col.push({ ...badCol(bad), staff: E.clefOf(bad) });
    return DSR.srStaff({ clef: 'grand', cols: [col], aria: 'A note in each clef' });
  }
  if (t.kind === 'chord') {
    const col = t.ms.map((m) => ({ m, cls: X.st === 'done' || X.got.has(m) ? 'ok' : help || bad != null ? 'tgt' : '', label: '' }));
    if (bad != null && X.st !== 'done') col.push(badCol(bad));
    return DSR.srStaff({ clef: t.clef, cols: [col], aria: 'Notes at once' }) + (help || bad != null || X.st === 'done' ? `<div class="srnames">${t.ms.map((m) => E.noteName(m)).join(' · ')}</div>` : '');
  }
  if (t.kind === 'keysig') {
    const col = [{ m: t.shown, name: E.noteName(t.shown), cls: X.st === 'done' ? 'ok' : bad != null || help ? 'tgt' : '', label: help || bad != null || X.st === 'done' ? t.name : '' }];
    if (bad != null) col.push(badCol(bad));
    return DSR.srStaff({ clef: t.clef, key: t.key, cols: [col] });
  }
  // dir and move: the first note (known), the second to read
  const a = { m: t.a.m, cls: t.kind === 'move' ? 'tgt' : '', label: t.kind === 'move' || X.st === 'done' ? E.noteName(t.a.m) : '' };
  const b = [{ m: t.b.m, cls: X.st === 'done' ? (X.errs ? 'bad' : 'ok') : bad != null ? 'tgt' : '', label: X.st === 'done' || bad != null ? E.noteName(t.b.m) : '' }];
  if (bad != null && X.st !== 'done') b.push(badCol(bad));
  return DSR.srStaff({ clef: t.clef, cols: [[a], b] });
}
const ORD = { 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', 6: '6th', 7: '7th', 8: 'octave' };
const MOVE_WORD = (t) => (t.what === 'interval' ? E.ivlRule(t.n, null, t.up, 'second') : t.what === 'repeat' ? 'The same key again' : (t.what === 'step' ? 'A step ' : 'A skip ') + (t.up ? 'up' : 'down') + (t.what === 'step' ? ': the next white key' : ': over one white key'));
function srPaint() {
  const X = S.sr;
  if (S.screen !== 'sread' || !X || !X.t) return;
  const t = X.t, help = t.hl <= 2 || X.shown, nm = t.m != null ? srName(t.m, t) : '';
  const say = t.piece && t.kind === 'grand' ? 'From your piece · play this note' : t.piece ? 'From your piece · a new line, left to right' : t.check || t.cold ? 'Check · play this note, no help' : t.kind === 'note' ? (t.intro ? 'New note: ' + nm : t.hl === 1 ? 'Play ' + nm + ' · the lit key' : t.hl === 2 ? 'Play ' + nm : 'Play this note')
    : t.kind === 'grand' ? 'Play this note · grand staff' : t.kind === 'line' ? 'Play the line, left to right' : t.kind === 'chord' ? 'Play the notes together' : t.kind === 'octs' ? 'The same note name in every octave: play them left to right' : t.kind === 'two' ? 'Play both at once: treble with the right hand, bass with the left'
      : t.kind === 'dir' ? 'The second note: higher, lower or the same?' : t.kind === 'move' ? 'From the lit ' + E.noteName(t.a.m) + ': play the second note'
        : t.kind === 'acc' ? 'Play it · mind the ♯ ♭ ♮' : 'Play it in the key · mind the ' + (t.key === 'G' ? '♯' : t.key === 'Gm' ? '♭♭' : '♭') + ' after the clef';
  $('sk').textContent = say;
  const rec = t.nk && E.srNote(E.srState(data), t.nk);
  $('slv').innerHTML = (t.kind === 'note' || t.kind === 'grand') && rec ? DSR.levelDots(rec.lv || 1) + `<span class="meta">${esc2(E.SR_LEVELS[rec.lv || 1])}</span>` : '';
  $('sst').innerHTML = srStaffHtml(X);
  const sub = t.kind === 'note' && t.hl <= 2 ? 'It sits on ' + E.whereText(t.m, t.clef) : t.kind === 'move' && (help || X.st === 'done') ? MOVE_WORD(t)
    : t.kind === 'dir' && help ? 'Is it further up the staff, further down, or on the same line or space?' : t.kind === 'keysig' && help ? E.SR_KEYS[t.key].help
      : t.kind === 'line' ? 'No clock: read, then play. A wrong key waits for the right one' : t.kind === 'octs' && help ? 'All ' + E.noteName(t.ms[0]).replace(/\d/, '') + ': the same place in the staff, one octave apart' : '';
  $('ss').textContent = sub;
  const f = $('sf'); f.className = 'fb ' + X.fbc; f.textContent = X.fb || ' ';
  $('sdir').hidden = t.kind !== 'dir' || X.st === 'done';
  // keys: the wanted key lit while its help is on or after a wrong key; the wrong key red; played ones green
  const want = E.srKeys(t), marks = {}, labels = {};
  if (t.kind === 'move') { marks[t.a.m] = 'tgt'; labels[t.a.m] = E.noteName(t.a.m).replace(/\d/, ''); }
  if (t.hl === 1 || X.shown || X.wrongNow != null) for (const [i, m] of want.entries()) if (t.kind === 'chord' || t.kind === 'two' || i === X.k) { marks[m] = 'tgt'; labels[m] = srLabel(srName(m, t)).replace(/\d/, ''); }
  if (X.wrongNow != null) { marks[X.wrongNow] = 'bad'; labels[X.wrongNow] = E.noteName(X.wrongNow).replace(/\d/, ''); }
  want.slice(0, X.st === 'done' ? want.length : X.k).forEach((m) => { marks[m] = 'ok'; });
  if (t.kind === 'chord' || t.kind === 'two') X.got.forEach((_, m) => { if (want.includes(m)) marks[m] = 'ok'; });
  if (kb) kb.paint(marks, labels);
  $('sshow').disabled = X.st === 'done' || X.shown || t.hl <= 1 || t.kind === 'dir';
  $('snext').hidden = X.st !== 'done';
  const own = srOwn(X), n = X.res.length;
  $('pbar').style.width = Math.min(100, (E.SR_DRILLS.includes(E.srUnit(X.unit).kind) && !X.R.check ? own.length : n) / X.total * 100) + '%';
  $('pcount').textContent = Math.min(n + (X.st === 'done' ? 0 : 1), Math.max(X.total, n + 1)) + '/' + X.total;
  $('sAcc').textContent = own.length ? own.filter((r) => r.ok).length + '/' + own.length : '—';
  const u = E.srUnit(X.unit);
  $('snotes').innerHTML = DSR.notesList(u.kind === 'notes' ? u.notes.map((m) => { const nk = E.nkOf(u.clef, m); return { name: E.noteName(m), lv: E.srLevel(E.srState(data), nk) }; }) : []);
}
const esc2 = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function srKey(m, on, t) {
  const X = S.sr;
  if (!on || !X || X.finished || !X.t || X.st === 'done' || S.screen !== 'sread') return;
  const task = X.t, want = E.srKeys(task);
  if (task.kind === 'dir') return; // answered with the buttons
  if (task.kind === 'chord' || task.kind === 'two') {
    X.got.set(m, t);
    if (!want.includes(m)) return srWrong(m, want[0]);
    for (const [k, at] of X.got) if (t - at > 1500) X.got.delete(k); // keys struck within 1.5 s count as together
    if (want.every((k) => X.got.has(k))) return srRight(t);
    return srPaint();
  }
  if (m === want[X.k]) {
    X.k++; X.wrongNow = null;
    if (X.k >= want.length) return srRight(t);
    X.fb = ''; X.fbc = '';
    return srPaint();
  }
  srWrong(m, want[X.k]);
}
function srWrong(m, w) {
  const X = S.sr;
  X.errs++; X.wrong.push(m); X.wrongNow = m; X.mix.push([w, m]);
  X.fb = E.srWrongText(w, m) + '. Play ' + srLabel(srName(w, X.t)); X.fbc = 'bad';
  srPaint();
}
function srShow() {
  const X = S.sr;
  if (!X || X.st === 'done' || X.shown) return;
  X.shown = true; X.fb = 'Here it is. Play it'; X.fbc = 'warn';
  srPaint();
}
function srDir(v) {
  const X = S.sr;
  if (!X || !X.t || X.t.kind !== 'dir' || X.st === 'done') return;
  const ok = v === X.t.ans;
  if (!ok) X.errs++;
  tones([X.t.a.m, X.t.b.m], 450);
  X.fb = (ok ? 'Right: ' : 'Not quite: ') + (X.t.ans === 'same' ? 'the same note' : 'the second note is ' + (X.t.ans === 'up' ? 'higher' : 'lower') + ', ' + Math.abs(E.srSteps(X.t.a.m, X.t.b.m)) + (Math.abs(E.srSteps(X.t.a.m, X.t.b.m)) === 1 ? ' step' : ' steps'));
  X.fbc = ok ? 'ok' : 'bad';
  srRight(performance.now(), true);
}
// The task is done (the last key right, or the direction answered): log it, move the note's stage, go on.
function srRight(tEnd, dirAnswered = false) {
  const X = S.sr, t = X.t, ms = tEnd - X.t0, ok = !X.errs && !X.shown;
  const shownT = X.shown && t.hl > 2 ? { ...t, hl: 2 } : t;
  const att = E.srAttempt({ t: shownT, now: Date.now(), ms, errs: X.errs, wrong: X.wrong });
  E.logAttempt(data, att);
  const dep = att.dep || [];
  // single staff notes also feed the Read notes stats (weak spots, Progress)
  const notes = t.kind === 'note' || t.kind === 'grand' ? [t.m] : t.kind === 'line' ? t.notes.map((x) => x.m) : [];
  for (const m of notes) if (!(t.clef === 'bass' && m > 60) && E.isReadKey('staff:' + m)) E.recordAnswer(data.items, 'staff:' + m, { ms: notes.length > 1 ? ms / notes.length : ms, errs: X.mix.some(([w]) => w === m) ? 1 : 0, hints: shownT.hl <= 2 ? 1 : 0, skipped: false, wrong: [], dep: dep.length ? dep : null });
  const ch = E.srAnswer(data, shownT, { ok, day: srDay(), now: Date.now(), R: X.R }); // ok = no wrong key; the stage rule knows which help it had
  X.res.push({ key: att.key, ok: ok && shownT.hl >= 3, dep, ms, kind: t.kind });
  if (ch && ch.up) X.ups.push({ nk: ch.nk, lv: ch.lv }); if (ch && ch.down) X.downs.push({ nk: ch.nk, lv: ch.lv });
  touch('task');
  X.st = 'done';
  if (!dirAnswered) {
    const name = ch ? srLabel(E.noteName(E.nkMidi(ch.nk))) : '';
    X.fb = ok ? (shownT.hl >= 3 ? 'Right' : 'Right · with help, it does not count yet') + (ch && ch.up ? ' · ' + name + ': ' + E.SR_LEVELS[ch.lv].toLowerCase() + (ch.lv === 5 && t.kind === 'line' ? ' · check tomorrow' : '') : '')
      : 'Done · not first try' + (ch && ch.down ? ' · ' + name + ': the help comes back' : '');
    X.fbc = ok ? 'ok' : 'warn';
  }
  srPaint();
  const mine = X;
  X.tm = setTimeout(() => { if (S.sr === mine && S.screen === 'sread' && mine.st === 'done') srNextTask(); }, ok ? SR_GO.ok : SR_GO.bad);
}
function srClose() {
  const X = S.sr;
  if (X) { clearTimeout(X.tm); X.finished = true; }
  if (sessDirty || (X && X.res.length)) saveData();
  S.ptab = 'read';
  go('practice');
}
function srFinish() {
  const X = S.sr;
  clearTimeout(X.tm);
  X.finished = true;
  const r = E.srFinish(data, X.unit, X.res, Date.now());
  if (r.entry) E.logAttempt(data, r.entry); // a drill round (a check too) is one result of its series
  data.rounds.push({ t: Date.now(), kind: 'sread', unit: X.unit, n: r.n, ok: r.ok, ni: r.n, oki: r.ok, med: E.median(X.res.map((x) => x.ms)) });
  data.rounds = data.rounds.slice(-300);
  saveData();
  const changes = syncSk(true);
  const u = E.srUnit(X.unit), st = E.srState(data);
  const nameOf = (nk) => E.noteName(E.nkMidi(nk)) + (nk[0] === 'b' && E.nkMidi(nk) === 60 ? ' (bass clef)' : '');
  const mixN = new Map();
  for (const [w, g] of X.mix) { const k = E.noteName(w) + '>' + E.noteName(g); mixN.set(k, (mixN.get(k) || 0) + 1); }
  const practiced = changes.some((c) => c.id === u.skill && c.to === 'P');
  const next = practiced ? E.srCurrent(data, srOpts()) : X.unit;
  const verdict = practiced ? 'Practiced: ' + u.t + '.' : r.n && r.share >= 0.9 ? 'Steady. The help keeps fading.' : r.n ? 'The help stays where you need it.' : 'Next round: less help.';
  S.srSum = {
    unit: X.unit, n: r.n, ok: r.ok, share: r.share, helped: X.res.length - r.n, med: E.median(X.res.map((x) => x.ms)), verdict, next,
    ups: X.ups.map((x) => ({ name: nameOf(x.nk), lv: x.lv })), downs: X.downs.map((x) => ({ name: nameOf(x.nk), lv: x.lv })),
    wait: Object.entries(st.n).filter(([, v]) => v.lv === 5 && v.w === srDay()).map(([nk]) => nameOf(nk)),
    mix: [...mixN.entries()].map(([k, n]) => { const [want, got] = k.split('>'); return { want, got, n }; }).sort((a, b) => b.n - a.n),
    notes: u.kind === 'notes' ? u.notes.map((m) => ({ name: E.noteName(m), lv: E.srLevel(st, E.nkOf(u.clef, m)) })) : [],
  };
  if (sesOwn(X)) return sesDrillDone('Staff course: ' + (r.n ? r.ok + ' of ' + r.n + ' first try' : X.res.length + ' with help'));
  go('sreaddone');
}

// ---- explanation cards ----
// Each card is a few steps; a step waits for a tap on the staff, a key, or a line of keys.
function introSteps(id) {
  const n = (m, o = {}) => ({ m, ...o });
  switch (id) {
    case 'staff': return [
      { say: 'Tap the five lines from the bottom up: 1, 2, 3, 4, 5', clef: 'treble', taps: 'lines', seq: ['L1', 'L2', 'L3', 'L4', 'L5'], nums: true, noClef: true },
      { say: 'A note sits on a line or in a space between two lines. Tap the note in a space', clef: 'treble', cols: [[n(64)], [n(65)]], taps: 'notes', tap: 'N1' },
      { say: 'Now tap the note on a line', clef: 'treble', cols: [[n(69)], [n(71)]], taps: 'notes', tap: 'N1' },
    ];
    case 'updown': return [
      { say: 'Listen, then tap the note that sounds higher', clef: 'treble', cols: [[n(62)], [n(69)]], taps: 'notes', tap: 'N1', play: [62, 69] },
      { say: 'Higher on the staff = higher sound. Tap the higher note', clef: 'treble', cols: [[n(71)], [n(65)]], taps: 'notes', tap: 'N0', play: [71, 65] },
      { say: 'And on the piano higher = further right. Play the two lit keys, the lower one first', clef: 'treble', cols: [[n(60, { label: 'C4' })], [n(67, { label: 'G4' })]], keys: [60, 67], lit: true },
    ];
    case 'ledger': return [
      { say: 'Short ledger lines carry notes just below or above the staff. Tap the note on a ledger line', clef: 'treble', cols: [[n(64)], [n(60)], [n(67)]], taps: 'notes', tap: 'N1' },
      { say: 'The same above the staff. Tap the note on a ledger line', clef: 'treble', cols: [[n(77)], [n(81)], [n(74)]], taps: 'notes', tap: 'N1' },
    ];
    case 'treble': return [
      { say: 'The treble clef curls around line 2. Every note on that line is G4. Tap line 2', clef: 'treble', taps: 'lines', tap: 'L2', hiLine: 4 },
      { say: 'Play G4, the lit key', clef: 'treble', cols: [[n(67, { label: 'G4' })]], keys: [67], lit: true, hiLine: 4 },
    ];
    case 'c4': return [
      { say: 'Middle C (C4): one ledger line under the treble staff. On the piano, the C just left of the two black keys in the middle. Play it', clef: 'treble', cols: [[n(60, { label: 'C4' })]], keys: [60], lit: true },
    ];
    case 'tokb': return [
      { say: 'One step up the staff (line, space, line) = the next white key up. Play C D E F G', clef: 'treble', cols: [60, 62, 64, 65, 67].map((m) => [n(m, { label: E.noteName(m) })]), keys: [60, 62, 64, 65, 67], lit: true },
      { say: 'Now down, no lit keys: read each note and play it', clef: 'treble', cols: [67, 65, 64, 62, 60].map((m) => [n(m)]), keys: [67, 65, 64, 62, 60] },
    ];
    case 'bass': return [
      { say: 'The bass clef: its two dots sit around line 4. Every note on that line is F3. Tap line 4', clef: 'bass', taps: 'lines', tap: 'L4', hiLine: -4 },
      { say: 'Play F3, the lit key', clef: 'bass', cols: [[n(53, { label: 'F3' })]], keys: [53], lit: true, hiLine: -4 },
      { say: 'Middle C in the bass clef: one ledger line above the staff. The same key as in the treble clef. Play C4', clef: 'bass', cols: [[n(60, { label: 'C4' })]], keys: [60], lit: true },
    ];
    case 'grand': return [
      { say: 'The grand staff: treble on top (right hand), bass below (left hand). C4 sits between them, on its own ledger line, in either staff. Play C4', clef: 'grand', cols: [[n(60, { staff: 'treble', label: 'C4' })], [n(60, { staff: 'bass', label: 'C4' })]], keys: [60], lit: true },
      { say: 'Play G4, then F3', clef: 'grand', cols: [[n(67, { staff: 'treble' })], [n(53, { staff: 'bass' })]], keys: [67, 53] },
    ];
    case 'acc': return [
      { say: '♯ sharp: play the next key up (here a black key). Play F♯4', clef: 'treble', cols: [[n(66, { name: 'F♯4', label: 'F♯4' })]], keys: [66], lit: true },
      { say: '♭ flat: the next key down. Play B♭4', clef: 'treble', cols: [[n(70, { name: 'B♭4', label: 'B♭4' })]], keys: [70], lit: true },
      { say: '♮ natural: back to the white key for the rest of the bar. Play F♯4, then F4', clef: 'treble', cols: [[n(66, { name: 'F♯4' })], [n(65, { name: 'F♮4' })]], keys: [66, 65] },
    ];
    case 'keysig': return [
      { say: 'A ♯ right after the clef, on the F line, is the key signature: every F is F♯. Play this F', clef: 'treble', key: 'G', cols: [[n(65, { name: 'F4' })]], keys: [66], lit: true },
      { say: 'One ♭ on the B line: every B is B♭. Play this B', clef: 'treble', key: 'F', cols: [[n(71, { name: 'B4' })]], keys: [70] },
    ];
    case 'ivl': return [
      { say: 'An interval is counted by the notes you cover, the first one included. Line to the next line is a 3rd. Play C4, then the 3rd above it', clef: 'treble', cols: [[n(60, { label: 'C4' })], [n(64)]], keys: [60, 64], lit: true },
      { say: 'A 5th covers five notes: line, space, line, space, line. Play G4, then the 5th below it', clef: 'treble', cols: [[n(67, { label: 'G4' })], [n(60)]], keys: [67, 60] },
    ];
    case 'keymin': return [
      { say: 'Two ♭ after the clef, B♭ and E♭, is G minor: every B is B♭ and every E is E♭. Play this E', clef: 'treble', key: 'Gm', cols: [[n(64, { name: 'E4' })]], keys: [63], lit: true },
      { say: 'One ♭ on the B line is F major, or D minor. Play this B', clef: 'treble', key: 'Dm', cols: [[n(71, { name: 'B4' })]], keys: [70] },
    ];
  }
  return [];
}
function srIntroStart(ids, { unit = null, o = {} } = {}) {
  S.sri = { ids, k: 0, unit, o, sesRun: o.sesRun || sesNow || null, finished: false };
  srIntroStep(0);
  if (S.screen === 'srintro') show('srintro'); else go('srintro');
}
function srIntroStep(si) {
  const I = S.sri;
  I.steps = introSteps(I.ids[I.k]); I.si = si; I.step = I.steps[si];
  Object.assign(I, { got: [], kk: 0, done: false, fb: '', fbc: '', bad: null });
}
function srIntroPaint() {
  const I = S.sri;
  if (S.screen !== 'srintro' || !I || !I.step) return;
  const st = I.step;
  $('ik').textContent = (I.steps.length > 1 ? 'Step ' + (I.si + 1) + ' of ' + I.steps.length + ' · ' : '') + (E.SR_INTROS.find((x) => x.id === I.ids[I.k]) || {}).text;
  const nums = st.nums ? I.got.map((v) => +v.slice(1)) : [];
  const cols = (st.cols || []).map((c, i) => c.map((x) => ({ ...x, cls: st.keys && i < I.kk ? 'ok' : st.keys && i === I.kk && st.lit ? 'tgt' : I.done && st.tap === 'N' + i ? 'ok' : x.cls || '' })));
  if (I.bad != null && st.keys) { const i = Math.min(I.kk, cols.length - 1); cols[i] = [...cols[i], { m: I.bad, cls: 'bad', shift: 20, label: E.noteName(I.bad), staff: (st.cols[i][0] || {}).staff }]; }
  $('ist').innerHTML = DSR.srStaff({ clef: st.clef, key: st.key, cols, taps: I.done ? null : st.taps, nums, hiLine: st.hiLine, hiStaff: st.clef === 'bass' ? 'bass' : 'treble', width: st.cols ? 3 : 2, caret: st.keys && !I.done && cols.length > 1 ? I.kk : null });
  $('ii').textContent = st.say;
  const f = $('if'); f.className = 'fb ' + I.fbc; f.textContent = I.fb || ' ';
  $('ikb').hidden = !st.keys;
  $('ilisten').hidden = !(st.cols && st.cols.length);
  $('inext').disabled = !I.done;
  $('inext').textContent = I.si + 1 < I.steps.length ? 'Next' : I.k + 1 < I.ids.length ? 'Next: ' + (E.SR_INTROS.find((x) => x.id === I.ids[I.k + 1]) || {}).t : I.unit ? 'Start the notes' : 'Done';
  if (st.keys) {
    const lo = st.clef === 'bass' ? SR_KB.bass : st.clef === 'grand' ? SR_KB.both : SR_KB.treble;
    if (!kb || kb.lo !== lo[0] || kb.hi !== lo[1]) srMountKb(lo);
    const marks = {}, labels = {};
    st.keys.slice(0, I.kk).forEach((m) => { marks[m] = 'ok'; });
    if (!I.done && (st.lit || I.bad != null)) { const m = st.keys[I.kk]; marks[m] = 'tgt'; labels[m] = E.noteName(m, /♭/.test((st.cols[I.kk] || [{}])[0].name || '') ? 'flat' : 'sharp').replace(/\d/, ''); }
    if (I.bad != null) { marks[I.bad] = 'bad'; labels[I.bad] = E.noteName(I.bad).replace(/\d/, ''); }
    if (kb) kb.paint(marks, labels);
  }
}
function srIntroOk() {
  const I = S.sri;
  I.done = true; I.bad = null; I.fb = 'Yes'; I.fbc = 'ok';
  srIntroPaint();
  const mine = I, si = I.si, k = I.k;
  setTimeout(() => { if (S.sri === mine && S.screen === 'srintro' && mine.si === si && mine.k === k && mine.done) srIntroNext(); }, 900);
}
function srIntroTap(v) {
  const I = S.sri;
  if (!I || I.done || S.screen !== 'srintro') return;
  const st = I.step;
  if (st.seq) {
    if (v === st.seq[I.got.length]) { I.got.push(v); I.fb = ''; if (I.got.length >= st.seq.length) return srIntroOk(); } else { I.fb = v[0] === 'S' ? 'That is a space. Lines first: line ' + (I.got.length + 1) + ' is the next one up' : 'Count from the bottom line: line ' + (I.got.length + 1) + ' next'; I.fbc = 'warn'; }
    return srIntroPaint();
  }
  if (v === st.tap) return srIntroOk();
  I.fb = st.taps === 'lines' ? (v[0] === 'S' ? 'That is a space. Count the lines from the bottom' : 'That is line ' + v.slice(1) + '. Count from the bottom') : 'Not that one. Look again'; I.fbc = 'warn';
  if (st.play) tones(st.play, 450);
  srIntroPaint();
}
function srIntroKey(m, on) {
  const I = S.sri;
  if (!on || !I || I.done || S.screen !== 'srintro' || !I.step.keys) return;
  const want = I.step.keys[I.kk];
  if (m === want) { I.kk++; I.bad = null; I.fb = ''; if (I.kk >= I.step.keys.length) return srIntroOk(); } else { I.bad = m; I.fb = E.srWrongText(want, m); I.fbc = 'bad'; }
  srIntroPaint();
}
function srIntroNext() {
  const I = S.sri;
  if (!I) return;
  if (I.si + 1 < I.steps.length) { srIntroStep(I.si + 1); return srIntroPaint(); }
  E.srState(data).intro[I.ids[I.k]] = Date.now();
  saveData();
  if (I.k + 1 < I.ids.length) { I.k++; srIntroStep(0); return show('srintro'); }
  I.finished = true;
  if (I.unit) { const run = I.sesRun; srBegin(I.unit, { ...I.o, sesRun: run }); return; }
  S.ptab = 'read'; go('practice');
}
function srIntroListen() { const I = S.sri; if (I && I.step && I.step.cols) tones(I.step.cols.map((c) => c[0].m), 500); }
function srAct(a, v) {
  switch (a) {
    case 'sr-start': srStart(v); return true;
    case 'sr-unit': S.srSel = v; show('practice'); return true;
    case 'sr-intro': srIntroStart([v]); return true;
    case 'sr-close': srClose(); return true;
    case 'sr-show': srShow(); return true;
    case 'sr-next': srNextTask(); return true;
    case 'sr-dir': srDir(v); return true;
    case 'sr-back': S.ptab = 'read'; go('practice'); return true;
    case 'sr-tap': srIntroTap(v); return true;
    case 'sr-inext': srIntroNext(); return true;
    case 'sr-ilisten': srIntroListen(); return true;
    case 'sr-iclose': if (S.sri) S.sri.finished = true; saveData(); S.ptab = 'read'; go('practice'); return true;
  }
  return false;
}

/* Notes Classic · one-minute check: first try only, no hints, Skip only; every answer is an independent attempt. */
const CK_MS = 60000, CK_OK = 350, CK_SHOW = 1400;
function ckPool() {
  const nz = cfg.notes.zone === 'new';
  if (nz) { const out = []; for (let m = 36; m < 96; m++) { const o = E.octaveOf(m); if (o === 2 || o === 6 || !E.isWhite(m)) out.push('pitch:' + m); } return out; }
  return E.poolFor('note', { ...cfg, notes: { ...cfg.notes, hands: 'One', prompt: 'Letter' } });
}
const ckZone = (key, nz) => {
  if (key.startsWith('note:')) return E.isWhite(+key.slice(5)) ? 'White keys' : 'Black keys';
  const m = +key.slice(6), o = E.octaveOf(m);
  if (nz) return o === 2 ? 'Octave 2' : o === 6 ? 'Octave 6' : 'Black keys · octaves 3–5';
  return 'Octave ' + o;
};
function ckStart() {
  ckStop();
  const pool = ckPool();
  if (!pool.length) { toast('Nothing to check. Turn on at least one option.'); return; }
  S.ck = { pool, nz: cfg.notes.zone === 'new', res: [], task: null, avoid: null, seen: new Set(), t0: 0, start: 0, last: 0, tm: 0, st: 'wait', fb: '', fbc: '', marks: {}, done: false };
  if (S.screen === 'check') show('check'); else go('check');
}
let ckClock = 0;
function ckStop() { clearInterval(ckClock); ckClock = 0; if (S.ck) clearTimeout(S.ck.tm); }
function ckMount() {
  const C = S.ck;
  if (!C.start) C.start = performance.now();
  C.last = performance.now();
  clearInterval(ckClock);
  ckClock = setInterval(ckTick, 250);
  if (!C.task) ckNext(); else { ckKb(); ckPaint(); }
}
// The minute is practice time, not wall time: while the app is hidden (a call, another app) or the ticks stop for more
// than CK_GAP, the clock stands (start moves on by the time away). Until 0.22.4 the minute ran out while he was away
// and the check was stored with the few answers given.
// Also with the screen on: a note left without a key for CK_IDLE stops the clock until a key comes (0.23.1; the minute
// ran out with nobody at the piano and was stored as a check of 2 notes).
const CK_GAP = 2000, CK_IDLE = 10000;
function ckSync() {
  const C = S.ck, now = performance.now();
  if (document.hidden) return false; // C.last stays: the whole time away becomes one gap
  const gap = C.last ? now - C.last : 0;
  if (gap > CK_GAP) { C.start += gap; if (C.st === 'wait') C.t0 += gap; }
  else if (C.st === 'wait' && now - C.t0 > CK_IDLE) C.start += gap; // nobody plays: the minute stands (the answer time does not)
  C.idle = C.st === 'wait' && now - C.t0 > CK_IDLE;
  C.last = now;
  return true;
}
function ckTick() {
  const C = S.ck;
  if (!C || C.done || S.screen !== 'check') { clearInterval(ckClock); return; }
  if (!ckSync()) return;
  const left = Math.max(0, CK_MS - (performance.now() - C.start));
  const el = $('ckclock'); if (el) el.textContent = '0:' + String(Math.ceil(left / 1000)).padStart(2, '0');
  const pb = $('pbar'); if (pb) pb.style.width = ((CK_MS - left) / CK_MS) * 100 + '%';
  const f = $('tf'); if (f && C.st === 'wait' && !C.fb) { f.className = 'fb' + (C.idle ? ' warn' : ''); f.textContent = C.idle ? 'No key for 10 s: the minute waits for you' : ' '; }
  if (left <= 0 && C.st === 'wait') ckFinish();
}
function ckNext() {
  const C = S.ck;
  clearTimeout(C.tm);
  if (!ckSync()) { C.tm = setTimeout(() => { if (S.ck === C && !C.done) ckNext(); }, 400); return; } // hidden: the next note waits
  if (performance.now() - C.start >= CK_MS) return ckFinish();
  // a check is a sample: no key comes a second time while others were not asked yet (weak and skipped keys weigh more,
  // so a skipped key was back two notes later although the screen said it would not come back)
  let pool = C.pool.filter((k) => !C.seen.has(k));
  if (!pool.length) { C.seen.clear(); pool = C.pool; }
  const key = E.pickItem(pool, data.items, { avoid: C.avoid, unlock: false });
  C.seen.add(key);
  C.avoid = key;
  const exact = key.startsWith('pitch:'), id = exact ? +key.slice(6) : +key.slice(5);
  C.task = { key, exact, m: exact ? id : null, pc: exact ? id % 12 : id };
  C.st = 'wait'; C.fb = ''; C.fbc = ''; C.marks = {};
  C.t0 = performance.now();
  ckKb();
  ckPaint();
}
function ckKb() {
  const C = S.ck, host = $('kbw');
  if (!host) return;
  let [lo, hi] = rangeForWidth(host.clientWidth || 360);
  if (C.task && C.task.exact) { const oct = Math.round((hi - lo + 1) / 12), m = C.task.m; lo = Math.max(24, Math.floor(m / 12) * 12 - 12 * Math.floor((oct - 1) / 2)); hi = lo + oct * 12 - 1; if (hi < m) { hi = Math.floor(m / 12) * 12 + 11; lo = hi - oct * 12 + 1; } }
  if (!kb || kb.lo !== lo || kb.hi !== hi) mountKb([lo, hi], true);
}
const ckName = (T) => E.pcName(T.pc, cfg.blackNames).replace(' / ', '/');
const keyWord = (d) => (d === 1 ? 'one key' : d === 2 ? 'two keys' : d + ' keys');
function ckWrong(T, m) {
  const played = E.noteName(m, cfg.blackNames === 'flat' ? 'flat' : 'sharp');
  if (!T.exact) return `You played ${played.replace(/-?\d+$/, '')}. ${ckName(T)} is shown on the keys`;
  const d = T.m - m, tn = ckName(T) + E.octaveOf(T.m), kind = E.isWhite(T.m) ? 'the white key' : 'the black key';
  if (m % 12 === T.pc) return `You played ${played}. ${tn} is an octave ${d > 0 ? 'up' : 'down'}`;
  if (Math.abs(d) <= 2) return `You played ${played}. ${tn} is ${keyWord(Math.abs(d))} ${d > 0 ? 'up' : 'down'}, ${kind}`;
  return `You played ${played}. ${tn} is ${keyWord(Math.abs(d))} ${d > 0 ? 'up' : 'down'}`;
}
function ckRecord(res) {
  const C = S.ck, T = C.task;
  E.recordAnswer(data.items, T.key, res);
  E.logAttempt(data, E.attemptEntry({ task: { kind: 'note', key: T.key, steps: [{ ids: [T.exact ? T.m : T.pc], exact: T.exact }] }, res, trace: [], shownAt: C.t0, now: Date.now(), mode: 'check' }));
  C.res.push({ key: T.key, title: ckName(T) + (T.exact ? E.octaveOf(T.m) : ''), ok: !res.errs && !res.skipped, ms: res.ms, skipped: !!res.skipped, wrong: res.wrong, zone: ckZone(T.key, C.nz) });
  touch('task');
}
function ckKey(m, on, t) {
  const C = S.ck;
  if (!on || !C || C.done || C.st !== 'wait' || S.screen !== 'check') return;
  const T = C.task, ok = T.exact ? m === T.m : m % 12 === T.pc, ms = Math.max(0, t - C.t0);
  ckRecord({ ms, errs: ok ? 0 : 1, hints: 0, skipped: false, wrong: ok ? [] : [m] });
  C.st = ok ? 'ok' : 'bad';
  C.marks = { [m]: ok ? 'ok' : 'bad' };
  if (!ok) { if (T.exact) C.marks[T.m] = 'tgt'; C.fb = ckWrong(T, m); C.fbc = 'bad'; } else { C.fb = V.fmt(ms); C.fbc = 'ok'; }
  ckPaint();
  C.tm = setTimeout(() => { if (S.ck === C && !C.done) ckNext(); }, ok ? CK_OK : CK_SHOW);
}
function ckSkip() {
  const C = S.ck;
  if (!C || C.done || C.st !== 'wait') return;
  const T = C.task;
  ckRecord({ ms: 0, errs: 0, hints: 0, skipped: true, wrong: [] });
  C.st = 'skip';
  C.marks = T.exact ? { [T.m]: 'tgt' } : {};
  C.fb = T.exact ? `Skipped · ${ckName(T)}${E.octaveOf(T.m)} is shown on the keys. It does not come back in this check` : `Skipped · ${ckName(T)}. The next note comes`; C.fbc = 'warn';
  ckPaint();
  C.tm = setTimeout(() => { if (S.ck === C && !C.done) ckNext(); }, CK_SHOW);
}
function ckPaint() {
  const C = S.ck;
  if (S.screen !== 'check' || !C || !C.task) return;
  const T = C.task, own = C.res, firsts = own.filter((r) => r.ok).length, med = E.median(own.filter((r) => r.ok).map((r) => r.ms));
  $('tk').textContent = 'Check · no hints · note ' + (own.length + (C.st === 'wait' ? 1 : 0));
  $('tt').innerHTML = ckName(T) + (T.exact ? `<span style="font-size:.5em;color:var(--mut)">${E.octaveOf(T.m)}</span>` : '');
  $('ts').textContent = T.exact ? 'Exact octave' : 'Any octave';
  const f = $('tf'); f.className = 'fb ' + C.fbc; f.textContent = C.fb || ' ';
  if (kb) kb.paint(C.marks, {});
  $('ckskip').disabled = C.st !== 'wait';
  $('sAcc').textContent = own.length ? firsts + ' of ' + own.length + ' first try' : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) : '';
  $('sAcc2').textContent = own.length ? firsts + '/' + own.length : '—';
  $('alog').innerHTML = DV.checkLog(own);
}
function ckFinish() {
  const C = S.ck;
  ckStop();
  C.done = true;
  const rs = C.res, ok = rs.filter((r) => r.ok);
  data.rounds.push({ t: Date.now(), kind: 'check', n: rs.length, ok: ok.length, med: E.median(ok.map((r) => r.ms)), ni: rs.length, oki: ok.length });
  data.rounds = data.rounds.slice(-300);
  saveData();
  const order = C.nz ? ['Black keys · octaves 3–5', 'Octave 2', 'Octave 6'] : [...new Set(rs.map((r) => r.zone))].sort();
  const zones = order.map((z) => { const zr = rs.filter((r) => r.zone === z), w = zr.find((r) => r.wrong && r.wrong.length); return { title: z, n: zr.length, ok: zr.filter((r) => r.ok).length, med: E.median(zr.filter((r) => r.ok).map((r) => r.ms)), mix: w ? `${w.title} played as ${E.noteName(w.wrong[0], cfg.blackNames === 'flat' ? 'flat' : 'sharp').replace(w.key.startsWith('note:') ? /-?\d+$/ : /$^/, '')}` : '' }; }).filter((z) => z.n);
  S.ckSum = { n: rs.length, ok: ok.length, med: E.median(ok.map((r) => r.ms)), skipped: rs.filter((r) => r.skipped).length, nz: C.nz, zones };
  go('checkdone');
}

/* ---------- today: the generated session, block by block (redesign stage 3) ---------- */
// The session comes from the generator (js/engine/generator.js): cold check, technique blocks, the piece, play
// through without hints. Each part becomes runs the app already has (task rounds, Read notes, By feel, song runs,
// js/engine/today.js partRuns); the block clock runs only while a drill screen is open. Inside a block the results
// are watched (adaptBlock): too easy closes it early, two misses offer a step back, one more the prerequisite.
let sesTm = 0;
const tzNow = () => new Date().getTimezoneOffset();
// Drill kinds this build can run (0.22.0: all of them, see E.DRILLS_ALL): task rounds, Read notes, By feel, song runs,
// Harmony (chord steps, Build a chord, Changes on the beat), Rhythm patterns, Shifts, Read notes on the piano.
const SES_DRILLS = E.DRILLS_ALL;
const LIVE = ['train', 'song', 'read', 'feel', 'beat', 'rhy', 'shift', 'readp', 'moves', 'chfeel', 'sread', 'srintro', 'rcx', 'keys'];
const BUSY = [...LIVE, 'check']; // screens where something runs: nothing from outside repaints or reloads them
const SES_SCREENS = [...LIVE, 'summary', 'readdone', 'feeldone', 'movesdone', 'chfeeldone', 'rcxdone', 'keysdone'];
let skSig = '';
// Brings data.skills up to date with the logs (repeatable, cheap when nothing changed). Returns the changes.
function syncSk(force) {
  const lg = data.log || [], pl = prog.log || [];
  const sig = lg.length + ':' + ((lg[lg.length - 1] || {}).t || 0) + ':' + pl.length + ':' + ((pl[pl.length - 1] || {}).t || 0) + ':' + E.dayOf(Date.now(), tzNow());
  if (!force && sig === skSig) return [];
  skSig = sig;
  try { const ch = E.syncSkills(data, { prog: E.skillProg(prog, planSongs()), songs: planSongs(), now: Date.now(), tzMin: tzNow() }); E.kcPlace(data, { now: Date.now(), tzMin: tzNow() }); return ch; } catch (err) { addLog('skills: ' + err.message); return []; } // the keyboard course skips what the map shows he knows
}
// The progress the plan, the piece block and the piece card read. As E.skillProg, and a piece whose picked left-hand
// pattern is stored under its own id (`shchedryk~fifth`, `ode~chord1`) shows the runs of that pattern under the
// piece's id: right hand from the piece, left and both hands from the pattern, exactly what the song screen reads
// (PV). Without it the plan asked for bar 1 forever while he played another left hand. The skill checks keep
// E.skillProg (syncSk): the map rows name their arrangement.
function planProg() {
  const base = E.skillProg(prog, planSongs());
  let out = base;
  for (const s of realSongs()) {
    if (!E.hasPatterns(s)) continue;
    const v = findSong(s.id);
    if (!v || v.id === s.id || (!s.lhp.keep && v.pat === s.lhp.pat0)) continue; // stored under the piece's id, or filed there by skillProg
    if (out === base) out = { ...base, songs: { ...base.songs }, log: base.log || [] };
    out.songs[s.id] = E.patProg(prog, v).songs[v.id] || { last: 0, ranges: {}, bars: {} };
    out.log = out.log.map((e) => (e && e.song === v.id ? { ...e, song: s.id } : e));
  }
  // 0.49.4: a bar the song screen calls Ready (or better) is settled for the plan too: no more bars 1-8 over and over
  for (const s of realSongs()) { try { out = E.settleProg(s, out); } catch (err) { addLog('settle: ' + err.message); } }
  return out;
}
// "Another 10 min" is a one-off (for that day): the length picked on Today stays as it was.
const sesLen = () => (S.lenOnce && S.lenDay === E.dayOf(Date.now(), tzNow()) ? S.lenOnce : cfg.lesLen);
// Main piece (0.55.0, thread G, plan "Lessons from the main piece"): the piece he chose in Songs or on Today, cfg.mainSong.
// Empty = the piece played last, as before. A "Songs only" piece can be chosen too. Lessons, the Reading block's notes and
// Today's piece card follow it; picking it again in Songs clears it.
const mainPiece = () => (cfg.mainSong ? realSongs().find((s) => s.id === cfg.mainSong) || null : null);
const genSession = (min, cold, song, only) => E.buildSession({ data, main: mainPiece(), prog: planProg(), songs: planSongs(), minutes: min, now: Date.now(), tzMin: tzNow(), drills: SES_DRILLS, ahead: cfg.song.lhAhead || null, poolOf: srPoolOf, ...(cold ? { cold } : {}), ...(song ? { song } : {}), ...(only ? { only } : {}) });
let planCache = null; // the plan on Today stays the same until the data, the length, the left-hand patterns or the day changes
function todayPlan() {
  const key = sesLen() + ':' + skSig + ':' + (data.lessons || []).length + ':' + JSON.stringify(cfg.song.lh || {}) + ':' + (prog.log || []).length + ':' + E.dayOf(Date.now(), tzNow()) + ':' + (cfg.mainSong || ''); // a song run, a new day or another main piece plans again
  if (!planCache || planCache.key !== key) planCache = { key, ses: genSession(sesLen()) };
  return planCache.ses;
}
const skillsIn = (ses) => ses.parts.flatMap((p) => (p.skill ? [p.skill] : (p.items || []).map((x) => x.skill)));
function todayInfo() {
  syncSk();
  const now = Date.now(), tz = tzNow(), songs = planSongs(), on = S.ses.on;
  const ses = on ? { ...S.ses.gen, parts: S.ses.blocks.map((b) => b.p) } : todayPlan();
  // the record of the running session is written block by block (sesStore): it is not "done today" or "last session" yet
  const hist = on ? (data.lessons || []).filter((x) => !(x && x.course === 2 && x.t === S.ses.t0)) : data.lessons || [];
  const kind = E.dayKind({ data: on ? { ...data, lessons: hist } : data, prog, now, tzMin: tz, songs });
  const last = E.lastSession(hist);
  return {
    ses: S.ses, plan: ses, kind, len: sesLen(),
    rows: on ? S.ses.blocks : E.planRows(ses, { songs, data }),
    title: E.planTitle(ses, kind.kind, songs),
    piece: (() => { const c = E.pieceCard(ses, { songs, prog: planProg() }); return c && { ...c, main: !!mainPiece() && mainPiece().id === c.song }; })(),
    last, lastWhen: last ? E.whenText(last.t, now, tz) : '',
    tracks: E.nextPerTrack(data, { songs, now, tzMin: tz, inSession: skillsIn(ses) }),
    songsIn: realSongs().filter((s) => prog.songs[s.id]).length,
  };
}
function mapInfo() {
  syncSk();
  const now = Date.now(), tz = tzNow(), songs = planSongs();
  const ses = S.ses.on ? { parts: S.ses.blocks.map((b) => b.p) } : todayPlan();
  return { all: !!S.mapAll, tracks: E.skillMap(data, { songs, now, tzMin: tz, inSession: skillsIn(ses), all: !!S.mapAll }) };
}
function skillInfo(id) {
  const s = E.skillOf(id);
  if (!s) return null;
  const now = Date.now(), tz = tzNow();
  return { s, track: E.trackTitle(s.track), stepTitle: E.MAP_STEPS[s.step - 1], ladder: E.skillLadder(data, s, { now, tzMin: tz }), series: E.seriesText(s), opens: E.opensOf(s).map((x) => x.title), can: !!E.drillFor(s, SES_DRILLS) };
}
function histInfo() { return { days: E.historyDays(data.lessons || [], { now: Date.now(), tzMin: tzNow() }) }; }

// Starts one run of a block (or, without a session, a drill on its own).
let sesNow = null; // the run being started: the drill gets its sesRun only when its start call is back, the screen is drawn before
function runStart(r) {
  Object.assign(r, { seen: 0, cn: 0, cok: 0, okSeen: 0, doneAt: 0, ending: false, judged: false, void: false, res: null });
  sesNow = r;
  try { runOpen(r); } finally { sesNow = null; }
}
function runOpen(r) {
  if (r.type === 'round' && r.h) { hRound(r.h.kind, r.h.id, r.h.step); if (S.round) S.round.sesRun = r; }
  else if (r.type === 'round') { const pr = S.round, b = S.ses.on && S.ses.blocks[S.ses.block], prev = pr && b && pr.sesRun && b.runs.includes(pr.sesRun) ? pr.avoid : null; startRound('again', [...r.keys], { teach: !!r.teach, check: !!r.check, keys: !!r.show, avoid: prev }); if (S.round) S.round.sesRun = r; } // the next series never opens with the item that ended the last one
  else if (r.type === 'beat') { beatStart(r.bt, [...r.arg]); if (S.beat) S.beat.sesRun = r; }
  else if (r.type === 'pattern') { const p = r.p || E.BASICS.find((x) => x.id === r.pat); if (p) { rpStart(p, { drop: !!r.drop }); S.rr.sesRun = r; } } // r.p: a random pattern or a bar rhythm of a piece
  else if (r.type === 'rc') { // rhythm course: the exercise is decided now (the ladder moved with the run before)
    const b = S.ses.on && S.ses.blocks.find((x) => x.runs.includes(r)), prev = b ? b.runs.slice(0, b.runs.indexOf(r)).reverse().find((x) => x.type === 'rc' && x.ex0) : null;
    const x = E.rcResolve(data, r, { last: prev ? prev.ex0 : null });
    r.ex0 = x.id;
    rcStart(x.id, { step: x.step, mode: x.mode, check: !!r.check, sesRun: r });
  }
  else if (r.type === 'guide' && gdOn() && G.sesRun === r) gdAct('resume'); // Resume of the session: the same sitting goes on
  else if (r.type === 'guide') { if (!gdStart(r.song, { minutes: r.min, type: 'song', sesRun: r })) { r.void = true; setTimeout(() => { if (S.ses.on && S.ses.blocks[S.ses.block] && S.ses.blocks[S.ses.block].run === r) sesBlockDone(false, 'tasks'); }, 0); } }
  else if (r.type === 'shift') { shStart(r.step, true); S.sh.sesRun = r; }
  else if (r.type === 'moves') { mvStart(r.step, true); S.mv.sesRun = r; }
  else if (r.type === 'keys') { kcStart(r.step, { force: true, keys: r.keys, check: !!r.check, n: r.n }); S.kc.sesRun = r; }
  else if (r.type === 'chfeel') { if (cfStart(r.step, true, r.also || [])) S.cf.sesRun = r; else r.void = true; }
  else if (r.type === 'sread') srStart(r.unit, { check: !!r.check, n: r.n || 0, sesRun: r });
  else if (r.type === 'readp') { rp2Start(r.step, r.keys ? r.keys.map(notePhrase) : r.n ? rp2List(r.step, r.n) : null, true); S.rp2.sesRun = r; }
  else if (r.type === 'read') { readStart([...r.keys], { check: !!r.check }); if (S.read) S.read.sesRun = r; }
  else if (r.type === 'feel') { feelStart(r.step, true); if (S.feel) S.feel.sesRun = r; }
  else { const sg = r.tempo && allSongs().find((x) => x.id === r.song); if (sg && (tempoPct(sg) < r.tempo || (r.lad && r.step === 'rhythm' && tempoPct(sg) > r.tempo))) { setTempo(sg, r.tempo); saveCfg(); } // a scale run counts only at its ladder tempo or faster; a lesson's rhythm part plays slowly (0.30.0)
    openSong(r.own ? ownArr(r.song) : r.song, null, r.hands, { from: r.from, to: r.to, mode: r.mode, hide: !!r.hide, metro: !!r.metro, ...(r.kg != null ? { kg: !!r.kg } : {}) }); if (S.sp) { S.sp.sesRun = r; r.r0 = S.sp.runs || 0; r.c0 = S.sp.cleans || 0; if (r.lad && S.screen === 'song') paintSong(); } // the ladder card needs the run
    if (r.listen) setTimeout(() => ladListenGo(r), 150); } // a lesson's Listen step: the bars play once by themselves
}
// One staff note as a Read-on-the-piano phrase (the Reading skills are played, one note at a time).
const notePhrase = (key) => { const m = +String(key).slice(6), name = E.noteName(m); return { id: 'staff:' + m, notes: [{ m, name }], clef: E.clefOf(m), barAt: [], title: name }; };
// A check of a piece plays the left hand its map row names (the written one, or the default pattern), whatever
// pattern is picked for learning now: that is where its runs are read from.
const ownArr = (id) => { const s = allSongs().find((x) => x.id === id); return s && E.hasPatterns(s) ? id + '~' + (s.lhp.keep || s.lhp.pat0) : id; };
function setBlocks(parts, from) {
  const songs = allSongs(), rows = E.planRows({ parts }, { songs, data });
  const made = parts.slice(from).map((p, i) => ({ ...rows[from + i], p, runs: E.partRuns(p, { data, songs, prog }).map((r) => (p.part === 'cold' && r.type === 'song' ? { ...r, own: true } : r)), ri: -1, run: null, ms: 0, n: 0, ok: 0, res: [], adj: '', bonus: 0, closed: '', steps: [] }));
  // a piece lesson (0.26.0): the ladder decides the runs of the block, one step after another (ladMove)
  for (const b of made) if (b.p.part === 'piece' && b.p.ladder) {
    // 0.52.0: the piece block is a Guided Learning sitting of its minutes (one planner for Songs and Today); the ladder
    // stays for a piece the planner has nothing for now
    // the old piece-only lesson (no button since 0.54.0, kept for its tests) keeps its ladder
    if (!(S.ses.gen && S.ses.gen.kind === 'piece') && gdCan(b.p.song, b.min || b.p.min || 10)) { b.runs = [{ type: 'guide', song: b.p.song, min: b.min || b.p.min || 10 }]; b.gdr = true; continue; }
    b.lad = { L: b.p.ladder, st: E.ladderStart(), pend: false }; const r = ladRunObj(b); b.runs = r ? [r] : [];
  }
  S.ses.blocks.splice(from, S.ses.blocks.length - from, ...made);
}
// The drill on a screen belongs to the running session (it was started by one of its blocks). A session left open
// while he practices something else on his own waits on Today's Resume: no strip, no clock, no session sheets there.
const sesObj = (name) => ({ train: S.round, summary: S.round, read: S.read, readdone: S.read, feel: S.feel, feeldone: S.feel, beat: S.beat, rhy: S.rr, rcx: S.rc, rcxdone: S.rc, shift: S.sh, readp: S.rp2, sread: S.sr, srintro: S.sri, song: S.sp, moves: S.mv, movesdone: S.mv, chfeel: S.cf, chfeeldone: S.cf, keys: S.kc, keysdone: S.kc }[name] || null);
const inSes = (o) => { const r = sesNow || (o && o.sesRun); return !!(S.ses.on && r && S.ses.blocks.some((b) => b.runs.includes(r))); };
const sesActive = () => inSes(sesObj(S.screen));
function sesStart(only) {
  syncSk(true);
  const gen = only === 'piece' ? genSession(10, null, null, 'piece') : genSession(sesLen());
  planCache = null;
  S.ses = { on: true, gen, blocks: [], block: 0, t0: Date.now(), bEnd: 0, last: performance.now(), over: false, wait: false, why: '', changes: [], replanned: false, tempo0: {} };
  setBlocks(gen.parts, 0);
  clearInterval(sesTm);
  sesTm = setInterval(sesTick, 500);
  sesGo(0);
}
function sesTick() {
  const ses = S.ses;
  if (!ses.on) { clearInterval(sesTm); return; }
  const now = performance.now(), b = ses.blocks[ses.block];
  // in the background (phone locked, another app) timers stop or crawl: hidden, or a gap of more than 3 s between two
  // ticks, is time away and never practice
  const here = !document.hidden && now - ses.last < 3000;
  const live = here && LIVE.includes(S.screen) && sesActive() && !ses.wait && !S.sheet && !(S.feel && S.feel.paused && S.screen === 'feel') && !(S.rr && S.rr.paused && S.screen === 'rhy') && !(S.rc && S.rc.st === 'stopped' && S.screen === 'rcx') && !(S.sh && S.sh.paused && S.screen === 'shift') && !(S.mv && S.mv.paused && S.screen === 'moves') && !(S.cf && S.cf.paused && S.screen === 'chfeel');
  if (live) b.ms += now - ses.last; else ses.bEnd += now - ses.last; // the block clock stops outside the exercise
  ses.last = now;
  if (!here) { paintSesTime(); return; }
  paintSesTime();
  if (ses.wait || S.sheet) return;
  if ((S.screen === 'feeldone' && b.run && S.feel && S.feel.sesRun === b.run) || (S.screen === 'readdone' && b.run && S.read && S.read.sesRun === b.run)) { sesRunDone(); return; }
  if (!live) { if (ses.over && !ses.wait && !sesActive()) ses.over = false; return; } // he left the block: it ends when he is back in it
  if (sesWatch()) return;
  if (now < ses.bEnd || ses.over) return;
  // Soft time (0.26.0, Viktor 2026-12-11: "убрать эти жесткие 10 или 20 мин. Пусть как ориентир на блок"): the clock
  // never ends a block. Over its minutes the clock shows +m:ss and Next lights up; the block ends at its next natural
  // point: a technique round or run that ends (sesRunDone, sesBlockDone), a piece lesson step that passes (then From
  // the start, ladMove).
  ses.over = true;
  paintSesStrip();
  if (S.screen === 'song' && ladInfo()) paintSong(); // the lesson card carries the time-up note (0.40.4)
}
// New results of the running block: kept for the record and judged (adaptBlock). True when a sheet or a new run took over.
function sesWatch() {
  const ses = S.ses, b = ses.blocks[ses.block], r = b && b.run;
  if (!r || r.void) return false;
  if (r.type === 'guide') { if (G && G.sesRun === r && G.over && !r.ending) { r.ending = true; sesRunDone(); return true; } return false; } // the piece block's sitting ended (0.52.0)
  let fresh = [];
  if (r.type === 'round' && S.round && S.round.sesRun === r) { fresh = S.round.results.slice(r.seen).map((x) => ({ ok: !!x.first, fast: x.ms < 3000, dep: x.dep || (x.again ? ['again'] : []), id: E.baseKey(x.key) })); r.seen = S.round.results.length; }
  else if (r.type === 'read' && S.read && S.read.sesRun === r) { fresh = S.read.results.slice(r.seen).map((x) => ({ ok: !!x.first, fast: x.ms < 4000, dep: x.dep || (x.again ? ['again'] : []), id: x.key })); r.seen = S.read.results.length; }
  else if (r.type === 'sread' && S.sr && S.sr.sesRun === r) { fresh = S.sr.res.slice(r.seen).map((x) => ({ ok: !!x.ok, fast: true, dep: x.dep || [], id: x.key })); r.seen = S.sr.res.length; }
  else if (r.type === 'readp' && S.rp2 && S.rp2.sesRun === r) { fresh = S.rp2.res.slice(r.seen).map((x) => ({ ok: !!x.first, fast: x.ms < 4000 * x.notes.length, dep: x.again ? ['again'] : [], id: x.id })); r.seen = S.rp2.res.length; }
  else if (r.type === 'song' && S.sp && S.sp.sesRun === r) {
    const runs = (S.sp.runs || 0) - r.r0;
    for (let k = r.seen; k < runs; k++) if (!((S.sp.rlog || [])[r.r0 + k] || {}).ab) fresh.push({ ok: (S.sp.cleans || 0) - r.c0 > (r.okSeen || 0), id: r.song + ':' + S.sp.from + '-' + S.sp.to, help: !!((S.sp.rlog || [])[r.r0 + k] || {}).help });
    if (fresh.length) { r.okSeen = (S.sp.cleans || 0) - r.c0; r.seen = runs; }
    if (r.max && !r.ending && runs >= r.max && !S.sp.live) { if (!r.doneAt) r.doneAt = performance.now() + 1500; else if (performance.now() > r.doneAt) { r.ending = true; sesRunDone(); return true; } }
  }
  if (!fresh.length) return false;
  b.res.push(...fresh);
  // the piece engine's repeat rules read every run of the block: { mode n|c|r|p, from, to, hands, ok }
  if (r.type === 'song' && b.p.part === 'piece') for (const f of fresh) b.steps.push({ mode: MODE_CODE[r.mode] || 'n', from: r.from, to: r.to, hands: r.hands, ok: !!f.ok });
  if (r.teach || b.p.part === 'cold' || b.p.part === 'check' || b.p.part === 'free' || r.max) return false; // checks and teaching repeats are not judged
  return judge(b, r, fresh);
}
// What the block does with fresh results. Only an independent result is a reason to ask (an answer with a hint, a
// retry or a taught one never brings a sheet back), and only what came after the last sheet is counted again.
//   the piece: two clean runs in a row open the next step (pieceMove); it never closes early
//   technique: the control series passed (seriesDone), or too easy (tasks: the first five right and fast, or above
//   90 % of the last ten) = the block may close early; two misses in a row = a step back; one more miss right after
//   a step back = the prerequisite; under 70 % of the last ten = a step back too
function judge(b, r, fresh) {
  if (r.type === 'song' && b.lad) return ladMove(b, r, fresh); // a Hint run counts in the ladder too (neither way)
  // the Staff course makes itself easier (help comes back per note): the block only watches for the series to pass
  if (r.type === 'sread') return b.p.part === 'tech' && fresh.some((x) => x.ok && !(x.dep && x.dep.length)) && seriesDone(b);
  const ind = fresh.filter((x) => !(x.dep && x.dep.length));
  if (!ind.length) return false;
  const song = r.type === 'song', tech = b.p.part === 'tech';
  if (song && b.p.part === 'piece' && pieceMove(b, r)) return true;
  if (tech && ind.some((x) => x.ok) && seriesDone(b)) return true;
  const kind = song ? 'runs' : 'tasks';
  const a = E.adaptBlock(b.res.slice(b.mark || 0), { kind, can: song ? backWays(r) : ['hint'] });
  const ask = (name) => { b.mark = b.res.length; return sheetOn(name); };
  if (b.afterBack) { b.afterBack = false; if (!ind[0].ok && !b.preAsked && prereqFor(b)) { b.preAsked = true; return ask('prereq'); } }
  // too easy closes early only a block whose skill needs no series today (Practiced before it, or no skill): a skill in
  // the middle of its series waits for "Series passed", else it stays Introduced and the next session asks it again
  if (tech && kind === 'tasks' && (a.act === 'close' || a.act === 'harder') && !b.closeAsked && (b.done0 || !b.p.skill)) return earlyOn(b, 'Too easy · block closes early');
  if (tech && song && a.act === 'change' && !b.closeAsked) return earlyOn(b, 'Six rounds of the same · enough for now');
  if (a.act === 'back' || a.act === 'prereq' || a.act === 'easier') {
    if (stepOptions(b).length) { b.how = a.how; b.mark = b.res.length; return stepBackOn(b); }
    if (!b.preAsked && prereqFor(b)) { b.preAsked = true; return ask('prereq'); }
    b.mark = b.res.length; // nothing easier to offer: count again from here
  }
  return false;
}
// The early-close sheet, once per block.
function earlyOn(b, cap) {
  if (b.closeAsked) return false;
  b.closeAsked = true;
  b.earlyCap = cap;
  b.early = b.title + ': ' + sesLine(b);
  return sheetOn('early');
}
// The block's skill passed its control series in this block (the map says Practiced): nothing left to prove today,
// the block may close and its minutes go on. True when the sheet is up.
function seriesDone(b) {
  if (b.closeAsked || b.done0 || !b.p.skill) return false;
  S.ses.changes.push(...syncSk(true));
  const rec = (data.skills || {})[b.p.skill];
  if (!rec || !'PR'.includes(rec.s) || rec.fail) return false;
  return earlyOn(b, 'Series passed · Practiced');
}
// A drill run that ended by itself (a Rhythm pattern, a round of changes, Shifts, By feel) is one result of the block.
function drillResult(b) {
  const r = b.run;
  if (!r || r.judged || r.void || r.teach || r.max || b.p.part !== 'tech' || !['pattern', 'beat', 'shift', 'feel', 'moves', 'chfeel', 'rc'].includes(r.type)) return null;
  const d = drillTally(r);
  if (!d || !d.n) return null;
  r.judged = true;
  const res = { ok: r.type === 'pattern' || r.type === 'rc' ? d.ok > 0 : d.ok >= d.n - 1, near: r.type === 'pattern' && !!(r.res && r.res.near), id: r.type === 'pattern' ? 'pat:' + r.pat : r.type === 'rc' ? 'rc:' + r.ex0 : r.type === 'beat' ? 'beat:' + r.arg.join('>') : r.type + ':' + r.step };
  b.res.push(res);
  return res;
}
// Two failed runs in a row offer the drill slower (where it can be made slower: a Rhythm pattern; By feel, Shifts and
// Changes lower their own tempo); six runs of the same thing in a row are enough for one block.
function drillAdapt(b, res) {
  const a = E.adaptBlock(b.res.slice(b.mark || 0).map((x) => (x.near ? { ...x, ok: true } : x)), { kind: 'runs', can: ['slower'] });
  // a near miss (on the beat, one note missed) is no reason to play slower: the block only counts it
  if (!res.ok && !res.near && ['back', 'prereq', 'easier'].includes(a.act) && stepOptions(b).length) { b.how = 'slower'; b.mark = b.res.length; return stepBackOn(b); }
  let same = 0;
  for (let i = b.res.length - 1; i >= 0 && b.res[i].id === res.id; i--) same++;
  return same >= E.ADAPT.same ? earlyOn(b, 'Six rounds of the same · enough for now') : false;
}
// Two misses in a row: the step-back sheet. Once he took a step back in this block (his first yes), the next ones come
// by themselves with a one-line notice: the way he picked when it is offered again, else the suggested one.
function stepBackOn(b) {
  if (!b.autoBack) { S.pick = 0; return sheetOn('stepback'); }
  const opts = stepOptions(b), o = opts.find((x) => x.id === b.autoBack) || opts[0];
  if (S.round) clearTimeout(S.round.tm);
  if (S.read) clearTimeout(S.read.tm);
  if (S.rp2) clearTimeout(S.rp2.tm);
  b.autoN = (b.autoN || 0) + 1;
  stepBack(o.id);
  toast('Two misses in a row · ' + o.title);
  return true;
}
function sheetOn(name) {
  const ses = S.ses;
  if (S.round) clearTimeout(S.round.tm);
  if (S.read) clearTimeout(S.read.tm);
  if (S.rp2) clearTimeout(S.rp2.tm);
  if (S.screen === 'feel' && S.feel && !S.feel.finished) feelPause();
  ses.sheetAt = performance.now();
  S.sheet = name;
  paintSheet();
  return true;
}
// The piece follows the piece engine: two clean runs in a row of the step and the next step opens in the same block;
// six runs of the same step in a row and the engine changes it (piece.js, opts.recent = b.steps). The engine reads the
// progress the plan read (planProg: the left-hand pattern he plays), never the raw store.
function pieceMove(b, r) {
  const ses = S.ses, song = allSongs().find((s) => s.id === r.song);
  if (!song) return false;
  const last = b.res.slice(-2), two = last.length === 2 && last.every((x) => x.ok) && b.res.length - (b.moved || 0) >= 2;
  // 2026-12-11 (Viktor: "Прошел 2 раза а оно ниче"): a step the engine gave (r.eng) moves on by the engine's own rule,
  // e.g. from memory two bars at a time = one clean run; two in a row are asked only of a step the block chose itself
  const one = !!r.eng && last.length > 0 && last[last.length - 1].ok && b.res.length - (b.moved || 0) >= 1;
  let st = E.pieceStep(song, planProg(), { now: Date.now(), tzMin: tzNow(), drills: SES_DRILLS, recent: b.steps });
  let mode = E.SONG_MODE[st.mode] || 'notes';
  if (st.from === r.from && st.to === r.to && st.hands === r.hands && mode === r.mode) {
    // The engine keeps the step although it went clean twice in a row (or ran six times): a one-bar loop in Learn was
    // played clean 40 times in a simulated block. Go back up to the step of this block he came down from.
    const up = (two || st.changed === 'repeats') && upStep(b, r);
    if (!up) return false;
    st = { ...up, up: true, why: 'Two clean in a row: back to ' + E.barsText(up.from, up.to) + (up.mode === 'c' ? ' from memory' : '') };
    mode = E.SONG_MODE[st.mode] || 'notes';
  }
  if (!two && !one && st.changed !== 'repeats') return false; // after misses the step-back sheet asks first
  b.moved = b.mark = b.res.length;
  b.afterBack = false;
  const nr = { type: 'song', song: r.song, from: st.from, to: st.to, hands: st.hands, mode, hide: !!st.hide, metro: st.mode === 'r', ...(st.up ? {} : { eng: true }) };
  collectRun(b);
  b.runs.splice(b.ri + 1, 0, nr);
  b.ri++; b.run = nr;
  // the strip names the new step and its own rule; the plan's why-line belonged to the step the block started with
  b.adj = E.stepText(st);
  b.why2 = st.why || 'Next step';
  const what = st.changed === 'repeats' && !two && !one ? 'Six runs of the same bars' : two ? '2 clean in a row' : 'Clean';
  toast(what + ' · next: ' + E.barsText(st.from, st.to));
  paintSesStrip();
  if (S.sp && S.sp.sesRun === r && st.changed !== 'repeats') { S.sp.fb = (mode === 'recall' || r.mode === 'recall' ? 'Clean from memory' : 'Clean') + ' · next: ' + E.barsText(st.from, st.to).toLowerCase(); S.sp.fbc = 'ok'; paintSong(); }
  // the finished run stays on screen for a moment; if he left the song screen meanwhile, Resume starts the new step
  clearTimeout(ses.moveTm);
  ses.moveTm = setTimeout(() => { if (S.ses.on && S.ses.blocks[S.ses.block] === b && b.run === nr && !S.ses.wait && !S.sheet && S.screen === 'song' && !(S.sp && S.sp.sesRun === nr)) runStart(nr); }, 1400);
  return true;
}
// The harder step of this block the current one came down from: the newest earlier step that holds its bars and asks
// more (from memory or in rhythm instead of Learn, more bars, or hands together). null when there is none.
const MODE_RANK = { n: 0, r: 1, c: 2, p: 3 };
function upStep(b, r) {
  const m = MODE_CODE[r.mode] || 'n';
  for (let i = b.steps.length - 1; i >= 0; i--) {
    const x = b.steps[i];
    if (x.from > r.from || x.to < r.to) continue;
    // never easier in any way (mode, bars, hands), harder in at least one
    if ((MODE_RANK[x.mode] || 0) < (MODE_RANK[m] || 0) || (r.hands === 'B' && x.hands !== 'B') || (r.hands !== 'B' && x.hands !== 'B' && x.hands !== r.hands)) continue;
    const harder = (MODE_RANK[x.mode] || 0) > (MODE_RANK[m] || 0) || x.to - x.from > r.to - r.from || (x.hands === 'B' && r.hands !== 'B');
    if (harder) return { mode: x.mode, from: x.from, to: x.to, hands: x.hands };
  }
  return null;
}
// Ways a song block can be made easier now, the generator's suggestion first.
function backWays(r) {
  const w = [];
  if (r.mode === 'rhythm' || r.mode === 'perf') w.push('slower');
  if (r.hands === 'B') w.push('one hand');
  if (r.to - r.from >= 2) w.push('shorter');
  if (r.hide || r.mode === 'recall' || r.mode === 'perf') w.push('hint');
  return w.length ? w : ['shorter'];
}
// The items of a task run, the ones missed in this block first.
function ownKeys(b, r) {
  const missed = new Set(b.res.filter((x) => !x.ok && x.id).map((x) => x.id)), own = [...new Set(r.keys || [])];
  return [...own.filter((k) => missed.has(E.baseKey(k))), ...own.filter((k) => !missed.has(E.baseKey(k)))];
}
const patSlower = (id) => { const bpm = E.patBpm(data, id); return { bpm, slow: Math.max(E.PAT.MIN, Math.round(bpm / E.PAT.UP)) }; };
// Step-back options for the sheet: [{ id, title, text }]; none = nothing easier to offer.
function stepOptions(b) {
  const r = b.run;
  if (r.h && r.h.kind === 'chord') return [{ id: 'teach', title: r.h.id + ': shape and fingers again', text: 'The keys are shown, then ' + (r.h.step >= 4 ? 'mixed' : 'by name') + ' again' }];
  // Build a chord has no round with help: the step before is the way back
  if (r.h) return r.h.step > 1 ? [{ id: 'easier', title: 'Build a chord · ' + E.H_BUILD[r.h.step - 2].t, text: 'The step before, then this one again' }] : [];
  if (r.type === 'rc') return []; // the course steps back by itself: two failed runs = one step more help (rcourse.js)
  if (r.type === 'pattern') { const t = patSlower(r.pat); return t.slow < t.bpm ? [{ id: 'slower', title: 'Slower: ' + t.bpm + ' → ' + t.slow + ' bpm', text: 'The same pattern, more time between the clicks' }] : []; }
  if (r.type !== 'song') {
    if (!r.keys) return [];
    const own = ownKeys(b, r), out = [];
    if (r.type === 'round') out.push({ id: 'teach', title: 'Learn it again with help', text: 'The same items with the keys shown, then the mixed series again' });
    if (own.length > 2) out.push({ id: 'fewer', title: 'Fewer at once', text: own.slice(0, 2).map((k) => E.itemLabel(k, cfg.blackNames)).join(', ') + ' only, then the others come back' });
    return out;
  }
  const sng = findSong(r.song), pct = tempoPct(sng);
  const half = Math.max(r.from + 1, Math.floor((r.from + r.to) / 2));
  const all = {
    slower: { id: 'slower', title: 'Slower: ' + pct + ' → ' + Math.max(30, pct - 10) + ' %', text: 'Same bars, more time between clicks' },
    'one hand': { id: 'one hand', title: 'Right hand only', text: E.barsText(r.from, r.to) + ', melody only, then hands together' },
    shorter: { id: 'shorter', title: E.barsText(r.from, half).replace(/^b/, 'B') + ' only', text: 'Shorter, then the rest comes back' },
    hint: { id: 'hint', title: 'With the timeline and hints', text: 'Learn mode where the misses are, then from memory again' },
  };
  const ways = backWays(r).filter((x) => x !== 'slower' || pct > 30);
  const first = ways.includes(b.how) ? b.how : ways[0];
  return [first, ...ways.filter((x) => x !== first)].map((x) => all[x]);
}
function stepBack(id) {
  const ses = S.ses, b = ses.blocks[ses.block], r = b.run;
  b.autoBack = id; // his yes: the next step back in this block comes without the sheet (stepBackOn)
  S.sheet = null; paintSheet();
  let nr = null;
  if (r.h) {
    nr = id === 'easier' ? { type: 'round', h: { ...r.h, step: r.h.step - 1 } } : { type: 'round', h: { kind: 'chord', id: r.h.id, step: 2 }, teach: true };
    b.adj = id === 'easier' ? 'The step before' : 'Shape and fingers again';
    b.runs.splice(b.ri + 1, 0, nr, { type: 'round', h: { ...r.h }, adj: '' }); // adj: what the strip says when this run starts
  } else if (r.type === 'pattern') {
    // the pattern's own tempo goes one step down; two passes in a row take it up again (patterns.js)
    const t = patSlower(r.pat), pat = data.pat || (data.pat = {});
    pat[r.pat] = { n: 0, best: 0, ...(pat[r.pat] || {}), bpm: t.slow, pass: 0 };
    nr = { ...r };
    b.adj = 'Slower: ' + t.slow + ' bpm';
    b.runs.splice(b.ri + 1, 0, nr);
  } else if (r.type !== 'song') {
    // both are teaching repeats (keys shown, or two items only): they are not judged and count for nothing
    const own = ownKeys(b, r), few = id === 'teach' ? own.slice(0, 3) : own.slice(0, 2);
    nr = { type: r.type, ...(r.type === 'readp' ? { step: 0 } : {}), keys: E.spread(id === 'teach' ? [...few, ...few] : [...few, ...few, ...few]), teach: true, ...(id === 'teach' ? { show: true } : {}) };
    b.adj = id === 'teach' ? 'With help again' : 'Fewer at once';
    b.runs.splice(b.ri + 1, 0, nr, ...E.partRuns(b.p, { data, songs: planSongs(), prog }).map((x, i) => (i ? x : { ...x, adj: '' })));
  } else {
    nr = { ...r };
    if (id === 'slower') {
      // for this session only: the tempo he set for the piece in Songs comes back when the session ends (sesEnd)
      const sng = findSong(r.song), k = tid(sng), v = Math.max(30, tempoPct(sng) - 10);
      if (!ses.tempo0[k]) ses.tempo0[k] = { was: cfg.song.tempo[k] };
      ses.tempo0[k].set = v;
      setTempo(sng, v);
      b.adj = 'Slower: ' + v + ' %';
    }
    if (id === 'one hand') { nr.hands = 'R'; b.adj = 'Right hand only'; }
    if (id === 'shorter') { nr.to = Math.max(r.from + 1, Math.floor((r.from + r.to) / 2)); b.adj = E.barsText(nr.from, nr.to) + ' only'; }
    if (id === 'hint') { nr.hide = false; if (nr.mode === 'recall' || nr.mode === 'perf') nr.mode = 'notes'; b.adj = 'With the timeline'; }
    b.runs.splice(b.ri + 1, 0, nr);
  }
  collectRun(b);
  b.mark = b.res.length;
  b.afterBack = !nr.teach; // one more miss right after the step back leads to the prerequisite
  b.ri++; b.run = nr;
  runStart(nr);
}
// The prerequisite a block goes to after the step back did not help: the skill it needs (technique), or the same bars
// in Learn with the timeline (the piece).
function prereqFor(b) {
  const r = b.run;
  if (b.p.part === 'tech') {
    const s = E.skillOf(b.p.skill), pre = s && E.prereqOf(data, s);
    const runs = pre ? E.drillRuns(pre, E.drillFor(pre, SES_DRILLS), { data, songs: planSongs(), prog }) : [];
    return runs.length ? { title: pre.title, text: 'Two minutes on it, then this block goes on, or the next session starts with it', runs: runs.map((x) => (x.type === 'song' ? { ...x, max: 2 } : x)) } : null;
  }
  if (b.p.part === 'piece' && r.type === 'song' && (r.mode !== 'notes' || r.hide || r.hands === 'B')) {
    const nr = r.mode !== 'notes' || r.hide ? { ...r, mode: 'notes', hide: false, metro: false, max: 2 } : { ...r, hands: 'R', max: 2 };
    return { title: E.barsText(r.from, r.to) + (nr.hands === 'R' && r.hands === 'B' ? ', right hand' : ' with the timeline'), text: 'Learn mode, two runs, then this block goes on', runs: [nr] };
  }
  return null;
}
function prereqGo() {
  const ses = S.ses, b = ses.blocks[ses.block], p = prereqFor(b);
  S.sheet = null; paintSheet();
  if (!p) return;
  const was = b.adj;
  b.adj = 'Prerequisite: ' + p.title;
  collectRun(b);
  b.runs.splice(b.ri + 1, 0, ...p.runs, { ...b.run, adj: was });
  ses.bEnd = Math.max(ses.bEnd, performance.now() + 120000);
  b.ri++; b.run = b.runs[b.ri];
  toast('2 min on ' + p.title + ', then back');
  runStart(b.run);
}
// What a run produced so far: { n (independent tries, or runs), ok (good ones), u (unit, E.UNIT) }; null = nothing to read.
function runTally(r) {
  if (!r || r.void) return null; // void: stopped while the app was away, counted nowhere
  const own = (rs) => rs.filter((x) => !x.again && !(x.dep && x.dep.length));
  if (r.type === 'round' && S.round && S.round.sesRun === r) { const o = own(S.round.results); return { n: o.length, ok: o.filter((x) => x.first).length, u: 'first' }; }
  if (r.type === 'read' && S.read && S.read.sesRun === r) { const o = own(S.read.results); return { n: o.length, ok: o.filter((x) => x.first).length, u: 'first' }; }
  if (r.type === 'song' && S.sp && S.sp.sesRun === r) return { n: (S.sp.runs || 0) - r.r0, ok: (S.sp.cleans || 0) - r.c0, u: 'clean' };
  if (r.type === 'guide') return r.tally || null;
  return drillTally(r);
}
// Adds to the block what the running run gave since it was read last (r.cn / r.cok = what is in the block already):
// a block that goes on after "+2 min" is read again at its end and nothing is counted twice.
function collectRun(b) {
  const r = b.run, d = runTally(r);
  if (!d) return;
  b.n += d.n - (r.cn || 0); b.ok += d.ok - (r.cok || 0);
  r.cn = d.n; r.cok = d.ok;
  if (d.u !== 'first' && d.u !== 'clean' && d.n) b.u = b.u || d.u;
}
// What a drill run that is not a task round, Read notes or a song gave so far: { n, ok, u } (u = unit, E.UNIT), else null.
function drillTally(r) {
  if (r.type === 'feel' && S.feel && S.feel.sesRun === r) return { n: S.feel.res.length, ok: S.feel.res.filter((x) => x.ok).length, u: 'found' };
  if (r.type === 'beat' && S.beat && S.beat.sesRun === r) { const ch = S.beat.marks.slice(1).filter(Boolean); return { n: S.beat.hint ? 0 : ch.length, ok: S.beat.hint ? 0 : ch.filter((m) => m.k === 'ok').length, u: 'beat' }; }
  if (r.type === 'pattern' && S.rr && S.rr.sesRun === r) return { n: r.res ? 1 : 0, ok: r.res && r.res.pass ? 1 : 0, u: 'pass' };
  if (r.type === 'rc' && S.rc && S.rc.sesRun === r) return { n: r.res ? 1 : 0, ok: r.res && r.res.pass ? 1 : 0, u: 'pass' };
  if (r.type === 'shift' && S.sh && S.sh.sesRun === r) return { n: S.sh.res.length, ok: S.sh.res.filter((x) => x.ok).length, u: 'moves' };
  if (r.type === 'moves' && S.mv && S.mv.sesRun === r) return { n: S.mv.res.length, ok: S.mv.res.filter((x) => x.ok).length, u: S.mv.grp ? 'groups' : 'found' };
  if (r.type === 'keys' && S.kc && S.kc.sesRun === r) return { n: S.kc.res.length, ok: S.kc.res.filter((x) => !x.dep.length && x.first).length, u: 'first' }; // a shown key is played (n) but never a first try
  if (r.type === 'chfeel' && S.cf && S.cf.sesRun === r) return { n: S.cf.res.length, ok: S.cf.res.filter((x) => x.ok).length, u: 'landed' };
  if (r.type === 'sread' && S.sr && S.sr.sesRun === r) { const o = srOwn(S.sr); return { n: o.length, ok: o.filter((x) => x.ok).length, u: 'first' }; }
  if (r.type === 'readp' && S.rp2 && S.rp2.sesRun === r) { const o = S.rp2.res.filter((x) => !x.again && !(x.dep && x.dep.length)); return { n: o.length, ok: o.filter((x) => x.first).length, u: 'first' }; }
  return null;
}
// In a session a drill run that ended by itself goes on to the next run; its own result screen is skipped and one
// line says how it went (as task rounds in a session, which go on without their summary).
const sesOwn = (o) => !!(S.ses.on && !S.ses.wait && o && o.sesRun && S.ses.blocks[S.ses.block] && S.ses.blocks[S.ses.block].run === o.sesRun);
function sesDrillDone(line) { if (line) toast(line); sesBlockDone(); }
function stopActivity() {
  if (S.round) clearTimeout(S.round.tm);
  if (S.read) clearTimeout(S.read.tm);
  if (S.screen === 'feel' && S.feel && !S.feel.finished) feelPause();
  if (S.screen === 'beat' && S.beat && !S.beat.done) { beatStop(); S.beat.done = true; pmFree(S.beat); }
  if (S.screen === 'rhy' && S.rr && !S.rr.done) { rhyStop(); S.rr.done = true; } // a run cut short is not stored
  if (S.screen === 'rcx' && S.rc && S.rc.st !== 'done') { rcHush(); S.rc.st = 'stopped'; }
  if (S.screen === 'shift' && S.sh && !S.sh.finished) { shStop(); S.sh.finished = true; }
  if (S.screen === 'moves' && S.mv && !S.mv.finished) { mvStop(); S.mv.finished = true; }
  if (S.screen === 'keys' && S.kc && !S.kc.finished) { clearTimeout(kcTm); S.kc.finished = true; }
  if (S.screen === 'chfeel' && S.cf && !S.cf.finished) { cfStop(); S.cf.finished = true; }
  if (S.screen === 'readp' && S.rp2 && !S.rp2.finished) { clearTimeout(S.rp2.tm); S.rp2.finished = true; }
  if (S.screen === 'sread' && S.sr && !S.sr.finished) { clearTimeout(S.sr.tm); S.sr.finished = true; }
  if (S.screen === 'srintro' && S.sri && !S.sri.finished) S.sri.finished = true;
  if (S.screen === 'song' && S.sp) { abandon('left'); clearTimeout(S.sp.tm); stopListen(); appStop(S.sp); metro(false); S.sp.rs = 'idle'; S.sp.T = null; if (S.sp.pm) { S.sp.pm = false; pm.stop(); } }
}
function sesGo(i) {
  const ses = S.ses;
  S.sheet = null;
  clearTimeout(ses.moveTm);
  if (i >= ses.blocks.length) { sesEnd(true); return; }
  if (i > 0 && !ses.replanned && ses.blocks[0].p.part === 'cold') { // the check decides the rest: failed checks land in this session
    ses.replanned = true;
    ses.changes.push(...syncSk(true));
    // the piece stays the one the plan promised, whatever piece the check played
    try { const g = genSession(ses.gen.min, ses.blocks[0].p, ses.gen.song); ses.gen = g; setBlocks(g.parts, 1); } catch (err) { addLog('plan: ' + err.message); }
    if (i >= ses.blocks.length) { sesEnd(true); return; }
  }
  freeReplan(i);
  ses.block = i; ses.over = false; ses.wait = false; ses.last = performance.now();
  const b = ses.blocks[i];
  if (!b.runs.length) { sesGo(i + 1); return; }
  ses.bEnd = performance.now() + b.min * 60000 + (b.bonus || 0);
  const rec = b.p.skill && (data.skills || {})[b.p.skill];
  b.done0 = !!(rec && 'PR'.includes(rec.s) && !rec.fail); // its series stood before this block: nothing to wait for
  b.ri = 0; b.run = b.runs[0];
  runStart(b.run);
  paintSesTime();
}
// The closing play-through is planned again when the block before it ends (the sheet names its bars) and when it starts: with the bars the piece block really worked on
// today (it may have moved on from the step of the plan) and with what is clean from memory by now.
function freeReplan(i) {
  const ses = S.ses, b = ses.blocks[i];
  if (!b || b.p.part !== 'free') return;
  const songs = allSongs(), song = songs.find((x) => x.id === b.p.song), pb = ses.blocks.slice(0, i).reverse().find((x) => x.p.part === 'piece' && x.p.song === b.p.song);
  if (!song || !pb) return;
  const ok = pb.steps.filter((x) => x.ok), ref = ok[ok.length - 1] || pb.steps[pb.steps.length - 1] || pb.p;
  let from = ref.from, to = ref.to;
  // the other bars played clean today with the same hands join in while they touch (bar 1, then bar 2 = bars 1–2)
  for (let grown = true; grown;) { grown = false; for (const x of ok) if (x.hands === ref.hands && x.from <= to && x.to >= from && (x.from < from || x.to > to)) { from = Math.min(from, x.from); to = Math.max(to, x.to); grown = true; } }
  let p = null;
  try { p = E.freePart(song, planProg(), { from, to, hands: ref.hands }, { drills: SES_DRILLS, min: b.p.min, now: Date.now(), tzMin: tzNow() }); } catch (err) { addLog('plan: ' + err.message); }
  if (!p) return;
  Object.assign(b, E.planRows({ parts: [p] }, { songs, data })[0], { p, runs: E.partRuns(p, { data, songs, prog }) });
}
// A run of the block ended by itself (a round, a By feel round, the song runs it was given): the next run, another
// series while the block has time, or the sheet between blocks.
function sesRunDone() {
  const ses = S.ses, b = ses.blocks[ses.block];
  if (!ses.on || ses.wait) return;
  // a lesson's rhythm on one key (0.30.0): its pass moves the ladder; not passed, the same pattern again (up to the step's limit)
  if (b.lad && b.run && b.run.type === 'pattern' && b.run.lad && !b.run.judged) {
    const r = b.run;
    r.judged = true;
    const ok = !!(r.res && r.res.pass);
    if (ladMove(b, r, [{ ok }])) return;
    if (!b.lad.st.end) { runStart(r); return; }
    return;
  }
  if (sesWatch()) return; // a sheet asks first; closing it moves on
  // a drill that ends by itself is judged here: its series passed = the block may close; two failed runs = slower;
  // six runs of the same = enough
  const res = drillResult(b);
  collectRun(b);
  if (res && ((res.ok && seriesDone(b)) || drillAdapt(b, res))) return;
  if (ses.over && !b.lad) { sesBlockDone(false, 'time'); return; } // over its minutes: the run that ended is the natural end
  if (b.ri + 1 < b.runs.length) { b.ri++; b.run = b.runs[b.ri]; if (b.run.adj !== undefined) b.adj = b.run.adj; runStart(b.run); return; }
  if (b.p.part === 'tech' && ses.bEnd - performance.now() > 45000) { // time left: another series of the same skill
    const more = E.partRuns(b.p, { data, songs: planSongs(), prog });
    if (more.length) { b.runs.push(...more); b.ri++; b.run = b.runs[b.ri]; runStart(b.run); return; }
  }
  sesBlockDone(false, 'tasks');
}
const runOver = () => {
  const r = S.ses.blocks[S.ses.block].run;
  return !!r && ((r.type === 'round' && S.round && S.round.sesRun === r && S.round.finished) || (r.type === 'read' && S.read && S.read.sesRun === r && S.read.finished)
    || (r.type === 'feel' && S.feel && S.feel.sesRun === r && S.feel.finished) || (r.type === 'song' && !!r.max && S.sp && S.sp.sesRun === r && (S.sp.runs || 0) - r.r0 >= r.max)
    || (r.type === 'beat' && S.beat && S.beat.sesRun === r && S.beat.done) || (r.type === 'pattern' && S.rr && S.rr.sesRun === r && S.rr.done) || (r.type === 'rc' && S.rc && S.rc.sesRun === r && S.rc.st === 'done')
    || (r.type === 'shift' && S.sh && S.sh.sesRun === r && S.sh.finished) || (r.type === 'readp' && S.rp2 && S.rp2.sesRun === r && S.rp2.finished) || (r.type === 'sread' && S.sr && S.sr.sesRun === r && S.sr.finished)
    || (r.type === 'moves' && S.mv && S.mv.sesRun === r && S.mv.finished) || (r.type === 'chfeel' && ((S.cf && S.cf.sesRun === r && S.cf.finished) || r.void))
    || (r.type === 'keys' && S.kc && S.kc.sesRun === r && S.kc.finished));
};
// The block is over (time is up, its runs ran out, or Next was pressed): keep its result and offer the next block.
function sesBlockDone(manual = false, why = '') {
  const ses = S.ses;
  if (!ses.on || ses.wait) return;
  if (!manual && !why && !sesActive()) return; // a drill of his own asked, not the session's
  if (!manual && !why && !ses.over && runOver()) { sesRunDone(); return; } // a round ended inside a block that goes on
  const b = ses.blocks[ses.block];
  if (G && !G.over && G.sesRun && b.runs.includes(G.sesRun)) { G.sesRun.ending = true; gdStop('choice', true); } // Next / Finish on the strip ends the piece block's sitting
  ses.why = why || (ses.over ? 'time' : manual ? 'next' : 'tasks');
  ses.wait = true;
  clearTimeout(ses.moveTm);
  collectRun(b);
  b.closed = b.closed || (ses.why === 'early' ? 'early' : '');
  stopActivity();
  ses.changes.push(...syncSk(true));
  sesStore(false);
  saveData();
  if (ses.block >= ses.blocks.length - 1 && manual) { sesEnd(true); return; } // Finish pressed
  freeReplan(ses.block + 1); // the sheet names the bars the play-through will really open
  S.sheet = 'lesnext';
  paintSheet();
}
// "Keep going" on the sheet between blocks (0.26.0, replaces +2 / +5 min): the same block goes on until its next natural
// end (the next round or run that ends, the next lesson step); the clock keeps counting over its planned minutes. A
// piece lesson that was done starts the next lesson of the piece.
function sesMore() {
  const ses = S.ses;
  if (!ses.on) return;
  const b = ses.blocks[ses.block];
  S.sheet = null; paintSheet();
  if (!ses.wait) { sesCarryOn(); return; } // the early-close sheet: keep going
  ses.wait = false;
  b.closed = '';
  paintSesTime();
  if (b.lad) {
    if (b.lad.st.end) { const L = ladNext(b); if (!L) { sesBlockDone(false, 'tasks'); return; } b.lad = { L, st: E.ladderStart(), pend: false, prev: [...(b.lad.prev || []), b.lad] }; }
    const nr = ladRunObj(b);
    if (!nr) { sesBlockDone(false, 'tasks'); return; }
    b.runs.push(nr); b.ri = b.runs.length - 1; b.run = nr; runStart(nr); paintSesStrip(); return;
  }
  const r = b.run;
  const finished = !r || runOver() || (r.type === 'song' && r.max);
  if (finished) { const more = b.p.part === 'tech' || b.p.part === 'cold' || b.p.part === 'check' ? E.partRuns(b.p, { data, songs: planSongs(), prog }).map((x) => ({ ...x, max: undefined })) : [{ ...r, max: undefined }]; b.runs.push(...more); b.ri++; b.run = b.runs[b.ri]; runStart(b.run); return; }
  // the run goes on where it stopped (collectRun adds only what is new)
  if (r.type === 'song' && !(S.sp && S.sp.sesRun === r)) runStart(r); // the song screen went to another piece meanwhile
  else show(r.type === 'song' ? 'song' : S.screen);
}

/* ---------- piece lesson ladder (0.26.0): listen, remind, new bars, from memory, join, from the start ----------
   The plan "Fix abrupt song block in lessons", approved by Viktor 2026-12-11 1:07 PM ET ("Да: лесенка в сессии +
   урок"): the piece block of a session (and Today's "Lesson: <piece>") runs a ladder (js/engine/ladder.js). piece.js
   judges what is learned; the ladder gives the order and the rules inside a step: two misses in a row from memory =
   one run with the notes, then from memory again; three misses with the notes = the worst bar or one hand until two
   clean; never other bars; 8 runs of a step without passing = From the start. No step-back or prerequisite sheets. */
const ladSong = (b) => allSongs().find((x) => x.id === b.p.song) || findSong(b.p.song);
const ladBlock = () => { const ses = S.ses, b = ses.on && ses.blocks[ses.block]; return b && b.lad ? b : null; };
// The run of the ladder's current step: a song run of the block (listen = the song screen in Learn that plays the bars).
function ladRunObj(b) {
  const L = b.lad.L, x = E.ladderRun(L, b.lad.st);
  if (!x) return null;
  // the rhythm of the bars on one key (0.30.0, a front lesson's rhythm part): a Rhythm patterns run of the piece's bar rhythm
  if (x.mode === 'key') return { type: 'pattern', pat: x.pat.id, p: x.pat, from: x.from, to: x.to, hands: x.hands, mode: 'key', lad: true, step: x.step, sub: '' };
  const r = { type: 'song', song: b.p.song, from: x.from, to: x.to, hands: x.hands, mode: x.mode === 'listen' ? 'notes' : E.SONG_MODE[x.mode] || 'notes', hide: !!x.hide, metro: x.mode === 'r', lad: true, step: x.step, sub: x.sub || '', ...(x.tempo ? { tempo: x.tempo } : {}), ...(x.mode === 'listen' ? { listen: true } : {}) };
  if (x.step === 'start' && !x.sub) {
    const song = ladSong(b), sr = song && E.startRange(song, planProg(), L);
    if (sr) {
      Object.assign(r, { from: sr.from, to: sr.to, mode: E.SONG_MODE[sr.mode], hide: true, hands: sr.mode === 'p' ? E.finalHands(song) : r.hands });
      const s = L.steps[b.lad.st.i];
      if (s) s.sub = E.ladBars(sr.from, sr.to) + (sr.mode === 'n' ? ' with the notes, names hidden' : sr.mode === 'p' ? ', without stops' : ''); // the card and the record name the bars it really plays
    }
  }
  return r;
}
// The next lesson of the piece (Keep going after a lesson ended).
function ladNext(b) {
  const song = ladSong(b);
  try { return song ? E.pieceLesson(song, planProg(), { now: Date.now(), tzMin: tzNow(), pat: data.pat || {} }) : null; } catch (err) { addLog('lesson: ' + err.message); return null; }
}
const sameRun = (a, c) => !!a && !!c && a.from === c.from && a.to === c.to && a.hands === c.hands && a.mode === c.mode && !!a.listen === !!c.listen && !!a.hide === !!c.hide;
// New results of a ladder run: the ladder moves (ladderAfter), the next run starts when it is another one.
function ladMove(b, r, fresh) {
  const lad = b.lad, L = lad.L, song = ladSong(b);
  if (lad.st.end) return false;
  let out = null, passed = false;
  for (const f of fresh) {
    if (lad.st.end) break;
    out = E.ladderAfter(L, lad.st, { ok: !!f.ok, help: !!f.help }, song ? E.pieceFacts(song, planProg()) : null);
    lad.st = out.st;
    if (out.passed) { passed = true; if (S.ses.over && !lad.st.end) lad.st = E.ladderToStart(L, lad.st); } // over its minutes: after this step, From the start
  }
  if (!out) return false;
  const s = L.steps[lad.st.i];
  const was = L.steps[(lad.st.skipped || []).slice(-1)[0]];
  if (lad.st.many && was && was.max) { delete lad.st.many; toast(was.title + ': enough for today, it comes back next lesson'); }
  else if (lad.st.many) { delete lad.st.many; lad.tired = true; toast('Enough for today, next time from here · From the start'); }
  else if (out.toast) toast(out.toast);
  else if (passed && s) toast('Step done · next: ' + s.title + ', ' + s.sub);
  paintSesStrip();
  if (lad.st.end) { // the lesson is over: its last run stays on screen a moment
    lad.pend = true;
    clearTimeout(S.ses.moveTm);
    S.ses.moveTm = setTimeout(() => { lad.pend = false; if (S.ses.on && S.ses.blocks[S.ses.block] === b && !S.ses.wait && !ladGoOn(b)) ladDone(b); }, 1800);
    if (S.sp) paintSong();
    return true;
  }
  const nr = ladRunObj(b);
  if (!nr || sameRun(nr, r)) { if (S.sp) paintSong(); return false; } // the same bars again: the run restarts as it does
  collectRun(b);
  b.runs.splice(b.ri + 1, 0, nr);
  b.ri++; b.run = nr;
  lad.pend = true; // keys wait for the next run (sesHold)
  if (S.sp && S.sp.sesRun === r) paintSong();
  clearTimeout(S.ses.moveTm);
  S.ses.moveTm = setTimeout(() => { lad.pend = false; if (S.ses.on && S.ses.blocks[S.ses.block] === b && b.run === nr && !S.ses.wait && !S.sheet) runStart(nr); }, r.listen ? 300 : 1400);
  return true;
}
// A lesson that ended well before the block's planned minutes (2 min or more left): the next lesson of the piece
// starts by itself, as a teacher goes on to the next bars (at most 4 lessons in one block, never the same goal twice, none after "Enough for today").
const LAD_MORE_MS = 120000;
function ladGoOn(b) {
  const ses = S.ses, prev = b.lad.prev || [];
  if (ses.over || b.lad.tired || ses.bEnd - performance.now() < LAD_MORE_MS || prev.length >= 3) return false; // "Enough for today" ends the block
  const L = ladNext(b);
  if (!L || L.goal === b.lad.L.goal || prev.some((x) => x.L.goal === L.goal)) return false;
  b.lad = { L, st: E.ladderStart(), pend: false, prev: [...prev, b.lad] };
  const nr = ladRunObj(b);
  if (!nr) return false;
  collectRun(b);
  b.runs.push(nr); b.ri = b.runs.length - 1; b.run = nr;
  toast('Lesson done · next lesson: ' + L.goal.replace(/^Today: /, ''));
  paintSesStrip();
  runStart(nr);
  return true;
}
// The lesson ended with From the start: the session's last block ends the session, else the sheet between blocks.
function ladDone(b) {
  const ses = S.ses;
  b.closed = '';
  if (ses.block >= ses.blocks.length - 1) { collectRun(b); sesEnd(true); return; }
  sesBlockDone(false, 'tasks');
}
// Listen step: the song screen plays the bars at his tempo with the keys lit; it moves on when the playback ends.
function ladListenGo(r, tries = 0) {
  const b = ladBlock();
  if (!b || b.run !== r) return;
  if (S.screen !== 'song' || !S.sp || S.sp.sesRun !== r || !kb) { if (tries < 30) setTimeout(() => ladListenGo(r, tries + 1), 120); return; }
  startListen(() => ladListenEnd(r));
  paintSong();
}
function ladListenEnd(r) {
  const b = ladBlock();
  if (!b || b.run !== r || b.lad.pend) return;
  ladMove(b, r, [{ ok: true }]);
}
// Buttons of the Listen step: Play again / I remember · skip.
function ladAct(x) {
  const b = ladBlock();
  if (x === 'back') { if (b && b.run && !b.lad.pend) { runStart(b.run); paintSesStrip(); } return; } // back to the step's bars (0.40.3)
  if (!b || !b.run || !b.run.listen) return;
  if (x === 'again') { startListen(() => ladListenEnd(b.run)); paintSong(); return; }
  if (x === 'skip') { stopListen(); ladMove(b, b.run, [{ ok: true }]); }
}
// What the song screen's ladder card shows (vSong x.ladder), or null outside a lesson run.
function ladInfo() {
  const b = ladBlock();
  if (!b || !S.sp || !b.runs.includes(S.sp.sesRun)) return null;
  const L = b.lad.L, st = b.lad.st, s = L.steps[st.i] || L.steps[L.steps.length - 1], n = L.steps.indexOf(s) + 1;
  const sub = st.sub === 'notes' ? 'once with the notes' : st.sub === 'hard' && st.hard ? E.ladBars(st.hard.from, st.hard.to) + (st.hard.hands !== s.hands ? ', ' + ({ R: 'right hand', L: 'left hand', B: 'both hands' })[st.hard.hands] : '') + ' with the notes' : '';
  const warn = st.sub === 'notes' ? 'Two misses in a row from memory: one run with the notes, then from memory again. Same bars, nothing else changes.'
    : st.sub === 'hard' ? 'Three misses with the notes: this part alone until two clean in a row, then ' + E.ladBars(s.from, s.to) + ' again.'
      : S.ses.over && s.id !== 'start' ? 'Planned time is up: this step finishes, then From the start.' : '';
  const r = b.run || {};
  // 0.40.3: the screen went to other bars or another mode (the map, a result button, a phrase): the card says so and
  // offers the way back, so the step it names is never mistaken for the bars on screen (Viktor's screenshot 2026-12-13:
  // "2 · Review: bars 1–4" over bars 17–20)
  const P = S.sp, away = !st.end && !b.lad.pend && r.type === 'song' && offBlock(P);
  const off = away ? 'On screen: ' + E.ladBars(P.from, P.to).replace(/^B/, 'b') + (smode() === 'recall' ? ' from memory' : smode() === 'notes' ? ' with notes' : smode() === 'rhythm' ? ' in rhythm' : ', play-through') + ', not this step. Runs here do not move the lesson.' : '';
  return { off, rows: E.ladderRows(L, st), n, title: s.title + ': ' + (s.id === 'new' ? E.ladBars(s.from, s.to) + ' with notes' : s.id === 'join' ? E.ladBars(s.from, s.to) + ' in one go, from memory' : s.id === 'remind' && !st.warm && s.warm ? E.ladBars(s.from, s.to) : s.id === 'start' ? E.ladBars(r.from ?? s.from, r.to ?? s.to) : s.sub),
    sub, count: st.end ? 'Lesson done' : E.ladderCount(L, st), why: s.why, warn, listen: !!r.listen && !st.end, goal: L.goal, open: !!cfg.song.ladOpen, ctl: !!cfg.song.lesCtl };
}
// Early close: the minutes left go to the next block.
function sesEarlyNext() {
  const ses = S.ses, b = ses.blocks[ses.block], nx = ses.blocks[ses.block + 1];
  if (nx && nx.p.part !== 'free') nx.bonus = (nx.bonus || 0) + Math.max(0, ses.bEnd - performance.now());
  b.closed = 'early';
  collectRun(b);
  stopActivity();
  ses.changes.push(...syncSk(true));
  sesStore(false);
  saveData();
  S.sheet = null; paintSheet();
  if (nx) sesGo(ses.block + 1); else sesEnd(true);
}
// "Skip this block" on the prerequisite sheet.
function sesSkip() {
  const ses = S.ses, b = ses.blocks[ses.block];
  collectRun(b);
  stopActivity();
  ses.changes.push(...syncSk(true));
  sesStore(false);
  saveData();
  S.sheet = null; paintSheet();
  sesGo(ses.block + 1);
}
// A sheet from inside the block was closed without a change: the drill goes on (or its finished run moves on).
function sesResume() {
  S.sheet = null; paintSheet();
  if (!S.ses.on || S.ses.wait) return;
  sesCarryOn();
}
// The drill a sheet interrupted picks up where it was (the sheet cleared its own timer to the next task); a run that
// had ended moves on to the next one.
function sesCarryOn() {
  if (runOver()) { sesRunDone(); return; }
  if (S.screen === 'feel' && S.feel && S.feel.paused) feelResume();
  else if (S.screen === 'train' && S.round && (S.round.done || S.round.show)) nextTask();
  else if (S.screen === 'read' && S.read && (S.read.done || S.read.show)) readNext();
  else if (S.screen === 'readp' && S.rp2 && S.rp2.st === 'done') rp2Next();
}
// The record of the running session (history course 2: blocks, results), written after every block and at the end.
// Until the end it says done: false, so a reload or the app dropped in the background keeps what was played: in
// History, and in "done today" of the next plan. Returns { rec, gen, results }, or null when nothing was played yet.
function sesStore(done) {
  const ses = S.ses, hist = data.lessons || (data.lessons = []);
  const results = ses.blocks.map((x, i) => (i > ses.block ? {} : { ms: Math.round(x.ms), n: x.n, ok: x.ok, ...(x.u ? { u: x.u } : {}), ...(x.closed ? { closed: x.closed } : {}) }));
  const at = hist.findIndex((x) => x && x.course === 2 && x.t === ses.t0);
  if (!results.some((r) => r.n || r.ms > 20000)) { if (at >= 0) hist.splice(at, 1); return null; }
  const gen = { ...ses.gen, t: ses.t0, parts: ses.blocks.map((x) => x.p) };
  const rec = E.sessionRecord(gen, results, Date.now());
  rec.done = !!done;
  rec.reached = ses.block + 1;
  rec.titles = ses.blocks.map((x) => x.title);
  // the piece lesson's ladder as it went (sesdone "Today's ladder", History)
  const lb = ses.blocks.find((x, i) => x.lad && i <= ses.block);
  const lrows = (x) => E.ladderRows(x.L, x.st).map((y) => ({ t: y.t, sub: y.sub, k: y.k === 'cur' && x.st.end ? 'done' : y.k }));
  if (lb) rec.ladder = { goal: lb.lad.L.goal, song: lb.p.song, rows: [...(lb.lad.prev || []), lb.lad].flatMap(lrows), done: !!lb.lad.st.end, lessons: (lb.lad.prev || []).length + 1 }; // lessons one after another in the block: all their steps
  if (at >= 0) hist[at] = rec; else hist.push(rec);
  return { rec, gen, results };
}
// The end of the session: its record with the three lines, and the summary.
function sesEnd(done) {
  const ses = S.ses;
  if (!ses.on) return;
  if (G && !G.over && G.sesRun) { G.sesRun.ending = true; gdStop('choice', true); } // its piece block's sitting ends with it (0.52.0)
  const b = ses.blocks[ses.block];
  if (b) collectRun(b);
  stopActivity();
  ses.on = false;
  clearInterval(sesTm);
  clearTimeout(ses.moveTm);
  S.sheet = null;
  // "Slower" in a block was for this session: the tempo he set in Songs comes back (unless it was changed again since)
  for (const [k, v] of Object.entries(ses.tempo0 || {})) if (cfg.song.tempo[k] === v.set) { if (v.was === undefined) delete cfg.song.tempo[k]; else cfg.song.tempo[k] = v.was; }
  S.lenOnce = 0;
  const changes = [...ses.changes, ...syncSk(true)];
  const st = sesStore(done);
  planCache = null;
  if (!st) { saveCfg(); saveData(); go('home'); return; } // ended before anything was played
  const { rec, gen, results } = st;
  let next = null;
  try { next = genSession(sesLen()); } catch (_) { /* summary without "next time" */ }
  rec.sum = E.sessionSummary(gen, results, { changes, next, songs: planSongs() });
  rec.moved = E.movedLines(changes).map(({ id, text }) => ({ id, text }));
  cfg.sesDone = rec.t;
  saveCfg();
  saveData();
  S.sesDone = { rec, fresh: true };
  go('sesdone');
}
// The session strip again in place (the piece block moved on to another step while its run stays on screen).
function paintSesStrip() {
  const el = appEl.querySelector('.ses2');
  if (!el || !S.ses.on) return;
  el.outerHTML = V.sesStrip(S.ses, S.screen === 'song' && S.sp ? S.sp.hands : null, { ladc: S.screen === 'song' && !!ladInfo() });
  paintSesTime();
}
function paintSesTime() {
  const el = $('sesT');
  if (!el || !S.ses.on) return;
  const d = S.ses.bEnd - performance.now(), left = Math.max(0, d), over = S.ses.over || d < 0, x = over ? Math.max(0, -d) : left;
  // over the planned minutes (0.26.0): +m:ss in the warning colour, Next block / Finish lights up; nothing is cut off
  el.textContent = (over ? '+' : '') + Math.floor(x / 60000) + ':' + String(Math.floor(x / 1000) % 60).padStart(2, '0');
  el.classList.toggle('low', !over && left < 30000);
  el.classList.toggle('over', over);
  const nb = $('sesNext');
  if (nb) nb.classList.toggle('ring', over);
}
// One line about a block for the sheets: "5 of 6 first try", "2 of 3 runs clean".
function sesLine(b) {
  const r = b.run, d = runTally(r);
  const n = b.n + (d ? d.n - (r.cn || 0) : 0), ok = b.ok + (d ? d.ok - (r.cok || 0) : 0);
  const song = r && r.type === 'song' && b.p.part !== 'cold';
  if (!n) return song || (r && (r.type === 'pattern' || r.type === 'rc')) ? 'No runs yet' : 'No answers yet';
  return ok + ' of ' + n + ' ' + E.unitText(song ? 'clean' : (d && d.u !== 'clean' && d.u) || b.u, n);
}
// Resume from Today: back to the drill screen of the running block, or the sheet between blocks.
function sesResumeGo() {
  const ses = S.ses;
  if (ses.wait) { show('home'); S.sheet = 'lesnext'; paintSheet(); return; }
  const r = ses.blocks[ses.block].run, mine = (o) => o && o.sesRun === r && !o.finished;
  const scr = !r ? '' : r.type === 'round' && mine(S.round) ? 'train' : r.type === 'read' && mine(S.read) ? 'read' : r.type === 'feel' && mine(S.feel) ? 'feel' : r.type === 'song' && S.sp && S.sp.sesRun === r ? 'song'
    : r.type === 'beat' && S.beat && S.beat.sesRun === r && !S.beat.done ? 'beat' : r.type === 'pattern' && S.rr && S.rr.sesRun === r && !S.rr.done ? 'rhy' : r.type === 'rc' && S.rc && S.rc.sesRun === r ? 'rcx' : r.type === 'shift' && mine(S.sh) ? 'shift' : r.type === 'readp' && mine(S.rp2) ? 'readp' : r.type === 'sread' && mine(S.sri) ? 'srintro' : r.type === 'sread' && mine(S.sr) ? 'sread'
    : r.type === 'moves' && mine(S.mv) ? 'moves' : r.type === 'chfeel' && mine(S.cf) ? 'chfeel' : r.type === 'keys' && mine(S.kc) ? 'keys' : '';
  if (scr) go(scr); else if (r && runOver()) sesRunDone(); else if (r) runStart(r); else sesGo(ses.block);
}
// Outside a session: the piece's next step, or a skill's drill from the map.
function pieceGo() {
  const c = E.pieceCard(todayPlan(), { songs: planSongs(), prog: planProg() });
  if (!c) { go('songs'); return; }
  const p = c.part;
  openSong(p.song, null, p.hands, { from: p.from, to: p.to, mode: E.SONG_MODE[p.mode] || 'notes', hide: !!p.hide, metro: p.mode === 'r' });
}
function skillGo(id) {
  const s = E.skillOf(id), d = s && E.drillFor(s, SES_DRILLS);
  const runs = d ? E.drillRuns(s, d, { data, songs: planSongs(), prog }) : [];
  S.sheet = null; paintSheet();
  if (!runs.length) { toast('Nothing in the app trains this yet'); return; }
  runStart(runs[0]);
}

/* warm-up library: Listen plays a pattern at 80 % of its tempo */
function stopPreview() {
  if (!S.pv) return;
  S.pv.tms.forEach(clearTimeout);
  S.pv = null;
  if (actx && actx.state === 'running') { actx.close(); actx = null; }
}
function preview(id) {
  const was = S.pv && S.pv.id;
  stopPreview();
  const s = allSongs().find((x) => x.id === id);
  if (s && was !== id) {
    const spb = 60 / (s.bpm * 0.8), viaMidi = !!(S.midi.outputId && S.midi.outputs.find((x) => x.id === S.midi.outputId && x.connected));
    let a0 = 0;
    try { a0 = audio().currentTime + 0.08; } catch (_) { if (!viaMidi) { toast('No sound output available'); return; } }
    const tms = [];
    for (const n of s.notes) {
      if (viaMidi) tms.push(setTimeout(() => midi.sendNote(n.m, n.d * spb * 950, 70), n.t * spb * 1000 + 80));
      else tone(n.m, a0 + n.t * spb, n.d * spb * 1.3, n.h === 'L' ? 0.14 : 0.18);
    }
    tms.push(setTimeout(() => { S.pv = null; if (S.screen === 'warmups') show('warmups'); }, E.songEnd(s) * spb * 1000 + 600));
    S.pv = { id, tms };
  }
  if (S.screen === 'warmups') show('warmups');
}

/* ---------- songs ---------- */
// Four modes (0.16.0, redesign stage 2): Learn (cfg mode 'notes': the next note waits), Recall (from memory, the same wait
// engine with nothing on screen; a Hint or Listen makes the run not count), Rhythm (the line moves, graded) and
// Performance (blank, does not wait or stop; first try of the day counts). The path through a piece is piece.js nextStep.
const tid = (s) => s.base || s.id; // the tempo is per piece, shared by its left-hand patterns
const tempoPct = (s) => cfg.song.tempo[tid(s)] || 60;
const setTempo = (s, v) => { cfg.song.tempo[tid(s)] = v; };
// bpm typed or stepped by hand (0.25.1): stored as % of the piece's tempo (2 decimals), so 160 on Shchedryk = 133.33 %
const setBpm = (s, b) => setTempo(s, Math.round((Math.max(SV.BPM_MIN, Math.min(SV.BPM_MAX, Math.round(b))) * 10000) / s.bpm) / 100);
// Left-hand patterns (0.20.0): runs of the right hand alone go to the piece, the rest to the pattern (E.progId); every
// reader sees the merged view E.patProg (the same prog for a song without patterns).
const PV = (s) => E.patProg(prog, s);
const pidOf = (P) => E.progId(P.song, P.hands);
const songBpm = (s) => (s.bpm * tempoPct(s)) / 100;
const beatMsOf = (s) => 60000 / songBpm(s); // ms per beat at the chosen tempo
const perBarOf = () => Math.round(sbars()[S.sp.from].len);
const sbars = () => E.bars(S.sp.song);
// Screen piano on the song screen (0.36.0, Viktor 2026-12-13 "убери или флажок сделай скрыть пианино виртуальное"):
// Hide / Show remembered in cfg.song.kbOff (the player's own, also in sessions). Only with a piano connected: without one
// the screen keys are the only way to play, so they stay.
const kbOff = () => !!cfg.song.kbOff && V.midiOk(S.midi);
const SC = () => (S.sp && S.sp.o) || cfg.song; // song settings in force: the session's own, or the player's
// Keep Going (W1 B): Rhythm / Performance runs where the clock never stops and one slip is one event (timing.js o.kg).
// The switch is cfg.song.kg (off by default in free Rhythm / Perform); a caller (Guided Learning) passes openSong o.kg.
const kgOn = (P = S.sp) => !!(P && SC().kg && (smode() === 'rhythm' || smode() === 'perf'));
const metroWant = () => !!SC().metro || kgOn(); // Keep Going: the click never stops
const finH = (s) => s.fin || E.finalHands(s); // final hands of a piece; a scale: the hand it is played with (song.fin, as piece.js)
const scored = (s) => (!s.warm || !!s.scale) && !s.drill; // warm-ups and lesson drills are not scored: Learn and Rhythm only; scales (0.24.0) go the Songs path (Learn, Rhythm, Performance)
const smode = () => { const m = SC().mode, P = S.sp; if (P && !scored(P.song) && (m === 'recall' || m === 'perf')) return 'notes'; return m === 'recall' || m === 'rhythm' || m === 'perf' ? m : 'notes'; };
const timed = () => smode() === 'rhythm' || smode() === 'perf'; // the line moves (timing.js); else the next note waits (matcher)
// The box of the song screen per mode (0.26.0): Learn staff | tl, Recall staff | blank, Rhythm staff | tl | blank; Performance 'perf' (blank, unchanged)
const sview = () => { const c = SC(), m = smode(); if (m === 'notes') return c.lview === 'tl' ? 'tl' : 'staff'; if (m === 'recall') return fadeId() !== 'off' ? 'staff' : c.cview === 'blank' ? 'blank' : 'staff'; if (m === 'rhythm') return c.view === 'blank' || c.view === 'tl' ? c.view : 'staff'; return 'perf'; };
const MODE_CODE = { notes: 'n', recall: 'c', rhythm: 'r', perf: 'p' };
// Memory modes of Recall (0.57.0, thread F, plan "Guided learning", approved 2026-12-16). Help on the staff: Notes | Heads |
// First notes | None (cfg.song.fade; absent = None = Recall as before). A try with notes on the screen is practice: it is kept
// with hint 1 and never counts as from memory. cfg.song.fadeAuto: a clean try moves one level toward None, a failed one back.
// cfg.song.rstart: 'start' (the first bar) | 'random' (a bar of the range, a window run: logged only) | 'lead' (the same,
// the app plays the bar before first). The next left-hand position (previewAt) shows in the last beat before a seam.
const fadeId = () => { const f = SC().fade; return smode() === 'recall' && E.FADE_IDS.includes(f) ? f : 'off'; };
const memInfo = (P) => smode() !== 'recall' || !scored(P.song) || P.o || S.ses.on ? null : { fade: fadeId(), auto: !!SC().fadeAuto, start: ['random', 'lead'].includes(SC().rstart) ? SC().rstart : 'start', canStart: !S.ses.on && !P.o && !P.loop && !P.drill && !P.join && (!P.win || !!P.mst) && E.startBars(P.song, E.bars(P.song), P.from, P.to, P.hands).length > 0, line: memLine() };
// the slot above the staff for the next left-hand position: only where it can show (Learn and Rhythm on the staff, a left hand to move)
const nxSlot = (P) => (smode() === 'notes' || smode() === 'rhythm') && sview() === 'staff' && P.hands !== 'R' && scored(P.song) && P.song.notes.some((n) => n.h === 'L');
const memLine = () => E.fadeOf(fadeId()).line + (SC().fadeAuto ? ' · fades by itself' : '');
const barAt = (beat) => { const bs = sbars(); const i = bs.findIndex((b) => beat < b.t + b.len - 1e-6); return i < 0 ? bs.length - 1 : i; };
const running = (P) => P.rs === 'run';
const armed = (P) => P.rs === 'wait' || P.rs === 'click'; // 'wait' = the line waits for the first note; 'click' = the click runs, come in on any click
// Delay between the click you hear and the key the app gets (tap calibration, per device); before a calibration the
// audio output latency is the guess.
const latMs = () => (cfg.lat && cfg.lat.ms != null ? { ms: cfg.lat.ms, guess: false } : { ms: S.latGuess || 0, guess: true });
const latGuess = () => { if (actx && !S.latGuess) S.latGuess = Math.round(((actx.outputLatency || 0) + (actx.baseLatency || 0)) * 1000); };
const hesc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- Guided Learning (0.52.0, plan "Guided learning", thread E) ----------
   Viktor 2026-12-16 "Как советуешь. Запускай все": Start Learning replaces the Lesson button; three sitting types
   (Normal / Light / Song only); a wrong key waits only on the first passes of a new fragment and in Memory.
   One sitting = blocks planned one at a time by guide.js (guideNext), each played on the song screen as steps
   (guiderun.js blockSteps). A counted run of the step (a Hint run and a Restart count neither way, as in lessons) goes
   to stepAfter: pass = next step, end = next block, offer = one line with one tap. The clock counts only while the song
   screen of the sitting is open, the app is in front and nothing is paused. Every finished block goes to
   data.guide[songId] (guideRecord), so the next sitting of the day reads it. Today's piece block runs the same sitting
   (run type 'guide', the session's block minutes, type Song only). */
let G = null;
let gdTm = 0;
const GD_HOLD = 1300;
const gdSong = () => (G ? findSong(G.song) : null);
const gdOn = () => !!(G && !G.over);
const gdCfg = () => cfg.guide || (cfg.guide = { len: 30, type: 'normal' });
function gdCtx(id, guide) {
  const song = findSong(id);
  return E.guideContext(song, prog.log || [], { now: Date.now(), tz: tzNow(), guide: guide || ((data.guide || {})[id]) || {}, lhm: ((((data.lhm || {}).s || {})[id]) || {}).log }); // lhm: the left hand memory asks feed the memory measure (thread F)
}
// The planner has a block for this piece now (a session's piece block runs a sitting only then).
function gdCan(id, minutes) {
  try { return !!E.guideNext(gdCtx(id), { minutes, type: 'song', now: Date.now(), start: Date.now(), done: [] }); } catch (err) { addLog('guide: ' + err.message); return false; }
}
const gdSit = () => ({ minutes: G.minutes, type: G.type, start: Date.now() - G.ms, now: Date.now(), done: G.done });
// The start screen of a piece (song screen "Start Learning", Songs list, Today's piece card).
function gdOpen(id) {
  const s = findSong(id || (S.sp && S.sp.song.id));
  if (!s) return;
  S.gdId = s.id;
  S.gdBar = null;
  go('guide');
}
// The bar the piece map shows detail for: his tap, else the weakest started one.
function gdSel(ctx) {
  const b = S.gdBar;
  return b != null && b >= 0 && b < ctx.bs.length && ctx.F.bars[b] && ctx.F.bars[b][ctx.fin] ? b : E.defaultBar(ctx);
}
function gdStartInfo() {
  const s = findSong(S.gdId) || (S.sp && S.sp.song);
  if (!s) return null;
  const c = gdCfg(), ctx = gdCtx(s.id);
  const live = gdOn() && G.song === s.id && !G.sesRun ? G : null;
  let rows = [], total = 0, forecast = false, empty = '';
  if (!live) {
    const p = E.guidePlan(ctx, { minutes: c.len, type: c.type, now: Date.now() });
    rows = E.guideRows(p); total = p.total; forecast = p.forecast;
    if (!rows.length) empty = c.type === 'light' ? 'Light plays only what you know, and nothing is known yet here. Pick Normal.' : 'Nothing is due right now: play freely, or come back later.';
  }
  const fin = ctx.fin, open = new Set();
  for (const [, r] of ctx.F.seams) if (r.hands === fin && r.state === 'open' && r.bar > 0) open.add(r.bar - 1);
  const bars = ctx.bs.map((_, b) => ({ shown: (ctx.F.bars[b] && ctx.F.bars[b][fin] && ctx.F.bars[b][fin].shown) || 'not-started', seam: open.has(b) }));
  const day = ((((data.guide || {})[s.id] || {}).days) || {})[ctx.today];
  const dayBlocks = (day && day.blocks) || [];
  let prev = null;
  if (dayBlocks.length && !live) {
    const min = Math.round(dayBlocks.reduce((a, b) => a + (b.minutes || 0), 0));
    const clean = dayBlocks.filter((b) => b.ok && b.kind !== 'break').map((b) => E.gBlockLine(b).title.toLowerCase() + ' ' + E.barsLabel(b.from, b.to).toLowerCase());
    prev = { title: 'Another sitting today', text: `Earlier today: ${dayBlocks.length} ${dayBlocks.length === 1 ? 'block' : 'blocks'}, ${min} min${clean.length ? '; clean: ' + clean.slice(0, 3).join(', ') : ''}. What went clean within the hour is not asked again.` };
  }
  const sel = gdSel(ctx);
  const detail = E.barDetail(ctx, sel);
  return { title: s.title, bars, sel, detail, len: c.len, type: c.type, rows, total, forecast, prev, empty, live: live ? { clock: GV.sitClock(G), now: G.blk ? E.gBlockLine(G.blk).title + ' · ' + E.barsLabel(G.blk.from, G.blk.to) : '' } : null };
}
// Start a sitting. o = { minutes, type, sesRun } (a session's piece block passes its own).
function gdStart(id, o = {}) {
  const s = findSong(id);
  if (!s) return false;
  if (gdOn()) gdStop('choice', true);
  const guide0 = JSON.parse(JSON.stringify(((data.guide || {})[id]) || {}));
  S.gdBar = null;
  G = { id: Date.now(), t0: Date.now(), song: id, minutes: o.minutes === undefined ? 30 : o.minutes, type: o.type || 'normal', ms: 0, last: performance.now(), done: [], guide0, sesRun: o.sesRun || null, n: 0, of: 0, over: false, paused: false };
  if (G.sesRun) G.sesRun.tally = { n: 0, ok: 0, u: 'clean' };
  try { G.of = E.guidePlan(gdCtx(id, guide0), { minutes: G.minutes, type: G.type, now: Date.now() }).blocks.length; } catch (err) { addLog('guide: ' + err.message); }
  clearInterval(gdTm);
  gdTm = setInterval(gdTick, 500);
  const b = gdNextBlock();
  if (!b) { G.over = true; clearInterval(gdTm); toast('Nothing to plan right now · play freely'); if (!G.sesRun) openSong(id, 0); return false; }
  gdBlock(b);
  return true;
}
function gdNextBlock() {
  try { return E.guideNext(gdCtx(G.song, G.guide0), gdSit()); } catch (err) { addLog('guide: ' + err.message); return null; }
}
function gdBlock(b) {
  const song = gdSong();
  G.blk = b; G.n++; G.steps = E.blockSteps(b, song); G.si = 0; G.tries = []; G.btries = []; G.bms = 0; G.more = false; G.offer = null; G.timeUp = false; G.paused = false;
  if (G.n > G.of) G.of = G.n;
  gdStepOpen();
}
const gdStep = () => (G && G.steps ? G.steps[G.si] : null);
// Opens the song screen for the current step (a break or Understand keeps the bars of the block on screen).
function gdStepOpen() {
  const s = gdStep(), song = gdSong();
  if (!s || !song) return;
  G.pend = false; G.tries = []; G.offer = null; G.timeUp = false;
  const mode = ['notes', 'recall', 'rhythm', 'perf'].includes(s.mode) ? s.mode : 'notes';
  if (mode === 'rhythm' || mode === 'perf') { const t = 60; if (tempoPct(song) > t && s.mode === 'rhythm') { setTempo(song, t); saveCfg(); } } // "in time, slowly" (plan: slow click)
  openSong(song.id, null, s.hands, { from: s.from, to: s.to, mode, hide: false, metro: mode === 'rhythm', win: s.win || null, wait: !!s.wait, ...(mode === 'rhythm' || mode === 'perf' ? { kg: s.id === 'keep' } : {}) }); // Keep going: the clock never stops (W1 B)
  const P = S.sp;
  if (!P) return;
  P.gdId = G.id; P.gd = G.blk.kind; P.gstage = mode === 'notes' ? s.stage || 'practice' : null;
  if (G.sesRun) P.sesRun = G.sesRun;
  G.r0 = P.runs || 0; G.c0 = P.cleans || 0; G.seen = 0; G.okSeen = 0;
  if (s.mode === 'listen') setTimeout(() => gdListen(), 200);
  if (S.screen === 'song') paintSong();
}
function gdListen(tries = 0) {
  const s = gdStep();
  if (!gdOn() || !s || s.mode !== 'listen') return;
  if (S.screen !== 'song' || !S.sp || S.sp.gdId !== G.id || !kb) { if (tries < 30) setTimeout(() => gdListen(tries + 1), 120); return; }
  startListen(() => { const x = gdStep(); if (gdOn() && x === s && !G.paused) gdPass(); });
  paintSong();
}
// Every half second: the clock, and new runs of the step.
function gdTick() {
  if (!G || G.over) { clearInterval(gdTm); return; }
  const now = performance.now(), dt = now - G.last;
  G.last = now;
  const s = gdStep();
  const here = !document.hidden && dt < 3000 && S.screen === 'song' && S.sp && S.sp.gdId === G.id;
  if (here && !G.paused && !S.sheet && s && s.mode !== 'break') { G.ms += dt; G.bms += dt; }
  if (G.paused && s && s.mode === 'break' && G.breakAt) { const c = $('gdbreak'); if (c) c.textContent = gdBreakClock(); }
  const c = $('gdclock');
  if (c) c.textContent = GV.sitClock(G);
  if (here) gdWatch();
}
const gdBreakClock = () => { const ms = Math.max(0, 3 * 60000 - (Date.now() - G.breakAt)), s = Math.ceil(ms / 1000); return ms ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' left' : 'time to go on'; };
// New counted runs of the step's song screen (as sesWatch reads a lesson run: Restart and Hint runs count neither way).
function gdWatch() {
  const P = S.sp, s = gdStep();
  if (!P || !s || G.pend || G.paused || ['listen', 'understand', 'break'].includes(s.mode)) { if (P && s) { G.seen = (P.runs || 0) - G.r0; G.okSeen = (P.cleans || 0) - G.c0; } return; }
  const runs = (P.runs || 0) - G.r0;
  const fresh = [];
  for (let k = G.seen; k < runs; k++) {
    const e = (P.rlog || [])[G.r0 + k] || {};
    if (e.ab || e.help) continue;
    fresh.push({ ok: (P.cleans || 0) - G.c0 > G.okSeen });
  }
  G.seen = runs; G.okSeen = (P.cleans || 0) - G.c0;
  for (const f of fresh) { if (G.pend || G.over) break; gdTry(f.ok); }
}
function gdTry(ok) {
  const s = gdStep();
  G.tries.push({ ok }); G.btries.push({ ok });
  if (G.sesRun) { G.sesRun.tally.n++; if (ok) G.sesRun.tally.ok++; }
  const r = E.stepAfter(G.blk, s, G.tries, { elapsedMin: G.bms / 60000, more: G.more });
  if (r.act === 'pass') { gdPass(); return; }
  if (r.act === 'end') { gdBlockEnd('done', r.ok); return; }
  if (r.act === 'offer') G.offer = r.offers;
  G.timeUp = !!r.timeUp;
  gdPaint();
}
// The step is done: the next one opens after the run's result was on screen a moment.
function gdPass(manual = false) {
  G.si++;
  G.offer = null;
  if (G.si >= G.steps.length) { gdBlockEnd('done', true); return; }
  const n = gdStep();
  toast('Step done · next: ' + n.title);
  gdMove(() => gdStepOpen(), manual ? 0 : GD_HOLD);
}
function gdMove(fn, ms) {
  G.pend = true;
  gdPaint();
  clearTimeout(G.moveTm);
  const id = G.id;
  G.moveTm = setTimeout(() => { if (G && G.id === id && !G.over) fn(); }, ms);
}
// A block ends: stored for the day (guideRecord), then the planner picks the next one.
function gdBlockEnd(end, ok) {
  const song = gdSong(), b = G.blk;
  if (!b || !song) return;
  const minutes = Math.round((G.bms / 60000) * 10) / 10;
  G.done.push({ ...b, end, ok, tries: G.btries.length, ms: G.bms, t: Date.now(), atMin: Math.round(G.ms / 60000) });
  data.guide = data.guide || {};
  data.guide[song.id] = E.guideRecord(data.guide[song.id], b, { end, ok, tries: G.btries.length, minutes }, Date.now(), tzNow());
  saveData();
  G.blk = null;
  if (end === 'choice') { gdFinish(true); return; }
  const nb = gdNextBlock();
  if (!nb) { gdMove(() => gdFinish(false), end === 'done' ? GD_HOLD : 0); return; }
  toast((end === 'skip' ? 'Skipped' : ok === false ? 'Block done' : 'Block done') + ' · next: ' + E.gBlockLine(nb).title);
  gdMove(() => gdBlock(nb), end === 'done' ? GD_HOLD : 0);
}
function gdFinish(byChoice) {
  if (!G) return;
  G.over = true; G.ended = !!byChoice; G.endT = Date.now();
  clearInterval(gdTm); clearTimeout(G.moveTm);
  if (S.sp && S.sp.gdId === G.id) { S.sp.gdId = null; S.sp.gd = null; S.sp.gstage = null; }
  if (S.sheet === 'gdmore' || S.sheet === 'gdwhy') S.sheet = null;
  if (G.sesRun || G.quiet) { paintSheet(); return; } // the session moves on (sesWatch sees the sitting over)
  S.gdDone = G;
  stopListen();
  go('guidedone');
}
// Finish now (More, the start screen): the live try is stored as ended by choice, never as a failed try.
function gdStop(end = 'choice', quiet = false) {
  if (!gdOn()) return;
  if (quiet) G.quiet = true;
  if (S.sp && S.sp.gdId === G.id && S.sp.live) abandon('choice');
  if (G.blk) gdBlockEnd(end, null);
  else gdFinish(true);
}
function gdOffer(kind) {
  const r = E.withOffer(G.steps, G.si, kind);
  if (r.steps === G.steps) { toast('This is already the easiest step'); return; }
  G.steps = r.steps; G.si = r.si;
  toast(E.OFFER_TITLE[kind] + ': ' + gdStep().sub);
  gdStepOpen();
}
// What the song screen's sitting card shows, or null outside a sitting.
function gdInfo() {
  if (!gdOn() || !S.sp || S.sp.gdId !== G.id || !G.blk) return null;
  const s = gdStep(), L = E.gBlockLine(G.blk);
  return { title: L.title, bars: G.blk.kind === 'seam' ? L.sub : E.barsLabel(G.blk.from, G.blk.to), why: G.blk.why, steps: G.steps, si: G.si, step: s, row: E.cleanRow(G.tries), offer: G.offer, timeUp: G.timeUp, paused: G.paused, n: G.n, of: G.of, breakClock: G.breakAt ? gdBreakClock() : '' };
}
function gdPaint() {
  if (S.screen === 'song') paintSong();
  if (S.sheet === 'gdmore') paintSheet();
}
function gdAct(x, v) {
  const s = gdStep();
  switch (x) {
    case 'open': gdOpen(v); return;
    case 'mapbar': S.gdBar = +v; repaint(); return;
    case 'back': go(S.screen === 'guidedone' ? 'songs' : S.sp ? 'song' : 'songs'); return;
    case 'home': go(G && G.sesRun ? 'home' : 'songs'); return;
    case 'free': if (gdOn() && !G.sesRun) gdStop('choice', true); openSong(S.gdId, 0); return;
    case 'len': gdCfg().len = v === '' ? null : +v; saveCfg(); show('guide'); return;
    case 'type': gdCfg().type = v; saveCfg(); show('guide'); return;
    case 'start': gdStart(S.gdId, { minutes: gdCfg().len, type: gdCfg().type }); return;
    case 'ten': gdStart((S.gdDone && S.gdDone.song) || S.gdId, { minutes: 10, type: gdCfg().type }); return;
    case 'resume': if (gdOn()) { if (G.blk) gdStepOpen(); else { const nb = gdNextBlock(); if (nb) gdBlock(nb); else gdFinish(false); } } return;
    case 'finish': S.sheet = null; paintSheet(); gdStop('choice'); return;
  }
  if (!gdOn()) return;
  switch (x) {
    case 'more': S.sheet = 'gdmore'; paintSheet(); return;
    case 'pause': G.paused = !G.paused; if (G.paused && S.sp && S.sp.live) abandon('stopped'); S.sheet = null; paintSheet(); gdPaint(); return;
    case 'add': if (G.minutes != null) { G.minutes += +v; toast(`+${v} min · ${G.minutes} min now`); } else toast('No limit: nothing to add'); S.sheet = null; paintSheet(); gdPaint(); return;
    case 'easier': { S.sheet = null; paintSheet(); const o = E.easierOffers(s); if (o.length) gdOffer(o[0]); else toast('This is already the easiest step'); return; }
    case 'harder': S.sheet = null; paintSheet(); if (S.sp && S.sp.live) abandon('switched'); gdPass(true); return;
    case 'skip': S.sheet = null; paintSheet(); if (S.sp && S.sp.live) abandon('switched'); if (G.blk) gdBlockEnd('skip', null); return;
    case 'again': if (s && !s.once) { s.need = Math.max(s.need || 1, E.cleanRow(G.tries)) + 2; G.more = true; toast(`Two more clean runs here · ${s.need} in a row`); } S.sheet = null; paintSheet(); gdPaint(); return;
    case 'why': { S.sheet = null; paintSheet(); let c = null; try { c = whyCtx(); } catch (_) { c = null; } if (c && c.id) whyClick(); else { S.sheet = 'gdwhy'; paintSheet(); } return; } // the explain layer of thread D first, the bars in words when it has nothing
    case 'offer': gdOffer(v); return;
    case 'nooffer': G.offer = null; gdPaint(); return;
    case 'got': stopListen(); gdPass(true); return;
    case 'listen': if (s && s.mode === 'listen') gdListen(); return;
    case 'breaktake': G.paused = true; G.breakAt = Date.now(); gdPaint(); return;
    case 'breakdone': G.paused = false; G.breakAt = 0; G.bms = 3 * 60000; gdBlockEnd('done', null); return;
    case 'breakskip': gdBlockEnd('skip', null); return;
  }
}
function gdWhyInfo() {
  const s = gdStep(), song = gdSong(), b = G.blk || {};
  const from = s ? s.from : b.from, to = s ? s.to : b.to;
  let lines = [];
  try { lines = E.understandLines(song, from, to); } catch (err) { addLog('guide why: ' + err.message); }
  const how = { recall: 'From memory: the notes are hidden. Hint shows one note, and a run with a Hint does not count.', rhythm: 'In time: the line moves on the beat; play each note as the line reaches it.', perf: 'Play through: nothing waits and nothing helps; mistakes are noted, the music goes on.', notes: s && s.wait ? 'With the notes: the next note waits for the right key.' : 'With the notes: a wrong key is marked, the music moves on to the next note.' }[s ? s.mode : 'notes'] || '';
  return { title: (s ? s.title + ' · ' : '') + E.barsLabel(from, to), why: b.why || '', lines: lines.length ? lines : ['These bars have nothing special: play them slowly with the notes first.'], how };
}
function gdDoneInfo() {
  const g = S.gdDone;
  if (!g) return null;
  const s = findSong(g.song);
  let next = '';
  try { const nb = E.guideNext(gdCtx(g.song), { minutes: 30, type: g.type, now: Date.now(), start: Date.now(), done: [] }); if (nb) { const L = E.gBlockLine(nb); next = L.title + ': ' + L.sub.toLowerCase(); } } catch (err) { addLog('guide: ' + err.message); }
  let changes = [], bars = [], sel = null, detail = null;
  try {
    const log = prog.log || [], start = g.t0 || Date.now();
    const ranges = g.done.filter((d) => d.kind !== 'break').map((d) => [d.from, d.to]);
    const before = E.guideContext(s, log.filter((e) => e && e.t < start), { now: Date.now(), tz: tzNow(), guide: g.guide0 || {}, lhm: (((((data.lhm || {}).s || {})[g.song]) || {}).log || []).filter((e) => e && e.t < start) });
    const after = gdCtx(g.song);
    changes = E.sittingChanges(before, after, { ranges });
    bars = after.bs.map((_, b) => ({ shown: (after.F.bars[b] && after.F.bars[b][after.fin] && after.F.bars[b][after.fin].shown) || 'not-started', seam: false }));
    for (const [, r] of after.F.seams) if (r.hands === after.fin && r.state === 'open' && r.bar > 0) bars[r.bar - 1].seam = true;
    sel = gdSel(after); detail = E.barDetail(after, sel);
  } catch (err) { addLog('guide summary: ' + err.message); }
  return { title: s ? s.title : 'Sitting', min: Math.max(1, Math.round(g.ms / 60000)), rows: E.sitRows(g.done), changes, bars, sel, detail, next, ended: !!g.ended };
}

function openSong(id, ph, hands, o = {}) {
  const song = findSong(id);
  if (!song) return;
  const p = o.from != null ? o : song.phrases[ph || 0] || { from: 0, to: E.bars(song).length };
  if (S.screen === 'song') abandon('switched'); // before the settings change: the abandoned run keeps its own mode
  // A lesson block or a warm-up preset brings its own hands / mode / hints / metronome: they live in this song screen only
  // (S.sp.o), the player's own Songs settings stay as they are. The tempo per song is shared.
  const ov = o.mode ? { ...cfg.song, hands: hands || cfg.song.hands, mode: o.mode, hide: o.hide != null ? !!o.hide : cfg.song.hide, metro: o.metro != null ? !!o.metro : cfg.song.metro, kg: o.kg != null ? !!o.kg : !!cfg.song.kg, fade: o.fade || 'off', fadeAuto: !!o.fadeAuto, rstart: 'start' } : null; // a block brings its own memory help (thread F): the player's own Help / Start choices stay out of it
  if (!ov && hands) { cfg.song.hands = hands; saveCfg(); }
  S.sp = { o: ov, rn: 0, song, from: p.from, to: p.to, hands: (ov || cfg.song).hands, steps: [], notes: [], m: E.createMatcher({ windowMs: cfg.window, echoMs: E.ECHO_MS, moveOn: !o.wait }), idx: 0, errs: 0, missed: [], t0: 0, runs: 0, fb: '', fbc: '', wrongT: null, tm: 0, next: null, playT: null, st: new Map(), rs: 'idle', T: null, loop: o.loop || null, loopRow: 0, rclean: 0, keys: [], down: new Map(), extra: new Set(), live: false, recent: [], nx: null, res: '', bad: new Set(), hint: -1, help: false, rev: false, perfAll: false, pre: null, sec: null };
  S.sp.win = E.clipWin(o.win, S.sp.from, S.sp.to, E.bars(song)); // 0.42.0: a beat window inside the bars (E / F threads pass it)
  if (song.scale) song.fin = S.sp.hands === 'L' ? 'L' : S.sp.hands === 'B' ? 'B' : 'R'; // a scale: one hand at a time (piece.js finalHands)
  // Performance: bars named by the caller (a session block, Today's piece card, Continue) are the bars that open, with
  // its hands (0.23.0: the play-through block promised bars 1-8 and opened bars 1-4); else the step piece.js offers.
  if (smode() === 'perf') {
    if (o.from != null) Object.assign(S.sp, { pre: { from: p.from, to: p.to, hands: S.sp.hands }, sec: { from: p.from, to: p.to }, perfAll: p.from === 0 && p.to === E.bars(song).length });
    else perfRange(S.sp);
  }
  if (S.screen === 'song') show('song'); else go('song');
}

// Performance plays a section (the step piece.js offers, else the bars that were open) or the whole piece, with the final
// hands, or the hand picked in Performance on this visit (P.perfH, 0.25.4). A one-hand run is stored under that hand:
// it never counts as the piece's both-hands Performance step (piece.js asks for finalHands).
function perfRange(P) {
  const s = P.song, n = E.bars(s).length, fin = finH(s);
  if (!P.pre) P.pre = { from: P.from, to: P.to, hands: P.hands };
  const st = E.nextStep(s, PV(s), Date.now(), { mode: 'p', tzMin: tzNow() });
  P.sec = st && !(st.from === 0 && st.to === n) ? { from: st.from, to: st.to } : { from: P.pre.from, to: P.pre.to };
  // the step is the whole piece (0.23.0: Open in Performance then played the bars of the Learn screen, bars 1-4)
  if ((P.sec.from === 0 && P.sec.to === n) || (st && st.from === 0 && st.to === n)) P.perfAll = true;
  const r = P.perfAll ? { from: 0, to: n } : P.sec;
  Object.assign(P, { from: r.from, to: r.to, hands: P.perfH || fin });
}

// win (0.42.0): a beat window [from, to) in song beats inside these bars (E.clipWin), else whole bars.
let jnGo = false; // Join hands moving to its next piece (setRange keeps the step)
function setRange(from, to, loop = null, win = null) {
  if (S.sp) S.sp.fsel = null; // the finger picker belongs to the bars on screen
  const n = sbars().length;
  from = Math.max(0, Math.min(n - 1, from));
  to = Math.max(from + 1, Math.min(n, to));
  abandon('switched');
  if (!(loop && loop.drill)) S.sp.drill = null; // 0.45.0: the trouble spot drill lives only with its own way back
  if (!jnGo) { S.sp.jn = null; S.sp.join = null; } // other bars or hands end a Join hands step (its own moves keep it)
  S.sp.mst = null; S.sp.leadRun = null; // other bars end a start in the middle
  S.sp.win = E.clipWin(win, from, to, sbars());
  // in a lesson runs / cleans / evens are the block's counts (only runs that match the block): other bars do not reset them
  Object.assign(S.sp, S.ses.on ? {} : { runs: 0, cleans: 0, evens: 0 }, { from, to, rn: 0, evenRow: 0, next: null, loop, loopRow: 0, loopFail: 0, rclean: 0, fb: '', fbc: '', nx: null, res: '', lres: '', mapSel: null, triSel: null, heard: false, resKeep: 0 });
  show('song');
}
// Move to a step (Next card, Continue on the list, a loop): mode, bars, hands; a loop remembers where to go back.
function goStep(st, loop) {
  const P = S.sp, c = SC(), mode = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' }[st.mode] || st.mode;
  abandon('switched');
  const was = smode();
  // where a loop goes back to: the bars and hands that were open, and the mode when the loop is played in another one
  // (0.23.0: a stop in Performance is looped from memory and then goes back to Performance, not to Recall of the section)
  // A Rhythm loop keeps the tempo the bars were played at: the ladder of the loop's bars may raise the slider, and going
  // back to the longer bars at that tempo failed them (0.23.0)
  const back = loop || (st.kind === 'loop' ? { from: P.from, to: P.to, hands: P.hands, win: P.win || null, tempo: tempoPct(P.song), ...(was !== mode ? { mode: was, ...(was === 'perf' ? { pre: P.pre } : {}) } : {}) } : null);
  c.mode = mode;
  if (mode === 'perf') {
    P.pre = { from: P.from, to: P.to, hands: P.hands };
    const n = sbars().length;
    P.perfAll = st.from === 0 && st.to === n;
    P.sec = P.perfAll ? P.sec || { from: P.from, to: P.to } : { from: st.from, to: st.to };
    P.perfH = st.hands === finH(P.song) ? null : st.hands;
  } else if (was === 'perf') P.pre = null;
  c.hands = P.hands = st.hands;
  // the step names its tempo ("Walking bass in Rhythm at 60 %"): it opens at that tempo, also when the slider was higher
  // after another range's ladder (0.23.0: the next phrase opened at 100 %)
  if (st.tempo && mode === 'rhythm' && tempoPct(P.song) !== st.tempo) setTempo(P.song, st.tempo);
  saveCfg();
  setRange(st.from, st.to, back, st.win || null);
}
// Leave a loop: back to the bars and hands it was entered from, in the mode it was entered from.
function unloop() {
  const P = S.sp, l = P && P.loop;
  if (!l || l.from == null) return;
  P.drill = null;
  if (l.mode && l.mode !== smode()) {
    goStep({ mode: l.mode, from: l.from, to: l.to, hands: l.hands || P.hands, win: l.win || null });
    if (l.mode === 'perf' && l.pre) P.pre = l.pre; // the bars that were open before Performance
    return;
  }
  if (l.hands) { SC().hands = P.hands = l.hands; saveCfg(); }
  if (l.tempo && timed() && tempoPct(P.song) !== l.tempo) { setTempo(P.song, l.tempo); saveCfg(); }
  setRange(l.from, l.to, null, l.win || null);
}

let songRaf = 0, dirty = true, stfC = null, fpRev = 0; // stfC: the staff last built for the song box (key, systems, line in view)
function mountSong(resizeOnly) {
  const P = S.sp;
  stopListen();
  mountKb(E.keyRange(E.sliceNotes(P.song, P.from, P.to, 'B')));
  if (!resizeOnly) startRun();
  if (SC().metro && !timed() && !metroOn()) metro(true);
  cancelAnimationFrame(songRaf);
  songRaf = requestAnimationFrame(songFrame);
  paintSong();
}

// A run that was started and not finished is logged (where it stopped), without touching streaks.
// why = the stored end (0.43.0): restarted (a new run of the same screen began), switched (other bars, hands, mode or
// piece), left (the song screen closed, the session moved on, the page went away); stopped when not known.
function abandon(why = 'stopped') {
  const P = S.sp;
  if (!P || !P.live) return;
  P.live = false;
  const now = performance.now(), s = P.song, tm = timed();
  const beat = tm && P.T ? Math.max(winA(P), P.T.beatAt(now - (P.lat || 0))) : (P.steps[Math.min(P.idx, P.steps.length - 1)] || { t: 0 }).t;
  const step = tm && P.T ? P.T.states.filter((x) => x.j).length : P.idx;
  if (P.T) P.T.tick(now - (P.lat || 0)); // notes the line has passed are missed
  const sum = P.T ? P.T.summary((n) => barAt(n.t)) : null; // Rhythm / Performance: the notes judged so far
  const errs = P.errs + (sum ? sum.issues.length + sum.extra : 0);
  E.logAbandoned(prog, pidOf(P), E.rangeKey(P.from, P.to), { ...runRes(P), end: why, bar: barAt(beat), step, steps: tm ? P.notes.length : P.steps.length, errs, ms: Math.round(Math.max(0, now - P.t0)), ...(sum ? { rhythm: sum.issues } : {}) }, Date.now(), sbars(), { song: P.song });
  if (errs && !(smode() === 'recall' && P.help)) { P.rn++; if (!P.off) { P.runs++; (P.rlog || (P.rlog = [])).push({ help: false, ab: 1 }); } P.recent.push({ mode: MODE_CODE[smode()], from: P.from, to: P.to, hands: P.hands, ok: false, tempo: tempoPct(P.song) }); } // a run broken off after a mistake is a failed attempt
  if (errs && P.drill) P.drill = { ...P.drill, row: 0 }; // a try broken off after a mistake is not clean: the row starts again
  saveProg();
}
// Off the lesson block: a lesson is on and this run is not the block's song, bars, hands and mode (or the block is over).
// Such runs are logged with off: 1 and not counted in the block's result. Decided when the run starts.
function offBlock(P) {
  const ses = S.ses;
  if (!ses.on) return false;
  const b = ses.blocks[ses.block], r = b && b.run;
  return !!(ses.wait || !r || r.type !== 'song' || (findSong(r.song) || {}).id !== P.song.id || r.from !== P.from || r.to !== P.to || r.hands !== P.hands || r.mode !== smode() || !!P.win !== !!r.win);
}
// the first beat a run plays: the window's start (0.42.0), else its first bar's
const winA = (P) => (P.win ? P.win[0] : sbars()[P.from].t);
// "bar 21 beat 4 – bar 22 beat 1" (beats counted as the bar counts them, from 1); one beat = "bar 21 beat 4"
function winText(w) {
  const bs = sbars(), at = (t) => { const b = barAt(t), B = bs[b]; return { b, k: Math.floor((t - B.t) / E.beatLen(B) + 1e-6) + 1 }; };
  const a = at(w[0]), z = at(w[1] - 1e-3);
  if (a.b === z.b) return 'bar ' + (a.b + 1) + (a.k === z.k ? ' beat ' + a.k : ' beats ' + a.k + '–' + z.k);
  return 'bar ' + (a.b + 1) + ' beat ' + a.k + ' – bar ' + (z.b + 1) + ' beat ' + z.k;
}
// ---- the eye (0.44.0, plan "Practice upgrade" thread B, Viktor 2026-12-14) ----
// Note letters (C4, F♯4) show on the song screen only while the eye button, or the ` key, is held; never saved, never
// automatic, off again at pointerup / pointercancel / lost capture / blur / tab hidden / another screen / run end. Each hold is
// a row of the run: [ms from the run's zero (the key rows' zero), ms held, bar (0-based), beat in the bar (1-based), step,
// [expected midis], hands]. A hold is information, not a mistake: it never sets `hint`. Runs before 0.44.0 have no `names`.
const eye = { on: false, src: null, pid: null, open: null };
const eyeAlive = () => S.screen === 'song' && !!S.sp && !!kb && sview() !== 'perf' && sview() !== 'blank' && !cal; // nothing to name on a blank panel or in Performance
const eyeLogging = (P) => !!P.steps.length && !P.rev && (timed() ? P.rs !== 'done' : !P.m.done);
function eyeNow(P, at) {
  const idx = timed() ? E.stepAtBeat(P.steps, running(P) && P.T ? P.T.beatAt(at - (P.lat || 0)) : 0) : P.idx;
  const h = E.holdStart(P.steps, idx, sbars(), at, P.hands);
  return h && { P, ...h };
}
function eyeShut(at, force) {
  const r = eye.open;
  eye.open = null;
  if (r && r.P === S.sp && (force || eyeLogging(r.P))) (r.P.eyeRows || (r.P.eyeRows = [])).push({ ...r, dur: Math.max(0, at - r.at) });
}
function eyeOn(src) {
  if (eye.on || !eyeAlive()) return;
  eye.on = true; eye.src = src;
  eye.open = eyeNow(S.sp, performance.now());
  dirty = true; paintSong();
}
function eyeOff(quiet, force) {
  if (!eye.on) return;
  eye.on = false; eye.src = null;
  eyeShut(performance.now(), force);
  if (!quiet) { dirty = true; paintSong(); }
}
const eyeRowsOf = (P) => E.holdRows(P.eyeRows, P.t0, timed() ? P.lat || 0 : 0);
// The press, anywhere on the eye button; one pointer holds it, a second finger does nothing
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest && e.target.closest('[data-eye]');
  if (!b || eye.on || (e.pointerType === 'mouse' && e.button !== 0)) return;
  try { b.setPointerCapture(e.pointerId); } catch (_) { /* a synthetic pointer has nothing to capture */ }
  eye.pid = e.pointerId;
  eyeOn('ptr');
  if (!eye.on) eye.pid = null;
});
const eyeUp = (e) => { if (eye.src === 'ptr' && e.pointerId === eye.pid) { eye.pid = null; eyeOff(); } };
document.addEventListener('pointerup', eyeUp);
document.addEventListener('pointercancel', eyeUp);
document.addEventListener('lostpointercapture', eyeUp);
document.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('[data-eye]')) e.preventDefault(); });
// Desktop: hold the ` key (its own key, not in the piano map; Space and the letters stay as they were)
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Backquote' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName)) return;
  if (eyeAlive()) { e.preventDefault(); eyeOn('key'); }
});
document.addEventListener('keyup', (e) => { if (e.code === 'Backquote' && eye.src === 'key') eyeOff(); });
window.addEventListener('blur', () => eyeOff());
document.addEventListener('visibilitychange', () => { if (document.hidden) eyeOff(); });

const runRes = (P) => ({ ...(P.win ? { win: P.win } : {}), ...(P.join ? { join: P.join } : {}), ...(S.ses.on || !scored(P.song) ? {} : { stage: stageNow(P) }), hands: P.hands, mode: smode(), src: S.ses.on ? 'lesson' : P.gd ? 'guide' : 'free', ...(P.gd ? { g: P.gd } : {}), hide: !!SC().hide, metro: !!SC().metro, loop: !!P.loop, ...(P.drill ? { drill: { bar: P.drill.spot.bar, lv: P.drill.lv, spot: P.drill.spot.kind } } : {}), ...(P.off ? { off: 1 } : {}), ...(smode() === 'recall' && P.help ? { hint: 1 } : {}), ...(smode() === 'recall' && (fadeId() !== 'off' || P.mst) ? { mem: { fade: fadeId(), ...(P.mst ? { start: P.mst.k, bar: P.mst.bar } : {}) } } : {}), ...(timed() && P.lat ? { lat: P.lat } : {}), tempo: tempoPct(P.song), bpm: Math.round((P.song.bpm * tempoPct(P.song)) / 10) / 10, solidStreak: cfg.song.solid, keys: P.keys, ...eyeSeal(P), ...(P.pm ? { pm: { rtt: P.pmRtt, snap: P.snap ?? null } } : {}) });

// keepPm: the next Rhythm run starts right away (Start, a bar loop), so the piano's metronome may keep going
// Called when a run is stored: the open hold is closed and the letters go (a run's end releases the eye), the rows of the
// run go into it, also when it was broken off. names 'hold' = letters only by the hold; hints [] = no hold in this run.
function eyeSeal(P) {
  eyeOff(true, true);
  dirty = true;
  return { names: 'hold', hints: eyeRowsOf(P) };
}
function startRun(keepPm, skip) {
  const P = S.sp;
  if (P.leadRun) stopListen(); // Restart in the middle of a lead-in: the old window comes back before the new start is picked
  abandon('restarted');
  clearTimeout(P.tm);
  if (P.pm && !keepPm) { P.pm = false; pm.stop(); }
  if (P.mst) { P.win = P.mst.base; P.mst = null; } // a start in the middle ends with its run
  memStart(P);
  P.win = E.clipWin(P.win, P.from, P.to, sbars()); // Performance may have moved the bars (perfRange): a window that no longer fits goes
  P.notes = E.winNotes(E.sliceNotes(P.song, P.from, P.to, P.hands), P.win);
  P.steps = E.steps(P.notes);
  joinReset(P);
  P.m.startTask({ steps: P.steps.length ? P.steps.map((x) => ({ ids: x.ids, exact: true })) : [{ ids: [], exact: true }] }, [...held.keys()].filter((k) => k !== skip));
  P.off = offBlock(P);
  clearTimeout(P.cnt);
  Object.assign(P, { ped: [], pedRes: null, chg: null, eN: 0, eIdx: -1, st: new Map(), rs: 'idle', T: null, click: null, gr: null, idx: 0, errs: 0, missed: [], t0: 0, eyeRows: [], keys: [], down: new Map(), extra: new Set(), wrongT: null, wrongM: null, wrongH: null, wrongN: null, wk: null, wkSel: 0, lrev: false, live: false, bad: new Set(), hint: -1, help: false, rev: false, snap: null, lat: 0, fbc: P.fbc === 'ok' ? 'ok' : '', fb: P.steps.length ? (P.fbc === 'ok' ? P.fb : '') : 'No ' + SV.HAND_LABEL[P.hands] + ' notes in these bars' });
  if (!timed()) P.res = '';
  // Recall: Listen played while the review of the last run was up, so this run is help as well (0.23.0)
  if (P.heard && smode() === 'recall' && P.steps.length) { P.help = true; P.fb = 'Listen counts as help: this run is kept but does not count.'; P.fbc = 'warn'; }
  if (P.heard && smode() === 'recall') P.hinted = true;
  P.heard = false;
  // Recall with notes on the screen is practice, not memory (thread F): kept with hint 1
  P.fh = smode() === 'recall' && E.fadeShowsNotes(fadeId()) && P.steps.length > 0;
  if (P.fh) P.help = true;
  dirty = true;
  if (P.mst) memIntro(P);
}

// A start in the middle (thread F): Recall from a bar of the range to its end. Only in free practice: a lesson block, a loop,
// a drill, Join hands and a beat window of a caller keep their own bars. The run is a window run (logged only).
function memStart(P) {
  P.hinted = false;
  const rs = SC().rstart;
  if (smode() !== 'recall' || (rs !== 'random' && rs !== 'lead') || S.ses.on || P.loop || P.drill || P.join || P.win || P.o) return; // P.o: a lesson or Guided Learning block brings its own bars
  const bar = E.pickStart(P.song, sbars(), P.from, P.to, P.hands, Math.random, P.mstPrev);
  if (bar == null) return;
  P.mstPrev = bar;
  P.mst = { k: rs, bar, base: null };
  P.win = E.startWin(sbars(), P.from, P.to, bar);
}
function memIntro(P) {
  const b = P.mst.bar;
  P.fb = P.mst.k === 'lead' && E.leadWin(sbars(), P.from, b) ? `The app plays bar ${b} first. Then you go on from bar ${b + 1}, from memory.` : `Start from bar ${b + 1}: play on to the end of ${SV.barsText(P.from, P.to).toLowerCase()}, from memory.`;
  P.fbc = '';
  if (P.mst.k === 'lead' && !listen) leadIn(P);
}
// The lead-in: the app plays the bar before the start (the window moves back to it for the playhead), then the run waits for his first key.
function leadIn(P) {
  const w = E.leadWin(sbars(), P.from, P.mst.bar);
  if (!w) return;
  const run = P.win;
  P.leadRun = run;
  P.win = w;
  startListen(() => dirty = true);
  if (!listen) { P.win = run; P.leadRun = null; } // nothing to play, or no sound
}
// What the Help / Start controls say now, without drawing the screen again (a try just moved the level)
function memSync() {
  const f = fadeId();
  document.querySelectorAll('#fadeSeg button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === f));
  const ln = $('memln'); if (ln) ln.textContent = memLine();
  const vs = $('viewSeg'); if (vs) vs.hidden = f !== 'off' && smode() === 'recall';
  dirty = true;
}

const stepNames = (st) => {
  const s = S.sp.song;
  // Chord names view (0.20.0): the left hand's chord is named, not its keys
  if (s.base && cfg.song.lhv === 'chords' && st.notes.filter((n) => n.h === 'L').length > 1) { const c = E.segAt(E.harmSegs(s), st.t); return [...st.notes.filter((n) => n.h === 'R').map((n) => E.songLabel(s, n.m)), (c ? c.c : 'the chord') + ' (left hand)'].join(' + '); }
  return st.notes.map((n) => E.songLabel(s, n.m)).join(' + ');
};
const nm = (m) => E.songLabel(S.sp.song, m);
const FINGER = ['', 'thumb', 'index finger', 'middle finger', 'ring finger', 'little finger'];
// ---- the wrong key (0.28.0, design "Show the wrong key", approved by Viktor 2026-12-11) ----
// Live: the key played stays red on the keyboard until the next right key (P.wrongM, P.wrongH = hand of its note).
// After a run: P.wk = { groups, extras } (wrongkeys.js), one group per note with the keys played for it; P.wkSel = the
// card row whose keys light the keyboard. Pills on the timeline name the keys; Performance keeps its blank box.
// 0.40.3: the pill starts with ✗ so it never reads like a note to play (Viktor 2026-12-13 took "B♭3" on the chord for a key to press)
const wkPill = (g) => { const two = g.played.slice(0, 2); return '✗ ' + two.map(nm).join(' ') + (g.count > two.length ? ' ×' + g.count : ''); };
function wkMake(P) {
  // Keep Going: notes and extra keys inside a loss are one event, never wrong keys one by one
  P.wk = timed() ? (P.kg ? E.pairExtras(P.T.states.filter((x) => x.kgx === undefined), P.keys.filter((k) => !(k[5] === 0 && P.T.inLoss(k[0] + P.t0))), { t0: P.t0, beatMs: P.bm }) : E.pairExtras(P.T.states, P.keys, { t0: P.t0, beatMs: P.bm })) : { groups: E.wrongGroups(P.keys, P.steps), extras: [] };
  P.wkSel = 0; P.wkOpen = false; // folded after every try: the screen does not jump (2026-12-15)
  return P.wk;
}
const wkOn = (P) => !!(P.wk && (P.wk.groups.length || P.wk.extras.length) && (timed() ? P.rs === 'done' : !P.live));
function wkCardHtml(P) {
  if (!wkOn(P)) return '';
  const G = P.wk.groups, X = P.wk.extras, bs = sbars();
  const rows = G.map((g) => ({ bar: barAt(g.t), no: E.noteInBar(P.song.notes, bs, g.n), h: g.h, want: nm(g.want), played: g.played.map(nm), count: g.count, far: g.played.length === 1 ? E.howFar(g.played[0], g.want, nm).short : 'different keys' }));
  const extra = !X.length ? '' : X.length <= 3 ? 'Extra: ' + X.map((x) => nm(x.m) + (x.beat != null ? ' in bar ' + (barAt(x.beat) + 1) : '')).join(', ') : X.length + ' extra keys (no note was due there)';
  return SV.wkCard({ rows, keys: G.reduce((a, g) => a + g.count, 0), notes: G.length, sel: P.wkSel, open: !!P.wkOpen, both: P.hands === 'B', loop: G.length && P.to - P.from > 1 && smode() !== 'rhythm' ? E.worstBar(G, barAt) : null, extra }); // Rhythm has its own Loop bar button
}
// The live line after a wrong key in Learn (Timeline): the key played and how far it was. Since 0.44.0 it never names the
// note that was wanted (Viktor 2026-12-14: letters only by the eye); warm-ups keep their lines (the key names are their task).
// nx (0.40.3): the run has moved on: the step that comes now (null = the run is over).
function farWords(m, want) {
  const f = E.howFar(m, want, nm);
  if (f.d) return f.short;
  return 'the same note name, the key just ' + (m > want ? 'left' : 'right');
}
function wrongLearnText(P, st, m, nx) {
  const n = (P.wrongN && st.notes.includes(P.wrongN) && P.wrongN) || E.nearestNote(st.notes, m), far = E.howFar(m, n.m, nm);
  const now = () => ' Now ' + st.notes.map((x) => nm(x.m) + (st.notes.length > 1 ? ' (' + (x.h === 'L' ? 'left' : 'right') + ' hand)' : ': ' + (x.h === 'L' ? 'left' : 'right') + ' hand' + (E.fOf(x) ? ', ' + FINGER[E.fOf(x)] : ''))).join(' + ') + '.';
  if (nx !== undefined) {
    if (P.song.warm) {
      const was = far.d === 0 ? far.short : far.short + ', it was ' + nm(n.m);
      return 'You played ' + nm(m) + ' (red) · ' + was + '.' + (nx ? ' Next: ' + stepNames(nx) + '.' : '');
    }
    if (sview() === 'staff') return staffWrongText(m, n, nx);
    return 'You played ' + nm(m) + ' (red) · ' + farWords(m, n.m) + '.' + (nx ? ' Play on.' : '');
  }
  // warm-ups name every key of the step with its hand and finger (as before 0.26.0), in both views
  if (P.song.warm) return 'You played ' + nm(m) + ' (red) · ' + far.short + '.' + now();
  if (sview() === 'staff') return staffWrongText(m, n); // the staff says it in steps on the staff
  return 'You played ' + nm(m) + ' (red) · ' + farWords(m, n.m) + '.' + (st.notes.length > 1 ? ' Play all keys of the chord.' : ' Try again.');
}
// Circle progression: what each hand plays in the chord of the current bar.
function chordText(P, ci) {
  const s = P.song, b = sbars()[ci], inBar = s.notes.filter((n) => n.t >= b.t - 1e-6 && n.t < b.t + b.len - 1e-6).sort((a, c) => a.t - c.t);
  const L = inBar.filter((n) => n.h === 'L'), R = inBar.filter((n) => n.h === 'R'), [r, t, f] = s.chordTones[ci];
  const low = s.level === 2 ? 'left hand plays ' + L.map((n) => nm(n.m)).join(' ') : 'left hand holds ' + nm(L[0].m);
  const rm = [...new Set(R.map((n) => n.m))];
  const hi = 'right hand plays ' + rm.map(nm).join(' and ') + ' in turn' + (s.level === 2 ? '' : ', ' + R.length + ' times');
  return s.chords[ci] + ' = ' + r + ' · ' + t + ' · ' + f + ' — ' + (P.hands === 'L' ? low : P.hands === 'R' ? hi : low + ', ' + hi);
}
// First line of a phrase that has not been played yet. It never names the note (letters only by the eye, 0.44.0).
function startLine(cur) {
  const n = cur.notes.length === 1 ? cur.notes[0] : null;
  return (n ? 'Play the first note to start.' : 'Play the first notes together to start.') + ' No rush: the next note waits for you.' + (n && !E.isWhite(n.m) ? ' It is a black key.' : '');
}
// Staff view (0.26.0, as in the mockup): the first line says where the first note sits on the staff, not its name (0.44.0)
function startLineStaff(cur) {
  const n = cur.notes.length === 1 ? cur.notes[0] : null;
  if (!n) return 'Play the first notes together to start. The next notes wait for you.';
  const p = STF.parseName(nm(n.m));
  const where = n.h === 'R' ? (p.st === 6 ? 'the middle line of the top staff' : p.st === 4 ? 'the G line' : p.st === 0 ? 'the short line under the top staff (middle C)' : p.st > 0 && p.st < 12 ? (p.st % 2 === 0 ? 'a line of the top staff' : 'a space of the top staff') : 'a short line outside the top staff') : p.st === -4 ? 'the F line' : p.st === 0 ? 'the short line over the bottom staff (middle C)' : 'the bottom staff';
  return `The first note sits on ${where}${E.isWhite(n.m) ? '' : ', a black key'}. Play it to start.`;
}
// Staff view: a wrong key is told as a distance on the staff (steps = white keys), never as the note that was wanted
function staffWrongText(m, n, nx) {
  const a = STF.parseName(nm(n.m)), b = STF.parseName(nm(m)), d = b.st - a.st, k = Math.abs(d);
  const kind = a.alt === -1 ? 'the note is flat: the black key just left' : a.alt === 1 ? 'the note is sharp: the black key just right' : 'the note is a white key';
  if (!d) return `${nm(m)} (red): right place on the staff, but ${kind}.${nx !== undefined ? (nx ? ' Play on.' : '') : ' Try again.'}`;
  return `${nm(m)} is ${k === 1 ? 'one step' : k + ' steps'} ${d > 0 ? 'higher' : 'lower'} on the staff (red) than the written note.${nx !== undefined ? (nx ? ' Play on.' : '') : ' Try again.'}`;
}
// Hints stay on until the phrase was played clean twice in this mode (a lesson may ask for hidden hints from the start).
const playedClean = (id, from, to, hands) => { const m = E.modeStat(prog, id, E.rangeKey(from, to), hands); return !!(m && m.clean >= 2); };

// In a session a key does not start the next run when the block is about to move on by itself: its time is up, the runs
// it asked for are played, or (the piece block) two clean runs in a row open the next step. The idle restart stays.
function sesHold(P) {
  if (P.gdId && G && P.gdId === G.id) return !!G.pend || !!G.over; // Guided Learning: keys wait while its next step opens
  const ses = S.ses;
  if (!ses.on || ses.wait) return false; // between blocks the song screen is his own (runs are logged off the block)
  const b = ses.blocks[ses.block], r = P.sesRun;
  if (b && b.lad) return !!b.lad.pend || !!b.lad.st.end; // a lesson: keys wait while the next step opens (ladMove)
  if (ses.over) return true;
  if (!r || !b || b.run !== r) return false;
  if (r.max && (P.runs || 0) - (r.r0 || 0) >= r.max) return true;
  const last = P.recent.slice(-2);
  return b.p.part === 'piece' && last.length === 2 && last.every((x) => x.ok);
}

function songKey(m, on, t, vel = 64) {
  const P = S.sp;
  if (!P) return;
  if (cal && cal.st === 'tap') { if (on) calKey(t); return; } // delay calibration: keys are taps
  // the block is over and the sheet asks what comes next: keys do not reach the run that was closed (0.23.0)
  if (on && S.ses.on && S.ses.wait && S.sheet === 'lesnext') return;
  dirty = true;
  // Recall: after a run its review stays on screen; the next key starts a new run (and counts as its first key)
  if (on && P.rev && smode() === 'recall') { if (!sesHold(P)) { clearTimeout(P.tm); P.fb = ''; P.fbc = ''; startRun(false, m); } }
  // Learn (0.23.0): a finished run restarts by itself after a moment. The first note of the bars played before that starts
  // the next run at once and counts: those keys were dropped, and the rest of the phrase was then checked against note 1.
  // The line about the run that just ended stays for a moment (P.resKeep).
  else if (on && smode() === 'notes' && P.m.done && !P.live && P.steps.length && P.steps[0].ids.includes(m) && !sesHold(P)) { const fb = [P.fb, P.fbc]; clearTimeout(P.tm); startRun(false, m); if (t < (P.resKeep || 0)) [P.fb, P.fbc] = fb; }
  // a run that was cut off and logged (a block ended, the page was put away) is not played on: this key starts a new one
  else if (on && !timed() && !P.live && P.t0 && !P.m.done && P.steps.length) { P.fb = ''; P.fbc = ''; startRun(false, m); }
  if (timed()) rhythmKey(m, on, t, vel);
  else if (P.steps.length && !P.m.done) {
    const st = P.steps[P.idx];
    const r = on ? P.m.press(m, t, vel) : P.m.release(m, t);
    if (on && !P.t0 && r.type !== 'ghost') { P.t0 = t; P.live = true; }
    // raw key log with velocity, for dynamics and timing analysis later
    if (on && P.t0) {
      P.down.set(m, P.keys.length);
      P.keys.push([Math.round(t - P.t0), m, vel, null, st ? st.t : null, r.type === 'wrong' ? 0 : r.type === 'ghost' || r.type === 'fix' ? 2 : r.type === 'echo' ? 3 : 1]);
    }
    // the chord just accepted was struck again (0.38.0, matcher echo): the first key of it was judged wrong, take that back
    if (on && r.type === 'echo' && r.undo != null) {
      for (let i = P.keys.length - 1; i >= 0; i--) if (P.keys[i][1] === r.undo && P.keys[i][5] === 0) { P.keys[i][5] = 3; break; }
      P.errs = Math.max(0, P.errs - 1);
      P.missed.pop();
      if (P.wrongN) P.bad.delete(P.wrongN);
      if (P.eIdx === P.idx) P.eN = Math.max(0, P.eN - 1);
      P.wrongT = null; P.wrongM = null; P.wrongH = null; P.wrongN = null;
      if (P.fbc === 'bad') { P.fb = ''; P.fbc = ''; }
    }
    if (on && st && (r.type === 'ok' || r.type === 'step' || r.type === 'done')) {
      const n = st.notes.find((x) => x.m === m);
      if (n) P.st.set(n, { press: t, rel: null }); // the note block starts to fill
    }
    if (r.type === 'wrong') {
      // 0.40.3 (Viktor 2026-12-13): a wrong key no longer holds the run. It is counted and stays red, and it stands for
      // the note it missed (r.fill); once every note of the step has a key, right or wrong, the run goes on (r.adv).
      P.errs++;
      const near = (r.fill != null && st.notes.find((n) => n.m === r.fill)) || E.nearestNote(st.notes, m);
      P.missed.push(near ? near.m : st.ids[0]);
      if (near) P.bad.add(near); // the note stays red on the timeline / staff for the rest of the run
      P.wrongT = st.t; P.wrongN = near;
      P.wrongM = m; P.wrongH = near ? near.h : 'R'; // the key played stays red until the next right key; the staff draws it at its pitch (0.28.0)
      P.eN = P.eIdx === P.idx ? P.eN + 1 : 1; P.eIdx = P.idx;
      const adv = r.adv;
      if (adv && adv.type === 'step') { P.idx = adv.index + 1; if (P.hint >= 0 && P.hint < P.idx) P.hint = -1; appStep(P, adv.index); } // the run goes on: the app's hand moves on too
      const nx = adv ? (adv.type === 'step' ? P.steps[P.idx] : null) : undefined;
      P.fb = smode() === 'recall' ? 'You played ' + nm(m) + ' (red) · not ' + (adv ? 'that' : 'the next') + ' note. ' + (adv ? 'Play on; the list after the run shows it.' : 'Play on, or tap Hint.') : wrongLearnText(P, st, m, nx);
      P.fbc = 'bad';
      P.resKeep = 0;
      // a left-hand chord (0.20.0): say what is wrong with it (not root position, an octave off, another chord)
      const cf = P.song.base && smode() === 'notes' ? E.chordFeedback(st.notes, [...held.keys()], E.segAt(E.harmSegs(P.song), st.t), P.song.flats, E.spellOf(P.song)) : null;
      if (cf && cf.kind !== 'partial') P.fb = cf.text;
      if (adv && adv.type === 'done') { appStep(P, P.steps.length - 1); finishRun(t); }
    } else if (r.type === 'step') {
      P.idx = r.index + 1;
      appStep(P, r.index);
      P.wrongT = null; P.wrongM = null; P.wrongH = null; P.wrongN = null;
      if (P.hint >= 0 && P.hint < P.idx) P.hint = -1; // a Hint shows until its note is played
      if (P.fbc && !(smode() === 'recall' && P.help && P.fbc === 'warn') && !(t < (P.resKeep || 0))) { P.fb = ''; P.fbc = ''; }
    } else if (r.type === 'done') { P.wrongM = null; P.wrongN = null; appStep(P, P.steps.length - 1); finishRun(t); }
    else if (on && r.type === 'ok' && P.song.base && smode() === 'notes' && st && st.notes.filter((n) => n.h === 'L').length > 1) {
      // keys of a chord come one by one: while a wrong key is still down, the message follows what is held now
      const cf = P.fbc === 'bad' ? E.chordFeedback(st.notes, [...held.keys()], E.segAt(E.harmSegs(P.song), st.t), P.song.flats, E.spellOf(P.song)) : null;
      if (cf && cf.kind !== 'partial') P.fb = cf.text; else chordNudgeSong(P);
    }
  }
  if (!on) for (const [n, s] of P.st) if (n.m === m && s.press != null && s.rel == null && !P.T) s.rel = t;
  // hold time of a logged key; keys released after the run ended update the stored run
  if (!on && P.down.has(m)) {
    const row = P.keys[P.down.get(m)];
    row[3] = Math.round(t - (timed() ? P.lat || 0 : 0) - P.t0 - row[0]); // Rhythm / Performance: the press was stored on the shifted clock
    P.down.delete(m);
    if (!P.live) saveProg();
  }
  paintSong();
}

// The next step after a run (scored songs, outside a lesson): piece.js nextStep with this visit's runs, in the mode the
// player is in for Rhythm and Performance. Shown when it is something else than what is open, or when the rules changed it.
function afterRun(P, ok) {
  const mode = smode(), code = MODE_CODE[mode];
  if (P.jn) { joinAfter(P, ok); P.recent.push({ mode: code, from: P.from, to: P.to, hands: P.hands, ok, tempo: tempoPct(P.song) }); P.nx = null; return; } // Join hands steps its own pieces: no Next card
  P.recent.push({ mode: code, from: P.from, to: P.to, hands: P.hands, ok, tempo: tempoPct(P.song) });
  if (P.recent.length > 40) P.recent.splice(0, P.recent.length - 40);
  P.nx = null;
  if (P.drill && P.loop && P.loop.drill) { drillTurn(P, ok); return; } // 0.45.0: the drill decides the next window itself
  if (!scored(P.song) || S.ses.on || P.gd) return; // a session or a Guided Learning sitting picks the next bars itself
  // a loop ends after two clean runs in a row: back to where it was entered from
  if (P.loop && P.loop.from != null) {
    P.loopRow = ok ? P.loopRow + 1 : 0;
    P.loopFail = ok ? 0 : (P.loopFail || 0) + 1;
    // 0.23.0: a loop from memory that misses three times in a row goes to Learn for its bars (it restarted from memory
    // without end); one clean Learn run and the loop is played from memory again, with the same way back
    if (P.loop.relearn && ok && mode === 'notes') { P.nx = { mode: 'c', from: P.from, to: P.to, hands: P.hands, kind: 'loop', reloop: true, why: 'Clean in Learn: ' + SV.barsText(P.from, P.to).toLowerCase() + ' from memory again. Two clean in a row and back to ' + SV.barsText(P.loop.from, P.loop.to).toLowerCase() + '.' }; return; }
    if (mode === 'recall' && P.loopFail >= 3) { P.nx = { mode: 'n', from: P.from, to: P.to, hands: P.hands, kind: 'loop', relearn: true, why: 'Three misses in a row from memory: ' + SV.barsText(P.from, P.to).toLowerCase() + ' once more in Learn, with the notes shown. One clean run, then from memory again.' }; return; }
    if (P.loopRow >= 2) P.nx = { mode: code, from: P.loop.from, to: P.loop.to, hands: P.loop.hands || P.hands, win: P.loop.win || null, kind: 'back', why: 'Two clean in a row: back to ' + (P.loop.mode === 'perf' && mode !== 'perf' ? 'Performance, ' : '') + SV.barsText(P.loop.from, P.loop.to).toLowerCase() + '.' };
    return; // inside a loop the only proposal is going back; it restarts by itself until then
  }
  if (P.win) return; // a beat window (0.42.0): the drill that opened it decides what comes next; the bars' rules do not
  const now = Date.now(), tz = tzNow();
  let st = null;
  // left hand (0.20.0): a late chord change gets a loop of the two bars around it, entered from the bar before
  if (mode === 'rhythm' && !ok && P.chg && P.chg.late && P.to - P.from > 2) {
    const L = P.chg.late, b = L.bar, f = Math.max(P.from, b - 1), to = Math.min(P.to, Math.max(f + 2, b + 1));
    st = { mode: 'r', from: f, to, hands: P.hands, kind: 'loop', bar: b, why: `Chord change ${L.from} → ${L.to} in bar ${b + 1} came late${L.ms ? ' (about ' + L.ms + ' ms)' : ''}. Loop ${SV.barsText(f, to).toLowerCase()}: the left hand moves to ${L.to} on the beat; it restarts by itself. Two clean in a row and you go back to ${SV.barsText(P.from, P.to).toLowerCase()}.` };
    // Harmony › Changes (0.18.0) drills the pair on the beat: offered first when the pair is one of its pairs
    if (E.H_PAIRS.some(([a, c]) => (a === L.from && c === L.to) || (a === L.to && c === L.from))) { st.drill = [L.from, L.to]; st.why = `In bar ${b + 1} the left hand reached ${L.to} late${L.ms ? ' (about ' + L.ms + ' ms)' : ''}. Drill ${L.from} → ${L.to} in Harmony › Chord changes for 2 minutes, then back here, or loop ${SV.barsText(f, to).toLowerCase()} (it restarts by itself).`; }
  }
  // the whole piece passed Performance on the first try of the day and is learned with this left hand (passed on two
  // days, as the Songs list says): offer the next left hand on the ladder. 0.23.0: it came after the first pass already.
  if (!st && mode === 'perf' && ok && P.first && P.song.base && P.hands === finH(P.song) && P.from === 0 && P.to === sbars().length && patLearned(lhBase(P.song))(P.song.pat)) {
    const base = lhBase(P.song), np = E.nextPattern(base, P.song.pat, patLearned(base));
    if (np) st = { kind: 'lhnext', pat: np, mode: 'n', from: base.phrases[0].from, to: base.phrases[0].to, hands: 'L', why: `${base.title} with ${E.patName(base, P.song.pat)} passed Performance on two days: learned. The next pattern on the ladder is ${E.patName(base, np)}: same melody, a new left hand. ${E.patName(base, P.song.pat)} stays here and can be picked any time.` };
  }
  if (!st && mode === 'rhythm' && !ok) {
    // Rhythm: a bar with off-beat notes in 2 of the last 3 runs gets a loop, entered from the bar before
    for (let b = P.from; b < P.to; b++) {
      const x = E.barStat(PV(P.song), P.song.id, b, P.hands, 'r');
      if (E.struggling(x) && P.to - P.from > 2) { const f = Math.max(0, b - 1); st = { mode: 'r', from: f, to: b + 1, hands: P.hands, kind: 'loop', bar: b, why: 'Bar ' + (b + 1) + ' had off-beat notes in 2 of the last 3 runs. Loop it' + (f < b ? ', entered from bar ' + (f + 1) : '') + '; it restarts by itself. Two clean in a row and you go back to ' + SV.barsText(P.from, P.to).toLowerCase() + '.' }; break; }
    }
  }
  if (!st && mode === 'perf' && !ok && P.lastStops && P.lastStops.length) {
    const b = P.lastStops[0].bar, f = Math.max(P.from, b - 1);
    st = { mode: 'c', from: f, to: Math.min(P.to, Math.max(f + 2, b + 1)), hands: P.hands, kind: 'loop', bar: b, why: 'A stop in bar ' + (b + 1) + '. Loop it from memory, entered from bar ' + (f + 1) + '; two clean in a row and back to Performance.' };
  }
  if (st && st.kind === 'lhnext') { P.nx = st; return; }
  if (!st && mode === 'rhythm') st = E.nextStep(P.song, PV(P.song), now, { mode: 'r', tzMin: tz, recent: P.recent });
  if (!st) st = E.nextStep(P.song, PV(P.song), now, { recent: P.recent, tzMin: tz });
  if (!st) return;
  const same = st.mode === code && st.from === P.from && st.to === P.to && st.hands === P.hands;
  if (!same || st.changed) P.nx = st;
}
// Loops restart by themselves (all modes); outside a loop Learn restarts too, Recall keeps its review on screen.
function loopAgain(P, ms) {
  const mine = P;
  P.tm = setTimeout(() => {
    if (S.sp !== mine || S.screen !== 'song' || timed()) return;
    if (S.ses.on && S.ses.over && !ladBlock()) { sesBlockDone(); return; }
    const lb = ladBlock();
    if (lb && (lb.lad.pend || lb.lad.st.end)) return; // a lesson's next step opens instead
    startRun(); paintSong();
  }, ms);
}

// A lesson step is on, but this run played other bars (a Loop, the map, a result button): it does not move the lesson,
// so after it the lesson goes back to its step by itself (0.40.3, Viktor 2026-12-13 "Оно само должно перекл или я?").
const LAD_BACK_MS = 2500;
function ladBackSoon(P) {
  const b = ladBlock();
  if (!b || !P.off || b.lad.pend || b.lad.st.end || !b.run || b.run.type !== 'song' || S.ses.wait) return false;
  const s = b.lad.L.steps[b.lad.st.i];
  P.fb = (P.fb ? P.fb + ' · ' : '') + 'back to step ' + (b.lad.L.steps.indexOf(s) + 1) + (s ? ' (' + s.title + ')' : '') + ' in a moment';
  P.fbc = P.fbc || 'warn';
  P.loop = null;
  clearTimeout(P.tm);
  P.tm = setTimeout(() => { if (S.sp === P && ladBlock() === b && b.run && !b.lad.pend && !S.ses.wait && !S.sheet && S.screen === 'song' && !P.live) { runStart(b.run); paintSesStrip(); } }, LAD_BACK_MS);
  return true;
}
// Learn and Recall: the run is clean when no wrong key was pressed. Note lengths are not judged here.
function finishRun(t) {
  const P = S.sp, s = P.song, mode = smode();
  P.live = false;
  P.idx = P.steps.length;
  P.hint = -1;
  P.wrongM = null; P.wrongH = null; P.wrongN = null;
  const wk = wkMake(P), wn = wk.groups.length ? E.wrongCount(wk.groups) : '';
  const key = E.rangeKey(P.from, P.to);
  // The first full pass of a range that opened in Explore ends the automatic Explore: this pass and later ones are Practice (audit F1).
  // His own tap on Explore wins.
  const exEnd = mode === 'notes' && scored(s) && !S.ses.on && !P.gd && !P.drill && !P.join && stageNow(P) === 'explore' && !stagePickOf(P);
  if (exEnd) { P.stageAuto = 'practice'; for (const [id, on] of [['axExplore', 'false'], ['axLearn', 'true']]) { const b = $(id); if (b) b.setAttribute('aria-pressed', on); } }
  const st = E.recordRun(prog, pidOf(P), key, { ...runRes(P), errs: P.errs, ms: Math.round(t - (P.t0 || t)), missed: [...new Set(P.missed)] }, Date.now(), sbars(), { song: P.song });
  saveProg();
  breakFeed({ ok: !P.errs });
  P.lres = learnRes(P, prog.log[prog.log.length - 1]); P.lresK = P.keys; // shown until the first key of the next try
  touch('run');
  P.rn++;
  if (!P.off) { P.runs++; (P.rlog || (P.rlog = [])).push({ help: mode === 'recall' && !!P.help }); } // per counted run: a Hint run (ladder: counts neither way)
  if (mode === 'recall') {
    // every run says at once whether it counted, and why not
    if (P.fh && !P.hinted) { const fl = E.fadeOf(fadeId()).label.toLowerCase(); P.fb = P.errs ? `Run done with ${fl} on the staff · ${wn || P.errs + ' wrong ' + (P.errs === 1 ? 'key' : 'keys')} (red, list below) · not clean` : `Clean with ${fl} on the staff · practice, not counted as from memory`; P.fbc = P.errs ? 'warn' : 'ok'; }
    else if (P.help) { P.fb = 'Run done with a Hint or Listen · not counted. Play it once more without help'; P.fbc = 'warn'; }
    else if (P.errs) { P.fb = `Run done · ${wn || P.errs + ' wrong ' + (P.errs === 1 ? 'key' : 'keys')} (red, list below) · not clean, play it again`; P.fbc = 'warn'; }
    else if (P.off) { P.fb = 'Clean from memory, but not the bars or hands of this session block · not counted here'; P.fbc = 'warn'; }
    else { P.fb = `Clean from memory · ${Math.min(2, (st.c && st.c.streak) || 0)} of 2`; P.fbc = 'ok'; }
    if (!P.errs && !P.help && !P.off) P.cleans = (P.cleans || 0) + 1;
    if (!P.help) afterRun(P, !P.errs);
    // the help fades by itself: one clean try one level down, a failed one a level up (a try with a Hint or Listen changes nothing)
    if (SC().fadeAuto && !P.hinted && !P.off && P.steps.length) { const to = E.fadeAfter(fadeId(), !P.errs); if (to !== fadeId()) { SC().fade = to; saveCfg(); memSync(); P.fb += ' · help: ' + E.fadeOf(to).label.toLowerCase(); } }
    if (!P.help && !P.errs && !P.off && P.nx && P.nx.kind !== 'lhnext') P.fb = 'Clean from memory · next: ' + SV.barsText(P.nx.from, P.nx.to).toLowerCase(); // the step's own rule moved on (one clean run for two bars)
    P.rev = true;
    if (ladBackSoon(P)) return;
    if (P.loop && !P.nx) loopAgain(P, 1600);
    return;
  }
  P.fb = P.errs ? `${wn || P.errs + ' wrong ' + (P.errs === 1 ? 'key' : 'keys')} (red, list below) · play the first note to go again` : `Clean · ${st.n.streak} in a row`;
  if (exEnd) P.fb += ' · Full pass done: now in Practice';
  P.fbc = P.errs ? 'bad' : 'ok';
  P.resKeep = t + 2500;
  if (!P.errs && !P.off) P.cleans = (P.cleans || 0) + 1;
  if (s.warm && !s.scale && !P.errs) warmVerdict(P);
  afterRun(P, !P.errs);
  if (ladBackSoon(P)) return;
  // 0.28.0: a run with wrong keys stays on screen (the notes, what was played, the Wrong keys card) until the first note
  // or Restart starts the next one. A clean run restarts by itself as before; so does a session block that moves on.
  if (P.errs && wk.groups.length && !sesHold(P) && !(S.ses.on && S.ses.over)) { P.lrev = true; return; }
  loopAgain(P, s.warm ? 1800 : 1300);
}

// Warm-ups are not scored: a clean round only says how even it was against the click. Two even rounds raise the tempo.
function warmVerdict(P) {
  const s = P.song, seen = new Set(), on = [];
  for (const k of P.keys) if (k[5] === 1 && k[4] != null && !seen.has(k[4])) { seen.add(k[4]); on.push({ ms: k[0], beat: k[4] }); }
  const ev = E.evenness(on, beatMsOf(s)), bpm = Math.round((s.bpm * tempoPct(s)) / 100);
  if (ev.verdict !== 'even') {
    P.evenRow = 0;
    P.fb = { rushing: 'Clean, but ahead of the click. Wait for each beat', slow: 'Clean. Now keep up with the click', uneven: 'Clean, but the notes are uneven. Listen to the click' }[ev.verdict];
    P.fbc = 'warn';
    return;
  }
  if (!P.off) P.evens = (P.evens || 0) + 1;
  P.evenRow = (P.evenRow || 0) + 1;
  P.fb = `Even · ${bpm} bpm`;
  if (P.evenRow >= 2 && tempoPct(s) < 100) {
    P.evenRow = 0;
    setTempo(s, Math.min(100, Math.round(tempoPct(s)) + 10));
    saveCfg();
    P.fb += ` · two even rounds, tempo up to ${Math.round((s.bpm * tempoPct(s)) / 100)} bpm`;
    tempoShow(s);
    if (metroOn()) metro(true);
  }
}

// The tempo control shows the tempo in force (after the app raised it: warm-ups, the Rhythm ladder).
function tempoShow(s) {
  const tv = $('tpv'), ti = document.querySelector('[data-act=song-tempo]'), tb = $('tpb');
  if (tv) tv.textContent = Math.round(tempoPct(s)) + '%';
  if (ti) ti.value = Math.min(100, tempoPct(s));
  if (tb && document.activeElement !== tb) tb.value = Math.round(songBpm(s));
}

/* Rhythm and Performance start (Viktor 2026-12-10, start variant C; no count-in since 0.11.2): with the metronome on, the
   click runs from Start and he comes in on any click; the first note lands on the nearest click. With the metronome off
   the line waits on the first note and the first key of that note starts it (as 0.11.2). With Metronome on piano the
   piano clicks and the first note goes on its nearest estimated beat. */
function rhythmStart() {
  const P = S.sp;
  P.fb = ''; P.fbc = ''; P.res = ''; P.nx = null;
  const was = P.pm;
  startRun(true);
  if (!P.notes.length) { if (was) { P.pm = false; pm.stop(); } return; }
  stopListen();
  try { audio(); latGuess(); } catch (_) { /* no sound: the line still moves */ }
  P.wt = Math.min(...P.notes.map((n) => n.t));
  P.rs = 'wait';
  P.first = smode() === 'perf' && !P.win ? E.firstTry(PV(P.song), P.song.id, P.from, P.to, P.hands, Date.now(), tzNow()) : null;
  // Metronome on piano: the piano clicks from Start, while the line waits; the first note then puts the line on the piano's beat
  const bpm = Math.round(songBpm(P.song));
  P.pm = metroWant() || bpm < 60 ? pmGo(bpm, perBarOf()) : false;
  if (was && !P.pm) pm.stop();
  P.snap = null;
  P.lat = P.pm ? 0 : latMs().ms;
  if (!P.pm && metroWant() && actx) {
    // variant C: the app clicks at once; accents every bar from Start
    const bm = beatMsOf(P.song), t = performance.now() + 120;
    P.gr = { t, bm, k: 0, last: 0, per: perBarOf() };
    P.rs = 'click';
  }
}
// The first key that belongs to the first note sets the clock. With a click running it lands on the nearest click.
function rhythmGo(t) {
  const P = S.sp;
  const bm = P.pm ? 60000 / Math.round(songBpm(P.song)) : beatMsOf(P.song), bs = sbars(), b0 = bs[P.from]; // the piano's tempo is whole bpm
  const end = P.win ? Math.max(P.win[1], ...P.notes.map((n) => n.t + n.d)) : P.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[P.to].t;
  // With the piano's metronome the line goes on the piano's nearest beat, not on the key: the first note is judged like the others.
  // The beat is estimated (on-message sent + measured round trip); the piano sends no clock.
  const g = P.pm ? pm.grid() : P.gr;
  const frac = (((P.wt - b0.t) % 1) + 1) % 1;
  let at = t;
  if (g && Math.abs(g.bm - bm) < 0.5) { at = E.gridSnap(t, g.t, bm, frac); P.snap = Math.round(at - t); if (P.pm) P.pmRtt = pm.state().rtt; }
  // 0.25.4: the piano's beat is only an estimate (toggle send time + round trip; the FP-10 does not say when it clicks).
  // When the first note is not on that estimated beat (outside the on-time window) the estimate is not trusted: the line
  // starts on the first note itself. Viktor's FP-10, 2026-12-11: the first note snapped up to half a beat off and every
  // note of a right run came out missed.
  if (P.pm && Math.abs(at - t) > Math.max(E.TIMING_DEFAULTS.okMinMs, E.TIMING_DEFAULTS.ok * bm)) { at = t; P.snap = null; }
  P.t0 = at - (P.wt - b0.t) * bm;
  P.bm = bm;
  P.kg = kgOn(P);
  P.T = E.createTiming({ notes: P.notes, beatMs: bm, t0: P.t0, fromBeat: b0.t, loop: !!P.loop, ...(P.kg ? { kg: true, barStarts: bs.map((b) => b.t) } : {}) });
  P.st = new Map(P.T.states.map((x) => [x.n, x]));
  // clicks from the next beat after the first note (the piano already sounds that one); below 60 bpm the click stays on even with the switch off.
  // With the switch off the first bar after the first note still clicks (0.14.0): without a count-in it is the only way to hear the tempo.
  let first = Math.floor(P.wt - b0.t + 1e-6) + 1;
  if (P.gr) while (P.t0 + first * bm < P.gr.last + bm / 4) first++; // the running click already sounded these
  P.click = { next: first, end: end - b0.t, perBar: Math.round(b0.len), always: 60000 / bm < 60 || P.kg, lead: first + Math.max(2, Math.round(b0.len)) };
  P.gr = null;
  P.rs = 'run';
  P.live = true;
  appTimed(P, b0);
}
function clickAt(tPerf, accent) {
  if (!actx) return null;
  const at = Math.max(actx.currentTime, actx.currentTime + (tPerf - performance.now()) / 1000);
  const o = actx.createOscillator(), g = actx.createGain();
  o.frequency.value = accent ? 1600 : 1000;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.2, at + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
  o.connect(g).connect(actx.destination);
  o.start(at);
  o.stop(at + 0.06);
  return o;
}
// Key in Rhythm / Performance. Times are shifted back by the calibrated delay when the app clicks (P.lat).
function rhythmKey(m, on, t, vel) {
  const P = S.sp;
  t -= P.lat || 0;
  if (!on) { P.extra.delete(m); if (P.T) P.T.release(m, t); return; }
  if (armed(P)) {
    if (!P.notes.some((n) => n.m === m && n.t < P.wt + 1e-6)) return; // only the first note starts the line
    rhythmGo(t);
  }
  if (!running(P)) return;
  const r = P.T.press(m, t);
  if (r.type === 'ignored') return;
  P.down.set(m, P.keys.length);
  P.keys.push([Math.round(t - P.t0), m, vel, null, r.type === 'note' ? r.s.n.t : null, r.type === 'note' ? 1 : 0]);
  if (r.type === 'extra') P.extra.add(m);
}
// Result of a Rhythm run in words: per bar, which notes (numbered inside the bar) were early, late, missed or let go too soon.
function rhythmText(P, sum) {
  const seen = new Map(), num = new Map();
  P.T.states.forEach((x, k) => { const key = barAt(x.n.t) + (P.hands === 'B' ? x.n.h : ''); seen.set(key, (seen.get(key) || 0) + 1); num.set(k, seen.get(key)); });
  const list = (items) => {
    const ns = items.map((i) => num.get(i.k)).sort((a, b) => a - b), last = ns[ns.length - 1];
    const run = ns.every((x, i) => !i || x === ns[i - 1] + 1);
    const nums = ns.length === 1 ? 'note ' + ns[0] : 'notes ' + (run ? (ns.length === 2 ? ns[0] + ' and ' + last : ns[0] + '–' + last) : ns.slice(0, -1).join(', ') + ' and ' + last);
    const names = [...new Set(items.map((i) => nm(i.m)))];
    return (P.hands === 'B' ? (items[0].h === 'L' ? 'LH ' : 'RH ') : '') + nums + (names.length <= 3 ? ' (' + names.join(', ') + ')' : '');
  };
  // 0.28.0: a missed note that got a wrong key instead says which key ("note 1 (C5): you played D5")
  const wkOf = new Map((P.wk ? P.wk.groups : []).map((g) => [g.n, g]));
  const isW = (i) => { const x = P.T.states[i.k]; return !!(x && wkOf.has(x.n)); };
  // 0.40.3: the right key, too far off the beat to count, is said as such, never as a wrong key
  const offOf = new Set((P.wk && P.wk.offTime ? P.wk.offTime : []).map((o) => o.n));
  const isOff = (i) => { const x = P.T.states[i.k]; return !!(x && offOf.has(x.n)) && !isW(i); };
  const KINDS = [['short', 'let go too early', (n) => (n > 1 ? ' Hold each one until the next.' : ' Hold it until the next one.'), (w) => /short/.test(w)], ['wrong', null, () => '', (w, i) => w === 'miss' && isW(i)], ['far', 'right key, too far off the beat to count', () => '', (w, i) => w === 'miss' && isOff(i)], ['miss', 'missed', () => '', (w, i) => w === 'miss' && !isW(i) && !isOff(i)], ['early', 'came early', () => '', (w) => /^early/.test(w)], ['late', 'came late', () => '', (w) => /^late/.test(w)]];
  const by = new Map();
  for (const i of sum.issues) by.set(i.bar, (by.get(i.bar) || []).concat(i));
  // one bar to fix: the one with most mistakes (the Loop button takes you there)
  const [wb, is] = [...by.entries()].sort((x, y) => y[1].length - x[1].length || x[0] - y[0])[0] || [null, []];
  const total = P.T.states.length, misses = sum.issues.filter((i) => i.what === 'miss').length;
  const sent = [];
  for (const [, word, tip, test] of KINDS) {
    for (const h of P.hands === 'B' ? ['L', 'R'] : [null]) {
      const g = is.filter((i) => test(i.what, i) && (h === null || i.h === h));
      if (g.length && !word) for (const i of g) sent.push(list([i]) + ': you played ' + wkOf.get(P.T.states[i.k].n).played.map(nm).join(', ') + '.');
      else if (g.length) sent.push(list(g) + ' ' + word + '.' + tip(g.length));
    }
  }
  const verdict = sum.issues.length + ' of ' + total + ' notes off' + (sum.extra ? ', ' + sum.extra + (sum.extra === 1 ? ' extra key' : ' extra keys') : '') + '.';
  const detail = wb === null ? '' : ' Fix bar ' + (wb + 1) + ': ' + sent.map((x, i) => (i && !/^[LR]H /.test(x) ? x[0].toUpperCase() + x.slice(1) : x)).join(' ');
  // one tip: the line does not wait; Learn first; the beat
  const learnt = E.rangeStreak(PV(P.song), P.song.id, P.from, P.to, 'n', P.hands) > 0 || E.rangeRuns(PV(P.song), P.song.id, P.from, P.to, 'n', P.hands).some((x) => x.ok);
  const tipText = misses + sum.extra >= total / 2 ? ' The line does not wait: press each note when the line reaches it, not before.' : !learnt ? ' Learn the notes first: in Learn the next note waits for you.' : !SC().metro && !(P.click && P.click.always) ? ' Turn the metronome on to hear the beat.' : '';
  return { text: verdict + detail + tipText, bar: wb };
}
const tempoWords = (P, sc) => {
  const set = Math.round(60000 / P.bm);
  if (!sc.pace) return (sc.paceWhy === 'off' ? 'too many notes missed or extra to tell' : 'too few notes to tell') + ' · set ' + set + ' bpm';
  const played = Math.round(set * sc.pace);
  return sc.tempo === 'steady' ? played + ' bpm (set ' + set + ')' : (sc.tempo === 'rushing' ? 'faster' : 'slower') + ', about ' + played + ' bpm (set ' + set + ')';
};
// Result of a Perform try (Rhythm or Performance, 0.40.0): nine separate numbers, the passes still needed for Confirmed,
// Again and one button for the worst bar (in Learn, with the bar before it).
const perfTempo = (P, sc) => { const set = Math.round(60000 / P.bm); if (!sc.pace) return 'not clear · set ' + set + ' bpm'; const b = Math.round(set * sc.pace); return sc.tempo === 'steady' ? 'Steady · ' + b + ' bpm' : (sc.tempo === 'rushing' ? 'Rushing' : 'Dragging') + ' · about ' + b + ' bpm'; };
function perfRes(P, r) {
  const sb = sbars(), sh = curShown();
  return LP.performResult({ from: P.from, to: P.to, hands: P.hands, tempo: tempoPct(P.song), ps: r.ps, pass: r.pass, chip: r.chip, conf: confText(P), line: r.line, where: r.where || '', chg: P.chg, tempoLine: perfTempo(P, r.sc), barT: (b) => sb[b].t, loop: r.worst, loopMode: learnModeOf(sh), extra: r.extra });
}
// Keep Going result of a finished run (timing.js summary with o.kg): what the result block says and what the run stores.
function kgRes(P, sum) {
  const bs = sbars(), lost = sum.lost || [];
  const back = lost.length > 0 && lost.every((L) => L.first);
  const bars = (n) => n + (n === 1 ? ' bar' : ' bars');
  const say = !lost.length ? '' : lost.every((L) => L.back != null) ? (lost.length === 1 ? 'Lost the place once, at bar ' + (lost[0].bar + 1) + ', back in after ' + bars(Math.max(1, lost[0].backBar - lost[0].bar)) + '.' : 'Lost the place ' + lost.length + ' times, back in every time.') : 'Lost the place at bar ' + (lost[lost.length - 1].bar + 1) + ' and did not come back in.';
  return {
    lost, back, say, inTime: sum.bars.inTime, total: sum.bars.total, counted: sum.issues.length + sum.extra + lost.length, raw: sum.raw.issues + sum.raw.extra,
    backText: lost.map((L) => (L.back == null ? 'not back' : bars(Math.max(1, L.backBar - L.bar)))).join(', '),
    rec: { lost: lost.map((L) => ({ bar: L.bar, beats: L.beats })), back, inTime: sum.bars.inTime, bars: sum.bars.total },
    barLen: bs[P.from] ? bs[P.from].len : 4,
  };
}
// One 'lost' row per bar with notes inside a loss, so the per-bar records (runBars) never call such a bar clean.
function kgIssues(P) {
  const seen = new Set(), out = [];
  P.T.states.forEach((x, k) => { if (x.kgx === undefined) return; const b = barAt(x.n.t); if (seen.has(b)) return; seen.add(b); out.push({ bar: b, m: x.n.m, h: x.n.h, what: 'lost', ms: 0, k }); });
  return out;
}
// Keep Going line on the song screen: before a run what it is, during a run where he is (bar row, lit entry point).
// Keep Going: the note states as the screen shows them; notes inside a loss carry no mark (one event, not a row of ✕)
const kgView = (P) => (P.kg && P.T && P.T.states.some((x) => x.kgx !== undefined) ? new Map([...P.st].map(([n, x]) => [n, x.kgx !== undefined ? { ...x, j: null, press: null, rel: null, short: false } : x])) : P.st);
// The onset to join on while he is lost (lit like the next note in Learn), else null.
const kgEntry = (P) => { if (!P.kg || !P.T || !running(P)) return null; const k = P.T.kgNow(); return k.lost ? k.entry : null; };
function kgHtml(P) {
  if (!kgOn(P) || (P.rs === 'done' && P.kg)) return '';
  const run = running(P) && P.kg && P.T;
  const lit = smode() === 'rhythm' && sview() !== 'blank'; // notes on screen: the entry point is lit there
  if (!run) return SV.kgLive({ say: 'Keep going is on: the click does not stop.', sub: lit ? 'If you slip, do not stop. Wait for the lit notes at the next bar and join.' : 'If you slip, do not stop. Wait for the next bar and join on its first beat.' });
  const k = P.T.kgNow(), now = performance.now() - (P.lat || 0), cb = Math.max(P.from, Math.min(P.to - 1, barAt(P.T.beatAt(now))));
  const lostBars = new Set();
  for (const x of P.T.states) if (x.kgx !== undefined && x.at <= now) lostBars.add(barAt(x.n.t));
  const eb = k.lost && k.entry != null ? barAt(k.entry) : null;
  const n = P.to - P.from, w = Math.min(n, 12), a = Math.max(P.from, Math.min(P.to - w, cb - 3));
  const cells = [];
  for (let b = a; b < a + w; b++) cells.push({ b, k: b === eb ? 'entry' : lostBars.has(b) && b <= cb ? 'lost' : b < cb ? 'past' : b === cb ? 'play' : '' });
  const bs = sbars(), mid = eb != null && bs[eb] && Math.abs(bs[eb].t - k.entry) > 1e-6;
  let say, sub;
  if (k.lost && eb != null) { say = 'Lost the place. Come back in at bar ' + (eb + 1) + '.'; sub = (!lit ? 'Join on ' + (mid ? 'the long note in bar ' + (eb + 1) : 'the first beat of bar ' + (eb + 1)) : mid ? 'Join on the lit note in bar ' + (eb + 1) : 'Bar ' + (eb + 1) + ' starts on the lit notes') + '. Nothing is counted until you are back.'; }
  else if (k.lost) { say = 'Lost the place. Play on to the end.'; sub = 'No bar is left to join; the click goes on.'; }
  else if (k.back != null) { const nb = Math.max(1, barAt(k.back) - barAt(k.from)); say = 'Back in after ' + nb + (nb === 1 ? ' bar' : ' bars') + '. Keep going.'; sub = 'One slip is one event, not a row of mistakes.'; }
  else { say = 'Play on. The click does not stop.'; sub = 'If you slip, do not stop: wait for the next bar and join.'; }
  return SV.kgLive({ say, sub, cells });
}
function rhythmEnd(t) {
  const P = S.sp, s = P.song, perf = smode() === 'perf';
  const sum = P.T.summary((n) => barAt(n.t));
  P.rs = 'done';
  P.live = false;
  const wk = wkMake(P), wkWhere = wk.groups.slice(0, 2).map((g) => `Bar ${barAt(g.t) + 1}, note ${E.noteInBar(s.notes, sbars(), g.n)}: you played ${g.played.map(nm).join(', ')} for ${nm(g.want)}.`).join(' ');
  const key = E.rangeKey(P.from, P.to);
  const LR = E.ladderRules(s), L0 = perf || !scored(s) || P.win ? null : E.rhythmLadder(PV(s), s.id, P.from, P.to, P.hands, LR);
  const sc = E.rhythmScore(P.T, { beatMs: P.bm });
  // the Perform measures for Rhythm too (0.40.0: Rhythm = Perform with the notes shown); Rhythm keeps its own pass rule
  const ps = E.perfScore(P.T, { beatMs: P.bm, presses: P.keys.map((k) => k[0] + P.t0), end: t - (P.lat || 0), barOf: (n) => barAt(n.t), ped: P.ped || [] });
  const kg = P.kg ? kgRes(P, sum) : null; // Keep Going: a loss = one event; a run with a loss never passes (tempo gate)
  const pass = perf ? ps.pass && !(kg && kg.lost.length) : sc.pass;
  const lhr = lhResult(P); // left hand (0.20.0): chord changes on time, Balance, Pedal
  P.chg = lhr.chg;
  const scs = { on: sc.onBeat, total: sc.total, missed: sc.missed, extra: sc.extra, long: sc.lengths.total, short: sc.lengths.short, tempo: sc.tempo, pace: sc.pace };
  const ms = E.recordRun(prog, pidOf(P), key, { ...runRes(P), errs: sum.issues.length + sum.extra + (kg ? kg.lost.length : 0), extra: sum.extra, rhythm: kg ? sum.issues.concat(kgIssues(P)) : sum.issues, ...(kg ? { kg: kg.rec } : {}), dev: P.T.states.map((x) => (x.j && x.j !== 'miss' ? x.d : null)), ms: Math.round(t - P.t0), missed: [...new Set(sum.issues.map((i) => i.m))], pass, sc: scs, ...(perf ? { stops: ps.stops.length, notes: ps.notes } : {}), pf: ps.fields, ...(P.ped && P.ped.length ? { ped: P.ped.map((e) => [Math.round(e.t - P.t0), e.down ? 1 : 0]) } : {}) }, Date.now(), sbars(), { song: P.song });
  saveProg();
  touch('run');
  if (P.pm && !P.loop) { P.pm = false; pm.stop(); } // a bar loop keeps the piano clicking into the next pass
  P.rn++;
  if (!P.off) { P.runs++; (P.rlog || (P.rlog = [])).push({ help: false }); }
  P.sumBar = null;
  P.lastStops = perf ? ps.stops : null;
  afterRun(P, pass);
  // a loop restarts by itself: the result marks stay about 2 s, then the run starts again. Stop / leaving the screen / changing the range clears P.tm.
  if (P.loop && !P.nx && !(S.ses.on && S.ses.over)) {
    P.tm = setTimeout(() => {
      if (S.sp !== P || S.screen !== 'song' || !timed() || P.rs !== 'done' || !P.loop) return;
      rhythmStart(); paintSong();
    }, 2000);
  }
  if (S.ses.on && S.ses.over && !ladBlock()) setTimeout(() => { if (S.sp === P && S.screen === 'song') sesBlockDone(); }, 1500);
  if (perf) {
    const n = sbars().length, whole = P.from === 0 && P.to === n, one = P.hands !== finH(s) ? SV.HAND_LABEL[P.hands] : '';
    const One = one ? one[0].toUpperCase() + one.slice(1) : '';
    let line;
    if (P.win) line = 'Beats ' + winText(P.win) + ': practice for these beats. It does not count toward the bars or the piece.';
    else if (one) line = (P.first ? 'First try today with the ' + one + ': ' + (pass ? 'passed.' : 'not yet.') : 'Practice run with the ' + one + '.') + ' ' + One + ' alone is practice for the piece: its Performance step is both hands.';
    else if (!P.first) line = 'Only the first try of the day counts toward learned. This one is kept as practice.';
    else if (!pass) line = 'First try today: counts as not yet.';
    else if (whole) { const pc = E.pieceCheck(s, PV(s), Date.now(), tzNow()); line = pc.learned ? 'First try today: counts. The piece is learned.' : pc.passed ? 'First try today: counts. Learned check ' + pc.days.length + ' of 2.' : 'First try today: counts. Two passes in a row, then checks on later days.'; }
    else line = 'First try today: counts. Next: more bars, then the whole piece.';
    const bad = new Map();
    for (const i of sum.issues) bad.set(i.bar, (bad.get(i.bar) || 0) + 1);
    const worst = [...bad.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([b, k]) => (b + 1) + ' (' + k + ')');
    P.res = perfRes(P, { ps, sc, pass, chip: !P.first ? ['mut', 'Practice run'] : pass ? ['ok', 'Passed'] : ['no', 'Not yet'], line, where: (worst.length ? 'Most notes off in bar ' + worst.join(', bar ') + '.' : '') + (wkWhere ? ' ' + wkWhere : ''), worst: worst.length ? [...bad.entries()].sort((a, b) => b[1] - a[1])[0][0] : null, extra: lhr.html });
    P.fb = wk.groups.length ? (pass ? 'Passed' : 'Not yet') + ': ' + E.wrongCount(wk.groups) + ' (list below).' : ''; P.fbc = pass ? 'ok' : 'warn';
    if (kg) { P.res = SV.kgResult(kg) + P.res; if (kg.lost.length) { P.fb = kg.say; P.fbc = 'warn'; } }
    if (pass && !P.off) P.cleans = (P.cleans || 0) + 1; // a passed Performance run is a clean run of a session block
    return;
  }
  if (kg) P.res = SV.kgResult(kg);
  if (!scored(s)) { // warm-ups and drills keep the 0.11 wording
    if (sum.clean) { P.rclean++; P.fb = 'Clean and on time · ' + ((ms.r && ms.r.streak) || 1) + ' in a row'; P.fbc = 'ok'; if (!P.off) P.cleans = (P.cleans || 0) + 1; return; }
    P.rclean = 0;
    const rt = rhythmText(P, sum);
    P.fb = kg && kg.lost.length ? kg.say + (sum.issues.length + sum.extra ? ' ' + rt.text : '') : rt.text; P.fbc = sum.extra || sum.issues.some((i) => i.what === 'miss') ? 'bad' : 'warn'; P.sumBar = rt.bar;
    return;
  }
  // graded result and the tempo ladder of this range: two passes in a row at the ladder tempo raise it 10 %
  const L1 = P.win ? null : E.rhythmLadder(PV(s), s.id, P.from, P.to, P.hands, LR), tp = tempoPct(s);
  let lad;
  if (P.win) lad = (pass ? 'Passed' : 'Not yet') + ' at ' + Math.round(tp) + ' %. A beat window is practice: the tempo ladder of these bars stays as it was.';
  else if (tp < L0.tempo - 0.5) lad = `At ${Math.round(tp)} %: below this range's ladder tempo (${L0.tempo} %), so it does not count there.`;
  else if (L1.done) lad = `Passed twice at ${LR.rhythmMax} %: the ladder is done.`;
  else if (L1.tempo > L0.tempo) { lad = pass && L0.passes >= 1 ? `Pass 2 of 2 at ${L0.tempo} %. Next run at ${L1.tempo} %.` : `Clean at ${tp} %: this range's ladder ${tp >= L1.tempo ? 'is now at' : 'moves to'} ${L1.tempo} %.`; if (tp < L1.tempo) { setTempo(s, L1.tempo); saveCfg(); tempoShow(s); } }
  else if (pass) lad = `Pass ${L1.passes} of 2 at ${L1.tempo} %. ` + (L1.tempo >= LR.rhythmMax ? 'One more pass and the ladder is done.' : `One more pass raises the tempo to ${Math.min(LR.rhythmMax, L1.tempo + LR.rhythmStep)} %.`);
  else lad = `Not yet at ${tp} %. Passes so far: ${L1.passes} of 2.`;
  { const bad = new Map(); for (const i of sum.issues) bad.set(i.bar, (bad.get(i.bar) || 0) + 1); const wb = [...bad.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    P.res = (kg ? SV.kgResult(kg) : '') + perfRes(P, { ps, sc, pass, chip: pass ? ['ok', 'Passed'] : ['no', 'Not yet'], line: lad, where: wkWhere, worst: wb ? wb[0] : null, extra: lhr.html }); }
  if (pass) P.rclean++; else P.rclean = 0;
  if (sum.clean) { P.fb = 'Clean and on time · ' + ((ms.r && ms.r.streak) || 1) + ' in a row'; P.fbc = 'ok'; if (!P.off) P.cleans = (P.cleans || 0) + 1; return; }
  const rt = rhythmText(P, sum);
  P.fb = kg && kg.lost.length ? kg.say + (sum.issues.length + sum.extra ? ' ' + rt.text : '') : rt.text;
  P.fbc = pass ? 'ok' : sum.extra || sum.issues.some((i) => i.what === 'miss') ? 'bad' : 'warn';
  P.sumBar = rt.bar;
  if (pass && !P.off) P.cleans = (P.cleans || 0) + 1; // a pass with one missed note or one extra key counts for a block as well
}

// Runs while the song screen is open: moves the Rhythm line, schedules clicks, and repaints while a note fills.
function songFrame() {
  const P = S.sp;
  if (S.screen !== 'song' || !P) return;
  songRaf = requestAnimationFrame(songFrame);
  const t = performance.now();
  let anim = dirty;
  if (P.pm && !(armed(P) || P.rs === 'run' || (P.rs === 'done' && P.loop)) && timed()) { P.pm = false; pm.stop(); }
  if (P.rs === 'click' && P.gr) {
    // the click before the first note (variant C)
    const g = P.gr;
    while (g.t + g.k * g.bm < t + 150) { clickAt(g.t + g.k * g.bm, g.k % g.per === 0); g.last = g.t + g.k * g.bm; g.k++; }
    const beat = Math.floor((t - g.t) / g.bm);
    if (beat !== g.shown) { g.shown = beat; anim = true; }
  }
  if (running(P)) {
    anim = true;
    P.T.tick(t - (P.lat || 0));
    const c = P.click;
    while (c.next < c.end && P.t0 + c.next * P.bm < t + 150) { if (!P.pm && (c.next < 0 || SC().metro || c.always || c.next < c.lead)) clickAt(P.t0 + c.next * P.bm, ((c.next % c.perBar) + c.perBar) % c.perBar === 0); c.next++; }
    if (P.T.over(t - (P.lat || 0))) rhythmEnd(t);
  } else if (!anim && !listen) {
    const bm = beatMsOf(P.song);
    for (const [n, s] of P.st) if (s.press != null && s.rel == null && t - s.press < n.d * bm + 50) { anim = true; break; }
  }
  if (anim && !listen) paintSong();
}

// The parts of the song screen that change while it is open.
/* Learn / Perform song screen (0.40.0, W2-E): the attempt engine read once per new run (mst), the bar map by status, the
   status pill, the result after a Learn try, the Progress panel. */
let mstC = { k: '' };
function mst(s) {
  const log = prog.log || [], last = log[log.length - 1];
  const k = s.id + '|' + log.length + '|' + (last ? last.t + ':' + (last.id || '') : '');
  if (mstC.k === k) return mstC;
  let list = E.readSong(log, s, { id: s.id });
  if (s.base && s.base !== s.id) list = list.concat(E.readSong(log, s, { id: s.base }).filter((a) => a.hands === 'R')).sort((a, b) => a.t - b.t); // right hand of a pattern variant is kept under the piece
  const bs = E.bars(s);
  const rest = { R: [], L: [], B: [] };
  for (const h of ['R', 'L', 'B']) for (let b = 0; b < bs.length; b++) rest[h][b] = !E.sliceNotes(s, b, b + 1, h, bs).length;
  mstC = { k, list, status: E.songStatus(list, s, { barList: bs }), rest };
  return mstC;
}
const curShown = () => (LP.AXIS[smode()] || LP.AXIS.notes)[1];
const learnModeOf = (shown) => (shown ? 'notes' : 'recall');
const barStOf = (c, b, h) => (c.rest[h][b] ? null : (c.status.bars[b] && c.status.bars[b][h]) || { status: 'new', attention: false, reasons: [], why: 'Not played yet.', next: 'Play it once in Learn.' });
// the lowest bar of a range (its status and the rule for the next one)
function lowBar(c, from, to, h) {
  let low = null;
  for (let b = from; b < to; b++) { const x = barStOf(c, b, h); if (x && (!low || E.STATUSES.indexOf(x.status) < E.STATUSES.indexOf(low.status))) low = x; }
  return low;
}
// Trouble spot drill (0.45.0): spots of the open bars from trouble() + transitions(); S.dsp holds the ones a button names
function dreg(spot) {
  const L = S.dsp || (S.dsp = []);
  let i = L.findIndex((x) => x.key === spot.key);
  if (i < 0) { if (L.length > 80) L.length = 0; i = L.push(spot) - 1; }
  return i;
}
function dspotsOf(P) {
  const c = mst(P.song), sb = sbars(), k = c.list.length + ':' + P.from + ':' + P.to + ':' + P.hands + ':' + (P.win || '');
  if (S.dc && S.dc.c === c && S.dc.k === k) return S.dc.v;
  const T = E.trouble(c.list, P.song, { hands: P.hands, status: c.status, barList: sb });
  const tr = E.transitions(c.list, P.song, { hands: P.hands, barList: sb });
  const sp = E.drillSpots(T, tr, { from: P.from, to: P.to, win: P.win || null }, P.song, { barList: sb, max: 8 });
  // thread F: bars that are not joined yet are spots too (a seam that was never crossed in a longer run has no stop to find)
  if (!P.win) { const sf = seamFn(P); for (const x of E.seamSpots(P.song, sb, P.from, P.to, P.hands, sf)) if (!sp.some((y) => y.key === x.key)) sp.push(x); else { const y = sp.find((q) => q.key === x.key); if (x.lhFirst) y.lhFirst = true; } }
  const v = sp.map((x) => ({ ...x, i: dreg(x) }));
  S.dc = { c, k, v };
  return v;
}
// Start the drill on a spot: Learn (or from memory, if that is open) in the smallest window; grows after 3 clean tries.
function drillGo(i) {
  const P = S.sp, spot = (S.dsp || [])[i];
  if (!P || !spot) return;
  const was = smode(), mode = was === 'recall' ? 'recall' : 'notes';
  const frag = { from: P.from, to: P.to, win: P.win || null, label: P.win ? winText(P.win).replace(/^b/, 'B') : SV.barsText(P.from, P.to).toLowerCase() };
  const d = E.drillStart(P.song, spot, frag, sbars());
  const L = d.levels[0];
  // the way back keeps the range, hands, beat window, tempo and the mode (and the Performance bars) it was started from
  const back = { from: P.from, to: P.to, hands: P.hands, win: P.win || null, tempo: tempoPct(P.song), drill: 1, ...(was !== mode ? { mode: was, ...(was === 'perf' ? { pre: P.pre } : {}) } : {}) };
  const lh = spot.lhFirst && P.hands === 'B'; // a seam where the left hand stops: the ladder starts with the left hand alone, the way back is both hands
  goStep({ mode, from: L.from, to: L.to, hands: lh ? 'L' : P.hands, win: L.win }, back);
  S.sp.drill = d;
  S.sp.fb = `${spot.kind === 'seam' ? 'Join' : 'Trouble spot'}: ${spot.title.toLowerCase()}. ${spot.why}`; S.sp.fbc = '';
  show('song'); // the stage switch reads P.drill (Practice), set after goStep painted
}
// After a try inside the drill: 3 clean in a row grow the window one level; the last level is the fragment it came from.
function drillTurn(P, ok) {
  const r = E.drillAfter(P.drill, ok);
  P.drill = r.d;
  P.fb = (P.fb ? P.fb + ' · ' : '') + r.line;
  if (!r.grew) return;
  const L = P.drill.levels[P.drill.lv], b = P.loop;
  Object.assign(P, { from: L.from, to: L.to, win: L.win || null, rclean: 0, loopRow: 0 });
  if (!r.done) return;
  if (b.mode && b.mode !== smode()) { // came from Rhythm / Performance: the card takes it back
    P.nx = { mode: b.mode, from: b.from, to: b.to, hands: b.hands || P.hands, win: b.win || null, kind: 'back', why: 'Whole fragment, 3 clean tries in a row: back to ' + SV.barsText(b.from, b.to).toLowerCase() + '.' };
    return;
  }
  if (b.hands && b.hands !== P.hands) { SC().hands = P.hands = b.hands; saveCfg(); } // a left-hand-first ladder: both hands again
  P.loop = null; P.drill = null;
  P.fb += ' · the drill is over, this is the fragment you started from';
}
function mapHtml(P, open) {
  const s = P.song, c = mst(s), n = sbars().length, sw = $('stripw');
  const wd = (sw && sw.clientWidth) || 360;
  const dsp = open && P.mapSel != null ? dspotsOf(P).find((x) => x.bar === P.mapSel) : null;
  return LP.mapBox({ dr: dsp ? dsp.i : null, n, st: Array.from({ length: n }, (_, b) => barStOf(c, b, P.hands)), from: P.from, to: P.to, hands: P.hands, open, sel: P.mapSel ?? null, cur: { shown: curShown() }, cols: n <= 16 ? n : wd < 560 ? 16 : 23 });
}
// After a Learn try: this try against its bucket (same bars, hands, Learn, notes shown or not)
function learnRes(P, e) {
  if (!e || e.hint || !scored(P.song)) return '';
  const c = mst(P.song), A = c.list.find((a) => a.id === e.id);
  if (!A || !A.done) return '';
  const bk = c.list.filter((a) => a.bucket === A.bucket);
  const bs = E.bucketStats(bk, { tz: tzNow() }), sb = sbars();
  let hard = null;
  for (const x of A.events || []) if (x.problem && x.bar != null && (!hard || x.wrong + x.retries > hard.w)) hard = { bar: x.bar, beat: Math.floor(x.beat - sb[x.bar].t + 1e-6) + 1, w: x.wrong + x.retries };
  const pr = hard && P.to - P.from > 2 ? E.practiceRange(hard.bar, sb.length) : null;
  const sp = hard ? { key: 'try:' + hard.bar + ':' + hard.beat, kind: 'note', bar: hard.bar, beat: hard.beat, at: sb[hard.bar].t + hard.beat - 1, title: `Bar ${hard.bar + 1}, beat ${hard.beat}`, why: 'The hardest place of the last try.' } : null;
  return LP.learnResult({ from: P.from, to: P.to, hands: P.hands, A, bs, hard, practice: pr, mode: smode(), spot: sp && !P.win ? dreg(sp) : null });
}
// Passes still needed for Confirmed, after a Perform try (the lowest bar of the range)
function confText(P) {
  const c = mst(P.song), tp = tempoPct(P.song);
  let need = 2, ver = null;
  for (let b = P.from; b < P.to; b++) {
    const x = barStOf(c, b, P.hands);
    if (!x) continue;
    if (x.status === 'verified' || x.status === 'retained') { ver = ver == null ? x.at : Math.min(ver, x.at); continue; }
    ver = -1; need = Math.min(need, Math.max(0, E.MASTERY.verify.passes - (x.passes || 0)));
  }
  if (ver > 0) return ver === 90 ? 'Confirmed by Perform' : 'Confirmed at 70-89 %; 90 % confirms it fully';
  if (tp < E.MASTERY.verify.low) return 'Practice tempo: passes count for Confirmed from 70 %';
  if (tp < E.MASTERY.verify.full) return 'Passes at 70-89 % confirm it at that tempo; 90 % for full';
  return (E.MASTERY.verify.passes - need) + ' of ' + E.MASTERY.verify.passes + ' passes for Confirmed';
}
function panelHtml(P) {
  const s = P.song, c = mst(s), mode = smode(), [kind, shown] = LP.AXIS[mode] || LP.AXIS.notes, sb = sbars(), n = sb.length;
  const band = E.tempoBand(tempoPct(s));
  const mine = c.list.filter((a) => a.from === P.from && a.to === P.to && a.hands === P.hands);
  const bk = mine.filter((a) => a.kind === kind && a.shown === shown && (kind === 'learn' || a.band === band));
  const bs = E.bucketStats(bk, { tz: tzNow(), others: c.list }), fin = bk.filter((a) => a.done);
  const conf = E.bucketStats(mine.filter((a) => a.kind === 'perform'), { tz: tzNow() }).tempoConfirmed;
  const lm = learnModeOf(shown), spots = [];
  if (cfg.song.pp) {
    const T = E.trouble(c.list, s, { hands: P.hands, status: c.status, barList: sb });
    const inR = (b) => b >= P.from && b < P.to;
    for (const x of dspotsOf(P).slice(0, 3)) spots.push({ t: x.title + '.', d: x.why, dr: x.i });
    for (const b of T.together.filter(inR).slice(0, 1)) spots.push({ t: `Bar ${b + 1}, both hands.`, d: 'Each hand alone is steady; together it is not.', go: { mode: lm, from: b, to: b + 1, hands: 'R' }, a: `Bar ${b + 1}, hands apart` });
    for (const b of T.solved.filter(inR).slice(0, 1)) spots.push({ t: `Bar ${b + 1}.`, d: 'Was hard in the first 5 tries, steady now.' });
  }
  return LP.progressPanel({
    open: !!cfg.song.pp, from: P.from, to: P.to, hands: P.hands, kind, bs, frag: c.status.fragment(P.from, P.to, P.hands), low: lowBar(c, P.from, P.to, P.hands), conf,
    trend: fin.slice(-30).map((a) => ({ p: a.problem, cold: a.gapH != null && a.gapH >= E.MASTERY.gap.coldH })),
    facts: kind === 'learn' ? LP.factsHtml(LP.bucketFacts(bs)) : '', ret: E.retention(bk), spots: spots.slice(0, 5), kinds: fin.length ? E.classCounts(fin.slice(-5)) : null,
  });
}

// The seam records of the piece for the preview (thread F): read from the run log, again only when it grew.
function seamFn(P) { // (bar, hands = the screen's hands) -> the seam record
  const k = P.song.id + ':' + P.hands + ':' + prog.log.length;
  if (!P.smK || P.smK !== k) {
    P.smK = k; P.smM = null;
    try { P.smM = E.seamRecords(E.readSong(prog.log, P.song, { barList: sbars() }), P.song, { barList: sbars(), log: prog.log }); } catch (err) { addLog('seams: ' + err.message); }
  }
  return (bar, h = P.hands) => E.seamOf(P.smM, bar, h);
}
function paintSong() {
  const P = S.sp;
  if (S.screen !== 'song' || !P || !kb) return;
  dirty = false;
  paintFp();
  const s = P.song, c = SC(), mode = smode(), tm = timed(), now = performance.now(), bs = sbars();
  const cur = !tm && P.idx < P.steps.length ? P.steps[P.idx] : null;
  const box = $('tl');
  const nowT = now - (tm ? P.lat || 0 : 0); // Rhythm / Performance: keys are judged `lat` ms back, so the line is drawn there too
  const phT = tm && running(P) ? P.T.beatAt(nowT) : tm && armed(P) ? P.wt : null;
  const sl = box.scrollLeft;
  const fing = c.fingers !== false;
  const blank = (k, big, sub, extra = '', cls = '') => `<div class="blank"><span class="k">${k}</span><span class="big${cls}">${big}</span><span class="s">${sub}</span>${extra}</div>`;
  let html, ovl = '', stf = null;
  const sv = sview();
  // the eye (0.44.0): shown where notes are on screen; the box takes `eye` while it is held (CSS shows the hidden letters)
  { const eb = $('eyebar'), can = sv !== 'perf' && sv !== 'blank';
    if (eb) {
      if (!can && eye.on) eyeOff(true);
      if (eb.hidden === can) eb.hidden = !can;
      const bt = $('eyeBtn'), ln = $('eyeLine'), tx = stageNow(P) === 'explore' || (ladInfo() && curShown()) ? 'Note letters are shown here.' : eye.on ? 'Letters shown while you hold. This hold is saved as a hint, not as a mistake.' : 'No letters. Hold the eye to see them; let go and they are gone.';
      if (bt.classList.contains('on') !== eye.on) bt.classList.toggle('on', eye.on);
      if (ln.textContent !== tx) ln.textContent = tx;
    }
    // Explore, and the notes steps of a lesson, always show the letters (Viktor 2026-12-15: "В эксплор я хочу видеть ноты названия", "в лесонс подписи нот");
    // Practice and Perform keep the eye (letters only while held)
    const sure = can && (stageNow(P) === 'explore' || (!!ladInfo() && curShown()));
    box.classList.toggle('eye', eye.on || sure); }
  if (mode === 'recall' && !P.rev && P.playT == null && sv !== 'staff') {
    const hs = P.hint >= 0 && P.steps[P.hint];
    html = hs ? blank('Hint · next note', hesc(stepNames(hs)), 'The key is lit below until you play it.', '', ' hint') : blank('From memory', SV.barsText(P.from, P.to), SV.HAND_LABEL[P.hands] + ' · ' + P.steps.length + ' steps · no timeline, no marker');
  } else if (mode === 'perf' && running(P)) {
    const nb = P.to - P.from, cb = Math.max(0, Math.min(nb - 1, barAt(P.T.beatAt(nowT)) - P.from));
    html = blank('Performance', 'Bar ' + (P.from + cb + 1), 'of ' + nb + (P.from ? ' · bars ' + (P.from + 1) + '–' + P.to : ''), `<div class="pips">${Array.from({ length: nb }, (_, i) => `<i class="${i < cb ? 'on' : i === cb ? 'cur' : ''}"></i>`).join('')}</div>`);
  } else if (mode === 'perf' && P.rs === 'idle' && P.playT == null) {
    const n = bs.length, whole = P.from === 0 && P.to === n, pc = E.pieceCheck(s, PV(s), Date.now(), tzNow());
    const ch = E.rangeChips(s, PV(s), P.from, P.to, P.hands);
    const st = whole && P.hands === finH(s) ? (pc.learned ? 'Learned: the first try of the day passed on two days.' : pc.passed ? 'Passed twice in a row. Learned check ' + pc.days.length + ' of 2' + '.' : 'Not passed yet. Learned = first try of the day passes twice, the next day and 4+ days later.') : ch.perf.runs ? 'Passes in a row: ' + ch.perf.streak + '.' : 'Not tried yet.';
    html = blank('Performance', whole ? 'Whole piece' : SV.barsText(P.from, P.to), (P.to - P.from) + ' bars · ' + SV.HAND_LABEL[P.hands] + ' · ' + Math.round(songBpm(s)) + ' bpm', `<span class="meta" style="margin-top:6px">${hesc(st)}${E.firstTry(PV(s), s.id, P.from, P.to, P.hands, Date.now(), tzNow()) ? ' The next run is the first try today: it counts.' : ' First try today is done: more runs are practice.'}</span>`);
  } else if (sv === 'staff') {
    // Songs on the staff (0.26.0): grand staff, built only when something on it changed (stfC); the playhead moves below
    const lhC = !!(s.base && scored(s) && cfg.song.lhv === 'chords' && (mode === 'notes' || mode === 'rhythm'));
    const live = mode === 'recall' && !P.rev && P.playT == null, played = new Set(), marks = new Map();
    for (const [n, x] of P.st) { if (x.kgx !== undefined) continue; if (x.press != null) played.add(n); if (x.j || x.short) marks.set(n, x.j === 'ok' && x.short ? 'short' : x.j || 'short'); } // Keep Going: notes inside a loss get no mark
    const hint = new Set(mode === 'recall' && P.hint >= 0 && P.steps[P.hint] ? P.steps[P.hint].notes : []);
    const curT = (mode === 'notes' || live) && P.playT == null && cur ? cur.t : kgEntry(P);
    const wrong = curT != null && P.wrongM != null ? { m: P.wrongM, h: P.wrongH || 'R', t: P.wrongT } : null;
    // after a run (0.28.0): red heads for the keys played (two per note at most), the missed note keeps its colour with a red ring
    const wkG = wkOn(P) && mode !== 'perf' ? P.wk.groups : null;
    const wrongs = wkG ? wkG.flatMap((g, i) => g.played.slice(0, 2).map((m, k) => ({ t: g.t, m, h: g.h, k, sel: i === P.wkSel }))) : null;
    const fd = mode === 'recall' ? fadeId() : 'off', fo = E.fadeOf(fd); // Recall help level (thread F): what the staff shows while the try is on
    const fshow = fd === 'off' || !live ? null : fo.notes === 'all' ? 'all' : new Set([...E.firstOnsets(s, bs, P.from, P.to, P.hands, P.win), ...played]);
    const o = { song: s, bars: bs, label: (m) => E.songLabel(s, m), from: P.from, to: P.to, hands: P.hands, win: P.win, widthPx: box.clientWidth || 360, names: false, eye: true, fingers: (mode === 'notes' && fing) || (fd !== 'off' && fo.fingers && fing), guides: c.guides !== false, chords: s.base && scored(s) ? E.harmSegs(s) : null, lhChords: lhC, mode: mode === 'recall' ? 'recall' : mode === 'rhythm' ? 'rhythm' : 'learn', ph: true, fedit: mode === 'notes' && fing && !lhC, fsel: P.fsel ? new Set(P.fsel.ns) : null, curT, wrong, show: fshow || (live ? played : 'all'), past: mode === 'rhythm' || (mode === 'recall' && !live) ? new Set() : played, hint, bad: wkG && !tm ? new Set(wkG.map((g) => g.n)) : (mode === 'recall' && P.rev) || (mode === 'notes' && P.live) ? P.bad : null, marks: mode === 'rhythm' ? marks : null, wrongs };
    const key = [s.id, P.from, P.to, P.hands, P.win ? P.win.join('-') : '', o.widthPx, mode, fd, o.names, o.fingers, o.guides, lhC, fpRev, P.fsel ? P.fsel.k : '', curT, wrong ? wrong.m + wrong.h + wrong.t : '', live, P.rev, [...played].map((n) => s.notes.indexOf(n)).join('.'), [...hint].length && P.hint, P.rev || (mode === 'notes' && P.live) ? P.bad.size : 0, [...marks.values()].join(''), wrongs ? wrongs.map((q) => q.t + ':' + q.m + (q.sel ? '*' : '')).join(',') : ''].join('|');
    if (!stfC || stfC.k !== key) stfC = { k: key, r: STF.songStaff(o), si: -1 };
    html = `<div class="stbox${stfC.r.systems.length > 2 ? ' many' : ''}">${stfC.r.systems.map((q) => q.html).join('')}</div>`;
    stf = { t: phT != null ? phT : P.playT, cur: curT };
    // the next left-hand position (thread F): small, above the staff, in the last beat before a seam that is not joined yet
    { const sl2 = $('nxslot');
      if (sl2) {
        let np = null;
        if (P.playT == null && !P.rev) {
          let beat = mode === 'rhythm' ? phT : cur ? cur.t : null;
          const nxt = mode === 'notes' && cur ? P.steps[P.idx + 1] : null;
          if (nxt && barAt(nxt.t) > barAt(cur.t)) beat = bs[barAt(cur.t)].t + bs[barAt(cur.t)].len - 0.01; // the last step of a bar: the next one is across the seam
          np = beat == null ? null : E.previewAt({ song: s, bs, map: P.lhm || (P.lhm = E.lhBars(s, bs)), beat, from: P.from, to: P.to, hands: P.hands, seam: seamFn(P) });
        }
        const h = np ? SV.nextPosHtml(np.keys, np.keys.map(nm).join(' + '), np.bar) : '';
        if (sl2.dataset.k !== h) { sl2.dataset.k = h; sl2.innerHTML = h; }
      } }
    if (P.rs === 'click' && P.gr) {
      const g = P.gr, per = g.per, k = Math.floor((now - g.t) / g.bm), on = k >= 0 ? ((k % per) + per) % per : -1;
      ovl = `<div class="ovl"><div class="bts">${Array.from({ length: per }, (_, i) => `<span class="${on === i ? 'on' + (i === 0 ? ' a1' : '') : ''}">${i + 1}</span>`).join('')}</div><div class="s"><b>The click is running.</b><br>Come in on any click when ready. Your first note is placed on the nearest click.</div></div>`;
    }
  } else {
    const showNotes = !(mode === 'perf' && armed(P)) && !(mode === 'rhythm' && c.view === 'blank' && P.rs !== 'done');
        const lhv = s.base && scored(s) ? { chords: E.harmSegs(s), lhChords: cfg.song.lhv === 'chords' && (mode === 'notes' || mode === 'rhythm'), pedal: !!cfg.song.pedal, pedRes: P.rs === 'done' ? P.pedRes : null, late: P.rs === 'done' && P.chg && P.chg.late ? P.chg.late : null } : {};
    // the key played (0.28.0): a red pill on the note's box, live on the current note in Learn, after a run on every note
    // with a wrong key (Performance keeps its box without them, as in the mockup)
    const wkG = wkOn(P) && mode !== 'perf' ? P.wk.groups : null, pills = new Map();
    if (wkG) wkG.forEach((g, i) => pills.set(g.n, { text: wkPill(g), sel: i === P.wkSel }));
    else if (mode === 'notes' && P.wrongM != null && (P.wrongN || cur)) pills.set(P.wrongN || E.nearestNote(cur.notes, P.wrongM), { text: '✗ ' + nm(P.wrongM) });
    html = SV.timeline(s, { ...lhv, from: P.from, to: P.to, hands: P.hands, win: P.win, curT: mode === 'notes' && P.playT == null && cur ? cur.t : kgEntry(P), names: false, eye: true, fingers: mode === 'notes' && fing, playT: P.playT, wrongT: mode === 'notes' ? P.wrongT : null, bad: wkG && !tm ? new Set(wkG.map((g) => g.n)) : mode === 'recall' || (mode === 'notes' && P.live) ? P.bad : null, pills, width: box.clientWidth, st: kgView(P), now: nowT, beatMs: P.T ? P.bm : beatMsOf(s), phT, blank: !showNotes });
    if (P.rs === 'click' && P.gr) {
      const g = P.gr, per = g.per, k = Math.floor((now - g.t) / g.bm), on = k >= 0 ? ((k % per) + per) % per : -1;
      ovl = `<div class="ovl"><div class="bts">${Array.from({ length: per }, (_, i) => `<span class="${on === i ? 'on' + (i === 0 ? ' a1' : '') : ''}">${i + 1}</span>`).join('')}</div><div class="s"><b>The click is running.</b><br>Come in on any click when ready. Your first note is placed on the nearest click.</div></div>`;
    }
  }
  if (stf) {
    // the staff is redrawn only when it changed; the Rhythm line / Listen position moves on it every frame
    const bk = stfC.k + '|' + ovl;
    if (box.dataset.sk !== bk) {
      // a rebuild replaces the scroll box: keep where it was so the line does not jump back to the top on every note
      const ob = box.querySelector('.stbox'), oy = ob ? ob.scrollTop : 0;
      box.innerHTML = html + ovl; box.dataset.sk = bk;
      const nb = oy && box.querySelector('.stbox');
      if (nb) { nb.style.scrollBehavior = 'auto'; nb.scrollTop = oy; nb.style.scrollBehavior = ''; }
    }
    box.classList.add('stf');
    const sys = stfC.r.systems, svgs = box.querySelectorAll('svg.staff.song'), inS = (q, t) => t != null && t >= q.tFrom - 1e-3 && t < q.tTo - 1e-3;
    sys.forEach((q, i) => {
      const ln = svgs[i] && svgs[i].querySelector('.ph');
      if (!ln) return;
      if (inS(q, stf.t)) { const x = q.xAt(stf.t).toFixed(1); ln.setAttribute('x1', x); ln.setAttribute('x2', x); ln.setAttribute('visibility', 'visible'); } else if (ln.getAttribute('visibility') !== 'hidden') ln.setAttribute('visibility', 'hidden');
    });
    // more than two lines: the box scrolls inside and keeps the line with the current note (or the playhead) in view
    const t = stf.t != null ? stf.t : stf.cur, si = sys.findIndex((q) => inS(q, t)), sb = box.querySelector('.stbox');
    // (an svg has no offsetTop: measure with getBoundingClientRect; 0.29.1, the box never moved before)
    if (si >= 0 && sb && sb.scrollHeight > sb.clientHeight + 2 && svgs[si] && (si !== stfC.si || box.dataset.si !== String(si))) {
      const y = Math.max(0, Math.min(sb.scrollHeight - sb.clientHeight, sb.scrollTop + svgs[si].getBoundingClientRect().top - sb.getBoundingClientRect().top - 2));
      if (Math.abs(y - sb.scrollTop) > 1) sb.scrollTop = y;
      // and the screen itself: a line below the fold (short screens) is brought into view
      const r = svgs[si].getBoundingClientRect(), sc = box.closest('.scroll'), cr = sc ? sc.getBoundingClientRect() : { top: 0, bottom: innerHeight };
      const vb = Math.min(cr.bottom, sb.getBoundingClientRect().bottom + 2);
      if (sc && P && (running(P) || (P.live && P.keys.length)) && (r.bottom > vb || r.top < cr.top)) sc.scrollTop += r.bottom > vb ? Math.min(r.bottom - vb + 8, r.top - cr.top - 8) : r.top - cr.top - 8;
    }
    if (si >= 0) { stfC.si = si; box.dataset.si = String(si); }
  } else {
    box.innerHTML = html + ovl;
    box.dataset.sk = '';
    box.classList.remove('stf');
    box.scrollLeft = sl;
  }
  // when the range is wider than the screen, keep the current step, the line or the playback in view
  if (box.scrollWidth > box.clientWidth + 2) {
    const mark = box.querySelector('.ph') || box.querySelector(P.playT != null ? '.nb.play .edge' : '.col');
    if (mark) {
      const x = +(mark.getAttribute('x1') || mark.getAttribute('x'));
      if (x < box.scrollLeft + 40 || x > box.scrollLeft + box.clientWidth - 120) box.scrollLeft = Math.max(0, x - 60);
    }
  }
  const ph = s.phrases.findIndex((p) => p.from === P.from && p.to === P.to);
  const nBars = bs.length;
  $('phName').textContent = mode === 'perf' ? (P.from === 0 && P.to === nBars ? 'Whole piece' : 'Section') : P.loop ? 'Loop' : ph >= 0 ? 'Phrase ' + (ph + 1) + (s.phrases[ph].name ? ' · ' + s.phrases[ph].name : '') : P.to - P.from === 1 ? 'Bar ' + (P.from + 1) : 'Bars';
  if (P.win && mode !== 'perf') $('phName').textContent = (P.loop ? 'Loop · ' : '') + winText(P.win).replace(/^b/, 'B'); // 0.42.0: a beat window names its beats
  // Circle progression: the screen names the chord and says what each hand plays in it
  let chordLine = '';
  if (s.chords) {
    const st = !tm ? P.steps[Math.min(P.idx, P.steps.length - 1)] : null;
    const ci = Math.min(s.chords.length - 1, st ? barAt(st.t) : P.T && P.rs === 'run' ? barAt(P.T.beatAt(nowT)) : 0);
    $('phName').textContent = 'Chord: ' + s.chords[ci];
    chordLine = chordText(P, ci);
  }
  { const cl = $('chln'); if (cl.hidden !== !chordLine) cl.hidden = !chordLine; if (cl.textContent !== chordLine) cl.textContent = chordLine; }
  $('phMeta').textContent = SV.barsText(P.from, P.to).toLowerCase() + ' · ' + SV.HAND_LABEL[P.hands] + (tm ? ' · ' + Math.round(songBpm(s)) + ' bpm (' + Math.round(tempoPct(s)) + ' %)' : '');
  // the strip follows the runs (its bars and levels change only when a run is stored or the range changes)
  const sw = $('stripw'), sk = scored(s) ? [s.id, P.rn, P.from, P.to, P.hands, (prog.log || []).length, !!cfg.song.map, P.mapSel, curShown(), sw && sw.clientWidth < 560].join() : '';
  if (sw && sw.dataset.k !== sk) {
    sw.dataset.k = sk; sw.classList.toggle('fold', !cfg.song.map); sw.innerHTML = mapHtml(P, !!cfg.song.map);
    // a long piece (Shchedryk: 69 bars) scrolls in its strip: keep the bars being played in view (0.29.0)
    const c = sw.querySelector('.c.in');
    if (c && sw.scrollWidth > sw.clientWidth + 1) { const cr = c.getBoundingClientRect(), wr = sw.getBoundingClientRect(); if (cr.left < wr.left + 56 || cr.right > wr.right - 12) sw.scrollLeft += cr.left - wr.left - 64; }
  }
  // status of this range (0.40.0): the lowest bar's status, orange when a bar needs attention. Replaces the chips
  // Learn n/2, Recall n/2, Rhythm, Performance (the piece's next step still follows them: piece.js nextStep)
  const path = scored(s) ? LP.statusPill(mst(s).status.fragment(P.from, P.to, P.hands)) : '';
  const pe = $('path');
  if (pe.dataset.k !== path) { pe.dataset.k = path; pe.innerHTML = path; }
  // the trouble spot drill panel (0.45.0)
  { const db = $('drillbox');
    if (db) {
      const d = P.drill, l = P.loop;
      let h = d && l ? SV.drillPanel({ title: d.spot.title, why: d.spot.why, chips: d.levels.map((x, i) => ({ label: x.label || 'whole fragment', on: i === d.lv })), row: d.row, need: d.need, grew: d.grew, last: d.lv === d.levels.length - 1, back: l.win ? winText(l.win).replace(/^b/, 'B') : SV.barsText(l.from, l.to) }) : '';
      // bars that are not joined yet: one button each, the drill's own ladder (1 beat each side, 1 bar, 2 bars, the fragment)
      if (!h && !d && scored(P.song) && !S.ses.on && !P.o && !P.win && !P.join && (mode === 'notes' || mode === 'recall') && P.to - P.from >= 2) {
        const sps = dspotsOf(P).filter((x) => x.kind === 'seam' && x.u != null);
        if (sps.length) h = SV.seamRow(sps);
      }
      if (db.dataset.k !== h) { db.dataset.k = h; db.innerHTML = h; }
    } }
  // the lesson's ladder card (0.26.0): repainted when its step, count or warning changes
  const jw = $('joinw');
  if (jw) { const jh = SV.joinBlock(joinInfo(), lhmOk()); if (jw.dataset.k !== jh) { jw.dataset.k = jh; jw.innerHTML = jh; } }
  const lc = $('ladc');
  if (lc) {
    const gi = gdInfo(), li = gi ? null : ladInfo(), lh = gi ? GV.guideCard(gi) : li ? SV.ladderCard(li) : '';
    if (lc.dataset.k !== lh) { lc.dataset.k = lh; lc.innerHTML = lh; const c = $('gdclock'); if (c && G) c.textContent = GV.sitClock(G); }
    // 0.40.4: in a lesson the mode / bars / hands row and its line fold away (Bars · hands opens them); the session strip
    // leaves the lesson goal and the time-up note to this card
    const sc = lc.closest('.songsc');
    if (sc) { sc.classList.toggle('inles', !!(li || gi)); sc.classList.toggle('ctlon', !!cfg.song.lesCtl); }
    const se = appEl.querySelector('.ses2');
    if (se && se.dataset.l !== (li ? '1' : '0')) paintSesStrip();
  }
  const f = $('sfb');
  let txt = P.fb, cls = P.fbc;
  if (tm && P.rs !== 'done') {
    cls = P.steps.length ? '' : P.fbc;
    txt = !P.steps.length ? P.fb
      : P.rs === 'idle' ? (mode === 'rhythm' && scored(s) && !E.rangeRuns(PV(s), s.id, P.from, P.to, 'n', P.hands).length && !E.rangeRuns(PV(s), s.id, P.from, P.to, 'c', P.hands).length ? 'Rhythm does not wait for you. Learn the notes first: there the next note waits. ' : '') + (mode === 'perf' ? (SC().metro ? 'Press Start: the click runs, come in on any click. Nothing stops until the last bar.' : 'Press Start, then play the first note. Nothing stops until the last bar.') : SC().metro && !P.pm ? 'Press Start: the click runs at once. Come in on any click when ready.' : 'Press Start, then play the first note: the line starts with it.')
      : P.rs === 'click' ? 'The click is running. Come in on any click when ready.'
      : P.rs === 'wait' ? (P.pm ? 'The piano is clicking. Start on a click when you are ready: the line starts with your first note.' : 'Play the first note when you are ready. The line starts with it.')
      : P.snap != null && !P.pm ? `First note ${Math.abs(P.snap)} ms ${P.snap > 0 ? 'before' : 'after'} a click: placed on it.` : mode === 'perf' ? 'Keep going: nothing stops.' : 'Keep going, the line does not wait.';
  } else if (!txt) txt = mode === 'recall' ? (P.help ? 'Hint used in this run: it does not count.' : P.idx ? 'Keep going.' : 'Start with the first note when ready.') : cur && P.idx === 0 && !P.rn ? (sv === 'staff' ? startLineStaff(cur) : startLine(cur)) : ' ';
  f.className = 'fb ' + cls;
  f.textContent = txt;
  $('sst').textContent = P.rn ? 'Runs ' + P.rn : '';
  const bt = [];
  if (tm && P.rs === 'done') {
    if (mode === 'rhythm' && P.sumBar != null && P.to - P.from > 1) bt.push(`<button class="btn" data-act="song-loop" data-v="${P.sumBar}">Loop bar ${P.sumBar + 1}</button>`);
    if (!scored(s) && P.fbc === 'ok' && P.rclean >= c.solid && tempoPct(s) < 100) bt.push(`<button class="btn pri" data-act="song-tempo-up">Tempo ${Math.min(100, Math.round(tempoPct(s)) + 10)} %</button>`);
    if (!P.nx && !scored(s)) bt.push('<button class="btn" data-act="song-start">Again</button>'); // scored: the result block has Again
  }
  if (P.loop && P.loop.from != null) bt.push('<button class="btn" data-act="song-unloop">Back to ' + (P.loop.win ? winText(P.loop.win) : SV.barsText(P.loop.from, P.loop.to).toLowerCase()) + '</button>');
  else if (P.win) bt.push('<button class="btn" data-act="song-nowin">Whole ' + SV.barsText(P.from, P.to).toLowerCase() + '</button>'); // 0.42.0: leave the beat window
  const sbn = $('sumBtns'), want = bt.join('');
  if (sbn.dataset.k !== want) { sbn.dataset.k = want; sbn.innerHTML = want; }
  const rb = $('runBtn');
  if (tm) { const tx = running(P) || armed(P) ? 'Stop' : 'Start'; if (rb.textContent !== tx) { rb.textContent = tx; rb.classList.toggle('pri', tx === 'Start'); } }
  const hb = $('hintBtn');
  if (hb) hb.disabled = P.rev || !P.steps.length;
  const ms = $('msrc');
  if (ms) { const mh = SV.metroSrc(metroSrcInfo()); if (ms.dataset.k !== mh) { ms.dataset.k = mh; ms.innerHTML = mh; } }
  { const kw = $('kgw'); if (kw) { const kh = kgHtml(P); if (kw.dataset.k !== kh) { kw.dataset.k = kh; kw.innerHTML = kh; } } } // Keep Going line
  // result block and the Next card
  const rs = $('sres'), rk = (tm && P.rs === 'done' ? P.res : !tm && P.lres && (P.keys === P.lresK || !P.keys.length) ? P.lres : '') + wkCardHtml(P);
  if (rs.dataset.k !== rk) { rs.dataset.k = rk; rs.innerHTML = rk; }
  { // attempts of this bucket (0.45.0): nothing while a run is live
    const aw = $('satw'), live = running(P) || (P.live && P.keys.length), last = (prog.log || [])[(prog.log || []).length - 1];
    if (aw) {
      const ak = scored(s) && !live ? [s.id, (prog.log || []).length, last && last.t, P.from, P.to, P.hands, mode, stageNow(P), P.triSel ?? '', Math.round(tempoPct(s))].join() : '';
      if (aw.dataset.k !== ak) { aw.dataset.k = ak; aw.innerHTML = ak ? triHtml(P) : ''; }
    }
  }
  const pw = $('ppw');
  if (pw && scored(s) && !(running(P) || (P.live && P.keys.length))) {
    const pk = [mstC.k, P.from, P.to, P.hands, mode, Math.round(tempoPct(s)), !!cfg.song.pp].join();
    if (pw.dataset.k !== pk) { pw.dataset.k = pk; pw.innerHTML = panelHtml(P); }
  } else if (pw && !scored(s) && pw.innerHTML) { pw.dataset.k = ''; pw.innerHTML = ''; }
  const nxh = P.nx && P.nx.kind === 'lhnext' ? `<div class="nextc"><p class="cap" style="margin:0">Next</p><div class="h2">Next left hand · ${hesc(E.patName(s, P.nx.pat))}</div><div class="why">${hesc(P.nx.why)}</div><div class="btns"><button class="btn pri" data-act="sg" data-x="lhgo" data-id="${hesc(s.base)}" data-v="${P.nx.pat}">Try ${hesc(E.patName(s, P.nx.pat))}</button><button class="btn" data-act="song-restart">Stay with ${hesc(E.patName(s, s.pat))}</button></div></div>` : P.nx ? (P.nx.kind === 'back' ? `<div class="nextc"><p class="cap" style="margin:0">Next</p><div class="h2">Back to ${hesc(SV.barsText(P.nx.from, P.nx.to).toLowerCase())}</div><div class="why">${hesc(P.nx.why)}</div><div class="btns"><button class="btn pri" data-act="song-unloop">Back to ${hesc(SV.barsText(P.nx.from, P.nx.to).toLowerCase())}</button><button class="btn" data-act="song-restart">Loop again</button></div></div>` : SV.nextCard(P.nx, 'Again ' + SV.barsText(P.from, P.to).toLowerCase())) : '';
  const nx = $('snext');
  if (nx.dataset.k !== nxh) { nx.dataset.k = nxh; nx.innerHTML = nxh; /* no auto-scroll to the Next card (Viktor 2026-12-15) */ }
  // keyboard: hidden while Performance runs; Learn lights the next keys in hand colours with fingers; Recall only a Hint
  const kbb = $('kbblk'), hideKb = kbOff() || (mode === 'perf' && (running(P) || armed(P)));
  if (kbb.hidden !== hideKb) kbb.hidden = hideKb;
  { const ks = $('kbShow'), kt = $('kbTop'), off = kbOff(), can = V.midiOk(S.midi); if (ks.hidden !== !off) ks.hidden = !off; if (kt.hidden !== !can) kt.hidden = !can; }
  const o = {}, labels = {}, fingers = {};
  let tgt = [];
  if (P.playT != null) tgt = P.notes.filter((n) => n.t <= P.playT && P.playT < n.t + n.d);
  else if (mode === 'recall') tgt = P.hint >= 0 && P.steps[P.hint] ? P.steps[P.hint].notes : [];
  else if (mode === 'notes') tgt = cur && eye.on ? cur.notes : []; // the next key lights only while the eye is held (0.44.0, Viktor 2026-12-14)
  else if (mode === 'rhythm' && eye.on && c.view !== 'blank') tgt = phT != null && P.rs === 'run' ? P.notes.filter((n) => n.t <= phT + 0.05 && phT < n.t + n.d) : P.rs === 'done' || !P.steps.length ? [] : P.steps[0].notes;
  const lbl = eye.on || mode === 'recall'; // letters on the screen piano: a Hint in Recall, or while the eye is held
  if (s.base && cfg.song.lhv === 'chords' && (mode === 'notes' || mode === 'rhythm')) tgt = tgt.filter((n) => n.h === 'R'); // song-book view: you build the chord
  for (const n of tgt) { o[n.m] = n.h === 'R' ? 'rh' : 'lh'; if (lbl) labels[n.m] = E.songLabel(s, n.m).replace(/\d+$/, ''); if (E.fOf(n) && mode === 'notes' && fing) fingers[n.m] = String(E.fOf(n)); }
  held.forEach((_, k) => { if (!o[k]) o[k] = 'held'; });
  if (tm) {
    for (const [n, x] of P.st) if (x.press != null && x.rel == null && held.has(n.m)) o[n.m] = n.h === 'R' ? 'rh2' : 'lh2';
    P.extra.forEach((k) => (o[k] = 'bad'));
  } else {
    const v = P.m.view();
    for (const k in v) {
      const n = cur && cur.notes.find((x) => x.m === +k);
      o[k] = v[k] === 'bad' ? 'bad' : n ? (n.h === 'R' ? 'rh2' : 'lh2') : mode === 'recall' && !(P.hint >= 0) ? 'held' : 'ok';
    }
    for (const [n, x] of P.st) if (x.rel == null && held.has(n.m) && o[n.m] !== 'bad') o[n.m] = mode === 'recall' ? 'held' : n.h === 'R' ? 'rh2' : 'lh2';
    // 0.28.0: the key played stays red, with its name, until the next right key (it used to show only while held)
    if (P.wrongM != null && !P.m.done && o[P.wrongM] !== 'rh2' && o[P.wrongM] !== 'lh2') { o[P.wrongM] = 'bad'; labels[P.wrongM] = E.songLabel(s, P.wrongM).replace(/\d+$/, ''); }
  }
  // after a run: the card's row lights both keys, the one played red, the right one marked (0.28.0)
  const wg = wkOn(P) && P.wk.groups[P.wkSel];
  if (wg && P.playT == null) {
    o[wg.want] = 'tgt'; labels[wg.want] = E.songLabel(s, wg.want).replace(/\d+$/, '');
    for (const m of wg.played) { o[m] = 'bad'; labels[m] = E.songLabel(s, m).replace(/\d+$/, ''); }
  }
  kb.paint(o, labels, fingers);
  const fl = $('fleg'), showFl = mode === 'notes' && fing && tgt.some((n) => E.fOf(n));
  if (fl.hidden === showFl) fl.hidden = !showFl;
}

/* Delay calibration (0.16.0): 8 clicks at 100 bpm through this device's speaker; any key with each click. The median of
   key - click is the delay, kept per device in cfg.lat; Rhythm and Performance shift every key by it. */
let cal = null;
function calStart() {
  calStop();
  const P = S.sp;
  if (P && (running(P) || armed(P))) { startRun(); paintSong(); } // keys are taps now: a run that was going is closed
  let a;
  try { a = audio(); latGuess(); } catch (_) { toast('No sound output available'); return; }
  const bm = E.CALIBRATION.beatMs, t = performance.now() + 600;
  cal = { st: 'tap', taps: [], clicks: [], nodes: [], t, bm, tm: 0 };
  for (let i = 0; i < E.CALIBRATION.clicks; i++) { cal.clicks.push(t + i * bm); cal.nodes.push(clickAt(t + i * bm, i % 4 === 0)); }
  cal.tm = setTimeout(calDone, 600 + E.CALIBRATION.clicks * bm + 500);
  S.sheet = 'songcal';
  paintSheet();
  if (a.state !== 'running') a.resume();
}
// Closing the sheet also silences the clicks that are still to come (0.23.0: they went on for some seconds).
function calStop() {
  if (cal) { clearTimeout(cal.tm); for (const o of cal.nodes || []) { try { if (o) { o.onended = null; o.stop(); o.disconnect(); } } catch (_) { /* already over */ } } }
  cal = null;
}
function calKey(t) {
  if (!cal || cal.st !== 'tap') return;
  cal.taps.push(t);
  if (cal.taps.length >= E.CALIBRATION.clicks && t > cal.clicks[cal.clicks.length - 1] - cal.bm / 2) { clearTimeout(cal.tm); calDone(); return; }
  paintSheet();
}
function calDone() {
  if (!cal) return;
  const r = E.calibrate(cal.taps, cal.clicks);
  cal.old = latMs().ms;
  Object.assign(cal, r, { st: r.ok ? 'ok' : 'bad' });
  if (r.ok) { cfg.lat = { ms: Math.max(0, r.ms), t: Date.now(), spread: r.spread }; cal.ms = cfg.lat.ms; saveCfg(); const b = $('calBtn'); if (b) b.textContent = 'Delay ' + cfg.lat.ms + ' ms'; }
  paintSheet();
}
const calSheetHtml = () => SV.calSheet({ st: cal.st, taps: cal.taps.length, ms: cal.ms, spread: cal.spread, n: cal.n || 0, old: cal.old ?? latMs().ms });

// Songs list: one line about Performance (the last section or piece run, and whether the piece is learned).
function songPerfLine(s) {
  const n = E.bars(s).length, fin = finH(s), pc = E.pieceCheck(s, PV(s), Date.now(), tzNow());
  if (pc.learned) return 'Performance: the whole piece is learned.';
  const whole = pc.passed ? 'whole piece passed twice in a row, learned check ' + pc.days.length + ' of 2' : 'whole piece not yet';
  const last = (PV(s).log || []).filter((e) => e.song === s.id && (e.mode === 'perf') && !e.hint && !(e.ab && !e.errs)).pop();
  if (!last) return 'Performance: not tried yet · ' + whole;
  const [f, t] = String(last.range).split('-').map(Number);
  const days = Math.max(0, E.dayOf(Date.now(), tzNow()) - E.dayOf(last.t, tzNow()));
  const when = days === 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago';
  return 'Performance: ' + (f === 0 && t === n ? 'whole piece' : 'bars ' + (f + 1) + '–' + t) + (last.hands !== fin ? ' (' + SV.HAND_LABEL[last.hands] + ')' : '') + ' ' + (last.pass ? 'passed' : 'not yet') + ' ' + when + (f === 0 && t === n ? '' : ' · ' + whole);
}
// Personal fingering (0.37.0): tap a finger number or a note on the staff (Learn) -> picker under the staff (fingerPanel).
// P.fsel = { ns: the notes of the column (high to low), k }. Picking a finger for a single note closes the picker; a chord
// keeps it open for its other keys. Nothing here touches a run or progress.
function fingAct(x, v) {
  const P = S.sp;
  if (!P) return;
  const s = P.song;
  if (x === 'fing') {
    const [si, h, i] = String(v).split(':'), sys = stfC && stfC.r.systems[+si], ns = sys && sys.taps && sys.taps[h] && sys.taps[h][+i];
    if (!ns || !ns.length) return;
    const k = si + ':' + h + ':' + ns.map((n) => s.notes.indexOf(n)).join('.');
    P.fsel = P.fsel && P.fsel.k === k ? null : { ns: ns.slice(), k };
    if (P.fsel) { paintSong(); const el = $('fpan'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
  } else if (x === 'fpx') P.fsel = null;
  else if (!P.fsel) return;
  else if (x === 'fpk' || x === 'fpo') {
    const [i, f] = String(v).split(':').map(Number), n = P.fsel.ns[i];
    if (!n) return;
    E.setFinger(fp, s, n, x === 'fpo' ? null : f);
    saveFp(); fpRev++;
    if (x === 'fpk' && P.fsel.ns.length === 1) P.fsel = null;
  } else if (x === 'fpbar') { E.resetFingers(fp, s, fpBarNotes(s, P.fsel.ns[0])); saveFp(); fpRev++; }
  else if (x === 'fpall') { E.resetFingers(fp, s); saveFp(); fpRev++; }
  paintSong();
}
const fpBarOf = (s, n) => { const bs = E.bars(s); let b = 0; for (let i = 0; i < bs.length; i++) if (n.t >= bs[i].t - 1e-6) b = i; return b; };
const fpBarNotes = (s, n) => { const b = fpBarOf(s, n); return E.sliceNotes(s, b, b + 1, 'B'); };
function paintFp() {
  const el = $('fpan');
  if (!el) return;
  const P = S.sp, s = P && P.song;
  let k = '', html = '';
  if (P && P.fsel && smode() === 'notes' && sview() === 'staff' && SC().fingers !== false && (() => { const inR = new Set(E.sliceNotes(s, P.from, P.to, 'B')); return P.fsel.ns.every((n) => inR.has(n)); })()) {
    const ns = P.fsel.ns, b = fpBarOf(s, ns[0]);
    k = P.fsel.k + '|' + fpRev;
    const nm2 = (n) => E.songLabel(s, n.m);
    const title = ns.length > 1 ? 'Fingers for ' + ns.map(nm2).join(' ') + ', bar ' + (b + 1) : 'Finger for ' + nm2(ns[0]) + ', bar ' + (b + 1);
    html = SV.fingerPanel({ title, rows: ns.map((n) => ({ lbl: nm2(n), f: E.fOf(n), orig: n.f || 0, mine: !!n.pf })), bar: b + 1, barMine: E.countMine(s, fpBarNotes(s, ns[0])), allMine: E.countMine(s) });
  } else if (P && P.fsel) P.fsel = null;
  if (el.dataset.k !== k) { el.dataset.k = k; el.innerHTML = html; }
}
// Song actions of 0.16.0 (data-act="sg" data-x=...): one entry in the actions switch.
function songAct(x, v, t) {
  const P = S.sp;
  if (/^f(ing|pk|po|pbar|pall|px)$/.test(x)) { fingAct(x, v); return; }
  switch (x) {
    case 'go': { // Continue on the Songs list: open the piece at its next step (a loop goes back to its phrase)
      const song = findSong(t.dataset.id), from = +t.dataset.from, to = +t.dataset.to, h = t.dataset.hands;
      if (!song) return;
      cfg.song.mode = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' }[t.dataset.mode] || 'notes';
      saveCfg();
      // a loop goes back to its phrase with the piece's hands (a loop of one hand alone went back with that hand: 0.23.0)
      const ph = t.dataset.loop ? song.phrases.find((p) => p.from <= from && p.to >= to) : null;
      if (t.dataset.tempo && cfg.song.mode === 'rhythm') setTempo(song, +t.dataset.tempo);
      openSong(song.id, null, h, { from, to, ...(ph ? { loop: { from: ph.from, to: ph.to, hands: finH(song), tempo: tempoPct(song) } } : {}) });
      return;
    }
    case 'next': if (P && P.nx) goStep(P.nx, P.nx.relearn || P.nx.reloop ? { ...P.loop, relearn: !!P.nx.relearn } : undefined); return;
    case 'alt': if (P && P.nx && P.nx.alt) goStep(P.nx.alt); return;
    case 'hint':
      if (!P || P.rev || !P.steps.length) return;
      P.hint = Math.min(P.idx, P.steps.length - 1); P.help = true; P.hinted = true; P.wrongT = null; P.wrongM = null;
      P.fb = 'Hint used: this run is kept but does not count.'; P.fbc = 'warn';
      paintSong(); return;
    case 'fingers': { const c = SC(); c.fingers = c.fingers === false; saveCfg(); t.setAttribute('aria-checked', c.fingers !== false); paintSong(); return; }
    // View per mode (0.26.0): Learn lview, Recall cview, Rhythm view (a block's own settings in a session, like Fingers)
    case 'view': { const k = { notes: 'lview', recall: 'cview', rhythm: 'view' }[smode()]; if (!k) return; SC()[k] = v; saveCfg(); show('song'); return; }
    case 'main': { // the main piece: tap again to go back to the piece played last
      const id = t.dataset.id || (P && P.song && (P.song.base || P.song.id));
      if (!id) return;
      cfg.mainSong = cfg.mainSong === id ? '' : id;
      saveCfg(); planCache = null;
      toast(cfg.mainSong ? 'Main piece: lessons follow it' : 'Lessons follow the piece played last');
      show(S.screen);
      return;
    }
    case 'kg': { const on = !SC().kg; SC().kg = on; saveCfg(); t.setAttribute('aria-checked', on); dirty = true; paintSong(); return; } // Keep Going (W1 B)
    case 'fade': if (!E.FADE_IDS.includes(v)) return; SC().fade = v; saveCfg(); show('song'); return; // Recall help (thread F)
    case 'fadeauto': { const on = !SC().fadeAuto; SC().fadeAuto = on; saveCfg(); t.setAttribute('aria-checked', on); memSync(); return; }
    case 'rstart': SC().rstart = v; saveCfg(); show('song'); return;
    case 'guides': { const k = x, on = SC().guides === false; SC()[k] = on; saveCfg(); t.setAttribute('aria-checked', on); dirty = true; paintSong(); return; }
    case 'howto': S.sheet = 'songhow'; paintSheet(); return;
    case 'scope': { const n = sbars().length; P.perfAll = v === 'all'; const r = P.perfAll ? { from: 0, to: n } : P.sec || { from: P.from, to: P.to }; setRange(r.from, r.to); return; }
    case 'map': cfg.song.map = !cfg.song.map; saveCfg(); paintSong(); return;
    case 'ladopen': cfg.song.ladOpen = !cfg.song.ladOpen; saveCfg(); paintSong(); return; // lesson card: all steps + the whole why (0.40.4)
    case 'lesctl': cfg.song.lesCtl = !cfg.song.lesCtl; saveCfg(); paintSong(); return; // lesson: show mode / bars / hands (0.40.4)
    case 'kb': { cfg.song.kbOff = !cfg.song.kbOff; saveCfg(); const was = $('kbblk').hidden; paintSong(); if (was && !$('kbblk').hidden) mountSong(true); return; }
    case 'tri': if (P) { P.triSel = P.triSel === +v ? null : +v; paintSong(); } return; // a try of the strip: what happened in it (0.45.0)
    case 'mbar': if (P) { P.mapSel = P.mapSel === +v ? null : +v; paintSong(); } return; // a bar of the map: one line why, one button (0.40.0)
    case 'dgo': drillGo(+v); return; // trouble spot drill (0.45.0)
    case 'mgo': { // practise a spot: mode:from:to[:hands] (map, result block, Progress panel)
      if (!P) return;
      const [m, f, to, h] = String(v).split(':');
      goStep({ mode: m, from: +f, to: +to, hands: h || P.hands });
      return;
    }
    case 'pp': cfg.song.pp = !cfg.song.pp; saveCfg(); paintSong(); return; // the Progress panel, folded by default
    case 'bar': { S.barInfo = E.barInfo(P.song, PV(P.song), +v); S.sheet = 'songbar'; paintSheet(); return; }
    case 'wkopen': if (P && P.wk) { P.wkOpen = v === '1'; if (!P.wkOpen) P.wkSel = 0; paintSong(); } return;
    case 'wk': if (P && P.wk) { P.wkSel = +v; paintSong(); } return; // a row of the Wrong keys card: both keys on the keyboard (0.28.0)
    case 'barloop': { S.sheet = null; paintSheet(); abandon('switched'); const loop = { from: P.from, to: P.to, hands: P.hands }; if (smode() === 'perf') { Object.assign(loop, { mode: 'perf', pre: P.pre }); SC().mode = 'recall'; saveCfg(); } setRange(+t.dataset.from, +t.dataset.to, loop); return; }
    case 'cal': calStart(); return;
    case 'calstop': calStop(); S.sheet = null; paintSheet(); return;
    // left hand (0.20.0)
    case 'pats': if (P && P.song.base) { S.patSel = P.song.pat; S.sheet = 'songpat'; paintSheet(); } return;
    case 'lhlist': { const v = findSong(t.dataset.id); if (!v || !v.base) return; openSong(v.id, 0); S.patSel = v.pat; S.sheet = 'songpat'; paintSheet(); return; }
    case 'psel': S.patSel = v; paintSheet(); return;
    case 'plisten': { const b = lhBase(P && P.song); if (b) { listenPattern(b, v); toast('Bars 1–4 with ' + E.patName(b, v)); } return; }
    case 'puse': { S.sheet = null; paintSheet(); const b = lhBase(P.song); if (!b) return; const fresh = !patStarted(b)(v); usePattern(b.id, v, fresh && v !== b.lhp.keep ? { mode: 'notes', from: b.phrases[0].from, to: b.phrases[0].to, hands: 'L' } : {}); return; }
    case 'lhgo': { const b = allSongs().find((x) => x.id === t.dataset.id); if (!b) return; usePattern(b.id, v, { open: true, mode: 'notes', from: b.phrases[0].from, to: b.phrases[0].to, hands: 'L' }); return; }
    case 'chords': if (P && P.song.base) { S.sheet = 'songchords'; paintSheet(); } return;
    case 'hpair': beatStart('pair', v.split('>')); return; // Harmony › Chord changes with the pair of a late change
    case 'lhview': cfg.song.lhv = v; saveCfg(); if (P) { P.fb = ''; P.fbc = ''; } show('song'); return;
    case 'pedal': cfg.song.pedal = !cfg.song.pedal; saveCfg(); t.setAttribute('aria-checked', !!cfg.song.pedal); dirty = true; paintSong(); return;
    case 'msrc': metroSource(v === 'piano'); return; // App click | Piano click
  }
}

// Mode switch: Performance plays a section or the whole piece with the final hands; leaving it brings back the bars that were open.
function songMode(v) {
  const P = S.sp;
  if (!P || smode() === v) return;
  abandon('switched');
  const was = smode();
  if (v === 'recall') stagePickSet(P, 'practice'); // Explore shows the notes
  SC().mode = v;
  if (v === 'notes') SC().hide = false; // Learn shows the notes: names come back even when a block or Rhythm had them off (0.22.2)
  saveCfg();
  Object.assign(P, { fb: '', fbc: '', nx: null, res: '', lres: '', loop: null, heard: false, resKeep: 0 });
  if (v === 'perf') perfRange(P);
  else if (was === 'perf' && P.pre) { Object.assign(P, { from: P.pre.from, to: P.pre.to, hands: P.pre.hands }); P.pre = null; }
  show('song');
}
// Stage of the song screen (0.45.0, practice upgrade thread D): Explore | Practice | Perform. Perform = the two timed modes,
// Explore = Learn with notes whose tries never count for the level, Practice = Learn. A range with no finished try opens in
// Explore (decided once per range and hands, so the first full pass does not flip it under the player); his own pick
// (P.stagePick) wins for the visit. A lesson never auto-explores and writes no stage (the engine infers it as before).
// His pick belongs to the bars + hands it was made on (audit F5); moving to other bars or hands goes back to the automatic stage.
const stagePickKey = (P) => P.from + '-' + P.to + '-' + P.hands;
const stagePickOf = (P) => (P.stagePick && P.stagePickK === stagePickKey(P) ? P.stagePick : null);
const stagePickSet = (P, v) => { P.stagePick = v; P.stagePickK = stagePickKey(P); };
function stageNow(P) {
  if (!P || !scored(P.song)) return null;
  const m = smode();
  if (m === 'rhythm' || m === 'perf') return 'perform';
  if (P.gstage && m === 'notes') return P.gstage; // a Guided Learning step: Explore on the first passes of a new fragment (0.52.0)
  if (m === 'recall' || S.ses.on) return 'practice';
  if (P.drill || P.join) return 'practice'; // a trouble drill and Join steps are practice, whatever their own bars have (audit F2)
  const pick = stagePickOf(P);
  if (pick) return pick === 'explore' ? 'explore' : 'practice';
  const k = P.from + '-' + P.to + '-' + P.hands + '-' + (P.win ? P.win.join() : '');
  if (P.stageK !== k) { P.stageK = k; P.stageAuto = P.song.scale ? 'practice' : mst(P.song).list.some((a) => a.from === P.from && a.to === P.to && a.hands === P.hands && a.kind === 'learn' && a.done && !a.win) ? 'practice' : 'explore'; }
  return P.stageAuto;
}
function setStage(v) {
  const P = S.sp;
  if (!P || !scored(P.song) || !['explore', 'practice', 'perform'].includes(v)) return;
  const shown = curShown(), was = stageNow(P);
  const to = v === 'perform' ? (shown ? 'rhythm' : 'perf') : v === 'explore' ? 'notes' : shown ? 'notes' : 'recall';
  if (to !== smode() || was !== v) abandon('switched'); // the broken-off try is stored under the stage it was played in (audit F6)
  if (v !== 'perform') stagePickSet(P, v);
  if (to !== smode()) { songMode(to); return; }
  if (was === v) return;
  Object.assign(P, { fb: '', fbc: '', nx: null, res: '', lres: '', loop: null, heard: false, resKeep: 0, triSel: null });
  show('song');
}
// The attempts block under the result: strip of the last 10 tries of this bucket, up to 3 lines of fact, the next stage
function triHtml(P) {
  const s = P.song, c = mst(s), mode = smode(), [kind, shown] = LP.AXIS[mode] || LP.AXIS.notes, band = E.tempoBand(tempoPct(s));
  const bk = c.list.filter((a) => a.from === P.from && a.to === P.to && a.hands === P.hands && a.kind === kind && a.shown === shown && !a.win && !a.join && (kind === 'learn' || a.band === band));
  if (!bk.length) return '';
  const bs = E.bucketStats(bk, { tz: tzNow(), others: c.list });
  const ins = E.insights(bs, E.transitions(bk, s, { hands: P.hands, barList: sbars() }), null);
  const st = stageNow(P);
  let offer = null;
  if (!S.ses.on && kind === 'learn') {
    const fr = c.status.fragment(P.from, P.to, P.hands);
    if (st === 'explore' && bk.some((a) => a.done)) offer = { text: 'Full pass done. Practice counts every try for your level; nothing is locked.', btn: 'Go to Practice', stage: 'practice' };
    else if (st === 'practice' && fr && (fr.status === 'consistent' || fr.status === 'ready')) offer = { text: 'Steady in Practice. Perform is worth a try; nothing is locked.', btn: 'Try Perform', stage: 'perform' };
  }
  return LP.attemptsBlock({ win: bs.window, sel: P.triSel ?? null, insights: ins, offer, hands: P.hands });
}
// Listen in Recall is help: the run is kept but does not count.
function listenHelp() {
  const P = S.sp;
  if (!P || smode() !== 'recall') return;
  // while the review of the last run is up the next run has not started: it is marked when it starts (startRun)
  if (P.rev) { P.heard = true; P.fb = 'Listen counts as help: the next run is kept but does not count.'; P.fbc = 'warn'; return; }
  P.help = true;
  P.fb = 'Listen counts as help: this run is kept but does not count.';
  P.fbc = 'warn';
}

/* ---------- left hand: accompaniment patterns (0.20.0, redesign stage 6; mockup approved by Viktor 2026-12-10) ----------
   A piece keeps one melody and takes several left-hand patterns generated from its chord chart (accomp.js). The pick per
   piece is cfg.song.lh; Keys | Chord names is cfg.song.lhv; the Pedal switch cfg.song.pedal shows the pedal lane and the
   Pedal observation. A pattern ahead of the skill map is never locked: "Use anyway" keeps cfg.song.lhAhead[piece] =
   { pat, need: [skill ids], t } for the session plan to put a short drill of it first. */
const lhBase = (s) => (s && (s.lhSrc || (E.hasPatterns(s) ? s : null))) || null;
const patVariant = (base, pid) => fpOn(E.withPattern(base, pid));
const patLearned = (base) => (pid) => { const v = patVariant(base, pid); return E.pieceCheck(v, PV(v), Date.now(), tzNow()).learned; };
const patStarted = (base) => (pid) => { const v = patVariant(base, pid); return (prog.log || []).some((e) => e.song === v.id && e.hands !== 'R' && !e.hint); };
function patStates(s) {
  const base = lhBase(s);
  return base ? E.patternStates(base, data, { cur: s.pat || base.lhp.pat0, learned: patLearned(base), started: patStarted(base) }) : [];
}
// The Left hand bar of the song screen, or null (no patterns, a warm-up, a drill)
function lhInfo(s) {
  if (!s.base || !scored(s)) return null;
  const st = patStates(s).find((x) => x.id === s.pat);
  return st && { name: st.name, step: st.step, st: st.st, label: st.label, view: cfg.song.lhv === 'chords' ? 'chords' : 'keys', pedal: !!cfg.song.pedal };
}
// Songs list: the left-hand line, and when the piece is learned with its pattern, the next pattern on the ladder.
function songLhLine(s) {
  const base = lhBase(s);
  if (!base || !s.base) return null;
  const sts = patStates(s), cur = sts.find((x) => x.id === s.pat);
  const done = sts.filter((x) => x.id !== s.pat && x.st === 'ok').map((x) => hesc(x.name) + ': learned');
  const line = 'Left hand: <b class="hi">' + hesc(cur.name) + '</b>' + (cur.label === 'New in this piece' ? ' (new)' : cur.st === 'ok' ? ' (learned)' : '') + (done.length ? ' · ' + done.join(' · ') : '') + ' · right hand kept for every left hand';
  let next = null;
  if (cur.st === 'ok') {
    const np = E.nextPattern(base, s.pat, patLearned(base));
    const x = np && sts.find((q) => q.id === np);
    if (x) {
      const ph = base.phrases[0];
      next = `<div class="cardnx"><span class="meta">Next · Learn · new left hand</span><span class="t">${hesc(x.name)} · ${hesc(SV.barsText(ph.from, ph.to).toLowerCase())}, left hand alone</span><span class="meta">With ${hesc(cur.name)} the piece passed Performance on two days, so it is learned. The right hand stays learned; the new left hand starts alone, then both hands.${x.st === 'ahead' ? ' It is ahead of your map: a short drill of it comes first.' : ''}</span><div class="btns" style="margin-top:8px"><button class="btn pri" data-act="sg" data-x="lhgo" data-id="${hesc(base.id)}" data-v="${x.id}">Learn ${hesc(x.name)}</button></div></div>`;
    }
  }
  return { line, next };
}
// Switch the open piece (or a piece on the list) to pattern pid; mode / bars / hands follow o.
function usePattern(baseId, pid, o = {}) {
  const base = allSongs().find((x) => x.id === baseId);
  if (!base || !E.hasPatterns(base)) return;
  if (S.screen === 'song') abandon('switched'); // before the settings change: the run that was going is logged in its own mode
  (cfg.song.lh = cfg.song.lh || {})[baseId] = pid;
  const st = patStates(patVariant(base, pid)).find((x) => x.id === pid);
  if (st && st.st === 'ahead') { (cfg.song.lhAhead = cfg.song.lhAhead || {})[baseId] = { pat: pid, need: st.need, t: Date.now() }; } else if (cfg.song.lhAhead) delete cfg.song.lhAhead[baseId];
  const P = S.sp, v = patVariant(base, pid), inPlace = !(o.open || !P || S.screen !== 'song');
  // the mode goes to the settings in force: the open song's own (a session block keeps the player's Songs mode as it is)
  if (o.mode) { const c = inPlace ? SC() : cfg.song; c.mode = o.mode; if (o.mode === 'notes') c.hide = false; }
  saveCfg();
  if (!inPlace) { openSong(v.id, null, o.hands || (P ? P.hands : null), o.from != null ? { from: o.from, to: o.to } : {}); }
  else {
    const keep = { from: P.from, to: P.to, hands: o.hands || P.hands };
    Object.assign(P, { song: v, nx: null, res: '', fb: '', fbc: '', loop: null, pre: null, sec: null });
    if (o.from != null) { keep.from = o.from; keep.to = o.to; }
    if (o.hands) SC().hands = o.hands;
    P.hands = keep.hands;
    if (smode() === 'perf') perfRange(P);
    setRange(keep.from, keep.to);
  }
  toast(st && st.st === 'ahead' ? `${st.name}: a 2-minute drill of it comes first in your next session` : `Left hand: ${E.patName(base, pid)}. Right hand stays learned.`);
}
// Listen in the pattern picker: bars 1–4 with the melody and that left hand
function listenPattern(base, pid) {
  stopListen();
  const v = patVariant(base, pid), bs = E.bars(v), to = Math.min(bs.length, 4), notes = E.sliceNotes(v, 0, to, 'B', bs);
  if (!notes.length) return;
  const spb = 60 / ((v.bpm * tempoPct(v)) / 100);
  try { const a0 = audio().currentTime + 0.08; for (const n of notes) tone(n.m, a0 + n.t * spb, n.d * spb * 0.95, n.h === 'R' ? 0.18 : 0.12); } catch (_) { toast('No sound output available'); return; }
  // kept as the playing Listen, so that closing the picker, another Listen or leaving the screen cuts it (0.22.1)
  const end = Math.max(...notes.map((n) => n.t + n.d)) * spb * 1000 + 300;
  listen = { tms: [setTimeout(() => { listen = null; }, end)], raf: 0, pat: pid };
}
function chordSheetHtml(s) {
  const base = lhBase(s), seen = new Map();
  for (const c of E.harmSegs(base)) if (!seen.has(c.c)) { const ch = E.chordOf(c.c, base.lhp.onBass ? c.bass : null); if (ch) seen.set(c.c, { name: ch.name, keys: E.triad(ch) }); }
  const ch = [...seen.values()], move = base.lhp.onBass ? 'Every chord stands on the written bass note, so the hand follows the bass line ' + E.harmSegs(base).map((c) => c.c).filter((c, i, a) => i === 0 || a[i - 1] !== c).slice(0, 6).join(' ') + ' …'
    : ch.length > 1 ? `${ch[0].name} → ${ch[1].name}: the left hand moves from ${E.noteLabel(ch[0].keys[0])} to ${E.noteLabel(ch[1].keys[0])}, the shape stays the same. That move is the Shifts drill in Practice › Notes.` : '';
  return SV.chordSheet(base, ch, move);
}
// Learn: a left-hand chord step that is only partly held gets a nudge after a moment (no nudge while the chord is rolled).
function chordNudgeSong(P) {
  clearTimeout(P.cnt);
  const idx = P.idx;
  P.cnt = setTimeout(() => {
    if (S.sp !== P || P.idx !== idx || P.m.done || timed() || smode() !== 'notes') return;
    const st = P.steps[P.idx], f = st && E.chordFeedback(st.notes, [...held.keys()], E.segAt(E.harmSegs(P.song), st.t), P.song.flats, E.spellOf(P.song));
    if (f && f.kind === 'partial') { P.fb = f.text; P.fbc = 'warn'; paintSong(); }
  }, 450);
}
// Rhythm / Performance: chord changes on time, Balance and Pedal for the result block.
function lhResult(P) {
  const s = P.song;
  if (!s.base) return { chg: null, html: '' };
  const segs = E.harmSegs(s), bs = sbars(), from = bs[P.from].t, to = P.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[P.to].t;
  const chg = P.hands === 'R' ? null : E.chordChanges(P.T.states, segs, from, to);
  let html = '';
  const bal = P.hands === 'B' ? E.balance(P.keys, P.notes, barAt) : null;
  if (bal) html += SV.balanceBlock(bal, P.from, P.to - P.from);
  if (cfg.song.pedal) { P.pedRes = E.pedalCheck(P.ped || [], segs, P.t0, P.bm, from, to); html += SV.pedalBlock(P.pedRes); } else P.pedRes = null;
  return { chg: chg && chg.total ? chg : null, html };
}
// The pedal (CC64) from the piano: kept for the run that is going (Rhythm / Performance), on the run's clock.
function songPedal(down, t) {
  const P = S.sp;
  if (S.screen !== 'song' || !P || !timed() || !(running(P) || armed(P))) return;
  (P.ped = P.ped || []).push({ t: t - (P.lat || 0), down });
}

/* playback of the selected bars and hands, at the chosen tempo: on the piano (MIDI out) or in the browser */

// ---- join hands (0.47.0, practice upgrade thread F, plan 2026-12-14) ----
// One hand is the user's, the other is the app's: P.join = 'appL' | 'appR' (the hand the app sounds, run field `join`),
// P.hands = the user's hand, so the matcher, steps and scoring see only the user's keys. The app's notes never go through
// the MIDI input path (songKey) and never into P.keys: they are sounded like Listen (the piano's output or the speaker).
// Free tempo (Learn, Recall): the app follows the user's accepted steps (engine/joinhands.js appFollow). In time (Rhythm,
// Performance): both parts on one clock, the app's notes from P.t0 (appTimed). P.jn = the piece-by-piece steps (beat, bar,
// two bars, whole): { id, base, seq, i, clean }, each piece after JOIN_CLEAN clean tries. Written notes are never changed.
function appVoice(n, lenMs, delayMs = 0) {
  const viaMidi = !!(S.midi.outputId && S.midi.outputs.find((x) => x.id === S.midi.outputId && x.connected));
  const v = { n, at: performance.now() + delayMs, tm: 0, on: false, o: null, g: null, a: null };
  v.stop = () => {
    clearTimeout(v.tm);
    try {
      if (v.g) { v.g.gain.cancelScheduledValues(v.a.currentTime); v.g.gain.setTargetAtTime(0.0001, v.a.currentTime, 0.03); v.o.stop(v.a.currentTime + 0.2); }
      else if (v.on) midi.sendOff(n.m);
    } catch (_) { /* already ended */ }
  };
  if (viaMidi) { v.tm = setTimeout(() => { v.on = true; midi.sendNote(n.m, lenMs, 70); }, delayMs); return v; }
  try {
    const a = audio(), at = a.currentTime + Math.max(0, delayMs) / 1000 + 0.01, o = a.createOscillator(), g = a.createGain(), dur = Math.max(0.15, lenMs / 1000);
    o.type = 'triangle';
    o.frequency.value = 440 * Math.pow(2, (n.m - 69) / 12);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.16, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(a.destination);
    o.start(at);
    o.stop(at + dur + 0.05);
    Object.assign(v, { o, g, a });
  } catch (_) { /* no sound output: the run still goes on */ }
  return v;
}
function appStop(P) {
  const A = P && P.ap;
  if (!A) return;
  for (const v of A.voices.values()) v.stop();
  A.voices.clear();
}
// A new run: the app's hand of these bars and window, and the check that the step still fits (the user's hand, the piece).
function joinReset(P) {
  appStop(P);
  if (P.join && E.joinUser(P.join) !== P.hands) P.join = null;
  if (P.jn && P.jn.pend) { P.jn.pend = false; P.jn.i--; P.jn.clean = 0; } // the move was not made before this run (a key came first): the piece it was started on stays
  if (P.jn) {
    const q = P.jn.seq[P.jn.i], same = (a, b) => (a || []).join() === (b || []).join();
    if (!q || q.from !== P.from || q.to !== P.to || !same(q.win, P.win) || P.jn.hands !== P.hands) P.jn = null;
  }
  P.ap = P.join ? { notes: E.winNotes(E.sliceNotes(P.song, P.from, P.to, E.joinApp(P.join)), P.win).sort((a, b) => a.t - b.t), sounded: new Set(), voices: new Map(), prev: null, pace: 0 } : null;
}
// Free tempo: the user's step i was accepted (right key, or a wrong key that lets the run go on).
function appStep(P, i) {
  const A = P.ap, st = P.steps[i];
  if (!A || !st || timed()) return;
  const now = performance.now(), ti = st.t;
  for (const [n, v] of A.voices) { if (v.at > now) { v.stop(); A.voices.delete(n); } else if (E.appCut(n, ti)) { v.stop(); A.voices.delete(n); } } // not yet sounded: dropped; held past its written end: cut
  A.pace = E.userPace(A.prev, { t: ti, at: now }, beatMsOf(P.song), A.pace);
  A.prev = { t: ti, at: now };
  const nx = P.steps[i + 1], r = E.appFollow(A.notes, A.sounded, ti, nx ? nx.t : Infinity, A.pace);
  r.skip.forEach((n) => A.sounded.add(n)); // left out when the user was faster than the app's spacing, or before the first step
  for (const n of r.now) { A.sounded.add(n); A.voices.set(n, appVoice(n, E.appLen(n, A.pace))); }
  for (const x of r.later) { A.sounded.add(x.n); A.voices.set(x.n, appVoice(x.n, E.appLen(x.n, A.pace), x.ms)); }
}
// In time: the line has started on the user's first note; the app's notes sound on the same clock.
function appTimed(P, b0) {
  const A = P.ap;
  if (!A) return;
  A.pace = P.bm;
  const now = performance.now();
  for (const n of A.notes) {
    if (n.t < P.wt - 1e-6) continue; // before the user's first note: the line waits for that note, so does the app
    A.voices.set(n, appVoice(n, E.appLen(n, P.bm), Math.max(0, P.t0 + (n.t - b0.t) * P.bm - now)));
  }
}
const joinOk = (P) => !S.ses.on && !P.song.warm && !P.song.scale && E.sliceNotes(P.song, P.from, P.to, 'L').length > 0 && E.sliceNotes(P.song, P.from, P.to, 'R').length > 0;
function joinPick(id) {
  const P = S.sp, step = E.JOIN_STEPS.find((x) => x.id === id);
  if (!P || !step) return;
  stopListen();
  const base = P.jn ? P.jn.base : { from: P.from, to: P.to };
  const seq = E.joinSeq(P.song, base.from, base.to, step.unit || 'whole', sbars());
  if (!seq.length) { P.fb = 'No notes in these bars'; P.fbc = 'warn'; return; }
  SC().hands = P.hands = step.hands;
  saveCfg();
  P.join = step.join;
  P.jopen = false;
  P.jn = { id, base, seq, i: 0, clean: 0, hands: step.hands };
  const q = seq[0];
  jnGo = true;
  try { setRange(q.from, q.to, null, q.win); } finally { jnGo = false; }
}
// A run of a join step ended (ok = clean): two clean tries move to the next piece, the last one marks the step done.
// The move is pending (J.pend) until it is made: at once after a Learn / Recall run (its result stays on screen), on the
// next Start in Rhythm / Performance (its graded result stays until then). joinMove also runs when Start / Restart is tapped.
function joinAfter(P, ok) {
  const J = P.jn;
  if (!J) return;
  J.clean = ok ? J.clean + 1 : 0;
  if (J.clean < E.JOIN_CLEAN) return;
  J.clean = 0;
  if (J.i + 1 >= J.seq.length) { (P.jdone || (P.jdone = new Set())).add(J.id); return; }
  J.i++;
  J.pend = true;
  if (!timed()) { clearTimeout(P.jtm); P.jtm = setTimeout(() => { if (S.sp === P && P.jn === J && J.pend && S.screen === 'song' && !P.live) { joinMove(P, true); paintSong(); } }, 0); }
}
function joinMove(P, keep) {
  const J = P && P.jn;
  if (!J || !J.pend) return;
  J.pend = false;
  clearTimeout(P.jtm);
  const q = J.seq[J.i], k = keep ? { lres: P.lres, lresK: P.lresK, res: P.res, fb: P.fb, fbc: P.fbc } : null;
  jnGo = true;
  try { setRange(q.from, q.to, null, q.win); } finally { jnGo = false; }
  if (k) Object.assign(P, k);
}
function joinInfo() {
  const P = S.sp;
  if (!P || !joinOk(P)) return null;
  const J = P.jn, done = P.jdone || new Set(), sug = E.joinSuggest(done);
  const cur = J ? E.JOIN_STEPS.find((x) => x.id === J.id) : null;
  const base = J ? J.base : { from: P.from, to: P.to };
  const fin = !!(J && done.has(J.id) && J.i === J.seq.length - 1);
  const piece = J && J.seq.length > 1 ? 'piece ' + (J.i + 1) + ' of ' + J.seq.length + ' · ' : '';
  const status = !J ? '' : cur.label + ' · ' + (fin ? 'done: pick the next step' : J.pend ? 'clean twice · next piece (' + (J.i + 1) + ' of ' + J.seq.length + ') on Start' : piece + 'clean ' + J.clean + ' of ' + E.JOIN_CLEAN) + (P.join ? ' · app sounds the ' + (E.joinApp(P.join) === 'L' ? 'left' : 'right') + ' hand' : '');
  return { open: !!P.jopen, where: SV.barsText(base.from, base.to), status, line: (cur || E.JOIN_STEPS[0]).line, steps: E.JOIN_STEPS.map((x) => ({ id: x.id, label: x.label, sub: x.sub, on: !!J && J.id === x.id, sug: x.id === sug && !(J && J.id === x.id) })) };
}

let listen = null;
function audio() {
  if (actx && actx.state === 'closed') actx = null;
  actx = actx || new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state !== 'running') wakeAudio();
  return actx;
}
// 0.35.1: Android (and iOS) can stop the app's sound (the page in the background, another app took the audio, a call)
// and leave it 'suspended' or 'interrupted'; only resume() inside a tap is sure to start it again. Every tap wakes it.
function wakeAudio() {
  if (!actx || actx.state === 'running' || actx.state === 'closed') return;
  try { const r = actx.resume(); if (r && r.catch) r.catch(() => {}); } catch (_) { /* silent until the next tap */ }
}
document.addEventListener('pointerdown', wakeAudio, true);
document.addEventListener('keydown', wakeAudio, true);
function tone(m, at, dur, vol = 0.18) {
  const a = audio(), o = a.createOscillator(), g = a.createGain();
  o.type = 'triangle';
  o.frequency.value = 440 * Math.pow(2, (m - 69) / 12);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.15, dur));
  o.connect(g).connect(a.destination);
  o.start(at);
  o.stop(at + Math.max(0.15, dur) + 0.05);
}
function startListen(onEnd) {
  stopListen();
  const P = S.sp, s = P.song;
  const notes = E.winNotes(E.sliceNotes(s, P.from, P.to, P.join ? 'B' : P.hands), P.win); // Join hands: Listen plays both hands
  if (!notes.length) return;
  const spb = 60 / ((s.bpm * tempoPct(s)) / 100); // seconds per beat
  const t0 = winA(P);
  const end = Math.max(...notes.map((n) => n.t + n.d));
  const viaMidi = !!(S.midi.outputId && S.midi.outputs.find((x) => x.id === S.midi.outputId && x.connected));
  const tms = [];
  let a0 = 0;
  try { a0 = audio().currentTime + 0.08; } catch (_) { if (!viaMidi) { toast('No sound output available'); return; } }
  for (const n of notes) {
    const at = (n.t - t0) * spb, dur = n.d * spb * 0.95;
    if (viaMidi) tms.push(setTimeout(() => midi.sendNote(n.m, dur * 1000, 70), at * 1000 + 80));
    else tone(n.m, a0 + at, dur);
  }
  const start = performance.now() + 80;
  listen = { tms, raf: 0 };
  const frame = () => {
    const b = t0 + ((performance.now() - start) / 1000) / spb;
    if (b >= end) { stopListen(); paintSong(); if (onEnd) onEnd(); return; }
    P.playT = Math.max(t0, b);
    paintSong();
    listen.raf = requestAnimationFrame(frame);
  };
  listen.raf = requestAnimationFrame(frame);
  const btn = $('lsBtn');
  if (btn) btn.textContent = 'Stop';
}
function stopListen() {
  if (!listen) return;
  if (listen.pm) pmFree(listen);
  listen.tms.forEach(clearTimeout);
  cancelAnimationFrame(listen.raf);
  listen = null;
  if (actx && actx.state === 'running') { actx.close(); actx = null; } // cuts notes still scheduled
  if (S.sp) S.sp.playT = null;
  if (S.sp && S.sp.leadRun) { S.sp.win = S.sp.leadRun; S.sp.leadRun = null; dirty = true; } // the lead-in is over: the window is the run's again
  const btn = $('lsBtn');
  if (btn) btn.textContent = 'Listen';
}

// Metronome on piano on or off: the switch in Settings › Piano and the Click source control of a song.
async function pmSet(on) {
  cfg.pianoMetro = !!on;
  saveCfg();
  if (cfg.pianoMetro) {
    await midi.connect(true); // asks the browser for SysEx; a refusal keeps plain MIDI
    const m = midi.state();
    if (m.access && !m.sysex) { cfg.pianoMetro = false; saveCfg(); toast('Piano control not allowed: plain MIDI still works'); }
  } else pm.stop();
  S.midi = midi.state();
  pmLink(S.midi);
}
// Where the metronome of a song clicks, for the control next to the Metronome switch (0.23.0). Shown when a piano is
// connected: he switched the metronome on in a song, the phone clicked, and the piano's own metronome was only in Settings.
function metroSrcInfo() {
  const m = S.midi, p = pm.state(), ok = V.midiOk(m);
  let note = '';
  if (cfg.pianoMetro && !p.ready) note = !m.access || !ok ? 'Connect the piano first.' : !m.sysex ? 'Waiting for piano control permission.' : !m.outputId ? 'Choose the piano as output in Settings › Piano.' : p.phase === 'ask' ? 'Asking the piano…' : p.phase === 'none' ? 'The piano did not answer: it is sent the metronome anyway, the phone does not click.' : 'Waiting for the piano.';
  return { show: ok || !!cfg.pianoMetro, piano: !!cfg.pianoMetro, note };
}
async function metroSource(piano) {
  const P = S.sp;
  if (piano && cfg.pianoMetro) { if (!pm.state().ready) { pmKey = ''; pmLink(midi.state()); } } // no answer last time: ask again
  else if (piano !== !!cfg.pianoMetro) {
    // off: the piano's metronome is stopped first, and its message leaves before the link is closed
    if (!piano) { metro(false); if (P && P.pm) { P.pm = false; pm.stop(); } await new Promise((r) => setTimeout(r, 120)); }
    await pmSet(piano);
  }
  if (S.screen !== 'song' || !P || S.sp !== P) return;
  if (!timed()) metro(!!SC().metro);
  else if (armed(P)) rhythmStart(); // the click before the first note moves to the other source
  dirty = true; paintSong();
}

/* metronome: Web Audio clicks scheduled ahead, accent on the first beat of a bar; with Metronome on piano the piano clicks */
let metroTm = 0, metroPiano = false;
const metroOn = () => !!metroTm || metroPiano;
function metro(on) {
  clearInterval(metroTm);
  metroTm = 0;
  if (!on || !S.sp) { if (metroPiano) pm.stop(); metroPiano = false; return; }
  if (pmGo(songBpm(S.sp.song), perBarOf())) { metroPiano = true; return; }
  if (metroPiano) { metroPiano = false; pm.stop(); }
  let a;
  try { a = audio(); } catch (_) { toast('No sound output available'); return; }
  const s = S.sp.song;
  const perBar = Math.round(sbars()[S.sp.from].len);
  let beat = 0, next = a.currentTime + 0.1;
  metroTm = setInterval(() => {
    if (!actx) { metroTm && metro(true); return; }
    // Away (screen locked, another app) timers come in bursts, so nothing is scheduled there; the piano's metronome is
    // stopped there as well. Back, the sound may have been put to sleep: it is woken, and the click starts on a first beat.
    if (document.hidden) return;
    if (actx.state !== 'running') { try { const r = actx.resume(); if (r && r.catch) r.catch(() => {}); } catch (_) { /* silent until the next tap */ } return; }
    if (next < actx.currentTime - 0.05) { next = actx.currentTime + 0.08; beat = 0; }
    const spb = 60 / ((s.bpm * tempoPct(s)) / 100);
    while (next < actx.currentTime + 0.15) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = beat % perBar === 0 ? 1600 : 1000;
      g.gain.setValueAtTime(0.0001, next);
      g.gain.exponentialRampToValueAtTime(beat % perBar === 0 ? 0.35 : 0.2, next + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, next + 0.05);
      o.connect(g).connect(actx.destination);
      o.start(next);
      o.stop(next + 0.06);
      next += spb;
      beat++;
    }
  }, 25);
}

/* MIDI file import */
function pickMidiFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.mid,.midi,.kar,audio/midi,audio/x-midi';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    try {
      const mid = E.parseMidi(new Uint8Array(await f.arrayBuffer()));
      if (!mid.tracks.some((t) => t.notes.length)) throw new Error('no notes in it');
      S.imp = { mid, assign: E.suggestHands(mid), title: f.name.replace(/\.(mid|midi|kar)$/i, ''), max: 4 };
      S.sheet = 'songimp';
      paintSheet();
    } catch (e) { toast('Could not read this file: ' + (e.message || 'unknown error')); }
  };
  inp.click();
}
function importSong() {
  const I = S.imp;
  const title = ($('impTitle').value || '').trim() || I.title;
  const song = E.fromMidi(I.mid, I.assign, { title });
  if (!song.notes.length) { toast('No notes in the chosen tracks. Pick Right or Left for one.'); return; }
  if (I.max !== 4) song.phrases = E.suggestPhrases(song, I.max).filter((p) => E.sliceNotes(song, p.from, p.to).length);
  lib = lib.filter((x) => x.id !== song.id).concat(song);
  write(LIB_KEY, lib);
  if (!read(LIB_KEY, []).some((x) => x.id === song.id)) toast('Storage is full: the song works now but is not saved');
  S.sheet = null; S.imp = null;
  paintSheet();
  openSong(song.id, 0);
}

/* ---------- actions ---------- */
function setCfg(path, raw) {
  const cur = getPath(cfg, path);
  setPath(cfg, path, typeof cur === 'number' ? +raw : raw);
  saveCfg();
  show(S.screen);
}

/* ---------- Explain layer (0.51.0, thread W1-D) ---------- */
// "? I don't understand" on every task and drill screen, and the term gate: a task that uses a term he has not met
// opens the card of that term first. The sheet is S.sheet === 'why'; while it is open the task waits (its clock is
// moved on by the time spent) and the keys of the piano answer the sheet's own "Your turn" step.
const XD = () => (data.explain = data.explain && data.explain.seen ? data.explain : E.emptyExplain());
const gateOn = () => !(navigator.webdriver && !/[?&]explain=1/.test(location.search)); // browser tests of other features do not meet the gate
function whyCtx() {
  if (S.screen === 'train') { const R = S.round; return R && R.task && !R.check && !R.done ? { id: E.typeOf(R.task), task: R.task } : null; }
  const id = E.screenType(S.screen, S.screen === 'song' ? smode() : undefined);
  return id ? { id, task: null } : null;
}
function whyOpen(o) {
  if (S.why || !E.entryOf(o.id)) return;
  S.why = { id: o.id, task: o.task || null, lang: XD().lang || 'ru', i: 0, help: Math.min(4, XD().help.ivl || 0), got: [], wrongRow: 0, fb: '', fbc: '', queue: o.terms ? [...o.terms] : [], term: null, gate: !!o.gate, user: !!o.user, t0: performance.now(), ex: false };
  whyLoad();
  S.sheet = 'why';
  paintSheet();
}
function whyLoad() {
  const W = S.why;
  if (W.queue.length) { W.term = W.queue.shift(); W.lesson = E.termLesson(W.term, W.lang); E.markSeen(XD(), W.term); } else { W.term = null; W.lesson = E.lessonFor(W.id, W.task, W.lang); }
  W.i = 0; W.got = []; W.fb = ''; W.fbc = ''; W.ex = false;
}
function whyGate(R) {
  if (!gateOn() || S.why || R.check || !R.task) return;
  const id = E.typeOf(R.task), need = id ? E.unseenTerms(XD(), id) : [];
  if (need.length) whyOpen({ id, task: R.task, terms: need, gate: true });
}
function whyClick() {
  if (S.why) return;
  const c = whyCtx();
  if (!c || !c.id) { toast('Nothing to explain here'); return; }
  const D = { feel: S.feel, rhy: S.rr, shift: S.sh, moves: S.mv, chfeel: S.cf }[S.screen];
  if (D && !D.started) { toast('Tap ? once the exercise has started'); return; }
  // 0.55.0 (thread G): the song screen and the rhythm course are timed by the music, not paused: ? opens between runs only
  if (S.screen === 'song' && S.sp && !['idle', 'done'].includes(S.sp.rs)) { toast('Tap ? before you start or after the run'); return; }
  if (S.screen === 'rcx' && S.rc && ['run', 'wake'].includes(S.rc.st)) { toast('Tap ? before you start or after the run'); return; }
  ({ feel: feelPause, rhy: rhyPause, shift: shPause, moves: mvPause, chfeel: cfPause }[S.screen] || (() => {}))();
  whyOpen({ ...c, user: true });
}
function whyPaint() {
  const W = S.why;
  if (!W) return;
  const L = W.lesson;
  $('sheet').innerHTML = `<div class="sheetbg" data-act="why-close" data-bg><div class="sheet">${XV.whyHtml(W)}</div></div>`;
  if (L.steps[W.i].kb === false) { W.kb = null; return; }
  let lo = L.lo, hi = L.hi;
  while (hi - lo < 15) { lo--; hi++; }
  while (!E.isWhite(lo)) lo--;
  const host = $('whykb');
  W.kb = buildKeyboard(host, Math.max(21, lo), Math.min(108, hi), 110);
  W.kbIn = attachPointers(host, () => W.kb && W.kb.svg, (m, on) => note(m, on, 'screen'));
  whyKbPaint();
}
function whyKbPaint() {
  const W = S.why;
  if (!W || !W.kb) return;
  const st = W.lesson.steps[W.i];
  if (st.turn) { const v = E.turnView(st.turn, W.ex ? 0 : W.help, W.got, W.bad || []); W.kb.paint(v.marks, v.labels, v.nums); } else W.kb.paint(st.marks || {}, st.labels || {}, st.nums || {});
}
function whyStep(d) {
  const W = S.why;
  if (!W) return;
  const n = W.lesson.steps.length;
  if (d > 0 && W.i >= n - 1) { if (W.queue.length) { whyLoad(); whyPaint(); } else whyClose(); return; }
  W.i = Math.max(0, Math.min(n - 1, W.i + d)); W.got = []; W.bad = []; W.fb = ''; W.fbc = ''; W.ex = false;
  whyPaint();
}
function whyLang(v) {
  const W = S.why;
  if (!W || !['ru', 'en'].includes(v)) return;
  W.lang = v; XD().lang = v;
  W.lesson = W.term ? E.termLesson(W.term, v) : E.lessonFor(W.id, W.task, v);
  W.fb = ''; W.fbc = '';
  whyPaint();
}
function whyPlay(id) {
  const W = S.why, p = W && (W.lesson.steps[W.i].play || []).find((x) => x.id === id);
  if (p) tones(p.ids, p.gap);
}
function whyExample() {
  const W = S.why;
  if (!W) return;
  W.ex = true; W.fb = W.lang === 'en' ? 'Look at the lit keys, then press them yourself.' : 'Смотри на подсвеченные клавиши и нажми их сам.'; W.fbc = '';
  tones(W.lesson.ids, 0);
  const f = $('wfb'); if (f) { f.textContent = W.fb; f.className = 'fb'; }
  whyKbPaint();
}
// A key while the sheet is open: only the "Your turn" step listens.
function whyKey(m, on, src) {
  const W = S.why;
  if (!W || !on || m < 0) return;
  if (src !== 'midi') tones([m]);
  const st = W.lesson.steps[W.i];
  if (!st || !st.turn) return;
  const ids = st.turn.ids;
  if (ids.includes(m)) { W.bad = []; if (!W.got.includes(m)) W.got.push(m); } else { const prev = W.got.filter((k) => ids.includes(k)); W.got = []; W.bad = [m]; W.wrongRow++; W.fb = W.lesson.bad([...prev, m]); W.fbc = 'bad'; W.help = E.nextHelp(W.help, false, W.wrongRow); XD().help.ivl = W.help; W.ex = false; whyAfterKey(); return; }
  if (ids.every((k) => W.got.includes(k))) { W.fb = W.lesson.good; W.fbc = 'ok'; W.wrongRow = 0; W.help = E.nextHelp(W.help, true); XD().help.ivl = W.help; W.ex = false; } else { W.fb = ''; W.fbc = ''; }
  whyAfterKey();
}
function whyAfterKey() {
  const W = S.why;
  const f = $('wfb'); if (f) { f.textContent = W.fb; f.className = 'fb ' + (W.fbc || ''); }
  const h = $('whelp'); if (h) h.textContent = E.helpNote(W.help, W.lang) + ' · ' + (W.lang === 'en' ? 'Help' : 'Помощь') + ' ' + (W.help + 1) + '/5: ' + (W.lang === 'en' ? E.HELP_LEVELS : E.HELP_RU)[W.help];
  whyKbPaint();
}
function whyClose() {
  const W = S.why;
  if (!W) return;
  const X = XD();
  E.markSeen(X, [W.term, ...W.queue, ...(W.user ? E.termsFor(W.id) : [])].filter(Boolean)); // seen, or skipped by choice: not asked again
  X.lang = W.lang;
  S.why = null; S.sheet = null;
  paintSheet();
  const R = S.round;
  if (S.screen === 'train' && R && R.task && !R.done) { R.t0 += performance.now() - W.t0; if (W.user) R.u = 1; paintTrain(); }
  touch('tap');
  saveData();
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-act],[data-go]');
  if (!t) return;
  if (t.dataset.bg !== undefined && e.target !== t) return; // clicks inside the sheet do not close it
  if (t.dataset.go) { go(t.dataset.go); return; }
  const a = t.dataset.act, v = t.dataset.v;
  switch (a) {
    case 'cfg': if (t.dataset.p === 'lesLen') S.lenOnce = 0; setCfg(t.dataset.p, v); break;
    case 'tog': {
      setPath(cfg, t.dataset.p, !getPath(cfg, t.dataset.p));
      saveCfg();
      if (S.screen === 'train') { document.querySelectorAll('[data-p="autoNext"]').forEach((s) => s.setAttribute('aria-checked', cfg.autoNext)); paintTrain(); }
      else show(S.screen);
      break;
    }
    case 'ptab': S.ptab = v; show('practice'); break;
    case 'feel-step': { const lad = E.feelLadder(data.feel, cfg.feel.keys); if (+v >= lad.open) toast('Opens after a round with at most ' + E.FEEL.SLIP + ' miss at ' + E.FEEL.GOAL + ' bpm on step ' + lad.open); else { S.feelSel = +v; show('practice'); } break; }
    case 'feel-start': feelStart(+v); break;
    case 'feel-pause': feelPause(); break;
    case 'feel-resume': feelResume(); break;
    case 'feel-end': if (S.feel.res.length) feelDone(false); else feelClose(); break;
    case 'feel-close': feelClose(); break;
    case 'feel-back': go('practice'); break;
    case 'start': startRound(t.dataset.kind); break;
    case 'read-ans': readAnswer(v); break;
    case 'read-skip': readSkip(); break;
    case 'read-again': readStart([...new Set(S.read.results.filter((r) => !r.first).map((r) => r.key))]); break;
    case 'start-again': startRound('again', [...new Set(S.round.results.filter((r) => !r.first).map((r) => r.key))]); break;
    case 'ses-start': sesStart(); break;
    case 'ses-resume': sesResumeGo(); break;
    case 'ses-next': sesBlockDone(true); break;
    case 'ses-more': sesMore(); break;
    case 'lad': ladAct(v); break;
    case 'ses-finish': sesEnd(true); break;
    case 'ses-cont': sesGo(S.ses.block + 1); break;
    case 'ses-end': sesEnd(false); break;
    case 'ses-path': S.ses.showPath = !S.ses.showPath; paintSesStrip(); break; // all blocks of the session, folded by default (0.40.4)
    case 'ses-early': sesEarlyNext(); break;
    case 'ses-keep': sesResume(); break;
    case 'ses-pick': { // the button takes the picked option (it kept the first one before)
      S.pick = +v;
      document.querySelectorAll('#opts .opt').forEach((o, i) => o.setAttribute('aria-checked', String(i === S.pick)));
      const so = stepOptions(S.ses.blocks[S.ses.block])[S.pick], sg = $('stepGo');
      if (so && sg) sg.dataset.v = so.id;
      break;
    }
    case 'ses-step': stepBack(v); break;
    case 'ses-prereq': prereqGo(); break;
    case 'ses-skip': sesSkip(); break;
    case 'ses-again': S.lenOnce = 10; S.lenDay = E.dayOf(Date.now(), tzNow()); planCache = null; go('home'); break; // one more short session: the length he picked on Today stays
    case 'piece-go': pieceGo(); break;
    case 'gd': gdAct(t.dataset.x, v); break; // Guided Learning (0.52.0)
    case 'piece-lesson': if (S.ses.on) sesEnd(false); S.lenOnce = 0; sesStart('piece'); break; // Today's "Lesson: <piece>" (0.26.0)
    case 'map': S.mapTrack = v || ''; go('skills'); break;
    case 'map-all': S.mapAll = !S.mapAll; show('skills'); break;
    case 'skill': S.skillSel = v; S.sheet = 'skill'; paintSheet(); break;
    case 'skill-go': skillGo(v); break;
    case 'hist-ses': { const rec = (data.lessons || [])[+v]; if (rec) { S.sesDone = { rec, fresh: false }; go('sesdone'); } break; }
    case 'hist-old': S.oldSel = +v; S.sheet = 'oldrec'; paintSheet(); break;
    case 'preview': preview(t.dataset.id); break;
    case 'hint': hintTask(); break;
    case 'why': whyClick(); break;
    case 'why-close': whyClose(); break;
    case 'why-next': whyStep(1); break;
    case 'why-prev': whyStep(-1); break;
    case 'why-lang': whyLang(v); break;
    case 'why-play': whyPlay(v); break;
    case 'why-example': whyExample(); break;
    case 'listen': listenTask(); break;
    case 'skip': skip(); break;
    case 'next': nextTask(); break;
    case 'midi-connect': midi.connect(); break;
    case 'pm-tog': await pmSet(!cfg.pianoMetro); show('settings'); break;
    case 'pm-test': if (pmGo(80, 4)) { toast('The piano clicks 8 beats at 80 bpm'); setTimeout(() => { if (!metroOn() && !(S.sp && S.sp.pm)) pm.stop(); }, 6000); } break;
    case 'midi-scan': midi.refresh(); toast('Scanned'); break;
    case 'midi-test': if (!midi.sendNote(60)) toast('No MIDI output selected'); break;
    case 'clear': held.clear(); qDown.clear(); addLog('Cleared held notes'); paintPlay(); break;
    case 'copylog': toast((await copyText(S.log.slice().reverse().join('\n'))) ? 'Log copied' : 'Copy failed'); break;
    case 'sheet': S.sheet = v || null; paintSheet(); break;
    case 'song-open': if (t.dataset.warm) { const w = allSongs().find((x) => x.id === t.dataset.id); openSong(w.id, 0, t.dataset.hands, { from: 0, to: E.bars(w).length, mode: 'notes', hide: !!w.hide && playedClean(w.id, 0, E.bars(w).length, t.dataset.hands), metro: true }); } else openSong(t.dataset.id, +t.dataset.ph || 0, t.dataset.hands); break;
    case 'song-ph': { const p = S.sp.song.phrases[+v]; setRange(p.from, p.to); break; }
    case 'song-mode': songMode(v); break;
    case 'song-stage': setStage(v); break;
    case 'sg': songAct(t.dataset.x, v, t); break;
    case 'song-start': joinMove(S.sp); if (running(S.sp) || armed(S.sp)) { S.sp.fb = ''; S.sp.fbc = ''; startRun(); } else rhythmStart(); paintSong(); break;
    case 'song-loop': setRange(+v, +v + 1, S.sp.loop || { from: S.sp.from, to: S.sp.to, win: S.sp.win || null, tempo: tempoPct(S.sp.song) }); rhythmStart(); paintSong(); break;
    case 'song-unloop': unloop(); break;
    case 'song-nowin': setRange(S.sp.from, S.sp.to, S.sp.loop); break;
    case 'song-bpm': if (S.sp) { setBpm(S.sp.song, Math.round(songBpm(S.sp.song) / 5) * 5 + +v); tempoChanged(); } break;
    case 'song-tempo-up': setTempo(S.sp.song, Math.min(100, Math.round(tempoPct(S.sp.song)) + 10)); saveCfg(); S.sp.rclean = 0; S.sp.fb = ''; S.sp.fbc = ''; show('song'); break;
    case 'song-all': setRange(0, sbars().length); break;
    case 'song-hands': // in Performance (0.25.4) the pick holds for Performance on this visit; leaving it brings back the hands that were open
      if (smode() === 'perf' && !S.sp.song.scale) { S.sp.perfH = v === finH(S.sp.song) ? null : v; S.sp.hands = v; setRange(S.sp.from, S.sp.to); break; }
      SC().hands = S.sp.hands = v; if (S.sp.song.scale) S.sp.song.fin = v; saveCfg(); setRange(S.sp.from, S.sp.to); break;
    case 'song-listen': if (listen) stopListen(); else { if (running(S.sp) || armed(S.sp)) startRun(); listenHelp(); startListen(); } paintSong(); break;
    case 'jn-open': S.sp.jopen = !S.sp.jopen; paintSong(); break;
    case 'lhm-open': case 'lhm-back': case 'lhm-bar': case 'lhm-ex': case 'lhm-block': case 'lhm-hint': case 'lhm-listen': case 'lhm-next': case 'lhm-open-ex': lhmAct(a, v); break;
    case 'jn-pick': joinPick(v); break;
    case 'song-restart': joinMove(S.sp); S.sp.fb = ''; S.sp.fbc = ''; startRun(); paintSong(); break;
    case 'song-metro': SC().metro = !SC().metro; saveCfg(); t.setAttribute('aria-checked', SC().metro); if (!timed()) metro(SC().metro); else if (armed(S.sp)) { rhythmStart(); paintSong(); } break;
    case 'song-next': { const n = S.sp.next, p = S.sp.song.phrases[n.phrase]; SC().hands = S.sp.hands = n.hands; saveCfg(); setRange(p.from, p.to); break; }
    case 'song-import': pickMidiFile(); break;
    case 'imp-hand': S.imp.title = $('impTitle').value; S.imp.assign[t.dataset.t] = v; paintSheet(); break;
    case 'imp-max': S.imp.title = $('impTitle').value; S.imp.max = +v; paintSheet(); break;
    case 'imp-go': importSong(); break;
    case 'days-all': S.daysAll = !S.daysAll; show('progress'); break;
    case 'export-stats': if (v) { S.sheet = null; paintSheet(); exportStats(v); } else { S.sheet = 'xstats'; paintSheet(); } break;
    case 'backup-file': backupFile(); break;
    case 'bk-connect': { const el = $('bkToken'); const tok = el ? el.value : ''; if (el) el.value = ''; if (await S.bk.connect(tok)) { toast('Backup connected'); S.bkSnaps = null; } show(S.screen); break; }
    case 'bk-sync': { const p = S.bk.run('now'); show(S.screen); const r = await p; if (r) toast(r.pushed.commit ? 'Backed up' : 'Backup is up to date'); show(S.screen); break; }
    case 'bk-off': await S.bk.disconnect(); S.bkSnaps = null; toast('The key was taken off this device. Practice stays here.'); show(S.screen); break;
    case 'bk-snaps': S.bkSnaps = 'loading'; show(S.screen); try { S.bkSnaps = (await S.bk.snapshots()).list; } catch (e) { S.bkSnaps = null; toast((e && e.message) || 'GitHub could not be read'); } show(S.screen); break;
    case 'bk-restore': try { toast('Reading the full copy…'); await merge(await S.bk.snapshotText(v)); } catch (e) { toast((e && e.message) || 'That copy could not be read'); } break;
    case 'restore-file': pickRestoreFile(); break;
    case 'copyjson': { const el = $('sheetText'); toast((await copyText(el ? el.value : E.toBackup(data, S.backupExtra()))) ? 'Copied ' + Object.keys(data.items).length + ' items, songs and settings' : 'Copy failed'); break; } // 0.39.0: the text shown (it copied the task data only)
    case 'merge': merge(); break;
    case 'undo-merge': if (S.undo) { const u = S.undo; if (arc && u.arcAdded && u.arcAdded.length) { arc.del(u.arcAdded).catch(() => {}); u.arcAdded.forEach((id) => arcIds.delete(id)); } data = u.data; prog = u.prog; lib = u.lib; if (u.fp) { fp = u.fp; saveFp(); fpRev++; allSongs().forEach(fpOn); if (S.sp) fpOn(S.sp.song); } replaceCfg(u.cfg); S.undo = null; saveData(); saveProg(); write(LIB_KEY, lib); saveCfg(); S.sheet = null; toast('Undone: merge'); show(S.screen); } break;
    case 'reload': applyUpdate(); break;
    case 'check-update': checkUpdate(true); break;
    case 'install': installApp(); break;
    default: if (a && a.startsWith('h-')) hAct(a, v, t); else if (a && a.startsWith('sr-')) srAct(a, v); else drillAct(a, v);
  }
});
document.addEventListener('change', (e) => {
  const a = e.target.dataset && e.target.dataset.act;
  if (a === 'midi-in') midi.selectInput(e.target.value);
  if (a === 'midi-out') midi.selectOutput(e.target.value || null);
  if (a === 'song-from') setRange(+e.target.value, Math.max(S.sp.to, +e.target.value + 1));
  if (a === 'song-to') setRange(S.sp.from, +e.target.value);
  if (a === 'song-bpmv' && S.sp) { const b = +e.target.value; if (Number.isFinite(b) && b > 0) setBpm(S.sp.song, b); e.target.blur(); tempoChanged(); }
});
document.addEventListener('input', (e) => {
  if (e.target.dataset.act !== 'song-tempo' || !S.sp) return;
  setTempo(S.sp.song, +e.target.value);
  tempoChanged();
});
// After the slider, a typed bpm or − / +: save, show both numbers, and a running or armed run takes the new tempo.
function tempoChanged() {
  saveCfg();
  tempoShow(S.sp.song);
  S.sp.rclean = 0;
  if (running(S.sp)) startRun(); // a Rhythm run has one tempo from start to end
  else if (armed(S.sp) && (S.sp.pm || S.sp.gr)) rhythmStart(); // the click (or the piano's metronome) runs before the first note: new tempo
  if (metroOn()) metro(true);
  paintSong();
}

const DAY_MS = 86400000;
// win: '90' (default: summaries + the last 90 days of raw attempts) | 'all' (every attempt the archive holds)
async function exportStats(win = String(E.HIST_DAYS)) {
  toast('Preparing the stats file…');
  let hist = prog.log;
  try { hist = await songHistory(); } catch (_) { /* the archive failed: the log alone, as before */ }
  const now = Date.now(), since = win === 'all' ? 0 : now - (+win || E.HIST_DAYS) * DAY_MS;
  let sx = null;
  try { sx = E.songExport(hist, findSong, { since, now, tz: (t) => new Date(t).getTimezoneOffset() }); } catch (e) { sx = { error: String(e && e.message) }; }
  const o = E.fullStats(data, { settings: cfg, version: V.APP_VERSION, chordWindowMs: cfg.window, tzMin: (t) => new Date(t).getTimezoneOffset() });
  o.fields = { ...o.fields, kc: 'Keyboard course (0.33.0). kc.it[key] = { lv: help level 1 shown with the key lit, 2 name only, 3 no keys on the screen / another octave, 4 mixed; run: right first tries in a row at this level (2 = up); n answers; ok first tries; t last; oct octave of the last right key }, kc.done[step id] = time the step was first all at level 4. Keys: note:<pc>, pitch:<midi>, kgrp:2 / kgrp:3 (any black key of a group of two / three; not in items). Log entries mode keys: lv = the level the key was asked at, rd = round (start time), sp = # or b for a black key, dep always written (teach at level 1, hint after Show or Listen).', harmony: 'Harmony drills (0.18.0, rules of 0.22.4; Practice › Chords › Steps | Changes and Build a chord). harmony.ch[C|F|G|Am|G7|Dm|Em] = { now: step to do next 1-6 (7 = all done; Practiced from step 5 on), res: last result per step (done | { first, n, med ms } | { on, n, bpm } for step 5), bpm: step 5 tempo }; steps: 1 tones and 2 shape (teaching, keys shown, attempts dep teach), 3 by name between two note tasks (4 of 4 first try; since 0.22.5 only the chord tasks decide: every chord first try), 4 mixed (5 of 6 first try, each under 3 s; since 0.22.4 only with other chords that reached step 3, else between single note tasks; since 0.40.5 never single notes: the other chords by name once each, then chords to build from a root, build:triad@<chord>, basics first, which do not decide; since 0.22.5 the note tasks do not decide: 5 of 6 chords, or all of 3 or 4), 5 to the metronome (land, lift, land; since 0.22.4 it starts at 60 bpm and passes with 7 of 8 on the beat at 60; half or more off the beat = 10 bpm slower, never under 40), 6 a clean Learn run of the left hand of a piece bar range that has the chord. Root position only: by name accepts any octave with the root lowest. harmony.pairs["C-G"] = { bpm, p = time Practiced; since 0.22.4 Practiced is kept once reached }, harmony.chains["C>F>G>C"] = { bpm, p, last }, harmony.dirs["C>G"] = newest 16 changes of that direction [on the beat 1|0, change ms, bpm]; harmony.build = { now 1-6, res; res[i].miss = tasks missed in the last round of step i+1, served first in the next one (0.22.4) }. Changes: the click runs at Start, the first right chord sets the start (nearest click), then a chord is due every 2 or 4 beats; tempo since 0.22.4: a counted round with 7 of 8 on the beat goes straight to 60 bpm, half or more off the beat = 10 bpm slower (it added 5 bpm a round before), a new pair or chain starts at 60 once one pair is Practiced; a round with a chord every 4 beats or with the right hand is a warm-up (nothing counted); the calibrated piano delay is taken off every key (0.22.4), a right chord far before the click is early; on the beat = within max(' + E.H_RULES.beat.tolMs + ' ms, ' + Math.round(E.H_RULES.beat.tolShare * 100) + ' % of a beat); change ms = from the last key of the chord before let go to the whole chord down. log entries kind drill: change:C>G = the window of the last 8 changes of that direction (bpm = slowest in it, n, ok = on the beat, ms median), written after every counted round (since 0.22.4 not for a chain round slower than what the window already holds); change:C>F>G>C = one chain round (n 8); land:major:C = a step 5 round; dep: [hint] = a Hint was shown, not counted; dep: [easy] = a warm-up round (0.22.4), not counted. A pair is Practiced when both directions have 7 of their last 8 on the beat at 60 bpm. Task attempts: mode harmony, hs = kind:chord:step, dep always written ([] = independent); Build a chord items build:third, build:fifth, build:octave, build:third-major, build:third-minor, build:triad (rep = build:<what>@<root midi or chord>).' };
  o.fields = { ...o.fields, rc: 'Rhythm course (0.41.0 themes; Practice › Rhythm › Course and Today Rhythm blocks): rc.u[theme] = { at (index of the step to do next in hear, which, echo, read, alone; real-notes themes have no which; at = number of steps: all done), bpm (starts 80, +10 after 2 clean alone runs up to the theme target 100, eighths 90, Shchedryk 84; a learned theme -10 after 2 failed alone runs, floor 70), n judged runs, pass, fail (failed runs in a row; 2 = one step back, never below echo), up / down (alone passes / fails in a row), wr (right picks in a row in which one; 3 = done), done { step: time }, learned (time alone first passed), last { step, pass, hit, total, mad, bias } }; rc.v = 2 after the one-time move from the 0.32.0 ladder (rc.ex kept as it was). Log entries key pat:rc.<theme>, mode rcourse: step echo|read|alone|keep (keep = the click drops out in bars 3-4 of 6), md e|r|a|d, n notes, ok on time (window -tolE ... +tol ms, i.e. -150 ... +90, narrowed to 30 % of the shortest gap), miss, extra (incl. wrong keys), short (notes of 2+ beats let go before 75 %), mad (mean |ms|), bias (mean signed ms, minus = early), sd (spread of gap errors, ms), dev = ms off per expected note (null = missed), xt = ms of extra presses from beat 1 of bar 1, lat = calibrated delay taken off every press, dep [teach] (echo) / [hint] (read, lit count). Key times are put on the Web Audio clock that schedules the clicks. Pass = 85 % on time, at most 1 missed, 1 extra, 1 short. Older entries (0.32.0-0.40.x) have md e|v|s|d, step 0-6 and a symmetric tol.', harmony: 'Harmony drills (0.18.0, rules of 0.22.4; Practice › Chords › Steps | Changes and Build a chord). harmony.ch[C|F|G|Am|G7|Dm|Em] = { now: step to do next 1-6 (7 = all done; Practiced from step 5 on), res: last result per step (done | { first, n, med ms } | { on, n, bpm } for step 5), bpm: step 5 tempo }; steps: 1 tones and 2 shape (teaching, keys shown, attempts dep teach), 3 by name between two note tasks (4 of 4 first try; since 0.22.5 only the chord tasks decide: every chord first try), 4 mixed (5 of 6 first try, each under 3 s; since 0.22.4 only with other chords that reached step 3, else between single note tasks; since 0.40.5 never single notes: the other chords by name once each, then chords to build from a root, build:triad@<chord>, basics first, which do not decide; since 0.22.5 the note tasks do not decide: 5 of 6 chords, or all of 3 or 4), 5 to the metronome (land, lift, land; since 0.22.4 it starts at 60 bpm and passes with 7 of 8 on the beat at 60; half or more off the beat = 10 bpm slower, never under 40), 6 a clean Learn run of the left hand of a piece bar range that has the chord. Root position only: by name accepts any octave with the root lowest. harmony.pairs["C-G"] = { bpm, p = time Practiced; since 0.22.4 Practiced is kept once reached }, harmony.chains["C>F>G>C"] = { bpm, p, last }, harmony.dirs["C>G"] = newest 16 changes of that direction [on the beat 1|0, change ms, bpm]; harmony.build = { now 1-6, res; res[i].miss = tasks missed in the last round of step i+1, served first in the next one (0.22.4) }. Changes: the click runs at Start, the first right chord sets the start (nearest click), then a chord is due every 2 or 4 beats; tempo since 0.22.4: a counted round with 7 of 8 on the beat goes straight to 60 bpm, half or more off the beat = 10 bpm slower (it added 5 bpm a round before), a new pair or chain starts at 60 once one pair is Practiced; a round with a chord every 4 beats or with the right hand is a warm-up (nothing counted); the calibrated piano delay is taken off every key (0.22.4), a right chord far before the click is early; on the beat = within max(' + E.H_RULES.beat.tolMs + ' ms, ' + Math.round(E.H_RULES.beat.tolShare * 100) + ' % of a beat); change ms = from the last key of the chord before let go to the whole chord down. log entries kind drill: change:C>G = the window of the last 8 changes of that direction (bpm = slowest in it, n, ok = on the beat, ms median), written after every counted round (since 0.22.4 not for a chain round slower than what the window already holds); change:C>F>G>C = one chain round (n 8); land:major:C = a step 5 round; dep: [hint] = a Hint was shown, not counted; dep: [easy] = a warm-up round (0.22.4), not counted. A pair is Practiced when both directions have 7 of their last 8 on the beat at 60 bpm. Task attempts: mode harmony, hs = kind:chord:step, dep always written ([] = independent); Build a chord items build:third, build:fifth, build:octave, build:third-major, build:third-minor, build:triad (rep = build:<what>@<root midi or chord>).' };
  // the twelve skills judged apart (0.34.0): rows of the map per area, how many Introduced / Practiced / Retained
  o.areas = E.areaReport(data);
  o.guide = data.guide || {}; // Guided Learning sittings (0.59.0): per piece days -> blocks { kind, from, to (bars, 0-based, to exclusive), hands, mode, t, end, ok, tries, minutes }
  o.fields = { ...o.fields, kg: 'Keep Going (W1 B) on a Rhythm / Performance run with the Keep going switch: { lost: [{ bar (index, 0 = bar 1), beats (beats until he was back, null = never back) }], back (every loss came back on the first entry point lit), inTime (bars with no lost, missed, early or late note), bars }. Notes inside a loss are not in rhythm one by one: one row { what: "lost" } per bar; errs = counted issues + extra keys outside the losses + one per loss; a run with a loss never passes.' };
  o.fields = { ...o.fields, areas: 'The twelve skills judged apart (0.34.0, Viktor 2026-12-12): per area the map rows (SKILL_AREAS in skills.js), of = rows, I / P / R = rows Introduced / Practiced / Retained. Each row keeps its own state in skills[id]; hinted answers never count.', lessonParts: 'Today lessons since 0.34.0 (lessons[] course 2): blocks in the order cold (first tries of the day = review), tech with sec notes | read | rhythm | hands (Keys, Staff, Rhythm, Hands together), check (first tries without help on what the lesson trained; none in 10 min), piece (the piece lesson). Lengths 10 (quick), 15, 20, 30, 45, 60; minutes per section by length (generator.js SESSION_PARTS: 30 = 3 / 4 / 5 / 5 / 3 / 1 / 9), staff or rhythm far behind the keys get 1-2 minutes of the keys block. calm on a Rhythm block = the piece has new bars today, so the rhythm course repeats learned exercises. Records of 0.19-0.33 (cold / tech / piece / free) read the same.' };
  o.songs = {
    about: 'Song practice, progress schema 2 (0.15.0; progress.v = 2, progress.mig = { from: 1, t, runs replayed, skipped } when it was migrated from v1; the raw v1 string is kept in localStorage piano.songs.v1.bak1). progress.songs[songId].ranges["from-to"] (0-based bars, to exclusive).modes[R|L|B] = runs (finished runs), clean, streak, best streak, errs, avgMs per run, bestTempo (SET tempo % of a clean run in any mode: in Notes the real speed is free, so it is not an achieved tempo; the achieved tempo is r.bestTempo, Rhythm only), ab (runs broken off after a mistake: each is a failed attempt and resets the streaks, since 0.15.0), lg: 1 (counters from before 0.15.0: abandoned runs did not reset streaks, bestTempo included Notes runs), missed (expected midi -> count where it went wrong), n = { streak, best } of Notes mode, r = { runs, clean, streak, best, bestTempo, fast, q, conf } of Rhythm mode. Notes mode (wait mode): the next note waits, only keys are checked, clean = no wrong key. Rhythm mode: no count-in, the first key of the first note starts the line, fixed tempo; every expected note gets a verdict: ok within ' + Math.round(E.TIMING_DEFAULTS.ok * 100) + ' % of a beat (at least ' + E.TIMING_DEFAULTS.okMinMs + ' ms), early or late within ' + Math.round(E.TIMING_DEFAULTS.near * 100) + ' %, else miss; notes of 1 beat or longer released before ' + Math.round(E.TIMING_DEFAULTS.hold * 100) + ' % of their length are short; a key that matches no note is extra, except the right key pressed within one beat after a missed note (that note becomes late) and, in a bar loop, the first notes of the next repeat at the very end of the run (ignored); below 60 bpm the Rhythm click stays on even with the metronome off; with the metronome off the first bar after the first note still clicks (0.14.0). pm (0.13.0, Metronome on piano) = the metronome of the Roland piano clicked instead of the app: it starts at Start, and the first key puts the line on the nearest piano beat, estimated as the moment the on-message was sent + rtt (measured round trip to the piano, ms); snap = ms the line was moved from the first key to that beat (positive = the key came early); the piano has no MIDI clock, so this is an estimate. Ladder per phrase and hand: Notes (settings.song.solid clean runs in a row), Rhythm (same), then for the final hand mode ' + E.FAST_TEMPO + ' % tempo with hints hidden, then one more such run at least ' + E.CONFIRM_GAP / 3600000 + ' h later = solid. Songs modes (0.17.0): log mode notes = Learn, recall = Recall (from memory, no timeline; hint: 1 = a Hint or Listen was used: logged only, counted nowhere), rhythm = Rhythm, perf = Performance (blank, does not wait). Rhythm and Performance start: with the metronome on the click runs from Start and the first note is placed on the nearest click (snap = ms moved, positive = the key came early), with it off the first note starts the line. lat = ms subtracted from every key time (tap calibration settings.lat = { ms, t, spread }, else the audio output latency as a guess). Graded result (Rhythm and Performance): pass, sc = { on (notes on the beat), total, missed, extra, long (notes of 1 beat or longer played), short (released early), tempo steady|rushing|dragging|null, pace (played / set tempo) }; Rhythm pass = at most ' + E.RHYTHM_PASS.maxMiss + ' missed note, at most ' + E.RHYTHM_PASS.maxExtra + ' extra, at least ' + Math.round(E.RHYTHM_PASS.onBeatPass * 100) + ' % on the beat; Performance adds stops (silences of ' + E.PERF_PASS.stopBeats + '+ beat where notes were due: two notes or more, or coming back late) and notes (share of right notes, extra keys count against it); pass = no stops, notes >= ' + E.PERF_PASS.notes + ', on the beat >= ' + Math.round(E.PERF_PASS.onBeat * 100) + ' %. Range counters c = Recall { runs, clean, streak, best, bestTempo }, p = Performance (clean = passed); they leave the Notes / Rhythm ladder alone. progress.songs[songId].bars[bar 0-based][R|L|B][n Learn | c Recall | r Rhythm | p Performance] = { runs, clean (no mistake in that bar), errs, streak, last, rec = last ' + E.BAR_REC + ' results newest last, 1 clean 0 mistake }: per-bar summaries over every finished run and every run broken off after a mistake that reached the bar (a bar left half-played without a mistake is not counted); built from the log on migration, never thinned. progress.log = newest ' + E.MAX_RUNS + ' runs (off: 1 = played in a lesson but not the block\'s song, bars, hands and mode: not counted in the block result; thin: 1 = keys and dev dropped to keep storage under ' + Math.round(E.SONG_BUDGET / 1000) + ' KB, nk = how many keys there were; runs from 2026-12-08 (0.4.0) have no hide / metro flags: false there means unknown): mode notes|rhythm, hide (hints hidden), metro (metronome on), loop (one bar repeated after a mistake), tempo %, bpm, errs, rhythm = issues [{ bar, m, h, what, ms off the beat }], dev = ms off the beat per expected note (null = missed), keys = [ms from the first key (Notes) or from the first beat of the range (Rhythm), midi, velocity 1-127, hold ms (null = held past the end), beat of the expected note, result 1 right / 0 wrong or extra / 2 held over]. ab: 1 = run not finished (restarted, stopped or left), bar = 0-based bar where it stopped, step of steps, errs = mistakes so far (Rhythm since 0.15.0: judged notes so far + extra keys, rhythm = their issues; before: extra keys only). A lesson block counts only runs that match it; its hands / mode / hints / metronome no longer change settings.song (0.15.0). Runs without a mode field are from before 0.5.0 (wait mode with a hold check: rhythm = [{type hold|early, ...}]). MIDI shows notes, timing and velocity only, not hand position or technique.',
    library: allSongs().filter((x) => !x.drill).map((x) => ({ id: x.id, title: x.title, composer: x.composer, bpm: x.bpm, bars: E.bars(x).length, phrases: x.phrases, builtin: !!x.builtin })),
    lib, // the imported songs themselves (0.23.1): this file restores them, as a backup does
    fingers: fp, // the player's own fingering (0.37.0)
    fingersAbout: 'Personal fingering (0.37.0, localStorage ' + E.FINGERS_KEY + '): s["<song>|<hand R|L>|<arrangement hash>"]["<hand>:<onset in 1/48 beats>:<midi>"] = finger 1-5 the player set on the staff; the written finger stays in the song data (lib / built-in notes f). Right hand keyed by the piece (shared by all left-hand patterns), left hand by the pattern variant id. Display only: MIDI cannot tell which finger played, so fingering is in no statistic, and a change resets nothing.',
    progress: prog,
    next: Object.fromEntries(realSongs().map((x) => [x.id, E.suggestNext(x, prog, th())])),
    // 0.39.0 (W2-D): the full history from the archive and what the app computes from it; songs.rules says how
    archive: { on: arcInfo.state === 'on', state: arcInfo.state, attempts: arcInfo.n, persisted: arcInfo.persisted, migration: prog.m3 || null, schema: prog.sch || 2 },
    ...(sx || {}),
  };
  o.songs.about += ' 0.39.0 (W2-D): progress.sch = 3 = every log entry carries the attempt fields (id, kind, shown, end, gapH, cold, pace, ev, es; see songs.rules.fields); progress.v stays 2 (fields are only added). progress.m3 = what the one-time pass did. songs.attempts = every attempt of the window (songs.attemptsAbout), raw keys from the archive (IndexedDB) where progress.log thinned them; songs.buckets / mastery / trouble / retention / classes are computed from the whole history with songs.rules.';
  // 0.49.0: the attempts go in one compact line each (indent 1 would put every key number on a line of its own: a six-month file of 20 000 attempts grew several times over)
  let text;
  const att = o.songs && Array.isArray(o.songs.attempts) ? o.songs.attempts : null;
  if (att) {
    const lines = att.map((a) => JSON.stringify(a));
    o.songs.attempts = lines.map((_, i) => '@@A' + i + '@@');
    text = JSON.stringify(o, null, 1).replace(/"@@A(\d+)@@"/g, (_, i) => lines[+i]);
    o.songs.attempts = att;
  } else text = JSON.stringify(o, null, 1);
  saveFile(text, 'piano-stats-' + new Date().toISOString().slice(0, 10) + (win === 'all' ? '-all' : '') + '.json', 'Full stats copied');
}
function saveFile(text, name, copied) {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('Saved ' + name);
  } catch (_) { copyText(text).then((ok) => toast(ok ? copied : 'Export failed')); }
}
// Backup as a file (0.39.0): what Copy JSON holds plus every archived attempt (songs.attempts, raw keys included), so a
// Restore on another device brings the whole key history. Too big for the clipboard once the archive grows.
async function backupFile() {
  let attempts = [];
  try { if (arc) attempts = await arc.all(); } catch (_) { /* the log in songs.progress still goes along */ }
  const ex = S.backupExtra();
  saveFile(E.toBackup(data, { ...ex, songs: { ...ex.songs, attempts } }), 'piano-backup-' + new Date().toISOString().slice(0, 10) + '.json', 'Backup copied');
}
async function arcMerge(list, undo) {
  try {
    const inA = list.map((e) => ({ ...e }));
    E.migrateAttempts({ log: inA }, findSong);
    const res = await arc.put(inA);
    res.addedIds.forEach((id) => arcIds.add(id));
    undo.arcAdded = [...undo.arcAdded, ...res.addedIds];
    arcInfo.n = await arc.count();
    if (S.undo === undo) { S.mergeInfo += ' ' + res.addedIds.length + ' song attempts added to the key history.'; if (S.sheet === 'done') paintSheet(); }
  } catch (_) { if (S.undo === undo) { S.mergeInfo += ' The key history archive could not take the older attempts.'; if (S.sheet === 'done') paintSheet(); } }
}
// Restore from a file (0.39.0): a backup file or a full stats file, read and merged as if pasted.
function pickRestoreFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.onchange = async () => { const f = inp.files && inp.files[0]; if (!f) return; try { await merge(await f.text()); } catch (_) { toast('That file could not be read'); } };
  inp.click();
}

// Restore (0.23.1): task data, then song progress, imported songs and settings when the backup has them. Undo puts all
// four back.
S.backupExtra = () => ({ songs: { progress: prog, lib, fingers: fp }, settings: cfg });
const copyOf = (o) => JSON.parse(JSON.stringify(o));
async function merge(fileText = null) {
  const text = fileText != null ? fileText : $('sheetText').value;
  if (!E.parseBackup(text)) { toast('That is not a Piano backup'); return; }
  await snapshot('before Restore'); // 0.50.3: the last 5 copies stay in the archive; Undo keeps working as before
  const undo = { data, prog: copyOf(prog), lib: copyOf(lib), cfg: copyOf(cfg), fp: copyOf(fp), arcAdded: [] };
  const m = mergeText(text, undo);
  S.mergeInfo = m.r.added + m.r.updated + ' items added or updated, ' + m.r.kept + ' kept as newer on this device.' + (m.more.length ? ' ' + m.more.join(', ') + '.' : '');
  S.sheet = 'done';
  show(S.screen);
}
// The merge of a Restore, and of a backup pull from another device (S1, backup.js; undo = null there: nothing to
// take back, the pull only adds). Returns null when the text is not a backup.
function mergeText(text, undo = null, { settings = true } = {}) {
  const inc = E.parseBackup(text);
  if (!inc) return null;
  const r = E.mergeData(data, inc), ex = E.backupExtras(text) || {};
  if (undo) S.undo = undo;
  data = r.data;
  const more = [];
  let runs = 0;
  const retire = (o) => { if (o && !(o.up >= 2)) E.retireOldShchedryk(o); }; // a backup from before 0.29.0: its Shchedryk runs are of the old arrangement
  retire(ex.progress);
  if (ex.attempts && ex.attempts.length && !(ex.progress && ex.progress.up >= 2)) retire({ songs: {}, log: ex.attempts });
  if (ex.progress) {
    const m = E.mergeSongProgress(prog, ex.progress, E.MAX_RUNS); prog = m.prog; for (const sg of Object.values(prog.songs)) if (sg && !sg.bars) sg.bars = {};
    if (arc) E.migrateAttempts(prog, findSong); // 0.39.0: the attempt fields for merged runs of an older backup (the same one-time pass)
    if (undo) undo.arcAdded = E.pendingFor(prog.log, arcIds).map((e) => E.attemptId(e)); // saveProg archives them; Undo takes them back
    saveProg();
    runs = m.runs;
    if (m.songs || m.runs) more.push(m.songs + ' songs updated, ' + m.runs + ' song runs added');
  }
  // 0.39.0: the archive takes the runs of songs.attempts (the full key history of a backup file or a stats file) in the
  // background; Undo takes back what this Restore added to it
  if (ex.attempts && ex.attempts.length) {
    if (arc) arcMerge(ex.attempts, undo || { arcAdded: [] });
    else more.push('older key history skipped: this browser keeps no archive');
  }
  if (ex.lib) { const m = E.mergeLib(lib, ex.lib.filter((x) => E.validSong(x)).map(E.fingerSong)); if (m.added) { lib = m.lib; write(LIB_KEY, lib); more.push(m.added + ' imported songs added'); } }
  if (ex.fingers) { const m = E.mergeFingers(fp, ex.fingers); if (m.added) { fp = m.store; saveFp(); fpRev++; allSongs().forEach(fpOn); if (S.sp) fpOn(S.sp.song); more.push(m.added + ' fingers of yours added'); } }
  if (ex.settings && settings) { replaceCfg(E.mergeSettings(cfg, ex.settings)); saveCfg(); more.push('settings restored'); }
  try { E.seedSkills(data, { prog: E.skillProg(prog, planSongs()), songs: planSongs(), now: Date.now(), tzMin: new Date().getTimezoneOffset() }); skSig = ''; } catch (_) { /* the map catches up at the next sync */ }
  saveData();
  return { r, more, runs };
}

/* ---------- boot ---------- */
let swReg = null;
let installEv = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installInfo = () => ({ standalone: standalone(), ios: isIOS(), canInstall: !!installEv, checking: S.checking });
S.install = installInfo;

// Paints again after something changed behind the screen (a new version arrived, the install prompt closed). Never
// on a screen where something runs: show() would throw a song run back to note 1 and log it as failed, pause a drill,
// end a round of changes. There only the "New version" banner is put in; the next screen he opens shows the rest.
function repaint() {
  if (!BUSY.includes(S.screen)) { show(S.screen); return; }
  const main = appEl.querySelector('.main');
  if (S.newVersion && main && !main.querySelector('.banner')) main.insertAdjacentHTML('afterbegin', banner());
}
function watchWaiting(reg) {
  const flag = () => { if (reg.waiting && navigator.serviceWorker.controller) { S.newVersion = true; repaint(); } };
  flag();
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') flag(); });
  });
}
async function initSW() {
  if (!('serviceWorker' in navigator)) return;
  let reloading = false, had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    // the first worker of a new device takes the page over a few seconds after it opened: nothing to update, no reload
    if (!had) { had = true; return; }
    // another window asked for the update while something runs here: the banner, not a reload under his hands
    if (!UPD.isOn() && busyNow()) { S.newVersion = true; repaint(); return; }
    reloading = true;
    if (UPD.isOn()) UPD.set('Reloading…', 'The new version is in');
    UPD.readyToReload().then(() => location.reload());
  });
  try { swReg = await navigator.serviceWorker.register('sw.js'); watchWaiting(swReg); } catch (_) { /* http or blocked */ }
}
async function remoteVersion() {
  try {
    const r = await fetch('VERSION', { cache: 'no-store' });
    const v = (await r.text()).trim();
    return r.ok && /^\d+\.\d+\.\d+$/.test(v) ? v : null;
  } catch (_) { return null; }
}
/* resolves true once a new worker waits (downloaded), false after `ms` */
function waitForWaiting(ms) {
  return new Promise((ok) => {
    if (!swReg) return ok(false);
    if (swReg.waiting) return ok(true);
    const tm = setTimeout(() => ok(!!swReg.waiting), ms);
    const watch = (w) => w.addEventListener('statechange', () => { if (w.state === 'installed') { clearTimeout(tm); ok(true); } });
    if (swReg.installing) watch(swReg.installing);
    swReg.addEventListener('updatefound', () => swReg.installing && watch(swReg.installing), { once: true });
  });
}
/* tell the waiting worker to take over; the controllerchange handler reloads (3 s fallback) */
function activateWaiting() {
  UPD.set('Reloading…', 'The new version is in');
  swReg.waiting.postMessage('SKIP_WAITING');
  setTimeout(() => UPD.readyToReload().then(() => location.reload()), 3000);
}
async function applyUpdate() {
  UPD.show('Updating…', 'Applying the new version');
  if (swReg && swReg.waiting) return activateWaiting();
  if (swReg) {
    UPD.set('Checking for updates…');
    try { await swReg.update(); } catch (_) { /* offline */ }
    if (!swReg.waiting && swReg.installing) { UPD.set('Downloading the new version…', 'Keep the app open'); await waitForWaiting(20000); }
    if (swReg.waiting) return activateWaiting();
  }
  UPD.set('Reloading…');
  await UPD.readyToReload();
  location.reload();
}
async function checkUpdate(manual) {
  const t0 = performance.now();
  if (manual) { S.checking = true; show(S.screen); UPD.show('Checking for updates…', 'Version ' + V.APP_VERSION); }
  let v = null;
  try { if (swReg) await swReg.update(); } catch (_) { /* offline */ }
  v = await remoteVersion();
  S.checking = false;
  if (manual) await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (performance.now() - t0)))); // "Checking" stays readable
  const waiting = !!(swReg && (swReg.waiting || swReg.installing));
  const found = (v && v !== V.APP_VERSION) || waiting;
  if (found) {
    S.newVersion = true;
    if (manual) {
      UPD.set('Downloading version ' + (v || 'update') + '…', 'Keep the app open');
      const ready = await waitForWaiting(20000);
      if (ready) { UPD.set('Update downloaded', v ? 'Version ' + v : ''); await new Promise((r) => setTimeout(r, 700)); return activateWaiting(); }
      UPD.result('Still downloading', 'The update will be ready soon. Tap Update then.', 2600);
    }
  } else if (manual) {
    if (v) UPD.result('Up to date', 'Version ' + V.APP_VERSION, 1800);
    else UPD.result('Could not check', 'No connection? Try again online.', 2600);
  }
  repaint();
}
async function installApp() {
  if (!installEv) return;
  installEv.prompt();
  await installEv.userChoice.catch(() => {});
  installEv = null;
  repaint();
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; if (S.screen === 'settings') show('settings'); });
window.addEventListener('appinstalled', () => { installEv = null; toast('Installed'); if (S.screen === 'settings') show('settings'); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && swReg) swReg.update().catch(() => {}); });

window.__piano = { gd: () => G, gdStart, gdAct, gdInfo, gdTick, joinInfo, joinPick, lhmOpen, lhmInit, lhmAct, eyeHold: () => eyeOn('test'), eyeRelease: () => eyeOff(), srStart, harmony: { hRound, hStep, beatStart, beatEnd, hAct }, kcStart, kcNextTask, rcStart, rcKey, rcAct, rcPos: () => (S.rc ? rcPos(S.rc) : null), rcOff, mvStart, cfStart, sesTick, sesRunDone, sesEnd, syncSk, todayPlan, feelStart, feelNext, rpStart, rpList, rhyKey, shStart, shNext, rp2Start, ckStart, ckFinish, drillAct, state: () => S, goStep, unloop, note, held, prog: () => prog, data: () => data, cfg: () => cfg, E, startRound, nextTask, show, go, openSong, readStart, readNext, readAnswer, paintRead, sesStart, sesGo, sesBlockDone, sesMore, ladMove, ladAct, ladInfo, hintTask, repaint, planProg, stepBack, todayPlan2: () => todayPlan(), skip, listenTask, paintTrain, paintSong, fitKb, setRange, rhythmStart, allSongs, kb: () => kb, cal: () => cal, songMode, arc: () => arc, arcIds, songHistory, exportStats, merge, saveProg }; // handles for the e2e checks
show(location.hash.replace('#/', '') || 'home');
window.__piano.arcReady = arcBoot().then(() => { if (S.screen === 'settings') repaint(); });
/* ---------- backup to Piano-Data (track S1, backup.js + engine/sync.js) ---------- */
// The stored texts go as they are; another device's state comes in through the Restore merge (never deletes).
const BK_KEYS = { data: E.STORAGE_KEY, progress: E.SONG_KEY, songs: LIB_KEY, fingers: E.FINGERS_KEY, settings: SKEY };
S.bk = BK.createBackup({
  arc: () => arc, arcIds, version: V.APP_VERSION, storage: localStorage, toast,
  repo: (window.__pianoSync && window.__pianoSync.repo) || undefined, branch: (window.__pianoSync && window.__pianoSync.branch) || undefined, // tests only
  fetch: (...a) => fetch(...a),
  local: () => { const o = {}; for (const [k, key] of Object.entries(BK_KEYS)) { try { o[k] = localStorage.getItem(key); } catch (_) { o[k] = null; } } return o; },
  isEmpty: () => !Object.keys(data.items).length && !prog.log.length && !arcIds.size && !(data.log || []).length,
  dataLog: () => data.log,
  busy: () => BUSY.includes(S.screen),
  snapshot: () => E.toBackup(data, S.backupExtra()),
  preCopy: () => snapshot('before the first backup sync'),
  mergeIn: async (p) => {
    const text = JSON.stringify({ ...(p.data && typeof p.data === 'object' ? p.data : E.emptyData()), songs: { progress: p.progress, lib: p.lib, fingers: p.fingers }, settings: p.settings });
    const m = mergeText(text, null, { settings: !!p.settings });
    return m ? { items: m.r.added + m.r.updated, runs: m.runs } : {};
  },
  mergeAttempts: async (list) => {
    if (!arc || !list.length) return 0;
    const inA = list.map((e) => ({ ...e }));
    E.migrateAttempts({ log: inA }, findSong);
    const res = await arc.put(inA);
    res.addedIds.forEach((id) => arcIds.add(id));
    arcInfo.n = await arc.count();
    return res.addedIds.length;
  },
  pulled: () => { if (!BUSY.includes(S.screen) && !S.sheet) show(S.screen); },
  onChange: () => { if (S.screen === 'settings' && !BUSY.includes(S.screen) && !(document.activeElement && document.activeElement.id === 'bkToken')) { const sc = appEl.querySelector('.scroll'); const y = sc ? sc.scrollTop : 0; const b = $('bkBlock'); if (b) { b.outerHTML = BK.blockHtml(S.bk, S); } if (sc) sc.scrollTop = y; } },
});
V.setMark((wide) => BK.markHtml(S.bk, wide));
window.__piano.bkReady = window.__piano.arcReady.then(() => S.bk.boot()).then(() => { if (S.screen === 'settings') repaint(); });
window.__piano.bk = S.bk;
midi.autoConnect();
initSW().then(() => checkUpdate(false));
