// js/app/rhythmcourse.js: Rhythm course: themes taught in five steps.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import { SHCHEDRYK } from '../songs/shchedryk.js';
import * as RV from '../rcview.js';
import { ST } from './state.js';
import { $, S, cfg, saveCfg, saveData, toast } from './store.js';
import { audio, stopListen } from './listen.js';
import { PM_NONE, PM_UNSURE, pm, pmBy, pmFree, pmGo, pmGrid, touch } from './hub.js';
import { latGuess, latMs } from './songcore.js';
import { go, show } from './screens.js';
import { cal, calKey, calStart } from './songact.js';
import { sesDrillDone, sesOwn } from './today.js';

/* ---------- Rhythm course (0.41.0): themes taught in five steps, real rhythm notes with the count ---------- */
// Engine: js/engine/rcourse.js (themes, plan, matching, score, steps, tempo). Screens: js/rcview.js. Timing: the Web
// Audio clock is the musical clock. Clicks, & clicks and the app's notes are scheduled on it 0.2 s ahead (a 40 ms timer
// only refills the schedule, it never sets a beat); the lit count follows the time the speaker plays now
// (getOutputTimestamp); a key's time (performance.now / MIDI timeStamp) is put on the same clock, and the calibrated
// delay (cfg.lat, Practice › Rhythm › Delay) is taken off before it is judged, so the system's delay is never his error.
// Entry point for other screens (piece lessons): rcStart(id, { step, sesRun, back }) or a Today run
// { type: 'rc', ex: E.RC_SHCH_ONE_KEY } (the Shchedryk motif theme).
// S.rc = { u (theme), step, plan, st: idle | wake | nosound | run | res | done (a session run that ended) | stopped,
//          res (the last judged run, or { listen }), which, presses, M, t0, ... }
let rcRaf = 0, rcTm = 0;

const RC_LOOK = 0.2;

const rcOffs = [];

// performance.now() minus the audio clock (ms): the smallest of the last samples (currentTime moves in steps, so a
// sample taken just before a step is late by up to one step)
export function rcOff() {
  const a = ST.actx;
  if (!a) return 0;
  rcOffs.push(performance.now() - a.currentTime * 1000);
  if (rcOffs.length > 40) rcOffs.shift();
  return Math.min(...rcOffs);
}

// The audio-clock time (s) the speaker plays now.
function rcNow() {
  const a = ST.actx;
  if (!a) return 0;
  if (a.state !== 'running') return a.currentTime; // a stopped clock: the count stops too (never moves on in silence)
  try { const ts = a.getOutputTimestamp && a.getOutputTimestamp(); if (ts && ts.contextTime > 0) return ts.contextTime + (performance.now() - ts.performanceTime) / 1000; } catch (_) { /* not there */ }
  return a.currentTime - (a.outputLatency || 0);
}

const rcTrack = (o) => { if (S.rc) (S.rc.nodes || (S.rc.nodes = [])).push(o); return o; };

// The click (research: a woodblock is easier to follow than a beep): two short partials, beat 1 louder and higher.
function rcClick(at, k) {
  const a = ST.actx, parts = k === 'one' ? [[1250, 0.5], [2500, 0.18]] : k === 'and' ? [[760, 0.1], [1520, 0.035]] : [[900, 0.3], [1800, 0.1]];
  for (const [f, v] of parts) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(v, at + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
    o.connect(g).connect(a.destination); o.start(at); o.stop(at + 0.06); rcTrack(o);
  }
}

