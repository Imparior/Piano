// js/app/songpaint.js: Song screen painting: frame, map, panels.. Split out of js/app.js (0.60.1), no behaviour change.
import { pedalAfterRun, pedalFlow, pedalHint, pedalLaneOpts, pedalLive } from './pedalui.js';
import { paintProg } from './flowprog.js';
import * as TR from './transport.js';
import * as E from '../engine/index.js';
import * as LP from '../lpview.js';
import * as SV from '../songview.js';
import * as STF from '../staffview.js';
import { $, S, cfg, held, histKey, saveCfg, songLog } from './store.js';
import { ST } from './state.js';
import { PV, SC, armed, barAt, beatMsOf, fadeId, finH, flowOn, goStep, hesc, kbOff, running, sbars, scored, smode, songBpm, sview, tempoPct, timed, winText } from './songcore.js';
import { addLog, pianoClick, pm } from './hub.js';
import { clickSrc, rhythmEnd } from './rhythmmode.js';
import { show } from './screens.js';
import { inSes, tzNow } from './today.js';
import { lettersShown, paintFp, stageNow, triHtml } from './songact.js';
import { chordText, startLine, startLineStaff, wkCardHtml, wkOn, wkPill } from './wrongkey.js';
import { eye, eyeOff } from './eye.js';
import { lesInfo, paintLes } from './lessonui.js';
import { G, gdOn, gdStep } from './guided.js';
import * as LS from '../lessonview.js';
import { nm, stepNames } from './songrun.js';
import { joinInfo } from './joinhands.js';
import { lhmOk } from './lhmemory.js';
import { laneLight, laneOf, ownNext, rstOf, rtOwns, rtPaint } from './rtrainer.js';
import { stageSay } from '../rtview.js';
import { metroSheetSync } from './metrosheet.js';
import { flowBack, flowModel, flowTick, flowView } from './flowmode.js';
import { trainHead, trainList, trainTitle } from '../flowtrainview.js';
import { countPaint, countsOf, guideFrame } from './flowguide.js';
import * as FLV from '../flowview.js';
import { rtBtns, rtEnd, rtKeys, rtNext, rtOn, rtc, rtePaint, rtTick, runClock, stopGo, stopSay, stopTwice } from './rtstage.js';
import { openCuts } from '../barmap.js';

// Runs while the song screen is open: moves the Rhythm line, schedules clicks, and repaints while a note fills.
export function songFrame() {
  const P = S.sp;
  if (S.screen !== 'song' || !P) return;
  ST.songRaf = requestAnimationFrame(songFrame);
  const t = performance.now();
  let anim = ST.dirty;
  if (P.pm && !(armed(P) || P.rs === 'run' || (P.rs === 'done' && P.loop)) && timed()) { P.pm = false; pm.stop(); }
  if (flowOn()) { flowTick(P, t); guideFrame(P); anim = ST.dirty; } else if (running(P)) {
    anim = true;
    P.T.tick(t - (P.lat || 0));
    if (rtTick(P, t)) { paintSong(); return; } // Learning stop (W2-E): the clock stopped at the end of the beat
    // the clicks are scheduled by the one clock (transport.js), never from here (0.64.0)
    if (rtEnd(P, t, P.T.over(t - (P.lat || 0)))) rhythmEnd(t); // Alone without the click ends with his last notes (W2-E)
  } else if (!anim && !ST.listen) {
    const bm = beatMsOf(P.song);
    for (const [n, s] of P.st) if (s.press != null && s.rel == null && t - s.press < n.d * bm + 50) { anim = true; break; }
  }
  if (anim && !ST.listen) paintSong();
}


// The count-in over the timeline / staff (0.64.0): the beats of the bar, the one sounding now lit, and where to come in.
function cinOvl(P, t, bs) {
  const J = P.job;
  if (!J) return '';
  const rb = P.rb ?? P.from, M = E.metreOf(bs[rb]), per = M.beats;
  const ub = TR.beatAt(J, t), k = Math.floor((ub + J.ci.beats) / M.unit + 1e-6), on = ((k % per) + per) % per;
  const left = J.ci.bars - Math.floor((ub + J.ci.beats) / bs[rb].len + 1e-6);
  const wb = P.wt - bs[rb].t, beat = Math.floor(wb / M.unit + 1e-6) + 1, off = wb - (beat - 1) * M.unit > 1e-6;
  const where = 'Start on bar ' + (rb + 1) + (beat > 1 || off ? ', beat ' + beat + (off ? ' “and”' : '') : ', beat 1') + '.';
  return `<div class="ovl cin"><div class="bts">${Array.from({ length: per }, (_, i) => `<span class="${on === i ? 'on' + (i === 0 ? ' a1' : '') : ''}">${i + 1}</span>`).join('')}</div><div class="s"><b>Count-in${left > 1 ? ' · ' + left + ' bars' : ''}</b><br>${where}</div></div>`;
}

// The parts of the song screen that change while it is open.
/* Learn / Perform song screen (0.40.0, W2-E): the attempt engine read once per new run (mst), the bar map by status, the
   status pill, the result after a Learn try, the Progress panel. */
let mstC = { k: '' };

export function mst(s) {
  const log = songLog();
  const k = s.id + '|' + histKey();
  if (mstC.k === k) return mstC;
  let list = E.readSong(log, s, { id: s.id });
  if (s.base && s.base !== s.id) list = list.concat(E.readSong(log, s, { id: s.base }).filter((a) => a.hands === 'R')).sort((a, b) => a.t - b.t); // right hand of a pattern variant is kept under the piece
  const bs = E.bars(s);
  const rest = { R: [], L: [], B: [] };
  for (const h of ['R', 'L', 'B']) for (let b = 0; b < bs.length; b++) rest[h][b] = !E.sliceNotes(s, b, b + 1, h, bs).length;
  mstC = { k, list, status: E.songStatus(list, s, { barList: bs }), rest };
  return mstC;
}

// The facets behind the status words (barword.js): the same list and left hand memory asks as the map above, read once per
// new run and piece. Every screen that names a bar takes its word from here (Songs list, song screen, Start Learning).
const facC = new Map();
export function facetsOf(s) {
  const k = histKey(), lhm = ((((ST.data.lhm || {}).s || {})[s.id]) || {}).log, ck = k + ':' + (lhm ? lhm.length : 0) + ':' + tzNow();
  const hit = facC.get(s.id);
  if (hit && hit.k === ck) return hit.F;
  const log = songLog(), bs = E.bars(s);
  const read = (all) => {
    let list = E.readSong(log, s, { id: s.id, barList: bs, all });
    if (s.base && s.base !== s.id) list = list.concat(E.readSong(log, s, { id: s.base, barList: bs, all }).filter((a) => a.hands === 'R')).sort((a, b) => a.t - b.t);
    return list;
  };
  const F = E.sameTask(E.barFacets(read(false), s, { barList: bs, log, tz: tzNow(), lhm, touched: read(true) }));
  facC.set(s.id, { k: ck, F });
  return F;
}
// { R, L, B: [word per bar, null = no notes], marks: { R, L, B } }
export function songWords(s) {
  const F = facetsOf(s), out = { marks: {} };
  for (const h of ['R', 'L', 'B']) {
    out[h] = F.bars.map((b) => E.wordOf(b[h]));
    out.marks[h] = F.bars.map((b, i) => E.wordMark(F, i, h));
  }
  return out;
}

export const curShown = () => (LP.AXIS[smode()] || LP.AXIS.notes)[1];

// Learn for a "practice this" button: From memory only when he is there already (Viktor 2026-12-26: it never opens
// by itself). Perform shows no notes either, so the count of shown notes does not decide it.
export const learnModeOf = (mode) => (mode === 'recall' ? 'recall' : 'notes');

const barStOf = (c, b, h) => (c.rest[h][b] ? null : (c.status.bars[b] && c.status.bars[b][h]) || { status: 'new', attention: false, reasons: [], why: 'Not played yet.', next: 'Play it once in Learn.' });

// the lowest bar of a range (its status and the rule for the next one)
function lowBar(c, from, to, h) {
  let low = null;
  for (let b = from; b < to; b++) { const x = barStOf(c, b, h); if (x && (!low || E.STATUSES.indexOf(x.status) < E.STATUSES.indexOf(low.status))) low = x; }
  return low;
}

// Trouble spot drill (0.45.0): spots of the open bars from trouble() + transitions(); S.dsp holds the ones a button names
function dreg(spot) {
  const L = S.dsp || (S.dsp = []);
  let i = L.findIndex((x) => x.key === spot.key);
  if (i < 0) { if (L.length > 80) L.length = 0; i = L.push(spot) - 1; }
  return i;
}

function dspotsOf(P) {
  const c = mst(P.song), sb = sbars(), k = c.list.length + ':' + P.from + ':' + P.to + ':' + P.hands + ':' + (P.win || '');
  if (S.dc && S.dc.c === c && S.dc.k === k) return S.dc.v;
  const T = E.trouble(c.list, P.song, { hands: P.hands, status: c.status, barList: sb });
  const tr = E.transitions(c.list, P.song, { hands: P.hands, barList: sb });
  const sp = E.drillSpots(T, tr, { from: P.from, to: P.to, win: P.win || null }, P.song, { barList: sb, max: 8 });
  // thread F: bars that are not joined yet are spots too (a seam that was never crossed in a longer run has no stop to find)
  if (!P.win) { const sf = seamFn(P); for (const x of E.seamSpots(P.song, sb, P.from, P.to, P.hands, sf)) if (!sp.some((y) => y.key === x.key)) sp.push(x); else { const y = sp.find((q) => q.key === x.key); if (x.lhFirst) y.lhFirst = true; } }
  const v = sp.map((x) => ({ ...x, i: dreg(x) }));
  S.dc = { c, k, v };
  return v;
}

