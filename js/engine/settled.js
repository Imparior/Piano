// Settled bars (0.49.4). Viktor 2026-12-14, "оно уже заебало с этим с 1 по 8 бар": the song screen said "Performance ready" for
// bars 1-8, both hands, but the lesson planner (piece.js) only counts clean runs FROM MEMORY and kept sending him back to
// bars 1-8. The two systems read different counters. A bar the attempt engine (mastery.js) calls Ready (or better), with no
// attention flag, in the piece's final hands is settled: the planner reads it as clean twice from memory, and a stretch of
// settled bars as played in one clean run from memory. Nothing is stored; the overlay is built for the plan only.
import { bars } from './song.js';
import { finalHands } from './songprogress.js';
import { readSong, songStatus } from './mastery.js';

const OK = ['ready', 'verified', 'retained'];
const cache = new Map(); // song id -> { sig, set }

// The set of settled bar numbers of a song, from the attempt log in prog.log.
export function settledBars(song, prog) {
  const log = (prog && prog.log) || [];
  const sig = ((prog && prog.hrev) || '') + ':' + log.length + ':' + ((log[log.length - 1] || {}).t || 0);
  const hit = cache.get(song.id);
  if (hit && hit.sig === sig && hit.song === song) return hit.set;
  const set = new Set();
  try {
    const list = readSong(log, song);
    if (list.length) {
      const fin = finalHands(song), bs = bars(song);
      const ss = songStatus(list, song, { barList: bs });
      const has = (b, h) => song.notes.some((n) => n.h === h && n.t >= bs[b].t - 1e-6 && n.t < bs[b].t + bs[b].len - 1e-6);
      for (const o of ss.bars) {
        const hs = ['R', 'L'].filter((h) => has(o.bar, h));
        if (!hs.length) continue; // a rest bar is not settled by itself (it joins a stretch below)
        const x = o[fin] || o[hs.length === 1 ? hs[0] : 'B'];
        if (x && OK.includes(x.status) && !x.attention) set.add(o.bar);
      }
    }
  } catch (err) { /* the plan goes on without the overlay */ }
  cache.set(song.id, { sig, song, set });
  return set;
}

// prog with the settled bars credited as clean from memory (a copy; prog itself is not changed).
export function settleProg(song, prog) {
  const set = settledBars(song, prog);
  if (!set.size) return prog;
  const fin = finalHands(song), bs = bars(song), now = ((prog.log || [])[(prog.log || []).length - 1] || {}).t || 0;
  const rec = () => ({ runs: 2, clean: 2, errs: 0, streak: 2, last: now, rec: '11' });
  const s0 = (prog.songs && prog.songs[song.id]) || { last: 0, ranges: {}, bars: {} };
  const s = { ...s0, bars: { ...(s0.bars || {}) }, ranges: { ...(s0.ranges || {}) } };
  const hasNotes = (b) => song.notes.some((n) => n.t >= bs[b].t - 1e-6 && n.t < bs[b].t + bs[b].len - 1e-6);
  const done = (b) => set.has(b) || !hasNotes(b);
  for (const b of set) {
    const bb = (s.bars[b] = { ...(s.bars[b] || {}) });
    const h = (bb[fin] = { ...(bb[fin] || {}) });
    if (!h.c || (h.c.streak || 0) < 2) h.c = { ...rec(), ...(h.c && h.c.runs ? { runs: h.c.runs + 2, clean: (h.c.clean || 0) + 2 } : {}) };
  }
  // a stretch of settled bars is one clean run from memory (a phrase, a seam, a pair of phrases)
  for (let a = 0; a < bs.length; a++) {
    if (!set.has(a)) continue;
    let z = a + 1;
    while (z < bs.length && done(z)) z++;
    const key = a + '-' + z, r = (s.ranges[key] = { last: 0, ...(s.ranges[key] || {}), modes: { ...((s.ranges[key] || {}).modes || {}) } });
    const m = (r.modes[fin] = { runs: 0, clean: 0, streak: 0, best: 0, errs: 0, avgMs: 0, bestTempo: 0, last: 0, missed: {}, ...(r.modes[fin] || {}) });
    m.c = { runs: 2, clean: 2, streak: 2, best: 2, bestTempo: 0, ...(m.c || {}) };
    m.c.clean = Math.max(m.c.clean || 0, 2); m.c.best = Math.max(m.c.best || 0, 2);
    a = z - 1;
  }
  return { ...prog, songs: { ...prog.songs, [song.id]: s } };
}
