// js/app/recording.js: the sound recorder in the app (audio stages 3 and 4): the microphone button in the top line, the
// Recording sheet, the line that says what happened, the Recordings screen and its playback, Auto (which try is recorded and
// kept, the take of the week, the limit) and lining up sound and keys. The recorder itself is js/rec/recorder.js,
// the store js/rec/audiostore.js, the rules js/rec/keep.js, the HTML js/recview.js. Rules: docs/RECORDING.md.
import * as V from '../views.js';
import * as RV from '../recview.js';
import * as E from '../engine/index.js';
import { ST } from './state.js';
import { $, S, cfg, saveCfg } from './store.js';
import { BUSY, inSes } from './today.js';
import { go, paintSheet, show } from './screens.js';
import { flowOn, SC, smode } from './songcore.js';
import { ladInfo } from './ladder.js';
import { stopListen } from './listen.js';
import { openAudio } from '../rec/audiostore.js';
import { canRaw, createRecorder, micError, openMic } from '../rec/recorder.js';
import { bytesOf, fullByHand, keepTry, lenOf, overLimit, starred, SYNC_V, syncField, timeOf, weekBest, weekN } from '../rec/keep.js';
import { TRY } from './tries.js';
import { copySoon, folderView, initLib, LIB_SHEETS, libAct, libBoot, libSheetHtml, recsBody, repaintRecs } from './reclib.js';
import { stopOld, takePlaying } from './takes.js';
import { closePlayer, initPlayer, openPick, openPlayer, paintPlayTop, PLAY_SHEETS, playAct, playerOpen, pausePlayer, playSheetHtml } from './recplayer.js';
import { closeCompare, compareAct, pauseCompare } from './reccompare.js';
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
let lock = null, dimSaid = false;
async function wake() {
  if (!need.size || lock || document.hidden || !navigator.wakeLock) return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!need.size || lock) { l.release().catch(() => {}); return; }
    lock = l;
    l.addEventListener('release', () => { if (lock === l) lock = null; });
  } catch (_) { if (need.has('rec') && !(R.auto() && dimSaid)) { dimSaid = true; say('<b>The screen may switch off</b><span class="meta">The phone refused to keep it on (battery saver?). Touch it now and then: the recording ends when it goes dark.</span>', [], true); } }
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
  if (list.length === 1) return list[0].song ? list[0].name : 'Drills, ' + list[0].name;
  return list[0].song && list.every((l) => l.song === list[0].song) ? list[0].title : 'Several drills';
}

/* ---------- the button ---------- */
const HERE = (s) => (BUSY.includes(s) || ['songs', 'practice'].includes(V.NAV_OF[s])) && !['recplay', 'reccmp'].includes(s);
const view = () => ({ st: state(), mode: cfg.rec.mode, perm, ms: R ? R.ms() : 0 });

// Puts the button into the top line of the open screen. Called after every show() and when the state changes.
// The row "Record this try" of the song screen's Options says what the microphone does
export const recLine = () => (!can ? 'This browser cannot record' : ['rec', 'tail'].includes(state()) ? 'Recording now' : cfg.rec.mode === 'auto' ? 'On by itself in Flow, Rhythm and Perform' : cfg.rec.mode === 'off' ? 'Recording is off' : 'Tap to start');

export function recMount() {
  document.querySelectorAll('.recb').forEach((b) => b.remove());
  const live = ['rec', 'saving', 'tail'].includes(state());
  autoSoon();
  if (!can || (!live && !HERE(S.screen))) return;
  if (live) noteLabel();
  const top = document.querySelector('#app .main .top');
  if (!top) { if (live) { $('app').insertAdjacentHTML('beforeend', RV.micButton(view())); $('app').lastElementChild.classList.add('float'); } return; }
  const last = top.querySelector('.chip[data-chip]') || top.querySelector('.ib[data-act="why"]') || top.querySelector('[data-act$="-pause"]');
  if (top.classList.contains('ftop') && top.closest('.lhead') && !live) return; // a lesson: "Record this try" in ⋯ or in the plan
  if (last) last.insertAdjacentHTML('beforebegin', RV.micButton(view())); else top.insertAdjacentHTML('beforeend', RV.micButton(view()));
}
let ticker = 0, was = 'idle';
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
  if (R.auto()) {
    const on = st === 'rec' || st === 'tail';
    if (on !== need.has('rec')) awake('rec', on);
    if (st === 'rec' && soft) hush(); // he plays again: the line about the try before is out of the way
    if (st === 'tail' && was !== 'tail' && R.keeps()) saySoft('Last notes fade out, 3 s more', [], 3500);
  }
  was = st;
  recMount();
  paintRecSheet();
  if (S.screen === 'settings') paintSettings();
}

