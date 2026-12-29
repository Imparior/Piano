// Left hand memory (0.56.0, guided learning thread C): the order of the left-hand positions of a piece, read from its real
// notes, and the helper exercises on them (only the changes, what comes next, start anywhere, rebuild from memory).
// Pure: no DOM, no clock (callers pass timestamps and a random function). The written notes are never changed; the helper
// exercises are views of them and are logged apart (data.lhm), they never move a bar's notes status.
//
// A position = the keys under the left hand until it has to move: the onsets of a bar are merged while the keys stay inside
// LHM.SPAN semitones (or inside the span of the first chord, when that is wider). The sound the hand lands on in a bar
// (its first onset) is what the exercises ask for.
import { bars as songBars, beatLen, clipWin, noteLabel } from './song.js';
import { patterns } from './piece.js';

export const LHM = {
  SPAN: 9, // semitones one hand covers without moving (a major sixth)
  BLOCK: 12, // bars of one fragment (bars 5-16 of Shchedryk)
  CHORD_MS: 250, // keys within this time of the first key of a hit are one chord (matcher.js window)
  IDLE_MS: 1500, // a half played chord is forgotten after this long without a key
  START_LEN: 4, // positions of "Start anywhere"
  REBUILD_MIN: 3,
  REBUILD_MAX: 6,
  LOG: 300, // attempts kept
};
const EPS = 1e-6;
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const num = (x) => (Number.isFinite(x) ? x : 0);

// The left-hand pattern letter as the song screen draws it (lower case for the left hand).
const letterOf = (i) => (i < 26 ? String.fromCharCode(97 + i) : 'p' + (i + 1));
export const lhKeysName = (keys, song = {}) => keys.map((m) => noteLabel(m, !!song.flats, song.spell || null)).join(' + ');
const same = (a, b) => a.length === b.length && a.every((m, i) => m === b[i]);

// One entry per bar: { bar, t, len, groups: [{ at (beats from the bar start), keys (low to high) }], first, pos: [{ keys, at, n }],
// keys (all keys of the bar), cls (pattern class index or -1), letter, repeat (the first bar of the same class when this is a
// repeat, else -1), played (the bar has left-hand onsets) }.
export function lhBars(song, bs = songBars(song)) {
  const P = patterns(song, 'L', bs);
  const L = song.notes.filter((n) => n.h === 'L');
  return bs.map((b) => {
    const ns = L.filter((n) => n.t >= b.t - EPS && n.t < b.t + b.len - EPS).sort((x, y) => x.t - y.t || x.m - y.m);
    const groups = [];
    for (const n of ns) {
      const g = groups.find((x) => Math.abs(x.t - n.t) < EPS);
      if (g) g.keys.push(n.m);
      else groups.push({ t: n.t, keys: [n.m] });
    }
    for (const g of groups) { g.keys = [...new Set(g.keys)].sort((a, c) => a - c); g.at = g.t - b.t; }
    const pos = [];
    let cur = null;
    for (const g of groups) {
      if (!cur) { cur = { keys: [...g.keys], at: g.at, n: 1, w0: g.keys[g.keys.length - 1] - g.keys[0] }; continue; }
      const u = [...new Set([...cur.keys, ...g.keys])].sort((a, c) => a - c);
      if (u[u.length - 1] - u[0] <= Math.max(LHM.SPAN, cur.w0)) { cur.keys = u; cur.n++; } else { pos.push(cur); cur = { keys: [...g.keys], at: g.at, n: 1, w0: g.keys[g.keys.length - 1] - g.keys[0] }; }
    }
    if (cur) pos.push(cur);
    const cls = P.bar[b.i];
    const c = cls >= 0 ? P.classes[cls] : null;
    return {
      bar: b.i, t: b.t, len: b.len, groups: groups.map((g) => ({ at: g.at, keys: g.keys })), first: groups.length ? groups[0].keys : [],
      pos: pos.map(({ keys, at, n }) => ({ keys, at, n })), keys: [...new Set(groups.flatMap((g) => g.keys))].sort((a, x) => a - x),
      cls, letter: cls >= 0 ? letterOf(cls) : '', repeat: c && c.first !== b.i ? c.first : -1, played: groups.length > 0,
    };
  });
}

