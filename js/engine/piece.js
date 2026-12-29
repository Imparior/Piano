// Piece analysis: identical-bar patterns, per-bar state and what to practice next in a song.
// Pure: no DOM, no clock (callers pass `now`). Reads song progress schema 2 (see songprogress.js and the
// redesign hand-off). Used by the Songs screens (Next card, strip, chips) and by the session generator.
//
// Per-bar stats: prog.songs[id].bars[bar][R|L|B][mode] = { runs, clean, errs, streak, last, rec?, lg? }
//   mode n = Learn (today's Notes), c = Recall, r = Rhythm, p = Performance.
//   clean = runs with no error in that bar; streak = clean runs in a row; rec (optional) = last up to 6 results of
//   that bar, newest last, '1' clean / '0' error. Without rec the rules fall back to streak and runs.
//   lg (mode n) = how many of the runs were made on the old Notes screen, before the Learn mode: see freshLearn().
//   `bars` may be an array or an object keyed by bar index.
//   A run is stored with the hands of the run. The path reads a bar with the piece's final hands; in a bar where only
//   one hand plays, runs of that hand alone are the same task, so both records count as one history (pathStat).
// Range facts that must outlive the log (it keeps the newest 2000 runs) come from the range counters
//   prog.songs[id].ranges['from-to'].modes[hands]: c.best / p.best (a joint, a pair, a section passed twice in a row),
//   c.clean / p.clean (a phrase played whole from memory), n.cl (clean Learn runs), r.pt (Rhythm passes by tempo),
//   p.h (every Performance run of the whole piece). A counter counts for every range its range covers.
// Recent facts come from prog.log: { t, song, range 'from-to', hands, mode, errs, ab?, hint?, pass?, tempo, lg? }
//   (the chips of a range, "together failed twice", the first try of the day).
//
// The path through a piece (rules of the plan, stage 2):
//   1 identical bars are one pattern, learned once (patterns()); a pattern of one onset (a held bass note) needs no drill
//   2 progress is per bar (barStates()), not per chosen range
//   3 a new phrase: only its new patterns, then the phrase hands together in Learn (always once in one piece, also
//     when every bar was drilled alone), then Recall. Recall opens only on clean runs made in the Learn mode, and it
//     starts small: two bars at a time, then the whole phrase (Viktor, 2026-12-11). Two bars identical to bars that
//     were already clean from memory are not asked again in pairs.
//   4 hands apart only when both hands are busy in the bar, or together failed twice in a row
//   5 next phrase after two clean Recall runs in a row of every bar, one of them of the whole phrase; no tempo gate
//   6 errors in the same bar in 2 of the last 3 runs: a loop of 1 to 2 bars entered from the bar before;
//     two clean in a row end it (the condition is gone); three failures in a row in Recall step back to Learn
//     for that bar, and a clean Learn run after them (two in a row held) brings the Recall loop back
//   7 two neighbouring phrases ready: the joint (last bar + first bar), then both phrases. A joint, a pair, a section
//     that passed twice in a row stays passed: a later slip is the bar rule's business (6), never a step back
//   8 Rhythm has its own tempo ladder (two passes at the ladder tempo or faster raise it 10 %; a failed run takes no
//     pass away) and blocks nothing: it is offered as `alt`
//   9 Performance: a section (up to 3 phrases), then the whole piece, once every phrase is ready: a section does not
//     hold the next phrase back (rule 5). On request (opts.mode 'p') a ready section is offered earlier.
//     Learned = the first try of the day passes in Performance on two days: one day or more after the whole piece
//     first passed twice in a row, then 4+ days later
//   10 an abandoned run after an error is a failed attempt (in the bar stats that is songprogress' job; in the log here)
//   Session repeats (opts.recent): never more than 6 runs of the same step in a row; after 3 failures in a row of
//   the same step the step changes (Recall -> Learn, both hands -> one hand, a long range -> its worst bar, else slower).
//
// nextStep(song, prog, now, opts) -> { mode, from, to, hands, why, kind, ...extra } or null when nothing is due.
//   from/to are bar indexes, `to` exclusive. kind: pattern | learn | recall | loop | joint | pair | section | piece |
//   check | rhythm. Extra fields: phrase, bar (focus bar of a loop or pattern), slow (play it slower), tempo (Rhythm %),
//   alt (a Rhythm step to offer next to it), changed (why the step was changed by opts.recent), chunk (a Recall step
//   of two bars of a longer phrase). No field is called `part`: the session generator spreads a step into its own
//   part record.

import { bars } from './song.js';
import { dayOf } from './session.js';

