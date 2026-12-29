// The one bar map (new look, stage 6, mockup approved by Viktor 2026-12-28 "Да, как в макете"): 4 + 4 bars a row, the fuller
// the cell the better the bar is known, copper = goes wrong lately, a copper tick = he stops between these two bars. The
// eight status words (barword.js) stay in the bar's details; their eight colours are gone. The class .w-<word> carries the
// fill (css/style.css), so a bar looks the same on the Songs screen, the song screen and the lesson's start screen.

// cells = one HTML string per bar, in order. A gap after every fourth bar of a row, as the music is phrased.
export function barGrid(cells, cls = '', attrs = '') {
  const out = [];
  for (let i = 0; i < cells.length; i += 8) {
    const row = cells.slice(i, i + 8);
    while (row.length < 8) row.push('<span></span>');
    out.push(...row.slice(0, 4), '<span></span>', ...row.slice(4));
  }
  return `<div class="bmap${cls ? ' ' + cls : ''}" ${attrs}>${out.join('')}</div>`;
}

// What the fill, the copper and the tick mean. ticks: only when a tick is on the map.
export const barLegend = (ticks = false, more = '') => `<div class="blgd"><span><i class="f"></i>The fuller, the better you know it</span><span><i class="w"></i>Goes wrong lately</span>${ticks ? '<span><i class="j"></i>You stop between these bars</span>' : ''}${more}</div>`;

// Bars the player stops after (0-based): the open seams of these hands, from the facets behind the words.
export function openCuts(F, hands) {
  const cut = new Set();
  for (const [, r] of F.seams) if (r.hands === hands && r.state === 'open' && r.bar > 0) cut.add(r.bar - 1);
  return cut;
}
