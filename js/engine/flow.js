// Flow timing analysis (stage F1): how evenly and how connected a passage was played, at HIS OWN tempo. Pure: no DOM, no
// clock. Needs no metronome: score following (align.js) says which written note each key was, the rest is arithmetic on
// the times. rjudge.js / matcher.js and every status they feed stay as they are.
//
// Timing, one gap = two neighbouring matched onsets:
// 1. dt = ms between the attacks, db = their written distance in beats (rests included).
// 2. Natural tempo: pulse() over all gaps; pauses cannot slow it.
// 3. Local tempo: median of the usable gaps among the 4 on each side (at least 3, else the run's tempo).
//    exp = db x local, ex = dt - exp.
// 4. Kind: 'ok' |ex| <= max(80 ms, 15 % of a beat); 'early' / 'late' beyond it; 'pause' ex > max(200 ms, 35 % of a beat);
//    'stop' ex >= max(700 ms, 1 beat).
// 5. A late note whose next gap is as much shorter (or the other way) is one moved note, not two faults.
// 6. A wrong key in the gap = `search`, kept beside a pause. A run that waited for the right key: such gaps are 'gray'.
// 7. Key release (the silence before the next attack) is measured and reported, and never decides a kind. A key still
//    down past the attack that follows its written end counts (`unmoved`) only beyond max(150 ms, 35 % of a beat) and
//    never under the pedal. A missing note-off makes the release unknown, never guessed.
// 8. 'gray' (not judged): a missed onset on either side, under 3 judged gaps in the run, a waiting run, the eye held.
//    Going back is its own kind ('back', in `backs`); the first attack has no gap; a loop pass is its own run.
// 9. Confidence: 'good' 16+ judged gaps and 85 % of the onsets matched, 'fair' 8+ and 60 %, else 'low' (screens show
//    notes and pauses then, no percentages).
// With a click (`grid`): exp = the click's own distance between the two beats, the thresholds use the click's beat, and
// n.beatOff is the median signed distance of his attacks to the nearest click (+ = behind it). The sound delay
// calibration (grid.lat, ms) moves click times only.
//
// Numbers (each fault counts once, there is no total score):
//   notes   right / (written + extra)
//   rhythm  mean over the gaps that flowed (not pause, stop, gray): ok 1, early or late 0.5
//   cont    "no stopping": musical time / (musical time + time lost in pauses, stops and going back)
//   lines   [bar lines crossed without a pause, bar lines judged]
//   sync    share of onsets written for both hands struck within max(60 ms, 10 % of a beat); syncMs = median of
//           left minus right (+ = left hand late)
//   drift   tempo of the last third against the first (+ = faster at the end); spread = how uneven the flowing gaps are
import { ALIGN, align, struck, pulse, writtenOnsets, weightedMedian } from './align.js';
import { chordSpread, onsetGroups, pedalDownIn, perfTol } from './perform.js';
import { TIMING_DEFAULTS } from './timing.js';

export const FLOW = {
  ...ALIGN,
  v: 1,
  joinBeat: 0.25, // parts of one rolled chord
  okMin: 80, ok: 0.15,
  pauseMin: 200, pause: 0.35,
  stopMin: 700, stop: 1,
  near: 4, nearNeed: 3, gapsMin: 3,
  holdOver: 0.35, holdOverMin: 150,
  minN: 8, goodN: 16, minMatch: 0.6, goodMatch: 0.85,
  tagPlaces: 24,
  // the one recommendation
  notesAim: 0.9, rhythmAim: 0.85, syncAim: 0.8, tempoRuns: 3,
};
const EPS = 1e-6;
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const halted = (g) => g.kind === 'pause' || g.kind === 'stop';

// The click as a map beat -> ms on the keys' clock: straight lines between the given points [[beat, ms], ...] (a tempo
// change is one more point); one point needs beatMs.
function clickMap(grid) {
  if (!grid || !grid.points || !grid.points.length) return null;
  const p = [...grid.points].sort((a, b) => a[0] - b[0]), lat = grid.lat || 0;
  if (p.length < 2 && !grid.beatMs) return null;
  const seg = (b) => {
    let k = 0;
    while (k + 2 < p.length && p[k + 1][0] <= b + EPS) k++;
    return { k, ms: p.length < 2 ? grid.beatMs : (p[k + 1][1] - p[k][1]) / (p[k + 1][0] - p[k][0]) };
  };
  return {
    at: (b) => { const s = seg(b); return p[s.k][1] + (b - p[s.k][0]) * s.ms + lat; },
    beat: (b) => seg(b).ms,
  };
}