// Start the drill on a spot: Learn (or from memory, if that is open) in the smallest window; grows after 3 clean tries.
export function drillGo(i) {
  const P = S.sp, spot = (S.dsp || [])[i];
  if (!P || !spot) return;
  const was = smode(), mode = was === 'recall' ? 'recall' : 'notes';
  const frag = { from: P.from, to: P.to, win: P.win || null, label: P.win ? winText(P.win).replace(/^b/, 'B') : SV.barsText(P.from, P.to).toLowerCase() };
  const d = E.drillStart(P.song, spot, frag, sbars());
  const L = d.levels[0];
  // the way back keeps the range, hands, beat window, tempo and the mode (and the Performance bars) it was started from
  S.fsetup = false; // the pick closes Options: the drill's own panel stands above the notes
  const back = { from: P.from, to: P.to, hands: P.hands, win: P.win || null, tempo: tempoPct(P.song), drill: 1, ...(was !== mode ? { mode: was, ...(was === 'perf' ? { pre: P.pre } : {}) } : {}) };
  const lh = spot.lhFirst && P.hands === 'B'; // a seam where the left hand stops: the ladder starts with the left hand alone, the way back is both hands
  goStep({ mode, from: L.from, to: L.to, hands: lh ? 'L' : P.hands, win: L.win }, back);
  S.sp.drill = d;
  S.sp.fb = `${spot.kind === 'seam' ? 'Join' : 'Trouble spot'}: ${spot.title.toLowerCase()}. ${spot.why}`; S.sp.fbc = '';
  show('song'); // the stage switch reads P.drill (Practice), set after goStep painted
}

// After a try inside the drill: 3 clean in a row grow the window one level; the last level is the fragment it came from.
export function drillTurn(P, ok) {
  const r = E.drillAfter(P.drill, ok);
  P.drill = r.d;
  P.fb = (P.fb ? P.fb + ' · ' : '') + r.line;
  if (!r.grew) return;
  const L = P.drill.levels[P.drill.lv], b = P.loop;
  Object.assign(P, { from: L.from, to: L.to, win: L.win || null, rclean: 0, loopRow: 0 });
  if (!r.done) return;
  if (b.mode && b.mode !== smode()) { // came from Rhythm / Performance: the card takes it back
    P.nx = { mode: b.mode, from: b.from, to: b.to, hands: b.hands || P.hands, win: b.win || null, kind: 'back', why: 'Whole fragment, 3 clean tries in a row: back to ' + SV.barsText(b.from, b.to).toLowerCase() + '.' };
    return;
  }
  if (b.hands && b.hands !== P.hands) { SC().hands = P.hands = b.hands; saveCfg(); } // a left-hand-first ladder: both hands again
  P.loop = null; P.drill = null;
  P.fb += ' · the drill is over, this is the fragment you started from';
}

function mapHtml(P) {
  const s = P.song, c = mst(s), n = sbars().length;
  const dsp = P.mapSel != null ? dspotsOf(P).find((x) => x.bar === P.mapSel) : null;
  const W = songWords(s);
  return LP.mapBox({ cut: openCuts(facetsOf(s), P.hands), dr: dsp ? dsp.i : null, n, st: Array.from({ length: n }, (_, b) => barStOf(c, b, P.hands)), w: W[P.hands], marks: W.marks[P.hands], from: P.from, to: P.to, hands: P.hands, sel: P.mapSel ?? null, cur: { shown: curShown(), mem: smode() === 'recall' }, cols: Math.max(8, Math.min(12, n)) });
}

// After a Learn try: this try against its bucket (same bars, hands, Learn, notes shown or not)
export function learnRes(P, e) {
  if (!e || e.hint || !scored(P.song)) return '';
  const c = mst(P.song), A = c.list.find((a) => a.id === e.id);
  if (!A || !A.done) return '';
  const bk = c.list.filter((a) => a.bucket === A.bucket);
  const bs = E.bucketStats(bk, { tz: tzNow() }), sb = sbars();
  let hard = null;
  for (const x of A.events || []) if (x.problem && x.bar != null && (!hard || x.wrong + x.retries > hard.w)) hard = { bar: x.bar, beat: Math.floor(x.beat - sb[x.bar].t + 1e-6) + 1, w: x.wrong + x.retries };
  const pr = hard && P.to - P.from > 2 ? E.practiceRange(hard.bar, sb.length) : null;
  const sp = hard ? { key: 'try:' + hard.bar + ':' + hard.beat, kind: 'note', bar: hard.bar, beat: hard.beat, at: sb[hard.bar].t + hard.beat - 1, title: `Bar ${hard.bar + 1}, beat ${hard.beat}`, why: 'The hardest place of the last try.' } : null;
  return LP.learnResult({ from: P.from, to: P.to, hands: P.hands, A, bs, hard, practice: pr, mode: smode(), spot: sp && !P.win ? dreg(sp) : null });
}

// Passes still needed for Confirmed, after a Perform try (the lowest bar of the range)
export function confText(P) {
  const c = mst(P.song), tp = tempoPct(P.song);
  let need = 2, ver = null;
  for (let b = P.from; b < P.to; b++) {
    const x = barStOf(c, b, P.hands);
    if (!x) continue;
    if (x.status === 'verified' || x.status === 'retained') { ver = ver == null ? x.at : Math.min(ver, x.at); continue; }
    ver = -1; need = Math.min(need, Math.max(0, E.MASTERY.verify.passes - (x.passes || 0)));
  }
  if (ver > 0) return ver === 90 ? 'Confirmed by Perform' : 'Confirmed at 70-89 %; 90 % confirms it fully';
  if (tp < E.MASTERY.verify.low) return 'Practice tempo: passes count for Confirmed from 70 %';
  if (tp < E.MASTERY.verify.full) return 'Passes at 70-89 % confirm it at that tempo; 90 % for full';
  return (E.MASTERY.verify.passes - need) + ' of ' + E.MASTERY.verify.passes + ' passes for Confirmed';
}

function panelHtml(P) {
  const s = P.song, c = mst(s), mode = smode(), [kind, shown] = LP.AXIS[mode] || LP.AXIS.notes, sb = sbars(), n = sb.length;
  const band = E.tempoBand(tempoPct(s));
  const mine = c.list.filter((a) => a.from === P.from && a.to === P.to && a.hands === P.hands);
  const bk = mine.filter((a) => a.kind === kind && a.shown === shown && (kind === 'learn' || a.band === band));
  const bs = E.bucketStats(bk, { tz: tzNow(), others: c.list }), fin = bk.filter((a) => a.done);
  const conf = E.bucketStats(mine.filter((a) => a.kind === 'perform'), { tz: tzNow() }).tempoConfirmed;
  const lm = learnModeOf(mode), spots = [];
  if (cfg.song.pp) {
    const T = E.trouble(c.list, s, { hands: P.hands, status: c.status, barList: sb });
    const inR = (b) => b >= P.from && b < P.to;
    for (const x of dspotsOf(P).slice(0, 3)) spots.push({ t: x.title + '.', d: x.why, dr: x.i });
    for (const b of T.together.filter(inR).slice(0, 1)) spots.push({ t: `Bar ${b + 1}, both hands.`, d: 'Each hand alone is clean; together it is not.', go: { mode: lm, from: b, to: b + 1, hands: 'R' }, a: `Bar ${b + 1}, hands apart` });
    for (const b of T.solved.filter(inR).slice(0, 1)) spots.push({ t: `Bar ${b + 1}.`, d: 'Was hard in the first 5 tries, clean now.' });
  }
  return LP.progressPanel({
    open: !!cfg.song.pp, from: P.from, to: P.to, hands: P.hands, kind, bs, frag: c.status.fragment(P.from, P.to, P.hands), word: E.rangeWord(facetsOf(s), P.from, P.to, P.hands), mark: E.rangeMark(facetsOf(s), P.from, P.to, P.hands), low: lowBar(c, P.from, P.to, P.hands), conf,
    trend: fin.slice(-30).map((a) => ({ p: a.problem, cold: a.gapH != null && a.gapH >= E.MASTERY.gap.coldH })),
    facts: kind === 'learn' ? LP.factsHtml(LP.bucketFacts(bs)) : '', ret: E.retention(bk), spots: spots.slice(0, 5), kinds: fin.length ? E.classCounts(fin.slice(-5)) : null,
  });
}


// The seam records of the piece for the preview (thread F): read from the history, again only when it changed.
function seamFn(P) { // (bar, hands = the screen's hands) -> the seam record
  const k = P.song.id + ':' + P.hands + ':' + histKey();
  if (!P.smK || P.smK !== k) {
    P.smK = k; P.smM = null;
    const log = songLog();
    try { P.smM = E.seamRecords(E.readSong(log, P.song, { barList: sbars() }), P.song, { barList: sbars(), log }); } catch (err) { addLog('seams: ' + err.message); }
  }
  return (bar, h = P.hands) => E.seamOf(P.smM, bar, h);
}

// Play frame: the result sheet never rises by itself (0.70.4, Viktor 2026-12-20, the empty grey field under the staff after a
// try). New results only light the small Results button in the status line; the sheet opens when he taps it.
function rsSync(fresh) {
  const r = $('rsheet'), b = $('rsShow');
  if (!r || !b) return;
  const has = !!($('sres').innerHTML || $('snext').innerHTML);
  if (fresh || !has) r.classList.add('min');
  b.classList.toggle('new', has && (fresh || b.classList.contains('new')));
  if (b.hidden === has) b.hidden = !has;
  // Rhythm has its own Details on the line: this button then opens what is left for the sheet, the pedal
  const own = document.querySelector('#sumBtns [data-x=res]'), tx = !own ? 'Details' : /ped/.test($('sres').innerHTML) ? 'Pedal' : 'More';
  if (b.firstChild && b.firstChild.nodeType === 3 && b.firstChild.data !== tx) b.firstChild.data = tx;
  b.setAttribute('aria-expanded', String(!r.classList.contains('min')));
}

