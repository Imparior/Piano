// Rhythm course from zero (0.32.0, Viktor 2026-12-12: "Это отдельная обязательная ветка обучения"): seven stages from
// "press any key with the click" to the real rhythm of Shchedryk, each exercise on a ladder of help and precision.
// Pure: no DOM, no clock. Times are ms from beat 1 of bar 1 (callers convert from the audio clock and take off the
// calibrated delay before they get here).
//
// Ladder of one exercise (RC_STEPS): repeat after the app, play with the lane, play to the click only, then tighter
// windows (±150, ±100, ±75, ±50 ms) and a click that drops out for two bars. A pass moves one step up, two failed runs
// in a row one step down (the help comes back), so nothing is a wall. Step 3 (click only at ±150) = learned: the next
// exercise opens. After the last step the tempo goes up 10 bpm (up to the exercise's max) and the ladder resumes at ±100.
//
//   data.rc = { seeded, ex: { [id]: { step, bpm, n, pass, fail (fails in a row), best (top step passed), learned (t),
//               t (last run), last: { pass, hit, total, mad, bias }, seen (t of the first pass with the picture, 0.40.1),
//               seed (Basics pattern it was moved up from) } }, intro: { [stage]: t seen } }
//   log entry per judged run: { t, kind: 'drill', key: 'pat:rc.<id>', mode: 'rcourse', bpm, n, ok, tags, pass, miss,
//               extra, short, step, md (e echo | v lane | s sound | d drop), tol, mad, bias, sd, dev [ms|null per note],
//               xt [ms of extra keys], lat, dep (echo: teach, lane: hint) }
//   The key starts with "pat:" so the skill map reads it as a rhythm run of these tags (skills.js type 'pattern').

import { bars as songBars } from './song.js';

export const RC = { TOL: [150, 100, 75, 50], PASS: 0.85, MAX_MISS: 1, MAX_EXTRA: 1, MAX_SHORT: 1, START: 60, UP: 10, BARS: 4, DROP_BARS: 6, QUIET: [2, 3], HOLD: 0.75, HOLD_MIN: 2, BACK_AFTER: 2 };
// mode: echo = the app plays a bar, you play it back; lane = the moving lane shows every press ahead; sound = the click
// only (nothing timed on screen); drop = sound, and bars 3-4 have no click. tol = index into RC.TOL.
export const RC_STEPS = [
  { mode: 'echo', tol: 0, title: 'Repeat after the app' },
  { mode: 'lane', tol: 0, title: 'With the lane' },
  { mode: 'sound', tol: 0, title: 'Click only' },
  { mode: 'sound', tol: 1, title: 'Click only, tighter' },
  { mode: 'drop', tol: 1, title: 'Click drops out' },
  { mode: 'sound', tol: 2, title: 'Click only, ±75 ms' },
  { mode: 'sound', tol: 3, title: 'Click only, ±50 ms' },
];
export const RC_LEARNED = 3; // passed step 2 (click only, ±150 ms): the next exercise opens
export const RC_MODE_LETTER = { echo: 'e', lane: 'v', sound: 's', drop: 'd', listen: 'l' };

// Stage intro cards: a few words and a demo in the lane (app.js plays it).
export const RC_STAGES = [
  { id: 'pulse', n: 1, title: 'Feel the pulse', lines: ['BPM = clicks per minute. 60 bpm = one click every second.', 'Listen first. Then press any key together with each click.'], demo: 'pulse' },
  { id: 'quarters', n: 2, title: 'Quarter notes in 4/4', lines: ['4/4 = four beats in a bar: 1 2 3 4. Beat 1 is the loud click.', 'Do not wait for the click and answer it: feel it coming and land with it. The lane shows this bar and the next.'], demo: 'q44' },
  { id: 'long', n: 3, title: 'Half and whole notes', lines: ['A half note lasts 2 beats: press on 1, hold while you count 2, let go as 3 comes.', 'A whole note lasts 4 beats. On the lane a held note is a block with a long bar after it, "hold 2" or "hold 4". The bar fills green while you hold.'], demo: 'halves' },
  { id: 'eighths', n: 4, title: 'Eighth notes', lines: ['Two even presses per beat: 1 & 2 & 3 & 4 &.', 'The & is exactly halfway. Turn on the & click to hear it.'], demo: 'eighths' },
  { id: 'mixed', n: 5, title: 'Mixed values and rests', lines: ['Quarters, eighths, halves and rests in one bar.', 'A rest is counted, not played: keep the count going.'], demo: 'mix1' },
  { id: '34', n: 6, title: '3/4 time', lines: ['3/4 = three beats in a bar: 1 2 3, beat 1 strongest.', 'Shchedryk is in 3/4.'], demo: 'w34' },
  { id: 'shch', n: 7, title: 'The rhythm of Shchedryk', lines: ['Its motif: quarter, two eighths, quarter = 1 2 & 3.', 'First on one key, then the right hand notes, then the left hand, then both hands.'], demo: 'sh-motif' },
];

