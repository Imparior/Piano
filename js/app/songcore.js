// js/app/songcore.js: Songs: shared song helpers, open a song, ranges and steps, mount the song screen.. Split out of js/app.js (0.60.1), no behaviour change.
import { tryOff } from './tries.js';
import * as SV from '../songview.js';
import { trainLeave } from './flowtrain.js';
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { ST } from './state.js';
import { S, cfg, findSong, saveCfg, saveProg } from './store.js';
import { go, mountKb, show } from './screens.js';
import { inSes, tzNow } from './today.js';
import { metro, metroOn, stopListen } from './listen.js';
import { runRes, startRun } from './songrun.js';
import { pedalRows } from './accomp.js';
import { paintSong, songFrame } from './songpaint.js';
import { ownPaceCut } from './rhythmmode.js';
import { runClock } from './rtstage.js';
import { flowStop } from './flowmode.js';

/* ---------- songs ---------- */
// Four modes (0.16.0, redesign stage 2): Learn (cfg mode 'notes': the next note waits), Recall (from memory, the same wait
// engine with nothing on screen; a Hint or Listen makes the run not count), Rhythm (the line moves, graded) and
// Performance (blank, does not wait or stop; first try of the day counts). The path through a piece is piece.js nextStep.
export const tid = (s) => s.base || s.id; // the tempo is per piece, shared by its left-hand patterns

// A piece he has no tempo of his own for yet opens at 85 % of the tempo he plays it at (stage W3-F, Viktor 2026-12-18 "50.4 BPM, although
// I play known fragments much faster"): read quietly from his Learn and Recall runs of the piece (tempo.js, as Find my tempo "known"),
// 60 % while there is nothing to read. Stable once found (it does not move between two runs), looked at again when the log grows.
const dfl = new Map();
export function defaultPct(s) {
  const k = tid(s), log = (ST.prog && ST.prog.log) || [], c = dfl.get(k);
  if (c && (c.pct || c.len === log.length)) return c.pct || 60;
  let pct = 0;
  try {
    const bs = E.bars(s), t = bs.length ? E.tempoFromLog(log, s, 0, bs.length, bs) : null;
    if (t && t.conf !== 'low' && !t.off) pct = Math.max(20, Math.min(100, Math.round((E.startTempo(t.bpm, s.bpm) * 10000) / s.bpm) / 100));
  } catch (_) { pct = 0; }
  dfl.set(k, { pct, len: log.length });
  return pct || 60;
}
export const tempoPct = (s) => cfg.song.tempo[tid(s)] || defaultPct(s);

export const setTempo = (s, v) => { cfg.song.tempo[tid(s)] = v; };

// bpm typed or stepped by hand (0.25.1): stored as % of the piece's tempo (2 decimals), so 160 on Shchedryk = 133.33 %
export const setBpm = (s, b) => setTempo(s, Math.round((Math.max(SV.BPM_MIN, Math.min(SV.BPM_MAX, Math.round(b))) * 10000) / s.bpm) / 100);

// Left-hand patterns (0.20.0): runs of the right hand alone go to the piece, the rest to the pattern (E.progId); every
// reader sees the merged view E.patProg (the same prog for a song without patterns).
export const PV = (s) => E.patProg(ST.prog, s);

export const pidOf = (P) => E.progId(P.song, P.hands);

export const songBpm = (s) => (s.bpm * tempoPct(s)) / 100;

export const beatMsOf = (s) => 60000 / songBpm(s); // ms per beat at the chosen tempo

// The click (0.63.0, Nuvole Bianche in 12/8): one per beat of the bar, a dotted quarter in 6/8 and 12/8 (E.clickUnit), a
// quarter in every other metre as before. A run clicks the beats of each of its bars (E.clickList); the free metronome
// and the piano's metronome keep the beat of the range's first bar.
export const unitOf = () => E.clickUnit(sbars()[S.sp.from]);
export const perBarOf = () => Math.max(1, Math.round(sbars()[S.sp.from].len / unitOf())); // clicks per bar

