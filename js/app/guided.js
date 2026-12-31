// js/app/guided.js: Guided learning.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as GV from '../guideview.js';
import { sitClock } from '../guideview.js';
import { flowSum } from '../flowview.js';
import { $, S, cfg, findSong, histKey, histReady, saveCfg, saveData, songLog, toast } from './store.js';
import { ST } from './state.js';
import { tzNow } from './today.js';
import { addLog } from './hub.js';
import { go, paintSheet, plateSet, show } from './screens.js';
import { abandon, openSong, setTempo, tempoPct, offBlock } from './songcore.js';
import { facetsOf, paintSong, songWords } from './songpaint.js';
import { audio, startListen, stopListen } from './listen.js';
import { rtAct } from './rtrainer.js';
import { repaint } from './update.js';
import { whyClick, whyCtx } from './explain.js';
import { flowKnown, flowRecords } from './flowhist.js';
import { lessonTry } from './flowtrain.js';
import { compareStop, playing, takeStart } from './replay.js';
import { openCuts } from '../barmap.js';

/* ---------- Guided Learning (0.52.0, plan "Guided learning", thread E) ----------
   Viktor 2026-12-16 "Как советуешь. Запускай все": Start Learning replaces the Lesson button; three sitting types
   (Normal / Light / Song only); a wrong key waits only on the first passes of a new fragment and in Memory.
   One sitting = blocks planned one at a time by guide.js (guideNext), each played on the song screen as steps
   (guiderun.js blockSteps). A counted run of the step (a Hint run and a Restart count neither way, as in lessons) goes
   to stepAfter: pass = next step, end = next block, offer = one line with one tap. The clock counts only while the song
   screen of the sitting is open, the app is in front and nothing is paused. Every finished block goes to
   data.guide[songId] (guideRecord), so the next sitting of the day reads it. A counted run is one with the step's own
   hands; it is clean with no wrong key and no stop. From memory never opens by itself (0.100.0): the card's "From
   memory" button puts one Memory step on the bars he last played with the notes (G.mem). Today's piece block runs the same sitting
   (run type 'guide', the session's block minutes, type Song only). */
export let G = null;

let gdTm = 0;

const GD_HOLD = 1300; // a Listen step, a cut: on to the next one

const GD_NEXT = 3000; // after a clean try: the copper Next button fills and goes on by itself (0.104.0; a tap goes now)

const FLOW_HOLD = 4000; // after a Flow pass that ends a step: the ribbon and the line stay on screen so long

const HISTORY_WAIT = 3000; // the longest Start waits for the Flow records (computed once, then cached)

const gdSong = () => (G ? findSong(G.song) : null);

export const gdOn = () => !!(G && !G.over);

const gdCfg = () => cfg.guide || (cfg.guide = { len: 30, type: 'normal' });

function gdCtx(id, guide) {
  const song = findSong(id);
  return E.guideContext(song, songLog(), { now: Date.now(), tz: tzNow(), guide: guide || ((ST.data.guide || {})[id]) || {}, lhm: ((((ST.data.lhm || {}).s || {})[id]) || {}).log, rt: ST.data.rt || {}, flow: gdFlow(song) }); // lhm: the left hand memory asks feed the memory measure (thread F); rt: the Rhythm Trainer's counters (Rhythm blocks, W3-F)
}

// What the planner reads for Flow blocks (flowsit.js): the timing records of the history and the trainer's progress
function gdFlow(song) {
  const f = ST.data.flow || {};
  return { recs: flowKnown(), saved: f.s || {}, off: (f.off || {})[E.progId(song, E.finalHands(song))] || 0, ctx: cfg.flow.ctx, lead: cfg.flow.lead };
}
// The records of tries not read yet are computed before a sitting is planned; a slow phone does not keep him waiting
let flowRead = null;
const gdRead = () => (flowRead || (flowRead = flowRecords().catch((err) => { addLog('guide flow: ' + err.message); }).finally(() => { flowRead = null; })));
const gdReady = () => histReady.then(() => Promise.race([gdRead(), new Promise((r) => setTimeout(r, HISTORY_WAIT))]));

// The planner has a block for this piece now (a session's piece block runs a sitting only then).
export function gdCan(id, minutes) {
  try { return !!E.guideNext(gdCtx(id), { minutes, type: 'song', now: Date.now(), start: Date.now(), done: [] }); } catch (err) { addLog('guide: ' + err.message); return false; }
}

const gdSit = () => ({ minutes: G.minutes, type: G.type, start: Date.now() - G.ms, now: Date.now(), done: G.done, ...(G.work ? { work: G.work } : {}) });

// The first block Start Learning would play now, in words (the Songs card shows this one advice: audit P2-8).
export function gdNextLine(s) {
  try {
    const c = gdCfg(), b = E.guideNext(gdCtx(s.id), { minutes: c.len, type: c.type, now: Date.now(), start: Date.now(), done: [] });
    if (!b) return null;
    const L = E.gBlockLine(b);
    return { title: L.title, why: b.why || L.sub };
  } catch (err) { addLog('guide: ' + err.message); return null; }
}

// What the planner would play now, for a line that promises it (Today's piece row and card, z30): the first block that is
// more than one try of old bars, in words and bars. null = nothing to plan. Reading a piece's history takes a quarter of a second on a slow phone, and Home
// is painted often: the reading is kept until a try is added, a block is finished or a minute passes.
let fc = { key: '' };
function fcCtx(id, now = Date.now()) {
  const key = [id, histKey(), flowKnown().length, JSON.stringify((ST.data.guide || {})[id] || {}).length, Math.floor(now / 60000)].join();
  if (fc.key !== key) fc = { key, ctx: gdCtx(id) };
  return fc.ctx;
}
export function gdForecast(id, minutes, type) {
  try {
    const now = Date.now(), blocks = E.guidePlan(fcCtx(id, now), { minutes, type, now, start: now, done: [] }).blocks, first = blocks[0];
    if (!first) return null;
    // one try of old bars at the door is not what the sitting is about: name the bars it goes on to, and say what comes first
    const one = (b) => b.kind === 'cold' || b.kind === 'recheck', b = blocks.find((x) => !one(x)) || first, L = E.gBlockLine(b);
    return { from: b.from, to: b.to, title: L.title, sub: L.sub, why: b === first ? L.why : `First one try of bars ${first.from + 1}–${first.to}. ${L.why}` };
  } catch (err) { addLog('guide: ' + err.message); return null; }
}

