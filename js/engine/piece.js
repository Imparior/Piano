// Piece analysis: identical-bar patterns, per-bar state and what to practice next in a song.
// Pure: no DOM, no clock (callers pass `now`). Reads song progress schema 2 (see songprogress.js and the
// redesign hand-off): no screen uses this module yet.
//
// Per-bar stats: prog.songs[id].bars[bar][R|L|B][mode] = { runs, clean, errs, streak, last, rec? }
//   mode n = Learn (today's Notes), c = Recall, r = Rhythm, p = Performance.
//   clean = runs with no error in that bar; streak = clean runs in a row; rec (optional) = last up to 6 results of
//   that bar, newest last, '1' clean / '0' error. Without rec the rules fall back to streak and runs.
//   `bars` may be an array or an object keyed by bar index.
// Range facts (a joint of two phrases, two phrases together, Performance, the Rhythm tempo ladder) come from prog.log:
//   { t, song, range 'from-to', hands, mode, errs, ab?, hint?, pass?, tempo }. A run counts for every range it covers.
//
// The path through a piece (rules of the plan, stage 2):
//   1 identical bars are one pattern, learned once (patterns()); a pattern of one onset (a held bass note) needs no drill
//   2 progress is per bar (barStates()), not per chosen range
//   3 a new phrase: only its new patterns, then the phrase hands together in Learn, then Recall
//   4 hands apart only when both hands are busy in the bar, or together failed twice in a row
//   5 next phrase after two clean Recall runs in a row; no tempo gate
//   6 errors in the same bar in 2 of the last 3 runs: a loop of 1 to 2 bars entered from the bar before;
//     two clean in a row end it (the condition is gone); three failures in a row in Recall step back to Learn
//   7 two neighbouring phrases ready: the joint (last bar + first bar), then both phrases
//   8 Rhythm has its own tempo ladder (two passes raise the tempo 10 %) and blocks nothing: it is offered as `alt`
//   9 Performance: a section (up to 3 phrases), then the whole piece; learned = the first try of the day passes
//     in Performance on two days: one day or more after the whole piece first passed twice in a row, then 4+ days later
//   10 an abandoned run after an error is a failed attempt (in the bar stats that is songprogress' job; in the log here)
//   Session repeats (opts.recent): never more than 6 runs of the same step in a row; after 3 failures in a row of
//   the same step the step changes (Recall -> Learn, both hands -> one hand, a long range -> its worst bar, else slower).
//
// nextStep(song, prog, now, opts) -> { mode, from, to, hands, why, kind, ...extra } or null when nothing is due.
//   from/to are bar indexes, `to` exclusive. kind: pattern | learn | recall | loop | joint | pair | section | piece |
//   check | rhythm. Extra fields: phrase, bar (focus bar of a loop or pattern), slow (play it slower), tempo (Rhythm %),
//   alt (a Rhythm step to offer next to it), changed (why the step was changed by opts.recent).

import { bars } from './song.js';
import { dayOf } from './session.js';

export const PIECE_RULES = {
  patternClean: 2, // clean runs (summed over the bars of a pattern) that make a pattern known
  learnStreak: 2, // clean Learn runs in a row per bar before Recall
  recallStreak: 2, // clean Recall runs in a row per bar: phrase ready (rule 5)
  passStreak: 2, // clean runs in a row of a joint, a pair, a section, the piece
  busyOnsets: 2, // a hand with this many onsets in a bar is busy (rule 4)
  sectionPhrases: 3, // Performance sections (rule 9)
  maxRepeats: 6, // never more than this many runs of the same step in a row
  failChange: 3, // failures in a row of the same step before it changes
  rhythmStart: 60, rhythmStep: 10, rhythmMax: 100, // Rhythm tempo ladder, % of the song tempo
  checkGapDays: 4, // Performance check: next day, then 4+ days later
};

export const PIECE_MODES = { n: 'Learn', c: 'Recall', r: 'Rhythm', p: 'Performance' };

const EPS = 1 / 48;
// both hands, or the only hand the song has (same rule as songprogress finalHands)
const finalHands = (song) => { const has = (h) => song.notes.some((n) => n.h === h); return has('R') && has('L') ? 'B' : has('R') ? 'R' : 'L'; };
const q48 = (x) => Math.round(x * 48);

