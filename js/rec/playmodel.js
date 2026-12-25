// What the player and the comparison draw (audio stage 6): the passes through the music heard in one recording, where each
// bar, key, mistake and long pause sits on the sound, and the numbers of a range of bars. Pure: no DOM, no store.
// Every time is in ms from the start of what is heard (row.from), the same clock as the exported sound.
//   row, o as in report.js
import { bars } from '../engine/song.js';
import { report } from './report.js';
import { lenOf } from './keep.js';

const EPS = 1e-3;
const NEAR = 30; // a key this close after the playhead already counts
export const LEAD = 700; // a jump to a mistake starts this much before it

const HAND = { 'both hands': 'B', 'right hand': 'R', 'left hand': 'L' };
const songFor = (t, o) => (t && (o.songOf(t.variant || t.song_id) || o.songOf(t.song_id))) || null;

// One try of the report as a pass over its bars.
function passOf(t, o, len) {
  const song = songFor(t, o);
  if (!song || !t.bar_starts || !t.bar_starts.length) return null;
  const bs = bars(song), bpm = t.pace_bpm || t.target_bpm || song.bpm || 100, beatMs = 60000 / bpm;
  const lastKey = Math.max(0, ...t.keys.map((k) => k.t * 1000 + (k.hold_ms || 0)));
  const list = t.bar_starts.map((b, i) => {
    const B = bs[b.bar - 1], t0 = b.t * 1000, next = t.bar_starts[i + 1];
    // the last bar reached ends where his own pace puts its end, or with the last key if that is later
    const t1 = next ? next.t * 1000 : Math.max(t0 + B.len * beatMs, lastKey);
    return { bar: b.bar - 1, t0: Math.max(0, Math.min(len, t0)), t1: Math.max(0, Math.min(len, t1)), beat: B.t, len: B.len };
  }).filter((b) => b.t1 > b.t0);
  if (!list.length) return null;
  const handOf = (k) => (k.beat == null || k.result === 'wrong' ? null : (song.notes.find((n) => n.m === k.midi && Math.abs(n.t - k.beat) < EPS) || {}).h || null);
  const keys = t.keys.map((k) => ({ t: k.t * 1000, m: k.midi, beat: k.beat, wrong: k.result === 'wrong', h: handOf(k) }));
  const at = (x) => x >= 0 && x <= len;
  return {
    song, songId: t.song_id, hands: HAND[t.hands] || t.hands, mode: t.mode, bpm: t.actual_bpm, target: t.target_bpm || song.bpm, written: song.bpm,
    start: list[0].t0, end: list[list.length - 1].t1, bars: list, keys,
    // the cursor follows the right keys he played
    beats: keys.filter((k) => !k.wrong && k.beat != null).map((k) => [k.t, k.beat]),
    mistakes: t.mistakes.filter((m) => m.t != null && at(m.t * 1000)).map((m) => ({ k: 'e', at: m.t * 1000, bar: m.bar - 1, beat: m.beat, played: m.played, written: m.written, kind: m.kind, ...(m.off_by_ms ? { off_by_ms: m.off_by_ms } : {}) })),
    pauses: t.pauses.filter((p) => at(p.t * 1000)).map((p) => ({ k: 'p', at: p.t * 1000, to: p.until * 1000, bar: p.bar - 1, beat: p.beat, ex: p.longer_by_s * 1000 })),
  };
}

export function playModel(row, o) {
  const rep = report(row, o).json, len = lenOf(row);
  const passes = rep.tries.map((t) => passOf(t, o, len)).filter(Boolean).sort((a, b) => a.start - b.start);
  const marks = passes.flatMap((p, i) => [...p.mistakes, ...p.pauses].map((m) => ({ ...m, pass: i }))).sort((a, b) => a.at - b.at);
  // every key as played, with its length; the hand and "wrong" come from the try it belongs to
  const known = new Map();
  for (const p of passes) for (const k of p.keys) known.set(k.m + ':' + Math.round(k.t / 5), k);
  const find = (m, t) => { const q = Math.round(t / 5); return known.get(m + ':' + q) || known.get(m + ':' + (q - 1)) || known.get(m + ':' + (q + 1)); };
  const notes = rep.keys.map((n) => {
    const t = n.t_on * 1000, k = find(n.midi, t);
    return { t, m: n.midi, dur: (n.duration_s || 0.3) * 1000, vel: n.velocity, wrong: !!(k && k.wrong), h: (k && k.h) || (n.midi < 60 ? 'L' : 'R') };
  });
  return { len, passes, marks, notes, pedal: rep.pedal.map((p) => ({ t: p.t * 1000, down: p.down })) };
}

/* ---------- where the playhead is ---------- */
export function passAt(m, t) {
  let out = 0;
  for (let i = 0; i < m.passes.length; i++) if (m.passes[i].start <= t + NEAR) out = i;
  return out;
}
export function barAt(pass, t) {
  let out = 0;
  for (let i = 0; i < pass.bars.length; i++) if (pass.bars[i].t0 <= t + NEAR) out = i;
  return pass.bars[out];
}
export function beatAt(pass, t) {
  let beat = pass.bars[0].beat;
  for (const [ms, b] of pass.beats) if (ms <= t + NEAR) beat = b; else break;
  return beat;
}
// Keys down at t.
export const litAt = (notes, t) => notes.filter((n) => n.t <= t + NEAR && t < n.t + n.dur);

