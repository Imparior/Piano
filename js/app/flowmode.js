// js/app/flowmode.js: Flow on the song screen (stages F3 to F6). Free Flow: he plays at his own tempo, the cursor goes where
// his hands are, nothing waits and nothing is red while he plays; the result comes after the pass (js/engine/flowrun.js),
// every pass is a stored try of its own (mode notes | recall, field fl). Guided (cfg.flow.mode, js/app/flowguide.js): the
// same passes, played on a click that never waits, and judged against it.
//
// P.flow = { pass, mode, hands  the pass that is going (null = none) and what it is played in
//            wait               'open' any key starts | 'go' the same after Play | 'after' a result is shown: the first notes or Play
//            last               the pass before, until its keys are let go (their hold times go into the stored row)
//            res, resK, show    the last result, the bars it belongs to, whether its card is open
//            sel, hist          the tapped move under the staff (its index in res.r.gaps) or 'more'; its earlier tries
//            back               { from, to, at } the bars to go back to after "Practice 17 → 18" (shown while on `at`)
//            cmp                Compare is open (F5): what sounds (js/app/replay.js), null = the result as it is
//            hits               the onsets (beats) he struck in this pass: green on the sheet
//            play               Listen: the written notes sound { at, lit }
//            buf, keyT, bm      keys that did not start a pass, the last key's time, ms per beat for the next pass
//            g }                the guided run that is going (flowguide.js), null = none
import { inSes } from './today.js';
import * as E from '../engine/index.js';
import { S, cfg, held, saveCfg, saveProg, songLog } from './store.js';
import { ST } from './state.js';
import { MODE_CODE, SC, beatMsOf, flowOn, goStep, pidOf, sbars, setRange, smode, tempoPct } from './songcore.js';
import { flowRecords } from './flowhist.js';
import { AGAIN, flowArcs, flowNext, flowRibbon, joinArc } from '../flowview.js';
import { runRes, saveSoon } from './songrun.js';
import { pedalPd, pedalRows, pedalSeed } from './accomp.js';
import { eyeOff, eyeRowsOf } from './eye.js';
import { breakFeed, touch } from './hub.js';
import { dropRaw, keepRaw, logRaw } from './rawrun.js';
import { songMode } from './songact.js';
import { comparePlay, compareStop, ownBm, pianoOut, playing, takeStart, targetBm } from './replay.js';
import { paintSong } from './songpaint.js';
import { noteError } from './diary.js';
import { platesShut, show } from './screens.js';
import { tryOff, tryOn } from './tries.js';
import { loadVoice } from './transport.js';
import { guideAt, guideCfg, guideSet, guided, guidedKey, guidedRetune, guidedStart, guidedStop, guidedTick, guidedUp, guideRecord, kill, clickPiano, setGuideBpm, tempoCfg, tempoInfo } from './flowguide.js';
import { latMs } from './songcore.js';
import { pianoClick } from './hub.js';
import { gdFlowRun } from './guided.js';
import { barKnown, clickStep, trainAct, trainBack, trainContext, trainDone, trainEnter, trainLeave, trainModel, trainOn, trainPlayed, trainShown, trainSync } from './flowtrain.js';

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
  if (m === 'rhythm' || m === 'perf') { songMode(P.learnAs || 'notes'); return; } // Notes or From memory, as Learn had it
  saveCfg();
  show('song');
}

const resKey = (P) => [P.song.id, P.from, P.to, P.hands, smode()].join();

// The screen (or its bars, hands, mode) is new: any key starts. The last result stays only for the same bars.
export function flowReady(P) {
  const old = P.flow || {}, k = resKey(P), same = !!old.res && old.resK === k;
  if (old.g) kill(old.g); // abandon() has ended it; a click must never go on behind a new screen
  P.flow = { pass: null, wait: same ? 'after' : 'open', last: old.last || null, res: same ? old.res : null, resK: k, show: same && old.show, buf: [], keyT: old.keyT || 0, bm: same ? old.bm : 0, note: '', sel: same ? old.sel ?? null : null, hist: same ? old.hist : null, back: old.back || null, cmp: same && old.cmp ? { ...old.cmp, at: null, lit: null, part: null } : null, g: null };
  P.idx = 0;
  trainSync(P);
}

