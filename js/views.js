// HTML for every screen. Pure string builders: take state in, return markup. No DOM access, no side effects.
import * as E from './engine/index.js';
import * as DV from './drillviews.js';
import * as RV from './rcview.js';
import * as HV from './harmonyview.js';
import * as KV from './keysview.js';
import * as SRV from './sreadview.js';
import * as BK from './backup.js';

export const APP_VERSION = '0.100.1';
export const KIND_LABEL = { feel: 'Notes by feel', note: 'Notes', interval: 'Intervals', chord: 'Chords', build: 'Build a chord', weak: 'Weak points', mix: 'Mixed drills', again: 'Repeat of missed', read: 'Read notes', staff: 'Play from the staff', keys: 'Keyboard step by step', pat: 'Rhythm pattern', shift: 'Shifts', readp: 'Read notes on the piano', check: 'Notes · 1 min check' };
const I = {
  home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  practice: '<path d="M5 6h14M5 12h14M5 18h9"/>',
  play: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M8 5.5v7M12 5.5v13M16 5.5v7"/>',
  chart: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  gear: '<circle cx="12" cy="12" r="3.3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
};
const ic = (n) => `<svg viewBox="0 0 24 24">${I[n]}</svg>`;
export const NAV = [['home', 'Today', 'home'], ['songs', 'Songs', 'music'], ['practice', 'Drills', 'practice'], ['play', 'Free play', 'play'], ['progress', 'Progress', 'chart'], ['settings', 'Settings', 'gear']];
export const NAV_OF = { home: 'home', path: 'home', connect: 'home', train: 'home', summary: 'home', lessons: 'home', warmups: 'home', lesdone: 'home', sesdone: 'home', skills: 'home', history: 'home', read: 'practice', readdone: 'practice', feel: 'practice', feeldone: 'practice', rhy: 'practice', rhydone: 'practice', shift: 'practice', shiftdone: 'practice', readp: 'practice', readpdone: 'practice', check: 'practice', checkdone: 'practice', keys: 'practice', keysdone: 'practice', practice: 'practice', hsum: 'practice', beat: 'practice', bsum: 'practice', play: 'play', progress: 'progress', settings: 'settings', songs: 'songs', song: 'songs', lhm: 'songs', recs: 'songs', recplay: 'songs', reccmp: 'songs' };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const fmt = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
const when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Controls
export const seg = (path, opts, cur) =>
  `<div class="seg">${opts.map(([v, l]) => `<button aria-pressed="${String(v) === String(cur)}" data-act="cfg" data-p="${path}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
export const sw = (path, on) => `<button class="sw" role="switch" aria-checked="${!!on}" data-act="tog" data-p="${path}"></button>`;
const row = (t, m, right) => `<div class="row"><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</div>`;
const tapRow = (act, t, m, right) => `<button class="row" ${act}><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</button>`;

export const midiOk = (m) => !!(m.inputId && m.inputs.find((i) => i.id === m.inputId && i.connected));
export const midiName = (m) => { const i = m.inputs.find((x) => x.id === m.inputId); return i ? i.name : ''; };
export const chip = (m) => `<button class="chip" data-go="connect" data-chip><span class="dot ${midiOk(m) ? '' : 'off'}"></span><span>${esc(midiOk(m) ? midiName(m) : 'No piano')}</span></button>`;
const top = (t, left, right) => `<div class="top">${left || ''}<h1>${t}</h1>${right === undefined ? '' : right}</div>`;
const topChip = (t, m, left) => top(t, left, chip(m));
const back = (to = 'home') => `<button class="btn sq" data-go="${to}" aria-label="Back">‹</button>`;

// Session strip, shown above every drill screen while a session runs: the blocks, the block clock, Next step / End,
// and a second line with what this block is and why.
const PART_TAG = E.PART_TAG;
const PART_CHIP = E.PART_CHIP;
// "Shchedryk (Carol of the Bells), bars 7–8" -> "Shchedryk lesson"
const lessonName = (t) => String(t || '').split(',')[0].split(' (')[0] + ' lesson';
const HAND_NAME = { R: 'right hand', L: 'left hand', B: 'both hands' };
// 0.40.4 (Viktor 2026-12-13 "Шапка слишком громадная"): one line by default: "6 of 7 · <block>", clock, Next / Finish,
// End; tapping "6 of 7" opens the row of all blocks (ses.showPath, this session only). In a piece lesson whose ladder card
// is on screen (o.ladc) the second line and the time-up note are left to the card (no duplicates).
export function sesStrip(ses, hands, o = {}) {
  const last = ses.block === ses.blocks.length - 1, b = ses.blocks[ses.block];
  // the hand switched on the song screen is the one the strip names; the plan's hand stays in brackets
  const r = b.run, swap = hands && r && r.type === 'song' && r.hands !== hands ? ' · now ' + HAND_NAME[hands] + ' (plan: ' + HAND_NAME[r.hands] + ')' : '';
  const total = ses.blocks.reduce((a, x) => a + x.min, 0);
  const path = ses.blocks.map((x, i) => `<span class="${i < ses.block ? 'done' : i === ses.block ? 'cur' : ''}">${esc(x.part === 'tech' ? x.title.split(' (')[0] : x.lad ? lessonName(x.title) : PART_CHIP[x.part])} · ${x.min}</span>`).join('');
  const tag = b.part === 'tech' ? (b.role || 'Technique') + ' · ' + b.track : b.lad ? lessonName(b.title) : PART_TAG[b.part];
  // over the planned minutes (0.26.0): one line says what finishes before the next block; nothing is cut off
  const warn = !ses.over || (b.lad && o.ladc) ? '' : b.lad ? 'Planned time is up: this step finishes, then From the start.' : 'Planned ' + b.min + ' min ' + (b.min === 1 ? 'is' : 'are') + ' up: this ' + (b.run && b.run.type === 'song' ? 'try' : 'round') + ' finishes, then ' + (last ? 'the lesson ends.' : 'the next step.');
  const r2 = b.lad ? (o.ladc ? (swap ? esc(swap.slice(3, 4).toUpperCase() + swap.slice(4)) : '') : `<b>${esc(lessonName(b.title))}</b> · ${esc(b.lad.L.goal + swap)}`) : `<b>${esc(b.title)}</b>${b.isNew ? '<span class="newb">New</span>' : ''} · ${esc((b.adj || b.text) + swap)} · <span class="wy">${esc(b.why2 || b.why)}</span>`;
  const kind = (ses.gen && ses.gen.kind === 'piece' ? 'Piece lesson' : 'Lesson') + ' · ≈' + total + ' min';
  return `<div class="ses2${ses.showPath ? ' popen' : ''}" data-l="${o.ladc ? 1 : 0}"><div class="r1"><button class="one" data-act="ses-path" aria-expanded="${!!ses.showPath}" title="${esc(kind)}: all steps"><span class="tag2 vh">${esc(kind)} · </span><span class="n">${ses.block + 1} of ${ses.blocks.length}</span> · ${esc(tag)}<span class="car">▾</span></button><span class="sp"></span><span class="clock${ses.over ? ' over' : ''}" id="sesT"></span><button class="btn pri${ses.over ? ' ring' : ''}" data-act="ses-next" id="sesNext">${last ? 'Finish' : 'Next step'}</button><button class="btn" data-act="ses-end">End</button></div>
   ${ses.showPath ? `<div class="r0"><span class="kind">${esc(kind)}</span><div class="path">${path}</div></div>` : ''}${r2 || warn ? `<div class="r2">${r2}${warn ? `${r2 ? ' · ' : ''}<span class="swarn">${esc(warn)}</span>` : ''}</div>` : ''}</div>`;
}
// Between two blocks: what is done, more time on the same block, what comes next and why.
const nextLine = (nx) => (nx ? `<p class="meta" style="margin:0">Next: ${esc(nx.title)} · ${nx.min} min<br><span class="wy">${esc(nx.why)}</span></p>` : '');
const nextBtns = (nx) => `<div class="btns eq"><button class="btn" data-act="ses-end">End lesson</button>${nx ? `<button class="btn pri lg" data-act="ses-cont">Next: ${esc(nx.title)}</button>` : '<button class="btn pri lg" data-act="ses-finish">Finish lesson</button>'}</div>`;
// 0.26.0: the block ended at a natural point (a round or run that ended, a lesson's From the start); Keep going stays
// in it until the next one. A piece lesson next: its ladder is listed.
export function vSesNext(ses, line) {
  const b = ses.blocks[ses.block], nx = ses.blocks[ses.block + 1];
  const name = b.lad ? lessonName(b.title) : b.title;
  const cap = ses.why === 'time' ? 'Planned ' + b.min + ' min · done · end of ' + (b.run && b.run.type === 'song' ? 'try' : 'round') : name + ' done';
  const lad = nx && nx.lad ? `<p class="meta" style="margin:0">Next: ${esc(lessonName(nx.title))} · ≈${nx.min} min · ${esc(nx.lad.L.goal.replace(/^Today: /, 'today '))}</p><ol class="ladpre">${nx.lad.L.steps.map((x) => `<li>${esc(x.title)} · ${esc(x.sub)}</li>`).join('')}</ol>` : nextLine(nx);
  const btn = nx ? (nx.lad ? 'Next: ' + lessonName(nx.title) : 'Next: ' + nx.title) : '';
  return `<p class="cap" style="margin:0">${esc(cap)}</p><div class="h2">${esc(b.lad ? b.lad.L.goal : line)}</div>${b.lad ? `<p class="meta" style="margin:0">${esc(line)}</p>` : ''}${lad}<div class="btns eq"><button class="btn" data-act="ses-more">${b.lad && b.lad.st.end ? 'Another lesson' : 'Keep going'}</button></div><div class="btns eq"><button class="btn" data-act="ses-end">End lesson</button>${nx ? `<button class="btn pri lg" data-act="ses-cont">${esc(btn)}</button>` : '<button class="btn pri lg" data-act="ses-finish">Finish lesson</button>'}</div>`;
}
// The block may close early (too easy, its series passed, six rounds of the same): its minutes go to the next block
// (bonus = that block when it can use them, nx = the block that follows).
export function vSesEarly(ses, line, left, bonus, cap, nx = bonus) {
  return `<p class="cap" style="margin:0">${esc(cap || 'Too easy · step ends early')}</p><div class="h2">${esc(line)}</div><p class="meta" style="margin:0">${bonus ? 'The ' + left + ' min left go to the next step.' : nx ? 'The next step follows.' : 'The lesson can end here.'}</p>${nextLine(nx)}<div class="btns eq"><button class="btn" data-act="ses-keep">Keep going</button></div><div class="btns eq"><button class="btn" data-act="ses-end">End lesson</button>${nx ? `<button class="btn pri lg" data-act="ses-early">Next: ${esc(nx.title)}</button>` : '<button class="btn pri lg" data-act="ses-early">Finish lesson</button>'}</div>`;
}
// Two misses in a row: step back (first option suggested), or keep as is.
export function vSesStep(opts, pick) {
  return `<p class="cap" style="margin:0">Two misses in a row</p><div class="h2">Take a step back, then go up again</div><div class="opts" id="opts">${opts.map((o, i) => `<button class="opt" role="radio" aria-checked="${i === pick}" data-act="ses-pick" data-v="${i}"><span class="rd"></span><div class="g"><div class="t">${esc(o.title)}${i === 0 ? ' <span class="meta">· suggested</span>' : ''}</div><div class="meta">${esc(o.text)}</div></div></button>`).join('')}</div><p class="meta" style="margin:0">Steps back are practice: they do not count against the skill.</p><div class="btns eq"><button class="btn" data-act="ses-keep">Keep as is</button><button class="btn pri lg" data-act="ses-step" data-v="${esc((opts[pick] || opts[0]).id)}" id="stepGo">Try this</button></div>`;
}
// Still hard after the step back: go to what this needs.
export function vSesPrereq(p) {
  return `<p class="cap" style="margin:0">Still hard after the step back</p><div class="h2">Go to what this needs: ${esc(p.title)}</div><p class="meta" style="margin:0">${esc(p.text)}</p><div class="btns eq"><button class="btn" data-act="ses-keep">Keep as is</button></div><div class="btns eq"><button class="btn" data-act="ses-skip">Skip this step</button><button class="btn pri lg" data-act="ses-prereq">Go to ${esc(p.title)}</button></div>`;
}