export const PIECE_RULES = {
  patternClean: 2, // clean runs (summed over the bars of a pattern) that make a pattern known
  learnStreak: 2, // clean Learn runs in a row per bar before Recall
  recallStreak: 2, // clean Recall runs in a row per bar: phrase ready (rule 5)
  recallChunk: 2, // bars of the first runs from memory of a longer phrase (rule 3)
  passStreak: 2, // clean runs in a row of a joint, a pair, a section, the piece
  busyOnsets: 2, // a hand with this many onsets in a bar is busy (rule 4)
  sectionPhrases: 3, // Performance sections (rule 9)
  maxRepeats: 6, // never more than this many runs of the same step in a row
  failChange: 3, // failures in a row of the same step before it changes
  rhythmStart: 60, rhythmStep: 10, rhythmMax: 100, rhythmPasses: 2, // Rhythm tempo ladder, % of the song tempo
  checkGapDays: 4, // Performance check: next day, then 4+ days later
};

// Scales (Viktor 2026-12-11, "все да" to a shorter path): the Rhythm ladder of a scale is two passes at 80 %, the
// tempo Performance needs to count (skills.js SERIES.perf.tempo), not 60 to 100 % in steps of 10 (up to 10 passes a hand).
export const SCALE_RHYTHM = { rhythmStart: 80, rhythmStep: 10, rhythmMax: 80, rhythmPasses: 2 };
export const ladderRules = (song) => (song && song.scale ? { ...PIECE_RULES, ...SCALE_RHYTHM } : PIECE_RULES);

export const PIECE_MODES = { n: 'Learn', c: 'From memory', r: 'Rhythm', p: 'Performance' };

const EPS = 1 / 48;
// both hands, or the only hand the song has (same rule as songprogress finalHands)
// song.fin (0.24.0): a scale is learned one hand at a time; the app sets the hand it is played with
const finalHands = (song) => { if (song.fin) return song.fin; const has = (h) => song.notes.some((n) => n.h === h); return has('R') && has('L') ? 'B' : has('R') ? 'R' : 'L'; };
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

