// Shifts (redesign stage 5, mockup W1-F approved 2026-12-10): moving the whole hand without looking. The screen names where
// to go and what comes next; a move gets two beats (move on the first, land on the second). A position lands when thumb and
// pinky sound together (a bass step: its one key; both hands: the left root and the right position together). One key off
// is a miss and says which way the hand was wrong. Steps, tempo rule and unlock as By feel (tempoNext in feel.js), with
// the move time (two beats) as the unit. Pure: no DOM, no clock.
//   data.shift = { open: steps open (1..5), steps: { [i]: { bpm, n, hist: [median ms] } } }

import { tempoNext } from './feel.js';

export const SHIFT = { START: 30, GOAL: 40, PRACTICED: 60, MAX: 120, MOVES: 16, HIST: 8, SLIP: 1, BEATS: 2, WINDOW: 250, JUMP: 0.4, JUMP_TO: 0.6, JUMP_MAX: 30 };

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const pitchName = (m) => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

// A right-hand five-finger position: thumb on the root, pinky a fifth higher.
const POS = { C: 60, F: 65, G: 67 };
const rhPos = (p, m = POS[p], title = p) => ({ id: title, title, kind: 'pos', keys: [m, m + 7], thumb: m, pinky: m + 7, fingers: { [m]: 1, [m + 7]: 5 }, hand: 'r' });
const bass = (m) => ({ id: pitchName(m), title: pitchName(m), kind: 'bass', keys: [m], fingers: { [m]: 5 }, hand: 'l' });
const ROOT = { C: 48, F: 41, G: 43, A: 45 }; // left-hand roots of C, F, G, Am (one note; octave 2 and 3 in step 4)
const both = (p) => { const r = rhPos(p), lo = { C: 48, F: 41, G: 43 }[p]; return { ...r, kind: 'both', keys: [lo, ...r.keys], root: lo, fingers: { ...r.fingers, [lo]: 5 }, hand: 'b' }; };

// key = the drill key in data.log (skills.js reads shift:pos, shift:bass, shift:roots).
export const SHIFT_STEPS = [
  // three places, not two: C4 and G4 alone strictly alternate, which is no move to find (Viktor 2026-12-11, "тупо с и ж по очереди")
  { t: 'Right hand · C and G positions', text: 'Thumb on C4, G4 or C5, land thumb and pinky together', key: 'pos', hand: 'r', targets: () => [rhPos('C', 60, 'C4'), rhPos('G', 67, 'G4'), rhPos('C', 72, 'C5')] },
  { t: 'Right hand · C, F and G positions', text: 'Thumb on C4, F4 or G4', key: 'pos', hand: 'r', targets: () => ['C', 'F', 'G'].map((p) => rhPos(p)) },
  { t: 'Left hand · bass by an octave', text: 'C, F, G: octave 3 to octave 2 and back', key: 'bass', hand: 'l', targets: () => [48, 53, 55, 36, 41, 43].map(bass) },
  { t: 'Left hand · roots C, F, G, A', text: 'The root of C, F, G, Am, one note, octaves 2 and 3', key: 'roots', hand: 'l', targets: () => Object.values(ROOT).flatMap((m) => [m, m + 12 <= 57 ? m + 12 : m - 12]).filter((m, i, a) => a.indexOf(m) === i).map(bass) },
  { t: 'Both hands · root and position', text: 'Left root and right position land together', key: 'both', hand: 'b', targets: () => ['C', 'F', 'G'].map(both) },
];

const pick = (a, rnd) => a[Math.floor(rnd() * a.length) % a.length];
// One round of moves. Never the same target twice in a row; the bass step goes from octave 3 to octave 2 of the same note and
// back, then on to another note; the roots step always changes the note.
export function shiftRound(step, rnd = Math.random, n = SHIFT.MOVES) {
  const s = SHIFT_STEPS[step], all = s.targets(), out = [];
  let prev = null;
  while (out.length < n) {
    let t;
    if (s.key === 'bass' && prev) {
      const pc = prev.keys[0] % 12, other = all.find((x) => x.keys[0] % 12 === pc && x !== prev);
      const sameNoteTwice = out.length >= 2 && out[out.length - 2].keys[0] % 12 === pc;
      t = !sameNoteTwice && other ? other : pick(all.filter((x) => x.keys[0] % 12 !== pc), rnd);
    } else if (s.key === 'roots' && prev) t = pick(all.filter((x) => x.keys[0] % 12 !== prev.keys[0] % 12), rnd);
    else t = pick(all.filter((x) => x !== prev), rnd);
    out.push(t); prev = t;
  }
  return out;
}

