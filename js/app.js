// App shell: state, storage, routing, input hub (MIDI / screen / QWERTY), training flow.
import * as E from './engine/index.js';
import { createMidi } from './midi.js';
import { buildKeyboard, attachPointers, rangeForWidth, QWERTY } from './keyboard.js';
import * as V from './views.js';
import * as SV from './songview.js';
import { SHCHEDRYK } from './songs/shchedryk.js';

const $ = (id) => document.getElementById(id);
const appEl = $('app');

/* ---------- storage ---------- */
const SKEY = 'piano.settings';
const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* private mode or full: keep running */ } };
const DEFAULTS = { theme: 'graphite', autoNext: true, round: 20, window: 250, blackNames: 'both', lastKind: 'note', notes: { keys: 'White', octave: 'Any', span: 'wide' }, intervals: { max: 7, dir: 'Up' }, chords: { major: true, minor: true }, midiIn: null, midiOut: null, song: { hands: 'R', hide: false, metro: false, rhythm: true, tempo: {}, solid: 3 } };
const mergeDeep = (a, b) => { const o = { ...a }; for (const k in b) o[k] = a[k] && typeof a[k] === 'object' && b[k] && typeof b[k] === 'object' ? mergeDeep(a[k], b[k]) : b[k]; return o; };
const cfg = mergeDeep(DEFAULTS, read(SKEY, {}));
let data = E.emptyData();
try { data = E.loadData(localStorage); } catch (_) { /* storage blocked: run without saving */ }
const saveCfg = () => write(SKEY, cfg);
if (cfg.song.hints !== undefined) { cfg.song.hide = cfg.song.hints === 2; delete cfg.song.hints; } // 0.2.0 had a 3-step hint setting
/* songs: built-in + imported (own key), practice progress (own key) */
const LIB_KEY = 'piano.songs.lib';
SHCHEDRYK.builtin = true;
let lib = read(LIB_KEY, []).filter((x) => E.validSong(x));
let prog = E.emptyProgress();
try { prog = E.loadProgress(localStorage); } catch (_) { /* storage blocked */ }
const allSongs = () => [SHCHEDRYK, ...lib];
const saveProg = () => { if (!E.saveProgress(localStorage, prog)) toast('Storage is full: progress was not saved'); };
const th = () => ({ solidStreak: cfg.song.solid });
const saveData = () => { try { if (E.saveData(localStorage, data) === false) toast('Storage is full: progress was not saved'); } catch (_) { /* ignore */ } };
const setPath = (o, path, v) => { const p = path.split('.'); const last = p.pop(); p.forEach((k) => (o = o[k])); o[last] = v; };
const getPath = (o, path) => path.split('.').reduce((a, k) => a[k], o);

/* ---------- state ---------- */
const S = { screen: '', midi: null, round: null, ptab: 'notes', sheet: null, mergeInfo: '', undo: null, log: [], newVersion: false };
const held = new Map(); // midi -> { t, vel } for every key currently down (piano, screen, QWERTY)
const t0 = performance.now();
let kb = null, kbInput = null, toastTm = 0;

document.documentElement.dataset.pal = cfg.theme;