// ---------- patterns (rule 1) ----------
// Classes of identical bars for one hand ('R', 'L') or both ('B'): same length, same keys, same onsets and lengths
// relative to the bar start. Fingering is ignored. Bars where the hand has no notes get class -1.
// Returns { hand, bar: [classIndex | -1], classes: [{ id, bars: [i], first, onsets, notes }] }.
export function patterns(song, hand = 'B', bs = bars(song)) {
  const out = { hand, bar: [], classes: [] };
  const byKey = new Map();
  for (const b of bs) {
    const ns = barNotes(song, b, hand);
    if (!ns.length) { out.bar.push(-1); continue; }
    const key = q48(b.len) + '/' + ns.map((n) => (hand === 'B' ? n.h : '') + n.m + '@' + q48(n.t - b.t) + ':' + q48(n.d)).sort().join(',');
    let c = byKey.get(key);
    if (!c) {
      c = { id: out.classes.length, bars: [], first: b.i, onsets: new Set(ns.map((n) => q48(n.t))).size, notes: ns.length };
      byKey.set(key, c);
      out.classes.push(c);
    }
    c.bars.push(b.i);
    out.bar.push(c.id);
  }
  return out;
}

function barNotes(song, b, hand) {
  return song.notes.filter((n) => n.t >= b.t - EPS && n.t < b.t + b.len - EPS && (hand === 'B' || n.h === hand));
}

const onsetsIn = (song, b, h) => new Set(barNotes(song, b, h).map((n) => q48(n.t))).size;

// ---------- per-bar stats ----------
const songBars = (prog, id) => (prog && prog.songs && prog.songs[id] && prog.songs[id].bars) || null;

export function barStat(prog, songId, bar, hands, mode) {
  const bb = songBars(prog, songId);
  const x = bb && bb[bar];
  return (x && x[hands] && x[hands][mode]) || null;
}

const streakOf = (s) => (s ? s.streak || 0 : 0);
const recOf = (s) => (s && typeof s.rec === 'string' ? s.rec : null);

// Errors in 2 of the last 3 runs (rule 6). Fallback: the last run failed and at least two runs failed overall.
export function struggling(s) {
  if (!s || !s.runs) return false;
  const r = recOf(s);
  if (r !== null) return r.length >= 2 && [...r.slice(-3)].filter((c) => c === '0').length >= 2;
  return streakOf(s) === 0 && s.runs - (s.clean || 0) >= 2;
}

// The last `n` runs all failed. Fallback: streak 0 and at least n failures overall.
export function failedInRow(s, n) {
  if (!s || !s.runs) return false;
  const r = recOf(s);
  if (r !== null) return r.length >= n && /^0+$/.test(r.slice(-n));
  return streakOf(s) === 0 && s.runs - (s.clean || 0) >= n;
}

// n clean in a row now, or (with rec) n clean in a row recently and not struggling since: one slip in a later,
// longer run does not undo a ready bar; two slips in three runs do (then the loop rule takes over).
function heldStreak(s, n) {
  if (streakOf(s) >= n) return true;
  const r = recOf(s);
  return r !== null && r.includes('1'.repeat(n)) && !struggling(s);
}

// ---------- the song's frame ----------
function frame(song) {
  const bs = bars(song);
  const fin = finalHands(song);
  const pat = { R: patterns(song, 'R', bs), L: patterns(song, 'L', bs) };
  const has = (b, h) => pat[h].bar[b] >= 0;
  const busy = (b, h) => has(b, h) && onsetsIn(song, bs[b], h) >= PIECE_RULES.busyOnsets;
  const phrases = (song.phrases && song.phrases.length ? song.phrases : [{ name: 'Piece', from: 0, to: bs.length }])
    .map((p, i) => ({ ...p, i, name: p.name || 'Phrase ' + (i + 1) }));
  const phraseOf = (b) => { const p = phrases.find((x) => b >= x.from && b < x.to); return p ? p.i : -1; };
  const played = (b) => has(b, 'R') || has(b, 'L');
  return { bs, fin, pat, has, busy, phrases, phraseOf, played };
}