// What the move was, in words: "C → G · up a fifth". Thumb (or the bass key) of the two targets.
const ORD = ['', 'one key', 'a third', 'a fourth', 'a fifth', 'a sixth', 'a seventh', 'an octave'];
const whiteIx = (m) => Math.floor(m / 12) * 7 + [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][((m % 12) + 12) % 12];
export function moveText(from, to) {
  const a = from.kind === 'both' ? from.root : from.keys[0], b = to.kind === 'both' ? to.root : to.keys[0];
  const d = whiteIx(b) - whiteIx(a), w = Math.abs(d);
  const what = w === 0 ? 'same place' : w <= 7 ? (w === 1 ? 'one key ' + (d > 0 ? 'up' : 'down') : (d > 0 ? 'up ' : 'down ') + ORD[w]) : (d > 0 ? 'up ' : 'down ') + w + ' keys';
  return from.title + ' → ' + to.title + ' · ' + what;
}

// Judge a landing: pressed = the keys that went down in the landing window (midi numbers, any order).
// Returns { ok, why: ok | narrow | wide | low | high | thumb | wrong | partial, text }.
export function judgeLanding(target, pressed) {
  const p = [...new Set(pressed)].sort((a, b) => a - b), k = target.keys;
  const has = (m) => p.includes(m);
  if (k.every(has) && p.length === k.length) return { ok: true, why: 'ok', text: '' };
  if (target.kind === 'bass') {
    const m = p[0];
    if (p.length === 1 && m % 12 === k[0] % 12) return { ok: false, why: m < k[0] ? 'low' : 'high', text: `You played ${pitchName(m)}: ${pitchName(k[0])} is an octave ${m < k[0] ? 'up' : 'down'}` };
    return { ok: false, why: 'wrong', text: `You played ${p.map(pitchName).join(' ')} · ${pitchName(k[0])} is the key` };
  }
  const rh = target.kind === 'both' ? p.filter((m) => m >= 60 || m > target.root + 6) : p, lh = target.kind === 'both' ? p.filter((m) => !rh.includes(m)) : [];
  if (target.kind === 'both' && !lh.includes(target.root)) return { ok: false, why: 'wrong', text: lh.length ? `Left hand on ${lh.map(pitchName).join(' ')} · the root is ${pitchName(target.root)}` : `The left hand did not land: ${pitchName(target.root)} goes with this position` };
  const th = target.thumb, pk = target.pinky;
  if (rh.includes(th) && !rh.includes(pk)) {
    const o = rh.find((m) => m !== th);
    if (o !== undefined && o < pk && o > th) return { ok: false, why: 'narrow', text: `Thumb ${pitchName(th)} right, pinky on ${pitchName(o)}: the hand is one key too narrow` };
    if (o !== undefined && o > pk) return { ok: false, why: 'wide', text: `Thumb ${pitchName(th)} right, pinky on ${pitchName(o)}: the hand is too wide` };
    return { ok: false, why: 'partial', text: `Only the thumb landed: the pinky goes on ${pitchName(pk)} together with it` };
  }
  if (!rh.includes(th) && rh.includes(pk)) {
    const o = rh.find((m) => m !== pk);
    return { ok: false, why: 'thumb', text: o !== undefined ? `Pinky ${pitchName(pk)} right, thumb on ${pitchName(o)}: the thumb goes on ${pitchName(th)}` : `Only the pinky landed: the thumb goes on ${pitchName(th)} together with it` };
  }
  if (rh.length >= 2) {
    const lo = rh[0], d = lo - th;
    if (Math.abs(d) <= 2) return { ok: false, why: d < 0 ? 'low' : 'high', text: `The hand landed on ${rh.map(pitchName).join(' ')}: one key too ${d < 0 ? 'low' : 'high'}, the thumb goes on ${pitchName(th)}` };
  }
  return { ok: false, why: 'wrong', text: `You played ${p.map(pitchName).join(' ')} · thumb ${pitchName(th)}, pinky ${pitchName(pk)}` };
}