/* ---------- MIDI ---------- */
const midi = createMidi({
  onNote: (n) => note(n.midi, n.on, 'midi', n.vel, n.t),
  onLog: (text) => { addLog(text); if (S.screen === 'play') paintPlay(); },
  onChange: (m) => {
    S.midi = m;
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

/* ---------- input hub ---------- */
function note(m, on, src = 'screen', vel = 64, t = performance.now()) {
  if (on) {
    if (held.has(m)) return;
    held.set(m, { t, vel });
    addLog(`ON   ${E.noteName(m)} ${m} v${vel}${src === 'midi' ? '' : ' (' + src + ')'}`, t);
  } else {
    const h = held.get(m);
    if (!h) return;
    held.delete(m);
    addLog(`OFF  ${E.noteName(m)} ${m} held ${Math.round(t - h.t)} ms`, t);
  }
  if (S.screen === 'train') trainKey(m, on, t, vel);
  else if (S.screen === 'play') paintPlay();
  else if (S.screen === 'song') songKey(m, on, t, vel);
}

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
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseVirtual(); });

/* ---------- audio (Listen) ---------- */
let actx = null;
function tones(midis) {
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
  home: () => V.vHome(S, data, cfg),
  connect: () => V.vConnect(S),
  train: () => V.vTrain(S, cfg),
  summary: () => V.vSummary(S, cfg),
  practice: () => V.vPractice(S, cfg),
  play: () => V.vPlay(S),
  progress: () => V.vProgress(S, data, cfg),
  settings: () => V.vSettings(S, cfg),
  songs: () => SV.vSongs(S, allSongs(), prog, th()),
  song: () => SV.vSong(S, cfg, V.chip(S.midi)),
};
const banner = () => (S.newVersion ? '<div class="banner" style="margin-top:8px"><div class="g">New version · tap to update</div><button class="btn" data-act="reload">Update</button></div>' : '');

function unmount() {
  releaseVirtual();
  if (S.round) clearTimeout(S.round.tm);
  stopListen();
  metro(false);
  if (S.sp) clearTimeout(S.sp.tm);
  kb = null; kbInput = null;
}

function show(name) {
  if (!BODY[name]) name = 'home';
  if (name === 'song' && !S.sp) name = 'songs';
  if ((name === 'train' && (!S.round || S.round.finished)) || (name === 'summary' && !(S.round && S.round.finished))) name = 'home';
  const sc = appEl.querySelector('.scroll');
  const keep = sc && S.screen === name ? sc.scrollTop : 0;
  unmount();
  S.screen = name;
  document.title = 'Piano';
  appEl.innerHTML = V.shell(name, BODY[name](), banner());
  const sc2 = appEl.querySelector('.scroll');
  if (sc2 && keep) sc2.scrollTop = keep;
  paintSheet();
  if (name === 'song') mountSong();
  if (name === 'train') { mountKb(); if (!S.round.task) nextTask(); else { fitKb(S.round.task); paintTrain(); } }
  if (name === 'play') { mountKb(); paintPlay(); }
}
function go(name) {
  S.sheet = null;
  if (location.hash === '#/' + name) show(name); else location.hash = '#/' + name;
}
window.addEventListener('hashchange', () => show(location.hash.replace('#/', '') || 'home'));

function paintSheet() {
  $('sheet').innerHTML = S.sheet === 'songimp' && S.imp ? `<div class="sheetbg" data-act="sheet" data-v="" data-bg><div class="sheet">${SV.vImportSheet(S)}</div></div>` : V.vSheet(S, data);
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
    if (lo !== kb.lo || hi !== kb.hi) { mountKb(); if (S.screen === 'train' && S.round && S.round.task) fitKb(S.round.task); S.screen === 'train' ? paintTrain() : paintPlay(); }
  }, 150);
});

/* ---------- free play ---------- */
function paintPlay() {
  if (!kb) return;
  const o = {};
  held.forEach((_, m) => (o[m] = 'held'));
  const labels = {};
  held.forEach((_, m) => (labels[m] = E.SHARP[m % 12]));
  kb.paint(o, labels);
  const c = E.detectChord([...held.keys()]);
  $('pc').textContent = E.chordLabel(c) || '—';
  const names = [...held.keys()].sort((a, b) => a - b).map((m) => `<span class="chip">${E.noteName(m)}</span>`).join('');
  $('ph').innerHTML = names || '<span class="meta">Play any keys. Names appear here.</span>';
  $('pl').textContent = S.log.slice(0, 12).join('\n') || 'Waiting for events…';
  $('pstat').textContent = V.playStatus(S.midi);
}

/* ---------- training ---------- */
function startRound(kind) {
  let pool;
  if (kind === 'weak') pool = E.weakest(data.items, 10);
  else pool = E.poolFor(kind, cfg);
  if (!pool.length) { toast('Nothing to practice. Turn on at least one option.'); return; }
  cfg.lastKind = kind;
  saveCfg();
  S.round = { kind, pool, total: cfg.round, results: [], task: null, m: E.createMatcher({ windowMs: cfg.window }), t0: 0, hint: 0, errs: 0, wrong: [], fb: '', fbc: '', done: false, finished: false, tm: 0, avoid: null };
  go('train');
}

function nextTask() {
  const R = S.round;
  clearTimeout(R.tm);
  if (R.results.length >= R.total) return finishRound();
  const key = E.pickItem(R.pool, data.items, { avoid: R.avoid, unlock: R.kind !== 'weak', open: R.pool[0] && R.pool[0].startsWith('pitch:') ? 5 : undefined });
  R.avoid = key;
  R.task = E.makeTask(key, cfg);
  R.m.startTask(R.task, [...held.keys()]);
  R.hint = 0; R.errs = 0; R.wrong = []; R.fb = ''; R.fbc = ''; R.done = false;
  R.t0 = performance.now();
  fitKb(R.task);
  paintTrain();
}

// Exact-octave tasks: slide the on-screen keyboard by whole octaves so the target key is on it.
function fitKb(task) {
  if (!kb || S.screen !== 'train' || (kbInput && kbInput.busy())) return;
  const t = task.steps[0].exact ? Math.min(...task.steps[0].disp) : null;
  let [lo, hi] = rangeForWidth($('kbw').clientWidth || 360);
  if (t !== null) { while (t < lo && lo > 21) { lo -= 12; hi -= 12; } while (t > hi && hi < 108) { lo += 12; hi += 12; } }
  if (lo !== kb.lo || hi !== kb.hi) mountKb([lo, hi], true);
}

