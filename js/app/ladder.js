// js/app/ladder.js: Piece lesson ladder: listen, remind, new bars, from memory, join, from the start.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { $, S, allSongs, appEl, cfg, findSong, planSongs, saveCfg, saveData, toast } from './store.js';
import { SES_DRILLS, collectRun, genSession, planProg, runOver, runStart, runTally, sesBlockDone, sesGo, sesLen, sesRunDone, sesTm, stopActivity, syncSk, todayPlan, tzNow } from './today.js';
import { ST } from './state.js';
import { addLog, midi } from './hub.js';
import { paintSong } from './songpaint.js';
import { audio, startListen, stopListen, tone } from './listen.js';
import { offBlock, openSong, smode } from './songcore.js';
import { go, paintSheet, show } from './screens.js';
import { feelResume } from './byfeel.js';
import { nextTask } from './trainer.js';
import { readNext } from './readnotes.js';
import { rp2Next } from './readpiano.js';
import { G, gdForecast, gdStop } from './guided.js';

/* ---------- piece lesson ladder (0.26.0): listen, remind, new bars, from memory, join, from the start ----------
   The plan "Fix abrupt song block in lessons", approved by Viktor 2026-12-11 1:07 PM ET ("Да: лесенка в сессии +
   урок"): the piece block of a session (and Today's "Lesson: <piece>") runs a ladder (js/engine/ladder.js). piece.js
   judges what is learned; the ladder gives the order and the rules inside a step: two misses in a row from memory =
   one try with the notes, then from memory again; three misses with the notes = the worst bar or one hand until two
   clean; never other bars; 8 runs of a step without passing = From the start. No step-back or prerequisite sheets. */
const ladSong = (b) => allSongs().find((x) => x.id === b.p.song) || findSong(b.p.song);

export const ladBlock = () => { const ses = S.ses, b = ses.on && ses.blocks[ses.block]; return b && b.lad ? b : null; };

// The run of the ladder's current step: a song run of the block (listen = the song screen in Learn that plays the bars).
export function ladRunObj(b) {
  const L = b.lad.L, x = E.ladderRun(L, b.lad.st);
  if (!x) return null;
  // the rhythm of the bars on one key (0.30.0, a front lesson's rhythm part): a Rhythm patterns run of the piece's bar rhythm
  if (x.mode === 'key') return { type: 'pattern', pat: x.pat.id, p: x.pat, from: x.from, to: x.to, hands: x.hands, mode: 'key', lad: true, step: x.step, sub: '' };
  const r = { type: 'song', song: b.p.song, from: x.from, to: x.to, hands: x.hands, mode: x.mode === 'listen' ? 'notes' : E.SONG_MODE[x.mode] || 'notes', hide: !!x.hide, metro: x.mode === 'r', lad: true, step: x.step, sub: x.sub || '', ...(x.tempo ? { tempo: x.tempo } : {}), ...(x.mode === 'listen' ? { listen: true } : {}) };
  if (x.step === 'start' && !x.sub) {
    const song = ladSong(b), sr = song && E.startRange(song, planProg(), L);
    if (sr) {
      Object.assign(r, { from: sr.from, to: sr.to, mode: E.SONG_MODE[sr.mode], hide: true, hands: sr.mode === 'p' ? E.finalHands(song) : r.hands });
      const s = L.steps[b.lad.st.i];
      if (s) s.sub = E.ladBars(sr.from, sr.to) + (sr.mode === 'n' ? ' with the notes, names hidden' : sr.mode === 'p' ? ', without stops' : ''); // the card and the record name the bars it really plays
    }
  }
  return r;
}

// The next lesson of the piece (Keep going after a lesson ended).
export function ladNext(b) {
  const song = ladSong(b);
  try { return song ? E.pieceLesson(song, planProg(), { now: Date.now(), tzMin: tzNow(), pat: ST.data.pat || {} }) : null; } catch (err) { addLog('lesson: ' + err.message); return null; }
}

const sameRun = (a, c) => !!a && !!c && a.from === c.from && a.to === c.to && a.hands === c.hands && a.mode === c.mode && !!a.listen === !!c.listen && !!a.hide === !!c.hide;

