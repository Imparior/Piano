// Left hand memory screen (0.56.0, guided learning thread C, mockup "Left hand memory"): the left-hand position of every bar of
// a fragment from the real notes, and the exercises on them. Pure string builders, like views.js; app.js (section "Left hand
// memory") paints the live parts (prompt, keyboard, feedback) by id.
import { chip } from './views.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The bar buttons of the strip (repainted alone after an answer: the counts move).
export const lhStripHtml = (strip) => strip.map((b) => `<button class="lhb${b.known ? ' kn' : ''}" data-act="lhm-bar" data-v="${b.bar}" aria-pressed="${b.sel}" aria-label="Bar ${b.bar + 1}, ${esc(b.name)}">
    <span class="bn">Bar ${b.bar + 1}</span><span class="ps">${esc(b.name)}</span><span class="pt">${esc(b.letter)}${b.rep ? ' = bar ' + b.rep : ''}${b.more ? ' · ' + b.more + ' more' : ''}</span>${b.asked ? `<span class="as">${b.known ? '✓ ' : ''}${b.ok}/${b.asked}</span>` : ''}</button>`).join('');

// M = { title, midi, block: { text, prev, next }, strip: [{ bar, name, more, letter, rep, sel, known, asked, ok }], note,
//       ex: [{ id, label, on }], open: { line, btn } | null }
export function vLhm(S, M) {
  const strip = lhStripHtml(M.strip);
  const exs = M.ex.map((x) => `<button class="lhx${x.on ? ' now' : ''}" data-act="lhm-ex" data-v="${x.id}" aria-pressed="${x.on}">${esc(x.label)}</button>`).join('');
  const nav = (M.block.prev || M.block.next) ? `<div class="lhn"><button class="btn sm ghost" data-act="lhm-block" data-v="-1"${M.block.prev ? '' : ' disabled'} aria-label="Earlier bars">‹</button><button class="btn sm ghost" data-act="lhm-block" data-v="1"${M.block.next ? '' : ' disabled'} aria-label="Later bars">›</button></div>` : '';
  const open = M.open
    ? `<div class="blk lhopen"><div class="prompt"><div class="k">${esc(M.open.k)}</div><div class="big sm">${esc(M.open.title)}</div><div class="s">${esc(M.open.line)}</div></div><div class="btns"><button class="btn pri" data-act="lhm-open-ex">${esc(M.open.btn)}</button></div><p class="meta" style="margin:0">Opens the existing practice screen on these bars. Nothing about the notes changes.</p></div>`
    : `<div class="blk lhtask"><div class="prompt lhp"><div class="k" id="lhk"></div><div class="big sm" id="lhbig"></div><div class="s" id="lhs2"></div><div class="fb" id="lhfb">&nbsp;</div></div>
    <div class="kb" id="kbw"></div><div id="lhres"></div>
    <div class="btns eq"><button class="btn" data-act="lhm-hint" id="lhhint">Hint</button><button class="btn" data-act="lhm-listen" id="lhlisten">Listen</button><button class="btn" data-act="lhm-next" id="lhnext">Next</button></div></div>`;
  return `<div class="top"><button class="btn sq" data-act="lhm-back" aria-label="Back">‹</button><h1>Left hand memory</h1>${chip(S.midi)}</div>
  <div class="scroll"><div class="lhm">
   <div class="blk"><div class="lhh"><p class="cap" style="margin:0" title="${esc(M.title)}">Positions by bar · ${esc(M.block.text)}</p>${nav}</div>
    <div class="lhs" id="lhs">${strip}</div><p class="meta" style="margin:8px 0 0">${esc(M.note)}</p></div>
   <div class="lhxs" role="group" aria-label="Exercises">${exs}</div>
   ${open}
  </div></div>`;
}

// Rebuild result: one row per position, what was asked and, when it was wrong, what was played. rows = [{ ok, bar, name, got }]
export function lhResult(rows) {
  return `<div class="lhr">${rows.map((r) => `<div class="lhrr ${r.ok ? 'ok' : 'bad'}"><span class="d">${r.ok ? '\u2713' : '\u2717'}</span><span class="g"><b>${esc(r.bar)}</b> ${esc(r.name)}${r.ok ? '' : `<span class="meta"> \u00b7 ${r.got ? 'you played ' + esc(r.got) : 'not played'}</span>`}</span></div>`).join('')}</div>`;
}
