// js/app/byfeel.js: By feel: notes on a beat without looking.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { setBeats } from '../drillframe.js';
import { $, S, cfg, saveData } from './store.js';
import { ST } from './state.js';
import { go, show } from './screens.js';
import { flushSession, touch } from './hub.js';

/* ---------- By feel: notes on a beat, without looking (0.12.0) ---------- */
// One note per beat at most: the ring is the time limit. A right key before the ring closes is clean and the next note
// comes OK_NEXT ms later (0.29.2, Viktor 2026-12-12 "я нажал правильно, и все равно жду загрузки": until then it waited
// for the end of the beat, up to 2 s at 30 bpm). Same in Moves, Groups of four, Chords by feel and Shifts.
// Too late or a wrong key: the name turns red and a small keyboard shows the key for two beats; the note returns two later.
let feelRaf = 0, feelTm = 0;

const feelBeat = () => 60000 / S.feel.bpm;

export const OK_NEXT = 150; // ms the green answer stays before the next note, chord or move (long enough to see it, not to wait)

export const okDue = (D) => D.st === 'ok' && performance.now() - D.okT >= OK_NEXT;

export const FEEL_GRACE = 90; // ms: a brushed neighbour key is forgiven when the right key follows this fast

const FEEL_EXTRA = 10; // missed notes that come back: at most this many on top of the round

// Nobody plays: after IDLE_N notes (or moves, in Shifts) in a row that ran out without any key, and at least IDLE_MS
// without one, the round waits on its pause sheet. Until 0.22.4 a round left alone ran to its end by itself: every
// note was stored as missed, the tempo stepped back and the minutes counted as practice time.
const IDLE_N = 3, IDLE_MS = 8000;

export const idleStop = (D) => D.idle >= IDLE_N && performance.now() - D.keyT >= IDLE_MS;

function feelStop() { cancelAnimationFrame(feelRaf); clearTimeout(feelTm); if (S.feel) clearTimeout(S.feel.graceTm); }

// force (a session's choice, as shStart): the step the skill asks for, also when the Practice ladder has not opened it
// yet; feelFinish opens nothing from a step above the ladder.
export function feelStart(step, force, bpm) {
  feelStop();
  const keys = cfg.feel.keys === 'All' ? 'All' : 'White', lad = E.feelLadder(ST.data.feel, keys);
  step = Math.max(0, Math.min(step || 0, force ? E.LADDER.length - 1 : lad.open - 1));
  S.feelSel = step;
  const q = E.feelRound(step, keys);
  S.feel = { step, keys, force, bpm: bpm || E.feelStep(lad, step).bpm, q, i: 0, total: q.length, res: [], st: 'count', count: 3, paused: false, started: false, finished: false, cur: null, frac: 0, ms: 0, wrong: null, grace: null, graceTm: 0, idle: 0, keyT: performance.now(), away: false };
  if (S.screen === 'feel') show('feel'); else go('feel');
}

// − 30 + in the dock: the same step again at another tempo (what was answered stays in the log)
export const newBpm = (D, d) => Math.max(E.FEEL.MIN, Math.min(E.FEEL.MAX, D.bpm + d));
export function feelBpm(d) { const D = S.feel; if (D && !D.finished) feelStart(D.step, D.force, newBpm(D, d)); }

export function feelCount() {
  const D = S.feel;
  D.started = true; D.st = 'count';
  feelPaint(true);
  const tick = () => { if (D.paused || S.feel !== D || S.screen !== 'feel') return; if (D.count <= 1) return feelNext(); D.count--; feelPaint(true); feelTm = setTimeout(tick, feelBeat()); };
  feelTm = setTimeout(tick, feelBeat());
}

export function feelNext() {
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
    setBeats($('prg'), D.frac);
    if (okDue(D)) return feelNext();
    if (t >= b) { if (D.st === 'wait' && !D.grace) return feelMiss(null); if (D.st === 'ok') return feelNext(); }
    feelRaf = requestAnimationFrame(f);
  };
  feelRaf = requestAnimationFrame(f);
}