// The app's notes, piano-like: harmonics, a fast attack and decay; a long note sounds to its full value.
function rcTone(m, at, dur, vol = 0.2) {
  const a = ST.actx, f0 = 440 * Math.pow(2, ((m || 67) - 69) / 12), out = a.createGain();
  out.gain.setValueAtTime(0.0001, at); out.gain.exponentialRampToValueAtTime(vol, at + 0.005);
  out.gain.exponentialRampToValueAtTime(vol * 0.45, at + 0.25);
  out.gain.setValueAtTime(vol * 0.45, at + 0.26); out.gain.exponentialRampToValueAtTime(vol * 0.25, at + Math.max(0.3, dur - 0.05));
  out.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.08);
  out.connect(a.destination);
  for (const [h, v] of [[1, 1], [2, 0.35], [3, 0.15], [4, 0.06]]) { const o = a.createOscillator(), g = a.createGain(); o.type = h === 1 ? 'triangle' : 'sine'; o.frequency.value = f0 * h; g.gain.value = v; o.connect(g).connect(out); o.start(at); o.stop(at + dur + 0.1); rcTrack(o); }
}

// The tap pad sounds while it is held (a long note is heard as long).
let rcPadNote = null;

function rcPadOn() {
  try {
    rcPadOff();
    const a = audio(), t = a.currentTime, f0 = 440 * Math.pow(2, (67 - 69) / 12), g = a.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.005); g.gain.exponentialRampToValueAtTime(0.06, t + 0.6); g.connect(a.destination);
    const os = [[1, 1], [2, 0.35], [3, 0.12]].map(([h, v]) => { const o = a.createOscillator(), gg = a.createGain(); o.type = h === 1 ? 'triangle' : 'sine'; o.frequency.value = f0 * h; gg.gain.value = v; o.connect(gg).connect(g); o.start(t); return o; });
    rcPadNote = { g, os };
  } catch (_) { /* no sound */ }
}

function rcPadOff() {
  if (!rcPadNote || !ST.actx) { rcPadNote = null; return; }
  const t = ST.actx.currentTime, n = rcPadNote; rcPadNote = null;
  try { n.g.gain.cancelScheduledValues(t); n.g.gain.setValueAtTime(Math.max(0.0001, n.g.gain.value), t); n.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08); n.os.forEach((o) => o.stop(t + 0.1)); } catch (_) { /* over */ }
}

function rcTimers() { cancelAnimationFrame(rcRaf); clearTimeout(rcTm); rcRaf = 0; rcTm = 0; }

// Silences everything still scheduled (Close, Stop, a new run).
export function rcHush() {
  rcTimers();
  const R = S.rc;
  if (R) { clearTimeout(R.wtm); clearTimeout(R.pmTm); clearTimeout(R.pmTm2); R.pm = null; R.demo = false; pmFree(R); if (R.nodes) { for (const o of R.nodes) { try { o.stop(); o.disconnect(); } catch (_) { /* over */ } } R.nodes = []; } }
}

// The plan of the step on screen (listen = the app plays the reading bars: "Listen first").
function rcPlanNow(listen = false) {
  const R = S.rc;
  R.plan = E.rcPlan(R.u, { step: listen ? 'listen' : R.step === 'which' ? 'hear' : R.step, bpm: E.rcState(ST.data, R.u).bpm, song: SHCHEDRYK });
}

// o: { step, check, sesRun, back }. id: a theme, or an old (0.32.0) exercise id of it.
export function rcStart(id, o = {}) {
  const u = E.rcUnit(id);
  if (!u) return;
  stopListen();
  rcHush();
  try { audio(); latGuess(); } catch (_) { toast('No sound output available'); }
  if (E.rcMigrate(ST.data, Date.now())) saveData();
  const lat = latMs();
  S.rcSong = SHCHEDRYK;
  S.rc = { u: u.id, step: o.step || E.rcStepNow(ST.data, u.id), plan: null, sesRun: o.sesRun || null, check: !!o.check, st: 'idle', res: null, which: null, subOn: cfg.rhythm.sub !== 'off', presses: [], M: null, t0: null, h: 0, app: 0,
    lat: lat.ms || 0, latGuess: lat.guess, fb: null, nodes: [], back: o.back || (S.ses.on && o.sesRun ? 'home' : 'practice'), o, dirty: false, mt: 0, paint: {} };
  rcPlanNow();
  S.rcSel = u.id;
  if (S.screen === 'rcx') show('rcx'); else go('rcx');
}

