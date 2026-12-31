// js/app/songrun.js: Song runs: start, finish, after-run results and the lesson hooks.. Split out of js/app.js (0.60.1), no behaviour change.
import * as TR from './transport.js';
import * as E from '../engine/index.js';
import * as SV from '../songview.js';
import { $, S, cfg, held, saveCfg, saveProg } from './store.js';
import { MODE_CODE, PV, SC, abandon, beatMsOf, fadeId, finH, flowOn, memLine, offBlock, pidOf, sbars, scored, setTempo, smode, tempoPct, timed } from './songcore.js';
import { cal, calKey, stageNow, stagePickOf } from './songact.js';
import { fmtKey, fmtOn } from './metrosheet.js';
import { eyeOff, eyeRowsOf } from './eye.js';
import { ST } from './state.js';
import { metro, metroOn, startListen, stopListen } from './listen.js';
import { appStep, joinAfter, joinReset } from './joinhands.js';
import { breakFeed, pm, touch } from './hub.js';
import { G, gdWork } from './guided.js';
import { rhythmKey, tempoShow } from './rhythmmode.js';
import { rtKey, rtOwns, rtStop } from './rtrainer.js';
import { drillTurn, learnRes, paintSong } from './songpaint.js';
import { wkMake, wrongLearnText } from './wrongkey.js';
import { chordNudgeSong, lhBase, patLearned, pedalPd, pedalRows, pedalSeed } from './accomp.js';
import { inSes, runStart, sesBlockDone, tzNow } from './today.js';
import { ladBlock, paintSesStrip } from './ladder.js';
import { rtTag, rtWin } from './rtstage.js';
import { flowKey, flowReady } from './flowmode.js';
import { tryOff, tryOn } from './tries.js';

export const runRes = (P) => ({ ...rtTag(P), ctx: P.o && P.o.wait ? 'wait' : 'on', ...(P.win ? { win: P.win } : {}), ...(P.join ? { join: P.join } : {}), ...(inSes(P) || !scored(P.song) ? {} : { stage: stageNow(P) }), hands: P.hands, mode: smode(), src: inSes(P) ? 'lesson' : P.gd ? 'guide' : 'free', ...(P.gd ? { g: P.gd } : {}), ...(P.lo && P.lo.length ? { lo: P.lo } : {}), hide: !!SC().hide, metro: !!SC().metro, loop: !!P.loop, ...(P.drill ? { drill: { bar: P.drill.spot.bar, lv: P.drill.lv, spot: P.drill.spot.kind } } : {}), ...(P.off ? { off: 1 } : {}), ...(smode() === 'recall' && P.help ? { hint: 1 } : {}), ...(smode() === 'recall' && (fadeId() !== 'off' || P.mst) ? { mem: { fade: fadeId(), ...(P.mst ? { start: P.mst.k, bar: P.mst.bar } : {}) } } : {}), ...(timed() && P.lat ? { lat: P.lat } : {}), tempo: tempoPct(P.song), bpm: Math.round((P.song.bpm * tempoPct(P.song)) / 10) / 10, solidStreak: cfg.song.solid, keys: P.keys, ...eyeSeal(P), ...(P.pm ? { pm: { rtt: P.pmRtt, snap: P.snap ?? null } } : {}) });


// keepPm: the next Rhythm run starts right away (Start, a bar loop), so the piano's metronome may keep going
// Called when a run is stored: the open hold is closed and the letters go (a run's end releases the eye), the rows of the
// run go into it, also when it was broken off. names 'on' = the letters stayed on (0.99.0), 'hold' = only by the hold;
// hints [] = no hold in this run.
function eyeSeal(P) {
  eyeOff(true, true);
  ST.dirty = true;
  return { names: cfg.song.letters || P.sawLetters ? 'on' : 'hold', hints: eyeRowsOf(P) };
}