export const sbars = () => E.bars(S.sp.song);

// Screen piano on the song screen (0.36.0, Viktor 2026-12-13 "убери или флажок сделай скрыть пианино виртуальное"):
// Hide / Show remembered in cfg.song.kbOff (the player's own, also in sessions). Only with a piano connected: without one
// the screen keys are the only way to play, so they stay.
export const kbOff = () => !!cfg.song.kbOff && V.midiOk(S.midi);

export const SC = () => (S.sp && S.sp.o) || cfg.song; // song settings in force: the session's own, or the player's

export const metroWant = () => !!SC().metro;

export const finH = (s) => s.fin || E.finalHands(s); // final hands of a piece; a scale: the hand it is played with (song.fin, as piece.js)

export const scored = (s) => (!s.warm || !!s.scale) && !s.drill; // warm-ups and lesson drills are not scored: Learn and Rhythm only; scales (0.24.0) go the Songs path (Learn, Rhythm, Performance)

export const smode = () => { const m = SC().mode, P = S.sp; if (P && !scored(P.song) && (m === 'recall' || m === 'perf')) return 'notes'; return m === 'recall' || m === 'rhythm' || m === 'perf' ? m : 'notes'; };

// Free Flow (stage F3, cfg.flow.on): his own tempo, the sheet follows him, nothing waits. A way to play Learn's two sides
// (Notes | From memory) in free practice; a lesson, a session block and Start Learning keep their own steps.
// P.gflow = a Flow step of Start Learning (stage F10): Flow is on for that screen whatever his own choice is
export const flowOn = () => { const P = S.sp, m = P && smode(); return !!P && (!!P.gflow || (!!cfg.flow.on && !P.o && !P.gd && !inSes(P))) && scored(P.song) && (m === 'notes' || m === 'recall'); };
export const flowOff = () => { if (cfg.flow.on) { cfg.flow.on = false; if (S.sp) { trainLeave(S.sp); S.sp.flow = null; } } }; // the caller saves; a pass that is going must be ended before

export const timed = () => smode() === 'rhythm' || smode() === 'perf'; // the line moves (timing.js); else the next note waits (matcher)

// The box of the song screen per mode (0.26.0): Learn staff | tl, Recall staff | blank, Rhythm staff | tl | blank; Performance 'perf' (blank, unchanged)
export const sview = () => { const c = SC(), m = smode(); if (flowOn()) return 'staff'; if (m === 'notes') return c.lview === 'tl' ? 'tl' : 'staff'; if (m === 'recall') return fadeId() !== 'off' ? 'staff' : c.cview === 'blank' ? 'blank' : 'staff'; if (m === 'rhythm') return S.sp && S.sp.rtHide && S.sp.rtHide.staff ? 'blank' : c.view === 'blank' || c.view === 'tl' ? c.view : 'staff'; /* Alone without the staff (W2-E) */ return 'perf'; };

export const MODE_CODE = { notes: 'n', recall: 'c', rhythm: 'r', perf: 'p' };

// Memory modes of Recall (0.57.0, thread F, plan "Guided learning", approved 2026-12-16). Help on the staff: Notes | Heads |
// First notes | None (cfg.song.fade; absent = None = Recall as before). A try with notes on the screen is practice: it is kept
// with hint 1 and never counts as from memory. cfg.song.fadeAuto: a clean try moves one level toward None, a failed one back.
// cfg.song.rstart: 'start' (the first bar) | 'random' (a bar of the range, a window run: logged only) | 'lead' (the same,
// the app plays the bar before first). The next left-hand position (previewAt) shows in the last beat before a seam.
export const fadeId = () => { const f = SC().fade; return smode() === 'recall' && !flowOn() && E.FADE_IDS.includes(f) ? f : 'off'; };