const Q = (b) => [b, 1], E8 = (b) => [[b, 0.5], [b + 0.5, 0.5]];
const quarters = (sig) => Array.from({ length: sig }, (_, i) => Q(i));
// Exercises in course order. bars = one or two pattern bars [start, length] in beats, cycled for the run.
// key: 'any' (any one key, only the timing counts) or { song, from, to, hands } (the real notes of the piece).
// hold: lengths of 2 beats or more (RC.HOLD_MIN, 0.35.2) are judged at release. sub: eighths in it (the & click is offered).
// tags = rhythm skills of skills.js the runs count for (see patterns.js TAG_SKILL).
export const RC_EX = [
  { id: 'pulse', stage: 'pulse', title: 'Any key with every click', sig: 4, bars: [quarters(4)], tags: ['pulse'], plain: true },
  { id: 'q44', stage: 'quarters', title: 'Quarters, count 1 2 3 4', sig: 4, bars: [quarters(4)], tags: ['pulse', 'quarters', '4/4'] },
  { id: 'halves', stage: 'long', title: 'Half notes: press 1, hold 2', sig: 4, bars: [[[0, 2], [2, 2]]], tags: ['quarters', '4/4'], hold: true },
  { id: 'wholes', stage: 'long', title: 'Whole notes: hold 4 beats', sig: 4, bars: [[[0, 4]]], tags: ['long', '4/4'], hold: true },
  { id: 'halfq', stage: 'long', title: 'Half, quarter, quarter', sig: 4, bars: [[[0, 2], Q(2), Q(3)]], tags: ['quarters', '4/4'], hold: true },
  { id: 'eighths', stage: 'eighths', title: 'Eighths: 1 & 2 & 3 & 4 &', sig: 4, bars: [[...E8(0), ...E8(1), ...E8(2), ...E8(3)]], tags: ['eighths'], sub: true },
  { id: 'qe', stage: 'eighths', title: 'Quarter, two eighths', sig: 4, bars: [[Q(0), ...E8(1), Q(2), ...E8(3)]], tags: ['eighths', 'quarters'], sub: true },
  { id: 'rests', stage: 'mixed', title: 'Rests on 2 and 4', sig: 4, bars: [[Q(0), Q(2)]], tags: ['rests', '4/4'] },
  { id: 'mix1', stage: 'mixed', title: 'Quarters, eighths and a half', sig: 4, bars: [[Q(0), Q(1), ...E8(2), Q(3)], [[0, 2], Q(2), Q(3)]], tags: ['eighths', 'quarters', '4/4'], sub: true, hold: true },
  { id: 'rests2', stage: 'mixed', title: 'Eighths and a rest on 3', sig: 4, bars: [[Q(0), ...E8(1), Q(3)]], tags: ['rests', 'eighths'], sub: true },
  { id: 'w34', stage: '34', title: '3/4: count 1 2 3', sig: 3, bars: [quarters(3)], tags: ['3/4'] },
  { id: 'w34h', stage: '34', title: '3/4: dotted half, then quarters', sig: 3, bars: [[[0, 3]], quarters(3)], tags: ['3/4', 'long'], hold: true },
  { id: 'w34e', stage: '34', title: '3/4: 1 & 2 & 3 &', sig: 3, bars: [[...E8(0), ...E8(1), ...E8(2)]], tags: ['3/4', 'eighths'], sub: true },
  // Shchedryk, from the arrangement in js/songs/shchedryk.js (3/4, quarter 84): bars 1-20 right hand are quarter, two
  // eighths, quarter; bars 21-23 quarter and four eighths, bar 24 the motif again; left hand bars 5-8 dotted halves.
  { id: 'sh-motif', stage: 'shch', title: 'Shchedryk motif on one key', sig: 3, bars: [[Q(0), ...E8(1), Q(2)]], tags: ['shch', '3/4', 'eighths'], sub: true, max: 84 },
  { id: 'sh-bells', stage: 'shch', title: 'Shchedryk bars 21–24 on one key', sig: 3, bars: [[Q(0), ...E8(1), ...E8(2)], [Q(0), ...E8(1), ...E8(2)], [Q(0), ...E8(1), ...E8(2)], [Q(0), ...E8(1), Q(2)]], tags: ['shch', '3/4', 'eighths'], sub: true, max: 84 },
  { id: 'sh-rh', stage: 'shch', title: 'Shchedryk bars 1–4, right hand', sig: 3, key: { song: 'shchedryk', from: 0, to: 4, hands: 'R' }, tags: ['shch', '3/4'], sub: true, max: 84 },
  { id: 'sh-lh', stage: 'shch', title: 'Shchedryk bars 5–8, left hand', sig: 3, key: { song: 'shchedryk', from: 4, to: 8, hands: 'L' }, tags: ['shch', '3/4', 'long'], hold: true, max: 84 },
  { id: 'sh-both', stage: 'shch', title: 'Shchedryk bars 5–8, both hands', sig: 3, key: { song: 'shchedryk', from: 4, to: 8, hands: 'B' }, tags: ['shch', '3/4'], hold: true, max: 84 },
];
export const rcEx = (id) => RC_EX.find((x) => x.id === id) || null;
export const rcStage = (id) => RC_STAGES.find((s) => s.id === id) || null;
// What to play, in words (0.40.1): "press on 1 and hold 2 beats, press on 3 and hold 2 beats"; two pattern bars are
// named apart. Real-notes exercises: '' (their notes are named on screen).
export function rcSay(ex) {
  if (!ex || ex.key) return '';
  const lab = (t) => (Number.isInteger(t) ? String(t + 1) : '&');
  const one = (bar) => {
    const parts = [];
    let run = [];
    const flush = () => { if (run.length) parts.push('press on ' + run.join(' ')); run = []; };
    for (const [t, d] of bar) {
      if (ex.hold && d >= RC.HOLD_MIN) { flush(); parts.push(`press on ${lab(t)} and hold ${d} beats`); }
      else run.push(lab(t));
    }
    flush();
    return parts.join(', ');
  };
  if (ex.bars.length === 1) return 'Every bar: ' + one(ex.bars[0]) + '.';
  return ex.bars.map((b, i) => 'Bar ' + (i + 1) + ': ' + one(b)).join('. ') + '. Then again.';
}
// The one-key Shchedryk drill other screens may start (piece lessons): its id.
export const RC_SHCH_ONE_KEY = 'sh-motif';
// Map rows (skills.js) the course trains, in course order; tags of each row.
export const RC_SKILL_TAGS = { 'rh.pulse': ['pulse'], 'rh.quarters': ['quarters'], 'rh.44': ['4/4'], 'rh.whole': ['long'], 'rh.eighths': ['eighths'], 'rh.rests': ['rests'], 'rh.34': ['3/4'], 'rh.fade': ['fade'], 'rh.shch': ['shch'] };

