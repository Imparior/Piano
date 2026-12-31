// The piece map and the sitting summary (plan "Guided learning", thread H; Viktor 2026-12-16 "Как советуешь"):
// pure views over the bar facets of facets.js. No DOM, no clock, nothing stored (data.guide is written by guide.js; its Restore merge is mergeGuide in store.js).
//
//   MEASURES                      the four plain measures: notes, steadiness, rhythm, memory
//   measureRows(x)                -> [{ k, label, pct (0..100 | null), text, level }] of a facet or fragment
//   seamText(state)               -> one plain phrase for a seam state
//   defaultBar(ctx)               -> the bar the map opens on (the weakest started one)
//   barDetail(ctx, bar, hands)    -> { bar, title, name, shown, rows, seams, range, advice, flags } or null
//   sittingChanges(before, after, o) -> rows { title, sub, mark: 'ok' | 'warn' } of what a sitting changed
//   mapExport(list, song, opts)   -> the compact map for the stats file (per bar facets, per phrase measures + advice)

import { bars } from './song.js';
import { finalHands } from './songprogress.js';
import { barFacets, plainMeasures, advice, shownRank, FACETS } from './facets.js';
import { WORD_NAME, barFacet, wordOf } from './barword.js';
import { fragments } from './guide.js';

export const MEASURES = [
  ['notes', 'Right notes', 'Clean tries with the notes on the screen'],
  ['steadiness', 'No stops', 'An even pace, no stops or stumbles inside a try'],
  ['rhythm', 'In time', 'Notes in time with the click'],
  ['memory', 'From memory', 'Clean tries with the notes hidden'],
];

const level = (v) => (v == null ? 'none' : v >= FACETS.good ? 'good' : v >= 0.5 ? 'mid' : 'low');
export function measureRows(x) {
  const m = plainMeasures(x);
  return MEASURES.map(([k, label, how]) => {
    const v = m[k];
    const pct = v == null ? null : Math.round(v * 100);
    return { k, label, how, pct, level: level(v), text: pct == null ? 'too few tries' : pct + ' %' };
  });
}

export function seamText(state) {
  switch (state) {
    case 'settled': return 'joined, kept over two lessons';
    case 'connected': return 'joined';
    case 'joining': return 'getting smoother';
    case 'open': return 'you stop here';
    case null: case undefined: return '';
    default: return 'too few tries';
  }
}

const label = (from, to) => (to - from === 1 ? `bar ${from + 1}` : `bars ${from + 1}-${to}`);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// The bar the map opens on: the lowest started status (not "Not started", not "Performance ready"), the first of them.
export function defaultBar(ctx, hands = ctx.fin) {
  let best = -1, rank = 99;
  ctx.bs.forEach((_, b) => {
    const f = ctx.F.bars[b] && ctx.F.bars[b][hands];
    if (!f) return;
    const r = shownRank(f.shown);
    if (r >= 1 && r < 6 && r < rank) { best = b; rank = r; }
  });
  if (best >= 0) return best;
  const first = ctx.bs.findIndex((_, b) => ctx.F.bars[b] && ctx.F.bars[b][hands]);
  return Math.max(0, first);
}

// One bar: its shown name, the four measures of the bar, its two seams, one sentence for what to do with its phrase.
export function barDetail(ctx, bar, hands = ctx.fin) {
  const f = ctx.F.bars[bar] && ctx.F.bars[bar][hands];
  if (!f) return null;
  const p = ctx.frags.find((q) => bar >= q.from && bar < q.to);
  const frag = p ? (hands === ctx.fin ? p.f : ctx.F.fragment(p.from, p.to, hands)) : null;
  const range = p ? label(p.from, p.to) : label(bar, bar + 1);
  const seams = [];
  if (f.seamIn !== null) seams.push({ k: 'in', label: `Bar ${bar} into bar ${bar + 1}`, state: f.seamIn, text: seamText(f.seamIn) });
  if (f.seamOut !== null) seams.push({ k: 'out', label: `Bar ${bar + 1} into bar ${bar + 2}`, state: f.seamOut, text: seamText(f.seamOut) });
  // clean from memory but never after a break: the share is real, the bar is not memorized yet (audit P2-10 b)
  const rows = measureRows(f).map((r) => (r.k === 'memory' && r.pct != null && !f.flags.memory ? { ...r, level: r.level === 'good' ? 'mid' : r.level, text: r.pct + ' %, not yet after a break' } : r));
  return {
    bar, hands, title: `Bar ${bar + 1}`, shown: f.shown, name: f.name, rows, seams, range,
    advice: advice(frag && frag.bars && frag.bars.length ? frag : f, range), flags: f.flags, next: f.next,
  };
}