// The kinds of lesson on Today that are the song alone (0.104.0): the plan of such a sitting, as rows. kind: song | flow | light
export const SIT_TYPE = { song: 'normal', flow: 'flow', light: 'light' };
export function gdTodayPlan(id, kind) {
  const len = gdCfg().len, type = SIT_TYPE[kind], known = flowKnown().length;
  if (S.gdRead !== id + known) { S.gdRead = id + known; gdReady().then(() => { if (S.screen === 'home' && flowKnown().length !== known) repaint(); }); }
  let rows = [], prev = '';
  try {
    const ctx = fcCtx(id);
    rows = E.guideRows(E.guidePlan(ctx, { minutes: len, type, now: Date.now() })).map((r) => ({ t: r.title, s: r.why || r.sub, why: r.why && r.sub, min: ['cold', 'recheck', 'control'].includes(r.kind) ? '&lt;1 min' : r.min ? r.min + ' min' : '' }));
    prev = gdEarlier(id, ctx.today);
  } catch (err) { addLog('guide: ' + err.message); }
  return { len, rows, prev, empty: rows.length ? '' : gdEmpty(type) };
}
const gdEmpty = (type) => (type === 'light' ? 'This kind plays only what you know, and nothing is known yet here. Pick another kind.' : type === 'flow' ? 'This kind plays only bars you already know, and none are known yet here. Pick another kind.' : 'Nothing is due right now: play freely, or come back later.');
function gdEarlier(id, today) {
  const day = ((((ST.data.guide || {})[id] || {}).days) || {})[today], blocks = (day && day.blocks) || [];
  if (!blocks.length) return '';
  const min = Math.round(blocks.reduce((a, b) => a + (b.minutes || 0), 0)), clean = blocks.filter((b) => b.ok && b.kind !== 'break').map((b) => E.barsLabel(b.from, b.to).toLowerCase());
  return `Earlier today: ${blocks.length} ${blocks.length === 1 ? 'step' : 'steps'}, ${min} min${clean.length ? '. Clean: ' + [...new Set(clean)].slice(0, 3).join(', ') : ''}. What went clean within the hour is not asked again.`;
}

export const gdKept = () => ({ minutes: gdCfg().len, type: gdCfg().type });

// The start screen of a piece (song screen "Start Learning", Songs list, Today's piece card).
function gdOpen(id) {
  const s = findSong(id || (S.sp && S.sp.song.id));
  if (!s) return;
  S.gdId = s.id;
  S.gdBar = null;
  go('guide');
}

// A lesson of this song is paused or running (a lesson of the day's plan is Today's, not the song's)
export const gdLive = (id) => gdOn() && G.song === id && !G.sesRun;

// The picked bar of the Songs screen: its word, measures and joins, for the hands shown (stage 6 of the new look).
export function gdBarInfo(s, hands, sel) {
  try {
    const ctx = gdCtx(s.id), h = hands || ctx.fin;
    const bar = sel != null && sel >= 0 && sel < ctx.bs.length && (ctx.F.bars[sel] || {})[h] ? sel : E.defaultBar(ctx, h);
    const d = E.barDetail(ctx, bar, h), w = d && songWords(s)[h][bar];
    if (w) d.name = E.WORD_NAME[w];
    if (w === 'attention') d.reasons = facetsOf(s).bars[bar][h].reasons;
    return d ? { bar, d } : null;
  } catch (err) { addLog('guide bar: ' + err.message); return null; }
}

// The bar map and the bar detail name a bar with the word every screen uses (barword.js).
function gdBars(s, ctx, open) {
  const W = songWords(s), fin = ctx.fin;
  return ctx.bs.map((_, b) => ({ word: W[fin][b] || 'not-started', mark: W.marks[fin][b] || '', seam: open.has(b) }));
}
function gdDetail(s, ctx, sel) {
  const d = E.barDetail(ctx, sel), w = d && songWords(s)[d.hands][d.bar];
  if (w) d.name = E.WORD_NAME[w];
  if (w === 'attention') d.reasons = facetsOf(s).bars[d.bar][d.hands].reasons; // why it says so, as on the song map
  return d;
}

// The bar the piece map shows detail for: his tap, else the weakest started one.
function gdSel(ctx) {
  const b = S.gdBar;
  return b != null && b >= 0 && b < ctx.bs.length && ctx.F.bars[b] && ctx.F.bars[b][ctx.fin] ? b : E.defaultBar(ctx);
}

export function gdStartInfo() {
  const s = findSong(S.gdId) || (S.sp && S.sp.song);
  if (!s) return null;
  const c = gdCfg(), ctx = gdCtx(s.id);
  // connections come from the Flow records: when some are still being computed, the plan is drawn again after
  const known = flowKnown().length;
  if (S.gdRead !== s.id + known) { S.gdRead = s.id + known; gdReady().then(() => { if (S.screen === 'guide' && flowKnown().length !== known) repaint(); }); }
  const live = gdOn() && G.song === s.id && !G.sesRun ? G : null;
  let rows = [], total = 0, forecast = false, empty = '';
  if (!live) {
    const p = E.guidePlan(ctx, { minutes: c.len, type: c.type, now: Date.now() });
    rows = E.guideRows(p); total = p.total; forecast = p.forecast;
    if (!rows.length) empty = gdEmpty(c.type);
  }
  const bars = gdBars(s, ctx, openCuts(ctx.F, ctx.fin));
  const was = live ? '' : gdEarlier(s.id, ctx.today), prev = was ? { title: 'Another lesson today', text: was } : null;
  const sel = gdSel(ctx);
  const detail = gdDetail(s, ctx, sel);
  return { title: s.title, bars, sel, detail, len: c.len, type: c.type, rows, total, forecast, prev, empty, live: live ? { clock: sitClock(G), now: G.blk ? E.gBlockLine(G.blk).title : '' } : null };
}

// After a whole run of the piece outside a lesson: the 2-3 places that cost him most in it, for the one button under the
// result (0.101.0, Viktor 2026-12-28 "Все пять", point 3). null: this try was not a whole run, or nothing cost him time.
const WORK_PLACES = 3;
export function gdWork(id, t) {
  try {
    const ctx = gdCtx(id), run = E.wholeRun(ctx);
    if (!run || run.t !== t) return null;
    const at = E.runPlaces(ctx, run).slice(0, WORK_PLACES).map((x) => ({ from: x.p.from, to: x.p.to, loss: x.loss }));
    return at.length ? at : null;
  } catch (err) { addLog('guide work: ' + err.message); return null; }
}

// A Start Learning sitting as plain data, for paused.js (Today's piece block starts its own sitting again).
export function gdSave() {
  if (!gdOn() || G.sesRun) return null;
  const { moveTm, moveFn, sesRun, held, ...g } = G;
  return g;
}