export function startRun(keepPm, skip) {
  const P = S.sp;
  if (P.leadRun) stopListen(); // Restart in the middle of a lead-in: the old window comes back before the new start is picked
  rtStop(true); // a trainer job (Listen / See / Tap, 0.67.0) ends with the screen it was started on
  abandon('restarted');
  clearTimeout(P.tm);
  if (P.pm && !keepPm) { P.pm = false; pm.stop(); }
  if (P.job) { TR.stop(P.job); P.job = null; } // the run's clock (0.64.0)
  if (P.mst) { P.win = P.mst.base; P.mst = null; } // a start in the middle ends with its run
  if (P.rtw) { P.win = P.rtw.base; P.rtw = null; } // so does a count-in from a bar after a Learning stop (W2-E)
  memStart(P);
  rtWin(P);
  P.win = E.clipWin(P.win, P.from, P.to, sbars()); // Performance may have moved the bars (perfRange): a window that no longer fits goes
  P.notes = E.winNotes(E.sliceNotes(P.song, P.from, P.to, P.hands), P.win);
  P.steps = E.steps(P.notes);
  joinReset(P);
  P.m.startTask({ steps: P.steps.length ? P.steps.map((x) => ({ ids: x.ids, exact: true })) : [{ ids: [], exact: true }] }, [...held.keys()].filter((k) => k !== skip));
  P.off = offBlock(P);
  clearTimeout(P.cnt);
  Object.assign(P, { ped: [], chg: null, eN: 0, eIdx: -1, st: new Map(), rs: 'idle', T: null, click: null, gr: null, job: null, cinEnd: null, kq: null, goNext: false, idx: 0, errs: 0, missed: [], t0: 0, eyeRows: [], sawLetters: false, keys: [], lo: [], wr: [], down: new Map(), extra: new Set(), wrongT: null, wrongM: null, wrongH: null, wrongN: null, wk: null, wkSel: 0, lrev: false, live: false, bad: new Set(), hint: -1, help: false, rev: false, snap: null, lat: 0, fbc: P.fbc === 'ok' ? 'ok' : '', fb: P.steps.length ? (P.fbc === 'ok' ? P.fb : '') : 'No ' + SV.HAND_LABEL[P.hands] + ' notes in these bars' });
  if (!timed()) { P.res = ''; pedalSeed(P); }
  // Recall: Listen played while the review of the last run was up, so this run is help as well (0.23.0)
  if (P.heard && smode() === 'recall' && P.steps.length) { P.help = true; P.fb = 'Listen counts as help: this try is kept but does not count.'; P.fbc = 'warn'; }
  if (P.heard && smode() === 'recall') P.hinted = true;
  P.heard = false;
  // Recall with notes on the screen is practice, not memory (thread F): kept with hint 1
  P.fh = smode() === 'recall' && E.fadeShowsNotes(fadeId()) && P.steps.length > 0;
  if (P.fh) P.help = true;
  ST.dirty = true;
  if (flowOn()) flowReady(P);
  if (P.mst) memIntro(P);
}


// A start in the middle (thread F): Recall from a bar of the range to its end. Only in free practice: a lesson block, a loop,
// a drill, Join hands and a beat window of a caller keep their own bars. The run is a window run (logged only).
function memStart(P) {
  P.hinted = false;
  const rs = SC().rstart;
  if (flowOn() || smode() !== 'recall' || (rs !== 'random' && rs !== 'lead') || inSes(P) || P.loop || P.drill || P.join || P.win || P.o) return; // P.o: a lesson or Guided Learning block brings its own bars
  const bar = E.pickStart(P.song, sbars(), P.from, P.to, P.hands, Math.random, P.mstPrev);
  if (bar == null) return;
  P.mstPrev = bar;
  P.mst = { k: rs, bar, base: null };
  P.win = E.startWin(sbars(), P.from, P.to, bar);
}

function memIntro(P) {
  const b = P.mst.bar;
  P.fb = P.mst.k === 'lead' && E.leadWin(sbars(), P.from, b) ? `The app plays bar ${b} first. Then you go on from bar ${b + 1}, from memory.` : `Start from bar ${b + 1}: play on to the end of ${SV.barsText(P.from, P.to).toLowerCase()}, from memory.`;
  P.fbc = '';
  if (P.mst.k === 'lead' && !ST.listen) leadIn(P);
}

// The lead-in: the app plays the bar before the start (the window moves back to it for the playhead), then the run waits for his first key.
function leadIn(P) {
  const w = E.leadWin(sbars(), P.from, P.mst.bar);
  if (!w) return;
  const run = P.win;
  P.leadRun = run;
  P.win = w;
  startListen(() => ST.dirty = true);
  if (!ST.listen) { P.win = run; P.leadRun = null; } // nothing to play, or no sound
}

