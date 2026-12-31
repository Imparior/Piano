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
//   wrongKeyRule({ kind, mode, stage }) -> 'wait' | 'move' | 'strict'
//
// block = { kind, from, to (bars, to exclusive), hands, minutes, mode, why, score, once?, steps?, ladder?, bar?, lhFirst?,
//           understand?, wrongKey }
// kinds (plan table): cold (a fragment memorized on an earlier day, not played today: from memory, one try, no warm-up),
//   recheck (memorized today 5+ minutes ago, asked once more), seam (a stop, a wrong first step, restarts, or never crossed
//   in one run: seam ladder), lh (left hand order: its bar classes change more often than the right hand's and its memory
//   is weak or unmeasured), join (each hand Notes learned apart, not together), learn (going on with a fragment started
//   and not memorized: ladder steps, each skipped by measured skill), new (the first fragment not started: Listen,
//   Understand, then the same steps),
//   control (last, from memory once: the newest fragment of the sitting), break (45+ minutes: offered, never forced),
//   tempo (a memorized fragment in time, once a day: slowly first, then 10 % faster after 2 passes in time, up to the
//   written tempo, so "Performance ready" can be reached from Start Learning; audit P1-3).
// Fix wave of the audit of 0.60.1 (Viktor 2026-12-16 "Я ж сказал доделать все"): a fragment whose notes are learned goes
// on from memory first (that try is cold when the bars were not touched for 12 h, so Memorized comes the day after Notes
// learned); hands-apart steps only while both hands play in the fragment and the both-hands notes are not learned; new
// material only while fewer than learnMax fragments are in work; no "Go on" within the hour of its own New material /
// Go on block; cold checks get rarer after passes (1, 2, 4, 7 days).
// 0.76.0 (Viktor 2026-12-23 11:33 PM ET "убери это говно что я по 3 раза в каждом режиме должен повторять одни и те же
// такты ... Мне дальше учить нужно"): one clean run passes a step and a passed step is not asked again (passed(), read
// from the run log; bar statuses keep their own evidence and are not touched). A fragment whose notes went clean once is
// done for lessons: it never blocks new material and gets at most a short review, one try, a capped number per sitting.
// The end-of-sitting control try and the same-day recheck are off (both asked the same bars again).
// Day memory: every sitting of today is read (the attempt log of today + data.guide days): an unfinished block comes
// first, nothing that went clean within the hour is asked again, what was memorized in the morning gets its recheck in
// the evening, new fragments are limited per day (never the practice itself). Ending early is stored as end 'choice'.

import { bars, sliceNotes, suggestPhrases } from './song.js';
import { readSong } from './mastery.js';
import { barFacets, shownRank, SHOWN_NAME } from './facets.js';
import { seamOf, SEAM_OK } from './seams.js';
import { patterns } from './piece.js';
import { finalHands } from './songprogress.js';
import { dayOf } from './session.js';
import { understandLines } from './needs.js';
import { startPct, tempoUp } from './tempo.js';
import { rhythmNeed, rtBlockSteps, rtKey, rtMinutes } from './rtplan.js';
import { lhBars, lhJump } from './lhmap.js';
import { FLOW_KINDS, connectionBlock, dueConnections, flowSitNext, spotIdOf } from './flowsit.js';

export const GUIDE = {
  lengths: [5, 10, 15, 20, 30, 45, 60, null], // null = no limit
  types: ['normal', 'flow', 'light', 'song'],
  est: { cold: 2, recheck: 2, seam: 2, lh: 5, join: 6, learn: 6, new: 8, tempo: 3, rhythm: 3, control: 2, break: 3, flow: 2 }, // minutes per block
  weights: {
    // tempo and rhythm 0: Viktor 2026-12-18 "Я не хочу чтобы ритм предлагало, убери его из обязательных" (no Rhythm or
    // Tempo block, no rhythm step in Go on; the Rhythm Trainer stays in Songs). GUIDE.rhythm turns the whole path back on.
    // flow = one short connection (flowsit.js, 0.87.0), a review block; the Flow sitting type is planned in flowsit.js
    normal: { cold: 10, recheck: 0, seam: 8, join: 7, lh: 6, learn: 6, new: 5, tempo: 0, rhythm: 0, flow: 9 },
    light: { cold: 10, recheck: 0, seam: 6, join: 3, lh: 5, learn: 3, new: 0, tempo: 0, rhythm: 0, flow: 0 }, // known material only, nothing new
    song: { cold: 10, recheck: 0, seam: 8, join: 7, lh: 6, learn: 6, new: 5, tempo: 0, rhythm: 0, flow: 9 }, // as Normal, no general drills
  },
  rhythm: false, // rhythm work in lessons (Rhythm / Tempo blocks, the rhythm step, the click-slip Transition block): off since 0.70.1
  memory: false, // from memory on the planner's own word (cold, recheck, left hand blocks, the Memory step): off since 0.100.0, he opens it himself
  general: { normal: 2, flow: 0, light: 1, song: 0 }, // general (non-piece) blocks a Today sitting may add with a main piece
  reviewEvery: 15, reviewNoLimit: 2, // old bars: one review try per started 15 minutes of the sitting, while there is something new to learn
  control: false, // the control try at the end of a sitting (the bars just played, once more)
  learnMax: 3, // fragments started and not clean yet that the planner goes on with (in piece order); new material waits while this many are in work
  coldGap: [1, 2, 4, 7], // days between cold checks of a fragment after 0, 1, 2, 3+ passed cold checks in a row (a failed one starts again at 1)
  tempo: { start: 60, step: 10, max: 100, per: 2 }, // the tempo block: 60 % first, +10 % after 2 passes in time, up to 100 %
  newPerDay: 8, // new fragments started per day (going on with a started one is always allowed)
  controlFrom: 10, // with control on: sittings of 10 minutes or more (part 14: "10: check, one main block, control")
  recheckMin: 5, // a fragment memorized now is asked again 5+ minutes later
  cleanHourMin: 60, // a block that went clean within the hour is not asked again
  breakEvery: 25, breakFrom: 45, // 45+ minutes and no limit: a break offered after every 25 minutes of blocks
  forecastMin: 30, // the forecast of a sitting with no limit
  seamsMax: 3, // seam candidates per plan
  joinTries: 3, // a join is taught: up to 3 tries a step (left hand alone, then both hands), one clean one is enough (0.101.0)
  afterRun: 1, // after a whole run of the piece a lesson starts with this many of the places that cost him most in it (0.101.0)
  fewNotes: 2, // a hand with this many notes or fewer in a fragment gets no step alone (bars 65-69: one chord)
  minBlock: 2, // a block shorter than 2 minutes is not started
  inBlock: { moveOn: 1, offerAfter: 3 }, // one clean run: next; 3 failed in a row: one offer, one tap
};

