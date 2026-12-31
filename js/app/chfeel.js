// js/app/chfeel.js: Chords by feel.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { setBeats } from '../drillframe.js';
import * as DV from '../drillviews.js';
import { $, S, cfg, saveData, toast } from './store.js';
import { ST } from './state.js';
import { go, show } from './screens.js';
import { OK_NEXT, idleStop, newBpm, okDue } from './byfeel.js';
import { flushSession, touch } from './hub.js';
import { sesDrillDone, sesOwn } from './today.js';

/* ---------- Chords by feel (0.24.0): Practice › Chords › By feel (chfeel.js) ---------- */
// The chord name and the next one, no keys: a chord every two beats (move on the first, land on the second, as Shifts).
// A landing = every key of the chord within the chord window; a miss shows the keys with fingers for two beats and the
// chord comes back later in the round.
let cfRaf = 0, cfTm = 0;

const cfBeat = () => 60000 / S.cf.bpm;

export function cfStop() { cancelAnimationFrame(cfRaf); clearTimeout(cfTm); if (S.cf) clearTimeout(S.cf.winTm); }

// also = chords the skill map has Practiced by name (a Today session); returns false when there are not two chords
export function cfStart(step, force, also = [], bpm = 0) {
  cfStop();
  const lad = E.chfLadder(ST.data);
  step = Math.max(0, Math.min(step || 0, force ? E.CHF_STEPS.length - 1 : lad.open - 1));
  const q = E.chfRound(ST.data, step, Math.random, also);
  if (q.length < 2) { toast('Chords by feel needs ' + E.CHF.NEED + ' chords Practiced in Steps'); return false; }
  S.chfSel = step;
  S.cf = { step, force, also, bpm: bpm || E.chfStep(lad, step, ST.data).bpm, q, i: 0, extra: 0, res: [], st: 'count', count: 3, paused: false, started: false, finished: false, cur: null, prev: null, frac: 0, ms: 0, pressed: [], why: '', win: null, winTm: 0, idle: 0, keyT: performance.now(), away: false, also };
  if (S.screen === 'chfeel') show('chfeel'); else go('chfeel');
  return true;
}

export function cfBpm(d) { const D = S.cf; if (D && !D.finished) cfStart(D.step, D.force, D.also, newBpm(D, d)); }

export function cfCount() {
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
    setBeats($('prg'), D.frac);
    if (okDue(D)) return cfNext();
    if (t >= mv) { if (D.st === 'wait' && !D.win) return cfJudge(null); if (D.st === 'ok') return cfNext(); }
    cfRaf = requestAnimationFrame(f);
  };
  cfRaf = requestAnimationFrame(f);
}

export function cfKey(m, on, t) {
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

export function cfPaint(pulse) {
  const D = S.cf, el = $('feel');
  if (!el || S.screen !== 'chfeel' || !D) return;
  el.innerHTML = DV.chfCard(D);
  if (pulse) { const r = $('ring'); if (r) { r.classList.remove('beat'); void r.offsetWidth; r.classList.add('beat'); } }
  const done = D.res.length, clean = D.res.filter((r) => r.ok).length, med = E.median(D.res.filter((r) => r.ok).map((r) => r.ms));
  $('pbar').style.width = Math.round((done / D.q.length) * 100) + '%';
  $('pcount').textContent = Math.min(done + 1, D.q.length) + ' of ' + D.q.length;
  $('sAcc').textContent = done ? clean + ' of ' + done + ' landed' : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) : '';
  $('sAcc2').textContent = done ? clean + ' of ' + done : '—';
  if (done) $('alog').innerHTML = DV.chfLog(D.res);
  const pb = $('pauseBtn');
  if (pb) pb.disabled = !!D.paused;
}

export function cfPause() {
  const D = S.cf;
  if (!D || D.finished || D.paused || !D.started) return;
  cfStop();
  if (D.win) cfJudge(D.win);
  cfStop();
  D.paused = true;
  flushSession();
  cfPaint();
}

export function cfResume() {
  const D = S.cf;
  if (!D || !D.paused) return;
  D.paused = false; D.away = false; D.idle = 0; D.keyT = performance.now();
  if (D.st === 'count') { D.count = 3; return cfCount(); }
  if (D.st === 'wait' || D.st === 'ok') { D.t0 = performance.now() - (D.frac || 0) * E.chordMs(D.bpm); cfPaint(); cfLoop(); return; }
  cfPaint();
  cfTm = setTimeout(() => { if (S.cf === D && !D.paused) cfNext(); }, cfBeat());
}

export function cfClose() {
  const D = S.cf;
  cfStop();
  if (D) D.finished = true;
  if (ST.sessDirty || (D && D.res.length)) saveData();
  S.ptab = 'chords';
  go('practice');
}

export function cfDone(complete) {
  const D = S.cf;
  cfStop();
  D.finished = true;
  const r = E.chfFinish(ST.data, D.step, D.bpm, D.res, complete);
  if (complete) E.logAttempt(ST.data, E.chfEntry({ step: D.step, bpm: D.bpm, res: D.res, now: Date.now() }));
  saveData();
  if (r.unlock != null) S.chfSel = r.unlock;
  S.cfSum = { ...r, step: D.step, rounds: D.res.length, open: E.chfLadder(ST.data).open };
  if (sesOwn(D)) return sesDrillDone('Chords by feel: ' + r.hits + ' of ' + D.res.length + ' landed');
  go('chfeeldone');
}
