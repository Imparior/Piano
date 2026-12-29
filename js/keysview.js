// Keyboard course screens (0.33.0): the step list in Practice › Notes › Learn, the task screen, the round summary.
// Pure string builders, like views.js; app.js paints the live parts (kcPaint).
import * as E from './engine/index.js';
import { chip, fmt } from './views.js';
import { dframe, dkb, psec, pnum } from './drillframe.js';
import { LOCK } from './drillviews.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const top = (t, left, right) => `<div class="top">${left || ''}<h1>${t}</h1>${right === undefined ? '' : right}</div>`;

// What each level means, short (the setup card and the side panel).
export const LV_TEXT = ['', 'Name and the key lit', 'Name only', 'No keys on the screen, another place', 'Mixed with what you know'];
// Four dots: how far the help has faded for one item.
export const lvDots = (lv) => `<span class="kcdots" title="${esc(E.KC_LEVELS[lv] || 'New')}">${[1, 2, 3, 4].map((i) => `<i class="${i <= lv ? 'on' : ''}"></i>`).join('')}</span>`;

// Drills › Learn the keys: the steps with their items, the step picked, Start ({ text, start, note, body }).
export function vKcSetup(S, data) {
  const course = E.kcCourse(data), open = E.kcOpen(data);
  const sel = Math.max(0, Math.min(S.kcSel == null ? Math.min(open, course.length - 1) : S.kcSel, course.length - 1));
  const list = course.map((s) => {
    const st = s.state === 'done' ? 'done' : s.state === 'now' || s.state === 'open' ? 'now' : 'lock';
    const chips = s.items.length <= 7 ? `<div class="kcchips">${s.items.map((x) => `<span class="kcchip">${esc(x.name)}${lvDots(x.lv)}</span>`).join('')}</div>` : `<div class="meta">${s.items.filter((x) => x.lv >= 4).length} of ${s.items.length} mixed</div>`;
    return `<button class="lstep ${st}${s.i === sel ? ' sel' : ''}" data-act="kc-step" data-v="${s.i}"><span class="lnum">${st === 'done' ? '✓' : s.i + 1}</span><span class="g"><span class="t">${esc(s.t)}</span><div class="meta">${esc(s.text)}</div>${chips}</span><span class="r">${st === 'lock' ? LOCK : s.mastered ? 'Practiced' : ''}</span></button>`;
  }).join('');
  const feel = `<button class="lstep ${open >= course.length ? 'now' : 'lock'}" data-act="kc-feel"><span class="lnum">${course.length + 1}</span><span class="g"><span class="t">${esc(E.KC_AFTER.t)}</span><div class="meta">${esc(E.KC_AFTER.text)}</div></span><span class="r">${open >= course.length ? '›' : LOCK}</span></button>`;
  const s = course[sel], left = s.items.filter((x) => x.lv < 4);
  const what = s.state === 'locked' ? `Opens when step ${open + 1} is done: every key of it mixed with the others.`
    : left.length ? `Next: <b>${esc(left[0].name)}</b>. Each new key is shown first, then the help fades one level after two right first tries in a row.`
      : 'Every key here is learned. A round mixes them: only first tries count, no time limit.';
  const levels = `<div class="kclv">${[1, 2, 3, 4].map((i) => `<div>${lvDots(i)}<span>${esc(LV_TEXT[i])}</span></div>`).join('')}</div>`;
  const about = `<div class="blk"><p class="cap">Step ${sel + 1} of ${course.length} · ${esc(s.t)}</p><p class="meta">${esc(s.text)}</p><p class="meta">${what}</p></div>`;
  const steps = `<div class="blk flush"><p class="cap">Steps</p><div class="lad">${list}${feel}</div><p class="meta">What your answers already show is not taught again. Today's lesson takes the next step by itself.</p></div>`;
  const help = `<div class="blk"><p class="cap">How the help fades</p>${levels}<p class="meta">A miss brings one level of help back for a while. Show lights the key: that try does not count.</p></div>`;
  return { text: 'Every key by name, step by step from zero: shown first, then the help fades.', start: s.state === 'locked' ? '' : `<button class="btn pri" data-act="kc-start" data-v="${sel}">${left.length ? 'Start' : 'Mixed round'}</button>`, body: about + steps + help };
}

