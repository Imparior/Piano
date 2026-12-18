// js/engine/clock.js: one musical clock (Rhythm Trainer plan, stage W1-A, 2026-12-18). Pure: no DOM, no audio.
//
// Musical time is counted in beats, a quarter = 1, as the song data is. A tempo map of segments [beat, at, msPerBeat]
// turns beats into clock time (ms of the audio clock) and back. A tempo change takes effect at the next bar line; a
// restart opens a new segment. The metre grid says which beats click (bar accent, group, beat, subdivision); the count-in
// is bars before the first bar; a loop region runs on in "unwrapped" beats (pass k starts at k × region length), so the
// region wraps at its bar line with no gap. The sequencer hands the transport (js/app/transport.js) every event that falls
// inside the look-ahead window, each exactly once, at its exact map time: nothing is added up from tick to tick, so the
// clock cannot drift however late or uneven the timer is.

const EPS = 1e-6;

// ---------- metre ----------
// The beat unit of a bar in quarters: 2/2 = 2 (half notes), 3/8 = 0.5, 5/8 and 7/8 = 0.5 grouped, compound metres (6/8, 9/8,
// 12/8) = 1.5 (dotted quarters), every other x/4 = 1. groups: clicks per group (5/8 = 3+2, 7/8 = 2+2+3), else one per beat.
export function metreOf(bar) {
  const num = (bar && bar.num) || 4, den = (bar && bar.den) || 4;
  const compound = den === 8 && num % 3 === 0 && num > 3;
  const unit = compound ? 1.5 : 4 / den;
  const len = bar && bar.len ? bar.len : (num * 4) / den;
  const beats = Math.max(1, Math.round(len / unit));
  let groups = null;
  if (den === 8 && !compound && num === 5) groups = [3, 2];
  else if (den === 8 && !compound && num === 7) groups = [2, 2, 3];
  else if (den === 8 && !compound && num > 3 && num % 2 === 0) groups = Array(num / 2).fill(2);
  return { num, den, unit, beats, groups, compound };
}

// Clicks of one bar of `len` quarters (a short bar, a metre change in the middle of a bar, keeps its own length).
// lvl 0 = the bar's first beat (accent), 1 = the first click of a group (5/8, 7/8), 2 = a beat, 3 = a subdivision.
// sub = parts per beat (1 none, 2 eighths, 3 triplets, 4 sixteenths; compound beats split in 3 when sub is 2 or 3).
export function barClicks(bar, sub = 1) {
  const M = metreOf(bar), len = bar.len != null ? bar.len : M.beats * M.unit, out = [];
  const starts = new Set([0]);
  if (M.groups) { let k = 0; for (const g of M.groups) { starts.add(k); k += g; } }
  const parts = M.compound && sub > 1 ? (sub === 4 ? 6 : 3) : Math.max(1, sub | 0);
  for (let k = 0; k * M.unit < len - EPS; k++) {
    out.push({ b: k * M.unit, lvl: k === 0 ? 0 : M.groups && starts.has(k) ? 1 : 2, k, part: 0 });
    for (let p = 1; p < parts; p++) { const b = k * M.unit + (p * M.unit) / parts; if (b < len - EPS) out.push({ b, lvl: 3, k, part: p, parts }); }
  }
  return out;
}

// The clicks from bar `from` up to beat `end` (absolute song beats): [{ b: beats after bar `from` starts, lvl, acc, bar, k }].
export function grid(bs, from, end, sub = 1) {
  const out = [], t0 = bs[from].t;
  for (let i = from; i < bs.length && bs[i].t < end - EPS; i++) {
    for (const c of barClicks(bs[i], sub)) if (bs[i].t + c.b < end - EPS) out.push({ ...c, b: bs[i].t - t0 + c.b, acc: c.lvl === 0, bar: i });
  }
  return out;
}

// Count-in (stage A rule): one bar, two when that bar has fewer than 3 clicks (2/2, 6/8) or the click is under 70 a
// minute. Returns { bars, beats (quarters before the first bar), clicks: [{ b (negative), lvl, k, n (count word index) }] }.
export function countIn(bar, msPerBeat, o = {}) {
  const M = metreOf(bar), len = bar.len != null ? bar.len : M.beats * M.unit;
  const perMin = 60000 / (msPerBeat * M.unit);
  const bars = o.bars || (M.beats < 3 || perMin < 70 ? 2 : 1);
  const clicks = [];
  for (let i = 0; i < bars; i++) for (const c of barClicks({ ...bar, len }, o.sub || 1)) clicks.push({ ...c, b: c.b - (bars - i) * len, cin: true, pass: -1 });
  return { bars, beats: bars * len, clicks };
}