export function feelKey(m, on, t) {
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
  E.logAttempt(ST.data, E.feelAttempt({ m: x.m, res, step: D.step, bpm: D.bpm, again: x.again, now: Date.now() }));
  // the answer also goes to the exact-key stats (redesign stage 5: By feel results count for the note, a missed note comes back as dep again).
  // Not a note that only ran out of time: slow but right is not an error of the key (stage 1 rule); as an error it made the
  // exact-octave keys look weaker the faster the By feel tempo was. The log entry above keeps it (late: 1).
  if (!res.late) E.recordAnswer(ST.data.items, 'pitch:' + x.m, { ms: res.ms, errs: res.ok ? 0 : 1, hints: 0, skipped: false, wrong: res.wrong != null ? [res.wrong] : [], dep: x.again ? ['again'] : [] });
  touch('task'); // saved at the end of the round (or on pause / close), so the ring never waits for storage
}

export function feelPaint(pulse) {
  const D = S.feel, el = $('feel');
  if (!el || S.screen !== 'feel' || !D) return;
  el.innerHTML = V.feelCard(D, cfg.blackNames);
  if (pulse) { const r = $('ring'); if (r) { r.classList.remove('beat'); void r.offsetWidth; r.classList.add('beat'); } }
  const done = D.res.length, clean = D.res.filter((r) => r.ok).length, fast = D.res.filter((r) => r.ok && r.ms < E.FEEL.UNDER).length;
  const med = E.median(D.res.filter((r) => r.ok).map((r) => r.ms));
  $('pbar').style.width = Math.round((done / D.total) * 100) + '%';
  $('pcount').textContent = Math.min(done + 1, D.total) + ' of ' + D.total;
  $('sAcc').textContent = done ? clean + ' of ' + done + ' clean' : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) : '';
  $('sAcc2').textContent = done ? clean + ' of ' + done : '—';
  $('sFast').textContent = done ? fast + ' of ' + done : '—';
  if (done) $('alog').innerHTML = V.feelLog(D.res, cfg.blackNames);
  const pb = $('pauseBtn');
  if (pb) pb.disabled = !!D.paused;
}

export function feelPause() {
  const D = S.feel;
  if (!D || D.finished || D.paused || !D.started) return;
  feelStop();
  if (D.grace) { const g = D.grace; feelMiss(g.m, g.ms); feelStop(); }
  D.paused = true;
  flushSession();
  feelPaint();
}

export function feelResume() {
  const D = S.feel;
  if (!D || !D.paused) return;
  D.paused = false; D.away = false; D.idle = 0; D.keyT = performance.now();
  if (D.st === 'count') { D.count = 3; return feelCount(); }
  if (D.st === 'wait' || D.st === 'ok') { D.t0 = performance.now() - (D.frac || 0) * feelBeat(); feelPaint(); feelLoop(); return; }
  feelPaint();
  feelTm = setTimeout(() => { if (S.feel === D && !D.paused) feelNext(); }, feelBeat());
}

export function feelClose() {
  const D = S.feel;
  feelStop();
  if (D) D.finished = true;
  if (ST.sessDirty || (D && D.res.length)) saveData();
  go('practice');
}

// complete = false: ended from the pause sheet; stored, but never a clean round
export function feelDone(complete) {
  const D = S.feel;
  feelStop();
  D.finished = true;
  const r = E.feelFinish(ST.data, D.keys, D.step, D.bpm, D.res, complete);
  const ok = D.res.filter((x) => x.ok).length, own = D.res.filter((x) => !x.again);
  // ni / oki: the notes of the round without the ones that came back after a miss (the honest first-try numbers of Progress)
  ST.data.rounds.push({ t: Date.now(), kind: 'feel', n: D.res.length, ok, med: r.med, bpm: D.bpm, step: D.step, ni: own.length, oki: own.filter((x) => x.ok).length });
  ST.data.rounds = ST.data.rounds.slice(-300);
  saveData();
  if (r.unlock != null) S.feelSel = r.unlock;
  // Missed or slow: one entry per key (its worst answer), missed keys first, then the slowest. Until 0.22.4 the list was
  // the first six in playing order, so a missed key could be absent from it.
  const worst = new Map();
  for (const x of D.res) { const w = worst.get(x.m); if (!w || (w.ok && !x.ok) || (w.ok === x.ok && x.ms > w.ms)) worst.set(x.m, x); }
  const slowList = [...worst.values()].filter((x) => !x.ok || x.ms >= E.FEEL.FAST + 50).sort((a, b) => a.ok - b.ok || b.ms - a.ms).slice(0, 6);
  S.feelSum = { ...r, step: D.step, keys: D.keys, open: E.feelLadder(ST.data.feel, D.keys).open, n: D.res.length, ok, slowList };
  go('feeldone');
}
