// Optional pedal practice (0.89.0; mockup approved by Viktor 2026-12-24). Pure: no DOM, no clock.
// Two jobs: where the pedal goes, and whether each change was clean. Never graded: nothing here reaches a bar status, a
// clean run, the lessons or a trainer (Viktor: the pedal is never required, only something he can turn on).
//
// A segment = { from, to } in song beats: foot down just after `from`, up as the note at `to` sounds. A change = the start
// of a segment that begins where the one before it ends. Bars in no segment are played without the pedal, never judged.
//
// Where it goes, first that applies: marks written by hand (song.pedalBars, 1-based bar ranges, one change a bar) >
// the sustain pedal of the imported MIDI file (song.cc64, [[beat, 1|0]]) > suggest(). His own edits per bar go on top,
// stored apart (localStorage PEDAL_KEY): { v: 1, s: { "<song id>|<arrangement>": { "<bar index>": change|hold|none } } }.
import { bars as barsOf } from './song.js';
import { songHash } from './attempts.js';
import { flowOfRow } from './flowstats.js';

const EPS = 1e-6;
export const PEDAL = {
  lateMs: 250, lateBeat: 0.35, // up later than the smaller of the two after the new notes = held too long
  earlyMs: 150,                // a silence before the new notes longer than this = a gap
  againBeat: 1,                // not down again this many beats after the new notes = not pressed again
};
export const PEDAL_KEY = 'piano.pedal.v1';
export const PEDAL_KINDS = ['change', 'hold', 'none'];

/* ---------- where the pedal goes ---------- */

// The app's own suggestion: one change a bar, where the left hand strikes at the bar line. No pedal: no left hand at the
// bar line, or 6 and more different note names in the bar (lines by step would smear).
export function pedalSuggest(notes, bars) {
  const out = [];
  for (const b of bars) {
    const end = b.t + b.len, ns = notes.filter((n) => n.t >= b.t - EPS && n.t < end - EPS);
    const bass = ns.some((n) => n.h === 'L' && Math.abs(n.t - b.t) < EPS), names = new Set(ns.map((n) => n.m % 12)).size;
    if (bass && names < 6) out.push({ from: b.t, to: end });
  }
  return out;
}

export const pedalFromBars = (ranges, bars) => ranges.flatMap(([a, z]) => bars.slice(a - 1, z).map((b) => ({ from: b.t, to: b.t + b.len })));

// The pedal of a MIDI file as segments. A file lifts at the new note and presses just after it, so both are snapped to
// the written notes, and a press within a beat of the lift before it is one change.
export function pedalFromCC(cc, notes) {
  const on = [...new Set(notes.map((n) => n.t))].sort((a, b) => a - b), end = notes.reduce((a, n) => Math.max(a, n.t + n.d), 0);
  const pairs = [];
  let down = null;
  for (const [t, d] of [...cc].sort((a, b) => a[0] - b[0])) {
    if (d && down == null) down = t;
    else if (!d && down != null) { pairs.push([down, t]); down = null; }
  }
  if (down != null) pairs.push([down, end]);
  const out = [];
  for (const [d, u] of pairs) {
    const at = on.filter((t) => t <= d + 0.25 && t >= d - 1);
    let from = at.length ? at[at.length - 1] : d;
    const near = on.reduce((a, t) => (Math.abs(t - u) < Math.abs(a - u) ? t : a), Infinity);
    const to = Math.abs(near - u) <= 0.5 ? near : u, p = out[out.length - 1];
    if (p && from - p.to <= 1 + EPS) from = p.to;
    if (to - from >= 0.5 - EPS) out.push({ from, to });
  }
  return out;
}

// The places before his own edits.
export function pedalBase(song, bars = barsOf(song)) {
  if (!song || !Array.isArray(song.notes) || song.drill) return [];
  if (song.pedalBars) return pedalFromBars(song.pedalBars, bars);
  if (song.cc64 && song.cc64.length) return pedalFromCC(song.cc64, song.notes);
  return pedalSuggest(song.notes, bars);
}

// What one bar does: change (the foot goes up or first goes down in it), hold (down from the bar before), none.
function barKind(segs, b) {
  const end = b.t + b.len, over = segs.filter((s) => s.from < end - EPS && s.to > b.t + EPS);
  if (!over.length) return 'none';
  return over.some((s) => s.from >= b.t - EPS) ? 'change' : 'hold';
}

