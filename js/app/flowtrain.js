// js/app/flowtrain.js: the Transition Trainer on the song screen (Flow stage F8, cfg.flow.mode 'trans'): the list of weak
// connections, one of them cut out and repeated, seven suggested steps (rules: js/engine/flowtrans.js; screen:
// js/flowtrainview.js). The passes are Flow's own (flowmode.js, the click steps flowguide.js); a try is stored like any
// other, with the beat window of the step and fl.c 'trainer'.
//
// P.trn = { spot (null = the list), hands, prev { mode, from, to, win, res, resK, show, result } what to go back to,
//   list (null = being read) | { weak, done }, all (whole list open), pick (bar index for "any two bars"),
//   msg (the judgement of the last try), last (its analysis, for the ribbon), n (its number), own [bpm of clean tries],
//   play (Listen: { at, lit }), heard }
// Progress: ST.data.flow.s[pid|hands|'16>17'] (merged by engine/store.js mergeFlow).
import * as E from '../engine/index.js';
import { S, cfg, saveCfg, saveData, songLog } from './store.js';
import { ST } from './state.js';
import { flowOn, pidOf, sbars, setRange } from './songcore.js';
import { facetsOf, paintSong } from './songpaint.js';
import { flowRecords } from './flowhist.js';
import { compareStop, playing, takeStart } from './replay.js';
import { show } from './screens.js';
import { noteError } from './diary.js';
import { flowStop } from './flowmode.js';

