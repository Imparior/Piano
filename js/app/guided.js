// js/app/guided.js: Guided learning.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as GV from '../guideview.js';
import { $, S, cfg, findSong, histKey, histReady, saveCfg, saveData, songLog, toast } from './store.js';
import { ST } from './state.js';
import { tzNow } from './today.js';
import { addLog } from './hub.js';
import { go, paintSheet, show } from './screens.js';
import { abandon, openSong, setTempo, tempoPct } from './songcore.js';
import { facetsOf, paintSong, songWords } from './songpaint.js';
import { audio, startListen, stopListen } from './listen.js';
import { rtAct } from './rtrainer.js';
import { repaint } from './update.js';
import { whyClick, whyCtx } from './explain.js';

/* ---------- Guided Learning (0.52.0, plan "Guided learning", thread E) ----------
   Viktor 2026-12-16 "Как советуешь. Запускай все": Start Learning replaces the Lesson button; three sitting types
   (Normal / Light / Song only); a wrong key waits only on the first passes of a new fragment and in Memory.
   One sitting = blocks planned one at a time by guide.js (guideNext), each played on the song screen as steps
   (guiderun.js blockSteps). A counted run of the step (a Hint run and a Restart count neither way, as in lessons) goes
   to stepAfter: pass = next step, end = next block, offer = one line with one tap. The clock counts only while the song
   screen of the sitting is open, the app is in front and nothing is paused. Every finished block goes to
   data.guide[songId] (guideRecord), so the next sitting of the day reads it. Today's piece block runs the same sitting
   (run type 'guide', the session's block minutes, type Song only). */
export let G = null;

let gdTm = 0;

const GD_HOLD = 1300;

const gdSong = () => (G ? findSong(G.song) : null);

export const gdOn = () => !!(G && !G.over);

const gdCfg = () => cfg.guide || (cfg.guide = { len: 30, type: 'normal' });

function gdCtx(id, guide) {
  const song = findSong(id);
  return E.guideContext(song, songLog(), { now: Date.now(), tz: tzNow(), guide: guide || ((ST.data.guide || {})[id]) || {}, lhm: ((((ST.data.lhm || {}).s || {})[id]) || {}).log, rt: ST.data.rt || {} }); // lhm: the left hand memory asks feed the memory measure (thread F); rt: the Rhythm Trainer's counters (Rhythm blocks, W3-F)
}

// The planner has a block for this piece now (a session's piece block runs a sitting only then).
export function gdCan(id, minutes) {
  try { return !!E.guideNext(gdCtx(id), { minutes, type: 'song', now: Date.now(), start: Date.now(), done: [] }); } catch (err) { addLog('guide: ' + err.message); return false; }
}

const gdSit = () => ({ minutes: G.minutes, type: G.type, start: Date.now() - G.ms, now: Date.now(), done: G.done });

// The first block Start Learning would play now, in words (the Songs card shows this one advice: audit P2-8).
export function gdNextLine(s) {
  try {
    const c = gdCfg(), b = E.guideNext(gdCtx(s.id), { minutes: c.len, type: c.type, now: Date.now(), start: Date.now(), done: [] });
    if (!b) return null;
    const L = E.gBlockLine(b);
    return { title: L.title + ' · ' + L.sub, why: b.why || '' };
  } catch (err) { addLog('guide: ' + err.message); return null; }
}

