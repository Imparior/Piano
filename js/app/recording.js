// js/app/recording.js: the sound recorder in the app (audio stage 3): the microphone button in the top line, the Recording
// sheet, the line that says what happened, the Recordings screen and its playback. The recorder itself is js/rec/recorder.js,
// the store js/rec/audiostore.js, the HTML js/recview.js. Rules: docs/RECORDING.md.
import * as V from '../views.js';
import * as RV from '../recview.js';
import * as E from '../engine/index.js';
import { ST } from './state.js';
import { $, S, cfg, saveCfg } from './store.js';
import { BUSY } from './today.js';
import { go, paintSheet, show } from './screens.js';
import { SC } from './songcore.js';
import { stopListen } from './listen.js';
import { openAudio } from '../rec/audiostore.js';
import { canRaw, createRecorder, micError, openMic } from '../rec/recorder.js';
import { db } from '../mic/analyze.js';

const MR = window.MediaRecorder, media = navigator.mediaDevices;
const can = !!(media && media.getUserMedia && MR && window.indexedDB);

let store = null, R = null;
let rows = []; // closed recordings, newest first; one with `del` waits for its Undo and is not shown
let perm = 'prompt', loaded = false, free = null;
let labels = []; // what was open while the recording ran: it gives the name
const shown = () => rows.filter((r) => !r.del);
const state = () => (R ? R.state() : 'idle');

/* ---------- screen stays on while recording or playing one ---------- */
const need = new Set();
let lock = null;
async function wake() {
  if (!need.size || lock || document.hidden || !navigator.wakeLock) return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!need.size || lock) { l.release().catch(() => {}); return; }
    lock = l;
    l.addEventListener('release', () => { if (lock === l) lock = null; });
  } catch (_) { if (need.has('rec')) say('<b>The screen may switch off</b><span class="meta">The phone refused to keep it on (battery saver?). Touch it now and then: the recording ends when it goes dark.</span>', [], true); }
}
const awake = (k, on) => { if (on) need.add(k); else need.delete(k); if (need.size) wake(); else if (lock) { lock.release().catch(() => {}); lock = null; } };

/* ---------- the level of the microphone ---------- */
async function meter(stream, set, onBlock) {
  let ctx;
  try { ctx = new AudioContext(set.sampleRate ? { sampleRate: set.sampleRate } : {}); } catch (_) { ctx = new AudioContext(); }
  try {
    await ctx.audioWorklet.addModule('js/mic/meter.js');
    const node = new AudioWorkletNode(ctx, 'mic-meter', { numberOfOutputs: 0 });
    ctx.createMediaStreamSource(stream).connect(node);
    node.port.onmessage = (e) => onBlock(e.data);
    ctx.resume().catch(() => {});
  } catch (e) { ctx.close().catch(() => {}); throw e; }
  return { close: () => ctx.close().catch(() => {}), wake: () => { if (ctx.state !== 'running') ctx.resume().catch(() => {}); } };
}

// One recording at a time over all windows of the app; the lock also tells a crash from a recording that still runs elsewhere.
const lockAll = () => (navigator.locks ? new Promise((res) => {
  navigator.locks.request('piano.rec', { ifAvailable: true }, (l) => { if (!l) { res(null); return null; } return new Promise((done) => res(done)); }).catch(() => res(() => {}));
}) : Promise.resolve(() => {}));

const HB = [0.55, 1, 0.8, 0.6];
let loudAt = -1e9, loudN = 0, loudT = 0;
function onLevel(b) {
  const p = Math.max(b.peakL, b.peakR), t = performance.now(), el = $('recLv');
  if (b.clip) { loudN = t - loudT < 2000 ? loudN + b.clip : b.clip; loudT = t; } // one clipped sample is nothing, a row of them is heard
  const loud = loudN >= 8 && t - loudT < 3000;
  if (el) { const h = RV.width(p) / 100; [...el.children].forEach((i, k) => { i.style.height = Math.max(3, 16 * h * HB[k]) + 'px'; }); el.classList.toggle('clip', loud); }
  if (loud && state() === 'rec' && t - loudAt > 60000) { loudAt = t; say('<b>Too loud, the sound breaks up</b><span class="meta">Move the phone away from the speakers</span>', [], true); }
  paintMeter(p);
}

