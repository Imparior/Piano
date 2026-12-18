// Tap tempo and the keys of Find My Tempo (Rhythm Trainer plan 2026-12-18, stage W2 C). Pure: no DOM, no clock.
//
// tapBpm: taps (ms) -> the click tempo. A pause over gapMs starts a new count; the last `keep` taps count; the tempo is the
//   median gap of them (one slow or rushed tap does not move it), from `from` taps on. Out of range -> bpm null, `out` set.
// onsetsOf / matchKeys: the written onsets of a range and the keys he played without a click, in order. Each onset takes
//   the first key whose pitch is one of its pitches within the next `ahead` keys (a wrong key between them is skipped, a
//   chord's other keys within chordMs are skipped); an onset with no such key is missed. -> the points [[beat, ms]] that
//   tempo.js tempoOf reads. The order of the notes decides, never the time: a pause to remember cannot misplace a note.
export const TAP = { gapMs: 2500, min: 30, max: 240, from: 4, keep: 8, ahead: 4, chordMs: 80 };

const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };

// times: ms of every tap so far (oldest first). -> { n (taps in this count), ready, bpm (unit per minute) | null, out (bpm outside min..max) }
export function tapBpm(times, o = {}) {
  const T = { ...TAP, ...o };
  let run = [];
  for (const t of times || []) { if (run.length && t - run[run.length - 1] > T.gapMs) run = []; run.push(t); }
  run = run.slice(-T.keep);
  if (run.length < T.from) return { n: run.length, ready: false, bpm: null, out: false };
  const gaps = run.slice(1).map((t, i) => t - run[i]).filter((g) => g > 0);
  const med = median(gaps);
  if (!med) return { n: run.length, ready: false, bpm: null, out: false };
  const bpm = Math.round(60000 / med);
  const out = bpm < T.min || bpm > T.max;
  return { n: run.length, ready: true, bpm: out ? null : bpm, out, raw: bpm };
}

// notes: [{ t (beat), m (midi) }] of the range. -> [{ b, ms: Set of pitches }] by beat
export function onsetsOf(notes) {
  const by = new Map();
  for (const n of notes || []) {
    const k = Math.round(n.t * 48);
    if (!by.has(k)) by.set(k, { b: k / 48, ms: new Set() });
    by.get(k).ms.add(n.m);
  }
  return [...by.values()].sort((a, b) => a.b - b.b);
}

// keys: [{ ms, m }] note-ons in the order played. -> { pts, matched, total, wrong (keys that matched no onset), done (the last onset was played) }
export function matchKeys(notes, keys, o = {}) {
  const T = { ...TAP, ...o };
  const on = onsetsOf(notes), pts = [];
  let i = 0, used = 0, last = false;
  on.forEach((x, oi) => {
    let j = -1;
    for (let k = i; k < Math.min(keys.length, i + T.ahead + 1); k++) if (x.ms.has(keys[k].m)) { j = k; break; }
    if (j < 0) return;
    const t0 = keys[j].ms;
    pts.push([x.b, t0]);
    used++;
    i = j + 1;
    while (i < keys.length && keys[i].ms - t0 <= T.chordMs && x.ms.has(keys[i].m)) { used++; i++; } // the rest of the chord
    if (oi === on.length - 1) last = true;
  });
  return { pts, matched: pts.length, total: on.length, wrong: Math.max(0, keys.length - used), done: last };
}