export function gdRestore(x) {
  if (gdOn() || !findSong(x.song)) return;
  G = { ...x, moveTm: 0, moveFn: null, moveAt: 0, sesRun: null, held: null, over: false, last: performance.now() };
  if (G.pend) Object.assign(G, { pend: false, blk0: G.blk || G.blk0, blk: null, say: '', nextT: '' }); // the task just ended: the planner picks the next
  clearInterval(gdTm);
  gdTm = setInterval(gdTick, 500);
}

// Start a sitting. o = { minutes, type, sesRun, work } (a session's piece block passes its own).
export function gdStart(id, o = {}) {
  const s = findSong(id);
  if (!s) return false;
  if (gdOn()) gdStop('choice', true);
  const guide0 = JSON.parse(JSON.stringify(((ST.data.guide || {})[id]) || {}));
  S.gdBar = null;
  G = { id: Date.now(), t0: Date.now(), song: id, tempo0: tempoPct(s), minutes: o.minutes === undefined ? 30 : o.minutes, type: o.type || 'normal', ms: 0, last: performance.now(), done: [], guide0, sesRun: o.sesRun || null, n: 0, of: 0, over: false, paused: false, ...(o.work ? { work: o.work } : {}) };
  if (G.sesRun) G.sesRun.tally = { n: 0, ok: 0, u: 'clean' };
  try { G.of = E.guidePlan(gdCtx(id, guide0), { minutes: G.minutes, type: G.type, now: Date.now(), ...(G.work ? { work: G.work } : {}) }).blocks.length; } catch (err) { addLog('guide: ' + err.message); }
  clearInterval(gdTm);
  gdTm = setInterval(gdTick, 500);
  G.mem = gdMemFrom(id, guide0);
  const b = o.first || gdNextBlock(); // first: the task he asked for on the end screen (Try now)
  if (!b) { G.over = true; clearInterval(gdTm); toast('Nothing to plan right now · play freely'); if (!G.sesRun) openSong(id, 0); return false; }
  gdBlock(b);
  return true;
}

// The bars the From memory button offers before anything is played in this sitting: the last part of the piece whose
// notes are done and that is not memorized.
function gdMemFrom(id, guide) {
  try {
    const ctx = gdCtx(id, guide), p = ctx.frags.filter((x) => x.done && !x.f.flags.memory).pop();
    return p ? { from: p.from, to: p.to, hands: ctx.fin } : null;
  } catch (err) { addLog('guide memory: ' + err.message); return null; }
}

// His own tap: one Memory step in front of the current one; passed (or left with Back to notes), the lesson goes on.
function gdMemory(on) {
  const s = gdStep();
  if (!s || G.pend || !G.blk) return;
  if (on ? !G.mem || s.mode === 'recall' : !s.mine) return;
  if (S.sp && S.sp.live) abandon('switched');
  stopListen();
  if (on) {
    const m = G.mem;
    G.steps = [...G.steps.slice(0, G.si), { id: 'memory', mine: true, title: E.STEP_TITLE.memory, sub: E.barsLabel(m.from, m.to) + ' from memory', from: m.from, to: m.to, hands: m.hands, mode: 'recall', need: 1, stage: 'practice', wait: true }, ...G.steps.slice(G.si)];
  } else G.steps = G.steps.filter((x, i) => i !== G.si);
  G.paused = false;
  gdStepOpen();
}

function gdNextBlock() {
  try { return E.guideNext(gdCtx(G.song, G.guide0), gdSit()); } catch (err) { addLog('guide: ' + err.message); return null; }
}

function gdBlock(b) {
  const song = gdSong();
  G.blk = b; G.n++; G.steps = E.blockSteps(b, song); G.si = 0; G.tries = []; G.btries = []; G.bms = 0; G.more = false; G.note = ''; G.whyNot = ''; G.offer = null; G.timeUp = false; G.paused = false;
  G.of = Math.max(G.n, gdPlan().length); // "Step 2 of 5" counts what the list under it shows, not the first plan of the sitting
  gdStepOpen();
}

export const gdStep = () => (G && G.steps ? G.steps[G.si] : null);

// Opens the song screen for the current step (a break or Understand keeps the bars of the block on screen).
function gdStepOpen() {
  const s = gdStep(), song = gdSong();
  if (!s || !song) return;
  clearTimeout(G.moveTm);
  G.pend = false; G.tries = []; G.offer = null; G.timeUp = false; G.msg = ''; G.msgOk = false; G.say = ''; G.moveFn = null;
  compareStop();
  const flow = s.mode === 'flow';
  const mode = flow ? (s.recall ? 'recall' : 'notes') : ['notes', 'recall', 'rhythm', 'perf'].includes(s.mode) ? s.mode : 'notes';
  // the tempo of a step: Rhythm "in time" at his start tempo (85 % of his own on these bars, tempo.js; was 60 % of the written
  // = 50.4 bpm, audit F1) or the tempo block's own; every other step plays at his own tempo, and it is his again when the
  // sitting ends (audit P2-1, P1-3)
  const want = mode === 'rhythm' ? (s.tempo || E.startPct(songLog(), song, s.from, s.to, E.bars(song)).pct) : G.tempo0;
  if (want && tempoPct(song) !== want) { setTempo(song, want); saveCfg(); }
  openSong(song.id, null, s.hands, { from: s.from, to: s.to, mode, hide: false, metro: mode === 'rhythm', win: s.win || null, wait: !!s.wait, ...(s.rt ? { rtst: s.rt } : {}), gd: { id: G.id, kind: G.blk.kind, stage: mode === 'notes' ? s.stage || 'practice' : null, sesRun: G.sesRun }, ...(flow ? { gflow: { spot: s.spot || null, last: null, n: 0, play: null } } : {}) }); // Keep going: the clock never stops (W1 B); a Rhythm block's Listen / Tap steps open on the trainer's own stage (W3-F)
  const P = S.sp;
  if (!P) return;
  if (s.rt === 'listen') P.rtOnce = true; // Listen plays the bars through once, the step is done when it ends
  P.off = offBlock(P); // the first run was set up by openSong, before the screen was the sitting's (0.100.1)
  G.hands0 = P.hands; // the hands the step opened with: only runs with these count
  G.r0 = P.runs || 0; G.c0 = P.cleans || 0; G.seen = 0; G.okSeen = 0;
  if (s.mode === 'listen') setTimeout(() => gdListen(), 200);
  if (s.rt === 'listen') setTimeout(() => gdRtListen(), 400);
  if (S.screen === 'song') paintSong();
}

