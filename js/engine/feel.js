// By feel (0.12.0): find keys without looking. One note per beat, the screen shows only the name, the hand and a ring
// that closes over the beat; too late or a wrong key is a miss. Steps by octave and hand (Viktor 2026-12-10).
// Tempo rule (redesign stage 5, mockup W1-F approved 2026-12-10): after a full round, by misses and by the median answer
// time against the beat: at most 1 miss and median under 60 % of the beat +10 bpm, under 80 % +5, slower or 2-3 misses
// the same, 4 or more misses -5 (never under MIN). A round with at most 1 miss at GOAL bpm opens the next step.
// The order is random from the first note. Pure: no DOM, no clock.
//   data.feel = { White: ladder, All: ladder }   ladder = { open: steps open (1..7), steps: { [i]: { bpm, n, hist: [median ms] } } }
//   bpm = tempo of the next round on that step, n = rounds played, hist = median of each round, newest last (HIST kept)

// MIN (2026-12-11): a learner who cannot find the keys at 30 bpm steps back to 25 and 20 (3 s a note); at 30 he got
// 11-20 misses round after round and nothing ever changed. A new step still starts at START.
export const FEEL = { START: 30, MIN: 20, STEP: 5, GOAL: 40, PRACTICED: 60, MAX: 120, FAST: 1200, UNDER: 1000, ROUND: 20, HIST: 8, SLIP: 1, NEW_BACK: 20, NEW_MAX: 60 };
// The tempo rule, shared with Shifts. Starting values, to tune on real data.
// JUMP (2026-12-11, Viktor: the drills crawled up 5 bpm a round while he was far faster): a round with at most SLIP
// misses and the median under JUMP of the time goes straight to the tempo where that median is JUMP_TO of the time,
// at most JUMP_MAX a round, in steps of 5.
export const TEMPO_RULE = { TEN: 10, FIVE: 5, DOWN: 5, Z10: 0.6, Z5: 0.8, SLIP: 1, HOLD: 3, JUMP: 0.4, JUMP_TO: 0.6, JUMP_MAX: 30 };

// Next tempo after a round: miss = misses, med = median ms of the right answers, beatMs = the time one answer had
// (a beat in By feel, two beats in Shifts). why: jump | ten | five | slow (fast enough? no) | miss (2-3 misses) | down | short (ended early).
export function tempoNext(bpm, miss, med, beatMs, { complete = true, min = FEEL.MIN, max = FEEL.MAX } = {}) {
  const R = TEMPO_RULE;
  if (!complete) return { up: Math.max(bpm, min), why: 'short' };
  if (miss > R.HOLD) return { up: Math.max(min, bpm - R.DOWN), why: 'down' };
  if (miss > R.SLIP) return { up: bpm, why: 'miss' };
  if (med && med < R.JUMP * beatMs) {
    const fit = Math.floor((R.JUMP_TO * beatMs * bpm) / med / 5) * 5, up = Math.min(max, bpm + R.JUMP_MAX, fit);
    if (up > bpm + R.TEN) return { up, why: 'jump' };
  }
  if (med && med < R.Z10 * beatMs) return { up: Math.min(max, bpm + R.TEN), why: 'ten' };
  if (med && med < R.Z5 * beatMs) return { up: Math.min(max, bpm + R.FIVE), why: 'five' };
  return { up: bpm, why: 'slow' };
}
// tempoNext for a stored step (By feel and Shifts), with one more rule (2026-12-11): after a step back the tempo goes up
// again only after two good rounds in a row. Without it the tempo see-sawed: up 5, four misses, back 5, up 5 ..., so every
// other round was too fast. st.fell = { bpm: the tempo that was too fast, ok: good rounds since } lives on the step.
// why 'steady' = a good round that waits for its second (to = the tempo the next good round gives).
export function tempoStep(st, bpm, miss, med, beatMs, opts) {
  const t = tempoNext(bpm, miss, med, beatMs, opts);
  if (t.why === 'short') return t;
  if (t.why === 'down') { if (t.up < bpm) st.fell = { bpm, ok: 0 }; return t; }
  if (!st.fell) return t;
  if (t.up <= bpm) { st.fell = { bpm: st.fell.bpm, ok: 0 }; return t; }
  if (st.fell.ok < 1) { st.fell = { bpm: st.fell.bpm, ok: st.fell.ok + 1 }; return { up: bpm, why: 'steady', to: t.up }; }
  delete st.fell;
  return t;
}
// The tempo a step starts at when it was never played: near the step below it, NEW_BACK slower, at most NEW_MAX
// (2026-12-11: every new step began at 30 bpm again although the step before had just been played at 60 and more).
export const startBpm = (below, C = FEEL) => (below && below.n ? Math.max(C.START, Math.min(C.NEW_MAX, Math.floor((below.bpm - C.NEW_BACK) / 5) * 5)) : C.START);