// Is pattern class `c` of hand `h` known: clean runs of its bars with that hand alone or both hands (any mode).
function patternKnown(prog, song, h, c) {
  let clean = 0;
  for (const b of c.bars) for (const hh of [h, 'B']) for (const m of ['n', 'c', 'r', 'p']) clean += (barStat(prog, song.id, b, hh, m) || {}).clean || 0;
  return clean >= PIECE_RULES.patternClean;
}

// Hands that play bar b. For the final hands of a one-hand song, that hand.
const handsOf = (F, b) => (F.has(b, 'R') && F.has(b, 'L') ? 'B' : F.has(b, 'R') ? 'R' : 'L');

function learnDone(prog, song, F, b) {
  const h = handsOf(F, b);
  return heldStreak(barStat(prog, song.id, b, h, 'n'), PIECE_RULES.learnStreak) ||
    streakOf(barStat(prog, song.id, b, h, 'c')) >= 1 || streakOf(barStat(prog, song.id, b, h, 'p')) >= 1;
}

const recallDone = (prog, song, F, b) => heldStreak(barStat(prog, song.id, b, handsOf(F, b), 'c'), PIECE_RULES.recallStreak);

// ---------- per-bar state (rule 2) ----------
// One entry per bar: { bar, phrase, pattern: { R, L } (class index or -1), shared: { R, L } (bars sharing the
// pattern), hands, known (every busy pattern of the bar is known), learn, recall, rhythm, perf, state }.
// state: 'rest' (no notes) | 'new' | 'known' (pattern learned elsewhere, bar not played yet) | 'learning' |
//        'learned' (Learn done) | 'recalled' (Recall done) | 'performed' (a clean Performance run).
export function barStates(song, prog) {
  const F = frame(song);
  return F.bs.map((b) => {
    const i = b.i;
    const base = { bar: i, phrase: F.phraseOf(i), pattern: { R: F.pat.R.bar[i], L: F.pat.L.bar[i] }, shared: { R: 0, L: 0 } };
    for (const h of ['R', 'L']) if (F.pat[h].bar[i] >= 0) base.shared[h] = F.pat[h].classes[F.pat[h].bar[i]].bars.length;
    if (!F.played(i)) return { ...base, hands: '', known: true, learn: false, recall: false, rhythm: false, perf: false, state: 'rest' };
    const hands = handsOf(F, i);
    const st = (m) => barStat(prog, song.id, i, hands, m);
    const any = ['n', 'c', 'r', 'p'].some((m) => (st(m) || {}).runs);
    const known = ['R', 'L'].every((h) => F.pat[h].bar[i] < 0 || F.pat[h].classes[F.pat[h].bar[i]].onsets < PIECE_RULES.busyOnsets ||
      patternKnown(prog, song, h, F.pat[h].classes[F.pat[h].bar[i]]));
    const learn = learnDone(prog, song, F, i);
    const recall = recallDone(prog, song, F, i);
    const rhythm = ((st('r') || {}).clean || 0) > 0;
    const perf = ((st('p') || {}).clean || 0) > 0;
    const state = perf && recall ? 'performed' : recall ? 'recalled' : learn ? 'learned' : any ? 'learning' : known ? 'known' : 'new';
    return { ...base, hands, known, learn, recall, rhythm, perf, state };
  });
}

// ---------- range facts from the run log ----------
const LOG_MODE = { notes: 'n', learn: 'n', n: 'n', rhythm: 'r', r: 'r', recall: 'c', c: 'c', perf: 'p', performance: 'p', p: 'p' };

function parseRange(k) {
  const m = /^(\d+)-(\d+)$/.exec(String(k || ''));
  return m ? [Number(m[1]), Number(m[2])] : null;
}

// Runs of a song that cover bars [from, to) in `mode` with `hands`, oldest first, as { t, ok, tempo }.
// Ignored: runs with a Hint, abandoned runs without an error. Rhythm and Performance use `pass` when present.
// exact = only runs of exactly that range (a drill), not longer runs that include it.
export function rangeRuns(prog, songId, from, to, mode, hands, exact = false) {
  const out = [];
  for (const e of (prog && prog.log) || []) {
    if (e.song !== songId || LOG_MODE[e.mode] !== mode || e.hands !== hands || e.hint) continue;
    const r = parseRange(e.range);
    if (!r || r[0] > from || r[1] < to || (exact && (r[0] !== from || r[1] !== to))) continue;
    if (e.ab && !e.errs) continue;
    const ok = !e.ab && (typeof e.pass === 'boolean' ? e.pass : !e.errs);
    out.push({ t: e.t || 0, ok, tempo: e.tempo || 0 });
  }
  return out.sort((a, b) => a.t - b.t);
}

