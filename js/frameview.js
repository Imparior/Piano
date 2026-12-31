// The play frame (0.103.0, new design stage 2, mockup approved by Viktor 2026-12-29 "Да, как в макете"): one frame for the
// song screen at every size, nothing scrolls while he plays. From the top: the header (‹, title, Learn | Flow | Rhythm |
// Perform, microphone, ?, ⋯), one row (which bars, which hands, the tab's own choice), the notes, one line of words, the
// dock. Everything else is in two plates over the notes: the bars at the left, Options at the right. Pure HTML; the ids
// are the ones the painters (app/songpaint.js, app/flowprog.js) fill. Free Flow uses frameHead and the plates too.
import * as E from './engine/index.js';
import * as RV from './rtview.js';
import { barsText, lhBar, memCtl } from './songview.js';
import { finishRow, stepBody, stepMenu } from './lessonview.js';
import { PED_BTN, PED_FOOT } from './pedalview.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const BACK = svg('<path d="M15 5l-7 7 7 7"/>'), DOWN = svg('<path d="M7 10l5 5 5-5"/>'), RIGHT = svg('<path d="M9 5l7 7-7 7"/>'), CROSS = svg('<path d="M6 6l12 12M18 6L6 18"/>');
const MORE = '<svg viewBox="0 0 24 24" aria-hidden="true" class="dots3"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';

/* ---------- the header ---------- */
// tab: learn | flow | rhythm | perform. flow = false hides Flow (a lesson), scored = false (warm-ups): Learn | Rhythm
const TABS = [['learn', 'Learn', 'axLearn'], ['flow', 'Flow', 'axFlow'], ['rhythm', 'Rhythm', 'axRhythm'], ['perform', 'Perform', 'axPerform']];
export const tabOf = (mode, flow) => (flow ? 'flow' : mode === 'rhythm' ? 'rhythm' : mode === 'perf' ? 'perform' : 'learn');
export const songTabs = (tab, { flow = true, scored = true } = {}) => `<div class="seg" id="modeSeg">${TABS.filter(([v]) => (v !== 'flow' || (flow && scored)) && (v !== 'perform' || scored)).map(([v, l, id]) => `<button aria-pressed="${v === tab}" data-act="song-tab" data-v="${v}" id="${id}">${l}</button>`).join('')}</div>`;
export const frameHead = (title, tabs, open, more = true) => `<div class="top ftop"><button class="ib" data-go="songs" aria-label="Back to Songs">${BACK}</button><h1>${esc(title.replace(/ \([^)]*\)$/, ''))}</h1>${tabs}<span class="sp"></span><button class="ib q" data-act="why" aria-label="I don't understand" title="I don't understand">?</button>${more ? `<button class="ib q" data-act="fsetup" id="setupBtn" aria-label="Options" aria-expanded="${open}">${MORE}</button>` : ''}</div>`;

/* ---------- a plate over the notes ---------- */
export const plate = (id, side, title, act, open, body) => `<aside class="fplate ${side}${open ? ' open' : ''}" id="${id}" aria-label="${title}"><div class="fshead"><h2>${title}</h2><button class="ib" data-act="${act}" aria-label="Close">${CROSS}</button></div><div class="fsbody">${body}</div></aside>`;
const sec = (t, h, cls = '') => `<section class="fsec${cls ? ' ' + cls : ''}"><p class="cap">${t}</p>${h}</section>`;
const line = (l, ctl, sub = '') => `<div class="frow"><span class="g">${l}${sub ? `<small>${sub}</small>` : ''}</span>${ctl}</div>`;
const sw = (act, on, l, extra = '') => `<button class="sw" role="switch" aria-checked="${!!on}" data-act="${act}"${extra} aria-label="${l}"></button>`;
export const goRow = (attrs, l, sub = '') => `<button class="frow" ${attrs}><span class="g">${l}${sub ? `<small>${sub}</small>` : ''}</span>${RIGHT}</button>`;
export const NOTELINE = line; // Flow's Options use the same rows

/* ---------- which bars ---------- */
// The largest run of bars that go wrong lately (at most 8 together); null when none does
export function troubleRange(words) {
  let best = null, a = -1;
  for (let b = 0; b <= words.length; b++) {
    const bad = b < words.length && words[b] === 'attention';
    if (bad && a < 0) a = b;
    if (bad && b - a < 8) { if (!best || b + 1 - a > best[1] - best[0]) best = [a, b + 1]; } else if (!bad) a = -1;
  }
  return best;
}
const HT = Object.fromEntries(E.WORDS.map((w, i) => [w, w === 'attention' ? 34 : Math.round(16 + (84 * i) / (E.WORDS.length - 1))]));
export const ribs = (words, from, to) => `<span class="ribs" aria-hidden="true">${words.slice(from, to).map((w) => (w == null ? '<i class="no"></i>' : `<i class="${w === 'attention' ? 'bad' : ''}" style="height:${HT[w] || 16}%"></i>`)).join('')}</span>`;

