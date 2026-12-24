// One Free Flow pass (stage F3): he plays, the score follows, nothing waits. Pure: no DOM, no clock; the app gives every
// key and a tick with its time. The place on the sheet comes from the live follower, the result only from the analysis of
// the whole pass (flow.js), so a wrong guess on the way costs nothing.
//
//   const p = createPass({ notes, bars, from, to, bm })     notes = the written notes of bars [from, to)
//   p.press(m, t, vel) -> { at, new, end? }   at = onset his hands are on; new = the place moved
//                                             end: 'again' | 'past' = the pass was over before this key: the key is NOT part of it
//                                             ('again' = the first notes of the passage once more, the next pass)
//   p.release(m, t) -> the key, or null
//   p.tick(t, down) -> null | 'done' | 'left'  down = how many keys are held now
//   p.result({ cut, ped, eye })                the run row fields and the analysis; null when nothing of the passage was played
//
// How a pass ends: the last written notes were struck, and then every key is up or a beat has gone by. Last notes missed
// (another key instead, then nothing for two beats) end it too, and so does a silence when the whole pass, matched again,
// ends on the last notes. No key for IDLE ms = he left it.
import { align, createFollower, struck, writtenOnsets } from './align.js';
import { analyse, FLOW } from './flow.js';

export const FLOW_RUN = {
  idle: 20000,     // no key for so long: the pass is over, stored as left
  upMs: 250,       // after the last notes: all keys up and this long since the last one
  tailMin: 500,    // or a beat, at least this (a chord whose keys come one by one)
  missedLast: 2500, // another key in place of the last notes, then silence (or two beats, the longer one)
  wholeMax: 200,   // the whole pass is matched again in a silence only for passages of up to so many onsets
  minOnsets: 2,    // fewer matched onsets are a brushed key, not a pass
};

export function createPass({ notes, bars, from, to, bm = 700 }) {
  const W = writtenOnsets(notes), n = W.length, want = W.map((w) => new Set(w.ns.map((x) => x.m)));
  const F = createFollower(notes, { bars, bm }), keys = [], down = new Map();
  let t0 = null, at = -1, reach = -1, beat = bm, done = false, groupT = -Infinity, group = new Set(), tail = false, asked = 0;
  const lastHit = new Set(); // the notes of the last onset struck since he got there
  const gapOf = () => Math.max(FLOW.groupMin, FLOW.group * beat);

  const api = {
    W, keys,
    get t0() { return t0; },
    get at() { return at; },
    get reach() { return reach; },
    get beat() { return beat; },
    get done() { return done; },
    press(m, t, vel = 64) {
      const fresh = t - groupT > gapOf(); // a new chord, not one more key of the last one
      const fixing = done && lastHit.size < want[n - 1].size && want[n - 1].has(m); // the last chord is not whole yet: he strikes it again
      if (done && fresh && !fixing && n > 1 && want[0].has(m)) return { at, new: false, end: 'again' };
      const was = done, r = F.press(m, t);
      if (was && fresh && r.done && !fixing) return { at, new: false, end: 'past' };
      if (t0 == null) t0 = t;
      if (fresh) { groupT = t; group = new Set(); }
      group.add(m);
      if (!r.done) lastHit.clear(); else for (const x of was ? [m] : group) if (want[n - 1].has(x)) lastHit.add(x);
      const moved = r.i !== at;
      at = r.i; beat = r.beat || beat; done = r.done && lastHit.size > 0; // the follower can name the last onset on a wrong key
      reach = Math.max(reach, at);
      // on the last but one onset, and the last chord he struck belongs to neither: the last notes went wrong
      tail = !done && n > 1 && at >= n - 2 && ![...group].some((x) => want[at].has(x));
      const key = { t, m, hold: null, vel };
      keys.push(key);
      down.set(m, key);
      return { at, new: moved };
    },
    release(m, t) {
      const k = down.get(m);
      if (!k) return null;
      k.hold = Math.max(0, Math.round(t - k.t));
      down.delete(m);
      return k; // k.row = its row in the result, when that is made already
    },
    tick(t, held = 0) {
      if (!keys.length) return null;
      const idle = t - keys[keys.length - 1].t;
      if (done && idle >= Math.max(FLOW_RUN.tailMin, beat)) return 'done';
      if (done && !held && idle >= FLOW_RUN.upMs && lastHit.size >= want[n - 1].size) return 'done';
      if (!held && idle >= Math.max(FLOW_RUN.missedLast, 2 * beat)) {
        if (tail) return 'done';
        // a silence: the live place may be behind (a bar left out among bars that look alike), the whole pass knows better
        if (asked !== keys.length && n <= FLOW_RUN.wholeMax) {
          asked = keys.length;
          const path = align(W, struck(keys, beat), beat, FLOW, bars);
          if (path.length > 1 && path[path.length - 1][0] === n - 1) return 'done';
        }
      }
      return idle >= FLOW_RUN.idle ? 'left' : null;
    },
    result: (o = {}) => passResult({ W, notes, keys, bars, from, to, bm, t0, ...o }),
  };
  return api;
}