/* ---------- one line that says what happened ---------- */
let sayTm = 0, sayWait = 0, soft = false; // soft: a line of Auto, gone with the first note of the next try
function saySoft(html, acts, ms) { say(html, acts, false, ms); soft = true; }
function say(html, acts = [], warn = false, ms = 9000) {
  let el = $('recSay');
  if (!el) { el = document.createElement('div'); el.id = 'recSay'; el.setAttribute('role', 'status'); el.addEventListener('click', (e) => { if (!e.target.closest('button')) hush(); }); document.body.appendChild(el); }
  soft = lostLine = false;
  el.className = warn ? 'warn' : '';
  el.innerHTML = `<div class="g">${html}</div>` + acts.map(([x, v, t]) => `<button class="btn" data-act="rec" data-x="${x}" data-v="${v}">${t}</button>`).join('');
  el.hidden = false;
  clearTimeout(sayTm);
  sayWait = document.hidden ? ms : 0; // said while the app was away: its time starts when he is back
  if (ms && !sayWait) sayTm = setTimeout(hush, ms);
}
function hush() { soft = lostLine = false; const el = $('recSay'); if (el) el.hidden = true; }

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
  if (R.auto()) await R.off();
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
export const recStop = () => (R && state() !== 'idle' ? R.off() : Promise.resolve(null));

const WHY = {
  mic: (t) => [`The phone took the microphone at ${t}`, 'A call or another app. Everything before it is saved.'],
  silent: (t) => [`The phone cut the sound at ${t}`, 'Everything before it is saved.'],
  hidden: (t) => [`Recording stopped at ${t}`, 'The app went to the background, the phone can mute the microphone there. Everything before it is saved.'],
  full: (t) => [`No room left: recording stopped at ${t}`, 'Everything before it is saved.'],
  store: (t) => [`Recording stopped at ${t}`, 'The phone could not save further. Everything before it is saved.'],
  stall: (t) => [`The phone stopped recording at ${t}`, 'Everything before it is saved.'],
};
WHY.self = WHY.stall;
async function done(row, why, lost, o = {}) {
  if (o.auto) { doneTry(row, why, lost, o); return; }
  awake('rec', false);
  if (!row) {
    say(lost ? '<b>The recording is not closed yet</b><span class="meta">What was stored comes back when you open the app next time</span>' : '<b>Nothing was recorded</b><span class="meta">No sound came from the phone</span>', [], true, 0);
    return;
  }
  const name = nameOf(labels);
  row = (await store.patch(row.id, { name, scr: labels.map((l) => l.name) }).catch(() => null)) || { ...row, name };
  rows.unshift(row);
  const wk = fullByHand(row) && fullTake(row);
  if (WHY[why]) { const [t, m] = WHY[why](RV.clock(row.ms)); say(`<b>${t}</b><span class="meta">${m}</span>`, [['again', '', 'Record on'], ['open', row.id, 'Play']], true, 0); } else say(`<b>Saved</b> · ${RV.clock(row.ms)}<span class="meta">${RV.esc(row.name)}${wk ? `. Best full take of week ${row.wk} so far` : ''}</span>`, [['open', row.id, 'Play'], ['share', row.id, 'Share'], ['undo', row.id, 'Undo']]);
  repaintRecs();
  limitCheck();
  lineUpSoon();
  copySoon(UNDO + 2000);
}