// New results of a ladder run: the ladder moves (ladderAfter), the next run starts when it is another one.
export function ladMove(b, r, fresh) {
  const lad = b.lad, L = lad.L, song = ladSong(b);
  if (lad.st.end) return false;
  let out = null, passed = false;
  for (const f of fresh) {
    if (lad.st.end) break;
    out = E.ladderAfter(L, lad.st, { ok: !!f.ok, help: !!f.help }, song ? E.pieceFacts(song, planProg()) : null);
    lad.st = out.st;
    if (out.passed) { passed = true; if (S.ses.over && !lad.st.end) lad.st = E.ladderToStart(L, lad.st); } // over its minutes: after this step, From the start
  }
  if (!out) return false;
  const s = L.steps[lad.st.i];
  const was = L.steps[(lad.st.skipped || []).slice(-1)[0]];
  if (lad.st.many && was && was.max) { delete lad.st.many; toast(was.title + ': enough for today, it comes back next lesson'); }
  else if (lad.st.many) { delete lad.st.many; lad.tired = true; toast('Enough for today, next time from here · From the start'); }
  else if (out.toast) toast(out.toast);
  else if (passed && s) toast('Step done · next: ' + s.title + ', ' + s.sub);
  paintSesStrip();
  if (lad.st.end) { // the lesson is over: its last run stays on screen a moment
    lad.pend = true;
    clearTimeout(S.ses.moveTm);
    S.ses.moveTm = setTimeout(() => { lad.pend = false; if (S.ses.on && S.ses.blocks[S.ses.block] === b && !S.ses.wait && !ladGoOn(b)) ladDone(b); }, 1800);
    if (S.sp) paintSong();
    return true;
  }
  const nr = ladRunObj(b);
  if (!nr || sameRun(nr, r)) { if (S.sp) paintSong(); return false; } // the same bars again: the run restarts as it does
  collectRun(b);
  b.runs.splice(b.ri + 1, 0, nr);
  b.ri++; b.run = nr;
  lad.pend = true; // keys wait for the next run (sesHold)
  if (S.sp && S.sp.sesRun === r) paintSong();
  clearTimeout(S.ses.moveTm);
  S.ses.moveTm = setTimeout(() => { lad.pend = false; if (S.ses.on && S.ses.blocks[S.ses.block] === b && b.run === nr && !S.ses.wait && !S.sheet) runStart(nr); }, r.listen ? 300 : 1400);
  return true;
}

// A lesson that ended well before the block's planned minutes (2 min or more left): the next lesson of the piece
// starts by itself, as a teacher goes on to the next bars (at most 4 lessons in one block, never the same goal twice, none after "Enough for today").
const LAD_MORE_MS = 120000;

function ladGoOn(b) {
  const ses = S.ses, prev = b.lad.prev || [];
  if (ses.over || b.lad.tired || ses.bEnd - performance.now() < LAD_MORE_MS || prev.length >= 3) return false; // "Enough for today" ends the block
  const L = ladNext(b);
  if (!L || L.goal === b.lad.L.goal || prev.some((x) => x.L.goal === L.goal)) return false;
  b.lad = { L, st: E.ladderStart(), pend: false, prev: [...prev, b.lad] };
  const nr = ladRunObj(b);
  if (!nr) return false;
  collectRun(b);
  b.runs.push(nr); b.ri = b.runs.length - 1; b.run = nr;
  toast('Lesson done · next lesson: ' + L.goal.replace(/^Today: /, ''));
  paintSesStrip();
  runStart(nr);
  return true;
}

// The lesson ended with From the start: the session's last block ends the session, else the sheet between blocks.
function ladDone(b) {
  const ses = S.ses;
  b.closed = '';
  if (ses.block >= ses.blocks.length - 1) { collectRun(b); sesEnd(true); return; }
  sesBlockDone(false, 'tasks');
}

// Listen step: the song screen plays the bars at his tempo with the keys lit; it moves on when the playback ends.
export function ladListenGo(r, tries = 0) {
  const b = ladBlock();
  if (!b || b.run !== r) return;
  if (S.screen !== 'song' || !S.sp || S.sp.sesRun !== r || !ST.kb) { if (tries < 30) setTimeout(() => ladListenGo(r, tries + 1), 120); return; }
  startListen(() => ladListenEnd(r));
  paintSong();
}

function ladListenEnd(r) {
  const b = ladBlock();
  if (!b || b.run !== r || b.lad.pend) return;
  ladMove(b, r, [{ ok: true }]);
}

// Buttons of the Listen step: Play again / I remember · skip.
export function ladAct(x) {
  const b = ladBlock();
  if (x === 'back') { if (b && b.run && !b.lad.pend) { runStart(b.run); paintSesStrip(); } return; } // back to the step's bars (0.40.3)
  if (!b || !b.run || !b.run.listen) return;
  if (x === 'again') { startListen(() => ladListenEnd(b.run)); paintSong(); return; }
  if (x === 'skip') { stopListen(); ladMove(b, b.run, [{ ok: true }]); }
}

