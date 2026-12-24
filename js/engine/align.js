// Score following without a clock (Flow, stage F1; plan in docs/CODEMAP.md "Flow timing engine"). Pure: no DOM, no clock.
// Matches what he played to what is written by ORDER and PITCH, with time only as a tie breaker, so any tempo, a wrong
// key, a skipped bar or going back to play a bar again still lands on the right place. Two users of the same costs:
//   align()           the whole run at once; every result comes from this one
//   createFollower()  live, key by key, for the cursor while he plays
//
// 1. Written onsets: notes written together (hands, chords) are one onset.
// 2. Struck groups: keys within max(groupMin ms, group x beat) are one struck chord.
// 3. A bounded DP matches struck groups (j) to written onsets (i). Costs: a missed onset `miss`, an extra group `extra`,
//    wrong pitches up to 1.5 x `pitch`, a gap whose length is off the tempo up to `time` x `timeCap`, going back `back`
//    (at most `backBeats` beats), so bars that look alike cannot pull the place away.
// 4. He may start at any bar of the range: when the first two struck groups do not fit the range's own start, a bar
//    where they do fit costs nothing to start from.

export const ALIGN = {
  groupMin: 60, group: 0.1, // one struck chord (as rjudge.js)
  miss: 1, extra: 0.8, pitch: 0.6, time: 0.5, timeCap: 1.2, look: 8, back: 1.6, backBeats: 6,
  // With a click (Guided, 0.83.0): a jump forward that lands on the click and takes the written time was a silence he
  // counted through, not a slip of the matching: each onset left out costs `clickMiss`, and the jump may be longer than `look`.
  clickMiss: 0.1, clickOn: 0.3,
  tail: 2, // after a free start at a later bar, at most this many unplayed onsets count against an end place
  startBias: 1e-3, // among equal start places the earliest
};
const EPS = 1e-6;

// Notes written together -> one onset. -> [{ t (beats), ns: [notes] }] by time.
export function writtenOnsets(notes) {
  const by = new Map();
  for (const n of notes) {
    const k = Math.round(n.t * 48);
    if (!by.has(k)) by.set(k, { t: k / 48, ns: [] });
    by.get(k).ns.push(n);
  }
  return [...by.values()].sort((a, b) => a.t - b.t);
}

// keys [{ t (ms), m }] -> struck groups [{ t (ms of the first key), keys }] for a beat of beatMs.
export function struck(keys, beatMs, c = ALIGN) {
  const g = Math.max(c.groupMin, c.group * beatMs), K = [];
  for (const x of [...keys].sort((a, b) => a.t - b.t)) {
    const k = K[K.length - 1];
    if (k && x.t - k.t <= g) k.keys.push(x);
    else K.push({ t: x.t, keys: [x] });
  }
  return K;
}

// Median of [value, weight] pairs.
export function weightedMedian(xs) {
  const s = xs.filter((x) => x[1] > 0).sort((a, b) => a[0] - b[0]), total = s.reduce((a, x) => a + x[1], 0);
  let c = 0;
  for (const [v, w] of s) { c += w; if (c >= total / 2 - 1e-9) return v; }
  return null;
}

// His own tempo, robust on one side: pauses only make gaps longer, so gaps over 1.35 x the median (and, for a slip of the
// matching, under 0.55 x) are left out and the median is taken again until it stands. A pause therefore never slows the
// measured tempo. gaps: [{ db (written beats), dt (played ms) }] -> ms per beat, or null.
export function pulse(gaps) {
  const g = gaps.filter((x) => x.db > EPS && x.dt > 0).map((x) => [x.dt / x.db, x.db]);
  if (!g.length) return null;
  let p = weightedMedian(g);
  for (let k = 0; k < 6; k++) {
    const q = weightedMedian(g.filter((x) => x[0] <= 1.35 * p && x[0] >= 0.55 * p));
    if (q == null || Math.abs(q - p) < 0.5) break;
    p = q;
  }
  return p;
}

const pitches = (W) => W.map((w) => new Set(w.ns.map((x) => x.m)));

// The onsets that open a bar (all of them when the bars are not given).
function barHeads(W, bars) {
  if (!bars || !bars.length) return null;
  const bar = (t) => { let k = 0; while (k + 1 < bars.length && bars[k + 1].t <= t + EPS) k++; return k; };
  return new Set(W.map((w, i) => i).filter((i) => !i || bar(W[i].t) !== bar(W[i - 1].t)));
}