/* ---------- a pass ---------- */
function begin(P, t) {
  const F = P.flow;
  Object.assign(F, { pass: E.createPass({ notes: P.notes, bars: sbars(), from: P.from, to: P.to, bm: F.bm || beatMsOf(P.song) }), mode: smode(), hands: P.hands, note: '', sel: null, hist: null, cmp: null, hits: new Set(), play: null });
  Object.assign(P, { live: true, t0: t, keys: F.pass.keys, lo: [], help: false, eyeRows: P.eyeRows || [] });
  tryOn(P);
}

// a guided run's pass: the first key of the run, or of its next loop (flowguide.js)
export function guidedBegin(P, t, bm) {
  P.flow.bm = bm;
  begin(P, t);
}
// ... and its end. why as finish(): null = played to the end
export function guidedDone(P, why) { finish(P, why, true); }
// End whatever goes on: a guided run with its click, or a free pass. quiet: the caller paints.
export function flowStop(P, why, quiet = false) {
  if (P.flow.g) guidedStop(P, why || 'stopped', quiet);
  else finish(P, why, quiet);
}

function press(P, m, t, vel) {
  const F = P.flow, r = F.pass.press(m, t, vel);
  if (r.end) { finish(P); return r.end; }
  P.idx = Math.min(P.steps.length, r.at + 1);
  const w = F.pass.W[r.at];
  if (w && w.ns.some((n) => n.m === m)) F.hits.add(w.t);
  return '';
}

export function flowKey(P, m, on, t, vel) {
  const F = P.flow;
  if (!F || !P.steps.length) { paintSong(); return; }
  if (!on) {
    for (const p of [F.last, F.pass]) { const k = p && p.release(m, t); if (k && k.row) { k.row[3] = k.hold; saveSoon(); } }
    if (F.g) guidedUp(F.g, m, t);
    return; // letting a key go moves nothing on the sheet (the keys are painted with the next frame)
  }
  compareStop(); // he plays: what sounds is stopped
  if (P.gflow) P.gflow.play = null;
  const tr = trainOn() ? P.trn : null, spot = P.gflow && P.gflow.spot; // a connection starts on its first note
  if (tr && !tr.spot) { paintSong(); return; } // the list of connections: nothing to play
  const quiet = t - F.keyT;
  F.keyT = t;
  if (F.g) { guidedKey(P, m, t, vel); paintSong(); return; }
  if (guided()) return; // Guided waits for Play: he may try a place while he reads
  let how = '';
  if (F.pass) { how = press(P, m, t, vel); if (!how) { paintSong(); return; } }
  const first = P.steps[0].ids.includes(m), loop = !P.gflow && !!cfg.flow.loop;
  // the trainer starts on the connection's first note only: a key tried while the hand finds its place is not a try
  if (how === 'again' || first || (!tr && !spot && (F.wait !== 'after' || (loop && quiet >= AGAIN_MS)))) {
    const buf = F.buf.filter((k) => t - k.t <= BUF_MS);
    F.buf = [];
    begin(P, buf.length ? buf[0].t : t);
    if (tr) trainPlayed(P);
    for (const k of [...buf, { m, t, vel }]) press(P, k.m, k.t, k.vel);
  } else {
    F.buf = [...F.buf.slice(-9), { m, t, vel }];
    if ((tr || spot) && !F.pass && quiet >= AGAIN_MS) F.note = 'Start with the first bright note.';
    else if (!tr && !spot && !F.pass && F.show && quiet >= AGAIN_MS) F.note = AGAIN; // the result stays; the line says how to go on
  }
  paintSong();
}

// From the frame loop: has the pass ended?
export function flowTick(P, t) {
  if (P.flow && P.flow.g) { guidedTick(P, t); return; }
  const F = P.flow, e = F && F.pass && F.pass.tick(t, held.size);
  if (e) finish(P, e === 'left' ? 'left' : null);
}