// The backup mark (S1, backup.js): set by the app; the sidebar shows dot + text, the bottom bar a dot on Settings.
let markFn = null;
export const setMark = (f) => { markFn = f; };
let midiNow = null; // () => S.midi, for the foot of the rail
export const setRail = (f) => { midiNow = f; };
// What the foot of the rail says: the model ("FP-10") fits 56 px, the whole name is in the title.
export const railName = (m) => { if (!m || !midiOk(m)) return 'No piano'; const n = midiName(m); const x = /[A-Z]{1,3}-?\d+\w*/.exec(n); return x ? x[0] : n; };
// The play frame (0.62.0, "Fold landscape screens"): a landscape screen at least 700 px wide (his Fold open, a tablet, a
// computer) plays without scrolling; browse screens get the rail instead of the bottom tab bar.
export const FRAME_Q = '(min-width:700px) and (orientation:landscape)';
// The e2e checks written for the scrolling layout drive the browser with navigator.webdriver set: they keep that layout
// (it is still the phone portrait one) unless a check opts in with window.__pianoFrame = true (e2e/fold.mjs does).
export const frameOn = () => typeof matchMedia === 'function' && matchMedia(FRAME_Q).matches && (!navigator.webdriver || !!window.__pianoFrame);

export function shell(screen, body, banner, strip) {
  const cur = NAV_OF[screen];
  const mark = (n) => (n === 'settings' && markFn ? `<span class="smwrap">${ic('gear')}${markFn(false)}</span>` : null);
  const items = NAV.map((n) => `<button class="nav" data-go="${n[0]}" aria-label="${n[1]}" title="${n[1]}" ${cur === n[0] ? 'aria-current="page"' : ''}>${mark(n[0]) || ic(n[2])}<span class="lbl">${n[1]}</span></button>`).join('');
  // rcx (the rhythm lesson) and sread (the staff course) are drills too: no tab bar inside a drill (0.62.0, Fold landscape)
  const full = ['train', 'song', 'read', 'feel', 'beat', 'rhy', 'shift', 'moves', 'chfeel', 'readp', 'check', 'keys', 'lhm', 'rcx', 'sread', 'srintro', 'recplay', 'reccmp'].includes(screen) || (strip && /ses2/.test(strip));
  const fab = ['read', 'feel', 'rhy', 'shift', 'moves', 'chfeel', 'readp', 'sread', 'keys'].includes(screen) ? '<button class="whyfab" data-act="why" aria-label="I don\'t understand" title="I don\'t understand">?</button>' : '';
  // the foot of the rail: the piano (hub.js keeps it up to date when the piano comes or goes)
  const m = midiNow && midiNow(), on = !!m && midiOk(m), pname = on ? midiName(m) : 'No piano';
  const railDev = `<button class="nav dev" data-go="connect" data-rail aria-label="Piano: ${esc(pname)}" title="${esc(pname)}"><span class="dot${on ? '' : ' off'}"></span><span>${esc(railName(m))}</span></button>`;
  return `<aside aria-label="Main" class="side${full ? ' sfull' : ''}">${items}${railDev}</aside><div class="main">${banner || ''}${strip || ''}${body}${fab}${full ? '' : `<nav class="bbar" aria-label="Main">${items}</nav>`}</div>`;
}

// Grand staff with one or two notes. notes = [{ m: midi, name: 'E♭' }]; the name decides the line (E♭ sits on E).
const LET = 'CDEFGAB';
const stepOf = (n) => {
  const li = Math.max(0, LET.indexOf((n.name || 'C')[0])), nat = [0, 2, 4, 5, 7, 9, 11][li];
  const acc = /♯|#/.test(n.name || '') ? 1 : /♭/.test(n.name || '') ? -1 : 0;
  return { st: (Math.round((n.m - acc - nat) / 12) - 5) * 7 + li, acc };
};
// clef 'grand' (default) draws both staves; 'treble' or 'bass' draws one, bigger, with room for ledger lines.
export function staff(notes, clef = 'grand') {
  const one = clef !== 'grand', w = one ? 200 : 250, y = (st) => 75 - st * 5;
  const vb = !one ? `0 0 ${w} 150` : clef === 'treble' ? `5 -8 ${w - 10} 100` : `5 62 ${w - 10} 100`;
  const o = [`<svg class="staff${one ? ' one' : ''}" viewBox="${vb}" role="img" aria-label="${one ? (clef === 'treble' ? 'Treble' : 'Bass') + ' staff' : 'Grand staff'}">`];
  const lines = clef === 'treble' ? [2, 4, 6, 8, 10] : clef === 'bass' ? [-2, -4, -6, -8, -10] : [2, 4, 6, 8, 10, -2, -4, -6, -8, -10];
  for (const st of lines) o.push(`<line class="sl" x1="10" x2="${w - 10}" y1="${y(st)}" y2="${y(st)}"/>`);
  const [t0, t1] = clef === 'treble' ? [25, 65] : clef === 'bass' ? [85, 125] : [25, 125];
  o.push(`<line class="sl" x1="10" x2="10" y1="${t0}" y2="${t1}"/><line class="sl" x1="${w - 10}" x2="${w - 10}" y1="${t0}" y2="${t1}"/>`);
  if (clef !== 'bass') o.push('<path class="clef" transform="translate(20,25)" d="M9,54 C5,58 12,63 14,56 L10,-6 C9,-15 17,-17 17,-6 C17,5 2,13 2,27 C2,38 11,43 16,40 C23,36 21,26 14,25 C8,24 5,31 10,35"/>');
  if (clef !== 'treble') o.push('<path class="clef" transform="translate(20,85)" d="M5,12 C4,4 15,1 19,9 C23,19 12,29 3,35"/><circle class="cd" cx="25.5" cy="97" r="2.8"/><circle class="cd" cx="48" cy="90" r="2.2"/><circle class="cd" cx="48" cy="100" r="2.2"/>');
  notes.forEach((n, i) => {
    const { st, acc } = stepOf(n), x = one ? 128 : w / 2 + 10 + (notes.length > 1 ? (i - 0.5) * 50 : 0);
    const led = st === 0 ? [0] : st > 10 ? [...Array(Math.floor((st - 10) / 2))].map((_, k) => 12 + k * 2) : st < -10 ? [...Array(Math.floor((-st - 10) / 2))].map((_, k) => -12 - k * 2) : [];
    for (const l of led) o.push(`<line class="sl" x1="${x - 13}" x2="${x + 13}" y1="${y(l)}" y2="${y(l)}"/>`);
    if (acc) o.push(`<text class="acc" x="${x - 19}" y="${y(st) + 6}">${acc > 0 ? '♯' : '♭'}</text>`);
    o.push(`<ellipse class="nh" cx="${x}" cy="${y(st)}" rx="7.2" ry="5.2" transform="rotate(-20 ${x} ${y(st)})"/>`);
  });
  return o.join('') + '</svg>';
}

// Today (redesign stage 3): the generated plan with Start and its length, the piece card, the last session in three
// lines, the next skill of each track, the tiles. T = todayInfo() in app.js.
const LOCK_I = '<svg class="lock-i" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const sumLines = (L) => [...(L.fresh ? [['New today', L.fresh]] : []), ['Worked', L.good], ['Not yet', L.bad], ['Next time', String(L.next || '').replace(/^Next time: /, '')]].map(([c, t]) => `<div class="sumrow"><small>${c}</small>${esc(t)}</div>`).join('');
const planRows = (rows, ses) => rows.map((b, i) => {
  const st = ses ? (i < ses.block ? ' done' : i === ses.block ? ' now' : '') : '';
  const tag = b.part === 'tech' ? esc(b.role || 'Technique') + '<br><span style="color:var(--mut)">' + esc(b.track) + '</span>' : PART_TAG[b.part];
  return `<div class="row prow${st}"><span class="ptag">${b.lesson || b.lad ? 'Piece lesson' : tag}</span><div class="g"><div class="t"><b>${esc(b.title)}</b>${b.isNew && b.role !== 'New' ? '<span class="newb">New</span>' : ''}</div><div class="meta">${esc(b.text)}</div><div class="wy">${esc(b.why)}</div></div><span class="meta num min">${b.lesson || b.lad ? '≈' : ''}${b.min} min</span></div>`;
}).join('');
export function vHome(S, d, cfg, T) {
  const m = S.midi, on = T.ses.on, rows = T.rows, K = T.kind;
  const total = rows.reduce((a, b) => a + b.min, 0);
  const go = on
    ? `<button class="btn" data-act="ses-end">End lesson</button><span class="sp"></span><span class="meta num">${T.ses.block} of ${rows.length} steps done</span><button class="btn pri lg" data-act="ses-resume">Resume lesson</button>`
    : `${seg('lesLen', E.SESSION_LENGTHS.map((n, i, a) => [n, i === a.length - 1 ? n + ' min' : String(n)]), T.len)}<span class="sp"></span><button class="btn pri lg" data-act="ses-start" ${rows.length ? '' : 'disabled'}>Start</button>`;
  const plan = `<div class="blk"><p class="cap">${esc(on ? 'Lesson in progress' : K.cap)} · ≈${total} min</p><div class="h1b" id="planTitle">${esc(T.title)}</div><div class="lesgo">${go}</div>${on ? '' : '<div class="meta guide">Minutes are a guide. Nothing stops in the middle of a round or a step.</div>'}
    ${K.note && !on ? `<div class="note">${esc(K.note)}</div>` : ''}<div class="rows" id="planRows">${rows.length ? planRows(rows, on ? T.ses : null) : '<div class="empty">Nothing to plan yet. Pick a piece in Songs.</div>'}</div></div>`;
  const P = T.piece;
  // 0.55.0 (thread G): the main piece, chosen here or in Songs; lessons follow it
  const mainTag = !P ? '' : P.main ? ' <button class="btn sm mainbtn" data-act="sg" data-x="main" data-id="' + esc(P.song) + '" aria-pressed="true" title="Lessons follow this piece. Tap to go back to the piece played last.">★ Main piece</button>' : ' <button class="btn ghost sm mainbtn" data-act="sg" data-x="main" data-id="' + esc(P.song) + '" aria-pressed="false" title="Lessons follow this piece">☆ Make main</button>';
  const piece = !P ? `<div class="blk"><p class="cap">Your piece</p><div class="meta">No piece yet. Pick one in Songs; the lesson follows it.</div><div class="btns" style="margin-top:12px"><button class="btn" data-go="songs">Choose a piece</button></div></div>`
    : K.kind === 'first' ? `<div class="blk" id="pieceCard"><p class="cap">Your piece${mainTag}</p><div class="h2">${esc(P.title)}</div><div class="meta" style="margin-top:4px">First piece. Pick another one in Songs any time; the lesson follows it.</div><div class="btns" style="margin-top:12px"><button class="btn" data-go="songs">Choose a piece</button></div></div>`
      : `<div class="blk" id="pieceCard"><p class="cap">Your piece${mainTag}</p><div class="h2">${esc(P.title)}</div><div class="meta" style="margin-top:4px">${esc(P.step)}</div><div class="wy">${esc(P.why)}</div>
      <div class="bstrip" style="grid-template-columns:repeat(${P.marks.length},1fr)" aria-label="Bars 1 to ${P.marks.length}">${P.marks.map((x, i) => `<i class="${x}${i === P.from ? ' now' : ''}"></i>`).join('')}</div><div class="meta">${esc(P.line)}</div>
      <div class="btns" style="margin-top:12px">${on ? '' : `<button class="btn pri" data-act="gd" data-x="open" data-v="${esc(P.song)}">Start Learning</button>`}${P.lesson ? '' : `<button class="btn" data-act="piece-go">Continue the piece</button>`}<button class="btn" data-go="songs">Change piece</button></div>
      <div class="meta" style="margin-top:8px">${on ? 'The lesson in progress has this piece.' : 'Only the piece: a plan from your last tries, 5 minutes to no limit.'}</div></div>`;
  const lines = (L) => L.map(([c, t]) => `<div class="sumrow"><small>${c}</small>${esc(t)}</div>`).join('');
  const last = T.practice
    ? `<div class="blk"><p class="cap">Last practice · ${esc(T.practice.when)}${T.practice.min ? ', ' + T.practice.min + ' min' : ''}</p>${lines(T.practice.lines)}<div class="btns" style="margin-top:10px"><button class="btn" data-go="history">History</button></div></div>`
    : T.last && T.last.sum
    ? `<div class="blk"><p class="cap">Last lesson · ${esc(T.lastWhen)}, ${T.last.min} min</p>${sumLines(T.last.sum)}<div class="btns" style="margin-top:10px"><button class="btn" data-go="history">History</button></div></div>`
    : `<div class="blk"><p class="cap">Last lesson</p><div class="meta">Nothing yet. After a lesson, three lines here say what worked, what not yet, and where the next one starts.</div>${(d.lessons || []).length ? '<div class="btns" style="margin-top:10px"><button class="btn" data-go="history">History</button></div>' : ''}</div>`;
  const map = `<div class="blk"><p class="cap">Skills · next in each track</p>${T.tracks.map((t) => `<button class="trow" data-act="map" data-v="${t.id}"><div class="g"><div class="t">${esc(t.title)}</div><div class="meta">${esc(t.text)}</div></div><span class="chev">›</span></button>`).join('')}<div class="btns" style="margin-top:10px"><button class="btn" data-act="map">Skill map</button><button class="btn" data-go="history">History</button></div></div>`;
  const rd = E.readProgress(d.items, cfg.read.clef);
  const tiles = `<div class="tiles t2"><button class="tile wide" data-act="start" data-kind="read"><span class="rdic"><svg viewBox="0 0 24 24"><path d="M3 7h18M3 10h18M3 13h18M3 16h18M3 19h18"/><ellipse cx="14" cy="10" rx="2.6" ry="1.9" transform="rotate(-20 14 10)"/></svg></span><b>Read notes</b><span class="meta">${rd.done ? 'All ' + rd.all + ' notes known' : esc(rd.title) + ' · ' + rd.got + ' of ' + rd.of + ' known'} · no piano needed</span></button><button class="tile" data-go="practice"><b>Drills</b><span class="meta">Every drill, free</span></button><button class="tile" data-go="songs"><b>Songs</b><span class="meta">${T.songsIn ? T.songsIn + ' in progress' : 'Learn by phrases'}</span></button><button class="tile" data-go="warmups"><b>Warm-ups</b><span class="meta">Listen and play</span></button><button class="tile" data-go="play"><b>Free play</b><span class="meta">Chord names</span></button></div>`;
  return topChip('Today', m) + (midiOk(m) ? '' : `<div class="banner neg"><div class="g"><b>Piano not connected.</b> Connect it, or play on the on-screen keys.</div><button class="btn" data-go="connect">Connect</button></div>`)
    + `<div class="scroll"><div class="grid g21"><div class="grid">${plan}${piece}</div><div class="grid">${last}${map}${tiles}<div class="blk"><p class="cap">Before you play</p><div class="meta">Sit tall, wrists level, fingers curved. Stop before you get tired.</div></div></div></div></div>`;
}