/* ---------- Auto: every song try by itself (audio stage 4) ---------- */
// Auto records a piece he performs: the Perform tab (Rhythm, Performance) and Flow. Learning is never recorded by itself,
// not in Explore, Practice, a lesson or Start Learning (Viktor 2026-12-26). Record now in the sheet works everywhere.
export function autoPlay() {
  const P = S.screen === 'song' && S.sp;
  if (!P || inSes(P) || P.gd || P.gflow || ladInfo()) return false;
  const m = smode();
  return m === 'rhythm' || m === 'perf' || flowOn();
}
const wantAuto = () => can && !!store && cfg.rec.mode === 'auto' && perm === 'granted' && !document.hidden && autoPlay() && V.midiOk(S.midi) && !play;
// a line of Auto about the try before would lie over the notes he is learning now
const quietHere = () => S.screen === 'song' && !autoPlay();
let lostLine = false; // "Auto waits" is on the screen
let autoTm = 0, autoAt = 0, autoErr = '', armedAt = 0;
function autoSoon() { clearTimeout(autoTm); autoTm = setTimeout(autoSync, 0); }
async function autoSync() {
  if (!R) return;
  if (soft && quietHere()) hush();
  if (!wantAuto()) { if (R.auto()) R.disarm(); return; }
  if (state() !== 'idle') { if (R.auto()) R.arm(); return; } // back in a song while the last try still rings: the microphone stays
  if (performance.now() < autoAt) return;
  closePreview();
  const res = await R.arm({ mode: 'auto', quality: cfg.rec.q });
  if (!res.err) { armedAt = performance.now(); if (lostLine) hush(); return; }
  if (res.err === 'quit' || res.err === 'running') return;
  autoAt = performance.now() + 10000;
  readPerm();
  if (autoErr === res.err) return; // said once, tried again quietly
  autoErr = res.err;
  const [t, m] = FAIL[res.err] || FAIL.failed;
  say(`<b>${t}</b><span class="meta">Auto does not record now. ${m}</span>`, res.err === 'denied' ? [['sheet', '', 'Open']] : [], true, 15000);
  lostLine = true;
}
setInterval(() => {
  if (cfg.rec.mode !== 'auto') return;
  if (autoErr && state() === 'armed' && performance.now() - armedAt > 10000) autoErr = '';
  autoSync(); // the piano was connected, a call is over
}, 2000);

let metroSaid = false, cutSaid = false;
function tryOn(P, t0, z0) {
  if (!R.auto() || !autoPlay()) return;
  R.tryOn(t0, { z0, row: () => { const l = label() || { name: 'Song' }; return { name: l.name, scr: [l.name], ...(l.song ? { song: l.song } : {}) }; }, keep: (x) => keepTry(x, cfg.rec) });
  if (SC().metro && !metroSaid) { metroSaid = true; setTimeout(() => say('<b>The microphone will hear the metronome</b>', [['metro', '', 'Turn off']], true), 0); }
}
// What the row of a recording keeps about a try: enough to find it in the archive and to show it without it.
// a and z (its place in the file, ms) come from the recorder: key row k of the try sounds at a + k[0].
function tryRow(P, e, z0) {
  const [from, to] = String(e.range).split('-').map(Number), s = P.song;
  return { id: e.id, song: s.base || s.id, ...(e.song !== (s.base || s.id) ? { pid: e.song } : {}), arr: e.arr, from, to, hands: e.hands, mode: e.mode, bpm: e.bpm, tempo: e.tempo, errs: e.errs || 0, n: P.notes.length, ...(e.win ? { win: e.win } : {}), ...(e.ab ? { end: e.end || 'stopped' } : {}), full: !e.ab && !e.win && !s.warm && !s.scale && from === 0 && to === E.bars(s).length, z0, z1: performance.now() };
}
function tryOff(P, e, z0) { if (R) R.tryOff(e && e.id ? tryRow(P, e, z0) : null); }

