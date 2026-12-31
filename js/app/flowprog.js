// js/app/flowprog.js: stage F9, what Flow knows shown outside Flow (brief §10, §11). Every try of every mode is already
// read by app/flowhist.js. Here: the one-line pause hint and the "Without stopping" block of the song's Progress panel
// (Setup), Practice (opens the Transition Trainer), Not now (quiet for 7 days, data.flow.off[piece]), and the marks
// "held inside the piece" for trained connections after a Learn, Memory or Perform try.
// Nothing is shown or read while a run is going: Learn shows nothing new after a try (Viktor 2026-12-18).
import { inSes } from './today.js';
import * as E from '../engine/index.js';
import { platesShut } from './screens.js';
import { $, S, cfg, findSong, histHooks, histKey, saveCfg, saveData } from './store.js';
import { ST } from './state.js';
import { SC, flowOn, pidOf, running, sbars, scored, setRange } from './songcore.js';
import { paintSong } from './songpaint.js';
import { flowRecords } from './flowhist.js';
import { trainEnter, trainList } from './flowtrain.js';
import { flowEnter } from './flowmode.js';
import { noteError } from './diary.js';
import { flowBlock, hintHtml } from '../flowprogview.js';

export const HINT_QUIET_DAYS = 7;
const quietUntil = (P) => (ST.data.flow && ST.data.flow.off && ST.data.flow.off[pidOf(P)]) || 0;
const tzMin = () => new Date().getTimezoneOffset();
const dayNow = () => Math.floor((Date.now() - tzMin() * 60000) / 86400000);

let recs = null, recsKey = '', reading = '', pick = null, model = null, modelKey = '';

// the records of the whole history, read again only when tries were stored or arrived
async function read(key) {
  if (reading === key) return;
  reading = key;
  let out = [];
  try { out = await flowRecords(); } catch (err) { noteError(err); }
  recs = out; recsKey = key; reading = '';
  if (S.screen === 'song' && S.sp) paintProg(S.sp);
}

// the weakest connection whose notes are known, for these hands, else for both
function hintOf(P) {
  if (P.o || P.gd || inSes(P) || P.drill || P.join || quietUntil(P) > Date.now()) return null;
  for (const hands of P.hands === 'B' ? ['B'] : [P.hands, 'B']) {
    // "consistently": seen 5 times or more. A bar line crossed 3 times with long stops is him finding the notes (his 24 → 25)
    const w = trainList(P, recs, hands).weak.find((x) => x.passed && x.of >= E.FLOW_HIST.weakOf);
    if (w) return { bars: sbars(), spot: w.spot, hands, own: hands === P.hands };
  }
  return null;
}

function blockOf(P) {
  const hands = P.hands, arr = E.songHash(P.song), opts = { tzMin: tzMin() };
  // Explore is finding the notes: it must not colour the later numbers (brief §11)
  const mine = recs.filter((r) => r && !r.skip && r.song === P.song.id && r.hands === hands && r.arr === arr && r.stage !== 'explore').map((r) => ({ ...r, mem: 0 }));
  const song = E.flowSong(mine, opts)[0] || null;
  if (!song) return { hands, song: null };
  const lines = E.flowTransitions(mine, opts).sort((a, b) => a.from - b.from);
  const inRange = (l) => l.from > P.from && l.to <= P.to;
  const often = (l) => (l.weak && l.tries >= E.FLOW_HIST.weakOf ? 1 : 0);
  const worst = (list) => [...list].sort((a, b) => often(b) - often(a) || (b.weak ? 1 : 0) - (a.weak ? 1 : 0) || b.score - a.score)[0];
  const hint = model && model.hint && model.hint.hands === hands && model.hint.spot.line ? `${model.hint.spot.fromBar + 1}>${model.hint.spot.bar + 1}` : null;
  const line = lines.find((l) => l.key === pick) || lines.find((l) => l.key === hint && inRange(l)) || worst(lines.filter(inRange)) || worst(lines) || null;
  return { hands, song, lines, line, days: line ? E.flowDays(mine, line.key, opts) : null, today: dayNow() };
}