// The pass is over: judge it, store it, show it. why = null played to the end | 'left' | 'stopped' | 'switched' broken off.
export function finish(P, why = null, quiet = false) {
  const F = P.flow, p = F.pass;
  if (!p) return;
  if (p.done && why) why = null; // the last notes were already played
  eyeOff(true, true);
  const tr = trainOn() && P.trn && P.trn.spot, sit = P.gflow; // sit = a Flow step of Start Learning
  const small = !!(tr || (sit && sit.spot)); // a window of a few notes around one connection
  // the trainer always shows the notes (it is the move that is practised), so its tries are never "from memory"
  const eyes = eyeRowsOf(P), mode = small ? 'notes' : F.mode;
  F.pass = null; F.last = p; F.buf = [];
  P.live = false;
  const reset = () => { P.t0 = 0; P.ped = []; P.eyeRows = []; P.sawLetters = false; P.keys = []; P.lo = []; P.help = false; P.idx = 0; pedalSeed(P); };
  let x = null, stored = false, raw = null, click = null;
  try {
    // his keys are kept before anything reads them: what breaks the judge does not lose them
    P.keys = p.keys.map((k) => [Math.round(k.t - p.t0), k.m, k.vel, k.hold, null, 2]);
    P.help = mode === 'recall' && eyes.some((r) => r[0] + r[1] > 0); // the notes were shown while he played
    const clk = guideRecord(P, p.t0); // Guided: the click this pass was played on
    const of = () => ({ ...runRes(P), ...pedalRows(P), mode, stage: 'practice', metro: false, loop: false, ...(clk ? clk.row : {}) });
    const key = (a) => E.rangeKey(a, P.to);
    raw = keepRaw(pidOf(P), key(P.from), { ...of(), end: 'unjudged', bar: P.from, step: 0, steps: P.steps.length, errs: 0, ms: Math.round(p.keys[p.keys.length - 1].t - p.t0) });
    x = p.result({ cut: !!why, grid: clk && clk.grid, ped: (P.ped || []).map((e) => ({ t: e.t - p.t0, down: !!e.down })), eye: eyes.map((r) => [r[0], r[0] + r[1]]), rules: small ? { ...E.tolRules(tempoCfg().tol), gapsMin: 1 } : E.tolRules(tempoCfg().tol) });
    if (!x || x.onsets < Math.min(E.FLOW_RUN.minOnsets, p.W.length)) { // a brushed key, not a try of these bars
      dropRaw(); reset(); tryOff(P);
      ST.dirty = true;
      return;
    }
    P.keys = x.rows; P.lo = x.lo;
    if (clk) click = clk.guide;
    const ctx = { song: P.song, fl: E.flowTag(x.r, small ? 'trainer' : clk ? 'guided' : 'free') }, row = { ...of(), errs: x.errs, ms: x.ms, missed: x.missed };
    Object.assign(row, pedalPd(P, { ...row, range: key(x.from) }));
    if (why) E.logAbandoned(ST.prog, pidOf(P), key(x.from), { ...row, end: why, bar: x.bar, step: x.step, steps: x.steps }, raw.t, sbars(), ctx);
    else E.recordRun(ST.prog, pidOf(P), key(x.from), row, raw.t, sbars(), ctx);
    stored = true;
    saveProg();
    dropRaw();
    P.rn++; P.runs++;
    P.recent.push({ mode: MODE_CODE[mode], from: x.from, to: P.to, hands: P.hands, ok: !why && !x.errs && !P.help, tempo: clk ? clk.row.tempo : tempoPct(P.song) });
    if (P.recent.length > 40) P.recent.shift();
    if (!why) breakFeed({ ok: !x.errs });
    touch('run');
    if (tr) trainDone(P, x, { why, click: !!clk });
    trainContext(P, x);
  } catch (err) {
    noteError(err);
    if (!stored && raw) logRaw(raw);
  }
  tryOff(P);
  const { ped } = pedalRows(P); // read before reset() lets the try go
  reset();
  if (tr) { // the trainer says it in one line: no result card, the next try starts with the first notes
    F.res = null; F.show = false;
    if (!x && !stored) F.note = 'The app could not judge this pass. Your keys are saved.';
  } else if (sit) { // no result card: the sitting says it in one line, the ribbon stays under the notes
    F.res = null; F.show = false;
    if (x) { sit.last = small ? { ...x.r, conf: 'fair' } : x.r; sit.n++; }
    F.note = x || stored ? '' : 'The app could not judge this pass. Your keys are saved.';
  } else if (x) {
    const { r } = x;
    if (r.conf !== 'low' && r.bm && !click) F.bm = r.bm;
    F.res = asResult(P, { r, errs: x.errs, missed: x.missed.length, from: x.from, to: P.to, bar: x.bar, end: why, mode, stored, hands: P.hands, keys: x.rows, ped, row: { range: E.rangeKey(x.from, P.to), hands: P.hands, mode, keys: x.rows, ped, bpm: click ? click.bpm : undefined }, ...(click ? { guide: click } : {}) });
    raise(P);
    F.resK = resKey(P);
    F.sel = null; F.hist = null; F.cmp = null;
    F.show = !cfg.flow.loop || !!why;
  } else F.note = stored ? '' : 'The app could not judge this pass. Your keys are saved.';
  F.wait = 'after';
  ST.dirty = true;
  if (sit && x) { try { gdFlowRun(P, x, { why }); } catch (err) { noteError(err); } }
  if (!quiet) paintSong();
}

