// Mastery from attempts (plan "Learn vs Perform", stage W1-A). Pure: no DOM, no clock (callers pass now and a tz).
// Reads the attempts of attempts.js; never lifetime totals.
//
//   readSong(log, song, opts)      every logged attempt of one piece (or pattern variant), read, oldest first
//   bucketStats(list, opts)        one comparable bucket: first 5 / last 5, best 3 in a row, streaks, trends, tempo, days
//   barStatus(list, bar, hands)    status of one bar and hands: New .. Retained + attention flag and reasons
//   songStatus(list, song, opts)   every bar and hands; fragment(from, to, hands) = the lowest bar
//   retention(list, opts)          cold set against the sitting before: four lines, each only with data
//   trouble(list, song, opts)      trouble bars, beats and seams; apart fine / together not; was hard, now steady
//
// Statuses (MASTERY in attempts.js holds every number):
//   new         no attempt on the bar
//   exploring   fewer than 3 finished Learn attempts
//   learning    3 or more
//   improving   6 or more, and problem events in the last 3 at most 60 % of the first 3 (or of the 3 before them)
//   consistent  4 of the last 5 finished Learn attempts clean, the clean ones from at least 2 sittings
//   ready       consistent, and the real pace of the last 3 clean ones at least 70 % of the original tempo
//   verified    2 Perform passes of the bar in separate attempts at 90 % tempo or more (at 70-89 %: verified, at: 70);
//               independent of the Learn stage. "From memory" is a mark (mem), not a condition (Viktor 2026-12-13).
//   retained    verified, and a cold Perform attempt (12 h+ after the attempt before it) passed 20 h+ after verification
// Down: after verification two failed Perform attempts in a row, or a failed cold one: back to consistent, attention.
// A Perform attempt passes a bar when it was finished and none of its issues fell in the bar.
// Attention (orange, a flag on any stage): last 5 Learn worse than the 5 before by half or more; 15 finished attempts
// without reaching improving; a stop into the bar in 2 of the last 3 Learn runs that crossed into it; the last cold
// attempt failed; both hands two stages under each hand alone (when each hand alone is consistent or better);
// slipped from verified. Statuses recommend only: nothing is locked.

import { MASTERY, readAttempt, mean, songHash } from './attempts.js';
import { bars } from './song.js';
import { dayOf } from './session.js';

export const STATUSES = ['new', 'exploring', 'learning', 'improving', 'consistent', 'ready', 'verified', 'retained'];
export const STATUS_NAME = { new: 'New', exploring: 'Exploring', learning: 'Learning', improving: 'Improving', consistent: 'Consistent', ready: 'Performance ready', verified: 'Verified', retained: 'Retained' };
// Map colours of the plan: grey not started, blue learning, green steady; orange comes from the attention flag.
export const STATUS_COLOR = { new: 'grey', exploring: 'blue', learning: 'blue', improving: 'blue', consistent: 'green', ready: 'green', verified: 'green', retained: 'green' };
const rank = (s) => STATUSES.indexOf(s);

// Every attempt of one piece, read, oldest first. opts = { id (log song id, default song.id), barList?, all: keep
// uncounted ones too (default false) }. Attempts of another arrangement (arr differs) are left out.
export function readSong(log, song, opts = {}) {
  const id = opts.id || song.id, barList = opts.barList || bars(song), arr = songHash(song);
  const out = [];
  for (const e of log || []) {
    if (!e || e.song !== id || (e.arr && e.arr !== arr)) continue;
    const A = readAttempt(e, { song, barList, arr });
    if (opts.all || A.counted) out.push(A);
  }
  return out.sort((a, b) => a.t - b.t);
}

// Sittings: attempts with no gap over MASTERY.sittingMin minutes. Returns the sitting index per attempt (same order).
export function sittings(list) {
  let s = 0, last = null;
  return list.map((a) => { if (last !== null && a.t - last > MASTERY.sittingMin * 60000) s++; last = a.t + (a.ms || 0); return s; });
}