// The cost of starting the run at onset i, for every i. From an onset the ones before are missed, except: the first two
// struck groups do not fit the start of the range but do fit a later bar (consecutive onsets, or one rolled chord and
// the next). Such a bar is free. -> { cost, free (some later bar is) }
function startCosts(want, K, c, heads) {
  const n = want.length, got = K.slice(0, 3).map((k) => k.keys.map((x) => x.m));
  const fits = (i, j) => i < n && got[j].every((m) => want[i].has(m));
  const match = (i) => {
    if (got.length < 2 || !fits(i, 0)) return false;
    if (fits(i + 1, 1)) return true;
    return fits(i, 1) && got[1].every((m) => !got[0].includes(m)) && (got.length === 2 || fits(i + 1, 2));
  };
  const cost = new Float64Array(n), atStart = n > 0 && match(0);
  let free = false;
  for (let i = 1; i < n; i++) {
    const before = cost[i - 1] + c.miss + 1e-6, here = !atStart && (!heads || heads.has(i)) && match(i);
    cost[i] = here ? Math.min(before, i * c.startBias) : before;
    free = free || here;
  }
  return { cost, free };
}

// Written onsets W, struck groups K -> the path [[i, j], ...] in played order; unmatched j are extra keys. i may step back
// at most backBeats (he went back and played it again). beatMs null: pitches only (first pass, before a tempo is known).
// click: { at(beat) -> ms on the keys' clock, beat(beat) -> ms per beat } when one sounded.
export function align(W, K, beatMs, c = ALIGN, bars = null, click = null) {
  const n = W.length, m = K.length;
  if (!n || !m) return [];
  const want = pitches(W), got = K.map((k) => new Set(k.keys.map((x) => x.m)));
  const pc = (i, j) => {
    let s = 0;
    for (const p of want[i]) if (got[j].has(p)) s++;
    return s ? c.pitch * (1 - s / Math.max(want[i].size, got[j].size)) : c.pitch * 1.5;
  };
  const { cost: start, free } = startCosts(want, K, c, barHeads(W, bars));
  const off = click ? (i, j) => Math.abs(K[j].t - click.at(W[i].t)) / click.beat(W[i].t) : null;
  const tail = free ? c.tail : n; // with a free later start, a repeat further on must not win by ending later
  const M = Array.from({ length: m }, () => new Float64Array(n)), B = Array.from({ length: m }, () => new Int32Array(n).fill(-1));
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const p = pc(i, j);
    let best = start[i] + j * c.extra + p, from = -1;
    const onClick = !!off && off(i, j) <= c.clickOn;
    for (let pj = Math.max(0, j - c.look); pj < j; pj++) {
      const skip = (j - pj - 1) * c.extra;
      for (let pi = Math.max(0, i - (onClick ? n : c.look)); pi < n; pi++) {
        if (pi >= i && W[pi].t - W[i].t > c.backBeats) break;
        const fwd = pi < i;
        const late = fwd && beatMs ? c.time * Math.min(c.timeCap, Math.max(0, Math.abs((K[j].t - K[pj].t) / beatMs - (W[i].t - W[pi].t)) - 0.25)) : 0;
        const counted = onClick && i - pi > 2 && Math.abs(K[j].t - K[pj].t - (click.at(W[i].t) - click.at(W[pi].t))) <= c.clickOn * click.beat(W[i].t);
        if (i - pi > c.look && !counted) continue;
        const v = M[pj][pi] + skip + p + (fwd ? (i - pi - 1) * (counted ? c.clickMiss : c.miss) : c.back) + late;
        if (v < best - 1e-9) { best = v; from = pj * n + pi; }
      }
    }
    M[j][i] = best;
    B[j][i] = from;
  }
  let end = 0, cost = Infinity;
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const v = M[j][i] + Math.min(tail, n - 1 - i) * c.miss * 0.5 + (m - 1 - j) * c.extra;
    if (v < cost) { cost = v; end = j * n + i; }
  }
  const path = [];
  for (let p = end; p >= 0;) {
    const j = Math.floor(p / n), i = p % n;
    path.push([i, j]);
    p = B[j][i];
  }
  return path.reverse();
}

