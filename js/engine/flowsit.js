// Flow in Start Learning (stage F10, brief §12): which connection or passage comes next. guide.js calls it, with its own
// context (guideContext): the Flow sitting type is planned here as a whole, and Normal / Song sittings take one short
// connection from here as a review block. Pure: no DOM, no clock.
//
// A connection (the Transition Trainer's spot, flowtrans.js) is asked only between bars whose notes are passed, only when
// he crossed it 5+ times and often paused there, and never twice on one day (Viktor 2026-12-23: the same bars again and
// again is what he hates). Connections and passages rotate: the one asked or played longest ago comes first.
//
// ctx.flow = { recs (Flow records), saved (data.flow.s), off (ms: Not now until), ctx (beats around a connection),
// lead } or null (no history read: no connections).
//
// Flow sitting block kinds: flowknown (a passage he knows, from memory when it has gone clean so), flow (one connection,
// until one try without a pause), flowlisten (the app plays a passage, then he does), flowlong (8 bars in one go),
// flowplay (the longest known stretch, as he likes; the last block). All but flow are one try.
import { GUIDE } from './guide.js';
import { sliceNotes } from './song.js';
import { progId } from './accomp.js';
import { songHash } from './attempts.js';
import { FLOW_HIST } from './flowstats.js';
import { TRAIN, trainRange, flowWeakSpots } from './flowtrans.js';
import { dayOf, dayLabel } from './session.js';

export const FLOWSIT = {
  est: { flowknown: 2, flow: 2, flowlisten: 3, flowlong: 3, flowplay: 2 }, // minutes
  mid: ['flowknown', 'flow', 'flow', 'flowplay'],                             // 6-10 minutes
  cycle: ['flowknown', 'flow', 'flow', 'flowlisten', 'flowlong'],             // longer: round and round, then play freely
  longBars: 8, longMin: 6,
  tries: 6,        // a connection that has not flowed after so many tries waits for another day
};
export const FLOW_KINDS = ['flow', 'flowknown', 'flowlisten', 'flowlong', 'flowplay'];
export const spotIdOf = (b) => (b && b.spot ? (typeof b.spot === 'string' ? b.spot : b.spot.id) : null);

const label = (from, to) => (to - from === 1 ? `bar ${from + 1}` : `bars ${from + 1}-${to}`);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const overlaps = (a, from, to) => a.from < to && a.to > from;
const pick = (list, ...by) => list.reduce((best, x) => {
  if (!best) return x;
  for (const f of by) { const d = f(x) - f(best); if (d) return d < 0 ? x : best; }
  return best;
}, null);

// Every weak connection between known bars, worst first. Read once per context.
export function connections(ctx) {
  if (ctx._conns) return ctx._conns;
  const f = ctx.flow;
  if (!f) return (ctx._conns = []);
  const hands = ctx.fin, notes = sliceNotes(ctx.song, 0, ctx.bs.length, hands), head = `${progId(ctx.song, hands)}|${hands}|`;
  const rows = ctx.log.filter((e) => e && e.song === ctx.song.id && e.hands === hands);
  const list = flowWeakSpots({ bs: ctx.bs, notes, recs: f.recs || [], rows, song: ctx.song.id, hands, arr: songHash(ctx.song), tzMin: ctx.tz });
  ctx._conns = list.filter((c) => c.of >= FLOW_HIST.weakOf && ctx.known(c.spot.fromBar) && ctx.known(c.spot.bar))
    .map((c) => ({ ...c, rec: (f.saved || {})[head + c.id] || null }));
  return ctx._conns;
}

// blocks of today (data.guide) and of this sitting
const todayBlocks = (ctx, sit) => [...((((ctx.guide && ctx.guide.days) || {})[ctx.today] || {}).blocks || []), ...((sit && sit.done) || [])];
// when a lesson asked for this connection last (data.guide keeps 14 days), 0 = never
function askedAt(ctx, id) {
  let t = 0;
  for (const d of Object.values((ctx.guide && ctx.guide.days) || {})) for (const b of (d && d.blocks) || []) if (b.kind === 'flow' && b.spot === id) t = Math.max(t, b.t || 1);
  return t;
}