// End of a session (or a past one opened from History): three lines, the blocks, the skills that moved.
export function vSesDone(S, D, rows) {
  const rec = D.rec, sum = rec.sum || { good: '', bad: '', next: '' }, moved = E.movedOf(rec);
  const mins = Math.max(1, Math.round((rec.ms || 0) / 60000)), fresh = !!D.fresh;
  const blocks = rec.reached !== undefined ? Math.min(rec.reached, rows.length) : rows.length;
  const lesson = rec.kind === 'piece', lad = rec.ladder;
  const capt = lesson && lad ? esc(lessonName(rec.titles ? rec.titles[rec.titles.length - 1] : '')) + ' · ' + mins + ' min · lesson ' + (rec.done === false ? 'ended early' : 'done') : mins + ' min · ' + blocks + ' ' + (blocks === 1 ? 'step' : 'steps');
  const ladBlk = lad ? `<div class="blk"><p class="cap">Today's ladder${lad.lessons > 1 ? ' · ' + lad.lessons + ' lessons' : ''}</p><div class="ladone">${lad.rows.map((x) => `<div class="${x.k}"><span class="d">${x.k === 'done' ? '✓' : x.k === 'skip' ? '–' : '·'}</span>${esc(x.t)} · ${esc(x.sub)}</div>`).join('')}</div></div>` : '';
  return top((lesson ? 'Lesson · ' : 'Lesson · ') + (rec.done === false ? 'ended early' : 'done'), back(), '') + `<div class="scroll"><div class="grid g21"><div class="blk"><p class="cap">${capt}</p>${sumLines(sum)}
    <div class="btns" style="margin-top:14px"><button class="btn pri" data-go="home">Done</button>${fresh ? (lesson ? `<button class="btn" data-act="gd" data-x="open" data-v="${esc(rec.song || (lad && lad.song) || '')}">Start Learning</button>` : '<button class="btn" data-act="ses-again">Another 10 min</button>') : ''}</div><div class="meta" style="margin-top:10px">${lesson ? 'The next lesson starts where this one stopped.' : 'Another lesson today does not repeat what you did now.'}</div></div>
   <div class="grid">${ladBlk}<div class="blk"><p class="cap">Steps</p><div class="rows" style="margin:0">${rows.map((r) => `<div class="row"><div class="g"><div class="t">${esc(r.title)}</div><div class="meta">${esc(r.sub)}</div></div><span class="meta rres">${esc(r.res)}</span></div>`).join('')}</div></div>
   <div class="blk"><p class="cap">Skills that moved</p>${moved.length ? moved.map((x) => `<div class="row"><div class="g"><div class="t">${esc(x.title)}</div><div class="meta">${esc(x.track)}</div></div><span class="meta rres">${esc(x.text)}</span></div>`).join('') : '<div class="meta">None this time. A skill moves after a control series without help, or a first try on a later day.</div>'}</div></div></div></div>`;
}

// Skill map: six tracks, the steps around the current one (or all), a legend; tap a skill for its sheet.
const ST_NAME = { r: 'Retained', p: 'Practiced', i: 'Introduced', n: 'Ready', w: 'Waits' };
const stChip = (c) => (c === 'w' ? `<span class="sc w">${LOCK_I}Waits</span>` : `<span class="sc ${c}">${ST_NAME[c]}</span>`);
export function vSkills(S, M) {
  const legend = `<div class="blk"><p class="cap">How a skill moves</p><div class="lgnd"><div><span class="sc i">Introduced</span><span>Done once, with help</span></div><div><span class="sc p">Practiced</span><span>A control series without help. This opens new skills</span></div><div><span class="sc r">Retained</span><span>First try right after a break, twice: next day and 4+ days later. Never blocks anything</span></div><div><span class="sc w">${LOCK_I}Waits</span><span>Waits for the skills it needs to be Practiced</span></div></div></div>`;
  const tracks = M.tracks.map((t) => `<div class="blk" id="tr-${t.id}"><p class="cap">${esc(t.title)} · step ${t.cur} of 5</p>${t.steps.map((st) => `<div class="stp">Step ${st.step} · ${esc(st.title)}</div>${st.skills.map((s) => `<button class="srow2${s.code === 'w' ? ' lockd' : ''}" data-act="skill" data-v="${esc(s.id)}"><div class="g"><div class="t">${esc(s.title)}${s.today ? '<span class="today-dot"></span>' : ''}</div><div class="meta">${esc(s.x)}</div></div>${stChip(s.code)}</button>`).join('')}`).join('')}${t.hidden ? `<div class="meta" style="margin-top:6px">${t.hidden} more on other steps</div>` : ''}</div>`).join('');
  return top('Skills', back(), `<button class="btn" data-act="map-all">${M.all ? 'Near steps' : 'All steps'}</button>`) + `<div class="scroll">${legend}<div class="mapgrid">${tracks}</div><div class="meta" style="padding:0 4px">Steps do not lock each other: each skill waits only for what it needs. Reading blocks nothing. A piece you pick ahead of the map pulls its skills forward as short drills.</div></div>`;
}
export function vSkillSheet(x) {
  return `<p class="cap" style="margin:0">${esc(x.track)} · step ${x.s.step} · ${esc(x.stepTitle)}</p><div class="h2">${esc(x.s.title)}</div><div class="lad lad2">${x.ladder.map((l, i) => `<div class="lstep ${l.c}"><span class="lnum">${l.c === 'done' ? '✓' : l.c === 'lock' ? LOCK_I : i + 1}</span><div class="g"><div class="t">${l.t}</div>${l.m ? `<div class="meta">${esc(l.m)}</div>` : ''}</div></div>`).join('')}</div>
   <div class="meta"><b style="color:var(--ink);font-weight:500">Practiced when:</b> ${esc(x.series)}</div>${x.opens.length ? `<div class="meta"><b style="color:var(--ink);font-weight:500">Opens:</b> ${esc(x.opens.join(', '))}</div>` : ''}
   <div class="btns eq"><button class="btn" data-act="sheet" data-v="">Close</button><button class="btn pri" data-act="skill-go" data-v="${esc(x.s.id)}" ${x.can ? '' : 'disabled'}>Practice now</button></div>`;
}

// History: map sessions and the old numbered lessons (marked Old course), newest first.
export function vHistory(S, H) {
  return top('History', back(), '') + `<div class="scroll">${H.days.length ? `<div class="grid g2">${H.days.map((d) => `<div class="blk"><p class="cap">${esc(d.day)}</p>${d.rows.map((r) => r.plain ? `<div class="hrow"><div class="g"><div class="t">${esc(r.t)}</div><div class="meta">${esc(r.m)}</div></div></div>` : `<button class="hrow" data-act="${r.old ? 'hist-old' : 'hist-ses'}" data-v="${r.i}"><div class="g"><div class="t">${esc(r.t)}${r.old ? '<span class="oldc">Old course</span>' : ''}</div><div class="meta">${esc(r.m)}</div></div><span class="chev">›</span></button>`).join('')}</div>`).join('')}</div>` : '<div class="blk"><div class="empty">No lessons yet.</div></div>'}
   <div class="meta" style="padding:0 4px">Lessons of the old 24-lesson course stay here as they were. Their pass marks do not decide any skill: the map uses your attempts.</div></div>`;
}
export function vOldSheet(rec, title) {
  const res = (b) => { const r = b.res; return !r ? 'not reached' : r.n !== undefined ? r.ok + ' of ' + r.n : r.runs !== undefined ? r.runs + ' tries, ' + (r.clean || 0) + ' clean' : '—'; };
  return `<p class="cap" style="margin:0">Old course · ${esc(when(rec.t))}</p><div class="h2">Lesson ${rec.n}${title ? ' · ' + esc(title) : ''}</div><div class="rows" style="margin:0">${(rec.blocks || []).map((b) => `<div class="row"><div class="g"><div class="t">${esc(b.title || b.id)}</div><div class="meta">${esc(b.text || '')}</div></div><span class="meta">${esc(res(b))}</span></div>`).join('')}</div><div class="meta">Recorded by the old course and kept as it was. ${rec.extra ? 'Extra lesson.' : rec.passed ? 'Passed.' : rec.done === false ? 'Ended early.' : 'Not passed.'}</div><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Close</button></div>`;
}

