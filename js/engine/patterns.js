// Rhythm patterns (redesign stage 5, mockup W1-F approved 2026-12-10): rhythm on one key, any key. A pattern is one or two
// bars of [start, length] in beats (quarter = 1 beat); a run plays it for RUN_BARS bars. With the metronome set to Drops out
// bars 3 and 4 have no click and no moving line; the result says how the tempo held there and where the click found you.
// Start (Viktor's pick C, 2026-12-10): the click runs at once, he comes in on any beat 1, the first note sets bar 1 on the
// nearest click. Judging is createTiming / rhythmScore of timing.js (the Songs Rhythm rules). Pure: no DOM, no clock.
//   data.pat = { [id]: { bpm, n, pass (passes in a row at bpm), best (top passed bpm), last: { t, pass, on, total } } }
//   log entry per run: { t, kind: 'drill', key: 'pat:<id>', bpm, n, ok (on the beat), tags, pass, miss, extra, pace, drop }

import { createTiming, rhythmScore, RHYTHM_PASS } from './timing.js';
import { bars as songBars } from './song.js';

// MAX_MISS (Viktor 2026-12-11 "Да"): one missed note no longer fails a run; 35 of 36 on the beat was "Not yet".
export const PAT = { MAX_MISS: 1, RUN_BARS: 6, QUIET: [2, 3], START: 60, MIN: 30, MAX: 160, UP: 1.1, PASSES: 2, HOLD: 0.6, MIN_HOLD: 0.5 };

// Basics in teaching order. tags = the rhythm skills of skills.js the pattern counts for.
export const BASICS = [
  { id: 'quarters', name: 'Quarters', sig: 4, bars: [[[0, 1], [1, 1], [2, 1], [3, 1]]], tags: ['pulse', 'quarters', '4/4'] },
  { id: 'halves', name: 'Halves and quarters', sig: 4, bars: [[[0, 2], [2, 1], [3, 1]]], tags: ['quarters', '4/4'] },
  { id: 'rests', name: 'Rests on 2 and 4', sig: 4, bars: [[[0, 1], [2, 1]]], tags: ['rests', '4/4'] },
  { id: 'eighths', name: 'Eighths in pairs', sig: 4, bars: [[[0, 1], [1, 0.5], [1.5, 0.5], [2, 1], [3, 0.5], [3.5, 0.5]]], tags: ['eighths'] },
  { id: 'three', name: 'Three beats · dotted half', sig: 3, bars: [[[0, 1], [1, 1], [2, 1]], [[0, 3]]], tags: ['3/4', 'long'] },
  { id: 'dotq', name: 'Dotted quarter and eighth', sig: 4, bars: [[[0, 1.5], [1.5, 0.5], [2, 2]]], tags: ['dotted-quarter'] },
  { id: 'sync', name: 'Syncopation', sig: 4, bars: [[[0, 0.5], [0.5, 1], [1.5, 0.5], [2, 2]]], tags: ['sync'] },
];
// The skill a tag stands for, in the words of the skill map.
export const TAG_SKILL = { pulse: 'A steady pulse', quarters: 'Quarter and half notes', '4/4': 'Counting in 4/4', eighths: 'Eighth notes in pairs', '3/4': '3/4 time', long: 'Whole and dotted half notes', rests: 'Rests', 'dotted-quarter': 'Dotted quarter and eighth', sync: 'Syncopation', fade: 'Keeping the tempo without the click' };

const patState = (data, id) => (data.pat && data.pat[id]) || null;
export const patBpm = (data, id) => { const s = patState(data, id); return s && s.bpm ? s.bpm : PAT.START; };
export const patPassed = (data, id) => { const s = patState(data, id); return !!(s && s.best); };

// Status of each basic: pass (passed once at any tempo), now (the first not passed), open, lock. At most two not passed
// are open at a time; a locked one names the pattern it waits for.
export function basicsState(data) {
  const passed = BASICS.map((p) => patPassed(data, p.id));
  const first = passed.indexOf(false);
  let open = 0;
  return BASICS.map((p, i) => {
    if (passed[i]) return { st: 'pass', best: patState(data, p.id).best };
    open++;
    if (open <= 2) return { st: i === first ? 'now' : 'open' };
    return { st: 'lock', why: 'Opens after ' + BASICS[first].name + ' passes' };
  });
}