export const memInfo = (P) => smode() !== 'recall' || flowOn() || !scored(P.song) || P.o || inSes(P) ? null : { fade: fadeId(), auto: !!SC().fadeAuto, start: ['random', 'lead'].includes(SC().rstart) ? SC().rstart : 'start', canStart: !S.ses.on && !P.o && !P.loop && !P.drill && !P.join && (!P.win || !!P.mst) && E.startBars(P.song, E.bars(P.song), P.from, P.to, P.hands).length > 0, line: memLine() };

// the slot above the staff for the next left-hand position: only where it can show (Learn and Rhythm on the staff, a left hand to move)
export const nxSlot = (P) => (smode() === 'notes' || smode() === 'rhythm') && sview() === 'staff' && P.hands !== 'R' && scored(P.song) && P.song.notes.some((n) => n.h === 'L');

export const memLine = () => E.fadeOf(fadeId()).line + (SC().fadeAuto ? ' · fades by itself' : '');

export const barAt = (beat) => { const bs = sbars(); const i = bs.findIndex((b) => beat < b.t + b.len - 1e-6); return i < 0 ? bs.length - 1 : i; };

export const running = (P) => P.rs === 'run';

export const armed = (P) => P.rs === 'wait' || P.rs === 'click'; // 'wait' = the line waits for the first note; 'click' = the click runs, come in on any click

// Delay between the click you hear and the key the app gets (tap calibration, per device); before a calibration the
// audio output latency is the guess.
export const latMs = () => (cfg.lat && cfg.lat.ms != null ? { ms: cfg.lat.ms, guess: false } : { ms: S.latGuess || 0, guess: true });

export const latGuess = () => { if (ST.actx && !S.latGuess) S.latGuess = Math.round(((ST.actx.outputLatency || 0) + (ST.actx.baseLatency || 0)) * 1000); };

export const hesc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));


export function openSong(id, ph, hands, o = {}) {
  const song = findSong(id);
  if (!song) return;
  const p = o.from != null ? o : song.phrases[ph || 0] || { from: 0, to: E.bars(song).length };
  if (S.screen === 'song') abandon('switched'); // before the settings change: the abandoned run keeps its own mode
  // A lesson block or a warm-up preset brings its own hands / mode / hints / metronome: they live in this song screen only
  // (S.sp.o), the player's own Songs settings stay as they are. The tempo per song is shared.
  const ov = o.mode ? { ...cfg.song, hands: hands || cfg.song.hands, mode: o.mode, hide: o.hide != null ? !!o.hide : cfg.song.hide, metro: o.metro != null ? !!o.metro : cfg.song.metro, fade: o.fade || 'off', fadeAuto: !!o.fadeAuto, rstart: 'start', ...(o.rtst ? { rtst: o.rtst } : {}) } : null; // a block brings its own memory help (thread F): the player's own Help / Start choices stay out of it
  if (!ov && hands) { cfg.song.hands = hands; saveCfg(); }
  S.sp = { o: ov, rn: 0, song, from: p.from, to: p.to, hands: (ov || cfg.song).hands, steps: [], notes: [], m: E.createMatcher({ windowMs: cfg.window, echoMs: E.ECHO_MS, moveOn: !o.wait }), idx: 0, errs: 0, missed: [], t0: 0, runs: 0, fb: '', fbc: '', wrongT: null, tm: 0, next: null, playT: null, st: new Map(), rs: 'idle', T: null, loop: o.loop || null, loopRow: 0, rclean: 0, keys: [], wr: [], down: new Map(), extra: new Set(), live: false, recent: [], nx: null, res: '', bad: new Set(), hint: -1, help: false, rev: false, perfAll: false, pre: null, sec: null, gflow: o.gflow || null };
  S.sp.win = E.clipWin(o.win, S.sp.from, S.sp.to, E.bars(song)); // 0.42.0: a beat window inside the bars (E / F threads pass it)
  if (song.scale) song.fin = S.sp.hands === 'L' ? 'L' : S.sp.hands === 'B' ? 'B' : 'R'; // a scale: one hand at a time (piece.js finalHands)
  if (o.gd) { S.sp.gdId = o.gd.id; S.sp.gd = o.gd.kind; S.sp.gstage = o.gd.stage; if (o.gd.sesRun) S.sp.sesRun = o.gd.sesRun; } // a sitting's step: the screen is drawn as the lesson's from the first paint
  // Performance: bars named by the caller (a session block, Today's piece card, Continue) are the bars that open, with
  // its hands (0.23.0: the play-through block promised bars 1-8 and opened bars 1-4); else the step piece.js offers.
  if (smode() === 'perf') {
    if (o.from != null) Object.assign(S.sp, { pre: { from: p.from, to: p.to, hands: S.sp.hands }, sec: { from: p.from, to: p.to }, perfAll: p.from === 0 && p.to === E.bars(song).length });
    else perfRange(S.sp);
  }
  if (S.screen === 'song') show('song'); else go('song');
}


