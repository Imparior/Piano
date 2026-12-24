// The Flow screen (stage F3): layout, the line of words and the result of a pass. Pure string builders, no DOM.
//   flowFrame(a)     the whole screen; the same ids as the other song layouts, so the painters do not care
//   flowLine(m)      the words under the staff, HTML
//   flowResult(m)    the result card and its numbers, HTML ('' while there is nothing to show)
//   flowSum(res)     { title, sub, nums } of a result, plain text
// m = flowModel (js/app/flowmode.js): { live, wait, loop, res, show, note, recall, empty, from, to, hands }

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HAND = { R: 'right hand', L: 'left hand', B: 'both hands' };
const pct = (x) => Math.round(x * 100) + '%';
const sec = (ms) => (Math.max(100, ms) / 1000).toFixed(1) + ' s';
const and = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
const s = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);

export const FLOW_LINE = 'Flow: play at your own tempo, start at any bar, go back when you like. Nothing waits and nothing stops you; what went well and where you paused is shown after the pass.';
export const flowMeta = (m) => HAND[m.hands] + (m.recall ? ' · from memory' : ' · notes on the sheet');

const halted = (g) => g.kind === 'pause' || g.kind === 'stop';

// Where he paused: each place once, a pause before a new bar apart from one inside a bar
function pauses(r) {
  const h = r.gaps.filter(halted), before = [...new Set(h.filter((g) => g.line).map((g) => g.bar + 1))], inside = [...new Set(h.filter((g) => !g.line).map((g) => g.bar + 1))];
  const mid = [...h].sort((a, b) => a.ex - b.ex)[h.length >> 1];
  return { n: h.length, before, inside, each: mid ? mid.ex : 0 };
}

export function flowSum(res) {
  const { r } = res, n = r.n, p = pauses(r), sure = r.conf !== 'low';
  const wrong = n.total - n.right, notes = !wrong && !n.extra ? 'All notes are right' : and([wrong ? s(wrong, 'note') + ' missed' : '', n.extra ? s(n.extra, 'extra key') : ''].filter(Boolean));
  const tempo = sure && r.bpm ? 'your own tempo is ' + Math.round(r.bpm) + ' bpm' : '';
  const back = n.backs ? 'ou went back ' + (n.backs === 1 ? 'once' : n.backs + ' times') : '';
  let title;
  const all = n.lines[1] > 1 && n.lines[0] === 0;
  if (!p.n) title = !sure ? 'Pass saved' : 'No pauses' + (n.backs ? ', but y' + back : n.rhythm < 0.9 ? ', the rhythm is uneven' : wrong || n.extra ? '' : ', all in time');
  else if (all && !p.inside.length) title = 'You pause before every new bar';
  else {
    const at = (l, w) => (l.length ? w + ' ' + (l.length === 1 ? 'bar ' : 'bars ') + and(l.length > 4 ? [...l.slice(0, 3), l.length - 3 + ' more'] : l) : '');
    title = s(p.n, 'pause') + ': ' + [at(p.before, 'before'), at(p.inside, 'in')].filter(Boolean).join(', ');
  }
  const cut = res.end ? (res.bar + 1 < res.to ? 'You stopped in bar ' + (res.bar + 1) + '. ' : 'You stopped before the end. ') : '';
  const sub = cut + notes + (tempo ? (/^All/.test(notes) ? ' and ' : ', ') + tempo : '') + '.'
    + (p.n ? ` About ${sec(p.each)} is lost ${p.n === 1 ? 'there' : 'each time'}.` : '')
    + (back && (p.n || !sure) ? ` Y${back}.` : '')
    + (sure ? '' : ' Too short to measure the rhythm.');
  const nums = [];
  if (n.notes != null) nums.push([pct(n.notes), 'notes']);
  if (sure && n.rhythm != null) nums.push([pct(n.rhythm), 'rhythm']);
  if (sure && n.cont != null) nums.push([pct(n.cont), 'no stopping']);
  if (sure && n.lines[1]) nums.push([n.lines[0] + ' of ' + n.lines[1], n.lines[1] === 1 ? 'bar line smooth' : 'bar lines smooth']);
  if (sure && n.sync != null) nums.push([pct(n.sync), 'hands together']);
  if (sure && r.bpm) nums.push([String(Math.round(r.bpm)), 'bpm, your tempo']);
  return { title, sub, nums };
}

