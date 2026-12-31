// js/app/joinhands.js: Join hands.. Split out of js/app.js (0.60.1), no behaviour change.
import { plateSet } from './screens.js';
import { inSes } from './today.js';
import * as E from '../engine/index.js';
import * as SV from '../songview.js';
import { S, saveCfg } from './store.js';
import { midi } from './hub.js';
import { audio, stopListen } from './listen.js';
import { SC, abandon, beatMsOf, sbars, setRange, timed } from './songcore.js';
import { ST } from './state.js';
import { paintSong } from './songpaint.js';

/* playback of the selected bars and hands, at the chosen tempo: on the piano (MIDI out) or in the browser */

// ---- join hands (0.47.0, practice upgrade thread F, plan 2026-12-14) ----
// One hand is the user's, the other is the app's: P.join = 'appL' | 'appR' (the hand the app sounds, run field `join`),
// P.hands = the user's hand, so the matcher, steps and scoring see only the user's keys. The app's notes never go through
// the MIDI input path (songKey) and never into P.keys: they are sounded like Listen (the piano's output or the speaker).
// Free tempo (Learn, Recall): the app follows the user's accepted steps (engine/joinhands.js appFollow). In time (Rhythm,
// Performance): both parts on one clock, the app's notes from P.t0 (appTimed). P.jn = the piece-by-piece steps (beat, bar,
// two bars, whole): { id, base, seq, i, clean }, each piece after JOIN_CLEAN clean tries. Written notes are never changed.
function appVoice(n, lenMs, delayMs = 0) {
  const viaMidi = !!(S.midi.outputId && S.midi.outputs.find((x) => x.id === S.midi.outputId && x.connected));
  const v = { n, at: performance.now() + delayMs, tm: 0, on: false, o: null, g: null, a: null };
  v.stop = () => {
    clearTimeout(v.tm);
    try {
      if (v.g) { v.g.gain.cancelScheduledValues(v.a.currentTime); v.g.gain.setTargetAtTime(0.0001, v.a.currentTime, 0.03); v.o.stop(v.a.currentTime + 0.2); }
      else if (v.on) midi.sendOff(n.m);
    } catch (_) { /* already ended */ }
  };
  if (viaMidi) { v.tm = setTimeout(() => { v.on = true; midi.sendNote(n.m, lenMs, 70); }, delayMs); return v; }
  try {
    const a = audio(), at = a.currentTime + Math.max(0, delayMs) / 1000 + 0.01, o = a.createOscillator(), g = a.createGain(), dur = Math.max(0.15, lenMs / 1000);
    o.type = 'triangle';
    o.frequency.value = 440 * Math.pow(2, (n.m - 69) / 12);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.16, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(a.destination);
    o.start(at);
    o.stop(at + dur + 0.05);
    Object.assign(v, { o, g, a });
  } catch (_) { /* no sound output: the run still goes on */ }
  return v;
}

export function appStop(P) {
  const A = P && P.ap;
  if (!A) return;
  for (const v of A.voices.values()) v.stop();
  A.voices.clear();
}

// A new run: the app's hand of these bars and window, and the check that the step still fits (the user's hand, the piece).
export function joinReset(P) {
  appStop(P);
  if (P.join && E.joinUser(P.join) !== P.hands) P.join = null;
  if (P.jn && P.jn.pend) { P.jn.pend = false; P.jn.i--; P.jn.clean = 0; } // the move was not made before this run (a key came first): the piece it was started on stays
  if (P.jn) {
    const q = P.jn.seq[P.jn.i], same = (a, b) => (a || []).join() === (b || []).join();
    if (!q || q.from !== P.from || q.to !== P.to || !same(q.win, P.win) || P.jn.hands !== P.hands) P.jn = null;
  }
  P.ap = P.join ? { notes: E.winNotes(E.sliceNotes(P.song, P.from, P.to, E.joinApp(P.join)), P.win).sort((a, b) => a.t - b.t), sounded: new Set(), voices: new Map(), prev: null, pace: 0 } : null;
}

// Free tempo: the user's step i was accepted (right key, or a wrong key that lets the run go on).
export function appStep(P, i) {
  const A = P.ap, st = P.steps[i];
  if (!A || !st || timed()) return;
  const now = performance.now(), ti = st.t;
  for (const [n, v] of A.voices) { if (v.at > now) { v.stop(); A.voices.delete(n); } else if (E.appCut(n, ti)) { v.stop(); A.voices.delete(n); } } // not yet sounded: dropped; held past its written end: cut
  A.pace = E.userPace(A.prev, { t: ti, at: now }, beatMsOf(P.song), A.pace);
  A.prev = { t: ti, at: now };
  const nx = P.steps[i + 1], r = E.appFollow(A.notes, A.sounded, ti, nx ? nx.t : Infinity, A.pace);
  r.skip.forEach((n) => A.sounded.add(n)); // left out when the user was faster than the app's spacing, or before the first step
  for (const n of r.now) { A.sounded.add(n); A.voices.set(n, appVoice(n, E.appLen(n, A.pace))); }
  for (const x of r.later) { A.sounded.add(x.n); A.voices.set(x.n, appVoice(x.n, E.appLen(x.n, A.pace), x.ms)); }
}

