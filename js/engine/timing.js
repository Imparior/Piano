// Rhythm mode for songs: real-time judging against a moving playhead. Pure: no DOM, no clock (callers pass ms).
//
// The run has a fixed schedule: beat `fromBeat` of the song sounds at time t0 (ms), one beat lasts beatMs.
// The playhead does not wait. Every expected note gets exactly one verdict:
//   ok     pressed within `ok` of a beat (default 15 %, never tighter than okMinMs = 80 ms) of its onset
//   early  pressed before that window, late = after it, both still within `near` (default 30 % of a beat)
//   miss   not pressed within `near` after its onset
// A press that matches no pending note within `near` is an extra key, with two exceptions:
//   - the right pitch pressed late for a note already marked miss (within one beat of its onset) turns that miss into 'late'
//     (the note was played, just far off), not into miss + extra
//   - with `loop` on, a key at the very end of the run that matches one of the first notes is the start of the next repeat: ignored
// Hold is judged at release, only for notes of minBeats (1 beat) or longer: released before `hold` (default 60 %)
// of the written length = short. Holding longer, up to the next note, is never a mistake.
// Wait mode (Notes) does not use this module: it checks keys only.

export const TIMING_DEFAULTS = { ok: 0.15, okMinMs: 80, near: 0.3, hold: 0.6, minBeats: 1 };

// notes: [{ m, t (beats), d (beats), h, ... }] of the range being played; barOf(note) -> bar index for the summary.
export function createTiming({ notes, beatMs, t0, fromBeat = 0, ...o } = {}) {
  const c = { ...TIMING_DEFAULTS, ...o };
  const st = notes.map((n) => ({ n, at: t0 + (n.t - fromBeat) * beatMs, press: null, rel: null, j: null, d: 0, short: false }));
  let extra = 0;
  const presses = []; // the time of every key that counted (a note or an extra key), for the pace (rhythmScore)
  const near = () => c.near * beatMs;
  const firstBeat = notes.length ? Math.min(...notes.map((n) => n.t)) : 0;
  const firstMs = new Set(notes.filter((n) => n.t < firstBeat + 1 - 1e-6).map((n) => n.m));
  const endAt = () => t0 + (Math.max(...notes.map((n) => n.t + n.d), fromBeat) - fromBeat) * beatMs;
  const okWin = () => Math.max(c.okMinMs, c.ok * beatMs);

  return {
    states: st,
    presses,
    get extra() { return extra; },
    beatAt: (t) => fromBeat + (t - t0) / beatMs,
    // Key pressed at t. Returns { type: 'note', s } with s.j set, or { type: 'extra' }.
    press(m, t) {
      let best = null;
      for (const s of st) if (s.n.m === m && !s.j && (best === null || Math.abs(t - s.at) < Math.abs(t - best.at))) best = s;
      if (!best || Math.abs(t - best.at) > near()) {
        let late = null;
        for (const s of st) if (s.n.m === m && s.j === 'miss' && s.press === null && t - s.at > 0 && t - s.at <= beatMs && (late === null || s.at > late.at)) late = s;
        if (late && !(best && Math.abs(t - best.at) <= Math.abs(t - late.at))) { presses.push(t); late.press = t; late.d = Math.round(t - late.at); late.j = 'late'; return { type: 'note', s: late, veryLate: true }; }
        if (c.loop && t > endAt() - near() && firstMs.has(m)) return { type: 'ignored' };
        presses.push(t);
        extra++; return { type: 'extra' };
      }
      presses.push(t);
      best.press = t; best.rel = null; best.d = Math.round(t - best.at);
      best.j = Math.abs(best.d) <= okWin() ? 'ok' : best.d < 0 ? 'early' : 'late';
      return { type: 'note', s: best };
    },
    // Key released at t. Returns the note state it closes (with short set), or null.
    release(m, t) {
      const s = st.find((x) => x.n.m === m && x.press !== null && x.rel === null);
      if (!s) return null;
      s.rel = t;
      if (s.n.d >= c.minBeats - 1e-6 && t - s.press < c.hold * s.n.d * beatMs) s.short = true;
      return s;
    },
    // Marks notes the playhead has passed without a press. Returns the newly missed states.
    tick(t) {
      const out = [];
      for (const s of st) if (!s.j && t - s.at > near()) { s.j = 'miss'; out.push(s); }
      return out;
    },
    // How much of the note has been held, 0..1 (for the fill on the note block).
    fill(s, t) {
      if (s.press === null) return 0;
      return Math.max(0, Math.min(1, ((s.rel === null ? t : s.rel) - s.press) / (s.n.d * beatMs)));
    },
    // True once the last note has ended (plus the near window).
    over(t) {
      const end = Math.max(...notes.map((n) => n.t + n.d), fromBeat);
      return t > t0 + (end - fromBeat) * beatMs + near();
    },
    // { clean, extra, issues: [{ bar, m, h, what: 'early'|'late'|'miss'|'short'|'early+short'|'late+short', ms, k }] }
    // k = index of the note in the run (to number the notes inside a bar)
    summary(barOf = (n) => n.bar ?? 0) {
      const issues = [];
      for (const [k, s] of st.entries()) {
        let what = s.j === 'ok' || s.j === null ? '' : s.j;
        if (s.short && s.j !== 'miss') what = what ? what + '+short' : 'short';
        if (what) issues.push({ bar: barOf(s.n), m: s.n.m, h: s.n.h, what, ms: s.d, k });
      }
      return { clean: !issues.length && !extra, extra, issues };
    },
  };
}