// hand: r right, l left, b both (octave 4 and up right hand, below 4 left hand)
export const LADDER = [
  { t: 'Right hand · octave 4', hand: 'r', oct: [4], range: 'C4–B4' },
  { t: 'Left hand · octave 3', hand: 'l', oct: [3], range: 'C3–B3' },
  { t: 'Both hands · octaves 3 and 4', hand: 'b', oct: [3, 4], range: 'C3–B4' },
  { t: 'Right hand · octave 5', hand: 'r', oct: [5], range: 'C5–B5' },
  { t: 'Left hand · octave 2', hand: 'l', oct: [2], range: 'C2–B2' },
  { t: 'Both hands · octaves 2 to 5', hand: 'b', oct: [2, 3, 4, 5], range: 'C2–B5' },
  { t: 'Both hands · whole range', hand: 'b', oct: [2, 3, 4, 5, 6], range: 'C2–B6' },
];
const WHITE = [0, 2, 4, 5, 7, 9, 11];
export const feelMidi = (pc, oct) => (oct + 1) * 12 + pc;
export const feelHand = (step, midi) => (LADDER[step].hand === 'b' ? (Math.floor(midi / 12) - 1 >= 4 ? 'r' : 'l') : LADDER[step].hand);

// One round: random keys of the step from the first note (no landmark phase any more: a fixed start could be played from
// memory). Every key of the step comes about equally often (a shuffled bag), never the same key twice in a row and
// never A B A (where a new bag starts, its first keys could repeat the last two: "F4 E4 F4 E4", seen 2026-12-11).
// rnd = () => [0, 1). Returns [{ m: midi, hand }].
export function feelRound(step, keys = 'White', rnd = Math.random, n = FEEL.ROUND) {
  const s = LADDER[step], pool = keys === 'All' ? [...Array(12).keys()] : WHITE;
  const all = s.oct.flatMap((o) => pool.map((pc) => feelMidi(pc, o)));
  const out = [];
  let bag = [];
  while (out.length < n) {
    if (!bag.length) { bag = all.slice(); for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)) % (i + 1); [bag[i], bag[j]] = [bag[j], bag[i]]; } }
    const last = out.length ? out[out.length - 1].m : null, last2 = out.length > 1 ? out[out.length - 2].m : null;
    let k = bag.findIndex((m) => m !== last && m !== last2);
    if (k < 0) k = bag.findIndex((m) => m !== last);
    if (k < 0) { bag = []; continue; }
    const m = bag.splice(k, 1)[0];
    out.push({ m, hand: feelHand(step, m) });
  }
  return out;
}

const fresh = () => ({ open: 1, steps: {} });
export function feelLadder(feel, keys = 'White') {
  const l = (feel || {})[keys === 'All' ? 'All' : 'White'];
  return l && l.open ? l : fresh();
}
export const feelStep = (ladder, i) => ladder.steps[i] || { bpm: startBpm(ladder.steps[i - 1]), n: 0, hist: [] };
// done: the step after it is open; now: the newest open step; lock: not open yet
export const feelStatus = (ladder, i) => (i < ladder.open - 1 ? 'done' : i === ladder.open - 1 ? 'now' : 'lock');

// A missed note comes back after two other notes, or later still, so that it never follows the same key; when the miss was the last note,
// a random other key of the step goes first. q = the round, i = index of the missed note. Returns the new round (q is not changed).
export function feelRequeue(q, i, step, keys = 'White', rnd = Math.random) {
  const x = q[i], out = q.slice(), back = { ...x, again: true };
  let p = Math.min(i + 3, out.length);
  while (p <= out.length && ((out[p - 1] && out[p - 1].m === x.m) || (out[p] && out[p].m === x.m))) p++;
  if (p <= out.length) { out.splice(p, 0, back); return out; }
  const s = LADDER[step], pool = keys === 'All' ? [...Array(12).keys()] : WHITE;
  let m, t = 0;
  do { m = feelMidi(pool[Math.floor(rnd() * pool.length) % pool.length], s.oct[Math.floor(rnd() * s.oct.length) % s.oct.length]); } while (++t < 30 && m === x.m);
  out.push({ m, hand: feelHand(step, m) }, back);
  return out;
}