// What the song screen's ladder card shows (vSong x.ladder), or null outside a lesson run.
export function ladInfo() {
  const b = ladBlock();
  if (!b || !S.sp || !b.runs.includes(S.sp.sesRun)) return null;
  const L = b.lad.L, st = b.lad.st, s = L.steps[st.i] || L.steps[L.steps.length - 1], n = L.steps.indexOf(s) + 1;
  const sub = st.sub === 'notes' ? 'once with the notes' : st.sub === 'hard' && st.hard ? E.ladBars(st.hard.from, st.hard.to) + (st.hard.hands !== s.hands ? ', ' + ({ R: 'right hand', L: 'left hand', B: 'both hands' })[st.hard.hands] : '') + ' with the notes' : '';
  const warn = st.sub === 'notes' ? 'Two misses in a row from memory: one try with the notes, then from memory again. Same bars, nothing else changes.'
    : st.sub === 'hard' ? 'Three misses with the notes: this part alone until two clean in a row, then ' + E.ladBars(s.from, s.to) + ' again.'
      : S.ses.over && s.id !== 'start' ? 'Planned time is up: this step finishes, then From the start.' : '';
  const r = b.run || {};
  // 0.40.3: the screen went to other bars or another mode (the map, a result button, a phrase): the card says so and
  // offers the way back, so the step it names is never mistaken for the bars on screen (Viktor's screenshot 2026-12-13:
  // "2 · Review: bars 1–4" over bars 17–20)
  const P = S.sp, away = !st.end && !b.lad.pend && r.type === 'song' && offBlock(P);
  const off = away ? 'On screen: ' + E.ladBars(P.from, P.to).replace(/^B/, 'b') + (smode() === 'recall' ? ' from memory' : smode() === 'notes' ? ' with notes' : smode() === 'rhythm' ? ' in rhythm' : ', play-through') + ', not this step. Tries here do not move the lesson.' : '';
  return { off, rows: E.ladderRows(L, st), n, title: s.title + ': ' + (s.id === 'new' ? E.ladBars(s.from, s.to) + ' with notes' : s.id === 'join' ? E.ladBars(s.from, s.to) + ' in one go, from memory' : s.id === 'remind' && !st.warm && s.warm ? E.ladBars(s.from, s.to) : s.id === 'start' ? E.ladBars(r.from ?? s.from, r.to ?? s.to) : s.sub),
    sub, count: st.end ? 'Lesson done' : E.ladderCount(L, st), why: s.why, warn, listen: !!r.listen && !st.end, goal: L.goal, open: !!cfg.song.ladOpen, ctl: !!cfg.song.lesCtl };
}

// Early close: the minutes left go to the next block.
export function sesEarlyNext() {
  const ses = S.ses, b = ses.blocks[ses.block], nx = ses.blocks[ses.block + 1];
  if (nx && nx.p.part !== 'free') nx.bonus = (nx.bonus || 0) + Math.max(0, ses.bEnd - performance.now());
  b.closed = 'early';
  collectRun(b);
  stopActivity();
  ses.changes.push(...syncSk(true));
  sesStore(false);
  saveData();
  S.sheet = null; paintSheet();
  if (nx) sesGo(ses.block + 1); else sesEnd(true);
}

// "Skip this block" on the prerequisite sheet.
export function sesSkip() {
  const ses = S.ses, b = ses.blocks[ses.block];
  collectRun(b);
  stopActivity();
  ses.changes.push(...syncSk(true));
  sesStore(false);
  saveData();
  S.sheet = null; paintSheet();
  sesGo(ses.block + 1);
}

// A sheet from inside the block was closed without a change: the drill goes on (or its finished run moves on).
export function sesResume() {
  S.sheet = null; paintSheet();
  if (!S.ses.on || S.ses.wait) return;
  sesCarryOn();
}

// The drill a sheet interrupted picks up where it was (the sheet cleared its own timer to the next task); a run that
// had ended moves on to the next one.
export function sesCarryOn() {
  if (runOver()) { sesRunDone(); return; }
  if (S.screen === 'feel' && S.feel && S.feel.paused) feelResume();
  else if (S.screen === 'train' && S.round && (S.round.done || S.round.show)) nextTask();
  else if (S.screen === 'read' && S.read && (S.read.done || S.read.show)) readNext();
  else if (S.screen === 'readp' && S.rp2 && S.rp2.st === 'done') rp2Next();
}