// a: { P, s (song), bs (bars), words (per bar of these hands, null = not a scored piece), open, map (the bar map shows) }
export function rangePlate({ P, s, bs, words, open }) {
  const n = bs.length, tr = words && troubleRange(words), all = P.from === 0 && P.to === n;
  const phr = s.phrases.map((p, i) => ((p.from === P.from && p.to === P.to) || E.phraseOnsets(s, p, P.hands) ? `<button class="frow" aria-pressed="${p.from === P.from && p.to === P.to}" data-act="song-ph" data-v="${i}"><span class="g">${esc(p.name || 'Phrase ' + (i + 1))}</span><span class="m">${barsText(p.from, p.to)}</span>${words ? ribs(words, p.from, p.to) : ''}</button>` : '')).join('');
  const step = (act, cur, lo, hi, val, list, l) => `<span class="stepper"><button data-act="song-exact" data-x="${act}" data-v="-1"${cur <= lo ? ' disabled' : ''} aria-label="${l}: one bar earlier">−</button><select data-act="${act}" aria-label="${l}">${list}</select><button data-act="song-exact" data-x="${act}" data-v="1"${cur >= hi ? ' disabled' : ''} aria-label="${l}: one bar later">+</button></span>`;
  const f = bs.map((b) => `<option value="${b.i}"${b.i === P.from ? ' selected' : ''}>${b.i + 1}</option>`).join('');
  const t = bs.map((b) => `<option value="${b.i + 1}"${b.i + 1 === P.to ? ' selected' : ''}${b.i + 1 <= P.from ? ' disabled' : ''}>${b.i + 1}</option>`).join('');
  return plate('frange', 'left', 'Which bars', 'frange', open, `<div class="btns" id="phSeg"><button class="btn sm" aria-pressed="${all}" data-act="song-all">All</button>${tr ? `<button class="btn sm" data-act="song-trouble" data-v="${tr[0]}-${tr[1]}" id="trbBtn" title="${barsText(tr[0], tr[1])}">Bars with trouble</button>` : ''}</div>
    ${phr ? sec('Phrases', phr, 'phl') : ''}
    ${sec('Exact bars', `<div class="btns">${step('song-from', P.from, 0, n - 1, P.from, f, 'From bar')}<span class="meta">to</span>${step('song-to', P.to, P.from + 1, n, P.to, t, 'To bar')}</div>`)}
    ${sec('These bars', `<div class="fline2"><span class="meta" id="phMeta"></span><span class="path" id="path"></span></div>${words ? '<div class="stripw" id="stripw"></div>' : ''}`)}`);
}

/* ---------- the dock ---------- */
export const lettersBtn = (on) => `<button class="btn" id="letBtn" data-act="sg" data-x="letters" data-eye aria-pressed="${!!on}" title="Tap: the note letters stay. Hold: they show while you hold (on a computer: hold the \` key)">Letters</button>`;
const stepper = (bpm) => `<span class="stepper"><button data-act="song-bpm" data-v="-5" aria-label="5 bpm slower">−</button><button class="v num" id="tpb" data-act="mt-open" aria-label="Tempo and click" title="Tempo and click">${bpm}</button><button data-act="song-bpm" data-v="5" aria-label="5 bpm faster">+</button></span>`;
const click = (on) => `<button class="btn" id="clkBtn" data-act="song-metro" aria-pressed="${!!on}" title="The click while you play; tap the tempo for its settings">Click</button>`;
const LISTEN = '<button class="btn" data-act="song-listen" id="lsBtn">Listen</button>', RESTART = '<button class="btn" data-act="song-restart" id="runBtn">Restart</button>';

// Performance: which bars. The open bars stay (z25); a step the piece offers elsewhere is one more choice, not a swap.
function scopeSeg(x) {
  const on = x.perfAll ? 'all' : x.stp && x.stpOn ? 'step' : 'sec';
  const opts = [['sec', 'These bars'], ...(x.stp ? [['step', barsText(x.stp.from, x.stp.to)]] : []), ['all', 'Whole piece']];
  return `<div class="seg" id="scopeSeg">${opts.map(([v, l]) => `<button aria-pressed="${v === on}" data-act="sg" data-x="scope" data-v="${v}">${l}</button>`).join('')}</div>`;
}

