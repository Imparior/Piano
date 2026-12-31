// js/app/rtrainer.js: the Rhythm Trainer in Songs (Rhythm Trainer plan, stage W2-D, 0.67.0): the stage chips, the rhythm
// lane under the staff and the first three stages, Listen, See and Tap. Along, Guided and Alone (stage E) are the Rhythm run
// of rhythmmode.js; Guided is the old Rhythm run as it was, and the default.
//
// Listen: the app plays the bars with the click and the count, round and round until Stop; both hands, right or left; notes
//   light on the lane, the staff and the screen piano. Nothing is judged.
// See: the lane large and still. Tap a beat column to hear that beat (its notes and its click), tap a note bar to hear the
//   note for its whole length, drag to move the cursor, Play / Pause from the cursor.
// Tap: any one key (the piano, the screen keys, the pad); pitch does not matter. Beats (every click), Right rhythm, Left
//   rhythm, Both (both hands' onsets in one line, a chord is one tap). Count-in, click and subdivision on. Each tap leaves a
//   mark under the lane, early left of its line and late right; after the run the fair judge (rjudge.js, pitch cost 0) says
//   how many were on time, the tendency, and a slip as one event.
// All sound is on the one clock (transport.js): one job at a time, so a trainer job and a run never overlap.
import { inSes } from './today.js';
import * as E from '../engine/index.js';
import * as RV from '../rtview.js';
import * as SV from '../songview.js';
import { $, S, cfg, saveCfg, saveData } from './store.js';
import { ST } from './state.js';
import * as TR from './transport.js';
import { SC, armed, latMs, pidOf, running, sbars, smode, songBpm, sview, tid, winA } from './songcore.js';
import { audio, stopListen } from './listen.js';
import { paintSong } from './songpaint.js';
import { show } from './screens.js';
import { startRun } from './songrun.js';
import { openMetro } from './metrosheet.js';

const EPS = 1e-6;

// ---------- stage ----------
// Remembered per piece and bars (cfg.song.rst); a lesson or a Guided Learning block opens on Guided (its run is the block's).
const rstKey = (P) => tid(P.song) + ':' + P.from + '-' + P.to;
// the key of this range's trainer data (ST.data.rt): piece, bars and hands
export const rtKeyOf = (P = S.sp) => rstKey(P) + ':' + P.hands;

export function rstOf(P = S.sp) {
  if (!P) return 'guided';
  const k = rstKey(P);
  // a Rhythm block of Guided Practice opens on its own step (W3-F)
  if (P.rstK !== k) { P.rstK = k; P.rst = P.o && P.o.rtst ? P.o.rtst : inSes(P) || P.o ? 'guided' : (cfg.song.rst || {})[k] || 'guided'; }
  return RV.RT_IDS.includes(P.rst) ? P.rst : 'guided';
}
// the stage runs here (Listen, See, Tap) and not as a Rhythm run
export const rtOwns = (P = S.sp) => !!P && smode() === 'rhythm' && RV.RT_OWN.includes(rstOf(P));

// The suggested stage (a dot on its chip, never forced): Listen until the bars were heard once, then Tap until one clean
// Tap run, then Along until one try with the app, then With click (0.105.0: Along is the next tab, as in the mockup).
export function rtSuggest(P = S.sp) {
  const d = rtData(P);
  if (!d.l) return 'listen';
  if (!d.tok) return 'tap';
  return ranAlong(P) ? 'guided' : 'along';
}
let along = { k: '', v: false };
function ranAlong(P) {
  const log = (ST.prog && ST.prog.log) || [], k = rtKeyOf(P) + ':' + log.length;
  if (along.k !== k) along = { k, v: log.some((e) => e && e.ts && e.ts.s === 'along' && e.song === pidOf(P) && e.range === E.rangeKey(P.from, P.to) && e.hands === P.hands && !e.ab) };
  return along.v;
}
function rtData(P) {
  const all = ST.data.rt || {};
  return all[rtKeyOf(P)] || {};
}
function rtCount(P, k, add = 1) {
  const all = ST.data.rt || (ST.data.rt = {}), key = rtKeyOf(P), d = all[key] || (all[key] = {});
  d[k] = (d[k] || 0) + add;
  d.last = Date.now();
  saveData();
}

