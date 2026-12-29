// The Flow screen (stages F3, F4, F6): layout, the line of words and the result of a pass. Pure string builders, no DOM.
//   flowFrame(a)     the whole screen; the same ids as the other song layouts, so the painters do not care
//   flowLine(m)      the words under the staff, HTML; after a pass they are the result (flowSay)
//   flowResult(m)    the numbers of the result under the words, HTML ('' while there is nothing to show)
//   flowSum(res)     { title, good, notes, cut, sub, nums (on the screen), more (the rest, in Details) } of a result, plain text
//   flowRibbon(r)    the moves to the next note (staffview.js o.ribbon): the word and the tap under the notes
//   flowArcs(r)      the arcs over the bar lines (staffview.js o.arcs): green = no wait, red and broken = he waited
//   flowNextBtn(m)   the copper button of the dock: the one recommendation
//   flowNext(res, o) the one recommendation: { k, tip, label?, go? } (go: { from, to, strict })
//   flowSheet(m)     the panel of a tapped piece, of Details, of Tempo or of Guide ('' = none)
// m = flowModel (js/app/flowmode.js): { live, wait, loop, res, show, note, recall, empty, from, to, hands, sel, hist,
//     cmp (Compare is open: { what, span, more, out, part }), playing, piano (one is connected), own, tgt (bpm), sure,
//     guided, and then: run (the click goes on: { cin, piano, waiting }, null), tempo { bpm, own, start, saved },
//     guide (flowguide.js GUIDE_DEF), lat { ms, guess }, canPiano, clickPiano }
// res = { r (analyse), errs, from, to (bar indices), bar, end, mode, bars (song.js bars), next, hands, keys, ped (the pass as
//         it was played, for Compare), t? (a stored try: its time) }
import { PED_BTN, PED_FOOT } from './pedalview.js';
import * as FR from './frameview.js';
import * as E from './engine/index.js';
import { trainDock, trainLine, trainMeta, trainNext, trainOptions } from './flowtrainview.js';
import { finishRow } from './lessonview.js';
import { ICON } from './frameparts.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HAND = { R: 'right hand', L: 'left hand', B: 'both hands' };
const pct = (x) => Math.round(x * 100) + ' %';
const sec = (ms) => (Math.max(100, ms) / 1000).toFixed(1) + ' s';
const and = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
const s = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);

export const FLOW_LINE = 'Flow: play at your own tempo, start at any bar, go back when you like. Nothing waits and nothing stops you; what went well and where you waited is shown after the pass.';
export const flowMeta = (m) => m.tr ? trainMeta(m.tr) : HAND[m.hands] + (m.recall ? ' · from memory' : ' · notes on the sheet') + (m.guided ? ' · ' + m.tempo.bpm + ' bpm' : '');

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
  const g = res.guide; // Guided: judged against the click
  const tempo = g ? (g.to !== g.from ? `the click went from ${g.from} to ${g.to} bpm` : 'the click was ' + g.bpm + ' bpm') : sure && r.bpm ? 'your own tempo is ' + Math.round(r.bpm) + ' bpm' : '';
  const off = g && sure && !p.n && !n.backs && n.beatOff != null && Math.abs(n.beatOff) > Math.max(80, 9000 / g.bpm) ? n.beatOff : 0;
  const back = n.backs ? 'ou went back ' + (n.backs === 1 ? 'once' : n.backs + ' times') : '';
  let title;
  const all = n.lines[1] > 1 && n.lines[0] === 0;
  if (!p.n) title = !sure ? 'Pass saved' : 'No waits' + (n.backs ? ', but y' + back : n.rhythm < 0.9 ? ', the rhythm is uneven' : wrong || n.extra ? '' : ', all in time');
  else if (all && !p.inside.length) title = 'You wait before every new bar';
  else {
    const at = (l, w) => (l.length ? w + ' ' + (l.length === 1 ? 'bar ' : 'bars ') + and(l.length > 4 ? [...l.slice(0, 3), l.length - 3 + ' more'] : l) : '');
    title = 'You wait ' + and([at(p.before, 'before'), at(p.inside, 'in')].filter(Boolean));
  }
  const cut = res.end ? (res.bar + 1 < res.to ? 'You stopped in bar ' + (res.bar + 1) + '. ' : 'You stopped before the end. ') : '';
  const sub = cut + notes + (tempo ? (/^All/.test(notes) ? ' and ' : ', ') + tempo : '') + '.'
    + (p.n ? ` About ${sec(p.each)} is lost ${p.n === 1 ? 'there' : 'each time'}.` : '')
    + (off ? ` You play about ${Math.round(Math.abs(off) / 10) * 10} ms ${off > 0 ? 'behind' : 'ahead of'} the click.` : '')
    + (back && (p.n || !sure) ? ` Y${back}.` : '')
    + (sure ? '' : ' Too short to measure the rhythm.');
  const nums = [], more = [];
  if (n.notes != null) nums.push([pct(n.notes), 'right notes']);
  if (sure && n.rhythm != null) nums.push([pct(n.rhythm), 'in time']);
  if (sure && n.lines[1]) nums.push([n.lines[0] + ' of ' + n.lines[1], n.lines[1] === 1 ? 'bar line without a wait' : 'bar lines without a wait']);
  if (g) nums.push([String(g.bpm), 'bpm, the click']);
  else if (sure && r.bpm) nums.push([String(Math.round(r.bpm)), 'your bpm']);
  if (sure && n.cont != null) more.push(['No stopping', pct(n.cont)]);
  return { title, good: !p.n && sure && n.rhythm >= 0.9 && !n.backs && !wrong && !n.extra, bad: !!p.n, notes, cut, sub, nums, more };
}

