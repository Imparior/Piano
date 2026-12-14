// Staff course screens (0.31.0): the staff drawn with real Bravura glyphs (clefs, whole notes, accidentals), the
// explanation cards, the course round, its result and the course card of Practice › Read notes. Pure string builders,
// like views.js; app.js (section "Staff course") paints the live parts.
import * as E from './engine/index.js';
import { GLYPHS } from './glyphs.js';
import { chip, fmt } from './views.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SP = 10, SC = SP / 250, HEAD = GLYPHS.noteheadWhole.w * SC, COL = 46, MIN_COLS = 4;
const LET = 'CDEFGAB';
// Staff step of a note (white-key steps, 0 = C4) as written: the letter of its name decides (F♯4 sits on F).
export function stepOfName(m, name) {
  const nm = name || E.noteName(m), li = LET.indexOf(nm[0]), nat = [0, 2, 4, 5, 7, 9, 11][li], acc = /♯|#/.test(nm) ? 1 : /♭/.test(nm) ? -1 : 0;
  return (Math.round((m - acc - nat) / 12) - 5) * 7 + li;
}
const glyph = (name, x, y, cls = '') => `<path class="gl${cls ? ' ' + cls : ''}" transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${SC})" d="${GLYPHS[name].d}"/>`;
// y of a step on a staff: treble bottom line E4 (step 2), bass bottom line G2 (step -10); off = where that staff starts.
const yOf = (clef, s, off) => off + 70 - (s - (clef === 'bass' ? -10 : 2)) * 5;
const ledgers = (clef, s) => {
  const out = [];
  if (clef === 'treble') { for (let l = 0; l >= s; l -= 2) out.push(l); for (let l = 12; l <= s; l += 2) out.push(l); } else { for (let l = 0; l <= s; l += 2) out.push(l); for (let l = -12; l >= s; l -= 2) out.push(l); }
  return out;
};

