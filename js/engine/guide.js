// Guided Learning planner (plan "Guided learning", thread A; Viktor 2026-12-16 "Как советуешь", all recommended options:
// three session types Normal / Light / Song only; a wrong key waits only on the first passes of a new fragment and in
// Memory). Pure: no DOM, no clock (callers pass now and tz). One planner for the song screen and Today's piece block,
// so the piece is taught one way everywhere. ladder.js stays the step engine of the "new material" block.
//
// The sitting is planned block by block (guideNext): the list on the start screen is a forecast (guidePlan), so "+5 min"
// and "+10 min" need no restart, and "no limit" simply asks for the next block when one ends.
//
//   guideContext(song, log, { now, tz, guide })  every measure the planner reads, once per block (facets, seams, needs)
//   guideNext(ctx, sit)   -> block | null      sit = { minutes (5..60, null = no limit), type, start, now, done: [rec] }
//   guidePlan(ctx, sit)   -> { blocks, minutes, type, general, forecast }
//   blockStep(block, tries, o) -> { act: again | next | offer, why?, offers? }   the in-block rule
//   guideRecord(guide, block, res, now, tz) -> data.guide[songId] with the block added (a copy; nothing is rewritten)
//   wrongKeyRule({ kind, mode, stage }) -> 'wait' | 'move' | 'flow' | 'strict'
//
// block = { kind, from, to (bars, to exclusive), hands, minutes, mode, why, score, once?, steps?, ladder?, bar?, lhFirst?,
//           understand?, wrongKey }
// kinds (plan table): cold (a fragment memorized on an earlier day, not played today: from memory, one try, no warm-up),
//   recheck (memorized today 5+ minutes ago, asked once more), seam (a stop, a wrong first step, restarts, or never crossed
//   in one run: seam ladder), lh (left hand order: its bar classes change more often than the right hand's and its memory
//   is weak or unmeasured), join (each hand Notes learned apart, not together), learn (going on with a fragment started
//   and not memorized: ladder steps, each skipped by measured skill), new (the first fragment not started: Listen,
//   Understand, then the same steps), keep (Keep Going over two or more connected fragments),
//   control (last, from memory once: the newest fragment of the sitting), break (45+ minutes: offered, never forced).
// Day memory: every sitting of today is read (the attempt log of today + data.guide days): an unfinished block comes
// first, nothing that went clean within the hour is asked again, what was memorized in the morning gets its recheck in
// the evening, new fragments are limited per day (never the practice itself). Ending early is stored as end 'choice'.

import { bars, suggestPhrases } from './song.js';
import { readSong } from './mastery.js';
import { barFacets, shownRank, SHOWN_NAME } from './facets.js';
import { seamOf, SEAM_OK } from './seams.js';
import { patterns } from './piece.js';
import { finalHands } from './songprogress.js';
import { dayOf } from './session.js';
import { understandLines } from './needs.js';

export const GUIDE = {
  lengths: [5, 10, 15, 20, 30, 45, 60, null], // null = no limit
  types: ['normal', 'light', 'song'],
  est: { cold: 2, recheck: 2, seam: 5, lh: 5, join: 6, learn: 6, new: 8, keep: 4, control: 2, break: 3 }, // minutes per block
  weights: {
    normal: { cold: 10, recheck: 9, seam: 8, join: 7, lh: 6, learn: 6, new: 5, keep: 4 },
    light: { cold: 10, recheck: 9, seam: 6, join: 3, lh: 5, learn: 3, new: 0, keep: 7 }, // known material only, nothing new
    song: { cold: 10, recheck: 9, seam: 8, join: 7, lh: 6, learn: 6, new: 5, keep: 4 }, // as Normal, no general drills
  },
  general: { normal: 2, light: 1, song: 0 }, // general (non-piece) blocks a Today sitting may add with a main piece
  newShare: 0.5, newCapAt: 30, // new material (a fragment not started): at most half the sitting, never more than at 30 minutes
  learnMax: 3, // fragments started and not memorized yet that the planner goes on with (in piece order)
  newPerDay: 2, // new fragments started per day (going on with a started one is always allowed)
  controlFrom: 10, // a control try at the end of sittings of 10 minutes or more (part 14: "10: check, one main block, control")
  recheckMin: 5, // a fragment memorized now is asked again 5+ minutes later
  cleanHourMin: 60, // a block that went clean within the hour is not asked again
  breakEvery: 25, breakFrom: 45, // 45+ minutes and no limit: a break offered after every 25 minutes of blocks
  forecastMin: 30, // the forecast of a sitting with no limit
  seamsMax: 3, // seam candidates per plan
  minBlock: 2, // a block shorter than 2 minutes is not started
  inBlock: { moveOn: 3, offerAfter: 3 }, // 3 clean in a row: next; 3 failed in a row: one offer, one tap
};

