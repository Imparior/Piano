// Moves (0.24.0, plan "Keyboard without looking", approved 2026-12-11): Notes › By feel › Task Moves. Each note is a step,
// a skip or a jump from the note before ("↑ third from E4"), so the hand travels by feel from where it is. Step 5 shows
// four names at once (Groups of four), played one per beat. White keys only. Judging, pause and the tempo rule are the
// By feel ones (feel.js tempoStep, startBpm). Pure: no DOM, no clock.
//   data.feel.Moves = { open: steps open (1..5), steps: { [i]: { bpm, n, hist: [median ms], fell? } } }
//   log: one entry per finished round { kind: 'drill', key: 'moves:<step key>', mode: 'moves', step, bpm, n, ok, miss, med }
//        (n = notes asked first time and ok = those found; groups: n = groups, ok = clean groups) — skills.js reads it.
// Variety rules (Viktor 2026-12-10/11: no round of one identical item, no A B A B, no predictable order):
//   steps 2 to 5: never A B A (a move straight back), never the same move three times in a row; every size and both
//   directions about equally often in a round (a bag); the hand turns at the edge of the step's range.
//   step 1 (steps only): every turn is an A B A, so the hand walks 2 or 3 keys one way, then turns: never A B A B.
// A missed move comes back two or more notes later (the same size and direction from wherever the hand is then); the next
// move always counts from the note that was asked, not from a wrong key. A wrong key in a group ends the group; the same
// four notes come back after another group.

import { tempoStep, startBpm, cleanLadder, FEEL } from './feel.js';

export const MOVE = { START: 30, MIN: FEEL.MIN, GOAL: 40, PRACTICED: 60, MAX: 120, ROUND: 20, GROUPS: 5, GROUP: 4, EXTRA: 10, GEXTRA: 3, HIST: 8, SLIP: 1, NEW_BACK: 20, NEW_MAX: 60, UNDER: 1000, FAST: 1200 };

// key = the drill key in data.log (skills.js: kb.moves.step, kb.moves.skip, kb.moves.wide, kb.groups)
export const MOVE_STEPS = [
  { t: 'Right hand · steps', text: 'The next key up or down · C4–C5', key: 'step', hand: 'r', lo: 60, hi: 72, sizes: [1] },
  { t: 'Right hand · steps and skips', text: 'Plus a third: over one key · C4–G5', key: 'skip', hand: 'r', lo: 60, hi: 79, sizes: [1, 2] },
  { t: 'Right hand · up to a fifth', text: 'Plus fourths and fifths · C4–C6', key: 'wide', hand: 'r', lo: 60, hi: 84, sizes: [1, 2, 3, 4] },
  { t: 'Left hand · up to a fifth', text: 'The same moves for the left hand · C2–B3', key: 'wideL', hand: 'l', lo: 36, hi: 59, sizes: [1, 2, 3, 4] },
  { t: 'Groups of four', text: 'Four names at once, played one per beat · right hand', key: 'groups', hand: 'r', lo: 60, hi: 79, sizes: [1, 2], group: true },
];
export const SIZE_WORD = ['', 'step', 'third', 'fourth', 'fifth'];

const WPC = [0, 2, 4, 5, 7, 9, 11];
export const whiteIx = (m) => Math.floor(m / 12) * 7 + WPC.indexOf(((m % 12) + 12) % 12);
export const whiteMidi = (w) => Math.floor(w / 7) * 12 + WPC[((w % 7) + 7) % 7];
const pick = (a, rnd) => a[Math.floor(rnd() * a.length) % a.length];
const same = (a, b) => a && b && a.s === b.s && a.d === b.d;

// "↑ third" / "↓ step" of a move { s, d }
export const moveWord = (mv) => (mv ? (mv.d > 0 ? '↑ ' : '↓ ') + SIZE_WORD[mv.s] : '');
// "a third up"
export const moveSay = (mv) => (mv.s === 1 ? 'a step ' : 'a ' + SIZE_WORD[mv.s] + ' ') + (mv.d > 0 ? 'up' : 'down');

// The generator of a round: G = moveGen(step); moveNext(G) gives { m, from, mv, again } one note at a time.
export function moveGen(step) {
  const s = MOVE_STEPS[step];
  return { step, lo: whiteIx(s.lo), hi: whiteIx(s.hi), sizes: s.sizes, last: null, hist: [], bag: [], redo: [], n: 0, run: 0, runLen: 0 };
}
const allMoves = (G) => G.sizes.flatMap((s) => [{ s, d: 1 }, { s, d: -1 }]);
const fits = (G, w, mv) => w + mv.s * mv.d >= G.lo && w + mv.s * mv.d <= G.hi;