// All 24 lessons by week: done, today, later.
export function vLessons(S, T) {
  const passed = new Set(T.hist.filter((x) => x.passed).map((x) => x.n));
  const card = (l) => { const stt = passed.has(l.n) ? 'done' : l.n === T.cur ? 'now' : 'lock'; return `<div class="lcard ${stt}"><small>${stt === 'done' ? 'Done' : stt === 'now' ? 'Today' : 'Lesson'} · ${l.n}</small><b>${esc(l.title)}</b><small class="m">${esc(E.WARM_TITLE[l.warm] || 'Warm-up of your choice')} · ${esc(l.songTitle)}</small></div>`; };
  return top('Lessons', back(), '<button class="btn" data-go="warmups">Warm-ups</button>') + `<div class="scroll">${E.WEEKS.map((w, k) => `<p class="cap" style="margin:8px 4px 0">Week ${k + 1} · ${esc(w)}</p><div class="lgrid">${T.lessonList.slice(k * 6, k * 6 + 6).map(card).join('')}</div>`).join('')}
   <div class="meta" style="padding:0 4px">The next lesson opens when the new material of the current one is steady. Until then the lesson repeats with another warm-up.</div></div>`;
}

// Warm-up library. open = ids (without "wu-") already used in lessons; the rest can be listened to and tried too.
export function vWarmups(S, groups) {
  const name = (w) => (w.circle !== undefined ? 'Circle progression' : w.title);
  const what = (w) => (w.circle !== undefined ? w.chords.join(' – ') + ' · ' + w.what : w.what);
  const rowOf = ({ w, tag, line }) => `<div class="wurow"><div><div class="t">${esc(name(w))}${tag ? ` <span class="stag">${esc(tag)}</span>` : ''}</div><div class="d">${esc(what(w))}</div><div class="d">${esc(line)}</div></div><div class="btns"><button class="btn${S.pv && S.pv.id === w.id ? '' : ' pri'}" data-act="preview" data-id="${esc(w.id)}">${S.pv && S.pv.id === w.id ? 'Stop' : 'Listen'}</button><button class="btn" data-act="song-open" data-id="${esc(w.id)}" data-hands="${w.hands || 'R'}" data-warm="1">Play</button></div></div>`;
  return top('Warm-ups', back(), '') + `<div class="scroll"><div class="grid g2">${groups.map((g) => `<div class="blk"><p class="cap">${esc(g.title)}</p>${g.rows.map(rowOf).join('')}</div>`).join('')}
   <div class="blk"><p class="cap">How warm-ups are picked</p><div class="meta">A lesson's warm-up follows the skill you work on or the pattern your piece needs next. All warm-ups stay open in Drills › Warm-ups; nothing is removed.</div></div></div>
   <div class="meta" style="padding:0 4px">Warm-ups are not scored. Play with the metronome; after two even rounds the tempo goes up by itself. Listen plays through your piano when a MIDI output is selected, otherwise through this device.</div></div>`;
}

// End of a lesson. D = { rec, sum } from the engine (lessonSummary).
export function vLessonDone(S, D) {
  const { rec, sum } = D;
  const line = (cap, text) => `<div class="sumrow"><small>${cap}</small>${esc(text)}</div>`;
  return top((rec.extra ? 'Extra lesson' : 'Lesson ' + rec.n) + ' · ' + (rec.done ? 'done' : 'ended early'), back(), '') + `<div class="scroll"><div class="grid g21"><div class="blk">
    <p class="cap">${Math.max(1, Math.round(rec.ms / 60000))} min · ${rec.blocks.filter((b) => b.res).length} steps${rec.passed ? ' · lesson passed' : ''}</p>
    ${line('Better', sum.better)}${line('Still weak', sum.weak)}${line('Tomorrow', sum.tomorrow)}
    <div class="btns" style="margin-top:14px"><button class="btn pri" data-go="home">Done</button><button class="btn" data-go="lessons">All lessons</button></div></div>
   <div class="blk"><p class="cap">Steps</p><div class="rows" style="margin:0">${sum.blocks.map((b) => row(esc(b.title), esc(b.text), `<span class="meta">${esc(b.line)}</span>`)).join('')}</div></div></div></div>`;
}

export function vPath(S, path) {
  const chipOf = (p) => `<span class="lvchip ${p.state === 'done' ? 'lv2' : p.state === 'now' ? 'lv1' : ''}">${p.state === 'done' ? 'Done' : p.state === 'now' ? 'Now' + (p.of > 1 ? ' · ' + p.got + '/' + p.of : '') : p.soon ? 'Not in the app yet' : 'Later'}</span>`;
  return top('Your path', back(), '') + `<div class="scroll"><div class="blk flush">${path.stages.map((p, i) => row(`${i + 1} · ${esc(p.title)}`, `${esc(p.what)}<br><b>To move on:</b> ${esc(p.crit)}`, chipOf(p))).join('')}</div>
   <div class="meta" style="padding:0 4px">Drills and Songs stay open at every stage. The path only decides what Today suggests.</div></div>`;
}

// a round since 0.16.0 also has ni / oki (independent answers only): that share is shown; older rounds show their own
const roundRow = (r) => row(KIND_LABEL[r.kind] || r.kind, when(r.t) + (r.ni !== undefined && r.ni < r.n ? ` · ${r.n - r.ni} not on your own` : ''), `<div class="num">${r.ni !== undefined ? pct(r.oki, r.ni) : pct(r.ok, r.n)}</div><div class="meta num" style="width:48px;text-align:right">${r.med ? fmt(r.med) : '—'}</div>`);

export function vConnect(S) {
  const m = S.midi;
  let body;
  if (!m.supported) {
    body = `<div class="blk"><div class="h2">This browser cannot talk to a piano</div><p class="meta" style="margin:6px 0 12px">Web MIDI is missing in Safari and Chrome on iPad and iPhone. Open this page in a MIDI browser, or use Chrome on Android or Windows.</p><div class="chips"><span class="chip acc">iPad: MIDIWeb Browser</span><span class="chip">Android, Windows: Chrome</span></div><div class="btns" style="margin-top:14px"><button class="btn pri" data-go="play">Play on screen</button></div></div>`;
  } else if (!m.access) {
    body = `<div class="blk"><div class="h2">Allow MIDI access</div><p class="meta" style="margin:6px 0 12px">${m.error ? midiErr(m.error) : 'The browser will ask for permission to use MIDI devices. Tap Allow, then pick your piano.'}</p><div class="btns"><button class="btn pri" data-act="midi-connect">Allow MIDI</button></div></div>`;
  } else if (!m.inputs.length) {
    const steps = [['Piano is on, Bluetooth is on', 'FP-10: hold the Bluetooth button until the light blinks.'], ['iPad', 'Pair inside the MIDI browser (Bluetooth MIDI dialog), then reload.'], ['Android', 'Connect in the Roland app or use a USB cable, then reload.'], ['Windows', 'Use a USB cable; Bluetooth MIDI is unreliable here.']];
    body = `<div class="blk"><div class="h2">No piano found</div><p class="meta" style="margin:6px 0 0">Check these in order:</p></div><div class="blk flush">${steps.map((s) => row(s[0], s[1])).join('')}</div><div class="btns"><button class="btn pri" data-act="midi-scan">Scan again</button><button class="btn ghost" data-go="play">Play on screen</button></div>`;
  } else {
    const opt = (list, cur) => list.map((p) => `<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''} ${p.connected ? '' : 'disabled'}>${esc(p.name)}${p.connected ? '' : ' (offline)'}</option>`).join('');
    body = `<div class="blk"><div style="display:flex;align-items:center;gap:10px"><span class="dot ${midiOk(m) ? '' : 'off'}"></span><div class="h2">${esc(midiName(m) || 'No input selected')}</div></div><div class="meta" style="margin:4px 0 12px">${midiOk(m) ? 'Input ready' + (m.outputId ? ', output ready' : ', no output') : 'Choose an input below.'}</div><div class="btns"><button class="btn" data-act="midi-test" ${m.outputId ? '' : 'disabled'}>Test sound</button><button class="btn" data-go="play">Open diagnostics</button></div></div>
    <div class="blk flush">${row('Input', '', `<select data-act="midi-in" aria-label="MIDI input">${opt(m.inputs, m.inputId)}</select>`)}${row('Output', 'Used by Test sound', `<select data-act="midi-out" aria-label="MIDI output"><option value="">None</option>${opt(m.outputs, m.outputId)}</select>`)}</div>`;
  }
  return top('Connect piano', back(), '') + `<div class="scroll"><div class="grid g2"><div class="grid">${body}<div class="blk"><p class="cap">No piano</p><div class="meta">Tap the on-screen keys, or press A S D F G H J (C4 to B4) and W E T Y U (black keys) on a keyboard.</div></div></div></div></div>`;
}

export function vTrain(S, cfg) {
  const R = S.round;
  return `<div class="top"><button class="btn sq" data-go="home" aria-label="Close">×</button><div class="bar"><i id="pbar" style="width:0%"></i></div><span class="meta num" id="pcount"></span>${chip(S.midi)}</div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk"><div class="prompt"><div class="k" id="tk"></div><div id="th"></div><div id="tstaff"></div><div class="big" id="tt"></div><div class="pchips" id="tp"></div><div class="s" id="ts"></div><div class="fb" id="tf">&nbsp;</div></div></div>
   <div class="blk" style="padding:12px"><div class="kb" id="kbw"></div></div>
   <button class="btn pri whybtn" data-act="why" id="whyBtn" hidden>? I don't understand</button>
   <div class="btns eq"><button class="btn" data-act="hint" id="hintBtn">Hint</button><button class="btn" data-act="listen" id="listenBtn">Listen</button><button class="btn" data-act="skip">Skip</button><button class="btn pri" data-act="next" id="nextBtn" hidden>Next</button></div>
   <div class="stats"><span id="sAcc"></span><span id="sMed"></span><span style="display:flex;align-items:center;gap:8px">Auto-next ${sw('autoNext', cfg.autoNext)}</span></div>
  </div><div class="side2"><div class="blk"><p class="cap">This round</p><div class="kpi num" id="sAcc2">—</div><div class="meta" id="sAccL">first-try accuracy</div></div><div class="blk flush"><p class="cap" style="padding-top:10px">Answers</p><div id="alog"></div></div></div></div></div>`;
}

export function answersLog(results) {
  return results.slice(-8).reverse().map((r) => `<div class="row" style="min-height:40px"><div class="g">${esc(r.title)}</div><span class="meta num">${r.again ? 'again · ' : ''}${r.skipped ? 'skipped' : fmt(r.ms)}</span><span style="color:var(--${r.first ? 'pos' : 'neg'});width:14px;text-align:right">${r.first ? '✓' : '×'}</span></div>`).join('');
}