// Performance plays a section (the bars that were open; 0.75.0: the step piece.js offers elsewhere is one more choice,
// `stp`, it no longer replaces them) or the whole piece, with the final
// hands, or the hand picked in Performance on this visit (P.perfH, 0.25.4). A one-hand run is stored under that hand:
// it never counts as the piece's both-hands Performance step (piece.js asks for finalHands).
export function perfRange(P) {
  const s = P.song, n = E.bars(s).length, fin = finH(s);
  if (!P.pre) P.pre = { from: P.from, to: P.to, hands: P.hands };
  const st = E.nextStep(s, PV(s), Date.now(), { mode: 'p', tzMin: tzNow() });
  const whole = (x) => !!x && x.from === 0 && x.to === n, step = st && !whole(st) ? { from: st.from, to: st.to } : null;
  P.sec = whole(P.pre) ? step || { from: 0, to: n } : { from: P.pre.from, to: P.pre.to };
  P.stp = step && (step.from !== P.sec.from || step.to !== P.sec.to) ? step : null;
  // the whole piece was open, or the step is the whole piece (0.23.0: Open in Performance then played bars 1-4)
  if (whole(P.pre) || whole(st)) P.perfAll = true;
  const r = P.perfAll ? { from: 0, to: n } : P.sec;
  Object.assign(P, { from: r.from, to: r.to, hands: P.perfH || fin });
}


// win (0.42.0): a beat window [from, to) in song beats inside these bars (E.clipWin), else whole bars.
ST.jnGo = false; // Join hands moving to its next piece (setRange keeps the step)

export function setRange(from, to, loop = null, win = null) {
  if (S.sp) S.sp.fsel = null; // the finger picker belongs to the bars on screen
  const n = sbars().length;
  from = Math.max(0, Math.min(n - 1, from));
  to = Math.max(from + 1, Math.min(n, to));
  abandon('switched');
  if (!(loop && loop.drill)) S.sp.drill = null; // 0.45.0: the trouble spot drill lives only with its own way back
  if (!ST.jnGo) { S.sp.jn = null; S.sp.join = null; } // other bars or hands end a Join hands step (its own moves keep it)
  S.sp.mst = null; S.sp.leadRun = null; // other bars end a start in the middle
  S.sp.rtw = null; S.sp.rtStop = null; S.sp.rtFrom = null; // and a Learning stop of the trainer (W2-E)
  S.sp.win = E.clipWin(win, from, to, sbars());
  // in a lesson runs / cleans / evens are the block's counts (only runs that match the block): other bars do not reset them;
  // a Guided sitting reads them the same way (a change of hands lost the next run)
  Object.assign(S.sp, inSes(S.sp) || S.sp.gdId ? {} : { runs: 0, cleans: 0, evens: 0 }, { from, to, rn: 0, evenRow: 0, next: null, loop, loopRow: 0, loopFail: 0, rclean: 0, fb: '', fbc: '', nx: null, res: '', lres: '', mapSel: null, triSel: null, heard: false, resKeep: 0 });
  show('song');
}

