// Find My Tempo and the tempo offers (Rhythm Trainer plan 2026-12-18, stage W1 B). Pure: no DOM, no clock.
//
// The musical tempo of a piece he plays without a click, read from the written onsets, never from the speed of key presses:
//   - one point per written onset: [beat, ms of its first right key]; keys of one chord (within chordMs) are one onset,
//     wrong keys are left out (the caller passes right keys only)
//   - each gap between two onsets gives ms per beat = gap / its written length in beats, so an eighth and a quarter give the
//     same answer when the rhythm is right
//   - stops are left out: gaps over stopHi x the median (time to remember) and under slipLo x the median (slips)
//   - tempo = median of the rest weighted by beats; spread = weighted median distance from it (share of a beat)
//   - confidence: good with good.n+ gaps and spread under good.spread, fair with fair.n+, else low ("play it once more")
//   - a rhythm check: eighth gaps must be about half of quarter gaps (within evenTol); if not, `off` is set (and `even` when the
//     eighths were as long as quarters) and the number is not a musical tempo (confidence low)
// Beats are quarter notes (song note.t), bpm = quarters per minute, the unit of song.bpm and of every run's bpm field.
//
// Start tempo (Viktor 2026-12-18, plan question 2): 85 % of his own tempo, rounded to 2 bpm, never above the written tempo,
// never below 60 unless his own is under 70. Without his own tempo: 75 % of the written, at least 60 bpm (was 60 % = 50.4).
//
// Offers (between runs only, never in the middle of one; the caller may switch them off):
//   up      3 clean tries in a row at this tempo (85 %+ on time, no stop, steady): +4 bpm below 100, +5 from 100
//   down    2 lost runs in a row (under 60 % on time, or a stop, or 2+ slips), or late on average more than 15 % of a beat
//   faster  he plays 8 %+ faster than the click in 2 runs in a row: the set tempo may be too slow for him (asked first: a
//           run that runs ahead of the click also looks lost)
export const TEMPO = {
  chordMs: 80, stopHi: 2, slipLo: 0.5, minGaps: 4,
  good: { n: 16, spread: 0.12 }, fair: { n: 8 }, evenTol: 0.2,
  start: 0.85, startNone: 0.75, round: 2, floor: 60, floorIf: 70,
  up: { runs: 3, onTime: 0.85, stab: 0.1, small: 4, big: 5, bigFrom: 100 },
  down: { runs: 2, onTime: 0.6, hitches: 2, late: 0.15, by: 5, min: 30 },
  faster: { pace: 1.08, runs: 2 },
};

const wmedian = (xs) => { // [[value, weight]]
  const s = xs.filter((x) => x[1] > 0).sort((a, b) => a[0] - b[0]);
  const tot = s.reduce((a, x) => a + x[1], 0);
  if (!tot) return null;
  let acc = 0;
  for (const [v, w] of s) { acc += w; if (acc >= tot / 2 - 1e-9) return v; }
  return s[s.length - 1][0];
};
const median = (a) => { const s = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };

// pts: [[beat, ms]] of one run (any order; several keys on one beat: the first counts). -> gaps [{ b (beat it leaves), db, dt, v }]
export function tempoGaps(pts, o = {}) {
  const chordMs = o.chordMs ?? TEMPO.chordMs;
  const by = new Map();
  for (const [b, t] of pts) { const k = Math.round(b * 48); if (t == null || !isFinite(t)) continue; if (!by.has(k) || t < by.get(k)[1]) by.set(k, [k / 48, t]); }
  const s = [...by.values()].sort((x, y) => x[0] - y[0]);
  const out = [];
  for (let i = 1; i < s.length; i++) {
    const db = s[i][0] - s[i - 1][0], dt = s[i][1] - s[i - 1][1];
    if (db <= 0 || dt <= chordMs) continue; // keys out of order, or a written gap played as one chord
    out.push({ b: s[i - 1][0], to: s[i][0], db, dt, v: dt / db });
  }
  return out;
}

