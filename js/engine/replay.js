// js/engine/replay.js: what Flow plays back (stage F5 "Hear it"). Pure: no DOM, no clock, no sound.
//
// A take = { notes: [{ at, m, dur, ring, vel, wrong?, soft?, phone? }], pedal: [{ at, down }], marks: [[at, beat]], ms }
// with every time in ms from the start of the take. js/app/replay.js hands it to the transport and moves the cursor by it.
//
//   mineTake()  his pass exactly as recorded: the stored key rows [ms, midi, velocity, hold, beat, kind] and pedal rows
//               [ms, 1 | 0]. Nothing is quantised: the distance between two notes of the take is their stored distance,
//               the velocity and the hold are his, wrong and extra keys sound too. A row without a velocity or a hold (an
//               old try, a lost note-off) still plays, with the values of REPLAY.
//   refTake()   the written notes at one tempo (his own or the target): score positions times ms per beat.
//   alternate() one take after the other (mine, then correct).
//   together()  both at once, the correct one soft, started on his first right note (the optional overlay).
//   gapSpan()   the part of a pass around one move of the result: the same onsets for both takes.
//   fullTries() the old tries worth hearing again (the "Old takes" list of a piece, js/app/takes.js).

export const REPLAY = {
  vel: 70,      // velocity of a written note, and of a stored key that has none
  hold: 400,    // ms: a key without a stored note-off
  minDur: 40,   // ms: shorter than this a synth gives no sound
  legato: 0.95, // part of its written length a written note sounds (as Listen)
  ringMax: 4000, // ms: how long the phone lets a note ring under the pedal
  turn: 900,    // ms of silence between "mine" and "correct"
  side: 2,      // quarters each side of a move in a one-connection take
};
const EPS = 1e-6;

const endOf = (notes) => notes.reduce((x, n) => Math.max(x, n.at + n.ring), 0);

// How long the ear hears a note: under the pedal it rings on until the pedal comes up.
function rings(notes, pedal) {
  for (const n of notes) {
    const up = n.at + n.dur;
    let down = false, free = null;
    for (const p of pedal) {
      if (p.at <= up) down = p.down;
      else if (down && !p.down) { free = p.at; break; }
    }
    n.ring = down ? Math.max(n.dur, Math.min(REPLAY.ringMax, (free ?? up + REPLAY.ringMax) - n.at)) : n.dur;
  }
}

// keys: rows of the try; ped: its pedal rows; [fromMs, toMs]: the keys struck in this stretch (the whole pass without it);
// written: the song's notes, only to give a right key the hand it belongs to (the screen keys light in its colour);
// evs: the matched onsets of the result (flow.js), where the cursor stands (without them: the beats in the rows)
export function mineTake({ keys, ped = [], written = [], evs = null, fromMs = -Infinity, toMs = Infinity } = {}) {
  const hand = (k) => (k[4] == null || k[5] === 0 ? null : written.find((w) => w.m === k[1] && Math.abs(w.t - k[4]) < EPS)?.h) || null;
  const rows = (keys || []).filter((k) => k && k[0] >= fromMs && k[0] <= toMs).sort((a, b) => a[0] - b[0]);
  if (!rows.length) return { notes: [], pedal: [], marks: [], ms: 0 };
  const base = rows[0][0];
  const notes = rows.map((k) => ({ at: k[0] - base, m: k[1], vel: k[2] > 0 ? k[2] : REPLAY.vel, dur: k[3] == null ? null : Math.max(REPLAY.minDur, k[3]), wrong: k[5] === 0, h: hand(k) }));
  // the next strike of the same key ends the one before it (one key cannot be down twice: a note-off was lost)
  const next = new Map();
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i], again = next.get(n.m);
    if (n.dur == null) n.dur = REPLAY.hold;
    if (again != null && n.at + n.dur >= again) n.dur = Math.max(1, again - n.at - 5);
    next.set(n.m, n.at);
  }
  const span = Math.max(...notes.map((n) => n.at + n.dur));
  const pedal = [];
  let was = false;
  for (const [ms, down] of [...(ped || [])].sort((a, b) => a[0] - b[0])) {
    const at = ms - base;
    if (at <= 0) { was = !!down; continue; }
    if (ms > toMs && at > span) break;
    pedal.push({ at, down: !!down });
  }
  if (was) pedal.unshift({ at: 0, down: true });
  rings(notes, pedal);
  const marks = evs ? evs.filter((e) => e.at >= fromMs && e.at <= toMs).map((e) => [e.at - base, e.t]) : rows.filter((k) => k[4] != null && k[5] !== 0).map((k) => [k[0] - base, k[4]]);
  const ms = Math.max(endOf(notes), pedal.length ? pedal[pedal.length - 1].at : 0);
  if (pedal.length && pedal[pedal.length - 1].down) pedal.push({ at: ms, down: false }); // never left down
  return { notes, pedal, marks, ms };
}