function trainKey(m, on, t, vel) {
  const R = S.round;
  if (!R || !R.task || R.finished) return;
  const r = on ? R.m.press(m, t, vel) : R.m.release(m, t);
  if (r.type === 'wrong') {
    R.errs++;
    if (r.id !== undefined) R.wrong.push(r.id);
    R.fb = 'That is ' + E.noteName(m) + (R.errs >= 3 ? '' : '. Try again');
    R.fbc = 'bad';
    if (R.errs === 3 && R.hint < 1) R.hint = 1;
  } else if (r.type === 'release' && R.fbc === 'bad' && !Object.values(R.m.view()).includes('bad')) {
    R.fb = ''; R.fbc = '';
  } else if (r.type === 'step') {
    R.fb = ''; R.fbc = '';
  } else if (r.type === 'done') {
    stepDone(t);
  }
  paintTrain();
}

// One place that stores an answered or skipped task: item stats plus the raw attempt log.
function record(res) {
  const R = S.round;
  E.recordAnswer(data.items, R.task.key, res);
  E.logAttempt(data, E.attemptEntry({ task: R.task, res, trace: R.m.trace, shownAt: R.t0, now: Date.now(), mode: R.kind === 'weak' ? 'weak' : 'practice' }));
  saveData();
}

function stepDone(t) {
  const R = S.round;
  const ms = Math.max(0, t - R.t0);
  const first = !R.errs && !R.hint;
  record({ ms, errs: R.errs, hints: R.hint, skipped: false, wrong: R.wrong });
  R.results.push({ key: R.task.key, title: R.task.title, ms, errs: R.errs, hints: R.hint, first, skipped: false });
  R.done = true;
  R.fb = 'Correct · ' + V.fmt(ms) + (first ? ' · first try' : '');
  R.fbc = 'ok';
  if (cfg.autoNext) {
    const mine = R;
    R.tm = setTimeout(() => { if (S.round === mine && S.screen === 'train') nextTask(); }, 1000);
  }
}

function skip() {
  const R = S.round;
  if (!R.done) {
    record({ ms: 0, errs: R.errs, hints: R.hint, skipped: true, wrong: R.wrong });
    R.results.push({ key: R.task.key, title: R.task.title, ms: 0, errs: Math.max(1, R.errs), hints: R.hint, first: false, skipped: true });
  }
  nextTask();
}

function finishRound() {
  const R = S.round;
  R.finished = true;
  data.rounds.push({ t: Date.now(), kind: R.kind, n: R.results.length, ok: R.results.filter((r) => r.first).length, med: E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms)) });
  data.rounds = data.rounds.slice(-300);
  saveData();
  go('summary');
}

function trainView() {
  const R = S.round, st = R.m.step, o = {}, labels = {};
  if (st.root !== undefined) { o[st.root] = 'root'; labels[st.root] = (st.hintLab || {})[st.root]; }
  if (R.hint >= 1) for (let m = kb.lo; m <= kb.hi; m++) if (![0, 2, 4, 5, 7, 9, 11].includes(m % 12)) o[m] = 'grp';
  if (R.hint >= 2) st.disp.forEach((m) => [m - 1, m, m + 1].forEach((x) => { if (!o[x] || o[x] === 'grp') o[x] = 'need'; }));
  if (R.hint >= 3) { st.disp.forEach((m) => (o[m] = 'tgt')); Object.assign(labels, st.hintLab); }
  const v = R.m.view();
  for (const m in v) { o[m] = v[m]; labels[m] = E.SHARP[m % 12]; }
  return [o, labels];
}

function paintTrain() {
  const R = S.round;
  if (S.screen !== 'train' || !R || !R.task || !kb) return;
  const T = R.task;
  $('tk').textContent = T.k;
  $('tt').textContent = T.title;
  $('ts').textContent = T.sub;
  const f = $('tf');
  f.className = 'fb ' + R.fbc;
  f.textContent = R.fb || '\u00a0';
  const n = R.results.length;
  $('pbar').style.width = (n / R.total) * 100 + '%';
  $('pcount').textContent = Math.min(n + 1, R.total) + ' / ' + R.total;
  $('hintBtn').textContent = 'Hint' + (R.hint ? ' · ' + R.hint + '/3' : '');
  $('nextBtn').hidden = !(R.done && !cfg.autoNext);
  const firsts = R.results.filter((r) => r.first).length;
  const acc = n ? Math.round((firsts / n) * 100) + '%' : '—';
  const med = E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms));
  $('sAcc').textContent = 'Accuracy ' + acc;
  $('sMed').textContent = 'Median ' + (med ? V.fmt(med) : '—');
  $('sAcc2').textContent = acc;
  $('alog').innerHTML = V.answersLog(R.results);
  const [o, labels] = trainView();
  kb.paint(o, labels);
}


