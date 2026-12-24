// Songs: model, a small text format for arrangements, bars and phrases, practice steps, MIDI import.
// Pure: no DOM, no clock. Time is in beats (quarter note = 1).
//
// song = {
//   id, title, composer, source, keyName,
//   bpm,                                  original tempo (quarter notes per minute) = 100 %
//   tempos: [{ t, bpm }], sigs: [{ t, num, den }],
//   notes:  [{ m, t, d, h: 'R' | 'L', f }]  midi, start, duration, hand, finger (0 = none in the text format; MIDI imports
//                                          get automatic fingers, fingering.js); sorted by t, then m
//   phrases:[{ name, from, to }]           bar indexes, `to` exclusive
// }

import { metreOf, grid } from './clock.js';
import { parseName, octaveOf } from './theory.js';
import { fingerSong } from './fingering.js';

const EPS = 1 / 48; // onsets closer than this are simultaneous
const HANDS = ['R', 'L'];

// ---------- text format ----------
// One string per hand, bars split by '|', tokens split by spaces. Token = pitch:beats[:finger]
//   pitch  "Bb4", "F#3", "E♭5", a chord "G3+D4" (fingers "5+1"), or "r" for a rest
//   beats  quarter = 1, eighth = .5, dotted half = 3
// Returns { notes, barLens } so callers (and tests) can check that every bar is full.
export function parseHand(text, h, start = 0) {
  const notes = [];
  const barLens = [];
  let t = start;
  for (const bar of text.split('|')) {
    const toks = bar.trim().split(/\s+/).filter(Boolean);
    if (!toks.length) continue;
    let len = 0;
    for (const tok of toks) {
      const [pitch, beats, fing = ''] = tok.split(':');
      const d = Number(beats);
      if (!(d > 0)) throw new Error('Bad duration in "' + tok + '"');
      if (pitch !== 'r') {
        const ps = pitch.split('+');
        const fs = fing.split('+');
        ps.forEach((pn, i) => notes.push({ m: midiOf(pn), t, d, h, f: Number(fs[i]) || 0 }));
      }
      t += d;
      len += d;
    }
    barLens.push(len);
  }
  return { notes, barLens };
}

// Timed text format, for parts a bar-by-bar line cannot hold (a note held under other notes of the same hand, a long
// note across bars): one string per bar, tokens split by spaces. Token = pitch@beat:beats[:finger], a chord
// "G3+D4@0:3:5+1"; beat = where in the bar the note starts (0 = the downbeat). barLen = beats per bar (3/4 = 3), or one
// length per bar for a piece whose metre changes (Nuvole Bianche: 4/4 bars of 4 beats, 12/8 bars of 6).
export function parseTimed(barsText, h, barLen) {
  const notes = [];
  const starts = Array.isArray(barLen) ? barLen.reduce((a, l, i) => (a.push(i ? a[i - 1] + barLen[i - 1] : 0), a), []) : null;
  barsText.forEach((bar, i) => {
    const at = starts ? starts[i] : i * barLen;
    if (starts && at === undefined) throw new Error('No length for bar ' + (i + 1));
    for (const tok of bar.trim().split(/\s+/).filter(Boolean)) {
      const mt = /^([^@]+)@([\d.]+):([\d.]+)(?::([\d+]+))?$/.exec(tok);
      if (!mt || !(Number(mt[3]) > 0)) throw new Error('Bad token "' + tok + '"');
      const fs = (mt[4] || '').split('+');
      mt[1].split('+').forEach((pn, k) => notes.push({ m: midiOf(pn), t: at + Number(mt[2]), d: Number(mt[3]), h, f: Number(fs[k]) || 0 }));
    }
  });
  return notes;
}

// "Bb4" -> 70. Middle C is C4 = 60.
export function midiOf(name) {
  const mt = /^(.+?)(-?\d)$/.exec(name.trim());
  const p = mt && parseName(mt[1]);
  if (!p) throw new Error('Bad note "' + name + '"');
  const letterPc = [0, 2, 4, 5, 7, 9, 11][p.l];
  // octave follows the letter, so B#3 = C4 and Cb4 = B3
  let acc = p.pc - letterPc;
  if (acc > 6) acc -= 12;
  if (acc < -6) acc += 12;
  return (Number(mt[2]) + 1) * 12 + letterPc + acc;
}

// Note name with octave for a song in a flat or sharp key: label(70, true) = "B♭4".
const SH = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FL = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
// spell = { [pitch class]: name } for the few keys a piece spells against its setting (accomp.js spellOf: F♯ of a D
// chord in a piece written with flats).
export const noteLabel = (m, flats = false, spell = null) => { const pc = ((m % 12) + 12) % 12; return ((spell && spell[pc]) || (flats ? FL : SH)[pc]) + octaveOf(m); };