/* ---------- the result: what to say next ---------- */
let serial = 0;
// A result gets its number (the staff is drawn again for a new one), the song's bars and the one recommendation.
function asResult(P, res) {
  res.id = ++serial;
  res.bars = sbars();
  res.next = null;
  try { res.next = flowNext(res, { ...historyOf(P, res), nBars: res.bars.length }); } catch (err) { noteError(err); }
  return res;
}

// "Raise it without asking": the suggested faster tempo is taken at once (in a loop, from the next bar line)
function raise(P) {
  const F = P.flow, n = F.res && F.res.next;
  if (!n || n.k !== 'faster' || !tempoCfg().raise) return;
  guidedRetune(P, n.bpm);
  F.res.next = { k: 'raised', tip: `The click is now ${n.bpm} bpm: three clean tries at ${F.res.guide.set} bpm.` };
}

// From his stored tries with these hands: clean, even tries in a row on these bars, and the places where a pause keeps
// coming back (3 of the last 5 tries that played over it)
function historyOf(P, res) {
  const rows = songLog().filter((e) => e && e.fl && !e.win && e.song === P.song.id && e.hands === P.hands && typeof e.range === 'string');
  const key = res.from + '-' + res.to;
  let goodRuns = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].range !== key) continue;
    const f = rows[i].fl;
    if (!(f.co === 1 && f.rh >= 0.9 && f.no >= 0.9)) break;
    goodRuns++;
  }
  const habitual = new Set();
  for (const g of res.r.gaps) {
    if (g.kind !== 'pause' && g.kind !== 'stop') continue;
    const over = rows.filter((e) => { const [a, b] = e.range.split('-').map(Number); return a <= g.fromBar && b > g.bar; }).slice(-5);
    if (over.filter((e) => (e.fl.h || []).some((h) => Math.abs(h[0] - g.to) < 0.03)).length >= 3) habitual.add(g.to);
  }
  // Guided, a try just played: a faster or slower click from his last runs of these bars (F7)
  let offer = null;
  if (res.guide && !res.t && tempoCfg().suggest) {
    const runs = rows.filter((e) => e.range === key && e.fl.c === 'guided').map((e) => ({ set: (e.clk && e.clk.set) || e.bpm, rh: e.fl.rh, no: e.fl.no, co: e.fl.co, cf: e.fl.cf, halts: !!(e.fl.h || []).length, done: !e.ab }));
    offer = E.flowTempoOffer(runs, { set: res.guide.set, written: P.song.bpm || 80 });
  }
  return { goodRuns, habitual, offer, known: barKnown(P, P.hands) };
}

