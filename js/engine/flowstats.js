// Flow history (stage F2): a stored try -> its timing analysis, and many tries -> numbers per bar line, bar and piece.
// Pure: no DOM, no clock. A stored try is never rewritten: what can be computed from its raw keys is computed again here
// (app/flowhist.js keeps the compact record of each try in IndexedDB), and what was not recorded stays unknown.
//
//   flowOfRow(e, song)   analyse() of one stored try; null when it has no keys, or was played on another arrangement
//   flowRec(e, song)     the compact record of one try (cache `flow:<v>:<id>`); { skip: 1 } when there is nothing to read
//   flowTransitions()    per piece, arrangement, hands, notes | memory and bar line: how it goes now (Explore tries left out)
//   weakList()           the bar lines to work on, the worst first
//   flowSong()           per piece and hands: own tempo, longest part without a pause, stable tempo, retention
//   flowDays()           one bar line through time, for Progress (stage F9): day by day and by the way he played it
import { analyse, flowTag, FLOW } from './flow.js';
import { bars, sliceNotes, winNotes } from './song.js';
import { songHash, attemptId, attemptShown } from './attempts.js';

export const FLOW_HIST = {
  last: 8, weakOf: 5, weakPauses: 3, weakBeat: 0.35, smoothRun: 3, contextBars: 4, stableDays: 2,
  stableRuns: 3, stableRhythm: 0.9, retainGapH: 24,
  minNotes: 0.75, // a short (trainer) try has too few gaps for a confidence: kept when its notes were played
};

// 0.40.3 (Viktor 2026-12-13, 10:41 AM ET): Learn and Recall no longer wait on a wrong key
export const MOVE_ON_SINCE = Date.UTC(2026, 11, 13, 15, 41);

// Did the app wait for the right key? Stored on new tries (ctx); for old ones: everything before 0.40.3, and Guided
// Learning blocks after it (some of them wait, the try did not say which).
export function waited(e) {
  if (e.ctx) return e.ctx === 'wait';
  const m = e.mode || 'notes';
  return (m === 'notes' || m === 'recall') && ((e.t || 0) < MOVE_ON_SINCE || e.src === 'guide');
}

const hashes = new WeakMap(), barsMemo = new WeakMap();
const hashOf = (s) => { if (!hashes.has(s)) hashes.set(s, songHash(s)); return hashes.get(s); };
const barsOf = (s) => { if (!barsMemo.has(s)) barsMemo.set(s, bars(s)); return barsMemo.get(s); };
const has = (e) => !!e && typeof e.range === 'string' && Array.isArray(e.keys) && e.keys.length > 0;

export function flowOfRow(e, song, barList = null, rules = null) {
  if (!has(e) || !song || !Array.isArray(song.notes) || !song.notes.length) return null;
  if (e.arr && e.arr !== hashOf(song)) return null; // another arrangement: never mixed
  const bs = barList || barsOf(song), [a, b] = e.range.split('-').map(Number);
  if (!(a >= 0) || !(b > a) || b > bs.length) return null;
  const notes = winNotes(sliceNotes(song, a, b, e.hands, bs), e.win);
  if (!notes.length) return null;
  const keys = e.keys.filter(Boolean).map((k) => ({ t: k[0], m: k[1], hold: k[3] }));
  return analyse({
    notes, keys, bars: bs, cut: !!e.ab, wait: waited(e), rules,
    grid: e.clk || null, // a Guided Flow pass was played on a click (0.83.0): read against it again
    setBm: e.bpm > 0 ? 60000 / e.bpm : 60000 / (((song.bpm || 80) * (e.tempo || 100)) / 100),
    ped: (e.ped || []).map((p) => ({ t: p[0], down: !!p[1] })),
    eye: (e.hints || []).map((h) => [h[0], h[0] + h[1]]),
  });
}

// The `fl` field of a try being stored; null when there is nothing to read.
export function flowField(e, song, barList = null) {
  const r = flowOfRow(e, song, barList);
  return r && r.evs.length ? flowTag(r, 'bg') : null;
}

// What a record depends on: the keys (their releases can arrive after the try was stored) and the engine version.
// A pass made in Flow carries how it was played (free, guided, trainer); the other modes are told by `mode`.
const flowKind = (e) => (e.fl && e.fl.c && e.fl.c !== 'bg' ? e.fl.c : null);
export const flowSig = (e) => (e.keys || []).length + ':' + (e.keys || []).filter((k) => k && k[3] != null).length + (flowKind(e) ? ':' + flowKind(e) : '');

const halted = (g) => g.kind === 'pause' || g.kind === 'stop';
const two = (x) => (x == null ? null : Math.round(x * 100) / 100);