/* ---------- names ---------- */
const DRILL = { feel: 'By feel', moves: 'Moves', shift: 'Shifts', chfeel: 'Chords by feel', rhy: 'Rhythm patterns', rcx: 'Rhythm course', sread: 'Staff course', srintro: 'Staff course', read: 'Read notes', readp: 'Read notes on the piano', keys: 'Keyboard step by step', check: '1 min check', lhm: 'Left hand memory', beat: 'Changes on the beat', play: 'Free play' };
function label() {
  if (S.screen === 'song' && S.sp) {
    const s = S.sp.song, title = String(s.title).split(' (')[0], n = E.bars(s).length;
    const all = S.sp.from === 0 && S.sp.to >= n;
    return { song: s.base || s.id, title, name: all ? title : `${title}, bars ${S.sp.from + 1}–${S.sp.to}` };
  }
  if (S.screen === 'train' && S.round) return { name: V.KIND_LABEL[S.round.kind] || 'Exercises' };
  return DRILL[S.screen] ? { name: DRILL[S.screen] } : null;
}
function noteLabel() { const l = label(); if (l && !labels.some((x) => x.name === l.name)) labels.push(l); }
function nameOf(list) {
  if (!list.length) return 'Recording';
  if (list.length === 1) return list[0].song ? list[0].name : 'Practice, ' + list[0].name;
  return list[0].song && list.every((l) => l.song === list[0].song) ? list[0].title : 'Practice session';
}

/* ---------- the button ---------- */
const HERE = (s) => BUSY.includes(s) || ['songs', 'practice'].includes(V.NAV_OF[s]);
const view = () => ({ st: state(), mode: cfg.rec.mode, perm, ms: R ? R.ms() : 0 });

// Puts the button into the top line of the open screen. Called after every show() and when the state changes.
export function recMount() {
  document.querySelectorAll('.recb').forEach((b) => b.remove());
  const live = ['rec', 'saving'].includes(state());
  if (!can || (!live && !HERE(S.screen))) return;
  if (live) noteLabel();
  const top = document.querySelector('#app .main .top');
  if (!top) { if (live) { $('app').insertAdjacentHTML('beforeend', RV.micButton(view())); $('app').lastElementChild.classList.add('float'); } return; }
  const last = top.querySelector('.chip[data-chip]') || top.querySelector('[data-act$="-pause"]');
  if (last) last.insertAdjacentHTML('beforebegin', RV.micButton(view())); else top.insertAdjacentHTML('beforeend', RV.micButton(view()));
}
let ticker = 0;
function tick() {
  const el = $('recTm');
  if (!el) { recMount(); return; } // a screen drew its own top line again
  const t = RV.clock(R.ms());
  if (el.textContent !== t) { el.textContent = t; noteLabel(); }
}
function changed() {
  const st = state();
  clearInterval(ticker);
  if (st === 'rec') ticker = setInterval(tick, 250);
  recMount();
  paintRecSheet();
  if (S.screen === 'settings') paintSettings();
}

/* ---------- one line that says what happened ---------- */
let sayTm = 0;
function say(html, acts = [], warn = false, ms = 9000) {
  let el = $('recSay');
  if (!el) { el = document.createElement('div'); el.id = 'recSay'; el.setAttribute('role', 'status'); el.addEventListener('click', (e) => { if (!e.target.closest('button')) hush(); }); document.body.appendChild(el); }
  el.className = warn ? 'warn' : '';
  el.innerHTML = `<div class="g">${html}</div>` + acts.map(([x, v, t]) => `<button class="btn" data-act="rec" data-x="${x}" data-v="${v}">${t}</button>`).join('');
  el.hidden = false;
  clearTimeout(sayTm);
  if (ms) sayTm = setTimeout(hush, ms);
}
function hush() { const el = $('recSay'); if (el) el.hidden = true; }