// Successes in a row at the end (fails = failures in a row at the end).
export function rangeStreak(prog, songId, from, to, mode, hands, exact = false) {
  const rs = rangeRuns(prog, songId, from, to, mode, hands, exact);
  let n = 0;
  for (let k = rs.length - 1; k >= 0 && rs[k].ok; k--) n++;
  return n;
}

export function rangeFails(prog, songId, from, to, mode, hands, exact = false) {
  const rs = rangeRuns(prog, songId, from, to, mode, hands, exact);
  let n = 0;
  for (let k = rs.length - 1; k >= 0 && !rs[k].ok; k--) n++;
  return n;
}

// Rhythm tempo ladder for a range (rule 8): start at rhythmStart, two passes in a row at the current tempo or faster
// raise it by rhythmStep, up to rhythmMax. A run slower than the current tempo neither counts nor breaks the pair.
// The best tempo of an old-style clean Rhythm run on a covering range (songprogress `r.bestTempo`) is a floor.
// Returns { tempo, passes (at this tempo, in a row), done (passed twice at rhythmMax) }.
export function rhythmLadder(prog, songId, from, to, hands) {
  const R = PIECE_RULES;
  let tempo = R.rhythmStart;
  const s = prog && prog.songs && prog.songs[songId];
  if (s && s.ranges) {
    for (const [k, rg] of Object.entries(s.ranges)) {
      const r = parseRange(k);
      const m = rg && rg.modes && rg.modes[hands];
      if (r && r[0] <= from && r[1] >= to && m && m.r && m.r.bestTempo) tempo = Math.max(tempo, Math.min(R.rhythmMax, Math.floor(m.r.bestTempo / R.rhythmStep) * R.rhythmStep));
    }
  }
  let passes = 0, done = false;
  for (const x of rangeRuns(prog, songId, from, to, 'r', hands)) {
    if (x.tempo && x.tempo < tempo - 0.5) continue;
    if (!x.ok) { passes = 0; continue; }
    passes++;
    if (passes >= 2) {
      if (tempo >= R.rhythmMax) { done = true; passes = 2; continue; }
      tempo = Math.min(R.rhythmMax, tempo + R.rhythmStep);
      passes = 0;
    }
  }
  return { tempo, passes, done };
}

// Learned piece (rule 9): the whole piece in Performance, both hands (final hands), first try of the day.
// Returns { passed (two passes in a row reached), days: [day] first tries that passed after it, learned, due, nextDay }.
export function pieceCheck(song, prog, now, tzMin = 0) {
  const F = frame(song);
  const runs = rangeRuns(prog, song.id, 0, F.bs.length, 'p', F.fin);
  let n = 0, at = -1;
  for (const r of runs) { n = r.ok ? n + 1 : 0; if (n >= PIECE_RULES.passStreak) { at = dayOf(r.t, tzMin); break; } }
  if (at < 0) return { passed: false, days: [], learned: false, due: false, nextDay: null };
  const firsts = new Map();
  for (const r of runs) { const d = dayOf(r.t, tzMin); if (d > at && !firsts.has(d)) firsts.set(d, r.ok); }
  // a failed first try starts the checks again from that day
  let need = at + 1, days = [];
  for (const [d, ok] of [...firsts.entries()].sort((a, b) => a[0] - b[0])) {
    if (d < need) continue;
    if (ok) { days.push(d); need = d + PIECE_RULES.checkGapDays; if (days.length >= 2) break; } else { days = []; need = d + 1; }
  }
  const learned = days.length >= 2;
  const today = dayOf(now, tzMin);
  return { passed: true, days, learned, due: !learned && today >= need && !firsts.has(today), nextDay: learned ? null : need };
}

// ---------- next step ----------
const P1 = (b) => b + 1; // bar numbers in texts are 1-based
const barsText = (from, to) => (to - from === 1 ? 'bar ' + P1(from) : 'bars ' + P1(from) + '-' + to);
const HAND_TXT = { R: 'right hand', L: 'left hand', B: 'hands together' };

