// Guided Learning screens (0.52.0, plan "Guided learning" thread E, mockup screens "Start Learning" and "Sitting step").
// Pure HTML from what app.js gives: the start screen (map, length, type, the forecast, Start Learning), the sitting card
// on the song screen (block, steps, count, offer, More), the More sheet, the "I don't understand" sheet and the summary.
import * as E from './engine/index.js';
import { REASON, markLegend } from './lpview.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DOT = { cold: '#f1f1f2', recheck: '#f1f1f2', control: '#f1f1f2', seam: '#fb9393', lh: '#86aef0', join: '#ecc65f', learn: '#e3ad86', new: '#e3ad86', keep: '#8ccaa8', tempo: '#8ccaa8', break: '#6c6f78', flow: '#fb9393', flowknown: '#f1f1f2', flowlisten: '#86aef0', flowlong: '#8ccaa8', flowplay: '#8ccaa8' };
export const lenLabel = (n) => (n == null ? '∞' : String(n));
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
export const sitClock = (g) => clock(g.ms) + (g.minutes == null ? '' : ' of ' + g.minutes + ' min');

// The bar map: one cell per bar, colour = its status word (barword.js, the same on every screen), a red edge = a seam he
// stops at into the next bar. Tap a bar: its detail below (barDetail). sel = the bar shown (0-based) or null.
function barMap(bars, sel = null) {
  const seen = new Set(bars.map((b) => b.word)), marks = markLegend(bars.map((b) => b.mark));
  const legend = E.WORDS.filter((w) => seen.has(w)).map((w) => `<span><i class="w-${w}"></i>${esc(E.WORD_NAME[w])}</span>`).join('');
  return `<div class="gmap" aria-label="Bars 1 to ${bars.length}">${bars.map((b, i) => `<i class="w-${b.word}${b.seam ? ' seam' : ''}${i === sel ? ' sel' : ''}" role="button" tabindex="0" aria-pressed="${i === sel}" data-act="gd" data-x="mapbar" data-v="${i}" title="Bar ${i + 1}: ${esc(E.WORD_NAME[b.word])}">${i + 1}${b.mark ? `<b class="${b.mark}"></b>` : ''}</i>`).join('')}</div>
    <div class="glegend">${legend}${bars.some((b) => b.seam) ? '<span><i class="gseam"></i>Seam you stop at</span>' : ''}</div>${marks ? `<div class="mklg">${marks}</div>` : ''}`;
}

// One bar: the shown name, the four plain measures, the two seams and one sentence of advice. d = E.barDetail().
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
    ? `<div class="blk gprev"><b>Sitting in progress · ${esc(live.clock)}</b><span class="meta">${esc(live.now)}</span><div class="btns" style="margin-top:10px"><button class="btn" data-act="gd" data-x="finish">Finish now</button><button class="btn pri" data-act="gd" data-x="resume">Resume</button></div></div>`
    : `<button class="btn pri lg gstart" data-act="gd" data-x="start" ${x.rows.length ? '' : 'disabled'}>Start Learning</button><p class="meta gfoot">${x.type === 'flow' ? 'One try moves on. A connection stays until one time across without a pause. You can stop at any moment.' : 'The plan changes during the sitting: one clean try moves on, after three failed ones the app takes the bars that stop you, then the whole again.'}</p>`;
  const plan = x.rows.length
    ? x.rows.map(row).join('') + (x.forecast ? '<div class="meta" style="margin-top:6px">No limit: the next block is chosen when one ends. This is the first half hour.</div>' : '')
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