function doneTry(row, why, lost, o) {
  if (WHY[why]) cutSaid = true;
  if (!row) { say(lost ? '<b>The recording is not closed yet</b><span class="meta">What was stored comes back when you open the app next time</span>' : '<b>Nothing was recorded</b><span class="meta">No sound came from the phone</span>', [], true, 0); return; }
  rows.unshift(row);
  const cut = WHY[why] ? WHY[why](RV.clock(o.len)) : null, busy = state() === 'rec' || quietHere();
  if (!o.keep) {
    setTimeout(() => { if (row.del) purge(row); }, UNDO + 1000);
    const t = (row.tries || [])[0], k = cfg.rec.keep, less = k && o.len < k * 1000;
    const reason = !less ? 'Not a full piece' : t && t.end === 'restarted' ? `Restarted before ${k} s` : o.user || (t && t.end) ? `Stopped before ${k} s` : `Shorter than ${k} s`;
    if (cut) say(`<b>${cut[0]}</b><span class="meta">Not kept: ${reason.toLowerCase()}</span>`, [['keepit', row.id, 'Keep it']], true, UNDO);
    else if (!busy) saySoft(`<b>Not kept</b> · ${RV.clock(o.len)}<span class="meta">${reason}</span>`, [['keepit', row.id, 'Keep it']], UNDO);
    return;
  }
  const wk = weekTake(weekN(timeOf(row))) === row;
  if (cut) say(`<b>${cut[0]}</b><span class="meta">${cut[1]}</span>`, [['open', row.id, 'Play']], true, 0);
  else if (!busy) saySoft(`<b>Saved</b> · ${RV.clock(lenOf(row))}<span class="meta">${RV.esc(row.name)}${wk ? `. Best full take of week ${row.wk} so far` : ''}</span>`, [['open', row.id, 'Play'], ['share', row.id, 'Share'], ['undo', row.id, 'Undo']]);
  repaintRecs();
  limitCheck();
  lineUpSoon();
  copySoon(UNDO + 2000);
}
// The microphone went away in Auto. The file it cut has said so already.
function autoLost(why) {
  autoAt = performance.now() + 5000;
  awake('rec', false);
  if (!cutSaid && WHY[why] && autoErr !== why) { autoErr = why; say(`<b>${{ mic: 'The phone took the microphone', silent: 'The phone cut the sound', full: 'No room for recordings' }[why] || 'The phone stopped recording'}</b><span class="meta">Auto goes on by itself when it can</span>`, [], true, 0); lostLine = true; }
  cutSaid = false;
}
function lateTry(row) { const r = rows.find((q) => q.id === row.id); if (r) { r.tries = row.tries; repaintRecs(); } }

// The best full take of a week keeps a star of its own (wk) for good; a better one of the same week takes it over.
function weekTake(wk) {
  if (!cfg.rec.weekly) return null;
  const best = weekBest(rows, wk, cfg.mainSong || ''), cur = rows.find((r) => r.wk === wk && !r.del);
  if (best && best !== cur) { if (cur) mark(cur, { wk: 0 }); mark(best, { wk }); }
  return best;
}
// By hand he played a whole piece: it is a full take like those of Auto. true = the best of its week.
function fullTake(row) { mark(row, { full: 1 }); return weekTake(weekN(timeOf(row))) === row; }
function mark(row, f) { Object.assign(row, f); store.patch(row.id, f).catch(() => say('<b>Not saved</b><span class="meta">The phone could not write it</span>', [], true)); }

/* ---------- the limit ---------- */
let limSaid = false;
function limitCheck() {
  const over = cfg.rec.lim && used() > cfg.rec.lim * 1073741824;
  if (!over) return;
  const l = overLimit(shown(), cfg.rec.lim);
  if (cfg.rec.when === 'old' && l.length) { dropRows(l); say(`<b>${l.length} old recording${l.length === 1 ? '' : 's'} deleted</b><span class="meta">${cfg.rec.lim} GB is reached. Change it in Settings</span>`, [['settings', 'store', 'Settings']]); return; }
  if (limSaid) return;
  limSaid = true;
  say(`<b>${cfg.rec.lim} GB of recordings is reached</b><span class="meta">Recording goes on. Choose what to delete</span>`, [['limit', '', 'Choose']], true, 0);
}
function dropRows(l) { for (const r of l) { if (play && play.id === r.id) stopPlay(); r.del = Date.now(); store.patch(r.id, { del: r.del }).catch(() => {}); purge(r); } repaintRecs(); paintSettings(); }