const rtCls = (x) => (x.rt ? ' rt-' + x.rt.st + (x.rt.own ? ' rt-own' : '') : '');
const LEGEND = '<div class="legend tlg"><span><b class="mk ok">✓</b> on time</span><span><b class="mk early">←</b> early</span><span><b class="mk late">→</b> late</span><span><b class="mk miss">✕</b> missed</span><span><b class="mk short">⇤</b> released early</span></div>';
export const kbPart = (x) => `<div class="kbblk" id="kbblk"${x.kbOff ? ' hidden' : ''}><div class="kb" id="kbw"></div></div>`;
export const subRow = (handSeg, right) => `<div class="fsub"><button class="fbars" data-act="frange" id="phBtn" title="Which bars"><b id="phName"></b>${DOWN}</button>${handSeg}<span class="sp"></span>${right}</div>`;

// ⋯ This step (0.104.0): what the old lesson card, its More sheet and the row of bars and hands had. The step decides bars and hands; he
// can change the hands here (another hand is saved and not counted), and in a Today step that is not a sitting everything else.
export function stepPlate(x, handSeg, extra = '') {
  return `${x.guide ? `<div id="lesMenu" style="display:contents">${stepMenu(x.guide)}</div>` : ''}${sec('Hands', `<div class="btns">${handSeg}</div>`)}${extra}`;
}