export function setRst(v) {
  const P = S.sp;
  if (!P || !RV.RT_IDS.includes(v)) return;
  rtStop();
  rstOf(P);
  P.rst = v;
  if (!(inSes(P) || P.o)) { (cfg.song.rst || (cfg.song.rst = {}))[rstKey(P)] = v; saveCfg(); }
  P.rtTap = null; P.rtFb = ''; P.rtFbc = ''; P.rtSeen = '';
  show('song');
}

// What the song screen needs to draw the trainer (screens.js → songview.js vSong x.rt)
export function rtInfo(P = S.sp) {
  if (!P || smode() !== 'rhythm') return null;
  const st = rstOf(P), own = RV.RT_OWN.includes(st);
  const lh = P.hands === 'B' ? cfg.song.rlh || 'B' : P.hands;
  const tm = tapMode(P);
  return { st, own, on: !(P.o && !P.o.rtst) && !inSes(P) && !P.drill && !P.join, sug: rtSuggest(P), lane: laneOn(P), main: own ? mainLabel(P, st) : null,
    line: own ? RV.rtLine({ st, bars: SV.barsText(P.from, P.to).toLowerCase(), lh, tap: tm, hands: P.hands }) : '', pad: st === 'tap' };
}
const mainLabel = (P, st) => { const on = !!P.rtJob && TR.running(P.rtJob.J); if (st === 'see') return on && P.rtJob.kind === 'see' ? 'Pause' : 'Play'; return on && P.rtJob.kind === st ? 'Stop' : st === 'listen' ? 'Listen' : P.rtTap && P.rtTap.res ? 'Again' : 'Start'; };

// the lane shows in every stage of the trainer; in Along / Guided / Alone it can be hidden (cfg.song.rlane false, or an
// Alone help switched off by stage E: S.sp.rtHide.lane)
export function laneOn(P = S.sp) {
  if (!P || smode() !== 'rhythm') return false;
  if (rtOwns(P)) return true;
  return cfg.song.rlane !== false && !(P.rtHide && P.rtHide.lane);
}

function tapMode(P) {
  const v = cfg.song.rtap || 'both';
  if ((v === 'R' || v === 'L') && P.hands !== 'B' && P.hands !== v) return 'both';
  return ['beats', 'R', 'L', 'both'].includes(v) ? v : 'both';
}

// ---------- jobs ----------
const viaMidi = () => !!(S.midi.outputId && S.midi.outputs.find((x) => x.id === S.midi.outputId && x.connected));
const mpbOf = (P) => 60000 / songBpm(P.song); // ms per quarter
const endOf = (P, bs) => (P.win ? P.win[1] : P.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[P.to].t);
const subSet = () => (cfg.metro && cfg.metro.sub) ?? 'auto';
const alive = (P) => () => S.sp === P && S.screen === 'song' && smode() === 'rhythm';

function begin(P, kind, o, extra = {}) {
  rtStop(true);
  stopListen();
  if (running(P) || armed(P)) startRun();
  try { audio(); } catch (_) { /* no sound out of the phone: MIDI may still play */ }
  if (!ST.actx) { P.rtFb = 'No sound output available.'; P.rtFbc = 'warn'; paintSong(); return null; }
  const J = TR.play({ alive: alive(P), ...o });
  P.rtJob = { kind, J, beat: null, raf: 0, ...extra };
  P.rtJob.raf = requestAnimationFrame(frame);
  return P.rtJob;
}

export function rtStop(quiet = false) {
  const P = S.sp;
  if (!P || !P.rtJob) return;
  const R = P.rtJob;
  P.rtJob = null;
  cancelAnimationFrame(R.raf);
  const through = !TR.running(R.J); // the job ended by itself: a Listen that played the bars through (Guided Practice Rhythm block, W3-F)
  if (TR.running(R.J)) TR.stop(R.J);
  if (R.kind === 'listen' && P.rtOnce && through && ST.gdRt) ST.gdRt({ kind: 'listen', ok: true });
  P.playT = null; P.cinBeat = null;
  if (R.kind === 'tap') tapEnd(P, R);
  if (R.kind === 'see') P.rtSeek = R.beat != null ? R.beat : P.rtSeek;
  if (!quiet) paintSong();
}

function frame() {
  const P = S.sp, R = P && P.rtJob;
  if (!R) return;
  const now = performance.now() - latMs().ms; // the sound reaches him `lat` ms after it is scheduled: draw it then
  const b = TR.running(R.J) ? TR.songBeatAt(R.J, now) : null;
  if (!TR.running(R.J) || (R.until != null && b != null && b >= R.until - EPS) || (R.kind === 'tap' && b != null && b >= R.end + 0.6)) { rtStop(); return; }
  R.beat = b;
  R.ub = TR.beatAt(R.J, now);
  P.playT = b;
  P.cinBeat = b == null ? R.ub : null;
  paintSong();
  R.raf = requestAnimationFrame(frame);
}