// Auto subdivision (metronome sheet "Auto"): the shortest value that is common in the notes (at least a quarter of the
// onsets need it), in parts per beat unit; none from 100 clicks a minute. notes: [{ t }] in song beats; bar: metre.
export function autoSub(notes, bar, msPerBeat) {
  const M = metreOf(bar), perMin = 60000 / (msPerBeat * M.unit);
  if (perMin >= 100 || !notes || notes.length < 2) return 1;
  const on = [...new Set(notes.map((n) => Math.round(n.t * 48)))].map((k) => k / 48);
  const need = (parts) => on.filter((t) => { const x = ((t % M.unit) + M.unit) % M.unit; return x > EPS && M.unit - x > EPS && Math.abs(x * parts / M.unit - Math.round(x * parts / M.unit)) < 0.02; }).length;
  const off = on.filter((t) => { const x = ((t % M.unit) + M.unit) % M.unit; return x > EPS && M.unit - x > EPS; }).length;
  if (!off) return 1;
  if (M.compound) return 3;
  const n2 = need(2), n3 = need(3), n4 = need(4);
  if (n3 > n2 && n3 >= off * 0.5) return 3;
  if (n4 > n2 && n4 >= Math.max(2, on.length / 4)) return 4;
  return 2;
}

// ---------- tempo map ----------
// segs: [[beat, at, msPerBeat]] in order. at in ms of the clock. Beats are "unwrapped" (a loop counts on).
export function tempoMap(at0, msPerBeat, beat0 = 0) {
  const segs = [[beat0, at0, msPerBeat]];
  const segAtBeat = (b) => { let i = segs.length - 1; while (i > 0 && segs[i][0] > b + EPS) i--; return segs[i]; };
  const segAtTime = (t) => { let i = segs.length - 1; while (i > 0 && segs[i][1] > t + EPS) i--; return segs[i]; };
  const M = {
    segs,
    timeOf: (b) => { const s = segAtBeat(b); return s[1] + (b - s[0]) * s[2]; },
    beatOf: (t) => { const s = segAtTime(t); return s[0] + (t - s[1]) / s[2]; },
    mpb: (b) => segAtBeat(b)[2],
    // a new tempo from beat `b` on (the caller passes a bar line); later segments are dropped
    change(b, msPerBeat) {
      const at = M.timeOf(b);
      while (segs.length > 1 && segs[segs.length - 1][0] >= b - EPS) segs.pop();
      if (segs.length === 1 && segs[0][0] >= b - EPS) { segs[0] = [b, at, msPerBeat]; return M; }
      segs.push([b, at, msPerBeat]);
      return M;
    },
    // the whole map moves by `dt` ms (the job's clock link was read again before anything sounded, transport relink)
    shift(dt) { for (const s of segs) s[1] += dt; return M; },
    // a stop and restart: beat `b` sounds at `at` from now on (a new segment; the old ones stay for the record)
    restart(b, at, msPerBeat = M.mpb(b)) {
      while (segs.length > 1 && segs[segs.length - 1][0] >= b - EPS && segs[segs.length - 1][1] >= at - EPS) segs.pop();
      segs.push([b, at, msPerBeat]);
      return M;
    },
  };
  return M;
}

// The next bar line at or after unwrapped beat `b` of a region (bar lengths `lens` in quarters, looped when `loop`).
export function nextBarLine(lens, b, loop = false) {
  const total = lens.reduce((a, x) => a + x, 0);
  if (b <= EPS) return 0;
  const pass = loop && total > 0 ? Math.floor((b - EPS) / total) : 0;
  let t = pass * total;
  for (let i = 0; ; i = (i + 1) % lens.length) {
    if (t >= b - EPS) return t;
    t += lens[i];
    if (!loop && i === lens.length - 1) return t >= b - EPS ? t : Infinity;
  }
}