// Another step of the same theme (a chip, Next).
function rcStep(step) {
  const R = S.rc;
  if (!R) return;
  rcHush(); rcPadOff();
  R.step = step; R.res = null; R.which = null; R.fb = null; R.st = 'idle'; R.presses = []; R.M = null; R.t0 = null;
  rcPlanNow();
  show('rcx');
}

export function rcMount() {
  const R = S.rc, tap = $('rctap');
  if (tap) {
    tap.addEventListener('pointerdown', (e) => { e.preventDefault(); tap.classList.add('dn'); rcKey(-1, true, performance.now()); });
    const up = () => { if (!tap.classList.contains('dn')) return; tap.classList.remove('dn'); rcKey(-1, false, performance.now()); };
    tap.addEventListener('pointerup', up); tap.addEventListener('pointercancel', up); tap.addEventListener('pointerleave', up);
  }
  if (R.step === 'which' && !R.which) { rcWhichNew(); return; }
  rcPaint();
}

function rcBegin() {
  const R = S.rc;
  let a;
  try { a = audio(); } catch (_) { toast('No sound output available'); return; }
  rcHush();
  // 0.35.1 (Viktor 2026-12-12, "Нет метронома звука"): a run never starts on a stopped sound clock. Give resume() a moment
  // (it is async even inside the tap), then ask for one tap that turns the sound on.
  if (a.state !== 'running') {
    R.st = 'wake'; R.fb = null;
    const w = R.wake = {};
    const go2 = () => { if (S.rc === R && R.wake === w && R.st === 'wake' && ST.actx === a && a.state === 'running') { R.wake = null; rcBegin(); } };
    try { const r = a.resume(); if (r && r.then) r.then(go2, () => {}); } catch (_) { /* the tap below */ }
    setTimeout(() => { if (S.rc === R && R.wake === w && R.st === 'wake') { R.st = 'nosound'; show('rcx'); } }, 600);
    show('rcx');
    return;
  }
  R.wake = null;
  const P = R.plan, beat = P.beatMs / 1000;
  rcOffs.length = 0; rcOff();
  R.ct = a.currentTime; R.ctAt = performance.now();
  // 0.41.2: with Piano click (Settings › Piano) the piano's own metronome gives the beat, like song Rhythm: its clicks are not
  // heard from the app. Its first click is only estimated (toggle send time + round trip), so the count-in ends on that grid.
  if (R.latApp == null) R.latApp = R.lat;
  const bpmI = Math.round(60000 / P.beatMs);
  R.pm = null; R.lat = R.latApp;
  let ci = P.count * P.sig;
  // 0.49.3: with Piano click the phone never clicks (beats, & clicks): a piano that did not confirm is still used (note on screen).
  if (Math.abs(60000 / P.beatMs - bpmI) < 0.01 && pmGo(bpmI, P.sig, R)) {
    ci = Math.max(P.count, 1) * P.sig;
    R.pm = { since: performance.now(), ci, bpm: bpmI, q0: P.quiet.length ? Math.min(...P.quiet) * P.sig : Infinity, q1: P.quiet.length ? (Math.max(...P.quiet) + 1) * P.sig : Infinity }; // quiet beats q0..q1: the piano is off
    R.lat = 0; // the piano's clicks and notes share its delay
    R.t0 = null;
  } else R.t0 = a.currentTime + 0.4 + ci * beat;
  R.h = -ci * 2; // next half beat to schedule
  R.app = 0; R.presses = []; R.M = null; R.res = R.res && R.res.listen && P.step === 'hear' ? R.res : null; R.st = 'run'; R.dirty = true; R.paint = {};
  R.fb = ['m', 'Count-in: ' + (P.sig === 3 ? '1 2 3' : '1 2 3 4') + (P.listen ? ', then listen' : ', come in on 1')];
  if (R.pm && !pm.state().ready) R.fb = ['m', PM_UNSURE];
  show('rcx');
  rcPump();
  const tick = () => { rcPump(); if (S.rc === R && R.st === 'run') rcTm = setTimeout(tick, 40); };
  rcTm = setTimeout(tick, 40);
  const f = () => { if (S.screen !== 'rcx' || S.rc !== R || R.st !== 'run') return; rcPaint(); rcRaf = requestAnimationFrame(f); };
  rcRaf = requestAnimationFrame(f);
}