const avg = (xs, f) => { const v = mean(xs.map(f)); return v == null ? null : Math.round(v * 100) / 100; };
const sideOf = (xs) => (xs.length ? { n: xs.length, problem: avg(xs, (a) => a.problem), wrong: avg(xs, (a) => a.wrong), retries: avg(xs, (a) => a.retries), hes: avg(xs, (a) => a.hes), ms: Math.round(mean(xs.map((a) => a.ms))), gap: avg(xs.filter((a) => a.gapMed != null), (a) => a.gapMed) } : null);

// One comparable bucket (attempts with one bucket key; pass them oldest first). opts = { tz (minutes or function) }.
//   enough   finished attempts >= MASTERY.enough;  need = how many there are of that
//   cmp      5 (first 5 / last 5), 3 (6-9 attempts: first 3 / last 3) or 0 (not enough data)
//   best3    the 3 finished attempts in a row with the fewest problem events: { at (index among finished), problem, ms }
//   streak, bestStreak   clean finished attempts in a row (an abandoned attempt with a mistake breaks it)
//   trend    per finished attempt: problem events, duration ms, median gap between events (Learn)
//   tempo    highest set tempo % of a passed Perform attempt (perform buckets), confirmed when passed twice
export function bucketStats(list, opts = {}) {
  const all = list.filter((a) => a.counted);
  const fin = all.filter((a) => a.done);
  const ab = all.filter((a) => !a.done);
  const n = fin.length;
  const cmp = n >= MASTERY.cmpBigNeed ? MASTERY.cmpBig : n >= MASTERY.enough ? MASTERY.cmpSmall : 0;
  let streak = 0, best = 0;
  for (const a of all) {
    if (a.done && a.clean) { streak++; best = Math.max(best, streak); } else if (a.done || a.problem) streak = 0;
  }
  let best3 = null;
  for (let i = 0; i + 3 <= n; i++) {
    const w = fin.slice(i, i + 3), p = w.reduce((s, a) => s + a.problem, 0) / 3, ms = mean(w.map((a) => a.ms));
    if (!best3 || p < best3.problem || (p === best3.problem && ms < best3.ms)) best3 = { at: i, problem: Math.round(p * 100) / 100, ms: Math.round(ms) };
  }
  const passes = {};
  for (const a of fin) if (a.kind === 'perform' && a.pass) passes[a.tempo] = (passes[a.tempo] || 0) + 1;
  const tps = Object.keys(passes).map(Number);
  const confirmed = tps.filter((t) => tps.filter((u) => u >= t).reduce((s, u) => s + passes[u], 0) >= MASTERY.verify.passes);
  const days = new Set(all.map((a) => dayOf(a.t, opts.tz || 0)));
  return {
    attempts: all.length, completed: n, abandoned: ab.length, activeMs: all.reduce((s, a) => s + (a.ms || 0), 0),
    enough: n >= MASTERY.enough, need: MASTERY.enough, have: n,
    cmp, first: cmp ? sideOf(fin.slice(0, cmp)) : null, last: cmp ? sideOf(fin.slice(-cmp)) : null,
    best3, streak, bestStreak: best,
    trend: { problem: fin.map((a) => a.problem), ms: fin.map((a) => a.ms), gap: fin.map((a) => a.gapMed) },
    tempo: tps.length ? Math.max(...tps) : null, tempoConfirmed: confirmed.length ? Math.max(...confirmed) : null,
    lastT: all.length ? all[all.length - 1].t : null, days: days.size,
  };
}
// Group attempts by bucket key: Map key -> [A] (oldest first).
export function buckets(list) {
  const m = new Map();
  for (const a of list) { if (!a.counted) continue; if (!m.has(a.bucket)) m.set(a.bucket, []); m.get(a.bucket).push(a); }
  return m;
}

// The results of one bar and hands, oldest first: [{ a (attempt), kind, p, h, ok, cross (the run entered the bar from the bar before) }]
function barResults(list, bar, hands) {
  const out = [];
  for (const a of list) {
    if (!a.counted || a.hands !== hands || !a.bars[bar]) continue;
    out.push({ a, kind: a.kind, p: a.bars[bar].p, h: a.bars[bar].h, ok: a.bars[bar].ok, cross: a.from < bar });
  }
  return out;
}

