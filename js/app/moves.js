// js/app/moves.js: Moves and Groups of four (By feel).. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { setBeats } from '../drillframe.js';
import * as DV from '../drillviews.js';
import { $, S, saveData } from './store.js';
import { ST } from './state.js';
import { go, show } from './screens.js';
import { FEEL_GRACE, OK_NEXT, idleStop, newBpm, okDue } from './byfeel.js';
import { flushSession, touch } from './hub.js';
import { sesDrillDone, sesOwn } from './today.js';

/* ---------- Moves and Groups of four (0.24.0): Notes › By feel › Task Moves (moves.js) ---------- */
// One note per beat as By feel, but each note is a move from the note before ("↑ third from E4"). A wrong key or too late
// = miss: the name turns red and a small keyboard shows the move for two beats; the move comes back later and the next
// one counts from the note that was asked. Groups of four: four names at once, one note per beat; the next note may be
// played early (reading ahead), each by the end of its own beat; a wrong key or a late note ends the group, it comes back.
let mvRaf = 0, mvTm = 0;

const mvBeat = () => 60000 / S.mv.bpm;

export function mvStop() { cancelAnimationFrame(mvRaf); clearTimeout(mvTm); if (S.mv) clearTimeout(S.mv.graceTm); }

// force: a session starts the step its skill needs even when the ladder has not opened it
export function mvStart(step, force, bpm) {
  mvStop();
  const lad = E.moveLadder(ST.data.feel);
  step = Math.max(0, Math.min(step || 0, force ? E.MOVE_STEPS.length - 1 : lad.open - 1));
  S.moveSel = step;
  const grp = !!E.MOVE_STEPS[step].group;
  S.mv = { step, grp, force, bpm: bpm || E.moveStep(lad, step, ST.data.feel).bpm, G: E.moveGen(step), total: grp ? E.MOVE.GROUPS : E.MOVE.ROUND, served: 0, extra: 0, res: [], st: 'count', count: 3, paused: false, started: false, finished: false, cur: null, frac: 0, ms: 0, wrong: null, grace: null, graceTm: 0, idle: 0, keyT: performance.now(), away: false, k: 0, lastKey: 0, nms: [], beatIx: -1, endAt: 0 };
  if (S.screen === 'moves') show('moves'); else go('moves');
}

export function mvBpm(d) { const D = S.mv; if (D && !D.finished) mvStart(D.step, D.force, newBpm(D, d)); }

export function mvCount() {
  const D = S.mv;
  D.started = true; D.st = 'count';
  mvPaint(true);
  const tick = () => { if (D.paused || S.mv !== D || S.screen !== 'moves') return; if (D.count <= 1) return mvNext(); D.count--; mvPaint(true); mvTm = setTimeout(tick, mvBeat()); };
  mvTm = setTimeout(tick, mvBeat());
}

function mvNext() {
  const D = S.mv;
  mvStop();
  if (D.served >= D.total) return mvDone(true);
  D.cur = D.grp ? E.groupNext(D.G) : D.nx || E.moveNext(D.G);
  D.served++;
  D.nx = D.grp || D.served >= D.total ? null : E.moveNext(D.G); // the next note stands under the bars, so the hand can get ready
  D.st = 'wait'; D.t0 = performance.now(); D.frac = 0; D.ms = 0; D.wrong = null; D.grace = null; D.k = 0; D.lastKey = D.t0; D.nms = []; D.beatIx = 0; D.endAt = 0;
  mvPaint(true);
  mvLoop();
}

function mvLoop() {
  const D = S.mv;
  const f = () => {
    if (D.paused || S.mv !== D || S.screen !== 'moves') return;
    const now = performance.now(), t = now - D.t0, b = mvBeat();
    if (D.grp) {
      const ix = Math.floor(t / b);
      if (D.st === 'wait' && t >= (D.k + 1) * b && !D.grace) return mvMiss(null);
      if (okDue(D)) return mvNext();
      if (ix !== D.beatIx) { D.beatIx = ix; mvPaint(true); }
      D.frac = Math.min(1, (t - D.k * b) / b);
    } else {
      D.frac = Math.min(1, t / b);
      setBeats($('prg'), D.frac);
      if (okDue(D)) return mvNext();
      if (t >= b) { if (D.st === 'wait' && !D.grace) return mvMiss(null); if (D.st === 'ok') return mvNext(); }
    }
    mvRaf = requestAnimationFrame(f);
  };
  mvRaf = requestAnimationFrame(f);
}

export function mvKey(m, on, t) {
  const D = S.mv;
  if (on && D) { D.idle = 0; D.keyT = performance.now(); } // see IDLE_N
  if (!on || !D || D.paused || D.finished || D.st !== 'wait' || t < D.t0) return;
  const want = D.grp ? D.cur.notes[D.k] : D.cur.m;
  if (m === want) {
    clearTimeout(D.graceTm); D.grace = null;
    if (!D.grp) { D.ms = t - D.t0; D.st = 'ok'; D.okT = performance.now(); mvRecord({ ok: true, ms: D.ms }); mvPaint(); return; }
    const b = mvBeat(), due = D.t0 + D.k * b, ms = Math.round(t - (t >= due ? Math.max(due, D.lastKey) : D.lastKey));
    D.nms.push(Math.max(0, ms)); D.lastKey = t; D.k++;
    if (D.k >= D.cur.notes.length) { D.st = 'ok'; D.okT = performance.now(); mvRecord({ ok: true }); }
    mvPaint();
    return;
  }
  if (D.grace) return;
  D.grace = { m, ms: t - D.t0 };
  D.graceTm = setTimeout(() => { if (S.mv === D && D.st === 'wait' && D.grace) mvMiss(D.grace.m); }, FEEL_GRACE);
}

