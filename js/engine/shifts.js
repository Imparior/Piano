// Shifts (redesign stage 5, mockup W1-F approved 2026-12-10): moving the whole hand without looking. The screen names where
// to go and what comes next; a move gets two beats (move on the first, land on the second). A position lands when thumb and
// pinky sound together (a bass step: its one key; both hands: the left root and the right position together). One key off
// is a miss and says which way the hand was wrong. Steps, tempo rule and unlock as By feel (tempoNext in feel.js), with
// the move time (two beats) as the unit. Pure: no DOM, no clock.
//   data.shift = { open: steps open (1..5), steps: { [i]: { bpm, n, hist: [median ms] } } }

import { tempoStep, startBpm, cleanFell } from './feel.js';

export const SHIFT = { START: 30, GOAL: 40, PRACTICED: 60, MAX: 120, MOVES: 16, HIST: 8, SLIP: 1, BEATS: 2, WINDOW: 250, NEW_BACK: 20, NEW_MAX: 60, SPLIT: 56 };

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
const least = (a, f) => { const lo = Math.min(...a.map(f)); return a.filter((x) => f(x) === lo); };
// One round of moves. Never the same target twice in a row.
//   Three places (steps 1, 2 and 5): never A B A B (after a move there and back the third place comes), and of the two
//   moves open from a place one that this round used two times more than the other waits, so all six moves come up
//   in every round (2026-12-11: a random pick among the two other places gave long stretches of two places in turn
//   and rounds without one of the moves). Not "always the least used move": that left under 400 different rounds.
//   Bass: from octave 3 to octave 2 of the same note and back, then on to the note this round had least.
//   Roots: always another note, the key this round had least.
export function shiftRound(step, rnd = Math.random, n = SHIFT.MOVES) {
  const s = SHIFT_STEPS[step], all = s.targets(), out = [];
  const seen = new Map(), moves = new Map(), pc = (x) => x.keys[0] % 12;
  const had = (x) => seen.get(x) || 0, noteHad = (x) => all.filter((y) => pc(y) === pc(x)).reduce((a, y) => a + had(y), 0);
  let prev = null;
  while (out.length < n) {
    let c;
    if (!prev) c = all;
    else if (s.key === 'bass') {
      const other = all.find((x) => pc(x) === pc(prev) && x !== prev), twice = out.length >= 2 && pc(out[out.length - 2]) === pc(prev);
      c = !twice && other ? [other] : least(all.filter((x) => pc(x) !== pc(prev)), noteHad);
    } else if (s.key === 'roots') c = least(all.filter((x) => pc(x) !== pc(prev)), had);
    else {
      c = all.filter((x) => x !== prev);
      const back = out.length >= 3 && out[out.length - 3] === prev ? c.filter((x) => x !== out[out.length - 2]) : c;
      const open = back.length ? back : c, used = (x) => moves.get(prev.id + '>' + x.id) || 0, lo = Math.min(...open.map(used));
      c = open.filter((x) => used(x) <= lo + 1);
    }
    const t = pick(c, rnd);
    if (prev) moves.set(prev.id + '>' + t.id, (moves.get(prev.id + '>' + t.id) || 0) + 1);
    seen.set(t, had(t) + 1);
    out.push(t); prev = t;
  }
  return out;
}

// What the move was, in words: "C → G · up a fifth". Thumb (or the bass key) of the two targets.
const ORD = ['', 'one key', 'a third', 'a fourth', 'a fifth', 'a sixth', 'a seventh', 'an octave'];
const whiteIx = (m) => Math.floor(m / 12) * 7 + [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][((m % 12) + 12) % 12];
const isWhite = (m) => [0, 2, 4, 5, 7, 9, 11].includes(((m % 12) + 12) % 12);
export function moveText(from, to) {
  const a = from.kind === 'both' ? from.root : from.keys[0], b = to.kind === 'both' ? to.root : to.keys[0];
  const d = whiteIx(b) - whiteIx(a), w = Math.abs(d);
  const what = w === 0 ? 'same place' : w <= 7 ? (w === 1 ? 'one key ' + (d > 0 ? 'up' : 'down') : (d > 0 ? 'up ' : 'down ') + ORD[w]) : (d > 0 ? 'up ' : 'down ') + w + ' keys';
  return from.title + ' → ' + to.title + ' · ' + what;
}