// What the planner would open now, for a line that promises it (Today's piece row and card, z30): the first block in
// words and bars. null = nothing to plan. Reading a piece's history takes a quarter of a second on a slow phone, and Home
// is painted often: the reading is kept until a try is added, a block is finished or a minute passes.
let fc = { key: '' };
export function gdForecast(id, minutes, type) {
  try {
    const now = Date.now(), key = [id, histKey(), JSON.stringify((ST.data.guide || {})[id] || {}).length, Math.floor(now / 60000)].join();
    if (fc.key !== key) fc = { key, ctx: gdCtx(id) };
    const b = E.guideNext(fc.ctx, { minutes, type, now, start: now, done: [] });
    if (!b) return null;
    const L = E.gBlockLine(b);
    return { from: b.from, to: b.to, title: L.title, sub: L.sub, why: L.why };
  } catch (err) { addLog('guide: ' + err.message); return null; }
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
  const live = gdOn() && G.song === s.id && !G.sesRun ? G : null;
  let rows = [], total = 0, forecast = false, empty = '';
  if (!live) {
    const p = E.guidePlan(ctx, { minutes: c.len, type: c.type, now: Date.now() });
    rows = E.guideRows(p); total = p.total; forecast = p.forecast;
    if (!rows.length) empty = c.type === 'light' ? 'Light plays only what you know, and nothing is known yet here. Pick Normal.' : 'Nothing is due right now: play freely, or come back later.';
  }
  const fin = ctx.fin, open = new Set();
  for (const [, r] of ctx.F.seams) if (r.hands === fin && r.state === 'open' && r.bar > 0) open.add(r.bar - 1);
  const bars = gdBars(s, ctx, open);
  const day = ((((ST.data.guide || {})[s.id] || {}).days) || {})[ctx.today];
  const dayBlocks = (day && day.blocks) || [];
  let prev = null;
  if (dayBlocks.length && !live) {
    const min = Math.round(dayBlocks.reduce((a, b) => a + (b.minutes || 0), 0));
    const clean = dayBlocks.filter((b) => b.ok && b.kind !== 'break').map((b) => E.gBlockLine(b).title.toLowerCase() + ' ' + E.barsLabel(b.from, b.to).toLowerCase());
    prev = { title: 'Another sitting today', text: `Earlier today: ${dayBlocks.length} ${dayBlocks.length === 1 ? 'block' : 'blocks'}, ${min} min${clean.length ? '; clean: ' + clean.slice(0, 3).join(', ') : ''}. What went clean within the hour is not asked again.` };
  }
  const sel = gdSel(ctx);
  const detail = gdDetail(s, ctx, sel);
  return { title: s.title, bars, sel, detail, len: c.len, type: c.type, rows, total, forecast, prev, empty, live: live ? { clock: GV.sitClock(G), now: G.blk ? E.gBlockLine(G.blk).title + ' · ' + E.barsLabel(G.blk.from, G.blk.to) : '' } : null };
}

// Start a sitting. o = { minutes, type, sesRun } (a session's piece block passes its own).
export function gdStart(id, o = {}) {
  const s = findSong(id);
  if (!s) return false;
  if (gdOn()) gdStop('choice', true);
  const guide0 = JSON.parse(JSON.stringify(((ST.data.guide || {})[id]) || {}));
  S.gdBar = null;
  G = { id: Date.now(), t0: Date.now(), song: id, tempo0: tempoPct(s), minutes: o.minutes === undefined ? 30 : o.minutes, type: o.type || 'normal', ms: 0, last: performance.now(), done: [], guide0, sesRun: o.sesRun || null, n: 0, of: 0, over: false, paused: false };
  if (G.sesRun) G.sesRun.tally = { n: 0, ok: 0, u: 'clean' };
  try { G.of = E.guidePlan(gdCtx(id, guide0), { minutes: G.minutes, type: G.type, now: Date.now() }).blocks.length; } catch (err) { addLog('guide: ' + err.message); }
  clearInterval(gdTm);
  gdTm = setInterval(gdTick, 500);
  const b = gdNextBlock();
  if (!b) { G.over = true; clearInterval(gdTm); toast('Nothing to plan right now · play freely'); if (!G.sesRun) openSong(id, 0); return false; }
  gdBlock(b);
  return true;
}

function gdNextBlock() {
  try { return E.guideNext(gdCtx(G.song, G.guide0), gdSit()); } catch (err) { addLog('guide: ' + err.message); return null; }
}

function gdBlock(b) {
  const song = gdSong();
  G.blk = b; G.n++; G.steps = E.blockSteps(b, song); G.si = 0; G.tries = []; G.btries = []; G.bms = 0; G.more = false; G.offer = null; G.note = null; G.timeUp = false; G.paused = false;
  if (G.n > G.of) G.of = G.n;
  gdStepOpen();
}

const gdStep = () => (G && G.steps ? G.steps[G.si] : null);

