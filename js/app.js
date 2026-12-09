// App shell: state, storage, routing, input hub (MIDI / screen / QWERTY), training flow.
import * as E from './engine/index.js';
import { createMidi } from './midi.js';
import { buildKeyboard, attachPointers, rangeForWidth, QWERTY } from './keyboard.js';
import * as V from './views.js';
import * as SV from './songview.js';
import { SHCHEDRYK } from './songs/shchedryk.js';
import { LESSON_SONGS, WARMUPS, DRILLS, CIRCLE } from './songs/lessonsongs.js';

const $ = (id) => document.getElementById(id);
const appEl = $('app');

/* ---------- storage ---------- */
const SKEY = 'piano.settings';
const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* private mode or full: keep running */ } };
const DEFAULTS = { theme: 'graphite', lesLen: 20, autoNext: true, round: 20, window: 250, blackNames: 'both', lastKind: 'note', notes: { keys: 'White', octave: 'Any', span: 'wide', prompt: 'Letter' }, intervals: { max: 7, dir: 'Up', prompt: 'Name' }, chords: { major: true, minor: true, dom7: true, mode: 'Single' }, sesDone: 0, midiIn: null, midiOut: null, song: { hands: 'R', hide: false, metro: false, mode: 'notes', tempo: {}, solid: 3 } };
const mergeDeep = (a, b) => { const o = { ...a }; for (const k in b) o[k] = a[k] && typeof a[k] === 'object' && b[k] && typeof b[k] === 'object' ? mergeDeep(a[k], b[k]) : b[k]; return o; };
const cfg = mergeDeep(DEFAULTS, read(SKEY, {}));
let data = E.emptyData();
try { data = E.loadData(localStorage); } catch (_) { /* storage blocked: run without saving */ }
const saveCfg = () => write(SKEY, cfg);
if (cfg.song.hints !== undefined) { cfg.song.hide = cfg.song.hints === 2; delete cfg.song.hints; } // 0.2.0 had a 3-step hint setting
delete cfg.song.rhythm; // 0.2.x toggle of the hold check in wait mode; 0.5.0 has the modes Notes and Rhythm instead
if (cfg.intervals.max === 3) cfg.intervals.max = 4; else if (cfg.intervals.max === 5) cfg.intervals.max = 7; // the choice is by interval name now
/* songs: built-in + imported (own key), practice progress (own key) */
const LIB_KEY = 'piano.songs.lib';
[SHCHEDRYK, ...LESSON_SONGS, ...WARMUPS, ...DRILLS, ...CIRCLE].forEach((s) => { s.builtin = true; });
let lib = read(LIB_KEY, []).filter((x) => E.validSong(x));
let prog = E.emptyProgress();
try { prog = E.loadProgress(localStorage); } catch (_) { /* storage blocked */ }
const realSongs = () => [SHCHEDRYK, ...LESSON_SONGS, ...lib]; // what the Songs screen lists
const allSongs = () => [...realSongs(), ...WARMUPS, ...CIRCLE, ...DRILLS]; // plus warm-ups and lesson drills, which open in the same player
const saveProg = () => { if (!E.saveProgress(localStorage, prog)) toast('Storage is full: progress was not saved'); };
const th = () => ({ solidStreak: cfg.song.solid });
let sessDirty = false; // keys were played since data was last saved
const saveData = () => { sessDirty = false; try { if (E.saveData(localStorage, data) === false) toast('Storage is full: progress was not saved'); } catch (_) { /* ignore */ } };
const setPath = (o, path, v) => { const p = path.split('.'); const last = p.pop(); p.forEach((k) => (o = o[k])); o[last] = v; };
const getPath = (o, path) => path.split('.').reduce((a, k) => a[k], o);

/* ---------- state ---------- */
const S = { screen: '', midi: null, round: null, ptab: 'notes', sheet: null, mergeInfo: '', undo: null, log: [], newVersion: false, lesDone: null, pv: null, ses: { on: false, block: 0, blocks: [], res: [], bEnd: 0 } };
const held = new Map(); // midi -> { t, vel } for every key currently down (piano, screen, QWERTY)
const t0 = performance.now();
let kb = null, kbInput = null, toastTm = 0;

cfg.theme = 'graphite'; // dark only (Viktor, 2026-12-09)
document.documentElement.dataset.pal = cfg.theme;

/* ---------- MIDI ---------- */
const midi = createMidi({
  onNote: (n) => { note(n.midi, n.on, 'midi', n.vel, n.t); if (n.on) E.sessionLag(data.sessions[data.sessions.length - 1], n.lag); },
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

/* ---------- practice sessions (active time, device, MIDI delay) ---------- */
let sessTm = 0;
const osName = () => { const u = navigator.userAgent; return /Android/.test(u) ? 'android' : /iPad|iPhone|iPod/.test(u) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : /Windows/.test(u) ? 'windows' : /Mac/.test(u) ? 'mac' : 'other'; };
function touch(kind) {
  E.touchSession(data, Date.now(), kind, { dev: { w: window.innerWidth, h: window.innerHeight, land: window.innerWidth > window.innerHeight, os: osName(), app: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true }, in: S.midi && V.midiOk(S.midi) ? V.midiName(S.midi) : '' });
  if (kind !== 'key') return;
  sessDirty = true;
  clearTimeout(sessTm);
  sessTm = setTimeout(saveData, 20000); // free play and songs do not save data.* by themselves
}

/* ---------- input hub ---------- */
function note(m, on, src = 'screen', vel = 64, t = performance.now()) {
  if (on) {
    if (held.has(m)) return;
    held.set(m, { t, vel });
    touch('key');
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
document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseVirtual(); if (S.screen === 'song' && S.sp && running(S.sp)) { startRun(); paintSong(); } flushSession(); } });
window.addEventListener('pagehide', () => { if (S.screen === 'song') abandon(); flushSession(); });
const flushSession = () => { if (sessDirty) saveData(); };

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
  path: () => V.vPath(S, E.pathState({ items: data.items, prog, songs: realSongs(), th: th() })),
  lessons: () => V.vLessons(S, todayInfo()),
  warmups: () => V.vWarmups(S, [...WARMUPS.slice(0, 4), E.circleNext(CIRCLE, prog, th()), ...WARMUPS.slice(4)], E.warmupsUpTo(E.currentLesson(data.lessons || []))),
  lesdone: () => V.vLessonDone(S, S.lesDone),
  connect: () => V.vConnect(S),
  train: () => V.vTrain(S, cfg),
  summary: () => V.vSummary(S, cfg),
  practice: () => V.vPractice(S, cfg),
  play: () => V.vPlay(S),
  progress: () => V.vProgress(S, data, cfg),
  settings: () => V.vSettings(S, cfg),
  songs: () => SV.vSongs(S, realSongs(), prog, th()),
  song: () => SV.vSong(S, cfg, V.chip(S.midi)),
};
const banner = () => (S.newVersion ? '<div class="banner" style="margin-top:8px"><div class="g">New version · tap to update</div><button class="btn" data-act="reload">Update</button></div>' : '');

function unmount() {
  releaseVirtual();
  if (S.round) clearTimeout(S.round.tm);
  if (S.screen === 'song') abandon();
  cancelAnimationFrame(songRaf);
  stopListen();
  metro(false);
  if (S.sp) clearTimeout(S.sp.tm);
  kb = null; kbInput = null;
}

