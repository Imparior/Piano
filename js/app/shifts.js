// js/app/shifts.js: Shifts drill.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { setBeats } from '../drillframe.js';
import * as DV from '../drillviews.js';
import { $, S, cfg, saveData } from './store.js';
import { ST } from './state.js';
import { go, show } from './screens.js';
import { OK_NEXT, idleStop, newBpm, okDue } from './byfeel.js';
import { flushSession, touch } from './hub.js';
import { sesDrillDone, sesOwn } from './today.js';

/* Shifts: a move every two beats; the landing is judged on the keys that go down together (chord window). */
let shRaf = 0, shTm = 0;

const shBeat = () => 60000 / S.sh.bpm;

export function shStop() { cancelAnimationFrame(shRaf); clearTimeout(shTm); if (S.sh) clearTimeout(S.sh.winTm); }

// force: a session starts the step its skill needs even when the ladder has not opened it (the skill map decides there)
export function shStart(step, force, bpm) {
  shStop();
  const lad = E.shiftLadder(ST.data.shift);
  step = Math.max(0, Math.min(step || 0, force ? E.SHIFT_STEPS.length - 1 : lad.open - 1));
  S.shiftSel = step;
  S.sh = { step, force, bpm: bpm || E.shiftStep(lad, step).bpm, q: E.shiftRound(step), i: 0, res: [], st: 'count', count: 3, paused: false, started: false, finished: false, cur: null, prev: null, frac: 0, ms: 0, pressed: [], why: '', win: null, winTm: 0, idle: 0, keyT: performance.now(), away: false };
  if (S.screen === 'shift') show('shift'); else go('shift');
}

export function shBpm(d) { const D = S.sh; if (D && !D.finished) shStart(D.step, D.force, newBpm(D, d)); }

export function shCount() {
  const D = S.sh;
  D.started = true; D.st = 'count';
  shPaint(true);
  const tick = () => { if (D.paused || S.sh !== D || S.screen !== 'shift') return; if (D.count <= 1) return shNext(); D.count--; shPaint(true); shTm = setTimeout(tick, shBeat()); };
  shTm = setTimeout(tick, shBeat());
}

export function shNext() {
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
    setBeats($('prg'), D.frac);
    if (okDue(D)) return shNext();
    if (t >= mv) { if (D.st === 'wait' && !D.win) return shJudge(null); if (D.st === 'ok') return shNext(); }
    shRaf = requestAnimationFrame(f);
  };
  shRaf = requestAnimationFrame(f);
}

export function shKey(m, on, t) {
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

export function shPaint(pulse) {
  const D = S.sh, el = $('feel');
  if (!el || S.screen !== 'shift' || !D) return;
  el.innerHTML = DV.shiftCard(D);
  if (pulse) { const r = $('ring'); if (r) { r.classList.remove('beat'); void r.offsetWidth; r.classList.add('beat'); } }
  const done = D.res.length, clean = D.res.filter((r) => r.ok).length, med = E.median(D.res.filter((r) => r.ok).map((r) => r.ms));
  $('pbar').style.width = Math.round((done / D.q.length) * 100) + '%';
  $('pcount').textContent = Math.min(done + 1, D.q.length) + ' of ' + D.q.length;
  $('sAcc').textContent = done ? clean + ' of ' + done + ' clean' : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) : '';
  $('sAcc2').textContent = done ? clean + ' of ' + done : '—';
  if (done) $('alog').innerHTML = DV.shiftLog(D.res);
  const pb = $('pauseBtn');
  if (pb) pb.disabled = !!D.paused;
}

export function shPause() {
  const D = S.sh;
  if (!D || D.finished || D.paused || !D.started) return;
  shStop();
  if (D.win) shJudge(D.win);
  shStop();
  D.paused = true;
  flushSession();
  shPaint();
}

export function shResume() {
  const D = S.sh;
  if (!D || !D.paused) return;
  D.paused = false; D.away = false; D.idle = 0; D.keyT = performance.now();
  if (D.st === 'count') { D.count = 3; return shCount(); }
  if (D.st === 'wait' || D.st === 'ok') { D.t0 = performance.now() - (D.frac || 0) * E.moveMs(D.bpm); shPaint(); shLoop(); return; }
  shPaint();
  shTm = setTimeout(() => { if (S.sh === D && !D.paused) shNext(); }, shBeat());
}

export function shClose() {
  const D = S.sh;
  shStop();
  if (D) D.finished = true;
  if (ST.sessDirty) saveData();
  S.ptab = 'notes';
  go('practice');
}

// complete = false: ended from the pause sheet; shown, but not stored as a series for the skill map, opens nothing
export function shDone(complete) {
  const D = S.sh;
  shStop();
  D.finished = true;
  const r = E.shiftFinish(ST.data, D.step, D.bpm, D.res, complete);
  if (complete) E.logAttempt(ST.data, E.shiftEntry({ step: D.step, bpm: D.bpm, res: D.res, now: Date.now() }));
  saveData();
  if (r.unlock != null) S.shiftSel = r.unlock;
  S.shSum = { ...r, step: D.step, n: D.res.length, open: E.shiftLadder(ST.data.shift).open };
  if (sesOwn(D)) return sesDrillDone('Shifts: ' + D.res.filter((x) => x.ok).length + ' of ' + D.res.length + ' moves clean');
  go('shiftdone');
}
