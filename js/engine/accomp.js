// Accompaniment (redesign stage 6): one melody, several left-hand patterns generated from a per-bar chord chart.
// Pure: no DOM, no clock. Root position only (Viktor 2026-12-09: no inversions): the lowest key is the chord's name,
// roots sit in F2..E3 right under the right hand's C position, or on the written bass note (Shchedryk).
//
// A piece with patterns carries song.lhp = {
//   harm:  chord chart text 'C | G | C:2 G:2 | ...' (a token is name[:beats], default the whole bar), or
//   onBass: { [midi]: name } chords stand on the written left-hand notes (one per bar in Shchedryk),
//   pats:  pattern ids in ladder order, pat0: the pattern used before he picks one,
//   keep:  the pattern whose keys equal the song's own left hand (its progress keeps the song id), or null,
//   bass:  { name: [midi, finger] } for the Bass note pattern }
// A pattern variant is the song with the generated left hand: id = song id for `keep`, else `<song id>~<pattern>`.
// Progress (Viktor's mockup 2026-12-10): the right hand is shared by all patterns (runs go to the song id), left hand
// and both hands are kept per pattern (runs go to the variant id). patProg() gives the merged view a variant reads.
import { bars, noteLabel } from './song.js';
import { skillOf, isPracticed } from './skills.js';

const EPS = 1 / 48;
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export const LH_PATTERNS = {
  bass: { name: 'Bass note', step: 2, d: 'One key per chord, held for the bar.' },
  line: { name: 'Bass line', step: 2, d: 'One key a bar, as written: the bass walks under the melody.' },
  fifth: { name: 'Root and fifth', step: 3, d: 'Two keys: the root and the fifth above it. Open and steady.' },
  chord1: { name: 'Chord on beat 1', step: 3, d: 'The whole chord in root position on beat 1, held.' },
  pulse: { name: 'Chord on 1 and 3', step: 3, d: 'The same chord twice a bar: a pulse under the melody.' },
  broken: { name: 'Broken chord', step: 4, d: 'Root, fifth, third, fifth: one key per beat.' },
  alberti: { name: 'Alberti', step: 4, d: 'The broken chord in eighths: a rolling left hand, as in Mozart.' },
  waltz: { name: 'Waltz', step: 4, d: 'Bass on 1, the other two chord keys on 2 and 3: a 3/4 pattern.' },
};
export const patName = (song, pid) => (pid === 'fifth' && song && song.lhp && song.lhp.onBass ? 'Bass and fifth' : (LH_PATTERNS[pid] || { name: pid }).name);