function show(name) {
  if (!BODY[name]) name = 'home';
  if (name === 'song' && !S.sp) name = 'songs';
  if (name === 'lesdone' && !S.lesDone) name = 'home';
  if ((name === 'train' && (!S.round || S.round.finished)) || (name === 'summary' && !(S.round && S.round.finished))) name = 'home';
  const sc = appEl.querySelector('.scroll');
  const keep = sc && S.screen === name ? sc.scrollTop : 0;
  unmount();
  if (name !== 'warmups') stopPreview();
  S.screen = name;
  document.title = 'Piano';
  appEl.innerHTML = V.shell(name, BODY[name](), banner(), S.ses.on && ['train', 'song', 'summary'].includes(name) ? V.sesStrip(S.ses) : '');
  paintSesTime();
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
  $('sheet').innerHTML = S.sheet === 'lesnext' && S.ses.on ? `<div class="sheetbg"><div class="sheet">${V.vLesNext(S.ses)}</div></div>` : S.sheet === 'songimp' && S.imp ? `<div class="sheetbg" data-act="sheet" data-v="" data-bg><div class="sheet">${SV.vImportSheet(S)}</div></div>` : V.vSheet(S, data);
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
const TIMES = () => [...(data.sessions || []).map((s) => s.a), ...data.rounds.map((r) => r.t), ...(prog.log || []).map((r) => r.t)];
function startRound(kind, list) {
  let pools;
  if (kind === 'again') pools = [list || []];
  else if (kind === 'weak') pools = [E.weakest(data.items, 10)];
  else if (kind === 'mix') pools = E.mixPools(cfg);
  else pools = [E.poolFor(kind, cfg)];
  pools = pools.filter((p) => p.length);
  if (!pools.length) { toast('Nothing to practice. Turn on at least one option.'); return; }
  if (['note', 'interval', 'chord', 'weak'].includes(kind)) { cfg.lastKind = kind; saveCfg(); }
  // pi: which pool is next (mixed rounds take the trainers in turn); queue: missed tasks that come back two tasks later
  S.round = { kind, pools, pi: Math.floor(Math.random() * pools.length), list: kind === 'again' ? pools[0] : null, total: kind === 'again' ? pools[0].length : cfg.round, results: [], queue: [], served: 0, task: null, m: E.createMatcher({ windowMs: cfg.window }), t0: 0, hint: 0, listens: 0, errs: 0, wrong: [], fb: '', fbc: '', done: false, show: null, again: false, finished: false, tm: 0, avoid: null };
  if (S.screen === 'train') show('train'); else go('train');
}

const counted = (R) => R.results.filter((r) => !r.again).length;
function nextTask() {
  const R = S.round;
  clearTimeout(R.tm);
  const n = counted(R);
  if (S.ses.on && S.ses.over && !S.ses.wait) return sesBlockDone(); // the block's time is up: stop between two tasks
  if (n >= R.total) return finishRound();
  let key, again = false;
  const q = R.queue.findIndex((x) => x.at <= R.served);
  if (q >= 0) { key = R.queue.splice(q, 1)[0].key; again = true; }
  else if (R.list) key = R.list[n];
  else {
    const pool = R.pools[R.pi++ % R.pools.length];
    // progressions: stay in one key until it is settled (C, then G, then F), then mix
    const fresh = pool[0].startsWith('prog:') ? pool.find((k) => !(data.items[k] && data.items[k].box >= 2)) : null;
    key = fresh || E.pickItem(pool, data.items, { avoid: R.avoid, unlock: R.kind !== 'weak', open: pool[0].startsWith('pitch:') ? 5 : undefined });
  }
  R.served++;
  R.avoid = key;
  R.task = E.makeTask(key, cfg);
  R.m.startTask(R.task, [...held.keys()]);
  R.hint = 0; R.listens = 0; R.errs = 0; R.wrong = []; R.fb = ''; R.fbc = ''; R.done = false; R.show = null; R.again = again;
  R.t0 = performance.now();
  fitKb(R.task);
  paintTrain();
}

// Exact-key tasks: slide the on-screen keyboard by whole octaves so the target keys are on it.
function fitKb(task) {
  if (!kb || S.screen !== 'train' || (kbInput && kbInput.busy())) return;
  const ex = task.steps.filter((s) => s.exact).flatMap((s) => s.disp);
  let [lo, hi] = rangeForWidth($('kbw').clientWidth || 360);
  if (ex.length) { const a = Math.min(...ex), b = Math.max(...ex); while (a < lo && lo > 21) { lo -= 12; hi -= 12; } while (b > hi && hi < 108) { lo += 12; hi += 12; } }
  if (lo !== kb.lo || hi !== kb.hi) mountKb([lo, hi], true);
}

// What to say after a wrong key: which way to look (single notes) or what does not belong (chords).
function wrongText(R, st, m, r) {
  const T = R.task;
  if (r.reason === 'bass') return 'Right notes, but ' + ((st.lab || {})[st.bass] || E.SHARP[st.bass]) + ' must be the lowest';
  const name = st.exact ? E.noteName(m) : E.SHARP[m % 12];
  if (st.ids.length > 2) {
    const v = R.m.view();
    const have = new Set(Object.keys(v).filter((k) => v[k] === 'ok').map((k) => +k % 12));
    const miss = st.ids.filter((p) => !have.has(p)).map((p) => (st.lab || {})[p] || E.SHARP[p]);
    return E.SHARP[m % 12] + ' is not in ' + (st.name || T.title) + (R.errs >= 2 && miss.length ? ' · Missing: ' + miss.join(', ') : '');
  }
  // exact steps (intervals, exact-octave notes): name the key to press, with its octave
  const lab = (k) => ((st.hintLab || {})[k] || E.SHARP[k % 12]) + (Math.floor(k / 12) - 1);
  if (st.exact && st.ids.length === 2) return 'That is ' + name + '. Press ' + lab(st.ids[0]) + ' and ' + lab(st.ids[1]) + ' together (lit keys)';
  if (st.exact && st.ids.length === 1) {
    const want = st.ids[0], same = E.pcOf(m) === E.pcOf(want);
    const rel = st.root !== undefined && want !== st.root ? ' (' + Math.abs(want - st.root) + ' semitones ' + (want > st.root ? 'above ' : 'below ') + lab(st.root) + ')' : '';
    return (same ? name + ' is the right note in the wrong octave. ' : 'That is ' + name + '. ') + 'Play ' + lab(want) + rel;
  }
  if (st.ids.length === 2) return 'That is ' + name + '. Press both notes of the answer together';
  let best = st.exact ? st.ids[0] : null;
  if (best === null) for (let k = m - 6; k <= m + 6; k++) if (E.pcOf(k) === st.ids[0] && (best === null || Math.abs(k - m) < Math.abs(best - m))) best = k;
  let wk = 0;
  for (let k = Math.min(m, best) + 1; k <= Math.max(m, best); k++) if (E.isWhite(k)) wk++;
  const far = E.isWhite(m) && E.isWhite(best) && wk < 12 ? wk + (wk === 1 ? ' key ' : ' keys ') : '';
  const subj = T.kind === 'note' && T.title ? T.title.split(' / ')[0] : 'The note';
  return 'That is ' + name + '. ' + subj + ' is ' + far + (best > m ? 'higher' : 'lower');
}

function trainKey(m, on, t, vel) {
  const R = S.round;
  if (!R || !R.task || R.finished || R.show) return;
  const st = R.m.step;
  const r = on ? R.m.press(m, t, vel) : R.m.release(m, t);
  if (r.type === 'wrong') {
    R.errs++;
    if (r.id !== undefined) R.wrong.push(r.id);
    R.fb = wrongText(R, st, m, r);
    R.fbc = 'bad';
    if (R.errs === 3 && R.hint < 3) R.hint = 3; // third miss: show the key (the message above says what to play)
  } else if (r.type === 'step') { // the hint text stays after the wrong key is let go: it says where to look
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
  E.logAttempt(data, E.attemptEntry({ task: R.task, res, trace: R.m.trace, shownAt: R.t0, now: Date.now(), mode: S.ses.on ? 'session' : ['weak', 'mix', 'again'].includes(R.kind) ? R.kind : 'practice' }));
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
  R.results.push({ key, title: E.itemLabel(key, cfg.blackNames), ms, errs: R.errs, hints, first, skipped: false, again: R.again, gap });
  if (R.errs && !R.again) R.queue.push({ at: R.served + 2, key });
  R.done = true;
  R.fb = 'Correct · ' + V.fmt(ms) + (first ? ' · first try' : '') + (key.startsWith('chord:') && tm.span > E.CHORD_SPAN_MS ? ' · next time press it in one move' : '');
  R.fbc = 'ok';
  if (R.together && key.startsWith('chord:')) { // lesson drill "Chord together": say how far apart the keys were
    const ok = gap <= E.TOGETHER_MS;
    R.fb = ok ? `Together · ${gap} ms between the keys` : `Key by key · ${gap > 2000 ? V.fmt(gap) : gap + ' ms'} between the keys. Press them in one move`;
    R.fbc = ok ? 'ok' : 'warn';
  }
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
  R.results.push({ key, title: E.itemLabel(key, cfg.blackNames), ms: 0, errs: Math.max(1, R.errs), hints, first: false, skipped: true, again: R.again });
  if (!R.again) R.queue.push({ at: R.served + 2, key });
  const st = R.task.prog ? R.m.step : R.task.steps[R.task.steps.length - 1];
  R.show = st;
  tones(st.disp);
  R.fb = 'Answer: ' + st.disp.map((m) => (st.hintLab || {})[m] || E.SHARP[m % 12]).join(' – ');
  R.fbc = '';
  const mine = R;
  R.tm = setTimeout(() => { if (S.round === mine && S.screen === 'train') nextTask(); }, 2300);
  paintTrain();
}

function listenTask() {
  const R = S.round, st = R.show || R.m.step;
  if (R.task.kind === 'interval') tones(R.task.steps[2].disp, 450); else tones(st.disp);
  if (!R.done && !R.show) { R.listens++; R.fb = 'Listened · counts as a hint'; R.fbc = ''; paintTrain(); }
}

function finishRound() {
  const R = S.round;
  R.finished = true;
  const own = R.results.filter((r) => !r.again);
  data.rounds.push({ t: Date.now(), kind: R.kind, n: own.length, ok: own.filter((r) => r.first).length, med: E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms)) });
  data.rounds = data.rounds.slice(-300);
  saveData();
  if (S.ses.on) return sesBlockDone(); // in a lesson the next block follows, the lesson has its own summary
  go('summary');
}