// Play frame, staff page turn "Lines swap" (mockup variant A, 2026-12-16): two fixed rows, line i sits in row i % 2.
// The line being read and the next one are shown; when he enters the lower line the upper one fades to the line after
// it, so the line he reads never moves. With the screen piano on there is one row (the current line) above the keys.
// the stage the staff fills (0.70.4): its height and rows, so a short range is drawn big enough to fill it (staffview)
function frameRows1(box) { return !!box.closest('.kbon') && !$('kbblk').hidden; }
const FLOW_WORDS = 60; // a Flow result takes this much more under the staff on a wide screen: kept free while he plays when there is room, so the notes stay where they were
let fitH = 0, refit = false; // the height the staff was last laid out for
function frameFit(box) { fitH = box.clientHeight; return box.closest('.frame') ? { fitH, rows: frameRows1(box) ? 1 : 2 } : {}; }
// flat (a Flow result): nothing is being read, two lines in the order of the sheet; a longer range scrolls under the finger
function frameRows(box, svgs, k, flat = false) {
  const n = svgs.length, one = frameRows1(box) || n === 1 || (!flat && !!ST.stfC && ST.stfC.r.rows === 1); // one line only: it gets the whole stage (no empty half)
  // two lines in half a stage each would be too small to tap (a narrow screen) or shrink to under two thirds: they keep the full width and scroll
  const scroll = flat && (n > (one ? 1 : 2) || (!one && linesHeight(box, svgs) > box.clientHeight * (box.clientWidth < 600 ? 1.1 : 1.6)));
  box.classList.toggle('scr', scroll);
  if (scroll) { scrollRows(box, svgs, k); return; }
  for (const g of svgs) if (g.style.height) g.style.height = '';
  box.classList.toggle('one', one);
  const a = flat && !one ? Math.min(k, n - 2) : -1;
  svgs.forEach((g, i) => {
    if (!g.hasAttribute('preserveAspectRatio')) g.setAttribute('preserveAspectRatio', 'xMinYMid meet');
    const show = a >= 0 ? i === a || i === a + 1 : one ? i === k : i === k || i === k + 1 || (k === n - 1 && i === k - 1);
    const slot = one ? 0 : a >= 0 ? Math.abs(i - a) % 2 : i % 2, cls = !show ? 'off' : i === k ? 'now' : 'next';
    if (g.dataset.slot !== String(slot)) g.dataset.slot = String(slot);
    if (g.dataset.row !== cls) g.dataset.row = cls;
  });
}

// the height of the first two lines at the full width of the box
const widest = (svgs) => Math.max(...[...svgs].map((g) => g.viewBox.baseVal.width));
const linesHeight = (box, svgs) => [...svgs].slice(0, 2).reduce((a, g) => a + ((box.clientWidth - 5) * g.viewBox.baseVal.height) / widest(svgs), 0);
// every line of a long result at the full width (never taller than the stage): the box scrolls under the finger, and it
// opens on the line of the longest pause
function scrollRows(box, svgs, k) {
  const wide = widest(svgs), room = box.clientHeight, w = box.clientWidth - 5;
  for (const g of svgs) {
    g.setAttribute('preserveAspectRatio', 'xMinYMid meet');
    const h = Math.round(Math.min(room, (w * g.viewBox.baseVal.height) / wide)) + 'px';
    if (g.style.height !== h) g.style.height = h;
    if (g.dataset.row !== 'next') g.dataset.row = 'next';
    if (g.dataset.slot !== 'all') g.dataset.slot = 'all';
  }
  const sb = box.querySelector('.stbox'), at = [k, box.clientWidth, box.clientHeight].join();
  if (sb && svgs[k] && sb.dataset.at !== at) { // only when the line or the stage changed: his own scrolling stays
    sb.dataset.at = at;
    sb.scrollTop = svgs[k].getBoundingClientRect().top - sb.getBoundingClientRect().top + sb.scrollTop - 2;
  }
}

// "15 tries, 4 clean" for these bars and hands in this way of playing (learn / perform), from the stored tries
let triC = { k: '', v: '' };
function triesText(P) {
  const s = P.song;
  if (!scored(s)) return P.rn ? P.rn + (P.rn === 1 ? ' try' : ' tries') : '';
  const kind = (LP.AXIS[smode()] || LP.AXIS.notes)[0], c = mst(s), k = [c.k, P.from, P.to, P.hands, kind, P.win ? P.win.join('-') : ''].join();
  if (triC.k !== k) {
    const w = P.win ? P.win.join('-') : '', L = c.list.filter((a) => a.done && a.kind === kind && a.from === P.from && a.to === P.to && a.hands === P.hands && (a.win ? a.win.join('-') : '') === w);
    triC = { k, v: L.length ? `${L.length} ${L.length === 1 ? 'try' : 'tries'}, ${L.filter((a) => a.clean).length} clean` : 'No tries yet' };
  }
  return triC.v;
}

// What stands in the line before he presses Start in Rhythm and Perform
function idleSay(P, mode) {
  const s = P.song;
  if (mode === 'perf') return (E.firstTry(PV(s), s.id, P.from, P.to, P.hands, Date.now(), tzNow()) ? 'The first try of the day is the one that counts.' : 'The first try today is done: more tries are practice.') + (SC().metro ? (pianoClick() ? ' The click runs, come in on any click.' : ' One bar is counted in.') : '');
  const st = rstOf(P), own = rtOwns(P), learned = own || !scored(s) || E.rangeRuns(PV(s), s.id, P.from, P.to, 'n', P.hands).length || E.rangeRuns(PV(s), s.id, P.from, P.to, 'c', P.hands).length;
  const c = own ? null : rtc();
  return stageSay({ st, err: c && c.err[st], click: !!SC().metro }) + (!own && SC().metro && clickSrc() !== 'phone' ? ' Come in on any click.' : '') + (learned ? '' : ' Learn the notes first: here nothing waits.');
}

// The dock's copper button after a try: the first button of the step's card (nextCard, the left-hand and way-back cards)
function nextBtn(P) {
  const n = P.nx, b = (attrs, t) => `<button class="btn pri" ${attrs}>${hesc(t)}</button>`, bars = SV.barsText(n.from, n.to).toLowerCase();
  if (n.kind === 'work') return b('data-act="gd" data-x="work" id="workBtn"', 'Work on ' + bars);
  if (n.kind === 'lhnext') return b(`data-act="sg" data-x="lhgo" data-id="${hesc(P.song.base)}" data-v="${n.pat}"`, 'Try ' + E.patName(P.song, n.pat));
  if (n.kind === 'back') return b('data-act="song-unloop"', 'Back to ' + bars);
  if (n.drill) return b(`data-act="sg" data-x="hpair" data-v="${hesc(n.drill.join('>'))}"`, 'Drill ' + n.drill.join(' → '));
  return b('data-act="sg" data-x="next" id="nxBtn"', SV.stepWords(n).btn);
}

// The notes of the staff by class: at (a beat: the notes there are copper), done (a Set of beats: green), clock (the click's own
// line: the note it is on). Only what changed is touched.
function noteLight(box, at, done, clock = null, P = null) {
  if (at == null && clock != null && P) { let i = P.steps.findLastIndex((q) => q.t <= clock + 0.02); if (i < 0) i = 0; at = P.steps[i] ? P.steps[i].t : null; }
  const k = [box.dataset.sk, at, done ? done.size : 0].join('|');
  if (box._nl === k) return;
  box._nl = k;
  const hit = new Set(done ? [...done].map((t) => Math.round(t * 48)) : []), cur = at == null ? null : Math.round(at * 48);
  for (const e of box.querySelectorAll('svg.staff.song :is(.nt, .stem, .beam)[data-t]')) {
    const t = Math.round(+e.dataset.t * 48), off = e.classList.contains('off');
    e.classList.toggle('lcur', !off && t === cur && !e.classList.contains('beam'));
    e.classList.toggle('lpast', !off && t !== cur && hit.has(t));
  }
}
// The join of a lesson's step (guided.js, step.seam = the bar it goes into): what is wanted, then what the last try made of it
function seamArc(P) {
  const st = P.gd && gdOn() ? gdStep() : null;
  if (!st || st.seam == null || st.seam <= P.from || st.seam >= P.to) return null;
  const line = sbars()[st.seam].t, a = P.steps.findLast((q) => q.t < line - 1e-6), z = P.steps.find((q) => q.t >= line - 1e-6);
  if (!a || !z) return null;
  const last = G.tries.length && !(P.live && P.keys.length) ? (P.rlog || []).at(-1) : null, ev = last && last.e && (last.e.ev || []).find((x) => Math.abs(x[0] - z.t) < 1e-6);
  return [{ from: a.t, to: z.t, s: !last || last.help ? 'want' : ev && ev[3] ? 'stop' : ev && ev[1] ? 'want' : 'ok', t: ev && ev[3] ? (ev[3] / 1000).toFixed(1) + ' s' : '' }];
}