// runs: [[[beat, ms], ...], ...] (one list per run; gaps never join two runs). -> null (too few gaps) or
// { bpm, msPerBeat, keptMs (mean ms per beat over the kept gaps), spread, n, conf: 'good'|'fair'|'low', off, even, ratio, stops: [{ beat, ms }], slips }
export function tempoOf(runs, o = {}) {
  const T = { ...TEMPO, ...o };
  const gaps = runs.flatMap((r) => tempoGaps(r, T));
  if (gaps.length < T.minGaps) return null;
  const m0 = wmedian(gaps.map((g) => [g.v, g.db]));
  const keep = gaps.filter((g) => g.v <= T.stopHi * m0 && g.v >= T.slipLo * m0);
  if (keep.length < T.minGaps) return null;
  const mpb = wmedian(keep.map((g) => [g.v, g.db]));
  // the tempo he keeps over the run (stops and slips left out): beats of the kept gaps over their time, so a grid on it does
  // not drift away from his keys the way a median gap can (the judge puts its own-tempo grid on this one)
  const keptMs = keep.reduce((a, g) => a + g.dt, 0) / keep.reduce((a, g) => a + g.db, 0);
  const spread = wmedian(keep.map((g) => [Math.abs(g.v - mpb) / mpb, g.db]));
  const stops = gaps.filter((g) => g.v > T.stopHi * m0).map((g) => ({ beat: g.b, ms: Math.round(g.dt - g.db * mpb) }));
  const slips = gaps.length - keep.length - stops.length;
  // the rhythm check: eighths about half of quarters
  const e8 = keep.filter((g) => Math.abs(g.db - 0.5) < 1e-6).map((g) => g.dt), e4 = keep.filter((g) => Math.abs(g.db - 1) < 1e-6).map((g) => g.dt);
  const ratio = e8.length >= 3 && e4.length >= 3 ? median(e8) / median(e4) : null;
  const off = ratio != null && Math.abs(ratio / 0.5 - 1) > T.evenTol; // eighths not about half of quarters
  const even = off && ratio > 0.5; // eighths played about as long as quarters: key presses, not the written rhythm
  const n = keep.length;
  const conf = off ? 'low' : n >= T.good.n && spread < T.good.spread ? 'good' : n >= T.fair.n ? 'fair' : 'low';
  return { bpm: Math.round((60000 / mpb) * 10) / 10, msPerBeat: Math.round(mpb * 10) / 10, keptMs: Math.round(keptMs * 10) / 10, spread: Math.round(spread * 1000) / 1000, n, conf, off, even, ratio: ratio == null ? null : Math.round(ratio * 100) / 100, stops, slips };
}

// The start tempo from his own tempo (bpm) and the written one. own null: no reading yet.
export function startTempo(own, written, o = {}) {
  const T = { ...TEMPO, ...o };
  const r = (x) => Math.round(x / T.round) * T.round;
  if (!own) return Math.min(written, Math.max(T.floor, r(written * T.startNone)));
  let s = r(own * T.start);
  if (own >= T.floorIf) s = Math.max(T.floor, s);
  return Math.max(20, Math.min(written, s));
}

// The points of one logged song run: [[beat, ms]] of its right keys (key rows [ms, m, vel, hold, beat, ok]), inside [b0, b1).
export function runPoints(e, b0 = -Infinity, b1 = Infinity) {
  if (!e || !Array.isArray(e.keys)) return [];
  return e.keys.filter((k) => k && k[5] === 1 && k[4] != null && k[4] >= b0 - 1e-6 && k[4] < b1 - 1e-6).map((k) => [k[4], k[0]]);
}

