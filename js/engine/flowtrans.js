// The Transition Trainer (Flow stage F8, brief §5): one hard move, cut out of the piece and repeated until it flows,
// then put back into it. Pure: no DOM, no clock.
//
// A spot is the note the move arrives at: { at (song beat), bar (its bar, 0-based), fromBar (the bar of the note before),
// line (it crosses a bar line), prev (the beat of the note before) }. Its key in data.flow.s is pid|hands|'16>17' (bar line) or pid|hands|'17@2' (inside bar
// 17, beat 2), bar numbers from 1.
// The record: { step (1..7), t, w (last 5 tries of this step, 1 good | 0), ok (days it flowed), ctx (last 5 times it was
// played inside a passage of 4+ bars, 1 without a pause | 0), bpm? (the click he chose for steps 4 and 5) }.
//
// Steps are suggested, never forced: three good tries in a row suggest the next one, a slip never sends him back.
import { beatLen, clipWin, barsEnd } from './song.js';
import { FLOW } from './flow.js';
import { flowTransitions } from './flowstats.js';

export const TRAIN = {
  steps: [
    { k: 'listen', name: 'Listen' },
    { k: 'free', name: 'Play freely' },
    { k: 'nopause', name: 'Without the pause' },
    { k: 'pulse', name: 'With the pulse', click: true },
    { k: 'metro', name: 'With the metronome', click: true },
    { k: 'longer', name: 'Longer context' },
    { k: 'piece', name: 'Inside the piece' },
  ],
  beats: 2, beatsMax: 4, leadMax: 2,
  ready: 3, keep: 5,
  pieceBars: 4,        // "inside the piece" = a passage of at least so many bars
  pieceNotes: 0.9,     // there a slip elsewhere does not matter, the connection does
  pulse: 0.8,          // the slow pulse: so much of his own tempo
  raise: 4,            // bpm, offered after three good tries on the metronome
  slowStart: 0.6,      // no tempo of his own yet: so much of the written one
  weakOf: 5, weakPauses: 3, // a pause inside a bar: 3 of the last 5 tries over it
};
const EPS = 1e-6;
const halted = (g) => g.kind === 'pause' || g.kind === 'stop';
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const two = (x) => Math.round(x * 100) / 100;
export const barAt = (bs, t) => { let b = 0; while (b + 1 < bs.length && bs[b + 1].t <= t + EPS) b++; return b; };
export const stepOf = (n) => TRAIN.steps[Math.max(1, Math.min(TRAIN.steps.length, n || 1)) - 1];

/* ---------- the spot ---------- */
// notes: the song's notes of the hands (to know which bar the note before it is in)
export function spotAt(bs, notes, at) {
  const bar = barAt(bs, at), before = notes.filter((n) => n.t < at - EPS).reduce((m, n) => Math.max(m, n.t), -Infinity);
  const fromBar = Number.isFinite(before) ? barAt(bs, before) : bar;
  return { at, bar, fromBar, line: fromBar !== bar, prev: Number.isFinite(before) ? before : at };
}
// The move into bar `bar` (0-based): its first note. null when the bar or everything before it is silent.
export function spotOfBar(bs, notes, bar) {
  const B = bs[bar];
  if (!B) return null;
  const first = notes.filter((n) => n.t >= B.t - EPS && n.t < B.t + B.len - EPS).reduce((m, n) => Math.min(m, n.t), Infinity);
  if (!Number.isFinite(first)) return null;
  const s = spotAt(bs, notes, first);
  return s.line ? s : null;
}
export const spotId = (bs, s) => (s.line ? `${s.fromBar + 1}>${s.bar + 1}` : `${s.bar + 1}@${two((s.at - bs[s.bar].t) / beatLen(bs[s.bar]) + 1)}`);
export const spotKey = (bs, pid, hands, s) => `${pid}|${hands}|${spotId(bs, s)}`;
// '16>17' | '17@2.5' -> the spot; null when it does not fit these bars and notes
export function spotOfId(bs, notes, id) {
  let m = /^(\d+)>(\d+)$/.exec(id);
  if (m) { const s = spotOfBar(bs, notes, +m[2] - 1); return s && s.fromBar === +m[1] - 1 ? s : null; }
  m = /^(\d+)@([\d.]+)$/.exec(id);
  if (!m || !bs[+m[1] - 1]) return null;
  const B = bs[+m[1] - 1], t = B.t + (+m[2] - 1) * beatLen(B), n = notes.find((x) => Math.abs(x.t - t) < 0.02);
  return n ? spotAt(bs, notes, n.t) : null;
}