export function paintSong() {
  const P = S.sp;
  if (S.screen !== 'song' || !P || !ST.kb) return;
  ST.dirty = false;
  paintFp();
  const s = P.song, c = SC(), mode = smode(), tm = timed(), now = performance.now(), bs = sbars();
  const cur = !tm && P.idx < P.steps.length ? P.steps[P.idx] : null;
  const box = $('tl');
  const fl = flowOn(), flm = fl ? flowModel(P) : null, flv = fl ? flowView(P, eye.on) : null; // Free Flow (F3)
  const nowT = now - (tm ? P.lat || 0 : 0); // Rhythm / Performance: keys are judged `lat` ms back, so the line is drawn there too
  const cin = tm && running(P) && P.cinEnd && nowT < P.cinEnd; // the count-in (0.64.0)
  const phT = cin ? P.wt : tm && running(P) ? P.T.beatAt(nowT) : tm && armed(P) ? P.wt : null;
  const sl = box.scrollLeft;
  const pedOpt = pedalLaneOpts(P); // optional pedal practice (0.90.0): null = off, nothing of it is drawn
  ST.pedAt = fl ? flv.clock ?? flv.at : phT != null ? phT : cur ? cur.t : null;
  const fing = c.fingers !== false;
  const blank = (k, big, sub, extra = '', cls = '') => `<div class="blank"><span class="k">${k}</span><span class="big${cls}">${big}</span><span class="s">${sub}</span>${extra}</div>`;
  const perfWords = (big, sub, extra = '') => `<div class="blank pbig"><span class="big">${big}</span><span class="s">${sub}</span>${extra}</div>`;
  let html, ovl = '', stf = null;
  const lane = mode === 'rhythm' && !fl ? laneOf(P) : null; // the blocks under the notes (0.105.0)
  const pr = mode === 'perf' && P.rs === 'done' && P.playT == null && P.res && P.pr && P.pr.res === P.res ? P.pr : null; // Perform: the result in words
  const sv = sview();
  // the letters (0.103.0, one button): on by his tap or by themselves (lettersShown), or while the button is held (the eye)
  { const eb = $('eyebar'), can = sv !== 'perf' && sv !== 'blank', on = can && lettersShown(P);
    if (eb) {
      if (!can && eye.on) eyeOff(true);
      if (eb.hidden === can) eb.hidden = !can;
      const lt = $('letBtn');
      if (lt && lt.getAttribute('aria-pressed') !== String(on)) lt.setAttribute('aria-pressed', on);
      if (lt && lt.classList.contains('held') !== eye.on) lt.classList.toggle('held', eye.on);
    }
    box.classList.toggle('eye', eye.on || on); }
  if (mode === 'recall' && !P.rev && P.playT == null && sv !== 'staff') {
    const hs = P.hint >= 0 && P.steps[P.hint];
    html = hs ? blank('Hint · next note', hesc(stepNames(hs)), 'The key is lit below until you play it.', '', ' hint') : blank('From memory', SV.barsText(P.from, P.to), SV.HAND_LABEL[P.hands] + ' · ' + P.steps.length + ' steps · no timeline, no marker');
  } else if (mode === 'perf' && running(P)) {
    // without a click the set tempo says nothing about where he is: the counter is on the bar of the last note he hit
    let at = P.T.beatAt(nowT);
    if (!runClock(P)) { const k = P.keys.findLast((x) => x[5] === 1 && x[4] != null); at = k ? k[4] : sbars()[P.from].t; }
    const nb = P.to - P.from, cb = Math.max(0, Math.min(nb - 1, barAt(at) - P.from));
    html = perfWords('Bar ' + (P.from + cb + 1), 'Nothing helps, nothing waits. If you slip, go on.', `<div class="pips">${Array.from({ length: nb }, (_, i) => `<i class="${i < cb ? 'on' : i === cb ? 'cur' : ''}"></i>`).join('')}</div>`);
  } else if (mode === 'perf' && P.rs === 'idle' && P.playT == null) {
    const n = bs.length, whole = P.from === 0 && P.to === n, pc = E.pieceCheck(s, PV(s), Date.now(), tzNow());
    const ch = E.rangeChips(s, PV(s), P.from, P.to, P.hands);
    const st = whole && P.hands === finH(s) ? (pc.learned ? 'Learned: the first try of the day passed on two days.' : pc.passed ? 'Passed twice in a row. Learned check ' + pc.days.length + ' of 2.' : 'Learned when the first try of the day passes twice, the next day and 4 or more days later.') : ch.perf.streak ? 'Passed ' + ch.perf.streak + ' in a row.' : '';
    const hl = SV.HAND_LABEL[P.hands];
    html = perfWords(whole ? 'The whole piece' : SV.barsText(P.from, P.to), hl[0].toUpperCase() + hl.slice(1) + ', ' + Math.round(songBpm(s)) + ' bpm. No notes on the screen.', st ? `<span class="s">${hesc(st)}</span>` : '');
  } else if (sv === 'staff') {
    // Songs on the staff (0.26.0): grand staff, built only when something on it changed (stfC); the playhead moves below
    const lhC = !!(s.base && scored(s) && cfg.song.lhv === 'chords' && (mode === 'notes' || mode === 'rhythm'));
    const live = fl ? flv.shown != null : mode === 'recall' && !P.rev && P.playT == null, played = new Set(), marks = new Map();
    const ghost = fl && live ? new Set(P.notes.filter((n) => n.t > flv.shown + 1e-6)) : null; // from memory: what his hands have not reached
    for (const [n, x] of P.st) { if (x.press != null) played.add(n); if (x.j || x.short) marks.set(n, x.j === 'ok' && x.short ? 'short' : x.j || 'short'); }
    const hint = new Set(mode === 'recall' && P.hint >= 0 && P.steps[P.hint] ? P.steps[P.hint].notes : []);
    const curT = !fl && (mode === 'notes' || live) && P.playT == null && cur ? cur.t : null;
    const wrong = curT != null && P.wrongM != null ? { m: P.wrongM, h: P.wrongH || 'R', t: P.wrongT } : null;
    // after a run (0.28.0): red heads for the keys played (two per note at most), the missed note keeps its colour with a red ring
    const wkG = wkOn(P) && mode !== 'perf' ? P.wk.groups : null;
    const wrongs = wkG ? wkG.flatMap((g, i) => g.played.slice(0, 2).map((m, k) => ({ t: g.t, m, h: g.h, k, sel: i === P.wkSel }))) : null;
    const fd = mode === 'recall' ? fadeId() : 'off', fo = E.fadeOf(fd); // Recall help level (thread F): what the staff shows while the try is on
    const fshow = fd === 'off' || !live ? null : fo.notes === 'all' ? 'all' : new Set([...E.firstOnsets(s, bs, P.from, P.to, P.hands, P.win), ...played]);
    const o0w = box.clientWidth || 360;
    const o = { song: s, bars: bs, label: (m) => E.songLabel(s, m), from: P.from, to: P.to, hands: P.hands, win: P.win, widthPx: o0w, ...frameFit(box), names: false, eye: true, fingers: ((mode === 'notes' || mode === 'rhythm' || fl) && fing) || (fd !== 'off' && fo.fingers && fing), guides: c.guides !== false, chords: s.base && scored(s) ? E.harmSegs(s) : null, lhChords: lhC, mode: mode === 'recall' ? 'recall' : mode === 'rhythm' ? 'rhythm' : 'learn', ph: true, cursor: fl || !!lane, lane, arcs: fl ? flv.arcs || null : seamArc(P), fedit: mode === 'notes' && fing && !lhC && !(fl && flv.rib), ribbon: fl && flv.rib && !(pedOpt && pedOpt.marks) ? flv.rib.pieces : null, pedal: pedOpt ? pedOpt.draw : null, beats: fl && flm.guided && flm.guide.beats ? countsOf(P).flatMap((b) => b.items) : null, fsel: P.fsel ? new Set(P.fsel.ns) : null, curT, wrong, ghost, padB: fl && !flv.rib && o0w >= 600 ? FLOW_WORDS : 0, show: fl ? 'all' : fshow || (live ? played : 'all'), past: fl ? flv.right || new Set() : mode === 'rhythm' || (mode === 'recall' && !live) ? new Set() : played, hint, bad: fl ? flv.miss || null : wkG && !tm ? new Set(wkG.map((g) => g.n)) : (mode === 'recall' && P.rev) || (mode === 'notes' && P.live) ? P.bad : null, marks: mode === 'rhythm' ? marks : null, wrongs };
    const key = [pedOpt ? pedOpt.sig : '', s.id, o.arcs ? o.arcs.map((a) => a.to + a.s + a.t).join() : '', fl ? 'flow' + (ghost ? ghost.size : '') + (flv.rib ? ':' + flv.rib.id + (flv.right ? 'r' : '') : '') + (flm.guided && flm.guide.beats ? 'b' : '') : '', P.from, P.to, P.hands, P.win ? P.win.join('-') : '', o.widthPx, o.fitH, o.rows, o.padB, mode, fd, o.names, o.fingers, o.guides, lhC, lane ? lane.k : '', ST.fpRev, P.fsel ? P.fsel.k : '', curT, wrong ? wrong.m + wrong.h + wrong.t : '', live, P.rev, lane ? '' : [...played].map((n) => s.notes.indexOf(n)).join('.'), [...hint].length && P.hint, P.rev || (mode === 'notes' && P.live) ? P.bad.size : 0, [...marks.values()].join(''), wrongs ? wrongs.map((q) => q.t + ':' + q.m + (q.sel ? '*' : '')).join(',') : ''].join('|');
    if (!ST.stfC || ST.stfC.k !== key) ST.stfC = { k: key, r: STF.songStaff(o), si: -1 };
    html = `<div class="stbox${ST.stfC.r.systems.length > 2 ? ' many' : ''}">${ST.stfC.r.systems.map((q) => q.html).join('')}</div>`;
    stf = { t: phT != null ? phT : fl && flv.clock != null ? flv.clock : P.playT, cur: fl ? flv.look : curT };
    // the next left-hand position (thread F): small, above the staff, in the last beat before a seam that is not joined yet
    { const sl2 = $('nxslot');
      if (sl2) {
        let np = null;
        if (P.playT == null && !P.rev) {
          let beat = mode === 'rhythm' ? phT : cur ? cur.t : null;
          const nxt = mode === 'notes' && cur ? P.steps[P.idx + 1] : null;
          if (nxt && barAt(nxt.t) > barAt(cur.t)) beat = bs[barAt(cur.t)].t + bs[barAt(cur.t)].len - 0.01; // the last step of a bar: the next one is across the seam
          np = beat == null ? null : E.previewAt({ song: s, bs, map: P.lhm || (P.lhm = E.lhBars(s, bs)), beat, from: P.from, to: P.to, hands: P.hands, seam: seamFn(P) });
        }
        const h = np ? SV.nextPosHtml(np.keys, np.keys.map(nm).join(' + '), np.bar) : '';
        if (sl2.dataset.k !== h) { sl2.dataset.k = h; sl2.innerHTML = h; }
      } }
    if (P.rs === 'click' && P.gr) {
      const g = P.gr, per = g.per, k = Math.floor((now - g.t) / g.bm), on = k >= 0 ? ((k % per) + per) % per : -1;
      ovl = `<div class="ovl"><div class="bts">${Array.from({ length: per }, (_, i) => `<span class="${on === i ? 'on' + (i === 0 ? ' a1' : '') : ''}">${i + 1}</span>`).join('')}</div><div class="s"><b>The click is running.</b><br>Come in on any click when ready. Your first note is placed on the nearest click.</div></div>`;
    } else if (cin) ovl = cinOvl(P, nowT, bs);
  } else {
    const showNotes = !(mode === 'perf' && armed(P)) && !(mode === 'rhythm' && sv === 'blank' && P.rs !== 'done');
        const lhv = s.base && scored(s) ? { chords: E.harmSegs(s), lhChords: cfg.song.lhv === 'chords' && (mode === 'notes' || mode === 'rhythm'), late: P.rs === 'done' && P.chg && P.chg.late ? P.chg.late : null } : {};
    // the key played (0.28.0): a red pill on the note's box, live on the current note in Learn, after a run on every note
    // with a wrong key (Performance keeps its box without them, as in the mockup)
    const wkG = wkOn(P) && mode !== 'perf' ? P.wk.groups : null, pills = new Map();
    if (wkG) wkG.forEach((g, i) => pills.set(g.n, { text: wkPill(g), sel: i === P.wkSel }));
    else if (mode === 'notes' && P.wrongM != null && (P.wrongN || cur)) pills.set(P.wrongN || E.nearestNote(cur.notes, P.wrongM), { text: '✗ ' + nm(P.wrongM) });
    html = SV.timeline(s, { ...lhv, pedal: pedOpt ? pedOpt.draw : null, from: P.from, to: P.to, hands: P.hands, win: P.win, curT: mode === 'notes' && P.playT == null && cur ? cur.t : null, names: false, eye: true, fingers: mode === 'notes' && fing, playT: P.playT, wrongT: mode === 'notes' ? P.wrongT : null, bad: wkG && !tm ? new Set(wkG.map((g) => g.n)) : mode === 'recall' || (mode === 'notes' && P.live) ? P.bad : null, pills, width: box.clientWidth - (pr ? 34 : 0), st: P.st, now: nowT, beatMs: P.T ? P.bm : beatMsOf(s), phT, blank: !showNotes });
    if (pr) html = LP.performHero(pr) + `<div class="sech"><h2>Every note</h2></div><div class="prtl">${html}</div>`;
    if (P.rs === 'click' && P.gr) {
      const g = P.gr, per = g.per, k = Math.floor((now - g.t) / g.bm), on = k >= 0 ? ((k % per) + per) % per : -1;
      ovl = `<div class="ovl"><div class="bts">${Array.from({ length: per }, (_, i) => `<span class="${on === i ? 'on' + (i === 0 ? ' a1' : '') : ''}">${i + 1}</span>`).join('')}</div><div class="s"><b>The click is running.</b><br>Come in on any click when ready. Your first note is placed on the nearest click.</div></div>`;
    } else if (cin) ovl = cinOvl(P, nowT, bs);
  }
  if (stf) {
    // the staff is redrawn only when it changed; the Rhythm line / Listen position moves on it every frame
    const bk = ST.stfC.k + '|' + ovl;
    if (box.dataset.sk !== bk) {
      const ob = box.querySelector('.stbox'), list = ST.stfC.r.systems.map((q) => q.html), pv = box._stf;
      const olds = ob ? ob.querySelectorAll(':scope > svg.staff.song') : [];
      if (ob && pv && pv.ovl === ovl && pv.list.length === list.length && olds.length === list.length) {
        // 0.62.4 ("the app hangs" on the Fold): only the lines that changed are put in again. Rebuilding every line of the
        // range on each note (the whole piece = 69 bars, 5000+ nodes) took 0.1-0.6 s per key on the phone.
        const tp = document.createElement('template');
        list.forEach((h, i) => {
          if (pv.list[i] === h) return;
          tp.innerHTML = h;
          const nw = tp.content.firstElementChild;
          if (!nw) return;
          // the play frame's row and slot stay (no fade on a redraw)
          for (const a of ['data-row', 'data-slot', 'preserveAspectRatio']) { const v = olds[i].getAttribute(a); if (v != null && !nw.hasAttribute(a)) nw.setAttribute(a, v); }
          olds[i].replaceWith(nw);
        });
        ST.stfC.si = pv.si ?? -1; // nothing moved: the line in view is still in view
      } else {
        // a rebuild replaces the scroll box: keep where it was so the line does not jump back to the top on every note
        const oy = ob ? ob.scrollTop : 0;
        box.innerHTML = html + ovl;
        const nb = oy && box.querySelector('.stbox');
        if (nb) { nb.style.scrollBehavior = 'auto'; nb.scrollTop = oy; nb.style.scrollBehavior = ''; }
      }
      box._stf = { ovl, list };
      box.dataset.sk = bk;
    }
    box.classList.add('stf');
    const sys = ST.stfC.r.systems, svgs = box.querySelectorAll('svg.staff.song'), inS = (q, t) => t != null && t >= q.tFrom - 1e-3 && t < q.tTo - 1e-3;
    sys.forEach((q, i) => {
      const ln = svgs[i] && svgs[i].querySelector('.ph');
      if (!ln) return;
      if (inS(q, stf.t)) { const x = q.xAt(stf.t).toFixed(1); ln.setAttribute('x1', x); ln.setAttribute('x2', x); ln.setAttribute('visibility', 'visible'); } else if (ln.getAttribute('visibility') !== 'hidden') ln.setAttribute('visibility', 'hidden');
    });
    // the copper column stands on the notes his hands are on (Rhythm: on the block of the moment); it moves by itself, the staff
    // is not drawn again
    const ln = lane ? laneLight(P, box, lane, phT ?? P.playT) : null, colT = fl ? flv.at : ln ? ln.at : null;
    if (ln && stf.cur == null) stf.cur = ln.look;
    if (fl || ln) sys.forEach((q, i) => {
      const c = svgs[i] && svgs[i].querySelector('.fcur');
      if (!c) return;
      if (!inS(q, colT)) { if (c.getAttribute('visibility') !== 'hidden') c.setAttribute('visibility', 'hidden'); return; }
      const p = q.colAt(colT), x = p.x.toFixed(1), w = p.w.toFixed(1);
      if (c.getAttribute('x') !== x) c.setAttribute('x', x);
      if (c.getAttribute('width') !== w) c.setAttribute('width', w);
      if (c.getAttribute('visibility') !== 'visible') c.setAttribute('visibility', 'visible');
    });
    // the notes under his hands are copper, the ones he has played green: by class, the staff is not drawn again
    noteLight(box, colT ?? null, ln ? ln.done : fl && (flm.live || flv.clock != null) ? flv.hits : null, fl ? flv.clock : null, P);
    if (fl) for (const g of box.querySelectorAll('.rib, .arcg')) g.classList.toggle('sel', flv.sel != null && g.dataset.i === String(flv.sel)); // the tapped move, without a redraw
    // more than two lines: the box scrolls inside and keeps the line with the current note (or the playhead) in view
    const t = stf.t != null ? stf.t : stf.cur, si = sys.findIndex((q) => inS(q, t)), sb = box.querySelector('.stbox');
    // (an svg has no offsetTop: measure with getBoundingClientRect; 0.29.1, the box never moved before)
    if (si >= 0 && sb && svgs[si] && (si !== ST.stfC.si || box.dataset.si !== String(si)) && sb.scrollHeight > sb.clientHeight + 2) { // the cheap test first: a layout read only when the line changed
      const y = Math.max(0, Math.min(sb.scrollHeight - sb.clientHeight, sb.scrollTop + svgs[si].getBoundingClientRect().top - sb.getBoundingClientRect().top - 2));
      if (Math.abs(y - sb.scrollTop) > 1) sb.scrollTop = y;
      // and the screen itself: a line below the fold (short screens) is brought into view
      const r = svgs[si].getBoundingClientRect(), sc = box.closest('.scroll:not(.frame)'), cr = sc ? sc.getBoundingClientRect() : { top: 0, bottom: innerHeight };
      const vb = Math.min(cr.bottom, sb.getBoundingClientRect().bottom + 2);
      if (sc && P && (running(P) || (P.live && P.keys.length)) && (r.bottom > vb || r.top < cr.top)) sc.scrollTop += r.bottom > vb ? Math.min(r.bottom - vb + 8, r.top - cr.top - 8) : r.top - cr.top - 8;
    }
    if (si >= 0) { ST.stfC.si = si; box.dataset.si = String(si); if (box._stf) box._stf.si = si; }
    if (box.closest('.frame')) frameRows(box, svgs, si >= 0 ? si : !tm && P.steps.length && P.idx >= P.steps.length ? 0 : Math.max(0, ST.stfC.si), (fl && flv.at == null) || (!!ln && ln.at == null)); // a finished Learn try starts again at the first line
  } else if (!pr || box._pr !== html) { // a result in words keeps its place under the finger
    box.innerHTML = html + ovl;
    box.dataset.sk = ''; box._stf = null; box._pr = pr ? html : '';
    box.classList.remove('stf');
    box.scrollLeft = sl;
  }
  // when the range is wider than the screen, keep the current step, the line or the playback in view
  if (box.scrollWidth > box.clientWidth + 2) {
    const mark = box.querySelector('.ph') || box.querySelector(P.playT != null ? '.nb.play .edge' : '.col');
    if (mark) {
      const x = +(mark.getAttribute('x1') || mark.getAttribute('x'));
      if (x < box.scrollLeft + 40 || x > box.scrollLeft + box.clientWidth - 120) box.scrollLeft = Math.max(0, x - 60);
    }
  }
  const ph = s.phrases.findIndex((p) => p.from === P.from && p.to === P.to);
  const nBars = bs.length;
  // the button of the row names the bars; the phrase's own name, the hands and the tempo stand in its plate
  const pn = $('phName') || {}; // a lesson's step has no such button: its header names the bars
  pn.textContent = P.win && mode !== 'perf' ? (P.loop ? 'Loop ' : '') + (P.loop ? winText(P.win) : winText(P.win).replace(/^b/, 'B')) : mode === 'perf' && P.from === 0 && P.to === nBars ? 'Whole piece' : (P.loop && mode !== 'perf' ? 'Loop ' + SV.barsText(P.from, P.to).toLowerCase() : SV.barsText(P.from, P.to)); // 0.42.0: a beat window names its beats
  // Circle progression: the screen names the chord and says what each hand plays in it
  let chordLine = '';
  if (s.chords) {
    const st = !tm ? P.steps[Math.min(P.idx, P.steps.length - 1)] : null;
    const ci = Math.min(s.chords.length - 1, st ? barAt(st.t) : P.T && P.rs === 'run' ? barAt(P.T.beatAt(nowT)) : 0);
    pn.textContent = 'Chord: ' + s.chords[ci];
    chordLine = chordText(P, ci);
  }
  { const cl = $('chln'); if (cl.hidden !== !chordLine) cl.hidden = !chordLine; if (cl.textContent !== chordLine) cl.textContent = chordLine; }
  if (fl) { pn.textContent = flm.tr ? trainTitle(flm.tr) : SV.barsText(P.from, P.to); }
  const pm2 = $('phMeta');
  if (pm2) pm2.textContent = fl ? FLV.flowMeta(flm) : (ph >= 0 ? (s.phrases[ph].name || 'Phrase ' + (ph + 1)) + ', ' : '') + SV.HAND_LABEL[P.hands] + ', ' + Math.round(songBpm(s)) + ' bpm (' + Math.round(tempoPct(s)) + ' %)';
  // the strip follows the runs (its bars and levels change only when a run is stored or the range changes)
  const sw = S.frange ? $('stripw') : null, sk = sw && scored(s) ? [s.id, P.rn, P.from, P.to, P.hands, histKey(), P.mapSel, curShown()].join() : '';
  if (sw && sw.dataset.k !== sk) {
    sw.dataset.k = sk; sw.innerHTML = mapHtml(P);
    // a long piece (Shchedryk: 69 bars) scrolls in its strip: keep the bars being played in view (0.29.0)
    const c = sw.querySelector('.c.in');
    if (c && sw.scrollWidth > sw.clientWidth + 1) { const cr = c.getBoundingClientRect(), wr = sw.getBoundingClientRect(); if (cr.left < wr.left + 56 || cr.right > wr.right - 12) sw.scrollLeft += cr.left - wr.left - 64; }
  }
  // status of this range (0.40.0): the lowest bar's status, orange when a bar needs attention. Replaces the chips
  // Learn n/2, Recall n/2, Rhythm, Performance (the piece's next step still follows them: piece.js nextStep)
  const path = scored(s) ? LP.statusPill(E.rangeWord(facetsOf(s), P.from, P.to, P.hands), E.rangeMark(facetsOf(s), P.from, P.to, P.hands)) : '';
  const pe = $('path');
  if (pe && pe.dataset.k !== path) { pe.dataset.k = path; pe.innerHTML = path; }
  // the trouble spot drill panel (0.45.0)
  { const db = $('drillbox');
    if (db) {
      const d = P.drill, l = P.loop;
      let h = d && l ? SV.drillPanel({ title: d.spot.title, why: d.spot.why, chips: d.levels.map((x, i) => ({ label: x.label || 'whole fragment', on: i === d.lv })), row: d.row, need: d.need, grew: d.grew, last: d.lv === d.levels.length - 1, back: l.win ? winText(l.win).replace(/^b/, 'B') : SV.barsText(l.from, l.to) }) : '';
      // bars that are not joined yet: one button each, the drill's own ladder (1 beat each side, 1 bar, 2 bars, the fragment)
      if (!h && !d && scored(P.song) && !inSes(P) && !P.o && !P.win && !P.join && (mode === 'notes' || mode === 'recall') && P.to - P.from >= 2) {
        const sps = dspotsOf(P).filter((x) => x.kind === 'seam' && x.u != null);
        if (sps.length) h = SV.seamRow(sps);
      }
      // play frame (0.62.0): "Not joined yet" seam buttons live in Setup; the running drill panel stays above the staff
      const sw2 = $('seamw'), seam = !!sw2 && !(d && l);
      const tg = seam ? sw2 : db, other = seam ? db : sw2;
      // the Join hands step stands above the notes while it runs, like the drill panel
      const jl = d && l ? '' : SV.joinLine(joinInfo()), box = tg === db ? jl + h : h;
      if (tg.dataset.k !== box) { tg.dataset.k = box; tg.innerHTML = box; }
      const rest = tg === db ? '' : jl;
      if (other && other.dataset.k !== (other === db ? rest : '')) { other.dataset.k = other === db ? rest : ''; other.innerHTML = other.dataset.k; }
    } }
  // the lesson's ladder card (0.26.0): repainted when its step, count or warning changes
  const jw = $('joinw');
  if (jw) { const jh = SV.joinBlock(joinInfo(), lhmOk()); if (jw.dataset.k !== jh) { jw.dataset.k = jh; jw.innerHTML = jh; } }
  // 0.104.0: a lesson's step in the frame: its header (above the frame), the words that take the place of the notes, and below, in
  // one line, what the lesson says, the marks of the tries and the way on (lessonview.js)
  const les = lesInfo(), gi = les && les.g, li = les && les.l, say = gi ? LS.stepSay(gi) : null;
  if (les) {
    paintLes();
    const lc = $('ladc'), lh = gi ? LS.stepBody(gi) : '';
    const lm = $('lesMenu'), mh = gi && lm ? LS.stepMenu(gi) : ''; // the open ⋯ follows the step
    if (lm && mh && lm.dataset.k !== mh) { lm.dataset.k = mh; lm.innerHTML = mh; }
    if (lc && lc.dataset.k !== lh) { lc.dataset.k = lh; lc.innerHTML = lh; const fr = lc.closest('.frame'); if (fr) fr.classList.toggle('lbreak', !!gi && gi.step.mode === 'break'); }
  }
  const f = $('sfb');
  let txt = P.fb, cls = P.fbc, rich = ''; // rich: the same line with its colours
  if (tm && P.rs !== 'done') {
    cls = P.steps.length ? '' : P.fbc;
    txt = !P.steps.length ? P.fb
      : P.rs === 'idle' && P.rtStop ? '\u00a0' // what stopped it, below (0.70.0)
      : P.rs === 'idle' ? idleSay(P, mode)
      : P.rs === 'click' ? 'The click is running. Come in on any click when ready.'
      : P.rs === 'wait' ? (P.pm ? 'The piano is clicking. Start on a click when you are ready: the line starts with your first note.' : 'Play the first note when you are ready. The line starts with it.')
      : P.cinEnd && now - (P.lat || 0) < P.cinEnd ? 'Count-in: count ' + E.barClicks(sbars()[P.rb ?? P.from]).map((c) => c.k + 1).join(' ') + ' with the clicks, then play on the next 1 (bar ' + ((P.rb ?? P.from) + 1) + ').'
      : P.snap != null && !P.pm ? `First note ${Math.abs(P.snap)} ms ${P.snap > 0 ? 'before' : 'after'} a click: placed on it.` : mode === 'perf' ? 'Recording.' : 'Keep going. Nothing waits.';
    if (mode === 'perf' && P.rs !== 'idle') cls = 'mut';
    if (P.rs === 'idle' && P.rtStop) rich = stopSay(P);
  } else if (!txt) txt = mode === 'recall' ? (P.help ? 'Hint used in this try: it does not count.' : P.idx ? 'Keep going.' : 'Start with the first note when ready.') : cur && P.idx === 0 && !P.rn ? (sv === 'staff' ? startLineStaff(cur) : startLine(cur)) : ' ';
  if (rtOwns(P)) { txt = P.rtFb || idleSay(P, mode); cls = P.rtFbc || ''; const h = P.rtTap && P.rtTap.res && txt.indexOf('. ') + 1; if (h > 0) rich = `<span class="${P.rtTap.res.passRhythm ? 'pos' : 'neg'}">${hesc(txt.slice(0, h))}</span>${hesc(txt.slice(h))}`; } // Rhythm Trainer Listen / See / Tap (0.67.0): their own line
  else if (rtOn(P) && P.rs === 'done' && P.rtj && P.rtj.line) { const q = P.rtj.line; rich = `<span class="${q.cls}">${hesc(q.head)}</span>${q.rest ? ' ' + hesc(q.rest) : ''}`; }
  if (say && say.t != null) { txt = say.t || ' '; cls = say.cls; }
  else if (li && li.off) { txt = /· back to step \d/.test(P.fb || '') ? P.fb : li.off; cls = 'warn'; } // a run of other bars just ended: its line says the lesson goes back
  else if (li && !txt.trim()) txt = li.warn || (li.listen ? 'The bars play once by themselves.' : '');
  { const lb = $('lesBtns'), h = say && say.btns ? say.btns : li && li.off ? `<button class="btn sm" data-act="lad" data-v="back">Back to step ${li.n}</button>` : '';
    if (lb && lb.dataset.k !== h) { lb.dataset.k = h; lb.innerHTML = h; }
    if (lb) lb.closest('.fline').classList.toggle('offer', !!(gi && gi.offer && gi.offer.length && !gi.pend)); }
  if (fl && say && say.t) { f.className = 'fb ' + cls; if (f.dataset.k !== txt) { f.dataset.k = txt; f.textContent = txt; } }
  else if (fl) { let h = FLV.flowLine(flm); if (pedOpt && h === FLV.FREE) h = pedalHint(P) || h; f.className = 'fb'; if (f.dataset.k !== h) { f.dataset.k = h; f.innerHTML = h; } }
  else { if (say && say.t != null) rich = ''; f.className = 'fb ' + (rich ? '' : cls); const h = rich || hesc(txt); if (f.dataset.k !== h) { f.dataset.k = h; f.innerHTML = h; } }
  if (les) { const h = gi ? LS.triesMarks(gi) : li && !li.listen ? LS.triesMarks({ list: li.list }) : li ? '' : hesc(triesText(P)), e = $('sst'); if (e.dataset.k !== h) { e.dataset.k = h; e.innerHTML = h; } }
  else { const tx = fl ? (P.rn ? P.rn + (P.rn === 1 ? ' pass' : ' passes') : '') : triesText(P), e = $('sst'); if (e.textContent !== tx) e.textContent = tx; }
  const bt = [];
  if (fl && flm.loop && flm.res && !flm.live && flm.wait === 'after') bt.push(`<button class="btn" data-act="flow" data-v="res" id="flRes">${flm.show ? 'Hide result' : 'Result'}</button>`);
  if (tm && P.rs === 'done') {
    if (mode === 'rhythm' && P.sumBar != null && P.to - P.from > 1) bt.push(`<button class="btn" data-act="song-loop" data-v="${P.sumBar}">Loop bar ${P.sumBar + 1}</button>`);
    if (!scored(s) && P.fbc === 'ok' && P.rclean >= c.solid && tempoPct(s) < 100) bt.push(`<button class="btn pri" data-act="song-tempo-up">Tempo ${Math.min(100, Math.round(tempoPct(s)) + 10)} %</button>`);
    if (!P.nx && !scored(s)) bt.push('<button class="btn" data-act="song-start">Again</button>'); // scored: the result block has Again
    bt.push(...rtBtns(P)); // the trainer (W2-E): Details
  }
  const halt = mode === 'rhythm' && P.rs === 'idle' && P.rtStop; // Learning stopped the click: go on from that bar
  if (halt) { bt.push(stopTwice(P)); if (les) bt.push(stopGo(P)); }
  if (fl && flowBack(P)) { const q = flowBack(P); bt.push(`<button class="btn" data-act="flow" data-v="back">Back to ${SV.barsText(q.from, q.to).toLowerCase()}</button>`); }
  if (P.loop && P.loop.from != null) bt.push('<button class="btn" data-act="song-unloop">Back to ' + (P.loop.win ? winText(P.loop.win) : SV.barsText(P.loop.from, P.loop.to).toLowerCase()) + '</button>');
  else if (P.win && !(fl && flm.tr) && !P.gflow) bt.push('<button class="btn" data-act="song-nowin">Whole ' + SV.barsText(P.from, P.to).toLowerCase() + '</button>'); // 0.42.0: leave the beat window
  const sbn = $('sumBtns'), want = bt.join('');
  if (sbn.dataset.k !== want) { sbn.dataset.k = want; sbn.innerHTML = want; }
  // the copper button of the dock is the next thing to do; what it is about stands under Details (0.101.0, 0.103.0)
  const nd = $('nxd'), nh = nd && P.nx && !fl && !(P.live && P.keys.length) && !running(P) && !armed(P) ? nextBtn(P) : nd && !fl && mode === 'rhythm' ? (halt ? stopGo(P) : rtOwns(P) ? ownNext(P) : rtNext(P)) : '';
  const lnh = !les ? (fl ? FLV.flowNextBtn({ ...flm, pedal: pedalFlow(P) }) : nh) : gi ? LS.stepNext(gi) : li && li.listen ? '<button class="btn" data-act="lad" data-v="again">Play again</button><button class="btn pri" data-act="lad" data-v="skip">I remember, skip</button>' : LS.nextStep({ ...les, over: les.stepOver });
  // the fill of the copper button starts anew only with another step, not with every repaint
  const nk = gi && gi.pend ? 'pend' + gi.n + '.' + gi.si + gi.nextT : lnh;
  if (nd && nd.dataset.k !== nk) { nd.dataset.k = nk; nd.innerHTML = lnh; }
  { const ck = $('clkBtn'), on = String(!!SC().metro); if (ck && ck.getAttribute('aria-pressed') !== on) ck.setAttribute('aria-pressed', on); }
  const rb = $('runBtn');
  if (tm && !rtOwns(P)) { const tx = running(P) || armed(P) ? 'Stop' : P.rs === 'done' && !les ? 'Again' : 'Start'; if (rb.textContent !== tx) { rb.textContent = tx; } rb.classList.toggle('pri', tx !== 'Stop' && !nh); }
  else if (rtOwns(P)) rb.classList.toggle('pri', !(nh || /^(Stop|Pause)$/.test(rb.textContent)));
  if (fl) rb.classList.toggle('pri', les ? !(gi && gi.pend) : !lnh); // one copper button at a time
  if (fl) {
    const c = flm.cmp, go = c ? flm.playing : flm.live || flm.wait === 'go', tx = go ? 'Stop' : !c && flm.show ? 'Play again' : flm.guided && !c ? 'Start' : 'Play', lb = $('flLoop');
    if (rb.textContent !== tx) rb.textContent = tx;
    // Compare (F5): the dock keeps the eye, More, Back and Play
    const hide = (id, h) => { const e = $(id); if (e && e.hidden !== h) e.hidden = h; };
    hide('flLoop', !!c); hide('flListen', !!c);
    { const hb2 = $('flListen'), t2 = flm.hearing ? 'Stop' : 'Listen'; if (hb2) { if (hb2.textContent !== t2) hb2.textContent = t2; if (hb2.disabled !== !!flm.live) hb2.disabled = !!flm.live; } }
    hide('flMore', !c); hide('flBack', !c);
    // Guided: while the click runs only Stop and the eye are left
    const running = !!flm.run;
    if (flm.tr) paintTrain(flm, running);
    else if (flm.guided) {
      hide('flLoop', !!c || running); hide('flListen', !!c || running); hide('flStep', !!c || running);
      const tb = $('flTempo'), tx2 = flm.tempo.bpm + ' bpm';
      if (tb && tb.textContent !== tx2) tb.textContent = tx2;
      const cr = $('flcount');
      if (cr) { const off = !flm.guide.beats || flm.show || !!c; if (cr.hidden !== off) cr.hidden = off; if (!off && !running) countPaint(P); }
    }
    const mb = $('flMore');
    if (mb && c && mb.getAttribute('aria-expanded') !== String(!!c.more)) mb.setAttribute('aria-expanded', String(!!c.more));
    if (lb && lb.getAttribute('aria-pressed') !== String(flm.loop)) { lb.setAttribute('aria-pressed', String(flm.loop)); lb.textContent = flm.loop ? 'Loop on' : 'Loop'; }
  }
  const hb = $('hintBtn');
  if (hb) hb.disabled = P.rev || !P.steps.length;
  // result block and the Next card
  const rs = $('sres'), rbase = (fl ? FLV.flowResult({ ...flm, pedal: pedalFlow(P) }) : tm && P.rs === 'done' ? P.res + pedalAfterRun(P) : !tm && P.lres && (P.keys === P.lresK || !P.keys.length) ? P.lres : ''), rk = rbase + wkCardHtml(P);
  // 0.70.3/0.70.4 (Viktor 2026-12-19/20, Fold): no sheet pops over the staff after a try; the cards wait behind Results
  // only a new result folds the panel away: Show and a tap on a wrong key change the card, not the result
  if (rs.dataset.k !== rk) { const fresh = !!rk && (rs._base !== rbase || rs._wk !== P.wk); rs.dataset.k = rk; rs.innerHTML = rk; rs._base = rbase; rs._wk = P.wk; rsSync(fresh); if (fl) ST.dirty = true; /* the stage changed its height: the staff is fitted again */ }
  if (fl) { // the panel of a tapped move or of Details (F4)
    const fs = $('flsheet'), h = FLV.flowSheet(flm);
    if (fs && fs.dataset.k !== h) {
      const open = !!fs.querySelector('details[open]') && fs.dataset.sel === String(flm.sel);
      fs.dataset.k = h; fs.dataset.sel = String(flm.sel); fs.innerHTML = h; fs.hidden = !h;
      if (open && fs.querySelector('details')) fs.querySelector('details').open = true;
    }
  }
  { // attempts of this bucket (0.45.0): nothing while a run is live
    const aw = $('satw'), live = running(P) || (P.live && P.keys.length), last = (ST.prog.log || [])[(ST.prog.log || []).length - 1];
    if (aw) {
      const ak = scored(s) && !live ? [s.id, histKey(), last && last.t, P.from, P.to, P.hands, mode, stageNow(P), P.triSel ?? '', Math.round(tempoPct(s))].join() : '';
      if (aw.dataset.k !== ak) { aw.dataset.k = ak; aw.innerHTML = ak ? triHtml(P) : ''; }
    }
  }
  const pw = $('ppw');
  if (pw && scored(s) && !(running(P) || (P.live && P.keys.length))) {
    const pk = [mstC.k, P.from, P.to, P.hands, mode, Math.round(tempoPct(s)), !!cfg.song.pp].join();
    if (pw.dataset.k !== pk) { pw.dataset.k = pk; pw.innerHTML = panelHtml(P); }
  } else if (pw && !scored(s) && pw.innerHTML) { pw.dataset.k = ''; pw.innerHTML = ''; }
  paintProg(P); // the pause hint and "Without stopping" (0.86.0, stage F9)
  const nxh = P.nx && P.nx.kind === 'work' ? `<div class="nextc" id="nxWork"><p class="cap" style="margin:0">Where this try lost time</p><div class="why"> ${P.nx.at.map((x) => `${hesc(SV.barsText(x.from, x.to).toLowerCase())} about ${x.loss} s`).join(' · ')}</div></div>` : P.nx && P.nx.kind === 'lhnext' ? `<div class="nextc"><p class="cap" style="margin:0">Next</p><div class="h2">Next left hand · ${hesc(E.patName(s, P.nx.pat))}</div><div class="why">${hesc(P.nx.why)}</div><div class="btns"><button class="btn pri" data-act="sg" data-x="lhgo" data-id="${hesc(s.base)}" data-v="${P.nx.pat}">Try ${hesc(E.patName(s, P.nx.pat))}</button><button class="btn" data-act="song-restart">Stay with ${hesc(E.patName(s, s.pat))}</button></div></div>` : P.nx ? (P.nx.kind === 'back' ? `<div class="nextc"><p class="cap" style="margin:0">Next</p><div class="h2">Back to ${hesc(SV.barsText(P.nx.from, P.nx.to).toLowerCase())}</div><div class="why">${hesc(P.nx.why)}</div><div class="btns"><button class="btn pri" data-act="song-unloop">Back to ${hesc(SV.barsText(P.nx.from, P.nx.to).toLowerCase())}</button><button class="btn" data-act="song-restart">Loop again</button></div></div>` : SV.nextCard(P.nx, 'Again ' + SV.barsText(P.from, P.to).toLowerCase())) : '';
  const nx = $('snext');
  if (nx.dataset.k !== nxh) { nx.dataset.k = nxh; nx.innerHTML = nxh; rsSync(!!nxh); /* no auto-scroll to the Next card (Viktor 2026-12-15) */ }
  // keyboard: hidden while Performance runs; Learn lights the next keys in hand colours with fingers; Recall only a Hint
  const kbb = $('kbblk'), hideKb = kbOff() || (mode === 'perf' && (running(P) || armed(P)));
  if (kbb.hidden !== hideKb) kbb.hidden = hideKb;
  const o = {}, labels = {}, fingers = {};
  let tgt = [];
  if (P.playT != null) tgt = P.notes.filter((n) => n.t <= P.playT && P.playT < n.t + n.d && (!P.rtJob || !P.rtJob.lh || P.rtJob.lh === 'B' || n.h === P.rtJob.lh)); // Listen of one hand (0.67.0): that hand lights
  else if (fl) tgt = flv.lit || (cur && eye.on ? cur.notes : []); // flv.lit: what a take sounds (F5)
  else if (mode === 'recall') tgt = P.hint >= 0 && P.steps[P.hint] ? P.steps[P.hint].notes : [];
  else if (mode === 'notes') tgt = cur && eye.on ? cur.notes : []; // the next key lights only while the eye is held (0.44.0, Viktor 2026-12-14)
  else if (mode === 'rhythm' && rtKeys(P, phT)) tgt = rtKeys(P, phT); // the trainer's key hints: one beat ahead, no letters (W2-E)
  else if (mode === 'rhythm' && eye.on && c.view !== 'blank') tgt = phT != null && P.rs === 'run' ? P.notes.filter((n) => n.t <= phT + 0.05 && phT < n.t + n.d) : P.rs === 'done' || !P.steps.length ? [] : P.steps[0].notes;
  const lbl = eye.on || (mode === 'recall' && !fl); // letters on the screen piano: a Hint in Recall, or while the eye is held
  if (s.base && cfg.song.lhv === 'chords' && (mode === 'notes' || mode === 'rhythm')) tgt = tgt.filter((n) => n.h === 'R'); // song-book view: you build the chord
  for (const n of tgt) { o[n.m] = n.wrong ? 'bad' : n.h === 'R' ? 'rh' : n.h === 'L' ? 'lh' : 'held'; if (lbl) labels[n.m] = E.songLabel(s, n.m).replace(/\d+$/, ''); if (E.fOf(n) && mode === 'notes' && fing) fingers[n.m] = String(E.fOf(n)); }
  held.forEach((_, k) => { if (!o[k]) o[k] = 'held'; });
  if (tm) {
    for (const [n, x] of P.st) if (x.press != null && x.rel == null && held.has(n.m)) o[n.m] = n.h === 'R' ? 'rh2' : 'lh2';
    P.extra.forEach((k) => (o[k] = 'bad'));
  } else {
    const v = P.m.view();
    for (const k in v) {
      const n = cur && cur.notes.find((x) => x.m === +k);
      o[k] = v[k] === 'bad' ? 'bad' : n ? (n.h === 'R' ? 'rh2' : 'lh2') : mode === 'recall' && !(P.hint >= 0) ? 'held' : 'ok';
    }
    for (const [n, x] of P.st) if (x.rel == null && held.has(n.m) && o[n.m] !== 'bad') o[n.m] = mode === 'recall' ? 'held' : n.h === 'R' ? 'rh2' : 'lh2';
    // 0.28.0: the key played stays red, with its name, until the next right key (it used to show only while held)
    if (P.wrongM != null && !P.m.done && o[P.wrongM] !== 'rh2' && o[P.wrongM] !== 'lh2') { o[P.wrongM] = 'bad'; labels[P.wrongM] = E.songLabel(s, P.wrongM).replace(/\d+$/, ''); }
  }
  // after a run: the card's row lights both keys, the one played red, the right one marked (0.28.0)
  const wg = wkOn(P) && P.wk.groups[P.wkSel];
  if (wg && P.playT == null) {
    o[wg.want] = 'tgt'; labels[wg.want] = E.songLabel(s, wg.want).replace(/\d+$/, '');
    for (const m of wg.played) { o[m] = 'bad'; labels[m] = E.songLabel(s, m).replace(/\d+$/, ''); }
  }
  ST.kb.paint(o, labels, fingers);
  rtePaint(P, phT);
  if (S.sheet) metroSheetSync();
  rtPaint(P); // the rhythm lane under the staff (0.67.0)
  // the lane took its place only now: the staff is laid out once more for the height that is left
  { const tb = $('tl'); if (tb && ST.stfC && !refit && tb.closest('.frame') && tb.classList.contains('stf') && tb.clientHeight !== fitH) { refit = true; try { paintSong(); } finally { refit = false; } } }
  pedalLive(P);
}

