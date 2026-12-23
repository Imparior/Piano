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
//
// Keep Going (o.kg, plan "Guided learning" part 6, W1 B): the clock never stops and one slip is one event, not a row
// of mistakes. Notes that sound together are one onset. An onset is out when none of its notes was played in time (all
// missed, or only matched more than `near` late, the "constant offset behind" case). kgOut (2) out onsets in a row = he
// lost the place: from the first of them the judge stops counting notes and extra keys, and lights the next entry point,
// the first onset at least kgLead (1) beat ahead that starts a bar (o.barStarts, beats; without them every whole beat) or
// holds a long note (kgLong, 2 beats or more). The first right key of that onset inside the `near` window ends the loss
// (back in); an entry point that passes unplayed lights the next one. Excused notes carry s.kgx (index of the loss).
//   summary().lost = [{ bar, beat, back (beat or null), backBar, beats, first (back on the first entry point lit) }] (bar added by summary's barOf), extra counts keys outside
//   the losses only; the raw counts stay in summary().raw. Without o.kg nothing here changes the judge.

export const TIMING_DEFAULTS = { ok: 0.15, okMinMs: 80, near: 0.3, hold: 0.6, minBeats: 1 };
export const KG_DEFAULTS = { kgOut: 2, kgLead: 1, kgLong: 2 };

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

  // Keep Going: onsets in time order, the losses, the onset being judged (gi), the out onsets in a row (run)
  const K = { ...KG_DEFAULTS, ...o };
  const G = [];
  if (c.kg) {
    const by = new Map();
    for (const s of st) { const k = Math.round(s.n.t * 48); if (!by.has(k)) by.set(k, { t: s.n.t, at: s.at, ss: [] }); by.get(k).ss.push(s); }
    const bars = o.barStarts ? new Set(o.barStarts.map((b) => Math.round(b * 48))) : null;
    for (const g of [...by.values()].sort((a, b) => a.t - b.t)) {
      const k = Math.round(g.t * 48);
      g.entry = (bars ? bars.has(k) : k % 48 === 0) || g.ss.some((s) => s.n.d >= K.kgLong - 1e-6);
      G.push(g);
    }
  }
  const lost = []; // { g0 (first out onset), entry (onset lit), back (onset he came back on), t0 (ms), t1 (ms of the key) }
  const extraAt = []; // ms of every extra key (Keep Going counts the ones outside the losses)
  let gi = 0, run = [], cur = null;
  const good = (s) => s.press !== null && (s.j === 'ok' || s.j === 'early' || (s.j === 'late' && s.d <= near()));
  const done = (g) => g.ss.every((s) => s.j);
  const excuse = (g) => { for (const s of g.ss) if (s.kgx === undefined) s.kgx = lost.length - 1; };
  // the next entry point after onset index i, at least kgLead beats after t; excuses the onsets before it
  const light = (i, t) => {
    let j = i + 1;
    while (j < G.length && !(G[j].entry && G[j].at >= t + K.kgLead * beatMs)) excuse(G[j++]);
    cur.entry = j < G.length ? G[j] : null;
    if (cur.entry) cur.lit++;
    gi = j;
  };
  const kgStep = (t) => {
    if (!c.kg) return;
    while (gi < G.length) {
      const g = G[gi];
      if (cur) { // lost: only the lit entry point is watched
        const hit = g.ss.filter(good);
        if (hit.length) { cur.back = g; cur.t1 = Math.min(...hit.map((s) => s.press)); cur = null; run = []; gi++; continue; }
        if (!done(g) && t - g.at <= near()) break;
        excuse(g); light(gi, t); continue;
      }
      if (!done(g)) break;
      if (g.ss.some(good)) run = []; else run.push(gi);
      if (run.length >= K.kgOut) {
        cur = { g0: G[run[0]], entry: null, back: null, t0: G[run[0]].at - near(), t1: null, lit: 0 };
        lost.push(cur);
        for (const i of run) excuse(G[i]);
        run = [];
        light(gi, t);
        continue;
      }
      gi++;
    }
  };
  const inLoss = (t) => lost.some((L) => t >= L.t0 && (L.t1 === null || t < L.t1));
  const counted = () => (c.kg ? extraAt.filter((t) => !inLoss(t)).length : extra);

  return {
    states: st,
    presses,
    get extra() { return counted(); },
    get extraAll() { return extra; },
    inLoss: (t) => !!c.kg && inLoss(t), // Keep Going: t (ms) falls inside a loss
    // Keep Going now: { lost (true while he is lost), entry: beat of the lit entry point or null, losses, back (beat he came back on, last loss) }
    kgNow() {
      const L = lost[lost.length - 1];
      return { on: !!c.kg, lost: !!cur, entry: cur && cur.entry ? cur.entry.t : null, entryNotes: cur && cur.entry ? cur.entry.ss.map((s) => s.n) : [], losses: lost.length, from: L ? L.g0.t : null, back: L && L.back ? L.back.t : null };
    },
    beatAt: (t) => fromBeat + (t - t0) / beatMs,
    // Key pressed at t. Returns { type: 'note', s } with s.j set, or { type: 'extra' }.
    press(m, t) {
      let best = null;
      for (const s of st) if (s.n.m === m && !s.j && (best === null || Math.abs(t - s.at) < Math.abs(t - best.at))) best = s;
      if (!best || Math.abs(t - best.at) > near()) {
        let late = null;
        for (const s of st) if (s.n.m === m && s.j === 'miss' && s.press === null && t - s.at > 0 && t - s.at <= beatMs && (late === null || s.at > late.at)) late = s;
        if (late && !(best && Math.abs(t - best.at) <= Math.abs(t - late.at))) { presses.push(t); late.press = t; late.d = Math.round(t - late.at); late.j = 'late'; kgStep(t); return { type: 'note', s: late, veryLate: true }; }
        if (c.loop && t > endAt() - near() && firstMs.has(m)) return { type: 'ignored' };
        presses.push(t);
        extra++; extraAt.push(t);
        return { type: 'extra', lost: c.kg ? !!cur || inLoss(t) : false };
      }
      presses.push(t);
      best.press = t; best.rel = null; best.d = Math.round(t - best.at);
      best.j = Math.abs(best.d) <= okWin() ? 'ok' : best.d < 0 ? 'early' : 'late';
      kgStep(t);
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
      kgStep(t);
      return out;
    },
    // The result set from outside: a run judged at his own pace (ownpace.js) puts its verdicts on the states itself.
    load(list, n) { presses.length = 0; presses.push(...list); extra = n; },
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
      let raw = 0;
      for (const [k, s] of st.entries()) {
        let what = s.j === 'ok' || s.j === null ? '' : s.j;
        if (s.short && s.j !== 'miss') what = what ? what + '+short' : 'short';
        if (what) raw++;
        if (what && s.kgx === undefined) issues.push({ bar: barOf(s.n), m: s.n.m, h: s.n.h, what, ms: s.d, k });
      }
      const ex = counted();
      if (!c.kg) return { clean: !issues.length && !extra, extra, issues };
      // bars in time: no note lost in them, none missed, early or late
      const bad = new Set(), all = new Set();
      for (const s of st) { const b = barOf(s.n); all.add(b); if (s.kgx !== undefined || /^(miss|early|late)/.test(s.j || '')) bad.add(b); }
      const ls = lost.map((L) => ({ bar: barOf(L.g0.ss[0].n), beat: L.g0.t, back: L.back ? L.back.t : null, backBar: L.back ? barOf(L.back.ss[0].n) : null, beats: L.back ? Math.round((L.back.t - L.g0.t) * 100) / 100 : null, first: !!L.back && L.lit === 1 }));
      return { clean: !issues.length && !ex && !ls.length, extra: ex, issues, lost: ls, bars: { inTime: all.size - bad.size, total: all.size }, raw: { issues: raw, extra } };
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
  let excused = 0;
  for (const s of st) {
    if (s.kgx !== undefined) { excused++; continue; } // Keep Going: inside a loss (one event, counted as lost)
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
  // Keep Going: a run with a loss is never a pass (the tempo goes up only after runs in time with no loss)
  const lostN = T.kgNow ? T.kgNow().losses : 0;
  const pass = total > 0 && !lostN && missed <= c.maxMiss && extra <= c.maxExtra && onBeat >= c.onBeatPass * total - 1e-9;
  return { onBeat, total, missed, extra, lengths: { total: lenTotal, short }, tempo, pace, paceWhy, pass, ...(T.kgNow && T.kgNow().on ? { lost: lostN, excused } : {}) };
}