// One staff (treble or bass) or the grand staff with notes in columns.
// o = { clef: 'treble' | 'bass' | 'grand', cols: [[{ m, name, cls, staff ('treble' | 'bass', for the grand staff), label }]],
//       key: 'G' | 'F' | 'Gm' | 'Dm' (key signature), names: true (labels under the columns), caret: column with the caret,
//       hiLine: step of a line drawn in the accent colour, nums: [line numbers 1-5 shown], taps: 'lines' (lines and
//       spaces answer taps, data-v L1..L5 / S1..S4) | 'notes' (each column answers, data-v = column), width: columns
//       to leave room for, aria }
export function srStaff(o) {
  const grand = o.clef === 'grand', staves = grand ? [['treble', 0], ['bass', 80]] : [[o.clef, 0]];
  const keyW = o.key === 'Gm' ? 24 : o.key ? 14 : 0, x0 = (grand ? 18 : 6), xc = x0 + 6, xn = x0 + 52 + keyW;
  // at least MIN_COLS wide so one note is drawn at the size of a line of notes; fewer columns sit in the middle
  const n = (o.cols || []).length, ncols = Math.max(o.width === undefined ? MIN_COLS : o.width, n, 1), w = xn + ncols * COL - 6, pad = ((ncols - n) * COL) / 2;
  const top = grand ? -10 : -12, h = grand ? 190 : 116;
  const out = [`<svg class="srs${grand ? ' grand' : ''}" viewBox="0 ${top} ${w} ${h}" role="img" aria-label="${esc(o.aria || (grand ? 'Grand staff' : (o.clef === 'bass' ? 'Bass' : 'Treble') + ' staff'))}">`];
  for (const [clef, off] of staves) {
    for (let i = 0; i < 5; i++) {
      const y = off + 70 - i * 10, s = (clef === 'bass' ? -10 : 2) + i * 2;
      out.push(`<line class="sl${o.hiLine === s && (!grand || clef === (o.hiStaff || 'treble')) ? ' hi' : ''}" x1="${x0}" x2="${w}" y1="${y}" y2="${y}"/>`);
      if ((o.nums || []).includes(i + 1)) out.push(`<text class="lnum" x="${x0 - 3}" y="${y + 3.5}">${i + 1}</text>`);
    }
    out.push(`<line class="sl" x1="${x0}" x2="${x0}" y1="${off + 30}" y2="${off + 70}"/><line class="sl" x1="${w}" x2="${w}" y1="${off + 30}" y2="${off + 70}"/>`);
    out.push(clef === 'bass' ? glyph('fClef', xc, off + 40) : glyph('gClef', xc, off + 60));
    if (o.key === 'G') out.push(glyph('accidentalSharp', x0 + 40, yOf(clef, clef === 'bass' ? -4 : 10, off)));
    if (o.key === 'F' || o.key === 'Dm' || o.key === 'Gm') out.push(glyph('accidentalFlat', x0 + 41, yOf(clef, clef === 'bass' ? -8 : 6, off)));
    if (o.key === 'Gm') out.push(glyph('accidentalFlat', x0 + 51, yOf(clef, clef === 'bass' ? -5 : 9, off)));
  }
  if (grand) out.push(`<line class="sl" x1="${x0}" x2="${x0}" y1="30" y2="150"/><path class="brace" d="M${x0 - 4} 30 C${x0 - 14} 40 ${x0 - 4} 80 ${x0 - 13} 90 C${x0 - 4} 100 ${x0 - 14} 140 ${x0 - 4} 150"/>`);
  if (o.taps === 'lines') {
    const [clef, off] = staves[0];
    for (let i = 0; i < 5; i++) out.push(`<rect class="tap" data-act="sr-tap" data-v="L${i + 1}" x="${x0}" y="${off + 70 - i * 10 - 2.5}" width="${w - x0}" height="5"/>`);
    for (let i = 0; i < 4; i++) out.push(`<rect class="tap" data-act="sr-tap" data-v="S${i + 1}" x="${x0}" y="${off + 70 - i * 10 - 7.5}" width="${w - x0}" height="5"/>`);
    void clef;
  }
  const labelY = grand ? 172 : o.clef === 'bass' ? 94 : 100;
  (o.cols || []).forEach((col, i) => {
    const x = xn + pad + i * COL + COL / 2 - 6;
    if (o.taps === 'notes') out.push(`<rect class="tap" data-act="sr-tap" data-v="N${i}" x="${x - COL / 2 + 2}" y="${top}" width="${COL - 4}" height="${h}"/>`);
    const placed = col.map((n) => { const clef = grand ? n.staff || E.clefOf(n.m) : o.clef, off = grand && clef === 'bass' ? 80 : 0, s = stepOfName(n.m, n.name); return { ...n, clef, off, s, y: yOf(clef, s, off) }; });
    // notes a step apart in one column (a second) sit on both sides of the stem line, as in print
    placed.sort((a, b) => a.s - b.s);
    placed.forEach((n, k) => { n.dx = k && placed[k - 1].s === n.s - 1 && !placed[k - 1].dx ? HEAD - 1 : 0; });
    for (const n of placed) {
      const hx = x - HEAD / 2 + (n.dx || 0) + (n.shift || 0);
      for (const l of ledgers(n.clef, n.s)) out.push(`<line class="sl led" x1="${(hx - 4).toFixed(1)}" x2="${(hx + HEAD + 4).toFixed(1)}" y1="${yOf(n.clef, l, n.off)}" y2="${yOf(n.clef, l, n.off)}"/>`);
      const acc = n.acc || (/♯/.test(n.name || '') ? 'accidentalSharp' : /♭/.test(n.name || '') ? 'accidentalFlat' : /♮/.test(n.name || '') ? 'accidentalNatural' : '');
      if (acc && !n.noAcc) out.push(glyph(acc, hx - (acc === 'accidentalFlat' ? 11 : 13), n.y, n.cls));
      out.push(glyph('noteheadWhole', hx, n.y, 'nh' + (n.cls ? ' ' + n.cls : '')));
      if (n.label) out.push(`<text class="nl ${n.cls || ''}" x="${(hx + HEAD / 2).toFixed(1)}" y="${n.labelY || (n.cls === 'bad' && n.shift ? labelY + 11 : labelY)}">${esc(n.label)}</text>`);
    }
    if (o.caret === i) out.push(`<path class="car" d="M${x - 5} ${labelY + 9} L${x + 5} ${labelY + 9} L${x} ${labelY + 3} Z"/>`);
  });
  return out.join('') + '</svg>';
}