// Fragments: runs of consecutive bars with left-hand onsets, cut into blocks of LHM.BLOCK bars from the start of the run.
// [{ from, to }] (to exclusive), in bar order.
export function lhBlocks(map) {
  const out = [];
  let i = 0;
  while (i < map.length) {
    if (!map[i].played) { i++; continue; }
    let j = i;
    while (j < map.length && map[j].played) j++;
    for (let a = i; a < j; a += LHM.BLOCK) out.push({ from: a, to: Math.min(j, a + LHM.BLOCK) });
    i = j;
  }
  return out;
}
export const lhBlockOf = (map, bar) => { const bl = lhBlocks(map); return bl.find((x) => bar >= x.from && bar < x.to) || bl.find((x) => x.from > bar) || bl[bl.length - 1] || null; };

// The changes of a block in order: the first sound of each bar, a bar that starts like the one before is folded into it.
// [{ bar, bars: [bar, ...], keys }]
export function lhChanges(map, from, to) {
  const out = [];
  for (let i = from; i < to && i < map.length; i++) {
    if (!map[i].played) continue;
    const k = map[i].first, last = out[out.length - 1];
    if (last && same(last.keys, k)) last.bars.push(i);
    else out.push({ bar: i, bars: [i], keys: k });
  }
  return out;
}
// The left hand over one bar line: its last sound in the bar before and its first one in `bar`, when they differ (0.101.0: a
// join is taught with this move alone first). null = it stays, or it does not play on one side.
// -> { keys: [before, after], win: [a, z] (beats, from the first of the two sounds to a beat after the second) }
export function lhJump(song, bar, bs = songBars(song), map = lhBars(song, bs)) {
  const A = map[bar - 1], B = map[bar];
  if (!A || !B || !A.groups.length || !B.groups.length) return null;
  const x = A.groups[A.groups.length - 1], y = B.groups[0];
  if (same(x.keys, y.keys)) return null;
  const at = B.t + y.at, end = B.groups[1] ? B.t + B.groups[1].at : B.t + B.len;
  return { keys: [x.keys, y.keys], win: clipWin([A.t + x.at, Math.min(at + beatLen(B), end)], bar - 1, bar + 1, bs) };
}
// The index of the change that holds a bar (the nearest one before it when the bar is a rest).
export function lhChangeAt(ch, bar) {
  const k = ch.findIndex((c) => c.bars.includes(bar));
  return k >= 0 ? k : Math.max(0, ch.filter((c) => c.bar <= bar).length - 1);
}

// A bar range as text: 5, 5-16.
export const lhBarsText = (a, b) => (a === b ? String(a + 1) : (a + 1) + '–' + (b + 1));
// The bars a change covers as text: "bar 19" or "bars 19–20".
export const lhChangeBars = (c) => (c.bars.length > 1 ? 'bars ' + lhBarsText(c.bars[0], c.bars[c.bars.length - 1]) : 'bar ' + (c.bar + 1));

// ---------- the exercises ----------
export const LHM_EX = [
  { id: 'all', label: 'Whole left hand', kind: 'open', line: 'Opens Learn with the left hand on these bars.' },
  { id: 'chg', label: 'Only the changes', kind: 'task', line: 'Play only the first sound of each bar, in order. No clock; the app shows the bar number, not the notes.' },
  { id: 'next', label: 'What comes next', kind: 'task', line: 'The position of one bar is shown. Play the first sound of the next bar. Nothing else is shown until you try.' },
  { id: 'rand', label: 'Start anywhere', kind: 'task', line: 'The app names a learned bar. Play from its first sound and go on, bar by bar. No keys are shown.' },
  { id: 'lr', label: 'With app right hand', kind: 'open', join: 'left', line: 'Opens Join hands: you play the left hand, the app sounds the right hand.' },
  { id: 'rl', label: 'Right, app plays left', kind: 'open', join: 'right', line: 'Opens Join hands: you play the right hand, the app sounds the left hand.' },
  { id: 'seq', label: 'Rebuild from memory', kind: 'task', line: 'Play three to six positions in order from memory. Nothing is shown; the result tells which one was missing.' },
];
export const lhEx = (id) => LHM_EX.find((x) => x.id === id) || LHM_EX[2];

// pick(n) = a random integer 0..n-1 (the caller's Math.random); steps of a fragment come from lhChanges.
const rint = (rnd, n) => Math.min(n - 1, Math.floor(rnd() * n));