/* ---------- sound and keys are lined up while nothing is played ---------- */
const LINE_MS = 600000; // the first ten minutes of a long one are enough
let lineTm = 0, lining = false, worker = null, workN = 0;
function lineUpSoon(ms = 2500) { clearTimeout(lineTm); lineTm = setTimeout(lineUp, ms); }
const strokes = (r) => (r.ev || []).filter((e) => e[1] >= 0 && e[2] > 0 && e[0] >= 0);
async function lineUp() {
  if (lining || !store) return;
  const row = shown().find((r) => !r.sync || r.sync.v < SYNC_V);
  if (!row) return;
  if (['rec', 'opening', 'saving', 'tail'].includes(state()) || (S.sp && S.sp.live) || play) { lineUpSoon(5000); return; }
  lining = true;
  let f;
  try { f = await lineRow(row); } catch (_) { f = { v: SYNC_V, off: null, why: 'error' }; }
  lining = false;
  row.sync = f;
  store.patch(row.id, { sync: f }).catch(() => {});
  if (diag) paintSettings();
  lineUpSoon(500);
}
async function lineRow(row) {
  const ev = strokes(row);
  if (ev.length < 8) return syncField({ total: ev.length, offset: null }, 0);
  const blob = await store.blob(row.id, LINE_MS);
  const a = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer());
  const pcm = a.getChannelData(0).slice(), end = Math.min(a.duration, row.ms / 1000), on = ev.map((e) => e[0] / 1000).filter((t) => t < end - 0.5);
  worker ??= new Worker(new URL('../rec/syncworker.js', import.meta.url), { type: 'module' });
  const n = ++workN;
  const y = await new Promise((ok, no) => {
    worker.onmessage = (e) => { if (e.data.n === n) ok(e.data.y); };
    worker.onerror = (e) => { worker = null; no(e); };
    worker.postMessage({ n, pcm, sr: a.sampleRate, on }, [pcm.buffer]);
  });
  if (!y) throw new Error('sync');
  return syncField(y, a.duration * 1000);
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
  if (pv || S.sheet !== 'rec' || document.hidden || state() !== 'idle' || perm !== 'granted' || wantAuto()) return;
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

export const recSheetHtml = () => { if (LIB_SHEETS.includes(S.sheet)) return libSheetHtml(); if (PLAY_SHEETS.includes(S.sheet)) return playSheetHtml(); if (S.sheet === 'reclim') { const l = overLimit(shown(), cfg.rec.lim); return RV.limitHtml({ lim: cfg.rec.lim, list: l, bytes: bytesOf(l) }); } preview(); return RV.sheetHtml(sheetView()); };
// why Auto does not listen now, although it is allowed to
const waits = () => (cfg.rec.mode !== 'auto' || perm !== 'granted' || state() !== 'idle' ? '' : !autoPlay() ? 'Auto does not record here<div class="meta">It listens only while you play a piece in Perform or Flow</div>' : !V.midiOk(S.midi) ? 'Auto waits for the piano<div class="meta">Connect it: a try starts with its first key</div>' : '');
// Auto, on a screen it does not record: the sheet offers one recording by hand
const byHand = () => cfg.rec.mode === 'auto' && state() === 'idle' && !autoPlay();
const sheetView = () => ({ ...view(), can, c: cfg.rec, wait: waits(), hand: byHand(), metro: S.screen === 'song' && !!SC().metro, n: shown().length, note: note || NOTE, err });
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
const used = () => bytesOf(rows);
const setView = () => ({ can, c: cfg.rec, mode: cfg.rec.mode, q: cfg.rec.q, raw: canRaw(MR), perm, diag, got: shown()[0], n: shown().length, used: used(), folder: folderView() });
S.recSet = () => RV.settingsHtml(setView());
S.recSet2 = () => RV.storageHtml(setView());
function paintSettings() { for (const [id, f] of [['recSet', S.recSet], ['recSet2', S.recSet2]]) { const el = $(id); if (el) el.outerHTML = f(); } }

/* ---------- the Recordings screen ---------- */
let play = null; // { id, audio, url }
export { recsBody };
export function recsLeave(to) {
  if (to !== 'recplay') closePlayer();
  if (to !== 'reccmp') closeCompare();
  if (to !== 'recs') { stopPlay(); if (S.screen === 'recs' && takePlaying()) stopOld(); }
}
// Before the player or the comparison sounds: nothing else plays and the microphone is not recording.
async function canPlay() {
  stopPlay();
  if (takePlaying()) stopOld();
  if (R && R.auto()) await R.off(); // the last notes of a try still rang
  if (state() !== 'idle') { say('<b>Recording is on</b><span class="meta">Stop it first: the microphone would record the playback</span>', [], true); return false; }
  stopListen();
  return true;
}