export function makeSong({ id, title, composer = '', source = '', keyName = '', flats = false, bpm = 100, sig = [4, 4], rh = '', lh = '', phrases = null, tempos = null, sigs = null }) {
  const notes = [...parseHand(rh, 'R').notes, ...parseHand(lh, 'L').notes];
  const song = {
    id, title, composer, source, keyName, flats, bpm,
    tempos: tempos || [{ t: 0, bpm }],
    sigs: sigs || [{ t: 0, num: sig[0], den: sig[1] }],
    notes: sortNotes(notes),
    phrases: [],
  };
  song.phrases = phrases || suggestPhrases(song);
  return song;
}

const sortNotes = (ns) => ns.sort((a, b) => a.t - b.t || a.m - b.m);
export const songEnd = (song) => song.notes.reduce((a, n) => Math.max(a, n.t + n.d), 0);

// ---------- bars ----------
// [{ i, t, len, num, den }] covering the whole song. len in beats (3/4 = 3, 6/8 = 3).
export function bars(song) {
  const end = songEnd(song);
  const sigs = song.sigs && song.sigs.length ? song.sigs : [{ t: 0, num: 4, den: 4 }];
  const out = [];
  let t = 0, si = 0;
  while (t < end - EPS || !out.length) {
    while (si + 1 < sigs.length && sigs[si + 1].t <= t + EPS) si++;
    const s = sigs[si];
    let len = (s.num * 4) / s.den;
    // a time signature change in the middle of a bar starts a new bar there
    if (si + 1 < sigs.length && sigs[si + 1].t < t + len - EPS) len = sigs[si + 1].t - t;
    out.push({ i: out.length, t, len, num: s.num, den: s.den });
    t += len;
    if (out.length > 5000) break;
  }
  return out;
}

const barStart = (bs, i) => (i >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[Math.max(0, i)].t);

// Notes of bars [from, to) for the hands asked ('R', 'L' or 'B' for both).
export function sliceNotes(song, from, to, hands = 'B', bs = bars(song)) {
  const a = barStart(bs, from), b = barStart(bs, to);
  return song.notes.filter((n) => n.t >= a - EPS && n.t < b - EPS && (hands === 'B' || n.h === hands));
}

// ---------- beat windows (0.42.0, practice upgrade thread R) ----------
// A run may cover only some beats of its bars: win = [from, to) in absolute song beats (quarter = 1), by note onset.
// The range stays the enclosing whole bars; the window rides beside it (run field `win`). A note that starts before the
// window and is still held inside it is not asked for (it was struck before the window opened); a note that starts
// inside keeps its whole written length, also past the window's end.
const r48 = (b) => Math.round(b * 48) / 48;
export const barsEnd = (bs) => bs[bs.length - 1].t + bs[bs.length - 1].len;
export const inWin = (t, win) => !win || (t >= win[0] - 1e-6 && t < win[1] - 1e-6);
export const winNotes = (notes, win) => (win ? notes.filter((n) => inWin(n.t, win)) : notes);
// One beat of a bar in quarters: 4 / den, a compound metre (6/8, 9/8, 12/8) counts dotted quarters.
export const beatLen = (b) => (b.den === 8 && b.num % 3 === 0 && b.num > 3 ? 1.5 : 4 / (b.den || 4));
// The metronome's click: one per beat of the bar's metre (clock.js metreOf). 0.63.0: a dotted quarter in 6/8, 9/8 and 12/8.
// Stage W1-A (2026-12-18): 2/2 clicks half notes and 3/8, 5/8, 7/8 click eighths (they clicked quarters, a 3/8 bar unevenly).
export const clickUnit = (b) => metreOf(b).unit;
// The clicks of a run from bar `from` up to beat `end` (absolute): [{ b: beats after bar `from` starts, acc: the bar's first
// beat, lvl }]. A range over a change of metre clicks each bar's own beats, each bar accented on its first beat.
export function clickList(bs, from, end) {
  return grid(bs, from, end, 1).map((c) => ({ b: c.b, acc: c.acc, lvl: c.lvl }));
}
// The window clipped to bars [from, to): null when it is missing, empty, or covers the whole bars (then it is no window).
export function clipWin(win, from, to, bs) {
  if (!Array.isArray(win) || win.length !== 2 || !bs || !bs.length || from < 0 || to > bs.length || to <= from) return null;
  const a0 = bs[from].t, z0 = to >= bs.length ? barsEnd(bs) : bs[to].t;
  const a = r48(Math.max(a0, +win[0])), z = r48(Math.min(z0, +win[1]));
  if (!isFinite(a) || !isFinite(z) || z - a < 1e-6) return null;
  if (Math.abs(a - a0) < 1e-6 && Math.abs(z - z0) < 1e-6) return null;
  return [a, z];
}
// Whole bars that enclose a window: { from, to } (bar indexes, `to` exclusive).
export function winBars(win, bs) {
  const at = (t) => { const i = bs.findIndex((b) => t < b.t + b.len - 1e-6); return i < 0 ? bs.length - 1 : i; };
  return { from: at(win[0]), to: Math.min(bs.length, at(win[1] - 1 / 96) + 1) }; // the last note starts at least 1/48 before the end
}
// The practice window around the seam INTO bar `bar` (the bar a stop led into, as trouble() / runStops name it).
// level 0 = the last beat of bar-1 and the first beat of bar; 1 = one whole bar each side; 2 = two bars each side;
// 3+ = none (the caller goes back to its own range). Clipped to the piece. Returns { from, to, win } (win null = whole bars).
export function seamWindow(song, bar, level = 0, bs = bars(song)) {
  const n = bs.length;
  bar = Math.max(0, Math.min(n - 1, bar | 0));
  if (level <= 0) {
    const B = bs[bar], A = bar > 0 ? bs[bar - 1] : null;
    const a = A ? B.t - Math.min(beatLen(A), A.len) : B.t, z = B.t + Math.min(beatLen(B), B.len);
    const from = A ? bar - 1 : bar, to = bar + 1;
    return { from, to, win: clipWin([a, z], from, to, bs) };
  }
  const k = Math.min(level, 2), from = Math.max(0, bar - k), to = Math.min(n, bar + k);
  return { from, to: Math.max(to, from + 1), win: null };
}