// Called by the song screen paint and when Setup opens.
export function paintProg(P) {
  const hi = $('fhint'), box = $('fprog');
  if (!hi && !box) return;
  // in the play frame both sit in the Setup sheet: nothing is read while it is shut; the scrolling layout shows them by Progress
  const el = hi || box, shown = el.closest('.fsetup') ? !!S.fsetup : true;
  if (!shown || !scored(P.song) || running(P) || (P.live && P.keys.length)) return;
  try {
    const hk = histKey();
    if (recsKey !== hk) read(hk);
    const open = !!cfg.song.pp;
    const key = [P.song.id, P.hands, P.from, P.to, recsKey, quietUntil(P), open, pick, !!(P.o || P.gd || inSes(P) || P.drill || P.join), dayNow(), JSON.stringify((ST.data.flow || {}).s || 0)].join();
    if (key !== modelKey) {
      modelKey = key;
      model = { hint: recs ? hintOf(P) : null };
      model.block = open ? (recs ? blockOf(P) : null) : false;
    }
    const h = hintHtml(model.hint), b = model.block === false ? '' : flowBlock(model.block);
    if (hi && hi.dataset.k !== key) { hi.dataset.k = key; hi.innerHTML = h; }
    if (box && box.dataset.k !== key) { box.dataset.k = key; box.innerHTML = b; }
  } catch (err) { noteError(err); }
}

// The connection opens in the Transition Trainer, from any way of practising.
function practise(P, at, hands) {
  if (hands !== P.hands) { SC().hands = P.hands = hands; saveCfg(); setRange(P.from, P.to); }
  platesShut();
  if (!flowOn()) flowEnter();
  trainEnter(at);
}

export function progAct(v) {
  const P = S.sp;
  if (!P || running(P)) return;
  if (v === 'not') {
    const off = { ...((ST.data.flow && ST.data.flow.off) || {}), [pidOf(P)]: Date.now() + HINT_QUIET_DAYS * 86400000 };
    ST.data.flow = { ...(ST.data.flow || {}), off };
    saveData();
    paintProg(P);
  } else if (v === 'go:hint') {
    const h = model && model.hint;
    if (h) practise(P, h.spot.at, h.hands);
  } else if (v.startsWith('go:at:')) practise(P, +v.slice(6), P.hands); // a stop of a Perform try (0.105.0)
  else if (v.startsWith('go:') && model && model.block && model.block.lines) {
    const l = model.block.lines.find((x) => x.key === v.slice(3));
    const notes = E.sliceNotes(P.song, 0, sbars().length, P.hands), spot = l && E.spotOfBar(sbars(), notes, l.to - 1);
    if (spot) practise(P, spot.at, P.hands);
  }
}

export function progPick(key) {
  pick = key;
  if (S.sp) paintProg(S.sp);
}

/* ---------- held inside the piece: a longer try of any mode ---------- */
const boot = Date.now(), seen = new Set();
let tm = 0;

// Flow passes are marked when they end (flowmode.js). Here the others: src 'bg' tags, long enough, of a piece with a
// trained connection. A try the app waited in has no judged gap there, so it marks nothing.
function markContext() {
  const P = S.sp;
  if (P && S.screen === 'song' && (running(P) || (P.live && P.keys.length))) { tm = setTimeout(markContext, 2000); return; }
  try {
    for (const e of (ST.prog.log || []).slice(-6)) {
      if (!e || e.t < boot || !e.fl || e.fl.c !== 'bg' || e.stage === 'explore' || typeof e.range !== 'string') continue;
      const id = E.attemptId(e);
      if (seen.has(id)) continue;
      seen.add(id);
      const table = ST.data.flow && ST.data.flow.s, song = table && findSong(e.song), [a, b] = e.range.split('-').map(Number);
      if (!song || b - a < E.TRAIN.pieceBars || !Object.keys(table).some((k) => k.startsWith(`${e.song}|${e.hands}|`))) continue;
      const bs = E.bars(song), r = E.flowOfRow(e, song, bs);
      if (!r) continue;
      const marks = E.contextMarks(table, { bs, notes: E.sliceNotes(song, 0, bs.length, e.hands), pid: e.song, hands: e.hands, r, span: b - a, t: e.t });
      if (marks) { ST.data.flow = { ...ST.data.flow, s: { ...table, ...marks } }; saveData(); }
    }
  } catch (err) { noteError(err); }
}

histHooks.push(() => { clearTimeout(tm); tm = setTimeout(markContext, 300); });
