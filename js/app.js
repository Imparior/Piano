// App shell: state, storage, routing, input hub (MIDI / screen / QWERTY), training flow.
import * as E from './engine/index.js';
import { createMidi } from './midi.js';
import { buildKeyboard, attachPointers, rangeForWidth, QWERTY } from './keyboard.js';
import * as V from './views.js';

const $ = (id) => document.getElementById(id);
const appEl = $('app');

/* ---------- storage ---------- */
const SKEY = 'piano.settings';
const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* private mode or full: keep running */ } };
const DEFAULTS = { theme: 'graphite', autoNext: true, round: 20, window: 250, blackNames: 'both', lastKind: 'note', notes: { keys: 'White' }, intervals: { max: 7, dir: 'Up' }, chords: { major: true, minor: true }, midiIn: null, midiOut: null };
const mergeDeep = (a, b) => { const o = { ...a }; for (const k in b) o[k] = a[k] && typeof a[k] === 'object' && b[k] && typeof b[k] === 'object' ? mergeDeep(a[k], b[k]) : b[k]; return o; };
const cfg = mergeDeep(DEFAULTS, read(SKEY, {}));
let data = E.emptyData();
try { data = E.loadData(localStorage); } catch (_) { /* storage blocked: run without saving */ }
const saveCfg = () => write(SKEY, cfg);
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
};
const banner = () => (S.newVersion ? '<div class="banner" style="margin-top:8px"><div class="g">New version · tap to update</div><button class="btn" data-act="reload">Update</button></div>' : '');

function unmount() {
  releaseVirtual();
  if (S.round) clearTimeout(S.round.tm);
  kb = null; kbInput = null;
}

function show(name) {
  if (!BODY[name]) name = 'home';
  if ((name === 'train' && (!S.round || S.round.finished)) || (name === 'summary' && !(S.round && S.round.finished))) name = 'home';
  const sc = appEl.querySelector('.scroll');
  const keep = sc && S.screen === name ? sc.scrollTop : 0;
  unmount();
  S.screen = name;
  document.title = 'Piano';
  appEl.innerHTML = V.shell(name, BODY[name](), banner());
  const sc2 = appEl.querySelector('.scroll');
  if (sc2 && keep) sc2.scrollTop = keep;
  $('sheet').innerHTML = V.vSheet(S, data);
  if (name === 'train') { mountKb(); if (!S.round.task) nextTask(); else paintTrain(); }
  if (name === 'play') { mountKb(); paintPlay(); }
}
function go(name) {
  S.sheet = null;
  if (location.hash === '#/' + name) show(name); else location.hash = '#/' + name;
}
window.addEventListener('hashchange', () => show(location.hash.replace('#/', '') || 'home'));

function mountKb() {
  const host = $('kbw');
  const [lo, hi] = rangeForWidth(host.clientWidth || 360);
  kb = buildKeyboard(host, lo, hi);
  kbInput = attachPointers(host, () => kb && kb.svg, (m, on) => note(m, on, 'screen'));
}
let rz = 0;
window.addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    if (!kb || kbInput.busy()) return;
    const [lo, hi] = rangeForWidth($('kbw').clientWidth);
    if (lo !== kb.lo || hi !== kb.hi) { mountKb(); S.screen === 'train' ? paintTrain() : paintPlay(); }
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
  const key = E.pickItem(R.pool, data.items, { avoid: R.avoid, unlock: R.kind !== 'weak' });
  R.avoid = key;
  R.task = E.makeTask(key, cfg);
  R.m.startTask(R.task, [...held.keys()]);
  R.hint = 0; R.errs = 0; R.wrong = []; R.fb = ''; R.fbc = ''; R.done = false;
  R.t0 = performance.now();
  paintTrain();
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
    case 'sheet': S.sheet = v || null; $('sheet').innerHTML = V.vSheet(S, data); break;
    case 'export-stats': exportStats(); break;
    case 'copyjson': toast((await copyText(E.toBackup(data))) ? 'Copied ' + Object.keys(data.items).length + ' items' : 'Copy failed'); break;
    case 'merge': merge(); break;
    case 'undo-merge': if (S.undo) { data = S.undo; S.undo = null; saveData(); S.sheet = null; toast('Undone: merge'); show(S.screen); } break;
    case 'reload': location.reload(); break;
  }
});
document.addEventListener('change', (e) => {
  const a = e.target.dataset && e.target.dataset.act;
  if (a === 'midi-in') midi.selectInput(e.target.value);
  if (a === 'midi-out') midi.selectOutput(e.target.value || null);
});

function exportStats() {
  const text = E.fullStatsJSON(data, { settings: cfg, version: V.APP_VERSION, chordWindowMs: cfg.window });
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
async function checkVersion() {
  try {
    const r = await fetch('VERSION', { cache: 'no-store' });
    const v = (await r.text()).trim();
    if (r.ok && /^\d+\.\d+\.\d+$/.test(v) && v !== V.APP_VERSION) { S.newVersion = true; show(S.screen); }
  } catch (_) { /* offline */ }
}

window.__piano = { state: () => S, note, held };
show(location.hash.replace('#/', '') || 'home');
midi.autoConnect();
checkVersion();