// ---------- state ----------
const blank = (ex) => ({ step: 0, bpm: RC.START, n: 0, pass: 0, fail: 0, best: -1, learned: 0, t: 0 });
export function rcState(data, id) {
  const rc = (data && data.rc) || {}, s = rc.ex && rc.ex[id];
  return { ...blank(rcEx(id)), ...(s || {}) };
}
const stepsOf = (ex) => (ex.key ? RC_STEPS.map((s, i) => (s.mode === 'drop' ? null : i)).filter((i) => i !== null) : RC_STEPS.map((_, i) => i));
// The step a run of this exercise plays now (a real-notes exercise has no drop-out step).
export function rcStepNow(data, id) {
  const ex = rcEx(id), st = rcState(data, id), ok = stepsOf(ex);
  const step = ok.includes(st.step) ? st.step : ok.find((i) => i > st.step) ?? ok[ok.length - 1];
  return !rcShown(data, id) && step > RC_SHOW_STEP ? RC_SHOW_STEP : step;
}
// 0.40.1 (Viktor 2026-12-13, "сначала тупо черное показало а потом типа сыграй, хуль играть"): an exercise is never
// played by ear (click only) before he passed it once with the picture (repeat after the app or the lane). Exercises
// moved up by rcSeed from Basics never had that in the course: their first run is the lane step, then the ladder goes on
// where it was. seen = time of the first pass with the picture.
export const RC_SHOW_STEP = 1;
export function rcShown(data, id) {
  const s = rcState(data, id);
  return !!s.seen || (!s.seed && (s.best >= 0 || s.step > 0));
}
export const rcLearned = (data, id) => rcState(data, id).step >= RC_LEARNED || !!rcState(data, id).learned;
// The exercise the course teaches next: the first one not learned (all learned = null).
export function rcCurrent(data) {
  const ex = RC_EX.find((x) => !rcLearned(data, x.id));
  return ex ? ex.id : null;
}
// Exercises that are open: learned ones and the current one.
export function rcOpen(data) {
  const cur = rcCurrent(data), out = [];
  for (const x of RC_EX) { out.push(x.id); if (x.id === cur) break; }
  return out;
}
// A learned exercise to repeat: the one furthest from the end of its ladder, then the one played longest ago; never
// `avoid`. null when nothing is learned yet.
export function rcReview(data, { avoid = null, tags = null } = {}) {
  const list = RC_EX.filter((x) => rcLearned(data, x.id) && x.id !== avoid && (!tags || x.tags.some((t) => tags.includes(t))));
  if (!list.length) return null;
  const top = RC_STEPS.length;
  list.sort((a, b) => { const A = rcState(data, a.id), B = rcState(data, b.id); return (A.step >= top) - (B.step >= top) || A.t - B.t || A.step - B.step; });
  return list[0].id;
}
// The exercise a Today block for a rhythm skill plays: the course's next exercise while the course has not reached this
// skill yet (the way to it), else an exercise of this skill (the least far one), else the review.
export function rcForSkill(data, tags = [], { avoid = null } = {}) {
  const cur = rcCurrent(data), idx = (id) => RC_EX.findIndex((x) => x.id === id);
  const mine = RC_EX.filter((x) => x.tags.some((t) => tags.includes(t)));
  const fade = tags.includes('fade');
  if (cur && (!mine.length || idx(cur) <= idx(mine[0].id)) && !fade) return cur;
  const own = (fade ? RC_EX.filter((x) => !x.key && rcLearned(data, x.id)) : mine.filter((x) => rcLearned(data, x.id) || x.id === cur)).filter((x) => x.id !== avoid);
  if (own.length) {
    own.sort((a, b) => rcState(data, a.id).step - rcState(data, b.id).step || rcState(data, a.id).t - rcState(data, b.id).t);
    return own[0].id;
  }
  return cur || rcReview(data, { avoid }) || RC_EX[0].id;
}
// The exercise of a map skill for the stage label: the first exercise with one of its tags.
export const rcSkillEx = (tags) => (RC_EX.find((x) => x.tags.some((t) => tags.includes(t))) || {}).id || null;
// The map skill a course exercise belongs to (first tag that has a row).
export function rcSkillOf(id) {
  const ex = rcEx(id);
  if (!ex) return null;
  const order = ['rh.shch', 'rh.34', 'rh.rests', 'rh.eighths', 'rh.whole', 'rh.quarters', 'rh.44', 'rh.pulse'];
  return order.find((k) => RC_SKILL_TAGS[k].some((t) => ex.tags.includes(t))) || 'rh.pulse';
}
// Today: the skill whose course exercise comes next (the current one), else the one of the review.
export function rcSkillToday(data) {
  const id = rcCurrent(data) || rcReview(data);
  return id ? rcSkillOf(id) : null;
}