/* ---------- start and stop ---------- */
const FAIL = {
  denied: ['Microphone is blocked', RV.HOW_ALLOW],
  nomic: ['No microphone found', 'Nothing is recorded'],
  busy: ['The microphone is busy', 'A call or another app holds it. Close it and try again.'],
  full: ['No room for a recording', 'Free some space on the phone or delete old recordings.'],
  store: ['The recording cannot be saved', 'This browser gives the app no storage for sound.'],
  window: ['Another window of Piano is recording', 'Stop it there first.'],
  unsupported: ['This browser cannot record sound', 'Open Piano in Chrome on the phone.'],
  failed: ['The microphone did not open', 'Try again. If it stays so, restart the app.'],
};
async function start() {
  await booted;
  stopPlay();
  closePreview();
  hush();
  labels = [];
  noteLabel();
  loudAt = -1e9; loudN = 0;
  const res = await R.start({ mode: 'man', quality: cfg.rec.q, name: nameOf(labels) });
  if (res.err) {
    if (res.err === 'quit' || res.err === 'running') return;
    readPerm();
    const [t, m] = FAIL[res.err] || FAIL.failed;
    say(`<b>${t}</b><span class="meta">${m}</span>`, res.err === 'denied' ? [['sheet', '', 'Open']] : [], true, 15000);
    return;
  }
  if (perm !== 'granted') { perm = 'granted'; readPerm(); }
  awake('rec', state() === 'rec');
  if (S.screen === 'song' && SC().metro) say('<b>The microphone will hear the metronome</b>', [['metro', '', 'Turn off']], true);
  else if (!V.midiOk(S.midi)) say('<b>Sound only, no keys</b><span class="meta">The piano is not connected: this recording will not know what you played</span>', [['connect', '', 'Connect']], true);
  else if (!res.meter && state() === 'rec') say('<b>Recording, but the level cannot be shown</b><span class="meta">Listen to a short one first</span>', [], true);
}
// Everything is on the disk when this resolves: called before the app reloads itself.
export const recStop = () => (R && state() !== 'idle' ? R.stop() : Promise.resolve(null));

const WHY = {
  mic: (t) => [`The phone took the microphone at ${t}`, 'A call or another app. Everything before it is saved.'],
  silent: (t) => [`The phone cut the sound at ${t}`, 'Everything before it is saved.'],
  hidden: (t) => [`Recording stopped at ${t}`, 'The app went to the background, the phone can mute the microphone there. Everything before it is saved.'],
  full: (t) => [`No room left: recording stopped at ${t}`, 'Everything before it is saved.'],
  store: (t) => [`Recording stopped at ${t}`, 'The phone could not save further. Everything before it is saved.'],
  stall: (t) => [`The phone stopped recording at ${t}`, 'Everything before it is saved.'],
};
WHY.self = WHY.stall;
async function done(row, why, lost) {
  awake('rec', false);
  if (!row) {
    say(lost ? '<b>The recording is not closed yet</b><span class="meta">What was stored comes back when you open the app next time</span>' : '<b>Nothing was recorded</b><span class="meta">No sound came from the phone</span>', [], true, 0);
    return;
  }
  const name = nameOf(labels);
  row = (await store.patch(row.id, { name, scr: labels.map((l) => l.name) }).catch(() => null)) || { ...row, name };
  rows.unshift(row);
  if (WHY[why]) { const [t, m] = WHY[why](RV.clock(row.ms)); say(`<b>${t}</b><span class="meta">${m}</span>`, [['again', '', 'Record on'], ['open', row.id, 'Play']], true, 0); } else say(`<b>Saved</b> · ${RV.clock(row.ms)}<span class="meta">${RV.esc(row.name)}</span>`, [['open', row.id, 'Play'], ['undo', row.id, 'Undo']]);
  repaintRecs();
}

