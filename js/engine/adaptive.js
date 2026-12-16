// Adaptive practice: per-item stats, weighting, gradual unlock, weighted pick. Pure functions, callers pass `now`.
// stat = { n, first, err, hints, streak, avg, last, box, conf, up, ind }
//   up = timestamp of the last move to a higher box (see PROMOTE_GAP)
//   n attempts, first = correct on first try without hints, err = wrong presses, hints = hints used,
//   ind = { n, first, last } the same counts for independent attempts only (schema 2, 0.16.0): an attempt is dependent
//   when it came back after a mistake, repeated the previous task, used a hint before any wrong key, or was a teaching
//   repeat (see depReasons). n, first, err, hints, streak and avg count every attempt and stay as legacy numbers;
//   box moves up only on an independent clean answer, and mastery() and weight() read the independent share.
//   avg = smoothed answer time (ms), last = timestamp (ms) of last practice, box = Leitner box 0..4 (4 = solid),
//   conf = { wrongId: count } what was pressed instead (decays with clean answers).

import { kindOf, baseKey } from './tasks.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const DAY = 86400000;
// A clean answer faster than this moves the item up a box.
export const FAST_MS = { note: 3000, interval: 5000, chord: 6000 };
// Reading a note from the staff, the three steps of an interval and a five-chord progression take longer.
export const fastMs = (key) => (key.startsWith('staff:') ? 4000 : key.startsWith('hands:') ? 6000 : key.startsWith('int:') ? 8000 : key.startsWith('prog:') ? 25000 : FAST_MS[kindOf(key)] || 4000);
// A chord whose tones were found one by one over more than this (first to last tone, ms) is still being searched
// for: the answer counts, but the item does not move up a box. A quick even arpeggio stays well under it.
export const CHORD_SPAN_MS = 1500;
// Days after which an item in box 0..4 is due again; solid items still come back.
export const DUE_DAYS = [0.25, 1, 3, 7, 21];
// Time that must pass since the item last moved up before it may enter box i. Boxes 0-2 are reached inside one
// session; box 3 needs a later session (a night in between, 8 h is the proxy) and box 4 three more days, so
// "solid" means "still remembered days later", not "answered four times in a row today".
export const PROMOTE_GAP = [0, 0, 0, 8 * 3600000, 3 * DAY];
// At most this many unsettled items (box < 2, new included) are in rotation at once.
export const MAX_OPEN = 3;
const RECENT_MS = 120000, RECENT_W = 0.25; // pickItem: the item before the last one, see there

export const newStat = () => ({ n: 0, first: 0, err: 0, hints: 0, streak: 0, avg: 0, last: 0, box: 0, conf: {}, ind: { n: 0, first: 0, last: 0 } });

// Why an attempt does not show what is known without help. Returns a list of reasons, or null for an independent attempt.
//   again  the task came back after a mistake or a skip
//   same   the same item as the previous task of this round
//   hint   a hint or Listen was used before any wrong key (a hint that came after a wrong key does not hide that mistake)
//   teach  a planned teaching repeat: the New block of a lesson, or a round of fewer than 3 different items
//   explain  "? I don't understand" was opened on this task (explain.js): the answer is not counted as known alone
export function depReasons({ again = false, same = false, hint = false, teach = false, explain = false } = {}) {
  const r = [];
  if (again) r.push('again');
  if (same) r.push('same');
  if (hint) r.push('hint');
  if (teach) r.push('teach');
  if (explain) r.push('explain');
  return r.length ? r : null;
}
// Independent first-try share of a stat, or null when it has no independent attempts yet.
export const indAcc = (s) => (s && s.ind && s.ind.n ? s.ind.first / s.ind.n : null);

// Mutates items[key]. res = { ms, errs, hints, skipped, wrong: [ids pressed instead], span (chords: ms from first to last tone),
// dep: reasons from depReasons, absent or null = independent }
export function recordAnswer(items, key, res, now = Date.now()) {
  const s = items[key] || (items[key] = newStat());
  if (!s.conf) s.conf = {};
  if (!s.ind) s.ind = { n: 0, first: 0, last: 0 };
  const since = now - (s.up || s.last || 0); // legacy stats have no `up`: their last practice stands in
  const errs = res.errs || 0;
  const clean = !res.skipped && !errs && !res.hints;
  const indep = !(res.dep && res.dep.length);
  s.n++;
  s.err += errs;
  s.hints += res.hints || 0;
  if (indep) {
    s.ind.n++;
    if (clean) s.ind.first++;
    s.ind.last = now;
  }
  if (clean) {
    s.first++;
    s.streak++;
    const searching = key.startsWith('chord:') && (res.span || 0) > CHORD_SPAN_MS;
    // a dependent success (retry, repeat, hint, teaching) never moves an item up
    if (indep && res.ms < fastMs(key) && !searching && s.box < 4 && since >= PROMOTE_GAP[s.box + 1]) { s.box++; s.up = now; }
    for (const k in s.conf) if ((s.conf[k] = s.conf[k] >> 1) === 0) delete s.conf[k];
  } else {
    s.streak = 0;
    if (res.skipped || errs) s.box = Math.max(0, s.box - 1);
  }
  for (const id of res.wrong || []) s.conf[id] = (s.conf[id] || 0) + 1;
  if (!res.skipped && res.ms > 0) {
    const ms = clamp(res.ms, 200, 15000); // a long pause is not "slow", it is a break
    s.avg = s.avg ? Math.round(s.avg * 0.7 + ms * 0.3) : Math.round(ms);
  }
  s.last = now;
  return s;
}