// Move to a step (Next card, Continue on the list, a loop): mode, bars, hands; a loop remembers where to go back.
export function goStep(st, loop) {
  const P = S.sp, c = SC(), mode = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' }[st.mode] || st.mode;
  abandon('switched');
  const was = smode();
  // where a loop goes back to: the bars and hands that were open, and the mode when the loop is played in another one
  // (0.23.0: a stop in Performance is looped from memory and then goes back to Performance, not to Recall of the section)
  // A Rhythm loop keeps the tempo the bars were played at: the ladder of the loop's bars may raise the slider, and going
  // back to the longer bars at that tempo failed them (0.23.0)
  const back = loop || (st.kind === 'loop' ? { from: P.from, to: P.to, hands: P.hands, win: P.win || null, tempo: tempoPct(P.song), ...(was !== mode ? { mode: was, ...(was === 'perf' ? { pre: P.pre } : {}) } : {}) } : null);
  c.mode = mode;
  if (c === cfg.song) flowOff(); // a step is a strict mode's: Learn waits, Perform keeps the beat
  if (mode === 'perf') {
    P.pre = { from: P.from, to: P.to, hands: P.hands };
    const n = sbars().length;
    P.perfAll = st.from === 0 && st.to === n;
    P.sec = P.perfAll ? P.sec || { from: P.from, to: P.to } : { from: st.from, to: st.to };
    P.perfH = st.hands === finH(P.song) ? null : st.hands;
  } else if (was === 'perf') P.pre = null;
  c.hands = P.hands = st.hands;
  // the step names its tempo ("Walking bass in Rhythm at 60 %"): it opens at that tempo, also when the slider was higher
  // after another range's ladder (0.23.0: the next phrase opened at 100 %)
  if (st.tempo && mode === 'rhythm' && tempoPct(P.song) !== st.tempo) setTempo(P.song, st.tempo);
  saveCfg();
  setRange(st.from, st.to, back, st.win || null);
}

// Leave a loop: back to the bars and hands it was entered from, in the mode it was entered from.
export function unloop() {
  const P = S.sp, l = P && P.loop;
  if (!l || l.from == null) return;
  P.drill = null;
  if (l.mode && l.mode !== smode()) {
    goStep({ mode: l.mode, from: l.from, to: l.to, hands: l.hands || P.hands, win: l.win || null });
    if (l.mode === 'perf' && l.pre) P.pre = l.pre; // the bars that were open before Performance
    return;
  }
  abandon('switched'); // before the hands change
  if (l.hands) { SC().hands = P.hands = l.hands; saveCfg(); }
  if (l.tempo && timed() && tempoPct(P.song) !== l.tempo) { setTempo(P.song, l.tempo); saveCfg(); }
  setRange(l.from, l.to, null, l.win || null);
}


ST.songRaf = 0; ST.dirty = true; ST.stfC = null; ST.fpRev = 0; // stfC: the staff last built for the song box (key, systems, line in view)

export function mountSong(resizeOnly) {
  const P = S.sp;
  stopListen();
  mountKb(E.keyRange(E.sliceNotes(P.song, P.from, P.to, 'B')));
  if (!resizeOnly) startRun();
  if (SC().metro && !timed() && !metroOn() && !flowOn()) metro(true);
  cancelAnimationFrame(ST.songRaf);
  ST.songRaf = requestAnimationFrame(songFrame);
  paintSong();
}


