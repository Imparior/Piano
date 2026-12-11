// Automatic fingering for notes that have none (imported MIDI songs; built-in pieces carry hand-written fingers).
// Pure: no DOM. Per hand, notes that start together are one event; a chord gets a fixed spread by its span, a single note
// gets the finger with the lowest total cost over the line (Viterbi over fingers 1..5). Costs follow the finger-pair
// spans of Parncutt et al. (1997), simplified: a pair of fingers is relaxed, comfortable or practical over some distance
// in semitones; the same finger on another key, a long finger crossing over a long finger and the thumb on a black key
// in a crossing cost more. Left hand = mirror image (the thumb is on top).
// Only notes with f = 0 change; written fingers stay and anchor the line.

const EPS = 1 / 48;
const BLACK = [1, 3, 6, 8, 10];
// [minPrac, minComf, minRel, maxRel, maxComf, maxPrac]: distance from the lower-numbered finger to the higher one,
// semitones, right hand going up (negative = the higher finger crosses over the thumb / the thumb passes under).
const SPAN = {
  12: [-5, -3, 1, 5, 8, 10], 13: [-4, -2, 3, 7, 10, 12], 14: [-3, -1, 5, 9, 12, 14], 15: [-1, 1, 7, 10, 13, 15],
  23: [1, 1, 1, 2, 3, 5], 24: [1, 1, 3, 4, 5, 7], 25: [2, 2, 5, 6, 8, 10],
  34: [1, 1, 1, 2, 2, 4], 35: [1, 1, 3, 4, 5, 7], 45: [1, 1, 1, 2, 3, 5],
};

// Cost of playing key m2 with finger f2 right after key m1 with finger f1 (right-hand pitches; mirror the left hand first).
export function stepCost(m1, f1, m2, f2) {
  if (m1 === m2) return f1 === f2 ? 0 : 1.5; // a repeated key: keep the finger
  if (f1 === f2) return 8 + Math.abs(m2 - m1) * 0.5; // the same finger on another key = a jump of the hand
  const lo = Math.min(f1, f2), hi = Math.max(f1, f2);
  const dist = f1 === lo ? m2 - m1 : m1 - m2; // pitch of the higher finger minus pitch of the lower one
  const [p0, c0, r0, r1, c1, p1] = SPAN[lo * 10 + hi];
  let c = 0;
  if (dist < r0) c += r0 - dist;
  if (dist > r1) c += dist - r1;
  if (dist < c0) c += 2 * (c0 - dist);
  if (dist > c1) c += 2 * (dist - c1);
  if (dist < p0 || dist > p1) c += 10; // the hand has to move
  if (lo === 1 && dist < 0) { // a crossing: the thumb under or a finger over it
    c += 1;
    if (BLACK.includes(((f1 === 1 ? m1 : m2) % 12 + 12) % 12)) c += 2; // thumb on a black key in a crossing
  }
  if (f2 === 4) c += 0.3; // the ring finger is weak
  return c;
}

// Fingers for a chord of n keys (sorted from the thumb side), by its span in semitones.
export function chordFingers(span, n) {
  if (n <= 1) return [1];
  if (n === 2) return span <= 2 ? [1, 2] : span <= 4 ? [1, 3] : span <= 6 ? [1, 4] : [1, 5];
  if (n === 3) return span <= 4 ? [1, 2, 3] : span <= 6 ? [1, 2, 4] : span <= 8 ? [1, 3, 5] : [1, 2, 5];
  if (n === 4) return span <= 7 ? [1, 2, 3, 4] : span <= 10 ? [1, 2, 3, 5] : [1, 2, 4, 5];
  return [1, 2, 3, 4, 5].slice(0, 5);
}