// Higher = shown more often: new, weak, slow (vs the pool), confused, due. Solid items keep a low floor.
// ref = typical answer time in this pool (median of avg), so chords are not "slow" just for being chords.
// The accuracy part reads independent attempts only; an item without any counts as not yet shown alone (acc 0).
export function weight(s, now = Date.now(), ref = 2000) {
  if (!s || !s.n) return 3;
  const acc = indAcc(s) ?? 0;
  const due = clamp((now - s.last) / DAY / DUE_DAYS[s.box], 0, 3);
  let w = 1 + (4 - s.box) + (1 - acc) * 2 + (s.avg > ref * 1.5 ? 1.5 : 0) +
    (Object.keys(s.conf || {}).length ? 1 : 0) + due * 0.5;
  if (s.box >= 4) w = Math.max(0.35, w * 0.35);
  return w;
}

// 0 new, 1 weak, 2 learning, 3 solid. Accuracy = independent first-try share; with no independent attempt yet = weak.
export function mastery(s) {
  if (!s || !s.n) return 0;
  const acc = indAcc(s);
  if (acc === null) return 1;
  if (s.box >= 3 && acc >= 0.7) return 3;
  if (s.box === 0 || acc < 0.5) return 1;
  return 2;
}

// Items in rotation: everything already seen, plus new items in pool order while fewer than MAX_OPEN
// items are unsettled. So a beginner starts with 3 items and gets a new one each time one settles.
export function activePool(pool, items, maxOpen = MAX_OPEN) {
  const out = [];
  let open = 0;
  for (const k of pool) {
    const s = items[k];
    if (s && s.n) {
      out.push(k);
      if (s.box < 2) open++;
    }
  }
  for (const k of pool) {
    if (open >= maxOpen && out.length >= 2) break;
    const s = items[k];
    if (!s || !s.n) {
      out.push(k);
      open++;
    }
  }
  return out;
}

export function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : Math.round((s[h - 1] + s[h]) / 2);
}

// Weighted random pick. opts.avoid = last key (not repeated if anything else is available);
// opts.unlock = false serves the whole pool (quick check, weak points); opts.open = how many unsettled items are
// in rotation (exact-octave practice uses 5: the letter is known, only the octave is new).
export function pickItem(pool, items, { now = Date.now(), rnd = Math.random, avoid = null, unlock = true, open = MAX_OPEN } = {}) {
  const act = unlock ? activePool(pool, items, open) : pool;
  const av = avoid ? baseKey(avoid) : null; // a chord rep (chord:major:E♭@3) counts as its chord
  const cands = act.length > 1 ? act.filter((k) => baseKey(k) !== av) : act;
  if (!cands.length) return null;
  const ref = median(cands.map((k) => items[k]?.avg).filter((x) => x > 0)) || 2000;
  const ws = cands.map((k) => weight(items[k], now, ref));
  // Not A B A B: the item answered just before the avoided one comes rarely while another can come instead. Two
  // new or weak items weigh far more than the rest, so without this a round opened with them strictly in turn
  // (F4 C4 F4 C4 ..., seen 2026-12-11). Also with one other candidate (3 items in rotation, a beginner's start: Read notes
  // G4 C5 G4 C5 G4, 2026-12-11): there the rotation goes A B C A B C more often than A B A B.
  if (av && cands.length >= 2) {
    let r = -1, rt = 0;
    cands.forEach((k, i) => { const t = (items[k] && items[k].last) || 0; if (t > rt) { rt = t; r = i; } });
    if (r >= 0 && now - rt < RECENT_MS) ws[r] *= RECENT_W;
  }
  let r = rnd() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < cands.length; i++) {
    r -= ws[i];
    if (r <= 0) return cands[i];
  }
  return cands[cands.length - 1];
}

// Weakest seen items first (for the Weak points round and lists).
export function weakest(items, count = 8, now = Date.now()) {
  return Object.keys(items)
    .filter((k) => items[k].n > 0 && mastery(items[k]) <= 2)
    .sort((a, b) => weight(items[b], now) - weight(items[a], now))
    .slice(0, count);
}

// Most frequent confusion of an item, e.g. for note:5 (F) -> 4 (E). null if none.
export function topConfusion(s) {
  let best = null;
  for (const k in s?.conf || {}) if (best === null || s.conf[k] > s.conf[best]) best = k;
  return best === null ? null : +best;
}
