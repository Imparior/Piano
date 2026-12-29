// Guided Learning screens (0.52.0, plan "Guided learning" thread E, mockup screens "Start Learning" and "Sitting step").
// Pure HTML from what app.js gives: the start screen (map, length, type, the forecast, Start Learning), the sitting card
// on the song screen (block, steps, count, offer, More), the More sheet, the "I don't understand" sheet and the summary.
import * as E from './engine/index.js';
import { REASON, markLegend } from './lpview.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DOT = { cold: '#f3f3f4', recheck: '#f3f3f4', control: '#f3f3f4', join: '#f0857a', lh: '#86aef0', join: '#ecc65f', learn: '#e8a07c', new: '#e8a07c', keep: '#7ed3a1', tempo: '#7ed3a1', break: '#6c6f78', flow: '#f0857a', flowknown: '#f3f3f4', flowlisten: '#86aef0', flowlong: '#7ed3a1', flowplay: '#7ed3a1' };
export const lenLabel = (n) => (n == null ? '∞' : String(n));
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
export const sitClock = (g) => clock(g.ms) + (g.minutes == null ? '' : ' of ' + g.minutes + ' min');

// The bar map: one cell per bar, colour = its status word (barword.js, the same on every screen), a red edge = a join he
// stops at into the next bar. Tap a bar: its detail below (barDetail). sel = the bar shown (0-based) or null.
function barMap(bars, sel = null) {
  const seen = new Set(bars.map((b) => b.word)), marks = markLegend(bars.map((b) => b.mark));
  const legend = E.WORDS.filter((w) => seen.has(w)).map((w) => `<span><i class="w-${w}"></i>${esc(E.WORD_NAME[w])}</span>`).join('');
  return `<div class="gmap" aria-label="Bars 1 to ${bars.length}">${bars.map((b, i) => `<i class="w-${b.word}${b.seam ? ' join' : ''}${i === sel ? ' sel' : ''}" role="button" tabindex="0" aria-pressed="${i === sel}" data-act="gd" data-x="mapbar" data-v="${i}" title="Bar ${i + 1}: ${esc(E.WORD_NAME[b.word])}">${i + 1}${b.mark ? `<b class="${b.mark}"></b>` : ''}</i>`).join('')}</div>
    <div class="glegend">${legend}${bars.some((b) => b.seam) ? '<span><i class="gseam"></i>Join you stop at</span>' : ''}</div>${marks ? `<div class="mklg">${marks}</div>` : ''}`;
}

// One bar: the shown name, the four plain measures, the two joins and one sentence of advice. d = E.barDetail().
export function barBlock(d) {
  if (!d) return '';
  const m = d.rows.map((r) => `<div class="gm"><span class="gml">${esc(r.label)}</span><span class="gmb"><i class="${r.level}" style="width:${r.pct == null ? 0 : Math.max(4, r.pct)}%"></i></span><span class="meta gmv">${esc(r.text)}</span></div>`).join('');
  const sm = d.seams.map((q) => `<span>${esc(q.label)}</span><span>${esc(q.text)}</span>`).join('');
  const why = (d.reasons || []).map((k) => REASON[k]).filter(Boolean).join(' ');
  return `<div class="blk" id="gbar"><p class="cap">${esc(d.title)} · ${esc(d.name)}</p>${why ? `<p class="meta gwhy">${esc(why)}</p>` : ''}${m}
    ${sm ? `<div class="kv gseams">${sm}</div>` : ''}
    <div class="sumrow gnext"><small>Next for ${esc(d.range)}</small>${esc(d.advice)}</div></div>`;
}

// the blocks of one try take seconds (his three cold checks: 55 s), not the 2 minutes the planner books for them (z30)
const mins = (b) => (['cold', 'recheck', 'control'].includes(b.kind) ? '<1 min' : b.min ? b.min + ' min' : '');
const row = (b) => `<div class="row"><i class="gdot" style="background:${DOT[b.kind] || '#6c6f78'}"></i><div class="g"><div class="t">${esc(b.title)}</div><div class="meta">${esc(b.sub)}</div></div><span class="meta num min">${mins(b)}</span></div>`;