// The last 8 tries over the bar line of a tapped move, oldest first: read from the Flow records of the whole history
async function loadHist(P, i) {
  const F = P.flow, res = F.res, g = res && res.r.gaps[i];
  if (!g || !res.stored || !(g.line && g.bar > g.fromBar)) return;
  const mem = res.mode === 'recall' ? 1 : 0;
  let out = [];
  try {
    for (const c of await flowRecords()) {
      if (c.skip || c.song !== P.song.id || c.hands !== P.hands || c.mem !== mem || c.stage === 'explore' || !(c.cf > 0 || c.win)) continue;
      for (const [f, t, ex, k] of c.x) if (f === g.fromBar && t === g.bar) out.push([c.t, ex, k > 0]);
    }
  } catch (err) { noteError(err); }
  out = out.sort((a, b) => a[0] - b[0]).slice(-8).map(([, ex, h]) => [ex, h]);
  if (S.sp !== P || P.flow !== F || F.sel !== i || F.res !== res) return;
  F.hist = out;
  paintSong();
}

// Other bars, still in Flow; the bars that were open stay one tap away
function practise(P, from, to) {
  const back = { from: P.from, to: P.to };
  setRange(from, to);
  const F = S.sp && S.sp.flow;
  if (F && (back.from !== from || back.to !== to)) { F.back = { ...back, at: [from, to] }; paintSong(); }
}

// A stored try (Progress: the strip of the last tries), read again from its keys and laid on its bars
function showTry(id) {
  const P = S.sp;
  if (!P || P.o || P.gd || inSes(P)) return;
  const row = songLog().find((e) => e && E.attemptId(e) === id), r = row && E.flowOfRow(row, P.song, null, E.tolRules(tempoCfg().tol));
  if (!r || !r.evs.length) return;
  compareStop();
  if (P.flow && (P.flow.pass || P.flow.g)) flowStop(P, 'switched', true);
  const mode = E.attemptShown(row) ? 'notes' : 'recall', [from, to] = row.range.split('-').map(Number);
  if (smode() !== mode) songMode(mode);
  flowEnter();
  if (P.from !== from || P.to !== to || P.hands !== row.hands) { SC().hands = P.hands = row.hands; saveCfg(); setRange(from, to); } else show('song');
  const F = P.flow;
  if (!F) return;
  let reach = from;
  while (reach + 1 < to && sbars()[reach + 1].t <= (r.reach ?? r.from) + 1e-6) reach++;
  F.res = asResult(P, { r, errs: row.errs || 0, missed: (row.missed || []).length, from, to, bar: reach, end: row.ab ? row.end || 'left' : null, mode, stored: true, t: row.t, row, hands: row.hands, keys: row.keys, ped: row.ped, ...(row.clk ? { guide: { bpm: row.bpm, set: row.clk.set || row.bpm, from: row.bpm, to: row.bpm } } : {}) });
  Object.assign(F, { resK: resKey(P), show: true, wait: 'after', sel: null, hist: null, note: '', cmp: null });
  platesShut();
  ST.dirty = true;
  paintSong();
}

// Listen (0.105.0): the written notes of these bars, at the click's tempo or the one set for the song
function hearRef(P) {
  const F = P.flow;
  F.cmp = null; F.sel = null;
  const take = E.refTake({ notes: P.notes, bm: guided() ? 60000 / tempoInfo(P).bpm : beatMsOf(P.song), from: sbars()[P.from].t });
  takeStart(P, take, { onBegin: () => { F.play = { at: null, lit: [] }; }, onFrame: (at, lit) => { F.play = { at, lit }; }, onEnd: () => { F.play = null; } });
}
const hearing = (F) => !!F.play && playing();

/* ---------- Compare (F5) ---------- */
let lastWhat = 'mine';
// span = a move of the result (null = the whole pass); play = it starts at once
function openCompare(P, { span = null, what = lastWhat, play = false } = {}) {
  const F = P.flow;
  if (!F.res || F.pass || F.g) return;
  compareStop();
  F.cmp = { what, span, more: what === 'over', out: (F.cmp && F.cmp.out) || null, at: null, lit: null, part: null };
  F.sel = null; F.show = true; F.wait = 'after';
  if (play) comparePlay(P);
}