// Listen: round and round until Stop, with the click and the count-in
function listen(P) {
  const bs = sbars(), mpb = mpbOf(P), lh = P.hands === 'B' ? cfg.song.rlh || 'B' : P.hands;
  const notes = E.winNotes(E.sliceNotes(P.song, P.from, P.to, lh, bs), P.win);
  if (!notes.length) { P.rtFb = 'No ' + SV.HAND_LABEL[lh] + ' notes in these bars.'; P.rtFbc = 'warn'; paintSong(); return; }
  const t0 = winA(P), mid = t0 > bs[P.from].t + EPS;
  begin(P, 'listen', { bs, from: P.from, to: P.to, start: t0, end: endOf(P, bs), loop: !P.rtOnce, mpb, notes, out: viaMidi() ? 'midi' : 'phone', cin: mid ? 0 : 'auto', sub: TR.subOf(notes, bs[P.from], mpb), click: () => true, lead: 80 }, { lh });
  rtCount(P, 'l');
  P.rtFb = 'Count along: ' + countLine(bs[P.from], laneSubOf(P)) + '.'; P.rtFbc = ''; P.rtSeen = 'listen';
  paintSong();
}
const countLine = (bar, sub) => E.barClicks(bar, sub).map((c) => RV.countLabel(c)).filter(Boolean).join(' ');

// See: Play / Pause from the cursor; the whole bars loop until Pause
function seePlay(P) {
  const bs = sbars(), mpb = mpbOf(P);
  const notes = E.winNotes(E.sliceNotes(P.song, P.from, P.to, P.hands, bs), P.win);
  const a = winA(P), z = endOf(P, bs);
  let at = P.rtSeek != null && P.rtSeek >= a - EPS && P.rtSeek < z - 0.05 ? P.rtSeek : a;
  begin(P, 'see', { bs, from: P.from, to: P.to, start: at, end: z, loop: true, mpb, notes, out: viaMidi() ? 'midi' : 'phone', cin: 0, sub: TR.subOf(notes, bs[P.from], mpb), click: () => true, lead: 60 });
  rtCount(P, 's');
  P.rtSeen = 'see';
}

// one beat of See: its notes and its click (notes that started before it and still sound are not played again)
function hearBeat(P, beat) {
  const bs = sbars(), i = barIdx(bs, beat), B = bs[i], M = E.metreOf(B), mpb = mpbOf(P);
  const k = Math.floor((beat - B.t) / M.unit + EPS), a = B.t + k * M.unit, z = Math.min(B.t + B.len, a + M.unit);
  const notes = E.sliceNotes(P.song, P.from, P.to, P.hands, bs).filter((n) => n.t >= a - EPS && n.t < z - EPS);
  P.rtSeek = a;
  begin(P, 'beat', { bs, from: P.from, to: P.to, start: a, end: z, loop: false, mpb, notes, out: viaMidi() ? 'midi' : 'phone', cin: 0, sub: laneSubOf(P), click: () => true, lead: 40 }, { until: Math.max(z, ...notes.map((n) => n.t + n.d)) });
}
function hearNote(P, n) {
  const bs = sbars(), mpb = mpbOf(P);
  begin(P, 'note', { bs, from: P.from, to: P.to, start: n.t, end: n.t + 0.01, loop: false, mpb, notes: [n], out: viaMidi() ? 'midi' : 'phone', cin: 0, sub: 1, click: () => false, lead: 30 }, { until: n.t + n.d, only: n });
}
const barIdx = (bs, beat) => { let i = 0; while (i + 1 < bs.length && bs[i + 1].t <= beat + EPS) i++; return i; };