// The record of the running session (history course 2: blocks, results), written after every block and at the end.
// Until the end it says done: false, so a reload or the app dropped in the background keeps what was played: in
// History, and in "done today" of the next plan. Returns { rec, gen, results }, or null when nothing was played yet.
export function sesStore(done) {
  const ses = S.ses, hist = ST.data.lessons || (ST.data.lessons = []);
  const results = ses.blocks.map((x, i) => (i > ses.block ? {} : { ms: Math.round(x.ms), n: x.n, ok: x.ok, ...(x.u ? { u: x.u } : {}), ...(x.closed ? { closed: x.closed } : {}) }));
  const at = hist.findIndex((x) => x && x.course === 2 && x.t === ses.t0);
  if (!results.some((r) => r.n || r.ms > 20000)) { if (at >= 0) hist.splice(at, 1); return null; }
  const gen = { ...ses.gen, t: ses.t0, parts: ses.blocks.map((x) => x.p) };
  const rec = E.sessionRecord(gen, results, Date.now());
  rec.done = !!done;
  rec.reached = ses.block + 1;
  rec.titles = ses.blocks.map((x) => x.title);
  // the piece lesson's ladder as it went (sesdone "Today's ladder", History)
  const lb = ses.blocks.find((x, i) => x.lad && i <= ses.block);
  const lrows = (x) => E.ladderRows(x.L, x.st).map((y) => ({ t: y.t, sub: y.sub, k: y.k === 'cur' && x.st.end ? 'done' : y.k }));
  if (lb) rec.ladder = { goal: lb.lad.L.goal, song: lb.p.song, rows: [...(lb.lad.prev || []), lb.lad].flatMap(lrows), done: !!lb.lad.st.end, lessons: (lb.lad.prev || []).length + 1 }; // lessons one after another in the block: all their steps
  if (at >= 0) hist[at] = rec; else hist.push(rec);
  return { rec, gen, results };
}

// The end of the session: its record with the three lines, and the summary.
export function sesEnd(done) {
  const ses = S.ses;
  if (!ses.on) return;
  if (G && !G.over && G.sesRun) { G.sesRun.ending = true; gdStop('choice', true); } // its piece block's sitting ends with it (0.52.0)
  const b = ses.blocks[ses.block];
  if (b) collectRun(b);
  stopActivity();
  ses.on = false;
  clearInterval(sesTm);
  clearTimeout(ses.moveTm);
  S.sheet = null;
  // "Slower" in a block was for this session: the tempo he set in Songs comes back (unless it was changed again since)
  for (const [k, v] of Object.entries(ses.tempo0 || {})) if (cfg.song.tempo[k] === v.set) { if (v.was === undefined) delete cfg.song.tempo[k]; else cfg.song.tempo[k] = v.was; }
  S.lenOnce = 0;
  const changes = [...ses.changes, ...syncSk(true)];
  const st = sesStore(done);
  ST.planCache = null;
  if (!st) { saveCfg(); saveData(); go('home'); return; } // ended before anything was played
  const { rec, gen, results } = st;
  let next = null;
  try { next = genSession(sesLen()); } catch (_) { /* summary without "next time" */ }
  const np = next && next.parts.find((p) => p.part === 'piece' && p.ladder), nf = np && gdForecast(np.song, np.min || 10, 'song');
  rec.sum = E.sessionSummary(gen, results, { changes, next, songs: planSongs(), opens: nf ? E.barsText(nf.from, nf.to) : null });
  rec.moved = E.movedLines(changes).map(({ id, text }) => ({ id, text }));
  cfg.sesDone = rec.t;
  saveCfg();
  saveData();
  S.sesDone = { rec, fresh: true };
  go('sesdone');
}

// The session strip again in place (the piece block moved on to another step while its run stays on screen).
export function paintSesStrip() {
  const el = appEl.querySelector('.ses2');
  if (!el || !S.ses.on) return;
  el.outerHTML = V.sesStrip(S.ses, S.screen === 'song' && S.sp ? S.sp.hands : null, { ladc: S.screen === 'song' && !!ladInfo() });
  paintSesTime();
}

export function paintSesTime() {
  const el = $('sesT');
  if (!el || !S.ses.on) return;
  const d = S.ses.bEnd - performance.now(), left = Math.max(0, d), over = S.ses.over || d < 0, x = over ? Math.max(0, -d) : left;
  // over the planned minutes (0.26.0): +m:ss in the warning colour, Next block / Finish lights up; nothing is cut off
  el.textContent = (over ? '+' : '') + Math.floor(x / 60000) + ':' + String(Math.floor(x / 1000) % 60).padStart(2, '0');
  el.classList.toggle('low', !over && left < 30000);
  el.classList.toggle('over', over);
  const nb = $('sesNext');
  if (nb) nb.classList.toggle('ring', over);
}