/* ---------- permission, the sheet and its live level ---------- */
async function readPerm() {
  try {
    const p = await navigator.permissions.query({ name: 'microphone' });
    const set = () => { if (perm === p.state) return; perm = p.state; changed(); if (perm === 'granted') preview(); };
    p.onchange = set;
    set();
  } catch (_) { /* this browser does not tell: the first Start asks */ }
}
let pv = null, err = '', test = null, note = '', diag = false;
const NOTE = 'Play your loudest chord: the bar should stay out of the red';

async function preview() {
  if (pv || S.sheet !== 'rec' || document.hidden || state() !== 'idle' || perm !== 'granted') return;
  const me = (pv = { hold: 0 });
  try {
    me.stream = await openMic(media);
    if (pv !== me) { me.stream.getTracks().forEach((t) => t.stop()); return; }
    const t = me.stream.getAudioTracks()[0];
    me.set = t.getSettings();
    t.onended = () => { if (pv === me) { closePreview(); err = 'The phone took the microphone. Close this and open it again.'; paintRecSheet(); } };
    const m = await meter(me.stream, me.set, (b) => { if (pv === me) { onLevel(b); testBlock(b); } });
    if (pv !== me) m.close(); else me.meter = m;
  } catch (e) {
    if (pv !== me) return;
    closePreview();
    err = (FAIL[micError(e)] || FAIL.failed).join('. ');
    paintRecSheet();
  }
}
function closePreview() {
  const p = pv;
  pv = null; test = null;
  if (!p) return;
  if (p.stream) p.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  if (p.meter) p.meter.close();
}
let top = 0, topT = 0;
function paintMeter(p) {
  const el = $('recMeter');
  if (!el) return;
  const w = RV.width(p), t = performance.now();
  if (w > top || t - topT > 1500) { top = w; topT = t; }
  el.firstChild.style.clipPath = `inset(0 ${100 - w}% 0 0)`;
  el.lastChild.style.left = Math.min(99, top) + '%';
}
function setNote(t) { note = t; const el = $('recNote'); if (el) el.textContent = t; }
function testBlock(b) {
  if (!test) return;
  test.peak = Math.max(test.peak, b.peakL, b.peakR);
  test.clip += b.clip;
  const left = Math.ceil((test.end - performance.now()) / 1000);
  if (left > 0) { setNote(`Listening, ${left} s: play your loudest chord`); return; }
  const at = test.peak > 0 ? db(test.peak) : -99, d = (at > -0.05 ? '0' : at.toFixed(0).replace('-', '−')) + ' dB', rate = pv && pv.set.sampleRate ? ', ' + pv.set.sampleRate.toLocaleString('en-US').replace(',', '\u00a0') + '\u00a0Hz' : '';
  setNote(at < -45 ? 'Almost no sound came in. Check that nothing covers the microphone.' : test.clip >= 8 ? 'Too loud, the sound breaks up. Move the phone away from the speakers.' : at > -1 ? `Just at the limit: loudest point ${d}. Move the phone a little away.` : `Good: loudest point ${d}, no clipping${rate}`);
  test = null;
}

export const recSheetHtml = () => { preview(); return RV.sheetHtml(sheetView()); };
const sheetView = () => ({ ...view(), can, metro: S.screen === 'song' && !!SC().metro, n: shown().length, note: note || NOTE, err });
export function recSheetLeave() { if (S.sheet !== 'rec') { closePreview(); err = ''; note = ''; } }
function paintRecSheet() { const el = $('recSheet'); if (el && S.sheet === 'rec') el.innerHTML = RV.sheetBody(sheetView()); }
function openSheet() { S.sheet = 'rec'; err = ''; note = ''; paintSheet(); }

async function allow() {
  err = '';
  try {
    const s = await openMic(media);
    s.getTracks().forEach((t) => t.stop());
    perm = 'granted';
    if (cfg.rec.mode === 'off') { cfg.rec.mode = 'man'; saveCfg(); }
  } catch (e) {
    if (micError(e) !== 'denied') err = (FAIL[micError(e)] || FAIL.failed).join('. ');
    else if (perm === 'denied') err = 'Still blocked.';
    else err = 'Not allowed. Tap Allow and choose "While using the app".';
  }
  await readPerm();
  changed();
  preview();
}