// ---------- Tap ----------
function tapStart(P) {
  const bs = sbars(), mpb = mpbOf(P), mode = tapMode(P);
  const targets = RV.tapTargets(P.song, bs, P.from, P.to, P.win, P.hands, mode);
  if (!targets.length) { P.rtFb = 'Nothing to tap in these bars with this choice.'; P.rtFbc = 'warn'; paintSong(); return; }
  const notes = E.sliceNotes(P.song, P.from, P.to, P.hands, bs);
  const t0 = winA(P), mid = t0 > bs[P.from].t + EPS, end = endOf(P, bs);
  const sub = subSet() === 'off' ? 1 : Math.max(TR.subOf(notes, bs[P.from], mpb), laneSubOf(P));
  const R = begin(P, 'tap', { bs, from: P.from, to: P.to, start: t0, end, loop: false, mpb, notes: [], metroOnly: true, cin: mid ? 0 : 'auto', sub, click: () => true, lead: 150, onLost: tapLost }, { targets, taps: [], mode, mpb, end, b0: bs[P.from].t, lat: E.runLatency(cfg.lat, 'phone', S.latGuess) });
  if (!R) return;
  P.rtTap = { mode, marks: [], res: null, live: true };
  P.rtFb = 'One bar of clicks, then tap ' + (mode === 'beats' ? 'every click' : mode === 'both' ? 'the rhythm of both hands' : 'the ' + (mode === 'R' ? 'right' : 'left') + ' hand rhythm') + '.';
  P.rtFbc = '';
  paintSong();
}

// a key (any pitch) or the pad: placed on the nearest onset to tap; a key before the count-in ends is not a tap
export function tapNow(t = performance.now(), m = 60, fromPad = false) {
  const P = S.sp;
  if (!P || rstOf(P) !== 'tap' || smode() !== 'rhythm') return;
  const R = P.rtJob;
  if (!R || R.kind !== 'tap' || !TR.running(R.J)) {
    // a key starts the run when none is on; not the late taps of a run that just ended (1.5 s)
    if ((!R || R.kind !== 'tap') && (fromPad || performance.now() - (P.rtTapEnd || 0) > 1500)) tapStart(P);
    return;
  }
  const tt = t - R.lat, ub = TR.beatAt(R.J, tt), beat = R.b0 + ub;
  if (ub < -0.25 && beat < R.targets[0] - 1) return; // the count-in
  R.taps.push({ t: tt, m });
  let best = R.targets[0];
  for (const x of R.targets) if (Math.abs(x - beat) < Math.abs(best - beat)) best = x;
  const exp = R.J.perf(R.J.map.timeOf(best - R.b0)), ms = Math.round(tt - exp);
  const win = Math.max(E.RJ.okMin, E.RJ.ok * R.mpb);
  P.rtTap.marks.push({ t: best, ms, ok: Math.abs(ms) <= win });
  P.rtTap.last = { ms, ok: Math.abs(ms) <= win, at: performance.now() };
  const pad = $('rtpad');
  if (pad) { pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 90); pad.textContent = (Math.abs(ms) <= win ? 'In time' : ms < 0 ? 'Early' : 'Late') + ', ' + Math.abs(ms) + ' ms'; }
  ST.rtMarkK = '';
}

// the run is over: the judge reads the taps against the onsets (pitch cost 0), marks become its verdicts
// the sound stopped and came back during a Tap (0.70.0, P0): its taps so far were on the old clock; dropped with a line
function tapLost(J) {
  const P = S.sp, R = P && P.rtJob;
  if (!R || R.J !== J) return;
  if (P.rtTap) P.rtTap.live = false;
  rtStop(true);
  P.rtFb = 'The sound was paused (screen off or another app), so this tap try is not counted. Press Start again.';
  P.rtFbc = 'warn';
  paintSong();
}