// The task screen: what is learned now (k), the name (big), what to do (s), the explanation (x), feedback (fb).
export function vKc(S) {
  const R = S.kc;
  return dframe({
    close: 'data-act="kc-close"', why: true, title: R.check ? 'Check: play the key that is named' : 'Play the key that is named', goal: '<span id="pcount" class="num"></span> · first try counts', chip: chip(S.midi),
    stage: '<div class="blk"><div class="prompt kcp"><div class="k" id="tk"></div><div class="big" id="tt"></div><div class="s" id="ts"></div><div class="kcx" id="tx"></div></div></div>',
    line: '<div class="fb" id="tf">&nbsp;</div>', kb: dkb(),
    left: '<button class="btn" data-act="kc-listen" id="kclisten">Listen</button><button class="btn" data-act="kc-show" id="kcshow">Show</button>',
    plate: psec(R.check ? 'Check · first tries' : 'This key', '<div id="kclv"></div>') + psec('', pnum('sAcc2', 'First try on your own')) + psec('Answers', '<div id="alog"><div class="empty">Each key shows here.</div></div>'),
  });
}
// Side panel: the levels of the item asked now.
export function kcLevelBox(T) {
  return `<div class="kclv">${[1, 2, 3, 4].map((i) => `<div class="${i === T.lv ? 'now' : ''}">${lvDots(i)}<span>${esc(LV_TEXT[i])}</span></div>`).join('')}</div>`;
}
export const kcLog = (res) => res.slice(-8).reverse().map((r) => `<div class="row" style="min-height:40px"><div class="g">${esc(E.kcName(r.key, r.spell))}${r.dep.length ? ` <span class="meta">${r.dep.includes('teach') ? 'shown' : r.dep.includes('hint') ? 'after Show' : 'repeat'}</span>` : ''}</div><span class="meta num">${r.first && r.lv >= 4 ? fmt(r.ms) : ''}</span><span style="color:var(--${r.first ? 'pos' : 'neg'});width:14px;text-align:right">${r.first ? '✓' : '×'}</span></div>`).join('');

// Round summary: what moved, first tries, each key with its level now.
export function vKcDone(S) {
  const M = S.kcSum, s = E.KC_STEPS[M.step];
  const head = M.opened != null ? (M.opened < E.KC_STEPS.length ? `Step ${M.step + 1} done. Next: ${esc(E.KC_STEPS[M.opened].t)}.` : 'The keyboard course is done. Next: finding keys without looking (By feel).')
    : M.up.length ? `${M.up.map((b) => esc(b.name)).join(', ')}: less help next time.` : M.n && M.ok === M.n ? 'Every first try right.' : 'Keep going: the keys you missed get their help back for a while.';
  const items = M.items.map((b) => `<div class="row"><div class="g"><div class="t">${esc(b.name)}</div><div class="meta">${esc(LV_TEXT[b.to] || '')}${b.to > b.from ? ' · up from ' + esc(E.KC_LEVELS[b.from]) : b.to < b.from ? ' · help back' : ''}</div></div>${lvDots(b.to)}<span class="meta num" style="min-width:52px;text-align:right">${b.ok} of ${b.n}</span></div>`).join('');
  const nextBtn = M.opened != null && M.opened < E.KC_STEPS.length ? `<button class="btn pri" data-act="kc-start" data-v="${M.opened}">Step ${M.opened + 1}</button>` : M.opened != null ? '<button class="btn pri" data-act="kc-feel">By feel</button>' : `<button class="btn pri" data-act="kc-start" data-v="${M.step}">Another round</button>`;
  return top('Round done', '<button class="btn sq" data-act="kc-back" aria-label="Back">‹</button>', '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="banner${M.opened != null || M.up.length ? ' pos' : ''}" style="margin:0"><div class="g"><b>${head}</b></div></div>
   <div class="blk"><p class="cap">Step ${M.step + 1} · ${esc(s.t)}</p><div class="k3"><div><div class="kpi num">${M.ok}/${M.n}</div><div class="meta">first try on your own</div></div><div><div class="kpi num">${M.taught}</div><div class="meta">shown with the key lit</div></div><div><div class="kpi num">${M.hints}</div><div class="meta">after Show</div></div></div></div>
   <div class="blk"><p class="cap">What counts</p><p class="meta" style="margin:0">Only a first try without Show counts toward the skill map: 9 of 10 over two rounds. Shown keys and tries after Show are practice, never mastery.</p></div>
  </div><div class="grid">
   <div class="blk flush"><p class="cap" style="padding-top:10px">Keys in this round</p>${items || '<div class="empty">No answers.</div>'}</div>
   <div class="btns eq"><button class="btn" data-act="kc-back">Steps</button>${nextBtn}</div>
  </div></div></div>`;
}
