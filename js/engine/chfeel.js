// Chords by feel (0.24.0, plan "Keyboard without looking", approved 2026-12-11): Practice › Chords › mode By feel.
// Only the chord name (and the next one) on the screen, no keys: a chord every two beats (move on the first beat, land on
// the second, as Shifts), all its keys together, root position, the root in the named octave. Only chords already
// Practiced in Chords › Steps (step 5 reached, harmony ch[id].now >= 5); the mode opens with three of them.
// Tempo rule and step unlock = By feel / Shifts (feel.js tempoStep). Pure: no DOM, no clock.
//   data.harmony.feel = { open: steps open (1..4), steps: { [i]: { bpm, n, hist: [median ms], fell? } } }
//   log: one entry per finished round { kind: 'drill', key: 'chfeel:<step>', mode: 'chfeel', bpm, n, ok, miss, med }

import { tempoStep, cleanLadder } from './feel.js';
import { lostRound } from './moves.js';
import { H_CHORDS, H_BASICS, hNotes, hChordNow, hState, pairBpm, H_PAIRS, pairKey } from './harmony.js';
import { detectChord, chordTitle, pcOf } from './theory.js';

export const CHF = { START: 40, MIN: 20, GOAL: 40, PRACTICED: 60, MAX: 120, ROUND: 12, ROUND_MAX: 16, EXTRA: 4, BEATS: 2, WINDOW: 250, HIST: 8, SLIP: 1, NEED: 3, NEW_BACK: 20, NEW_MAX: 60 };

export const CHF_STEPS = [
  { t: 'Left hand · C F G Am', text: 'Root position, root in octave 3', hand: 'l', octs: [3] },
  { t: 'Right hand · C F G Am', text: 'Root position, root in octave 4', hand: 'r', octs: [4] },
  { t: 'Left hand · two octaves', text: 'Root in octave 2 or 3, the screen says which', hand: 'l', octs: [2, 3] },
  { t: 'Left hand · with G7, Dm, Em', text: 'Each joins when it is Practiced in Steps', hand: 'l', octs: [3], extra: true },
];
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const chfPitch = (m) => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

// Chords Practiced in Steps (basics first, then G7 Dm Em), and what the mode still needs.
// also = chords the skill map has Practiced by name (a Today session passes them: the map's prerequisites of ha.feel.*)
export const chfPracticed = (h, also = []) => H_CHORDS.filter((c) => hChordNow(h, c.id) >= 5 || also.includes(c.id)).map((c) => c.id);
export function chfOpen(data) {
  const h = hState(data), done = chfPracticed(h);
  return { open: done.filter((c) => H_BASICS.includes(c)).length >= CHF.NEED, done, need: H_BASICS.filter((c) => !done.includes(c)), all: H_BASICS.map((id) => ({ id, now: hChordNow(h, id) })) };
}
// The chords of a step: basics Practiced; step 4 adds the Practiced G7 / Dm / Em (null = step 4 has none yet).
export function chfChords(data, step, also = []) {
  const done = chfPracticed(hState(data), also), basic = done.filter((c) => H_BASICS.includes(c));
  if (!CHF_STEPS[step].extra) return basic;
  const more = done.filter((c) => !H_BASICS.includes(c));
  return more.length ? [...basic, ...more] : null;
}
// A target: { id, oct, keys (midis, root first), names, root, hand, fingers }
export function chfTarget(id, oct, hand) {
  const { midis, names } = hNotes(id, oct), f = hand === 'r' ? (midis.length > 3 ? [1, 2, 3, 5] : [1, 3, 5]) : midis.length > 3 ? [5, 3, 2, 1] : [5, 3, 1];
  return { id, oct, keys: midis, names, root: midis[0], hand, fingers: Object.fromEntries(midis.map((m, i) => [m, f[i]])), title: id };
}