// Fills the schedule up to RC_LOOK ahead of the audio clock; ends the run when the speaker is past its last bar.
function rcPump() {
  const R = S.rc, a = ST.actx;
  if (!R || R.st !== 'run' || !a) return;
  // The sound stopped during the run (Android took the audio away), or its clock stands still: stop, ask for a tap.
  if (a.currentTime !== R.ct) { R.ct = a.currentTime; R.ctAt = performance.now(); }
  if (a.state !== 'running' || (!document.hidden && performance.now() - R.ctAt > 1000)) { rcHush(); R.st = 'nosound'; R.fb = null; show('rcx'); return; }
  const P = R.plan, beat = P.beatMs / 1000, end = P.nBars * P.sig, horizon = a.currentTime + RC_LOOK;
  rcOff();
  if (R.pm && R.t0 == null) { // waiting for the piano's first click
    const g = pmGrid(P.beatMs);
    if (g) {
      let t0 = (g.t + R.pm.ci * P.beatMs - rcOff()) / 1000;
      while (t0 < a.currentTime + 0.1) t0 += P.sig * beat; // late: the count-in gets a bar longer
      R.t0 = t0;
      if (R.pm.q0 < Infinity) {
        // the click drops out for the quiet bars (the piano's metronome off), and the piano starts again for the bars after
        // them, its toggle sent one round trip early so that its first click lands on the beat (estimated, like the start)
        const at = (b) => (R.t0 + b * beat) * 1000 + rcOff() - performance.now();
        R.pmTm = setTimeout(() => { if (S.rc === R && R.pm) pmFree(R); }, Math.max(0, at(R.pm.q0) - 30));
        if (R.pm.q1 < end) R.pmTm2 = setTimeout(() => { if (S.rc === R && R.pm && R.st === 'run') pmGo(R.pm.bpm, P.sig, R); }, Math.max(0, at(R.pm.q1) - pm.state().est - 20));
      }
    } else if (performance.now() - R.pm.since > 2500) { // no estimated beat (the piano says its metronome is off): no click at all, never the phone's
      R.t0 = a.currentTime + 0.4 + P.count * P.sig * beat; R.h = -P.count * P.sig * 2;
      R.fb = ['m', PM_NONE];
    } else return;
  }
  while (R.t0 + (R.h / 2) * beat < horizon && R.h < end * 2) {
    const h = R.h++, at = R.t0 + (h / 2) * beat, b = Math.floor(h / 2), bar = Math.floor(b / P.sig), whole = h % 2 === 0;
    if (at < a.currentTime - 0.01) continue; // never a click that is already late (after a stall)
    if (b >= 0 && P.quiet.includes(bar)) continue;
    if (R.pm) continue; // Piano click: the piano clicks the beats; the phone makes no & clicks either
    if (whole) rcClick(at, (((b % P.sig) + P.sig) % P.sig) === 0 ? 'one' : 'beat');
    else if (P.sub && R.subOn) rcClick(at, 'and');
  }
  while (R.app < P.app.length && R.t0 + P.app[R.app].t * beat < horizon) {
    const n = P.app[R.app++], at = R.t0 + n.t * beat;
    if (at >= a.currentTime - 0.01) rcTone(n.m, at, n.d * beat * 0.95);
  }
  if ((rcNow() - R.t0) / beat > end + 0.3) rcEnd();
}

