// "? I don't understand" sheet and the term cards (explain layer, 0.51.0). Pure string builders like views.js;
// app.js (section "Explain") paints the keyboard into #whykb and handles the buttons.
import * as E from './engine/index.js';
import { ICON } from './frameparts.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const T = {
  ru: { back: 'Назад', next: 'Дальше', ret: 'Вернуться к заданию', ok: 'Понятно', listen: 'Послушать', example: 'Показать', close: 'Закрыть', level: 'Помощь' },
  en: { back: 'Back', next: 'Next', ret: 'Back to the task', ok: 'Got it', listen: 'Listen', example: 'Show', close: 'Close', level: 'Help' },
};

// The button on a trainer task screen and the round button on drill screens.
export const whyButton = () => '<button class="btn pri whybtn" data-act="why" id="whyBtn">? I don\'t understand</button>';
export const whyFab = () => '<button class="whyfab" data-act="why" aria-label="I don\'t understand" title="I don\'t understand">?</button>';

// W = { lesson, i, lang, help, fb, fbc, term (true when a term card), last (the last card of the queue), turn: bool }
export function whyHtml(W) {
  const L = W.lesson, t = T[W.lang === 'en' ? 'en' : 'ru'], st = L.steps[W.i] || L.steps[0], n = L.steps.length;
  const dots = L.steps.length > 1 ? `<div class="wdots">${L.steps.map((_, k) => `<i class="${k <= W.i ? 'on' : ''}"></i>`).join('')}</div>` : '';
  const play = (st.play || []).map((p) => `<button class="btn" data-act="why-play" data-v="${esc(p.id)}">▶ ${esc(p.label)}</button>`).join('');
  const turn = st.turn ? `<p class="meta" id="whelp">${esc(E.helpNote(W.help, W.lang))} · ${esc(t.level)} ${W.help + 1}/5: ${esc((W.lang === 'en' ? E.HELP_LEVELS : E.HELP_RU)[W.help])}</p><p class="fb ${W.fbc || ''}" id="wfb">${esc(W.fb || '')}</p>` : '';
  const why = W.i === 0 && L.why ? `<p class="meta wwhy">${esc(L.why)}</p>` : '';
  const last = W.i >= n - 1;
  const right = last ? `<button class="btn pri" data-act="why-next">${esc(W.term ? t.ok : t.ret)}</button>` : `<button class="btn pri" data-act="why-next">${esc(t.next)}</button>`;
  const left = W.i > 0 ? `<button class="btn" data-act="why-prev">${esc(t.back)}</button>` : '';
  const ex = st.turn ? `<button class="btn" data-act="why-example">${esc(t.example)}</button>` : '';
  return `<div class="sh-top"><div class="h2">${esc(L.h)}</div><div class="seg" role="group" aria-label="Language"><button data-act="why-lang" data-v="ru" aria-pressed="${W.lang !== 'en'}">RU</button><button data-act="why-lang" data-v="en" aria-pressed="${W.lang === 'en'}">EN</button></div><button class="ib" data-act="why-close" aria-label="${esc(t.close)}">${ICON.x}</button></div>
  <div class="why" id="whybox">${dots}<div><p class="cap">${W.i + 1} · ${esc(st.title)}</p><div class="wtext" id="wtext">${esc(st.text)}</div></div>${why}${st.kb === false ? '' : '<div class="kb whykb" id="whykb"></div>'}${play ? `<div class="seg wplay">${play}</div>` : ''}${turn}<div class="wnav">${left}${ex}${right}</div></div>`;
}