// ---------- phrases ----------
// Up to `max` bars each. Prefer to end a phrase after a bar that is followed by a rest or a long held note
// (no new onset for at least a beat), as late as possible. A single leftover bar joins the previous phrase.
export function suggestPhrases(song, max = 4) {
  const bs = bars(song);
  const onsets = [...new Set(song.notes.map((n) => Math.round(n.t * 48) / 48))].sort((a, b) => a - b);
  const breathAfter = (i) => {
    const end = barStart(bs, i + 1);
    const before = onsets.filter((t) => t < end - EPS);
    const next = onsets.find((t) => t >= end - EPS);
    if (!before.length || next === undefined) return true;
    const lastNoteEnd = Math.max(...song.notes.filter((n) => Math.abs(n.t - before[before.length - 1]) < EPS).map((n) => n.t + n.d));
    return next - before[before.length - 1] >= 2 || next - lastNoteEnd >= 1 - EPS;
  };
  const out = [];
  let from = 0;
  while (from < bs.length) {
    let to = Math.min(bs.length, from + max);
    for (let i = to - 1; i > from; i--) if (i + 1 < to && breathAfter(i) && i + 1 - from >= 2) { to = i + 1; break; }
    if (bs.length - to === 1 && to - from < max + 1) to = bs.length;
    out.push({ name: 'Phrase ' + (out.length + 1), from, to });
    from = to;
  }
  return out;
}

// Notes that start inside bars [from, to) for hands h ('R' | 'L', anything else = both): a phrase with none is only a
// held note dying away or a pause, there is nothing to press in it (0.62.3: Nuvole Bianche bars 13-15).
export function phraseOnsets(song, p, h = 'B') {
  const bs = bars(song);
  if (!bs.length || p.to <= p.from) return 0;
  const a = bs[Math.max(0, p.from)].t - EPS, b = barStart(bs, p.to) - EPS;
  return song.notes.filter((n) => (h === 'R' || h === 'L' ? n.h === h : true) && n.t >= a && n.t < b).length;
}

// A phrase with no onset in either hand joins the phrase before it (the first one, the one after): no practice range
// is only silence.
export function joinSilentPhrases(song, phrases) {
  const out = [];
  let carry = null;
  for (const p of phrases) {
    if (phraseOnsets(song, p) === 0) {
      if (out.length) out[out.length - 1] = { ...out[out.length - 1], to: p.to };
      else carry = p;
      continue;
    }
    out.push(carry ? { ...p, from: carry.from } : { ...p });
    carry = null;
  }
  return out;
}

// ---------- practice steps ----------
// Group notes by onset. A step = keys to press together: { t, ids: [midi], notes: [..], exact: true }.
export function steps(notes) {
  const out = [];
  for (const n of notes) {
    const last = out[out.length - 1];
    if (last && Math.abs(n.t - last.t) < EPS) {
      last.notes.push(n);
      if (!last.ids.includes(n.m)) last.ids.push(n.m);
    } else out.push({ t: n.t, ids: [n.m], notes: [n], exact: true });
  }
  return out;
}

