// What a fragment of a piece asks of the player (plan "Guided learning", thread A; Viktor 2026-12-16 "Как советуешь"),
// and the "Understand" lines shown before a new fragment. Pure: no DOM, no clock. Read only: the arrangement is never
// changed (Viktor: never change the notes of his piece).
//
//   pieceNeeds(song, from, to)     -> { bars, notes, range, staff, positions, moves, intervals, repeats, shifts, rhythm, terms }
//     notes      [{ m, name, n }] every key of the fragment, low to high, n = times it sounds
//     range      { R: { lo, hi, loName, hiName }, L: ... } per hand
//     staff      { R: 'treble' | 'bass' | 'both', L: ... } where the hand's notes sit (middle C and up = treble)
//     positions  [{ bar, hand, keys: [m], names, span }] the keys of each hand in each bar (a bar = one position here;
//                lhmap.js of thread C splits a bar where the hand moves inside it)
//     moves      [{ bar, hand, from: [m], to: [m], semis }] where a hand's keys change from the bar before (lowest key)
//     intervals  { inside: [{ bar, hand, lo, hi, semis, name }] two keys struck together (each distinct pair once),
//                  melodic: [{ semis, name, n }] steps between notes one after the other in a hand, by size }
//     repeats    [{ bar, hand, m, name, n }] the same key struck n times in a row (n >= 2) in a bar
//     shifts     moves of 5 semitones or more (the hand has to travel)
//     rhythm     [{ hand, figure, bars: [bar] }] distinct rhythm figures (onset lengths in beats), with their bars
//     terms      words a lesson on this fragment uses (interval names, octave, chord, rest, tie) for the term gate (thread D)
//   understandLines(song, from, to) -> [string] text templates, no free prose: which hand repeats, which bars are new,
//     where the left hand moves. Example (Shchedryk bars 13-16): "Right hand: the same bar as before." and "Left hand: a
//     new position in every bar, each played 4 times: E♭3 + C4, G3 + D4, C4 + E♭4, G3 + D4."

import { bars, noteLabel } from './song.js';
import { INTERVALS } from './theory.js';
import { patterns } from './piece.js';

const EPS = 1e-6;
const q = (x) => Math.round(x * 48) / 48;
const inBar = (n, b) => n.t >= b.t - EPS && n.t < b.t + b.len - EPS;
const ivName = (s) => (s > 12 ? (INTERVALS[s % 12] ? INTERVALS[s % 12].name + ' + octave' : s + ' semitones') : INTERVALS[s].name);
const HAND = { R: 'Right hand', L: 'Left hand' };

// Onsets of one hand in one bar: [{ t, keys: [m] }], keys low to high.
function onsets(song, b, h) {
  const m = new Map();
  for (const n of song.notes) if (n.h === h && inBar(n, b)) { const k = q(n.t); if (!m.has(k)) m.set(k, { t: k, d: n.d, keys: [] }); m.get(k).keys.push(n.m); }
  return [...m.values()].sort((x, y) => x.t - y.t).map((o) => ({ ...o, keys: [...new Set(o.keys)].sort((x, y) => x - y) }));
}