// 'C' -> { name, root: 48, iv: [0, 4, 7] }; 'Am' root A2; 'E♭' / 'Eb' flats. Root between F2 (41) and E3 (52).
export function chordOf(name, root = null) {
  const m = /^([A-G])(♭|♯|b|#)?(m?)$/.exec(String(name));
  if (!m) return null;
  const pc = (PC[m[1]] + (m[2] === '♭' || m[2] === 'b' ? -1 : m[2] === '♯' || m[2] === '#' ? 1 : 0) + 12) % 12;
  let r = root;
  if (r == null) { r = 36 + pc; if (r < 41) r += 12; }
  return { name: String(name).replace('b', '♭').replace('#', '♯'), root: r, iv: m[3] ? [0, 3, 7] : [0, 4, 7] };
}
export const triad = (ch) => ch.iv.map((x) => ch.root + x);
// Chord tones by name, spelled from the chord: the third is two letters above the root, the fifth four.
// D = D F♯ A (never D G♭ A, also in a piece written with flats), E♭ = E♭ G B♭, Cm = C E♭ G.
const LET = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
export function chordLetters(ch) {
  const li = LET.indexOf(String(ch.name)[0]);
  return ch.iv.map((iv, i) => {
    const L = LET[(li + 2 * i) % 7];
    let a = (((ch.root + iv - PC[L]) % 12) + 12) % 12;
    if (a > 6) a -= 12;
    return L + (a === 1 ? '♯' : a === -1 ? '♭' : a === 2 ? '♯♯' : a === -2 ? '♭♭' : '');
  });
}
const letters = (ch) => chordLetters(ch).join(' ');

export const hasPatterns = (song) => !!(song && song.lhp && song.lhp.pats && song.lhp.pats.length);
export const patternsOf = (song) => (hasPatterns(song) ? song.lhp.pats.slice() : []);

// The chord chart as segments { c (name), t, d (beats), bar, bass? (the written bass note) }.
export function harmSegs(song) {
  song = song.lhSrc || song; // a pattern variant reads the chart of its piece
  const lp = song.lhp;
  if (!lp) return [];
  const bs = bars(song), out = [];
  if (lp.onBass) {
    for (const n of song.notes.filter((x) => x.h === 'L')) out.push({ c: lp.onBass[n.m] || noteLabel(n.m, song.flats).replace(/-?\d+$/, ''), t: n.t, d: n.d, bar: barIdx(bs, n.t), bass: n.m, f: n.f });
    return out.sort((a, b) => a.t - b.t);
  }
  String(lp.harm || '').split('|').forEach((bar, bi) => {
    const b = bs[bi];
    if (!b) return;
    let t = b.t;
    for (const tok of bar.trim().split(/\s+/).filter(Boolean)) { const [c, d] = tok.split(':'); const len = d ? +d : b.len; out.push({ c, t, d: len, bar: bi }); t += len; }
  });
  return out;
}
const barIdx = (bs, t) => { const i = bs.findIndex((b) => t < b.t + b.len - 1e-6); return i < 0 ? bs.length - 1 : i; };
export const segAt = (segs, t) => segs.find((s) => s.t <= t + EPS && t < s.t + s.d - EPS) || null;
const segChord = (song, s) => chordOf(s.c, song.lhp.onBass ? s.bass : null);

// Keys a piece names against its flats setting, because a chord of its chart is spelled that way: { [pitch class]:
// name } (Shchedryk, G minor: the third of D is F♯, on the keys and in every text, not G♭). Empty for most pieces.
const spells = new WeakMap();
export function spellOf(song) {
  song = (song && song.lhSrc) || song;
  if (song && song.spell) return song.spell; // a piece that sets its own spelling (Shchedryk: F♯ in G minor)
  if (!song || !song.lhp) return null;
  if (spells.has(song)) return spells.get(song);
  const out = {};
  for (const s of harmSegs(song)) {
    const ch = segChord(song, s);
    if (!ch) continue;
    chordLetters(ch).forEach((nm, i) => { const pc = (ch.root + ch.iv[i]) % 12; if (!(pc in out) && nm !== noteLabel(60 + pc, song.flats).replace(/-?\d+$/, '')) out[pc] = nm; });
  }
  const v = Object.keys(out).length ? out : null;
  spells.set(song, v);
  return v;
}
// A key's name in a piece: noteLabel with the piece's flats setting and the spelling of its chords.
export const songLabel = (song, m) => noteLabel(m, song.flats, spellOf(song));

// Left-hand notes of one pattern.
export function lhNotes(song, pid) {
  song = song.lhSrc || song;
  const lp = song.lhp, out = [];
  const N = (m, t, d, f) => out.push({ m, t, d, h: 'L', f });
  // a key a semitone (or a minor ninth) from a melody note that sounds at the same time
  const mel = song.notes.filter((n) => n.h === 'R');
  const clash = (m, t, d) => mel.some((n) => n.t < t + d - EPS && t < n.t + n.d - EPS && [1, 11].includes((((n.m - m) % 12) + 12) % 12));
  for (const s of harmSegs(song)) {
    const ch = segChord(song, s);
    if (!ch) continue;
    const [r, th, fi] = triad(ch);
    const seq = [[r, 5], [fi, 1], [th, 3], [fi, 1]];
    switch (pid) {
      case 'line': N(s.bass, s.t, s.d, s.f || 1); break;
      case 'bass': { const b = (lp.bass || {})[s.c] || [r, 5]; N(b[0], s.t, s.d, b[1]); break; }
      case 'fifth': N(r, s.t, s.d, 5); N(fi, s.t, s.d, 1); break;
      case 'chord1': N(r, s.t, s.d, 5); N(th, s.t, s.d, 3); N(fi, s.t, s.d, 1); break;
      case 'pulse': for (let k = 0; k < s.d - EPS; k += 2) { const d = Math.min(2, s.d - k); N(r, s.t + k, d, 5); N(th, s.t + k, d, 3); N(fi, s.t + k, d, 1); } break;
      case 'broken': for (let k = 0; k < s.d - EPS; k++) N(seq[k % 4][0], s.t + k, Math.min(1, s.d - k), seq[k % 4][1]); break;
      case 'alberti': for (let k = 0; k < s.d * 2 - EPS; k++) N(seq[k % 4][0], s.t + k / 2, 0.5, seq[k % 4][1]); break;
      // beats 2 and 3: the third and the fifth; a key that would strike a semitone against the melody is left out on that
      // beat (Viktor 2026-12-11, "Да": in Shchedryk B♭3 under A4 and F♯3 under G4 clashed 21 times in 24 bars)
      case 'waltz': for (let k = 0; k < s.d - EPS; k += 3) { N(r, s.t + k, 1, 5); for (const j of [1, 2]) if (k + j < s.d - EPS) { const t = s.t + k + j; if (!clash(th, t, 1)) N(th, t, 1, 3); if (!clash(fi, t, 1)) N(fi, t, 1, 1); } } break;
      default: break;
    }
  }
  return out;
}

export const patId = (song, pid) => (pid === song.lhp.keep ? song.id : song.id + '~' + pid);
const memo = new Map();
// The song with the left hand of pattern pid (the song itself when it has no patterns or pid is not one of them).
export function withPattern(song, pid) {
  song = song.lhSrc || song;
  if (!hasPatterns(song)) return song;
  if (!song.lhp.pats.includes(pid)) pid = song.lhp.pat0;
  const k = song.id + '~' + pid, hit = memo.get(k);
  if (hit && hit.src === song) return hit.v;
  const notes = [...song.notes.filter((n) => n.h === 'R'), ...lhNotes(song, pid)].sort((a, b) => a.t - b.t || a.m - b.m);
  const v = { ...song, id: patId(song, pid), base: song.id, pat: pid, notes, lhSrc: song };
  memo.set(k, { src: song, v });
  return v;
}
// Where a run is stored: right hand alone under the song id (shared by all patterns), else under the variant id.
export const progId = (song, hands) => (song.base && hands === 'R' ? song.base : song.id);

// Progress as a pattern variant sees it: right hand from the song, left hand and both hands from the variant.
// Same object for a song without patterns or for the `keep` pattern. Read only.
const pv = { key: '', out: null };
export function patProg(prog, song) {
  if (!prog || !song || !song.base || song.base === song.id) return prog;
  const log = prog.log || [], last = log[log.length - 1];
  const key = song.id + '|' + log.length + '|' + (last ? last.t + ':' + last.ms + ':' + (last.errs || 0) : '') + '|' + JSON.stringify(((prog.songs[song.id] || {}).last || 0)) + '|' + ((prog.songs[song.base] || {}).last || 0);
  if (pv.key === key && pv.src === prog) return pv.out;
  const b = prog.songs[song.base] || { ranges: {}, bars: {} }, v = prog.songs[song.id] || { ranges: {}, bars: {} };
  const m = { last: Math.max(b.last || 0, v.last || 0), ranges: {}, bars: {} };
  const put = (src, keepR) => {
    for (const [k, r] of Object.entries(src.ranges || {})) for (const [h, x] of Object.entries((r && r.modes) || {})) {
      if ((h === 'R') !== keepR) continue;
      const t = (m.ranges[k] = m.ranges[k] || { last: 0, modes: {} });
      t.modes[h] = x; t.last = Math.max(t.last, r.last || 0);
    }
    for (const [i, bb] of Object.entries(src.bars || {})) for (const [h, x] of Object.entries(bb || {})) {
      if ((h === 'R') !== keepR) continue;
      (m.bars[i] = m.bars[i] || {})[h] = x;
    }
  };
  put(b, true); put(v, false);
  // The right hand stays learned with another left hand (0.23.0): its bar record here is the best of its own record and
  // the both-hands records of the piece's other patterns, so a right-hand pattern played clean with another left hand is
  // not taught again (the new left hand starts alone, then both hands in this pattern's own records).
  const others = [b, ...Object.keys(prog.songs).filter((k) => k !== song.id && k.startsWith(song.base + '~')).map((k) => prog.songs[k])];
  for (const o of others) for (const [i, bb] of Object.entries((o && o.bars) || {})) {
    const x = bb && bb.B;
    if (!x) continue;
    const t = ((m.bars[i] = m.bars[i] || {}).R = { ...((m.bars[i] || {}).R || {}) });
    for (const [md, r] of Object.entries(x)) if (r && (r.clean || 0) > ((t[md] && t[md].clean) || 0)) t[md] = r;
  }
  const out ={ ...prog, songs: { ...prog.songs, [song.id]: m }, log: log.filter((e) => e && (e.song === song.id || (e.song === song.base && e.hands === 'R'))).map((e) => (e.song === song.id ? e : { ...e, song: song.id })) };
  Object.assign(pv, { key, src: prog, out });
  return out;
}

// The skill map and the session generator (skills.js, generator.js) still name the pieces by their ids before 0.20.0:
// 'ode2' = Ode with Chord on beat 1, 'jingle2' = Jingle with Broken chord, 'jingle' / 'saints' = their chord pieces. This
// view files the runs of those patterns under the old ids (right hand from the piece, left / both hands from the pattern),
// so their skill checks keep counting. songs = every song, aliases included.
export function skillProg(prog, songs) {
  if (!prog || !songs) return prog;
  const map = {};
  for (const s of songs) {
    if (s.alias) { const b = songs.find((x) => x.id === s.alias.base); if (b) map[b.id + '~' + s.alias.pat] = [s.id, withPattern(b, s.alias.pat)]; }
    else if (s.lhp && !s.lhp.keep && s.lhp.pat0) map[s.id + '~' + s.lhp.pat0] = [s.id, withPattern(s, s.lhp.pat0)];
  }
  if (!Object.keys(map).length) return prog;
  const out = { ...prog, songs: { ...prog.songs } };
  for (const [vid, [old, v]] of Object.entries(map)) {
    const m = patProg(prog, v).songs[vid], o = prog.songs[old]; // runs before 0.20.0 stay under the old id; the pattern's add on top
    if (!m) continue;
    const r = { ...(o || {}), last: Math.max((o && o.last) || 0, m.last || 0), ranges: { ...((o && o.ranges) || {}) }, bars: { ...((o && o.bars) || {}) } };
    for (const [k, x] of Object.entries(m.ranges)) r.ranges[k] = { last: Math.max(x.last || 0, (r.ranges[k] && r.ranges[k].last) || 0), modes: { ...((r.ranges[k] && r.ranges[k].modes) || {}), ...x.modes } };
    for (const [i, x] of Object.entries(m.bars)) r.bars[i] = { ...(r.bars[i] || {}), ...x };
    out.songs[old] = r;
  }
  out.log = (prog.log || []).map((e) => (e && map[e.song] ? { ...e, song: map[e.song][0] } : e));
  return out;
}

// Skills a pattern stands on (Practiced on the skill map, else "Ahead of your map"; never locked).
const PAIRS = [['C', 'F'], ['C', 'G'], ['F', 'G'], ['G', 'Am'], ['Am', 'F']];
const NAME_KEY = { C: 'major:C', F: 'major:F', G: 'major:G', Am: 'minor:A' };
export function patternNeeds(song, pid) {
  song = song.lhSrc || song;
  const segs = harmSegs(song), names = [...new Set(segs.map((s) => s.c))];
  const chordSkills = names.map((c) => NAME_KEY[c] && 'ha.name.' + NAME_KEY[c]).filter(Boolean);
  const pairs = [];
  for (let i = 1; i < segs.length; i++) { const a = segs[i - 1].c, b = segs[i].c; const p = PAIRS.find(([x, y]) => (x === a && y === b) || (x === b && y === a)); if (p && !pairs.includes(p.join('-'))) pairs.push(p.join('-')); }
  const need = {
    bass: [], line: [], fifth: ['co.bassbar'], chord1: ['co.longbass', ...chordSkills], pulse: ['co.chord1', ...chordSkills],
    broken: ['co.chord1', ...pairs.map((p) => 'ha.change.' + p)], alberti: ['ha.broken', 'rh.accomp8'], waltz: ['ha.waltz', 'co.poly'],
  }[pid] || [];
  return need.filter((id) => skillOf(id));
}

// State of each pattern of a piece for the picker: 'ok' Learned (the piece passed its learned check with it),
// 'now' the pick or started, 'ready', 'ahead' (a needed skill is not Practiced). x: { cur, learned(pid), started(pid) }.
export function patternStates(song, data, x) {
  song = song.lhSrc || song;
  return patternsOf(song).map((pid) => {
    const need = patternNeeds(song, pid).filter((id) => !isPracticed(data, id));
    const learned = x.learned(pid), started = x.started(pid);
    const st = learned ? 'ok' : pid === x.cur || started ? 'now' : need.length ? 'ahead' : 'ready';
    const label = st === 'ok' ? 'Learned' : st === 'now' ? (started ? 'In progress' : 'New in this piece') : st === 'ahead' ? 'Ahead of your map' : 'Ready';
    return { id: pid, name: patName(song, pid), step: LH_PATTERNS[pid].step, d: LH_PATTERNS[pid].d, st, label, need, waits: need.map((id) => skillOf(id).title) };
  });
}
// The next pattern on the ladder after `cur` that is not learned yet, or null.
export function nextPattern(song, cur, learned) {
  const ps = patternsOf(song), i = ps.indexOf(cur);
  for (let k = i + 1; k < ps.length; k++) if (!learned(ps[k])) return ps[k];
  return null;
}

// Learn: what is wrong with the left-hand chord he holds. step = the notes of this step, held = midi keys down,
// spell = the piece's own spelling (spellOf).
// Returns { kind: 'partial'|'inv'|'oct'|'place'|'name', text } or null (not a chord step, nothing of the chord held, or
// the chord is right). Only keys at the chord are the left hand's: a key more than a third above its top key is the
// right hand's (the melody lies right there), so a wrong melody key keeps its own text ("That is F4") and is never
// reported as a wrong chord. Higher keys count only when all of them together are the chord an octave up or one of
// its inversions.
export function chordFeedback(stepNotes, held, seg, flats = false, spell = null) {
  const lh = stepNotes.filter((n) => n.h === 'L');
  if (lh.length < 2) return null;
  const want = [...new Set(lh.map((n) => n.m))].sort((a, b) => a - b);
  const rh = new Set(stepNotes.filter((n) => n.h === 'R').map((n) => n.m));
  const top = want[want.length - 1], lo = want[0] - 14;
  const H = [...new Set(held)].filter((m) => !rh.has(m) && m <= top + 12 && m >= lo).sort((a, b) => a - b);
  if (!H.length) return null;
  const lab = (m) => noteLabel(m, flats, spell), list = (a) => a.map(lab).join(' ');
  const name = seg ? seg.c : 'The chord';
  const pcs = (a) => [...new Set(a.map((m) => m % 12))].sort((x, y) => x - y).join();
  const k = H[0] - want[0];
  if (H.length === want.length && k && k % 12 === 0 && H.every((m, i) => m - want[i] === k)) return { kind: 'oct', text: `Right chord, ${Math.abs(k) === 12 ? 'one octave' : Math.abs(k / 12) + ' octaves'} ${k > 0 ? 'high' : 'low'} (${list(H)}). Play it at ${lab(want[0])}, under the right hand.` };
  if (H.length === want.length && pcs(H) === pcs(want) && H[0] % 12 !== want[0] % 12) return { kind: 'inv', text: `That is ${name}, but ${lab(H[0])} is the lowest key. Root position: ${lab(want[0])} at the bottom, ${list(want)}.` };
  const L = H.filter((m) => m <= top + 4); // the keys at the chord
  if (!L.length) return null;
  if (L.every((m) => want.includes(m))) return L.length < want.length ? { kind: 'partial', text: `${name}: you hold ${L.map(lab).join(' and ')}. Missing: ${list(want.filter((m) => !L.includes(m)))}.` } : null;
  // the right keys by name in another octave (C2 with E3 G3, or the chord started an octave low)
  const tones = new Set(want.map((m) => m % 12)), off = L.filter((m) => !want.includes(m));
  if (L.every((m) => tones.has(m % 12))) return { kind: 'place', text: `${name} sits at ${list(want)} here: ${list(off)} ${off.length === 1 ? 'is' : 'are'} in another octave.` };
  const ch = seg ? chordOf(seg.c) : null;
  return { kind: 'name', text: `Not ${name}: you played ${list(L)}.${ch ? ` ${name} = ${letters(ch)}.` : ` Needed: ${list(want)}.`}` };
}

// Rhythm: chord changes on time. states = timing.js states; segs = harmSegs; range [fromBeat, toBeat).
// A change is on time when every left-hand key of the new chord was judged ok. Returns { total, on, late: worst late
// change { t, bar, ms, from, to } or null, bars: [bar of each change off time] }.
export function chordChanges(states, segs, fromBeat, toBeat) {
  let prev = null, total = 0, on = 0, late = null;
  const off = [];
  for (const s of segs) {
    if (s.t < fromBeat - EPS || s.t >= toBeat - EPS) { prev = s.c; continue; }
    const change = prev !== null && s.c !== prev;
    const p = prev;
    prev = s.c;
    if (!change) continue;
    const xs = states.filter((x) => x.n.h === 'L' && Math.abs(x.n.t - s.t) < EPS);
    if (!xs.length) continue;
    total++;
    if (xs.every((x) => x.j === 'ok')) { on++; continue; }
    off.push(s.bar);
    const ms = Math.max(...xs.map((x) => (x.j === 'miss' ? 9999 : x.d)));
    if (ms > 0 && (!late || ms > late.ms)) late = { t: s.t, bar: s.bar, ms: ms === 9999 ? null : ms, from: p, to: s.c };
  }
  return { total, on, late, bars: off };
}

const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), i = s.length >> 1; return s.length % 2 ? s[i] : Math.round((s[i - 1] + s[i]) / 2); };
// Balance (observation): how hard each hand struck its keys. keys = logged run keys [ms, midi, vel, hold, stepBeat, result];
// notes = the run's notes (hand per key by onset and pitch); barOf(beat) -> bar. Returns { rh, lh (median velocity),
// bars: [bar where both hands played], loud: [bars where the left hand was louder] } or null when one hand is missing.
export function balance(keys, notes, barOf) {
  const by = new Map(notes.map((n) => [Math.round(n.t * 48) + ':' + n.m, n.h]));
  const all = { R: [], L: [] }, per = new Map();
  for (const k of keys || []) {
    if (k[5] !== 1 || k[4] == null || !k[2]) continue;
    const h = by.get(Math.round(k[4] * 48) + ':' + k[1]);
    if (!h) continue;
    all[h].push(k[2]);
    const b = barOf(k[4]), x = per.get(b) || { R: [], L: [] };
    x[h].push(k[2]); per.set(b, x);
  }
  if (!all.R.length || !all.L.length) return null;
  const barsBoth = [...per.entries()].filter(([, x]) => x.R.length && x.L.length).sort((a, b) => a[0] - b[0]);
  return { rh: median(all.R), lh: median(all.L), bars: barsBoth.map(([b]) => b), loud: barsBoth.filter(([, x]) => median(x.L) > median(x.R)).map(([b]) => b) };
}

// Pedal (observation, CC64): at every chord change the pedal should come up as the new chord sounds and go down right
// after. ev = [{ t (ms, same clock as t0), down }]; a change is blurred when the pedal was down just before it and did not
// come up within `win` of a beat around it. Returns { used, total, ok, blur: [bar] } (used = the pedal was pressed).
export function pedalCheck(ev, segs, t0, beatMs, fromBeat, toBeat, win = 0.35) {
  const used = (ev || []).some((e) => e.down);
  let prev = null, total = 0, ok = 0;
  const blur = [];
  const downAt = (t) => { let d = false; for (const e of ev) { if (e.t > t) break; d = e.down; } return d; };
  for (const s of segs) {
    if (s.t < fromBeat - EPS || s.t >= toBeat - EPS) { prev = s.c; continue; }
    const change = prev !== null && s.c !== prev;
    prev = s.c;
    if (!change || !used) continue;
    const at = t0 + (s.t - fromBeat) * beatMs;
    total++;
    const before = downAt(at - beatMs * 0.15);
    const lifted = ev.some((e) => !e.down && e.t >= at - beatMs * 0.25 && e.t <= at + beatMs * win);
    if (before && !lifted) blur.push(s.bar); else ok++;
  }
  return { used, total, ok, blur };
}