// o = {
//   notes  [{ m, t (beats), d (beats), h 'L'|'R' }] of the range asked (song.js sliceNotes / winNotes)
//   keys   [{ t (ms), m, hold (ms, null when no note-off came), vel? }]
//   bars   song.js bars(song) of the whole song (bar numbers in the result are indices into it)
//   ped    [{ t (ms), down }] on the keys' clock, when recorded
//   wait   true when the app held the run on wrong keys (matcher moveOn off, Guided first passes)
//   eye    [[fromMs, toMs], ...] when the note names / hidden notes were shown: those gaps are not judged
//   setBm  ms per beat of the set tempo, only the first guess
//   cut    the run was broken off: onsets after the last one reached are not missed
//   grid   { points: [[beat, ms]], beatMs?, lat? } the click, when one sounded
//   rules  overrides of FLOW
// }
export function analyse(o) {
  const c = { ...FLOW, ...(o.rules || {}) };
  const { notes, bars = [], ped = [], wait = false, eye = [], setBm = 700, cut = false } = o;
  const keys = (o.keys || []).filter((x) => x && Number.isFinite(x.t)).slice().sort((a, b) => a.t - b.t);
  const click = clickMap(o.grid);
  const W = writtenOnsets(notes);
  const barOf = (t) => { let b = 0; while (b + 1 < bars.length && bars[b + 1].t <= t + EPS) b++; return b; };

  // match twice: by pitch alone for a first tempo, then with it
  let K = struck(keys, setBm, c), path = align(W, K, null, c, bars, click);
  const tempoOfPath = (P) => {
    const g = [];
    for (let k = 1; k < P.length; k++) if (P[k][0] === P[k - 1][0] + 1) g.push({ db: W[P[k][0]].t - W[P[k - 1][0]].t, dt: K[P[k][1]].t - K[P[k - 1][1]].t });
    return pulse(g);
  };
  const first = tempoOfPath(path);
  K = struck(keys, first || setBm, c);
  path = align(W, K, first || setBm, c, bars, click);
  const own = tempoOfPath(path) || first, bm = own || setBm;

  // a chord struck in parts: the unmatched part joins its neighbour
  const owner = new Map(path.map(([, j]) => [j, j])), joined = new Map(), onsetOf = new Map(path.map(([i, j]) => [j, i]));
  for (let j = 0; j < K.length; j++) {
    if (owner.has(j)) continue;
    for (const q of [j - 1, j + 1]) {
      if (!owner.has(q) || Math.abs(K[q].t - K[j].t) > c.joinBeat * bm) continue;
      const to = owner.get(q), i = onsetOf.get(to), have = new Set([...K[to].keys, ...(joined.get(to) || [])].map((x) => x.m));
      if (K[j].keys.some((x) => W[i].ns.some((n) => n.m === x.m) && !have.has(x.m))) {
        joined.set(to, [...(joined.get(to) || []), ...K[j].keys]);
        owner.set(j, to);
        break;
      }
    }
  }

  const evs = path.map(([i, j]) => {
    const ks = [...K[j].keys, ...(joined.get(j) || [])], w = W[i];
    return { i, j, t: w.t, at: Math.min(...ks.map((k) => k.t)), ks, hit: w.ns.filter((n) => ks.some((k) => k.m === n.m)).length, of: w.ns.length, wrong: ks.filter((k) => !w.ns.some((n) => n.m === k.m)).length };
  });

  // gaps, in played order
  const maxEnd = [];
  W.forEach((w, i) => { maxEnd[i] = Math.max(i ? maxEnd[i - 1] : -Infinity, ...w.ns.map((n) => n.t + n.d)); });
  const gaps = [], backs = [], ends = []; // ends: each right key's written end (beat) and release (ms)
  let lastUp = -Infinity, unknownTo = -Infinity; // a key without a note-off may sound until a beat past its written end
  for (let k = 1; k < evs.length; k++) {
    const a = evs[k - 1], b = evs[k], db = b.t - a.t, dt = b.at - a.at;
    for (const x of a.ks) {
      const n = W[a.i].ns.find((w) => w.m === x.m);
      if (x.hold == null) unknownTo = Math.max(unknownTo, a.t + (n ? n.d : 0) + 1);
      else {
        lastUp = Math.max(lastUp, x.t + x.hold);
        if (n) ends.push({ end: n.t + n.d, up: x.t + x.hold });
      }
    }
    if (db <= EPS) { backs.push({ from: a.t, to: b.t, bar: barOf(b.t), lost: dt }); continue; }
    let search = false;
    for (let j = a.j + 1; j < b.j; j++) if (!owner.has(j)) search = true;
    const upAt = b.t < unknownTo || !Number.isFinite(lastUp) ? null : lastUp;
    gaps.push({
      from: a.t, to: b.t, fromBar: barOf(a.t), bar: barOf(b.t), line: barOf(a.t) !== barOf(b.t), at: b.at, db, dt,
      skipped: b.i - a.i - 1, search, a, b,
      // release: the silence between the last key let go and this attack; unknown when a note-off is missing
      gap: upAt == null ? null : Math.round(b.at - upAt), upAt,
      over: ends.filter((x) => x.end > a.t + EPS && x.end <= b.t + EPS).reduce((m, x) => Math.max(m, x.up - b.at), 0), // held past this attack
      rest: Math.max(0, b.t - maxEnd[b.i - 1]), // written silence before the attack (beats)
    });
  }

  // local tempo, expected length, kind
  const usable = (g) => !g.skipped && !g.search && g.a.hit && g.b.hit;
  for (let x = 0; x < gaps.length; x++) {
    const g = gaps[x], nb = [];
    for (const d of [-1, 1]) {
      for (let s = 1; s <= c.near && gaps[x + d * s]; s++) {
        const h = gaps[x + d * s], v = h.dt / h.db;
        if (usable(h) && v <= 1.35 * bm && v >= 0.55 * bm) nb.push([v, h.db]);
      }
    }
    if (click) {
      g.exp = click.at(g.to) - click.at(g.from);
      g.loc = g.exp / g.db;
    } else {
      g.loc = nb.length >= c.nearNeed ? weightedMedian(nb) : bm;
      g.exp = g.db * g.loc;
    }
    g.ex = g.dt - g.exp;
    const ok = Math.max(c.okMin, c.ok * g.loc), pause = Math.max(c.pauseMin, c.pause * g.loc), stop = Math.max(c.stopMin, c.stop * g.loc);
    g.kind = g.skipped || !g.a.hit || !g.b.hit ? 'gray' : g.ex >= stop ? 'stop' : g.ex > pause ? 'pause' : g.ex > ok ? 'late' : g.ex < -ok ? 'early' : 'ok';
    if (wait && g.search && g.kind !== 'ok') g.kind = 'gray'; // the app waited: that time is searching, not rhythm
    if (eye.some(([f, t]) => f < g.at && t > g.at - g.dt)) g.kind = 'gray';
  }
  for (let x = 1; x < gaps.length; x++) { // one moved note, tempo kept: one event
    const p = gaps[x - 1], q = gaps[x];
    if (['late', 'early', 'pause'].includes(p.kind) && ['late', 'early'].includes(q.kind) && Math.sign(p.ex) !== Math.sign(q.ex) && Math.abs(p.ex + q.ex) <= Math.max(c.okMin, c.ok * p.loc)) {
      if (p.kind === 'pause') p.kind = 'late';
      p.moved = true;
      q.kind = 'ok';
      q.paired = true;
    }
  }
  if (gaps.filter((g) => g.kind !== 'gray').length < c.gapsMin) for (const g of gaps) g.kind = 'gray';

  // release detail of each gap (information only)
  const pedal = [...ped].sort((a, b) => a.t - b.t);
  for (const g of gaps) {
    g.pedal = g.upAt != null && pedalDownIn(pedal, g.upAt, g.at);
    g.unmoved = g.over > Math.max(c.holdOverMin, c.holdOver * g.loc) && !pedalDownIn(pedal, g.at, g.at);
    // let go well before its written length (a note of a beat or more, not kept sounding by the pedal)
    g.short = g.a.ks.some((k) => {
      const n = W[g.a.i].ns.find((w) => w.m === k.m);
      if (!n || k.hold == null || n.d < TIMING_DEFAULTS.minBeats - EPS || k.hold >= TIMING_DEFAULTS.hold * n.d * g.loc) return false;
      return !pedalDownIn(pedal, k.t + k.hold, k.t + n.d * g.loc);
    });
    delete g.a; delete g.b; delete g.upAt; delete g.over;
  }

  // the last pass over each onset is the one that counts for notes and hands
  const last = new Map(evs.map((e) => [e.i, e]));
  const reach = Math.max(-1, ...last.keys());
  let lo = last.size ? Math.min(...last.keys()) : 0; // he may start at any bar: the bars before are not played, not missed
  while (lo > 0 && barOf(W[lo - 1].t) === barOf(W[lo].t) && bars.length) lo--;
  if (!bars.length) lo = 0;
  const part = last.size ? W.slice(lo, cut ? reach + 1 : W.length) : cut ? [] : W;

  // every key: which onset it was, 1 right, 0 wrong or extra, 3 the same key again in one chord
  const used = new Map();
  for (const e of evs) {
    const seen = new Set();
    for (const k of e.ks) {
      const right = W[e.i].ns.some((n) => n.m === k.m);
      used.set(k, { beat: e.t, kind: !right ? 0 : seen.has(k.m) ? 3 : 1 });
      seen.add(k.m);
    }
  }
  const marks = keys.map((key) => ({ key, ...(used.get(key) || { beat: null, kind: 0 }) }));
  let extra = keys.filter((k) => !used.has(k)).length, right = 0, total = 0;
  const missed = [];
  for (const w of part) total += w.ns.length;
  for (const e of last.values()) {
    right += e.hit;
    extra += Math.max(0, e.wrong - (e.of - e.hit)); // a wrong key in place of a note is that missed note, not one more
  }
  for (let k = 0; k < part.length; k++) {
    const w = part[k], e = last.get(lo + k), miss = w.ns.filter((n) => !e || !e.ks.some((x) => x.m === n.m)).map((n) => n.m);
    if (miss.length) missed.push({ beat: w.t, ms: miss });
  }

  // hands, chords, held lengths: from the written notes each key was
  const states = [];
  for (const e of last.values()) {
    const done = new Set();
    for (const n of W[e.i].ns) {
      const k = e.ks.find((x) => x.m === n.m && !done.has(x));
      if (!k) continue;
      done.add(k);
      states.push({ n: { ...n, t: e.t, bar: barOf(e.t) }, press: k.t, rel: k.hold == null ? null : k.t + k.hold, j: 'ok' });
    }
  }
  const groups = onsetGroups(states).filter((g) => g.R.length || g.L.length);
  const sync = [];
  for (const g of groups) { // a pitch written for both hands says nothing about either
    const only = (mine, other) => mine.filter((s) => !other.some((x) => x.n.m === s.n.m)).map((s) => s.press);
    const l = only(g.L, g.R), r = only(g.R, g.L);
    if (l.length && r.length) sync.push({ t: g.t, bar: g.bar, ms: Math.round(Math.min(...l) - Math.min(...r)) });
  }
  const together = perfTol(bm).sync;
  const chords = chordSpread(groups, bm);

  // numbers
  const judged = gaps.filter((g) => g.kind !== 'gray'), flowing = judged.filter((g) => !halted(g));
  const credit = { ok: 1, late: 0.5, early: 0.5 };
  const stopped = gaps.filter(halted);
  const lost = stopped.reduce((a, g) => a + g.ex, 0) + backs.reduce((a, x) => a + x.lost, 0);
  const music = gaps.reduce((a, g) => a + Math.min(g.dt, g.exp), 0);
  const lines = judged.filter((g) => g.line);
  const clean = flowing.filter((g) => !g.skipped && !g.search);
  let drift = null;
  if (clean.length >= 9) {
    const n3 = Math.floor(clean.length / 3), med = (a) => weightedMedian(a.map((g) => [g.dt / g.db, g.db]));
    drift = Math.round((med(clean.slice(0, n3)) / med(clean.slice(-n3)) - 1) * 100) / 100;
  }
  let beatOff = null;
  if (click && evs.length) {
    beatOff = Math.round(median(evs.map((e) => {
      const b = click.beat(e.t), d = e.at - click.at(e.t);
      return d - b * Math.round(d / b);
    })));
  }
  const match = last.size / Math.max(1, part.length);
  const conf = judged.length >= c.goodN && match >= c.goodMatch ? 'good' : judged.length >= c.minN && match >= c.minMatch ? 'fair' : 'low';
  return {
    v: c.v,
    bm: own, // ms per beat (a quarter), null when the run had no two neighbouring notes
    bpm: own ? Math.round(600000 / own) / 10 : null,
    conf, evs, gaps, backs, sync, marks, missed,
    from: evs.length ? W[lo].t : null, reach: reach < 0 ? null : W[reach].t,
    n: {
      notes: total ? right / (total + extra) : null, right, total, extra,
      rhythm: flowing.length ? flowing.reduce((a, g) => a + credit[g.kind], 0) / flowing.length : null,
      cont: judged.length && music > 0 ? music / (music + lost) : null,
      lost: Math.round(lost), pauses: stopped.length, stops: stopped.filter((g) => g.kind === 'stop').length, backs: backs.length,
      lines: [lines.filter((g) => !halted(g)).length, lines.length],
      sync: sync.length >= 3 ? sync.filter((s) => Math.abs(s.ms) <= together).length / sync.length : null,
      syncMs: sync.length ? Math.round(median(sync.map((s) => s.ms))) : null,
      drift,
      spread: clean.length >= 6 ? Math.round(weightedMedian(clean.map((g) => [Math.abs(g.dt / g.db - g.loc) / g.loc, g.db])) * 1000) / 1000 : null,
      chords: chords.chords, looseChords: chords.loose,
      held: gaps.filter((g) => g.unmoved).length, short: gaps.filter((g) => g.short).length,
      beatOff,
    },
  };
}