function applyBar(segs, b, kind) {
  const end = b.t + b.len, out = [];
  for (const s of segs) {
    if (s.from < b.t - EPS) out.push({ from: s.from, to: Math.min(s.to, b.t) });
    if (s.to > end + EPS) out.push({ from: Math.max(s.from, end), to: s.to });
  }
  const prev = kind === 'hold' && out.find((s) => Math.abs(s.to - b.t) < EPS);
  if (prev) prev.to = end; else if (kind !== 'none') out.push({ from: b.t, to: end });
  return out.sort((a, z) => a.from - z.from);
}

export const emptyPedalEdits = () => ({ v: 1, s: {} });
export const validPedalEdits = (o) => !!o && typeof o === 'object' && o.v === 1 && !!o.s && typeof o.s === 'object' && !Array.isArray(o.s);
// A changed arrangement starts clean; its old edits are kept but no longer used.
export const pedalSongKey = (song) => song.id + '|' + songHash(song);
const editsOf = (store, song) => (store && store.s && store.s[pedalSongKey(song)]) || null;

// The places the song screen shows and the check reads: the base with his edits, bar by bar in order.
export function pedalSegs(song, store = null, bars = null) {
  if (!song || !Array.isArray(song.notes) || song.drill) return [];
  const bs = bars || barsOf(song), ed = editsOf(store, song);
  let segs = pedalBase(song, bs);
  if (ed) bs.forEach((b, i) => { if (PEDAL_KINDS.includes(ed[i])) segs = applyBar(segs, b, ed[i]); });
  return segs;
}

// Per bar, for the edit sheet: what it does now, what the app has without him, and whether he changed it.
export function pedalBars(song, store = null) {
  if (!song || !Array.isArray(song.notes) || song.drill) return [];
  const bs = barsOf(song), base = pedalBase(song, bs), now = pedalSegs(song, store, bs), ed = editsOf(store, song) || {};
  return bs.map((b, i) => ({ kind: barKind(now, b), base: barKind(base, b), edited: PEDAL_KINDS.includes(ed[i]) }));
}

// Set one bar (0-based) to change | hold | none; null or the app's own kind = back to the app's. Changes store; returns it.
export function setPedalBar(store, song, i, kind) {
  const k = pedalSongKey(song), ed = store.s[k] || {}, bs = barsOf(song);
  if (!bs[i]) return store;
  if (!PEDAL_KINDS.includes(kind) || kind === barKind(pedalBase(song, bs), bs[i])) delete ed[i]; else ed[i] = kind;
  if (Object.keys(ed).length) store.s[k] = ed; else delete store.s[k];
  return store;
}

// Restore / another device: edits from a backup fill what this device has not set (a bar set here stays).
export function mergePedalEdits(cur, inc) {
  const out = { v: 1, s: JSON.parse(JSON.stringify((cur && cur.s) || {})) };
  let added = 0;
  if (!validPedalEdits(inc)) return { store: out, added };
  for (const [k, ed] of Object.entries(inc.s)) {
    if (!ed || typeof ed !== 'object') continue;
    for (const [i, kind] of Object.entries(ed)) {
      if (!PEDAL_KINDS.includes(kind) || !/^\d+$/.test(i)) continue;
      const m = out.s[k] || (out.s[k] = {});
      if (m[i] == null) { m[i] = kind; added++; }
    }
  }
  return { store: out, added };
}

/* ---------- was each change clean ---------- */

