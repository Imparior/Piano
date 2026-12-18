// Seams (plan "Guided learning", thread A, approved by Viktor 2026-12-16 "Как советуешь"): the place where one bar goes
// into the next, as a quality of its own. Pure: no DOM, no clock.
//
// A bar learned alone is not learned inside the piece: "learned 1-4 and 5-8, cannot join them". transitions.js finds the
// stops; this file keeps, per bar boundary and hands, what every run that crossed it shows:
//   stop      the first step of the bar came after a hesitation (attempts.js: over 2.5 x the run's own pace per written
//             beat and 700 ms+, so a written rest or a long note before it is never a stop)
//   errAfter  a wrong key (or an ahead key, a retry) on the first step of the bar
//   errBefore a problem on the last step before it
//   hold      the eye was held over that step (letters shown)
//   restart   the run stopped within one bar of the seam (the bar before or the bar itself)
//   loss      a Keep Going run (thread B, run field kg.lost) lost the beat in one of the two bars
// Learn runs are read from their key events, Perform runs (rhythm, perf) from their per-bar issues.
// A crossing is clean when none of those happened. Explore runs, Hint runs, a lesson teaching step and runs of another
// arrangement never count (readSong already leaves them out or marks them).
//
//   seamRecords(list, song, opts) -> Map key 'hands|bar' -> record (bar = the bar entered, 0-based, 1..n-1)
//   seamOf(records, bar, hands)   -> record or null
//   seamCoverage(list)            -> { runs, keys, share }: Learn runs that have key times (old thinned runs have none)
//
// record = { bar, hands, n crossings, clean, stops, errAfter, holds, restarts, losses, long (crossings in runs of 4+
//   bars), cleanLong, sittings (sittings with a clean long crossing), last (the last 3 crossings, newest last:
//   { ok, stop, err, long, t }), alone { n, ok } (bar entered in runs of 1-2 bars), inside { n, ok } (bar in runs
//   of 4+ bars that crossed into it), entry { n, ok } (the last 3 finished runs that START on the bar: no seam before it),
//   gap (alone share - inside share, null under 3 each), open, state }
// state: new (never crossed) | open (a stop or a wrong first step in 2 of the last 3 crossings) | joining |
//   connected (2 clean crossings in runs of 4+ bars, not open) | settled (connected, and the clean long crossings come
//   from 2 sittings or more: the Connected status of a bar needs this).

import { bars } from './song.js';
import { MASTERY } from './attempts.js';
import { sittings, readSong } from './mastery.js';

export const SEAM = {
  long: 4, // a run of 4 bars or more is "inside a longer run"
  clean: 2, // clean long crossings that connect a seam
  sittings: 2, // sittings with a clean long crossing for a settled seam (Connected status)
  last: 3, openNeed: 2, // open: a stop or a wrong first step in 2 of the last 3 crossings (transitions.js STOP rule)
  aloneMax: 2, // a run of 1-2 bars plays the bar "alone"
  gapNeed: 3, // alone vs inside: 3 results each
};

const EPS = 1e-6;
export const seamKey = (hands, bar) => hands + '|' + bar;

// The two steps around a seam in one Learn attempt: last event before the bar, first event at or after its start.
function around(events, start) {
  let i = events.findIndex((x) => x.beat >= start - EPS);
  if (i <= 0) return null;
  return { prev: events[i - 1], next: events[i], i };
}

// Bars a run covers (a beat window: the bars it touches).
function covered(a, bs) {
  if (!a.win) return a.to - a.from;
  let n = 0;
  for (let b = a.from; b < a.to && b < bs.length; b++) if (bs[b].t < a.win[1] - EPS && bs[b].t + bs[b].len > a.win[0] + EPS) n++;
  return n;
}