// The connections that may be asked now: not asked today (also not by a Transitions block on that bar line), not already
// flowed today in the trainer. The one asked longest ago first, else the worst first.
export function dueConnections(ctx, sit = {}) {
  const blocks = todayBlocks(ctx, sit), day = dayLabel(dayOf(sit.now ?? ctx.now, ctx.tz));
  const asked = new Set(blocks.filter((b) => b.kind === 'flow').map(spotIdOf));
  const seams = new Set(blocks.filter((b) => b.kind === 'seam').map((b) => b.bar ?? b.from + 1));
  return connections(ctx)
    .filter((c) => !asked.has(c.id) && !(c.spot.line && seams.has(c.spot.bar)) && !((c.rec && c.rec.ok) || []).includes(day))
    .map((c, i) => ({ c, i, t: askedAt(ctx, c.id) }))
    .sort((a, b) => a.t - b.t || a.i - b.i).map((x) => x.c);
}

// The block that trains one connection.
export function connectionBlock(ctx, c) {
  const f = ctx.flow || {}, s = c.spot;
  const r = trainRange(ctx.bs, s, 3, { beats: f.ctx || TRAIN.beats, lead: f.lead || 0 }); // step 3, "Without the pause": free, no click
  const where = s.line ? `between bar ${s.fromBar + 1} and ${s.bar + 1}` : `inside bar ${s.bar + 1}`;
  const long = c.pause > 0 ? `, about ${(Math.round(c.pause / 100) / 10).toFixed(1)} s` : '';
  return {
    kind: 'flow', from: r.from, to: r.to, win: r.win, hands: ctx.fin, mode: 'learn', minutes: FLOWSIT.est.flow,
    spot: { id: c.id, at: s.at, bar: s.bar, fromBar: s.fromBar, line: s.line, prev: s.prev },
    why: `You pause ${where}: ${c.halts} of the last ${c.of} times${long}.`,
  };
}

/* ---------- passages ---------- */
// fragments whose bars are all known
const knownFrags = (ctx) => ctx.frags.filter((p) => { for (let b = p.from; b < p.to; b++) if (!ctx.known(b)) return false; return true; });
// stretches of known bars, one after the other
function stretches(ctx) {
  const out = [];
  let a = -1;
  for (let b = 0; b <= ctx.bs.length; b++) {
    const k = b < ctx.bs.length && ctx.known(b);
    if (k && a < 0) a = b;
    if (!k && a >= 0) { out.push({ from: a, to: b }); a = -1; }
  }
  return out;
}
const sounds = (ctx, p) => sliceNotes(ctx.song, p.from, p.to, ctx.fin, ctx.bs).length > 0;
// when these bars were played last: his runs, and lesson blocks of today
function playedAt(ctx, sit, p) {
  let t = 0;
  for (const a of ctx.list) if (a.from >= p.from && a.to <= p.to && a.t > t) t = a.t;
  for (const b of todayBlocks(ctx, sit)) if (FLOW_KINDS.includes(b.kind) && b.from === p.from && b.to === p.to) t = Math.max(t, b.t || 0);
  return t;
}

const oneTry = (ctx, kind, p, mode, why) => ({ kind, from: p.from, to: p.to, hands: ctx.fin, mode, once: true, minutes: FLOWSIT.est[kind], why });
const usedIn = (sit, kinds) => new Set(((sit && sit.done) || []).filter((d) => kinds.includes(d.kind)).map((d) => d.from + '-' + d.to));