// ---------- patterns of a piece: one per different bar rhythm (both hands, identical rhythms count once) ----------
const TOK = [[4, 'w'], [3, 'h.'], [2, 'h'], [1.5, 'q.'], [1, 'q'], [0.75, 'e.'], [0.5, 'e'], [0.25, 's']];
const WORD = { w: 'whole', 'h.': 'dotted half', h: 'half', 'q.': 'dotted quarter', q: 'quarter', 'e.': 'dotted eighth', e: 'eighth', s: 'sixteenth' };
const tok = (d) => { for (const [v, t] of TOK) if (Math.abs(d - v) < 0.02) return t; return null; };
const r3 = (x) => Math.round(x * 1000) / 1000;
// Bar rhythm of one hand: onsets inside the bar (chords count once), each note lasts to the next onset or to its own end.
function barRhythm(notes, b) {
  const on = [...new Set(notes.filter((n) => n.t >= b.t - 1e-6 && n.t < b.t + b.len - 1e-6).map((n) => r3(n.t - b.t)))].sort((x, y) => x - y);
  if (!on.length) return null;
  return on.map((st, i) => {
    const own = Math.max(...notes.filter((n) => Math.abs(n.t - b.t - st) < 1e-3).map((n) => n.d));
    const nxt = i + 1 < on.length ? on[i + 1] : b.len;
    return [st, r3(Math.min(own, nxt - st, b.len - st))];
  });
}
const rhythmKey = (bar, len) => { const out = []; let at = 0; for (const [st, ln] of bar) { if (st > at + 1e-3) out.push('r' + r3(st - at)); out.push(tok(ln) || String(ln)); at = st + ln; } if (at < len - 1e-3) out.push('r' + r3(len - at)); return out.join('-'); };
// "Quarter, 2 eighths, quarter"
export function rhythmName(bar) {
  const words = bar.map(([, ln]) => WORD[tok(ln)] || ln + ' beats'), out = [];
  for (let i = 0; i < words.length;) { let k = i; while (k < words.length && words[k] === words[i]) k++; const c = k - i; out.push(c > 1 ? c + ' ' + words[i] + 's' : words[i]); i = k; }
  const s = out.join(', ');
  return s[0].toUpperCase() + s.slice(1);
}
const ranges = (list) => { const out = []; for (const b of list) { const l = out[out.length - 1]; if (l && b === l[1] + 1) l[1] = b; else out.push([b, b]); } return out.map(([a, z]) => (a === z ? String(a + 1) : a + 1 + '–' + (z + 1))).join(', '); };
const tagsOf = (bar, sig) => {
  const t = new Set(), ks = bar.map(([, ln]) => tok(ln));
  if (sig === 3) t.add('3/4'); else if (sig === 4) t.add('4/4');
  if (ks.includes('e')) t.add('eighths');
  if (ks.includes('h.') || ks.includes('w')) t.add('long');
  if (ks.includes('q.')) t.add('dotted-quarter');
  if (ks.includes('q') || ks.includes('h')) t.add('quarters');
  let at = 0; for (const [st, ln] of bar) { if (st > at + 1e-3) t.add('rests'); at = st + ln; }
  if (bar.some(([st, ln]) => st % 1 && ln > 0.5 + 1e-3)) t.add('sync');
  return [...t];
};

// [{ id, name, sig, bars: [bar], tags, where, count, song }] in order of first appearance. Bars of another length than the
// first bar (pickups) and bars without notes are left out.
export function piecePatterns(song) {
  const bs = songBars(song), out = new Map(), hands = [['R', 'Right hand'], ['L', 'Left hand']];
  for (const [h, hn] of hands) {
    const notes = song.notes.filter((n) => n.h === h);
    for (const b of bs) {
      if (Math.abs(b.len - bs[0].len) > 1e-6) continue;
      const bar = barRhythm(notes, b);
      if (!bar) continue;
      const key = rhythmKey(bar, b.len);
      if (!out.has(key)) out.set(key, { id: String(song.id).slice(0, 24) + ':' + shortKey(key), name: rhythmName(bar), sig: Math.round(b.len), bars: [bar], tags: tagsOf(bar, Math.round(b.len)), at: {}, count: 0, song: song.id });
      const p = out.get(key);
      (p.at[hn] = p.at[hn] || []).push(b.i);
      p.count++;
    }
  }
  return [...out.values()].map((p) => ({ ...p, where: Object.entries(p.at).map(([hn, list]) => hn + (list.length === bs.length ? ' every bar' : ', bar' + (list.length > 1 ? 's ' : ' ') + ranges(list))).join(', ') + ' · ' + p.count + (p.count === 1 ? ' time' : ' times') }));
}