// In time: the line has started on the user's first note; the app's notes sound on the same clock.
export function appTimed(P, b0) {
  const A = P.ap;
  if (!A) return;
  A.pace = P.bm;
  const now = performance.now();
  for (const n of A.notes) {
    if (n.t < P.wt - 1e-6) continue; // before the user's first note: the line waits for that note, so does the app
    A.voices.set(n, appVoice(n, E.appLen(n, P.bm), Math.max(0, P.t0 + (n.t - b0.t) * P.bm - now)));
  }
}

const joinOk = (P) => !inSes(P) && !P.song.warm && !P.song.scale && E.sliceNotes(P.song, P.from, P.to, 'L').length > 0 && E.sliceNotes(P.song, P.from, P.to, 'R').length > 0;

export function joinPick(id) {
  const P = S.sp, step = E.JOIN_STEPS.find((x) => x.id === id);
  if (!P || !step) return;
  plateSet('fsetup', false); // the pick closes Options: the step and its count stand above the notes
  stopListen();
  const base = P.jn ? P.jn.base : { from: P.from, to: P.to };
  const seq = E.joinSeq(P.song, base.from, base.to, step.unit || 'whole', sbars());
  if (!seq.length) { P.fb = 'No notes in these bars'; P.fbc = 'warn'; return; }
  abandon('switched'); // before the hands change: the broken-off try keeps its own
  SC().hands = P.hands = step.hands;
  saveCfg();
  P.join = step.join;
  P.jopen = false;
  P.jn = { id, base, seq, i: 0, clean: 0, hands: step.hands };
  const q = seq[0];
  ST.jnGo = true;
  try { setRange(q.from, q.to, null, q.win); } finally { ST.jnGo = false; }
}

// A run of a join step ended (ok = clean): two clean tries move to the next piece, the last one marks the step done.
// The move is pending (J.pend) until it is made: at once after a Learn / Recall run (its result stays on screen), on the
// next Start in Rhythm / Performance (its graded result stays until then). joinMove also runs when Start / Restart is tapped.
export function joinAfter(P, ok) {
  const J = P.jn;
  if (!J) return;
  J.clean = ok ? J.clean + 1 : 0;
  if (J.clean < E.JOIN_CLEAN) return;
  J.clean = 0;
  if (J.i + 1 >= J.seq.length) { (P.jdone || (P.jdone = new Set())).add(J.id); return; }
  J.i++;
  J.pend = true;
  if (!timed()) { clearTimeout(P.jtm); P.jtm = setTimeout(() => { if (S.sp === P && P.jn === J && J.pend && S.screen === 'song' && !P.live) { joinMove(P, true); paintSong(); } }, 0); }
}

export function joinMove(P, keep) {
  const J = P && P.jn;
  if (!J || !J.pend) return;
  J.pend = false;
  clearTimeout(P.jtm);
  const q = J.seq[J.i], k = keep ? { lres: P.lres, lresK: P.lresK, res: P.res, fb: P.fb, fbc: P.fbc } : null;
  ST.jnGo = true;
  try { setRange(q.from, q.to, null, q.win); } finally { ST.jnGo = false; }
  if (k) Object.assign(P, k);
}

export function joinInfo() {
  const P = S.sp;
  if (!P || !joinOk(P)) return null;
  const J = P.jn, done = P.jdone || new Set(), sug = E.joinSuggest(done);
  const cur = J ? E.JOIN_STEPS.find((x) => x.id === J.id) : null;
  const base = J ? J.base : { from: P.from, to: P.to };
  const fin = !!(J && done.has(J.id) && J.i === J.seq.length - 1);
  const piece = J && J.seq.length > 1 ? 'piece ' + (J.i + 1) + ' of ' + J.seq.length + ' · ' : '';
  const status = !J ? '' : cur.label + ' · ' + (fin ? 'done: pick the next step' : J.pend ? 'clean twice · next piece (' + (J.i + 1) + ' of ' + J.seq.length + ') on Start' : piece + 'clean ' + J.clean + ' of ' + E.JOIN_CLEAN) + (P.join ? ' · app sounds the ' + (E.joinApp(P.join) === 'L' ? 'left' : 'right') + ' hand' : '');
  return { done: fin, open: !!P.jopen, where: SV.barsText(base.from, base.to), status, line: (cur || E.JOIN_STEPS[0]).line, steps: E.JOIN_STEPS.map((x) => ({ id: x.id, label: x.label, sub: x.sub, on: !!J && J.id === x.id, sug: x.id === sug && !(J && J.id === x.id) })) };
}