// One round: every chord of the step in its octaves; never the same twice in a row, every ordered change between the
// chords as often as the round allows (all of them with up to four chords), A B A only where three chords leave no other
// way to cover every change, never A B A B. Many random greedy tries, the best one wins. rnd = () => [0, 1).
export function chfRound(data, step, rnd = Math.random, also = []) {
  const s = CHF_STEPS[step], ids = chfChords(data, step, also) || [];
  const items = ids.flatMap((id) => s.octs.map((o) => ({ id, oct: o, k: id + o })));
  if (items.length < 2) return items.map((x) => chfTarget(x.id, x.oct, s.hand));
  const pairs = items.length * (items.length - 1) - items.length * (s.octs.length - 1), n = Math.min(CHF.ROUND_MAX, Math.max(CHF.ROUND, pairs + 1));
  let best = null, bestScore = Infinity;
  for (let tr = 0; tr < 300 && bestScore > 0; tr++) {
    const seq = [items[Math.floor(rnd() * items.length) % items.length]], used = new Map();
    while (seq.length < n) {
      const a = seq[seq.length - 1], b = seq[seq.length - 2];
      const c = items.filter((x) => x.id !== a.id);
      const lo = Math.min(...c.map((x) => used.get(a.k + '>' + x.k) || 0));
      let pool = c.filter((x) => (used.get(a.k + '>' + x.k) || 0) === lo);
      const noAba = pool.filter((x) => !b || x.id !== b.id);
      if (noAba.length) pool = noAba;
      const x = pool[Math.floor(rnd() * pool.length) % pool.length];
      used.set(a.k + '>' + x.k, (used.get(a.k + '>' + x.k) || 0) + 1);
      seq.push(x);
    }
    let score = 0;
    for (let i = 2; i < seq.length; i++) if (seq[i].id === seq[i - 2].id) score += 10 + (i >= 3 && seq[i - 1].id === seq[i - 3].id ? 100 : 0);
    const cover = new Set(seq.slice(1).map((x, i) => seq[i].k + '>' + x.k)).size;
    score += (Math.min(pairs, n - 1) - cover) * 5;
    if (score < bestScore) { best = seq; bestScore = score; }
  }
  return best.map((x) => chfTarget(x.id, x.oct, s.hand));
}

// A missed chord comes back two or more later, never next to the same chord and never as A B A (q not changed).
export function chfRequeue(q, i) {
  const x = q[i], out = q.slice(), back = { ...x, again: true };
  const bad = (p) => (out[p - 1] && out[p - 1].id === x.id) || (out[p] && out[p].id === x.id) || (out[p - 2] && out[p - 2].id === x.id && out[p - 2].oct === x.oct);
  for (let p = Math.min(i + 3, out.length); p <= out.length; p++) if (!bad(p)) { out.splice(p, 0, back); return out; }
  return out;
}

// Judge a landing: pressed = keys that went down in the landing window. { ok, why, text }
//   why: ok | partial | octave | bass | extra | wrong
export function chfJudge(t, pressed) {
  const p = [...new Set(pressed)].sort((a, b) => a - b), k = t.keys, has = (m) => p.includes(m);
  if (k.every(has) && p.length === k.length) return { ok: true, why: 'ok', text: '' };
  const pcs = p.map(pcOf), want = k.map(pcOf);
  if (k.every(has)) return { ok: false, why: 'extra', text: `${t.id} right, but ${p.filter((m) => !k.includes(m)).map(chfPitch).join(' ')} went down with it` };
  if (p.length && p.every((m) => k.includes(m))) { const miss = k.filter((m) => !has(m)); return { ok: false, why: 'partial', text: `${p.map(chfPitch).join(' and ')} down, ${miss.map(chfPitch).join(' and ')} ${miss.length > 1 ? 'are' : 'is'} missing` }; }
  for (const d of [12, -12, 24, -24]) if (p.length === k.length && k.every((m) => has(m + d))) return { ok: false, why: 'octave', text: `That is ${t.id} one octave ${d > 0 ? 'higher' : 'lower'}${Math.abs(d) > 12 ? ' and more' : ''} · the root is ${chfPitch(t.root)}` };
  if (p.length >= k.length && want.every((c) => pcs.includes(c)) && pcs.every((c) => want.includes(c))) return { ok: false, why: 'bass', text: `${t.id} with ${NAMES[pcs[0]]} at the bottom · root position: ${t.names.join(' ')}, the root ${chfPitch(t.root)} lowest` };
  const d = p.length >= 3 ? detectChord(p) : null, other = d && !d.inversion && ['major', 'minor', 'dom7'].includes(d.type) ? chordTitle(d.root, d.type) : null;
  return { ok: false, why: 'wrong', text: `You played ${p.map(chfPitch).join(' ')}${other && other !== t.id ? ' · that is ' + other : ''} · ${t.id} is ${t.keys.map(chfPitch).join(' ')}` };
}