// A Rhythm block's Listen step starts by itself (the trainer's Listen, once through, with the click and the count); a screen with
// no sound yet waits for his tap on the Listen button.
function gdRtListen() {
  const s = gdStep();
  if (!gdOn() || !s || s.rt !== 'listen' || G.paused || !S.sp || S.sp.gdId !== G.id || S.screen !== 'song' || S.sp.rtJob) return;
  try { audio(); if (ST.actx && ST.actx.state === 'running') rtAct('go'); } catch (err) { addLog('guide rt: ' + err.message); }
}

// The trainer finished a Listen (the bars played through) or a Tap run of the step: Listen is done, a Tap run is a try.
export function gdRtEvent(ev) {
  const s = gdStep();
  if (!gdOn() || !s || !s.rt || s.rt !== ev.kind || G.pend || G.paused || !S.sp || S.sp.gdId !== G.id) return;
  if (ev.kind === 'listen') { gdPass(); return; }
  gdTry(!!ev.ok);
}
ST.gdRt = gdRtEvent;

function gdListen(tries = 0) {
  const s = gdStep();
  if (!gdOn() || !s || s.mode !== 'listen') return;
  if (S.screen !== 'song' || !S.sp || S.sp.gdId !== G.id || !ST.kb) { if (tries < 30) setTimeout(() => gdListen(tries + 1), 120); return; }
  startListen(() => { const x = gdStep(); if (gdOn() && x === s && !G.paused) gdPass(); });
  paintSong();
}

// Every half second: the clock, and new runs of the step.
export function gdTick() {
  if (!G || G.over) { clearInterval(gdTm); return; }
  const now = performance.now(), dt = now - G.last;
  G.last = now;
  const s = gdStep();
  const here = !document.hidden && dt < 3000 && S.screen === 'song' && S.sp && S.sp.gdId === G.id;
  if (here && !G.paused && !S.sheet && s && s.mode !== 'break') { G.ms += dt; G.bms += dt; }
  if (G.paused && s && s.mode === 'break' && G.breakAt) { const c = $('gdbreak'); if (c) c.textContent = gdBreakClock(); }
  if (here) gdWatch();
  if (here && !G.sesRun) ST.lesTime(); // the clock of the header (lessonui.js); inside a Today lesson its own clock runs
}

const gdBreakClock = () => { const ms = Math.max(0, 3 * 60000 - (Date.now() - G.breakAt)), s = Math.ceil(ms / 1000); return ms ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' left' : 'time to go on'; };

// New counted runs of the step's song screen (as sesWatch reads a lesson run: Restart and Hint runs count neither way).
function gdWatch() {
  const P = S.sp, s = gdStep();
  if (!P || !s || G.pend || G.paused || (s.rt && s.rt !== 'guided') || ['listen', 'understand', 'break', 'flow'].includes(s.mode)) { if (P && s) { G.seen = (P.runs || 0) - G.r0; G.okSeen = (P.cleans || 0) - G.c0; } return; }
  const runs = (P.runs || 0) - G.r0;
  const fresh = [];
  let skipped = false;
  for (let k = G.seen; k < runs; k++) {
    const e = (P.rlog || [])[G.r0 + k] || {};
    const okNow = (P.cleans || 0) - G.c0;
    if (e.ab || e.help) { G.okSeen = okNow; continue; }
    // other bars than the step's (0.62.3: moved by hand in Setup) count for nothing here; the step stays what the card says
    if (e.e && e.e.range && e.e.range !== s.from + '-' + s.to && !s.seam && !s.win) { G.okSeen = okNow; continue; }
    let right = okNow > G.okSeen, stops = e.stops;
    G.okSeen = okNow;
    // 0.100.0 (Viktor 2026-12-26: his right-hand run passed "Both hands" and opened From memory): another hand, or the
    // notes shown on a Memory step, is not this step
    const no = e.hands && !gdHandsOk(s, e.hands) ? `Played with ${E.HAND_WORD[e.hands]}, this step is ${E.HAND_WORD[G.hands0]}: not counted. Change the hands under ⋯.` : s.mode === 'recall' && e.mode && e.mode !== 'recall' ? 'This step is from memory: a run with the notes is not counted.' : '';
    if (no) { G.msg = no; G.msgOk = false; skipped = true; continue; }
    // one clean run passes the step (0.76.0: never three repeats); clean = no wrong key and no stop (0.100.0)
    const tr = e.e && !(right && !stops) ? E.tryTrouble(e.e, gdSong()) : [];
    const lead = E.leadOnly(s, tr);
    if (lead) { right = true; stops = 0; }
    G.msg = lead ? `The slip was in bar ${s.lead}, which only leads in: this one counts.` : ''; // a stop: the try's own line says where it was (songrun.js stopLine)
    G.msgOk = !!lead;
    fresh.push({ ok: right && !stops, tr });
  }
  G.seen = runs; G.okSeen = (P.cleans || 0) - G.c0;
  for (const x of fresh) { if (G.pend || G.over) break; gdTry(x.ok, x.tr); }
  if (skipped && !fresh.length) gdPaint();
}

// The run's hands are the step's: those it opened with, or the only hand that plays in its bars.
const gdHandsOk = (s, hands) => hands === G.hands0 || hands === s.alone;

function gdTry(ok, tr = []) { // tr: where the run went wrong or stopped
  const s = gdStep();
  G.tries.push({ ok, tr });
  if (!ok) G.whyNot = String((S.sp && S.sp.fb) || '').replace(/ ?The first note starts again\.?/, '').replace(' (red)', '').trim(); // the end screen says why not
  if (!s.mine) G.btries.push({ ok }); // his own From memory try says nothing about the block
  if (G.sesRun) { G.sesRun.tally.n++; if (ok) G.sesRun.tally.ok++; }
  const r = E.stepAfter(G.blk, s, G.tries, { elapsedMin: G.bms / 60000, more: G.more, btries: G.btries });
  if (r.act === 'pass') { gdPass(); return; }
  if (r.act === 'end') { gdBlockEnd(r.why === 'time' ? 'time' : 'done', r.ok); return; }
  if (r.act === 'next') { s.nope = true; gdPass(); return; } // the tries of this step are used up: on to the next one, not ticked
  if (r.act === 'cut') { // three tries not clean: the bars that stop him, by itself (0.101.0)
    G.steps = E.withCut(G.steps, G.si, r.cut).steps;
    G.say = E.cutLine(r.cut) + ', then the whole again.'; G.sayOk = false; G.nextT = 'Next: ' + E.barsLabel(r.cut.from, r.cut.to).toLowerCase();
    gdMove(() => gdStepOpen(), GD_NEXT, s);
    return;
  }
  if (r.act === 'offer') G.offer = r.offers;
  G.timeUp = !!r.timeUp;
  gdPaint();
}