// Opens the song screen for the current step (a break or Understand keeps the bars of the block on screen).
function gdStepOpen() {
  const s = gdStep(), song = gdSong();
  if (!s || !song) return;
  G.pend = false; G.tries = []; G.offer = null; G.note = null; G.timeUp = false;
  const mode = ['notes', 'recall', 'rhythm', 'perf'].includes(s.mode) ? s.mode : 'notes';
  // the tempo of a step: Rhythm "in time" at his start tempo (85 % of his own on these bars, tempo.js; was 60 % of the written
  // = 50.4 bpm, audit F1) or the tempo block's own; every other step plays at his own tempo, and it is his again when the
  // sitting ends (audit P2-1, P1-3)
  const want = mode === 'rhythm' ? (s.tempo || E.startPct(songLog(), song, s.from, s.to, E.bars(song)).pct) : G.tempo0;
  if (want && tempoPct(song) !== want) { setTempo(song, want); saveCfg(); }
  openSong(song.id, null, s.hands, { from: s.from, to: s.to, mode, hide: false, metro: mode === 'rhythm', win: s.win || null, wait: !!s.wait, ...(s.rt ? { rtst: s.rt } : {}) }); // Keep going: the clock never stops (W1 B); a Rhythm block's Listen / Tap steps open on the trainer's own stage (W3-F)
  const P = S.sp;
  if (!P) return;
  if (s.rt === 'listen') P.rtOnce = true; // Listen plays the bars through once, the step is done when it ends
  P.gdId = G.id; P.gd = G.blk.kind; P.gstage = mode === 'notes' ? s.stage || 'practice' : null;
  if (G.sesRun) P.sesRun = G.sesRun;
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
  const c = $('gdclock');
  if (c) c.textContent = GV.sitClock(G);
  if (here) gdWatch();
}

const gdBreakClock = () => { const ms = Math.max(0, 3 * 60000 - (Date.now() - G.breakAt)), s = Math.ceil(ms / 1000); return ms ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' left' : 'time to go on'; };

// New counted runs of the step's song screen (as sesWatch reads a lesson run: Restart and Hint runs count neither way).
function gdWatch() {
  const P = S.sp, s = gdStep();
  if (!P || !s || G.pend || G.paused || (s.rt && s.rt !== 'guided') || ['listen', 'understand', 'break'].includes(s.mode)) { if (P && s) { G.seen = (P.runs || 0) - G.r0; G.okSeen = (P.cleans || 0) - G.c0; } return; }
  const runs = (P.runs || 0) - G.r0;
  const fresh = [];
  for (let k = G.seen; k < runs; k++) {
    const e = (P.rlog || [])[G.r0 + k] || {};
    const okNow = (P.cleans || 0) - G.c0;
    if (e.ab || e.help) { G.okSeen = okNow; continue; }
    // other bars than the step's (0.62.3: moved by hand in Setup) count for nothing here; the step stays what the card says
    if (e.e && e.e.range && e.e.range !== s.from + '-' + s.to && !s.seam && !s.win) { G.okSeen = okNow; continue; }
    let ok = okNow > G.okSeen, note = '';
    const cleanRun = ok;
    G.okSeen = okNow;
    // a seam step: a clean run that stopped at the seam (or stumbled on its first step) does not count (audit P1-1)
    if (ok && s.seam != null && e.e) {
      let c = null;
      try { c = E.runCrossing(e.e, gdSong(), s.seam); } catch (err) { addLog('guide seam: ' + err.message); }
      if (c && c.ok === false) { ok = false; note = `Your last run was clean, but it did not count for this step: ` + (c.hold ? `the eye was held at bar ${s.seam + 1}` : c.stop ? `a pause before bar ${s.seam + 1}` : `a wrong first key at bar ${s.seam + 1}`) + '. Play across it without stopping.'; toast(c.stop ? `A stop before bar ${s.seam + 1} · not counted: play across it without a pause` : `Bar ${s.seam + 1} did not start clean · play across it again`); }
    }
    fresh.push({ ok, note, cleanRun });
  }
  G.seen = runs; G.okSeen = (P.cleans || 0) - G.c0;
  for (const f of fresh) { if (G.pend || G.over) break; gdTry(f.ok, f.note, f.cleanRun); }
}

function gdTry(ok, note = '', cleanRun = false) {
  const s = gdStep();
  G.note = note || null;
  G.tries.push({ ok, nc: !!note && cleanRun }); G.btries.push({ ok });
  if (G.sesRun) { G.sesRun.tally.n++; if (ok) G.sesRun.tally.ok++; }
  const r = E.stepAfter(G.blk, s, G.tries, { elapsedMin: G.bms / 60000, more: G.more, btries: G.btries });
  if (r.act === 'pass') { gdPass(); return; }
  if (r.act === 'end') { gdBlockEnd(r.why === 'time' ? 'time' : 'done', r.ok); return; }
  if (r.act === 'offer') G.offer = r.offers;
  G.timeUp = !!r.timeUp;
  gdPaint();
}

// The step is done: the next one opens after the run's result was on screen a moment.
function gdPass(manual = false) {
  G.si++;
  G.offer = null; G.note = null;
  if (G.si >= G.steps.length) { gdBlockEnd('done', true); return; }
  const n = gdStep();
  toast('Step done · next: ' + n.title);
  gdMove(() => gdStepOpen(), manual ? 0 : GD_HOLD);
}