// Hands for a drill [from, to) on bar b in `mode` (rule 4): together, unless both hands are busy or this drill
// together failed twice in a row (runs of exactly this range); then the busier hand alone until it has two clean
// runs in a row on bar b, then the other, then together again, slower.
function drillHands(prog, song, F, b, mode, from, to) {
  const both = F.has(b, 'R') && F.has(b, 'L');
  if (!both) return { hands: handsOf(F, b) };
  const bothBusy = F.busy(b, 'R') && F.busy(b, 'L');
  const failed = rangeFails(prog, song.id, from, to, mode, 'B', true) >= 2;
  if (!bothBusy && !failed) return { hands: 'B' };
  // a hand that only holds one note in the bar is not drilled alone
  const n = (h) => onsetsIn(song, F.bs[b], h);
  let order = ['R', 'L'].filter((h) => F.busy(b, h)).sort((x, y) => n(y) - n(x));
  if (!order.length) order = [n('L') > n('R') ? 'L' : 'R'];
  for (const h of order) if (!heldStreak(barStat(prog, song.id, b, h, mode), 2)) return { hands: h, apart: bothBusy ? 'busy' : 'failed' };
  return { hands: 'B', slow: failed };
}

function loopStep(prog, song, F, p, mode, from, to) {
  // the first bar in [from, to) that struggles in this mode with the hands that play it
  for (let b = from; b < to; b++) {
    if (!F.played(b)) continue;
    const s = barStat(prog, song.id, b, handsOf(F, b), mode);
    if (!struggling(s)) continue;
    const two = b + 1 < to && F.played(b + 1) && struggling(barStat(prog, song.id, b + 1, handsOf(F, b + 1), mode));
    const end = b + (two ? 2 : 1);
    const start = Math.max(0, b - 1);
    let m = mode;
    let back = false;
    if (mode === 'c' && failedInRow(s, PIECE_RULES.failChange)) { m = 'n'; back = true; }
    const d = drillHands(prog, song, F, b, m, start, end);
    const what = barsText(b, end);
    let why = what[0].toUpperCase() + what.slice(1) + ' had mistakes in 2 of the last 3 runs: loop it' + (start < b ? ', entering from bar ' + P1(start) : '') + '. Two clean in a row and back to the phrase.';
    if (back) why = 'Bar ' + P1(b) + ' failed 3 times in a row from memory: back to Learn for it, entering from bar ' + P1(start) + '.';
    if (d.apart) why += ' ' + HAND_TXT[d.hands][0].toUpperCase() + HAND_TXT[d.hands].slice(1) + ' alone first: ' + (d.apart === 'busy' ? 'both hands are busy here.' : 'together failed twice.');
    if (d.slow) why += ' Slower.';
    return { mode: m, from: start, to: end, hands: d.hands, kind: 'loop', phrase: p.i, bar: b, ...(d.slow ? { slow: true } : {}), why };
  }
  return null;
}