// Judge a landing: pressed = the keys that went down in the landing window (midi numbers, any order).
// Returns { ok, why: ok | narrow | wide | low | high | thumb | wrong | partial | extra, text }.
// Thumb and pinky right is a landing also when fingers between them went down too (the whole hand, or 1-3-5): the
// hand is in the place. Both hands: keys from SHIFT.SPLIT (A flat 3) up are the right hand, below it the left.
const names = (a) => a.map(pitchName).join(' ');
export function judgeLanding(target, pressed) {
  const p = [...new Set(pressed)].sort((a, b) => a - b), k = target.keys;
  const has = (m) => p.includes(m);
  if (target.kind === 'bass') {
    if (p.length === 1 && p[0] === k[0]) return { ok: true, why: 'ok', text: '' };
    const m = p[0];
    if (p.length === 1 && m % 12 === k[0] % 12) return { ok: false, why: m < k[0] ? 'low' : 'high', text: `You played ${pitchName(m)}: ${pitchName(k[0])} is an octave ${m < k[0] ? 'up' : 'down'}` };
    if (has(k[0])) return { ok: false, why: 'extra', text: `${pitchName(k[0])} right, but ${names(p.filter((x) => x !== k[0]))} went down with it: one key only` };
    return { ok: false, why: 'wrong', text: `You played ${names(p)} · ${pitchName(k[0])} is the key` };
  }
  const th = target.thumb, pk = target.pinky, both = target.kind === 'both';
  const rh = both ? p.filter((m) => m >= SHIFT.SPLIT) : p, lh = both ? p.filter((m) => m < SHIFT.SPLIT) : [];
  const out = rh.filter((m) => m < th || m > pk); // right-hand keys outside the position
  if (k.every(has) && !out.length && (!both || lh.length === 1)) return { ok: true, why: 'ok', text: '' };
  if (both && !lh.includes(target.root)) return { ok: false, why: 'wrong', text: lh.length ? `Left hand on ${names(lh)} · the root is ${pitchName(target.root)}` : `The left hand did not land: ${pitchName(target.root)} goes with this position` };
  if (both && lh.length > 1) return { ok: false, why: 'extra', text: `Left hand: ${pitchName(target.root)} right, but ${names(lh.filter((m) => m !== target.root))} went down with it: the root only` };
  if (rh.includes(th) && rh.includes(pk)) return { ok: false, why: 'extra', text: `Thumb ${pitchName(th)} and pinky ${pitchName(pk)} right, but ${names(out)} went down too: keep the hand inside the position` };
  if (rh.includes(th)) {
    const o = rh.filter((m) => m !== th).pop(); // the highest other key = where the pinky went
    if (o !== undefined && o < pk) return { ok: false, why: 'narrow', text: `Thumb ${pitchName(th)} right, pinky on ${pitchName(o)}: the hand is ${whiteIx(pk) - whiteIx(o) === 1 && isWhite(o) ? 'one key ' : ''}too narrow, the pinky goes on ${pitchName(pk)}` };
    if (o !== undefined && o > pk) return { ok: false, why: 'wide', text: `Thumb ${pitchName(th)} right, pinky on ${pitchName(o)}: the hand is ${whiteIx(o) - whiteIx(pk) === 1 && isWhite(o) ? 'one key ' : ''}too wide, the pinky goes on ${pitchName(pk)}` };
    return { ok: false, why: 'partial', text: `Only the thumb landed: the pinky goes on ${pitchName(pk)} together with it` };
  }
  if (rh.includes(pk)) {
    const o = rh.find((m) => m !== pk);
    return { ok: false, why: 'thumb', text: o !== undefined ? `Pinky ${pitchName(pk)} right, thumb on ${pitchName(o)}: the thumb goes on ${pitchName(th)}` : `Only the pinky landed: the thumb goes on ${pitchName(th)} together with it` };
  }
  if (rh.length >= 2) {
    const lo = rh[0], d = lo - th;
    if (d && Math.abs(d) <= 2) return { ok: false, why: d < 0 ? 'low' : 'high', text: `The hand landed on ${names(rh)}: one key too ${d < 0 ? 'low' : 'high'}, the thumb goes on ${pitchName(th)}` };
  }
  if (!rh.length) return { ok: false, why: 'partial', text: `The right hand did not land: thumb ${pitchName(th)}, pinky ${pitchName(pk)}` };
  return { ok: false, why: 'wrong', text: `You played ${names(rh)} · thumb ${pitchName(th)}, pinky ${pitchName(pk)}` };
}

const fresh = () => ({ open: 1, steps: {} });
export function shiftLadder(shift) { return shift && shift.open ? shift : fresh(); }
export const shiftStep = (lad, i) => lad.steps[i] || { bpm: startBpm(lad.steps[i - 1], SHIFT), n: 0, hist: [] };
export const shiftStatus = (lad, i) => (i < lad.open - 1 ? 'done' : i === lad.open - 1 ? 'now' : 'lock');
export const moveMs = (bpm) => (60000 / bpm) * SHIFT.BEATS;