/* ---------- songs ---------- */
const tempoPct = (s) => cfg.song.tempo[s.id] || 60;
const beatMsOf = (s) => 60000 / ((s.bpm * tempoPct(s)) / 100); // ms per beat at the chosen tempo
const sbars = () => E.bars(S.sp.song);

function openSong(id, ph, hands) {
  const song = allSongs().find((x) => x.id === id);
  if (!song) return;
  const p = song.phrases[ph || 0] || { from: 0, to: E.bars(song).length };
  if (hands) { cfg.song.hands = hands; saveCfg(); }
  S.sp = { song, from: p.from, to: p.to, hands: cfg.song.hands, steps: [], m: E.createMatcher({ windowMs: cfg.window }), idx: 0, errs: 0, missed: [], t0: 0, runs: 0, fb: '', fbc: '', wrongT: null, tm: 0, next: null, playT: null };
  go('song');
}

function setRange(from, to) {
  const n = sbars().length;
  from = Math.max(0, Math.min(n - 1, from));
  to = Math.max(from + 1, Math.min(n, to));
  Object.assign(S.sp, { from, to, runs: 0, next: null });
  show('song');
}

function mountSong(resizeOnly) {
  const P = S.sp;
  stopListen();
  mountKb(E.keyRange(E.sliceNotes(P.song, P.from, P.to, 'B')));
  if (!resizeOnly) startRun();
  if (cfg.song.metro && !metroTm) metro(true);
  paintSong();
}

function startRun() {
  const P = S.sp;
  clearTimeout(P.tm);
  P.steps = E.steps(E.sliceNotes(P.song, P.from, P.to, P.hands));
  P.m.startTask({ steps: P.steps.length ? P.steps.map((x) => ({ ids: x.ids, exact: true })) : [{ ids: [], exact: true }] }, [...held.keys()]);
  stopHoldCue();
  clearTimeout(P.rhT);
  Object.assign(P, { rh: cfg.song.rhythm === false ? null : E.createRhythm({ beatMs: beatMsOf(P.song) }), on: new Map(), off: new Map(), finishing: false, rerrs: 0, rtxt: [], idx: 0, errs: 0, missed: [], t0: 0, keys: [], down: new Map(), wrongT: null, fbc: P.fbc === 'ok' ? 'ok' : '', fb: P.steps.length ? (P.fbc === 'ok' ? P.fb : '') : 'No ' + SV.HAND_LABEL[P.hands] + ' notes in these bars' });
}

const stepNames = (st) => st.notes.map((n) => E.noteLabel(n.m, S.sp.song.flats)).join(' + ');

function songKey(m, on, t, vel = 64) {
  const P = S.sp;
  if (!P) return;
  if (P.steps.length && !P.m.done) {
    const beat = P.steps[P.idx] ? P.steps[P.idx].t : null;
    const r = on ? P.m.press(m, t, vel) : P.m.release(m, t);
    if (on && !P.t0 && r.type !== 'ghost') P.t0 = t;
    if (on && (r.type === 'ok' || r.type === 'step' || r.type === 'done')) P.on.set(m, t);
    // raw key log with velocity, for dynamics and timing analysis later
    if (on && P.t0) {
      P.down.set(m, P.keys.length);
      P.keys.push([Math.round(t - P.t0), m, vel, null, beat, r.type === 'wrong' ? 0 : r.type === 'ghost' ? 2 : 1]);
    }
    if (r.type === 'wrong') {
      const st = P.steps[P.idx];
      P.errs++;
      P.missed.push(...st.ids);
      P.wrongT = st.t;
      P.fb = 'That is ' + E.noteLabel(m, P.song.flats) + (cfg.song.hide ? '' : '. Next: ' + stepNames(st));
      P.fbc = 'bad';
    } else if (r.type === 'step') {
      P.idx = r.index + 1;
      P.wrongT = null;
      if (P.fbc) { P.fb = ''; P.fbc = ''; }
    }
    if (r.type === 'step' || r.type === 'done') {
      const st = P.steps[r.index !== undefined ? r.index : P.steps.length - 1];
      if (P.rh) rhythmIssues(P.rh.step(st, t, P.on, new Set(held.keys()), P.off), st);
      if (r.type === 'done') { if (P.rh && P.rh.waiting()) { P.finishing = true; scheduleFinish(); } else finishRun(t); }
    }
  }
  if (!on && P.off) P.off.set(m, t);
  if (!on && P.rh) {
    const is = P.rh.release(m, t);
    if (is) rhythmIssues([is]);
    if (P.finishing && !P.rh.waiting()) finishRun(t);
  }
  if (P.rh && P.rh.pending().length) startHoldCue();
  // hold time of a logged key; keys released after the run ended update the stored run
  if (!on && P.down && P.down.has(m)) {
    const row = P.keys[P.down.get(m)];
    row[3] = Math.round(t - P.t0 - row[0]);
    P.down.delete(m);
    if (P.m.done) saveProg();
  }
  paintSong();
}