// notes: written notes of the bars and hands; bm: ms per quarter; the onsets from beat `from` to beat `to` (both in)
export function refTake({ notes, bm, from = -Infinity, to = Infinity }) {
  const list = (notes || []).filter((n) => n.t >= from - EPS && n.t <= to + EPS).sort((a, b) => a.t - b.t || a.m - b.m);
  if (!list.length) return { notes: [], pedal: [], marks: [], ms: 0 };
  const base = Number.isFinite(from) ? from : list[0].t;
  const out = list.map((n) => { const dur = Math.max(REPLAY.minDur, n.d * bm * REPLAY.legato); return { at: (n.t - base) * bm, m: n.m, vel: REPLAY.vel, dur, ring: dur, h: n.h || null }; });
  const marks = [];
  for (const n of list) if (!marks.length || n.t > marks[marks.length - 1][1] + EPS) marks.push([(n.t - base) * bm, n.t]);
  return { notes: out, pedal: [], marks, ms: endOf(out) };
}

const moved = (take, by) => ({
  notes: take.notes.map((n) => ({ ...n, at: n.at + by })),
  pedal: take.pedal.map((p) => ({ ...p, at: p.at + by })),
  marks: take.marks.map(([at, b]) => [at + by, b]),
});

// first, then second; parts = where each begins
export function alternate(first, second, gap = REPLAY.turn) {
  const at = first.ms + gap, b = moved(second, at);
  return { notes: [...first.notes, ...b.notes], pedal: [...first.pedal, ...b.pedal], marks: [...first.marks, ...b.marks], ms: at + second.ms, parts: [0, at] };
}

// Both at once: the correct one begins with the first of his keys that stands on its first note, sounds softly and on the
// phone (the same key struck twice on one piano would cut the other off). The cursor follows him.
export function together(mine, ref) {
  if (!mine.notes.length || !ref.notes.length) return mine.notes.length ? mine : ref;
  const first = ref.marks[0], hit = mine.marks.find((q) => q[1] >= first[1] - EPS);
  const by = (hit ? hit[0] : 0) - (hit && hit[1] > first[1] + EPS ? ref.marks.find((q) => q[1] >= hit[1] - EPS)?.[0] ?? 0 : first[0]);
  const shift = Math.max(0, by), b = moved(ref, shift);
  return { notes: [...mine.notes, ...b.notes.map((n) => ({ ...n, soft: true, phone: true }))], pedal: mine.pedal, marks: mine.marks, ms: Math.max(mine.ms, shift + ref.ms) };
}

// Move `i` of a result (flow.js analyse: r.gaps[i] between two onsets of r.evs) with `side` quarters round it: the beats of
// the first and last onset (from, to) and the stretch of his keys that played them (fromMs, toMs). null = not found.
export function gapSpan(r, i, side = REPLAY.side) {
  const g = r && r.gaps[i], evs = r && r.evs;
  if (!g || !evs) return null;
  const k = evs.findIndex((e, j) => j + 1 < evs.length && Math.abs(e.t - g.from) < EPS && Math.abs(evs[j + 1].t - g.to) < EPS && Math.abs(evs[j + 1].at - e.at - g.dt) < 1);
  if (k < 0) return null;
  let lo = k, hi = k + 1;
  // only onwards in the music: where he went back, the take stops
  while (lo > 0 && evs[lo - 1].t < evs[lo].t && evs[lo - 1].t >= g.to - side - EPS) lo--;
  while (hi + 1 < evs.length && evs[hi + 1].t > evs[hi].t && evs[hi + 1].t < g.to + side - EPS) hi++;
  const times = (e) => e.ks.map((x) => x.t);
  return { from: evs[lo].t, to: evs[hi].t, fromMs: Math.min(...times(evs[lo])) - 1, toMs: Math.max(...times(evs[hi])) + 1 };
}

// The beat under the cursor at `ms`: the last note played by then (it waits where he waited, and goes back where he did).
export function beatAtMs(marks, ms) {
  let b = marks.length ? marks[0][1] : null;
  for (const [at, beat] of marks) { if (at > ms) break; b = beat; }
  return b;
}

// The notes sounding at `ms` (for the keys on the screen)
export const soundingAt = (notes, ms) => notes.filter((n) => n.at <= ms && ms < n.at + n.dur && !n.soft);

// Old takes: finished tries from bar 1 that reach bar TAKE_BARS or further (a shorter piece: to its end), newest first.
// pid = the piece without a left-hand pattern; bars = its bar count. Tries of a retired arrangement (`pid-v1`) are his
// playing too and are listed. A stopped run, a run that began later and tapped rhythm are not; a thinned entry whose
// keys the archive did not give back (e.thin) stays out as there is nothing to play.
export const TAKE_BARS = 16;
export function fullTries(log, pid, bars) {
  const need = Math.min(TAKE_BARS, bars);
  return (log || []).filter((e) => {
    if (!e || e.ab || e.win || !e.keys || !e.keys.length || (e.rt && e.rt.s === 'tap')) return false;
    const id = String(e.song || '').split('~')[0];
    if (id !== pid && id !== pid + '-v1') return false;
    const [from, to] = String(e.range || '').split('-').map(Number);
    return from === 0 && to >= need;
  }).sort((a, b) => (b.t || 0) - (a.t || 0));
}