// His tap on "Whole again": the cut goes, the whole step opens.
function gdWhole() {
  const s = gdStep();
  if (!s || !s.cut || G.pend) return;
  if (S.sp && S.sp.live) abandon('switched');
  G.steps = E.wholeAgain(G.steps, G.si).steps;
  gdStepOpen();
}

// A Flow pass of the step ended (flowmode.finish; broken off = why: it counts neither way, as a Restart).
export function gdFlowRun(P, x, { why = null } = {}) {
  const s = gdStep();
  if (!gdOn() || !s || s.mode !== 'flow' || G.pend || G.paused || P.gdId !== G.id || why) return;
  if (P.hands !== G.hands0) { G.msg = 'Other hands than this step: not counted.'; gdPaint(); return; }
  let ok, msg, note;
  if (s.spot) { // one connection: judged by the Transition Trainer's own rule, step "Without the pause"
    const own = E.guideTempo({ log: songLog(), song: P.song.id, hands: P.hands, written: P.song.bpm || 80 }).own;
    const j = E.judgeTry(3, x, s.spot, { ref: 60000 / (own || E.TRAIN.slowStart * (P.song.bpm || 80)) });
    if (j.good == null) { G.msg = 'That one could not be measured. Play it again.'; gdPaint(); return; }
    lessonTry(P, s.spot, j.good);
    ok = j.good;
    msg = j.good ? 'Across without a wait.' : j.why === 'notes' ? 'A wrong or missed note. Again from the first note.' : j.kind === 'pause' || j.kind === 'stop' ? `You waited +${(j.ex / 1000).toFixed(1)} s at the bar line. Again from the first note.` : 'You waited elsewhere in these notes. Again from the first note.';
    note = ok ? 'No wait' : 'Still a wait or a slip';
  } else {
    const res = { r: x.r, errs: x.errs, missed: x.missed.length, from: x.from, to: P.to, bar: x.bar, end: null, mode: s.recall ? 'recall' : 'notes' };
    const pauses = x.r.gaps.filter((g) => g.kind === 'pause' || g.kind === 'stop').length;
    ok = !pauses && !x.errs;
    note = [pauses ? `${pauses} ${pauses === 1 ? 'wait' : 'waits'}` : x.r.conf !== 'low' ? 'No waits' : 'Played', x.errs ? `${x.errs} wrong` : ''].filter(Boolean).join(', ');
    msg = flowSum(res).title + '.';
  }
  G.note = note; G.msg = msg; G.tries.push({ ok }); G.btries.push({ ok });
  if (G.sesRun) { G.sesRun.tally.n++; if (ok) G.sesRun.tally.ok++; }
  const r = E.stepAfter(G.blk, s, G.tries, { elapsedMin: G.bms / 60000, more: G.more, btries: G.btries });
  if (r.act === 'again') { gdPaint(); return; }
  // the result stays in view a moment, then the sitting goes on (Next skips the wait)
  G.say = msg; G.sayOk = ok; G.nextT = 'Next';
  const on = () => (r.act === 'pass' ? gdPass(true) : gdBlockEnd('done', r.ok, 0));
  G.held = r.act === 'pass' ? null : { b: G.blk, ok: r.ok }; // Finish in that moment: the block is done, not broken off
  gdMove(on, FLOW_HOLD);
}

function gdFlowListen() {
  const s = gdStep(), P = S.sp;
  if (!s || s.mode !== 'flow' || !P || !P.gflow || !P.flow || P.flow.pass) return;
  if (playing()) { compareStop(); P.gflow.play = null; gdPaint(); return; }
  const bs = E.bars(P.song), own = E.guideTempo({ log: songLog(), song: P.song.id, hands: P.hands, written: P.song.bpm || 80 }).own;
  const bm = 60000 / Math.round(own || E.TRAIN.slowStart * (P.song.bpm || 80));
  takeStart(P, E.refTake({ notes: P.notes, bm, from: P.win ? P.win[0] : bs[P.from].t }), {
    onFrame: (at, lit) => { if (P.gflow) P.gflow.play = { at, lit }; },
    onEnd: () => { if (P.gflow) P.gflow.play = null; gdPaint(); },
  });
  gdPaint();
}

// The step is done: the next one opens after the run's result was on screen a moment.
function gdPass(manual = false) {
  const s = gdStep();
  // what From memory offers next: the bars just played with the notes with all the piece's hands; a passed Memory step is done
  if (s && s.mine) G.mem = null;
  else if (s && s.mode === 'notes' && !s.aid && !s.win && !s.seam && G.blk && s.hands === (G.blk.hands || 'B') && !manual) G.mem = { from: s.from, to: s.to, hands: s.hands };
  G.si++;
  G.offer = null;
  if (G.si >= G.steps.length) { gdBlockEnd('done', true); return; }
  const n = gdStep(), tried = G.tries.length > 0;
  G.sayOk = !(s && s.nope);
  G.say = !tried ? '' : s.nope ? `${G.tries.length} tries done. Next: ${n.title.toLowerCase()}.` : E.cleanLine(G.blk, s, n);
  G.nextT = 'Next: ' + n.title.toLowerCase();
  gdMove(() => gdStepOpen(), manual ? 0 : tried ? GD_NEXT : GD_HOLD, s);
}

// was: the step the line and the marks still belong to (the next one opens when the wait is over). While a plate lies over the
// notes, or he is on another screen (‹ = the lesson waits), nothing moves on.
function gdMove(fn, ms, was = null) {
  G.pend = true; G.moveFn = fn; G.moveAt = performance.now(); G.moveMs = ms; G.was = was;
  gdPaint();
  clearTimeout(G.moveTm);
  const id = G.id, me = G;
  const fire = () => {
    if (G !== me || G.id !== id || G.over || G.moveFn !== fn) return;
    if (S.screen === 'song' && S.sp && S.sp.gdId === id && !S.sheet && !S.fsetup) { G.moveFn = null; fn(); } else G.moveTm = setTimeout(fire, 400);
  };
  if (ms) G.moveTm = setTimeout(fire, ms); else { G.moveFn = null; G.moveTm = setTimeout(() => { if (G === me && !G.over) fn(); }, 0); }
}