function stopPlay() {
  pausePlayer();
  pauseCompare();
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
  if (takePlaying()) stopOld();
  if (R.auto()) await R.off(); // the last notes of a try still rang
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
  const a = (me.audio = new Audio(me.url)), from = row.from || 0, len = RV.clock(lenOf(row));
  if (from) a.currentTime = from / 1000;
  a.onended = () => { if (play === me) stopPlay(); };
  a.onerror = bad;
  const paint = () => {
    if (play !== me) return;
    const ms = a.currentTime * 1000, el = document.querySelector(`[data-rec="${id}"]`);
    if (ms >= row.ms) { stopPlay(); return; } // the file can go on past the usable part (the app was away)
    if (el) { el.querySelector('.prg').style.transform = `scaleX(${Math.max(0, ms - from) / lenOf(row)})`; const t = RV.clock(ms - from) + ' / ' + len, l = el.querySelector('.len'); if (l.textContent !== t) l.textContent = t; }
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
  if ((S.screen === 'recplay' && S.recPl === id && playerOpen()) || (S.screen === 'reccmp' && (S.recCmp || []).includes(id))) go('recs');
  row.del = Date.now();
  store.patch(id, { del: row.del }).catch(() => {});
  if (row.wk) weekTake(row.wk);
  repaintRecs();
  paintSettings();
  say(`<b>${text}</b><span class="meta">${RV.esc(row.name)}, ${RV.clock(lenOf(row))}</span>`, [['back', id, 'Bring back']], false, UNDO);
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
  if (x === 'popen') { if (PLAY_SHEETS.includes(S.sheet) || LIB_SHEETS.includes(S.sheet)) { S.sheet = null; paintSheet(); } openPlayer(v); return; }
  if (x === 'cmpw') { openPick(v); return; }
  if (compareAct(x, v) || playAct(x, v) || libAct(x, v)) return;
  switch (x) {
    case 'mic':
      if (held) { held = false; return; }
      if (['rec', 'tail', 'saving'].includes(state())) R.stop(); else if (cfg.rec.mode !== 'man' || perm === 'denied') openSheet(); else start();
      break;
    case 'stop': if (R) R.stop(); break;
    case 'again': start(); break;
    case 'mode':
      if (v === cfg.rec.mode) break;
      cfg.rec.mode = v; saveCfg();
      autoAt = 0; autoErr = '';
      if (lostLine) hush();
      if (v === 'off' || R.auto() || v === 'auto') recStop().then(() => { if (S.sheet === 'rec') preview(); }); // what runs is closed the way its mode does it
      changed();
      break;
    case 'keep': case 'lim': cfg.rec[x] = +v; saveCfg(); paintSettings(); break;
    case 'when': cfg.rec.when = v; saveCfg(); paintSettings(); break;
    case 'tog': cfg.rec[v] = !cfg.rec[v]; saveCfg(); paintSettings(); break;
    case 'star': {
      const r = rows.find((q) => q.id === v);
      if (!r) break;
      mark(r, starred(r) ? { star: 0, wk: 0, off: 1 } : { star: 1, off: 0 });
      repaintRecs();
      break;
    }
    case 'keepit': { const r = rows.find((q) => q.id === v); if (r) { copySoon(UNDO); mark(r, { del: 0 }); say(`<b>Kept</b> · ${RV.clock(lenOf(r))}<span class="meta">${RV.esc(r.name)}</span>`, [['open', v, 'Play']]); repaintRecs(); lineUpSoon(); } break; }
    case 'limit': hush(); S.sheet = 'reclim'; paintSheet(); break;
    case 'limgo': { const l = overLimit(shown(), cfg.rec.lim); S.sheet = null; paintSheet(); dropRows(l); limSaid = false; say(`<b>${l.length} deleted</b>`); break; }
    case 'q': cfg.rec.q = v; saveCfg(); paintSettings(); break;
    case 'allow': allow(); break;
    case 'test': test = { end: performance.now() + 5000, peak: 0, clip: 0 }; preview(); break;
    case 'metro': { hush(); const b = document.querySelector('#app [data-act="song-metro"]'); if (b && SC().metro) b.click(); else { SC().metro = false; saveCfg(); } paintRecSheet(); break; }
    case 'sheet': hush(); openSheet(); break;
    case 'settings': if (LIB_SHEETS.includes(S.sheet) || S.sheet === 'reclim') { S.sheet = null; paintSheet(); } go('settings'); setTimeout(() => { const el = $(v === 'store' ? 'recSet2' : 'recSet'); if (el) el.scrollIntoView({ block: 'start' }); }, 50); break;
    case 'connect': hush(); go('connect'); break;
    case 'diag': diag = !diag; paintSettings(); break;
    case 'open': hush(); if (S.screen !== 'recs') go('recs'); if (!play || play.id !== v) playRow(v); break;
    case 'list': hush(); go('recs'); break;
    case 'play': playRow(v); break;
    case 'del': case 'undo': if (LIB_SHEETS.includes(S.sheet)) { S.sheet = null; paintSheet(); } hideRow(v, x === 'undo' ? 'Recording removed' : 'Deleted'); break;
    case 'ok': hush(); break;
    case 'back': { hush(); const r = rows.find((q) => q.id === v); if (r) { delete r.del; store.patch(v, { del: 0 }).catch(() => {}); if (r.full) weekTake(weekN(timeOf(r))); repaintRecs(); paintSettings(); } break; }
    default:
  }
}

/* ---------- the app goes away and comes back ---------- */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (R) { R.hide(); if (state() === 'opening' && R.auto()) R.disarm(); } closePreview(); return; }
  if (R) R.back();
  if (sayWait) { clearTimeout(sayTm); sayTm = setTimeout(hush, sayWait); sayWait = 0; }
  autoAt = 0;
  autoSoon();
  wake();
  if (S.sheet === 'rec') { paintRecSheet(); preview(); }
});
window.addEventListener('pagehide', () => { if (R) R.hide(); }); // the last piece still goes to the store; the next start closes the file