// Status of one bar and hands. Returns { status, at (verified band: 90 | 70), mem (a pass from memory), attention: bool,
// reasons: [code], learn: finished Learn results, passes, why (one line for the panel), next (the rule for the next status) }.
// reasons: worse | stuck | seam | cold | slipped (hands is added by songStatus).
export function barStatus(list, bar, hands) {
  const R = barResults(list, bar, hands);
  const L = R.filter((x) => x.kind === 'learn' && x.a.done);
  const reasons = [];
  if (!R.length) return { status: 'new', attention: false, reasons, learn: 0, passes: 0, why: 'Not played yet.', next: 'Play it once in Learn.' };
  // Learn stage
  let st = L.length >= MASTERY.explore ? 'learning' : 'exploring';
  const k = MASTERY.improve.n;
  if (L.length >= MASTERY.improve.min) {
    const lastP = L.slice(-k).reduce((s, x) => s + x.p, 0);
    const base = [L.slice(0, k), L.slice(-2 * k, -k)].map((w) => w.reduce((s, x) => s + x.p, 0));
    if (base.some((b) => b > 0 && lastP <= MASTERY.improve.ratio * b)) st = 'improving';
  }
  const C = MASTERY.consistent;
  const last5 = L.slice(-C.of);
  const cleanLast = last5.filter((x) => x.ok);
  const sitOf = new Map();
  { const all = list.filter((a) => a.counted); const s = sittings(all); all.forEach((a, i) => sitOf.set(a, s[i])); }
  if (last5.length >= C.of && cleanLast.length >= C.clean && new Set(cleanLast.map((x) => sitOf.get(x.a))).size >= C.sittings) {
    st = 'consistent';
    const lc = L.filter((x) => x.ok).slice(-MASTERY.ready.last);
    if (lc.length >= MASTERY.ready.last && lc.every((x) => x.a.pace != null && x.a.pace >= MASTERY.ready.pace)) st = 'ready';
  }
  // Perform: verification state machine, oldest first
  const P = R.filter((x) => x.kind === 'perform');
  let pass = { full: 0, low: 0 }, verified = 0, vAt = 0, retained = 0, retH = 0, fails = 0, slipped = false, mem = false, lastCold = null;
  const prevT = (x) => { const i = R.indexOf(x); return i > 0 ? R[i - 1].a.t : null; };
  for (const x of P) {
    const cold = prevT(x) != null && (x.a.t - prevT(x)) / 3600000 >= MASTERY.gap.coldH;
    const ok = x.a.done && !x.p;
    if (cold) lastCold = ok;
    if (ok) {
      fails = 0;
      if (x.a.tempo >= MASTERY.verify.full) pass.full++;
      if (x.a.tempo >= MASTERY.verify.low) pass.low++;
      if (!x.a.shown) mem = true;
      const v = pass.full >= MASTERY.verify.passes ? 90 : pass.low >= MASTERY.verify.passes ? 70 : 0;
      if (v > verified) { verified = v; vAt = x.a.t; slipped = false; }
      if (verified && cold && x.a.t - vAt >= MASTERY.retainH * 3600000) { retained = 1; retH = Math.max(retH, Math.round((x.a.t - prevT(x)) / 3600000)); }
    } else if (x.a.done || x.p) {
      fails++;
      if (verified && (fails >= MASTERY.attention.dropFails || cold)) { verified = 0; retained = 0; pass = { full: 0, low: 0 }; slipped = true; fails = 0; }
    }
  }
  let status = st;
  if (verified) status = retained ? 'retained' : 'verified';
  else if (slipped && rank(status) < rank('consistent')) status = 'consistent';
  // attention
  const A = MASTERY.attention;
  if (slipped) reasons.push('slipped');
  if (L.length >= 10) {
    const a = mean(L.slice(-5).map((x) => x.p)), b = mean(L.slice(-10, -5).map((x) => x.p));
    if (a >= A.worseMin && a >= A.worse * Math.max(b, 0.5)) reasons.push('worse');
  }
  if (L.length >= A.stuck && rank(st) < rank('improving')) reasons.push('stuck');
  const crossed = R.filter((x) => x.kind === 'learn' && x.cross).slice(-A.seamOf);
  if (crossed.filter((x) => x.h > 0).length >= A.seamNeed) reasons.push('seam');
  if (lastCold === false) reasons.push('cold');
  const why = verified ? `Passed in Perform ${verified === 90 ? 'at 90 % or more' : 'at 70-89 %'}${retained ? ', and again after ' + retH + ' h' : ''}.`
    : `${L.length} finished in Learn, ${cleanLast.length} of the last ${last5.length} clean.`;
  return { status, at: verified || null, mem, retH: retained ? retH : null, attention: reasons.length > 0, reasons, learn: L.length, passes: pass.full, why, next: nextRule(status, { L, last5, cleanLast, pass, verified }) };
}