// ---------- ladder ----------
const fresh = () => ({ open: 1, steps: {} });
export function chfLadder(data) { const h = data.harmony || {}; return h.feel && h.feel.open ? h.feel : fresh(); }
// Changes tempo: the fastest pair of the learner (a new learner's start is the Changes goal, 60): step 1 starts 20 below,
// at least 40 (plan: "аккорды — от Changes (60 → старт 40)"). Later steps start 20 below the step before, at least 40.
export function chfChangesBpm(data) {
  const h = hState(data), b = H_PAIRS.map(([a, c]) => h.pairs[pairKey(a, c)] && h.pairs[pairKey(a, c)].bpm).filter(Boolean);
  return b.length ? Math.max(...b) : pairBpm(h, 'C-G') || 60;
}
export function chfStep(lad, i, data) {
  if (lad.steps[i]) return lad.steps[i];
  const below = i ? lad.steps[i - 1] : null, base = below && below.n ? below.bpm : i ? 0 : chfChangesBpm(data);
  return { bpm: base ? Math.max(CHF.START, Math.min(CHF.NEW_MAX, Math.floor((base - CHF.NEW_BACK) / 5) * 5)) : CHF.START, n: 0, hist: [] };
}
export const chordMs = (bpm) => (60000 / bpm) * CHF.BEATS;

// Store a finished round. res = [{ ok, ms, why, from, to, again }]. Returns { miss, hits, med, bpm, up, why, to, moveMs, unlock, hist, slow, n, octs }.
export function chfFinish(data, step, bpm, res, complete = true) {
  const h = hState(data), lad = h.feel && h.feel.open ? h.feel : (h.feel = fresh());
  const st = { ...chfStep(lad, step, data) };
  const ok = res.filter((r) => r.ok), miss = res.length - ok.length, med = median(ok.map((r) => r.ms)), hist = st.hist.slice();
  const full = complete && res.length > 0, mm = chordMs(bpm);
  const t = lostRound(tempoStep(st, Math.max(bpm, CHF.MIN), miss, med, mm, { complete: full, min: CHF.MIN, max: CHF.MAX }), bpm, miss, res.length, CHF.MIN);
  let unlock = null;
  const nextOk = step + 1 < CHF_STEPS.length && (!CHF_STEPS[step + 1].extra || chfChords(data, step + 1));
  if (full && miss <= CHF.SLIP && bpm >= CHF.GOAL && step === lad.open - 1 && lad.open < CHF_STEPS.length && nextOk) { lad.open++; unlock = step + 1; }
  st.bpm = t.up; st.n = (st.n || 0) + 1;
  st.hist = med ? [...hist, Math.round(med)].slice(-CHF.HIST) : hist;
  lad.steps[step] = st;
  // changes grouped, slowest first; a change with a miss first. The first chord of a round is no change.
  const by = new Map();
  for (const r of res) { if (!r.from) continue; const k = r.from + ' → ' + r.to; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  const slow = [...by.entries()].map(([move, rs]) => ({ move, n: rs.length, ok: rs.filter((r) => r.ok).length, med: median(rs.filter((r) => r.ok).map((r) => r.ms)), whys: rs.filter((r) => !r.ok).map((r) => r.why) }))
    .sort((a, b) => (a.ok / a.n) - (b.ok / b.n) || b.med - a.med);
  const own = res.filter((r) => !r.again);
  return { miss, hits: ok.length, med, bpm, up: t.up, why: t.why, to: t.to, moveMs: mm, unlock, hist, slow, n: own.length, ok: own.filter((r) => r.ok).length, octs: res.filter((r) => r.why === 'octave').length };
}
export const chfEntry = ({ step, bpm, res, now }) => {
  const own = res.filter((r) => !r.again);
  return { t: now, kind: 'drill', key: 'chfeel:' + step, mode: 'chfeel', step, bpm, n: own.length, ok: own.filter((r) => r.ok).length, miss: res.filter((r) => !r.ok).length, med: Math.round(median(res.filter((r) => r.ok).map((r) => r.ms))) || 0 };
};

// Backup and merge (store.js mergeHarmony): the higher open step wins, per step the one with more rounds.
export const cleanChf = (o) => cleanLadder(o, CHF_STEPS.length);
export function mergeChf(a, b) {
  const x = cleanChf(a), y = cleanChf(b);
  if (!x || !y) return x || y;
  const steps = {};
  for (const i of new Set([...Object.keys(x.steps), ...Object.keys(y.steps)])) { const p = x.steps[i], q = y.steps[i]; steps[i] = !p ? q : !q ? p : q.n > p.n ? q : p; }
  return { open: Math.max(x.open, y.open), steps };
}

function median(a) {
  if (!a.length) return 0;
  const b = [...a].sort((x, y) => x - y), m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