// The result in one line, as the mockup has it: what matters most in colour, the notes, what to do about it
export function flowSay(res) {
  const q = flowSum(res), x = res.next;
  return `${res.t ? `A try of ${esc(when(res.t))}. ` : ''}<span class="${q.bad ? 'neg' : q.good ? 'pos' : 'say'}">${esc(q.title)}.</span> ${esc(q.cut + q.notes)}.${x && x.tip ? ' ' + esc(x.tip) : ''}`;
}

export function flowLine(m) {
  const b = (t, x = '') => `<b class="hi">${t}</b>${x ? ' ' + x : ''}`;
  if (m.tr) return trainLine(m);
  if (m.empty) return 'No ' + HAND[m.hands] + ' notes in these bars.';
  if (m.sit) return m.live ? b('Playing.', 'The sheet follows your hands.') : m.note ? esc(m.note) : b('Start on the first note.', 'Nothing waits and nothing stops you.');
  if (m.guided && m.run) {
    if (m.run.waiting) return b('The piano is clicking.', 'Come in on any click: your first note sets the line.');
    if (m.run.cin) return b('Count-in.', 'Come in on the next ONE.');
    if (m.run.over) return b('Playing.', 'The click has reached the end. Play your last notes.');
    return b('Playing.', (m.run.adapt ? `${m.run.bpm} bpm. The click follows a gradual change. ` : 'The click goes on. ') + 'Lose a beat and just come in again.');
  }
  if (m.live) return b('Playing.', 'The sheet follows your hands.');
  if (m.cmp) return cmpLine(m);
  if (m.hearing) return b('Listen.', 'The written notes, as they should sound.');
  if (m.wait === 'go') return b('Go.', 'It starts with your first note, at any bar.');
  if (m.note) return esc(m.note);
  if (m.res && m.show) return flowSay(m.res);
  if (m.guided) {
    const fol = m.tcfg.mode === 'adaptive' && !(m.clickPiano && m.guide.click);
    return `${m.clickPiano && m.guide.click ? 'The piano clicks. Come in on any click.' : m.guide.cin === 2 ? 'Two bars of clicks, then you.' : 'One bar of clicks, then you.'} ${fol ? 'The click follows a gradual change, not your pauses.' : 'The click never waits.'}`;
  }
  if (m.wait === 'after' && m.res) {
    if (m.loop) return b(esc(flowSum(m.res).title) + '.', 'The next pass starts when you play.');
    return AGAIN;
  }
  return FREE;
}
export const FREE = 'Play when you want, at your own speed. Nothing stops you.', AGAIN = 'Play the first notes to go again. To start at another bar, press Play again.';

const when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/* ---------- the ribbon (F4) ---------- */
// One piece per move to the next note, the latest pass over each note (he may have gone back). A short try ('low') shows
// its pauses only: it is too short to call anything else.
export function flowRibbon(r) {
  const by = new Map();
  r.gaps.forEach((g, i) => {
    const kind = r.conf === 'low' && !halted(g) ? 'gray' : g.kind;
    by.set(g.to, { i, from: g.from, to: g.to, kind, label: halted(g) ? '+' + sec(g.ex) : kind === 'late' || kind === 'early' ? kind : '' });
  });
  return [...by.values()].map((q) => ({ ...q, arc: halted(q) && !!r.gaps[q.i].line && r.gaps[q.i].bar > r.gaps[q.i].fromBar })).sort((a, b) => (halted(a) ? 1 : 0) - (halted(b) ? 1 : 0) || a.to - b.to); // pauses on top
}