// What the Help / Start controls say now, without drawing the screen again (a try just moved the level)
export function memSync() {
  const f = fadeId();
  document.querySelectorAll('#fadeSeg button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === f));
  const ln = $('memln'); if (ln) ln.textContent = memLine();
  const vs = $('viewSeg'); if (vs) vs.hidden = f !== 'off' && smode() === 'recall';
  ST.dirty = true;
}


export const stepNames = (st) => {
  const s = S.sp.song;
  // Chord names view (0.20.0): the left hand's chord is named, not its keys
  if (s.base && cfg.song.lhv === 'chords' && st.notes.filter((n) => n.h === 'L').length > 1) { const c = E.segAt(E.harmSegs(s), st.t); return [...st.notes.filter((n) => n.h === 'R').map((n) => E.songLabel(s, n.m)), (c ? c.c : 'the chord') + ' (left hand)'].join(' + '); }
  return st.notes.map((n) => E.songLabel(s, n.m)).join(' + ');
};

export const nm = (m) => E.songLabel(S.sp.song, m);

export const FINGER = ['', 'thumb', 'index finger', 'middle finger', 'ring finger', 'little finger'];


// In a session a key does not start the next run when the block is about to move on by itself: its time is up, the runs
// it asked for are played, or (the piece block) two clean runs in a row open the next step. The idle restart stays.
function sesHold(P) {
  if (P.gdId && G && P.gdId === G.id) return !!G.pend || !!G.over; // Guided Learning: keys wait while its next step opens
  const ses = S.ses;
  if (!inSes(P) || ses.wait) return false; // a paused lesson and between blocks the song screen is his own (runs are logged off the block)
  const b = ses.blocks[ses.block], r = P.sesRun;
  if (b && b.lad) return !!b.lad.pend || !!b.lad.st.end; // a lesson: keys wait while the next step opens (ladMove)
  if (ses.over) return true;
  if (!r || !b || b.run !== r) return false;
  if (r.max && (P.runs || 0) - (r.r0 || 0) >= r.max) return true;
  const last = P.recent.slice(-2);
  return b.p.part === 'piece' && last.length === 2 && last.every((x) => x.ok);
}


// 0.71.0 (one slip must not break the run): the matcher closed the steps the player has left. Their notes nobody played stay
// red like a wrong key's note and go into the run as `lo`; the app's hand and the Hint move on with him.
function leftOut(P, L) {
  for (const x of L.miss) {
    const st = P.steps[x.index], ns = st.notes.filter((n) => x.ids.includes(n.m));
    ns.forEach((n) => P.bad.add(n));
    if (L.errs) P.missed.push(...ns.map((n) => n.m));
    P.lo.push([st.t, x.ids, L.errs]);
  }
  P.errs += L.errs;
  for (let i = L.from; i < L.to; i++) appStep(P, i);
  P.idx = L.to;
  if (P.hint >= 0 && P.hint < P.idx) P.hint = -1;
  P.wrongT = null; P.wrongM = null; P.wrongH = null; P.wrongN = null;
}

const leftText = (L) => {
  const one = L.miss.reduce((a, x) => a + x.ids.length, 0) === 1;
  return (one ? 'One note was left out' : 'Notes were left out') + (smode() === 'recall' ? '. Play on; the list after the try shows ' + (one ? 'it.' : 'them.') : ' (red). Play on.');
};

// the note a wrong key was put on is played after all: the wrong key belongs to the chord's other note
function wrongMoved(P, st, mv) {
  const from = st.notes.find((n) => n.m === mv.from), to = st.notes.find((n) => n.m === mv.to);
  if (!from || !to) return;
  P.bad.delete(from); P.bad.add(to);
  for (const w of P.wr) if (w.note === from) { w.note = to; w.miss = mv.to; }
  const i = P.missed.lastIndexOf(mv.from);
  if (i >= 0) P.missed[i] = mv.to;
  if (P.wrongN === from) { P.wrongN = to; P.wrongH = to.h; }
}

// 0.71.1 (going back after a slip): the player plays an earlier part again, and the keys judged against the step that waits
// were no mistakes. Their rows count for nothing (2), as the rest of the way back does; the red goes.
function takeBack(P, list) {
  for (const u of list) {
    let i = P.keys.length - 1;
    while (i >= 0 && !(P.keys[i][1] === u.midi && P.keys[i][5] === (u.wrong ? 0 : 1))) i--;
    if (i < 0) continue;
    const row = P.keys[i];
    row[5] = 2;
    if (!u.wrong) { const st = P.steps.find((x) => x.t === row[4]), n = st && st.notes.find((x) => x.m === u.midi); if (n) P.st.delete(n); continue; }
    P.errs = Math.max(0, P.errs - 1);
    const j = P.wr.findIndex((w) => w.row === row), w = j >= 0 ? P.wr.splice(j, 1)[0] : null;
    if (!w) continue;
    const k = P.missed.lastIndexOf(w.miss);
    if (k >= 0) P.missed.splice(k, 1);
    if (w.note && !P.wr.some((x) => x.note === w.note)) P.bad.delete(w.note);
  }
  P.eN = 0;
  P.wrongT = null; P.wrongM = null; P.wrongH = null; P.wrongN = null;
  if (P.fbc === 'bad') { P.fb = ''; P.fbc = ''; }
}

// Big check z01 (0.72.0): after a finished Learn run with a mistake the review stays, and a wrong first key of the next try was
// dropped without a sign, so that try was stored as clean. It now starts the next try and counts, as after a clean run. Not
// counted: the rest of the phrase played past the end of the bars (every key is up and the last press is NEXT_TRY_MS old, the
// pause after which a clean run restarts), and a key of the red notes (he goes over the place he missed).
const NEXT_TRY_MS = 1300;
const wrongStart = (P, m, t) => smode() === 'notes' && P.lrev && P.m.done && !P.live && P.steps.length > 0 && !P.missed.includes(m)
  && [...held.keys()].every((k) => k === m) && t - (P.pressT || 0) >= NEXT_TRY_MS && !sesHold(P);

export function songKey(m, on, t, vel = 64) {
  const P = S.sp;
  if (!P) return;
  if (cal && cal.st === 'tap') { if (on) calKey(t); return; } // delay calibration: keys are taps
  if (fmtOn()) { fmtKey(m, on, t); return; } // Find my tempo is listening: the keys are its notes
  if (rtOwns(P)) { rtKey(m, on, t); ST.dirty = true; return; } // Rhythm Trainer Listen / See / Tap (0.67.0): no run of the notes; in Tap a key is a tap
  // the block is over and the sheet asks what comes next: keys do not reach the run that was closed (0.23.0)
  if (on && S.ses.on && S.ses.wait && S.sheet === 'lesnext') return;
  ST.dirty = true;
  if (flowOn()) { flowKey(P, m, on, t, vel); return; } // Free Flow (F3): the sheet follows him, no step waits
  // Recall: after a run its review stays on screen; the next key starts a new run (and counts as its first key)
  if (on && P.rev && smode() === 'recall') { if (!sesHold(P)) { clearTimeout(P.tm); P.fb = ''; P.fbc = ''; startRun(false, m); } }
  // Learn (0.23.0): a finished run restarts by itself after a moment. The first note of the bars played before that starts
  // the next run at once and counts: those keys were dropped, and the rest of the phrase was then checked against note 1.
  // The line about the run that just ended stays for a moment (P.resKeep).
  else if (on && smode() === 'notes' && P.m.done && !P.live && P.steps.length && P.steps[0].ids.includes(m) && !sesHold(P)) { const fb = [P.fb, P.fbc]; clearTimeout(P.tm); startRun(false, m); if (t < (P.resKeep || 0)) [P.fb, P.fbc] = fb; }
  else if (on && wrongStart(P, m, t)) { P.fb = ''; P.fbc = ''; startRun(false, m); }
  // a run that was cut off and logged (a block ended, the page was put away) is not played on: this key starts a new one
  else if (on && !timed() && !P.live && P.t0 && !P.m.done && P.steps.length) { P.fb = ''; P.fbc = ''; startRun(false, m); }
  if (on) P.pressT = t;
  if (timed()) rhythmKey(m, on, t, vel);
  else if (P.steps.length && !P.m.done) {
    let st = P.steps[P.idx];
    const r = on ? P.m.press(m, t, vel) : P.m.release(m, t);
    if (on && !P.t0 && r.type !== 'ghost') { P.t0 = t; P.live = true; tryOn(P); }
    if (r.left) { leftOut(P, r.left); st = P.steps[P.idx]; } // the run went on with the player: this key belongs to a later step
    // raw key log with velocity, for dynamics and timing analysis later
    if (on && P.t0) {
      P.down.set(m, P.keys.length);
      P.keys.push([Math.round(t - P.t0), m, vel, null, st ? st.t : null, r.type === 'wrong' ? 0 : r.type === 'ghost' || r.type === 'fix' || r.late ? 2 : r.type === 'echo' ? 3 : 1]);
    }
    // the chord just accepted was struck again (0.38.0, matcher echo): the first key of it was judged wrong, take that back
    if (on && r.type === 'echo' && r.undo != null) {
      for (let i = P.keys.length - 1; i >= 0; i--) if (P.keys[i][1] === r.undo && P.keys[i][5] === 0) { P.keys[i][5] = 3; break; }
      P.errs = Math.max(0, P.errs - 1);
      P.missed.pop();
      P.wr.pop();
      if (P.wrongN) P.bad.delete(P.wrongN);
      if (P.eIdx === P.idx) P.eN = Math.max(0, P.eN - 1);
      P.wrongT = null; P.wrongM = null; P.wrongH = null; P.wrongN = null;
      if (P.fbc === 'bad') { P.fb = ''; P.fbc = ''; }
    }
    if (on && r.type === 'fix' && r.undo) takeBack(P, r.undo);
    if (on && st && !r.late && (r.type === 'ok' || r.type === 'step' || r.type === 'done')) {
      const n = st.notes.find((x) => x.m === m);
      if (n) P.st.set(n, { press: t, rel: null }); // the note block starts to fill
    }
    if (r.moved) wrongMoved(P, st, r.moved);
    if (r.type === 'wrong') {
      // 0.40.3 (Viktor 2026-12-13): a wrong key no longer holds the run. It is counted and stays red, and it stands for
      // the note it missed (r.fill); once every note of the step has a key, right or wrong, the run goes on (r.adv).
      P.errs++;
      const near = (r.fill != null && st.notes.find((n) => n.m === r.fill)) || E.nearestNote(st.notes, m);
      P.missed.push(near ? near.m : st.ids[0]);
      P.wr.push({ row: P.keys[P.keys.length - 1], note: near, miss: near ? near.m : st.ids[0] });
      if (near) P.bad.add(near); // the note stays red on the timeline / staff for the rest of the run
      P.wrongT = st.t; P.wrongN = near;
      P.wrongM = m; P.wrongH = near ? near.h : 'R'; // the key played stays red until the next right key; the staff draws it at its pitch (0.28.0)
      P.eN = P.eIdx === P.idx ? P.eN + 1 : 1; P.eIdx = P.idx;
      const adv = r.adv;
      if (adv && adv.type === 'step') { P.idx = adv.index + 1; if (P.hint >= 0 && P.hint < P.idx) P.hint = -1; appStep(P, adv.index); } // the run goes on: the app's hand moves on too
      const nx = adv ? (adv.type === 'step' ? P.steps[P.idx] : null) : undefined;
      P.fb = smode() === 'recall' ? 'You played ' + nm(m) + ' (red) · not ' + (adv ? 'that' : 'the next') + ' note. ' + (adv ? 'Play on; the list after the try shows it.' : 'Play on, or tap Hint.') : wrongLearnText(P, st, m, nx);
      P.fbc = 'bad';
      P.resKeep = 0;
      // a left-hand chord (0.20.0): say what is wrong with it (not root position, an octave off, another chord)
      const cf = P.song.base && smode() === 'notes' ? E.chordFeedback(st.notes, [...held.keys()], E.segAt(E.harmSegs(P.song), st.t), P.song.flats, E.spellOf(P.song)) : null;
      if (cf && cf.kind !== 'partial') P.fb = cf.text;
      if (adv && adv.type === 'done') { appStep(P, P.steps.length - 1); finishRun(t); }
    } else if (r.type === 'step') {
      P.idx = r.index + 1;
      appStep(P, r.index);
      P.wrongT = null; P.wrongM = null; P.wrongH = null; P.wrongN = null;
      if (P.hint >= 0 && P.hint < P.idx) P.hint = -1; // a Hint shows until its note is played
      if (P.fbc && !(smode() === 'recall' && P.help && P.fbc === 'warn') && !(t < (P.resKeep || 0))) { P.fb = ''; P.fbc = ''; }
    } else if (r.type === 'done') { P.wrongM = null; P.wrongN = null; appStep(P, P.steps.length - 1); finishRun(t); }
    else if (on && r.type === 'ok' && P.song.base && smode() === 'notes' && st && st.notes.filter((n) => n.h === 'L').length > 1) {
      // keys of a chord come one by one: while a wrong key is still down, the message follows what is held now
      const cf = P.fbc === 'bad' ? E.chordFeedback(st.notes, [...held.keys()], E.segAt(E.harmSegs(P.song), st.t), P.song.flats, E.spellOf(P.song)) : null;
      if (cf && cf.kind !== 'partial') P.fb = cf.text; else chordNudgeSong(P);
    }
    if (r.left && r.left.errs && P.live) { P.fb = leftText(r.left); P.fbc = 'bad'; P.resKeep = 0; }
  }
  if (!on) for (const [n, s] of P.st) if (n.m === m && s.press != null && s.rel == null && !P.T) s.rel = t;
  // hold time of a logged key; keys released after the run ended update the stored run
  if (!on && P.down.has(m)) {
    const row = P.keys[P.down.get(m)];
    row[3] = Math.round(t - (timed() ? P.lat || 0 : 0) - P.t0 - row[0]); // Rhythm / Performance: the press was stored on the shifted clock
    P.down.delete(m);
    if (!P.live) saveSoon();
  }
  paintSong();
}


// The next step after a run (scored songs, outside a lesson): piece.js nextStep with this visit's runs, in the mode the
// player is in for Rhythm and Performance. Shown when it is something else than what is open, or when the rules changed it.
export function afterRun(P, ok) {
  const mode = smode(), code = MODE_CODE[mode];
  if (P.jn) { joinAfter(P, ok); P.recent.push({ mode: code, from: P.from, to: P.to, hands: P.hands, ok, tempo: tempoPct(P.song) }); P.nx = null; return; } // Join hands steps its own pieces: no Next card
  P.recent.push({ mode: code, from: P.from, to: P.to, hands: P.hands, ok, tempo: tempoPct(P.song) });
  if (P.recent.length > 40) P.recent.splice(0, P.recent.length - 40);
  P.nx = null;
  if (P.drill && P.loop && P.loop.drill) { drillTurn(P, ok); return; } // 0.45.0: the drill decides the next window itself
  if (!scored(P.song) || inSes(P) || P.gd) return; // a session or a Guided Learning sitting picks the next bars itself
  // 0.101.0: the whole piece with the notes or from memory: one button, the places that cost him most in this run
  if (!P.loop && !P.win && !timed()) {
    const at = gdWork(P.song.id, (ST.prog.log[ST.prog.log.length - 1] || {}).t);
    if (at) { P.nx = { kind: 'work', at, from: at[0].from, to: at[0].to }; return; }
  }
  // a loop ends after two clean runs in a row: back to where it was entered from
  if (P.loop && P.loop.from != null) {
    P.loopRow = ok ? P.loopRow + 1 : 0;
    P.loopFail = ok ? 0 : (P.loopFail || 0) + 1;
    // 0.23.0: a loop from memory that misses three times in a row goes to Learn for its bars (it restarted from memory
    // without end); one clean Learn run and the loop is played from memory again, with the same way back
    if (P.loop.relearn && ok && mode === 'notes') { P.nx = { mode: 'c', from: P.from, to: P.to, hands: P.hands, kind: 'loop', reloop: true, why: 'Clean in Learn: ' + SV.barsText(P.from, P.to).toLowerCase() + ' from memory again. Two clean in a row and back to ' + SV.barsText(P.loop.from, P.loop.to).toLowerCase() + '.' }; return; }
    if (mode === 'recall' && P.loopFail >= 3) { P.nx = { mode: 'n', from: P.from, to: P.to, hands: P.hands, kind: 'loop', relearn: true, why: 'Three misses in a row from memory: ' + SV.barsText(P.from, P.to).toLowerCase() + ' once more in Learn, with the notes shown. One clean try, then from memory again.' }; return; }
    if (P.loopRow >= 2) P.nx = { mode: code, from: P.loop.from, to: P.loop.to, hands: P.loop.hands || P.hands, win: P.loop.win || null, kind: 'back', why: 'Two clean in a row: back to ' + (P.loop.mode === 'perf' && mode !== 'perf' ? 'Performance, ' : '') + SV.barsText(P.loop.from, P.loop.to).toLowerCase() + '.' };
    return; // inside a loop the only proposal is going back; it restarts by itself until then
  }
  if (P.win) return; // a beat window (0.42.0): the drill that opened it decides what comes next; the bars' rules do not
  const now = Date.now(), tz = tzNow();
  let st = null;
  // left hand (0.20.0): a late chord change gets a loop of the two bars around it, entered from the bar before
  if (mode === 'rhythm' && !ok && P.chg && P.chg.late && P.to - P.from > 2) {
    const L = P.chg.late, b = L.bar, f = Math.max(P.from, b - 1), to = Math.min(P.to, Math.max(f + 2, b + 1));
    st = { mode: 'r', from: f, to, hands: P.hands, kind: 'loop', bar: b, why: `Chord change ${L.from} → ${L.to} in bar ${b + 1} came late${L.ms ? ' (about ' + L.ms + ' ms)' : ''}. Loop ${SV.barsText(f, to).toLowerCase()}: the left hand moves to ${L.to} on the beat; it restarts by itself. Two clean in a row and you go back to ${SV.barsText(P.from, P.to).toLowerCase()}.` };
    // Harmony › Changes (0.18.0) drills the pair on the beat: offered first when the pair is one of its pairs
    if (E.H_PAIRS.some(([a, c]) => (a === L.from && c === L.to) || (a === L.to && c === L.from))) { st.drill = [L.from, L.to]; st.why = `In bar ${b + 1} the left hand reached ${L.to} late${L.ms ? ' (about ' + L.ms + ' ms)' : ''}. Drill ${L.from} → ${L.to} in Harmony › Chord changes for 2 minutes, then back here, or loop ${SV.barsText(f, to).toLowerCase()} (it restarts by itself).`; }
  }
  // the whole piece passed Performance on the first try of the day and is learned with this left hand (passed on two
  // days, as the Songs list says): offer the next left hand on the ladder. 0.23.0: it came after the first pass already.
  if (!st && mode === 'perf' && ok && P.first && P.song.base && P.hands === finH(P.song) && P.from === 0 && P.to === sbars().length && patLearned(lhBase(P.song))(P.song.pat)) {
    const base = lhBase(P.song), np = E.nextPattern(base, P.song.pat, patLearned(base));
    if (np) st = { kind: 'lhnext', pat: np, mode: 'n', from: base.phrases[0].from, to: base.phrases[0].to, hands: 'L', why: `${base.title} with ${E.patName(base, P.song.pat)} passed Performance on two days: learned. The next pattern on the ladder is ${E.patName(base, np)}: same melody, a new left hand. ${E.patName(base, P.song.pat)} stays here and can be picked any time.` };
  }
  if (!st && mode === 'rhythm' && !ok) {
    // Rhythm: a bar with off-beat notes in 2 of the last 3 runs gets a loop, entered from the bar before
    for (let b = P.from; b < P.to; b++) {
      const x = E.barStat(PV(P.song), P.song.id, b, P.hands, 'r');
      if (E.struggling(x) && P.to - P.from > 2) { const f = Math.max(0, b - 1); st = { mode: 'r', from: f, to: b + 1, hands: P.hands, kind: 'loop', bar: b, why: 'Bar ' + (b + 1) + ' had off-beat notes in 2 of the last 3 tries. Loop it' + (f < b ? ', entered from bar ' + (f + 1) : '') + '; it restarts by itself. Two clean in a row and you go back to ' + SV.barsText(P.from, P.to).toLowerCase() + '.' }; break; }
    }
  }
  if (!st && mode === 'perf' && !ok && P.lastStops && P.lastStops.length) {
    const b = P.lastStops[0].bar, f = Math.max(P.from, b - 1);
    st = { mode: 'c', from: f, to: Math.min(P.to, Math.max(f + 2, b + 1)), hands: P.hands, kind: 'loop', bar: b, why: 'A stop in bar ' + (b + 1) + '. Loop it from memory, entered from bar ' + (f + 1) + '; two clean in a row and back to Performance.' };
  }
  if (st && st.kind === 'lhnext') { P.nx = st; return; }
  if (!st && mode === 'rhythm') st = E.nextStep(P.song, PV(P.song), now, { mode: 'r', tzMin: tz, recent: P.recent });
  if (!st) st = E.nextStep(P.song, PV(P.song), now, { recent: P.recent, tzMin: tz });
  if (!st) return;
  const same = st.mode === code && st.from === P.from && st.to === P.to && st.hands === P.hands;
  if (!same || st.changed) P.nx = st;
}

// Loops restart by themselves (all modes); outside a loop Learn restarts too, Recall keeps its review on screen.
function loopAgain(P, ms) {
  const mine = P;
  P.tm = setTimeout(() => {
    if (S.sp !== mine || S.screen !== 'song' || timed()) return;
    const les = inSes(P); // a paused lesson holds nothing back on his own screen
    if (les && S.ses.over && !ladBlock()) { sesBlockDone(); return; }
    const lb = les ? ladBlock() : null;
    if (lb && (lb.lad.pend || lb.lad.st.end)) return; // a lesson's next step opens instead
    startRun(); paintSong();
  }, ms);
}


// A lesson step is on, but this run played other bars (a Loop, the map, a result button): it does not move the lesson,
// so after it the lesson goes back to its step by itself (0.40.3, Viktor 2026-12-13 "Оно само должно перекл или я?").
// 0.62.4 ("the app hangs" on the Fold): hold times of keys let go after the run ended go in one save a moment later.
// Each release used to write the whole progress (1.2 MB on his phone) again, two or three times at the end of every try.
// When the next try is already going, its own save at the end takes them along; leaving the app saves at once.
let relSave = 0, relDirty = false;
export function saveSoon() {
  relDirty = true;
  clearTimeout(relSave);
  relSave = setTimeout(() => { relSave = 0; if (S.sp && S.sp.live) return; relDirty = false; saveProg(); }, 700);
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden && relDirty) { clearTimeout(relSave); relSave = 0; relDirty = false; saveProg(); } });