/* ---------- what is played in a step ---------- */
// { from, to (bars, to exclusive), win ([a, z] beats inside them, null = whole bars) }
export function trainRange(bs, spot, step, { beats = TRAIN.beats, lead = 0 } = {}) {
  const n = bs.length, k = stepOf(step).k;
  if (k === 'longer') { const from = Math.max(0, Math.min(spot.fromBar, spot.bar - 1)); return { from, to: Math.min(n, Math.max(spot.bar + 1, from + 2)), win: null }; }
  if (k === 'piece') {
    let from = Math.max(0, Math.min(spot.fromBar - 1, spot.bar - 2));
    const to = Math.min(n, Math.max(from + TRAIN.pieceBars, spot.bar + 2));
    from = Math.max(0, Math.min(from, to - TRAIN.pieceBars));
    return { from, to, win: null };
  }
  const B = bs[spot.bar], A = bs[spot.line ? spot.fromBar : spot.bar], c = Math.max(1, Math.min(TRAIN.beatsMax, beats));
  let a = Math.max(bs[0].t, Math.min(spot.at - c * beatLen(A), spot.prev ?? spot.at)); // a long note before: it is still the start of the move
  const z = Math.min(barsEnd(bs), spot.at + c * beatLen(B));
  if (lead > 0) a = bs[Math.max(0, barAt(bs, a) - (Math.min(TRAIN.leadMax, lead) - 1))].t; // lead-in: from the bar line, or a bar earlier
  const from = barAt(bs, a), to = Math.min(n, barAt(bs, z - 1 / 96) + 1);
  return { from, to, win: clipWin([a, z], from, to, bs) };
}

/* ---------- was it good? ---------- */
// x = a pass as flowrun.js gives it ({ r, errs, missed }) of the step's range, analysed with gapsMin 1.
// ref = ms per quarter of his own tempo (for a window too small to carry its own); click = the pass had a click.
// -> { good: true | false | null (not counted), why: '' | 'notes' | 'pause' | 'unmeasured', ex (ms at the spot, or null),
//      clean (the notes), gap (index in r.gaps of the spot, -1) }
export function judgeTry(step, x, spot, { ref = 700, click = false } = {}) {
  const k = stepOf(step).k, r = x.r;
  let at = -1;
  r.gaps.forEach((g, i) => { if (Math.abs(g.to - spot.at) < EPS && g.db > EPS) at = i; });
  const g = r.gaps[at] || null, errs = x.errs || 0, lost = (x.missed && x.missed.length) || 0;
  const clean = k === 'piece' ? r.n.notes != null && r.n.notes >= TRAIN.pieceNotes : !errs && !lost;
  let ex = null, kind = null;
  if (g && g.kind !== 'gray') {
    ex = g.ex; kind = g.kind;
    // A window of a few notes has too few others to carry a tempo of its own: the pause itself must not set it
    const others = r.gaps.filter((q, i) => i !== at && q.kind !== 'gray' && !halted(q) && q.db > EPS).map((q) => q.dt / q.db);
    if (!click && others.length < FLOW.nearNeed) {
      const loc = others.length ? median(others) : ref;
      ex = g.dt - g.db * loc;
      kind = ex >= Math.max(FLOW.stopMin, FLOW.stop * loc) ? 'stop' : ex > Math.max(FLOW.pauseMin, FLOW.pause * loc) ? 'pause' : 'ok';
    }
  }
  const stopped = kind === 'pause' || kind === 'stop';
  const out = { ex: ex == null ? null : Math.round(ex), kind, clean, gap: at };
  if (k === 'listen') return { ...out, good: null, why: '' };
  if (!clean || !g) return { ...out, good: false, why: 'notes' };
  if (k === 'free') return { ...out, good: true, why: stopped ? 'pause' : '' }; // the notes only: the pause is told, not judged
  if (kind == null) return { ...out, good: null, why: 'unmeasured' };
  // in the small window and the two bars no halt at all; inside the piece the connection alone
  const elsewhere = k !== 'piece' && r.gaps.some((q, i) => i !== at && halted(q));
  return { ...out, good: !stopped && !elsewhere, why: stopped || elsewhere ? 'pause' : '' };
}

/* ---------- the record ---------- */
export const newRec = (t) => ({ step: 1, t, w: [], ok: [], ctx: [] });
const norm = (rec, t) => ({ ...newRec(t), ...(rec || {}) });
export const ready = (rec) => !!rec && (rec.w || []).length >= TRAIN.ready && rec.w.slice(-TRAIN.ready).every((v) => v === 1);
// a try of the step: good true | false (null is not counted); day 'YYYY-MM-DD' joins `ok` when the connection flowed
export function addTry(rec, good, t, day) {
  const r = norm(rec, t);
  if (good == null) return r;
  const out = { ...r, t, w: [...r.w, good ? 1 : 0].slice(-TRAIN.keep) };
  if (good && r.step >= 3 && day && !r.ok.includes(day)) out.ok = [...r.ok, day].sort();
  return out;
}
export const toStep = (rec, step, t) => ({ ...norm(rec, t), step: Math.max(1, Math.min(TRAIN.steps.length, step)), t, w: [] });