// The exercise, step and mode of a Today run (today.js type 'rc'), decided when it starts. last = the exercise of the
// run before in this block (a review is never that one). check = a cold check: click only, whatever the ladder says.
export function rcResolve(data, r = {}, { last = null } = {}) {
  const tags = r.tags || [];
  let id = r.ex && rcEx(r.ex) ? r.ex : null;
  if (!id && r.pick === 'review') id = rcReview(data, { avoid: last });
  if (!id) id = rcForSkill(data, tags, { avoid: r.pick === 'review' ? last : null });
  let step = rcStepNow(data, id), mode = null;
  if (r.mode === 'drop' && rcLearned(data, id) && !rcEx(id).key) { step = RC_STEPS.findIndex((x) => x.mode === 'drop'); mode = 'drop'; }
  else if (r.check && step < 2 && rcShown(data, id)) step = 2; // a check never asks for a pattern he has not been shown
  return { id, step, mode };
}

// What he already passed in the Rhythm patterns (Basics) counts: he is not taught that again from step 0. Once.
const SEED = { pulse: 'quarters', q44: 'quarters', halves: 'halves', halfq: 'halves', rests: 'rests', eighths: 'eighths', w34: 'three', w34h: 'three' };
export function rcSeed(data, now = 0) {
  const rc = data.rc || (data.rc = {});
  if (rc.seeded) return [];
  rc.seeded = now || 1;
  rc.ex = rc.ex || {};
  const out = [];
  for (const [id, pat] of Object.entries(SEED)) {
    const p = data.pat && data.pat[pat];
    if (!p || !p.best) continue;
    const s = rcState(data, id);
    if (s.step >= RC_LEARNED) continue;
    rc.ex[id] = { ...s, step: RC_LEARNED, best: Math.max(s.best, RC_LEARNED - 1), learned: now || 1, seed: pat };
    out.push(id);
  }
  return out;
}

