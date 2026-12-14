// Join hands (0.45.0, practice upgrade thread F): the user plays one hand, the app sounds the other; then both hands in
// smaller and smaller pieces. Pure logic; the sound and the run flow live in app.js (section "join hands").
// Written notes are never changed: the app part is the other hand's notes of the same bars and window.
import { bars as songBars, sliceNotes, winNotes, clipWin, beatLen } from './song.js';

export const JOIN_CLEAN = 2; // clean tries in a row before the beat / bar / two bars move on
export const JOIN_STEPS = [
  { id: 'right', label: 'You right + app left', sub: 'App sounds the left hand', hands: 'R', join: 'appL', unit: null, line: 'You play the right hand. The app sounds the left hand as you move from note to note; its notes are never counted as your keys.' },
  { id: 'left', label: 'You left + app right', sub: 'App sounds the right hand', hands: 'L', join: 'appR', unit: null, line: 'You play the left hand. The app sounds the right hand as you move; its notes are never counted as your keys.' },
  { id: 'beat', label: 'Both hands, beat by beat', sub: 'One beat at a time', hands: 'B', join: null, unit: 'beat', line: 'Both hands on one beat, repeated; moves to the next beat after 2 clean tries.' },
  { id: 'bar', label: 'Both hands, bar by bar', sub: 'One bar at a time', hands: 'B', join: null, unit: 'bar', line: 'Both hands on one bar at a time, each after 2 clean tries.' },
  { id: 'two', label: 'Join two bars', sub: 'Across one bar line at a time', hands: 'B', join: null, unit: 'two', line: 'Both hands across one bar line at a time, each after 2 clean tries.' },
  { id: 'whole', label: 'Whole fragment', sub: 'Start to end', hands: 'B', join: null, unit: 'whole', line: 'Both hands, the whole fragment from start to end.' },
];

// The hand the user plays / the app sounds for a join value ('appL' = the app sounds the left hand).
export const joinUser = (join) => (join === 'appL' ? 'R' : join === 'appR' ? 'L' : null);
export const joinApp = (join) => (join === 'appL' ? 'L' : join === 'appR' ? 'R' : null);

// The pieces of a fragment for a join step: [{ from, to, win }]. Pieces without a note in either hand are left out.
export function joinSeq(song, from, to, unit, bs = songBars(song)) {
  const has = (f, t, win) => winNotes(sliceNotes(song, f, t, 'B', bs), win).length > 0;
  const out = [];
  if (unit === 'beat') {
    for (let b = from; b < to; b++) {
      const B = bs[b];
      for (let k = 0; k < Math.ceil(B.len - 1e-6); k++) {
        const win = clipWin([B.t + k, Math.min(B.t + k + 1, B.t + B.len)], b, b + 1, bs);
        if (has(b, b + 1, win || [B.t, B.t + B.len])) out.push({ from: b, to: b + 1, win });
      }
    }
  } else if (unit === 'bar') {
    for (let b = from; b < to; b++) if (has(b, b + 1, null)) out.push({ from: b, to: b + 1, win: null });
  } else if (unit === 'two' && to - from >= 2) {
    for (let b = from; b + 1 < to; b++) out.push({ from: b, to: b + 2, win: null });
  } else out.push({ from, to, win: null });
  return out;
}

// The step the app marks as suggested: the first one not done on this visit. done = Set of step ids.
export const joinSuggest = (done) => (JOIN_STEPS.find((s) => !done.has(s.id)) || JOIN_STEPS[JOIN_STEPS.length - 1]).id;

// ---- free tempo: the app follows the user's steps ----
const EPS = 1e-6;
// Ms per beat the user is playing at: from the last two accepted steps, kept between 0.4x and 2.5x of the written tempo.
// prev = { t (beat), at (ms) } of the step before, cur = same for this step, def = ms per beat at the song's tempo.
export function userPace(prev, cur, def, last) {
  const base = last || def;
  if (!prev || cur.t - prev.t < EPS || cur.at <= prev.at) return base;
  const raw = (cur.at - prev.at) / (cur.t - prev.t), c = Math.max(def * 0.4, Math.min(def * 2.5, raw));
  return last ? (last + c) / 2 : c;
}
// What the app does when the user's step at beat `ti` is accepted. notes = the app hand's notes (sorted by onset),
// sounded = Set of notes already played or skipped, nextT = onset of the user's next step (Infinity after the last).
// Returns { now: notes that sound with this step (same onset), later: [{ n, ms }] spaced by the user's pace, never reaching
// the next step, skip: notes before this step that never sounded (left out, not squeezed in) }.
export function appFollow(notes, sounded, ti, nextT, pace) {
  const now = [], later = [], skip = [];
  for (const n of notes) {
    if (sounded.has(n)) continue;
    if (n.t < ti - EPS) skip.push(n);
    else if (n.t < ti + EPS) now.push(n);
    else if (n.t < nextT - EPS) {
      let ms = (n.t - ti) * pace;
      if (nextT !== Infinity) ms = Math.min(ms, (nextT - ti) * pace * 0.9);
      later.push({ n, ms });
    }
  }
  return { now, later, skip };
}
// A held app note stops when the user's step moves to or past its written end.
export const appCut = (n, ti) => n.t + n.d <= ti + EPS;
// Length of an app note in ms at the user's pace (written length, a little short so repeats are heard).
export const appLen = (n, pace) => Math.max(150, n.d * pace * 0.95);