export function pieceNeeds(song, from = 0, to = null, bs = bars(song)) {
  to = to == null ? bs.length : Math.min(to, bs.length);
  const name = (m) => noteLabel(m, !!song.flats);
  const hands = ['R', 'L'].filter((h) => song.notes.some((n) => n.h === h));
  const notes = new Map();
  const range = {}, staff = {}, positions = [], moves = [], inside = [], melodic = new Map(), repeats = [], figures = new Map(), terms = new Set();
  const pairs = new Set();
  for (const h of hands) {
    let lo = Infinity, hi = -Infinity, prevKeys = null, prevLast = null;
    for (let b = from; b < to; b++) {
      const os = onsets(song, bs[b], h);
      if (!os.length) continue;
      const keys = [...new Set(os.flatMap((o) => o.keys))].sort((x, y) => x - y);
      for (const k of os.flatMap((o) => o.keys)) { const x = notes.get(k) || { m: k, name: name(k), n: 0 }; x.n++; notes.set(k, x); }
      lo = Math.min(lo, keys[0]); hi = Math.max(hi, keys[keys.length - 1]);
      positions.push({ bar: b, hand: h, keys, names: keys.map(name), span: keys[keys.length - 1] - keys[0] });
      if (prevKeys && prevKeys.join() !== keys.join()) moves.push({ bar: b, hand: h, from: prevKeys, to: keys, semis: keys[0] - prevKeys[0] });
      prevKeys = keys;
      // two or more keys together: each distinct pair of neighbours once
      for (const o of os) {
        if (o.keys.length > 1) terms.add('chord');
        for (let i = 1; i < o.keys.length; i++) {
          const k = h + ':' + o.keys[i - 1] + ':' + o.keys[i];
          if (pairs.has(k)) continue;
          pairs.add(k);
          const s = o.keys[i] - o.keys[i - 1];
          inside.push({ bar: b, hand: h, lo: o.keys[i - 1], hi: o.keys[i], semis: s, name: ivName(s), names: [name(o.keys[i - 1]), name(o.keys[i])] });
        }
      }
      // one after the other: the top key of each onset (the melody of that hand)
      for (const o of os) {
        const top = o.keys[o.keys.length - 1];
        if (prevLast != null && top !== prevLast) { const s = Math.abs(top - prevLast); melodic.set(s, (melodic.get(s) || 0) + 1); }
        prevLast = top;
      }
      // the same key (or chord) struck again right after itself
      let run = 1;
      for (let i = 1; i <= os.length; i++) {
        if (i < os.length && os[i].keys.join() === os[i - 1].keys.join()) { run++; continue; }
        if (run >= 2) repeats.push({ bar: b, hand: h, m: os[i - 1].keys[0], keys: os[i - 1].keys, name: os[i - 1].keys.map(name).join(' + '), n: run });
        run = 1;
      }
      // rhythm figure: onset lengths to the next onset (the last one to the bar end), in beats
      const fig = os.map((o, i) => q((i + 1 < os.length ? os[i + 1].t : bs[b].t + bs[b].len) - o.t)).join(' ');
      if (os[0].t > bs[b].t + EPS) terms.add('rest');
      const fk = h + '|' + fig;
      if (!figures.has(fk)) figures.set(fk, { hand: h, figure: (os[0].t > bs[b].t + EPS ? 'rest ' + q(os[0].t - bs[b].t) + ' ' : '') + fig, bars: [] });
      figures.get(fk).bars.push(b);
    }
    if (lo <= hi) {
      range[h] = { lo, hi, loName: name(lo), hiName: name(hi) };
      staff[h] = lo >= 60 ? 'treble' : hi < 60 ? 'bass' : 'both';
    }
  }
  if (song.notes.some((n) => n.tie)) terms.add('tie');
  for (const x of inside) terms.add(x.semis === 12 ? 'octave' : 'interval');
  const mel = [...melodic.entries()].sort((a, b) => a[0] - b[0]).map(([s, n]) => ({ semis: s, name: ivName(s), n }));
  return {
    bars: { from, to }, hands,
    notes: [...notes.values()].sort((a, b) => a.m - b.m), range, staff, positions, moves,
    intervals: { inside, melodic: mel }, repeats, shifts: moves.filter((m) => Math.abs(m.semis) >= 5),
    rhythm: [...figures.values()], terms: [...terms],
  };
}

// "Understand" lines for a new fragment, by hand. Text templates only.
export function understandLines(song, from, to, bs = bars(song)) {
  to = Math.min(to, bs.length);
  const name = (m) => noteLabel(m, !!song.flats);
  const lines = [];
  // the whole fragment is a repeat of earlier bars (Shchedryk bars 37-64 = 5-32)
  const pb = patterns(song, 'B', bs);
  const n = to - from;
  for (let s = 0; s + n <= from; s++) {
    let same = true;
    for (let k = 0; k < n && same; k++) same = pb.bar[from + k] >= 0 && pb.bar[from + k] === pb.bar[s + k];
    if (same) { lines.push(`These bars are the same as bars ${s + 1}-${s + n}.`); return lines; }
  }
  for (const h of ['R', 'L']) {
    if (!song.notes.some((x) => x.h === h)) continue;
    const p = patterns(song, h, bs);
    const cls = [];
    for (let b = from; b < to; b++) if (p.bar[b] >= 0) cls.push({ b, c: p.bar[b] });
    if (!cls.length) { lines.push(`${HAND[h]}: rests here.`); continue; }
    const seen = (c, b) => p.classes[c].bars.some((x) => x < b);
    const distinct = [...new Set(cls.map((x) => x.c))];
    if (distinct.length === 1) {
      lines.push(seen(distinct[0], cls[0].b) ? `${HAND[h]}: the same bar as before.` : cls.length > 1 ? `${HAND[h]}: one bar, played ${cls.length} times.` : `${HAND[h]}: one new bar.`);
      continue;
    }
    // every bar one chord (or key) struck again and again: name the positions
    const os = cls.map((x) => onsets(song, bs[x.b], h));
    const oneShape = os.every((o) => o.every((y) => y.keys.join() === o[0].keys.join()));
    const newEvery = cls.every((x, i) => i === 0 || x.c !== cls[i - 1].c); // no bar the same as the bar before it
    if (oneShape && newEvery) {
      const times = os.map((o) => o.length);
      const same = times.every((t) => t === times[0]);
      const list = os.map((o) => o[0].keys.map(name).join(' + ')).join(', ');
      lines.push(`${HAND[h]}: a new position in every bar${same && times[0] > 1 ? `, each played ${times[0]} times` : ''}: ${list}.`);
      continue;
    }
    const fresh = cls.filter((x) => !seen(x.c, x.b) && cls.find((y) => y.c === x.c) === x).map((x) => x.b + 1);
    const again = cls.filter((x) => seen(x.c, x.b)).map((x) => x.b + 1);
    lines.push(`${HAND[h]}: ${fresh.length ? `new in bar${fresh.length > 1 ? 's' : ''} ${fresh.join(', ')}` : 'nothing new'}${again.length ? `; bar${again.length > 1 ? 's' : ''} ${again.join(', ')} as before` : ''}.`);
  }
  return lines;
}