// What comes next: the position of change i is shown, the change after it (the first one after the last) is asked.
// Never the same change twice in a row (prev = the last i).
export function lhNextTask(ch, rnd = Math.random, prev = -1, at = null) {
  if (ch.length < 2) return null;
  let i = at != null ? Math.max(0, Math.min(ch.length - 1, at)) : rint(rnd, ch.length);
  if (at == null && i === prev) i = (i + 1 + rint(rnd, ch.length - 1)) % ch.length;
  const a = ch[i], b = ch[(i + 1) % ch.length];
  return { ex: 'next', shown: a, want: [{ ...b }], i, bar: b.bar };
}
// Only the changes: the whole list in order.
export const lhChangesTask = (ch, at = 0) => (ch.length ? { ex: 'chg', want: ch.map((c) => ({ ...c })), i: 0, k0: Math.max(0, Math.min(ch.length - 1, at)) } : null);
// Start anywhere: LHM.START_LEN changes from a start picked among the changes that begin a learned bar (ok(bar) decides;
// none learned: any). Not the same start as the one before (prev = its index).
export function lhStartTask(ch, rnd = Math.random, ok = () => true, prev = -1, at = null) {
  if (ch.length < 2) return null;
  const n = Math.min(LHM.START_LEN, ch.length), last = ch.length - n, all = [...Array(last + 1).keys()];
  const pref = all.filter((i) => ch[i].bars.some(ok)), pool = pref.length ? pref : all, o = pool.filter((i) => i !== prev), from = o.length ? o : pool;
  const i = at != null ? Math.max(0, Math.min(last, at)) : from[rint(rnd, from.length)];
  return { ex: 'rand', want: ch.slice(i, i + n).map((x) => ({ ...x })), i, start: ch[i].bar, learned: pref.length > 0 };
}
// Rebuild: LHM.REBUILD_MIN..MAX changes in a row from a random start (the changes of the fragment when it is shorter).
export function lhRebuildTask(ch, rnd = Math.random, prev = -1, at = null) {
  if (ch.length < 2) return null;
  const n = Math.min(ch.length, LHM.REBUILD_MIN + rint(rnd, LHM.REBUILD_MAX - LHM.REBUILD_MIN + 1)), last = ch.length - n;
  let i = at != null ? Math.max(0, Math.min(last, at)) : rint(rnd, last + 1);
  if (at == null && i === prev && last > 0) i = (i + 1) % (last + 1);
  return { ex: 'seq', want: ch.slice(i, i + n).map((x) => ({ ...x })), i };
}

// ---------- judging ----------
// The keys played for one position so far (got) against the keys wanted: 'ok' (every key, nothing else), 'part' (some of the
// keys, none wrong), 'bad' (a key that is not in the position; bad lists them). Octaves count: the position is exact.
export function lhJudge(want, got) {
  const g = [...new Set(got)], bad = g.filter((m) => !want.includes(m)), have = want.filter((m) => g.includes(m));
  if (bad.length) return { st: 'bad', bad, have, miss: want.filter((m) => !g.includes(m)) };
  return { st: have.length === want.length ? 'ok' : 'part', bad: [], have, miss: want.filter((m) => !g.includes(m)) };
}
// Keys struck apart by more than IDLE_MS do not make one try: a new key after a pause starts from nothing.
export const lhStale = (lastT, t) => lastT != null && t - lastT > LHM.IDLE_MS;

// Rebuild: the key-ons of a try (presses = [{ m, t }]) into hits (one chord each: keys within CHORD_MS of the hit's first key),
// then each hit against its position. Returns { rows: [{ want, got, ok, miss, extra }], ok (every position right, in order), n }.
export function lhHits(presses) {
  const out = [];
  for (const p of presses) {
    const h = out[out.length - 1];
    if (h && p.t - h.t <= LHM.CHORD_MS) { if (!h.keys.includes(p.m)) h.keys.push(p.m); } else out.push({ t: p.t, keys: [p.m] });
  }
  return out.map((h) => ({ t: h.t, keys: h.keys.sort((a, b) => a - b) }));
}
export function lhScoreRebuild(want, presses) {
  const hs = lhHits(presses);
  const rows = want.map((w, i) => {
    const g = hs[i] ? hs[i].keys : null;
    if (!g) return { want: w, got: null, ok: false, miss: w.slice(), extra: [] };
    const j = lhJudge(w, g);
    return { want: w, got: g, ok: j.st === 'ok', miss: j.miss, extra: j.bad };
  });
  return { rows, ok: rows.length > 0 && rows.every((r) => r.ok) && hs.length === want.length, n: rows.length, extraHits: Math.max(0, hs.length - want.length) };
}

