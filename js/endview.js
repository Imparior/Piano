// The screen that ends a round of any drill (mockup approved by Viktor 2026-12-28, "Lesson" end screen): ‹ and the drill's name, one
// big number, one line in words, the copper button and Done, then rows with a line under each. No plates, no labels.
// Pure HTML; a lesson hides the header (CSS .ehead), its own header stands there instead.
import { ICON } from './frameparts.js';
import { endRow, sec, two } from './todayview.js';

export const endRows = (rows, empty = '') => (rows.length ? `<div class="plrows">${rows.map(endRow).join('')}</div>` : `<p class="meta tnote">${empty}</p>`);
export const endFacts = (facts) => `<div class="efacts">${facts.map(([l, v]) => `<div class="frow"><span class="g">${l}</span><span class="num">${v}</span></div>`).join('')}</div>`;
// "Right hand, octave 4" after a comma: right hand, octave 4 (C and G stay)
const lc = (t) => String(t).replace(/(^|, )([A-Z])(?=[a-z])/g, (m, a, b) => a + b.toLowerCase()).replace(/ · /g, ', ');
export const endText = (t) => `<p class="meta tnote">${t}</p>`;
const secs = (list) => list.filter(Boolean).map(([cap, html]) => sec(cap) + html).join('');
// o = { name, sub (what was played), back (attributes of ‹ and Done), big (the number), unit (its words), line (html), btns (html, the
// copper one first), done (false = no Done), facts [[words, value]], left and right: lists of [heading, html] }
export function endView(o) {
  return `<header class="top ftop dhead ehead"><button class="ib dclose" ${o.back} aria-label="Back">${ICON.back}</button><div class="ltt"><h1>${o.name}</h1><span class="lgoal">Round done${o.sub ? ' · ' + lc(o.sub) : ''}</span></div></header>`
    + two(`<div class="hero">${o.big}${o.unit ? ` <span class="hunit">${o.unit}</span>` : ''}</div>${o.line ? `<p class="eline">${o.line}</p>` : ''}
      <div class="btns tgo">${o.btns || ''}${o.done === false ? '' : `<button class="btn" ${o.back}>Done</button>`}</div>
      ${o.facts && o.facts.length ? endFacts(o.facts) : ''}${secs(o.left || [])}`, secs(o.right || [])).replace('class="scroll two"', 'class="scroll two edone"');
}