function nextRule(status, { L, cleanLast, pass, verified }) {
  switch (status) {
    case 'new': return 'Play it once in Learn.';
    case 'exploring': return `${MASTERY.explore - L.length} more finished in Learn.`;
    case 'learning': return L.length < MASTERY.improve.min ? `${MASTERY.improve.min - L.length} more finished in Learn to see the trend.` : 'Fewer problem notes in the last 3 than in the first 3.';
    case 'improving': return `${MASTERY.consistent.clean} of the last ${MASTERY.consistent.of} clean in Learn, over two sittings (now ${cleanLast.length}).`;
    case 'consistent': return `The last ${MASTERY.ready.last} clean ones at ${Math.round(MASTERY.ready.pace * 100)} % of the tempo or faster.`;
    case 'ready': return `${Math.max(0, MASTERY.verify.passes - pass.full)} Perform passes at 90 % tempo.`;
    case 'verified': return verified === 70 ? `${Math.max(0, MASTERY.verify.passes - pass.full)} Perform passes at 90 % tempo, or a pass after ${MASTERY.retainH} h.` : `A Perform pass after a break of ${MASTERY.retainH} h or more.`;
    default: return 'Keep it: a Perform pass now and then.';
  }
}

// Every bar and hands of a piece. hands = list of hands to read (default R, L and B when the piece has both).
// Returns { bars: [{ bar, R?, L?, B? }], fragment(from, to, hands) -> { status, attention, reasons, bars: [i] } }.
export function songStatus(list, song, opts = {}) {
  const bs = opts.barList || bars(song);
  const has = (h) => song.notes.some((n) => n.h === h);
  const hs = opts.hands || [...(has('R') ? ['R'] : []), ...(has('L') ? ['L'] : []), ...(has('R') && has('L') ? ['B'] : [])];
  const out = bs.map((b, i) => {
    const o = { bar: i };
    for (const h of hs) o[h] = barStatus(list, i, h);
    if (o.B && o.R && o.L) {
      const lone = Math.min(rank(o.R.status), rank(o.L.status));
      if (lone >= rank('consistent') && rank(o.B.status) <= lone - 2) { o.B.reasons.push('hands'); o.B.attention = true; }
    }
    return o;
  });
  const fragment = (from, to, hands) => {
    let low = null;
    const why = new Set(), att = [];
    for (let b = from; b < to && b < out.length; b++) {
      const x = out[b][hands];
      if (!x) continue;
      if (!low || rank(x.status) < rank(low.status)) low = x;
      if (x.attention) { att.push(b); x.reasons.forEach((r) => why.add(r)); }
    }
    return { status: low ? low.status : 'new', attention: att.length > 0, reasons: [...why], bars: att };
  };
  return { bars: out, fragment };
}