// One arc per bar line he crossed, the latest crossing; a crossing that was not measured has none
export function flowArcs(r, tap = true) {
  const by = new Map();
  r.gaps.forEach((g, i) => { if (g.line && g.bar > g.fromBar) by.set(g.to, { from: g.from, to: g.to, s: halted(g) ? 'stop' : g.kind === 'gray' || r.conf === 'low' ? '' : 'ok', t: halted(g) ? sec(g.ex) : '', ...(tap ? { i } : {}) }); });
  return [...by.values()].filter((a) => a.s);
}
// One join he works on: what is wanted (copper), then what the last try of it was (its analysis r, null = none yet)
export function joinArc(spot, r = null) {
  const g = r && r.gaps.findLast((q) => Math.abs(q.to - spot.at) < 1e-6);
  return [{ from: g ? g.from : spot.prev, to: spot.at, s: !g || g.kind === 'gray' ? 'want' : halted(g) ? 'stop' : 'ok', t: g && halted(g) ? sec(g.ex) : '' }];
}

/* ---------- the one recommendation ---------- */
// goodRuns = clean, even tries in a row (this one too); habitual = beats where a pause keeps coming back; nBars = the
// song's length in bars; known(bar index) = he has the notes of that bar: a longer part never runs into bars he has not learned
export function flowNext(res, { goodRuns = 0, habitual = null, nBars = 0, offer = null, known = () => true } = {}) {
  const { r, from, to } = res, rec = E.recommend(r, { goodRuns, habitual });
  if (!rec) return null;
  // Guided (F7): the tempo step from his last runs. A slower click never stands in for the notes or a pause at a bar line.
  let x = rec;
  if (res.guide) {
    if (offer && offer.kind === 'down' && !(rec.k === 'notes' || (rec.k === 'pause' && rec.line))) return { k: 'slower', tip: `Two tries in a row broke off the beat: take the click a little slower.`, label: `Try ${offer.to} bpm`, bpm: offer.to };
    if (offer && offer.kind === 'up' && (rec.k === 'tempo' || rec.k === 'longer')) return { k: 'faster', tip: `Three clean tries at ${res.guide.set} bpm: take it faster.`, label: `Try ${offer.to} bpm`, bpm: offer.to };
    if (rec.k === 'tempo') x = { k: 'longer' };
  }
  if (x.k === 'notes') return { k: x.k, tip: 'Get the notes of these bars first.', label: 'Practice these bars', go: { from, to, strict: true } };
  if (x.k === 'pause') {
    if (x.line && x.to > x.from) return { k: x.k, tip: `Look at the next chord before bar ${x.from + 1} ends.`, label: `Fix ${x.from + 1} into ${x.to + 1}`, go: { from: x.from, to: x.to + 1, at: x.beat } };
    return { k: x.k, tip: `Play bar ${x.to + 1} on its own until it flows.`, label: `Fix bar ${x.to + 1}`, go: { from: x.to, to: x.to + 1, at: x.beat } };
  }
  if (x.k === 'rhythm') return { k: x.k, tip: 'Play it again a little slower, and give long notes their full time.' };
  if (x.k === 'hands') return { k: x.k, tip: x.ms > 0 ? 'Your left hand comes a little late. Think of both hands landing together.' : 'Your right hand comes a little late. Think of both hands landing together.' };
  const now = res.guide ? res.guide.bpm : r.bpm;
  if (x.k === 'tempo') return { k: x.k, tip: `${goodRuns} even tries in a row. Try it about 5 bpm faster${now ? ', near ' + Math.round(now + 5) : ''}.` };
  const more = Math.max(2, to - from);
  let a = from, b = to;
  while (b < nBars && b - to < more && known(b)) b++;
  if (b === to) while (a > 0 && from - a < more && known(a - 1)) a--; // nothing known after it: join it to what comes before
  return b > to || a < from ? { k: x.k, tip: 'Now a longer part.', label: `Play bars ${a + 1}–${b}`, go: { from: a, to: b } } : { k: x.k, tip: 'Play it again another day to keep it.' };
}

/* ---------- Compare (F5) ---------- */
const WHAT = [['mine', 'Mine'], ['own', 'Correct'], ['tgt', 'At target'], ['both', 'Both in turn']];

