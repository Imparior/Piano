// js/flowprogview.js: the words of stage F9 (pure HTML): the one-line pause hint of Progress with Practice and Not now,
// and the "Without stopping" block of the Progress panel (numbers of the piece, one bar line by day).
// Numbers that were never measured are left out, never shown as 0.
import * as E from './engine/index.js';
import { spotName } from './flowtrainview.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HAND = { R: 'right hand', L: 'left hand', B: 'both hands' };
const MODE = { notes: 'Practice', recall: 'From memory', perf: 'Performance', rhythm: 'Rhythm', flow: 'Flow' };
const BAND = { slow: 'Slow (under 60% of the song tempo)', mid: 'Middle (60–85%)', full: 'Near the song tempo' };

export const pauseTxt = (ms) => (ms == null ? '' : ms < 50 ? '0 s' : (ms / 1000).toFixed(1) + ' s');
export const dateTxt = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const times = (n, of) => `stopped ${n} of ${of}`;

// h: { bars, spot, hands, own (the screen has these hands) }
export function hintHtml(h) {
  if (!h) return '';
  const s = h.spot, where = s.line ? `between bars ${s.fromBar + 1} and ${s.bar + 1}` : 'at ' + spotName(h.bars, s).toLowerCase();
  const fix = s.line ? `Fix ${s.fromBar + 1} into ${s.bar + 1}` : 'Practice it';
  return `<span class="fhint"><span class="t">You pause ${where}${h.own ? '' : ' with ' + HAND[h.hands]}.</span><button class="btn sm" data-act="fp" data-v="go:hint" title="Two minutes on this place">${fix}</button><button class="btn sm ghost" data-act="fp" data-v="not">Not now</button></span>`;
}

export function lineState(g) {
  if (g.weak) return 'You often stop here';
  if (g.stable) return 'Smooth on two days';
  if (g.smooth) return g.context ? 'Smooth the last times, also inside a longer part' : 'Smooth the last times';
  return 'Not settled yet';
}

const kpi = (k, v) => `<div><div class="meta">${k}</div><b>${esc(v)}</b></div>`;

function summary(s) {
  const rows = [];
  if (s.longest > 0) rows.push(kpi('Longest without a pause', s.longest + (s.longest === 1 ? ' bar' : ' bars')));
  if (s.stableTempo) rows.push(kpi(`Fastest steady tempo · bars ${s.stableBars[0]}–${s.stableBars[1]}`, Math.round(s.stableTempo) + ' bpm'));
  if (s.tempo) rows.push(kpi('Your tempo now', Math.round(s.tempo) + ' bpm'));
  rows.push(kpi('Tries in a row without a pause', String(s.cleanRow)));
  if (s.rhythm != null) rows.push(kpi('Rhythm, usual', Math.round(s.rhythm * 100) + '%'));
  const r = s.retention[s.retention.length - 1];
  const after = r && r.co != null ? `<div class="meta">First try after a break of ${r.gapH >= 48 ? Math.round(r.gapH / 24) + ' days' : r.gapH + ' h'} (${dateTxt(r.t)}): ${Math.round(r.co * 100)}% without stopping.</div>` : '';
  return `<div class="pkpi">${rows.join('')}</div>${after}`;
}

function line(o) {
  const g = o.line, d = o.days, shown = d.days.slice(-8), max = Math.max(1, ...shown.map((x) => x.usual));
  const opts = o.lines.map((l) => `<option value="${l.key}"${l.key === g.key ? ' selected' : ''}>${l.from} into ${l.to}${l.weak ? ' · ' + pauseTxt(l.median) : ''}</option>`).join('');
  const today = o.today === d.days[d.days.length - 1].day;
  const facts = [`Usual pause <b>${pauseTxt(g.median)}</b>`, `best ${pauseTxt(g.best)}`, `first try ${today ? 'today' : 'on ' + dateTxt(g.t)} ${pauseTxt(g.firstToday)}`,
    g.lastClean ? `last without a pause ${dateTxt(g.lastClean)}` : 'never without a pause yet'];
  const rows = shown.map((x) => `<div class="fpday"><span class="meta">${dateTxt(x.t)}</span><span class="fpbar"><i class="${x.halts * 2 >= x.n ? 'bad' : 'good'}" style="width:${Math.max(3, Math.round((100 * Math.max(0, x.usual)) / max))}%"></i></span><b class="num">${pauseTxt(x.usual)}</b><span class="meta num">first ${pauseTxt(x.first)}</span></div>`).join('');
  const modes = Object.entries(d.modes).map(([m, x]) => `${MODE[m] || m}: ${times(x.halts, x.n)}`).join(' · ');
  const bands = Object.entries(g.bands).filter(([, x]) => x.n >= 3).map(([b, x]) => `${BAND[b]}: ${times(x.pauses, x.n)}`).join(' · ');
  return `<div class="fpline"><label class="meta">Bar line <select data-act="fp-line" aria-label="Bar line">${opts}</select></label>
    <div class="ptx">${facts.join(' · ')}.</div><div class="meta">${lineState(g)}. ${g.tries} ${g.tries === 1 ? 'try' : 'tries'}, ${g.days} ${g.days === 1 ? 'day' : 'days'}.</div>
    <p class="cap">Usual pause by day</p>${rows}
    <div class="meta">${esc(modes)}</div>${bands ? `<div class="meta">${esc(bands)}</div>` : ''}
    <button class="btn" data-act="fp" data-v="go:${g.key}">Fix ${g.from} into ${g.to}</button></div>`;
}

// o: null while the records are read | { hands, song: flowSong of these hands or null, lines, line, days, today }
export function flowBlock(o) {
  const head = (h) => `<p class="cap">Without stopping · ${h}</p>`;
  if (!o) return `<div class="blk fprog">${head('reading your tries…')}</div>`;
  if (!o.song) return `<div class="blk fprog">${head(HAND[o.hands])}<div class="meta">Not measured yet. Play a few bars in Practice, From memory, Performance or Flow.</div></div>`;
  return `<div class="blk fprog">${head(HAND[o.hands])}${summary(o.song)}${o.line ? line(o) : '<div class="meta">No bar line measured yet: play two bars or more in one go.</div>'}
    <div class="meta">Measured from ${dateTxt(o.song.since)}. Time the app waited for the right key is not counted as a pause.</div></div>`;
}