// Compact record of one try. x = bar lines judged [[from bar, to bar (0-based), extra ms, 0 flowed | 1 pause | 2 stop |
// 3 pause with a wrong key, extra as a share of a beat]]; b = bars [[bar, gaps judged, rhythm credit, pauses]];
// long = most bars in a row without a pause.
export function flowRec(e, song, barList = null) {
  const head = { v: FLOW.v, sig: flowSig(e), id: attemptId(e), t: e.t, song: e.song };
  const r = flowOfRow(e, song, barList);
  if (!r || !r.evs.length) return { ...head, skip: 1 };
  const x = [], per = new Map();
  let from = null, long = 0, pauses = 0;
  for (const g of r.gaps) {
    if (g.kind !== 'gray') {
      const bar = per.get(g.bar) || [g.bar, 0, 0, 0];
      per.set(g.bar, bar);
      bar[1]++;
      if (halted(g)) { bar[3]++; pauses++; } else bar[2] += g.kind === 'ok' ? 1 : 0.5;
      if (g.line && g.bar > g.fromBar) x.push([g.fromBar, g.bar, Math.round(g.ex), !halted(g) ? 0 : g.search ? 3 : g.kind === 'stop' ? 2 : 1, two(g.ex / g.loc)]);
    }
    if (g.kind === 'gray' || halted(g)) from = null; // not judged is not "without a pause"
    else { if (from == null) from = g.fromBar; long = Math.max(long, g.bar - from + 1); }
  }
  const [a, b] = e.range.split('-').map(Number), bs = barList || barsOf(song);
  return {
    ...head, arr: e.arr || hashOf(song), hands: e.hands, mem: attemptShown(e) ? 0 : 1, mode: e.mode || 'notes',
    ...(flowKind(e) ? { c: flowKind(e) } : {}), ...(e.stage ? { stage: e.stage } : {}), ...(e.win ? { win: 1 } : {}), from: a, to: b, span: Math.min(b, bs.length) - a,
    bpm: r.bpm, pct: r.bpm && song.bpm ? Math.round((100 * r.bpm) / song.bpm) : null, cf: r.conf === 'good' ? 2 : r.conf === 'fair' ? 1 : 0,
    no: two(r.n.notes), rh: two(r.n.rhythm), co: two(r.n.cont), pauses, long, x, b: [...per.values()],
  };
}

const usable = (r, c) => r && !r.skip && (r.cf > 0 || (r.win && r.no >= c.minNotes));
const median = (a) => { const s = [...a].sort((p, q) => p - q), n = s.length; return n ? (n % 2 ? s[n >> 1] : Math.round((s[n / 2 - 1] + s[n / 2]) * 50) / 100) : null; };
const dayOf = (t, tzMin) => Math.floor((t - (tzMin || 0) * 60000) / 86400000);
const oldest = (recs) => [...recs].sort((a, b) => a.t - b.t);

// opts.tzMin = minutes (Date.getTimezoneOffset) for "day"; opts.rules overrides FLOW_HIST.
export function flowTransitions(recs, opts = {}) {
  const c = { ...FLOW_HIST, ...(opts.rules || {}) }, by = new Map();
  for (const r of oldest(recs)) {
    if (!usable(r, c) || r.stage === 'explore') continue; // still finding the notes: not the measure of a connection
    for (const [f, to, ex, k, exb] of r.x) {
      const key = [r.song, r.arr, r.hands, r.mem, f, to].join('|');
      let g = by.get(key);
      if (!g) by.set(key, (g = { song: r.song, arr: r.arr, hands: r.hands, mem: r.mem, from: f + 1, to: to + 1, key: `${f + 1}>${to + 1}`, xs: [] }));
      g.xs.push({ t: r.t, ex, exb, halt: k > 0, span: r.span, pct: r.pct });
    }
  }
  return [...by.values()].map(({ xs, ...g }) => {
    const recent = xs.slice(-c.last), five = xs.slice(-c.weakOf), lastDay = dayOf(xs[xs.length - 1].t, opts.tzMin);
    let n0 = xs.length;
    while (n0 > 0 && !xs[n0 - 1].halt) n0--;
    const tail = xs.slice(n0), smooth = tail.length >= c.smoothRun;
    const inRun = [...xs].reverse().find((v) => v.span >= c.contextBars);
    const share = recent.filter((v) => v.halt).length / recent.length, med = median(recent.map((v) => v.ex));
    const clean = tail.length ? tail[tail.length - 1] : [...xs].reverse().find((v) => !v.halt);
    const bands = {};
    for (const v of xs) {
      if (v.pct == null) continue;
      const b = v.pct < 60 ? 'slow' : v.pct < 85 ? 'mid' : 'full', x = bands[b] || (bands[b] = { n: 0, pauses: 0, ex: [] });
      x.n++; x.ex.push(v.ex); if (v.halt) x.pauses++;
    }
    for (const x of Object.values(bands)) { x.median = median(x.ex); delete x.ex; }
    return {
      ...g, tries: xs.length, days: new Set(xs.map((v) => dayOf(v.t, opts.tzMin))).size, t: xs[xs.length - 1].t,
      best: Math.min(...xs.map((v) => Math.abs(v.ex))), median: med,
      firstToday: xs.find((v) => dayOf(v.t, opts.tzMin) === lastDay).ex,
      lastClean: clean ? clean.t : null, cleanShare: two(1 - xs.filter((v) => v.halt).length / xs.length), cleanRow: tail.length,
      weak: five.filter((v) => v.halt).length >= c.weakPauses && median(five.map((v) => v.exb)) >= c.weakBeat,
      smooth, context: !!inRun && !inRun.halt, stable: smooth && new Set(tail.map((v) => dayOf(v.t, opts.tzMin))).size >= c.stableDays,
      recent: recent.length, halts: recent.filter((v) => v.halt).length, pause: median(recent.filter((v) => v.halt).map((v) => v.ex)), // of the last 8
      score: Math.round((med || 0) * share), bands,
    };
  });
}