/* ---------- start of the app ---------- */
async function room() { try { const e = await navigator.storage.estimate(); free = e.quota ? e.quota - (e.usage || 0) : null; } catch (_) { free = null; } }

async function boot() {
  initLib({ rows: shown, all: () => rows, store: () => store, say, hush, mark, canPlay, stopPlay, paintSettings, undo: UNDO, used, free: () => free, ready: () => loaded, playing: () => play && play.id, paintPlayer: paintPlayTop, busy: () => ['rec', 'opening', 'saving', 'tail'].includes(state()) || !!(S.sp && S.sp.live) });
  initPlayer({ rows: shown, ready: () => loaded, say, hush, mark, canPlay, paintPlayer: paintPlayTop, awake: (on) => awake('play', on) });
  if (!can) { loaded = true; return; }
  store = await openAudio();
  R = createRecorder({ store, env: { media, MediaRecorder: MR, now: () => performance.now(), wall: () => Date.now(), estimate: () => navigator.storage.estimate(), lock: lockAll, meter }, on: { change: changed, level: (b) => { onLevel(b); testBlock(b); }, done, lost: autoLost, row: lateTry, warn: (k, min) => say(`<b>Room for about ${min} more minute${min === 1 ? '' : 's'}</b><span class="meta">Recording goes on and saves itself before the end</span>`, [['settings', 'store', 'Storage']], true, 0) } });
  ST.recR = R; // the input hub gives it the keys, busyNow() asks it
  readPerm();
  if (!store) { loaded = true; return; }
  TRY.on = tryOn; TRY.off = tryOff;
  const cut = await R.recover().catch(() => []);
  const all = await store.list().catch(() => []);
  rows = all.filter((r) => r.state === 'ok').sort((a, b) => b.t - a.t);
  rows.filter((r) => r.del).forEach(purge);
  shown().filter(fullByHand).forEach(fullTake); // recorded by hand before 0.96.1
  loaded = true;
  await room();
  autoSoon();
  lineUpSoon(8000); // those without an answer yet, also from before 0.94.0
  repaintRecs();
  if (S.screen === 'settings') paintSettings();
  libBoot().catch(() => {});
  const real = cut.filter((r) => r.ms >= 1000);
  if (real.length === 1) say(`<b>Found a recording that was cut off</b><span class="meta">${RV.when(timeOf(real[0]))}, ${RV.clock(lenOf(real[0]))} long. At most its last 2 seconds are lost.</span>`, [['ok', '', 'Keep'], ['del', real[0].id, 'Delete']], true, 0);
  else if (real.length) say(`<b>Found ${real.length} recordings that were cut off</b><span class="meta">They are in Recordings</span>`, [['list', '', 'Open']], true, 0);
}
export const booted = boot();