// Store a finished round. res = [{ ok, ms }]; complete = false when the round was ended early (no tempo step, opens nothing).
// Returns { clean, miss, med, fast, bpm, up, why, beatMs, unlock, hist } (hist = medians before this round). Changes data.feel.
export function feelFinish(data, keys, step, bpm, res, complete = true) {
  const k = keys === 'All' ? 'All' : 'White';
  const feel = data.feel || (data.feel = {});
  const lad = feel[k] && feel[k].open ? feel[k] : (feel[k] = fresh());
  const st = { ...feelStep(lad, step) };
  const okMs = res.filter((r) => r.ok).map((r) => r.ms);
  const full = complete && res.length > 0;
  const clean = full && res.every((r) => r.ok);
  const med = median(okMs), hist = st.hist.slice(), beatMs = 60000 / bpm;
  const miss = res.filter((r) => !r.ok).length;
  const t = tempoStep(st, Math.max(bpm, FEEL.MIN), miss, med, beatMs, { complete: full, min: FEEL.MIN });
  let unlock = null;
  if (full && miss <= FEEL.SLIP && bpm >= FEEL.GOAL && step === lad.open - 1 && lad.open < LADDER.length) { lad.open++; unlock = step + 1; }
  st.bpm = t.up; st.n = (st.n || 0) + 1;
  st.hist = med ? [...hist, Math.round(med)].slice(-FEEL.HIST) : hist;
  lad.steps[step] = st;
  return { clean, miss, med, fast: res.filter((r) => r.ok && r.ms < FEEL.UNDER).length, bpm, up: t.up, why: t.why, to: t.to, beatMs, unlock, hist };
}

// One attempt for the raw log (stats.js format plus mode 'feel', bpm, step, late).
export function feelAttempt({ m, res, step, bpm, again, now }) {
  return { t: now, kind: 'note', key: 'pitch:' + m, mode: 'feel', bpm, step, exp: [[m]], exact: 1, ms: Math.round(res.ms || 0), errs: res.ok ? 0 : 1, hints: 0, listens: 0, again: again ? 1 : 0,
    t1: res.ok ? Math.round(res.ms) : null, skip: 0, first: res.ok ? 1 : 0, late: res.late ? 1 : 0, wrong: res.wrong != null ? [res.wrong] : [], keys: res.wrong != null ? [[Math.round(res.ms || 0), res.wrong, 64, 'wrong']] : res.ok ? [[Math.round(res.ms), m, 64, 'ok']] : [] };
}

// Backup and merge: keep only numbers; per keys setting the higher open step wins, per step the one with more rounds.
export const cleanFell = (f) => (f && Number.isFinite(f.bpm) && f.bpm > 0 ? { fell: { bpm: Math.round(f.bpm), ok: f.ok ? 1 : 0 } } : {});
// data.feel.Moves (0.24.0, moves.js) is a third ladder with 5 steps.
const LADS = [['White', 7], ['All', 7], ['Moves', 5]];
export function cleanLadder(l, steps) {
  if (!l || typeof l !== 'object') return null;
  const lad = { open: Math.max(1, Math.min(steps, Math.floor(+l.open) || 1)), steps: {} };
  for (const [i, s] of Object.entries(l.steps || {})) {
    if (!/^\d$/.test(i) || +i >= steps || !s || typeof s !== 'object') continue;
    lad.steps[i] = { bpm: Math.max(FEEL.MIN, Math.min(FEEL.MAX, Math.round(+s.bpm) || FEEL.START)), n: Math.max(0, Math.floor(+s.n) || 0), hist: (Array.isArray(s.hist) ? s.hist : []).filter((x) => Number.isFinite(x) && x > 0).slice(-FEEL.HIST), ...cleanFell(s.fell) };
  }
  return lad;
}
export function cleanFeel(o) {
  if (!o || typeof o !== 'object') return null;
  const out = {};
  for (const [k, n] of LADS) { const lad = cleanLadder(o[k], n); if (lad) out[k] = lad; }
  return Object.keys(out).length ? out : null;
}
export function mergeFeel(a, b) {
  const A = cleanFeel(a) || {}, B = cleanFeel(b) || {}, out = {};
  for (const [k] of LADS) {
    const x = A[k], y = B[k];
    if (!x || !y) { if (x || y) out[k] = x || y; continue; }
    const steps = {};
    for (const i of new Set([...Object.keys(x.steps), ...Object.keys(y.steps)])) {
      const p = x.steps[i], q = y.steps[i];
      steps[i] = !p ? q : !q ? p : q.n > p.n ? q : p;
    }
    out[k] = { open: Math.max(x.open, y.open), steps };
  }
  return Object.keys(out).length ? out : null;
}

function median(a) {
  if (!a.length) return 0;
  const b = [...a].sort((x, y) => x - y), m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