// The words under the staff: what sounds, and how to hear the difference
function cmpLine(m) {
  const c = m.cmp, r = m.res.r, g = c.span != null ? r.gaps[c.span] : null;
  const here = g ? gapName(g, m.res.bars) + ': ' : '';
  const own = m.res.guide ? `the click’s tempo, ${m.own} bpm` : m.sure ? `your tempo, ${m.own} bpm` : `${m.own} bpm, the tempo set for the song`;
  const [name, what] = {
    mine: ['My playing', 'exactly as recorded, waits and all'],
    own: ['Correct', `at ${own}, without waits`],
    tgt: [`Correct, ${m.tgt} bpm`, 'the tempo of the song'],
    both: m.playing && c.part != null ? (c.part ? ['Now: correct', `at ${own}`] : ['Now: yours', 'as you played it']) : ['Mine, then correct', 'the same notes, one after the other'],
    over: ['Together', `yours${m.piano && c.out !== 'phone' ? ' on the piano' : ''}, the correct one soft on the phone. Hear it go ahead where you wait`],
  }[c.what];
  return `<b class="hi">${esc(here + name)}.</b> ${esc(what[0].toUpperCase() + what.slice(1))}.`;
}

function cmpBar(m) {
  const c = m.cmp, btn = (act, v, t, on) => `<button data-act="flow" data-v="${act}${v ? ':' + v : ''}" aria-pressed="${on}">${t}</button>`;
  const more = c.more ? `<div class="flcmpmore"><div class="seg">${btn('what', 'over', 'Together', c.what === 'over')}</div>${m.piano ? `<span class="meta">Sound</span><div class="seg">${btn('out', 'piano', 'Piano', c.out !== 'phone')}${btn('out', 'phone', 'Phone', c.out === 'phone')}</div>` : ''}</div>` : '';
  const whole = c.span != null ? '<button class="btn sm ghost" data-act="flow" data-v="whole">Whole pass</button>' : '';
  return `<div class="flcmpbar"><div class="seg" role="group" aria-label="What to hear">${WHAT.map(([k, t]) => btn('what', k, t, c.what === k)).join('')}</div>${whole}</div>${more}`;
}

export function flowResult(m) {
  if (m.tr || m.live || !m.show || !m.res) return ''; // One join says it all in its line
  if (m.cmp) return cmpBar(m);
  // optional pedal practice (0.90.0): Pedal | Timing over the numbers, the count among the numbers of both
  const q = flowSum(m.res), ped = m.pedal, det = `<button class="tlink" data-act="flow" data-v="more" aria-expanded="${m.sel === 'more'}">Details${ICON.right}</button>`;
  const nums = `<div class="stat">${[...q.nums, ...(ped && ped.count ? [ped.count] : [])].map(([v, l]) => `<div><b class="num">${v}</b><span>${l}</span></div>`).join('')}<i class="sp"></i>${det}</div>`;
  if (ped && ped.view === 'pedal') return `${ped.used ? ped.keys : `<div class="flkey">${ped.seg}</div>`}${ped.card}${nums}`;
  return `${ped ? `<div class="flkey">${ped.seg}</div>` : ''}${nums}`;
}

// The copper button: what the result says to do next. '' = nothing but Play again
export function flowNextBtn(m) {
  if (m.tr) return trainNext(m);
  const x = m.res && m.res.next;
  return m.live || !m.show || m.cmp || !x || !x.label ? '' : `<button class="btn pri" data-act="flow" data-v="rec">${x.label}</button>`;
}

/* ---------- the panel: one tapped move, or Details ---------- */
// "Bar 17 into 18", or "Bar 18, beat 2" / "Bar 18, the “and” after beat 2"
export function gapName(g, bars) {
  if (g.line && g.bar > g.fromBar) return `Bar ${g.fromBar + 1} into ${g.bar + 1}`;
  const B = bars[g.bar], at = (g.to - B.t) / E.beatLen(B), n = Math.floor(at + 1e-3) + 1, rest = at - (n - 1);
  return `Bar ${g.bar + 1}, ` + (rest < 0.05 ? 'beat ' + n : Math.abs(rest - 0.5) < 0.05 ? 'the “and” after beat ' + n : 'after beat ' + n);
}