function mvMiss(wrong) {
  const D = S.mv;
  mvStop();
  const late = wrong == null;
  D.grace = null;
  D.st = late ? 'late' : 'bad'; D.wrong = late ? null : wrong;
  if (!D.grp) { D.ms = late ? mvBeat() : 0; D.frac = 1; }
  mvRecord({ ok: false, late, wrong: late ? null : wrong });
  if (D.extra < (D.grp ? E.MOVE.GEXTRA : E.MOVE.EXTRA) && (D.grp || D.cur.mv)) { if (D.grp) E.groupMissed(D.G, D.cur); else E.moveMissed(D.G, D.cur.mv); D.extra++; D.total++; }
  if (late) D.idle++;
  if (late && idleStop(D)) { D.away = true; mvPaint(); return mvPause(); }
  mvPaint();
  mvTm = setTimeout(() => { if (S.mv === D && !D.paused) mvNext(); }, OK_NEXT);
}

function mvRecord(res) {
  const D = S.mv, x = D.cur;
  if (D.grp) D.res.push({ notes: x.notes, mvs: x.mvs, ok: res.ok, k: D.k, nms: D.nms.slice(), ms: E.median(D.nms), late: !!res.late, wrong: res.wrong != null ? res.wrong : null, again: !!x.again });
  else D.res.push({ m: x.m, from: x.from, mv: x.mv, ok: res.ok, ms: res.ok ? res.ms : 0, late: !!res.late, wrong: res.wrong != null ? res.wrong : null, again: !!x.again });
  touch('task'); // saved at the end of the round (or on pause / close)
}

export function mvPaint(pulse) {
  const D = S.mv, el = $('feel');
  if (!el || S.screen !== 'moves' || !D) return;
  const gs = ST.data.skills && ST.data.skills['kb.groups'];
  el.innerHTML = DV.movesCard(D, !(gs && (gs.s === 'P' || gs.s === 'R'))); // arrows under the group names until the skill is Practiced
  if (pulse) { const r = $('ring'); if (r) { r.classList.remove('beat'); void r.offsetWidth; r.classList.add('beat'); } }
  const done = D.res.length, clean = D.res.filter((r) => r.ok).length;
  const okMs = D.grp ? D.res.flatMap((r) => r.nms) : D.res.filter((r) => r.ok).map((r) => r.ms), med = E.median(okMs), fast = okMs.filter((x) => x < E.MOVE.UNDER).length;
  $('pbar').style.width = Math.round((done / D.total) * 100) + '%';
  $('pcount').textContent = (D.grp ? 'group ' : '') + Math.min(done + 1, D.total) + ' of ' + D.total;
  $('sAcc').textContent = done ? clean + ' of ' + done + (D.grp ? ' groups clean' : ' clean') : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) + (D.grp ? ' a note' : '') : '';
  $('sAcc2').textContent = done ? clean + ' of ' + done : '—';
  $('sFast').textContent = okMs.length ? fast + ' of ' + okMs.length : '—';
  if (done) $('alog').innerHTML = DV.movesLog(D.res);
  const pb = $('pauseBtn');
  if (pb) pb.disabled = !!D.paused;
}

export function mvPause() {
  const D = S.mv;
  if (!D || D.finished || D.paused || !D.started) return;
  mvStop();
  if (D.grace) { const g = D.grace; mvMiss(g.m); mvStop(); }
  D.paused = true; D.pausedAt = performance.now();
  flushSession();
  mvPaint();
}

export function mvResume() {
  const D = S.mv;
  if (!D || !D.paused) return;
  const gap = performance.now() - (D.pausedAt || performance.now());
  D.paused = false; D.away = false; D.idle = 0; D.keyT = performance.now();
  if (D.st === 'count') { D.count = 3; return mvCount(); }
  if (D.st === 'wait' || D.st === 'ok') { D.t0 += gap; D.lastKey += gap; if (D.endAt) D.endAt += gap; mvPaint(); mvLoop(); return; }
  mvPaint();
  mvTm = setTimeout(() => { if (S.mv === D && !D.paused) mvNext(); }, mvBeat());
}

export function mvClose() {
  const D = S.mv;
  mvStop();
  if (D) D.finished = true;
  if (ST.sessDirty || (D && D.res.length)) saveData();
  go('practice');
}

// complete = false: ended from the pause sheet; stored, but never a clean round, no log entry for the skill map
export function mvDone(complete) {
  const D = S.mv;
  mvStop();
  D.finished = true;
  const r = E.movesFinish(ST.data, D.step, D.bpm, D.res, complete);
  if (complete) E.logAttempt(ST.data, E.movesEntry({ step: D.step, bpm: D.bpm, res: D.res, now: Date.now() }));
  saveData();
  if (r.unlock != null) S.moveSel = r.unlock;
  S.mvSum = { ...r, step: D.step, grp: D.grp, open: E.moveLadder(ST.data.feel).open, rounds: D.res.length, okAll: D.res.filter((x) => x.ok).length, groups: D.grp ? null : E.moveGroups(D.res), missed: D.grp ? D.res.filter((x) => !x.ok) : null };
  if (sesOwn(D)) return sesDrillDone('Moves: ' + S.mvSum.okAll + ' of ' + D.res.length + (D.grp ? ' groups' : ' notes') + ' clean');
  go('movesdone');
}