// The compact form kept on a stored try (run field `fl`). c: 'free' | 'guided' | 'trainer' | 'bg'.
export function flowTag(r, c = 'free', rules = FLOW) {
  const two = (x) => (x == null ? null : Math.round(x * 100) / 100);
  const h = r.gaps.filter(halted).sort((a, b) => b.ex - a.ex).slice(0, rules.tagPlaces)
    .map((g) => [Math.round(g.to * 48) / 48, Math.round(g.ex), g.search ? 3 : g.kind === 'stop' ? 2 : 1]);
  return {
    v: r.v, c, bpm: r.bpm, no: two(r.n.notes), rh: two(r.n.rhythm), co: two(r.n.cont), sy: two(r.n.sync), sm: r.n.syncMs, dr: r.n.drift,
    cf: r.conf === 'good' ? 2 : r.conf === 'fair' ? 1 : 0, ln: r.n.lines, h,
  };
}

// The one thing to say after a try: the first that fits. goodRuns = tries in a row (this one too) the caller counts as
// good; habitual = Set of beats where a pause keeps coming back. -> { k, ... } or null (nothing was played). Kinds:
// 'notes', 'pause' { from, to (bar indices), line, beat, extra }, 'rhythm', 'hands' { ms (+ = left late) }, 'tempo', 'longer'.
export function recommend(r, { goodRuns = 0, habitual = null, rules = FLOW } = {}) {
  if (!r.evs.length) return null;
  const sure = r.conf !== 'low';
  if (r.n.notes != null && r.n.notes < rules.notesAim) return { k: 'notes' };
  const rank = (g) => [g.line ? 1 : 0, habitual && habitual.has(g.to) ? 1 : 0, g.ex];
  const worst = r.gaps.filter(halted).sort((a, b) => { const x = rank(a), y = rank(b); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; })[0];
  if (worst) return { k: 'pause', from: worst.fromBar, to: worst.bar, line: worst.line, beat: worst.to, extra: Math.round(worst.ex) };
  if (sure && r.n.rhythm != null && r.n.rhythm < rules.rhythmAim) return { k: 'rhythm' };
  if (sure && r.n.sync != null && r.n.sync < rules.syncAim) return { k: 'hands', ms: r.n.syncMs };
  return goodRuns >= rules.tempoRuns ? { k: 'tempo' } : { k: 'longer' };
}