// a: { S, s, c (cfg.song), m (mode), x (what vSong gets), bs, bpm, handSeg }. x.les: a lesson runs here, its header is outside.
export function songFrame({ S, s, c, m, x, bs, bpm, handSeg }) {
  const P = S.sp, perf = m === 'perf', own = m === 'rhythm' && x.rt && x.rt.own;
  const right = m === 'notes' || m === 'recall' ? (x.scored ? `<div class="seg" id="showSeg">${[['notes', 'Notes', 'shNotes'], ['recall', 'From memory', 'shMemory']].map(([v, l, id]) => `<button aria-pressed="${m === v}" data-act="song-mode" data-v="${v}" id="${id}">${l}</button>`).join('')}</div>` : '')
    : perf ? scopeSeg(x) : x.rt ? RV.rtChips(x.rt.st, x.rt.sug) : '';
  const let_ = `<span id="eyebar"${perf || x.view === 'blank' ? ' hidden' : ''}>${lettersBtn(x.letters)}</span>`;
  const start = own ? `<button class="btn pri" data-act="rt" data-x="go" id="runBtn">${x.rt.main}</button>` : '<button class="btn pri" data-act="song-start" id="runBtn">Start</button>';
  const L = m === 'notes' ? LISTEN + RESTART + stepper(bpm) + click(c.metro) + let_
    : m === 'recall' ? `${LISTEN}${RESTART}<button class="btn" data-act="sg" data-x="hint" id="hintBtn">Hint</button>${let_}`
    : own ? (x.rt.st === 'tap' ? LISTEN : '') + stepper(bpm) + let_ + (x.rt.pad ? RV.tapPad() : '') : perf ? stepper(bpm) + click(c.metro) : LISTEN + stepper(bpm) + click(c.metro) + let_;
  const dock = `${L}${x.pedal ? PED_BTN : ''}<span class="sp"></span><span id="nxd"></span>${m === 'rhythm' || perf ? (x.les ? start.replace('btn pri', 'btn') : start) : ''}`;

  const views = perf ? null : m === 'recall' ? [['staff', 'Staff'], ['blank', 'Blank']] : own && x.rt.st === 'see' ? null : [['staff', 'Staff'], ['tl', 'Timeline'], ...(m === 'rhythm' ? [['blank', 'Blank']] : [])];
  const stf = x.view === 'staff';
  const notes = `${views ? line('View', `<div class="seg" id="viewSeg"${m === 'recall' && x.mem && x.mem.fade !== 'off' ? ' hidden' : ''}>${views.map(([v, l]) => `<button aria-pressed="${x.view === v}" data-act="sg" data-x="view" data-v="${v}">${l}</button>`).join('')}</div>`) : ''}
    ${m === 'notes' || (m === 'rhythm' && stf) ? line('Fingers', sw('sg', c.fingers !== false, 'Fingers', ' data-x="fingers"'), `1 is the thumb, 5 the little finger, in both hands.${stf && m === 'notes' ? ' Tap a number or a note to change it.' : ''}`) : ''}
    ${stf && !perf ? line('Line names G4, C4, F3', sw('sg', c.guides !== false, 'Guides', ' data-x="guides"')) : ''}
    ${line('Piano on the screen', sw('sg', !x.kbOff, 'Screen piano', ' data-x="kb"'))}
    ${x.pedal == null || perf ? '' : line('Pedal marks', sw('sg', x.pedal, 'Pedal', ' data-x="pedal"'), 'Shown under the notes, never graded')}
    ${stf && !perf ? goRow('data-act="sg" data-x="howto" id="howBtn"', 'How to read this') : ''}
    ${m === 'recall' && x.mem ? memCtl(x.mem) : ''}`;
  const free = x.les && !x.guide; // a step of Today's lesson that is not a sitting: its tab, bars and view can be changed for a try
  const setup = plate('fsetup', 'right', x.les ? 'This step' : 'Options', 'fsetup', !!S.fsetup, `${x.les ? stepPlate(x, handSeg, free ? sec('Try it another way', `<div class="btns">${songTabs(tabOf(m, false), { flow: false, scored: x.scored })}</div><div class="btns">${right}</div><div class="btns"><button class="btn" data-act="frange" id="phBtn">Which bars</button></div>`) : '') : ''}${x.gl ? `<div class="btns"><button class="btn gltop" data-act="gd" data-x="open" data-v="${esc(s.id)}">Start lesson</button></div>` : ''}
    ${x.rt ? sec('Rhythm', `<div class="rtline" id="rtline">${x.rt.line}</div>`, 'rtsec') : ''}
    ${sec('Notes', notes)}
    ${sec('Tries', `${m === 'notes' && x.stage && !x.guide && !x.ladder ? line('Just trying', sw('song-stage', x.stage === 'explore', 'Just trying', ` data-v="${x.stage === 'explore' ? 'practice' : 'explore'}" id="axExplore"`), 'These tries are saved, but do not count') : ''}${goRow('data-act="rec" data-x="mic" id="recRow"', 'Record this try', esc(x.recLine || ''))}<div id="satw"></div>`)}
    ${sec('Practice another way', `<div id="joinw" class="joinw"></div><div id="seamw"></div>${x.lh ? lhBar(x.lh) : ''}`, 'pw')}
    ${x.scored ? sec('Progress', '<div id="ppw"></div><div id="fprog"></div>') : '<div id="ppw"></div>'}${x.les ? finishRow() : ''}`);
  const body = x.guide ? stepBody(x.guide) : '';
  return `${x.les ? '' : frameHead(s.title, songTabs(tabOf(m, false), { flow: x.flow != null, scored: x.scored }), !!S.fsetup)}
  <div class="scroll songsc frame${x.les ? ' inles' + (x.guide ? '' : ' ctlon') : ''}${x.guide && x.guide.step.mode === 'break' ? ' lbreak' : ''}${x.kbOff ? '' : ' kbon'}${rtCls(x)}">
   ${x.les ? (x.rt && x.guide ? `<div class="fsub">${right}</div>` : '') : subRow(handSeg, right)}
   <div id="ladc">${body}</div>
   <div id="drillbox"></div>
   <div class="fstage tlw" id="fstage"><div class="chln" id="chln" hidden></div>${x.nxp ? '<div class="nxslot" id="nxslot"></div>' : ''}<div class="tlbox" id="tl"></div>${x.rt ? `<div class="rtlane${x.rt.st === 'see' ? ' big' : ''}" id="rtlane"${x.rt.lane ? '' : ' hidden'}></div>` : ''}<div id="fpan"></div>${kbPart(x)}</div>
   <div class="fline"><span class="fb" id="sfb" aria-live="polite">&nbsp;</span>${x.les ? '<span class="btns lbtns" id="lesBtns"></span>' : ''}${x.scored && !x.les && (m === 'notes' || m === 'recall') ? '<span id="fhint"></span>' : ''}${x.pedal ? PED_FOOT : ''}<span class="btns" id="sumBtns"></span>${x.rt ? '<span class="rtbeats" id="rtbeats" aria-hidden="true" hidden></span>' : ''}<button class="btn sm" data-go="connect" id="noPiano"${x.kbCan ? ' hidden' : ''}>Connect the piano</button><span class="tries num" id="sst"></span>${m === 'rhythm' || perf ? `<button class="tlink det rsshow" data-act="rshide" hidden id="rsShow" aria-expanded="false">Details${RIGHT}</button>` : '<button class="tlink det rsshow" data-act="rshide" hidden id="rsShow" aria-expanded="false">Details${RIGHT}</button>'}</div>
   <div class="dock ctl" id="ctl">${dock}</div>
   <aside class="rsheet min" id="rsheet" aria-label="This try"><div class="fshead"><h2>This try</h2><button class="ib rshide" data-act="rshide" aria-label="Close">${CROSS}</button></div><div class="fsbody"><div id="sres"></div><div id="snext"></div>${m === 'rhythm' ? LEGEND : ''}<button class="btn sm" data-act="fsetup" data-v="progress">Progress</button></div></aside>
   ${x.guide ? '' : rangePlate({ P, s, bs, words: x.words, open: !!S.frange })}
   ${setup}
   <div class="fdim" data-act="fclose"></div>
  </div>`;
}