// Retention of one bucket (or any list of comparable attempts, oldest first). The gap is real hours, not dates.
// Returns null without two sittings, else { gapH, cls warm|break|cold, before: last 5 of the sitting before,
// coldSet: first 3 of this sitting (only after a cold gap), now: last 5 of this sitting (when it has more than 3),
// recovery: finished attempts this sitting took to get back to the sitting before's level (null: not yet),
// inSession: { first, last } of this sitting, between: { before, now } }. Each side = { n, problem, wrong, ms }.
export function retention(list) {
  const fin = list.filter((a) => a.counted && a.done);
  if (!fin.length) return null;
  const s = sittings(fin), cur = s[s.length - 1];
  const now = fin.filter((_, i) => s[i] === cur), prev = fin.filter((_, i) => s[i] === cur - 1);
  if (!prev.length) return null;
  const last = prev[prev.length - 1], gapH = Math.round(((now[0].t - (last.t + (last.ms || 0))) / 3600000) * 10) / 10;
  const cls = gapH < MASTERY.gap.warmH ? 'warm' : gapH < MASTERY.gap.coldH ? 'break' : 'cold';
  const before = sideOf(prev.slice(-MASTERY.cmpBig));
  const lvl = before.problem;
  const back = now.findIndex((a) => a.problem <= lvl);
  return {
    gapH, cls, before,
    coldSet: cls === 'cold' ? sideOf(now.slice(0, MASTERY.coldSet)) : null,
    now: now.length > MASTERY.coldSet ? sideOf(now.slice(-MASTERY.cmpBig)) : null,
    recovery: back < 0 ? null : back + 1,
    inSession: now.length >= 2 ? { first: sideOf(now.slice(0, Math.min(MASTERY.coldSet, now.length))), last: sideOf(now.slice(-Math.min(MASTERY.cmpBig, now.length))) } : null,
    between: { before, now: sideOf(now.slice(-MASTERY.cmpBig)) },
  };
}

// Trouble spots of a piece for one hands value, from the newest attempts (opts.last per bar, default 10).
// Returns { bars: [{ bar, problems, of, hes }] most trouble first, beats: [{ bar, beat (in the bar, 1-based), n }],
//   seams: [{ bar (entered), stops, of }], together: [bar] (each hand alone consistent+, both hands two stages lower),
//   solved: [bar] (the first 5 Learn results averaged one problem or more, now consistent or better) }.
export function trouble(list, song, opts = {}) {
  const hands = opts.hands || 'B', lastN = opts.last || 10;
  const bs = opts.barList || bars(song);
  const st = opts.status || songStatus(list, song, { barList: bs });
  const barsOut = [], seams = [], beatsMap = new Map(), together = [], solved = [];
  for (let b = 0; b < bs.length; b++) {
    const R = barResults(list, b, hands).slice(-lastN);
    if (!R.length) continue;
    const problems = R.reduce((s, x) => s + x.p, 0), hes = R.filter((x) => x.h > 0).length;
    if (problems || hes) barsOut.push({ bar: b, problems, of: R.length, hes });
    const cr = R.filter((x) => x.kind === 'learn' && x.cross);
    const stops = cr.filter((x) => x.h > 0).length;
    if (stops) seams.push({ bar: b, stops, of: cr.length });
    for (const x of R) for (const ev of x.a.events || []) {
      if (ev.bar !== b || !ev.problem) continue;
      const beat = Math.floor(ev.beat - bs[b].t + 1e-6) + 1, k = b + ':' + beat;
      beatsMap.set(k, { bar: b, beat, n: ((beatsMap.get(k) || {}).n || 0) + 1 });
    }
    const s = st.bars[b];
    if (s && s.B && s.B.reasons.includes('hands')) together.push(b);
    const L = barResults(list, b, hands).filter((x) => x.kind === 'learn' && x.a.done);
    if (L.length >= 5 && mean(L.slice(0, 5).map((x) => x.p)) >= 1 && s && s[hands] && rank(s[hands].status) >= rank('consistent')) solved.push(b);
  }
  barsOut.sort((x, y) => y.problems / y.of - x.problems / x.of || y.hes - x.hes || x.bar - y.bar);
  seams.sort((x, y) => y.stops - x.stops || x.bar - y.bar);
  return { bars: barsOut, beats: [...beatsMap.values()].sort((x, y) => y.n - x.n || x.bar - y.bar), seams, together, solved };
}

// Where to practice a trouble spot: the bar with the bar before it (the transition), never past the piece.
export const practiceRange = (bar, nBars) => ({ from: Math.max(0, bar - 1), to: Math.min(nBars, bar + 1) });

// Counts by error class over a list of attempts (Learn and Perform apart).
export function classCounts(list) {
  const c = { wrong: 0, problem: 0, retries: 0, hes: 0, missed: 0, extra: 0, timing: 0, coord: 0, echo: 0, graze: 0, short: 0, stops: 0 };
  for (const a of list) if (a.counted) for (const k of Object.keys(c)) c[k] += a[k] || 0;
  return c;
}