export function vSummary(S, cfg) {
  const R = S.round;
  const firsts = R.results.filter((r) => r.first).length;
  const med = E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms));
  const seen = new Set();
  const slow = R.results.filter((r) => !r.first || r.ms > 2500).sort((a, b) => b.errs - a.errs || b.ms - a.ms).filter((r) => !seen.has(r.key) && seen.add(r.key)).slice(0, 6);
  const missed = R.results.some((r) => !r.first);
  return top('Round done', back(), '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="blk"><p class="cap">${KIND_LABEL[R.kind]}</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><div><div class="kpi num">${pct(firsts, R.results.length)}</div><div class="meta">first try</div></div><div><div class="kpi num">${med ? fmt(med) : '—'}</div><div class="meta">median</div></div><div><div class="kpi num">${firsts}/${R.results.length}</div><div class="meta">clean</div></div></div></div>
   <div class="blk"><p class="cap">Missed or slow</p>${slow.length ? `<div class="chips">${slow.map((r) => `<span class="chip acc">${esc(r.title)} · ${r.skipped ? 'skipped' : fmt(r.ms)}</span>`).join('')}</div>` : '<div class="empty">Everything was quick and clean.</div>'}</div>
   <div class="btns eq">${S.ses && S.ses.on ? '' : '<button class="btn" data-go="home">Home</button>'}${missed ? '<button class="btn pri" data-act="start-again">Practice these now</button>' : ''}<button class="btn${missed ? '' : ' pri'}" data-act="start" data-kind="${R.kind === 'again' ? 'mix' : R.kind}">Another round</button></div>
  </div></div></div>`;
}

// Read notes: the staff, the letter buttons, one line of feedback. Painted by paintRead (app.js), never re-rendered per answer.
export function vRead(S, cfg) {
  return `<div class="top"><button class="btn sq" data-go="home" aria-label="Close">×</button><div class="bar"><i id="pbar" style="width:0%"></i></div><span class="meta num" id="pcount"></span></div>
  <div class="scroll"><div class="train rd"><div class="grid rdmain">
   <div class="blk"><div class="prompt"><div class="k" id="rk"></div><div id="rstaff"></div><div class="s" id="rs"></div><div class="fb" id="rf">&nbsp;</div></div></div>
   <div class="pad" id="rpad">${E.LETTERS.map((l) => `<button class="lt" data-act="read-ans" data-v="${l}" aria-label="${l}">${l}</button>`).join('')}</div>
   <div class="stats"><span id="rAcc"></span><button class="btn ghost" data-act="read-skip" id="rskip">Don't know</button><span id="rMed"></span></div>
  </div><div class="side2"><div class="blk"><p class="cap">This round</p><div class="kpi num" id="sAcc2">—</div><div class="meta">first-try accuracy</div></div><div class="blk flush"><p class="cap" style="padding-top:10px">Answers</p><div id="alog"></div></div></div></div></div>`;
}

export function vReadDone(S, cfg, data) {
  const R = S.read, rs = R.results, own = rs.filter((r) => !r.again);
  const firsts = own.filter((r) => r.first).length;
  const med = E.median(rs.filter((r) => !r.skipped).map((r) => r.ms));
  const seen = new Set();
  const slow = rs.filter((r) => !r.first || r.ms > 2500).sort((a, b) => b.errs - a.errs || b.ms - a.ms).filter((r) => !seen.has(r.key) && seen.add(r.key)).slice(0, 6);
  const missed = rs.some((r) => !r.first), rp = E.readProgress(data.items, cfg.read.clef);
  return top('Round done', back(), '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="blk"><p class="cap">Read notes</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><div><div class="kpi num">${pct(firsts, own.length)}</div><div class="meta">first try</div></div><div><div class="kpi num">${med ? fmt(med) : '—'}</div><div class="meta">median</div></div><div><div class="kpi num">${own.length}</div><div class="meta">notes</div></div></div></div>
   <div class="blk"><p class="cap">Missed or slow</p>${slow.length ? `<div class="chips">${slow.map((r) => `<span class="chip acc">${esc(r.title)} · ${r.skipped ? 'skipped' : fmt(r.ms)}</span>`).join('')}</div>` : '<div class="empty">Everything was quick and clean.</div>'}</div>
   <div class="blk"><p class="cap">Where you are</p><div class="h2">${rp.done ? 'All ' + rp.all + ' notes known' : esc(rp.title) + ' · ' + rp.got + ' of ' + rp.of + ' known'}</div><div class="bar" style="margin:10px 0 0"><i style="width:${Math.round((rp.total / rp.all) * 100)}%"></i></div></div>
   <div class="btns eq"><button class="btn" data-go="home">Home</button>${missed ? '<button class="btn pri" data-act="read-again">Practice these now</button>' : ''}<button class="btn${missed ? '' : ' pri'}" data-act="start" data-kind="read">Another round</button></div>
  </div></div></div>`;
}

// X = what app.js works out for the drills of stage 5: { rhy: { list, sel, bpm } }.
export function vPractice(S, cfg, data, X = {}) {
  const t = S.ptab;
  const tabs = [['read', 'Read notes'], ['notes', 'Notes'], ['rhythm', 'Rhythm' + DV.NW], ['build', 'Build a chord'], ['chords', 'Chords'], ['mix', 'Mixed']]; // Intervals live in Build a chord › All intervals
  const stf = cfg.notes.prompt === 'Staff', hnd = cfg.notes.hands === 'Both', prg = cfg.chords.mode === 'Progression';
  const canCheck = !stf && !hnd, nz = canCheck && cfg.notes.zone === 'new', check = canCheck && cfg.notes.len === '1min';
  const body = {
    read: readInput(cfg) + row('Clef', 'Auto starts with the treble clef and adds the bass clef as the notes settle in', seg('read.clef', E.READ_CLEFS.map((c) => [c, c]), cfg.read.clef))
      + row('Round', 'Notes per round', seg('read.len', [[10, '10'], [20, '20'], [40, '40']], cfg.read.len)),
    notes: feelRow(cfg) + row('Prompt', stf ? 'A note on the staff: play that key on the piano. The same notes as Read notes' : 'The note name', seg('notes.prompt', [['Letter', 'Letter'], ['Staff', 'Staff']], cfg.notes.prompt))
      + (stf ? row('Clef', 'Auto adds the bass clef as the notes settle in', seg('read.clef', E.READ_CLEFS.map((c) => [c, c]), cfg.read.clef)) : row('Hands', hnd ? 'The same note in two octaves at once: left hand the lower, right hand the higher' : 'One note, one hand', seg('notes.hands', [['One', 'One'], ['Both', 'Both']], cfg.notes.hands)) + (canCheck ? row('Notes' + DV.NEW, nz ? 'Only where you are not sure yet: black keys and octaves 2 and 6' : 'Every key of the range', DV.segH('notes.zone', [['all', 'All'], ['new', 'New zones']], nz ? 'new' : 'all')) : '') + (nz ? '' : row('Keys', '', seg('notes.keys', [['White', 'White'], ['Black', 'Black'], ['All', 'All']], cfg.notes.keys))) + (hnd || nz ? '' : row('Octave', cfg.notes.octave === 'Exact' ? 'Find the key in the right octave, e.g. C4 or B6' : 'Any octave counts', seg('notes.octave', [['Any', 'Any'], ['Exact', 'Exact']], cfg.notes.octave))) + (!hnd && !nz && cfg.notes.octave === 'Exact' ? row('Range', 'Middle C is C4', seg('notes.span', [['near', 'C3–B5'], ['wide', 'C2–B6'], ['full', 'All 88']], cfg.notes.span)) : '') + row('Black key names', '', seg('blackNames', [['sharp', '♯'], ['flat', '♭'], ['both', 'Both']], cfg.blackNames)))
      + (canCheck ? row('Round' + DV.NEW, check ? 'One minute, as many notes as fit. No hints. The same check opens a lesson' : cfg.round + ' tasks with hints, a missed task comes back', DV.segH('notes.len', [['20', cfg.round + ' tasks'], ['1min', '1 min check']], check ? '1min' : '20')) : ''),
    build: row('Up to', 'First note, second note, then both together', seg('intervals.max', [[2, '2nd'], [4, '3rd'], [7, '5th'], [12, 'Octave']], cfg.intervals.max)) + row('Direction', '', seg('intervals.dir', [['Up', 'Up'], ['Down', 'Down'], ['Both', 'Both']], cfg.intervals.dir)) + row('Show', 'Staff adds the two notes on the grand staff', seg('intervals.prompt', [['Name', 'Name'], ['Staff', 'Staff']], cfg.intervals.prompt)),
    chords: row('Task', prg ? 'I – IV – I – V7 – I in C, G and F, chord after chord' : 'One chord at a time', seg('chords.mode', [['Single', 'Single'], ['Progression', 'Progression']], cfg.chords.mode))
      + (prg ? '' : row('Major', '', sw('chords.major', cfg.chords.major)) + row('Minor', '', sw('chords.minor', cfg.chords.minor)) + row('Seventh', '', sw('chords.dom7', cfg.chords.dom7)) + row('Order', 'Basics first: C, F, G, Am, then G7, Dm, Em, then D, E, A; rarer chords after them', '<span class="chip acc">8 roots</span>')),
    mix: row('Notes, intervals and chords in turn', 'With the settings of each tab. What is due comes first.', ''),
  }[t];
  const kind = { read: 'read', notes: 'note', build: 'interval', chords: 'chord', mix: 'mix' }[t];
  const tabRow = `<div class="seg ptabs">${tabs.map(([v, l]) => `<button aria-pressed="${v === t}" data-act="ptab" data-v="${v}">${l}</button>`).join('')}</div>`;
  if (t === 'notes' && cfg.notes.mode === 'feel') return topChip('Drills', S.midi) + vFeelSetup(S, cfg, data, tabRow);
  if (t === 'notes' && cfg.notes.mode === 'course') return topChip('Drills', S.midi) + KV.vKcSetup(S, data, feelRow(cfg), tabRow);
  if (t === 'notes' && cfg.notes.mode === 'shift') return topChip('Drills', S.midi) + DV.vShiftSetup(S, data, feelRow(cfg), tabRow);
  if (t === 'rhythm' && X.rc) return topChip('Drills', S.midi) + RV.vRcCourse(S, cfg, X.rc, tabRow); // 0.32.0 rhythm course
  if (t === 'rhythm') return topChip('Drills', S.midi) + DV.vRhySetup(S, cfg, X.rhy.list, X.rhy.sel, X.rhy.bpm, tabRow);
  if (t === 'read' && cfg.read.input === 'Course' && X.course) return topChip('Drills', S.midi) + SRV.sreadSetup(X.course, tabRow, readInput(cfg));
  if (t === 'read' && cfg.read.input === 'Piano') return topChip('Drills', S.midi) + DV.vReadPSetup(S, cfg, data, tabRow, readInput(cfg));
  // Harmony (stage 4): Chords › Steps | Changes | Free (Free = the trainer as before); Build a chord › Build a chord | All intervals (the old Intervals drill)
  if (t === 'chords' || t === 'build') {
    const H = S.hmodel(), hc = cfg.harmony;
    let left, right;
    if (t === 'chords' && hc.cmode === 'steps') [left, right] = HV.chordSteps(S, H);
    else if (t === 'chords' && hc.cmode === 'changes') [left, right] = HV.changesSetup(S, cfg, H);
    else if (t === 'chords' && hc.cmode === 'feel') [left, right] = DV.chfSetup(S, data);
    else if (t === 'build' && hc.bmode !== 'int') [left, right] = HV.buildSetup(S, H, E.H_BUILD);
    else [left, right] = [`<div class="blk flush">${body}</div>`, t === 'chords' ? HV.freeCard(cfg.round) : HV.intervalsCard(cfg.round)];
    return topChip('Drills', S.midi) + `<div class="scroll"><div class="grid g21"><div class="grid">${tabRow}${t === 'chords' ? HV.chordsModeRow(cfg) : HV.buildModeRow(cfg)}${left}</div>${right}</div></div>`;
  }
  return topChip('Drills', S.midi) + `<div class="scroll"><div class="grid g21"><div class="grid">${tabRow}<div class="blk flush">${body}</div></div>
  ${t === 'notes' && check ? DV.checkCard(cfg, data) : `<div class="blk" style="align-self:start"><p class="cap">Round</p><div class="h2" style="margin-bottom:4px">${t === 'read' ? cfg.read.len : cfg.round} ${t === 'read' ? 'notes' : 'tasks'}</div><p class="meta" style="margin:0 0 14px">Weaker items come up more often. A task you miss comes back two tasks later.</p><button class="btn pri lg" data-act="start" data-kind="${kind}" style="width:100%">Start</button></div>`}</div></div>`;
}
const readInput = (cfg) => row('Mode', cfg.read.input === 'Course' ? 'Learn to read from zero, note by note, on the piano. Today\'s lessons use it too' : cfg.read.input === 'Piano' ? 'Play what you see on the piano. Exact octave. This is what counts for reading' : 'Tap the letter. No piano needed; one note at a time, to learn the names', seg('read.input', [['Course', 'Course'], ['Piano', 'Piano'], ['Buttons', 'Buttons']], cfg.read.input));