function trainView() {
  const R = S.round, st = R.show || R.m.step, o = {}, labels = {};
  if (st.root !== undefined) { o[st.root] = 'root'; labels[st.root] = (st.hintLab || {})[st.root]; }
  // Hint 1: letters on the white keys. Hint 2: the octave group of the answer is lit. Hint 3: the answer itself.
  if (R.hint >= 1) for (let m = kb.lo; m <= kb.hi; m++) if (E.isWhite(m) && !labels[m]) labels[m] = E.SHARP[m % 12];
  if (R.hint >= 2) st.disp.forEach((t) => { const c = Math.floor(t / 12) * 12; for (let m = c; m < c + 12; m++) if (E.isWhite(m) && m >= kb.lo && m <= kb.hi && !o[m]) o[m] = 'need'; });
  if (R.hint >= 3 || R.show) { st.disp.forEach((m) => (o[m] = 'tgt')); Object.assign(labels, st.hintLab); }
  const v = R.m.view();
  for (const m in v) { o[m] = v[m]; labels[m] = E.SHARP[m % 12]; }
  return [o, labels];
}

function paintTrain() {
  const R = S.round;
  if (S.screen !== 'train' || !R || !R.task || !kb) return;
  const T = R.task, st = R.show || R.m.step, open = R.hint || R.done || R.show;
  $('tk').textContent = (R.again ? 'Again · ' : '') + T.k;
  const withStaff = T.staff && (T.kind === 'note' || cfg.intervals.prompt === 'Staff');
  const sb = $('tstaff'), sk = withStaff ? T.key + T.title : '';
  if (sb.dataset.k !== sk) { sb.dataset.k = sk; sb.innerHTML = withStaff ? V.staff(T.staff) : ''; }
  const tt = $('tt');
  tt.textContent = T.prog ? st.name : T.title || (R.done || R.show ? T.answer : '');
  tt.className = 'big' + (T.kind === 'interval' || T.prog || withStaff ? ' sm' : '');
  $('tp').innerHTML = T.prog ? T.prog.map((c, i) => `<span class="${R.done || i < R.m.stepIndex ? 'done' : i === R.m.stepIndex ? 'cur' : ''}">${c}</span>`).join('') : '';
  const tones = st.tones || T.tones;
  $('ts').textContent = T.prog ? (open ? tones + ' · ' : '') + 'chord ' + (R.m.stepIndex + 1) + ' of ' + T.prog.length + ' · ' + T.sub
    : T.kind === 'chord' ? (open ? tones + ' · ' : '') + T.sub
      : T.kind === 'interval' ? T.sub + ' · ' + (R.done ? 'done' : st.say) : T.sub;
  const f = $('tf');
  f.className = 'fb ' + R.fbc;
  f.textContent = R.fb || ' ';
  const n = counted(R);
  $('pbar').style.width = (n / R.total) * 100 + '%';
  $('pcount').textContent = Math.min(n + (R.again ? 0 : 1), R.total) + ' / ' + R.total;
  $('hintBtn').textContent = 'Hint' + (R.hint ? ' · ' + R.hint + '/3' : '');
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

/* ---------- today: the lesson, block by block ---------- */
let sesTm = 0;
const tzNow = () => new Date().getTimezoneOffset();
function lessonPlan() {
  const hist = data.lessons || [], now = Date.now();
  return E.planLesson({ n: E.currentLesson(hist), minutes: cfg.lesLen, extra: E.isExtra(hist, now, tzNow()), items: data.items, log: data.log, prog, songs: allSongs(), hist, th: th(), now, blackNames: cfg.blackNames });
}
function todayInfo() {
  const now = Date.now(), tz = tzNow(), songs = realSongs(), hist = data.lessons || [];
  return {
    plan: S.ses.on ? S.ses.plan : lessonPlan(),
    hist, cur: E.currentLesson(hist), len: cfg.lesLen,
    spots: E.weakSpots({ items: data.items, log: data.log, prog, songs, hist, now, blackNames: cfg.blackNames }).filter((x) => x.score > 0.1).slice(0, 3),
    path: E.pathState({ items: data.items, prog, songs, th: th() }),
    streak: E.dayStreak(TIMES(), now, tz),
    today: hist.filter((x) => E.dayOf(x.t, tz) === E.dayOf(now, tz)).length,
    lessonList: E.LESSONS.map((l) => ({ ...l, songTitle: (allSongs().find((x) => x.id === l.song.song) || { title: '' }).title })),
    ses: S.ses,
    weak: E.weakest(data.items, 10).length,
    songsIn: songs.filter((s) => prog.songs[s.id]).length,
  };
}
function sesStart() {
  const plan = lessonPlan();
  S.ses = { on: true, plan, n: plan.lesson.n, blocks: plan.blocks, block: 0, res: [], t0: Date.now(), bEnd: 0, over: false, wait: false };
  clearInterval(sesTm);
  let last = performance.now();
  sesTm = setInterval(() => {
    const now = performance.now(), ses = S.ses;
    if (!['train', 'song'].includes(S.screen) || ses.wait) ses.bEnd += now - last; // the block clock stops outside the exercise
    last = now;
    paintSesTime();
    if (ses.wait || now < ses.bEnd || !['train', 'song'].includes(S.screen)) return;
    ses.over = true;
    // soft end: a song run or a task that is under way may finish (up to 30 s), then the next block is offered
    const busy = S.screen === 'song' ? S.sp && S.sp.live : S.round && S.round.task && !S.round.done && !S.round.show && S.round.m.trace.length > 0;
    if (!busy || now > ses.bEnd + 30000) sesBlockDone();
  }, 500);
  sesGo(0);
}
function sesGo(i) {
  const ses = S.ses;
  S.sheet = null;
  if (i >= ses.blocks.length) { sesEnd(true); return; }
  ses.block = i; ses.over = false; ses.wait = false;
  ses.bEnd = performance.now() + ses.blocks[i].min * 60000;
  const b = ses.blocks[i], r = b.run;
  if (r.type === 'round') {
    const keys = [...r.keys];
    if (r.fill && keys.length < r.fill) { // not enough is due yet: fill up with mixed tasks, the trainers in turn
      const pools = E.mixPools(cfg);
      for (let k = 0; keys.length < r.fill && k < 60 && pools.length; k++) { const key = E.pickItem(pools[k % pools.length], data.items, { avoid: keys[keys.length - 1] }); if (key && !keys.includes(key)) keys.push(key); }
    }
    if (!keys.length) { sesGo(i + 1); return; }
    startRound('again', keys);
    S.round.together = !!r.together;
  } else {
    if (r.mode === 'notes' && !cfg.song.tempo[r.song]) cfg.song.tempo[r.song] = 60;
    openSong(r.song, null, r.hands, { from: r.from, to: r.to, mode: r.mode, hide: !!r.hide, metro: !!r.metro });
  }
  paintSesTime();
}
// What the current block produced: tasks { n, ok, rate, together } or song runs { runs, clean, rate, even, tempo }.
function blockRes() {
  const b = S.ses.blocks[S.ses.block];
  if (b.run.type === 'round') {
    const R = S.round, own = R ? R.results.filter((x) => !x.again && !x.skipped) : [];
    const ok = own.filter((x) => x.first).length;
    const res = { n: own.length, ok, rate: own.length ? ok / own.length : 0 };
    if (b.run.together) { res.together = own.filter((x) => x.gap <= E.TOGETHER_MS).length; res.rate = own.length ? res.together / own.length : 0; }
    return res;
  }
  const P = S.sp;
  return P ? { runs: P.runs, clean: P.cleans || 0, rate: P.runs ? (P.cleans || 0) / P.runs : 0, even: !!P.evens, tempo: Math.round((P.song.bpm * tempoPct(P.song)) / 100) } : null;
}
// The block is over (time is up, its tasks ran out, or Next was pressed): keep its result and offer the next block.
function sesBlockDone() {
  const ses = S.ses;
  if (!ses.on || ses.wait) return;
  ses.wait = true;
  ses.res[ses.block] = blockRes();
  if (S.round) clearTimeout(S.round.tm);
  if (S.screen === 'song') { abandon(); clearTimeout(S.sp.tm); stopListen(); metro(false); if (S.sp) { S.sp.rs = 'idle'; S.sp.T = null; } }
  if (ses.block >= ses.blocks.length - 1) { sesEnd(true); return; }
  S.sheet = 'lesnext';
  paintSheet();
}
// Store the lesson (number, blocks, results, passed or not) and show its summary.
function sesEnd(done) {
  const ses = S.ses;
  if (!ses.on) return;
  if (!done && !ses.wait && ['train', 'song'].includes(S.screen)) ses.res[ses.block] = blockRes();
  ses.on = false;
  clearInterval(sesTm);
  S.sheet = null;
  const blocks = ses.blocks.map((b, i) => ({ id: b.id, title: b.title, key: b.key || null, text: b.text, res: ses.res[i] || null }));
  if (!blocks.some((b) => b.res && (b.res.n || b.res.runs))) { go('home'); return; } // ended before anything was played
  const hist = data.lessons || (data.lessons = []);
  const rec = { t: Date.now(), n: ses.n, min: ses.plan.minutes, extra: !!ses.plan.extra, passed: E.lessonPassed(ses.plan, ses.res, done), done: !!done, ms: Date.now() - ses.t0, blocks };
  S.lesDone = { rec, sum: E.lessonSummary(rec, hist) };
  hist.push(rec);
  cfg.sesDone = rec.t;
  saveCfg();
  saveData();
  go('lesdone');
}
function paintSesTime() {
  const el = $('sesT');
  if (!el || !S.ses.on) return;
  const left = Math.max(0, S.ses.bEnd - performance.now());
  el.textContent = left ? Math.floor(left / 60000) + ':' + String(Math.floor(left / 1000) % 60).padStart(2, '0') : 'Time is up';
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
const tempoPct = (s) => cfg.song.tempo[s.id] || 60;
const beatMsOf = (s) => 60000 / ((s.bpm * tempoPct(s)) / 100); // ms per beat at the chosen tempo
const sbars = () => E.bars(S.sp.song);
const smode = () => (cfg.song.mode === 'rhythm' ? 'rhythm' : 'notes');
const barAt = (beat) => { const bs = sbars(); const i = bs.findIndex((b) => beat < b.t + b.len - 1e-6); return i < 0 ? bs.length - 1 : i; };
const running = (P) => P.rs === 'count' || P.rs === 'run';

function openSong(id, ph, hands, o = {}) {
  const song = allSongs().find((x) => x.id === id);
  if (!song) return;
  const p = o.from != null ? o : song.phrases[ph || 0] || { from: 0, to: E.bars(song).length };
  if (hands) cfg.song.hands = hands;
  if (o.mode) cfg.song.mode = o.mode;
  if (o.hide != null) cfg.song.hide = o.hide;
  if (o.metro != null) cfg.song.metro = o.metro;
  saveCfg();
  if (S.screen === 'song') abandon();
  S.sp = { song, from: p.from, to: p.to, hands: cfg.song.hands, steps: [], notes: [], m: E.createMatcher({ windowMs: cfg.window }), idx: 0, errs: 0, missed: [], t0: 0, runs: 0, fb: '', fbc: '', wrongT: null, tm: 0, next: null, playT: null, st: new Map(), rs: 'idle', T: null, loop: null, rclean: 0, keys: [], down: new Map(), extra: new Set(), live: false };
  if (S.screen === 'song') show('song'); else go('song');
}

function setRange(from, to, loop = null) {
  const n = sbars().length;
  from = Math.max(0, Math.min(n - 1, from));
  to = Math.max(from + 1, Math.min(n, to));
  abandon();
  Object.assign(S.sp, { from, to, runs: 0, next: null, loop, rclean: 0, fb: '', fbc: '' });
  show('song');
}

let songRaf = 0, dirty = true;
function mountSong(resizeOnly) {
  const P = S.sp;
  stopListen();
  mountKb(E.keyRange(E.sliceNotes(P.song, P.from, P.to, 'B')));
  if (!resizeOnly) startRun();
  if (cfg.song.metro && smode() === 'notes' && !metroTm) metro(true);
  cancelAnimationFrame(songRaf);
  songRaf = requestAnimationFrame(songFrame);
  paintSong();
}

// A run that was started and not finished is logged (where it stopped), without touching streaks.
function abandon() {
  const P = S.sp;
  if (!P || !P.live) return;
  P.live = false;
  const now = performance.now(), s = P.song;
  const beat = smode() === 'rhythm' && P.T ? Math.max(sbars()[P.from].t, P.T.beatAt(now)) : (P.steps[Math.min(P.idx, P.steps.length - 1)] || { t: 0 }).t;
  const step = smode() === 'rhythm' && P.T ? P.T.states.filter((x) => x.j).length : P.idx;
  E.logAbandoned(prog, s.id, E.rangeKey(P.from, P.to), { ...runRes(P), bar: barAt(beat), step, steps: smode() === 'rhythm' ? P.notes.length : P.steps.length, errs: P.errs + (P.T ? P.T.extra : 0), ms: Math.round(Math.max(0, now - P.t0)) });
  saveProg();
}
const runRes = (P) => ({ hands: P.hands, mode: smode(), hide: !!cfg.song.hide, metro: !!cfg.song.metro, loop: !!P.loop, tempo: tempoPct(P.song), bpm: Math.round((P.song.bpm * tempoPct(P.song)) / 10) / 10, solidStreak: cfg.song.solid, keys: P.keys });

function startRun() {
  const P = S.sp;
  abandon();
  clearTimeout(P.tm);
  P.notes = E.sliceNotes(P.song, P.from, P.to, P.hands);
  P.steps = E.steps(P.notes);
  P.m.startTask({ steps: P.steps.length ? P.steps.map((x) => ({ ids: x.ids, exact: true })) : [{ ids: [], exact: true }] }, [...held.keys()]);
  Object.assign(P, { st: new Map(), rs: 'idle', T: null, click: null, idx: 0, errs: 0, missed: [], t0: 0, keys: [], down: new Map(), extra: new Set(), wrongT: null, live: false, fbc: P.fbc === 'ok' ? 'ok' : '', fb: P.steps.length ? (P.fbc === 'ok' ? P.fb : '') : 'No ' + SV.HAND_LABEL[P.hands] + ' notes in these bars' });
  dirty = true;
}

// "Am = A C E · left hand holds A · right hand plays C and E, eight notes" (Circle progression)
function chordText(s, i, hands) {
  const [r, t, f] = s.chordTones[i], low = s.level === 2 ? 'left hand plays ' + [r, t, f, t].join(' ') : 'left hand holds ' + r;
  const hi = 'right hand alternates ' + t + ' and ' + f + ' ×8';
  return s.chords[i] + ' = ' + r + ' ' + t + ' ' + f + ' · ' + (hands === 'L' ? low : hands === 'R' ? hi : low + ' · ' + hi);
}
const stepNames = (st) => st.notes.map((n) => E.noteLabel(n.m, S.sp.song.flats)).join(' + ');
const nm = (m) => E.noteLabel(m, S.sp.song.flats);

function songKey(m, on, t, vel = 64) {
  const P = S.sp;
  if (!P) return;
  dirty = true;
  if (smode() === 'rhythm') rhythmKey(m, on, t, vel);
  else if (P.steps.length && !P.m.done) {
    const st = P.steps[P.idx];
    const r = on ? P.m.press(m, t, vel) : P.m.release(m, t);
    if (on && !P.t0 && r.type !== 'ghost') { P.t0 = t; P.live = true; }
    // raw key log with velocity, for dynamics and timing analysis later
    if (on && P.t0) {
      P.down.set(m, P.keys.length);
      P.keys.push([Math.round(t - P.t0), m, vel, null, st ? st.t : null, r.type === 'wrong' ? 0 : r.type === 'ghost' ? 2 : 1]);
    }
    if (on && st && (r.type === 'ok' || r.type === 'step' || r.type === 'done')) {
      const n = st.notes.find((x) => x.m === m);
      if (n) P.st.set(n, { press: t, rel: null }); // the note block starts to fill
    }
    if (r.type === 'wrong') {
      P.errs++;
      P.missed.push(...st.ids);
      P.wrongT = st.t;
      P.fb = 'That is ' + nm(m) + (cfg.song.hide && !P.song.chords ? '' : '. Needed now: ' + stepNames(st) + (P.song.chords ? ' (' + P.song.chords[Math.min(P.song.chords.length - 1, barAt(st.t))] + ')' : ''));
      P.fbc = 'bad';
    } else if (r.type === 'step') {
      P.idx = r.index + 1;
      P.wrongT = null;
      if (P.fbc) { P.fb = ''; P.fbc = ''; }
    } else if (r.type === 'done') finishRun(t);
  }
  if (!on) for (const [n, s] of P.st) if (n.m === m && s.press != null && s.rel == null && !P.T) s.rel = t;
  // hold time of a logged key; keys released after the run ended update the stored run
  if (!on && P.down.has(m)) {
    const row = P.keys[P.down.get(m)];
    row[3] = Math.round(t - P.t0 - row[0]);
    P.down.delete(m);
    if (!P.live) saveProg();
  }
  paintSong();
}

// Notes mode: the run is clean when no wrong key was pressed. Note lengths are not judged here.
function finishRun(t) {
  const P = S.sp, s = P.song;
  P.live = false;
  P.idx = P.steps.length;
  const key = E.rangeKey(P.from, P.to), full = P.hands === E.finalHands(s);
  const before = E.stage(E.modeStat(prog, s.id, key, P.hands), th(), full);
  const st = E.recordRun(prog, s.id, key, { ...runRes(P), errs: P.errs, ms: Math.round(t - (P.t0 || t)), missed: [...new Set(P.missed)] });
  saveProg();
  touch('run');
  P.runs++;
  const after = E.stage(st, th(), full);
  P.fb = P.errs ? `${P.errs} wrong ${P.errs === 1 ? 'key' : 'keys'}. Again` : after > before && after === 1 ? 'Notes are clean · now the rhythm' : `Clean · ${st.n.streak} in a row`;
  P.fbc = P.errs ? 'bad' : 'ok';
  if (!P.errs) P.cleans = (P.cleans || 0) + 1;
  if (s.warm && !P.errs) warmVerdict(P);
  if (after === 4 && before < 4 && !s.warm && !s.drill) P.next = E.suggestNext(s, prog, th());
  const mine = P;
  P.tm = setTimeout(() => {
    if (S.sp !== mine || S.screen !== 'song' || smode() !== 'notes') return;
    if (S.ses.on && S.ses.over) { sesBlockDone(); return; }
    startRun(); paintSong();
  }, s.warm ? 1800 : 1300);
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
  P.evens = (P.evens || 0) + 1;
  P.evenRow = (P.evenRow || 0) + 1;
  P.fb = `Even · ${bpm} bpm`;
  if (P.evenRow >= 2 && tempoPct(s) < 100) {
    P.evenRow = 0;
    cfg.song.tempo[s.id] = Math.min(100, tempoPct(s) + 10);
    saveCfg();
    P.fb += ` · two even rounds, tempo up to ${Math.round((s.bpm * tempoPct(s)) / 100)} bpm`;
    const tv = $('tpv'), ti = document.querySelector('[data-act=song-tempo]');
    if (tv) tv.textContent = tempoPct(s) + '%';
    if (ti) ti.value = tempoPct(s);
    if (metroTm) metro(true);
  }
}

/* Rhythm mode: one bar of count-in, then the line moves at the tempo and does not wait. */
function rhythmStart() {
  const P = S.sp;
  P.fb = ''; P.fbc = '';
  startRun();
  if (!P.notes.length) return;
  stopListen();
  try { audio(); } catch (_) { /* no sound: the line still moves */ }
  const bm = beatMsOf(P.song), bs = sbars(), b0 = bs[P.from];
  const end = P.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[P.to].t;
  P.t0 = performance.now() + b0.len * bm + 100;
  P.bm = bm;
  P.T = E.createTiming({ notes: P.notes, beatMs: bm, t0: P.t0, fromBeat: b0.t });
  P.st = new Map(P.T.states.map((x) => [x.n, x]));
  P.click = { next: -Math.round(b0.len), end: end - b0.t, perBar: Math.round(b0.len) };
  P.rs = 'count';
  P.live = true;
}
function clickAt(tPerf, accent) {
  if (!actx) return;
  const at = Math.max(actx.currentTime, actx.currentTime + (tPerf - performance.now()) / 1000);
  const o = actx.createOscillator(), g = actx.createGain();
  o.frequency.value = accent ? 1600 : 1000;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.2, at + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
  o.connect(g).connect(actx.destination);
  o.start(at);
  o.stop(at + 0.06);
}
function rhythmKey(m, on, t, vel) {
  const P = S.sp;
  if (!on) { P.extra.delete(m); if (P.T) P.T.release(m, t); return; }
  if (!running(P)) return;
  const r = P.T.press(m, t);
  P.down.set(m, P.keys.length);
  P.keys.push([Math.round(t - P.t0), m, vel, null, r.type === 'note' ? r.s.n.t : null, r.type === 'note' ? 1 : 0]);
  if (r.type === 'extra') P.extra.add(m);
}
function rhythmEnd(t) {
  const P = S.sp, s = P.song;
  const sum = P.T.summary((n) => barAt(n.t));
  P.rs = 'done';
  P.live = false;
  const key = E.rangeKey(P.from, P.to), full = P.hands === E.finalHands(s);
  const before = E.stage(E.modeStat(prog, s.id, key, P.hands), th(), full);
  const st = E.recordRun(prog, s.id, key, { ...runRes(P), errs: sum.issues.length + sum.extra, extra: sum.extra, rhythm: sum.issues, dev: P.T.states.map((x) => (x.j && x.j !== 'miss' ? x.d : null)), ms: Math.round(t - P.t0), missed: [...new Set(sum.issues.map((i) => i.m))] });
  saveProg();
  touch('run');
  P.runs++;
  const after = E.stage(st, th(), full);
  if (after === 4 && before < 4 && !s.warm && !s.drill) P.next = E.suggestNext(s, prog, th());
  P.sumBar = null;
  // a bar loop restarts by itself: the result marks stay about 2 s, then the count-in begins. Stop / leaving the screen / changing the range clears P.tm.
  if (P.loop && !(S.ses.on && S.ses.over)) {
    P.tm = setTimeout(() => {
      if (S.sp !== P || S.screen !== 'song' || smode() !== 'rhythm' || P.rs !== 'done' || !P.loop) return;
      rhythmStart(); paintSong();
    }, 2000);
  }
  if (S.ses.on && S.ses.over) setTimeout(() => { if (S.sp === P && S.screen === 'song') sesBlockDone(); }, 1500);
  if (sum.clean) {
    P.cleans = (P.cleans || 0) + 1;
    P.rclean++;
    const up = after > before ? [, , ' · next: 80 % tempo, hints hidden', ' · play it once tomorrow to confirm', ' · Solid'][after] || '' : '';
    P.fb = 'Clean and on time · ' + st.r.streak + ' in a row' + up;
    P.fbc = 'ok';
    return;
  }
  P.rclean = 0;
  const WORD = { early: 'early', late: 'late', miss: 'missed', short: 'released early', 'early+short': 'early, released early', 'late+short': 'late, released early' };
  const by = new Map();
  for (const i of sum.issues) by.set(i.bar, (by.get(i.bar) || []).concat((P.hands === 'B' ? (i.h === 'L' ? 'LH ' : 'RH ') : '') + nm(i.m) + ' ' + WORD[i.what]));
  const parts = [...by.entries()].slice(0, 2).map(([b, a]) => 'Bar ' + (b + 1) + ': ' + a.slice(0, 2).join(', ') + (a.length > 2 ? ' +' + (a.length - 2) : ''));
  if (by.size > 2) parts.push('+' + (by.size - 2) + ' more bars');
  if (sum.extra) parts.push(sum.extra + (sum.extra === 1 ? ' extra key' : ' extra keys'));
  P.fb = parts.join(' · ');
  P.fbc = sum.extra || sum.issues.some((i) => i.what === 'miss') ? 'bad' : 'warn';
  P.sumBar = sum.issues.length ? sum.issues[0].bar : null;
}

// Runs while the song screen is open: moves the Rhythm line, schedules clicks, and repaints while a note fills.
function songFrame() {
  const P = S.sp;
  if (S.screen !== 'song' || !P) return;
  songRaf = requestAnimationFrame(songFrame);
  const t = performance.now();
  let anim = dirty;
  if (running(P)) {
    anim = true;
    if (t >= P.t0) P.rs = 'run';
    P.T.tick(t);
    const c = P.click;
    while (c.next < c.end && P.t0 + c.next * P.bm < t + 150) { if (c.next < 0 || cfg.song.metro) clickAt(P.t0 + c.next * P.bm, ((c.next % c.perBar) + c.perBar) % c.perBar === 0); c.next++; }
    if (P.T.over(t)) rhythmEnd(t);
  } else if (!anim && !listen) {
    const bm = beatMsOf(P.song);
    for (const [n, s] of P.st) if (s.press != null && s.rel == null && t - s.press < n.d * bm + 50) { anim = true; break; }
  }
  if (anim && !listen) paintSong();
}

function paintSong() {
  const P = S.sp;
  if (S.screen !== 'song' || !P || !kb) return;
  dirty = false;
  const s = P.song, c = cfg.song, rh = smode() === 'rhythm', now = performance.now(), bs = sbars();
  const cur = !rh && P.idx < P.steps.length ? P.steps[P.idx] : null;
  const box = $('tl');
  const phT = rh && running(P) ? P.T.beatAt(now) : null;
  const sl = box.scrollLeft;
  box.innerHTML = SV.timeline(s, { from: P.from, to: P.to, hands: P.hands, curT: P.playT == null && cur ? cur.t : null, names: !c.hide, fingers: !c.hide, playT: P.playT, wrongT: P.wrongT, width: box.clientWidth, st: P.st, now, beatMs: P.T ? P.bm : beatMsOf(s), phT })
    + (P.rs === 'count' ? `<div class="count num">${Math.max(1, Math.min(P.click.perBar, Math.ceil((P.t0 - now) / P.bm)))}</div>` : '');
  box.scrollLeft = sl;
  // when the range is wider than the screen, keep the current step, the line or the playback in view
  if (box.scrollWidth > box.clientWidth + 2) {
    const mark = box.querySelector('.ph') || box.querySelector(P.playT != null ? '.nb.play .edge' : '.col');
    if (mark) {
      const x = +(mark.getAttribute('x1') || mark.getAttribute('x'));
      if (x < box.scrollLeft + 40 || x > box.scrollLeft + box.clientWidth - 120) box.scrollLeft = Math.max(0, x - 60);
    }
  }
  const ph = s.phrases.findIndex((p) => p.from === P.from && p.to === P.to);
  $('phName').textContent = P.loop ? 'Bar ' + (P.from + 1) + ' · loop' : ph >= 0 ? 'Phrase ' + (ph + 1) + ' · ' + s.phrases[ph].name : 'Bars ' + (P.from + 1) + '–' + P.to;
  // Circle progression: the screen names the chord and says which of its notes each hand plays; the note blocks stay hidden
  let chordLine = '';
  if (s.chords) { const st = smode() === 'notes' ? P.steps[Math.min(P.idx, P.steps.length - 1)] : null; const ci = Math.min(s.chords.length - 1, st ? barAt(st.t) : P.T && P.rs === 'run' ? barAt(P.T.beatAt(performance.now())) : 0); $('phName').textContent = 'Chord: ' + s.chords[ci]; chordLine = chordText(s, ci, P.hands); }
  { const cl = $('chln'); cl.hidden = !chordLine; cl.textContent = chordLine; }
  $('phMeta').textContent = 'bars ' + (P.from + 1) + '–' + P.to + ' · ' + SV.HAND_LABEL[P.hands] + ' · ' + Math.round((s.bpm * tempoPct(s)) / 100) + ' bpm';
  // learning ladder of this phrase and hand
  const m = E.modeStat(prog, s.id, E.rangeKey(P.from, P.to), P.hands), full = P.hands === E.finalHands(s);
  const stg = E.stage(m, th(), full), need = c.solid;
  const lad = [['Notes', m && m.n ? m.n.streak : 0], ['Rhythm', m && m.r ? m.r.streak : 0]].concat(full ? [[E.FAST_TEMPO + ' %, no hints', m && m.r ? m.r.fast : 0], ['Next day', null]] : []);
  const path = lad.map(([l, n], i) => `<span class="${stg > i ? 'done' : stg === i ? 'cur' : ''}">${l}${stg === i && n !== null ? ' ' + Math.min(n, need) + '/' + need : ''}</span>`).join('') + (stg === 4 ? '<span class="done">Solid</span>' : '');
  const pe = $('path');
  if (pe.dataset.k !== path) { pe.dataset.k = path; pe.innerHTML = path; }
  const f = $('sfb');
  let txt = P.fb, cls = P.fbc;
  if (rh && P.rs !== 'done') {
    cls = P.steps.length ? '' : P.fbc;
    txt = !P.steps.length ? P.fb : P.rs === 'idle' ? (stg === 3 && m.r.q && Date.now() - m.r.q < E.CONFIRM_GAP ? 'Done for today. One clean run tomorrow makes it solid.' : 'Press Start. One bar of count-in, then play with the line.') : P.rs === 'count' ? 'Count in…' : 'Keep going, the line does not wait.';
  } else if (!txt) txt = cur && P.idx === 0 && !P.runs ? (c.hide ? 'Hints are hidden. Play from memory.' : 'Play ' + stepNames(cur) + ' to start. No rush: the next note waits for you.') : ' ';
  f.className = 'fb ' + cls;
  f.textContent = txt;
  $('sst').textContent = P.runs ? 'Runs ' + P.runs : '';
  const bt = [];
  if (rh && P.rs === 'done') {
    if (P.sumBar != null && P.to - P.from > 1) bt.push(`<button class="btn pri" data-act="song-loop" data-v="${P.sumBar}">Loop bar ${P.sumBar + 1}</button>`);
    if (P.fbc === 'ok' && P.rclean >= need && tempoPct(s) < 100) bt.push(`<button class="btn pri" data-act="song-tempo-up">Tempo ${Math.min(100, tempoPct(s) + 10)} %</button>`);
    if (P.fbc === 'ok' && stg === 2 && !c.hide) bt.push('<button class="btn pri" data-act="song-hide">Try without hints</button>');
    bt.push('<button class="btn" data-act="song-start">Again</button>');
  }
  if (!rh && stg >= 1 && stg < 4 && !P.loop) bt.push('<button class="btn pri" data-act="song-mode" data-v="rhythm">Go to Rhythm</button>');
  else if (!rh && m && m.n && m.n.streak >= 2 && !c.hide) bt.push('<button class="btn" data-act="song-hide">Try without hints</button>');
  if (P.loop) bt.push('<button class="btn" data-act="song-unloop">Back to phrase</button>');
  const sbn = $('sumBtns'), want = bt.join('');
  if (sbn.dataset.k !== want) { sbn.dataset.k = want; sbn.innerHTML = want; }
  const rb = $('runBtn');
  if (rh) { const tx = running(P) ? 'Stop' : 'Start'; if (rb.textContent !== tx) rb.textContent = tx; }
  const nx = $('nxBtn');
  nx.hidden = !P.next;
  if (P.next) nx.textContent = 'Next: phrase ' + (P.next.phrase + 1) + ', ' + SV.HAND_LABEL[P.next.hands];
  // keyboard: next keys in hand colours with finger numbers, keys you hold, right and wrong presses
  const o = {}, labels = {};
  let tgt = [];
  if (P.playT != null) tgt = P.notes.filter((n) => n.t <= P.playT && P.playT < n.t + n.d);
  else if (!c.hide) tgt = rh ? (phT != null && P.rs === 'run' ? P.notes.filter((n) => n.t <= phT + 0.05 && phT < n.t + n.d) : P.rs === 'done' || !P.steps.length ? [] : P.steps[0].notes) : cur ? cur.notes : [];
  for (const n of tgt) { o[n.m] = n.h === 'R' ? 'rh' : 'lh'; if (n.f) labels[n.m] = String(n.f); }
  held.forEach((_, k) => { if (!o[k]) o[k] = 'held'; });
  if (rh) {
    for (const [n, x] of P.st) if (x.press != null && x.rel == null && held.has(n.m)) o[n.m] = n.h === 'R' ? 'rh2' : 'lh2';
    P.extra.forEach((k) => (o[k] = 'bad'));
  } else {
    const v = P.m.view();
    for (const k in v) {
      const n = cur && cur.notes.find((x) => x.m === +k);
      o[k] = v[k] === 'bad' ? 'bad' : n ? (n.h === 'R' ? 'rh2' : 'lh2') : 'ok';
    }
    for (const [n, x] of P.st) if (x.rel == null && held.has(n.m) && o[n.m] !== 'bad') o[n.m] = n.h === 'R' ? 'rh2' : 'lh2';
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
    case 'start-again': startRound('again', [...new Set(S.round.results.filter((r) => !r.first).map((r) => r.key))]); break;
    case 'ses-start': sesStart(); break;
    case 'ses-resume': if (S.ses.wait) { S.sheet = 'lesnext'; paintSheet(); } else { const R = S.ses.blocks[S.ses.block].run; go(R.type === 'round' && S.round && !S.round.finished ? 'train' : R.type === 'song' && S.sp ? 'song' : 'home'); } break;
    case 'ses-next': sesBlockDone(); break;
    case 'ses-cont': sesGo(S.ses.block + 1); break;
    case 'ses-plus': S.ses.bEnd = Math.max(S.ses.bEnd, performance.now()) + 60000; S.ses.over = false; paintSesTime(); break;
    case 'ses-end': sesEnd(false); break;
    case 'preview': preview(t.dataset.id); break;
    case 'hint': if (S.round.hint < 3 && !S.round.done && !S.round.show) { const R = S.round; R.hint++; R.fb = ['', 'Hint 1: letters are on the white keys', 'Hint 2: the answer is inside the lit keys', 'Hint 3: the answer is lit'][R.hint]; R.fbc = ''; paintTrain(); } break;
    case 'listen': listenTask(); break;
    case 'skip': skip(); break;
    case 'next': nextTask(); break;
    case 'midi-connect': midi.connect(); break;
    case 'midi-scan': midi.refresh(); toast('Scanned'); break;
    case 'midi-test': if (!midi.sendNote(60)) toast('No MIDI output selected'); break;
    case 'clear': held.clear(); qDown.clear(); addLog('Cleared held notes'); paintPlay(); break;
    case 'copylog': toast((await copyText(S.log.slice().reverse().join('\n'))) ? 'Log copied' : 'Copy failed'); break;
    case 'sheet': S.sheet = v || null; paintSheet(); break;
    case 'song-open': if (t.dataset.warm) { const w = allSongs().find((x) => x.id === t.dataset.id); openSong(w.id, 0, t.dataset.hands, { from: 0, to: E.bars(w).length, mode: 'notes', hide: !!w.hide, metro: true }); } else openSong(t.dataset.id, +t.dataset.ph || 0, t.dataset.hands); break;
    case 'song-ph': { const p = S.sp.song.phrases[+v]; setRange(p.from, p.to); break; }
    case 'song-mode': if (smode() !== v) { cfg.song.mode = v; saveCfg(); S.sp.fb = ''; S.sp.fbc = ''; show('song'); } break;
    case 'song-start': if (running(S.sp)) { S.sp.fb = ''; S.sp.fbc = ''; startRun(); } else rhythmStart(); paintSong(); break;
    case 'song-loop': setRange(+v, +v + 1, S.sp.loop || { from: S.sp.from, to: S.sp.to }); rhythmStart(); paintSong(); break;
    case 'song-unloop': { const l = S.sp.loop; setRange(l.from, l.to); break; }
    case 'song-tempo-up': cfg.song.tempo[S.sp.song.id] = Math.min(100, tempoPct(S.sp.song) + 10); saveCfg(); S.sp.rclean = 0; S.sp.fb = ''; S.sp.fbc = ''; show('song'); break;
    case 'song-all': setRange(0, sbars().length); break;
    case 'song-hands': cfg.song.hands = S.sp.hands = v; saveCfg(); setRange(S.sp.from, S.sp.to); break;
    case 'song-listen': if (listen) stopListen(); else { if (running(S.sp)) startRun(); startListen(); } paintSong(); break;
    case 'song-restart': S.sp.fb = ''; S.sp.fbc = ''; startRun(); paintSong(); break;
    case 'song-metro': cfg.song.metro = !cfg.song.metro; saveCfg(); t.setAttribute('aria-checked', cfg.song.metro); if (smode() === 'notes') metro(cfg.song.metro); break;
    case 'song-hide': { cfg.song.hide = !cfg.song.hide; saveCfg(); const hb = $('hideBtn'); hb.setAttribute('aria-pressed', cfg.song.hide); hb.classList.toggle('pri', cfg.song.hide); hb.textContent = cfg.song.hide ? 'Show hints' : 'Hide hints'; if (running(S.sp)) startRun(); paintSong(); break; }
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
  S.sp.rclean = 0;
  if (running(S.sp)) startRun(); // a Rhythm run has one tempo from start to end
  if (metroTm) metro(true);
  paintSong();
});

function exportStats() {
  const o = E.fullStats(data, { settings: cfg, version: V.APP_VERSION, chordWindowMs: cfg.window, tzMin: new Date().getTimezoneOffset() });
  o.songs = {
    about: 'Song practice. progress.songs[songId].ranges["from-to"] (0-based bars, to exclusive).modes[R|L|B] = runs, clean, streak, best streak, errs, avgMs per run, bestTempo (% of original of a clean run), missed (expected midi -> count where it went wrong), n = { streak, best } of Notes mode, r = { runs, clean, streak, best, bestTempo, fast, q, conf } of Rhythm mode. Notes mode (wait mode): the next note waits, only keys are checked, clean = no wrong key. Rhythm mode: one bar of count-in, fixed tempo; every expected note gets a verdict: ok within ' + Math.round(E.TIMING_DEFAULTS.ok * 100) + ' % of a beat (at least ' + E.TIMING_DEFAULTS.okMinMs + ' ms), early or late within ' + Math.round(E.TIMING_DEFAULTS.near * 100) + ' %, else miss; notes of 1 beat or longer released before ' + Math.round(E.TIMING_DEFAULTS.hold * 100) + ' % of their length are short; a key that matches no note is extra. Ladder per phrase and hand: Notes (settings.song.solid clean runs in a row), Rhythm (same), then for the final hand mode ' + E.FAST_TEMPO + ' % tempo with hints hidden, then one more such run at least ' + E.CONFIRM_GAP / 3600000 + ' h later = solid. progress.log = newest ' + E.MAX_RUNS + ' runs: mode notes|rhythm, hide (hints hidden), metro (metronome on), loop (one bar repeated after a mistake), tempo %, bpm, errs, rhythm = issues [{ bar, m, h, what, ms off the beat }], dev = ms off the beat per expected note (null = missed), keys = [ms from the first key (Notes) or from the first beat (Rhythm, negative = during count-in), midi, velocity 1-127, hold ms (null = held past the end), beat of the expected note, result 1 right / 0 wrong or extra / 2 held over]. ab: 1 = run not finished (restarted, stopped or left), bar = 0-based bar where it stopped, step of steps. Runs without a mode field are from before 0.5.0 (wait mode with a hold check: rhythm = [{type hold|early, ...}]). MIDI shows notes, timing and velocity only, not hand position or technique.',
    library: allSongs().filter((x) => !x.drill).map((x) => ({ id: x.id, title: x.title, composer: x.composer, bpm: x.bpm, bars: E.bars(x).length, phrases: x.phrases, builtin: !!x.builtin })),
    progress: prog,
    next: Object.fromEntries(realSongs().map((x) => [x.id, E.suggestNext(x, prog, th())])),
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

window.__piano = { state: () => S, note, held, prog: () => prog, data: () => data, cfg: () => cfg };
show(location.hash.replace('#/', '') || 'home');
midi.autoConnect();
initSW().then(() => checkUpdate(false));