export const rcPos = (R) => (R.t0 == null ? null : (rcNow() - R.t0) / (R.plan.beatMs / 1000));

function rcMatchNow(R, pos) {
  const P = R.plan;
  return E.rcMatch(P.exp, R.presses, { beatMs: P.beatMs, win: P.win, any: P.anyKey, hold: P.hold, upTo: pos == null ? -Infinity : pos * P.beatMs - P.beatMs / 2 });
}

const rcCnt = (P, beats) => ((((Math.floor(beats + 1e-6) % P.sig) + P.sig) % P.sig) + 1);

export function rcKey(m, on, t) {
  if (cal && cal.st === 'tap') { if (on) calKey(t); return; }
  const R = S.rc;
  if (!R || S.screen !== 'rcx') return;
  if (m < 0) { if (on) rcPadOn(); else rcPadOff(); } // the tap pad has no sound of its own
  if (R.st !== 'run' || R.plan.listen || R.t0 == null) return;
  const P = R.plan, rel = t - (rcOff() + R.t0 * 1000) - R.lat;
  if (on) {
    if (rel < -P.beatMs * 0.6) return; // count-in
    if (P.roles && P.roles[Math.floor((rel + P.beatMs / 2) / (P.beatMs * P.sig))] === 'app') return; // the app's bar: listen
    R.presses.push({ t: rel, m: P.anyKey ? 0 : m, raw: m, up: null });
    R.M = rcMatchNow(R, rcPos(R));
    const j = R.presses.length - 1, i = R.M.notes.findIndex((n) => n.p === j), x = R.M.notes[i];
    R.fb = !x ? ['bad', P.anyKey ? 'Extra press: nothing to play here' : 'Not this key'] : x.kind === 'ok' ? ['ok', P.hold && P.exp[i].d >= E.RC.HOLD_MIN ? 'On time · now hold it' : 'On time'] : x.kind === 'early' ? ['warn', 'A little early'] : ['warn', 'A little late'];
  } else {
    let j = -1;
    for (let k = R.presses.length - 1; k >= 0; k--) if (R.presses[k].raw === m && R.presses[k].up == null) { R.presses[k].up = rel; j = k; break; }
    if (j >= 0) {
      R.M = rcMatchNow(R, rcPos(R));
      const i = R.M.notes.findIndex((n) => n.p === j);
      if (i >= 0 && R.M.notes[i].short) { const n = P.exp[i]; R.fb = ['warn', `Let go on ${rcCnt(P, rel / P.beatMs)}: hold until ${rcCnt(P, n.t + n.d)} comes`]; }
    }
  }
  R.dirty = true;
}

function rcPaint() {
  const R = S.rc;
  if (!R || S.screen !== 'rcx' || R.step === 'which') return;
  const P = R.plan, pos = R.st === 'run' ? rcPos(R) : null;
  if (R.st === 'run' && (R.dirty || performance.now() - R.mt > 120)) { R.M = rcMatchNow(R, pos); R.dirty = false; R.mt = performance.now(); }
  const big = $('rcbig');
  if (big) {
    const c = RV.bigCount(P, pos), k = c.n + '|' + c.w + '|' + c.cls;
    if (R.paint.big !== k) { R.paint.big = k; big.className = 'rcbig2' + c.cls; big.innerHTML = `<div class="n">${c.n}</div><div class="w">${c.w}</div>`; }
  }
  if (R.st === 'run') {
    const box = $('rcstaff'), ss = RV.staffState(P, { pos, M: R.M, presses: R.presses });
    const key = JSON.stringify([ss.lit, ss.res, ss.extra.length, Object.entries(ss.fill).map(([k, f]) => k + ':' + Math.round(f.v * 24) + f.c[6])]);
    if (box && R.paint.staff !== key) { R.paint.staff = key; box.innerHTML = RV.staffHtml(P, ss, window.innerWidth); }
  }
  const fb = $('rcfb');
  if (fb) { const t = R.fb ? R.fb[1] : ' ', c = 'rcfb ' + (R.fb ? R.fb[0] : 'm'); if (fb.textContent !== t) fb.textContent = t; if (fb.className !== c) fb.className = c; }
}