// A run that was started and not finished is logged (where it stopped), without touching streaks.
// why = the stored end (0.43.0): restarted (a new run of the same screen began), switched (other bars, hands, mode or
// piece), left (the song screen closed, the session moved on, the page went away); stopped when not known.
export function abandon(why = 'stopped') {
  const P = S.sp;
  if (P && P.flow && (P.flow.pass || P.flow.g)) { flowStop(P, why, true); return; }
  if (!P || !P.live) return;
  P.live = false;
  const now = performance.now(), s = P.song, tm = timed();
  // without a click the line says nothing about where he is: the judge does, from his keys (0.74.0)
  const own = tm && P.T && !runClock(P) && P.keys.length ? ownPaceCut(P) : null;
  const beat = own ? Math.max(winA(P), own.reached) : tm && P.T ? Math.max(winA(P), P.T.beatAt(now - (P.lat || 0))) : (P.steps[Math.min(P.idx, P.steps.length - 1)] || { t: 0 }).t;
  const step = tm && P.T ? P.T.states.filter((x) => x.j).length : P.idx;
  if (P.T && !own) P.T.tick(now - (P.lat || 0)); // notes the line has passed are missed
  const sum = own ? { issues: own.issues, extra: own.T.extra } : P.T ? P.T.summary((n) => barAt(n.t)) : null; // Rhythm / Performance: the notes judged so far
  const errs = P.errs + (sum ? sum.issues.length + sum.extra : 0);
  E.logAbandoned(ST.prog, pidOf(P), E.rangeKey(P.from, P.to), { ...runRes(P), ...(tm ? {} : pedalRows(P)), end: why, bar: barAt(beat), step, steps: tm ? P.notes.length : P.steps.length, errs, ms: Math.round(Math.max(0, now - P.t0)), ...(sum ? { rhythm: sum.issues } : {}), ...(own ? { own: 1 } : {}) }, Date.now(), sbars(), { song: P.song });
  tryOff(P);
  if (errs && !(smode() === 'recall' && P.help)) { P.rn++; if (!P.off) { P.runs++; (P.rlog || (P.rlog = [])).push({ help: false, ab: 1 }); } P.recent.push({ mode: MODE_CODE[smode()], from: P.from, to: P.to, hands: P.hands, ok: false, tempo: tempoPct(P.song) }); } // a run broken off after a mistake is a failed attempt
  if (errs && P.drill) P.drill = { ...P.drill, row: 0 }; // a try broken off after a mistake is not clean: the row starts again
  saveProg();
}

// Off the lesson block: a run on the lesson's own screen that is not the block's song, bars, hands and mode (or the block is
// over). Such runs are logged with off: 1 and not counted in the block's result. Decided when the run starts.
// A screen that is not the lesson's (the lesson is paused and he practises on his own) is never off, and neither is a Start
// Learning sitting, the lesson's piece block or his own: the sitting checks bars, hands and mode itself (gdWatch). Viktor
// 2026-12-29: a sitting started over a paused lesson logged every clean run as off, so no step ever passed.
export function offBlock(P) {
  const ses = S.ses;
  if (P.gdId || !inSes(P)) return false;
  const b = ses.blocks[ses.block], r = b && b.run;
  return !!(ses.wait || !r || r.type !== 'song' || (findSong(r.song) || {}).id !== P.song.id || r.from !== P.from || r.to !== P.to || r.hands !== P.hands || r.mode !== smode() || !!P.win !== !!r.win);
}

// the first beat a run plays: the window's start (0.42.0), else its first bar's
export const winA = (P) => (P.win ? P.win[0] : sbars()[P.from].t);

// "bar 21 beat 4 – bar 22 beat 1" (beats counted as the bar counts them, from 1); one beat = "bar 21 beat 4"
export function winText(w) {
  const bs = sbars(), at = (t) => { const b = barAt(t), B = bs[b]; return { b, k: Math.floor((t - B.t) / E.beatLen(B) + 1e-6) + 1 }; };
  const a = at(w[0]), z = at(w[1] - 1e-3);
  if (a.b === z.b) return 'bar ' + (a.b + 1) + (a.k === z.k ? ' beat ' + a.k : ' beats ' + a.k + '–' + z.k);
  return 'bar ' + (a.b + 1) + ' beat ' + a.k + ' – bar ' + (z.b + 1) + ' beat ' + z.k;
}
