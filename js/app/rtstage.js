// js/app/rtstage.js: the Rhythm Trainer stages Along, Guided and Alone inside Songs › Rhythm (plan 2026-12-18, stage W2-E;
// the chips, the lane and Listen / See / Tap are stage D's rtrainer.js). Engine rules: engine/rtstage.js.
//
// The run itself is still rhythmmode.js (count-in, the clock, the judge); this file decides per stage what the app plays
// (Along: the app's hand and its fade; Alone: the reference), whether it clicks (Alone without the click = his own tempo),
// the Learning stop and its count-in from the bar, what lights on the screen piano, and the result: one short line after a
// run (Viktor 2026-12-17: no big card after a try) and the Result sheet with the numbers apart and the timeline.
import * as E from '../engine/index.js';
import * as RV from '../rtresult.js';
import { $, S, cfg, held, saveCfg } from './store.js';
import { ST } from './state.js';
import * as TR from './transport.js';
import { abandon, barAt, running, sbars, scored, setRange, smode, songBpm, tempoPct } from './songcore.js';
import { pm } from './hub.js';
import { laneClear, laneMark, laneOn, rstOf as stageOf } from './rtrainer.js';

// The stage of the trainer (stage D keeps it in S.sp.rst; the old Rhythm run is Guided). Only in free Songs practice: a
// lesson, Guided Learning, a drill or Join hands keep the old Rhythm run.
export const rstOf = (P) => (P && smode() === 'rhythm' ? stageOf(P) : null);
export const rtOn = (P) => !!P && E.RT_STAGES.includes(rstOf(P)) && (!P.o || !!P.o.rtst) && !S.ses.on && !P.drill && !P.join && !P.jn && scored(P.song);
export const rtc = () => E.rtDefaults(cfg.song.rt || {});
function rtSave(ch) { cfg.song.rt = { ...(cfg.song.rt || {}), ...ch }; saveCfg(); }
const errOf = (P) => rtc().err[rstOf(P)] || 'learn';
const midiOut = () => !!(S.midi.outputId && S.midi.outputs.find((x) => x.id === S.midi.outputId && x.connected));

// Before a run: Along follows the hands he picked (Right = the app plays the left, …); Alone hides what its helps took off.
export function rtPrep(P) {
  P.rtHide = null;
  if (!rtOn(P)) return;
  const st = rstOf(P), c = rtc();
  if (st === 'along') { const al = E.alongFor(P.hands, c.along); if (al !== c.along) rtSave({ along: al }); }
  if (st === 'alone') P.rtHide = { lane: !c.helps.lane, staff: !c.helps.staff, keys: !c.helps.keys };
  const k = [st, P.from, P.to, P.hands, c.along].join();
  if (P.rtK !== k) { P.rtK = k; P.rtLv = 0; P.rtStops = {}; } // the fade and the stop counts start again with new bars, hands or stage
}

// What the clock plays on top of the click: the app's notes (Along; Alone's reference) and the subdivision (Alone, help 2).
export function rtPlay(P) {
  if (!rtOn(P)) return {};
  const st = rstOf(P), c = rtc(), o = {};
  const app = st === 'along' ? E.alongApp(c.along) : st === 'alone' && c.helps.ref ? 'B' : null;
  if (app) {
    o.notes = E.winNotes(E.sliceNotes(P.song, P.from, P.to, app), P.win);
    o.noteVol = () => (st === 'along' ? E.alongLevel(rtc().along, P.rtLv) : E.REF); // read at each pass: the fade takes effect on the next one
    o.out = midiOut() ? 'midi' : 'phone';
  }
  if (st === 'alone' && !c.helps.sub) o.sub = 1;
  return o;
}
// The click: the Metronome switch as before (null), except Alone with its help 6 off: nothing clicks, his own tempo.
export function rtClick(P) {
  if (!rtOn(P)) return null;
  return rstOf(P) === 'alone' && !rtc().helps.click ? false : null;
}
// The judge's clock: Alone without the click reads the run at his own tempo.
export const rtClock = (P) => (rtOn(P) && rstOf(P) === 'alone' && !rtc().helps.click ? false : null);
// Alone without the click: the run ends when he has played the last notes and let go, or 2.5 s after his last key once the
// line of the set tempo is over; not when that line ends: at his own tempo he may be slower or faster than it.
export function rtEnd(P, t, over) {
  if (rtClock(P) !== false || !P.keys.length || !P.notes.length) return over;
  const idle = t - (P.lat || 0) - (P.keys[P.keys.length - 1][0] + P.t0);
  const end = Math.max(...P.notes.map((n) => n.t)), want = new Set(P.notes.filter((n) => Math.abs(n.t - end) < 1e-6).map((n) => n.m));
  const tail = P.keys.slice(-(want.size + 2)).map((k) => k[1]);
  const W = new Set(P.notes.map((n) => Math.round(n.t * 48))).size;
  let G = 0, prev = -1e9;
  for (const k of P.keys) { if (k[0] - prev > 60) G++; prev = k[0]; }
  if (G >= W - 1 && [...want].every((m) => tail.includes(m)) && !held.size && idle > 400) return true; // he played to the end and let go
  return over && idle > 2500;
}
// count-in bars: one after a Learning stop
export const rtCin = (P) => (P.rtCin1 ? 1 : 'auto');
// the run's first bar: the bar a Learning stop counts in from, else the range's
export const rtBar = (P) => (P.rtw ? P.rtw.bar : P.from);