// ---------- a run ----------
// Window for "on time" at this step, scaled down where notes are close: never more than 30 % of the shortest gap
// between two onsets (eighths at 84 bpm: 107 ms instead of 150).
export function rcTolMs(level, beatMs, minGapBeats = 1) {
  return Math.round(Math.min(RC.TOL[Math.max(0, Math.min(RC.TOL.length - 1, level))], 0.3 * minGapBeats * beatMs));
}
const cycle = (ex, n) => Array.from({ length: n }, (_, i) => ex.bars[i % ex.bars.length]);
// Notes of the real piece for a key exercise: [{ t (beats from the range start), d, m, h, bar }].
export function rcSongNotes(ex, song) {
  const bs = songBars(song), a = bs[ex.key.from], z = bs[ex.key.to] || { t: bs[bs.length - 1].t + bs[bs.length - 1].len };
  return song.notes.filter((n) => n.t >= a.t - 1e-6 && n.t < z.t - 1e-6 && (ex.key.hands === 'B' || n.h === ex.key.hands))
    .map((n) => ({ t: n.t - a.t, d: n.d, m: n.m, h: n.h, bar: Math.floor((n.t - a.t) / ex.sig + 1e-6) }));
}
// The plan of one run: { ex, step, mode, bpm, beatMs, sig, count (count-in bars), nBars, exp, app, quiet, tolMs, sub }.
//   exp  notes he plays: [{ t (beats from bar 1), d, m (0 = any key), h, bar, i }]
//   app  notes the app plays (echo bars, Listen): same shape
//   bars beats from bar 1 where each bar starts (all bars the same length here)
// mode 'listen' = the app plays everything, nothing is judged.
export function rcPlan(ex, { step = 0, bpm = RC.START, mode = null, song = null, count = null } = {}) {
  const s = RC_STEPS[Math.max(0, Math.min(RC_STEPS.length - 1, step))], md = mode || s.mode;
  const sig = ex.sig, beatMs = 60000 / bpm;
  let src;
  if (ex.key) { src = rcSongNotes(ex, song); }
  else {
    const n = md === 'drop' ? RC.DROP_BARS : RC.BARS;
    src = [];
    cycle(ex, n).forEach((bar, bi) => bar.forEach(([st, ln]) => src.push({ t: bi * sig + st, d: ln, m: 0, h: 'R', bar: bi })));
  }
  const srcBars = ex.key ? ex.key.to - ex.key.from : md === 'drop' ? RC.DROP_BARS : RC.BARS;
  let exp = [], app = [], nBars = srcBars;
  if (md === 'echo') {
    // the app plays bar k, then he plays it back in the next bar; two pattern bars (or the piece's first two)
    const take = Math.min(2, srcBars);
    nBars = take * 2;
    for (let k = 0; k < take; k++) for (const x of src.filter((y) => y.bar === k)) {
      app.push({ ...x, t: x.t - k * sig + 2 * k * sig, bar: 2 * k });
      exp.push({ ...x, t: x.t - k * sig + (2 * k + 1) * sig, bar: 2 * k + 1 });
    }
  } else if (md === 'listen') app = src.map((x) => ({ ...x }));
  else exp = src.map((x) => ({ ...x }));
  exp = exp.sort((a, b) => a.t - b.t || a.m - b.m).map((x, i) => ({ ...x, i }));
  const on = [...new Set([...exp, ...app].map((x) => Math.round(x.t * 48) / 48))].sort((a, b) => a - b);
  let gap = sig;
  for (let i = 1; i < on.length; i++) gap = Math.min(gap, on[i] - on[i - 1]);
  const tolMs = rcTolMs(s.tol, beatMs, gap);
  // count-in: two bars while the window is wide (the first steps) and at 60 bpm or slower, else one
  const cnt = count != null ? count : s.tol === 0 ? 2 : 1;
  return { ex: ex.id, step, mode: md, bpm, beatMs, sig, count: cnt, nBars, exp, app, quiet: md === 'drop' ? RC.QUIET.slice() : [], tolMs, gap, sub: !!ex.sub, hold: !!ex.hold, anyKey: !ex.key };
}

