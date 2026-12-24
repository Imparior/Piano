// js/app/replay.js: Flow "Hear it" (stage F5, brief §7). After a pass he hears his own playing exactly as it was, the
// written notes at his tempo or the song's, both in turn, or both together; one move of the result or the whole pass.
// The takes come from js/engine/replay.js, the sound from the one clock (transport.js playTake), and the Flow cursor
// follows whatever sounds. State: P.flow.cmp = { what 'mine'|'own'|'tgt'|'both'|'over', span (a move of the result, null =
// the whole pass), more, out (null = the piano when it is connected | 'phone'), at, lit, part (while it sounds) }.
import * as E from '../engine/index.js';
import { ST } from './state.js';
import { S, toast } from './store.js';
import { beatMsOf, latMs } from './songcore.js';
import * as TR from './transport.js';
import { audio, metroDrop, stopListen } from './listen.js';
import { paintSong } from './songpaint.js';

export const playing = () => !!(ST.listen && ST.listen.replay);
export function compareStop() { if (playing()) stopListen(); }

export const pianoOut = () => !!(S.midi && S.midi.outputId && (S.midi.outputs || []).some((x) => x.id === S.midi.outputId && x.connected));

/* ---------- the piano may send back what it is sent ---------- */
// A key or pedal the app sent itself must not count as his playing: each message to the piano is remembered until it could
// have come back, and the first input that matches it is dropped.
const ECHO_EARLY = 30, ECHO_LATE = 300; // ms round its send time (BLE MIDI takes tens of ms each way)
let sent = [];
export const remember = (x) => { sent.push(x); if (sent.length > 600) sent.splice(0, 200); };
function take(t, same) {
  if (!sent.length) return false;
  sent = sent.filter((x) => x.at + ECHO_LATE >= t);
  const i = sent.findIndex((x) => same(x) && t >= x.at - ECHO_EARLY);
  if (i < 0) return false;
  sent.splice(i, 1);
  return true;
}
export const echoNote = (m, t) => take(t, (x) => x.m === m);
export const echoPedal = (down, t) => take(t, (x) => x.pedal === down);

/* ---------- the takes ---------- */
// His own tempo of that pass (ms per quarter); a try too short to measure it: the tempo set for the song
// (a guided pass: the tempo of its click)
export const ownBm = (P, res) => (res.guide ? 60000 / res.guide.bpm : res.r.conf !== 'low' && res.r.bm ? res.r.bm : beatMsOf(P.song));
export const targetBm = (P) => 60000 / (P.song.bpm || 80);

export function takeOf(P, res, cmp) {
  const s = P.song, written = E.sliceNotes(s, res.from, res.to, res.hands);
  let span = null;
  if (cmp.span != null) {
    const g = res.r.gaps[cmp.span], B = g && res.bars[g.bar];
    span = g && E.gapSpan(res.r, cmp.span, E.REPLAY.side * E.beatLen(B));
  }
  const mine = () => E.mineTake({ keys: res.keys, ped: res.ped, written, evs: res.r.evs, ...(span ? { fromMs: span.fromMs, toMs: span.toMs } : {}) });
  // the same bars as he played: a pass he broke off ends where he did
  const ref = (bm) => E.refTake({ notes: written, bm, from: span ? span.from : res.bars[res.from].t, to: span ? span.to : res.end && res.r.reach != null ? res.r.reach : Infinity });
  if (cmp.what === 'mine') return mine();
  if (cmp.what === 'own') return ref(ownBm(P, res));
  if (cmp.what === 'tgt') return ref(targetBm(P));
  if (cmp.what === 'both') return E.alternate(mine(), ref(ownBm(P, res)));
  return E.together(mine(), ref(ownBm(P, res)));
}

/* ---------- play ---------- */
export function comparePlay(P) {
  stopListen();
  const F = P.flow, res = F && F.res, cmp = F && F.cmp;
  if (!res || !cmp) return;
  const t = takeOf(P, res, cmp);
  takeStart(P, t, {
    out: cmp.out,
    onBegin: () => Object.assign(cmp, { at: t.marks.length ? t.marks[0][1] : null, lit: [], part: t.parts ? 0 : null }),
    onFrame: (at, lit, part) => Object.assign(cmp, { at, lit, part }),
  });
}

// Play a take on the one clock, the cursor following it (Compare; the trainer's Listen): onFrame(beat, sounding notes,
// which half of "both in turn") when something changes, onEnd() when it played to the end.
export function takeStart(P, t, { out: want = null, onBegin = null, onFrame, onEnd = null } = {}) {
  const F = P.flow;
  stopListen();
  if (!t.notes.length) { toast('Nothing to play here.'); return false; }
  const out = pianoOut() && want !== 'phone' ? 'midi' : 'phone';
  try { audio(); } catch (_) { /* the clock is the sound context */ }
  if (!ST.actx) { toast('No sound output available'); return false; }
  metroDrop();
  const J = TR.playTake(t, { out, lead: 120, sent: remember, alive: () => S.screen === 'song' && S.sp === P && P.flow === F });
  ST.listen = { tms: [], raf: 0, job: J, replay: true };
  if (onBegin) onBegin();
  let was = '';
  const frame = () => {
    if (!ST.listen || ST.listen.job !== J) return;
    if (!TR.running(J)) { stopListen(); if (onEnd) onEnd(); ST.dirty = true; paintSong(); return; }
    const ms = performance.now() - latMs().ms - J.t0; // what is heard now
    const at = E.beatAtMs(t.marks, ms), lit = ms < 0 ? [] : E.soundingAt(t.notes, ms), part = t.parts ? (ms >= t.parts[1] ? 1 : 0) : null;
    const sig = [at, part, ...lit.map((n) => n.m)].join();
    if (sig !== was || ST.dirty) { was = sig; onFrame(at, lit, part); paintSong(); }
    ST.listen.raf = requestAnimationFrame(frame);
  };
  ST.listen.raf = requestAnimationFrame(frame);
  if (!onBegin) onFrame(t.marks.length ? t.marks[0][1] : null, []);
  ST.dirty = true;
  paintSong();
  return true;
}
