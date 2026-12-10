// By feel (0.12.0): find keys without looking. One note per beat, the screen shows only the name, the hand and a ring
// that closes over the beat; too late or a wrong key is a miss. Steps by octave and hand (Viktor 2026-12-10): a round with at most
// FEEL.SLIP misses adds FEEL.STEP bpm (0.14.0), a clean round at FEEL.GOAL bpm opens the next step. Pure: no DOM, no clock.
//   data.feel = { White: ladder, All: ladder }   ladder = { open: steps open (1..7), steps: { [i]: { bpm, n, hist: [median ms] } } }
//   bpm = tempo of the next round on that step, n = rounds played, hist = median of each round, newest last (HIST kept)

export const FEEL = { START: 30, STEP: 5, GOAL: 40, MAX: 60, FAST: 1200, UNDER: 1000, ROUND: 20, HIST: 8, SLIP: 1 };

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
export const FEEL_PHASES = ['Landmarks', 'Neighbours', 'Across octaves', 'Random'];

const WHITE = [0, 2, 4, 5, 7, 9, 11];
const LET = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const feelMidi = (pc, oct) => (oct + 1) * 12 + pc;
export const feelHand = (step, midi) => (LADDER[step].hand === 'b' ? (Math.floor(midi / 12) - 1 >= 4 ? 'r' : 'l') : LADDER[step].hand);

// One round: landmarks C and F, their neighbours (B D, E G), the same note in each octave of the step, then random keys.
// rnd = () => [0, 1). Returns [{ m: midi, ph: phase index, hand }].
export function feelRound(step, keys = 'White', rnd = Math.random) {
  const s = LADDER[step], pool = keys === 'All' ? [...Array(12).keys()] : WHITE, multi = s.oct.length > 1;
  const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const n = { L: 4, N: multi ? 6 : 8, X: multi ? 4 : 0, R: multi ? 6 : 8 };
  const out = [];
  // landmarks and neighbours come in a random order (0.14.0: a fixed C F C F / B E D G cycle could be played from memory), never the same key twice in a row
  const same = (pc, o) => out.length && out[out.length - 1].pc === pc && out[out.length - 1].o === o;
  const add = (pcs, cnt, ph) => { for (let k = 0; k < cnt; k++) { let pc, o, t = 0; do { pc = pick(pcs); o = pick(s.oct); } while (++t < 30 && same(pc, o)); out.push({ pc, o, ph }); } };
  add([LET.C, LET.F], n.L, 0);
  add([LET.B, LET.D, LET.E, LET.G], n.N, 1);
  for (let k = 0; k < n.X;) { const pc = pick(WHITE.filter((x) => x !== out[out.length - 1].pc)); for (const o of s.oct) if (k < n.X) { out.push({ pc, o, ph: 2 }); k++; } }
  for (let k = 0; k < n.R; k++) {
    let m, tries = 0;
    do { m = feelMidi(pick(pool), pick(s.oct)); } while (++tries < 20 && m === feelMidi(out[out.length - 1].pc, out[out.length - 1].o));
    out.push({ pc: m % 12, o: Math.floor(m / 12) - 1, ph: 3 });
  }
  return out.map((x) => { const m = feelMidi(x.pc, x.o); return { m, ph: x.ph, hand: feelHand(step, m) }; });
}

const fresh = () => ({ open: 1, steps: {} });
export function feelLadder(feel, keys = 'White') {
  const l = (feel || {})[keys === 'All' ? 'All' : 'White'];
  return l && l.open ? l : fresh();
}
export const feelStep = (ladder, i) => ladder.steps[i] || { bpm: FEEL.START, n: 0, hist: [] };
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
  out.push({ m, ph: 3, hand: feelHand(step, m) }, back);
  return out;
}

// Store a finished round. res = [{ ok, ms }]; complete = false when the round was ended early (never clean, no tempo step). Returns { clean, miss, med, fast, bpm, up, unlock, hist } (hist = medians before
// this round). Changes data.feel.
export function feelFinish(data, keys, step, bpm, res, complete = true) {
  const k = keys === 'All' ? 'All' : 'White';
  const feel = data.feel || (data.feel = {});
  const lad = feel[k] && feel[k].open ? feel[k] : (feel[k] = fresh());
  const st = { ...feelStep(lad, step) };
  const okMs = res.filter((r) => r.ok).map((r) => r.ms);
  const clean = complete && res.length > 0 && res.every((r) => r.ok);
  const med = median(okMs), hist = st.hist.slice();
  const miss = res.filter((r) => !r.ok).length, faster = complete && res.length > 0 && miss <= FEEL.SLIP;
  const up = faster ? Math.min(FEEL.MAX, Math.max(st.bpm, bpm) + FEEL.STEP) : Math.max(st.bpm, FEEL.START);
  let unlock = null;
  if (clean && bpm >= FEEL.GOAL && step === lad.open - 1 && lad.open < LADDER.length) { lad.open++; unlock = step + 1; }
  st.bpm = up; st.n = (st.n || 0) + 1;
  st.hist = med ? [...hist, Math.round(med)].slice(-FEEL.HIST) : hist;
  lad.steps[step] = st;
  return { clean, miss, med, fast: res.filter((r) => r.ok && r.ms < FEEL.UNDER).length, bpm, up, unlock, hist };
}

// One attempt for the raw log (stats.js format plus mode 'feel', bpm, step, late).
export function feelAttempt({ m, res, step, bpm, again, now }) {
  return { t: now, kind: 'note', key: 'pitch:' + m, mode: 'feel', bpm, step, exp: [[m]], exact: 1, ms: Math.round(res.ms || 0), errs: res.ok ? 0 : 1, hints: 0, listens: 0, again: again ? 1 : 0,
    t1: res.ok ? Math.round(res.ms) : null, skip: 0, first: res.ok ? 1 : 0, late: res.late ? 1 : 0, wrong: res.wrong != null ? [res.wrong] : [], keys: res.wrong != null ? [[Math.round(res.ms || 0), res.wrong, 64, 'wrong']] : res.ok ? [[Math.round(res.ms), m, 64, 'ok']] : [] };
}

// Backup and merge: keep only numbers; per keys setting the higher open step wins, per step the one with more rounds.
export function cleanFeel(o) {
  if (!o || typeof o !== 'object') return null;
  const out = {};
  for (const k of ['White', 'All']) {
    const l = o[k];
    if (!l || typeof l !== 'object') continue;
    const lad = { open: Math.max(1, Math.min(LADDER.length, Math.floor(+l.open) || 1)), steps: {} };
    for (const [i, s] of Object.entries(l.steps || {})) {
      if (!/^\d$/.test(i) || +i >= LADDER.length || !s || typeof s !== 'object') continue;
      lad.steps[i] = { bpm: Math.max(FEEL.START, Math.min(FEEL.MAX, Math.round(+s.bpm) || FEEL.START)), n: Math.max(0, Math.floor(+s.n) || 0), hist: (Array.isArray(s.hist) ? s.hist : []).filter((x) => Number.isFinite(x) && x > 0).slice(-FEEL.HIST) };
    }
    out[k] = lad;
  }
  return Object.keys(out).length ? out : null;
}
export function mergeFeel(a, b) {
  const A = cleanFeel(a) || {}, B = cleanFeel(b) || {}, out = {};
  for (const k of ['White', 'All']) {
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
