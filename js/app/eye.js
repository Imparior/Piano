// js/app/eye.js: The eye: letters only while the button is held.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import { S } from './store.js';
import { ST } from './state.js';
import { running, sbars, sview, timed } from './songcore.js';
import { cal } from './songact.js';
import { paintSong } from './songpaint.js';

// ---- the eye (0.44.0, plan "Practice upgrade" thread B, Viktor 2026-12-14) ----
// Note letters (C4, F♯4) show on the song screen only while the eye button, or the ` key, is held; never saved, never
// automatic, off again at pointerup / pointercancel / lost capture / blur / tab hidden / another screen / run end. Each hold is
// a row of the run: [ms from the run's zero (the key rows' zero), ms held, bar (0-based), beat in the bar (1-based), step,
// [expected midis], hands]. A hold is information, not a mistake: it never sets `hint`. Runs before 0.44.0 have no `names`.
export const eye = { on: false, src: null, pid: null, open: null, row: null, at: 0 };
const HOLD = 350; // ms: a longer press of Letters is a hold (0.103.0: the same button; a tap leaves the letters on)

export const eyeAlive = () => S.screen === 'song' && !!S.sp && !!ST.kb && sview() !== 'perf' && sview() !== 'blank' && !cal; // nothing to name on a blank panel or in Performance

const eyeLogging = (P) => !!P.steps.length && !P.rev && (timed() ? P.rs !== 'done' : !P.m.done);

function eyeNow(P, at) {
  const idx = timed() ? E.stepAtBeat(P.steps, running(P) && P.T ? P.T.beatAt(at - (P.lat || 0)) : 0) : P.idx;
  const h = E.holdStart(P.steps, idx, sbars(), at, P.hands);
  return h && { P, ...h };
}

function eyeShut(at, force) {
  const r = eye.open;
  eye.open = null;
  if (r && r.P === S.sp && (force || eyeLogging(r.P))) (r.P.eyeRows || (r.P.eyeRows = [])).push(eye.row = { ...r, dur: Math.max(0, at - r.at) });
}

export function eyeOn(src) {
  if (eye.on || !eyeAlive()) return;
  eye.on = true; eye.src = src; eye.row = null; eye.at = src === 'ptr' ? performance.now() : 0;
  eye.open = eyeNow(S.sp, performance.now());
  ST.dirty = true; paintSong();
}

export function eyeOff(quiet, force) {
  if (!eye.on) return;
  eye.on = false; eye.src = null;
  eyeShut(performance.now(), force);
  if (!quiet) { ST.dirty = true; paintSong(); }
}

// The click that ends a press of Letters: true = it was a tap (the switch); a hold only showed the letters while it lasted.
// A tap is not a look of the run, so its row goes.
export function eyeTap() {
  const hold = eye.at && performance.now() - eye.at > HOLD, r = eye.row, P = S.sp;
  eye.at = 0; eye.row = null;
  if (hold) return false;
  if (r && P && P.eyeRows) P.eyeRows = P.eyeRows.filter((x) => x !== r);
  return true;
}

export const eyeRowsOf = (P) => E.holdRows(P.eyeRows, P.t0, timed() ? P.lat || 0 : 0);

export const eyeUp = (e) => { if (eye.src === 'ptr' && e.pointerId === eye.pid) { eye.pid = null; eyeOff(); } };