// The next move from white index w. hist = moves so far in this line (newest last).
function chooseMove(G, w, hist, rnd, useRedo = true) {
  const last = hist[hist.length - 1], last2 = hist[hist.length - 2];
  if (G.sizes.length === 1) {
    // steps only: keep the direction for 2 or 3 keys, then turn; at an edge turn
    let d = last ? last.d : (w - G.lo < G.hi - w ? 1 : -1);
    if (last && G.run >= G.runLen) d = -d;
    if (!fits(G, w, { s: 1, d })) d = -d;
    if (!last || d !== last.d) { G.run = 0; G.runLen = 2 + (rnd() < 0.5 ? 0 : 1); }
    G.run++;
    return { s: 1, d };
  }
  const legal = allMoves(G).filter((mv) => fits(G, w, mv));
  let ok = legal.filter((mv) => !(last && mv.s === last.s && mv.d === -last.d) && !(same(last, mv) && same(last2, mv)));
  if (!ok.length) ok = legal.filter((mv) => !(last && mv.s === last.s && mv.d === -last.d));
  if (!ok.length) ok = legal;
  const due = useRedo && G.redo.find((r) => r.due <= G.n && ok.some((mv) => same(mv, r.mv)));
  if (due) { G.redo.splice(G.redo.indexOf(due), 1); return { ...due.mv, again: true }; }
  if (!G.bag.length || !G.bag.some((b) => ok.some((mv) => same(mv, b)))) {
    // refill: the moves still in the bag stay, a full set goes on top (so a move the range kept out comes later)
    G.bag = [...G.bag, ...allMoves(G)];
  }
  const inBag = ok.filter((mv) => G.bag.some((b) => same(b, mv)));
  const mv = pick(inBag.length ? inBag : ok, rnd);
  const bi = G.bag.findIndex((b) => same(b, mv));
  if (bi >= 0) G.bag.splice(bi, 1);
  return mv;
}

// The first note of a line: a random white key of the range, away from the edges where it can.
function startNote(G, rnd, avoid) {
  const span = G.hi - G.lo, inner = span > 6 ? [G.lo + 1, G.hi - 1] : [G.lo, G.hi];
  let w, t = 0;
  do { w = inner[0] + Math.floor(rnd() * (inner[1] - inner[0] + 1)); } while (++t < 20 && avoid != null && whiteMidi(w) === avoid);
  return w;
}

export function moveNext(G, rnd = Math.random) {
  if (G.last == null) { const w = startNote(G, rnd); G.last = w; G.n++; return { m: whiteMidi(w), from: null, mv: null }; }
  const mv = chooseMove(G, G.last, G.hist, rnd), from = whiteMidi(G.last);
  G.last += mv.s * mv.d; G.n++;
  G.hist = [...G.hist, { s: mv.s, d: mv.d }].slice(-3);
  return { m: whiteMidi(G.last), from, mv: { s: mv.s, d: mv.d }, again: !!mv.again };
}
// A missed move comes back: the same size and direction, at least two notes later.
export function moveMissed(G, mv) { if (mv) G.redo.push({ mv: { s: mv.s, d: mv.d }, due: G.n + 2 }); }

// Groups of four: a start note and three moves; the next group starts somewhere else. A missed group comes back as it
// was after one other group (G.gredo).
export function groupNext(G, rnd = Math.random) {
  const due = (G.gredo || []).find((r) => r.due <= G.n);
  if (due) { G.gredo.splice(G.gredo.indexOf(due), 1); G.n++; G.lastG = due.g; return { ...due.g, again: true }; }
  const prevEnd = G.lastG ? G.lastG.notes[G.lastG.notes.length - 1] : null, prevStart = G.lastG ? G.lastG.notes[0] : null;
  let w = startNote(G, rnd, prevEnd), t = 0;
  while (++t < 20 && whiteMidi(w) === prevStart) w = startNote(G, rnd, prevEnd);
  const notes = [whiteMidi(w)], mvs = [null], hist = [];
  G.run = 0;
  for (let k = 1; k < MOVE.GROUP; k++) {
    const mv = chooseMove(G, w, hist, rnd, false);
    w += mv.s * mv.d; hist.push({ s: mv.s, d: mv.d });
    notes.push(whiteMidi(w)); mvs.push({ s: mv.s, d: mv.d });
  }
  G.n++;
  const g = { notes, mvs };
  G.lastG = g;
  return g;
}
export function groupMissed(G, g) { (G.gredo || (G.gredo = [])).push({ g: { notes: g.notes, mvs: g.mvs }, due: G.n + 1 }); }