const MIN = 60000;
const label = (from, to) => (to - from === 1 ? `bar ${from + 1}` : `bars ${from + 1}-${to}`);

// Fragments of a piece: its phrases (Shchedryk: 4 bars each), bars with notes only.
export function fragments(song, bs = bars(song)) {
  const ps = song.phrases && song.phrases.length ? song.phrases : suggestPhrases(song);
  return ps.map((p) => ({ from: p.from, to: Math.min(p.to, bs.length), name: p.name })).filter((p) => p.to > p.from && song.notes.some((n) => n.t >= bs[p.from].t - 1e-6 && n.t < bs[p.to - 1].t + bs[p.to - 1].len - 1e-6));
}

// Everything the planner reads, once. log = the raw run log (prog.log, or archive + log); guide = data.guide[songId].
export function guideContext(song, log, o = {}) {
  const bs = bars(song), fin = finalHands(song), now = o.now || 0, tz = o.tz || 0;
  const list = readSong(log || [], song, { barList: bs });
  const F = barFacets(list, song, { barList: bs, log, tz, lhm: o.lhm }); // o.lhm = data.lhm.s[song].log (left hand memory exercises, thread C)
  const two = song.notes.some((n) => n.h === 'R') && song.notes.some((n) => n.h === 'L');
  const frags = fragments(song, bs).map((p, i) => ({
    ...p, i, f: F.fragment(p.from, p.to, fin),
    R: two ? F.fragment(p.from, p.to, 'R') : null, L: two ? F.fragment(p.from, p.to, 'L') : null,
  }));
  const today = dayOf(now, tz);
  const todayRuns = list.filter((a) => dayOf(a.t, tz) === today);
  return { song, bs, fin, two, list, F, frags, now, tz, today, todayRuns, guide: o.guide || {}, pat: { R: two || fin === 'R' ? patterns(song, 'R', bs) : null, L: two || fin === 'L' ? patterns(song, 'L', bs) : null } };
}

const overlaps = (a, from, to) => a.from < to && a.to > from;
// blocks of today: data.guide days + this sitting's done list
function dayBlocks(ctx, sit) {
  const d = ((ctx.guide && ctx.guide.days) || {})[ctx.today];
  return [...((d && d.blocks) || []), ...((sit && sit.done) || [])];
}
const same = (x, y) => x.kind === y.kind && x.from === y.from && x.to === y.to;

// The wrong key reaction per mode (Viktor's answer to question 3, 2026-12-16: wait on the first passes of a new fragment
// and in Memory; move on in practice; Keep Going never stops; Perform strict time).
export function wrongKeyRule({ kind = null, mode = 'learn', stage = 'practice' } = {}) {
  if (mode === 'keep' || kind === 'keep') return 'flow';
  if (mode === 'perform' || mode === 'rhythm' || mode === 'perf') return 'strict';
  if (mode === 'memory' || mode === 'recall' || ['cold', 'recheck', 'control'].includes(kind)) return 'wait';
  if ((kind === 'new' || kind === 'learn') && stage === 'explore') return 'wait'; // the screen asks again per run with its stage
  return 'move';
}