// Graded Rhythm result of a finished run (redesign stage 2), from a createTiming object (or { states, extra }).
//   onBeat  notes inside the ok window; total expected notes; missed (a note never played counts here too); extra keys
//   lengths { total: notes of minBeats or longer that were played, short: released too early }
//   tempo   'steady' | 'rushing' | 'dragging' | null (cannot tell), pace = played tempo / set tempo (1.06 = 6 % fast).
//           A constant delay (Bluetooth, audio) does not change it. The pace is read from the keys in the order they
//           were played against the written onsets in order (a chord or both hands together = one onset), so it stays
//           right when he runs ahead of the line or falls behind it by more than the judging window. (0.22.3 read it
//           from the judged notes only: once he drifted, keys matched other notes or became extra, and 8 % fast came
//           out as "slower".) When the number of keys does not fit the notes it falls back to the judged notes, and
//           only while few of them are missed or extra (paceMaxOff); else tempo is null, paceWhy 'off'.
//           paceWhy: 'few' (too few notes to tell) | 'off' (too many notes missed or extra to tell) | null
//   pass    at most maxMiss missed notes, at most maxExtra extra keys, at least onBeatPass of the notes on the beat
//           (one missed note may pass: Viktor 2026-12-11, "Да")
// o.offsetMs re-judges every played note with that constant subtracted (tap calibration); misses stay misses.
export const RHYTHM_PASS = { onBeatPass: 0.85, maxMiss: 1, maxExtra: 1, paceTol: 0.05, paceMinNotes: 4, paceMinBeats: 2, paceMaxOff: 0.2 };

// least squares y = a + slope * x over [[x, y]]
function slopeOf(pts) {
  const n = pts.length;
  const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
  let sxy = 0, sxx = 0;
  for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) * (x - mx); }
  return sxx ? sxy / sxx : 0;
}

export function rhythmScore(T, o = {}) {
  const c = { ...TIMING_DEFAULTS, ...RHYTHM_PASS, ...o };
  const st = T.states || [];
  const beatMs = c.beatMs || 0;
  const okWin = Math.max(c.okMinMs, c.ok * beatMs);
  const off = c.offsetMs || 0;
  let onBeat = 0, missed = 0, lenTotal = 0, short = 0;
  const pts = [];
  for (const s of st) {
    if (s.press === null || s.press === undefined || s.j === 'miss' || !s.j) { missed++; continue; }
    const d = (s.d || 0) - off;
    if (Math.abs(d) <= okWin) onBeat++;
    if (s.n.d >= c.minBeats - 1e-6) { lenTotal++; if (s.short) short++; }
    pts.push([s.n.t, s.d || 0]);
  }
  const total = st.length;
  const extra = T.extra || 0;
  let tempo = null, pace = null, paceWhy = null;
  // written onsets in order (notes that sound together are one), keys in order (keys of one chord are one)
  const onsets = [...new Set(st.map((s) => Math.round(s.n.t * 48)))].sort((a, b) => a - b).map((x) => x / 48);
  const enough = (xs) => xs.length >= c.paceMinNotes && xs[xs.length - 1] - xs[0] >= c.paceMinBeats;
  if (beatMs && enough(onsets)) {
    let gap = Infinity;
    for (let i = 1; i < onsets.length; i++) gap = Math.min(gap, onsets[i] - onsets[i - 1]);
    const chord = Math.min(120, 0.25 * gap * beatMs); // keys closer than this are one chord
    const keys = [];
    for (const t of [...(T.presses || [])].sort((a, b) => a - b)) if (!keys.length || t - keys[keys.length - 1] > chord) keys.push(t);
    let msPerBeat = null;
    if (keys.length === onsets.length) msPerBeat = slopeOf(onsets.map((b, i) => [b, keys[i]]));
    else if (enough(pts.map((p) => p[0]).sort((a, b) => a - b)) && missed + extra <= c.paceMaxOff * total) msPerBeat = beatMs + slopeOf(pts);
    if (msPerBeat !== null && msPerBeat > 0) {
      pace = Math.round((beatMs / msPerBeat) * 100) / 100;
      tempo = pace > 1 + c.paceTol ? 'rushing' : pace < 1 - c.paceTol ? 'dragging' : 'steady';
    } else paceWhy = 'off';
  } else paceWhy = 'few';
  const pass = total > 0 && missed <= c.maxMiss && extra <= c.maxExtra && onBeat >= c.onBeatPass * total - 1e-9;
  return { onBeat, total, missed, extra, lengths: { total: lenTotal, short }, tempo, pace, paceWhy, pass };
}