const LAD_BACK_MS = 2500;

function ladBackSoon(P) {
  const b = ladBlock();
  if (!b || !P.off || b.lad.pend || b.lad.st.end || !b.run || b.run.type !== 'song' || S.ses.wait) return false;
  const s = b.lad.L.steps[b.lad.st.i];
  P.fb = (P.fb ? P.fb + ' · ' : '') + 'back to step ' + (b.lad.L.steps.indexOf(s) + 1) + (s ? ' (' + s.title + ')' : '') + ' in a moment';
  P.fbc = P.fbc || 'warn';
  P.loop = null;
  clearTimeout(P.tm);
  P.tm = setTimeout(() => { if (S.sp === P && ladBlock() === b && b.run && !b.lad.pend && !S.ses.wait && !S.sheet && S.screen === 'song' && !P.live) { runStart(b.run); paintSesStrip(); } }, LAD_BACK_MS);
  return true;
}

// Learn and Recall: the run is clean when no wrong key was pressed. Note lengths are not judged here.
// Right notes with a pause are not "Clean" (0.100.1: 11 of 14 tries of bars 12-13 paused 0.7-2.7 s before bar 13, the line said Clean and the
// lesson asked again): where the longest stop was and how long, over his own pace. A lesson step passes without a stop.
function stopLine(e, n) {
  const x = (e.ev || []).reduce((m, y) => ((y[3] || 0) > (m ? m[3] : 0) ? y : m), null);
  if (!x) return 'Right notes, but you stopped. Play it again.';
  const bs = sbars();
  let b = 0;
  while (b + 1 < bs.length && bs[b + 1].t <= x[0] + 1e-6) b++;
  return `You stopped ${n === 1 ? 'for' : n + ' times, the longest'} ${(x[3] / 1000).toFixed(1)} s ${Math.abs(bs[b].t - x[0]) < 1e-6 ? 'before' : 'in'} bar ${b + 1}. Play it again.`;
}