/* ---------- the buttons ---------- */
export function flowAct(x) {
  const P = S.sp, i = String(x).indexOf(':'), act = i < 0 ? x : x.slice(0, i), arg = i < 0 ? '' : x.slice(i + 1);
  if (act === 'show') { if (P) trainLeave(P); showTry(arg); return; } // from Progress: Flow may still be off
  const F = P && P.flow;
  if (!F || !flowOn()) return;
  const C = F.cmp;
  if (act === 'tr') { trainAct(P, arg); return; }
  if (act === 'trback') { trainBack(); return; }
  if (act === 'ref') { const on = hearing(F); compareStop(); F.play = null; if (!on && !F.pass && !F.g) hearRef(P); }
  else if (act === 'go' && hearing(F)) { compareStop(); F.play = null; flowAct('go'); return; }
  else if (act === 'cmp') openCompare(P);
  else if (act === 'hearme') openCompare(P, { what: 'mine', play: true });
  else if (act === 'listen' && typeof F.sel === 'number') openCompare(P, { span: F.sel, what: 'own', play: true });
  else if (act === 'compare' && typeof F.sel === 'number') openCompare(P, { span: F.sel, what: 'both', play: true });
  else if (act === 'what' && C) { C.what = arg; if (arg !== 'over') lastWhat = arg; comparePlay(P); }
  else if (act === 'cmpmore' && C) C.more = !C.more;
  else if (act === 'out' && C) { C.out = arg === 'phone' ? 'phone' : null; if (playing()) comparePlay(P); }
  else if (act === 'whole' && C) { C.span = null; if (playing()) comparePlay(P); }
  else if (act === 'cmpoff') { compareStop(); F.cmp = null; F.note = ''; }
  else if (act === 'gap' || act === 'more') {
    compareStop();
    const sel = act === 'more' ? 'more' : +arg;
    F.sel = F.sel === sel ? null : sel;
    F.hist = null;
    if (typeof F.sel === 'number') loadHist(P, F.sel);
  } else if (act === 'close') F.sel = null;
  else if (act === 'go' && C) { if (playing()) compareStop(); else comparePlay(P); }
  else if (act === 'rec') {
    const n = F.res && F.res.next;
    if (n && n.bpm) { // the suggested tempo: set it, the result stays
      compareStop();
      setGuideBpm(P, n.bpm);
      F.res.next = { k: 'set', tip: `The click is now ${n.bpm} bpm. Press Play.` };
      ST.dirty = true;
      paintSong();
      return;
    }
    const g = n && n.go;
    if (!g) return;
    compareStop();
    if (g.at != null) { trainEnter(g.at); return; } // a pause: the Transition Trainer (F8)
    if (g.strict) goStep({ mode: 'notes', from: g.from, to: g.to, hands: P.hands }); else practise(P, g.from, g.to);
    return;
  } else if (act === 'gp') {
    const g = F.res && F.res.r.gaps[F.sel];
    compareStop();
    if (g) trainEnter(g.to);
    return;
  } else if (act === 'back') { compareStop(); const b = F.back; F.back = null; if (b) setRange(b.from, b.to); return; }
  else if (act === 'loop') { cfg.flow.loop = !cfg.flow.loop; saveCfg(); if (cfg.flow.loop) F.show = false; F.note = ''; }
  else if (act === 'res') { compareStop(); F.cmp = null; F.show = !F.show; }
  else if (act === 'mode') { // Free Flow | Guided | Transitions
    const cur = cfg.flow.mode === 'guided' || cfg.flow.mode === 'trans' ? cfg.flow.mode : 'free';
    if (arg === cur && !(arg === 'trans' && P.trn && P.trn.spot)) return;
    compareStop();
    flowStop(P, 'switched', true);
    if (arg === 'trans') { trainEnter(); return; }
    if (cur === 'trans') { trainBack(arg === 'guided' ? 'guided' : 'free'); if (arg === 'guided' && guideCfg().voice) loadVoice(); return; }
    cfg.flow.mode = arg === 'guided' ? 'guided' : 'free';
    if (guided() && guideCfg().voice) loadVoice();
    saveCfg();
    Object.assign(F, { wait: F.res ? 'after' : 'open', sel: null, cmp: null, show: !!F.res });
    ST.dirty = true;
    show('song');
    return;
  } else if (act === 'sheet') { platesShut(); compareStop(); F.cmp = null; F.sel = F.sel === arg ? null : arg; }
  else if (act === 'bpm') { // 'own' | 'start' | a step (-5, -1, 1, 5)
    const info = tempoInfo(P);
    setGuideBpm(P, arg === 'start' ? 0 : arg === 'own' ? info.own : info.bpm + +arg);
  } else if (act === 'gs') { const G = guideCfg(); guideSet({ [arg]: !G[arg] }); }
  else if (act === 'tm') { cfg.flow.tempoMode = arg === 'fixed' ? 'fixed' : 'adaptive'; saveCfg(); }
  else if (act === 'sug') { cfg.flow.suggest = !tempoCfg().suggest; saveCfg(); }
  else if (act === 'raise') { cfg.flow.raise = !tempoCfg().raise; saveCfg(); }
  else if (act === 'tol') { cfg.flow.tol = arg; saveCfg(); }
  else if (act === 'hand') guideSet({ hand: arg });
  else if (act === 'cin') guideSet({ cin: +arg });
  else if (act === 'vol') guideSet({ vol: +arg });
  else if (act === 'src') { cfg.metro.src = arg === 'piano' ? 'piano' : 'phone'; saveCfg(); }
  else if (F.g) guidedStop(P, 'stopped', true);
  else if (F.pass) finish(P, 'stopped');
  else if (guided()) { guidedStart(P); }
  else if (F.wait === 'go') { F.wait = F.res ? 'after' : 'open'; F.show = !!F.res; }
  else { F.wait = 'go'; F.show = false; F.note = ''; F.sel = null; P.fb = ''; }
  ST.dirty = true;
  paintSong();
}