// Stopped before its end (the app hidden, a session sheet): nothing is stored.
export function rcAbort() {
  const R = S.rc;
  if (!R || (R.st !== 'run' && R.st !== 'wake')) return;
  rcHush(); rcPadOff();
  R.st = 'stopped'; R.fb = ['m', 'Stopped: a run cut short is not stored'];
  rcPlanNow();
  if (S.screen === 'rcx') show('rcx');
}

function rcEnd() {
  const R = S.rc;
  rcTimers();
  if (!R || R.st !== 'run') return;
  clearTimeout(R.pmTm); clearTimeout(R.pmTm2); R.pm = null; pmFree(R);
  const P = R.plan, ses = sesOwn(R);
  rcPadOff();
  if (P.listen) {
    if (P.step === 'hear') {
      E.rcHeard(ST.data, R.u, Date.now()); touch('task'); saveData();
      R.res = { listen: true };
      if (ses) R.sesRun.res = { pass: true, ex: R.u, step: 'hear' };
    }
    R.st = ses && P.step === 'hear' ? 'done' : 'idle'; R.fb = null;
    rcPlanNow();
    show('rcx');
    return;
  }
  if (!R.presses.length) { R.st = 'idle'; R.fb = ['m', 'Nothing was played: the run is not counted']; show('rcx'); return; }
  const M = E.rcMatch(P.exp, R.presses, { beatMs: P.beatMs, win: P.win, any: P.anyKey, hold: P.hold });
  const sc = E.rcScore(M, P, R.presses);
  const r = E.rcFinish(ST.data, P, sc, M, R.presses, { now: Date.now(), lat: R.lat, check: R.check });
  E.logAttempt(ST.data, r.entry);
  touch('task');
  saveData();
  R.res = { plan: P, sc, r, M, presses: R.presses.slice(), lat: Math.round(R.lat), latGuess: R.latGuess };
  R.fb = null;
  R.st = ses ? 'done' : 'res';
  if (ses) R.sesRun.res = { pass: sc.pass, ex: R.u, step: P.step };
  show('rcx');
}

// Which one: the app plays one bar of a pair, he taps the picture.
function rcWhichNew() {
  const R = S.rc, k = R.which ? R.which.k + 1 : Math.floor(Math.random() * 3);
  const q = E.rcWhichAsk(R.u, k);
  R.which = { ...q, pick: null, play: 'ask', wr: E.rcState(ST.data, R.u).wr || 0, done: false };
  show('rcx');
  clearTimeout(R.wtm);
  R.wtm = setTimeout(() => { if (S.rc === R && R.which && R.step === 'which') rcPlayBar(R.which.pair[R.which.ans], null); }, 350);
}