// Fill f = 0 notes of one hand (array of notes, any order). Returns the same note objects, changed in place.
function fingerHand(notes, h) {
  const sgn = h === 'L' ? -1 : 1; // mirror the left hand: its thumb is on the higher key
  const evs = [];
  for (const n of [...notes].sort((a, b) => a.t - b.t || a.m - b.m)) {
    const e = evs[evs.length - 1];
    if (e && Math.abs(e.t - n.t) < EPS) e.ns.push(n);
    else evs.push({ t: n.t, ns: [n] });
  }
  // chords: written fingers stay; the rest by span (sorted from the thumb side)
  for (const e of evs) {
    if (e.ns.length < 2 || e.ns.every((n) => n.f)) continue;
    const ns = [...e.ns].sort((a, b) => sgn * (a.m - b.m)); // thumb side first
    const span = Math.abs(ns[0].m - ns[ns.length - 1].m);
    const fs = chordFingers(span, Math.min(5, ns.length));
    ns.forEach((n, i) => { if (!n.f) n.f = fs[Math.min(i, fs.length - 1)]; });
  }
  // single-note line: second-order Viterbi over (finger before, finger now), so a hand shift shows: the same finger on
  // two different keys two notes apart costs extra. A written finger is fixed; a chord starts a new position.
  const runs = [[]];
  for (const e of evs) { if (e.ns.length > 1) runs.push([]); else runs[runs.length - 1].push(e.ns[0]); }
  for (const run of runs) if (run.length) viterbi(run, sgn);
  return notes;
}

const SHIFT = 4; // the same finger on another key two notes apart: the hand moved
function viterbi(run, sgn) {
  const F = [1, 2, 3, 4, 5], ok = (n, f) => !n.f || n.f === f;
  const m = run.map((n) => sgn * n.m);
  // layer k: cost[a][b] = best cost with finger a on note k-1 and b on note k (a = 0 for k = 0)
  let cost = [F.map((b) => (ok(run[0], b) ? (b === 4 ? 0.3 : 0) : Infinity))];
  const backs = [];
  for (let k = 1; k < run.length; k++) {
    const nc = [], bk = [];
    for (let a = 0; a < 5; a++) {
      nc.push([]); bk.push([]);
      for (let b = 0; b < 5; b++) {
        if (!ok(run[k], F[b])) { nc[a].push(Infinity); bk[a].push(-1); continue; }
        let best = Infinity, bi = -1;
        const rows = k === 1 ? [0] : [0, 1, 2, 3, 4];
        for (const z of rows) {
          const prevC = k === 1 ? cost[0][a] : cost[z][a];
          if (prevC === Infinity) continue;
          let c = prevC + stepCost(m[k - 1], F[a], m[k], F[b]);
          if (k > 1 && F[z] === F[b] && m[k - 2] !== m[k]) c += SHIFT;
          if (c < best) { best = c; bi = z; }
        }
        nc[a].push(best); bk[a].push(bi);
      }
    }
    cost = nc; backs.push(bk);
  }
  // pick the best end state and walk back
  if (run.length === 1) { const b = cost[0].indexOf(Math.min(...cost[0])); if (!run[0].f) run[0].f = F[b]; return; }
  let ba = 0, bb = 0, best = Infinity;
  for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) if (cost[a][b] < best) { best = cost[a][b]; ba = a; bb = b; }
  const fs = new Array(run.length);
  fs[run.length - 1] = bb; fs[run.length - 2] = ba;
  for (let k = run.length - 1; k >= 2; k--) { const z = backs[k - 1][fs[k - 1]][fs[k]]; fs[k - 2] = z; }
  run.forEach((n, i) => { if (!n.f) n.f = F[fs[i]]; });
}

// A song whose notes all have a finger: notes with f = 0 get one, written fingers stay. Returns the same song when every
// note already has a finger, else a copy with new note objects.
export function fingerSong(song) {
  if (!song || !Array.isArray(song.notes) || song.notes.every((n) => n.f)) return song;
  const notes = song.notes.map((n) => ({ ...n }));
  for (const h of ['R', 'L']) fingerHand(notes.filter((n) => n.h === h), h);
  return { ...song, notes };
}