// Measured from HIS OWN new note, not from the click, so it needs no sound delay and works at any pace.
// evs = flow.js analyse() (t: written onset in beats, at: struck ms), keys [{ t, m, hold }], ped [{ t, down }] on the
// keys' clock, segs from pedalSegs, notes = the song's, beatMs = his tempo.
// Returns { n, ok, used, items: [{ beat, kind, ms?, old? }] }; kind = ok | long | caught | gap | again | none | gray.
// none (no pedal pressed around this change) and gray (a note of it missed or not played) are not counted.
export function readPedal({ evs, keys, ped, segs, notes, beatMs, c = PEDAL }) {
  const P = [...ped].sort((a, b) => a.t - b.t), at = (t) => { const e = evs.find((x) => Math.abs(x.t - t) < EPS); return e ? e.at : null; };
  const down = (t) => { let d = false; for (const e of P) { if (e.t > t) break; d = e.down; } return d; };
  const nextUp = (t) => { const e = P.find((x) => !x.down && x.t >= t); return e ? e.t : Infinity; };
  const late = Math.min(c.lateMs, c.lateBeat * beatMs), items = [];
  segs.forEach((s, i) => {
    const p = segs[i - 1];
    if (!p || Math.abs(p.to - s.from) > EPS) return; // the first press after a part without pedal is no change
    const t = at(s.from), t0 = at(p.from), it = { beat: s.from };
    items.push(it);
    if (t == null || t0 == null) { it.kind = 'gray'; return; }
    const stop = at(s.to) ?? t + (s.to - s.from) * beatMs, half = beatMs / 2;
    if (!P.some((e) => e.down && e.t < t && nextUp(e.t) > t0) && !P.some((e) => e.down && e.t >= t - half && e.t < stop - half)) { it.kind = 'none'; return; }
    // the old notes: struck in the segment before, not written to sound on. Only what the PEDAL keeps counts, never a held finger.
    const old = keys.filter((k) => k.t >= t0 - 80 && k.t < t - 80 && k.hold != null && !notes.some((n) => n.m === k.m && n.t < s.from - EPS && n.t + n.d > s.from + EPS));
    let mix = 0, caught = false;
    const who = [];
    for (const k of old) {
      const rel = k.t + k.hold, end = down(rel) ? nextUp(rel) : rel;
      if (end <= rel) continue;
      const over = Math.min(end, stop) - t;
      if (over > late) { mix = Math.max(mix, over); who.push(k.m); if (rel > t - half && P.some((e) => !e.down && e.t > t - half && e.t <= rel)) caught = true; }
    }
    if (mix) { Object.assign(it, { kind: caught ? 'caught' : 'long', ms: Math.round(mix), old: [...new Set(who)] }); return; }
    let sound = -Infinity;
    for (const k of keys) if (k.t < t - 80) { const rel = k.t + (k.hold ?? 1e9); sound = Math.max(sound, down(rel) ? nextUp(rel) : rel); }
    if (t - sound > c.earlyMs && P.some((e) => !e.down && e.t > t0 && e.t < t)) { Object.assign(it, { kind: 'gap', ms: Math.round(t - sound) }); return; }
    if (!down(Math.min(t + c.againBeat * beatMs, stop - 1)) && !P.some((e) => e.down && e.t >= t && e.t <= t + c.againBeat * beatMs)) { it.kind = 'again'; return; }
    it.kind = 'ok';
  });
  const m = items.filter((x) => x.kind !== 'gray' && x.kind !== 'none');
  return { n: m.length, ok: m.filter((x) => x.kind === 'ok').length, used: P.some((e) => e.down), items };
}

// The same for a stored try (or one about to be stored): keys [[ms, midi, vel, hold, ..]], ped [[ms, 1|0]], range, hands.
// Null when the try cannot be read (no keys, another arrangement). Meant for tries that did not wait for the right key.
export function pedalOfRow(e, song, store = null) {
  const bs = song && Array.isArray(song.notes) ? barsOf(song) : null;
  const r = bs && flowOfRow(e, song, bs);
  if (!r || !r.evs.length) return null;
  const [a, b] = e.range.split('-').map(Number), start = bs[a].t, end = bs[b - 1].t + bs[b - 1].len;
  const segs = pedalSegs(song, store, bs).filter((s) => s.from >= start - EPS && s.from < end - EPS);
  const beatMs = r.bm || (e.bpm > 0 ? 60000 / e.bpm : 60000 / (((song.bpm || 80) * (e.tempo || 100)) / 100));
  return readPedal({ evs: r.evs, keys: e.keys.filter(Boolean).map((k) => ({ t: k[0], m: k[1], hold: k[3] })), ped: (e.ped || []).map((p) => ({ t: p[0], down: !!p[1] })), segs, notes: song.notes, beatMs });
}

// The compact field `pd` of a stored try: { n, ok, bad: [[beat, kind, ms]] }. Null = nothing to say (no signal, no
// change judged).
export function pedalSummary(res) {
  if (!res || !res.used || !res.n) return null;
  return { n: res.n, ok: res.ok, bad: res.items.filter((x) => x.kind !== 'ok' && x.kind !== 'gray' && x.kind !== 'none').map((x) => [x.beat, x.kind, x.ms || 0]) };
}