function finishRun(t) {
  const P = S.sp, s = P.song, mode = smode();
  P.live = false;
  P.idx = P.steps.length;
  P.hint = -1;
  P.wrongM = null; P.wrongH = null; P.wrongN = null;
  const wk = wkMake(P), wn = wk.groups.length ? E.wrongCount(wk.groups) : '';
  const key = E.rangeKey(P.from, P.to);
  // The first full pass of a range that opened in Explore ends the automatic Explore: this pass and later ones are Practice (audit F1).
  // His own tap on Explore wins.
  const exEnd = mode === 'notes' && scored(s) && !inSes(P) && !P.gd && !P.drill && !P.join && stageNow(P) === 'explore' && !stagePickOf(P);
  if (exEnd) { P.stageAuto = 'practice'; const b = $('axExplore'); if (b) { b.setAttribute('aria-checked', 'false'); b.dataset.v = 'explore'; } }
  const row = { ...runRes(P), ...pedalRows(P), errs: P.errs, ms: Math.round(t - (P.t0 || t)), missed: [...new Set(P.missed)] };
  if (timed()) Object.assign(row, pedalPd(P, { ...row, range: key }));
  const prev = ST.prog.log[ST.prog.log.length - 1];
  const st = E.recordRun(ST.prog, pidOf(P), key, row, Date.now(), sbars(), { song: P.song });
  tryOff(P);
  saveProg();
  breakFeed({ ok: !P.errs });
  P.lres = ''; P.lresK = P.keys; // no result card after a Learn try (Viktor 2026-12-18); details live in Progress
  touch('run');
  P.rn++;
  const e = ST.prog.log[ST.prog.log.length - 1], stops = e !== prev && e && e.es ? e.es.h || 0 : 0; // hesitations inside this run (attempts.js)
  if (!P.off) { P.runs++; (P.rlog || (P.rlog = [])).push({ help: mode === 'recall' && !!P.help, hands: P.hands, mode, stops, e }); } // per counted run: a Hint run (ladder: counts neither way); e = the stored run
  if (mode === 'recall') {
    // every run says at once whether it counted, and why not
    if (P.fh && !P.hinted) { const fl = E.fadeOf(fadeId()).label.toLowerCase(); P.fb = P.errs ? `Try done with ${fl} on the staff · ${wn || P.errs + ' wrong ' + (P.errs === 1 ? 'key' : 'keys')} (red) · not clean` : `Clean with ${fl} on the staff · practice, not counted as from memory`; P.fbc = P.errs ? 'warn' : 'ok'; }
    else if (P.help) { P.fb = 'Try done with a Hint or Listen · not counted. Play it once more without help'; P.fbc = 'warn'; }
    else if (P.errs) { P.fb = `Try done · ${wn || P.errs + ' wrong ' + (P.errs === 1 ? 'key' : 'keys')} (red). Not clean yet, play it again`; P.fbc = 'warn'; }
    else if (P.off) { P.fb = 'Clean from memory, but not the bars or hands of this lesson step · not counted here'; P.fbc = 'warn'; }
    else { P.fb = P.gd ? 'Clean from memory' : `Clean from memory · ${Math.min(2, (st.c && st.c.streak) || 0)} of 2`; P.fbc = 'ok'; } // in Start Learning the block's own line counts, a second counter would contradict it
    if (!P.errs && !P.help && !P.off) P.cleans = (P.cleans || 0) + 1;
    if (!P.help) afterRun(P, !P.errs);
    // the help fades by itself: one clean try one level down, a failed one a level up (a try with a Hint or Listen changes nothing)
    if (SC().fadeAuto && !P.hinted && !P.off && P.steps.length) { const to = E.fadeAfter(fadeId(), !P.errs); if (to !== fadeId()) { SC().fade = to; saveCfg(); memSync(); P.fb += ' · help: ' + E.fadeOf(to).label.toLowerCase(); } }
    if (!P.help && !P.errs && !P.off && P.nx && P.nx.kind !== 'lhnext') P.fb = 'Clean from memory · next: ' + SV.barsText(P.nx.from, P.nx.to).toLowerCase(); // the step's own rule moved on (one clean run for two bars)
    P.rev = true;
    if (ladBackSoon(P)) return;
    if (P.loop && !P.nx) loopAgain(P, 1600);
    return;
  }
  P.fb = P.errs ? `${wn || P.errs + ' wrong ' + (P.errs === 1 ? 'key' : 'keys')} (red). The first note starts again.` : stops ? stopLine(e, stops) : P.gd ? 'Clean' : `Clean, no stops${st.n.streak > 1 && !P.drill ? ', ' + st.n.streak + ' in a row' : ''}. Play it again or take the next bars.`;
  if (exEnd) P.fb += ' From now on the tries count.';
  P.fbc = P.errs ? 'bad' : stops ? 'warn' : 'ok';
  P.resKeep = t + 2500;
  if (!P.errs && !P.off) P.cleans = (P.cleans || 0) + 1;
  if (s.warm && !s.scale && !P.errs) warmVerdict(P);
  afterRun(P, !P.errs);
  if (ladBackSoon(P)) return;
  // 0.28.0: a run with wrong keys stays on screen (the notes, what was played, the Wrong keys card) until the first note
  // or Restart starts the next one. A clean run restarts by itself as before; so does a session block that moves on.
  if (P.errs && wk.groups.length && !sesHold(P) && !(inSes(P) && S.ses.over)) { P.lrev = true; return; }
  loopAgain(P, s.warm ? 1800 : NEXT_TRY_MS);
}