function tapEnd(P, R) {
  if (!P.rtTap || !P.rtTap.live) return;
  P.rtTap.live = false;
  P.rtTapEnd = performance.now();
  if (!R.taps.length) { P.rtFb = 'No taps. Press Start (or any key) and tap after the count-in.'; P.rtFbc = 'warn'; ST.rtMarkK = ''; return; }
  const bs = sbars();
  const j = E.judgeRun({ notes: R.targets.map((t) => ({ t, d: 0.25, m: 60, h: 'R' })), keys: R.taps.map((x) => ({ t: x.t, m: 60 })), beatMs: R.mpb, fromBeat: R.b0, t0: R.J.t0, tap: true, clock: true, bars: bs });
  j.extraN = Math.max(0, groupCount(R.taps, Math.max(E.RJ.groupMin, E.RJ.group * R.mpb)) - j.numbers.rhy.played);
  // the tendency against the click (the judge's own is against his running phase): median offset of the taps on their onset
  const ds = j.onsets.filter((o) => o.v !== 'miss' && o.v !== 'hitch' && o.d != null).map((o) => o.d).sort((a, b) => a - b);
  j.dMed = ds.length >= 3 ? ds[Math.floor(ds.length / 2)] : null;
  const win = j.numbers.okWin;
  P.rtTap.res = j;
  P.rtTap.marks = j.onsets.map((o) => (o.v === 'miss' ? { t: o.t, miss: true } : { t: o.t, ms: o.d, ok: o.v === 'ok' || Math.abs(o.d) <= win, hitch: o.v === 'hitch' }));
  ST.rtMarkK = '';
  const pass = !!j.passRhythm;
  P.rtFb = RV.tapResult(j);
  P.rtFbc = pass ? 'ok' : '';
  rtCount(P, 't');
  if (pass) rtCount(P, 'tok');
  if (ST.gdRt) ST.gdRt({ kind: 'tap', ok: pass });
  const N = j.numbers, log = ST.data.rtap || (ST.data.rtap = []);
  log.push({ at: Date.now(), song: tid(P.song), from: P.from, to: P.to, hands: P.hands, mode: R.mode, bpm: Math.round(60000 / R.mpb), n: N.rhy.total, on: N.rhy.on, miss: N.rhy.total - N.rhy.played, extra: j.extraN, ms: j.dMed, hitches: N.hitches, pass });
  if (log.length > 60) log.splice(0, log.length - 60);
  saveData();
}
const groupCount = (taps, g) => { let n = 0, last = -1e9; for (const x of taps.slice().sort((a, b) => a.t - b.t)) { if (x.t - last > g) n++; last = x.t; } return n; };

// ---------- keys and actions ----------
// A key while Listen / See / Tap is on screen: in Tap it is a tap (key down only); elsewhere it only sounds on the piano.
export function rtKey(m, on, t) {
  if (!on) return;
  if (rstOf() === 'tap') tapNow(t, m);
}

export function rtAct(x, v) {
  const P = S.sp;
  if (!P) return;
  if (x === 'stage') { setRst(v); return; }
  if (x === 'go') {
    const st = rstOf(P), R = P.rtJob;
    if (R && TR.running(R.J) && (R.kind === st || (st === 'see' && (R.kind === 'beat' || R.kind === 'note')))) { rtStop(); return; }
    if (st === 'listen') listen(P);
    else if (st === 'see') seePlay(P);
    else if (st === 'tap') tapStart(P);
    return;
  }
  if (x === 'lh') { cfg.song.rlh = v; saveCfg(); if (P.rtJob && P.rtJob.kind === 'listen') listen(P); else show('song'); return; }
  if (x === 'tm') { cfg.song.rtap = v; saveCfg(); rtStop(true); P.rtTap = null; P.rtFb = ''; show('song'); return; }
  if (x === 'mix') openMetro(); // volumes live in the metronome sheet (stage C): one place for click, voice and hands
}


// The pad: pointerdown (not click) so the tap is timed when the finger lands
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest && e.target.closest('[data-rtpad]');
  if (!b) return;
  e.preventDefault();
  tapNow(performance.now(), 60, true);
}, true);

// See: tap a beat or a note to hear it, drag to move the cursor
let drag = null;
document.addEventListener('pointerdown', (e) => {
  const svg = e.target.closest && e.target.closest('#rtlane svg.lane');
  const P = S.sp;
  if (!svg || !P || rstOf(P) !== 'see' || !ST.rtM) return;
  drag = { x: e.clientX, y: e.clientY, moved: false, svg, note: e.target.closest('.lnb') };
});
document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
  const P = S.sp;
  if (!drag.moved) { drag.moved = true; if (P.rtJob) rtStop(true); }
  P.rtSeek = beatOfPointer(drag.svg, e);
  paintSong();
});
document.addEventListener('pointerup', (e) => {
  const d = drag;
  drag = null;
  const P = S.sp;
  if (!d || !P || d.moved) return;
  if (d.note) { const n = ST.rtM.notes[+d.note.dataset.ln]; if (n) { hearNote(P, n); return; } }
  hearBeat(P, beatOfPointer(d.svg, e));
});
document.addEventListener('pointercancel', () => { drag = null; });
function beatOfPointer(svg, e) {
  const r = svg.getBoundingClientRect(), M = ST.rtM, k = M.W / Math.max(1, r.width);
  return M.beatAt((e.clientX - r.left) * k, (e.clientY - r.top) * k);
}