// Every candidate block of this moment, scored. Not ordered.
export function guideCandidates(ctx, sit = {}) {
  const type = GUIDE.types.includes(sit.type) ? sit.type : 'normal';
  const W = GUIDE.weights[type];
  const out = [];
  const blocks = dayBlocks(ctx, sit);
  const now = sit.now ?? ctx.now;
  const memRuns = ctx.list.filter((a) => a.shown === 0 && a.stage !== 'explore');
  const touchedToday = (from, to) => ctx.todayRuns.some((a) => overlaps(a, from, to)) || blocks.some((b) => b.kind !== 'break' && overlaps(b, from, to));
  const push = (b) => { if (W[b.kind] > 0 || b.kind === 'unfinished') out.push({ hands: ctx.fin, minutes: GUIDE.est[b.kind], ...b, score: Math.round((W[b.kind] || 10) * (b.u ?? 1) * 100) / 100, wrongKey: wrongKeyRule({ kind: b.kind, mode: b.mode, stage: b.kind === 'new' ? 'explore' : 'practice' }) }); };
  // a cold check failed today blocks new material (repairs first)
  const coldFailed = blocks.some((b) => b.kind === 'cold' && b.ok === false) || ctx.frags.some((p) => p.f.flags.memory && firstToday(ctx, memRuns, p) === false);
  // unfinished blocks of today (left, or ended by choice) come first
  for (const b of blocks.filter((x) => x.end && x.end !== 'done' && x.end !== 'skip' && x.kind !== 'break')) {
    if (blocks.some((y) => same(y, b) && y.end === 'done' && (y.t || 0) >= (b.t || 0))) continue;
    if ((sit.done || []).some((y) => same(y, b))) continue;
    push({ kind: b.kind, from: b.from, to: b.to, hands: b.hands || ctx.fin, mode: b.mode || 'learn', u: 2, unfinished: true, why: `Go on with ${label(b.from, b.to)}: left unfinished earlier today.` });
  }
  for (const p of ctx.frags) {
    const f = p.f;
    // cold: memorized on an earlier day, not played today
    if (f.flags.memory && !touchedToday(p.from, p.to)) {
      const last = lastMem(memRuns, p);
      if (last && dayOf(last.t, ctx.tz) < ctx.today) {
        const days = ctx.today - dayOf(last.t, ctx.tz);
        push({ kind: 'cold', from: p.from, to: p.to, mode: 'memory', once: true, u: 1 + Math.min(days, 7) / 7, why: `${cap(label(p.from, p.to))} from memory, once: memorized ${days === 1 ? 'yesterday' : days + ' days ago'}, not played since.` });
      }
    }
    // recheck: memorized today, asked again once 5+ minutes later
    const memToday = memRuns.filter((a) => dayOf(a.t, ctx.tz) === ctx.today && overlaps(a, p.from, p.to));
    const c0 = memToday.find((a) => a.clean);
    if (c0 && !memToday.some((a) => a.t >= c0.t + GUIDE.recheckMin * MIN) && now >= c0.t + GUIDE.recheckMin * MIN && !blocks.some((b) => b.kind === 'recheck' && same(b, { kind: 'recheck', from: p.from, to: p.to }))) {
      push({ kind: 'recheck', from: p.from, to: p.to, mode: 'memory', once: true, u: 1.2, why: `${cap(label(p.from, p.to))} from memory again: memorized ${Math.round((now - c0.t) / MIN)} min ago.` });
    }
  }
  // seams between bars that are learned on both sides
  const seams = [];
  for (const [, r] of ctx.F.seams) {
    if (r.hands !== ctx.fin || SEAM_OK.includes(r.state)) continue;
    // learned on both sides: the bar before is Notes learned, the bar entered too or clean when a run starts on it
    // (a stop at the seam is a hesitation in the bar entered, so its own status can stay low because of the seam)
    const a = ctx.F.bars[r.bar - 1] && ctx.F.bars[r.bar - 1][ctx.fin], b = ctx.F.bars[r.bar] && ctx.F.bars[r.bar][ctx.fin];
    const entryOk = r.entry.n >= 2 && r.entry.ok >= Math.min(2, r.entry.n);
    if (!a || !b || shownRank(a.shown) < shownRank('notes') || (shownRank(b.shown) < shownRank('notes') && !entryOk)) continue;
    const lastOk = r.last.length && r.last[r.last.length - 1];
    if (lastOk && lastOk.ok && now - lastOk.t < GUIDE.cleanHourMin * MIN) continue; // went clean within the hour
    const u = r.state === 'open' ? 1 + Math.min(r.stops + r.errAfter, 6) / 12 : r.restarts >= 2 ? 1 : r.state === 'new' ? 0.7 : 0.6;
    seams.push({ r, u });
  }
  seams.sort((x, y) => y.u - x.u || x.r.bar - y.r.bar);
  for (const { r, u } of seams.slice(0, GUIDE.seamsMax)) {
    const L = ctx.two ? seamOf(ctx.F.seams, r.bar, 'L') : null;
    const lMoves = ctx.pat.L && ctx.pat.L.bar[r.bar] >= 0 && ctx.pat.L.bar[r.bar] !== ctx.pat.L.bar[r.bar - 1];
    const lhFirst = ctx.two && ((L && L.state === 'open') || (lMoves && r.state === 'open'));
    const fa = ctx.frags.find((p) => r.bar - 1 >= p.from && r.bar - 1 < p.to), fb = ctx.frags.find((p) => r.bar >= p.from && r.bar < p.to);
    const n = ctx.bs.length;
    push({
      kind: 'seam', bar: r.bar, from: r.bar - 1, to: r.bar + 1, mode: 'learn', u, lhFirst: !!lhFirst,
      // the seam ladder (thread F): last beat to first beat, 4-5, 3-6, the two fragments whole; left hand first when needed
      ladder: [{ win: true, from: r.bar - 1, to: r.bar + 1 }, { from: r.bar - 1, to: r.bar + 1 }, { from: Math.max(0, r.bar - 2), to: Math.min(n, r.bar + 2) }, ...(fa && fb && fa !== fb ? [{ from: fa.from, to: fb.to }] : [])],
      why: `Join bar ${r.bar} to bar ${r.bar + 1}: ${seamWhy(r)}.`,
    });
  }
  // the fragment in work (first not connected) and the one after it
  const work = ctx.frags.filter((p) => p.f.shown !== 'not-started' && shownRank(p.f.shown) < shownRank('connected')).slice(0, 2);
  for (const p of work) {
    // join hands: each hand learned apart, not together
    if (ctx.two && p.R && p.L && shownRank(p.R.shown) >= shownRank('notes') && shownRank(p.L.shown) >= shownRank('notes') && shownRank(p.f.shown) < shownRank('notes')) {
      push({ kind: 'join', from: p.from, to: p.to, mode: 'learn', u: 1, why: `Hands together in ${label(p.from, p.to)}: each hand is learned alone.` });
    }
    // left hand order: its bar classes change more often than the right hand's, memory weak or unmeasured
    if (ctx.two && p.L && shownRank(p.f.shown) >= shownRank('learning') && changes(ctx.pat.L, p) > changes(ctx.pat.R, p) && (p.L.memory == null || p.L.memory < 0.8)) {
      push({ kind: 'lh', from: p.from, to: p.to, hands: 'L', mode: 'memory', u: p.L.memory == null ? 0.8 : 1 - p.L.memory, why: `Left hand order in ${label(p.from, p.to)}: it changes ${changes(ctx.pat.L, p)} times, the right hand ${changes(ctx.pat.R, p)}.` });
    }
  }
  // going on: fragments started and not memorized yet, in piece order (practice of known notes, never capped)
  const started = ctx.frags.filter((p) => p.f.shown !== 'not-started' && shownRank(p.f.shown) < shownRank('memorized')).slice(0, GUIDE.learnMax);
  started.forEach((p, k) => push({ kind: 'learn', from: p.from, to: p.to, mode: 'learn', u: 1.1 - k * 0.15, steps: newSteps(ctx, p), why: `Go on with ${label(p.from, p.to)}: ${SHOWN_NAME[p.f.shown].toLowerCase()} now.` }));
  // new material: the first fragment not started (limited per sitting and per day, and only while nothing learned fails)
  const next = ctx.frags.find((p) => p.f.shown === 'not-started');
  const startedToday = new Set(blocks.filter((b) => b.kind === 'new').map((b) => b.from + '-' + b.to));
  if (next && !coldFailed && (startedToday.size < GUIDE.newPerDay || startedToday.has(next.from + '-' + next.to))) {
    push({ kind: 'new', from: next.from, to: next.to, mode: 'learn', fresh: true, u: 1, steps: newSteps(ctx, next), understand: understandLines(ctx.song, next.from, next.to, ctx.bs), why: `New: ${label(next.from, next.to)} (${next.name}).` });
  }
  // Keep Going: two or more connected fragments, the longest stretch of them in a row
  const conn = ctx.frags.filter((p) => shownRank(p.f.shown) >= shownRank('connected'));
  if (conn.length >= 2) {
    let best = null, cur = null;
    for (const p of ctx.frags) {
      if (shownRank(p.f.shown) >= shownRank('connected')) { cur = cur && cur.to === p.from ? { from: cur.from, to: p.to, n: cur.n + 1 } : { from: p.from, to: p.to, n: 1 }; if (!best || cur.to - cur.from > best.to - best.from) best = cur; } else cur = null;
    }
    const span = best && best.n >= 2 ? best : { from: conn[0].from, to: conn[conn.length - 1].to };
    push({ kind: 'keep', from: span.from, to: span.to, mode: 'keep', u: 1, why: `Keep Going over ${label(span.from, span.to)}: the clock never stops.` });
  }
  return { list: out, coldFailed, type };
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
function seamWhy(r) {
  if (r.state === 'open') return r.stops >= r.errAfter ? `a stop before bar ${r.bar + 1} in ${r.last.filter((x) => x.stop).length} of the last ${r.last.length} runs` : `a wrong key right after it in ${r.last.filter((x) => x.err).length} of the last ${r.last.length} runs`;
  if (r.restarts >= 2) return `${r.restarts} restarts near it`;
  if (r.state === 'new') return 'never played across in one run';
  return `${r.cleanLong} clean of ${2} in a longer run`;
}
// The last from-memory attempt covering a fragment.
function lastMem(memRuns, p) {
  let x = null;
  for (const a of memRuns) if (overlaps(a, p.from, p.to)) x = a;
  return x;
}
// The first from-memory attempt of today on a fragment: true clean, false not, null none.
function firstToday(ctx, memRuns, p) {
  const a = memRuns.find((x) => dayOf(x.t, ctx.tz) === ctx.today && overlaps(x, p.from, p.to) && x.done);
  if (!a) return null;
  const prev = memRuns.filter((x) => x.t < a.t && overlaps(x, p.from, p.to));
  if (!prev.length || dayOf(prev[prev.length - 1].t, ctx.tz) === ctx.today) return null;
  return !!a.clean;
}
// How often a hand's bar class changes from one bar to the next inside a fragment.
function changes(pat, p) {
  if (!pat) return 0;
  let n = 0;
  for (let b = p.from + 1; b < p.to; b++) if (pat.bar[b] >= 0 && pat.bar[b - 1] >= 0 && pat.bar[b] !== pat.bar[b - 1]) n++;
  return n;
}
// Steps of a new fragment, each skipped (or one confirming pass) by its measure.
function newSteps(ctx, p) {
  const st = [];
  const fresh = p.f.shown === 'not-started';
  if (fresh) st.push({ id: 'listen' }, { id: 'understand' });
  for (const h of ctx.two ? ['R', 'L'] : []) {
    const f = p[h];
    if (f && shownRank(f.shown) >= shownRank('notes')) continue;
    // every bar class of this hand already played clean elsewhere: one confirming pass
    const pat = ctx.pat[h];
    const known = pat && Array.from({ length: p.to - p.from }, (_, k) => p.from + k).every((b) => pat.bar[b] < 0 || pat.classes[pat.bar[b]].bars.some((x) => (x < p.from || x >= p.to) && ctx.F.bars[x] && [h, 'B'].some((hh) => ctx.F.bars[x][hh] && shownRank(ctx.F.bars[x][hh].shown) >= shownRank('notes'))));
    st.push(known ? { id: h, confirm: true } : { id: h });
  }
  if (shownRank(p.f.shown) < shownRank('notes')) st.push({ id: ctx.fin === 'B' ? 'B' : ctx.fin });
  if (!p.f.flags.memory) st.push({ id: 'memory' });
  if (!p.f.flags.rhythm) st.push({ id: 'rhythm' });
  const prev = ctx.frags[p.i - 1];
  if (prev && shownRank(prev.f.shown) >= shownRank('notes')) {
    const s = seamOf(ctx.F.seams, p.from, ctx.fin);
    if (!s || s.state !== 'settled') st.push({ id: 'connect', bar: p.from, from: prev.from, to: p.to });
  }
  return st;
}

const elapsedMin = (sit) => Math.max(0, ((sit.now ?? 0) - (sit.start ?? sit.now ?? 0)) / MIN);
// New material minutes allowed in this sitting.
const newCap = (minutes) => (minutes == null ? GUIDE.newCapAt : Math.min(minutes, GUIDE.newCapAt)) * GUIDE.newShare;

// The next block of a sitting, or null when it is over (or nothing is due: the screen offers Finish).
export function guideNext(ctx, sit = {}) {
  const minutes = sit.minutes === undefined ? 30 : sit.minutes;
  const done = sit.done || [];
  const el = elapsedMin(sit);
  const left = minutes == null ? Infinity : minutes - el;
  const { list, type } = guideCandidates(ctx, sit);
  const notDone = list.filter((c) => !done.some((d) => same(d, c) && d.kind !== 'recheck'));
  const withCtl = minutes != null && minutes >= GUIDE.controlFrom;
  const ctl = controlBlock(ctx, done);
  const ctlDone = done.some((d) => d.kind === 'control');
  // 5 minutes: one goal, a seam or a memory check
  if (minutes != null && minutes <= 5) {
    if (done.length) return null;
    const one = pick(notDone.filter((c) => ['unfinished', 'cold', 'recheck', 'seam'].includes(c.kind) || c.unfinished)) || pick(notDone);
    return one ? finish({ ...one, minutes: minutes }, ctx) : null;
  }
  const reserve = withCtl && !ctlDone ? GUIDE.est.control : 0;
  if (left - reserve < GUIDE.minBlock) {
    if (withCtl && !ctlDone && ctl && left >= 1) return finish({ ...ctl, minutes: Math.max(1, Math.min(GUIDE.est.control, Math.floor(left))) }, ctx);
    return null;
  }
  // a break between blocks in long sittings (offered, never forced)
  if ((minutes == null || minutes >= GUIDE.breakFrom) && done.length) {
    const lastBreak = [...done].reverse().find((d) => d.kind === 'break');
    const since = el - (lastBreak ? lastBreak.atMin || 0 : 0);
    if (done[done.length - 1].kind !== 'break' && since >= GUIDE.breakEvery && left - reserve > GUIDE.est.break + GUIDE.minBlock) {
      return { kind: 'break', from: 0, to: 0, hands: ctx.fin, minutes: GUIDE.est.break, offer: true, atMin: Math.round(el), why: 'A short break: stand up, stretch, then go on.', score: 0, wrongKey: null };
    }
  }
  const newUsed = done.filter((d) => d.kind === 'new').reduce((s, d) => s + (d.minutes || 0), 0);
  const capNew = newCap(minutes) - newUsed;
  let pool = notDone.filter((c) => c.kind !== 'new' || capNew >= GUIDE.minBlock);
  // cold checks first in a sitting (never right after their own practice), unfinished ones before all
  const first = !done.filter((d) => d.kind !== 'break').length;
  let c = pick(pool.filter((x) => x.unfinished)) || (first || done.every((d) => d.kind === 'cold' || d.kind === 'break') ? pick(pool.filter((x) => x.kind === 'cold')) : null) || pick(pool);
  if (!c) {
    if (withCtl && !ctlDone && ctl && done.length) return finish({ ...ctl, minutes: Math.min(GUIDE.est.control, Math.max(1, Math.floor(left))) }, ctx);
    return null;
  }
  let m = c.kind === 'new' ? Math.min(Math.max(GUIDE.est.new, Math.floor(capNew)), capNew) : c.minutes;
  if (minutes != null) m = Math.min(m, left - reserve);
  m = Math.max(GUIDE.minBlock, Math.floor(m * 2) / 2);
  return finish({ ...c, minutes: m });
}
const pick = (xs) => xs.reduce((b, x) => (!b || x.score > b.score ? x : b), null);
function finish(b) {
  const { u, ...rest } = b;
  return rest;
}
// The control try: the newest fragment worked on in this sitting, from memory once.
function controlBlock(ctx, done) {
  const last = [...done].reverse().find((d) => ['new', 'learn', 'seam', 'recheck', 'join', 'lh'].includes(d.kind));
  if (!last) return null;
  const p = ctx.frags.find((x) => last.to > x.from && last.from < x.to && (last.kind !== 'seam' || x.from <= last.from)) || { from: last.from, to: last.to };
  return { kind: 'control', from: p.from, to: p.to, hands: ctx.fin, mode: 'memory', once: true, minutes: GUIDE.est.control, score: 0, why: `${cap(label(p.from, p.to))} from memory, once, to end the sitting.`, wrongKey: wrongKeyRule({ kind: 'control' }) };
}

// The forecast of a sitting: guideNext again and again, each block assumed done in its minutes.
export function guidePlan(ctx, sit = {}) {
  const minutes = sit.minutes === undefined ? 30 : sit.minutes;
  const type = GUIDE.types.includes(sit.type) ? sit.type : 'normal';
  const start = sit.start ?? sit.now ?? ctx.now;
  const s = { ...sit, minutes, type, start, now: sit.now ?? ctx.now, done: [...(sit.done || [])] };
  const blocks = [];
  const lim = minutes == null ? GUIDE.forecastMin : minutes;
  for (let k = 0; k < 24; k++) {
    if (minutes == null && elapsedMin(s) >= lim) break;
    const b = guideNext(ctx, s);
    if (!b) break;
    blocks.push(b);
    s.done.push({ ...b, end: 'done', ok: true, t: s.now, atMin: Math.round(elapsedMin(s)) });
    s.now += b.minutes * MIN;
  }
  return { blocks, minutes, type, general: GUIDE.general[type], forecast: minutes == null, total: blocks.reduce((x, b) => x + b.minutes, 0) };
}

// Inside a block. tries = [{ ok }] of this block, oldest first; o = { elapsedMin (in this block) }.
//   cold, recheck, control: one try.  3 clean in a row: next (never the same task again).
//   3 failed in a row (and every 3 more): one offer with one tap: smaller piece, letters back, hands apart. Never silent.
//   Block time is a guide: past it, a clean try moves on; a failing block goes on (with a time-up mark) until he chooses.
export function blockStep(block, tries = [], o = {}) {
  const n = tries.length;
  if (!n) return { act: 'again' };
  if (block.once || ['cold', 'recheck', 'control'].includes(block.kind)) return { act: 'next', why: 'once', ok: !!tries[n - 1].ok };
  let clean = 0, fail = 0;
  for (let i = n - 1; i >= 0 && tries[i].ok; i--) clean++;
  for (let i = n - 1; i >= 0 && !tries[i].ok; i--) fail++;
  if (clean >= GUIDE.inBlock.moveOn) return { act: 'next', why: 'clean' };
  if (fail && fail % GUIDE.inBlock.offerAfter === 0) {
    const offers = offersFor(block);
    if (offers.length) return { act: 'offer', offers };
  }
  const over = o.elapsedMin != null && o.elapsedMin >= block.minutes;
  if (over && tries[n - 1].ok) return { act: 'next', why: 'time' };
  return over ? { act: 'again', timeUp: true } : { act: 'again' };
}
function offersFor(b) {
  const out = [];
  if (b.to - b.from > 2) out.push('smaller');
  if (['memory', 'keep'].includes(b.mode) || ['cold', 'recheck', 'control', 'lh'].includes(b.kind)) out.push('letters');
  if (b.hands === 'B') out.push('hands');
  return out;
}

// data.guide[songId] after a block: { days: { [day]: { blocks: [rec] } }, last }. rec = { kind, from, to, hands, mode,
// t, end done | choice | skip | left, ok, tries, minutes, fresh? }. Keeps the last 14 days. A copy: nothing is rewritten.
export function guideRecord(guide = {}, block, res = {}, now = 0, tz = 0) {
  const day = dayOf(now, tz);
  const days = {};
  for (const [k, v] of Object.entries((guide && guide.days) || {})) if (+k > day - 14) days[k] = v;
  const rec = { kind: block.kind, from: block.from, to: block.to, hands: block.hands, mode: block.mode, t: now, end: res.end || 'done', ok: res.ok ?? null, tries: res.tries || 0, minutes: res.minutes ?? block.minutes, ...(block.fresh ? { fresh: 1 } : {}) };
  days[day] = { blocks: [...((days[day] && days[day].blocks) || []), rec] };
  return { ...(guide || {}), days, last: now };
}