/* ---------- Settings ---------- */
const used = () => rows.reduce((a, r) => a + (r.bytes || 0), 0);
S.recSet = () => RV.settingsHtml({ can, mode: cfg.rec.mode, q: cfg.rec.q, raw: canRaw(MR), perm, diag, got: rows[0], n: shown().length, used: used() });
function paintSettings() { const el = $('recSet'); if (el) el.outerHTML = S.recSet(); }

/* ---------- the Recordings screen ---------- */
let play = null; // { id, audio, url }
export const recsBody = () => RV.vRecs(V.chip(S.midi), recsView());
const recsView = () => ({ rows: shown(), play: play && play.id, used: used(), free, ready: loaded });
function repaintRecs() { const el = $('recsBox'); if (S.screen === 'recs' && el) el.innerHTML = RV.recsHtml(recsView()); }
export function recsLeave(to) { if (to !== 'recs') stopPlay(); }

function stopPlay() {
  const p = play;
  if (!p) return;
  play = null;
  cancelAnimationFrame(p.raf);
  if (p.audio) { p.audio.onended = p.audio.onerror = null; p.audio.pause(); p.audio.removeAttribute('src'); URL.revokeObjectURL(p.url); }
  awake('play', false);
  repaintRecs();
}
async function playRow(id) {
  if (play && play.id === id) { stopPlay(); return; }
  stopPlay();
  if (state() !== 'idle') { say('<b>Recording is on</b><span class="meta">Stop it first: the microphone would record the playback</span>', [], true); return; }
  const row = rows.find((r) => r.id === id);
  if (!row) return;
  stopListen();
  const me = (play = { id });
  repaintRecs();
  const bad = () => { if (play === me) { stopPlay(); say('<b>This recording does not play</b><span class="meta">The file could not be read</span>', [], true); } };
  let blob = null;
  try { blob = await store.blob(id); } catch (_) { /* said below */ }
  if (play !== me) return;
  if (!blob) { bad(); return; }
  me.url = URL.createObjectURL(blob);
  const a = (me.audio = new Audio(me.url));
  a.onended = () => { if (play === me) stopPlay(); };
  a.onerror = bad;
  const paint = () => {
    if (play !== me) return;
    const ms = a.currentTime * 1000, el = document.querySelector(`[data-rec="${id}"]`);
    if (ms >= row.ms) { stopPlay(); return; } // the file can go on past the usable part (the app was away)
    if (el) { el.querySelector('.prg').style.transform = `scaleX(${ms / row.ms})`; const t = RV.clock(ms) + ' / ' + RV.clock(row.ms), l = el.querySelector('.len'); if (l.textContent !== t) l.textContent = t; }
    me.raf = requestAnimationFrame(paint);
  };
  try { await a.play(); } catch (_) { bad(); return; }
  if (play !== me) return;
  awake('play', true);
  paint();
}

// Deleting hides the recording; the sound goes only when the Undo line is gone (or at the next start of the app).
const UNDO = 12000;
function hideRow(id, text) {
  const row = rows.find((r) => r.id === id);
  if (!row) return;
  if (play && play.id === id) stopPlay();
  row.del = Date.now();
  store.patch(id, { del: row.del }).catch(() => {});
  repaintRecs();
  paintSettings();
  say(`<b>${text}</b><span class="meta">${RV.esc(row.name)}, ${RV.clock(row.ms)}</span>`, [['back', id, 'Bring back']], false, UNDO);
  setTimeout(() => { if (row.del) purge(row); }, UNDO + 1000);
}
async function purge(row) { try { await store.del(row.id); rows = rows.filter((r) => r !== row); repaintRecs(); paintSettings(); } catch (_) { /* the next start tries again */ } }

/* ---------- taps ---------- */
let holdTm = 0, held = false;
document.addEventListener('pointerdown', (e) => {
  held = false;
  if (e.target.closest && e.target.closest('.recb')) holdTm = setTimeout(() => { held = true; openSheet(); }, 500); // long press: always the sheet
});
for (const k of ['pointerup', 'pointercancel']) document.addEventListener(k, () => clearTimeout(holdTm));
document.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('.recb')) e.preventDefault(); });