// Warm-ups are not scored: a clean round only says how even it was against the click. Two even rounds raise the tempo.
function warmVerdict(P) {
  const s = P.song, seen = new Set(), on = [];
  for (const k of P.keys) if (k[5] === 1 && k[4] != null && !seen.has(k[4])) { seen.add(k[4]); on.push({ ms: k[0], beat: k[4] }); }
  const ev = E.evenness(on, beatMsOf(s)), bpm = Math.round((s.bpm * tempoPct(s)) / 100);
  if (ev.verdict !== 'even') {
    P.evenRow = 0;
    P.fb = { rushing: 'Clean, but ahead of the click. Wait for each beat', slow: 'Clean. Now keep up with the click', uneven: 'Clean, but the notes are uneven. Listen to the click' }[ev.verdict];
    P.fbc = 'warn';
    return;
  }
  if (!P.off) P.evens = (P.evens || 0) + 1;
  P.evenRow = (P.evenRow || 0) + 1;
  P.fb = `Even · ${bpm} bpm`;
  if (P.evenRow >= 2 && tempoPct(s) < 100) {
    P.evenRow = 0;
    setTempo(s, Math.min(100, Math.round(tempoPct(s)) + 10));
    saveCfg();
    P.fb += ` · two even rounds, tempo up to ${Math.round((s.bpm * tempoPct(s)) / 100)} bpm`;
    tempoShow(s);
    if (metroOn()) metro(true);
  }
}