export const weakList = (recs, opts = {}) => flowTransitions(recs, opts).filter((g) => g.weak).sort((a, b) => b.score - a.score || b.t - a.t);

// Per piece, arrangement and hands: the numbers of the whole. Bars = rhythm and pauses of each bar over its last tries.
export function flowSong(recs, opts = {}) {
  const c = { ...FLOW_HIST, ...(opts.rules || {}) }, by = new Map();
  for (const r of oldest(recs)) {
    if (!usable(r, c)) continue;
    const key = [r.song, r.arr, r.hands].join('|');
    (by.get(key) || by.set(key, []).get(key)).push(r);
  }
  return [...by.values()].map((rs) => {
    const full = rs.filter((r) => !r.win), stable = full.filter((r) => r.bpm && r.rh >= c.stableRhythm && !r.pauses).sort((a, b) => b.bpm - a.bpm);
    const top = stable.length >= c.stableRuns ? stable[c.stableRuns - 1] : null; // reached in 3 runs, and where the third was played
    let row = 0;
    for (let i = full.length - 1; i >= 0 && !full[i].pauses; i--) row++;
    const retention = [];
    for (let i = 1; i < full.length; i++) {
      const gapH = (full[i].t - full[i - 1].t) / 3600000;
      if (gapH >= c.retainGapH) retention.push({ t: full[i].t, gapH: Math.round(gapH), co: full[i].co, rh: full[i].rh, bpm: full[i].bpm });
    }
    const bm = new Map();
    for (const r of rs) for (const [bar, n, credit, pauses] of r.b) (bm.get(bar) || bm.set(bar, []).get(bar)).push({ n, credit, pauses });
    return {
      song: rs[0].song, arr: rs[0].arr, hands: rs[0].hands, runs: rs.length, since: rs[0].t, t: rs[rs.length - 1].t,
      tempo: median(full.slice(-10).map((r) => r.bpm).filter(Boolean)), rhythm: median(full.slice(-c.last).map((r) => r.rh).filter((v) => v != null)), longest: Math.max(0, ...full.map((r) => r.long)),
      stableTempo: top ? top.bpm : null, stableBars: top ? [top.from + 1, Math.min(top.from + top.span, top.to)] : null, cleanRow: row, retention: retention.slice(-10),
      bars: [...bm].sort((a, b) => a[0] - b[0]).map(([bar, xs]) => {
        const l = xs.slice(-c.last), n = l.reduce((s, v) => s + v.n, 0), pauses = l.reduce((s, v) => s + v.pauses, 0);
        return { bar: bar + 1, tries: xs.length, rhythm: n > pauses ? two(l.reduce((s, v) => s + v.credit, 0) / (n - pauses)) : null, pauses };
      }),
    };
  });
}

// One bar line (key '16>17') of records already narrowed to one piece, arrangement and hands, notes and memory together.
// days: oldest first, usual = median extra ms of the crossings that day, first = the day's first try. modes: how often it
// stopped him, per way of playing (notes, recall, perf, rhythm; flow = any Flow pass). Explore tries are left out.
export function flowDays(recs, key, opts = {}) {
  const c = { ...FLOW_HIST, ...(opts.rules || {}) }, days = new Map(), modes = {};
  for (const r of oldest(recs)) {
    if (!usable(r, c) || r.stage === 'explore') continue;
    for (const [f, to, ex, k] of r.x) {
      if (`${f + 1}>${to + 1}` !== key) continue;
      const day = dayOf(r.t, opts.tzMin), m = r.c ? 'flow' : r.mode;
      const d = days.get(day) || days.set(day, { day, t: r.t, first: ex, xs: [], halts: 0 }).get(day);
      d.xs.push(ex);
      const x = modes[m] || (modes[m] = { n: 0, halts: 0 });
      x.n++;
      if (k > 0) { d.halts++; x.halts++; }
    }
  }
  return { days: [...days.values()].map(({ xs, ...d }) => ({ ...d, n: xs.length, usual: median(xs) })), modes };
}