// ---------- Learning: stop, count in from the bar, go on ----------
// startRun calls this after the bars are set: a Go after a stop plays from that bar to the end of the range (a window run,
// logged only, like a start in the middle).
export function rtWin(P) {
  P.rtCin1 = false;
  if (P.rtFrom == null) return;
  const bar = P.rtFrom;
  P.rtFrom = null;
  P.rtCin1 = true;
  if (bar <= P.from) return;
  P.rtw = { bar, base: P.win };
  P.win = E.startWin(sbars(), P.from, P.to, bar);
}

// The run has its grid (goOn): the watch starts on it.
export function rtArm(P, fromBeat) {
  P.rtHalt = null;
  if (rtOn(P)) laneClear();
  P.rtWatch = rtOn(P) && errOf(P) === 'learn' && !P.pm ? E.learnWatch({ notes: P.notes, beatMs: P.bm, t0: P.t0, fromBeat, clickMs: P.bm * E.clickUnit(sbars()[P.from]) }) : null;
}

// Each frame while the line runs: true when the run was stopped here.
export function rtTick(P, t) {
  if (!P.rtWatch) return false;
  const now = t - (P.lat || 0);
  if (P.rtHalt) { if (now >= P.rtHalt.at) { rtStop(P); return true; } return false; }
  const r = P.rtWatch.step(P.keys, now, P.cinKeys || []);
  if (!r) return false;
  // the clock stops at the end of the beat it is in
  let at = now;
  if (P.job && TR.running(P.job)) { const ub = TR.beatAt(P.job, t); at = P.job.perf(P.job.map.timeOf(Math.floor(ub + 1e-3) + 1)) - (P.lat || 0); }
  P.rtHalt = { ...r, at };
  return false;
}

function rtStop(P) {
  const h = P.rtHalt;
  P.rtHalt = null;
  P.rtWatch = null;
  abandon('rtstop');
  if (P.job) { TR.stop(P.job); P.job = null; }
  if (P.pm) { P.pm = false; pm.stop(); }
  P.rs = 'idle';
  const bs = sbars(), bar = barAt(h.t), from = E.restartBar(bs, h.t, P.from);
  P.rtStops = P.rtStops || {};
  P.rtStops[bar] = (P.rtStops[bar] || 0) + 1;
  const lf = Math.max(P.from, Math.min(from, P.to - 2));
  const count = E.barClicks(bs[from]).map((c) => c.k + 1).join(' ');
  P.rtStop = { bar, from, why: h.why, ms: h.ms, count, twice: P.rtStops[bar] >= 2 && P.to - P.from > 2 ? { from: lf, to: Math.min(P.to, lf + 2) } : null };
  P.fb = ''; P.fbc = '';
  ST.dirty = true;
}

// Go (or any key) after a stop: one bar counted in from that bar.
export function rtGoFrom(P) {
  if (!P.rtStop) return false;
  P.rtFrom = P.rtStop.from;
  P.rtStop = null;
  return true;
}

// A key of the run (rhythmmode keyIn): its early / late mark on the lane, against the click, while he plays (Guided's help).
export function rtKeyMark(P, n, t) {
  if (!rtOn(P) || !laneOn(P) || P.T == null) return;
  const b0 = sbars()[P.rb ?? P.from];
  laneMark({ t: n.t, ms: Math.round(t - (P.t0 + (n.t - b0.t) * P.bm)), h: n.h, hitch: false });
}

// ---------- after a run ----------
// The run's fields for the record: stage, Learning / Performance, Along and its level, Alone's helps off. The app playing his
// own part makes the run help (logged only, res.hint), as a Hint or Listen does.
export function rtTag(P) {
  if (!rtOn(P)) return {};
  const st = rstOf(P), c = rtc();
  const ts = { s: st, e: errOf(P) === 'learn' ? 'l' : 'p', ...(st === 'along' ? { a: c.along, v: E.alongLevel(c.along, P.rtLv) } : {}), ...(st === 'alone' ? { h: E.helpsOff(c.helps) } : {}) };
  const own = E.appOwnPart(st, c.along, c.helps, P.rtLv);
  return { ts, ...(own ? { hint: 1 } : {}) };
}