export function recAct(x, v) {
  switch (x) {
    case 'mic':
      if (held) { held = false; return; }
      if (state() !== 'idle') R.stop(); else if (cfg.rec.mode !== 'man' || perm === 'denied') openSheet(); else start();
      break;
    case 'stop': if (R) R.stop(); break;
    case 'again': start(); break;
    case 'mode':
      cfg.rec.mode = v; saveCfg();
      if (v === 'off') recStop();
      changed();
      break;
    case 'q': cfg.rec.q = v; saveCfg(); paintSettings(); break;
    case 'allow': allow(); break;
    case 'test': test = { end: performance.now() + 5000, peak: 0, clip: 0 }; preview(); break;
    case 'metro': { hush(); const b = document.querySelector('#app [data-act="song-metro"]'); if (b && SC().metro) b.click(); else { SC().metro = false; saveCfg(); } paintRecSheet(); break; }
    case 'sheet': hush(); openSheet(); break;
    case 'settings': go('settings'); setTimeout(() => { const el = $('recSet'); if (el) el.scrollIntoView({ block: 'start' }); }, 50); break;
    case 'connect': hush(); go('connect'); break;
    case 'diag': diag = !diag; paintSettings(); break;
    case 'open': hush(); if (S.screen !== 'recs') go('recs'); if (!play || play.id !== v) playRow(v); break;
    case 'list': hush(); go('recs'); break;
    case 'play': playRow(v); break;
    case 'del': case 'undo': hideRow(v, x === 'undo' ? 'Recording removed' : 'Deleted'); break;
    case 'keep': hush(); break;
    case 'back': { hush(); const r = rows.find((q) => q.id === v); if (r) { delete r.del; store.patch(v, { del: 0 }).catch(() => {}); repaintRecs(); paintSettings(); } break; }
    default:
  }
}

/* ---------- the app goes away and comes back ---------- */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (R) R.hide(); closePreview(); return; }
  if (R) R.back();
  wake();
  if (S.sheet === 'rec') { paintRecSheet(); preview(); }
});
window.addEventListener('pagehide', () => { if (R) R.hide(); }); // the last piece still goes to the store; the next start closes the file

/* ---------- start of the app ---------- */
async function room() { try { const e = await navigator.storage.estimate(); free = e.quota ? e.quota - (e.usage || 0) : null; } catch (_) { free = null; } }

async function boot() {
  if (!can) { loaded = true; return; }
  store = await openAudio();
  R = createRecorder({ store, env: { media, MediaRecorder: MR, now: () => performance.now(), wall: () => Date.now(), estimate: () => navigator.storage.estimate(), lock: lockAll, meter }, on: { change: changed, level: onLevel, done, warn: (k, min) => say(`<b>Room for about ${min} more minute${min === 1 ? '' : 's'}</b><span class="meta">Recording goes on and saves itself before the end</span>`, [], true, 0) } });
  ST.recR = R; // the input hub gives it the keys, busyNow() asks it
  readPerm();
  if (!store) { loaded = true; return; }
  const cut = await R.recover().catch(() => []);
  const all = await store.list().catch(() => []);
  rows = all.filter((r) => r.state === 'ok').sort((a, b) => b.t - a.t);
  rows.filter((r) => r.del).forEach(purge);
  loaded = true;
  await room();
  repaintRecs();
  if (S.screen === 'settings') paintSettings();
  const real = cut.filter((r) => r.ms >= 1000);
  if (real.length === 1) say(`<b>Found a recording that was cut off</b><span class="meta">${RV.when(real[0].t)}, ${RV.clock(real[0].ms)} long. At most its last 2 seconds are lost.</span>`, [['keep', '', 'Keep'], ['del', real[0].id, 'Delete']], true, 0);
  else if (real.length) say(`<b>Found ${real.length} recordings that were cut off</b><span class="meta">They are in Recordings</span>`, [['list', '', 'Open']], true, 0);
}
export const booted = boot();