// A round with more misses than right answers steps back 10, not 5 (2026-12-11, blind drills check: a learner who could not
// follow the start tempo crawled down 5 a round through 0/30, 1/30, 1/30 ...). Used by Moves and Chords by feel.
export const LOST = { SHARE: 0.5, DOWN: 10 };
export function lostRound(t, bpm, miss, n, min) {
  if (t.why !== 'down' || !n || miss / n <= LOST.SHARE) return t;
  return { ...t, up: Math.max(min, Math.min(t.up, bpm - LOST.DOWN)), lost: true };
}

// ---------- ladder ----------
const fresh = () => ({ open: 1, steps: {} });
export function moveLadder(feel) { const l = (feel || {}).Moves; return l && l.open ? l : fresh(); }
// Step 1 never played starts 20 below By feel step 1 (White), like a new By feel step; later steps 20 below the step before.
export const moveStep = (lad, i, feel) => lad.steps[i] || { bpm: startBpm(i ? lad.steps[i - 1] : ((feel || {}).White || {}).steps ? feel.White.steps[0] : null, MOVE), n: 0, hist: [] };
export const moveStatus = (lad, i) => (i < lad.open - 1 ? 'done' : i === lad.open - 1 ? 'now' : 'lock');

// Store a finished round. res: moves [{ ok, ms, late, again }] or groups [{ ok, nms: [ms of the notes found], again }].
// Returns { clean, miss, med, fast, bpm, up, why, to, beatMs, unlock, hist, n, ok }. Changes data.feel.Moves.
export function movesFinish(data, step, bpm, res, complete = true) {
  const feel = data.feel || (data.feel = {});
  const lad = feel.Moves && feel.Moves.open ? feel.Moves : (feel.Moves = fresh());
  const st = { ...moveStep(lad, step, feel) }, grp = !!MOVE_STEPS[step].group;
  const okMs = grp ? res.flatMap((r) => r.nms || []) : res.filter((r) => r.ok).map((r) => r.ms);
  const full = complete && res.length > 0, miss = res.filter((r) => !r.ok).length;
  const med = median(okMs), hist = st.hist.slice(), beatMs = 60000 / bpm;
  const t = lostRound(tempoStep(st, Math.max(bpm, MOVE.MIN), miss, med, beatMs, { complete: full, min: MOVE.MIN, max: MOVE.MAX }), bpm, miss, res.length, MOVE.MIN);
  let unlock = null;
  if (full && miss <= MOVE.SLIP && bpm >= MOVE.GOAL && step === lad.open - 1 && lad.open < MOVE_STEPS.length) { lad.open++; unlock = step + 1; }
  st.bpm = t.up; st.n = (st.n || 0) + 1;
  st.hist = med ? [...hist, Math.round(med)].slice(-MOVE.HIST) : hist;
  lad.steps[step] = st;
  const own = res.filter((r) => !r.again);
  return { clean: full && !miss, miss, med, fast: okMs.filter((x) => x < MOVE.UNDER).length, bpm, up: t.up, why: t.why, to: t.to, beatMs, unlock, hist, n: own.length, ok: own.filter((r) => r.ok).length };
}

// One log entry per finished round (skills.js reads n, ok, bpm). Counted: what was asked the first time.
export const movesEntry = ({ step, bpm, res, now }) => {
  const own = res.filter((r) => !r.again), grp = !!MOVE_STEPS[step].group;
  const okMs = grp ? res.flatMap((r) => r.nms || []) : res.filter((r) => r.ok).map((r) => r.ms);
  return { t: now, kind: 'drill', key: 'moves:' + MOVE_STEPS[step].key, mode: 'moves', step, bpm, n: own.length, ok: own.filter((r) => r.ok).length, miss: res.filter((r) => !r.ok).length, med: Math.round(median(okMs)) || 0 };
};

// Moves grouped for the result: slowest first, a move with a miss before any clean one. res items carry mv.
export function moveGroups(res) {
  const by = new Map();
  for (const r of res) { if (!r.mv) continue; const k = (r.mv.d > 0 ? 'up' : 'down') + ':' + r.mv.s; if (!by.has(k)) by.set(k, { mv: r.mv, rs: [] }); by.get(k).rs.push(r); }
  return [...by.values()].map(({ mv, rs }) => ({ mv, n: rs.length, ok: rs.filter((r) => r.ok).length, med: median(rs.filter((r) => r.ok).map((r) => r.ms)), miss: rs.filter((r) => !r.ok).map((r) => r) }))
    .sort((a, b) => (a.ok / a.n) - (b.ok / b.n) || b.med - a.med);
}

// Backup and merge: feel.js cleanFeel / mergeFeel carry data.feel.Moves (cleanLadder with MOVE_STEPS.length steps).
export const cleanMoves = (l) => cleanLadder(l, MOVE_STEPS.length);

function median(a) {
  if (!a.length) return 0;
  const b = [...a].sort((x, y) => x - y), m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