export const trainOn = () => cfg.flow.mode === 'trans' && flowOn() && !S.sp.gflow; // a Start Learning step is not the trainer
const spotted = () => (trainOn() && S.sp.trn && S.sp.trn.spot ? S.sp.trn : null);
const written = (P) => P.song.bpm || 80;
const allNotes = (P) => E.sliceNotes(P.song, 0, sbars().length, P.hands);
const day = (t) => new Date(t - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const opts = () => ({ beats: cfg.flow.ctx || E.TRAIN.beats, lead: cfg.flow.lead || 0 });

/* ---------- the record ---------- */
const table = () => (ST.data.flow && ST.data.flow.s) || {};
const keyOf = (P, spot) => E.spotKey(sbars(), pidOf(P), P.hands, spot);
export const recOf = (P) => table()[keyOf(P, P.trn.spot)] || E.newRec(Date.now());
function put(records) {
  ST.data.flow = { ...(ST.data.flow || {}), s: { ...table(), ...records } };
  saveData();
}
const putRec = (P, rec) => put({ [keyOf(P, P.trn.spot)]: rec });

// the step that runs on the click right now: 'pulse' | 'metro' | null
export function clickStep() {
  const T = spotted();
  if (!T) return null;
  const st = E.stepOf(recOf(S.sp).step);
  return st.click ? st.k : null;
}

/* ---------- his tempo here ---------- */
let ot = { k: '' };
function ownBpm(P) {
  const T = P.trn;
  if (T && T.own.length) { const s = [...T.own].sort((a, b) => a - b); return Math.round(s[s.length >> 1]); }
  const log = songLog(), k = [P.song.id, P.hands, log.length].join();
  if (ot.k !== k) ot = { k, v: E.guideTempo({ log, song: P.song.id, hands: P.hands, written: written(P) }).own };
  return ot.v;
}
export function trainTempo(P) {
  const own = ownBpm(P), bpm = E.clampBpm(E.clickBpm(recOf(P).step, recOf(P), { own, written: written(P) }));
  return { bpm, own, start: bpm, saved: 0 };
}

/* ---------- in and out ---------- */
const fresh = (P, prev) => ({ spot: null, hands: P.hands, prev, list: null, all: false, pick: 1, msg: null, last: null, n: 0, own: [], play: null, heard: false });
function keepPrev(P, mode) {
  const F = P.flow || {};
  return { mode, from: P.from, to: P.to, win: P.win, res: F.res || null, resK: F.resK, show: !!F.show };
}
// to the list (from the header switch), or straight to one connection (from a result: at = the beat)
export function trainEnter(at = null) {
  const P = S.sp;
  if (!P || !flowOn()) return;
  const mode = cfg.flow.mode === 'trans' ? 'free' : cfg.flow.mode;
  if (!P.trn) P.trn = fresh(P, keepPrev(P, mode));
  cfg.flow.mode = 'trans';
  saveCfg();
  if (at != null) { P.trn.prev.result = true; open(P, at); return; }
  if (P.trn.spot) close(P); else { show('song'); load(P); }
}
// the range he had before, when the trainer is left (no repaint: the caller shows the screen)
export function trainLeave(P) {
  const T = P && P.trn;
  if (!T) return null;
  compareStop();
  P.trn = null;
  if (cfg.flow.mode === 'trans') cfg.flow.mode = T.prev.mode === 'guided' ? 'guided' : 'free';
  Object.assign(P, { from: T.prev.from, to: T.prev.to, win: T.prev.win || null });
  return T.prev;
}
// ... and back to the view he came from, with its result
export function trainBack(mode = null) {
  const P = S.sp;
  if (!P || !P.trn) return;
  if (P.flow && (P.flow.pass || P.flow.g)) return;
  const prev = trainLeave(P);
  if (mode) cfg.flow.mode = mode;
  saveCfg();
  show('song');
  const F = S.sp && S.sp.flow;
  if (F && prev.res && F.resK === prev.resK) Object.assign(F, { res: prev.res, show: prev.show, wait: 'after' });
  ST.dirty = true;
  paintSong();
}

/* ---------- one connection ---------- */
const rangeFor = (P) => E.trainRange(sbars(), P.trn.spot, recOf(P).step, opts());
function apply(P) {
  const r = rangeFor(P);
  setRange(r.from, r.to, null, r.win);
}
function open(P, at) {
  const T = P.trn, spot = E.spotAt(sbars(), allNotes(P), at);
  compareStop();
  Object.assign(T, { spot, hands: P.hands, msg: null, last: null, own: [], play: null, heard: false });
  apply(P);
}
function close(P) {
  const T = P.trn;
  compareStop();
  Object.assign(T, { spot: null, msg: null, last: null, play: null });
  Object.assign(P, { from: T.prev.from, to: T.prev.to, win: T.prev.win || null });
  show('song');
  load(P);
}
// The screen was built again (flowReady): other hands or bars chosen in Setup meanwhile close the connection
export function trainSync(P) {
  const T = P.trn;
  if (cfg.flow.mode !== 'trans' || P.gflow) return;
  if (!T) { P.trn = fresh(P, keepPrev(P, 'free')); load(P); return; }
  if (T.hands !== P.hands) {
    T.hands = P.hands;
    if (T.spot && !allNotes(P).some((n) => Math.abs(n.t - T.spot.at) < 1e-6)) T.spot = null;
    else if (T.spot) T.spot = E.spotAt(sbars(), allNotes(P), T.spot.at);
    T.msg = null; T.last = null;
    load(P);
  }
  if (!T.spot) { T.prev = { ...T.prev, from: P.from, to: P.to, win: P.win }; return; } // bars chosen in Setup on the list are his
  const r = rangeFor(P);
  if (P.from !== r.from || P.to !== r.to) { T.spot = null; T.prev = { ...T.prev, from: P.from, to: P.to, win: P.win }; load(P); return; }
  if (String(P.win) !== String(r.win)) {
    P.win = r.win;
    P.notes = E.winNotes(E.sliceNotes(P.song, P.from, P.to, P.hands), P.win);
    P.steps = E.steps(P.notes);
  }
}

/* ---------- the list ---------- */
let reading = 0;
async function load(P) {
  const T = P.trn, hands = P.hands, mine = ++reading;
  T.list = null;
  ST.dirty = true;
  let recs = [];
  try { recs = await flowRecords(); } catch (err) { noteError(err); }
  if (S.sp !== P || P.trn !== T || mine !== reading) return;
  try { T.list = trainList(P, recs, hands); } catch (err) { noteError(err); T.list = { weak: [], done: [] }; }
  ST.dirty = true;
  paintSong();
}
// Which bars he can play the notes of: went clean once (as the Start Learning planner reads it), or the status says more
// than Learning. -> (bar index) => boolean
export function barKnown(P, hands) {
  const F = facetsOf(P.song), clean = E.passed(E.readSong(songLog(), P.song, { barList: sbars() }), E.finalHands(P.song))[hands] || new Set();
  return (b) => { const w = E.wordOf(E.barFacet(F, b, hands)); return clean.has(b) || (!!w && w !== 'not-started' && w !== 'learning'); };
}
// -> { weak (engine flowWeakSpots, the known ones first), done } for these hands; the pause hint of Progress (app/flowprog.js) takes the same list
export function trainList(P, recs, hands) {
  const bs = sbars(), notes = E.sliceNotes(P.song, 0, bs.length, hands), arr = E.songHash(P.song), saved = table(), head = `${pidOf({ song: P.song, hands })}|${hands}|`;
  const known = barKnown(P, hands);
  const rows = songLog().filter((e) => e && e.song === P.song.id && e.hands === hands);
  const weak = E.flowWeakSpots({ bs, notes, recs, rows, song: P.song.id, hands, arr, tzMin: new Date().getTimezoneOffset() })
    .map((w) => ({ ...w, rec: saved[head + w.id] || null, passed: known(w.spot.fromBar) && known(w.spot.bar) }));
  // a bar line crossed only a few times is where he still looks for the notes (24 -> 25: 15 s in 3 tries), not a weak move
  const ready = (w) => w.passed && w.of >= E.FLOW_HIST.weakOf;
  weak.sort((a, b) => ready(b) - ready(a) || b.passed - a.passed || b.score - a.score);
  const seen = new Set(weak.map((w) => w.id));
  // connections he worked on that are not weak any more: what became of them
  const done = [];
  for (const [key, rec] of Object.entries(saved)) {
    if (!key.startsWith(head) || seen.has(key.slice(head.length))) continue;
    const spot = E.spotOfId(bs, notes, key.slice(head.length));
    if (spot) done.push({ id: key.slice(head.length), at: spot.at, spot, rec, passed: true });
  }
  done.sort((a, b) => b.rec.t - a.rec.t);
  return { weak, done };
}

/* ---------- a try ---------- */
// flowmode.finish: the pass x of the step is stored. why = broken off.
export function trainDone(P, x, { why = null, click = false } = {}) {
  const T = P.trn;
  if (!T || !T.spot) return;
  const rec = recOf(P), own = ownBpm(P);
  const j = E.judgeTry(rec.step, x, T.spot, { ref: 60000 / (own || E.TRAIN.slowStart * written(P)), click });
  if (why && j.gap < 0) return; // broken off before the connection: not a try of it
  if (j.clean && !click && x.r.conf !== 'low' && x.r.bpm) T.own = [...T.own.slice(-4), x.r.bpm];
  putRec(P, E.addTry(rec, j.good, Date.now(), day(Date.now())));
  T.msg = j;
  T.last = { ...x.r, conf: 'fair' }; // every move of a small window is worth seeing on the ribbon
  T.n++;
}
// A connection tried in Start Learning (played freely, judged as step 3 "Without the pause") counts here too: a good one
// moves an earlier step up to it, a bad one is noted only when he is on that step.
export function lessonTry(P, spot, good) {
  if (good == null) return;
  const key = E.spotKey(sbars(), pidOf(P), P.hands, spot), rec = table()[key] || E.newRec(Date.now());
  if (rec.step > 3 || (rec.step < 3 && !good)) return;
  put({ [key]: E.addTry(rec.step < 3 ? E.toStep(rec, 3, Date.now()) : rec, good, Date.now(), day(Date.now())) });
}
// a longer pass (any Flow run, and step 7 here) tells whether the connections he trained still hold inside the piece
export function trainContext(P, x) {
  try {
    const marks = E.contextMarks(table(), { bs: sbars(), notes: allNotes(P), pid: pidOf(P), hands: P.hands, r: x.r, span: x.to - x.from, t: Date.now() });
    if (marks) put(marks);
  } catch (err) { noteError(err); }
}

/* ---------- Listen ---------- */
function listen(P) {
  const T = P.trn;
  if (playing()) { compareStop(); T.play = null; return; }
  const bs = sbars(), bm = 60000 / Math.round((ownBpm(P) || E.TRAIN.slowStart * written(P)) * (recOf(P).step === 1 ? E.TRAIN.pulse : 1));
  const take = E.refTake({ notes: P.notes, bm, from: P.win ? P.win[0] : bs[P.from].t });
  takeStart(P, take, {
    onFrame: (at, lit) => { T.play = { at, lit }; },
    onEnd: () => { T.play = null; T.heard = true; },
  });
}

/* ---------- the buttons ---------- */
export function trainAct(P, x) {
  const [sub, arg] = String(x).split(':'), T = P.trn;
  if (!T) return;
  if (sub === 'open') { const s = E.spotOfId(sbars(), allNotes(P), arg); if (s) open(P, s.at); return; }
  if (sub === 'all') T.all = !T.all;
  else if (sub === 'pick') T.pick = Math.max(1, Math.min(sbars().length - 1, T.pick + +arg));
  else if (sub === 'picked') { const s = E.spotOfBar(sbars(), allNotes(P), T.pick); if (s) open(P, s.at); return; }
  else if (!T.spot) return;
  else if (P.flow && P.flow.g) return; // the click is going: Stop first
  // a try just played is judged by the step it was played in, before anything changes
  else if (P.flow && P.flow.pass) { flowStop(P, 'switched', true); trainAct(P, x); return; }
  else if (sub === 'list') { close(P); return; }
  else if (sub === 'listen') listen(P);
  else if (sub === 'ctx' || sub === 'lead') {
    if (sub === 'ctx') cfg.flow.ctx = ((cfg.flow.ctx || E.TRAIN.beats) % E.TRAIN.beatsMax) + 1;
    else cfg.flow.lead = ((cfg.flow.lead || 0) + 1) % (E.TRAIN.leadMax + 1);
    saveCfg(); compareStop(); T.msg = null; T.last = null; apply(P); return;
  } else if (sub === 'step' || sub === 'next' || sub === 'skip') {
    const rec = recOf(P);
    if (sub !== 'step' && rec.step >= E.TRAIN.steps.length) { close(P); return; }
    compareStop();
    putRec(P, E.toStep(rec, sub === 'step' ? +arg : rec.step + 1, Date.now()));
    Object.assign(T, { msg: null, last: null, heard: false });
    apply(P);
    return;
  } else if (sub === 'bpm' || sub === 'raise') {
    const rec = recOf(P), bpm = E.clampBpm(trainTempo(P).bpm + (sub === 'raise' ? E.TRAIN.raise : +arg));
    putRec(P, { ...rec, t: Date.now(), bpm, ...(sub === 'raise' ? { w: [] } : {}) });
  }
  ST.dirty = true;
  paintSong();
}

// He played in the Listen step: he is past it. (flowKey, at the first key of a pass)
export function trainPlayed(P) {
  const rec = recOf(P);
  if (rec.step !== 1) return;
  putRec(P, E.toStep(rec, 2, Date.now()));
}

/* ---------- for the painter ---------- */
export function trainModel(P) {
  const T = P.trn;
  if (!T) return null;
  const bs = sbars(), base = { hands: P.hands, bars: bs, result: !!T.prev.result, from: T.prev.from, to: T.prev.to };
  if (!T.spot) return { ...base, spot: null, list: T.list, all: T.all, pick: T.pick, pickOk: !!E.spotOfBar(bs, allNotes(P), T.pick) };
  const rec = recOf(P), st = E.stepOf(rec.step);
  return {
    ...base, spot: T.spot, step: rec.step, k: st.k, click: !!st.click, rec, ready: st.k === 'listen' ? T.heard : E.ready(rec),
    msg: T.msg, range: { from: P.from, to: P.to, win: P.win }, ...opts(), bpm: st.click ? trainTempo(P).bpm : 0, listening: playing() && !!T.play,
    running: !!(P.flow && (P.flow.pass || P.flow.g)),
  };
}
export const trainShown = () => { const T = spotted(); return T ? { spot: T.spot, play: playing() ? T.play : null, last: T.last, n: T.n } : null; };