// ---------- random patterns: two 4/4 bars made only from what passed ----------
// Cells of one beat (or two) by the basic that teaches them.
const CELLS = [
  { from: 'quarters', cell: [[0, 1]], beats: 1 },
  { from: 'halves', cell: [[0, 2]], beats: 2 },
  { from: 'rests', cell: [], beats: 1 },
  { from: 'eighths', cell: [[0, 0.5], [0.5, 0.5]], beats: 1 },
  { from: 'dotq', cell: [[0, 1.5], [1.5, 0.5]], beats: 2 },
  { from: 'sync', cell: [[0, 0.5], [0.5, 1], [1.5, 0.5]], beats: 2 },
];
// Log keys must stay short (store KEY_RE allows 60 characters): a long rhythm key becomes a stable hash.
export function shortKey(k) {
  if (k.length <= 24) return k;
  let h = 0x811c9dc5;
  for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 0x01000193) >>> 0;
  return 'h' + h.toString(36);
}
export function randomPattern(data, rnd = Math.random) {
  const ok = CELLS.filter((c) => patPassed(data, c.from));
  if (!ok.some((c) => c.cell.length)) return null;
  const tags = new Set(['4/4']);
  const bar = () => {
    const b = []; let at = 0;
    while (at < 4) {
      const fit = ok.filter((c) => at + c.beats <= 4 && !(at === 0 && !c.cell.length)); // beat 1 always has a note
      const c = fit[Math.floor(rnd() * fit.length) % fit.length];
      for (const [st, ln] of c.cell) b.push([at + st, ln]);
      for (const t of BASICS.find((x) => x.id === c.from).tags) if (t !== 'pulse') tags.add(t);
      at += c.beats;
    }
    return b;
  };
  const bars = [bar(), bar()];
  const key = bars.map((b) => rhythmKey(b, 4)).join('|');
  return { id: 'rnd:' + shortKey(key), name: 'Random · ' + rhythmName(bars[0]).toLowerCase(), sig: 4, bars, tags: [...tags], random: true };
}

// ---------- a run ----------
export const patRunBars = (p, n = PAT.RUN_BARS) => Array.from({ length: n }, (_, i) => p.bars[i % p.bars.length]);
export const quietBars = (drop) => (drop ? PAT.QUIET.slice() : []);
// The expected notes of a run, for createTiming: one pitch (m 0) stands for any key.
export function runNotes(p, n = PAT.RUN_BARS) {
  const out = [];
  patRunBars(p, n).forEach((bar, bi) => bar.forEach(([st, ln], i) => out.push({ m: 0, t: bi * p.sig + st, d: ln, bar: bi, i })));
  return out;
}
const firstOnset = (p) => (p.bars[0].length ? p.bars[0][0][0] : 0);
// Start rule C: clicks every beatMs from clickT0. The first key sets bar 1 on the nearest click (or on the click before the
// pattern's first onset, when bar 1 starts with a rest). Returns t0 = when bar 1, beat 1 is.
export function snapStart(p, pressT, clickT0, beatMs) {
  const k = Math.round((pressT - clickT0) / beatMs);
  return clickT0 + k * beatMs - firstOnset(p) * beatMs;
}
// A judge for one run: createTiming with the pattern's notes; every key counts as the one pitch.
export const runJudge = (p, t0, beatMs, n = PAT.RUN_BARS) => createTiming({ notes: runNotes(p, n), beatMs, t0, minBeats: PAT.MIN_HOLD, hold: PAT.HOLD });