const closeBtn = (act) => `<button class="btn sq" data-act="${act}" aria-label="Close">×</button>`;
const top = (t, left, right) => `<div class="top">${left || ''}<h1>${t}</h1>${right === undefined ? '' : right}</div>`;
const row = (t, m, right) => `<div class="row"><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</div>`;
// The six help stages of a note as dots: filled = reached.
export const levelDots = (lv) => `<span class="lvd" title="${esc(E.SR_LEVELS[lv] || '')}">${[1, 2, 3, 4, 5, 6].map((i) => `<i class="${i <= lv ? 'on' : ''}"></i>`).join('')}</span>`;

// The round screen. app.js fills #sk (what to do), #slv (the note's stage), #sst (staff), #ss (help line), #sf
// (feedback), #sdir (Higher / Same / Lower for the direction drill), the keyboard and the side panel.
export function vSread(S) {
  return `<div class="top">${closeBtn('sr-close')}<div class="bar"><i id="pbar" style="width:0%"></i></div><span class="meta num" id="pcount"></span>${chip(S.midi)}</div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk"><div class="prompt"><div class="k" id="sk"></div><div class="srlv" id="slv"></div><div class="srbox" id="sst"></div><div class="s" id="ss"></div><div class="fb" id="sf">&nbsp;</div>
    <div class="btns eq srdir" id="sdir" hidden><button class="btn" data-act="sr-dir" data-v="down">↓ Lower</button><button class="btn" data-act="sr-dir" data-v="same">= Same</button><button class="btn" data-act="sr-dir" data-v="up">↑ Higher</button></div></div></div>
   <div class="blk" style="padding:12px"><div class="kb" id="kbw"></div></div>
   <div class="btns eq"><button class="btn ghost" data-act="sr-show" id="sshow">Show me</button><button class="btn pri" data-act="sr-next" id="snext" hidden>Next</button></div>
  </div><div class="side2"><div class="blk"><p class="cap">This round</p><div class="kpi num" id="sAcc">—</div><div class="meta">right first try, without help</div></div><div class="blk flush"><p class="cap" style="padding-top:10px">Help on each note</p><div id="snotes"></div></div></div></div></div>`;
}
// The notes of the unit and their stage (side panel and result).
export const notesList = (notes) => (notes.length ? notes.map((n) => row(esc(n.name), esc(E.SR_LEVELS[n.lv] || ''), levelDots(n.lv))).join('') : '<div class="empty" style="padding:12px 0">Notes you know, mixed.</div>');

// An explanation card. app.js paints #ik (step line), #ist (staff), #ii (instruction), #if (feedback) and the keys.
export function vSreadIntro(S) {
  const I = S.sri, def = E.SR_INTROS.find((x) => x.id === I.id) || {};
  return `<div class="top">${closeBtn('sr-iclose')}<h1>${esc(def.t || 'The staff')}</h1><span class="meta num">${I.k + 1} of ${I.ids.length}</span>${chip(S.midi)}</div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk"><div class="prompt"><div class="k" id="ik"></div><div class="srbox intro" id="ist"></div><div class="s" id="ii"></div><div class="fb" id="if">&nbsp;</div></div></div>
   <div class="blk" style="padding:12px" id="ikb"><div class="kb" id="kbw"></div></div>
   <div class="btns eq"><button class="btn ghost" data-act="sr-ilisten" id="ilisten">Listen</button><button class="btn pri" data-act="sr-inext" id="inext" disabled>Next</button></div>
  </div></div></div>`;
}