// Steps of one phrase that is not ready yet: new patterns, then Learn together, then Recall (rule 3), with loops (rule 6).
function phraseStep(prog, song, F, p) {
  // new patterns (rule 1, 3)
  const seen = new Set();
  for (let b = p.from; b < p.to; b++) {
    for (const h of ['R', 'L']) {
      const ci = F.pat[h].bar[b];
      if (ci < 0 || seen.has(h + ci)) continue;
      seen.add(h + ci);
      const c = F.pat[h].classes[ci];
      if (c.onsets < PIECE_RULES.busyOnsets || patternKnown(prog, song, h, c)) continue;
      const d = drillHands(prog, song, F, b, 'n', b, b + 1);
      // a hand-alone drill of the other hand does not teach this pattern
      const hands = d.hands === 'B' || d.hands === h ? d.hands : h;
      const rep = c.bars.length > 1 ? ' It repeats in ' + c.bars.length + ' bars: learn it once.' : '';
      let why = 'New in ' + p.name + ': bar ' + P1(b) + ' (' + HAND_TXT[h] + ').' + rep;
      if (hands !== 'B' && F.has(b, 'R') && F.has(b, 'L')) why += ' ' + HAND_TXT[hands][0].toUpperCase() + HAND_TXT[hands].slice(1) + ' alone: ' + (d.apart === 'failed' ? 'together failed twice.' : 'both hands are busy here.');
      return { mode: 'n', from: b, to: b + 1, hands, kind: 'pattern', phrase: p.i, bar: b, ...(d.slow ? { slow: true } : {}), why };
    }
  }
  const playedBars = [];
  for (let b = p.from; b < p.to; b++) if (F.played(b)) playedBars.push(b);
  const learnt = playedBars.every((b) => learnDone(prog, song, F, b));
  const mode = learnt ? 'c' : 'n';
  const loop = loopStep(prog, song, F, p, mode, p.from, p.to);
  if (loop) return loop;
  if (!learnt) {
    return { mode: 'n', from: p.from, to: p.to, hands: F.fin, kind: 'learn', phrase: p.i,
      why: p.name + ': ' + HAND_TXT[F.fin] + ' in Learn, ' + barsText(p.from, p.to) + '. Two clean runs and it goes to memory.' };
  }
  return { mode: 'c', from: p.from, to: p.to, hands: F.fin, kind: 'recall', phrase: p.i,
    why: p.name + ' from memory. Two clean runs in a row open the next phrase.' };
}

const phraseReady = (prog, song, F, p) => {
  for (let b = p.from; b < p.to; b++) if (F.played(b) && !recallDone(prog, song, F, b)) return false;
  return true;
};

// Every step in order of priority, without the session rules. nextStep picks from this list.
export function candidates(song, prog, now = 0, opts = {}) {
  const F = frame(song);
  const R = PIECE_RULES;
  const out = [];
  const done = (from, to, mode) => rangeStreak(prog, song.id, from, to, mode, F.fin) >= R.passStreak;
  const ps = F.phrases;
  const sections = [];
  for (let k = 0; k < ps.length; k += R.sectionPhrases) sections.push(ps.slice(k, k + R.sectionPhrases));
  const secOf = (i) => Math.floor(i / R.sectionPhrases);
  let ready = 0; // phrases ready from the start
  for (const p of ps) {
    if (!phraseReady(prog, song, F, p)) { out.push(phraseStep(prog, song, F, p)); break; }
    ready++;
    if (p.i > 0) {
      const a = ps[p.i - 1];
      const j0 = Math.max(a.from, a.to - 1), j1 = Math.min(p.to, p.from + 1);
      const jl = loopStep(prog, song, F, p, 'c', j0, j1);
      if (!done(j0, j1, 'c')) { out.push(jl || { mode: 'c', from: j0, to: j1, hands: F.fin, kind: 'joint', phrase: p.i, why: 'Join ' + a.name + ' and ' + p.name + ': the last bar and the first bar, from memory.' }); break; }
      if (!done(a.from, p.to, 'c')) { out.push({ mode: 'c', from: a.from, to: p.to, hands: F.fin, kind: 'pair', phrase: p.i, why: a.name + ' and ' + p.name + ' in one run, from memory.' }); break; }
    }
    const sec = sections[secOf(p.i)];
    if (sections.length > 1 && sec.length > 1 && p.i === sec[sec.length - 1].i) {
      const from = sec[0].from, to = p.to;
      if (!done(from, to, 'p')) { out.push({ mode: 'p', from, to, hands: F.fin, kind: 'section', phrase: p.i, why: 'Play ' + barsText(from, to) + ' without stopping: notes, rhythm and tempo count.' }); break; }
    }
  }
  if (ready === ps.length) {
    const ck = pieceCheck(song, prog, now, opts.tzMin);
    if (!ck.passed) out.push({ mode: 'p', from: 0, to: F.bs.length, hands: F.fin, kind: 'piece', why: 'The whole piece without stopping. Two passes in a row, then a check on other days.' });
    else if (ck.due) out.push({ mode: 'p', from: 0, to: F.bs.length, hands: F.fin, kind: 'check', why: 'First try of the day, after a break: the whole piece in Performance.' });
  }
  // Rhythm (rule 8): the first ready phrase whose ladder is not done, at its tempo
  for (const p of ps.slice(0, ready)) {
    const L = rhythmLadder(prog, song.id, p.from, p.to, F.fin);
    if (L.done) continue;
    out.push({ mode: 'r', from: p.from, to: p.to, hands: F.fin, kind: 'rhythm', phrase: p.i, tempo: L.tempo,
      why: p.name + ' in Rhythm at ' + L.tempo + ' %. ' + (L.passes ? 'One more pass' : 'Two passes') + ' and the tempo goes up 10 %.' });
    break;
  }
  return out;
}