export function flowLine(m) {
  const b = (t, x = '') => `<b class="hi">${t}</b>${x ? ' ' + x : ''}`;
  if (m.empty) return 'No ' + HAND[m.hands] + ' notes in these bars.';
  if (m.live) return b('Playing.', 'The cursor goes where your hands are.');
  if (m.wait === 'go') return b('Go.', 'It starts with your first note, at any bar.');
  if (m.note) return esc(m.note);
  if (m.wait === 'after' && m.res) {
    if (m.loop && !m.show) return b(esc(flowSum(m.res).title) + '.', 'The next pass starts when you play.');
    return 'Play the first notes to go again. To start at another bar, press Play again.';
  }
  return b('Start when you want.', 'No count-in, no metronome. The sheet follows your hands.');
}

export function flowResult(m) {
  if (m.live || !m.show || !m.res) return '';
  const q = flowSum(m.res);
  return `<div class="blk flcard"><div class="h2">${esc(q.title)}</div><div class="meta">${esc(q.sub)}</div></div><div class="flnums">${q.nums.map(([v, l]) => `<span class="meta"><b class="num">${v}</b> ${l}</span>`).join('')}</div>`;
}

const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';

// a: what songview's play frame gets ({ S, s, c, x, chip, modeSeg, handSeg, ph, opts, bs, sw, guides, lhBar })
export function flowFrame(a) {
  const { S, s: song, c, x, chip, modeSeg, handSeg, rangeCtl, sw, guides, lh } = a, open = !!S.fsetup;
  const box = (t, h) => `<div class="fsec"><p class="cap">${t}</p>${h}</div>`;
  const setup = `<aside class="fsetup${open ? ' open' : ''}" id="fsetup" aria-label="Setup"><div class="fshead"><b>Setup</b><span class="sp"></span><button class="btn sq" data-act="fsetup" aria-label="Close setup">×</button></div><div class="fsbody">
    ${box('Stage', `<div class="srow">${modeSeg}</div><div class="mline">${FLOW_LINE}</div>`)}
    ${box('Bars', `<div class="srow">${rangeCtl}</div><div class="path" id="path"></div>`)}
    ${box('View', `<div class="frow">${sw('sg', c.fingers !== false, 'Fingers', ' data-x="fingers"')}${guides}${sw('sg', !x.kbOff, 'Screen piano', ' data-x="kb"')}</div><button class="btn ghost sm" data-act="sg" data-x="howto" id="howBtn">How to read</button><div class="meta fleg" id="fleg" hidden></div>`)}
    ${lh ? box('Left hand', lh) : ''}
    ${x.gl ? box('Lesson', `<button class="btn" data-act="gd" data-x="open" data-v="${esc(song.id)}">Start Learning</button>`) : ''}
    ${box('Progress', '<div id="satw"></div><div id="ppw"></div>')}
  </div></aside>`;
  return `<div class="top ftop fltop"><button class="btn sq" data-go="songs" aria-label="Close">×</button><button class="ftt" data-act="fsetup" aria-label="Bars, hands and view"><h1>${esc(song.title)}</h1><span class="fst"><b id="phName"></b><span class="meta" id="phMeta"></span><span class="meta" aria-hidden="true">▾</span></span></button>${handSeg}<button class="btn sq" data-act="why" aria-label="I don't understand" title="I don't understand">?</button>${chip}</div>
  <div class="scroll songsc frame flow${x.kbOff ? '' : ' kbon'}">
   <div class="fstage tlw" id="fstage"><div class="chln" id="chln" hidden></div><div class="tlbox" id="tl"></div><div id="fpan"></div>
    <div class="blk kbblk" id="kbblk"${x.kbOff ? ' hidden' : ''}><div class="kbtop" id="kbTop" hidden></div><div class="kb" id="kbw"></div></div><button class="kbshow" id="kbShow" hidden></button>
   </div>
   <div class="flres" id="sres"></div><div id="snext" hidden></div>
   <div class="fline"><span class="fb" id="sfb">&nbsp;</span><span class="meta num" id="sst"></span><span class="btns" id="sumBtns"></span></div>
   <div class="dock ctl" id="ctl"><button class="btn" data-act="flow" data-v="loop" id="flLoop" aria-pressed="false">Loop off</button><span class="eyebar" id="eyebar"><button class="eyebtn" id="eyeBtn" data-eye aria-label="Hold to see the note letters" title="Hold to see the note letters (on a computer: hold the \` key)">${EYE}</button></span><button class="btn" data-act="fsetup" id="setupBtn" aria-expanded="${open}">Setup</button><span class="sp"></span><button class="btn pri" data-act="flow" data-v="go" id="runBtn">Play</button></div>
   ${setup}
  </div>`;
}