// The result of a round.
export function vSreadDone(S) {
  const M = S.srSum, u = E.srUnit(M.unit) || {};
  const head = `<div class="banner${M.share >= 0.9 && M.n ? ' pos' : ''}" style="margin:0"><div class="g"><b>${M.n ? M.ok + ' of ' + M.n + ' right first try without help.' : 'Taught with help this round.'}</b> ${esc(M.verdict)}</div></div>`;
  const ups = M.ups.map((x) => `<span class="chip pos">${esc(x.name)} · ${esc(E.SR_LEVELS[x.lv])}</span>`).join('') + M.downs.map((x) => `<span class="chip acc">${esc(x.name)} · help back</span>`).join('');
  const mix = M.mix.slice(0, 4).map((x) => `<span class="chip acc">${esc(x.want)} played as ${esc(x.got)}${x.n > 1 ? ' · ' + x.n + '×' : ''}</span>`).join('');
  return top('Round done', '<button class="btn sq" data-act="sr-back" aria-label="Back">‹</button>', '') + `<div class="scroll"><div class="grid g2"><div class="grid">${head}
   <div class="blk"><p class="cap">Staff course · ${esc(u.t || '')}</p><div class="k3"><div><div class="kpi num">${M.n ? M.ok + '/' + M.n : '—'}</div><div class="meta">first try, no help</div></div><div><div class="kpi num">${M.helped}</div><div class="meta">with help</div></div><div><div class="kpi num">${M.med ? fmt(M.med) : '—'}</div><div class="meta">median answer</div></div></div></div>
   <div class="blk"><p class="cap">Help changed</p>${ups ? `<div class="chips">${ups}</div>` : '<div class="empty">No change this round.</div>'}${M.wait.length ? `<p class="why">Tomorrow: ${esc(M.wait.join(', '))} once more without help, to see if it stayed.</p>` : ''}</div>
   <div class="blk"><p class="cap">Mixed up</p>${mix ? `<div class="chips">${mix}</div>` : '<div class="empty">Nothing mixed up.</div>'}</div>
  </div><div class="grid">
   <div class="blk flush"><p class="cap" style="padding-top:10px">Help on each note</p>${notesList(M.notes)}</div>
   <div class="btns eq"><button class="btn" data-act="sr-back">Course</button><button class="btn pri" data-act="sr-start" data-v="${esc(M.next || M.unit)}">${M.next && M.next !== M.unit ? 'Next: ' + esc((E.srUnit(M.next) || {}).t || '') : 'Another round'}</button></div>
  </div></div></div>`;
}

// Practice › Read notes › Course: units with their state, the explanations, Start.
export function sreadSetup(C, tabRow, modeRow) {
  const sel = C.units.find((u) => u.id === C.sel) || C.units[0];
  const lad = `<div class="lad">${C.units.map((u, i) => `<button class="lstep ${u.state === 'done' ? 'done' : u.state === 'lock' ? 'lock' : 'now'}${u.id === sel.id ? ' sel' : ''}" data-act="sr-unit" data-v="${u.id}"><span class="lnum">${u.state === 'done' ? '✓' : i + 1}</span><span class="g"><span class="t">${esc(u.t)}</span><div class="meta">${esc(E.srText(u))}</div></span><span class="r">${u.state === 'done' ? 'Practiced' : u.state === 'lock' ? 'Later' : u.of ? u.got + ' of ' + u.of : ''}</span></button>`).join('')}</div>`;
  const intros = E.SR_INTROS.map((x) => `<button class="chip${C.seen[x.id] ? '' : ' acc'}" data-act="sr-intro" data-v="${x.id}">${esc(x.t)}</button>`).join('');
  const left = `<div class="blk flush">${modeRow}</div><div class="blk flush"><p class="cap" style="padding-top:10px">Staff course</p>${lad}</div>`;
  const right = `<div class="blk" style="align-self:start"><p class="cap">${sel.state === 'done' ? 'Practiced · play it again any time' : sel.state === 'lock' ? 'Comes later · you can try it now' : 'Next'}</p><div class="h2">${esc(sel.t)}</div><div class="meta" style="margin:2px 0 12px">${esc(E.srText(sel))}</div>
    ${sel.notes.length ? `<div style="margin:0 0 12px">${notesList(sel.notes)}</div>` : ''}
    <p class="meta" style="margin:0 0 14px">Play on the piano. A new note shows its name and key first; the help goes away as you get it right and comes back after a miss. No clock.</p>
    <button class="btn pri lg" style="width:100%" data-act="sr-start" data-v="${sel.id}">Start</button>
    ${C.piece ? `<p class="cap" style="margin-top:16px">From your piece</p><button class="btn" style="width:100%" data-act="sr-start" data-v="pc">Notes from your piece · ${C.piece} ${C.piece === 1 ? 'note' : 'notes'}</button><p class="meta" style="margin:6px 0 0">${esc(E.srText(E.SR_PIECE))}</p>` : ''}
    <p class="cap" style="margin-top:16px">How the staff works</p><div class="chips">${intros}</div></div>`;
  return `<div class="scroll"><div class="grid g21"><div class="grid">${tabRow}${left}</div>${right}</div></div>`;
}