const same = (a, b) => a && b && a.mode === b.mode && a.from === b.from && a.to === b.to && a.hands === b.hands;

// The next step. opts:
//   recent  steps run in this session, oldest first: [{ mode, from, to, hands, ok }] (applies the repeat rules)
//   mode    'r' (Rhythm) or 'p' (Performance) asks for the next step of that mode only
//   tzMin   time zone for "first try of the day" (minutes, as session.js dayOf)
export function nextStep(song, prog, now = 0, opts = {}) {
  const list = candidates(song, prog, now, opts);
  if (opts.mode === 'r') return list.find((s) => s.mode === 'r') || null;
  if (opts.mode === 'p') {
    const p = list.find((s) => s.mode === 'p');
    if (p) return p;
    const F = frame(song);
    const ready = F.phrases.filter((ph) => phraseReady(prog, song, F, ph));
    let to = 0; // the longest ready stretch from the start
    for (const ph of F.phrases) { if (!ready.includes(ph)) break; to = ph.to; }
    return to ? { mode: 'p', from: 0, to, hands: F.fin, kind: 'section', why: 'Play ' + barsText(0, to) + ' without stopping.' } : null;
  }
  const main = list.find((s) => s.mode !== 'r') || null;
  const alt = list.find((s) => s.mode === 'r') || null;
  let step = main || alt;
  if (!step) return null;
  const recent = opts.recent || [];
  let run = 0, fails = 0;
  for (let k = recent.length - 1; k >= 0 && same(recent[k], step); k--) { run++; if (!recent[k].ok && fails === run - 1) fails++; }
  if (run >= PIECE_RULES.maxRepeats) {
    const other = list.find((s) => !same(s, step));
    if (other) step = { ...other, changed: 'repeats', why: other.why + ' (' + PIECE_RULES.maxRepeats + ' runs of the same thing in a row: something else now.)' };
    else step = { ...step, slow: true, changed: 'repeats', why: step.why + ' Slower: ' + PIECE_RULES.maxRepeats + ' runs in a row of the same thing.' };
  } else if (fails >= PIECE_RULES.failChange) {
    step = changeStep(song, prog, step);
  }
  if (step !== alt && alt && !same(alt, step)) step = { ...step, alt };
  return step;
}

// Three failures in a row of the same step: make it easier (rule "after three failures the app proposes a change").
function changeStep(song, prog, s) {
  const F = frame(song);
  const tag = { changed: 'failed', why: '' };
  if (s.mode === 'c') return { ...s, ...tag, mode: 'n', kind: s.kind, why: 'Three misses in a row from memory: once more in Learn, with the notes shown.' };
  if (s.hands === 'B' && s.to - s.from <= 2) {
    const b = s.bar ?? s.from;
    const h = onsetsIn(song, F.bs[b], 'R') >= onsetsIn(song, F.bs[b], 'L') ? 'R' : 'L';
    return { ...s, ...tag, hands: h, why: 'Three misses in a row: ' + HAND_TXT[h] + ' alone first.' };
  }
  if (s.to - s.from > 2) {
    // the bar with the most failures in this mode
    let worst = s.from, w = -1;
    for (let b = s.from; b < s.to; b++) {
      const x = barStat(prog, song.id, b, s.hands, s.mode);
      const f = x ? x.runs - (x.clean || 0) : 0;
      if (f > w) { w = f; worst = b; }
    }
    const from = Math.max(s.from, worst - 1);
    return { ...s, ...tag, kind: 'loop', from, to: worst + 1, bar: worst, why: 'Three misses in a row: loop ' + barsText(worst, worst + 1) + (from < worst ? ', entering from bar ' + P1(from) : '') + '.' };
  }
  return { ...s, ...tag, slow: true, why: 'Three misses in a row: the same, slower.' };
}