// A Learn summary without the runs of the old Notes screen (B.lg of them, the oldest): what was played in the Learn
// mode. Old runs still show on the strip and keep a pattern known, but they do not open Recall and start no loop.
export function freshLearn(s) {
  if (!s || !s.lg) return s || null;
  const k = Math.max(0, (s.runs || 0) - s.lg);
  if (!k) return null;
  const rec = recOf(s);
  const r = rec === null ? null : rec.slice(-Math.min(rec.length, k));
  const streak = Math.min(streakOf(s), k);
  return { ...s, runs: k, streak, clean: r !== null && r.length >= k ? [...r].filter((c) => c === '1').length : Math.max(streak, Math.min(k, s.clean || 0)), ...(r !== null ? { rec: r } : {}) };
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

// Two records of the same bar as one history: the results of the record played last come after the other's.
function mergeStat(a, o) {
  if (!a || !o) return a || o || null;
  const [x, y] = (o.last || 0) > (a.last || 0) ? [a, o] : [o, a]; // x the older record, y the newer
  const rx = recOf(x), ry = recOf(y);
  const out = { runs: (x.runs || 0) + (y.runs || 0), clean: (x.clean || 0) + (y.clean || 0), errs: (x.errs || 0) + (y.errs || 0),
    streak: streakOf(y) + ((y.clean || 0) >= (y.runs || 0) ? streakOf(x) : 0), last: Math.max(x.last || 0, y.last || 0) };
  if (rx !== null && ry !== null) out.rec = (rx + ry).slice(-6);
  if (x.lg || y.lg) out.lg = (x.lg || 0) + (y.lg || 0);
  return out;
}
// The record of bar b the path goes by: the final hands' record (a phrase run of a two-hand piece is stored with both
// hands, also in a bar where one hand rests) together with the record of the one hand that plays the bar (a drill of
// that bar alone): in such a bar both are the same task. fresh = Learn without the runs of the old Notes screen.
function pathStat(prog, song, F, b, mode, fresh = false) {
  const own = handsOf(F, b), pick = (h) => { const x = barStat(prog, song.id, b, h, mode); return fresh ? freshLearn(x) : x; };
  return own !== F.fin ? mergeStat(pick(F.fin), pick(own)) : pick(F.fin);
}
// The same for callers outside: barRec(song, prog)(bar, mode)
export function barRec(song, prog) {
  const F = frame(song);
  return (b, mode) => (F.played(b) ? pathStat(prog, song, F, b, mode) : null);
}

const recallDone = (prog, song, F, b) => heldStreak(pathStat(prog, song, F, b, 'c'), PIECE_RULES.recallStreak);
// Notes known, for the strip: runs of the old Notes screen count, and so does a clean run from memory.
const learnDone = (prog, song, F, b) => heldStreak(pathStat(prog, song, F, b, 'n'), PIECE_RULES.learnStreak) ||
  streakOf(pathStat(prog, song, F, b, 'c')) >= 1 || streakOf(pathStat(prog, song, F, b, 'p')) >= 1;
// Recall may open (rule 3): two clean runs in a row made in the Learn mode. One lucky bar in a run from memory does
// not open it (2026-12-11: the app had sent him into Recall on old runs; those tries prove nothing). A bar that is
// clean twice in a row from memory has nothing left to learn.
const learnOpen = (prog, song, F, b) => heldStreak(pathStat(prog, song, F, b, 'n', true), PIECE_RULES.learnStreak) || recallDone(prog, song, F, b);

// ---------- per-bar state (rule 2) ----------
// One entry per bar: { bar, phrase, pattern: { R, L } (class index or -1), shared: { R, L } (bars sharing the
// pattern), hands, known (every busy pattern of the bar is known), learn (notes known: old Notes runs count),
// open (Recall may open: clean runs made in the Learn mode), recall, rhythm, perf, state }.
// state: 'rest' (no notes) | 'new' | 'known' (pattern learned elsewhere, bar not played yet) | 'learning' |
//        'learned' (Learn done) | 'recalled' (Recall done) | 'performed' (a clean Performance run).
export function barStates(song, prog) {
  const F = frame(song);
  return F.bs.map((b) => {
    const i = b.i;
    const base = { bar: i, phrase: F.phraseOf(i), pattern: { R: F.pat.R.bar[i], L: F.pat.L.bar[i] }, shared: { R: 0, L: 0 } };
    for (const h of ['R', 'L']) if (F.pat[h].bar[i] >= 0) base.shared[h] = F.pat[h].classes[F.pat[h].bar[i]].bars.length;
    if (!F.played(i)) return { ...base, hands: '', known: true, learn: false, open: false, recall: false, rhythm: false, perf: false, state: 'rest' };
    const hands = handsOf(F, i);
    const st = (m) => pathStat(prog, song, F, i, m);
    const any = ['n', 'c', 'r', 'p'].some((m) => (st(m) || {}).runs);
    const known = ['R', 'L'].every((h) => F.pat[h].bar[i] < 0 || F.pat[h].classes[F.pat[h].bar[i]].onsets < PIECE_RULES.busyOnsets ||
      patternKnown(prog, song, h, F.pat[h].classes[F.pat[h].bar[i]]));
    const learn = learnDone(prog, song, F, i);
    const recall = recallDone(prog, song, F, i);
    const rhythm = ((st('r') || {}).clean || 0) > 0;
    const perf = ((st('p') || {}).clean || 0) > 0;
    const state = perf && recall ? 'performed' : recall ? 'recalled' : learn ? 'learned' : any ? 'learning' : known ? 'known' : 'new';
    return { ...base, hands, known, learn, open: learnOpen(prog, song, F, i), recall, rhythm, perf, state };
  });
}

// ---------- range facts from the run log ----------
const LOG_MODE = { notes: 'n', learn: 'n', n: 'n', rhythm: 'r', r: 'r', recall: 'c', c: 'c', perf: 'p', performance: 'p', p: 'p' };

function parseRange(k) {
  const m = /^(\d+)-(\d+)$/.exec(String(k || ''));
  return m ? [Number(m[1]), Number(m[2])] : null;
}

// Runs of a song that cover bars [from, to) in `mode` with `hands`, oldest first, as { t, ok, tempo, lg? }.
// Ignored: runs with a Hint, abandoned runs without an error. Rhythm and Performance use `pass` when present.
// exact = only runs of exactly that range (a drill), not longer runs that include it.
// lg = a Learn run of the old Notes screen (songprogress): rangeStreak and rangeFails leave those out.
export function rangeRuns(prog, songId, from, to, mode, hands, exact = false) {
  const out = [];
  for (const e of (prog && prog.log) || []) {
    if (e.song !== songId || LOG_MODE[e.mode] !== mode || e.hands !== hands || e.hint || e.win) continue; // a beat window (0.42.0) is no run of bars
    const r = parseRange(e.range);
    if (!r || r[0] > from || r[1] < to || (exact && (r[0] !== from || r[1] !== to))) continue;
    if (e.ab && !e.errs) continue;
    const ok = !e.ab && (typeof e.pass === 'boolean' ? e.pass : !e.errs);
    out.push({ t: e.t || 0, ok, tempo: e.tempo || 0, ...(e.lg ? { lg: 1 } : {}) });
  }
  return out.sort((a, b) => a.t - b.t);
}

// Successes in a row at the end (fails = failures in a row at the end).
export function rangeStreak(prog, songId, from, to, mode, hands, exact = false) {
  const rs = rangeRuns(prog, songId, from, to, mode, hands, exact).filter((r) => !r.lg);
  let n = 0;
  for (let k = rs.length - 1; k >= 0 && rs[k].ok; k--) n++;
  return n;
}

export function rangeFails(prog, songId, from, to, mode, hands, exact = false) {
  const rs = rangeRuns(prog, songId, from, to, mode, hands, exact).filter((r) => !r.lg);
  let n = 0;
  for (let k = rs.length - 1; k >= 0 && !rs[k].ok; k--) n++;
  return n;
}

// The counters (songprogress M) of every stored range that covers bars [from, to), for `hands`.
function covering(prog, songId, from, to, hands) {
  const out = [];
  const s = prog && prog.songs && prog.songs[songId];
  for (const [k, rg] of Object.entries((s && s.ranges) || {})) {
    const r = parseRange(k), m = rg && rg.modes && rg.modes[hands];
    if (r && m && r[0] <= from && r[1] >= to) out.push(m);
  }
  return out;
}

// Was [from, to) ever passed `passStreak` times in a row in `mode` ('c' or 'p')? It stays passed (rule 7): the range
// counters remember it after the log has dropped the runs; the log adds runs of different ranges that cover it in turn.
function passedTwice(prog, songId, from, to, mode, hands) {
  const need = PIECE_RULES.passStreak;
  if (covering(prog, songId, from, to, hands).some((m) => m[mode] && (m[mode].best || 0) >= need)) return true;
  let n = 0;
  for (const r of rangeRuns(prog, songId, from, to, mode, hands)) { n = r.ok ? n + 1 : 0; if (n >= need) return true; }
  return false;
}

// Was [from, to) ever played clean in one run from memory (Recall, or a passed Performance)?
function playedWhole(prog, songId, from, to, hands) {
  if (covering(prog, songId, from, to, hands).some((m) => ((m.c && m.c.clean) || 0) > 0 || ((m.p && m.p.clean) || 0) > 0)) return true;
  return ['c', 'p'].some((mode) => rangeRuns(prog, songId, from, to, mode, hands).some((r) => r.ok));
}

// Was [from, to) ever played clean in one run in the Learn mode (runs of the old Notes screen do not count)?
function learntWhole(prog, songId, from, to, hands) {
  if (covering(prog, songId, from, to, hands).some((m) => ((m.n && m.n.cl) || 0) > 0)) return true;
  return rangeRuns(prog, songId, from, to, 'n', hands).some((r) => r.ok && !r.lg);
}

// Rhythm tempo ladder for a range (rule 8): start at rhythmStart; two passes at the ladder tempo or faster raise it
// by rhythmStep, up to rhythmMax. A failed run takes no pass away, a run slower than the ladder tempo does not count,
// and two passes well above it carry the ladder up to their tempo at once. Passes are read from the counters of every
// stored range that covers these bars (r.pt, songprogress), so they outlive the log. The best tempo of a fully clean
// Rhythm run (r.bestTempo) is a floor.
// Returns { tempo, passes (at this tempo or faster, below rhythmPasses), done (passed twice at rhythmMax) }.
export function rhythmLadder(prog, songId, from, to, hands, R = PIECE_RULES) {
  const pt = new Map();
  let tempo = R.rhythmStart;
  for (const m of covering(prog, songId, from, to, hands)) {
    if (!m.r) continue;
    if (m.r.bestTempo) tempo = Math.max(tempo, Math.min(R.rhythmMax, Math.floor(m.r.bestTempo / R.rhythmStep) * R.rhythmStep));
    for (const [t, n] of Object.entries(m.r.pt || {})) pt.set(+t, (pt.get(+t) || 0) + n);
  }
  const at = (T) => { let n = 0; for (const [t, k] of pt) if (t >= T - 0.5) n += k; return n; };
  let done = false;
  while (at(tempo) >= R.rhythmPasses) {
    if (tempo >= R.rhythmMax) { done = true; break; }
    tempo = Math.min(R.rhythmMax, tempo + R.rhythmStep);
  }
  return { tempo, passes: done ? R.rhythmPasses : Math.min(R.rhythmPasses - 1, at(tempo)), done };
}

// Learned piece (rule 9): the whole piece in Performance, both hands (final hands), first try of the day.
// Returns { passed (two passes in a row reached), days: [day] first tries that passed after it, learned, due, nextDay }.
export function pieceCheck(song, prog, now, tzMin = 0) {
  const F = frame(song);
  const runs = pieceRuns(prog, song.id, F.bs.length, F.fin);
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

// Performance runs of the whole piece, oldest first: the range counter keeps them all (p.h, songprogress); runs that
// are only in the log (stored by a version that did not keep the history) are added.
function pieceRuns(prog, songId, n, hands) {
  const rg = (((prog && prog.songs && prog.songs[songId]) || {}).ranges || {})['0-' + n];
  const m = rg && rg.modes && rg.modes[hands];
  const h = (m && m.p && m.p.h) || [];
  const out = h.map(([t, ok]) => ({ t, ok: !!ok }));
  const seen = new Set(h.map((x) => x[0]));
  for (const r of rangeRuns(prog, songId, 0, n, 'p', hands)) if (!seen.has(r.t)) out.push({ t: r.t, ok: r.ok });
  return out.sort((a, b) => a.t - b.t);
}

// ---------- next step ----------
const P1 = (b) => b + 1; // bar numbers in texts are 1-based
const barsText = (from, to) => (to - from === 1 ? 'bar ' + P1(from) : 'bars ' + P1(from) + '-' + to);
const HAND_TXT = { R: 'right hand', L: 'left hand', B: 'hands together' };

// Hands for a drill [from, to) on bar b in `mode` (rule 4): together, unless both hands are busy (Learn only: from
// memory both hands were learned already, so they come apart only after a failure) or this drill together failed
// twice in a row (runs of exactly this range); then the busier hand alone until it has two clean runs in a row on
// bar b, then the other, then together again, slower. A bar where one hand plays is drilled with that hand when the
// whole drill is that hand's, else with the piece's hands (the bar before has both).
function drillHands(prog, song, F, b, mode, from, to) {
  const both = F.has(b, 'R') && F.has(b, 'L');
  if (!both) {
    const hs = new Set();
    for (let x = from; x < to; x++) if (F.played(x)) hs.add(handsOf(F, x));
    return { hands: hs.size === 1 ? [...hs][0] : F.fin };
  }
  const bothBusy = mode === 'n' && F.busy(b, 'R') && F.busy(b, 'L');
  const failed = rangeFails(prog, song.id, from, to, mode, 'B', true) >= 2;
  if (!bothBusy && !failed) return { hands: 'B' };
  // a hand that only holds one note in the bar is not drilled alone
  const n = (h) => onsetsIn(song, F.bs[b], h);
  let order = ['R', 'L'].filter((h) => F.busy(b, h)).sort((x, y) => n(y) - n(x));
  if (!order.length) order = [n('L') > n('R') ? 'L' : 'R'];
  for (const h of order) if (!heldStreak(barStat(prog, song.id, b, h, mode), 2)) return { hands: h, apart: bothBusy ? 'busy' : 'failed' };
  return { hands: 'B', slow: failed };
}

// Runs from memory (Recall) that reached bar b after time `since`, from the log (a recent fact). `hand` = only the
// runs of that hand alone; without it the runs the path reads (the piece's hands, or the one hand that plays the bar).
function memRunsSince(prog, song, F, b, since, hand = null) {
  let n = 0;
  for (const e of (prog && prog.log) || []) {
    if (e.song !== song.id || LOG_MODE[e.mode] !== 'c' || e.hint || e.win || (e.t || 0) <= since) continue;
    if (hand ? e.hands !== hand : e.hands !== F.fin && e.hands !== handsOf(F, b)) continue;
    const r = parseRange(e.range);
    if (!r || r[0] > b || r[1] <= b) continue;
    if (e.ab && (!e.errs || (e.bar ?? r[0]) < b)) continue;
    n++;
  }
  return n;
}

function loopStep(prog, song, F, p, mode, from, to) {
  // the bar's record in a mode; in Learn only the runs made in the Learn mode start a loop
  const rec = (b, m) => pathStat(prog, song, F, b, m, m === 'n');
  // the first bar in [from, to) that struggles in this mode with the hands that play it
  for (let b = from; b < to; b++) {
    if (!F.played(b)) continue;
    const s = rec(b, mode);
    if (!struggling(s)) continue;
    const two = b + 1 < to && F.played(b + 1) && struggling(rec(b + 1, mode));
    const end = b + (two ? 2 : 1);
    const start = Math.max(0, b - 1);
    let m = mode;
    let back = false, again = false, alone = null, needLearn = PIECE_RULES.learnStreak;
    let d = drillHands(prog, song, F, b, mode, start, end);
    if (mode === 'c') {
      // Three misses in a row from memory since the bar was last played in Learn: back to Learn for it. Once it is
      // clean there (two in a row held, the last run clean), the loop from memory again, with three new tries.
      // A hand that is drilled alone goes by its own record: three misses alone, back to Learn with that hand.
      const h = d.apart ? d.hands : null;
      const sc = h ? barStat(prog, song.id, b, h, 'c') : s;
      if (failedInRow(sc, PIECE_RULES.failChange)) {
        const n = h ? freshLearn(barStat(prog, song.id, b, h, 'n')) : rec(b, 'n');
        const z = /0*$/.exec(recOf(sc) || '0'.repeat(PIECE_RULES.failChange))[0].length;
        const missed = Math.min(z, memRunsSince(prog, song, F, b, n ? n.last || 0 : 0, h));
        const held = heldStreak(n, PIECE_RULES.learnStreak);
        if (missed >= PIECE_RULES.failChange || !held || streakOf(n) < 1) {
          m = 'n'; back = true; alone = h;
          needLearn = held ? 1 : Math.max(1, PIECE_RULES.learnStreak - streakOf(n));
          if (!h) d = drillHands(prog, song, F, b, 'n', start, end);
        } else again = true;
      }
    }
    const what = barsText(b, end);
    const enter = start < b ? ', entering from bar ' + P1(start) : '';
    let why = what[0].toUpperCase() + what.slice(1) + ' had mistakes in 2 of the last 3 tries: loop it' + enter + '. Two clean in a row and back to the phrase.';
    if (back) why = 'Bar ' + P1(b) + ' failed 3 times in a row from memory' + (alone ? ', ' + HAND_TXT[alone] + ' alone' : '') + ': back to Learn for it' + enter + '. ' + (needLearn <= 1 ? 'One clean try' : 'Two clean tries') + ' there, then from memory again.';
    if (again) why = 'Bar ' + P1(b) + ' is clean in Learn again: now from memory' + enter + '. Two clean in a row and back to the phrase.';
    if (d.apart && !alone) why += ' ' + HAND_TXT[d.hands][0].toUpperCase() + HAND_TXT[d.hands].slice(1) + ' alone first: ' + (d.apart === 'busy' ? 'both hands are busy here.' : 'together failed twice.');
    if (d.slow && m !== 'c') why += ' Slower.'; // from memory there is no tempo to lower
    return { mode: m, from: start, to: end, hands: d.hands, kind: 'loop', phrase: p.i, bar: b, ...(d.slow ? { slow: true } : {}), why };
  }
  return null;
}

// Recall starts small (rule 3): the next two bars of the phrase that hold a bar never played clean from memory,
// counted in pairs from the phrase start (the last pair of an odd phrase moves one bar back). A bar identical in both
// hands to a bar that was clean from memory, anywhere in the piece, does not ask for its pair again.
// Returns { from, to, next: { from, to } | null } or null when the whole phrase is due.
function recallChunk(prog, song, F, p) {
  const n = PIECE_RULES.recallChunk;
  if (p.to - p.from <= n) return null;
  const sig = (b) => F.pat.R.bar[b] + '/' + F.pat.L.bar[b];
  const mem = (b) => ['c', 'p'].some((m) => ((pathStat(prog, song, F, b, m) || {}).clean || 0) > 0);
  const clean = [];
  for (let b = 0; b < F.bs.length; b++) if (F.played(b) && mem(b)) clean.push(b);
  const later = new Set(); // bars of the pairs still to come count as clean for the pairs after them
  const out = [];
  for (let a = p.from; a < p.to; a += n) {
    const from = Math.max(p.from, Math.min(a, p.to - n)), to = Math.min(p.to, from + n);
    // a bar of the pair needs it when it was never clean from memory and no identical bar outside the pair was
    const elsewhere = (b) => later.has(sig(b)) || clean.some((x) => (x < from || x >= to) && sig(x) === sig(b));
    let need = false;
    for (let b = from; b < to; b++) if (F.played(b) && !mem(b) && !elsewhere(b)) need = true;
    if (!need) continue;
    out.push({ from, to });
    for (let b = from; b < to; b++) if (F.played(b)) later.add(sig(b));
  }
  return out.length ? { ...out[0], next: out[1] || null } : null;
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
  // Learn is done when every bar is clean twice in a row in the Learn mode and the phrase was played there in one
  // piece (bar drills alone do not join the bars); bars that are clean twice in a row from memory need neither
  const open = playedBars.every((b) => learnOpen(prog, song, F, b));
  const joined = learntWhole(prog, song.id, p.from, p.to, F.fin) || playedBars.every((b) => recallDone(prog, song, F, b));
  const learnt = open && joined;
  const mode = learnt ? 'c' : 'n';
  const loop = loopStep(prog, song, F, p, mode, p.from, p.to);
  if (loop) return loop;
  if (!learnt) {
    // old Notes runs on these bars and none in Learn yet: say why Learn comes first
    const old = !open && playedBars.some((b) => { const s = pathStat(prog, song, F, b, 'n'); return !!(s && s.lg) && !pathStat(prog, song, F, b, 'n', true); });
    // clean runs still needed: every bar twice in a row, the phrase once in one piece
    let need = joined ? 0 : 1;
    for (const b of playedBars) if (!learnOpen(prog, song, F, b)) need = Math.max(need, PIECE_RULES.learnStreak - Math.min(PIECE_RULES.learnStreak, streakOf(pathStat(prog, song, F, b, 'n', true))));
    return { mode: 'n', from: p.from, to: p.to, hands: F.fin, kind: 'learn', phrase: p.i,
      why: p.name + ': ' + HAND_TXT[F.fin] + ' in Learn, ' + barsText(p.from, p.to) + '. ' + (need <= 1 ? 'One clean try' : 'Two clean tries') + ' and it goes to memory.' + (old ? ' Tries from before the Learn mode do not count for this.' : '') };
  }
  const ch = recallChunk(prog, song, F, p);
  if (ch) {
    return { mode: 'c', from: ch.from, to: ch.to, hands: F.fin, kind: 'recall', phrase: p.i, chunk: true,
      why: p.name + ' from memory, two bars at a time: ' + barsText(ch.from, ch.to) + '. One clean try, then ' + (ch.next ? barsText(ch.next.from, ch.next.to) : 'the whole phrase') + '.' };
  }
  // clean runs still needed: every bar twice in a row, and the phrase once in one piece
  let need = playedWhole(prog, song.id, p.from, p.to, F.fin) ? 0 : 1;
  for (const b of playedBars) { const c = pathStat(prog, song, F, b, 'c'); if (!heldStreak(c, PIECE_RULES.recallStreak)) need = Math.max(need, PIECE_RULES.recallStreak - Math.min(PIECE_RULES.recallStreak, streakOf(c))); }
  const lastPhrase = p.i === F.phrases.length - 1;
  const then = lastPhrase ? (need <= 1 ? ' finishes the last phrase.' : ' finish the last phrase.') : need <= 1 ? ' opens the next phrase.' : ' open the next phrase.';
  return { mode: 'c', from: p.from, to: p.to, hands: F.fin, kind: 'recall', phrase: p.i,
    why: p.name + ' from memory' + (p.to - p.from > PIECE_RULES.recallChunk ? ', ' + barsText(p.from, p.to) + ' in one go' : '') + '. ' + (need <= 1 ? 'One clean try' : 'Two clean tries in a row') + then };
}

// Ready (rule 5): every bar clean twice in a row from memory, and the phrase once in one run (two-bar runs alone
// do not make a phrase).
const phraseReady = (prog, song, F, p) => {
  let any = false;
  for (let b = p.from; b < p.to; b++) if (F.played(b)) { any = true; if (!recallDone(prog, song, F, b)) return false; }
  return !any || playedWhole(prog, song.id, p.from, p.to, F.fin);
};

// Every step in order of priority, without the session rules. nextStep picks from this list.
export function candidates(song, prog, now = 0, opts = {}) {
  const F = frame(song);
  const R = PIECE_RULES;
  const out = [];
  const done = (from, to, mode) => passedTwice(prog, song.id, from, to, mode, F.fin);
  const ps = F.phrases;
  const sections = [];
  for (let k = 0; k < ps.length; k += R.sectionPhrases) sections.push(ps.slice(k, k + R.sectionPhrases));
  let ready = 0; // phrases ready from the start
  let held = false; // a phrase, a joint or a pair is due
  for (const p of ps) {
    if (!phraseReady(prog, song, F, p)) { out.push(phraseStep(prog, song, F, p)); held = true; break; }
    ready++;
    if (p.i > 0) {
      const a = ps[p.i - 1];
      const j0 = Math.max(a.from, a.to - 1), j1 = Math.min(p.to, p.from + 1);
      if (!done(j0, j1, 'c')) { out.push({ mode: 'c', from: j0, to: j1, hands: F.fin, kind: 'joint', phrase: p.i, why: 'Join ' + a.name + ' and ' + p.name + ': the last bar and the first bar, from memory.' }); held = true; break; }
      if (!done(a.from, p.to, 'c')) { out.push({ mode: 'c', from: a.from, to: p.to, hands: F.fin, kind: 'pair', phrase: p.i, why: a.name + ' and ' + p.name + ' in one try, from memory.' }); held = true; break; }
    }
  }
  // Performance (rule 9): the first section whose phrases are all ready and that has not passed twice. It stands
  // after the phrase step: it is the main step only when no phrase, joint or pair is due.
  let secDue = false;
  if (sections.length > 1) {
    for (const sec of sections) {
      const last = sec[sec.length - 1];
      if (last.i >= ready) break;
      if (sec.length < 2) continue;
      const from = sec[0].from, to = last.to;
      if (!done(from, to, 'p')) { out.push({ mode: 'p', from, to, hands: F.fin, kind: 'section', phrase: last.i, why: 'Play ' + barsText(from, to) + ' without stopping: notes, rhythm and tempo count.' }); secDue = true; break; }
    }
  }
  if (ready === ps.length && !held && !secDue) {
    const ck = pieceCheck(song, prog, now, opts.tzMin);
    if (!ck.passed) out.push({ mode: 'p', from: 0, to: F.bs.length, hands: F.fin, kind: 'piece', why: 'The whole piece without stopping. Two passes in a row, then a check on other days.' });
    else if (ck.due) out.push({ mode: 'p', from: 0, to: F.bs.length, hands: F.fin, kind: 'check', why: 'First try of the day, after a break: the whole piece in Performance.' });
  }
  // Rhythm (rule 8): the first ready phrase whose ladder is not done, at its tempo
  for (const p of ps.slice(0, ready)) {
    const LR = ladderRules(song), L = rhythmLadder(prog, song.id, p.from, p.to, F.fin, LR);
    if (L.done) continue;
    out.push({ mode: 'r', from: p.from, to: p.to, hands: F.fin, kind: 'rhythm', phrase: p.i, tempo: L.tempo,
      why: p.name + ' in Rhythm at ' + L.tempo + ' %. ' + (L.passes ? 'One more pass' : 'Two passes') + (L.tempo >= LR.rhythmMax ? ' and its ladder is done.' : ' and the tempo goes up 10 %.') });
    break;
  }
  return out;
}

// The same step again: mode, bars and hands; a Rhythm step also by its tempo (the ladder going up is not a repeat).
const same = (a, b) => !!a && !!b && a.mode === b.mode && a.from === b.from && a.to === b.to && a.hands === b.hands &&
  (a.mode !== 'r' || a.tempo == null || b.tempo == null || Math.abs(a.tempo - b.tempo) < 0.5);

// The next step. opts:
//   recent  steps run in this session, oldest first: [{ mode, from, to, hands, ok, tempo? }] (applies the repeat rules)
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
  const main = list.find((s) => s.mode !== 'r' && !(s.kind === 'section' && list[0] !== s)) || list.find((s) => s.mode !== 'r') || null;
  const alt = list.find((s) => s.mode === 'r') || null;
  let step = main || alt;
  if (!step) return null;
  const recent = opts.recent || [];
  // Back to Learn after three misses from memory holds until one Learn run of those bars is clean (0.23.0: one Learn
  // run with mistakes sent him straight back to memory)
  if (step.mode === 'c') {
    let k = recent.length - 1;
    const learnOf = (r) => r.mode === 'n' && r.from === step.from && r.to === step.to && r.hands === step.hands;
    while (k >= 0 && learnOf(recent[k]) && !recent[k].ok) k--;
    const lf = recent.length - 1 - k; // Learn runs with mistakes since the step went back to Learn
    if (lf > 0 && !(k >= 0 && learnOf(recent[k]))) {
      let f = 0;
      for (; k >= 0 && same(recent[k], step) && !recent[k].ok; k--) f++;
      if (f >= PIECE_RULES.failChange) {
        const ch = changeStep(song, prog, step);
        // three misses in Learn as well: the Learn step gets easier in turn (a hand alone, the worst bars)
        if (ch.mode === 'n' && lf >= PIECE_RULES.failChange) return changeStep(song, prog, ch);
        if (ch.mode === 'n') return { ...ch, why: 'Not clean in Learn yet: once more with the notes shown, then from memory again.' };
      }
    }
  }
  let run = 0, fails = 0;
  for (let k = recent.length - 1; k >= 0 && same(recent[k], step); k--) { run++; if (!recent[k].ok && fails === run - 1) fails++; }
  if (run >= PIECE_RULES.maxRepeats) {
    const other = list.find((s) => !same(s, step));
    if (other) step = { ...other, changed: 'repeats', why: other.why + ' (' + PIECE_RULES.maxRepeats + ' tries of the same thing in a row: something else now.)' };
    else step = { ...step, slow: true, changed: 'repeats', why: step.why + ' ' + PIECE_RULES.maxRepeats + ' tries of the same thing in a row: play it slower, or take a break.' };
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
    const enter = from < worst ? ', entering from bar ' + P1(from) : '';
    // Performance does not loop a bar or two: the loop is played from memory, then the Performance again
    if (s.mode === 'p') return { ...s, ...tag, mode: 'c', kind: 'loop', from, to: worst + 1, bar: worst, why: 'Three misses in a row: loop ' + barsText(worst, worst + 1) + ' from memory' + enter + ', then the Performance again.' };
    return { ...s, ...tag, kind: 'loop', from, to: worst + 1, bar: worst, why: 'Three misses in a row: loop ' + barsText(worst, worst + 1) + enter + '.' };
  }
  return { ...s, ...tag, slow: true, why: 'Three misses in a row: the same, slower.' };
}

// The bar facts this file judges by, read-only, for the lesson ladder (ladder.js, 0.26.0): the ladder decides the
// ORDER of a lesson, piece.js stays the judge of WHAT is learned (Learn open, clean from memory, phrase ready).
export function pieceFacts(song, prog) {
  const F = frame(song);
  const sig = (b) => F.pat.R.bar[b] + '/' + F.pat.L.bar[b];
  const memSelf = (b) => ['c', 'p'].some((m) => ((pathStat(prog, song, F, b, m) || {}).clean || 0) > 0);
  return {
    F, sig, memSelf,
    learnOpen: (b) => learnOpen(prog, song, F, b),
    recallDone: (b) => recallDone(prog, song, F, b),
    phraseReady: (p) => phraseReady(prog, song, F, p),
    drillHands: (b, mode, from, to) => drillHands(prog, song, F, b, mode, from, to),
    onsets: (b, h) => onsetsIn(song, F.bs[b], h),
    changeStep: (s) => changeStep(song, prog, s),
    // 0.30.0 (piece lesson from the unlearned part):
    // hand h alone clean twice in a row in Learn on bar b (or the bar is open for memory: its hands were learned)
    handLearnt: (b, h) => heldStreak(freshLearn(barStat(prog, song.id, b, h, 'n')), PIECE_RULES.learnStreak) || learnOpen(prog, song, F, b),
    // bars b-1 and b were played clean in one run (Learn, Recall, Performance; not the old Notes screen) with the
    // piece's hands: the boundary is joined
    joined: (b) => ['n', 'c', 'p'].some((m) => rangeRuns(prog, song.id, b - 1, b + 1, m, F.fin).some((r) => r.ok && !r.lg)) ||
      covering(prog, song.id, b - 1, b + 1, F.fin).some((m) => ((m.n && m.n.cl) || 0) > 0 || ((m.c && m.c.clean) || 0) > 0 || ((m.p && m.p.clean) || 0) > 0),
    // a Rhythm pass of bars [from, to) with `hands` at any tempo (log or the range counters)
    rhythmPassed: (from, to, hands) => { const L = rhythmLadder(prog, song.id, from, to, hands, ladderRules(song)); return L.done || L.passes > 0 || L.tempo > ladderRules(song).rhythmStart; },
  };
}
