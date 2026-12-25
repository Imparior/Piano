// Microphone probe (stage 1 of audio recording): pure measurements, no DOM.

const HOP = 80;
const WIN = 512;
// Where the flux peaks sits this far before the real onset (measured on synthetic notes, test/micprobe.test.js).
export const BIAS = 0.0115;

export const db = (v) => (v > 0 ? 20 * Math.log10(v) : -Infinity);
export const fmtDb = (v) => (Number.isFinite(v) ? v.toFixed(1) : 'silence');

export function quantile(a, q) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, lo = Math.floor(i);
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo);
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const u = i + k, v = u + len / 2;
        const tr = re[v] * cr - im[v] * ci, ti = re[v] * ci + im[v] * cr;
        re[v] = re[u] - tr; im[v] = im[u] - ti; re[u] += tr; im[u] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

// Mono signal brought down to about 16 kHz by averaging.
export function downsample(x, sr) {
  const f = Math.max(1, Math.round(sr / 16000));
  const y = new Float32Array(Math.floor(x.length / f));
  for (let i = 0; i < y.length; i++) { let s = 0; for (let k = 0; k < f; k++) s += x[i * f + k]; y[i] = s / f; }
  return { y, sr: sr / f };
}

// Spectral flux: how much new energy appears every 5 ms. frame i is at time (i * HOP + HOP + WIN / 2) / sr.
export function flux(x, sr) {
  const { y, sr: r } = downsample(x, sr);
  const frames = Math.max(0, Math.floor((y.length - WIN) / HOP) + 1);
  const out = new Float32Array(Math.max(0, frames - 1));
  const hann = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1)));
  const re = new Float64Array(WIN), im = new Float64Array(WIN);
  let prev = null;
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < WIN; i++) { re[i] = y[f * HOP + i] * hann[i]; im[i] = 0; }
    fft(re, im);
    const mag = new Float32Array(WIN / 2 + 1);
    for (let k = 0; k <= WIN / 2; k++) mag[k] = Math.log1p(200 * Math.hypot(re[k], im[k]));
    if (prev) { let s = 0; for (let k = 0; k <= WIN / 2; k++) if (mag[k] > prev[k]) s += mag[k] - prev[k]; out[f - 1] = s; }
    prev = mag;
  }
  const med = quantile(Array.from(out), 0.5) || 0;
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, out[i] - med);
  return { v: out, hop: HOP / r, t0: (HOP + WIN / 2) / r };
}

const at = (fl, t) => {
  const p = (t - fl.t0) / fl.hop, i = Math.floor(p);
  if (i < 0 || i + 1 >= fl.v.length) return 0;
  return fl.v[i] + (fl.v[i + 1] - fl.v[i]) * (p - i);
};

// Keys pressed together are one onset.
export function onsetTimes(times) {
  const out = [];
  for (const t of [...times].sort((a, b) => a - b)) if (!out.length || t - out[out.length - 1] > 0.03) out.push(t);
  return out;
}

function bestOffset(fl, notes, lo, hi) {
  const n = Math.round((hi - lo) * 1000) + 1, sc = new Float64Array(n);
  let best = 0;
  for (let i = 0; i < n; i++) {
    const o = lo + i / 1000 - BIAS;
    for (const t of notes) sc[i] += at(fl, t + o);
    if (sc[i] > sc[best]) best = i;
  }
  let second = 0; // the best score away from the winner: near 1 means the choice is a guess
  for (let i = 0; i < n; i++) if (Math.abs(i - best) > 60 && sc[i] > second) second = sc[i];
  return { off: lo + best / 1000, ratio: sc[best] > 0 ? second / sc[best] : 1 };
}

// notes: MIDI note-on times in seconds from the recorder start. Offset > 0: the sound comes later than the MIDI time.
export function sync(fl, notes, { lo = -0.3, hi = 0.6 } = {}) {
  const on = onsetTimes(notes);
  if (on.length < 8) return { total: on.length, offset: null };
  const { off, ratio } = bestOffset(fl, on, lo, hi);
  const peaks = Array.from(fl.v).filter((v) => v > 0), floor = (quantile(peaks, 0.5) || 0) * 3;
  const dev = [];
  for (const t of on) {
    const want = t + off - BIAS;
    let top = 0, where = 0;
    for (let d = -0.06; d <= 0.06; d += fl.hop) { const v = at(fl, want + d); if (v > top) { top = v; where = d; } }
    if (top > floor) dev.push(Math.abs(where));
  }
  const res = { total: on.length, offset: off, ratio, matched: dev.length, dev: quantile(dev, 0.5), dev90: quantile(dev, 0.9) };
  const third = Math.floor(on.length / 3);
  if (third >= 12) {
    res.first = bestOffset(fl, on.slice(0, third), off - 0.1, off + 0.1).off;
    res.last = bestOffset(fl, on.slice(-third), off - 0.1, off + 0.1).off;
  }
  return res;
}

// Stretches of at least 1 s where the file holds (nearly) pure digital silence: the phone cut the microphone.
export function silentRuns(x, sr, win = 0.25) {
  const n = Math.round(win * sr), runs = [];
  let from = null;
  for (let i = 0, k = 0; i < x.length; i += n, k++) {
    let top = 0;
    for (let j = i; j < Math.min(x.length, i + n); j++) { const a = Math.abs(x[j]); if (a > top) top = a; }
    if (top < 1e-4) { if (from === null) from = k * win; } else if (from !== null) { runs.push([from, k * win]); from = null; }
  }
  if (from !== null) runs.push([from, x.length / sr]);
  return runs.filter(([a, b]) => b - a >= 1);
}

// Running totals of the raw microphone signal (blocks come from the meter worklet).
export function levels() {
  return { n: 0, ch: 0, peak: [0, 0], clip: 0, sumL: 0, sumR: 0, sumDiff: 0, quiet: { s: 0, n: 0 }, loud: 0 };
}

export function addBlock(l, b, t) {
  l.ch = Math.max(l.ch, b.ch);
  l.n += b.n;
  l.peak[0] = Math.max(l.peak[0], b.peakL); l.peak[1] = Math.max(l.peak[1], b.peakR);
  l.clip += b.clip;
  l.sumL += b.sqL; l.sumR += b.sqR; l.sumDiff += b.sqDiff;
  if (t > 0.5 && t < 5) { l.quiet.s += b.sqL; l.quiet.n += b.n; }
  l.loud = Math.max(l.loud, Math.sqrt(b.sqL / b.n));
  return l;
}

export function stereoWord(l, channels) {
  if (channels < 2 || l.ch < 2) return 'mono (one channel)';
  const d = db(Math.sqrt(l.sumDiff / (l.sumL + l.sumR || 1)));
  return d < -40 ? `two identical channels, so mono${Number.isFinite(d) ? ` (difference ${fmtDb(d)} dB)` : ''}` : `real stereo (channel difference ${fmtDb(d)} dB)`;
}