// Graded result of a finished run. judge = runJudge object, quiet = bar indexes without click.
// Adds to rhythmScore: per bar { on, n, q }, qTempo (bpm played in the quiet bars), backOff (offset in beats of the first
// note after the quiet bars, minus = early). presses = every key-down time of the run (ms), needed for qTempo and backOff.
export function scoreRun(p, judge, { bpm, quiet = [], presses = null } = {}) {
  const beatMs = 60000 / bpm, sc = rhythmScore(judge, { beatMs, minBeats: PAT.MIN_HOLD });
  const st = judge.states, okWin = Math.max(80, 0.15 * beatMs);
  const per = patRunBars(p).map((_, bi) => { const es = st.filter((s) => s.n.bar === bi); return { on: es.filter((s) => s.press !== null && s.j && s.j !== 'miss' && Math.abs(s.d) <= okWin).length, n: es.length, q: quiet.includes(bi) }; });
  // Without the click the played notes can drift past their written ones, so the quiet bars are read in order: the k-th key
  // after the quiet bars began stands for the k-th written note there, the next key for the first note after them.
  let qTempo = null, backOff = null;
  if (quiet.length && presses && presses.length) {
    const qs = Math.min(...quiet), qe = Math.max(...quiet) + 1, ns = runNotes(p), t0 = judge.states.length ? judge.states[0].at - judge.states[0].n.t * beatMs : 0;
    const want = ns.filter((n) => n.bar >= qs && n.bar < qe), next = ns.find((n) => n.bar >= qe);
    const ks = presses.filter((t) => t >= t0 + (qs * p.sig - 0.25) * beatMs).sort((a, b) => a - b);
    const pts = want.map((n, k) => [n.t, ks[k]]).filter((x) => x[1] !== undefined);
    if (pts.length >= 2 && pts[pts.length - 1][0] - pts[0][0] >= 1) {
      const n = pts.length, mx = pts.reduce((a, q) => a + q[0], 0) / n, my = pts.reduce((a, q) => a + q[1], 0) / n;
      let sxy = 0, sxx = 0; for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) * (x - mx); }
      const msPerBeat = sxx ? sxy / sxx : beatMs;
      if (msPerBeat > 0) qTempo = Math.round(60000 / msPerBeat);
    }
    const kb = ks[want.length];
    if (next && kb !== undefined) backOff = Math.round(((kb - (t0 + next.t * beatMs)) / beatMs) * 100) / 100;
  }
  // the Rhythm tab's own pass rule: rhythmScore (Songs) asks for no missed note, a pattern run allows PAT.MAX_MISS
  const pass = sc.total > 0 && sc.missed <= PAT.MAX_MISS && sc.extra <= RHYTHM_PASS.maxExtra && sc.onBeat >= RHYTHM_PASS.onBeatPass * sc.total - 1e-9;
  return { ...sc, pass, lengthsHeld: sc.lengths.total - sc.lengths.short, played: st.filter((s) => s.press !== null && s.j !== 'miss').length, per, qTempo, backOff, bpm };
}
// Why a run did not pass, in words ('' when it passed): every rule it broke, each with what passes.
export function patWhy(sc) {
  if (sc.pass) return '';
  const w = [], pc = sc.total ? Math.round((sc.onBeat / sc.total) * 100) : 0;
  if (sc.missed > PAT.MAX_MISS) w.push(`${sc.missed} missed notes (at most ${PAT.MAX_MISS})`);
  if (sc.extra > RHYTHM_PASS.maxExtra) w.push(`${sc.extra} extra keys (at most ${RHYTHM_PASS.maxExtra})`);
  if (sc.onBeat < RHYTHM_PASS.onBeatPass * sc.total - 1e-9) w.push(`${pc} % on the beat (${Math.round(RHYTHM_PASS.onBeatPass * 100)} % passes)`);
  return w.join(', ') || 'nothing played';
}
export const tempoHeld = (qTempo, bpm) => qTempo != null && Math.abs(qTempo - bpm) <= bpm * 0.04;

// Store a finished run. Returns { pass, second (second pass in a row: tempo up), up (next bpm), practiced (tag or null), entry }.
// data.log tells "two different patterns passed in a row" (the entry of this run is not in it yet).
export function patFinish(data, p, sc, { bpm, drop = false, now = Date.now(), complete = true } = {}) {
  const pat = data.pat || (data.pat = {});
  const s = { bpm: PAT.START, n: 0, pass: 0, best: 0, ...(pat[p.id] || {}) };
  const pass = complete && sc.pass;
  s.n++;
  let second = false;
  if (pass) { s.pass = (s.bpm === bpm ? s.pass : 0) + 1; s.best = Math.max(s.best || 0, bpm); } else s.pass = 0;
  s.bpm = bpm;
  if (s.pass >= PAT.PASSES) { s.bpm = Math.min(PAT.MAX, Math.round(bpm * PAT.UP)); s.pass = 0; second = true; }
  s.last = { t: now, pass: pass ? 1 : 0, on: sc.onBeat, total: sc.total };
  if (p.name) s.name = p.name;
  pat[p.id] = s;
  const tags = [...(p.tags || []), ...(drop ? ['fade'] : [])];
  const entry = { t: now, kind: 'drill', key: 'pat:' + p.id, mode: 'pattern', bpm, n: sc.total, ok: sc.onBeat, tags, pass: pass ? 1 : 0, miss: sc.missed, extra: sc.extra, ...(sc.pace ? { pace: sc.pace } : {}), ...(drop ? { drop: 1 } : {}), ...(complete ? {} : { ab: 1 }) };
  // Practiced (skills.js SERIES.pattern): this run and the pattern run before it passed, different patterns, a shared rhythm tag.
  let practiced = null;
  if (pass) {
    const prev = [...(data.log || [])].reverse().find((e) => e && e.kind === 'drill' && typeof e.key === 'string' && e.key.startsWith('pat:') && e.t < now);
    if (prev && prev.pass && prev.key !== entry.key) practiced = tags.find((t) => t !== 'fade' && (prev.tags || []).includes(t)) || null;
  }
  return { pass, second, up: s.bpm, practiced, entry };
}