// Keyboard range for a set of notes: whole octaves from C to B, at least `minOct` octaves.
export function keyRange(notes, minOct = 2) {
  if (!notes.length) return [48, 48 + 12 * minOct - 1];
  let lo = Math.min(...notes.map((n) => n.m)), hi = Math.max(...notes.map((n) => n.m));
  lo = lo - (lo % 12);
  hi = hi - (hi % 12) + 11;
  while ((hi - lo + 1) / 12 < minOct) { if ((hi - lo + 1) / 12 % 2) lo -= 12; else hi += 12; }
  return [Math.max(21, lo), Math.min(108, hi)];
}

// ---------- MIDI import ----------
const trackPitch = (t) => (t.notes.length ? t.notes.reduce((s, n) => s + n.m, 0) / t.notes.length : 0);

// Suggest a hand per track: 'R', 'L', 'S' (split at middle C) or '-' (skip). Track names win when they say so.
export function suggestHands(mid) {
  const withNotes = mid.tracks.filter((t) => t.notes.length);
  const out = {};
  for (const t of mid.tracks) out[t.index] = '-';
  const named = (t) => (/\b(right|rh|r\.?h\.?|treble|melody)\b/i.test(t.name) ? 'R' : /\b(left|lh|l\.?h\.?|bass)\b/i.test(t.name) ? 'L' : '');
  if (withNotes.length === 1) { out[withNotes[0].index] = named(withNotes[0]) || 'S'; return out; }
  const sorted = [...withNotes].sort((a, b) => trackPitch(b) - trackPitch(a));
  sorted.forEach((t, i) => {
    out[t.index] = named(t) || (sorted.length === 2 ? (i === 0 ? 'R' : 'L') : trackPitch(t) >= 60 ? 'R' : 'L');
  });
  return out;
}

// Build a song from a parsed MIDI file. assign = { [trackIndex]: 'R' | 'L' | 'S' | '-' }.
// Onsets and durations are rounded to 1/24 beat so slightly loose files still line up.
export function fromMidi(mid, assign, { id, title = 'Imported song', source = 'MIDI file' } = {}) {
  const q = (x) => Math.round(x * 24) / 24;
  const notes = [];
  for (const t of mid.tracks) {
    const a = assign[t.index] || '-';
    if (a === '-') continue;
    for (const n of t.notes) {
      const h = a === 'S' ? (n.m >= 60 ? 'R' : 'L') : a;
      notes.push({ m: n.m, t: q(n.tick / mid.ppq), d: Math.max(1 / 8, q(n.dur / mid.ppq)), h, f: 0 });
    }
  }
  // drop exact duplicates (same key, same hand, same onset)
  const seen = new Set();
  const uniq = sortNotes(notes).filter((n) => { const k = n.h + n.m + '@' + n.t; if (seen.has(k)) return false; seen.add(k); return true; });
  const tempos = mid.tempos.map((x) => ({ t: q(x.tick / mid.ppq), bpm: Math.round((60000000 / x.us) * 10) / 10 }));
  const sigs = mid.timeSigs.map((x) => ({ t: q(x.tick / mid.ppq), num: x.num, den: x.den }));
  const song = { id: id || 'midi-' + hash(title + uniq.length + (uniq[0] ? uniq[0].m : '')), title, composer: '', source, keyName: '', flats: false, bpm: tempos[0].bpm, tempos, sigs, notes: uniq, phrases: [] };
  // 0.89.0: the sustain pedal of the file, state changes only: [[beat, 1|0]] (pedal.js pedalFromCC)
  const cc64 = [];
  for (const e of mid.pedal || []) if ((cc64.length ? cc64[cc64.length - 1][1] : 0) !== +e.down) cc64.push([q(e.tick / mid.ppq), +e.down]);
  if (cc64.length) song.cc64 = cc64;
  // start at the first bar that has notes (skip silent lead-in bars)
  song.phrases = suggestPhrases(song).filter((p) => sliceNotes(song, p.from, p.to).length);
  return fingerSong(song); // a MIDI file has no fingers: every note gets a playable one (0.27.1)
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

// Is this a song object we can use (for stored and imported songs)?
export function validSong(s) {
  return !!s && typeof s.id === 'string' && typeof s.title === 'string' && Number.isFinite(s.bpm) && s.bpm > 0 &&
    Array.isArray(s.notes) && s.notes.every((n) => Number.isFinite(n.m) && Number.isFinite(n.t) && Number.isFinite(n.d) && HANDS.includes(n.h)) &&
    Array.isArray(s.phrases) && Array.isArray(s.sigs);
}