// Rhythm work in lessons on / off (tests, and a way back if he asks for it): the weights of 0.70.0 and GUIDE.rhythm.
export function guideRhythm(on) {
  GUIDE.rhythm = !!on;
  const w = on ? { normal: [5, 7], light: [6, 7], song: [5, 7] } : { normal: [0, 0], light: [0, 0], song: [0, 0] };
  for (const [t, [tempo, rhythm]] of Object.entries(w)) Object.assign(GUIDE.weights[t], { tempo, rhythm });
}

// From memory planned by itself on / off (tests of the planner's memory rules).
export function guideMemory(on) { GUIDE.memory = !!on; }

const MIN = 60000;
const label = (from, to) => (to - from === 1 ? `bar ${from + 1}` : `bars ${from + 1}-${to}`);

// Fragments of a piece: its phrases (Shchedryk: 4 bars each), bars with notes only.
export function fragments(song, bs = bars(song)) {
  const ps = song.phrases && song.phrases.length ? song.phrases : suggestPhrases(song);
  return ps.map((p) => ({ from: p.from, to: Math.min(p.to, bs.length), name: p.name })).filter((p) => p.to > p.from && song.notes.some((n) => n.t >= bs[p.from].t - 1e-6 && n.t < bs[p.to - 1].t + bs[p.to - 1].len - 1e-6));
}

// What he has already played clean at least once (no wrong key, no stop, to the end): per hand, and from memory without
// the eye. A stop = a hesitation against the run's own pace (attempts.js), so slow even playing passes.
// A run with both hands passes each hand too. Part-bar drills and Join hands (the app plays one hand) do not count.
// Only the planner reads this, to not ask for a step again; statuses (facets.js) need their own evidence.
export function passed(list, fin, stops = false) { // stops: true = a run with stops counts too (Flow works on the stops)
  const P = { R: new Set(), L: new Set(), B: new Set(), mem: new Set() };
  for (const a of list) {
    if (!a.counted || !a.done || a.problem || (!stops && a.hes) || a.win || a.join) continue;
    for (let b = a.from; b < a.to; b++) {
      for (const h of a.hands === 'B' ? ['R', 'L', 'B'] : [a.hands]) if (P[h]) P[h].add(b);
      if (a.hands === fin && a.shown === 0 && a.stage !== 'explore' && !(a.bars[b] && a.bars[b].eye)) P.mem.add(b);
    }
  }
  return P;
}

// Everything the planner reads, once. log = the raw run log (prog.log, or archive + log); guide = data.guide[songId].
export function guideContext(song, log, o = {}) {
  const bs = bars(song), fin = finalHands(song), now = o.now || 0, tz = o.tz || 0;
  const list = readSong(log || [], song, { barList: bs });
  // touched: every try, also a Hint run or the notes shown in From memory (they count for nothing; the bar is not "Not started", audit P2-9)
  const F = barFacets(list, song, { barList: bs, log, tz, lhm: o.lhm, touched: readSong(log || [], song, { barList: bs, all: true }) }); // o.lhm = data.lhm.s[song].log (left hand memory exercises, thread C)
  const two = song.notes.some((n) => n.h === 'R') && song.notes.some((n) => n.h === 'L');
  const clean = passed(list, fin);
  const every = (x, set) => !!x && x.bars.length > 0 && x.bars.every((b) => set.has(b));
  const frags = fragments(song, bs).map((p, i) => {
    const f = F.fragment(p.from, p.to, fin), R = two ? F.fragment(p.from, p.to, 'R') : null, L = two ? F.fragment(p.from, p.to, 'L') : null;
    // done = the notes of the fragment are learned or went clean once: not new material any more, never in the way of it
    const done = shownRank(f.shown) >= shownRank('notes') || every(f, clean[fin]);
    return { ...p, i, f, R, L, done, cleanR: every(R, clean.R), cleanL: every(L, clean.L), cleanMem: !!f.flags.memory || every(f, clean.mem) };
  });
  const today = dayOf(now, tz);
  const todayRuns = list.filter((a) => dayOf(a.t, tz) === today);
  // notes passed: clean once, or the status says so (a bar without notes is passed too). Flow asks only for these.
  const sounding = new Set(sliceNotes(song, 0, bs.length, fin, bs).map((n) => barAt(n.t)));
  function barAt(t) { let b = 0; while (b + 1 < bs.length && bs[b + 1].t <= t + 1e-6) b++; return b; }
  const played = passed(list, fin, true)[fin];
  const known = (b) => !sounding.has(b) || played.has(b) || !!(F.bars[b] && F.bars[b][fin] && shownRank(F.bars[b][fin].shown) >= shownRank('notes'));
  return { song, bs, fin, two, list, F, frags, now, tz, today, todayRuns, known, flow: o.flow || null, log: log || [], guide: o.guide || {}, rt: o.rt || {}, pat: { R: two || fin === 'R' ? patterns(song, 'R', bs) : null, L: two || fin === 'L' ? patterns(song, 'L', bs) : null } };
}

const overlaps = (a, from, to) => a.from < to && a.to > from;
// blocks of today: data.guide days + this sitting's done list
function dayBlocks(ctx, sit) {
  const d = ((ctx.guide && ctx.guide.days) || {})[ctx.today];
  return [...((d && d.blocks) || []), ...((sit && sit.done) || [])];
}
const same = (x, y) => x.kind === y.kind && x.from === y.from && x.to === y.to && spotIdOf(x) === spotIdOf(y);
// New material and Go on of the same bars are one piece of work (a started "new" block comes back as "Go on")
const isWork = (b) => b.kind === 'new' || b.kind === 'learn';
const sameWork = (x, y) => same(x, y) || (isWork(x) && isWork(y) && x.from === y.from && x.to === y.to);
// the block was worked on: done, or its time was up (it did not end clean, and is offered again in a later sitting)
const worked = (b) => b.end === 'done' || b.end === 'time';