// ---------- matching ----------
// Presses to expected notes, one to one and in order, so two neighbouring presses can never both claim one note or
// swap notes. Per pitch (any-key exercises: one group). Each note has a capture window = half the gap to its
// neighbours of the same group (at most half a beat): a press inside it is that note's press (on time when within tolMs,
// else early / late); outside every window it is an extra key. Among several ways the one with the smallest total cost
// wins (dynamic programming: a match costs |dev| / window < 1, a missed note 1, an extra key 1).
//   exp: [{ t (beats), m }], presses: [{ t (ms), m, up (ms or null) }]; any = every key counts as m 0.
// Returns { notes: [{ p (press index) | null, dev, kind: ok|early|late|miss, held, short }], extra: [press index], wrong: [press index] }
export function rcMatch(exp, presses, { beatMs, tolMs, any = true, hold = false, holdShare = RC.HOLD, upTo = Infinity } = {}) {
  const notes = exp.map(() => ({ p: null, dev: null, kind: 'miss', held: null, short: false }));
  const pm = (p) => (any ? 0 : p.m);
  const groups = new Map();
  exp.forEach((e, i) => { const k = any ? 0 : e.m; if (!groups.has(k)) groups.set(k, { e: [], p: [] }); groups.get(k).e.push(i); });
  const extra = [], wrong = [];
  presses.forEach((p, j) => { const g = groups.get(pm(p)); if (g) g.p.push(j); else wrong.push(j); });
  for (const g of groups.values()) {
    const E = g.e.map((i) => exp[i].t * beatMs), P = g.p.map((j) => presses[j].t), n = E.length, m = P.length;
    const cap = E.map((x, k) => Math.min(beatMs / 2, k > 0 ? (x - E[k - 1]) / 2 : Infinity, k < n - 1 ? (E[k + 1] - x) / 2 : Infinity));
    // D[i][j] = least cost for the first i notes and first j presses
    const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)), B = Array.from({ length: n + 1 }, () => new Int8Array(m + 1));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      if (!i && !j) continue;
      let best = Infinity, how = 0;
      if (i > 0 && D[i - 1][j] + 1 < best) { best = D[i - 1][j] + 1; how = 1; } // note i-1 missed
      if (j > 0 && D[i][j - 1] + 1 < best) { best = D[i][j - 1] + 1; how = 2; } // press j-1 extra
      if (i > 0 && j > 0) { const d = Math.abs(P[j - 1] - E[i - 1]); if (d <= cap[i - 1] && D[i - 1][j - 1] + d / cap[i - 1] < best) { best = D[i - 1][j - 1] + d / cap[i - 1]; how = 3; } }
      D[i][j] = best; B[i][j] = how;
    }
    for (let i = n, j = m; i > 0 || j > 0;) {
      const how = B[i][j];
      if (how === 3) { const ni = g.e[i - 1], pj = g.p[j - 1], dev = Math.round(P[j - 1] - E[i - 1]); notes[ni] = { p: pj, dev, kind: Math.abs(dev) <= tolMs ? 'ok' : dev < 0 ? 'early' : 'late', held: null, short: false }; i--; j--; }
      else if (how === 1) i--;
      else { extra.push(g.p[j - 1]); j--; }
    }
  }
  // a note not reached yet (live view) is not missed
  exp.forEach((e, i) => { if (notes[i].p === null && e.t * beatMs > upTo) notes[i].kind = 'wait'; });
  if (hold) exp.forEach((e, i) => {
    const x = notes[i];
    if (x.p === null || e.d < RC.HOLD_MIN - 1e-6) return; // 0.35.2: only long notes (2 beats+) are held; shorter ones are a press
    const p = presses[x.p];
    if (p.up == null) return;
    x.held = Math.round(p.up - p.t);
    x.short = x.held < holdShare * e.d * beatMs;
  });
  extra.sort((a, b) => a - b);
  return { notes, extra, wrong };
}