const nm = (m) => E.noteLabel(m, S.sp.song.flats);
const sec = (ms) => (ms < 10000 ? (Math.round(ms / 100) / 10).toFixed(1) : Math.round(ms / 1000)) + ' s';
// rhythm mistakes: they make the run not clean, never block the next step
function rhythmIssues(list, st) {
  const P = S.sp;
  for (const is of list) {
    P.rerrs++;
    if (is.type === 'hold') { P.missed.push(is.m); P.fb = `${nm(is.m)} let go too early: held ${sec(is.ms)}, keep it down ${sec(is.need)}`; }
    else { if (st) P.missed.push(...st.ids); P.fb = `Too early: there is a rest before this note. Wait ${sec(is.need)} after the last one`; }
    P.fbc = 'bad';
    P.rtxt.push(is);
  }
}
function scheduleFinish() {
  const P = S.sp;
  clearTimeout(P.rhT);
  const at = P.rh.readyAt();
  if (at == null) return;
  P.rhT = setTimeout(() => {
    if (S.sp !== P || !P.finishing) return;
    P.rh.tick(performance.now());
    if (!P.rh.waiting()) finishRun(performance.now());
  }, Math.max(0, at - performance.now()) + 30);
}
/* "keep holding" cue: a bar fills while a long note must stay down */
let holdTm = 0;
function startHoldCue() { if (!holdTm) holdTm = setInterval(paintHold, 70); paintHold(); }
function stopHoldCue() { clearInterval(holdTm); holdTm = 0; const b = $('hb'); if (b) { b.hidden = true; b.innerHTML = ''; } }
function paintHold() {
  const P = S.sp, b = $('hb');
  if (!P || !P.rh || S.screen !== 'song' || !b) { stopHoldCue(); return; }
  const pend = P.rh.tick(performance.now());
  if (!pend.length) { stopHoldCue(); return; }
  b.hidden = false;
  // one bar per note that is down: it fills over that note's own hold time (length x tempo)
  b.innerHTML = pend.map((x) => `<span class="holdbar ${x.h === 'L' ? 'lh' : 'rh'}${x.ok ? ' ok' : ''}" data-m="${x.m}" data-need="${x.need}"><i style="width:${Math.round(Math.min(1, x.frac) * 100)}%"></i><b>${x.ok ? nm(x.m) + ' · Long enough' : 'Hold ' + nm(x.m) + ' · ' + sec(x.ms) + ' / ' + sec(x.need)}</b></span>`).join('');
}

function finishRun(t) {
  const P = S.sp;
  stopHoldCue();
  clearTimeout(P.rhT);
  P.finishing = false;
  P.idx = P.steps.length;
  const key = E.rangeKey(P.from, P.to);
  const before = E.level(E.modeStat(prog, P.song.id, key, P.hands), th());
  const st = E.recordRun(prog, P.song.id, key, { hands: P.hands, errs: P.errs + P.rerrs, rhythm: P.rtxt, ms: Math.round(t - (P.t0 || t)), tempo: tempoPct(P.song), bpm: Math.round((P.song.bpm * tempoPct(P.song)) / 10) / 10, missed: [...new Set(P.missed)], keys: P.keys });
  saveProg();
  P.runs++;
  const solidNow = E.level(st, th()) === 2 && before < 2;
  P.fb = P.errs + P.rerrs ? [P.errs ? `${P.errs} wrong ${P.errs === 1 ? 'key' : 'keys'}` : '', P.rerrs ? `${P.rerrs} rhythm ${P.rerrs === 1 ? 'mistake' : 'mistakes'} (${P.rtxt.map((x) => (x.type === 'hold' ? 'held ' + nm(x.m) + ' too short' : 'rushed a rest')).join(', ')})` : ''].filter(Boolean).join(', ') + '. Again' : solidNow ? `Solid: ${st.streak} clean runs in a row` : `Clean · ${st.streak} in a row`;
  P.fbc = P.errs + P.rerrs ? 'bad' : 'ok';
  if (solidNow) P.next = E.suggestNext(P.song, prog, th());
  const mine = P;
  P.tm = setTimeout(() => { if (S.sp === mine && S.screen === 'song') { startRun(); paintSong(); } }, 1300);
}