export function vPlay(S) {
  const m = S.midi;
  return topChip('Free play', m) + `<div class="scroll"><div class="blk" style="padding:12px"><div class="kb" id="kbw"></div></div>
   <div class="grid g2"><div class="blk"><p class="cap">Chord</p><div class="kpi" id="pc">—</div><div class="chips" id="ph" style="margin-top:10px;min-height:28px"></div></div>
   <div class="blk"><p class="cap">Diagnostics</p><div class="meta" id="pstat" style="margin-bottom:8px"></div><div class="code" id="pl" style="max-height:170px"></div><div class="btns" style="margin-top:10px"><button class="btn" data-act="midi-test">Test output</button><button class="btn" data-act="clear">Clear stuck notes</button><button class="btn" data-act="copylog">Copy log</button></div></div></div></div>`;
}

export function playStatus(m) {
  if (!m.supported) return 'Web MIDI is not available in this browser. On-screen keys and QWERTY still work.';
  if (!m.access) return 'MIDI access not granted yet. Open Connect to allow it.';
  return midiOk(m) ? 'Input: ' + midiName(m) + ' · output: ' + ((m.outputs.find((o) => o.id === m.outputId) || {}).name || 'none') : 'No piano found. Open Connect.';
}

// Time as "2 h 05 min", "42 min", "<1 min". Total time never rounds a minute up to a fake hour.
export function dur(ms) {
  const m = Math.floor((ms || 0) / 60000);
  if (m < 1) return ms > 0 ? '<1 min' : '0 min';
  return m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min' : m + ' min';
}
const DAY_MS = 86400000;
const dayTitle = (day, today) => {
  const n = Math.round((Date.parse(today) - Date.parse(day)) / DAY_MS);
  const nm = new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  return n === 0 ? 'Today · ' + nm : n === 1 ? 'Yesterday · ' + nm : nm;
};
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

// Practice time block: total, last 7 days, days in a row, bars for the last 14 days, one row per day.
export function practiceBlock(S, rep, today) {
  if (rep.days.every((x) => !x.ms && !x.keys && !x.tasks && !x.n && !x.runs && !x.lessons)) return `<div class="blk"><p class="cap">Practice time</p><div class="empty">Play something and the time you practise is counted here, day by day.</div></div>`;
  const tn = Date.parse(today);
  const byDay = new Map(rep.days.map((x) => [x.day, x]));
  const last = [];
  for (let i = 13; i >= 0; i--) { const day = new Date(tn - i * DAY_MS).toISOString().slice(0, 10); last.push(byDay.get(day) || { day, ms: 0 }); }
  const mx = Math.max(60000, ...last.map((x) => x.ms));
  // one bar per day: piano time, app-only time, time before the split was measured (0.25.0), bottom to top
  const seg = (x) => { const p = x.pianoMs || 0, a = (x.splitMs || 0) - p, u = x.ms - (x.splitMs || 0), f = (v) => (x.ms ? (v / x.ms) * 100 : 0).toFixed(1);
    return (p > 0 ? `<b class="sp" style="height:${f(p)}%"></b>` : '') + (a > 0 ? `<b class="sa" style="height:${f(a)}%"></b>` : '') + (u > 0 ? `<b class="su" style="height:${f(u)}%"></b>` : ''); }; // column-reverse: first = bottom
  const tip = (x) => (x.splitMs ? ` · piano ${dur(x.pianoMs)} · app ${dur(x.splitMs - x.pianoMs)}` : '');
  const bars = last.map((x) => `<div class="db${x.day === today ? ' now' : ''}" title="${esc(dayTitle(x.day, today))} · ${dur(x.ms)}${tip(x)}"><i style="height:${x.ms ? Math.max(4, Math.round((x.ms / mx) * 100)) : 0}%">${x.ms ? seg(x) : ''}</i><span>${+x.day.slice(8)}</span></div>`).join('');
  const anySplit = rep.splitMs > 0, anyOld = rep.totalMs > rep.splitMs;
  const legend = anySplit ? `<div class="dleg meta"><span><i class="sp"></i>Piano</span><span><i class="sa"></i>App only</span>${last.some((x) => x.ms > (x.splitMs || 0)) ? '<span><i class="su"></i>Not split</span>' : ''}</div>` : '';
  const splitLine = (p, sp, all) => (sp ? `<div class="meta ptsplit">Piano <b class="num">${dur(p)}</b> · app only <b class="num">${dur(sp - p)}</b>${all > sp ? ` · ${dur(all - sp)} not split` : ''}</div>` : '');
  const shown = S.daysAll ? rep.days : rep.days.slice(0, 14);
  const rows = shown.map((x) => {
    const parts = [], cnt = x.tasks || x.n || 0;
    if (cnt) parts.push(plural(cnt, 'task') + (x.n ? ' · ' + Math.round((x.ok / x.n) * 100) + '%' : ''));
    if (x.runs) parts.push(x.runs + (x.runs === 1 ? ' song try' : ' song tries'));
    if (x.lessons) parts.push(plural(x.lessons, 'lesson'));
    const split = x.splitMs ? ' · piano ' + dur(x.pianoMs) + (x.splitMs > x.pianoMs ? ' · app ' + dur(x.splitMs - x.pianoMs) : '') + (x.ms > x.splitMs ? ' · ' + dur(x.ms - x.splitMs) + ' not split' : '') : '';
    return row(esc(dayTitle(x.day, today)), (parts.length ? parts.join(' · ') : x.keys ? 'Keys only' : 'No exercises') + split, `<span class="num dtime">${x.estMs ? '~' : ''}${dur(x.ms)}</span>`);
  }).join('');
  const more = rep.days.length > 14 ? `<button class="btn" data-act="days-all" style="margin:8px 0 10px">${S.daysAll ? 'Show last 14 days' : 'Show all ' + rep.days.length + ' days'}</button>` : '';
  return `<div class="grid g3 ptime">
   <div class="blk"><p class="cap">Practice time · total</p><div class="kpi num" id="ptTotal">${dur(rep.totalMs)}</div><div class="meta">${plural(rep.activeDays, 'day')} since ${esc(dayTitle(rep.since, today).replace(/^(Today|Yesterday) · /, ''))}</div>${rep.estimatedMs ? `<div class="meta">${dur(rep.estimatedMs)} of it is an estimate (~)</div>` : ''}${anySplit ? splitLine(rep.pianoMs, rep.splitMs, rep.totalMs) : '<div class="meta ptsplit">Piano and app time are split from now on</div>'}</div>
   <div class="blk"><p class="cap">Last 7 days</p><div class="kpi num">${dur(rep.weekMs)}</div><div class="meta">${rep.weekMs ? 'about ' + dur(Math.round(rep.weekMs / 7)) + ' a day' : 'nothing yet'}</div>${splitLine(rep.weekPianoMs, rep.weekSplitMs, rep.weekMs)}</div>
   <div class="blk"><p class="cap">Days in a row</p><div class="kpi num">${rep.streak}</div><div class="meta">${rep.today ? 'including today' : rep.streak ? 'practise today to keep it' : 'practise today to start'}</div></div></div>
   <div class="blk"><p class="cap">Minutes per day · 14 days</p><div class="dbars" role="img" aria-label="Practice minutes per day, last 14 days">${bars}</div>${legend}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">By day</p>${rows}${more}<div class="meta" style="padding:4px 0 10px">Counts only active time: keys or taps in any mode (free play, lessons, songs). A pause over 1 min between them, or time with the app in the background, is not counted. Piano = time between keys of the real piano, up to 1 min apart; app only = the rest (taps, letter buttons, on-screen keys, reading). Time from before piano and app were measured apart counts as piano. Each day is by this device's clock.${rep.estimatedMs ? ' ~ = before time was measured: estimated from saved answers and song tries.' : ''}</div></div>`;
}

export function vProgress(S, d, cfg) {
  const now = Date.now();
  const rep = E.practiceReport(d, now, (t) => new Date(t).getTimezoneOffset());
  const today = E.dayLabel(E.dayOf(now, (t) => new Date(t).getTimezoneOffset()));
  const wk = d.rounds.filter((r) => now - r.t < 7 * 86400000);
  // First try on your own: only answers that were not a retry, a repeat of the task before, hinted or a teaching repeat (log dep)
  const wlog = (d.log || []).filter((a) => now - a.t < 7 * 86400000 && a.mode !== 'feel' && a.kind !== 'drill'), ind = wlog.filter((a) => !(a.dep && a.dep.length));
  const acc = ind.filter((a) => a.first).length, tot = ind.length;
  // the same answers as the first-try KPI: By feel rounds (0.9 s at a fast beat) are not mixed into this median (0.23.1)
  const med = E.median(wk.filter((r) => r.med && r.kind !== 'feel').map((r) => r.med));
  const other = !tot && (wk.length || (d.log || []).some((a) => now - a.t < 7 * 86400000)); // only By feel or drills this week
  const empty = !d.rounds.length;
  const last = d.rounds.filter((r) => (r.ni ?? r.n) > 0).slice(-8), rOk = (r) => (r.ni !== undefined ? r.oki : r.ok), rN = (r) => (r.ni !== undefined ? r.ni : r.n);
  const pts = last.map((r, i) => `${last.length < 2 ? 150 : 4 + (i * 288) / (last.length - 1)},${52 - (rOk(r) / rN(r)) * 46}`);
  const colr = ['var(--dim)', 'var(--neg)', 'var(--acc)', 'var(--pos)'];
  const heat = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((pc) => `<div style="background:${colr[E.mastery(d.items['note:' + pc])]}">${E.SHARP[pc]}</div>`).join('');
  const kinds = [['note', 'Notes'], ['interval', 'Intervals'], ['chord', 'Chords']].map(([k, l]) => {
    const all = E.poolFor(k, { ...cfg, notes: { keys: 'All' }, intervals: { max: 12, dir: 'Both' }, chords: { major: true, minor: true, dom7: !!cfg.chords.dom7 } });
    return row(l, '', `<span class="meta num">${all.filter((x) => E.mastery(d.items[x]) === 3).length} of ${all.length} solid</span>`);
  }).join('');
  // Weak points: only items that are weak on their own answers (under 90 % first try, none yet, or slow); until 0.22.5 every
  // item not solid yet was listed, so a beginner saw six "weak points" at 100 % (1 of 1 first try).
  const isWeak = (s) => { const a = E.indAcc(s); return a === null || a < 0.9 || s.avg > 2500; };
  const weak = E.weakest(d.items, 40).filter((k) => isWeak(d.items[k])).slice(0, 6);
  return topChip('Progress', S.midi) + `<div class="scroll">${practiceBlock(S, rep, today)}<div class="grid g3">
   <div class="blk"><p class="cap">First try on your own · 7 days</p><div class="kpi num" id="indAcc">${pct(acc, tot)}</div><div class="meta">${tot ? `${acc} of ${tot} tasks` + (wlog.length > tot ? ` · ${wlog.length - tot} retries, repeats and hinted tasks not counted` : '') : other ? 'Counts Notes, Read notes, Intervals and Chords tasks: none this week. By feel and the drills show in their own results.' : 'Play a round to see it.'}</div><svg class="spark" viewBox="0 0 300 56">${last.length ? `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--acc)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>` : ''}</svg></div>
   <div class="blk"><p class="cap">Median time · 7 days</p><div class="kpi num">${med ? fmt(med) : '—'}</div><div class="meta">${empty ? 'Play a round to see it.' : med ? 'per answer, the tasks of the KPI before' : 'no task rounds this week'}</div></div>
   <div class="blk"><p class="cap">Rounds</p><div class="kpi num">${d.rounds.length}</div><div class="meta">${wk.length} this week</div></div></div>
   <div class="grid g2"><div class="blk"><p class="cap">Notes · mastery</p>${empty && !Object.keys(d.items).length ? '<div class="empty">Notes appear here after your first round.</div>' : `<div class="heat">${heat}</div><div class="meta" style="margin-top:10px;display:flex;gap:12px;flex-wrap:wrap"><span>Grey new</span><span style="color:var(--neg)">Red weak</span><span style="color:var(--acc)">Amber learning</span><span style="color:var(--pos)">Green solid</span></div>`}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">Coverage</p>${kinds}</div></div>
   <div class="grid g2"><div class="blk flush"><p class="cap" style="padding-top:10px">Weak points</p>${weak.length ? weak.map((k) => { const s = d.items[k], i = s.ind || { n: 0, first: 0 }; return row(esc(E.itemLabel(k, cfg.blackNames)), i.n ? `${i.first} of ${i.n} first try on your own` : 'no answer on your own yet', `<span class="meta num">${pct(i.first, i.n)} · ${s.avg ? fmt(s.avg) : '—'}</span>`); }).join('') : '<div class="empty">Nothing weak yet.</div>'}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">History</p>${empty ? '<div class="empty">No rounds yet.</div>' : d.rounds.slice(-10).reverse().map(roundRow).join('')}</div></div>
   <div class="btns"><button class="btn" data-act="sheet" data-v="export">Back up progress</button><button class="btn" data-act="sheet" data-v="import">Restore</button><button class="btn" data-act="export-stats">Export full stats</button></div></div>`;
}