// ---------- the one lane under the staff (0.105.0): a block per thing to play, the count under it ----------
// Staff view: the lane is part of the staff (staffview.js o.lane). See, Timeline and Blank keep the lane below them (#rtlane).
export const laneInStaff = (P = S.sp) => laneOn(P) && rstOf(P) !== 'see' && sview() === 'staff';
const k48 = (t) => Math.round(t * 48);
let laneC = { k: '', v: null };
export function laneOf(P) {
  if (!laneInStaff(P)) return null;
  const st = rstOf(P), bs = sbars(), sub = laneSubOf(P), tm = st === 'tap' ? tapMode(P) : '';
  const k = [P.song.id, P.from, P.to, P.hands, P.win ? P.win.join('-') : '', tm, sub, ST.fpRev].join('|');
  if (laneC.k === k) return laneC.v;
  const notes = E.winNotes(E.sliceNotes(P.song, P.from, P.to, P.hands, bs), P.win), end = endOf(P, bs);
  const len = new Map();
  for (const n of notes) len.set(k48(n.t), Math.max(len.get(k48(n.t)) || 0, n.d));
  const ts = tm ? RV.tapTargets(P.song, bs, P.from, P.to, P.win, P.hands, tm) : [...len.keys()].sort((a, b) => a - b).map((x) => x / 48);
  const blocks = ts.map((t, i) => ({ i, t, d: Math.min((ts[i + 1] ?? end) - t, tm === 'beats' ? 99 : len.get(k48(t)) || 99) }));
  const has = new Set(ts.map(k48)), counts = [], a = winA(P);
  for (let i = P.from; i < Math.min(P.to, bs.length); i++) {
    for (const c of E.barClicks(bs[i], sub)) {
      const t = bs[i].t + c.b, w = RV.countLabel(c), beat = c.lvl < 3;
      if (w && t >= a - EPS && t < end - EPS && (beat || has.has(k48(t)))) counts.push({ t, text: w === '&' && (c.parts || 2) === 2 ? 'and' : w, on: beat });
    }
  }
  laneC = { k, v: { k, blocks, counts } };
  return laneC.v;
}
// what became of each onset: by the taps, or by the notes of the run (the judge moves them after it)
const RANK = { ok: 1, short: 2, early: 3, late: 3, miss: 4, slip: 5 };
function laneStates(P) {
  const out = new Map(), put = (t, s, w = '') => { const q = out.get(k48(t)); if (!q || RANK[s] >= RANK[q.s]) out.set(k48(t), { s, w }); };
  const slip = (ms) => (ms > 0 ? '+' : '−') + (Math.abs(ms) / 1000).toFixed(1) + ' s';
  if (rstOf(P) === 'tap' && rtOwns(P)) { for (const m of P.rtTap ? P.rtTap.marks : []) { if (m.miss) put(m.t, 'miss'); else if (m.hitch) put(m.t, 'slip', slip(m.ms)); else put(m.t, m.ok ? 'ok' : m.ms < 0 ? 'early' : 'late', m.ok ? '' : m.ms < 0 ? 'early' : 'late'); } return out; }
  if (rtOwns(P) || P.rs === 'idle') return out;
  for (const [n, x] of P.st || []) { if (x.j && RANK[x.j]) put(n.t, x.j, x.j === 'late' || x.j === 'early' ? x.j : ''); if (x.short && (!x.j || x.j === 'ok')) put(n.t, 'short', 'short'); }
  if (P.rs === 'done') for (const m of P.rtMarks || []) if (m.hitch) put(m.t, 'slip', slip(m.ms));
  return out;
}
// { at (the onset to play, or null), done (Set of onsets in time), look (the line to show) }: the blocks and the count are painted by class, the
// staff takes the rest (its copper column and the colours of the notes)
export function laneLight(P, box, L, t) {
  const live = t != null, over = !live && (rtOwns(P) ? !!(P.rtTap && P.rtTap.res) || !!P.rtSeen : P.rs === 'done');
  const from = P.rtStop ? sbars()[P.rtStop.from].t : -1, B = L.blocks;
  let cur = live ? B.findLast((b) => b.t <= t + 0.02) || B[0] : over ? null : B.find((b) => b.t >= from - EPS) || null;
  const st = laneStates(P), cnt = live ? L.counts.findLast((c) => c.t <= t + 0.02) : null, now = P.cinBeat != null && P.cinBeat < 0 ? null : cnt;
  const sig = [box.dataset.sk, cur ? cur.i : '', now ? now.t : '', [...st].map(([k, q]) => k + q.s).join()].join('|');
  if (box._ln !== sig) {
    box._ln = sig;
    for (const g of box.querySelectorAll('.lb')) {
      const b = B[+g.dataset.b], q = b && st.get(k48(b.t)), s = q ? q.s : b && b === cur ? 'cur' : '', w = q && q.w.length <= +g.dataset.n ? q.w : '';
      if (g.dataset.s !== s) { g.dataset.s = s; g.setAttribute('class', 'lb' + (s ? ' ' + s : '')); }
      const e = g.lastElementChild;
      if (e.textContent !== w) e.textContent = w;
      if (q && q.w) g.setAttribute('aria-label', q.w); else g.removeAttribute('aria-label');
    }
    for (const e of box.querySelectorAll('.lct')) e.classList.toggle('now', !!now && +e.dataset.c === k48(now.t));
  }
  const done = new Set();
  let bad = null; // the first onset that was not in time: a long result opens on its line
  for (const b of B) { const q = st.get(k48(b.t)); if (q && (q.s === 'ok' || q.s === 'short')) done.add(b.t); else if (q && bad == null) bad = b.t; }
  return { at: cur ? cur.t : null, done, look: cur ? cur.t : bad ?? (B[0] ? B[0].t : null) };
}
// The copper button after Listen, See or Tap: the next tab
export function ownNext(P) {
  const st = rstOf(P), on = P.rtJob && TR.running(P.rtJob.J);
  if (on || !(st === 'tap' ? P.rtTap && P.rtTap.res && P.rtTap.res.passRhythm : P.rtSeen === st)) return '';
  return stageBtn(st);
}
export const stageBtn = (st) => { const n = RV.nextStage(st); return n ? `<button class="btn pri" data-act="rt" data-x="stage" data-v="${n[0]}">Next: ${n[1]}</button>` : ''; };