const ms = (x) => Math.round(x) + ' ms';
const dl = (rows) => `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
const head = (t) => `<div class="flsh"><h2>${esc(t)}</h2><button class="ib" data-act="flow" data-v="close" aria-label="Close">${ICON.x}</button></div>`;

function words(g, r) {
  if (halted(g)) return `You waited about ${sec(g.ex)} before the next ${g.line ? 'bar' : 'note'}.` + (g.search ? ' A wrong key came first: you were looking for the notes.' : ' The next hand position came late: look at it a little earlier.');
  if (g.kind === 'gray' || r.conf === 'low') return 'Not measured here: a missed note, the letters shown, or too few notes to compare.';
  if (g.kind === 'late') return 'A little late. This is not a wait.';
  if (g.kind === 'early') return 'A little early.';
  return 'In time.';
}

// hist: the last tries over this bar line, oldest first [[extra ms, halted], ...]; null = not read yet
function tries(hist) {
  if (hist == null) return '<p class="meta">Reading your earlier tries…</p>';
  if (hist.length < 2) return '';
  const n = hist.filter((x) => x[1]).length;
  return `<p class="meta">Your last ${hist.length} tries: ${n ? n + ' with a wait here' : 'no wait here'}</p><div class="fltries">${hist.map(([ex, h]) => `<span class="${h ? 'p' : 'o'}">${h ? '+' + sec(ex) : '✓'}</span>`).join('')}</div>`;
}

function gapSheet(m) {
  const { res } = m, r = res.r, g = r.gaps[m.sel];
  if (!g) return '';
  const line = g.line && g.bar > g.fromBar, sure = r.conf !== 'low' && g.kind !== 'gray';
  const go = halted(g) || (sure && g.kind !== 'ok') ? `<button class="btn pri" data-act="flow" data-v="gp">${line ? `Fix ${g.fromBar + 1} into ${g.bar + 1}` : `Fix bar ${g.bar + 1}`}</button>` : '';
  const tech = dl([
    ['Written distance', (Math.round(g.db * 100) / 100) + (g.db === 1 ? ' beat' : ' beats')],
    ['Expected at your tempo', ms(g.exp)], ['Played', ms(g.dt)],
    ['Extra', (g.ex > 0 ? '+' : '') + ms(g.ex)],
    ['Silence before the next key', g.gap == null ? 'unknown' : g.gap > 0 ? ms(g.gap) : 'none'],
    ...(g.unmoved ? [['A key held too long', 'yes']] : []), ...(g.short ? [['A key let go early', 'yes']] : []), ...(g.pedal ? [['Pedal held over it', 'yes']] : []),
  ]);
  return `${head(gapName(g, res.bars))}<p>${esc(words(g, r))}</p>${line && res.stored ? tries(m.hist) : ''}<div class="flacts">${go}${res.keys && res.keys.length && E.gapSpan(r, m.sel) ? '<button class="btn" data-act="flow" data-v="listen">Listen</button><button class="btn" data-act="flow" data-v="compare">Compare</button>' : ''}</div><details><summary>Technical</summary>${tech}<p class="meta">The silence alone is not a mistake: a short, detached note played on time stays green.</p></details>`;
}

// The longest run of bars without a pause (a gap that was not measured breaks it)
function longest(r) {
  let from = null, long = 0;
  for (const g of r.gaps) {
    if (g.kind === 'gray' || halted(g)) { from = null; continue; }
    if (from == null) from = g.fromBar;
    long = Math.max(long, g.bar - from + 1);
  }
  return long;
}

function moreSheet(m) {
  const { r } = m.res, n = r.n, sure = r.conf !== 'low', long = longest(r);
  const drift = n.drift == null ? '' : Math.abs(n.drift) < 0.05 ? 'Steady' : (n.drift > 0 ? 'Sped up ' : 'Slowed down ') + Math.round(Math.abs(n.drift) * 100) + ' %';
  const q = flowSum(m.res), at = new Map();
  r.gaps.forEach((g, i) => { if ((g.line && g.bar > g.fromBar) || halted(g)) at.set(g.to, [g, i]); }); // the latest crossing of each place
  const rows = [...at.values()].sort((a, b) => a[0].to - b[0].to).map(([g, i]) => { const h = halted(g), no = !h && (g.kind === 'gray' || !sure); return `<button class="prow2" data-act="flow" data-v="gap:${i}"><span class="no ${h ? 'noc' : no ? '' : 'okc'}">${no ? '' : h ? ICON.x : ICON.ok}</span><span class="g"><span class="t">${gapName(g, m.res.bars)}</span></span><span class="num meta">${h ? 'waited ' + sec(g.ex) : no ? 'not measured' : 'no wait'}</span></button>`; }).join('');
  const row = (t, sub, v) => `<div class="prow2"><span class="g"><span class="t">${t}</span>${sub ? `<span class="meta">${sub}</span>` : ''}</span><span class="num">${v}</span></div>`;
  const sech = (t) => `<div class="sech"><h2>${t}</h2></div>`;
  const hand = `${sure && n.sync != null ? row('Hands together', n.syncMs ? `${n.syncMs > 0 ? 'Left' : 'Right'} hand ${ms(Math.abs(n.syncMs))} later` : '', pct(n.sync)) : ''}${m.res.guide ? row('The click', m.res.guide.to !== m.res.guide.from ? `From ${m.res.guide.from} to ${m.res.guide.to} bpm` : 'One tempo', m.res.guide.bpm + ' bpm') : ''}${sure && r.bpm ? row('Your tempo', drift, Math.round(r.bpm) + ' bpm') : ''}`;
  const keys = (m.res.keys || []).length;
  const main = [
    ...q.more,
    ['Waits', n.pauses ? n.pauses + ', ' + sec(r.gaps.filter(halted).reduce((a, g) => a + g.ex, 0)) + ' in total' : 'none'],
    ...(n.backs ? [['Went back', n.backs === 1 ? 'once' : n.backs + ' times']] : []),
    ...(sure && long ? [['Longest part without a wait', s(long, 'bar')]] : []),
  ];
  const count = (k) => r.gaps.filter((g) => g.kind === k).length;
  const tech = dl([
    ['Notes right', `${n.right} of ${n.total}${n.extra ? ', ' + s(n.extra, 'extra key') : ''}`],
    ['Moves in time', count('ok')], ['A little late / early', count('late') + ' / ' + count('early')], ['Not measured', count('gray')],
    ...(n.chords ? [['Chords struck unevenly', `${n.looseChords} of ${n.chords}`]] : []),
    ['Keys held too long', n.held], ['Keys let go early', n.short],
    ['How sure', r.conf === 'good' ? 'good' : r.conf === 'fair' ? 'fair' : 'too short'],
  ]);
  return `${head('This pass')}<p>${esc(q.sub)}</p>${rows ? sech('Bar lines') + rows : ''}${hand ? sech('Hands') + hand : ''}${keys ? `${sech('This pass against another')}<div class="btns"><button class="btn" data-act="flow" data-v="hearme">Hear this pass</button><button class="btn" data-act="flow" data-v="cmp" id="flCmp">Compare</button></div>` : ''}${sech('In numbers')}${dl(main)}<p class="meta">On the notes: green is right, red was missed. The arc over a bar line is green without a wait, red and broken where you waited. “In time” looks only at notes between waits, so a wait is counted once, under “No stopping”.</p><details><summary>Technical</summary>${tech}</details>`;
}

/* ---------- Tempo and Guide (F6) ---------- */
const act = (v, t, cls = 'btn', extra = '') => `<button class="${cls}" data-act="flow" data-v="${v}"${extra}>${t}</button>`;
const row = (t, x) => `<div class="flrow"><span>${t}</span>${x}</div>`;
const sw = (v, on, label, off = false) => act(v, '', 'sw', ` role="switch" aria-checked="${!!on}" aria-label="${label}"${off ? ' disabled' : ''}`);
const tog = (k, t, on, off = false) => row(t, sw('gs:' + k, on, t, off));
const seg = (name, list, cur, off = false) => `<div class="seg">${list.map(([v, t]) => act(name + ':' + v, t, '', ` aria-pressed="${String(v) === String(cur)}"${off ? ' disabled' : ''}`)).join('')}</div>`;

function tempoSheet(m) {
  const { tempo, lat, tcfg: t } = m, piano = m.clickPiano && m.guide.click;
  const step = (d, t) => act('bpm:' + d, t, 'btn sq', ` aria-label="${d < 0 ? -d + ' bpm slower' : d + ' bpm faster'}"`);
  const set = (v, t, sub) => `<div class="flrow"><span>${t}<span class="meta">${sub}</span></span>${act('bpm:' + v, 'Set')}</div>`;
  return `${head('Tempo')}<div class="flbpm">${step(-5, '−5')}${step(-1, '−')}<b class="num" id="flBpm">${tempo.bpm}</b><span class="meta">bpm</span>${step(1, '+')}${step(5, '+5')}</div>
  ${tempo.saved && tempo.saved !== tempo.start ? set('start', 'Suggested: ' + tempo.start + ' bpm', tempo.own ? 'A bit under your own tempo' : 'A comfortable start') : ''}
  ${tempo.own && tempo.own !== tempo.bpm ? set('own', 'My tempo: ' + tempo.own + ' bpm', 'From your recent tries') : ''}
  ${row('Beat', seg('tm', [['fixed', 'Fixed'], ['adaptive', 'Adaptive']], piano ? 'fixed' : t.mode, piano))}
  <p class="meta">${piano ? 'The piano’s own click stays at one tempo. For an adaptive beat, click from the phone (⋯, Click and count, More).' : t.mode === 'fixed' ? 'Fixed: the click never changes and never waits for you.' : 'Adaptive changes at a bar line, by at most 4 %. A pause does not slow it down.'}</p>
  <details><summary>More</summary>${row('Suggest a new tempo', sw('sug', t.suggest, 'Suggest a new tempo'))}${row('Raise it without asking', sw('raise', t.raise && t.suggest, 'Raise it without asking', !t.suggest))}
  ${row('How strict', seg('tol', [['easy', 'Easy'], ['normal', 'Normal'], ['strict', 'Strict']], t.tol))}<p class="meta">How close “in time” is, in Free Flow too. Pauses count the same.</p>
  <div class="flrow"><span>Sound delay<span class="meta">${lat.ms} ms${lat.guess ? ', a guess' : ''}</span></span><button class="btn" data-act="sg" data-x="cal">Calibrate</button></div></details>`;
}

function guideSheet(m) {
  const G = m.guide, piano = m.clickPiano && G.click;
  return `${head('Guide')}${tog('click', 'Click', G.click)}${tog('accent', 'Accent on ONE', G.accent, piano)}${tog('eighth', 'Eighth notes', G.eighth, piano)}${tog('voice', 'Count aloud', G.voice, piano)}${tog('piano', 'Soft piano guide', G.piano)}
  ${G.piano ? row('It plays', seg('hand', [['R', 'Right'], ['L', 'Left'], ['B', 'Both']], G.hand)) + row('How loud', seg('vol', [[0.25, 'Quiet'], [0.4, 'Soft'], [0.7, 'Loud']], G.vol)) : ''}
  <details><summary>More</summary>${row('Count-in', seg('cin', [[1, '1 bar'], [2, '2 bars']], G.cin, piano))}${tog('beats', 'Beat on the sheet', G.beats)}${m.canPiano ? row('Click from', seg('src', [['phone', 'Phone'], ['piano', 'Piano']], m.clickPiano ? 'piano' : 'phone')) : ''}${piano ? '<p class="meta">The piano’s own click gives the beats only: accent, eighths, counting and count-in need the phone’s click.</p>' : ''}</details>`;
}

export function flowSheet(m) {
  if (m.live || m.cmp || m.tr || m.sel == null) return '';
  if (m.sel === 'tempo' || m.sel === 'guide') return !m.guided ? '' : m.sel === 'tempo' ? tempoSheet(m) : guideSheet(m);
  if (!m.show || !m.res) return '';
  return m.sel === 'more' ? moreSheet(m) : gapSheet(m);
}

// a: what vSong gives ({ S, s, c, x, bs, handSeg, lh, guided, trans, sit }). The header, the row and the plates are the song
// screen's (frameview.js); the dock and the result are Flow's.
export function flowFrame(a) {
  // sit = a Flow step of Start Learning (stage F10): the sitting card above the sheet; no Options, tabs or Loop
  // (0.104.0: the lesson's header stands above; ⋯ This step has the notes' switches and what the sitting can change)
  const { S, s: song, c, x, bs, handSeg, lh, guided = false, trans = false, sit = false } = a, open = !!S.fsetup;
  const kind = `<div class="seg" id="flMode" role="group" aria-label="Free or with a click">${[['free', 'Free'], ['guided', 'With click'], ['trans', 'One join']].map(([v, t]) => `<button data-act="flow" data-v="mode:${v}" aria-pressed="${v === (trans ? 'trans' : guided ? 'guided' : 'free')}">${t}</button>`).join('')}</div>`;
  const box = (t, h) => `<section class="fsec"><p class="cap">${t}</p>${h}</section>`;
  const line = (l, x2, on, sub = '') => FR.NOTELINE(l, `<button class="sw" role="switch" aria-checked="${!!on}" data-act="sg" data-x="${x2}" aria-label="${l}"></button>`, sub);
  const setup = FR.plate('fsetup', 'right', sit ? 'This step' : 'Options', 'fsetup', open, `${sit ? FR.stepPlate(x, handSeg) : ''}${x.gl ? `<div class="btns"><button class="btn gltop" data-act="gd" data-x="open" data-v="${esc(song.id)}">Start lesson</button></div>` : ''}
    <div id="fhint"></div>
    ${guided && !sit ? box('Click', FR.goRow('data-act="flow" data-v="sheet:guide" id="flGuide"', 'Click and count', 'Accent, eighths, counting aloud, a soft piano to play with')) : ''}${trans ? box('This join', trainOptions()) : ''}
    ${box('Notes', `${sit ? '' : FR.NOTELINE('From memory', `<button class="sw" role="switch" aria-checked="${c.mode === 'recall'}" data-act="song-mode" data-v="${c.mode === 'recall' ? 'notes' : 'recall'}" id="shMemory" aria-label="From memory"></button>`, 'The notes appear as you play them')}${line('Fingers', 'fingers', c.fingers !== false, 'Tap a number or a note to change the finger')}${line('Line names G4, C4, F3', 'guides', c.guides !== false)}${line('Piano on the screen', 'kb', !x.kbOff)}${sit || x.pedal == null || trans ? '' : line('Pedal marks', 'pedal', x.pedal, 'Shown under the notes, never graded')}<button class="frow" data-act="sg" data-x="howto" id="howBtn"><span class="g">How to read this</span></button>`)}
    ${sit ? '' : box('Tries', FR.goRow('data-act="rec" data-x="mic" id="recRow"', 'Record this try', esc(x.recLine || '')))}
    ${lh ? box('Left hand', lh) : ''}
    ${box('Progress', `<p class="meta">${FLOW_LINE}</p><div id="satw"></div><div id="ppw"></div><div id="fprog"></div>`)}${sit ? finishRow() : ''}`);
  const eyeBar = `<span id="eyebar">${FR.lettersBtn(x.letters)}</span>`;
  return `${sit ? '' : FR.frameHead(song.title, FR.songTabs('flow'), open, true)}
  <div class="scroll songsc frame flow${sit ? ' sit inles' : ''}${x.kbOff ? '' : ' kbon'}">
   ${sit ? '<div id="ladc"></div>' : FR.subRow(handSeg, kind)}
   <div class="fstage tlw" id="fstage">${trans ? '<div class="fltr" id="fltr" hidden></div><div class="fltrh" id="fltrh" hidden></div>' : ''}${guided || trans ? '<div class="flcount" id="flcount" aria-hidden="true"></div>' : ''}<div class="chln" id="chln" hidden></div><div class="tlbox" id="tl"></div><div id="fpan"></div>${FR.kbPart(x)}</div>
   <div class="flsheet" id="flsheet" role="dialog" aria-label="Timing details" hidden></div>
   <div class="fline"><span class="fb" id="sfb" aria-live="polite">&nbsp;</span>${sit ? '<span class="btns lbtns" id="lesBtns"></span>' : ''}${x.pedal && !sit && !trans ? PED_FOOT : ''}<span class="btns" id="sumBtns"></span><button class="btn sm" data-go="connect" id="noPiano"${x.kbCan ? ' hidden' : ''}>Connect the piano</button><span class="tries num" id="sst"></span></div>
   <div class="flres" id="sres"></div><div id="snext" hidden></div>
   <div class="dock ctl" id="ctl">${trans ? trainDock(eyeBar) : sit ? `<button class="btn" data-act="gd" data-x="flisten" id="gflisten">Listen</button>${eyeBar}<span class="sp"></span><span id="nxd"></span><button class="btn pri" data-act="flow" data-v="go" id="runBtn">Play</button>` : `<button class="btn" data-act="flow" data-v="ref" id="flListen">Listen</button><button class="btn" data-act="flow" data-v="loop" id="flLoop" aria-pressed="false">Loop</button>${guided ? '<span class="stepper" id="flStep"><button data-act="flow" data-v="bpm:-1" aria-label="1 bpm slower">−</button><button class="v num" data-act="flow" data-v="sheet:tempo" id="flTempo" title="Tempo of the click">Tempo</button><button data-act="flow" data-v="bpm:1" aria-label="1 bpm faster">+</button></span>' : ''}${x.pedal ? PED_BTN : ''}${eyeBar}<button class="btn" data-act="flow" data-v="cmpmore" id="flMore" aria-expanded="false" hidden>More</button><span class="sp"></span><button class="btn" data-act="flow" data-v="cmpoff" id="flBack" hidden>Back</button><button class="btn pri" data-act="flow" data-v="go" id="runBtn">Play</button><span id="nxd"></span>`}</div>
   ${sit ? '' : FR.rangePlate({ P: S.sp, s: song, bs, words: x.words, open: !!S.frange })}
   ${setup}
   <div class="fdim" data-act="fclose"></div>
  </div>`;
}