// ---------- the record (data.lhm) ----------
// data.lhm = { v: 1, s: { [songId]: { bars: { [bar]: { n, ok, hint, last } }, ex: { [exId]: { n, ok, hint, last } }, log: [entry] } } }
// n = asked, ok = right on the first try without help (the only count that means "knows it"), hint = Hint or Listen used.
// entry = { t, ex, bar (0-based, the bar asked), ok (1/0), hint (1/0), errs, ms }. Optional field: an old store has none.
export function lhRecord(data, songId, e) {
  const L = (data.lhm = isObj(data.lhm) ? data.lhm : { v: 1, s: {} });
  L.s = isObj(L.s) ? L.s : {};
  const S = (L.s[songId] = isObj(L.s[songId]) ? L.s[songId] : { bars: {}, ex: {}, log: [] });
  S.bars = isObj(S.bars) ? S.bars : {};
  S.ex = isObj(S.ex) ? S.ex : {};
  S.log = Array.isArray(S.log) ? S.log : [];
  const add = (o, k) => {
    const r = (o[k] = isObj(o[k]) ? o[k] : { n: 0, ok: 0, hint: 0, last: 0 });
    r.n++;
    if (e.ok) r.ok++;
    if (e.hint) r.hint++;
    r.last = e.t;
  };
  add(S.bars, String(e.bar));
  add(S.ex, e.ex);
  S.log.push({ t: e.t, ex: e.ex, bar: e.bar, ok: e.ok ? 1 : 0, hint: e.hint ? 1 : 0, errs: num(e.errs), ms: num(e.ms) });
  if (S.log.length > LHM.LOG) S.log = S.log.slice(-LHM.LOG);
  return S;
}
export const lhStat = (data, songId, bar) => {
  const r = data && isObj(data.lhm) && isObj(data.lhm.s) && isObj(data.lhm.s[songId]) && isObj(data.lhm.s[songId].bars) ? data.lhm.s[songId].bars[String(bar)] : null;
  return r ? { n: num(r.n), ok: num(r.ok), hint: num(r.hint), last: num(r.last) } : { n: 0, ok: 0, hint: 0, last: 0 };
};
// A bar is "known by heart" in the left hand when its last LHM.KNOWN asks were right on the first try without help.
// (Shown on the map as a dot; it feeds the left-hand memory facet of the planner and never the bar's notes status.)
export const LHM_KNOWN = 3;
export function lhKnown(data, songId, bar) {
  const S = data && isObj(data.lhm) && isObj(data.lhm.s) ? data.lhm.s[songId] : null;
  if (!S || !Array.isArray(S.log)) return false;
  const l = S.log.filter((x) => x.bar === bar).slice(-LHM_KNOWN);
  return l.length === LHM_KNOWN && l.every((x) => x.ok === 1);
}

// Restore: per song and bar the record with more asks; the log is the union (same time, exercise and bar = one).
const better = (x, y) => (!isObj(x) ? y : !isObj(y) ? x : num(y.n) > num(x.n) || (num(y.n) === num(x.n) && num(y.last) > num(x.last)) ? y : x);
const table = (a, b) => {
  if (!isObj(a) || !isObj(b)) return isObj(a) ? a : isObj(b) ? b : {};
  const out = { ...a };
  for (const [k, y] of Object.entries(b)) if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') out[k] = k in a ? better(a[k], y) : y;
  return out;
};
export function mergeLhm(a, b) {
  if (!isObj(a) || !isObj(a.s)) return isObj(b) && isObj(b.s) ? b : null;
  if (!isObj(b) || !isObj(b.s)) return a;
  const out = { ...a, s: { ...a.s } };
  for (const [id, y] of Object.entries(b.s)) {
    if (id === '__proto__' || !isObj(y)) continue;
    const x = out.s[id];
    if (!isObj(x)) { out.s[id] = y; continue; }
    const seen = new Set((x.log || []).map((l) => l.t + '|' + l.ex + '|' + l.bar));
    const log = [...(x.log || []), ...(Array.isArray(y.log) ? y.log : []).filter((l) => isObj(l) && Number.isFinite(l.t) && !seen.has(l.t + '|' + l.ex + '|' + l.bar))].sort((p, q) => p.t - q.t).slice(-LHM.LOG);
    out.s[id] = { bars: table(x.bars, y.bars), ex: table(x.ex, y.ex), log };
  }
  return out;
}