function installRow(S) {
  const i = S.install ? S.install() : {};
  if (i.standalone) return row('Install app', 'Running as an installed app', '<span class="meta">Installed</span>');
  if (i.canInstall) return tapRow('data-act="install"', 'Install app', 'Add Piano to the home screen, works offline', '<span class="meta">›</span>');
  if (i.ios) return row('Install app', 'Share › Add to Home Screen. Web MIDI does not work in iOS Safari or its installed app; use a MIDI browser for the piano.', '');
  return row('Install app', 'Use the browser menu › Install app or Add to Home screen', '');
}

// Metronome on piano (0.13.0, trial): one switch, a status line, and a test once a Roland piano answered.
function pianoMetroRows(S, cfg) {
  const m = S.midi, p = S.pm ? S.pm() : { phase: 'off' };
  const sw2 = `<button class="sw" role="switch" aria-checked="${!!cfg.pianoMetro}" data-act="pm-tog" aria-label="Metronome on piano"></button>`;
  let meta;
  if (!cfg.pianoMetro) meta = m.sysexErr ? 'Piano control was not allowed. Tap the lock icon next to the address › Permissions › MIDI › Allow, then switch this on again.' : 'Trial, Roland pianos: songs use the piano\'s own metronome instead of the app click. The app sets its tempo and switches it on and off.';
  else if (!m.supported || !m.access) meta = 'Connect the piano first.';
  else if (!m.sysex) meta = 'Waiting for piano control permission.';
  else if (!midiOk(m) || !m.outputId) meta = 'Choose the piano as input and output.';
  else if (p.phase === 'ask') meta = 'Asking the piano…';
  else if (p.phase === 'none') meta = 'No Roland piano answered. Songs use the app click.';
  else if (p.ready) meta = esc(p.name) + ' answered' + (p.rtt != null ? ' · round trip ' + p.rtt + ' ms' : '') + (p.read != null ? ' · its metronome reads ' + (p.read ? 'on' : 'off') : '') + '. Songs: the Metronome switch now uses the piano.';
  else meta = 'Waiting for the piano.';
  return row('Metronome on piano', meta, sw2) + (cfg.pianoMetro && p.ready ? tapRow('data-act="pm-test"', 'Test piano metronome', '8 clicks at 80 bpm on the piano', '<span class="meta">›</span>') : '');
}

const midiErr = (e) => e === 'InvalidStateError'
  ? 'Chrome could not start MIDI (InvalidStateError). The Android MIDI service is stuck. In MIDI BLE Connect tap the red cross next to the piano and connect it again, close Chrome completely (recent apps, swipe away), open Piano, tap Allow MIDI.'
  : e === 'SecurityError' || e === 'NotAllowedError'
    ? 'MIDI is blocked for this site. Tap the lock icon next to the address, Permissions, allow MIDI, then try again.'
    : 'Access failed: ' + esc(e) + '. Allow MIDI in the site settings of this browser, then try again.';