function gdMove(fn, ms) {
  G.pend = true;
  gdPaint();
  clearTimeout(G.moveTm);
  const id = G.id;
  G.moveTm = setTimeout(() => { if (G && G.id === id && !G.over) fn(); }, ms);
}

// A block ends: stored for the day (guideRecord), then the planner picks the next one.
function gdBlockEnd(end, ok) {
  const song = gdSong(), b = G.blk;
  if (!b || !song) return;
  const minutes = Math.round((G.bms / 60000) * 10) / 10;
  // time up: the end screen names the steps not passed (they come back in a later sitting)
  const left = end === 'time' ? G.steps.slice(G.si).filter((s) => !['listen', 'understand'].includes(s.mode)).map((s) => s.title) : null;
  G.done.push({ ...b, end, ok, tries: G.btries.length, ms: G.bms, t: Date.now(), atMin: Math.round(G.ms / 60000), ...(left ? { left } : {}) });
  ST.data.guide = ST.data.guide || {};
  ST.data.guide[song.id] = E.guideRecord(ST.data.guide[song.id], b, { end, ok, tries: G.btries.length, minutes }, Date.now(), tzNow());
  saveData();
  G.blk = null;
  if (end === 'choice') { gdFinish(true); return; }
  const nb = gdNextBlock();
  const hold = end === 'done' || end === 'time' ? GD_HOLD : 0;
  if (!nb) { gdMove(() => gdFinish(false), hold); return; }
  toast((end === 'skip' ? 'Skipped' : end === 'time' ? 'Time is up' : 'Block done') + ' · next: ' + E.gBlockLine(nb).title);
  gdMove(() => gdBlock(nb), hold);
}

// His own tempo of the piece back (a Rhythm step sets its own).
function gdTempoBack() {
  const song = gdSong();
  if (song && G.tempo0 && tempoPct(song) !== G.tempo0) { setTempo(song, G.tempo0); saveCfg(); }
}

function gdFinish(byChoice) {
  if (!G) return;
  G.over = true; G.ended = !!byChoice; G.endT = Date.now();
  gdTempoBack();
  clearInterval(gdTm); clearTimeout(G.moveTm);
  if (S.sp && S.sp.gdId === G.id) { S.sp.gdId = null; S.sp.gd = null; S.sp.gstage = null; }
  if (S.sheet === 'gdmore' || S.sheet === 'gdwhy') S.sheet = null;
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
  if (G.blk) gdBlockEnd(end, null);
  else gdFinish(true);
}

function gdOffer(kind) {
  const r = E.withOffer(G.steps, G.si, kind);
  if (r.steps === G.steps) { toast('This is already the easiest step'); return; }
  G.steps = r.steps; G.si = r.si;
  toast(E.OFFER_TITLE[kind] + ': ' + gdStep().sub);
  gdStepOpen();
}

// What the song screen's sitting card shows, or null outside a sitting.
export function gdInfo() {
  if (!gdOn() || !S.sp || S.sp.gdId !== G.id || !G.blk) return null;
  const s = gdStep(), L = E.gBlockLine(G.blk);
  return { title: L.title, bars: G.blk.kind === 'seam' ? L.sub : E.barsLabel(G.blk.from, G.blk.to), why: G.blk.why, steps: G.steps, si: G.si, step: s, row: E.cleanRow(G.tries), note: G.note || '', nc: G.tries.slice(-3).some((t) => t.nc), offer: G.offer, timeUp: G.timeUp, paused: G.paused, n: G.n, of: G.of, breakClock: G.breakAt ? gdBreakClock() : '' };
}

function gdPaint() {
  if (S.screen === 'song') paintSong();
  if (S.sheet === 'gdmore') paintSheet();
}

