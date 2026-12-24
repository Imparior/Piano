// js/app/flowmode.js: Free Flow on the song screen (stage F3). He plays at his own tempo, the cursor goes where his hands
// are, nothing waits and nothing is red while he plays; the result comes after the pass (js/engine/flowrun.js), every pass
// is a stored try of its own (mode notes | recall, field fl).
//
// P.flow = { pass, mode, hands  the pass that is going (null = none) and what it is played in
//            wait               'open' any key starts | 'go' the same after Play | 'after' a result is shown: the first notes or Play
//            last               the pass before, until its keys are let go (their hold times go into the stored row)
//            res, resK, show    the last result, the bars it belongs to, whether its card is open
//            buf, keyT, bm }    keys that did not start a pass, the last key's time, ms per beat for the next pass
import * as E from '../engine/index.js';
import { S, cfg, held, saveCfg, saveProg } from './store.js';
import { ST } from './state.js';
import { MODE_CODE, SC, beatMsOf, flowOn, pidOf, sbars, smode, tempoPct } from './songcore.js';
import { runRes, saveSoon } from './songrun.js';
import { pedalRows, pedalSeed } from './accomp.js';
import { eyeOff, eyeRowsOf } from './eye.js';
import { breakFeed, touch } from './hub.js';
import { dropRaw, keepRaw, logRaw } from './rawrun.js';
import { songMode } from './songact.js';
import { paintSong } from './songpaint.js';
import { noteError } from './diary.js';
import { show } from './screens.js';

const AGAIN_MS = 1300; // Loop: after so long a silence any key starts the next pass (as Learn's own restart), before it only the first notes
const BUF_MS = 120;    // the keys of one chord: those that came just before the key that starts the pass belong to it

/* ---------- in and out ---------- */
// Learn (Notes | From memory) stays what it is played in; the timed modes hand over to it. A drill, a loop, a beat window
// and Join hands belong to the strict modes.
export function flowEnter() {
  const P = S.sp;
  if (!P || flowOn()) return;
  cfg.flow.on = true;
  Object.assign(P, { win: null, drill: null, join: null, jn: null, loop: null, mst: null, nx: null, res: '', lres: '', fb: '', fbc: '', fsel: null, flow: null });
  const m = smode();
  if (m === 'rhythm' || m === 'perf') { songMode(m === 'rhythm' ? 'notes' : 'recall'); return; }
  saveCfg();
  show('song');
}

const resKey = (P) => [P.song.id, P.from, P.to, P.hands, smode()].join();

// The screen (or its bars, hands, mode) is new: any key starts. The last result stays only for the same bars.
export function flowReady(P) {
  const old = P.flow || {}, k = resKey(P), same = !!old.res && old.resK === k;
  P.flow = { pass: null, wait: same ? 'after' : 'open', last: old.last || null, res: same ? old.res : null, resK: k, show: same && old.show, buf: [], keyT: old.keyT || 0, bm: same ? old.bm : 0, note: '' };
  P.idx = 0;
}

/* ---------- a pass ---------- */
function begin(P, t) {
  const F = P.flow;
  Object.assign(F, { pass: E.createPass({ notes: P.notes, bars: sbars(), from: P.from, to: P.to, bm: F.bm || beatMsOf(P.song) }), mode: smode(), hands: P.hands, note: '' });
  Object.assign(P, { live: true, t0: t, keys: F.pass.keys, lo: [], help: false, eyeRows: P.eyeRows || [] });
}

function press(P, m, t, vel) {
  const F = P.flow, r = F.pass.press(m, t, vel);
  if (r.end) { finish(P); return r.end; }
  P.idx = Math.min(P.steps.length, r.at + 1);
  return '';
}

export function flowKey(P, m, on, t, vel) {
  const F = P.flow;
  if (!F || !P.steps.length) { paintSong(); return; }
  if (!on) {
    for (const p of [F.last, F.pass]) { const k = p && p.release(m, t); if (k && k.row) { k.row[3] = k.hold; saveSoon(); } }
    return; // letting a key go moves nothing on the sheet (the keys are painted with the next frame)
  }
  const quiet = t - F.keyT;
  F.keyT = t;
  let how = '';
  if (F.pass) { how = press(P, m, t, vel); if (!how) { paintSong(); return; } }
  const first = P.steps[0].ids.includes(m), loop = !!cfg.flow.loop;
  if (how === 'again' || F.wait !== 'after' || first || (loop && quiet >= AGAIN_MS)) {
    const buf = F.buf.filter((k) => t - k.t <= BUF_MS);
    F.buf = [];
    begin(P, buf.length ? buf[0].t : t);
    for (const k of [...buf, { m, t, vel }]) press(P, k.m, k.t, k.vel);
  } else F.buf = [...F.buf.slice(-9), { m, t, vel }];
  paintSong();
}

// From the frame loop: has the pass ended?
export function flowTick(P, t) {
  const F = P.flow, e = F && F.pass && F.pass.tick(t, held.size);
  if (e) finish(P, e === 'left' ? 'left' : null);
}