// Live following: the same costs, one column per struck group, a window of `win` onsets around where he is (the first
// `open` groups look at the whole range: he may start anywhere). press(midi, ms) after every note-on returns
// { i (onset index), t (its beat), done (the last written onset), beat (ms per beat now) }.
export function createFollower(notes, { bm = 700, bars = null, rules: c = ALIGN, win = 12, open = 6 } = {}) {
  const W = writtenOnsets(notes), n = W.length, want = pitches(W), heads = barHeads(W, bars), KEEP = 64;
  const K = [], M = [], B = [];
  let pos = -1, beat = bm, start = null;
  const pc = (i, g) => { // a chord still arriving costs less than a wrong one
    let s = 0;
    for (const p of want[i]) if (g.has(p)) s++;
    return s ? c.pitch * 0.5 * (1 - s / want[i].size) + (g.size > s ? c.pitch * 0.5 * (1 - s / g.size) : 0) : c.pitch * 1.5;
  };
  function column(j) {
    const row = new Float64Array(n).fill(Infinity), back = new Int32Array(n).fill(-1), g = new Set(K[j].keys);
    const all = j < open || pos < 0;
    const lo = all ? 0 : Math.max(0, pos - win), hi = all ? n - 1 : Math.min(n - 1, pos + win);
    for (let i = lo; i <= hi; i++) {
      const p = pc(i, g);
      let best = start[i] + j * c.extra + p, from = -1;
      for (let pj = Math.max(0, j - c.look); pj < j; pj++) {
        const skip = (j - pj - 1) * c.extra;
        for (let pi = Math.max(0, i - c.look); pi <= hi; pi++) {
          if (pi >= i && W[pi].t - W[i].t > c.backBeats) break;
          const fwd = pi < i;
          const late = fwd ? c.time * Math.min(c.timeCap, Math.max(0, Math.abs((K[j].t - K[pj].t) / beat - (W[i].t - W[pi].t)) - 0.25)) : 0;
          const v = M[pj][pi] + skip + p + (fwd ? (i - pi - 1) * c.miss : c.back) + late;
          if (v < best - 1e-9) { best = v; from = pj * n + pi; }
        }
      }
      row[i] = best;
      back[i] = from;
    }
    M[j] = row;
    B[j] = back;
  }
  function tempo(j, at) { // his tempo from the last dozen neighbouring matches of the current path
    const path = [];
    for (let x = j * n + at; x >= 0 && path.length < 24;) {
      const pj = Math.floor(x / n), i = x % n;
      if (!B[pj]) break;
      path.push([i, pj]);
      x = B[pj][i];
    }
    path.reverse();
    const q = [];
    for (let k = 1; k < path.length; k++) {
      const [a, ja] = path[k - 1], [b, jb] = path[k];
      if (b === a + 1) q.push({ db: W[b].t - W[a].t, dt: K[jb].t - K[ja].t });
    }
    return pulse(q.slice(-12));
  }
  return {
    press(m, t) {
      if (!n) return { i: -1, t: null, done: false, beat };
      const g = K[K.length - 1];
      if (g && t - g.t <= Math.max(c.groupMin, c.group * beat)) g.keys.push(m);
      else K.push({ t, keys: [m] });
      const j = K.length - 1;
      if (j < open) { // the start place is still open: read the first groups again
        start = startCosts(want, K.map((k) => ({ keys: k.keys.map((x) => ({ m: x })) })), c, heads).cost;
        for (let x = 0; x <= j; x++) column(x);
      } else column(j);
      let best = Infinity, at = Math.max(0, pos);
      for (let i = 0; i < n; i++) for (let pj = Math.max(0, j - 3); pj <= j; pj++) {
        const v = M[pj][i] + (j - pj) * c.extra;
        if (v < best - 1e-9) { best = v; at = i; }
      }
      pos = at;
      if (j % 4 === 3 && isFinite(M[j][at])) beat = tempo(j, at) || beat;
      if (j >= KEEP) { delete M[j - KEEP]; delete B[j - KEEP]; delete K[j - KEEP]; }
      return { i: pos, t: W[pos].t, done: pos === n - 1, beat };
    },
  };
}