export function gdAct(x, v) {
  const s = gdStep();
  switch (x) {
    case 'open': gdOpen(v); return;
    case 'mapbar': S.gdBar = +v; repaint(); return;
    case 'back': go(S.screen === 'guidedone' ? 'songs' : S.sp ? 'song' : 'songs'); return;
    case 'home': go(G && G.sesRun ? 'home' : 'songs'); return;
    case 'free': if (gdOn() && !G.sesRun) gdStop('choice', true); openSong(S.gdId, 0); return;
    case 'len': gdCfg().len = v === '' ? null : +v; saveCfg(); show('guide'); return;
    case 'type': gdCfg().type = v; saveCfg(); show('guide'); return;
    case 'start': histReady.then(() => gdStart(S.gdId, { minutes: gdCfg().len, type: gdCfg().type })); return; // no plan before the history is read
    case 'ten': histReady.then(() => gdStart((S.gdDone && S.gdDone.song) || S.gdId, { minutes: 10, type: gdCfg().type })); return;
    case 'resume': if (gdOn()) { if (G.blk) gdStepOpen(); else { const nb = gdNextBlock(); if (nb) gdBlock(nb); else gdFinish(false); } } return;
    case 'finish': S.sheet = null; paintSheet(); gdStop('choice'); return;
  }
  if (!gdOn()) return;
  switch (x) {
    case 'more': S.sheet = 'gdmore'; paintSheet(); return;
    case 'pause': G.paused = !G.paused; if (G.paused && S.sp && S.sp.live) abandon('stopped'); S.sheet = null; paintSheet(); gdPaint(); return;
    case 'add': if (G.minutes != null) { G.minutes += +v; toast(`+${v} min · ${G.minutes} min now`); } else toast('No limit: nothing to add'); S.sheet = null; paintSheet(); gdPaint(); return;
    case 'easier': { S.sheet = null; paintSheet(); const o = E.easierOffers(s); if (o.length) gdOffer(o[0]); else toast('This is already the easiest step'); return; }
    case 'skiprhythm': // 0.61.1: leave the Rhythm step as it is, no try counted, nothing marked learned
    case 'harder': S.sheet = null; paintSheet();
      if (x === 'harder' && s && s.once) { toast('One try is the hardest step here'); return; } // never passed without playing it (z19)
      if (S.sp && S.sp.live) abandon('switched');
      // leaving the last step with no clean try on it is not a passed block
      if (G.blk && G.si === G.steps.length - 1 && !E.cleanRow(G.tries)) gdBlockEnd('skip', null); else gdPass(true);
      return;
    case 'skip': S.sheet = null; paintSheet(); if (S.sp && S.sp.live) abandon('switched'); if (G.blk) gdBlockEnd('skip', null); return;
    case 'again': if (s && !s.once) { s.need = Math.max(s.need || 1, E.cleanRow(G.tries)) + 2; G.more = true; toast(`Two more clean runs here · ${s.need} in a row`); } S.sheet = null; paintSheet(); gdPaint(); return;
    case 'why': { S.sheet = null; paintSheet(); let c = null; if (s && !['listen', 'understand', 'break'].includes(s.mode)) { try { c = whyCtx(); } catch (_) { c = null; } } if (c && c.id) whyClick(); else { S.sheet = 'gdwhy'; paintSheet(); } return; } // Listen / Understand explain themselves (audit P2-4: the explain layer read the song screen's Learn) // the explain layer of thread D first, the bars in words when it has nothing
    case 'offer': gdOffer(v); return;
    case 'nooffer': G.offer = null; gdPaint(); return;
    case 'got': stopListen(); gdPass(true); return;
    case 'listen': if (s && s.mode === 'listen') gdListen(); return;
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
  const how = { listen: 'Listen: the app plays these bars as written, both hands. Only listen and follow the notes; nothing is judged.', understand: 'Understand: what stays and what changes in these bars, so you know what to look for before you play them.', recall: 'From memory: the notes are hidden. Hint shows one note, and a run with a Hint does not count.', rhythm: 'In time: the line moves on the beat; play each note as the line reaches it.', perf: 'Play through: nothing waits and nothing helps; mistakes are noted, the music goes on.', notes: s && s.wait ? 'With the notes: the next note waits for the right key.' : 'With the notes: a wrong key is marked, the music moves on to the next note.' }[s ? s.mode : 'notes'] || '';
  return { title: (s ? s.title + ' · ' : '') + E.barsLabel(from, to), why: b.why || '', lines: lines.length ? lines : ['These bars have nothing special: play them slowly with the notes first.'], how: s && s.mode === 'rhythm' && s.tempo ? how + ` Tempo ${Math.round((song.bpm * s.tempo) / 100)} bpm (${Math.round(s.tempo)} % of the written ${song.bpm}).` : how };
}

export function gdDoneInfo() {
  const g = S.gdDone;
  if (!g) return null;
  const s = findSong(g.song);
  let next = '';
  try { const nb = E.guideNext(gdCtx(g.song), { minutes: 30, type: g.type, now: Date.now(), start: Date.now(), done: [] }); if (nb) { const L = E.gBlockLine(nb); next = L.title + ': ' + L.sub.toLowerCase(); } } catch (err) { addLog('guide: ' + err.message); }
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
  return { title: s ? s.title : 'Sitting', min: Math.max(1, Math.round(g.ms / 60000)), rows: E.sitRows(g.done), changes, bars, sel, detail, next, ended: !!g.ended };
}