export function vSettings(S, cfg) {
  return topChip('Settings', S.midi) + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="blk flush"><p class="cap" style="padding-top:10px">Training</p>${row('Auto-next', 'Move on after a correct answer', sw('autoNext', cfg.autoNext))}${row('Break offer', 'Suggest a short break when playing gets worse', sw('breakOffer', cfg.breakOffer !== false))}${row('Chord window', 'Time allowed between key presses', seg('window', [[150, '150'], [250, '250'], [400, '400 ms']], cfg.window))}${row('Black key names', '', seg('blackNames', [['sharp', '♯'], ['flat', '♭'], ['both', 'Both']], cfg.blackNames))}${row('Round length', '', seg('round', [[10, '10'], [20, '20'], [30, '30']], cfg.round))}${row('Song stage is passed after', 'Clean tries in a row, for Notes and for Rhythm', seg('song.solid', [[2, '2'], [3, '3'], [5, '5'], [8, '8']], cfg.song.solid))}</div>
   ${S.recSet ? S.recSet() : ''}
   </div>
   <div class="grid"><div class="blk flush"><p class="cap" style="padding-top:10px">Piano</p>${row('Device', '', chip(S.midi))}${pianoMetroRows(S, cfg)}${tapRow('data-act="mictest"', 'Microphone test', 'Check how this phone records the piano', '<span class="meta">›</span>')}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">App</p>${installRow(S)}${tapRow('data-act="check-update"', 'Check for updates', S.checking ? 'Checking…' : 'Version ' + APP_VERSION, '<span class="meta">' + (S.newVersion ? 'Update ready' : '›') + '</span>')}${S.newVersion ? tapRow('data-act="reload"', 'Update now', 'Reload with the new version', '<span class="meta">›</span>') : ''}</div>
   ${S.recSet2 ? S.recSet2() : ''}
   ${BK.blockHtml(S.bk, S)}<div class="blk flush"><p class="cap" style="padding-top:10px">Data</p>${tapRow('data-act="sheet" data-v="export"', 'Back up progress', 'Copy as JSON', '<span class="meta">›</span>')}${tapRow('data-act="export-stats"', 'Export full stats', 'Every attempt and setting as JSON, for analysis', '<span class="meta">›</span>')}${tapRow('data-act="sheet" data-v="import"', 'Restore', 'Paste JSON or open a file, merge with this device', '<span class="meta">›</span>')}${row('Key history', arcLine(S.arcInfo), '')}</div></div></div></div>`;
}

// Settings › Data (0.39.0): where the song attempts are kept on this device.
function arcLine(a) {
  if (!a || a.state === 'opening') return 'Opening…';
  if (a.state === 'on') return a.n + ' song attempt' + (a.n === 1 ? '' : 's') + ' kept with every key on this device' + (a.persisted === false ? ' · the browser may clear it when space runs low' : '');
  if (a.state === 'error') return 'The archive failed to open: only the newest ' + E.MAX_RUNS + ' tries are kept';
  return 'This browser keeps no archive: only the newest ' + E.MAX_RUNS + ' tries are kept';
}

export function vSheet(S, d) {
  const s = S.sheet;
  if (!s) return '';
  const body = {
    export: `<div class="h2">Back up progress</div><p class="meta" style="margin:0">Each device keeps its own data. Copy this and restore it on another device: notes, drills, songs and settings.</p><textarea class="code" id="sheetText" readonly>${esc(E.toBackup(d, S.backupExtra ? S.backupExtra() : null))}</textarea><p class="meta" style="margin:0">Save as file also carries the whole key history of every song attempt.</p><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Close</button><button class="btn" data-act="backup-file">Save as file</button><button class="btn pri" data-act="copyjson">Copy JSON</button></div>`,
    import: `<div class="h2">Restore</div><p class="meta" style="margin:0">Paste a backup or a full stats file. Newer records win per item and per song; nothing on this device is deleted. Settings come from the backup, except the piano connection and delay of this device.</p><textarea class="code" id="sheetText" placeholder="Paste JSON here"></textarea><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Cancel</button><button class="btn" data-act="restore-file">Open file</button><button class="btn pri" data-act="merge">Merge</button></div>`,
    xstats: `<div class="h2">Export full stats</div><p class="meta" style="margin:0">A JSON file for analysis: every setting, task and song summary, and the song attempts with every key.${S.arcInfo && S.arcInfo.state === 'on' ? ' ' + S.arcInfo.n + ' attempts are kept on this device.' : ''}</p><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Cancel</button><button class="btn" data-act="export-stats" data-v="all">Everything</button><button class="btn pri" data-act="export-stats" data-v="${E.HIST_DAYS}">Last ${E.HIST_DAYS} days</button></div>`,
    done: `<div class="h2">Merged</div><p class="meta" style="margin:0">${S.mergeInfo}</p><div class="btns eq"><button class="btn" data-act="undo-merge">Undo</button><button class="btn pri" data-act="sheet" data-v="">Done</button></div>`,
  }[s];
  return `<div class="sheetbg" data-act="sheet" data-v="" data-bg><div class="sheet">${body}</div></div>`;
}

/* ---------- By feel (0.12.0): Practice > Notes > Mode By feel ---------- */
const LOCK = '<svg class="lock-i" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const FEEL_MODES = { course: 'Step by step from zero: each key shown first, then the help fades', classic: 'Find the key, with hints and the on-screen keys', feel: 'Find keys without looking: one note per beat, no keys on the screen', shift: 'Move the whole hand without looking: land a position or a bass note on the beat' };
const feelRow = (cfg) => { const m = FEEL_MODES[cfg.notes.mode] ? cfg.notes.mode : 'classic'; return row('Mode', FEEL_MODES[m], DV.segH('notes.mode', [['course', 'Learn' + DV.NW], ['classic', 'Classic'], ['feel', 'By feel'], ['shift', 'Shifts']], m)); };
export const feelSel = (S, lad) => Math.max(0, Math.min(S.feelSel == null ? lad.open - 1 : S.feelSel, lad.open - 1));

// Task Notes | Moves (0.24.0): Moves is a second ladder next to the seven octave steps (drillviews.js vMovesSetup)
const kindRow = (cfg) => row('Task', cfg.feel.kind === 'moves' ? 'Each note is a step, a skip or a jump from the note before. Your hand travels, the eyes stay on the screen' : 'Any key of the step, in random order', DV.segH('feel.kind', [['notes', 'Notes'], ['moves', 'Moves' + DV.NW]], cfg.feel.kind === 'moves' ? 'moves' : 'notes'));
function vFeelSetup(S, cfg, data, tabRow) {
  if (cfg.feel.kind === 'moves') return DV.vMovesSetup(S, data, feelRow(cfg), kindRow(cfg), tabRow);
  const F = E.FEEL, lad = E.feelLadder(data.feel, cfg.feel.keys), sel = feelSel(S, lad), s = E.LADDER[sel], cur = E.feelStep(lad, sel), white = cfg.feel.keys !== 'All', beat = 60000 / cur.bpm;
  const left = `<div class="blk flush">${feelRow(cfg)}${kindRow(cfg)}${row('Keys', white ? 'White keys only. Black keys come later' : 'White and black keys', seg('feel.keys', [['White', 'White'], ['All', 'All']], white ? 'White' : 'All'))}${row('Black key names', '', seg('blackNames', [['sharp', '♯'], ['flat', '♭'], ['both', 'Both']], cfg.blackNames))}</div>
    <div class="blk flush"><p class="cap" style="padding-top:10px">Steps</p>${DV.ladderHtml(E.LADDER, lad.open, sel, 'feel-step', (i, st) => E.feelStep(lad, i).bpm + (st === 'done' ? ' bpm' : ' bpm now'))}
    <p class="meta" style="margin:4px 0 12px">The next step opens after a round with at most ${F.SLIP} miss at ${F.GOAL} bpm. You can go back to any open step.</p></div>`;
  const right = `<div class="blk" style="align-self:start"><p class="cap">Step ${sel + 1} of ${E.LADDER.length}</p><div class="h2">${esc(s.t)}</div><div class="meta" style="margin:2px 0 12px">${s.range} · ${white ? 'white keys' : 'all keys'} · random order from the first note</div>
     <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px"><div><div class="kpi num">${cur.bpm}</div><div class="meta">bpm · a beat is ${fmt(beat)}</div></div><div><div class="kpi num">${F.ROUND}</div><div class="meta">notes</div></div></div>
     <p class="cap" style="margin-top:4px">Tempo after a round ${DV.NEW}</p>${DV.ruleHtml(beat)}
     <p class="meta" style="margin:0 0 14px">Counts for the skill Key without looking: a round with at most ${F.SLIP} miss at ${F.PRACTICED} bpm in these octaves.</p>
     <button class="btn pri lg" style="width:100%" data-act="feel-start" data-v="${sel}">Start</button></div>`;
  return `<div class="scroll"><div class="grid g21"><div class="grid">${tabRow}${left}</div>${right}</div></div>`;
}

// Drill screen: the frame only. app.js paints #feel (feelCard) and the counters on every beat.
export function vFeel(S) {
  const D = S.feel;
  return `<div class="top"><button class="btn sq" data-act="feel-close" aria-label="Close">×</button><div class="bar"><i id="pbar" style="width:0%"></i></div><span class="meta num" id="pcount"></span><span class="chip acc num bpm">${D.bpm} bpm</span><button class="btn" data-act="feel-pause" id="pauseBtn">Pause</button></div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk feel" id="feel"></div>
   <div class="stats"><span id="sAcc"></span><span class="num">${D.bpm} bpm</span><span id="sMed"></span></div>
  </div><div class="side2"><div class="blk"><p class="cap">This round</p><div class="kpi num" id="sAcc2">—</div><div class="meta">clean so far</div><div class="kpi num" id="sFast" style="margin-top:12px">—</div><div class="meta">under 1 s</div></div><div class="blk flush"><p class="cap" style="padding-top:10px">Answers</p><div id="alog"><div class="empty">Each answer shows here with its time.</div></div></div></div></div></div>`;
}

const feelName = (m, bn) => E.pcName(m % 12, bn).replace(' / ', '/');
const feelId = (m, bn) => feelName(m, bn) + E.octaveOf(m);
const handTag = (h) => (h === 'r' ? '<span class="hand r">Right hand</span>' : '<span class="hand l">Left hand</span>');
// Small keyboard of the step's octaves, only after a miss: target orange, a wrong key inside it red.
function feelKb(step, target, wrong) {
  const W = 14, H = 52;
  let x = 0, wk = '', bk = '';
  for (const o of E.LADDER[step].oct) for (const pc of [0, 2, 4, 5, 7, 9, 11]) {
    const m = E.feelMidi(pc, o), cls = m === target ? 'tgt' : m === wrong ? 'bad' : '';
    wk += `<rect class="wk ${cls}" x="${x}" y="0" width="${W}" height="${H}" rx="1.5"/>`;
    if (pc === 0) wk += `<text x="${x + W / 2}" y="${H - 5}">C${o}</text>`;
    if (![4, 11].includes(pc)) { const b = m + 1, bc = b === target ? 'tgt' : b === wrong ? 'bad' : ''; bk += `<rect class="bk ${bc}" x="${x + W - 4.5}" y="0" width="9" height="${H * 0.6}" rx="1"/>`; }
    x += W;
  }
  return `<div class="kb"><svg viewBox="-1 -1 ${x + 2} ${H + 2}">${wk}${bk}</svg></div>`;
}
export const FEEL_C = 2 * Math.PI * 46;
export function feelCard(D, bn) {
  const F = E.FEEL, s = E.LADDER[D.step];
  const ring = (frac, cls) => `<svg viewBox="0 0 100 100"><circle class="tr" cx="50" cy="50" r="46"/><circle class="pr ${cls || ''}" cx="50" cy="50" r="46" stroke-dasharray="${FEEL_C}" stroke-dashoffset="${FEEL_C * (1 - frac)}" id="prg"/></svg>`;
  let h;
  if (D.st === 'count') {
    h = `<div class="k">Get ready · eyes on the screen</div><div class="ring beat" id="ring">${ring(0)}<div class="nname cnt">${D.count}</div></div><div class="fl m">${s.range} · ${D.bpm} bpm · first note on the next beat</div>`;
  } else {
    const x = D.cur, st = D.st, bad = st === 'bad' || st === 'late', c = st === 'ok' ? 'ok' : bad ? 'bad' : '';
    const nm = feelName(x.m, bn), id = feelId(x.m, bn);
    // Quiet after a miss: the keyboard and the answer show only when this same note was missed twice in the round.
    const again = bad && (D.res || []).filter((r) => !r.ok && r.m === x.m).length >= 2;
    const fl = st === 'ok' ? `<div class="fl ok">${fmt(D.ms)}${D.ms < F.UNDER ? ' · under 1 s' : D.ms > F.FAST ? ' · slow' : ''}</div>`
      : st === 'late' ? `<div class="fl bad">Too late${again ? ` · ${id} is here` : ''}</div>`
      : st === 'bad' ? `<div class="fl bad">You played ${esc(feelId(D.wrong, bn))}${again ? ` · ${id} is here` : ''}</div>`
      : '<div class="fl m">Play before the ring closes</div>';
    h = `<div class="k">Step ${D.step + 1} · ${esc(s.t)}</div>${handTag(x.hand)}<div class="ring" id="ring">${ring(D.frac || 0, c)}<div class="nname ${c}${nm.length > 2 ? ' long' : ''}">${esc(nm)}<sub>${E.octaveOf(x.m)}</sub></div></div>${fl}${again ? `<div class="reveal">${feelKb(D.step, x.m, D.wrong)}</div>` : ''}`;
  }
  if (D.paused) h += `<div class="pausebg"><div class="h2">Paused</div><div class="meta">${D.away ? 'No key for 3 notes, so the round waits for you. ' : ''}${D.res.length} of ${D.total} notes played</div><div class="btns"><button class="btn" data-act="feel-end">End round</button><button class="btn pri" data-act="feel-resume">Resume</button></div></div>`;
  return h;
}
export const feelLog = (res, bn) => res.slice(-8).reverse().map((r) => `<div class="row" style="min-height:40px"><div class="g">${esc(feelId(r.m, bn))}</div><span class="meta num">${r.late ? 'late' : fmt(r.ms)}</span><span style="color:var(--${r.ok ? 'pos' : 'neg'});width:14px;text-align:right">${r.ok ? '✓' : '×'}</span></div>`).join('');

export function vFeelDone(S, bn) {
  const F = E.FEEL, M = S.feelSum, s = E.LADDER[M.step], beat = M.beatMs || 60000 / M.bpm, w = DV.tempoWords(M, beat);
  const hist = M.med ? M.hist.concat(M.med) : M.hist.slice(), mx = Math.max(...hist, 2500);
  const bars = hist.map((v, i) => { const now = M.med && i === hist.length - 1; return `<div class="db${now ? ' now' : ''}"><span class="v num">${(v / 1000).toFixed(1).replace('.', ',')}</span><i style="height:${Math.max(6, Math.round((v / mx) * 78))}%"></i><span>${now ? 'Now' : '−' + (hist.length - 1 - i - (M.med ? 0 : -1))}</span></div>`; }).join('');
  const head = M.unlock != null ? `Step ${M.unlock + 1} is open: ${esc(E.LADDER[M.unlock].t)}.${M.up !== M.bpm ? ` And ${M.bpm} → ${M.up} bpm here.` : ''}` : w.head;
  const opens = M.unlock == null && M.step === M.open - 1 && M.step < E.LADDER.length - 1 ? (M.bpm >= F.GOAL ? ` Step ${M.step + 2} opens after a round with at most ${F.SLIP} miss.` : ` Step ${M.step + 2} opens at ${F.GOAL} bpm.`) : '';
  const pri = M.unlock != null ? `<button class="btn pri" data-act="feel-start" data-v="${M.unlock}">Step ${M.unlock + 1}</button><button class="btn" data-act="feel-start" data-v="${M.step}">Stay on step ${M.step + 1}</button>` : `<button class="btn pri" data-act="feel-start" data-v="${M.step}">Another round · ${M.up} bpm</button>`;
  const oct = s.oct.length === 1 ? 'octave ' + s.oct[0] : s.oct.length === 2 ? 'octaves ' + s.oct.join(' and ') : 'octaves ' + s.oct[0] + ' to ' + s.oct[s.oct.length - 1];
  const miss = M.slowList || [];
  return top('Round done', '<button class="btn sq" data-act="feel-back" aria-label="Back">‹</button>', '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="banner ${M.unlock != null ? 'pos' : w.cls}" style="margin:0"><div class="g"><b>${head}</b>${opens}</div></div>
   <div class="blk"><p class="cap">By feel · step ${M.step + 1} · ${esc(s.t)}</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><div><div class="kpi num">${M.ok}/${M.n}</div><div class="meta">clean</div></div><div><div class="kpi num">${M.med ? fmt(M.med) : '—'}</div><div class="meta">median</div></div><div><div class="kpi num">${M.fast}</div><div class="meta">under 1 s</div></div></div></div>
   <div class="blk"><p class="cap">Why the tempo ${w.cap} ${DV.NEW}</p>${DV.beatShare(beat, M.med)}<p class="why">${w.why}</p></div>
   <div class="blk"><p class="cap">Missed or slow</p>${miss.length ? `<div class="chips">${miss.map((r) => `<span class="chip acc">${esc(feelId(r.m, bn))} · ${r.late ? 'late' : r.ok ? fmt(r.ms) : 'wrong key'}</span>`).join('')}</div><p class="meta" style="margin:10px 0 0">Slow means over ${fmt(F.FAST)}.</p>` : '<div class="empty">Everything was on the beat.</div>'}</div>
  </div><div class="grid">
   <div class="blk"><p class="cap">Median time · this step</p>${hist.length ? `<div class="trend dbars">${bars}</div>` : ''}${M.hist.length ? '' : '<p class="meta" style="margin:8px 0 0">Your first round on this step. The trend shows after the next one.</p>'}</div>
   <div class="blk"><p class="cap">Counts toward ${DV.NEW}</p>${row('Key without looking · ' + oct, `Practiced at ${F.PRACTICED} bpm with at most ${F.SLIP} miss`, `<span class="meta num">${Math.min(Math.max(M.bpm, M.up), F.PRACTICED)} of ${F.PRACTICED} bpm</span>`)}${row('Exact key · ' + oct, 'Every first-try answer also goes to the note stats', `<span class="meta num">${M.ok} of ${M.n}</span>`)}</div>
   <div class="btns eq"><button class="btn" data-act="feel-back">Steps</button>${pri}</div>
  </div></div></div>`;
}