// The Transition Trainer (F8): the list or the steps above the staff, and which buttons of its dock are there
function paintTrain(m, running) {
  const t = m.tr, one = !!t.spot, frame = document.querySelector('.frame.flow');
  const fill = (id, on, html) => { const e = $(id); if (!e) return; if (e.hidden === on) e.hidden = !on; if (on && e.dataset.k !== html) { const y = e.scrollTop; e.dataset.k = html; e.innerHTML = html; e.scrollTop = y; } };
  const show = (id, on) => { const e = $(id); if (e && e.hidden === on) e.hidden = !on; };
  const text = (id, tx) => { const e = $(id); if (e && e.textContent !== tx) e.textContent = tx; };
  if (frame) frame.classList.toggle('trlist', !one);
  fill('fltr', !one, one ? '' : trainList(t));
  fill('fltrh', one, one ? trainHead(t) : '');
  const small = one && t.step <= 5, idle = one && !running;
  show('trList', idle); show('trCtx', small); show('trLead', small); show('trListen', idle); show('trSkip', one && t.step < 7);
  { const e = $('trListen'); if (e) e.classList.toggle('pri', one && t.k === 'listen' && !t.ready && !t.listening); }
  show('trBack', t.result && !running);
  show('trBpm', idle && t.click);
  show('runBtn', one && t.click);
  text('trCtx', one ? `Context: ${t.beats} ${t.beats === 1 ? 'beat' : 'beats'}` : '');
  text('trLead', one ? `Lead-in: ${t.lead} ${t.lead === 1 ? 'bar' : 'bars'}` : '');
  text('trListen', one && t.listening ? 'Stop' : 'Listen');
  text('trBpmN', one && t.click ? t.bpm + ' bpm' : '');
  text('trBack', `Back to bars ${t.from + 1}–${t.to}`);
  text('runBtn', running ? 'Stop' : 'Start');
  const cr = $('flcount'), count = one && t.click;
  if (cr) { if (cr.hidden === count) cr.hidden = !count; if (count && !running) countPaint(S.sp); }
}