// Store a finished round. res = [{ ok, ms, from, to, why }]. Returns { miss, hits, med, bpm, up, why, moveMs, unlock, hist, slow }.
export function shiftFinish(data, step, bpm, res, complete = true) {
  const lad = data.shift && data.shift.open ? data.shift : (data.shift = fresh());
  const st = { ...shiftStep(lad, step) };
  const ok = res.filter((r) => r.ok), miss = res.length - ok.length, med = median(ok.map((r) => r.ms)), hist = st.hist.slice();
  const full = complete && res.length > 0, mm = moveMs(bpm);
  const t = tempoStep(st, Math.max(bpm, SHIFT.START), miss, med, mm, { complete: full, min: SHIFT.START, max: SHIFT.MAX });
  let unlock = null;
  if (full && miss <= SHIFT.SLIP && bpm >= SHIFT.GOAL && step === lad.open - 1 && lad.open < SHIFT_STEPS.length) { lad.open++; unlock = step + 1; }
  st.bpm = t.up; st.n = (st.n || 0) + 1;
  st.hist = med ? [...hist, Math.round(med)].slice(-SHIFT.HIST) : hist;
  lad.steps[step] = st;
  // the moves grouped: slowest first (median of landed moves; a move never landed goes first)
  const by = new Map();
  for (const r of res) { const k = r.move || '?'; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  const slow = [...by.entries()].map(([move, rs]) => ({ move, n: rs.length, ok: rs.filter((r) => r.ok).length, med: median(rs.filter((r) => r.ok).map((r) => r.ms)), whys: rs.filter((r) => !r.ok).map((r) => r.why) }))
    .sort((a, b) => (a.ok / a.n) - (b.ok / b.n) || isStart(a) - isStart(b) || b.med - a.med);
  // which row is the slowest of the moves that landed (the list starts with the moves that missed, whatever their time).
  // The first landing of a round ("Start · C5") is no move, the hand comes from anywhere: it is never the slowest move
  // and, when it landed, stands last.
  const moved = slow.filter((x) => x.med && !isStart(x)), top = moved.reduce((a, x) => (x.med > (a ? a.med : 0) ? x : a), null);
  if (top && moved.length > 1) top.slowest = true;
  return { miss, hits: ok.length, med, bpm, up: t.up, why: t.why, to: t.to, moveMs: mm, unlock, hist, slow, off: res.filter((r) => ['narrow', 'wide', 'low', 'high', 'thumb'].includes(r.why)).length };
}

// One entry per finished round for data.log (skills.js: n = moves, ok = hits, bpm).
export const shiftEntry = ({ step, bpm, res, now }) => ({ t: now, kind: 'drill', key: 'shift:' + SHIFT_STEPS[step].key, mode: 'shift', step, bpm, n: res.length, ok: res.filter((r) => r.ok).length, miss: res.filter((r) => !r.ok).length, med: Math.round(median(res.filter((r) => r.ok).map((r) => r.ms))) || 0 });

// Backup and merge: numbers only; the higher open step wins, per step the one with more rounds.
export function cleanShift(o) {
  if (!o || typeof o !== 'object') return null;
  const lad = { open: Math.max(1, Math.min(SHIFT_STEPS.length, Math.floor(+o.open) || 1)), steps: {} };
  for (const [i, s] of Object.entries(o.steps || {})) {
    if (!/^\d$/.test(i) || +i >= SHIFT_STEPS.length || !s || typeof s !== 'object') continue;
    lad.steps[i] = { bpm: Math.max(SHIFT.START, Math.min(SHIFT.MAX, Math.round(+s.bpm) || SHIFT.START)), n: Math.max(0, Math.floor(+s.n) || 0), hist: (Array.isArray(s.hist) ? s.hist : []).filter((x) => Number.isFinite(x) && x > 0).slice(-SHIFT.HIST), ...cleanFell(s.fell) };
  }
  return lad;
}

// Restore on another device: the higher open step wins, per step the one with more rounds (as mergeFeel).
export function mergeShift(a, b) {
  const x = cleanShift(a), y = cleanShift(b);
  if (!x || !y) return x || y;
  const steps = {};
  for (const i of new Set([...Object.keys(x.steps), ...Object.keys(y.steps)])) { const p = x.steps[i], q = y.steps[i]; steps[i] = !p ? q : !q ? p : q.n > p.n ? q : p; }
  return { open: Math.max(x.open, y.open), steps };
}

const isStart = (x) => (/^Start\b/.test(x.move) ? 1 : 0);
function median(a) {
  if (!a.length) return 0;
  const b = [...a].sort((x, y) => x - y), m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