// One crossing of bar `b` by attempt `a`, or null when the run did not reach the seam (or cannot be read there).
function crossing(a, b, bs, raw, song) {
  if (a.from >= b || a.to <= b) return null;
  const start = bs[b].t;
  if (a.win && !(a.win[0] < start - EPS && a.win[1] > start + EPS)) return null;
  const e = raw && raw.get(a.id);
  const lost = e && e.kg && Array.isArray(e.kg.lost) ? e.kg.lost.some((l) => l && (l.bar === b || l.bar === b - 1)) : false;
  const len = covered(a, bs);
  if (a.kind === 'learn') {
    if (!a.events) return { noKeys: true };
    // a stopped run (not an empty start) that stopped in the bar before the seam or in the bar itself
    const stopEv = !a.done && !a.empty && a.reached != null ? a.events[a.reached] : null;
    const restart = !!stopEv && (stopEv.bar === b - 1 || stopEv.bar === b);
    const s = around(a.events, start);
    // no step of these hands starts in bar b (a rest bar for this hand): nothing to cross here
    if (!s || s.next.bar !== b) return null;
    if (s.next.acc == null) return restart ? { restart: true, len } : null;
    const holds = (a.hints || []).filter((h) => Array.isArray(h) && h[1] > 0);
    const hold = s.next.first != null && holds.some((h) => h[0] <= s.next.first && h[0] + h[1] >= s.next.first - (s.next.prep || 0));
    const stop = !!s.next.hes, err = !!s.next.problem, errBefore = !!s.prev.problem;
    return { ok: !stop && !err && !errBefore && !hold, stop, err, errBefore, hold, loss: lost, len, prep: s.next.prep, restart }; // a lost beat is timing, kept as a count only (0.70.1)
  }
  if (a.kind === 'perform') {
    const x = a.bars[b - 1], y = a.bars[b];
    if (!x || !y) {
      if (!a.done && x && !y) return { restart: true, len };
      return null;
    }
    // 0.70.1 (Viktor 2026-12-18 "Чего меня заебывает этими элементарными тактами"): only a wrong or missed key is a seam
    // problem in a Perform / Rhythm run. Early, late, short and lost-beat notes are timing (the Rhythm Trainer's job): two
    // Perform runs at 84 bpm with timing slips marked every seam of bars 1-8 "open" after 40+ clean crossings, and the
    // lessons drilled them for a day. A run without its raw entry cannot be told apart: not counted.
    if (!e) return null;
    const pe = pitchErrs(e, bs, song);
    const err = (pe[b] || 0) > 0, errBefore = (pe[b - 1] || 0) > 0;
    return { ok: !err && !errBefore, stop: false, err, errBefore, hold: false, loss: lost, len };
  }
  return null;
}

// Wrong and missed keys per bar of a Perform / Rhythm run (raw log entry). Timing issues (early, late, short, lost) are left
// out, and so is a key played off its time: an extra key (no expected note) whose pitch is written in that bar or a bar
// next to it, and a 'miss' whose pitch was played as such an extra key there (his 2026-12-17 Perform runs of bars 1-8: 20
// of 43 keys outside the time window, every one the right pitch). What is left is a wrong or missing key. Cached per entry.
const PE = new WeakMap();
function pitchErrs(e, bs, song) {
  if (PE.has(e)) return PE.get(e);
  const out = {};
  const from = Number(String(e.range || '').split('-')[0]);
  const hands = e.hands === 'R' || e.hands === 'L' ? e.hands : null;
  const barOf = (beat) => { let bi = -1; for (let j = 0; j < bs.length; j++) if (bs[j].t <= beat + EPS) bi = j; else break; return bi; };
  const written = new Map(); // bar -> Set of pitches
  for (const n of (song && song.notes) || []) {
    if (hands && n.h !== hands) continue;
    const bi = barOf(n.t);
    if (!written.has(bi)) written.set(bi, new Set());
    written.get(bi).add(n.m);
  }
  const near = (bi, m) => [bi - 1, bi, bi + 1].some((x) => written.has(x) && written.get(x).has(m));
  const offTime = new Map(); // bar -> [pitch] of right-pitch keys played off their time
  const beatMs = e.bpm ? 60000 / e.bpm : 0;
  if (beatMs && Number.isInteger(from) && bs[from]) {
    for (const k of e.keys || []) {
      if (!(k && k[5] === 0 && k[4] == null)) continue;
      const bi = barOf(bs[from].t + k[0] / beatMs);
      if (bi < 0) continue;
      if (!song || !near(bi, k[1])) out[bi] = (out[bi] || 0) + 1;
      else { if (!offTime.has(bi)) offTime.set(bi, []); offTime.get(bi).push(k[1]); }
    }
  }
  for (const i of e.rhythm || []) {
    if (!(i && i.what === 'miss' && i.bar != null)) continue;
    let hit = false;
    for (const x of [i.bar, i.bar - 1, i.bar + 1]) {
      const l = offTime.get(x), j = l ? l.indexOf(i.m) : -1;
      if (j >= 0) { l.splice(j, 1); hit = true; break; }
    }
    if (!hit) out[i.bar] = (out[i.bar] || 0) + 1;
  }
  PE.set(e, out);
  return out;
}

// Results of one bar inside runs of a given size: { n, ok }.
const side = () => ({ n: 0, ok: 0 });

