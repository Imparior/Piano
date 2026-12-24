// Guided Flow's adaptive tempo, tempo steps and strictness (stage F7, brief §4 and §9). Pure: no DOM, no clock.
//
//   tempoVotes()      one pass's gaps (flow.js, judged on the click) -> what each says about his tempo
//   adaptTempo()      at a bar line: the click of the next bar. It follows a gradual change and never a pause:
//                       votes = played ms per quarter of the last 8 flowing gaps, against the click as it is now; a pause,
//                       a stop or an unmeasured gap does not vote, nor does the first gap after it;
//                       6+ votes, spread (middle half) <= 12 %, the median at least 4 % off and on the same side in both
//                       of the last 2 bars on its own as well; then half of the way, at most 4 % a bar, within 20 % of the start tempo;
//                       a pause in each of the last 2 bars: hold.
//   flowTempoOffer()  between runs, always a suggestion: faster after 3 clean even runs, slower after 2 broken ones
//   tolRules()        how strict "late" and "early" are: Easy 1.4 x, Normal 1, Strict 0.7. Pauses do not depend on it.
import { FLOW } from './flow.js';
import { TEMPO, tempoUp } from './tempo.js';
import { GUIDE_BPM } from './flowguide.js';

export const FLOW_TEMPO = {
  last: 8, need: 6, spread: 0.12, off: 0.04, step: 0.04, within: 0.2,
  upRuns: 3, upRhythm: 0.9, upNotes: 0.9, downRuns: 2, downCont: 0.8,
};
export const FLOW_TOL = { easy: 1.4, normal: 1, strict: 0.7 };

// overrides of FLOW for analyse(); null = Normal
export function tolRules(tol) {
  const f = FLOW_TOL[tol];
  return !f || f === 1 ? null : { okMin: Math.round(FLOW.okMin * f), ok: FLOW.ok * f };
}

const halts = (g) => g.kind === 'pause' || g.kind === 'stop';

// gaps: analyse().gaps of one pass, in played order; barNo(gap) = a number for the bar of the note it ends on that keeps
// counting through loop passes. -> [{ bar, msq (played ms per quarter, null = no vote), halt }]
export function tempoVotes(gaps, barNo) {
  const out = [];
  let after = false;
  for (const g of gaps) {
    const halt = halts(g), out1 = halt || g.kind === 'gray';
    const vote = !out1 && !after && !g.search && !g.skipped && g.db > 0 && g.dt > 0;
    out.push({ bar: barNo(g), msq: vote ? g.dt / g.db : null, db: g.db, halt });
    after = out1;
  }
  return out;
}

const quant = (s, q) => { const x = (s.length - 1) * q, i = Math.floor(x); return s[i] + (s[Math.min(s.length - 1, i + 1)] - s[i]) * (x - i); };
const median = (a) => quant([...a].sort((x, y) => x - y), 0.5);

// votes: tempoVotes() of the run so far, oldest first; "bars" are his, not the click's: when he speeds up or slows down he
// is ahead of the click or behind it. had: how many votes there were at the last bar line (nothing new = no change);
// bpm: the click now; start: the tempo the run started at.
// -> { bpm, had, why: 'follow' | 'pauses' | 'few' | 'uneven' | 'steady' | 'unsure' | 'limit' }
export function adaptTempo({ votes, had = 0, bpm, start }) {
  const C = FLOW_TEMPO, n = votes.filter((v) => v.msq != null).length, keep = (why) => ({ bpm, had: n, why });
  const paused = (b) => votes.some((v) => v.bar === b && v.halt), last = votes.length ? votes[votes.length - 1].bar : 0;
  if (paused(last) && paused(last - 1)) return keep('pauses');
  const now = 60000 / bpm;
  const got = votes.filter((v) => v.msq != null).slice(-C.last).map((v) => ({ bar: v.bar, r: v.msq / now, db: v.db || 1 })); // > 1 = slower than the click
  if (got.length < C.need || n <= had) return keep('few');
  const rs = got.map((x) => x.r).sort((a, b) => a - b), m = quant(rs, 0.5);
  if ((quant(rs, 0.75) - quant(rs, 0.25)) / m > C.spread) return keep('uneven');
  if (Math.abs(m - 1) < C.off - 1e-9) return keep('steady');
  const two = [...new Set(got.map((x) => x.bar))].slice(-2);
  if (two.length < 2) return keep('few');
  // each of the two bars on its own, by all the time it took (the gaps inside a bar add up, so one uneven note cancels out)
  const off = (b) => { const own = got.filter((x) => x.bar === b); return own.reduce((a, x) => a + x.r * x.db, 0) / own.reduce((a, x) => a + x.db, 0) - 1; };
  if (!two.every((b) => Math.sign(off(b)) === Math.sign(m - 1) && Math.abs(off(b)) >= C.off - 1e-9)) return keep('unsure');
  const f = 1 + Math.max(-C.step, Math.min(C.step, (1 / m - 1) / 2)); // half of the way to his tempo
  const lo = Math.max(GUIDE_BPM.min, start * (1 - C.within)), hi = Math.min(GUIDE_BPM.max, start * (1 + C.within));
  const next = Math.max(lo, Math.min(hi, bpm * f));
  return Math.abs(next - bpm) < 0.25 ? keep('limit') : { bpm: next, had: n, why: 'follow' };
}

// rows: his Guided tries of these bars with these hands, oldest first [{ set (the tempo he set), rh, no, co, cf, halts
// (pauses), done (played to the end) }]; set: the tempo of the run just ended; written: the song's bpm.
// -> { kind: 'up' | 'down', to } or null
export function flowTempoOffer(rows, { set, written }) {
  const C = FLOW_TEMPO, at = rows.filter((r) => r && r.cf > 0 && Math.abs(r.set - set) < 0.6);
  const d = at.slice(-C.downRuns);
  if (d.length === C.downRuns && d.every((r) => r.co != null && r.co < C.downCont)) {
    const to = Math.max(TEMPO.down.min, Math.round(set) - TEMPO.down.by);
    if (to < set) return { kind: 'down', to };
  }
  const u = at.slice(-C.upRuns);
  if (u.length === C.upRuns && u.every((r) => r.done && !r.halts && r.rh >= C.upRhythm && r.no >= C.upNotes && r.co >= 0.99)) {
    const to = tempoUp(set, written);
    if (to > set) return { kind: 'up', to };
  }
  return null;
}