// ---------- sequencer ----------
// region: { lens: [bar lengths in quarters], loop, passes (max, Infinity for an endless metronome) }.
// gen(pass) returns that pass's events [{ b (beats from the pass start, may be negative for the count-in on pass -1), ... }].
// step(now, ahead) returns the events whose time is in [cursor, now + ahead), each once, with `at` (map time) and `ub`
// (unwrapped beat); an event already more than `late` ms in the past is dropped (a late click is worse than none) and
// counted in `dropped`.
export function createSeq({ map, region, gen, late = 30 }) {
  const total = region.lens.reduce((a, x) => a + x, 0);
  const maxPass = region.loop ? (region.passes ?? Infinity) : 1;
  let pass = -1, buf = [], bi = 0, done = false;
  const S = { dropped: 0, emitted: 0, pass: () => pass, total };
  const fill = () => {
    while (bi >= buf.length && !done) {
      pass++;
      if (pass >= maxPass) { done = true; return; }
      buf = (gen(pass) || []).map((e) => ({ ...e, pass, ub: pass * total + e.b })).sort((x, y) => x.ub - y.ub || (x.ord || 0) - (y.ord || 0));
      if (pass === 0) { const pre = (gen(-1) || []).map((e) => ({ ...e, pass: -1, ub: e.b })); buf = pre.concat(buf).sort((x, y) => x.ub - y.ub || (x.ord || 0) - (y.ord || 0)); }
      bi = 0;
    }
  };
  S.step = (now, ahead) => {
    const out = [];
    for (;;) {
      fill();
      if (bi >= buf.length) break;
      const e = buf[bi], at = map.timeOf(e.ub);
      if (at >= now + ahead) break;
      bi++;
      if (at < now - late) { S.dropped++; continue; }
      out.push({ ...e, at });
      S.emitted++;
    }
    return out;
  };
  S.over = () => { fill(); return done && bi >= buf.length; };
  // jump: the next event handed out is the first one at or after unwrapped beat `ub` (a resync after the app was away)
  S.seek = (ub) => {
    for (;;) { fill(); if (bi >= buf.length) return; if (buf[bi].ub >= ub - EPS) return; bi++; }
  };
  return S;
}

// ---------- the link between performance.now() and the audio clock ----------
// Samples [perfMs, audioMs] (from AudioContext.getOutputTimestamp(), or performance.now() against currentTime); the
// offset perf − audio is the median of the last `n` samples, so one late read (a slow frame) does not move it.
export function clockLink(n = 9) {
  const offs = [];
  let off = null;
  const L = {
    add(perf, audio) {
      if (!isFinite(perf) || !isFinite(audio)) return L;
      offs.push(perf - audio);
      if (offs.length > n) offs.shift();
      const s = [...offs].sort((a, b) => a - b);
      off = s[(s.length - 1) >> 1];
      return L;
    },
    reset() { offs.length = 0; off = null; return L; },
    ok: () => off !== null,
    perf: (audio) => audio + (off ?? 0),
    audio: (perf) => perf - (off ?? 0),
    off: () => off,
  };
  return L;
}

// ---------- calibration ----------
// Check (step 3): the mean offset of taps against clicks before and after the correction `lat` (ms). Each tap goes to the
// nearest click within half a beat. { n, before, after, spread } or null with fewer than 4 matched taps.
export function calCheck(taps, clicks, lat = 0) {
  if (!clicks.length) return null;
  const bm = clicks.length > 1 ? (clicks[clicks.length - 1] - clicks[0]) / (clicks.length - 1) : 1000;
  const d = [];
  for (const t of taps) {
    let best = null;
    for (const c of clicks) if (best === null || Math.abs(t - c) < Math.abs(t - best)) best = c;
    if (best !== null && Math.abs(t - best) <= bm / 2) d.push(t - best);
  }
  if (d.length < 4) return null;
  const mean = d.reduce((a, x) => a + x, 0) / d.length;
  const s = [...d].sort((a, b) => a - b), med = s[(s.length - 1) >> 1];
  const spread = Math.round(s.map((x) => Math.abs(x - med)).sort((a, b) => a - b)[(s.length - 1) >> 1]);
  return { n: d.length, before: Math.round(mean), after: Math.round(mean - lat), spread };
}

// The latency to use for a run (ms): keys are shifted back by it. Phone click: the calibrated sound delay, else the
// browser's guess. Piano click: the calibrated piano click delay (cfg.lat.pm), else 0 as before.
export function runLatency(lat, src, guess = 0) {
  if (src === 'piano') return lat && lat.pm != null ? lat.pm : 0;
  return lat && lat.ms != null ? lat.ms : guess || 0;
}