// The mark shown under the staff at t: a mistake or a pause he is at.
export const markAt = (m, t) => m.marks.findIndex((x) => t >= x.at - 100 && t < (x.k === 'p' ? x.to : x.at) + 1200);
// Previous (d < 0) or next mistake or pause from t, or from the one that is open (`sel`); round the end.
export function stepMark(m, t, sel, d) {
  const n = m.marks.length;
  if (!n) return -1;
  if (sel != null && sel >= 0) return (sel + d + n) % n;
  if (d > 0) { const i = m.marks.findIndex((x) => x.at > t + 50); return i < 0 ? 0 : i; }
  for (let i = n - 1; i >= 0; i--) if (m.marks[i].at < t - 50) return i;
  return n - 1;
}

/* ---------- A-B ---------- */
export const barLines = (m) => [...new Set(m.passes.flatMap((p) => [...p.bars.map((b) => Math.round(b.t0)), Math.round(p.end)]))].sort((a, b) => a - b);
// The bar line nearest to t; without bars (free playing) the time itself.
export function snap(lines, t, len) {
  if (!lines.length) return Math.max(0, Math.min(len, t));
  return lines.reduce((a, x) => (Math.abs(x - t) < Math.abs(a - t) ? x : a), lines[0]);
}
// A two-bar loop from where he is; 6 s without bars.
export function loopFrom(m, t) {
  if (!m.passes.length) { const a = Math.max(0, Math.min(t, m.len - 6000)); return [a, Math.min(m.len, a + 6000)]; }
  const p = m.passes[passAt(m, t)], i = p.bars.indexOf(barAt(p, t)), a = Math.max(0, Math.min(i, p.bars.length - 2));
  return [p.bars[a].t0, p.bars[Math.min(p.bars.length - 1, a + 1)].t1];
}
// Move one end (0 = A, 1 = B) to the bar line at t; A stays before B.
export function moveEnd(loop, end, t, lines, len) {
  const x = snap(lines, t, len), other = loop[1 - end];
  if (lines.length) {
    const side = lines.filter((v) => (end ? v > other + 1 : v < other - 1));
    if (!side.length) return loop;
    const v = snap(side, x, len);
    return end ? [other, v] : [v, other];
  }
  const v = end ? Math.max(x, other + 500) : Math.min(x, other - 500);
  return end ? [other, Math.min(len, v)] : [Math.max(0, v), other];
}

/* ---------- comparison ---------- */
// The bars [from, to) both passes reached, or null.
export function common(a, b) {
  const has = new Set(a.bars.map((x) => x.bar)), l = b.bars.map((x) => x.bar).filter((x) => has.has(x)).sort((p, q) => p - q);
  if (!l.length) return null;
  let to = l[0] + 1;
  while (l.includes(to)) to++;
  return [l[0], to];
}
// The pair of passes of two recordings with the most bars in common: same song, same hands.
export function pairOf(a, b) {
  let best = null;
  for (const p of a.passes) for (const q of b.passes) {
    if (p.songId !== q.songId || p.hands !== q.hands) continue;
    const c = common(p, q);
    if (c && (!best || c[1] - c[0] > best.to - best.from)) best = { a: p, b: q, from: c[0], to: c[1] };
  }
  return best;
}
// The bars of a pass inside [from, to).
export const inRange = (pass, from, to) => pass.bars.filter((b) => b.bar >= from && b.bar < to);
export function rangeStats(pass, from, to) {
  const l = inRange(pass, from, to), t0 = l[0].t0, t1 = l[l.length - 1].t1;
  const inside = (m) => m.bar >= from && m.bar < to;
  const beats = l.reduce((s, b) => s + b.len, 0);
  return { t0, t1, ms: t1 - t0, errs: pass.mistakes.filter(inside).length, pauses: pass.pauses.filter((p) => inside(p) && p.at >= t0 - EPS).length, bpm: t1 > t0 ? Math.round(beats / ((t1 - t0) / 60000)) : 0 };
}
export const barBpm = (b) => (b.len * 60000) / Math.max(1, b.t1 - b.t0);
// A place on the bar axis (2.5 = the middle of the third bar) <-> time in the pass.
export function timeOfPos(pass, pos) {
  const b = pass.bars.find((x) => x.bar === Math.floor(pos)) || pass.bars[pass.bars.length - 1];
  return b.t0 + (b.t1 - b.t0) * Math.max(0, Math.min(1, pos - b.bar));
}
export function posOfTime(pass, t) {
  for (const b of pass.bars) if (t < b.t1) return b.bar + Math.max(0, (t - b.t0) / (b.t1 - b.t0));
  return pass.bars[pass.bars.length - 1].bar + 1;
}

// The bars a stored try got to, from the archive alone (to offer recordings to compare without building every model).
export function reached(x, o) {
  const e = o.tries.get(x.id), song = x && (o.songOf(x.pid || x.song) || o.songOf(x.song));
  if (!e || !song) return null;
  const bs = bars(song);
  let beat = -1;
  for (const k of (e.keys || []).filter(Boolean)) if (k[5] === 1 && k[4] != null && k[4] > beat) beat = k[4];
  if (beat < 0) return null;
  let i = 0;
  while (i + 1 < bs.length && bs[i + 1].t <= beat + EPS) i++;
  return { from: x.from, to: Math.max(x.from + 1, i + 1), bars: bs.length };
}

/* ---------- the waveform ---------- */
export const BIN = 20; // ms
// Peaks 0..1 of decoded sound, one per BIN.
export function peaksOf(data, rate) {
  const per = Math.max(1, Math.round((rate * BIN) / 1000)), out = new Float32Array(Math.ceil(data.length / per));
  let top = 0;
  for (let i = 0; i < out.length; i++) {
    let m = 0;
    for (let j = i * per, z = Math.min(data.length, j + per); j < z; j++) { const v = Math.abs(data[j]); if (v > m) m = v; }
    out[i] = m;
    if (m > top) top = m;
  }
  if (top > 0) for (let i = 0; i < out.length; i++) out[i] /= top;
  return out;
}