function paintSong() {
  const P = S.sp;
  if (S.screen !== 'song' || !P || !kb) return;
  const s = P.song, c = cfg.song;
  const cur = P.idx < P.steps.length ? P.steps[P.idx] : null;
  const box = $('tl');
  const end = P.to >= sbars().length ? Infinity : sbars()[P.to].t;
  box.innerHTML = SV.timeline(s, { from: P.from, to: P.to, hands: P.hands, curT: P.playT == null && cur ? cur.t : null, doneT: P.playT != null ? null : cur ? cur.t : end, names: true, fingers: true, playT: P.playT, wrongT: P.wrongT, width: box.clientWidth });
  // when the range is wider than the screen, keep the current step (or playback) in view
  if (box.scrollWidth > box.clientWidth + 2) {
    const mark = box.querySelector(P.playT != null ? '.nb.play rect' : '.col');
    if (mark) {
      const x = +mark.getAttribute('x');
      if (x < box.scrollLeft + 40 || x > box.scrollLeft + box.clientWidth - 120) box.scrollLeft = Math.max(0, x - 60);
    }
  }
  const ph = s.phrases.findIndex((p) => p.from === P.from && p.to === P.to);
  $('phName').textContent = ph >= 0 ? 'Phrase ' + (ph + 1) + ' · ' + s.phrases[ph].name : 'Bars ' + (P.from + 1) + '–' + P.to;
  $('phMeta').textContent = 'bars ' + (P.from + 1) + '–' + P.to + ' · ' + SV.HAND_LABEL[P.hands] + ' · ' + Math.round((s.bpm * tempoPct(s)) / 100) + ' bpm';
  const m = E.modeStat(prog, s.id, E.rangeKey(P.from, P.to), P.hands);
  const lv = E.level(m, th());
  const lvEl = $('phLv');
  lvEl.className = 'lvchip lv' + lv;
  lvEl.textContent = ['New', 'Learning', 'Solid'][lv] + (m ? ' · ' + m.clean + '/' + m.runs + ' clean' : '');
  const f = $('sfb');
  f.className = 'fb ' + P.fbc;
  f.textContent = P.fb || (cur && P.idx === 0 && !P.runs ? (cfg.song.hide ? 'Hints are hidden. Play from memory; the timeline is still there.' : 'Play ' + stepNames(cur) + ' to start. No rush: the next note waits for you.') : ' ');
  $('sst').textContent = P.runs ? 'Runs ' + P.runs : '';
  const nx = $('nxBtn');
  nx.hidden = !P.next;
  if (P.next) nx.textContent = 'Next: phrase ' + (P.next.phrase + 1) + ', ' + SV.HAND_LABEL[P.next.hands];
  // keyboard: next keys in hand colours with finger numbers, keys you hold, right and wrong presses
  const o = {}, labels = {};
  const tgt = P.playT != null ? E.sliceNotes(s, P.from, P.to, P.hands).filter((n) => n.t <= P.playT && P.playT < n.t + n.d) : !c.hide && cur ? cur.notes : [];
  for (const n of tgt) { o[n.m] = n.h === 'R' ? 'rh' : 'lh'; if (n.f) labels[n.m] = String(n.f); }
  held.forEach((_, k) => { if (!o[k]) o[k] = 'held'; });
  const v = P.m.view();
  for (const k in v) {
    const n = cur && cur.notes.find((x) => x.m === +k);
    o[k] = v[k] === 'bad' ? 'bad' : n ? (n.h === 'R' ? 'rh2' : 'lh2') : 'ok';
  }
  kb.paint(o, labels);
}

