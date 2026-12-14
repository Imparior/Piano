// Trouble spot drill (0.46.0, practice upgrade plan, thread E). Pure: no DOM, no clock.
// A spot (from trouble() / transitions()) is practised in a small beat window that grows one level after 3 clean tries in a
// row; the last level is the source fragment. The text states the fact, never a cause.
import { bars, beatLen, clipWin, winBars, seamWindow } from './song.js';
import { MASTERY } from './attempts.js';

export const DRILL = { need: 3, pause: 2000, max: 5 };

const r48 = (x) => Math.round(x * 48) / 48;
const pl = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const fmtBeat = (b) => (Math.abs(b - Math.round(b)) < 1e-6 ? String(Math.round(b)) : String(Math.round(b * 100) / 100));

// Spots of one hands value inside the fragment { from, to, win? }: [{ key, kind, bar, beat, at, title, why }] (most useful first).
// T = trouble(...), trans = transitions(...) (optional).
export function drillSpots(T, trans, frag, song, opts = {}) {
  const bs = opts.barList || bars(song), P = DRILL, out = [], seen = new Set();
  const lo = frag.win ? frag.win[0] : bs[frag.from].t, hi = frag.win ? frag.win[1] : (frag.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[frag.to].t);
  const add = (kind, at, why, title) => {
    if (at == null || at < lo - 1e-6 || at >= hi - 1e-6) return;
    const k = Math.round(at * 48);
    if (seen.has(k)) return;
    let bar = bs.findIndex((b) => at < b.t + b.len - 1e-6); if (bar < 0) bar = bs.length - 1;
    const beat = Math.round((at - bs[bar].t + 1) * 100) / 100;
    seen.add(k);
    out.push({ key: kind + ':' + k, kind, bar, beat, at: r48(at), title: title || `Bar ${bar + 1}, beat ${fmtBeat(beat)}`, why });
  };
  const atOf = (bar, beat) => (bs[bar] ? bs[bar].t + beat - 1 : null);
  for (const x of T.notes || []) add('note', x.at, `A wrong key on this note in ${x.n} of the last ${x.of} tries that reached it.`);
  for (const x of T.chords || []) add('chord', x.at, `Chord keys more than ${MASTERY.prog.chordSpread} ms apart or struck again, ${pl(x.n, 'time')}${x.spread != null ? ' (median ' + x.spread + ' ms apart)' : ''}.`);
  for (const x of T.seams || []) if (x.bar > 0) add('seam', bs[x.bar].t, `A long stop before it in ${x.stops} of the last ${x.of} tries.`, `Into bar ${x.bar + 1}`);
  for (const x of T.hesBeats || []) add('hes', x.at, `A long pause here in ${x.n} of the last 10 tries${x.ms ? ' (median ' + (Math.round(x.ms / 100) / 10) + ' s)' : ''}.`);
  for (const x of T.restartSpots || []) add('stop', x.at, `${x.n === 1 ? 'A try stopped' : x.n + ' tries stopped'} here${x.err ? ', ' + x.err + ' after a wrong key' : ''}.`);
  for (const x of T.hintSpots || []) add('hint', atOf(x.bar, x.beat), `The eye was held here in ${x.n} ${x.n === 1 ? 'try' : 'tries'}.`);
  for (const x of trans || []) if (x.latest >= P.pause && x.n >= 2) add('pause', x.at, `${Math.round(x.latest / 100) / 10} s before this step, ${pl(x.n, 'try')} measured.`);
  return out.slice(0, opts.max || P.max);
}

// The growth levels of a spot inside its fragment: [{ from, to, win (null = whole bars), label }], the last = the fragment.
export function drillLevels(song, spot, frag, barList) {
  const bs = barList || bars(song), n = bs.length;
  const endOf = (i) => (i >= n ? bs[n - 1].t + bs[n - 1].len : bs[i].t);
  const flo = frag.win ? frag.win[0] : bs[frag.from].t, fhi = frag.win ? frag.win[1] : endOf(frag.to);
  const mk = (a, z, label) => {
    a = r48(Math.max(a, flo)); z = r48(Math.min(z, fhi));
    if (z - a < 1e-6) return null;
    const win = [a, z], { from, to } = winBars(win, bs);
    return { from, to, win: clipWin(win, from, to, bs), label, a, z };
  };
  const raw = [];
  const B = bs[spot.bar], one = Math.min(beatLen(B), B.len);
  raw.push(spot.beat === 1 && spot.bar > 0 ? (() => { const w = seamWindow(song, spot.bar, 0, bs), a = w.win ? w.win[0] : bs[w.from].t, z = w.win ? w.win[1] : endOf(w.to); return mk(a, z, '1 beat each side'); })() : mk(spot.at - one, spot.at + one, '1 beat each side'));
  for (const k of [1, 2]) { const w = seamWindow(song, spot.bar, k, bs); raw.push(mk(bs[w.from].t, endOf(w.to), k + (k === 1 ? ' bar' : ' bars') + ' each side')); }
  const out = [];
  for (const l of raw) if (l && (!out.length || l.a < out[out.length - 1].a - 1e-6 || l.z > out[out.length - 1].z + 1e-6)) out.push(l);
  const last = { from: frag.from, to: frag.to, win: frag.win || null, label: frag.label || null, a: flo, z: fhi };
  while (out.length && out[out.length - 1].a <= flo + 1e-6 && out[out.length - 1].z >= fhi - 1e-6) out.pop(); // already the fragment
  out.push(last);
  return out.map(({ a, z, ...x }) => x);
}

// Start a drill: { spot, levels, lv: 0, row: 0, need, grew: '' }. levels[last] is the fragment (the way out).
export function drillStart(song, spot, frag, barList) {
  return { spot, levels: drillLevels(song, spot, frag, barList), lv: 0, row: 0, need: DRILL.need, grew: '' };
}

// After a try: clean = +1 in the row, anything else = 0; the row reaching `need` grows one level (the last level ends the drill).
// Returns { d (new state), grew (bool), done (bool), line (what happened, fact only) }.
export function drillAfter(d, clean) {
  const row = clean ? d.row + 1 : 0, last = d.levels.length - 1;
  if (row < d.need) return { d: { ...d, row }, grew: false, done: false, line: clean ? `${row} of ${d.need} clean tries in a row.` : `Not clean: back to 0 of ${d.need}.` };
  const lv = Math.min(last, d.lv + 1), done = lv === last;
  const name = drillName(d.levels[lv]);
  return { d: { ...d, lv, row: 0, grew: `Grew to ${name}: ${d.need} clean tries in a row.` }, grew: true, done, line: `Grew to ${name}: ${d.need} clean tries in a row.` };
}
export const drillName = (l) => l.label || 'the whole fragment';
export const drillWhere = (spot) => spot.title;
