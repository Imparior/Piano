// js/app/tries.js: where a song try begins and ends, told to whoever listens (the sound recorder, audio stage 4). Every mode
// calls tryOn when its run goes live and tryOff once the run is stored, or dropped.
import { ST } from './state.js';
import { noteError } from './diary.js';

export const TRY = { on: null, off: null };
let last = null; // { z0, e }: the zero of the run's key rows, the newest log entry before it
const newest = () => { const l = ST.prog && ST.prog.log; return l && l.length ? l[l.length - 1] : null; };
const tell = (f, ...a) => { if (f) try { f(...a); } catch (err) { noteError(err); } };

// t0 = the first note is the first key from here on: the key itself, or a little before the written first note
export function tryOn(P, t0 = P.t0) {
  last = { z0: P.t0, e: newest() };
  tell(TRY.on, P, t0, last.z0);
}
export function tryOff(P) {
  const l = last, e = newest();
  if (!l) return;
  last = null;
  tell(TRY.off, P, e !== l.e ? e : null, l.z0);
}