// ---------- the result ----------
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
// Stats of a judged run. M = rcMatch result, plan = rcPlan.
//   hit / total, rate; played (pressed at all); missed; extra (incl. wrong keys); short (held notes let go early);
//   mad = mean |ms off| of played notes; bias = mean signed ms (minus = early); sd = how even the gaps are: the spread
//   of (gap played - gap written) between neighbouring played notes; side 'early' | 'late' | '' (systematic);
//   quiet = { hit, total, bias } in the bars without click; pass.
export function rcScore(M, plan, presses = []) {
  const { exp, tolMs } = plan, total = exp.length;
  const played = M.notes.filter((x) => x.p !== null), devs = played.map((x) => x.dev);
  const hit = M.notes.filter((x) => x.kind === 'ok').length, missed = M.notes.filter((x) => x.p === null).length;
  const extra = M.extra.length + M.wrong.length, short = M.notes.filter((x) => x.short).length;
  const mad = Math.round(mean(devs.map(Math.abs))), bias = Math.round(mean(devs));
  // gap errors between neighbouring onsets that were both played (a chord counts once: first note of each onset)
  const byOnset = new Map();
  exp.forEach((e, i) => { const k = Math.round(e.t * 48); if (!byOnset.has(k) && M.notes[i].p !== null) byOnset.set(k, { t: e.t, at: presses[M.notes[i].p] ? presses[M.notes[i].p].t : null }); });
  const on = [...byOnset.values()].filter((x) => x.at !== null).sort((a, b) => a.t - b.t), gaps = [];
  for (let i = 1; i < on.length; i++) gaps.push(on[i].at - on[i - 1].at - (on[i].t - on[i - 1].t) * plan.beatMs);
  const sd = gaps.length >= 2 ? Math.round(Math.sqrt(mean(gaps.map((g) => g * g)))) : null;
  const lean = (s) => devs.filter((d) => Math.sign(d) === s).length / Math.max(1, devs.length);
  const side = devs.length >= 3 && Math.abs(bias) >= Math.max(20, 0.3 * tolMs) ? (bias < 0 && lean(-1) >= 0.6 ? 'early' : bias > 0 && lean(1) >= 0.6 ? 'late' : '') : '';
  let quiet = null;
  if (plan.quiet && plan.quiet.length) {
    const qi = exp.map((e, i) => (plan.quiet.includes(e.bar) ? i : -1)).filter((i) => i >= 0), qd = qi.map((i) => M.notes[i]).filter((x) => x.p !== null).map((x) => x.dev);
    quiet = { hit: qi.filter((i) => M.notes[i].kind === 'ok').length, total: qi.length, bias: qd.length ? Math.round(mean(qd)) : null };
    const back = exp.findIndex((e) => e.bar > Math.max(...plan.quiet));
    quiet.back = back >= 0 && M.notes[back].p !== null ? M.notes[back].dev : null;
  }
  const rate = total ? hit / total : 0;
  const pass = total > 0 && rate >= RC.PASS - 1e-9 && missed <= RC.MAX_MISS && extra <= RC.MAX_EXTRA && short <= RC.MAX_SHORT;
  return { hit, total, rate, played: played.length, missed, extra, wrong: M.wrong.length, short, mad, bias, sd, side, quiet, pass, tolMs };
}

// One short tip after a run, the most useful first.
export function rcTip(sc, plan, { next = '' } = {}) {
  const tol = sc.tolMs;
  if (!sc.total) return '';
  if (sc.played < sc.total / 2) return 'Press a key for every note, even when it is off: the click does not stop, so keep going.';
  if (sc.side === 'late') return `You land about ${Math.abs(sc.bias)} ms after the click: you are answering it. Count the next beat in your head and land with it.`;
  if (sc.side === 'early') return `You land about ${Math.abs(sc.bias)} ms before the click: you are rushing. Wait for it and land together.`;
  if (sc.quiet && sc.quiet.total && sc.quiet.hit < sc.quiet.total * 0.6) return 'Without the click you drifted. Count out loud in the quiet bars: 1 2 3 4.';
  if (sc.extra > RC.MAX_EXTRA) return plan.anyKey ? 'Extra presses: one press per note, and rests stay silent.' : 'Wrong or extra keys: one press per note, look at the names first.';
  if (sc.short > RC.MAX_SHORT) return 'Hold long notes until the next count comes: let go just as it arrives.';
  if (sc.sd != null && sc.sd > tol * 0.8) return 'The gaps between presses are uneven. Count out loud' + (plan.sub ? ': 1 & 2 & …' : ': 1 2 3 …');
  if (sc.missed > RC.MAX_MISS) return 'Notes were missed. After a slip, come back in on the next count: the grid keeps going.';
  if (sc.pass) return next ? 'Clean. Next: ' + next + '.' : 'Clean.';
  return `${sc.hit} of ${sc.total} on time (${Math.round(RC.PASS * 100)} % passes). Once more.`;
}