// ---------- the lane on screen (from paintSong) ----------
const laneSubOf = (P) => { const bs = sbars(); return RV.laneSub(E.sliceNotes(P.song, P.from, P.to, P.hands, bs), bs[P.from], subSet()); };

export function rtPaint(P = S.sp) {
  const box = $('rtlane');
  if (!box || !P) return;
  const st = rstOf(P), on = laneOn(P) && !laneInStaff(P);
  if (box.hidden === on) box.hidden = !on;
  // the main button of Listen / See / Tap
  if (rtOwns(P)) {
    const rb = $('runBtn'), tx = mainLabel(P, st);
    if (rb && rb.textContent !== tx) { rb.textContent = tx; const n = $('nxd'); rb.classList.toggle('pri', tx !== 'Stop' && tx !== 'Pause' && !(n && n.firstElementChild)); }
  }
  // the suggested stage can move after a run (its dot)
  const ch = $('rtchips');
  if (ch) { const sug = rtSuggest(P); if (ch.dataset.sug !== sug + st) { ch.dataset.sug = sug + st; ch.querySelectorAll('.rtc').forEach((b) => b.classList.toggle('sug', b.dataset.v === sug && b.dataset.v !== st)); } }
  if (!on) return;
  const bs = sbars(), big = st === 'see';
  const w = Math.round(box.clientWidth || (box.parentElement && box.parentElement.clientWidth) || 360);
  const sub = laneSubOf(P);
  const hgt = big && box.closest('.frame') ? Math.round(box.clientHeight) : 0; // the play frame: See fills the stage
  const key = [P.song.id, P.from, P.to, P.hands, P.win ? P.win.join('-') : '', w, big, hgt, sub, ST.fpRev].join('|');
  if (box.dataset.k !== key) {
    ST.rtM = RV.laneModel({ song: P.song, bs, from: P.from, to: P.to, hands: P.hands, win: P.win, sub, width: w, big, height: hgt });
    box.innerHTML = `<div class="rtcount" id="rtcount" aria-live="off"></div>${ST.rtM.html}`;
    box.dataset.k = key;
    box._fill = new Map(); box._cur = -1; box._row = -1;
    ST.rtMarkK = '';
  }
  const M = ST.rtM;
  // where the cursor is: the trainer's own job, the Rhythm run's line, or See's cursor at rest
  const R = P.rtJob;
  let beat = null;
  if (R && TR.running(R.J)) beat = R.beat;
  else if (running(P) && P.T) beat = P.T.beatAt(performance.now() - (P.lat || 0));
  else if (st === 'see') beat = P.rtSeek != null ? P.rtSeek : M.t0;
  if (beat != null && (beat < M.t0 - EPS || beat >= M.t1 + 0.5)) beat = null;
  // cursor
  const p = beat != null ? M.xy(beat) : null;
  for (let r = 0; r < M.rows; r++) {
    const c = box.querySelector('#lcur' + r);
    if (!c) continue;
    if (p && p.row === r) { const x = p.x.toFixed(1); if (c.getAttribute('x1') !== x) { c.setAttribute('x1', x); c.setAttribute('x2', x); } if (c.getAttribute('visibility') !== 'visible') c.setAttribute('visibility', 'visible'); }
    else if (c.getAttribute('visibility') !== 'hidden') c.setAttribute('visibility', 'hidden');
  }
  // notes sounding now fill from the left (the app's own playing: Listen, See, a beat or a note heard)
  const lit = R && TR.running(R.J) && R.kind !== 'tap' && beat != null;
  const fills = box._fill;
  M.segs.forEach((g, k) => {
    const n = M.notes[g.i];
    let wv = 0;
    if (lit && beat >= g.a - EPS && beat < g.b - EPS && (!R.lh || R.lh === 'B' || n.h === R.lh) && (!R.only || R.only === n)) {
      const ea = Math.max(g.a, n.t), fr = (beat - ea) / Math.max(EPS, g.b - ea);
      wv = Math.max(2, Math.round(g.w * Math.min(1, fr)));
    }
    if ((fills.get(k) || 0) !== wv) { fills.set(k, wv); const el = box.querySelector('#lnf' + k); if (el) el.setAttribute('width', wv); }
  });
  // keep the row with the cursor in view when the lane scrolls (long ranges)
  if (p && p.row !== box._row && box.scrollHeight > box.clientHeight + 2) {
    box._row = p.row;
    const svg = box.querySelector('svg.lane'), k = svg ? svg.getBoundingClientRect().height / M.H : 1;
    box.scrollTop = Math.max(0, (p.row * M.rowH) * k - 4);
  }
  // marks: Tap's (stage E draws its own through laneMark)
  const marks = st === 'tap' && P.rtTap ? P.rtTap.marks : P.rtMarks || [];
  const mk = marks.length + ':' + (marks.length ? marks[marks.length - 1].t + ',' + marks[marks.length - 1].ms : '') + ':' + key;
  if (ST.rtMarkK !== mk) {
    ST.rtMarkK = mk;
    const per = new Map();
    const bm = R && R.mpb ? R.mpb : 60000 / songBpm(P.song);
    for (const m of marks) {
      const r = M.xy(m.t).row;
      per.set(r, (per.get(r) || '') + RV.markSvg(M, m.t, m.ms || 0, bm, m.ok, { miss: m.miss, lane: m.h, label: m.hitch ? 'slip ' + (m.ms > 0 ? '+' : '') + (m.ms / 1000).toFixed(2) + ' s' : '' }));
    }
    for (let r = 0; r < M.rows; r++) { const g = box.querySelector('#lmk' + r); if (g) g.innerHTML = per.get(r) || ''; }
  }
  // the count: the current bar's beats and "&", the one sounding now bright (and the count-in)
  const ce = box.querySelector('#rtcount');
  if (ce) {
    let h = '';
    if (R && TR.running(R.J) && R.kind !== 'note') {
      if (beat == null && R.ub != null && R.ub < 0) {
        const B = bs[P.from], M2 = E.metreOf(B), per = Math.max(1, Math.round(B.len / M2.unit));
        const k = Math.floor((R.ub + R.J.ci.beats) / M2.unit + EPS);
        h = `<span class="ci">Count-in</span> <b>${(((k % per) + per) % per) + 1}</b>`;
      } else if (beat != null) {
        const i = barIdx(bs, beat), B = bs[i], cl = E.barClicks(B, sub);
        let cur = 0; cl.forEach((c, k) => { if (B.t + c.b <= beat + EPS) cur = k; });
        h = cl.map((c, k) => { const l = RV.countLabel(c); return l ? (k === cur ? `<b>${l}</b>` : `<span>${l}</span>`) : ''; }).join(' ');
      }
    }
    if (ce.dataset.k !== h) { ce.dataset.k = h; ce.innerHTML = h; ce.hidden = !h; }
  }
}

// For stage E (Guided / Along / Alone marks): marks under the lane, in song beats and ms off the click.
export function laneMark(m) { const P = S.sp; if (!P) return; (P.rtMarks || (P.rtMarks = [])).push(m); ST.rtMarkK = ''; }
export function laneClear() { const P = S.sp; if (P) P.rtMarks = []; ST.rtMarkK = ''; }
export function lanePaint() { rtPaint(); }