// The sitting card above the bars of the song screen. g = app.js gdInfo().
export function guideCard(g) {
  const mem = g.mem ? `<button class="btn" data-act="gd" data-x="memory" id="gdMem">From memory · ${esc(g.mem)}</button>` : '';
  const chips = g.steps.map((s, i) => `<span class="chip ${i === g.si ? 'now' : i < g.si && !s.nope ? 'done' : ''}${s.aid ? ' aid' : ''}">${i < g.si && !s.nope ? '✓ ' : ''}${esc(s.title)}</span>`).join('');
  const s = g.step || {};
  let body = '';
  if (g.paused && s.mode !== 'break') body = `<div class="gsay">Paused</div><div class="gsub">The clock stands still. Nothing is lost.</div><div class="btns gbtns"><button class="btn pri" data-act="gd" data-x="pause">Go on</button></div>`;
  else if (s.mode === 'understand') body = `<div class="gund">${(s.lines || []).map((l) => `<div class="row"><i class="gdot" style="background:${/^Left/.test(l) ? 'var(--lh)' : /^Right/.test(l) ? 'var(--rh)' : 'var(--warn)'}"></i><div class="g"><div class="t">${esc(l)}</div></div></div>`).join('')}</div><div class="btns gbtns">${mem}<button class="btn" data-act="song-listen">Listen</button><button class="btn pri" data-act="gd" data-x="got">Got it</button></div>`;
  else if (s.mode === 'listen') body = `<div class="gsub">The bars play once by themselves. Keys light up as they sound.</div><div class="btns gbtns">${mem}<button class="btn" data-act="gd" data-x="listen">Listen again</button><button class="btn pri" data-act="gd" data-x="got">Next</button></div>`;
  else if (s.mode === 'break') body = g.paused
    ? `<div class="gsay">Break · ${esc(g.breakClock || '')}</div><div class="gsub">Stand up, stretch, shake out the hands.</div><div class="btns gbtns"><button class="btn pri" data-act="gd" data-x="breakdone">Go on</button></div>`
    : `<div class="gsub">${esc(g.why || 'A short break: stand up, stretch, then go on.')}</div><div class="btns gbtns"><button class="btn" data-act="gd" data-x="breakskip">Skip the break</button><button class="btn pri" data-act="gd" data-x="breaktake">Take 3 min</button></div>`;
  else if (s.mode === 'flow') {
    // one Flow pass: nothing waits; what it showed stays here until the next one
    const how = s.spot ? 'One time across without a pause and you move on' : s.free ? 'Play them as you like. Nothing is judged' : 'One time through. Nothing waits and nothing stops you';
    body = `<div class="gcount">${how}</div>${g.msg ? `<div class="gsay gmsg" id="gmsg" role="status">${esc(g.msg)}</div>` : ''}<div class="btns gbtns">${g.moving ? '<button class="btn pri" data-act="gd" data-x="fnext">Next</button>' : `<button class="btn" data-act="gd" data-x="flisten" id="gflisten">${g.listening ? 'Stop' : 'Listen'}</button><button class="btn" data-act="gd" data-x="skip" id="gfskip">Skip</button>`}</div>`;
  }
  else if (s.rt === 'listen') body = `<div class="gsub">The app plays these bars once, with the click and the count. Notes light up where they sit on the clicks.</div><div class="btns gbtns"><button class="btn" data-act="gd" data-x="skiprhythm">Skip rhythm</button></div>`;
  else {
    const need = Math.max(1, s.need || 1);
    body = `<div class="gcount">${s.once ? (s.mode === 'recall' ? 'One try, from memory' : 'One try, with the notes') : s.rt === 'tap' ? `Clean taps in a row: ${g.row} of ${need}` : s.max ? `One clean try is enough · try ${Math.min(s.max, (g.tries || 0) + (g.pend ? 0 : 1))} of ${s.max}` : need === 1 ? 'One clean run without stops and you move on' : `Clean in a row: ${g.row} of ${need}`}${g.timeUp ? ' · <span class="warn">time is up: the next clean try ends this block</span>' : ''}</div>`;
    if (g.msg) body += `<div class="gsub gmsg" id="gmsg" role="status">${esc(g.msg)}</div>`;
    if (s.cut) body += `<div class="btns gbtns"><button class="btn" data-act="gd" data-x="whole" id="gdWhole">Whole again</button></div>`;
    else if (s.mine) body += `<div class="btns gbtns"><button class="btn" data-act="gd" data-x="unmemory" id="gdUnmem">Back to notes</button></div>`;
    else if (mem) body += `<div class="btns gbtns">${mem}</div>`;
    if (s.mode === 'rhythm') body += `<div class="btns gbtns"><button class="btn" data-act="gd" data-x="skiprhythm">Skip rhythm</button></div>`;
    if (g.offer && g.offer.length) body += `<div class="goffer"><span>Three tries not clean. An easier step?</span><div class="chips">${g.offer.map((o) => `<button class="chip" data-act="gd" data-x="offer" data-v="${o}">${esc(E.OFFER_TITLE[o])}</button>`).join('')}<button class="chip" data-act="gd" data-x="nooffer">Keep trying</button></div></div>`;
  }
  return `<div class="blk gdc" id="gdc"><div class="grow1"><div class="g"><div class="gtt"><b>${esc(g.title)}</b> · ${esc(g.bars)}</div><div class="meta"><span id="gdclock">${esc(g.clock)}</span> · block ${g.n}${g.of ? ' of ≈' + g.of : ''}</div></div><button class="btn" data-act="gd" data-x="more" id="gdMore">⋯ More</button></div>
    ${g.steps.length > 1 ? `<div class="chips gsteps">${chips}</div>` : ''}
    ${g.steps.length > 1 ? `<div class="gsub gnow">${esc(s.sub || '')}</div>` : `<div class="gsay">${esc(s.title || '')}</div><div class="gsub">${esc(s.sub || '')}</div>`}
    ${body}
    ${g.why && s.mode !== 'break' ? `<div class="meta gwhy">${esc(g.why)}</div>` : ''}</div>`;
}