// The app goes to the background, or the piano is gone: the pass ends here and is kept up to here.
export function flowBreak(text = '') {
  const P = S.sp;
  if (S.screen !== 'song' || !P || !P.flow || !(P.flow.pass || P.flow.g)) return false;
  flowStop(P, 'left', true);
  P.flow.note = text;
  paintSong();
  return true;
}

/* ---------- for the painter ---------- */
// guided = the guide is on; run = its click goes on: { cin (in the count-in), piano (the piano clicks), waiting (for his
// first key) }; the rest is for the Tempo and Guide panels
function guideModel(P, F) {
  if (!guided()) return { guided: false };
  const g = F.g, at = g ? guideAt(P) : null;
  return { guided: true, run: g ? { cin: !!at && at.cin, piano: g.src === 'piano', waiting: !g.J, over: g.over, adapt: g.adapt, bpm: g.bpm } : null, tempo: tempoInfo(P), tcfg: tempoCfg(), guide: guideCfg(), lat: latMs(), canPiano: pianoClick(), clickPiano: clickPiano() };
}
// the written notes of a result by what became of them: right (green), miss (red)
function notesOf(P, res) {
  if (!res.hl) {
    const end = res.end && res.r.reach != null ? res.r.reach : Infinity, ns = E.sliceNotes(P.song, res.from, res.to, res.hands);
    const hit = new Set((res.keys || []).filter((k) => k[5] === 1).map((k) => k[1] + '@' + Math.round(k[4] * 48))), was = (n) => hit.has(n.m + '@' + Math.round(n.t * 48));
    res.hl = { right: new Set(ns.filter(was)), miss: new Set(ns.filter((n) => n.t <= end + 1e-6 && !was(n))) };
  }
  return res.hl;
}
// what the staff shows: at = the beat under the cursor (null = no cursor), shown = null all notes, or the last beat whose
// notes are out (from memory); look = the beat whose line is in view
export function flowView(P, eyeHeld) {
  const F = P.flow || {}, p = F.pass, res = !p && !F.g && F.show && F.res;
  const T = (i) => (P.steps.length ? P.steps[Math.max(0, Math.min(P.steps.length - 1, i))].t : null);
  const gf = P.gflow;
  if (gf) { // a Start Learning step: the last try's ribbon stays; from memory the notes come out again after the pass
    const ribbon = { ...(gf.last ? { rib: { id: 'g' + gf.n, pieces: flowRibbon(gf.last) } } : {}), arcs: gf.spot ? joinArc(gf.spot, p ? null : gf.last) : gf.last && !p ? flowArcs(gf.last, false) : null, hits: F.hits };
    if (playing() && gf.play) return { at: gf.play.at, look: gf.play.at, shown: null, lit: gf.play.lit, ...ribbon };
    const at = p ? T(p.at) : T(0);
    return { at, look: at, shown: smode() !== 'recall' || eyeHeld || (!p && gf.last) ? null : p && p.reach >= 0 ? T(p.reach) : -Infinity, ...ribbon };
  }
  const tr = trainShown(); // the trainer: the last try's ribbon stays under the notes, so the sheet does not jump
  const rib = { hits: F.hits, ...(tr ? { rib: { id: tr.n, pieces: tr.last ? flowRibbon(tr.last) : [] }, arcs: joinArc(tr.spot, p || F.g ? null : tr.last) } : {}) };
  const ref = hearing(F) ? F.play : null;
  if (F.g) { // Guided: the line goes with the click, not with his hands (from memory the notes still come out under them)
    const g = guideAt(P), sb = g ? g.sb : null;
    return { at: null, clock: sb, look: sb ?? F.g.b0, shown: tr || smode() !== 'recall' || eyeHeld ? null : p && p.reach >= 0 ? T(p.reach) : -Infinity, ...rib };
  }
  if (tr) { // the notes of a connection are always on the sheet, from memory or not
    const at = tr.play ? tr.play.at : p ? T(p.at) : T(0);
    return { at, look: at, shown: null, lit: tr.play ? tr.play.lit : null, ...rib };
  }
  if (res) {
    const g = res.r.gaps.filter((q) => q.kind === 'pause' || q.kind === 'stop').sort((a, b) => b.ex - a.ex)[0];
    const c = F.cmp, on = !!c && playing(), one = c && c.span != null ? res.r.gaps[c.span] : null;
    // while something sounds (F5) the cursor follows it and the sounding keys light
    return { ...notesOf(P, res), arcs: flowArcs(res.r), at: ref ? ref.at : on ? c.at : null, shown: null, look: ref ? ref.at ?? T(0) : on && c.at != null ? c.at : one ? one.to : g ? g.to : T(0), rib: { id: res.id, pieces: flowRibbon(res.r) }, sel: c ? c.span : F.sel, lit: ref ? ref.lit : on ? c.lit : null };
  }
  if (ref) return { at: ref.at, look: ref.at ?? T(0), shown: null, lit: ref.lit, ...rib };
  const at = p ? T(p.at) : T(0);
  return { at, look: at, shown: smode() !== 'recall' || eyeHeld ? null : p && p.reach >= 0 ? T(p.reach) : -Infinity, ...rib };
}

export const flowModel = (P) => { const F = P.flow || {}, c = F.res && F.show && !F.pass && !F.g ? F.cmp : null; return { sit: !!P.gflow, hearing: hearing(F), ...guideModel(P, F), tr: trainOn() ? trainModel(P) : null, live: !!F.pass || !!F.g, wait: F.wait, loop: !!cfg.flow.loop, res: F.res, show: !!F.show && !F.pass && !F.g, note: F.note || '', recall: smode() === 'recall', empty: !P.steps.length, from: P.from, to: P.to, hands: P.hands, sel: F.sel ?? null, hist: F.hist, cmp: c, playing: !!c && playing(), piano: pianoOut(), own: c ? Math.round(60000 / ownBm(P, F.res)) : 0, tgt: c ? Math.round(60000 / targetBm(P)) : 0, sure: !!c && F.res.r.conf !== 'low' && !!F.res.r.bm }; };
// the bars "Back" returns to, while he is still on the bars he was sent to
export const flowBack = (P) => { const b = P.flow && P.flow.back; return b && !P.flow.pass && b.at[0] === P.from && b.at[1] === P.to ? b : null; };