// The wrong key reaction per mode (Viktor's answer to question 3, 2026-12-16: wait on the first passes of a new fragment
// and in Memory; move on in practice; Perform strict time).
export function wrongKeyRule({ kind = null, mode = 'learn', stage = 'practice' } = {}) {
  if (mode === 'perform' || mode === 'rhythm' || mode === 'perf') return 'strict';
  if (mode === 'memory' || mode === 'recall' || ['cold', 'recheck', 'control'].includes(kind)) return 'wait';
  if ((kind === 'new' || kind === 'learn') && stage === 'explore') return 'wait'; // the screen asks again per run with its stage
  return 'move';
}

// Every candidate block of this moment, scored. Not ordered.
export function guideCandidates(ctx, sit = {}) {
  const type = GUIDE.types.includes(sit.type) ? sit.type : 'normal';
  const W = GUIDE.weights[type] || GUIDE.weights.normal; // the Flow type has no weights: flowsit.js plans it
  const out = [];
  const blocks = dayBlocks(ctx, sit);
  const now = sit.now ?? ctx.now;
  const memRuns = ctx.list.filter((a) => a.shown === 0 && a.stage !== 'explore');
  const touchedToday = (from, to) => ctx.todayRuns.some((a) => overlaps(a, from, to)) || blocks.some((b) => b.kind !== 'break' && overlaps(b, from, to));
  const push = (b) => {
    if (b.mode === 'memory' && !GUIDE.memory) { // not by itself; Light ("play what you know") keeps the old bars, with the notes
      if (type !== 'light' || b.kind !== 'cold') return;
      b = { ...b, mode: 'learn', why: `${cap(label(b.from, b.to))} with the notes, once: bars you know.` };
    }
    if (W[b.kind] > 0 || b.kind === 'unfinished') out.push({ hands: ctx.fin, minutes: GUIDE.est[b.kind], ...(REVIEW.includes(b.kind) ? { review: true, once: true } : {}), ...b, score: Math.round((W[b.kind] || 10) * (b.u ?? 1) * 100) / 100, wrongKey: wrongKeyRule({ kind: b.kind, mode: b.mode, stage: b.kind === 'new' ? 'explore' : 'practice' }) });
  };
  for (const p of ctx.frags) {
    const f = p.f;
    // notes clean but not memorized yet: one try from memory on a later day is its short review
    if (p.done && !f.flags.memory && shownRank(f.shown) >= shownRank('learning') && !touchedToday(p.from, p.to)) {
      push({ kind: 'cold', from: p.from, to: p.to, mode: 'memory', u: 1.5, why: `${cap(label(p.from, p.to))} from memory, once: a short review, then on to new bars.` });
    }
    // cold: memorized on an earlier day, not played today
    else if (f.flags.memory && !touchedToday(p.from, p.to)) {
      const last = lastMem(memRuns, p);
      const days = last ? ctx.today - dayOf(last.t, ctx.tz) : 0;
      const passed = coldPasses(ctx, p);
      const gap = GUIDE.coldGap[Math.min(passed, GUIDE.coldGap.length - 1)];
      if (last && days >= gap) {
        const when = days === 1 ? 'yesterday' : days + ' days ago';
        push({ kind: 'cold', from: p.from, to: p.to, mode: 'memory', once: true, u: 1 + Math.min(days - gap + 1, 7) / 7, why: `${cap(label(p.from, p.to))} from memory, once: last played ${when}${passed ? `, ${passed} ${passed === 1 ? 'check' : 'checks'} passed before` : ''}.` });
      }
    }
    // recheck: memorized today, asked again once 5+ minutes later
    const memToday = memRuns.filter((a) => dayOf(a.t, ctx.tz) === ctx.today && overlaps(a, p.from, p.to));
    const c0 = memToday.find((a) => a.clean);
    if (c0 && !memToday.some((a) => a.t >= c0.t + GUIDE.recheckMin * MIN) && now >= c0.t + GUIDE.recheckMin * MIN && !blocks.some((b) => b.kind === 'recheck' && same(b, { kind: 'recheck', from: p.from, to: p.to }))) {
      push({ kind: 'recheck', from: p.from, to: p.to, mode: 'memory', once: true, u: 1.2, why: `${cap(label(p.from, p.to))} from memory again: clean from memory ${ago(now - c0.t)}.` });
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
    // he crosses it clean now (the last two crossings, not open): no Transition block for it (0.70.1, Viktor 2026-12-18
    // "Непонятно что оно и так выходит?"); a seam never crossed in one run, or one he stops at, still gets one
    if (r.state !== 'open' && r.last.length >= 2 && r.last.slice(-2).every((x) => x.ok)) continue;
    // the longest pause of now first (0.100.1: it was the count of all stops ever, full at 6, so every open join was equal
    // and the first bar in the piece won: 12 into 13 asked every day with a pause of 0.7 s, the joins of bars 21-29 never)
    const u = r.state === 'open' ? 1 + Math.min(seamLoss(r), 6) / 12 : r.restarts >= 2 ? 1 : r.state === 'new' ? 0.7 : 0.6;
    seams.push({ r, u });
  }
  seams.sort((x, y) => y.u - x.u || x.r.bar - y.r.bar);
  const seamPush = (r, u, why) => {
    if (ctx.lhBars === undefined) ctx.lhBars = ctx.two ? lhBars(ctx.song, ctx.bs) : null;
    const jump = ctx.lhBars && lhJump(ctx.song, r.bar, ctx.bs, ctx.lhBars);
    const fa = ctx.frags.find((p) => r.bar - 1 >= p.from && r.bar - 1 < p.to), fb = ctx.frags.find((p) => r.bar >= p.from && r.bar < p.to);
    const n = ctx.bs.length;
    push({
      kind: 'seam', bar: r.bar, from: r.bar - 1, to: r.bar + 1, mode: 'learn', u, lhFirst: !!jump, once: false, tries: GUIDE.joinTries,
      // 0.101.0 (Viktor 2026-12-28 "Все пять", point 2; 32 into 33 was asked 5 times in one evening, "Not yet" each time): one
      // try measured the join and taught nothing. Now the left hand alone over the bar line, when it changes there, then
      // both hands over the join: up to 3 tries each, one clean one is enough
      why: `Join bar ${r.bar} to bar ${r.bar + 1}: ${why || seamWhy(r)}.`,
    });
  };
  for (const { r, u } of seams.slice(0, GUIDE.seamsMax)) seamPush(r, u);
  // the fragment in work (first not connected) and the one after it
  const work = ctx.frags.filter((p) => p.f.shown !== 'not-started' && shownRank(p.f.shown) < shownRank('connected')).slice(0, 2);
  for (const p of work) {
    // join hands: each hand learned apart, not together
    if (ctx.two && !p.done && p.R && p.L && shownRank(p.R.shown) >= shownRank('notes') && shownRank(p.L.shown) >= shownRank('notes')) {
      push({ kind: 'join', from: p.from, to: p.to, mode: 'learn', u: 1, why: `Hands together in ${label(p.from, p.to)}: each hand is learned alone.` });
    }
    // left hand order: its bar classes change more often than the right hand's, memory weak or unmeasured
    if (ctx.two && p.done && p.L && shownRank(p.f.shown) >= shownRank('learning') && changes(ctx.pat.L, p) > changes(ctx.pat.R, p) && (p.L.memory == null || p.L.memory < 0.8)) {
      push({ kind: 'lh', from: p.from, to: p.to, hands: 'L', mode: 'memory', u: p.L.memory == null ? 0.8 : 1 - p.L.memory, why: `Left hand order in ${label(p.from, p.to)}: it changes ${changes(ctx.pat.L, p)} times, the right hand ${changes(ctx.pat.R, p)}.` });
    }
  }
  // going on: fragments started whose notes have not gone clean yet, in piece order. The first learnMax come first; every
  // other started one gets its turn after all other work, while there is time (big check z21)
  const inWork = ctx.frags.filter((p) => p.f.shown !== 'not-started' && !p.done);
  // its own New material or Go on block went done within the hour (this sitting or an earlier one today): not again now
  // (the first with-notes runs of New material are Explore and count for nothing; asking the same steps again at once
  // is the repetition of 2026-12-10; audit P2-2)
  const workedNow = (p) => blocks.some((b) => (b.kind === 'new' || b.kind === 'learn') && overlaps(b, p.from, p.to) && worked(b) && now - (b.t || 0) < GUIDE.cleanHourMin * MIN);
  inWork.forEach((p, k) => {
    if (workedNow(p)) return;
    const first = k < GUIDE.learnMax;
    const steps = newSteps(ctx, p);
    if (!first && !steps.length) return;
    push({ kind: 'learn', from: p.from, to: p.to, mode: 'learn', u: first ? 1.1 - k * 0.15 : 0.1 - (k - GUIDE.learnMax) / 1000, steps, why: `Go on with ${label(p.from, p.to)}: ${SHOWN_NAME[p.f.shown].toLowerCase()} now.` });
  });
  // rhythm (stage W3-F, Viktor 2026-12-18 section 8): a memorized fragment whose own judged Rhythm runs are weak (notes known, rhythm
  // bad) gets a Rhythm Trainer block (Listen, Tap, Guided at his start tempo), once a day; when the trouble is the move into a bar,
  // a Transition block instead. Never on a fragment still in New material / Go on (new notes and a new rhythm are never mixed).
  const rhyDone = (p) => blocks.some((b) => b.kind === 'rhythm' && overlaps(b, p.from, p.to) && worked(b));
  const rhythmHere = new Set();
  for (const p of GUIDE.rhythm ? ctx.frags : []) {
    if (shownRank(p.f.shown) < shownRank('memorized') || p.f.flags.rhythm || rhythmHere.size >= 2) continue;
    if (blocks.some((b) => (b.kind === 'new' || b.kind === 'learn') && overlaps(b, p.from, p.to) && worked(b))) continue;
    const key = p.from + '-' + p.to;
    ctx.rhy = ctx.rhy || new Map();
    if (!ctx.rhy.has(key)) ctx.rhy.set(key, rhythmNeed(ctx.log, ctx.song, p.from, p.to, ctx.bs, { now: ctx.now }));
    const need = ctx.rhy.get(key);
    if (need.state === 'moves') {
      const rec = seamOf(ctx.F.seams, need.moves.bar, ctx.fin);
      if (rec && rec.bar > 0 && !out.some((c) => c.kind === 'seam' && c.bar === rec.bar) && !blocks.some((b) => b.kind === 'seam' && b.bar === rec.bar && worked(b))) {
        seamPush(rec, 1.15, `the click loses you going into it in ${need.moves.n} of ${need.moves.of} slips`);
      }
      continue;
    }
    // 0.70.0 (stage G P1 5): never judged with the click (fewer than 2 runs, his old runs are judged from their keys) is a
    // Rhythm block too: the first tempo work on a fragment goes Listen, Tap, Guided, never a bare click run
    const first = need.state === 'none' && p.f.tempo == null; // never in time with the click yet
    if ((need.state !== 'weak' && !first) || rhyDone(p)) continue;
    rhythmHere.add(key);
    const sp = startPct(ctx.log, ctx.song, p.from, p.to, ctx.bs, { now: ctx.now || Date.now() });
    const t = nextTempo(p.f.tempo, sp.pct, ctx.song.bpm), bpm = Math.round((ctx.song.bpm * t) / 100);
    push({
      kind: 'rhythm', from: p.from, to: p.to, mode: 'rhythm', tempo: t, bpm, u: 1.1 + Math.min(0.3, (0.8 - Math.min(0.8, need.onTime)) * 1.5),
      minutes: rtMinutes(sit.minutes === undefined ? 30 : sit.minutes), steps: rtBlockSteps(ctx.rt[rtKey(ctx.song, p.from, p.to, ctx.fin)]),
      why: first
        ? `${cap(label(p.from, p.to))}: you know the notes; now with the click for the first time. Listen, tap it on one key, then play it with the click at ${bpm} bpm.`
        : `${cap(label(p.from, p.to))}: you know the notes, the rhythm is not steady yet (${need.why}). Listen, tap it on one key, then play it with the click at ${bpm} bpm.`,
    });
  }
  // tempo: memorized fragments not yet in time at the written tempo on 2 days, the first two in piece order, once a day
  const tempoDue = ctx.frags.filter((p) => shownRank(p.f.shown) >= shownRank('memorized') && !(p.f.flags.rhythm && p.f.flags.tempoDays)).slice(0, 2);
  tempoDue.forEach((p, k) => {
    if (blocks.some((b) => b.kind === 'tempo' && b.from === p.from && b.to === p.to && worked(b) && b.ok !== false)) return;
    if (rhythmHere.has(p.from + '-' + p.to) || rhyDone(p)) return; // the Rhythm block works on this one now
    // the first tempo is his own (85 % of his tempo on these bars, read from his Learn and Recall runs), never 60 % of the
    // written one (50.4 bpm on Shchedryk: too slow to feel the beat, audit F1)
    const sp = startPct(ctx.log, ctx.song, p.from, p.to, ctx.bs, { now: ctx.now || Date.now() });
    const t = nextTempo(p.f.tempo, sp.pct, ctx.song.bpm), bpm = Math.round((ctx.song.bpm * t) / 100);
    push({ kind: 'tempo', from: p.from, to: p.to, mode: 'rhythm', tempo: t, bpm, u: 1 - k * 0.1, why: p.f.tempo == null ? `${cap(label(p.from, p.to))} in time with the click at ${bpm} bpm${sp.own ? ` (you play them at about ${Math.round(sp.own)} on your own)` : ''}: memorized, not yet in time.` : `${cap(label(p.from, p.to))} in time at ${bpm} bpm: twice in time at ${Math.round((ctx.song.bpm * p.f.tempo) / 100)} bpm before.` });
  });
  // new material: the first fragment not started that this sitting has not taken yet (limited per day). Old bars never
  // block it: a failed cold check or a weak earlier fragment is a review, not a gate
  const taken = (p) => ((sit && sit.done) || []).some((b) => isWork(b) && overlaps(b, p.from, p.to));
  const next = ctx.frags.find((p) => p.f.shown === 'not-started' && !taken(p));
  const startedToday = new Set(blocks.filter((b) => b.kind === 'new').map((b) => b.from + '-' + b.to));
  if (next && inWork.length < GUIDE.learnMax && (startedToday.size < GUIDE.newPerDay || startedToday.has(next.from + '-' + next.to))) {
    push({ kind: 'new', from: next.from, to: next.to, mode: 'learn', fresh: true, u: 1, steps: newSteps(ctx, next), understand: understandLines(ctx.song, next.from, next.to, ctx.bs), why: `Not played yet: ${next.name}.` });
  }
  // one short connection (Flow history), never more than one per started 15 minutes; Not now on its hint keeps it away too
  const flows = ((sit && sit.done) || []).filter((b) => b.kind === 'flow').length;
  if (W.flow > 0 && flows < reviewCap(sit.minutes === undefined ? 30 : sit.minutes) && !(ctx.flow && ctx.flow.off > now)) {
    const c = dueConnections(ctx, sit)[0];
    if (c) push({ ...connectionBlock(ctx, c), mode: 'learn', u: 1 });
  }
  unfinished(ctx, sit, blocks, out, push, W);
  return { list: out, type };
}

// Unfinished blocks of today (left, ended by choice, or the time was up) come first in a later sitting. A later done or
// skipped block of the same work closes them.
function unfinished(ctx, sit, blocks, out, push, W) {
  for (const b of blocks.filter((x) => x.end && x.end !== 'done' && x.end !== 'skip' && x.kind !== 'break' && !FLOW_KINDS.includes(x.kind))) { // a Flow block is planned anew, never carried over
    if (blocks.some((y) => sameWork(y, b) && (y.end === 'done' || y.end === 'skip') && (y.t || 0) >= (b.t || 0))) continue;
    if ((sit.done || []).some((y) => sameWork(y, b)) || out.some((c) => c.unfinished && sameWork(c, b))) continue;
    const why = `Go on with ${label(b.from, b.to)}: ${b.end === 'time' ? 'the time was up before all its steps were played' : 'left unfinished earlier today'}.`;
    const i = out.findIndex((c) => sameWork(c, b));
    const p = isWork(b) && ctx.frags.find((x) => x.from === b.from && x.to === b.to);
    // only new bars come back as unfinished: an old fragment, a review or a repair never takes the place of new material
    if (REVIEW.includes(b.kind) || ctx.frags.some((x) => x.done && x.from <= b.from && x.to >= b.to)) continue;
    if (p) {
      // the steps come from what he can do now, so the played ones are not asked again; Listen and Understand only
      // while he has not played a try of the block
      const steps = newSteps(ctx, p).filter((s) => !(b.tries > 0 && (s.id === 'listen' || s.id === 'understand')));
      if (!steps.some((s) => s.id !== 'listen' && s.id !== 'understand')) continue;
      const fresh = p.f.shown === 'not-started';
      if (i >= 0) out.splice(i, 1);
      push({ kind: fresh ? 'new' : 'learn', from: p.from, to: p.to, mode: 'learn', u: 2, unfinished: true, steps, ...(fresh ? { fresh: true, understand: understandLines(ctx.song, p.from, p.to, ctx.bs) } : {}), why });
    } else if (i >= 0) {
      // the planner still asks for it: its own block, put first
      out[i] = { ...out[i], unfinished: true, u: 2, score: (W[out[i].kind] || 10) * 2, why };
    } else if (!(b.end === 'time' && b.kind === 'join')) {
      // (a time-up join block the planner no longer asks for is not needed any more)
      push({ kind: b.kind, from: b.from, to: b.to, hands: b.hands || ctx.fin, mode: b.mode || 'learn', u: 2, unfinished: true, why });
    }
  }
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
// "12 min ago", "3 h ago" (audit P2-10 c: "1202 min ago")
const ago = (ms) => { const m = Math.round(ms / MIN); return m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
// The tempo of the next tempo block (% of the written tempo): his start tempo first (start, from tempo.js startPct; 60 %
// without one, the old rule); after 2 passes in time at t, +4 bpm (+5 from 100 bpm) when the piece's bpm is given, else
// +10 % (at 90 % and more: the same tempo again on another day, Performance ready needs 2 days), never above the written.
export function nextTempo(t, start = GUIDE.tempo.start, bpm = 0) {
  const T = GUIDE.tempo;
  if (t == null || t < start - 0.5) return start;
  if (t >= 90 - 1e-6) return Math.min(T.max, Math.round(t * 100) / 100);
  if (!bpm) { const r = Math.round(t / 5) * 5; return Math.min(T.max, r + T.step); }
  return Math.min(T.max, Math.round((tempoUp((bpm * t) / 100, bpm) * 10000) / bpm) / 100);
}
// Cold checks of a fragment passed in a row, newest first (a failed one ends the count), from data.guide (14 days).
function coldPasses(ctx, p) {
  const recs = [];
  for (const d of Object.values((ctx.guide && ctx.guide.days) || {})) for (const b of (d && d.blocks) || []) if (b.kind === 'cold' && b.mode !== 'learn' && b.from === p.from && b.to === p.to && b.end === 'done' && b.ok != null) recs.push(b);
  recs.sort((x, y) => (y.t || 0) - (x.t || 0));
  let n = 0;
  for (const b of recs) { if (!b.ok) break; n++; }
  return n;
}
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
  const fNotes = p.done;
  // hands apart only while both hands play in this fragment (Shchedryk 1-4 and 33-36: the left hand rests, the hand facet
  // of the hand that plays is never fed by its runs, which are stored as both hands) and the both-hands notes are not learned
  const both = ctx.two && p.R && p.L && p.R.bars.length > 0 && p.L.bars.length > 0;
  for (const h of both && !fNotes ? ['R', 'L'] : []) {
    const f = p[h];
    if (sliceNotes(ctx.song, p.from, p.to, h, ctx.bs).length <= GUIDE.fewNotes) continue; // one chord: nothing to learn alone (0.101.0)
    if (p['clean' + h] || (f && shownRank(f.shown) >= shownRank('notes'))) continue;
    // every bar class of this hand already played clean elsewhere: one confirming pass
    const pat = ctx.pat[h];
    const known = pat && Array.from({ length: p.to - p.from }, (_, k) => p.from + k).every((b) => pat.bar[b] < 0 || pat.classes[pat.bar[b]].bars.some((x) => (x < p.from || x >= p.to) && ctx.F.bars[x] && [h, 'B'].some((hh) => ctx.F.bars[x][hh] && shownRank(ctx.F.bars[x][hh].shown) >= shownRank('notes'))));
    st.push(known ? { id: h, confirm: true } : { id: h });
  }
  if (!fNotes) st.push({ id: ctx.fin === 'B' ? 'B' : ctx.fin });
  if (GUIDE.memory && !p.cleanMem) st.push({ id: 'memory' });
  if (GUIDE.rhythm && !p.f.flags.rhythm) st.push({ id: 'rhythm' });
  const prev = ctx.frags[p.i - 1];
  if (prev && prev.done) {
    const s = seamOf(ctx.F.seams, p.from, ctx.fin), last = s && s.last.length ? s.last[s.last.length - 1] : null;
    // from the last bar before the seam, not the whole old fragment again
    if (!s || (s.state !== 'settled' && !(last && last.ok))) st.push({ id: 'connect', bar: p.from, from: Math.max(prev.from, p.from - 1), to: p.to });
  }
  return st;
}

const elapsedMin = (sit) => Math.max(0, ((sit.now ?? 0) - (sit.start ?? sit.now ?? 0)) / MIN);
// Review = old bars asked again (one try each). Forward = Go on / New material / Join hands on bars not clean yet.
export const REVIEW = ['cold', 'recheck', 'seam', 'lh', 'tempo', 'rhythm', 'flow'];
export const reviewCap = (minutes) => (minutes == null ? GUIDE.reviewNoLimit : Math.max(1, Math.ceil(minutes / GUIDE.reviewEvery)));
// The blocks to pick from: while there is something forward to do, review stops at its cap. Light is review by design.
function withCap(list, done, minutes, type, fill) { // fill: bars that cost him time now are waiting (fillBlock), as good as forward work
  if (type === 'light') return list;
  const forward = list.filter((c) => !c.review);
  return (forward.length || (fill && fill.loss)) && done.filter((d) => d.review).length >= reviewCap(minutes) ? forward : list;
}

// The next block of a sitting, or null when it is over (or nothing is due: the screen offers Finish).
export function guideNext(ctx, sit = {}) {
  const minutes = sit.minutes === undefined ? 30 : sit.minutes;
  const done = sit.done || [];
  const el = elapsedMin(sit);
  const left = minutes == null ? Infinity : minutes - el;
  if (sit.type === 'flow') {
    const b = flowSitNext(ctx, { ...sit, minutes });
    if (!b) return null;
    return breakDue(ctx, done, minutes, el, left) || { ...b, wrongKey: 'move' };
  }
  const { list, type } = guideCandidates(ctx, sit);
  const notDone = list.filter((c) => !done.some((d) => same(d, c) && d.kind !== 'recheck'));
  const withCtl = GUIDE.control && minutes != null && minutes >= GUIDE.controlFrom;
  const ctl = controlBlock(ctx, done);
  const ctlDone = done.some((d) => d.kind === 'control');
  const fill = type !== 'light' ? fillBlock(ctx, sit, done) : null;
  const run = type !== 'light' ? runBlock(ctx, sit, done) : null; // what stopped him in his last whole run comes first
  // 5 minutes: one goal at a time, never one try of a few seconds while bars that cost him time are waiting. The goal
  // takes all the time that is left (a Rhythm block too, 0.70.0); one passed early is followed by the next one, so
  // "Go on, 4 min" is about 4 minutes and not one clean run.
  if (minutes != null && minutes <= 5) {
    if (done.length && left < GUIDE.minBlock) return null;
    const one = run || pick(notDone.filter((c) => c.unfinished)) || pick(notDone.filter((c) => !c.review)) || (fill && fill.loss ? fill : null) || pick(notDone) || fill;
    return one ? finish({ ...one, minutes: done.length ? Math.floor(left * 2) / 2 : minutes }, ctx) : null;
  }
  const reserve = withCtl && !ctlDone ? GUIDE.est.control : 0;
  if (left - reserve < GUIDE.minBlock) {
    if (withCtl && !ctlDone && ctl && left >= 1) return finish({ ...ctl, minutes: Math.max(1, Math.min(GUIDE.est.control, Math.floor(left))) }, ctx);
    return null;
  }
  const rest = breakDue(ctx, done, minutes, el, left - reserve);
  if (rest) return rest;
  // a connection never comes before new material: only once this sitting has had its new block (when one is due) and
  // some forward work (when there is any)
  const fwd = (x) => x.kind === 'new' || x.kind === 'learn' || x.kind === 'join';
  const late = (done.some((d) => d.kind === 'new') || !notDone.some((c) => c.kind === 'new')) && (done.some(fwd) || !notDone.some(fwd));
  // and never in place of new bars: not where its minutes would cost the sitting a new block
  const fits = (t) => (t < GUIDE.minBlock ? 0 : Math.floor((t - GUIDE.minBlock) / GUIDE.est.new) + 1); // new blocks in t minutes
  const costs = minutes != null && notDone.some((c) => c.kind === 'new') && fits(left - reserve - GUIDE.est.flow) < fits(left - reserve);
  // where 2 or more reviews fit (16 minutes and up), one of them is held for the connection: cold checks alone would
  // fill them all, and he would never meet the place where he pauses
  const cap = reviewCap(minutes);
  const held = !costs && cap >= 2 && !done.some((d) => d.kind === 'flow') && done.filter((d) => d.review).length >= cap - 1 && notDone.some((c) => c.kind === 'flow');
  const open = held ? notDone.filter((c) => !c.review || c.kind === 'flow') : notDone;
  const pool = withCap(late && !costs ? open : open.filter((c) => c.kind !== 'flow'), done, minutes, type, fill);
  // cold tries first in a sitting (never right after their own practice); unfinished ones before all
  const early = done.every((d) => d.kind === 'cold' || d.kind === 'break');
  let c = run || pick(pool.filter((x) => x.unfinished)) || (early ? pick(pool.filter((x) => x.kind === 'cold')) : null) || pick(pool);
  if (!c) c = fill;
  if (!c) {
    if (withCtl && !ctlDone && ctl && done.length) return finish({ ...ctl, minutes: Math.min(GUIDE.est.control, Math.max(1, Math.floor(left))) }, ctx);
    return null;
  }
  let m = c.minutes;
  if (minutes != null) m = Math.min(m, left - reserve);
  m = Math.max(GUIDE.minBlock, Math.floor(m * 2) / 2);
  return finish({ ...c, minutes: m });
}
// Seconds a join costs him now: the mean pause of its last crossings (a wrong first key = 1 s).
const seamLoss = (r) => (r.last.length ? r.last.reduce((s, x) => s + (x.ms || 0) / 1000 + (x.err ? 1 : 0), 0) / r.last.length : 0);
// Seconds each bar costs him now: pauses over his own pace (one counts for 5 s at most) and wrong keys (1 s each), the
// mean of the last LOSS.of tries through the bar with the piece's hands. Whole runs of the piece count like lesson tries:
// a bar that went clean once in a lesson and falls apart in the piece has a loss again.
const LOSS = { of: 3, cap: 5000, key: 1000, min: 1 };
export function barLoss(ctx, since = 0) { // since: only the tries from this time on
  if (!since && ctx.loss) return ctx.loss;
  const got = ctx.bs.map(() => []);
  for (const a of ctx.list) {
    if (a.t < since || !a.counted || a.kind !== 'learn' || a.hands !== ctx.fin || a.win || a.join || !a.events) continue;
    const ms = {};
    for (const x of a.events) if (a.bars[x.bar]) ms[x.bar] = (ms[x.bar] || 0) + Math.min(LOSS.cap, x.hes || 0) + (x.problem ? LOSS.key : 0);
    for (const b of Object.keys(a.bars)) if (got[b]) got[b].push(ms[b] || 0);
  }
  const loss = got.map((v) => { const w = v.slice(-LOSS.of); return w.length ? w.reduce((s, x) => s + x, 0) / w.length / 1000 : 0; });
  if (!since) ctx.loss = loss;
  return loss;
}
// The last whole run: a try of the piece's hands, wrong keys and stops allowed, that got through WHOLE of its bars.
const WHOLE = 0.75;
export function wholeRun(ctx) {
  for (let i = ctx.list.length - 1; i >= 0; i--) {
    const a = ctx.list[i];
    if (a.counted && a.kind === 'learn' && a.hands === ctx.fin && !a.win && !a.join && a.events && Object.keys(a.bars).length >= ctx.bs.length * WHOLE) return a;
  }
  return null;
}
// The fragments that cost him most in his last whole run (and in what he played there since), most first:
// [{ p, loss (s) }]. A fragment played clean since then is not one of them.
export function runPlaces(ctx, run = wholeRun(ctx)) {
  if (!run) return [];
  const loss = barLoss(ctx, run.t);
  const fixed = (p) => ctx.list.some((a) => a.t > run.t && a.clean && a.counted && a.hands === ctx.fin && !a.win && !a.join && a.from <= p.from && a.to >= p.to);
  return ctx.frags.filter((p) => !fixed(p)).map((p) => ({ p, loss: Math.round(loss.slice(p.from, p.to).reduce((s, x) => s + x, 0)) })).filter((x) => x.loss >= LOSS.min).sort((x, y) => y.loss - x.loss);
}
// 0.101.0 (Viktor 2026-12-28 "Все пять", point 3; his whole runs lost 58-89 s, half of it in bars 21-29, and no lesson asked them): when he
// has played the whole piece since the last lesson, the lesson starts with the place that cost him most there, before any
// review. sit.work = how many of them (the button under the run's result asks for 3).
function runBlock(ctx, sit, done) {
  const run = wholeRun(ctx);
  if (!run) return null;
  const days = Object.values((ctx.guide && ctx.guide.days) || {}).flatMap((d) => (d && d.blocks) || []);
  if (!sit.work && days.some((b) => (b.t || 0) > run.t && b.kind !== 'break' && worked(b))) return null;
  if (done.filter((d) => d.run).length >= (sit.work || GUIDE.afterRun)) return null;
  const x = runPlaces(ctx, run).find(({ p }) => !done.some((d) => isWork(d) && overlaps(d, p.from, p.to)));
  if (!x) return null;
  return { ...workBlock(ctx, x.p, x.loss, `your last whole run lost about ${x.loss} s here`), run: true };
}
const lossOf = (ctx, p) => barLoss(ctx).slice(p.from, p.to).reduce((s, x) => s + x, 0);
const lastPlayed = (ctx, p) => ctx.list.reduce((t, a) => (overlaps(a, p.from, p.to) ? Math.max(t, a.t) : t), 0);
// Nothing is due and minutes are left (0.100.1, Viktor 2026-12-28: "Я жал 10 мин а оно через 2 закончилось": four one-try
// connections took a minute, every bar had gone clean once): go on with the bars that cost him the most time now (his
// whole runs of Dec 24-28 lost 60-90 s each, half of it in bars 21-29; no lesson had asked bars 21-28 since Dec 22), then with
// those he has not played for the longest, the end of the piece before its start. Never bars this sitting has worked on, nor a Go on / New material that went
// clean within the hour.
function fillBlock(ctx, sit, done) {
  const now = sit.now ?? ctx.now;
  const free = ctx.frags.filter((p) => p.f.shown !== 'not-started' && !done.some((d) => isWork(d) && overlaps(d, p.from, p.to))
    && !dayBlocks(ctx, sit).some((b) => isWork(b) && b.ok === true && overlaps(b, p.from, p.to) && now - (b.t || 0) < GUIDE.cleanHourMin * MIN));
  if (!free.length) return null;
  const by = free.map((p) => ({ p, loss: lossOf(ctx, p), t: lastPlayed(ctx, p) }));
  const { p, loss } = by.reduce((m, x) => ((x.loss >= LOSS.min || m.loss >= LOSS.min ? x.loss > m.loss : x.t <= m.t) ? x : m));
  return { ...workBlock(ctx, p, loss >= LOSS.min ? Math.round(loss) : 0, loss >= LOSS.min ? `stops and wrong keys cost you about ${Math.round(loss)} s here in the last tries` : 'you know them and have not played them for the longest time'), fill: true };
}
// Bars he has started, once more: one clean run with the piece's hands.
function workBlock(ctx, p, loss, text) {
  const why = `${cap(label(p.from, p.to))}: ${text}. One clean run and you move on.`;
  return { kind: 'learn', from: p.from, to: p.to, hands: ctx.fin, mode: 'learn', loss, minutes: GUIDE.est.learn, steps: [{ id: ctx.fin }], score: 0, why, wrongKey: wrongKeyRule({ kind: 'learn', stage: 'practice' }) };
}
// a break between blocks in long sittings (offered, never forced)
function breakDue(ctx, done, minutes, el, left) {
  if (!((minutes == null || minutes >= GUIDE.breakFrom) && done.length)) return null;
  const lastBreak = [...done].reverse().find((d) => d.kind === 'break');
  const since = el - (lastBreak ? lastBreak.atMin || 0 : 0);
  if (done[done.length - 1].kind === 'break' || since < GUIDE.breakEvery || left <= GUIDE.est.break + GUIDE.minBlock) return null;
  return { kind: 'break', from: 0, to: 0, hands: ctx.fin, minutes: GUIDE.est.break, offer: true, atMin: Math.round(el), why: 'A short break: stand up, stretch, then go on.', score: 0, wrongKey: null };
}
const pick = (xs) => xs.reduce((b, x) => (!b || x.score > b.score ? x : b), null);
function finish(b) {
  const { u, ...rest } = b;
  return rest;
}
// The control try: the newest fragment worked on in this sitting, once. From memory only when its notes are learned,
// else with the notes (big check F5: L5-4, z19; his Dec 10 rule, nothing from memory that was not learned).
function controlBlock(ctx, done) {
  const last = [...done].reverse().find((d) => ['new', 'learn', 'seam', 'recheck', 'join', 'lh', 'tempo', 'rhythm'].includes(d.kind));
  if (!last) return null;
  const p = ctx.frags.find((x) => last.to > x.from && last.from < x.to && (last.kind !== 'seam' || x.from <= last.from)) || { from: last.from, to: last.to };
  const mem = GUIDE.memory && !!ctx.F.fragment(p.from, p.to, ctx.fin).flags.notes;
  const why = mem ? `${cap(label(p.from, p.to))} from memory, once, to end the sitting.` : `${cap(label(p.from, p.to))} with the notes, once, to end the sitting: from memory comes when the notes are learned.`;
  return { kind: 'control', from: p.from, to: p.to, hands: ctx.fin, mode: mem ? 'memory' : 'learn', once: true, minutes: GUIDE.est.control, score: 0, why, wrongKey: wrongKeyRule({ kind: 'control' }) };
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
  if (b.mode === 'memory' || ['cold', 'recheck', 'control', 'lh'].includes(b.kind)) out.push('letters');
  if (b.hands === 'B') out.push('hands');
  return out;
}

// data.guide[songId] after a block: { days: { [day]: { blocks: [rec] } }, last }. rec = { kind, from, to, hands, mode,
// t, end done | choice | skip | left, ok, tries, minutes, fresh? }. Keeps the last 14 days. A copy: nothing is rewritten.
export function guideRecord(guide = {}, block, res = {}, now = 0, tz = 0) {
  const day = dayOf(now, tz);
  const days = {};
  for (const [k, v] of Object.entries((guide && guide.days) || {})) if (+k > day - 14) days[k] = v;
  const rec = { kind: block.kind, from: block.from, to: block.to, hands: block.hands, mode: block.mode, t: now, end: res.end || 'done', ok: res.ok ?? null, tries: res.tries || 0, minutes: res.minutes ?? block.minutes, ...(block.fresh ? { fresh: 1 } : {}), ...(block.tempo ? { tempo: block.tempo } : {}), ...(block.bpm ? { bpm: block.bpm } : {}), ...(spotIdOf(block) ? { spot: spotIdOf(block) } : {}) };
  days[day] = { blocks: [...((days[day] && days[day].blocks) || []), rec] };
  return { ...(guide || {}), days, last: now };
}