// Stores a judged run (not Listen). Returns { pass, from, to (step), learned (just now), up (bpm went up), entry }.
// A pass moves one step up; RC.BACK_AFTER failed runs in a row move one step down (more help).
export function rcFinish(data, plan, sc, M, presses, { now = Date.now(), lat = 0, check = false } = {}) {
  const ex = rcEx(plan.ex);
  const rc = data.rc || (data.rc = {});
  rc.ex = rc.ex || {};
  const s = rcState(data, plan.ex), from = s.step, steps = stepsOf(ex);
  s.n++; s.t = now;
  let to = from, up = false, learned = false;
  // a run of another step than the stored one (a cold check, a demo step) does not move the ladder
  const own = plan.step === rcStepNow(data, plan.ex) || plan.step === from;
  if (sc.pass) {
    s.pass++; s.fail = 0; s.best = Math.max(s.best, plan.step);
    if ((plan.mode === 'echo' || plan.mode === 'lane') && !s.seen) s.seen = now;
    if (own && !check) {
      const nxt = steps.find((i) => i > plan.step);
      if (nxt !== undefined) to = Math.max(nxt, from); // the shown step of a seeded exercise: back to where it was
      else if (s.bpm + RC.UP <= (ex.max || 100)) { s.bpm += RC.UP; up = true; to = 3; }
      else to = plan.step;
    }
  } else {
    s.fail = (s.fail || 0) + 1;
    if (own && !check && s.fail >= RC.BACK_AFTER) { to = steps.filter((i) => i < plan.step).pop() ?? plan.step; s.fail = 0; }
  }
  s.step = to;
  if (!s.learned && to >= RC_LEARNED) { s.learned = now; learned = true; }
  s.last = { pass: sc.pass ? 1 : 0, hit: sc.hit, total: sc.total, mad: sc.mad, bias: sc.bias };
  rc.ex[plan.ex] = s;
  const md = RC_MODE_LETTER[plan.mode] || 'v';
  const dep = plan.mode === 'echo' ? ['teach'] : plan.mode === 'lane' ? ['hint'] : [];
  const tags = [...ex.tags, ...(plan.mode === 'drop' && sc.pass ? ['fade'] : [])];
  const entry = { t: now, kind: 'drill', key: 'pat:rc.' + plan.ex, mode: 'rcourse', bpm: plan.bpm, n: sc.total, ok: sc.hit, tags, pass: sc.pass ? 1 : 0, miss: sc.missed, extra: sc.extra,
    short: sc.short, step: plan.step, md, tol: plan.tolMs, mad: sc.mad, bias: sc.bias, ...(sc.sd != null ? { sd: sc.sd } : {}),
    dev: M.notes.map((x) => (x.p === null ? null : x.dev)), xt: [...M.extra, ...M.wrong].map((j) => Math.round(presses[j].t)), ...(lat ? { lat: Math.round(lat) } : {}), ...(dep.length ? { dep } : {}), ...(check ? { check: 1 } : {}) };
  return { pass: sc.pass, from, to, learned, up, entry };
}

// Restore (store.js): per exercise the record with more runs; seeded / intro from either side.
export function mergeRc(a, b) {
  const ok = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
  if (!ok(a) || !ok(b)) return ok(a) ? a : ok(b) ? b : null;
  const ex = { ...(a.ex || {}) };
  for (const [k, y] of Object.entries(b.ex || {})) { if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue; const x = ex[k]; ex[k] = !ok(x) ? y : !ok(y) ? x : (y.n || 0) > (x.n || 0) ? y : x; }
  return { ...b, ...a, ex, intro: { ...(b.intro || {}), ...(a.intro || {}) }, seeded: a.seeded || b.seeded };
}

// Course list for the screen: per stage its exercises with { id, title, st: done|now|open|lock, step, stepTitle, bpm, last }.
export function rcCourse(data) {
  const cur = rcCurrent(data), open = new Set(rcOpen(data));
  return RC_STAGES.map((sg) => ({ ...sg, ex: RC_EX.filter((x) => x.stage === sg.id).map((x) => {
    const s = rcState(data, x.id), stp = rcStepNow(data, x.id);
    const st = x.id === cur ? 'now' : rcLearned(data, x.id) ? 'done' : open.has(x.id) ? 'open' : 'lock';
    return { id: x.id, title: x.title, st, step: stp, stepTitle: RC_STEPS[stp].title, bpm: s.bpm, n: s.n, last: s.last || null, top: s.step >= RC_STEPS.length - 1 && s.best >= RC_STEPS.length - 1 };
  }) }));
}