// Every seam of a piece. list = readSong(log, song) (oldest first); opts = { hands: [..] (default the hands that were
// played), barList, log: the raw run log (for Keep Going losses, run field kg) }.
export function seamRecords(list, song, opts = {}) {
  const bs = opts.barList || bars(song);
  const raw = opts.log ? new Map(opts.log.filter(Boolean).map((e) => [e.id || (e.t || 0) + ':' + e.range + ':' + e.hands, e])) : null;
  const use = list.filter((a) => a.counted && a.stage !== 'explore');
  const sitOf = new Map();
  { const s = sittings(use); use.forEach((a, i) => sitOf.set(a, s[i])); }
  const hs = opts.hands || [...new Set(use.map((a) => a.hands))];
  const out = new Map();
  for (const h of hs) {
    const mine = use.filter((a) => a.hands === h);
    for (let b = 1; b < bs.length; b++) {
      const r = { bar: b, hands: h, n: 0, clean: 0, stops: 0, errAfter: 0, holds: 0, restarts: 0, losses: 0, noKeys: 0, long: 0, cleanLong: 0, sittings: 0, last: [], alone: side(), inside: side(), entry: side(), gap: null, open: false, state: 'new' };
      const sits = new Set(), entries = [];
      for (const a of mine) {
        // the bar alone (runs of 1-2 bars that hold it) vs inside a longer run that crossed into it
        const y = a.bars[b];
        if (y && a.done && a.from === b) {
          const len = covered(a, bs);
          if (len <= SEAM.aloneMax) { r.alone.n++; if (y.ok) r.alone.ok++; }
          entries.push(y.ok);
        }
        const c = crossing(a, b, bs, raw, song);
        if (!c) continue;
        if (c.noKeys) { r.noKeys++; continue; }
        if (c.restart) r.restarts++;
        if (c.ok == null) continue; // a restart before the seam: no crossing
        r.n++;
        if (c.len >= SEAM.long) { r.long++; r.inside.n++; if (c.ok) r.inside.ok++; }
        if (c.stop) r.stops++;
        if (c.err) r.errAfter++;
        if (c.hold) r.holds++;
        if (c.loss) r.losses++;
        if (c.ok) {
          r.clean++;
          if (c.len >= SEAM.long) { r.cleanLong++; sits.add(sitOf.get(a)); }
        }
        r.last.push({ ok: c.ok, stop: c.stop, err: c.err, long: c.len >= SEAM.long, t: a.t });
        if (r.last.length > SEAM.last) r.last.shift();
      }
      if (!r.n && !r.restarts && !r.alone.n && !r.noKeys) continue;
      r.sittings = sits.size;
      const ent = entries.slice(-SEAM.last);
      r.entry = { n: ent.length, ok: ent.filter(Boolean).length };
      const bad = r.last.filter((x) => x.stop || x.err).length;
      r.open = bad >= SEAM.openNeed;
      if (r.alone.n >= SEAM.gapNeed && r.inside.n >= SEAM.gapNeed) r.gap = Math.round((r.alone.ok / r.alone.n - r.inside.ok / r.inside.n) * 100) / 100;
      r.state = !r.n ? (r.restarts ? 'open' : 'new') : r.open ? 'open'
        : cleanLongRecent(r) >= SEAM.clean ? (r.sittings >= SEAM.sittings ? 'settled' : 'connected') : 'joining';
      out.set(seamKey(h, b), r);
    }
  }
  return out;
}
// Clean long crossings that still stand: the count, but a last crossing that failed in a long run holds it back.
// A seam already joined in 2+ sittings keeps its count: one bad run does not undo it (2 of the last 3 bad = open does);
// 0.70.1, his bars 1-8 had 20-40 clean long crossings in 10-12 sittings and went back to drilling after one Perform run.
function cleanLongRecent(r) {
  const lastLong = [...r.last].reverse().find((x) => x.long);
  return lastLong && !lastLong.ok && r.sittings < SEAM.sittings ? Math.min(r.cleanLong, SEAM.clean - 1) : r.cleanLong;
}

// One raw run (a log entry) at one seam: the crossing of bar `bar` (0-based, the bar entered) or null when the run did
// not reach it or cannot be read there. The Guided runner judges a seam step by it (a stop is not a clean crossing).
export function runCrossing(e, song, bar, bs = bars(song)) {
  if (!e || !song || bar == null || bar <= 0 || bar >= bs.length) return null;
  const a = readSong([e], song, { barList: bs, all: true })[0];
  if (!a) return null;
  const c = crossing(a, bar, bs, new Map([[a.id, e]]), song);
  return c && !c.noKeys ? c : null;
}

export const seamOf = (records, bar, hands) => (records && records.get(seamKey(hands, bar))) || null;
export const SEAM_OK = ['connected', 'settled'];

// How many Learn runs can be read at their seams (key times). Old runs thinned to fit the storage have none.
export function seamCoverage(list) {
  const L = (list || []).filter((a) => a.counted && a.kind === 'learn');
  const k = L.filter((a) => a.events).length;
  return { runs: L.length, keys: k, share: L.length ? Math.round((k / L.length) * 1000) / 1000 : null };
}

// kept for the export: the stop rule these records share with attempts.js
export const SEAM_RULES = { ...SEAM, hes: MASTERY.hes };