function make(ctx, sit, kind) {
  if (kind === 'flow') { const c = dueConnections(ctx, sit)[0]; return c ? connectionBlock(ctx, c) : null; }
  // bars this sitting has already played in one go are not given again just to fill the time
  const covered = (p) => ((sit && sit.done) || []).some((d) => ['flowknown', 'flowlisten', 'flowlong'].includes(d.kind) && d.from <= p.from && d.to >= p.to);
  const free = knownFrags(ctx).filter((p) => !covered(p));
  if (kind === 'flowknown') {
    const p = pick(free, (x) => playedAt(ctx, sit, x), (x) => x.from);
    if (!p) return null;
    return oneTry(ctx, kind, p, GUIDE.memory && p.cleanMem ? 'memory' : 'learn', `${cap(label(p.from, p.to))}: a part you know, once, without stopping.`);
  }
  if (kind === 'flowlisten') {
    const conns = connections(ctx), inside = (p) => conns.filter((c) => c.spot.bar >= p.from && c.spot.bar < p.to).length;
    const p = pick(free, (x) => -inside(x), (x) => playedAt(ctx, sit, x), (x) => x.from);
    return p ? oneTry(ctx, kind, p, 'learn', `Hear ${label(p.from, p.to)} as written, then play it straight through.`) : null;
  }
  if (kind === 'flowlong') {
    const taken = usedIn(sit, ['flowlong']);
    const last = [...((sit && sit.done) || [])].reverse().find((d) => d.kind === 'flow' && d.spot);
    const wins = [];
    for (const s of stretches(ctx)) {
      if (s.to - s.from < FLOWSIT.longMin) continue;
      const n = Math.min(FLOWSIT.longBars, s.to - s.from), at = (from) => { const a = Math.max(s.from, Math.min(from, s.to - n)); return { from: a, to: a + n }; };
      // around the connection just trained, so it is met again inside the piece; else window after window
      if (last && last.spot.bar >= s.from && last.spot.bar < s.to) wins.push({ ...at(last.spot.bar - n / 2), near: 1 });
      for (let from = s.from; from < s.to; from += n) wins.push({ ...at(from), near: 0 });
    }
    const p = pick(wins.filter((w) => !taken.has(w.from + '-' + w.to) && sounds(ctx, w)), (w) => -w.near, (w) => playedAt(ctx, sit, w), (w) => w.from);
    return p ? oneTry(ctx, kind, p, 'learn', `${cap(label(p.from, p.to))} in one go: the connections inside the music.`) : null;
  }
  const s = pick(stretches(ctx).filter((x) => sounds(ctx, x)), (x) => x.from - x.to, (x) => x.from);
  return s && s.to - s.from >= 2 ? oneTry(ctx, 'flowplay', s, 'learn', `${cap(label(s.from, s.to))}: play them as you like. Nothing is judged.`) : null;
}

// The next block of a Flow sitting, or null when it is over. sit as guideNext's; a block carries `slot`, its place in
// the round.
export function flowSitNext(ctx, sit = {}) {
  const minutes = sit.minutes === undefined ? 30 : sit.minutes;
  const done = (sit.done || []).filter((d) => d.kind !== 'break');
  if (done.some((d) => d.kind === 'flowplay')) return null;
  const left = minutes == null ? Infinity : minutes - Math.max(0, ((sit.now ?? 0) - (sit.start ?? sit.now ?? 0)) / 60000);
  if (done.length && left < 1) return null;
  const play = make(ctx, sit, 'flowplay');
  if (!play) return null; // nothing is known yet: Flow has nothing to connect
  const fit = (b, slot) => ({ ...b, slot, minutes: minutes == null ? b.minutes : Math.max(1, Math.min(b.minutes, Math.floor(left * 2) / 2)) });
  const last = done.length ? done[done.length - 1].slot ?? done.length - 1 : -1;
  if (minutes != null && minutes <= 5) { // one connection, then play
    const c = !done.length && make(ctx, sit, 'flow');
    return fit(c || play, last + 1);
  }
  if (done.length && left <= FLOWSIT.est.flowplay + 1) return fit(play, last + 1);
  const seq = minutes != null && minutes <= 10 ? FLOWSIT.mid : FLOWSIT.cycle;
  for (let slot = last + 1; slot <= last + FLOWSIT.cycle.length; slot++) {
    if (seq === FLOWSIT.mid && slot >= seq.length) break;
    const kind = seq[slot % seq.length];
    const b = kind === 'flowplay' ? play : make(ctx, sit, kind);
    if (b) return fit(b, slot);
  }
  return fit(play, last + 1);
}