// Skills of the map that a fragment's needs point to, with one example from the piece itself (thread G, plan "Lessons
// tied to the piece": the general course goes on, the piece only decides the order and the examples). Pure.
//   needSkills(needs, song) -> [{ id, eg }] in the order the lesson should look at them; the skills are the ones of
//   skills.js (staff range, accidentals, octaves, two staves, intervals, chords read, shifts). Nothing is said about
//   what is already learned: the generator walks each one through its prerequisites and skips what is Practiced.
export function needSkills(needs, song) {
  const out = [];
  const add = (id, eg) => { if (!out.some((x) => x.id === id)) out.push({ id, eg }); };
  const name = (m) => noteLabel(m, !!(song && song.flats));
  const lo = (h) => needs.range[h] && needs.range[h].lo, hi = (h) => needs.range[h] && needs.range[h].hi;
  // the staff range of the hands
  if (hi('R') != null && hi('R') >= 79) add('rd.tr.hi', 'Your right hand goes up to ' + needs.range.R.hiName);
  if (lo('L') != null && lo('L') <= 41) add('rd.bs.lo', 'Your left hand goes down to ' + needs.range.L.loName);
  if (lo('L') != null && hi('L') >= 62) add('rd.bs.up', 'Your left hand goes up to ' + needs.range.L.hiName + ', above the bass staff');
  // black keys: sharps and flats
  const black = needs.notes.find((n) => [1, 3, 6, 8, 10].includes(((n.m % 12) + 12) % 12));
  if (black) add('rd.acc', black.name + ' is a black key');
  // the same letter in two octaves
  const pcs = new Map();
  for (const n of needs.notes) { const k = ((n.m % 12) + 12) % 12; if (!pcs.has(k)) pcs.set(k, []); pcs.get(k).push(n); }
  const twice = [...pcs.values()].find((l) => l.length >= 2);
  if (twice) add('rd.oct', twice[0].name + ' and ' + twice[1].name + ' are the same letter, an octave apart');
  // both hands: a note in each clef at once
  if (needs.hands.length === 2 && needs.range.R && needs.range.L) add('rd.two', 'Right hand on the treble staff, left hand on the bass staff, at the same time');
  // two keys together in a hand: intervals by number, then chords read at once
  const ins = needs.intervals.inside;
  const narrow = ins.find((x) => x.semis >= 1 && x.semis <= 7), wide = ins.find((x) => x.semis >= 8);
  const say = (x) => x.names.join(' + ') + ' is a ' + x.name;
  if (narrow) add('rd.ivl', say(narrow));
  if (wide) add('rd.ivl.w', say(wide));
  if (ins.length) add('rd.chords', say(ins[0]));
  // the hand has to travel: Keyboard shifts, the right hand and the bass apart
  const sh = (h) => needs.shifts.find((x) => x.hand === h);
  const mv = (x) => name(x.from[0]) + ' to ' + name(x.to[0]) + ' in bar ' + (x.bar + 1);
  if (sh('R')) add('kb.shifts', 'The right hand moves ' + mv(sh('R')));
  if (sh('L')) add('kb.shifts.bass', 'The left hand moves ' + mv(sh('L')));
  return out;
}
