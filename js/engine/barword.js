// One set of status words and colours for a bar on every screen (0.73.0, big check F8, claim z02): the Songs list, the song
// screen (bar map, pill, Progress, bar sheet) and Start Learning read the same facets (facets.js barFacets) and show the
// same word. The word = the shown name of the facet ladder; a bar with mastery's attention flag (a stop or wrong key in 3
// of the last 5 times, worse, stuck, a seam, cold, slipped, hands) says "Needs attention" instead. Colours: css .w-<word>.
//   F = barFacets() result. A null word = no notes for this hand.
import { SHOWN, SHOWN_NAME, shownRank } from './facets.js';

export const WORDS = ['not-started', 'learning', 'attention', ...SHOWN.slice(2)];
export const WORD_NAME = { ...SHOWN_NAME, attention: 'Needs attention' };
export const wordOf = (f) => (!f ? null : f.attention ? 'attention' : f.shown);

// A bar only one hand plays: "Both" and that hand are the same task (as piece.js pathStat reads it), so they share one
// word: the one that needs attention, else the higher rung of the two.
const onlyHand = (o) => (o.R && !o.L ? 'R' : o.L && !o.R ? 'L' : null);
export function barFacet(F, bar, hands) {
  const o = F.bars[bar] || {}, one = onlyHand(o), a = o.B, b = one && o[one];
  if (!a || !b || (hands !== 'B' && hands !== one)) return o[hands];
  if (a.attention !== b.attention) return a.attention ? a : b;
  return shownRank(b.shown) > shownRank(a.shown) ? b : a;
}
// Put the shared word into a barFacets() result kept for the screens (never into the planner's own).
export function sameTask(F) {
  F.bars.forEach((o, i) => { const one = onlyHand(o); if (one && o.B) o.B = o[one] = barFacet(F, i, 'B'); });
  return F;
}

// One bar, or a range [from, to): the weakest bar and the inner seams (facets.js fragment), attention if any bar has it.
export function rangeWord(F, from, to, hands) {
  if (to - from === 1) return wordOf((F.bars[from] || {})[hands]);
  const f = F.fragment(from, to, hands);
  return f.weakest == null ? null : wordOf(f);
}

// The corner mark of a bar (mastery status, not a word of its own): 'dot' = confirmed by Perform, 'ring' = kept after a break.
export function wordMark(F, bar, hands) {
  const f = (F.bars[bar] || {})[hands];
  if (!f || f.attention) return '';
  return f.engine === 'retained' ? 'ring' : f.engine === 'verified' ? 'dot' : '';
}

// The mark of a range: only when every bar of it that sounds has one ('dot' if any of them is a dot).
export function rangeMark(F, from, to, hands) {
  const all = [];
  for (let b = from; b < to; b++) if ((F.bars[b] || {})[hands]) all.push(wordMark(F, b, hands));
  return !all.length || all.includes('') ? '' : all.includes('dot') ? 'dot' : 'ring';
}
export const MARK_NAME = { dot: 'confirmed by Perform', ring: 'kept after a break' };

// "2 need attention · 6 learning · 3 connected": how many bars carry each word; attention first, not started left out.
export function wordSummary(words) {
  return ['attention', ...WORDS.filter((w) => w !== 'attention' && w !== 'not-started')].map((w) => {
    const n = words.filter((x) => x === w).length;
    if (!n) return '';
    return w === 'attention' ? n + (n === 1 ? ' needs attention' : ' need attention') : n + ' ' + WORD_NAME[w].toLowerCase();
  }).filter(Boolean).join(' · ');
}