// What a sitting changed, from the facets before it and after it (both guideContext results of the same piece).
// o = { ranges: [[from, to)] the blocks he played, max }. Rows: names that went up, seams that got connected, what is still open.
export function sittingChanges(before, after, o = {}) {
  const max = o.max || 4, fin = after.fin, rows = [];
  const at = (c, b) => (c && c.F.bars[b] && barFacet(c.F, b, fin)) || null;
  const ups = [];
  after.bs.forEach((_, b) => {
    const a = at(after, b), z = at(before, b);
    if (!a) return;
    // the words of the bar maps (barword.js): a bar that needs attention now is a warning below, never a step up
    const was = z ? wordOf(z) : 'not-started';
    if (!a.attention && (shownRank(a.shown) > shownRank(z ? z.shown : 'not-started') || was === 'attention')) ups.push({ b, was, now: a.shown });
  });
  // contiguous bars with the same step make one row
  for (let i = 0; i < ups.length;) {
    let j = i;
    while (j + 1 < ups.length && ups[j + 1].b === ups[j].b + 1 && ups[j + 1].was === ups[i].was && ups[j + 1].now === ups[i].now) j++;
    rows.push({ title: `${cap(label(ups[i].b, ups[j].b + 1))}: ${WORD_NAME[ups[i].now]}`, sub: `Was: ${WORD_NAME[ups[i].was]}`, mark: 'ok', rank: 1 });
    i = j + 1;
  }
  // seams that became connected in this sitting
  for (const [, r] of after.F.seams) {
    if (r.hands !== fin || r.bar < 1) continue;
    const z = before && before.F.seams.get(r.hands + '|' + r.bar);
    const was = z ? z.state : 'new';
    if ((r.state === 'connected' || r.state === 'settled') && was !== 'connected' && was !== 'settled') {
      rows.push({ title: `Bar ${r.bar} into ${r.bar + 1} is joined`, sub: 'Played across without a stop', mark: 'ok', rank: 0 });
    }
  }
  // what is still open in the bars he played: a seam he stops at, a bar that needs attention
  const played = (b) => !o.ranges || o.ranges.some(([f, t]) => b >= f && b < t);
  const warn = [];
  // a join whose last crossing was clean is not "you still stop here" beside its own "Clean" (his photo of 2026-12-28, bar 12 into 13)
  const stopsNow = (r) => r.state === 'open' && !(r.last.length && r.last[r.last.length - 1].ok);
  for (const [, r] of after.F.seams) if (r.hands === fin && r.bar >= 1 && stopsNow(r) && (played(r.bar) || played(r.bar - 1))) warn.push({ b: r.bar, title: `Bar ${r.bar} into ${r.bar + 1}: you still stop here`, sub: 'It comes back in a later lesson' });
  const joinedNow = (b) => { const r = after.F.seams.get(fin + '|' + b); return !!r && r.state === 'open' && !stopsNow(r); }; // its stop was the reason
  after.bs.forEach((_, b) => { const a = at(after, b); if (a && a.attention && played(b) && !joinedNow(b) && !warn.some((w) => w.b === b || w.b === b + 1)) warn.push({ b, title: `Bar ${b + 1} still needs attention`, sub: 'It comes back in a later lesson' }); });
  warn.sort((x, y) => x.b - y.b);
  const keep = rows.sort((x, y) => x.rank - y.rank);
  const out = [...keep.slice(0, Math.max(1, max - Math.min(1, warn.length))), ...warn.slice(0, 1).map((w) => ({ title: w.title, sub: w.sub, mark: 'warn' }))];
  return out.slice(0, max).map(({ title, sub, mark }) => ({ title, sub, mark }));
}

const MEAS_OUT = (x) => { const m = plainMeasures(x); return { notes: m.notes, steadiness: m.steadiness, rhythm: m.rhythm, memory: m.memory }; };
// The compact map for the stats file: per bar and hands the shown name with its four measures and seams, per phrase the
// same for the weakest bar and the one sentence of advice. Read-only; stored nowhere.
export function mapExport(list, song, opts = {}) {
  const bs = opts.barList || bars(song), fin = finalHands(song);
  const F = barFacets(list, song, { barList: bs, log: opts.log, tz: opts.tz || 0 });
  const rows = [];
  F.bars.forEach((b, i) => {
    for (const h of ['R', 'L', 'B']) {
      const f = b[h];
      if (!f) continue;
      rows.push({ bar: i, hands: h, shown: f.shown, ...MEAS_OUT(f), seamIn: f.seamIn, seamOut: f.seamOut, tempo: f.tempo });
    }
  });
  const frags = fragments(song, bs).map((p) => {
    const f = F.fragment(p.from, p.to, fin);
    return { from: p.from, to: p.to, hands: fin, shown: f.shown, ...MEAS_OUT(f), open: f.open, advice: advice(f, label(p.from, p.to)) };
  });
  return { hands: fin, arr: opts.arr, bars: rows, phrases: frags };
}