// The More sheet (part 14): one menu during a sitting.
export function moreSheet(g) {
  const b = (x, t, cls = '', v = '') => `<button class="btn${cls}" data-act="gd" data-x="${x}"${v ? ` data-v="${v}"` : ''}>${t}</button>`;
  return `<div class="h2">This sitting · ${esc(g.clock)}</div>
    <div class="g3">${b('pause', g.paused ? 'Go on' : 'Pause')}${b('add', '+5 min', '', '5')}${b('add', '+10 min', '', '10')}</div>
    <div class="g3">${b('easier', 'Easier')}${b('harder', 'Harder')}${b('skip', 'Skip this')}</div>
    ${g.easier && g.easier.length > 1 ? `<div class="g3">${g.easier.map((o) => b('offer', esc(E.OFFER_TITLE[o]), '', o)).join('')}</div>` : ''}
    ${b('again', 'Practice this more')}
    ${b('why', '? I don’t understand')}
    ${b('finish', 'Finish now · everything is saved', ' pri')}
    <p class="meta" style="margin:0;text-align:center">Finishing early is never counted as a failure.</p>`;
}

// "I don't understand": what these bars are made of, in words (needs.js), and why this block is here.
export function whySheet(x) {
  return `<div class="h2">${esc(x.title)}</div><div class="meta" style="margin-top:4px">${esc(x.why)}</div>
    <div class="gund" style="margin-top:10px">${x.lines.map((l) => `<div class="row"><div class="g"><div class="t">${esc(l)}</div></div></div>`).join('')}</div>
    <div class="meta">${esc(x.how)}</div>
    <div class="btns" style="margin-top:12px"><button class="btn" data-act="song-listen">Listen</button><button class="btn pri" data-act="sheet" data-v="">Back to the piano</button></div>`;
}

// After the sitting. x = { title, min, rows, changes, bars, sel, detail, next, ended }
export function vGuideDone(x) {
  const ch = x.changes && x.changes.length ? `<p class="cap" style="margin-top:12px">What changed</p><div class="rows">${x.changes.map((c) => `<div class="row"><div class="g"><div class="t">${esc(c.title)}</div><div class="meta">${esc(c.sub)}</div></div><span class="meta rres" style="color:var(--${c.mark === 'ok' ? 'pos' : 'warn'})">${c.mark === 'ok' ? '✓' : '●'}</span></div>`).join('')}</div>` : '';
  return `<div class="top"><button class="btn sq" data-act="gd" data-x="back" aria-label="Back">‹</button><h1>${esc(x.title)}</h1></div>
  <div class="scroll"><div class="grid g21"><div class="grid"><div class="blk"><p class="cap">Sitting · ${x.min} min · ${x.ended ? 'ended by choice' : 'done'}</p>
    <div class="rows">${x.rows.map((r) => `<div class="row"><div class="g"><div class="t">${esc(r.title)}</div><div class="meta">${esc(r.sub)}</div></div><span class="meta rres">${esc(r.res)}</span></div>`).join('') || '<div class="meta">No block was finished.</div>'}</div>
    ${ch}
    ${x.next ? `<div class="sumrow" style="margin-top:10px"><small>Next time</small>${esc(x.next)}</div>` : ''}
    <div class="btns" style="margin-top:14px"><button class="btn pri" data-act="gd" data-x="home">Done</button><button class="btn" data-act="gd" data-x="ten">Another 10 min</button></div>
    <div class="meta" style="margin-top:10px">Everything is saved. The next sitting today does not repeat what went clean now.</div></div></div>
    <div class="grid"><div class="blk"><p class="cap">The piece now · tap a bar</p>${barMap(x.bars, x.sel)}</div>${barBlock(x.detail)}</div></div></div>`;
}