// After the judge: the fade steps down after a clean pass, Alone counts clean runs for its next help, the short line.
export function rtAfter(P, x) {
  if (!rtOn(P)) return false;
  const st = rstOf(P), c = rtc(), J = x.J, N = J.numbers;
  const clean = x.pass && !J.hitches.length && !J.stops.length && J.enough;
  if (st === 'along' && c.fade && c.along !== 'quiet' && clean) P.rtLv = Math.min(E.ALONG_FADE.length - 1, (P.rtLv || 0) + 1);
  if (st === 'alone') (P.rtHist || (P.rtHist = [])).push({ clean, hk: E.helpsOff(c.helps).join() });
  const help = st === 'alone' ? E.helpOffer(P.rtHist || [], c.helps) : null;
  const worst = N && N.moves && N.moves.worst && N.moves.worst[0];
  const lf = worst ? Math.max(P.from, worst.bar - 1) : null;
  const loop = worst && P.to - P.from > 2 ? { from: lf, to: Math.min(P.to, lf + 2) } : null;
  P.rtj = { J, pass: x.pass, perf: x.perf, st, err: errOf(P), rows: E.tlRows(J, P.notes, P.bm), rb: rtBar(P), to: P.to, bm: P.bm, tempoLine: x.tempoLine, say: x.say, lad: x.lad || '', conf: x.conf || '', spread: x.spread || null, loop, offer: P.offer || null, help, bpm: Math.round(songBpm(P.song)), hands: P.hands, at: Date.now() };
  // the marks under the notes follow the judge: one slip is one mark, the notes after it on his new phase are on time
  const byT = new Map(J.onsets.map((o) => [Math.round(o.t * 48), o]));
  for (const [n, s] of P.st || []) {
    const o = byT.get(Math.round(n.t * 48));
    if (!o || o.v === 'miss' || s.j === 'miss' || !s.j) continue;
    s.j = o.v === 'ok' ? 'ok' : (o.r ?? o.d) < 0 ? 'early' : 'late';
  }
  // the lane's marks from the judge too: one slip is one red mark, the onsets after it are measured on his new phase
  if (laneOn(P)) {
    laneClear();
    const hs = new Map();
    for (const n of P.notes) { const k = Math.round(n.t * 48); if (!hs.has(k)) hs.set(k, n.h); }
    for (const o of J.onsets) if (o.at != null) laneMark({ t: o.t, ms: o.v === 'hitch' || (J.clock && !J.ignoredClick) ? o.d : o.r ?? o.d, h: hs.get(Math.round(o.t * 48)) || null, hitch: o.v === 'hitch' });
  }
  P.res = ''; // no card after a try: the short line and the Result sheet
  if (P.nx && P.nx.kind !== 'back') P.nx = null; // nor the Next card of the song path: the trainer stays on these bars (Back from a loop stays)
  P.fb = RV.shortLine({ pass: x.pass, J, perf: x.perf }) + (x.pass ? '' : J.why(x.perf) ? ' · ' + J.why(x.perf) : '');
  P.fbc = x.pass ? 'ok' : 'warn';
  // the bar with the most events (a slip or a wrong note is one) keeps its Loop bar button when no move is offered
  const bad = new Map();
  for (const i of J.issues) bad.set(i.bar, (bad.get(i.bar) || 0) + 1);
  const wb = [...bad.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  P.sumBar = !loop && wb && !x.pass ? wb[0] : null;
  return true;
}

// buttons on the line after a run
export function rtBtns(P) {
  const R = P.rtj;
  if (!rtOn(P) || !R || P.rs !== 'done') return [];
  const b = ['<button class="btn pri" data-act="rte" data-x="res">Result</button>'];
  if (R.offer) b.push(`<button class="btn" data-act="song-tempo-to" data-v="${R.offer.to}">${R.offer.kind === 'down' ? 'Slower' : 'Try'} ${R.offer.to} bpm</button>`);
  if (R.help) b.push(`<button class="btn" data-act="rte" data-x="helpoff" data-v="${R.help.k}">Turn off: ${R.help.label}</button>`);
  else if (R.loop) b.push(`<button class="btn" data-act="rte" data-x="loop2" data-v="${R.loop.from}">Loop ${R.loop.from + 1}–${R.loop.to}</button>`);
  return b;
}

const HN = { R: 'right hand', L: 'left hand', B: 'both hands' };
export function rtSheetHtml(P) {
  const R = P.rtj;
  if (!R) return '';
  const name = { along: 'Along', guided: 'Guided', alone: 'Alone' }[R.st];
  return RV.resultSheet({ title: `Bars ${R.rb + 1}–${R.to} · ${HN[R.hands]} · ${R.bpm} bpm`, sub: `${name} · ${R.err === 'learn' ? 'Learning' : 'Performance'} · ${R.pass ? 'passed' : 'not yet'}${R.J.clock ? '' : ' · no click: read at your own tempo'}`, J: R.J, pass: R.pass, perf: R.perf, tempoLine: R.tempoLine, lad: R.lad, conf: R.conf, spread: R.spread, rows: R.rows, bars: sbars(), from: R.rb, to: R.to, hitches: R.J.hitches, stops: R.J.stops, bm: R.bm, say: R.say, loop: R.loop, offer: R.offer, help: R.help });
}

// ---------- the screen ----------
// #rtline (stage D's element under the lane): the stop banner and the stage line; the beat dots move each frame.
export function rtePaint(P, phT) {
  const el = $('rtline');
  if (!el) return;
  if (!rtOn(P)) { if (el.dataset.rte) { el.dataset.rte = ''; el.dataset.k = ''; } return; }
  const st = rstOf(P), c = rtc(), bs = sbars(), b0 = bs[P.from] || bs[0];
  const M = E.metreOf(b0);
  const x = { st, al: c.along, fade: c.fade, lv: E.alongLevel(c.along, P.rtLv), helps: c.helps, err: errOf(P), beats: M.beats, cinBars: E.countIn(b0, P.bm || 600, {}).bars };
  // after a Learning stop the banner says it all: the stage line keeps its switch, not its text (the staff keeps its room, 0.70.0)
  const html = P.rtStop ? RV.stopLine(P.rtStop) + '<div class="rtq">' + RV.stageLine(x) + '</div>' : RV.stageLine(x);
  if (el.dataset.k !== html) { el.dataset.k = html; el.dataset.rte = '1'; el.innerHTML = html; }
  const dots = $('rtbeats');
  if (dots) {
    let on = -1;
    if (P.job && TR.running(P.job) && (running(P) || P.cinEnd)) {
      const J = P.job, ub = TR.beatAt(J, performance.now()) + (J.ci ? J.ci.beats : 0), k = Math.floor(ub / M.unit + 1e-6);
      on = ((k % M.beats) + M.beats) % M.beats;
    } else if (phT != null && running(P)) {
      const b = bs[barAt(phT)];
      on = Math.floor((phT - b.t) / M.unit + 1e-6);
    }
    const key = String(on);
    if (dots.dataset.on !== key) { dots.dataset.on = key; [...dots.children].forEach((d, i) => d.classList.toggle('now', i === on)); }
  }
}

// The screen piano in Along / Guided / Alone (key hints on): the keys of the notes sounding now and of the next one, from one
// beat ahead. Never letters (the eye still gives them). null = the old rule.
export function rtKeys(P, phT) {
  if (!rtOn(P) || (P.rtHide && P.rtHide.keys) || phT == null || P.rs !== 'run') return null;
  return P.notes.filter((n) => (n.t <= phT + 0.05 && phT < n.t + n.d) || (n.t > phT && n.t - phT <= 1));
}

// ---------- actions (data-act="rte") ----------
export function rteAct(x, v, restart) {
  const P = S.sp;
  if (!P) return;
  const c = rtc();
  if (x === 'along') { abandon('switched'); rtSave({ along: v }); P.hands = E.alongUser(v); P.rtLv = 0; restart(); return; }
  if (x === 'fade') { rtSave({ fade: !c.fade }); P.rtLv = 0; return; }
  if (x === 'err') { rtSave({ err: { ...c.err, [rstOf(P)]: v } }); restart(); return; }
  if (x === 'help') { rtSave({ helps: { ...c.helps, [v]: !c.helps[v] } }); restart(); return; }
  if (x === 'helpoff') { rtSave({ helps: { ...c.helps, [v]: false } }); P.rtHist = []; S.sheet = null; restart(); return; }
  if (x === 'res') { S.sheet = 'rtres'; return; }
  if (x === 'go') { if (rtGoFrom(P)) restart(true); return; }
  if (x === 'again') { S.sheet = null; restart(true); return; }
  if (x === 'loop2') { // practise the move: 2 bars, Guided, Learning, looped (Back returns to the bars he had)
    const f = Math.max(0, +v), to = Math.min(sbars().length, f + 2);
    S.sheet = null; P.rtStop = null;
    setRange(f, to, P.loop || { from: P.from, to: P.to, win: P.win || null, tempo: tempoPct(P.song) });
    P.rst = 'guided';
    if (c.err.guided !== 'learn') rtSave({ err: { ...c.err, guided: 'learn' } });
    restart(true);
  }
}