// The connection inside a longer passage (brief §5 "track whether it stays successful in context"): every saved spot of
// this piece and hands that the pass crossed gets 1 (no pause there) or 0. span = bars the pass covered.
// -> the changed records { key: rec }, or null
export function contextMarks(table, { bs, notes, pid, hands, r, span, t }) {
  if (!table || span < TRAIN.pieceBars) return null;
  const head = `${pid}|${hands}|`, out = {};
  for (const [key, rec] of Object.entries(table)) {
    if (!key.startsWith(head)) continue;
    const s = spotOfId(bs, notes, key.slice(head.length));
    if (!s) continue;
    const g = r.gaps.filter((q) => Math.abs(q.to - s.at) < EPS && q.db > EPS).pop();
    if (!g || g.kind === 'gray') continue;
    out[key] = { ...norm(rec, t), t, ctx: [...(rec.ctx || []), halted(g) ? 0 : 1].slice(-TRAIN.keep) };
  }
  return Object.keys(out).length ? out : null;
}

/* ---------- the list ---------- */
// Pauses inside a bar that keep coming back, from the stored tries (row.fl.h = [[beat, extra ms, kind]]); bar lines come
// from the Flow records (flowstats.js). rows: the song's tries of these hands, oldest first. -> [{ at, halts, of, extra }]
export function insideSpots(rows, bs) {
  const list = rows.filter((e) => e && e.fl && !e.win && e.stage !== 'explore' && typeof e.range === 'string');
  const places = new Set();
  for (const e of list) for (const h of e.fl.h || []) {
    const b = barAt(bs, h[0]);
    if (h[0] - bs[b].t > 0.02) places.add(two(h[0]));
  }
  const out = [];
  for (const at of places) {
    const b = barAt(bs, at);
    const over = list.filter((e) => { const [x, y] = e.range.split('-').map(Number); return x <= b && y > b; }).slice(-TRAIN.weakOf);
    const hit = over.map((e) => (e.fl.h || []).find((h) => Math.abs(h[0] - at) < 0.03)).filter(Boolean);
    if (hit.length >= TRAIN.weakPauses) out.push({ at, halts: hit.length, of: over.length, extra: Math.round(median(hit.map((h) => h[1]))) });
  }
  return out;
}

// The weak connections of one piece for these hands, worst first: the trainer's list and Start Learning's (flowsit.js).
// recs = the Flow records of the history (flowstats.flowRec), rows = the piece's stored tries of these hands, oldest
// first, song = its id, arr = the arrangement's hash (older arrangements never count).
// -> [{ id '16>17' | '17@2', at, spot, halts, of (the last tries it was crossed in), pause (ms), score }]
export function flowWeakSpots({ bs, notes, recs, rows, song, hands, arr, tzMin = 0 }) {
  // notes on the sheet and from memory together: a connection that stops him is the same one
  const mine = recs.filter((r) => r && !r.skip && r.song === song && r.hands === hands && r.arr === arr).map((r) => ({ ...r, mem: 0 }));
  const out = [];
  for (const g of flowTransitions(mine, { tzMin })) {
    if (!g.weak) continue;
    const spot = spotOfBar(bs, notes, g.to - 1);
    if (spot && spot.fromBar === g.from - 1) out.push({ id: spotId(bs, spot), at: spot.at, spot, halts: g.halts, of: g.recent, pause: g.pause, score: g.score });
  }
  for (const q of insideSpots(rows, bs)) {
    const n = notes.find((x) => Math.abs(x.t - q.at) < 0.02);
    const spot = n && spotAt(bs, notes, n.t);
    if (spot && !spot.line) out.push({ id: spotId(bs, spot), at: spot.at, spot, halts: q.halts, of: q.of, pause: q.extra, score: Math.round((q.extra * q.halts) / q.of) });
  }
  return out.sort((a, b) => b.score - a.score);
}

// The click for steps 4 and 5: what he chose, else from his own tempo (bpm), else slower than written
export function clickBpm(step, rec, { own = 0, written = 80 } = {}) {
  if (rec && rec.bpm) return rec.bpm;
  const base = own || TRAIN.slowStart * written;
  return Math.round(stepOf(step).k === 'pulse' ? base * TRAIN.pulse : base);
}