// A block ends: stored for the day (guideRecord), then the planner picks the next one.
function gdBlockEnd(end, ok, hold0 = GD_HOLD, kept = end) { // kept: how the block itself is stored
  const song = gdSong(), b = G.blk, was = G.steps[Math.min(G.si, G.steps.length - 1)] || null;
  if (!b || !song) return;
  const minutes = Math.round((G.bms / 60000) * 10) / 10;
  // time up: the end screen names the steps not passed (they come back in a later sitting)
  const left = end === 'time' ? G.steps.slice(G.si).filter((s) => !['listen', 'understand'].includes(s.mode) && !s.mine).map((s) => s.title) : null;
  const note = kept === 'done' && E.FLOW_KINDS.includes(b.kind) ? G.note : '';
  if (G.sesRun && G.btries.length && b.from != null && b.to != null) (G.sesRun.ranges || (G.sesRun.ranges = [])).push([b.from, b.to]); // the Today record names these
  G.done.push({ ...b, end: kept, ok, tries: G.btries.length, ms: G.bms, t: Date.now(), atMin: Math.round(G.ms / 60000), ...(left ? { left } : {}), ...(note ? { note } : {}), ...(ok === false && G.whyNot ? { whyNot: G.whyNot } : {}) });
  ST.data.guide = ST.data.guide || {};
  ST.data.guide[song.id] = E.guideRecord(ST.data.guide[song.id], b, { end: kept, ok, tries: G.btries.length, minutes }, Date.now(), tzNow());
  saveData();
  G.blk = null;
  if (end === 'choice') { gdFinish(true); return; }
  const nb = gdNextBlock();
  const tried = G.tries.length > 0, hold = end !== 'done' && end !== 'time' ? 0 : hold0 && tried ? GD_NEXT : hold0;
  G.blk0 = b; // the header keeps the task that just ended until the next one opens
  if (hold0) { G.say = !tried ? '' : ok === false ? 'Not yet. It comes back in a later lesson.' : end === 'time' ? 'Clean. Time is up for this one.' : E.cleanLine(b, was || { id: '' }); G.sayOk = ok !== false; }
  G.nextT = nb ? 'Next: ' + low(E.gBlockLine(nb).title) : 'Finish lesson';
  gdMove(nb ? () => gdBlock(nb) : () => gdFinish(false), hold, was);
}
// A task's title behind "Next:" | "Bars 21–24: keep going" -> "bars 21–24, keep going", "New: bars 29–32" -> "new bars 29–32"
const low = (t) => (t[0].toLowerCase() + t.slice(1)).replace(/^new: /, 'new ').replace(': ', ', ');

// His own tempo of the piece back (a Rhythm step sets its own).
function gdTempoBack() {
  const song = gdSong();
  if (song && G.tempo0 && tempoPct(song) !== G.tempo0) { setTempo(song, G.tempo0); saveCfg(); }
}

function gdFinish(byChoice) {
  if (!G) return;
  G.over = true; G.ended = !!byChoice; G.endT = Date.now();
  if (ST.savePaused) ST.savePaused();
  gdTempoBack();
  clearInterval(gdTm); clearTimeout(G.moveTm);
  compareStop();
  if (S.sp && S.sp.gdId === G.id) { S.sp.gdId = null; S.sp.gd = null; S.sp.gstage = null; S.sp.gflow = null; }
  if (S.sheet === 'lesplan' || S.sheet === 'gdwhy') S.sheet = null;
  S.fsetup = false;
  if (G.sesRun || G.quiet) { paintSheet(); return; } // the session moves on (sesWatch sees the sitting over)
  S.gdDone = G;
  stopListen();
  go('guidedone');
}

// Finish now (More, the start screen): the live try is stored as ended by choice, never as a failed try.
export function gdStop(end = 'choice', quiet = false) {
  if (!gdOn()) return;
  if (quiet) G.quiet = true;
  if (S.sp && S.sp.gdId === G.id && S.sp.live) abandon('choice');
  const w = G.pend && G.held && G.held.b === G.blk ? G.held : null;
  if (G.blk) gdBlockEnd(end, w ? w.ok : null, GD_HOLD, w ? 'done' : end);
  else gdFinish(!(G.pend && G.nextT === 'Finish lesson')); // the last task had just ended by itself
}

function gdOffer(kind) {
  const r = E.withOffer(G.steps, G.si, kind, gdSong());
  if (r.steps === G.steps) { toast('This is already the easiest step'); return; }
  G.steps = r.steps; G.si = r.si;
  gdStepOpen();
}

// What the song screen shows of the running sitting (lessonview.js), or null outside one. While the next step waits (pend) it is
// still the step that just ended.
export function gdInfo() {
  if (!gdOn() || !S.sp || S.sp.gdId !== G.id || !(G.blk || G.pend)) return null;
  const b = G.blk || G.blk0, s = (G.pend && G.was) || gdStep() || G.was;
  if (!b || !s) return null;
  const w = E.stepWords(b, s), held = G.pend ? Math.round(performance.now() - G.moveAt) : 0;
  return { title: w.title, goal: w.goal, mem: !G.pend && G.mem && !['break', 'flow', 'recall'].includes(s.mode) && !s.rt ? E.barsLabel(G.mem.from, G.mem.to).toLowerCase() : '', why: b.why, steps: G.steps, si: G.si, step: s, list: G.tries.map((t) => !!t.ok), tries: G.tries.length,
    pend: !!(G.pend && G.moveMs), hold: G.moveMs || 0, held: Math.min(held, G.moveMs || 0), nextT: G.nextT, say: G.say, sayOk: G.sayOk, easier: G.pend ? [] : E.easierOffers(s), offer: G.offer, timeUp: G.timeUp, paused: G.paused, n: G.n, of: G.of, breakClock: G.breakAt ? gdBreakClock() : '', msg: G.msg, msgOk: G.msgOk,
    listening: s.mode === 'listen' ? !!ST.listen : playing() && !!(S.sp.gflow && S.sp.gflow.play), again: G.more };
}

function gdPaint() {
  if (S.screen === 'song') paintSong();
}

// Minutes left of the sitting: { ms, none (no limit: ms = what was played) }
export const gdLeft = () => (!G ? null : G.minutes == null ? { ms: G.ms, none: true } : { ms: G.minutes * 60000 - G.ms });