// The pass is over: judge it, store it, show it. why = null played to the end | 'left' | 'stopped' | 'switched' broken off.
export function finish(P, why = null, quiet = false) {
  const F = P.flow, p = F.pass;
  if (!p) return;
  if (p.done && why) why = null; // the last notes were already played
  eyeOff(true, true);
  const eyes = eyeRowsOf(P), mode = F.mode;
  F.pass = null; F.last = p; F.buf = [];
  P.live = false;
  const reset = () => { P.t0 = 0; P.ped = []; P.eyeRows = []; P.keys = []; P.lo = []; P.help = false; P.idx = 0; pedalSeed(P); };
  let x = null, stored = false, raw = null;
  try {
    // his keys are kept before anything reads them: what breaks the judge does not lose them
    P.keys = p.keys.map((k) => [Math.round(k.t - p.t0), k.m, k.vel, k.hold, null, 2]);
    P.help = mode === 'recall' && eyes.some((r) => r[0] + r[1] > 0); // the notes were shown while he played
    const of = () => ({ ...runRes(P), ...pedalRows(P), mode, stage: 'practice', metro: false, loop: false });
    const key = (a) => E.rangeKey(a, P.to);
    raw = keepRaw(pidOf(P), key(P.from), { ...of(), end: 'unjudged', bar: P.from, step: 0, steps: P.steps.length, errs: 0, ms: Math.round(p.keys[p.keys.length - 1].t - p.t0) });
    x = p.result({ cut: !!why, ped: (P.ped || []).map((e) => ({ t: e.t - p.t0, down: !!e.down })), eye: eyes.map((r) => [r[0], r[0] + r[1]]) });
    if (!x || x.onsets < Math.min(E.FLOW_RUN.minOnsets, p.W.length)) { // a brushed key, not a try of these bars
      dropRaw(); reset();
      ST.dirty = true;
      return;
    }
    P.keys = x.rows; P.lo = x.lo;
    const ctx = { song: P.song, fl: E.flowTag(x.r, 'free') }, row = { ...of(), errs: x.errs, ms: x.ms, missed: x.missed };
    if (why) E.logAbandoned(ST.prog, pidOf(P), key(x.from), { ...row, end: why, bar: x.bar, step: x.step, steps: x.steps }, raw.t, sbars(), ctx);
    else E.recordRun(ST.prog, pidOf(P), key(x.from), row, raw.t, sbars(), ctx);
    stored = true;
    saveProg();
    dropRaw();
    P.rn++; P.runs++;
    P.recent.push({ mode: MODE_CODE[mode], from: x.from, to: P.to, hands: P.hands, ok: !why && !x.errs && !P.help, tempo: tempoPct(P.song) });
    if (P.recent.length > 40) P.recent.shift();
    if (!why) breakFeed({ ok: !x.errs });
    touch('run');
  } catch (err) {
    noteError(err);
    if (!stored && raw) logRaw(raw);
  }
  reset();
  if (x) {
    const { r } = x;
    if (r.conf !== 'low' && r.bm) F.bm = r.bm;
    F.res = { r, errs: x.errs, missed: x.missed.length, from: x.from, to: P.to, bar: x.bar, end: why, mode, stored };
    F.resK = resKey(P);
    F.show = !cfg.flow.loop || !!why;
  } else F.note = stored ? '' : 'The app could not judge this pass. Your keys are saved.';
  F.wait = 'after';
  ST.dirty = true;
  if (!quiet) paintSong();
}

/* ---------- the buttons ---------- */
export function flowAct(x) {
  const P = S.sp, F = P && P.flow;
  if (!F || !flowOn()) return;
  if (x === 'loop') { cfg.flow.loop = !cfg.flow.loop; saveCfg(); if (cfg.flow.loop) F.show = false; }
  else if (x === 'res') F.show = !F.show;
  else if (F.pass) finish(P, 'stopped');
  else if (F.wait === 'go') { F.wait = F.res ? 'after' : 'open'; F.show = !!F.res; }
  else { F.wait = 'go'; F.show = false; F.note = ''; P.fb = ''; }
  ST.dirty = true;
  paintSong();
}

// The app goes to the background, or the piano is gone: the pass ends here and is kept up to here.
export function flowBreak(text = '') {
  const P = S.sp;
  if (S.screen !== 'song' || !P || !P.flow || !P.flow.pass) return false;
  finish(P, 'left', true);
  P.flow.note = text;
  paintSong();
  return true;
}

/* ---------- for the painter ---------- */
// what the staff shows: at = the beat under the cursor (null = no cursor), shown = null all notes, or the last beat whose
// notes are out (from memory); look = the beat whose line is in view
export function flowView(P, eyeHeld) {
  const F = P.flow || {}, p = F.pass, res = !p && F.show && F.res;
  const T = (i) => (P.steps.length ? P.steps[Math.max(0, Math.min(P.steps.length - 1, i))].t : null);
  if (res) {
    const g = F.res.r.gaps.filter((q) => q.kind === 'pause' || q.kind === 'stop').sort((a, b) => b.ex - a.ex)[0];
    return { at: null, shown: null, look: g ? g.to : T(0) };
  }
  const at = p ? T(p.at) : T(0);
  return { at, look: at, shown: smode() !== 'recall' || eyeHeld ? null : p && p.reach >= 0 ? T(p.reach) : -Infinity };
}

export const flowModel = (P) => { const F = P.flow || {}; return { live: !!F.pass, wait: F.wait, loop: !!cfg.flow.loop, res: F.res, show: !!F.show && !F.pass, note: F.note || '', recall: smode() === 'recall', empty: !P.steps.length, from: P.from, to: P.to, hands: P.hands }; };