/* playback of the selected bars and hands, at the chosen tempo: on the piano (MIDI out) or in the browser */
let listen = null;
function audio() {
  actx = actx || new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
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
function startListen() {
  stopListen();
  const P = S.sp, s = P.song;
  const notes = E.sliceNotes(s, P.from, P.to, P.hands);
  if (!notes.length) return;
  const spb = 60 / ((s.bpm * tempoPct(s)) / 100); // seconds per beat
  const t0 = sbars()[P.from].t;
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
    if (b >= end) { stopListen(); paintSong(); return; }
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
  listen.tms.forEach(clearTimeout);
  cancelAnimationFrame(listen.raf);
  listen = null;
  if (actx && actx.state === 'running') { actx.close(); actx = null; } // cuts notes still scheduled
  if (S.sp) S.sp.playT = null;
  const btn = $('lsBtn');
  if (btn) btn.textContent = 'Listen';
}

/* metronome: Web Audio clicks scheduled ahead, accent on the first beat of a bar */
let metroTm = 0;
function metro(on) {
  clearInterval(metroTm);
  metroTm = 0;
  if (!on || !S.sp) return;
  let a;
  try { a = audio(); } catch (_) { toast('No sound output available'); return; }
  const s = S.sp.song;
  const perBar = Math.round(sbars()[S.sp.from].len);
  let beat = 0, next = a.currentTime + 0.1;
  metroTm = setInterval(() => {
    if (!actx) { metroTm && metro(true); return; }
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
  if (path === 'theme') document.documentElement.dataset.pal = cfg.theme;
  show(S.screen);
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-act],[data-go]');
  if (!t) return;
  if (t.dataset.bg !== undefined && e.target !== t) return; // clicks inside the sheet do not close it
  if (t.dataset.go) { go(t.dataset.go); return; }
  const a = t.dataset.act, v = t.dataset.v;
  switch (a) {
    case 'cfg': setCfg(t.dataset.p, v); break;
    case 'tog': {
      setPath(cfg, t.dataset.p, !getPath(cfg, t.dataset.p));
      saveCfg();
      if (S.screen === 'train') { document.querySelectorAll('[data-p="autoNext"]').forEach((s) => s.setAttribute('aria-checked', cfg.autoNext)); paintTrain(); }
      else show(S.screen);
      break;
    }
    case 'ptab': S.ptab = v; show('practice'); break;
    case 'start': startRound(t.dataset.kind); break;
    case 'hint': if (S.round.hint < 3) { S.round.hint++; paintTrain(); } break;
    case 'listen': tones(S.round.m.step.disp); break;
    case 'skip': skip(); break;
    case 'next': nextTask(); break;
    case 'midi-connect': midi.connect(); break;
    case 'midi-scan': midi.refresh(); toast('Scanned'); break;
    case 'midi-test': if (!midi.sendNote(60)) toast('No MIDI output selected'); break;
    case 'clear': held.clear(); qDown.clear(); addLog('Cleared held notes'); paintPlay(); break;
    case 'copylog': toast((await copyText(S.log.slice().reverse().join('\n'))) ? 'Log copied' : 'Copy failed'); break;
    case 'sheet': S.sheet = v || null; paintSheet(); break;
    case 'song-open': openSong(t.dataset.id, +t.dataset.ph || 0, t.dataset.hands); break;
    case 'song-ph': { const p = S.sp.song.phrases[+v]; setRange(p.from, p.to); break; }
    case 'song-all': setRange(0, sbars().length); break;
    case 'song-hands': cfg.song.hands = S.sp.hands = v; saveCfg(); setRange(S.sp.from, S.sp.to); break;
    case 'song-listen': if (listen) stopListen(); else startListen(); paintSong(); break;
    case 'song-restart': S.sp.fb = ''; S.sp.fbc = ''; startRun(); paintSong(); break;
    case 'song-rhythm': cfg.song.rhythm = cfg.song.rhythm === false; saveCfg(); t.setAttribute('aria-pressed', cfg.song.rhythm !== false); t.classList.toggle('pri', cfg.song.rhythm !== false); t.textContent = cfg.song.rhythm !== false ? 'Rhythm: on' : 'Rhythm: off'; startRun(); paintSong(); break;
    case 'song-metro': cfg.song.metro = !cfg.song.metro; saveCfg(); t.setAttribute('aria-checked', cfg.song.metro); metro(cfg.song.metro); break;
    case 'song-hide': cfg.song.hide = !cfg.song.hide; saveCfg(); t.setAttribute('aria-pressed', cfg.song.hide); t.classList.toggle('pri', cfg.song.hide); t.textContent = cfg.song.hide ? 'Show hints' : 'Hide hints'; paintSong(); break;
    case 'song-next': { const n = S.sp.next, p = S.sp.song.phrases[n.phrase]; cfg.song.hands = S.sp.hands = n.hands; saveCfg(); setRange(p.from, p.to); break; }
    case 'song-import': pickMidiFile(); break;
    case 'imp-hand': S.imp.title = $('impTitle').value; S.imp.assign[t.dataset.t] = v; paintSheet(); break;
    case 'imp-max': S.imp.title = $('impTitle').value; S.imp.max = +v; paintSheet(); break;
    case 'imp-go': importSong(); break;
    case 'export-stats': exportStats(); break;
    case 'copyjson': toast((await copyText(E.toBackup(data))) ? 'Copied ' + Object.keys(data.items).length + ' items' : 'Copy failed'); break;
    case 'merge': merge(); break;
    case 'undo-merge': if (S.undo) { data = S.undo; S.undo = null; saveData(); S.sheet = null; toast('Undone: merge'); show(S.screen); } break;
    case 'reload': applyUpdate(); break;
    case 'check-update': checkUpdate(true); break;
    case 'install': installApp(); break;
  }
});
document.addEventListener('change', (e) => {
  const a = e.target.dataset && e.target.dataset.act;
  if (a === 'midi-in') midi.selectInput(e.target.value);
  if (a === 'midi-out') midi.selectOutput(e.target.value || null);
  if (a === 'song-from') setRange(+e.target.value, Math.max(S.sp.to, +e.target.value + 1));
  if (a === 'song-to') setRange(S.sp.from, +e.target.value);
});
document.addEventListener('input', (e) => {
  if (e.target.dataset.act !== 'song-tempo' || !S.sp) return;
  cfg.song.tempo[S.sp.song.id] = +e.target.value;
  saveCfg();
  $('tpv').textContent = e.target.value + '%';
  // the hold and rest check follow the slider at once, also for notes that are down now
  if (S.sp.rh) { S.sp.rh.setBeatMs(beatMsOf(S.sp.song)); if (S.sp.finishing) scheduleFinish(); paintHold(); }
  if (metroTm) metro(true);
  paintSong();
});

function exportStats() {
  const o = E.fullStats(data, { settings: cfg, version: V.APP_VERSION, chordWindowMs: cfg.window });
  o.songs = {
    about: 'Song practice. progress.songs[songId].ranges["from-to"] (0-based bars, to exclusive).modes[R|L|B] = runs, clean (no wrong key), streak, best streak, errs, avgMs per run, bestTempo (% of original of a clean run), missed (expected midi -> count at steps where a wrong key was played). Rhythm (settings.song.rhythm, default on): a note of 1 beat or longer must be held 70 % of its length at the chosen tempo (need = 0.7 x beats x ms per beat, follows the tempo slider; playing on into the next notes does not shorten it), and a gap of 1 beat or more before a step must not be rushed below 60 %; mistakes count as errs and are listed in progress.log[].rhythm. A mode is solid at best >= settings.song.solid. progress.log = newest 500 finished runs with every key: [ms from first key, midi, velocity 1-127, hold ms (null = held past the end), beat of the expected step, result 1 right / 0 wrong / 2 held over]. MIDI shows notes, timing and velocity only, not hand position or technique.',
    library: allSongs().map((x) => ({ id: x.id, title: x.title, composer: x.composer, bpm: x.bpm, bars: E.bars(x).length, phrases: x.phrases, builtin: !!x.builtin })),
    progress: prog,
    next: Object.fromEntries(allSongs().map((x) => [x.id, E.suggestNext(x, prog, th())])),
  };
  const text = JSON.stringify(o, null, 1);
  const name = 'piano-stats-' + new Date().toISOString().slice(0, 10) + '.json';
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('Saved ' + name);
  } catch (_) { copyText(text).then((ok) => toast(ok ? 'Full stats copied' : 'Export failed')); }
}