// The sitting's own steps for the plan sheet: what is done, the one he is on with its parts, what is likely next.
export function gdPlan() {
  if (!gdOn()) return [];
  const cur = G.blk || G.blk0, nowT = (b) => E.gBlockLine(b);
  const rows = G.done.filter((d) => d !== cur).map((d) => ({ st: 'd', no: d.ok === false || d.end === 'skip', t: nowT(d).title, s: E.sitLine(d) }));
  if (G.blk) rows.push({ st: 'n', t: nowT(G.blk).title, s: G.blk.why || nowT(G.blk).sub, min: G.blk.kind === 'cold' ? '' : (G.blk.minutes || 1) + ' min', subs: G.steps.length > 1 ? G.steps.map((x, i) => ({ t: x.title, st: i < G.si && !x.nope ? 'd' : i === G.si ? 'n' : '' })) : null });
  try {
    const bl = E.guidePlan(gdCtx(G.song, G.guide0), { ...gdSit(), done: [...G.done, ...(G.blk ? [{ ...G.blk, ok: true, end: 'done' }] : [])] }).blocks;
    for (const b of bl) rows.push({ st: '', t: nowT(b).title, s: b.why || nowT(b).sub, min: (b.minutes || 1) + ' min' });
  } catch (err) { addLog('guide plan: ' + err.message); }
  return rows;
}

// A sitting he left with ‹ (or by the menu) waits here for Today: what it was and how much is left. null = none waits.
export function gdWaiting() {
  if (!gdOn() || G.sesRun) return null;
  const b = G.blk || G.blk0, s = gdSong();
  // the line and the list below it say the same: the steps that fit in what is left, their minutes add up to it
  const left = gdLeft(), all = gdPlan(), rows = [];
  let room = left.none ? Infinity : Math.max(1, Math.ceil(left.ms / 60000));
  for (const r of all) {
    const m = parseInt(r.min, 10);
    if (r.st || !Number.isFinite(m)) { rows.push(r); if (r.st === 'n' && m) { rows[rows.length - 1] = { ...r, min: Math.min(m, room) + ' min' }; room -= Math.min(m, room); } continue; }
    if (room <= 0) break;
    rows.push({ ...r, min: Math.min(m, room) + ' min' }); room -= Math.min(m, room);
  }
  const at = rows.findIndex((r) => r.st === 'n');
  return { song: s ? s.title.split(' (')[0] : '', title: b ? E.gBlockLine(b).title : '', n: at >= 0 ? at + 1 : rows.filter((r) => r.st === 'd').length, of: rows.length, left, rows };
}

export function gdAct(x, v) {
  const s = gdStep();
  switch (x) {
    case 'open': gdOpen(v); return;
    case 'mapbar': S.gdBar = +v; repaint(); return;
    case 'back': go(S.screen === 'guidedone' ? 'songs' : S.sp ? 'song' : 'songs'); return;
    case 'home': go(G && G.sesRun ? 'home' : 'songs'); return;
    case 'free': if (gdOn() && !G.sesRun) gdStop('choice', true); openSong(S.gdId, 0); return;
    case 'len': gdCfg().len = v === '' ? null : +v; saveCfg(); show(S.screen === 'home' ? 'home' : 'guide'); return;
    case 'type': gdCfg().type = v; saveCfg(); show('guide'); return;
    case 'start': if (v) { const type = SIT_TYPE[cfg.lesKind] || gdCfg().type; gdReady().then(() => gdStart(v, { minutes: gdCfg().len, type })); return; } // Today, the kind he picked there
      gdReady().then(() => gdStart(S.gdId, { minutes: gdCfg().len, type: gdCfg().type })); return; // no plan before the history is read
    case 'work': { const id = S.sp && S.sp.song.id, c = gdCfg(); if (id) gdReady().then(() => gdStart(id, { minutes: c.len, type: c.type === 'song' ? 'song' : 'normal', work: WORK_PLACES })); return; }
    case 'ten': gdReady().then(() => gdStart((S.gdDone && S.gdDone.song) || S.gdId, { minutes: +v || 10, type: (S.gdDone && S.gdDone.type) || gdCfg().type })); return;
    case 'retry': { // Try now: this one task again, then what the lesson had minutes for
      const g = S.gdDone, d = g && g.done[+v];
      if (!d) return;
      const { end, ok, tries, ms, t, atMin, left, note, whyNot, ...first } = d, m = g.minutes == null ? null : Math.max(5, Math.round(g.minutes - g.ms / 60000));
      gdReady().then(() => gdStart(g.song, { minutes: m, type: g.type, first }));
      return;
    }
    case 'resume': if (gdOn()) { if (G.pend && G.moveFn) { const fn = G.moveFn; clearTimeout(G.moveTm); G.moveFn = null; fn(); } else if (G.blk) gdStepOpen(); else { const nb = gdNextBlock(); if (nb) gdBlock(nb); else gdFinish(false); } } return;
    case 'finish': S.sheet = null; paintSheet(); gdStop('choice'); return;
  }
  if (!gdOn()) return;
  if (!['more', 'why', 'listen', 'flisten', 'add'].includes(x) && S.fsetup) plateSet('fsetup', false); // a choice in ⋯ This step closes it
  switch (x) {
    case 'more': plateSet('fsetup', true); paintSong(); return;
    case 'memory': gdMemory(true); return;
    case 'unmemory': gdMemory(false); return;
    case 'add': if (G.minutes != null) { G.minutes += +v; toast(`${v} minutes added`); } else toast('No limit: nothing to add'); paintSheet(); gdPaint(); return;
    case 'easier': { S.sheet = null; paintSheet(); const o = E.easierOffers(s); if (o.length) gdOffer(o[0]); else toast('This is already the easiest step'); return; }
    case 'skiprhythm': // 0.61.1: leave the Rhythm step as it is, no try counted, nothing marked learned
    case 'harder': S.sheet = null; paintSheet();
      if (x === 'harder' && s && s.once) { toast('One try is the hardest step here'); return; } // never passed without playing it (z19)
      if (S.sp && S.sp.live) abandon('switched');
      // leaving the last step with no clean try on it is not a passed block
      if (G.blk && G.si === G.steps.length - 1 && !E.cleanRow(G.tries)) gdBlockEnd('skip', null); else gdPass(true);
      return;
    case 'skip': S.sheet = null; paintSheet(); if (S.sp && S.sp.live) abandon('switched'); if (G.blk) gdBlockEnd('skip', null); return;
    case 'again': if (s && !s.once) { s.need = Math.max(s.need || 1, E.cleanRow(G.tries)) + 2; G.more = true; toast(`Two more clean tries here, ${s.need} in a row`); } else if (s) toast('This step is one try. Tap Next, then ⋯ again for more'); S.sheet = null; paintSheet(); gdPaint(); return;
    case 'why': { S.sheet = null; paintSheet(); let c = null; if (s && !['listen', 'understand', 'break'].includes(s.mode)) { try { c = whyCtx(); } catch (_) { c = null; } } if (c && c.id) whyClick(); else { S.sheet = 'gdwhy'; paintSheet(); } return; } // Listen / Understand explain themselves (audit P2-4: the explain layer read the song screen's Learn) // the explain layer of thread D first, the bars in words when it has nothing
    case 'offer': S.sheet = null; paintSheet(); if (S.sp && S.sp.live) abandon('switched'); gdOffer(v); return;
    case 'whole': gdWhole(); return;
    case 'nooffer': G.offer = null; gdPaint(); return;
    case 'got': stopListen(); gdPass(true); return;
    case 'listen': if (s && s.mode === 'listen') gdListen(); return;
    case 'flisten': gdFlowListen(); return;
    case 'fnext': if (G.pend && G.moveFn) { clearTimeout(G.moveTm); const fn = G.moveFn; G.moveFn = null; fn(); } return; // his tap on the copper button: now
    case 'breaktake': G.paused = true; G.breakAt = Date.now(); gdPaint(); return;
    case 'breakdone': G.paused = false; G.breakAt = 0; G.bms = 3 * 60000; gdBlockEnd('done', null); return;
    case 'breakskip': gdBlockEnd('skip', null); return;
  }
}