// One bar with its click; then(): the next bar (Play both). With Piano click (0.49.3) the piano clicks: it counts one bar in,
// the app plays the rhythm on the piano's next bar, and its metronome stops after the last bar.
function rcPlayBar(pat, slot, then = null, chain = false) {
  const R = S.rc;
  let a;
  try { a = audio(); } catch (_) { return; }
  const p = E.RC_PATS[pat], bpm = E.rcState(ST.data, R.u).bpm, beat = 60 / bpm, bm = beat * 1000;
  const keep = chain && R.demo && pmBy === R;
  if (!keep) rcHush();
  const fin = () => { if (R.demo) { R.demo = false; pmFree(R); } if (S.rc === R && R.which && R.step === 'which') { R.which.play = null; show('rcx'); } };
  const play = (t0, clicks) => {
    if (clicks) for (let b = 0; b < p.sig; b++) rcClick(t0 + b * beat, b === 0 ? 'one' : 'beat');
    for (const [t, d, r] of p.bar) if (!r) rcTone(67, t0 + t * beat, d * beat * 0.95);
    clearTimeout(R.wtm);
    R.wtm = setTimeout(() => { if (then && S.rc === R && R.which) then(); else fin(); }, Math.max(0, (t0 - a.currentTime) * 1000) + p.sig * bm + 250);
  };
  if (R.which) { R.which.play = slot; show('rcx'); }
  if (!keep && !(Number.isInteger(bpm) && pmGo(bpm, p.sig, R))) return play(a.currentTime + 0.15, true);
  R.demo = true;
  const since = performance.now();
  const wait = () => {
    if (!R.demo) return;
    const g = pmGrid(bm);
    if (!g) { if (performance.now() - since > 2500) play(a.currentTime + 0.15, false); else R.wtm = setTimeout(wait, 40); return; }
    const bar = p.sig * bm, k = Math.max(0, Math.ceil((performance.now() + 150 - g.t) / bar)); // the piano's first bar 0.15 s away or later
    play((g.t + k * bar - rcOff()) / 1000, false);
  };
  wait();
}

export function rcAct(a, v) {
  const R = S.rc;
  switch (a) {
    case 'rc-unit': case 'rc-start': rcStart(v); return true;
    case 'rc-step': if (R) rcStep(v); return true;
    case 'rc-go': case 'rc-again': if (R && R.st !== 'run') { rcPlanNow(); rcBegin(); } return true;
    case 'rc-listen': if (R && R.st !== 'run') { rcPlanNow(true); rcBegin(); } return true;
    case 'rc-stop': if (R) { rcHush(); rcPadOff(); R.st = 'idle'; R.fb = ['m', 'Stopped: a run cut short is not stored']; rcPlanNow(); show('rcx'); } return true;
    case 'rc-cont': if (R && sesOwn(R)) sesDrillDone(''); return true;
    case 'rc-pick': {
      const W = R && R.which;
      if (!W || W.pick != null) return true;
      W.pick = +v;
      const x = E.rcWhichPick(ST.data, R.u, W.pick === W.ans, Date.now());
      W.wr = x.wr; W.done = x.done;
      saveData();
      if (x.done) { R.st = sesOwn(R) ? 'done' : 'idle'; if (sesOwn(R)) R.sesRun.res = { pass: true, ex: R.u, step: 'which' }; }
      show('rcx');
      return true;
    }
    case 'rc-replay': if (R && R.which) rcPlayBar(R.which.pair[R.which.ans], null); return true;
    case 'rc-both': if (R && R.which) { const W = R.which; rcPlayBar(W.pair[0], 0, () => { if (S.rc === R && R.which === W) rcPlayBar(W.pair[1], 1, null, true); }); } return true;
    case 'rc-wnext': if (R) rcWhichNew(); return true;
    case 'rc-sound': // inside the tap: resume() is allowed to start the sound; the run starts from its count-in
      if (!R) return true;
      if (ST.actx && ST.actx.state === 'closed') ST.actx = null;
      try { audio(); } catch (_) { toast('No sound output available'); return true; }
      R.st = 'wake'; rcBegin(); return true;
    case 'rc-sub': if (R) { R.subOn = !R.subOn; cfg.rhythm.sub = R.subOn ? 'on' : 'off'; saveCfg(); const b = $('rcsub'); if (b) { b.classList.toggle('pri', R.subOn); b.setAttribute('aria-pressed', R.subOn); } } return true;
    case 'rc-cal': calStart(); return true;
    case 'rc-close': case 'rc-back':
      rcHush(); rcPadOff();
      if (R && R.st !== 'done') R.st = 'stopped';
      if (!R || R.back === 'practice') { S.ptab = 'rhythm'; cfg.rhythm.src = 'course'; }
      go(R && R.back ? R.back : 'practice'); return true;
  }
  return false;
}