function merge() {
  const inc = E.parseBackup($('sheetText').value);
  if (!inc) { toast('That is not a Piano backup'); return; }
  const r = E.mergeData(data, inc);
  S.undo = data;
  data = r.data;
  saveData();
  S.mergeInfo = r.added + r.updated + ' items added or updated, ' + r.kept + ' kept as newer on this device.';
  S.sheet = 'done';
  show(S.screen);
}

/* ---------- boot ---------- */
let swReg = null;
let installEv = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installInfo = () => ({ standalone: standalone(), ios: isIOS(), canInstall: !!installEv, checking: S.checking });
S.install = installInfo;

function watchWaiting(reg) {
  const flag = () => { if (reg.waiting && navigator.serviceWorker.controller) { S.newVersion = true; show(S.screen); } };
  flag();
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') flag(); });
  });
}
async function initSW() {
  if (!('serviceWorker' in navigator)) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading) { reloading = true; location.reload(); } });
  try { swReg = await navigator.serviceWorker.register('sw.js'); watchWaiting(swReg); } catch (_) { /* http or blocked */ }
}
async function remoteVersion() {
  try {
    const r = await fetch('VERSION', { cache: 'no-store' });
    const v = (await r.text()).trim();
    return r.ok && /^\d+\.\d+\.\d+$/.test(v) ? v : null;
  } catch (_) { return null; }
}
async function applyUpdate() {
  if (swReg && swReg.waiting) { swReg.waiting.postMessage('SKIP_WAITING'); setTimeout(() => location.reload(), 3000); return; }
  if (swReg) { try { await swReg.update(); } catch (_) { /* offline */ } if (swReg.waiting) return applyUpdate(); }
  location.reload();
}
async function checkUpdate(manual) {
  if (manual) { S.checking = true; show(S.screen); }
  let v = null;
  try { if (swReg) await swReg.update(); } catch (_) { /* offline */ }
  v = await remoteVersion();
  S.checking = false;
  const waiting = !!(swReg && (swReg.waiting || swReg.installing));
  if ((v && v !== V.APP_VERSION) || waiting) { S.newVersion = true; if (manual) toast(waiting && swReg.waiting ? 'New version ready' : 'New version found, downloading'); }
  else if (manual) toast(v ? 'Up to date · ' + V.APP_VERSION : 'Could not check, offline?');
  show(S.screen);
}
async function installApp() {
  if (!installEv) return;
  installEv.prompt();
  await installEv.userChoice.catch(() => {});
  installEv = null;
  show(S.screen);
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; if (S.screen === 'settings') show('settings'); });
window.addEventListener('appinstalled', () => { installEv = null; toast('Installed'); if (S.screen === 'settings') show('settings'); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && swReg) swReg.update().catch(() => {}); });

window.__piano = { state: () => S, note, held, prog: () => prog };
show(location.hash.replace('#/', '') || 'home');
midi.autoConnect();
initSW().then(() => checkUpdate(false));