export function gdWhyInfo() {
  const s = gdStep(), song = gdSong(), b = G.blk || {};
  const from = s ? s.from : b.from, to = s ? s.to : b.to;
  let lines = [];
  try { lines = E.understandLines(song, from, to); } catch (err) { addLog('guide why: ' + err.message); }
  const how = { listen: 'Listen: the app plays these bars as written, both hands. Only listen and follow the notes; nothing is judged.', understand: 'Understand: what stays and what changes in these bars, so you know what to look for before you play them.', recall: 'From memory: the notes are hidden. Hint shows one note, and a run with a Hint does not count.', rhythm: 'In time: the line moves on the beat; play each note as the line reaches it.', flow: 'Flow: play at your own tempo. Nothing waits and nothing stops you; the pauses are shown under the notes after the pass.', perf: 'Play through: nothing waits and nothing helps; mistakes are noted, the music goes on.', notes: s && s.wait ? 'With the notes: the next note waits for the right key.' : 'With the notes: a wrong key is marked, the music moves on to the next note.' }[s ? s.mode : 'notes'] || '';
  return { title: G.blk ? E.stepWords(G.blk, s).title : E.barsLabel(from, to), why: b.why || '', lines: lines.length ? lines : ['These bars have nothing special: play them slowly with the notes first.'], how: s && s.mode === 'rhythm' && s.tempo ? how + ` Tempo ${Math.round((song.bpm * s.tempo) / 100)} bpm (${Math.round(s.tempo)} % of the written ${song.bpm}).` : how };
}

export function gdDoneInfo() {
  const g = S.gdDone;
  if (!g) return null;
  const s = findSong(g.song);
  // his minutes: 0.104.0 says how many of them were played, and goes on with the rest when the planner has something
  const min = Math.max(1, Math.round(g.ms / 60000)), rest = g.minutes == null ? 0 : Math.max(0, Math.min(Math.round(g.minutes - g.ms / 60000), g.minutes - min)); // never "1 of 15 min" with "15 minutes are left"
  let nx = '';
  try { const nb = E.guideNext(gdCtx(g.song), { minutes: rest >= 2 ? rest : 10, type: g.type, now: Date.now(), start: Date.now(), done: [] }); if (nb) nx = E.gBlockLine(nb).title; } catch (err) { addLog('guide: ' + err.message); }
  let changes = [], bars = [], sel = null, detail = null;
  try {
    const log = songLog(), start = g.t0 || Date.now();
    const ranges = g.done.filter((d) => d.kind !== 'break').map((d) => [d.from, d.to]);
    const before = E.guideContext(s, log.filter((e) => e && e.t < start), { now: Date.now(), tz: tzNow(), guide: g.guide0 || {}, lhm: (((((ST.data.lhm || {}).s || {})[g.song]) || {}).log || []).filter((e) => e && e.t < start) });
    const after = gdCtx(g.song);
    changes = E.sittingChanges(before, after, { ranges });
    const open = new Set();
    for (const [, r] of after.F.seams) if (r.hands === after.fin && r.state === 'open' && r.bar > 0) open.add(r.bar - 1);
    bars = gdBars(s, after, open);
    sel = gdSel(after); detail = gdDetail(s, after, sel);
  } catch (err) { addLog('guide summary: ' + err.message); }
  // one verdict per task: the last one, when a task came twice
  const rows = E.sitRows(g.done), all = g.done.map((d, i) => ({ d, i, t: rows[i].title, s: rows[i].sub, res: rows[i].res })).filter((x, i, a) => x.d.kind !== 'break' && !a.some((y, j) => j > i && y.t === x.t));
  const off = (x) => ['choice', 'skip', 'left'].includes(x.d.end), good = [], bad = [], open = [];
  for (const x of all) {
    if (off(x)) open.push({ t: x.t, s: x.d.end === 'skip' ? 'Skipped' : 'Not played to the end' });
    else if (x.d.ok === false) bad.push({ i: x.i, t: x.t, s: x.d.whyNot || (x.res === 'Not yet' ? 'No clean try yet. It comes back in a later lesson.' : x.res) });
    else good.push({ t: x.t, s: x.res === 'Clean' || x.res === 'Done' ? '' : x.res });
  }
  const left = nx && rest >= 2 ? rest : 0, n = good.length + bad.length;
  const line = [!n ? 'No step was finished.' : !good.length ? 'Not clean yet.' : bad.length ? `${good.length} of ${n} ${n === 1 ? 'task' : 'tasks'} clean.` : n === 1 ? 'The task is clean.' : n === 2 ? 'Both tasks clean.' : `All ${n} tasks clean.`,
    left ? `${left} minutes are left. Next: ${low(nx)}.` : nx ? `Next time: ${low(nx)}.` : 'Nothing more is due in this song now. Play it freely, or come back later.', 'Everything is saved.'].join(' ');
  return { title: s ? s.title.split(' (')[0] : 'The song', min, of: g.minutes, left, more: !!nx, line, good, bad, rest: open, changes: changes.filter((c) => { const m = c.mark !== 'ok' && /^Bar (\d+) into/.exec(c.title), b = m && +m[1]; return !b || !all.some((x) => x.d.ok === false && x.d.from < b && x.d.to >= b); }).map((c) => ({ t: c.title, s: c.sub, ok: c.mark === 'ok' ? true : undefined })), map: GV.songMap(bars, sel, detail) };
}