// His own tempo on bars [from, to) of a song, read quietly from the Learn and Recall runs in the log (they store every key
// with its written beat; no click there). Only runs of this song (and arrangement, when the log says it), the last `days`
// days, newest `max` runs. bs: bar list of the song. -> tempoOf result + { runs } or null.
export function tempoFromLog(log, song, from, to, bs, o = {}) {
  const { now = Date.now(), days = 14, max = 40, arr = null } = o;
  const b0 = bs[from] ? bs[from].t : 0, b1 = to < bs.length ? bs[to].t : Infinity;
  const runs = [];
  for (let i = (log || []).length - 1; i >= 0 && runs.length < max; i--) {
    const e = log[i];
    if (!e || e.song !== song.id || (arr && e.arr && e.arr !== arr) || !(e.mode === 'notes' || e.mode === 'recall') || !Array.isArray(e.keys) || (e.t && now - e.t > days * 864e5)) continue;
    const pts = runPoints(e, b0, b1);
    if (pts.length >= 3) runs.push(pts);
  }
  const r = tempoOf(runs, o);
  return r && { ...r, runs: runs.length };
}

// The start tempo of bars [from, to) in % of the written tempo (2 decimals, as cfg.song.tempo stores it), from his Learn
// and Recall runs. -> { pct, bpm, own (bpm or null), conf }
export function startPct(log, song, from, to, bs, o = {}) {
  const t = tempoFromLog(log, song, from, to, bs, o);
  const own = t && t.conf !== 'low' ? t.bpm : null;
  const bpm = startTempo(own, song.bpm, o);
  return { pct: Math.round((bpm * 10000) / song.bpm) / 100, bpm, own, conf: t ? t.conf : null };
}

// The next tempo up from bpm (+4 below 100, +5 from 100), never above max.
export const tempoUp = (bpm, max = Infinity) => Math.min(max, Math.round(bpm) + (bpm < TEMPO.up.bigFrom ? TEMPO.up.small : TEMPO.up.big));

// An offer from his last judged runs at this range, newest last: [{ bpm, onTime (0..1), stops, hitches, stab, late (mean
// offset, share of a beat, + = late), pace }] (judgeRun numbers). bpm: the tempo set now; written: the piece's tempo.
// -> null or { kind: 'up'|'down'|'faster', to (bpm), why }
export function tempoOffer(runs, bpm, written, o = {}) {
  const T = { ...TEMPO, ...o };
  const at = runs.filter((r) => r && Math.abs(r.bpm - bpm) < 0.6);
  const last = (k) => at.slice(-k);
  const clean = (r) => r.onTime >= T.up.onTime && !r.stops && !r.hitches && (r.stab == null || r.stab <= T.up.stab);
  const lost = (r) => r.onTime < T.down.onTime || r.stops > 0 || r.hitches >= T.down.hitches;
  const f = last(T.faster.runs);
  if (f.length === T.faster.runs && f.every((r) => r.pace != null && r.pace >= T.faster.pace)) {
    const to = Math.min(written, Math.round((bpm * Math.min(...f.map((r) => r.pace))) / 2) * 2);
    if (to > bpm) return { kind: 'faster', to, why: `You play about ${Math.round(bpm * f[f.length - 1].pace)} bpm, faster than the click: ${Math.round(bpm)} may be too slow for you.` };
  }
  const d = last(T.down.runs);
  if (d.length === T.down.runs && (d.every(lost) || d.every((r) => r.late != null && r.late > T.down.late))) {
    const to = Math.max(T.down.min, Math.round(bpm) - T.down.by);
    if (to < bpm) return { kind: 'down', to, why: d.every(lost) ? `The last ${T.down.runs} tries lost the beat.` : `The last ${T.down.runs} tries came late on average.` };
  }
  const u = last(T.up.runs);
  if (u.length === T.up.runs && u.every(clean)) {
    const to = tempoUp(bpm, written);
    if (to > bpm) return { kind: 'up', to, why: `${T.up.runs} clean tries in a row at ${Math.round(bpm)} bpm.` };
  }
  return null;
}