// One line about a block for the sheets: "5 of 6 first try", "2 of 3 runs clean".
export function sesLine(b) {
  const r = b.run, d = runTally(r);
  const n = b.n + (d ? d.n - (r.cn || 0) : 0), ok = b.ok + (d ? d.ok - (r.cok || 0) : 0);
  const song = r && r.type === 'song' && b.p.part !== 'cold';
  if (!n) return song || (r && (r.type === 'pattern' || r.type === 'rc')) ? 'No tries yet' : 'No answers yet';
  return ok + ' of ' + n + ' ' + E.unitText(song ? 'clean' : (d && d.u !== 'clean' && d.u) || b.u, n);
}

// Resume from Today: back to the drill screen of the running block, or the sheet between blocks.
export function sesResumeGo() {
  const ses = S.ses;
  if (ses.wait) { show('home'); S.sheet = 'lesnext'; paintSheet(); return; }
  const r = ses.blocks[ses.block].run, mine = (o) => o && o.sesRun === r && !o.finished;
  const scr = !r ? '' : r.type === 'round' && mine(S.round) ? 'train' : r.type === 'read' && mine(S.read) ? 'read' : r.type === 'feel' && mine(S.feel) ? 'feel' : r.type === 'song' && S.sp && S.sp.sesRun === r ? 'song'
    : r.type === 'beat' && S.beat && S.beat.sesRun === r && !S.beat.done ? 'beat' : r.type === 'pattern' && S.rr && S.rr.sesRun === r && !S.rr.done ? 'rhy' : r.type === 'rc' && S.rc && S.rc.sesRun === r ? 'rcx' : r.type === 'shift' && mine(S.sh) ? 'shift' : r.type === 'readp' && mine(S.rp2) ? 'readp' : r.type === 'sread' && mine(S.sri) ? 'srintro' : r.type === 'sread' && mine(S.sr) ? 'sread'
    : r.type === 'moves' && mine(S.mv) ? 'moves' : r.type === 'chfeel' && mine(S.cf) ? 'chfeel' : r.type === 'keys' && mine(S.kc) ? 'keys' : '';
  if (scr) go(scr); else if (r && runOver()) sesRunDone(); else if (r) runStart(r); else sesGo(ses.block);
}

// Outside a session: the piece's next step, or a skill's drill from the map.
export function pieceGo() {
  const c = E.pieceCard(todayPlan(), { songs: planSongs(), prog: planProg() });
  if (!c) { go('songs'); return; }
  const p = c.part;
  openSong(p.song, null, p.hands, { from: p.from, to: p.to, mode: E.SONG_MODE[p.mode] || 'notes', hide: !!p.hide, metro: p.mode === 'r' });
}

export function skillGo(id) {
  const s = E.skillOf(id), d = s && E.drillFor(s, SES_DRILLS);
  const runs = d ? E.drillRuns(s, d, { data: ST.data, songs: planSongs(), prog: ST.prog }) : [];
  S.sheet = null; paintSheet();
  if (!runs.length) { toast('Nothing in the app trains this yet'); return; }
  runStart(runs[0]);
}


/* warm-up library: Listen plays a pattern at 80 % of its tempo */
export function stopPreview() {
  if (!S.pv) return;
  S.pv.tms.forEach(clearTimeout);
  S.pv = null;
  if (ST.actx && ST.actx.state === 'running') { ST.actx.close(); ST.actx = null; }
}

export function preview(id) {
  const was = S.pv && S.pv.id;
  stopPreview();
  const s = allSongs().find((x) => x.id === id);
  if (s && was !== id) {
    const spb = 60 / (s.bpm * 0.8), viaMidi = !!(S.midi.outputId && S.midi.outputs.find((x) => x.id === S.midi.outputId && x.connected));
    let a0 = 0;
    try { a0 = audio().currentTime + 0.08; } catch (_) { if (!viaMidi) { toast('No sound output available'); return; } }
    const tms = [];
    for (const n of s.notes) {
      if (viaMidi) tms.push(setTimeout(() => midi.sendNote(n.m, n.d * spb * 950, 70), n.t * spb * 1000 + 80));
      else tone(n.m, a0 + n.t * spb, n.d * spb * 1.3, n.h === 'L' ? 0.14 : 0.18);
    }
    tms.push(setTimeout(() => { S.pv = null; if (S.screen === 'warmups') show('warmups'); }, E.songEnd(s) * spb * 1000 + 600));
    S.pv = { id, tms };
  }
  if (S.screen === 'warmups') show('warmups');
}