// The pass as a run row: keys [ms from the first key, midi, velocity, hold, beat, 1 right | 0 wrong or extra | 2 played
// again later (went back) | 3 a right note struck once more], lo = notes nobody played, errs = extra keys + notes missed.
// He may have started at a later bar: the row then covers the bars from there on (range from-to of the row), so the bars
// he left out are neither passed nor failed. cut = broken off: what follows the last note reached is not missed.
export function passResult({ W, notes, keys, bars, from, to, bm, t0, cut = false, ped = [], eye = [], grid = null, rules = null }) {
  if (!keys.length) return null;
  const K = keys.map((k) => ({ t: k.t - t0, m: k.m, hold: k.hold, src: k }));
  const read = (ns) => analyse({ notes: ns, keys: K, bars, setBm: bm, cut, ped, eye, grid, rules }); // grid = the click (Guided), rules = how strict
  const barOf = (t) => { let b = 0; while (b + 1 < bars.length && bars[b + 1].t <= t + 1e-6) b++; return b; };
  let r = read(notes), first = from;
  if (!r.evs.length) return null;
  if (barOf(r.from) > barOf(W[0].t)) {
    first = barOf(r.from);
    r = read(notes.filter((x) => x.t >= bars[first].t - 1e-6));
  }
  const last = new Map(r.evs.map((e) => [e.i, e])), old = new Set();
  let echoes = 0;
  for (const e of r.evs) if (last.get(e.i) !== e) for (const k of e.ks) old.add(k);
  const rows = r.marks.map(({ key, beat, kind }) => {
    // a key that is no written note stands where he was looking: at the next note he found, else at the last one
    const b = beat != null ? beat : (r.evs.find((e) => e.at >= key.t) || r.evs[r.evs.length - 1]).t;
    // a written note of that very place struck once more (he fixes a chord that did not sound) is an echo, as in Learn
    const again = kind === 0 && W.some((w) => w.t === b && w.ns.some((x) => x.m === key.m));
    if (again) echoes++;
    const row = [Math.round(key.t), key.m, key.src.vel, key.hold, b, old.has(key) ? 2 : again ? 3 : kind];
    key.src.row = row;
    return row;
  });
  // a wrong key in a chord stands for the note it missed; only the notes left without any key are `lo`
  const evAt = new Map([...last.values()].map((e) => [e.t, e])), lo = [], missed = [];
  for (const x of r.missed) {
    const e = evAt.get(x.beat), left = [...x.ms];
    missed.push(...x.ms);
    for (const k of e ? e.ks : []) {
      if (!left.length || W.find((w) => w.t === e.t).ns.some((q) => q.m === k.m)) continue;
      left.splice(left.reduce((a, m, i) => (Math.abs(m - k.m) < Math.abs(left[a] - k.m) ? i : a), 0), 1);
    }
    if (left.length) lo.push([x.beat, left, left.length]);
  }
  const step = r.reach == null ? 0 : W.filter((w) => w.t <= r.reach + 1e-6 && w.t >= r.from - 1e-6).length;
  return {
    r, rows, lo, missed: [...new Set(missed)], errs: r.n.extra - echoes + r.n.total - r.n.right,
    from: first, to, bar: barOf(r.reach ?? r.from), step, steps: W.filter((w) => w.t >= bars[first].t - 1e-6).length,
    onsets: last.size, ms: Math.round(K[K.length - 1].t),
  };
}