const fresh = () => ({ open: 1, steps: {} });
export function shiftLadder(shift) { return shift && shift.open ? shift : fresh(); }
export const shiftStep = (lad, i) => lad.steps[i] || { bpm: SHIFT.START, n: 0, hist: [] };
export const shiftStatus = (lad, i) => (i < lad.open - 1 ? 'done' : i === lad.open - 1 ? 'now' : 'lock');
export const moveMs = (bpm) => (60000 / bpm) * SHIFT.BEATS;

// Store a finished round. res = [{ ok, ms, from, to, why }]. Returns { miss, hits, med, bpm, up, why, moveMs, unlock, hist, slow }.
export function shiftFinish(data, step, bpm, res, complete = true) {
  const lad = data.shift && data.shift.open ? data.shift : (data.shift = fresh());
  const st = { ...shiftStep(lad, step) };
  const ok = res.filter((r) => r.ok), miss = res.length - ok.length, med = median(ok.map((r) => r.ms)), hist = st.hist.slice();
  const full = complete && res.length > 0, mm = moveMs(bpm);
  let t = tempoNext(Math.max(bpm, SHIFT.START), miss, med, mm, { complete: full, min: SHIFT.START, max: SHIFT.MAX });
  // far too slow a tempo for him (a clean round, median under 40 % of the move): straight to where the median is
  // 60 % of the move, at most +30 a round, in steps of 5 (1,2 s moves at 30 bpm: 60 bpm, not 40)
  if (t.why === 'ten' && med < SHIFT.JUMP * mm) {
    const fit = Math.floor((SHIFT.BEATS * 60000 * SHIFT.JUMP_TO) / med / 5) * 5, up = Math.min(SHIFT.MAX, bpm + SHIFT.JUMP_MAX, fit);
    if (up > t.up) t = { up, why: 'jump' };
  }
  let unlock = null;
  if (full && miss <= SHIFT.SLIP && bpm >= SHIFT.GOAL && step === lad.open - 1 && lad.open < SHIFT_STEPS.length) { lad.open++; unlock = step + 1; }
  st.bpm = t.up; st.n = (st.n || 0) + 1;
  st.hist = med ? [...hist, Math.round(med)].slice(-SHIFT.HIST) : hist;
  lad.steps[step] = st;
  // the moves grouped: slowest first (median of landed moves; a move never landed goes first)
  const by = new Map();
  for (const r of res) { const k = r.move || '?'; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  const slow = [...by.entries()].map(([move, rs]) => ({ move, n: rs.length, ok: rs.filter((r) => r.ok).length, med: median(rs.filter((r) => r.ok).map((r) => r.ms)), whys: rs.filter((r) => !r.ok).map((r) => r.why) }))
    .sort((a, b) => (a.ok / a.n) - (b.ok / b.n) || b.med - a.med);
  return { miss, hits: ok.length, med, bpm, up: t.up, why: t.why, moveMs: mm, unlock, hist, slow, off: res.filter((r) => ['narrow', 'wide', 'low', 'high', 'thumb'].includes(r.why)).length };
}

// One entry per finished round for data.log (skills.js: n = moves, ok = hits, bpm).
export const shiftEntry = ({ step, bpm, res, now }) => ({ t: now, kind: 'drill', key: 'shift:' + SHIFT_STEPS[step].key, mode: 'shift', step, bpm, n: res.length, ok: res.filter((r) => r.ok).length, miss: res.filter((r) => !r.ok).length, med: Math.round(median(res.filter((r) => r.ok).map((r) => r.ms))) || 0 });

// Backup and merge: numbers only; the higher open step wins, per step the one with more rounds.
export function cleanShift(o) {
  if (!o || typeof o !== 'object') return null;
  const lad = { open: Math.max(1, Math.min(SHIFT_STEPS.length, Math.floor(+o.open) || 1)), steps: {} };
  for (const [i, s] of Object.entries(o.steps || {})) {
    if (!/^\d$/.test(i) || +i >= SHIFT_STEPS.length || !s || typeof s !== 'object') continue;
    lad.steps[i] = { bpm: Math.max(SHIFT.START, Math.min(SHIFT.MAX, Math.round(+s.bpm) || SHIFT.START)), n: Math.max(0, Math.floor(+s.n) || 0), hist: (Array.isArray(s.hist) ? s.hist : []).filter((x) => Number.isFinite(x) && x > 0).slice(-SHIFT.HIST) };
  }
  return lad;
}

function median(a) {
  if (!a.length) return 0;
  const b = [...a].sort((x, y) => x - y), m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