// x = { title, bars, len, type, rows, total, forecast, prev, live, chip, empty }
export function vGuideStart(x) {
  const lens = E.GUIDE.lengths.map((n) => `<button aria-pressed="${x.len === n}" data-act="gd" data-x="len" data-v="${n == null ? '' : n}">${lenLabel(n)}</button>`).join('');
  const types = E.TYPES.map(([id, name]) => `<button class="chip${x.type === id ? ' now' : ''}" data-act="gd" data-x="type" data-v="${id}" aria-pressed="${x.type === id}">${esc(name)}</button>`).join('');
  const tinfo = (E.TYPES.find((t) => t[0] === x.type) || E.TYPES[0])[2];
  const prev = x.prev ? `<div class="gprev"><b>${esc(x.prev.title)}</b><span class="meta">${esc(x.prev.text)}</span></div>` : '';
  const live = x.live;
  const go = live
    ? `<div class="blk gprev"><b>Lesson in progress · ${esc(live.clock)}</b><span class="meta">${esc(live.now)}</span><div class="btns" style="margin-top:10px"><button class="btn" data-act="gd" data-x="finish">Finish now</button><button class="btn pri" data-act="gd" data-x="resume">Resume</button></div></div>`
    : `<button class="btn pri lg gstart" data-act="gd" data-x="start" ${x.rows.length ? '' : 'disabled'}>Start Learning</button><p class="meta gfoot">${x.type === 'flow' ? 'One try moves on. A connection stays until one time across without a pause. You can stop at any moment.' : 'The plan changes during the lesson: one clean try moves on, after three failed ones the app takes the bars that stop you, then the whole again.'}</p>`;
  const plan = x.rows.length
    ? x.rows.map(row).join('') + (x.forecast ? '<div class="meta" style="margin-top:6px">No limit: the next step is chosen when one ends. This is the first half hour.</div>' : '')
    : `<div class="meta">${esc(x.empty || 'Nothing to plan right now.')}</div>`;
  return `<div class="top"><button class="btn sq" data-act="gd" data-x="back" aria-label="Back">‹</button><h1>${esc(x.title)}</h1><button class="btn ghost" data-act="gd" data-x="free">Free practice</button></div>
  <div class="scroll gstart-sc"><div class="grid g21"><div class="grid">
    <div class="blk"><p class="cap">Where you are · ${x.bars.length} bars · tap a bar</p>${barMap(x.bars, x.sel)}</div>
    <div class="blk"><p class="cap">How long now · your last choice is kept</p><div class="seg glen">${lens}</div>
      <div class="chips" style="margin-top:10px">${types}</div><p class="meta" style="margin:8px 0 0">${esc(tinfo)}</p></div>
    ${go}
    ${prev}
  </div><div class="grid">
    <div class="blk"><p class="cap">Plan · built from your last tries${x.total ? ' · ≈' + x.total + ' min' : ''}</p><div class="rows" id="gplan">${plan}</div></div>
    ${barBlock(x.detail)}
  </div></div></div>`;
}

// "I don't understand": what these bars are made of, in words (needs.js), and why this block is here.
export function whySheet(x) {
  return `<div class="h2">${esc(x.title)}</div><div class="meta" style="margin-top:4px">${esc(x.why)}</div>
    <div class="gund" style="margin-top:10px">${x.lines.map((l) => `<div class="row"><div class="g"><div class="t">${esc(l)}</div></div></div>`).join('')}</div>
    <div class="meta">${esc(x.how)}</div>
    <div class="btns" style="margin-top:12px"><button class="btn" data-act="song-listen">Listen</button><button class="btn pri" data-act="sheet" data-v="">Back to the piano</button></div>`;
}

// The song as a map with one bar explained: the end of a lesson (todayview.js), the start screen
export const songMap = (bars, sel, detail) => barMap(bars, sel) + barBlock(detail);
