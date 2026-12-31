// The play frame of a drill (new design stage 5, mockup approved by Viktor 2026-12-28 "Да, как в макете"): ‹, what to do and one
// line with what counts, ? and ⋯, a thin line of progress, the task, one line of words, the keys, the dock. What is only read
// (the numbers of the round, the answers, how it is judged) lies in the ⋯ plate. In a lesson the lesson's header stands instead of
// this one (CSS) and the lesson's Skip step joins the dock (screens.js). Pure HTML; the painters fill the same ids as before.
import { ICON } from './frameparts.js';

// o = { close (attributes of ‹), label (its name), title, goal, chip, why (true or own button), more }
export const dHead = (o) => `<header class="top ftop dhead"><button class="ib dclose" ${o.close} aria-label="${o.label || 'Close'}">${ICON.back}</button><div class="ltt"><h1>${o.title}</h1>${o.goal ? `<span class="lgoal">${o.goal}</span>` : ''}</div>${o.chip || ''}${o.why === true ? '<button class="ib q" data-act="why" aria-label="I don\'t understand" title="I don\'t understand">?</button>' : o.why || ''}${o.more ? `<button class="ib q" data-act="dplate" aria-label="This round">${ICON.more}</button>` : ''}</header>`;

const plate = (title, body) => `<aside class="fplate right dplate" id="dplate" aria-label="${title}"><div class="fshead"><h2>${title}</h2><button class="ib" data-act="dplate" aria-label="Close">${ICON.x}</button></div><div class="fsbody">${body}</div></aside><div class="fdim" data-act="dplate"></div>`;

// o = dHead's + { bar (false = no progress line), barId, stage, line (html of the one feedback line, undefined = none), kb (html),
// left, right (dock), plate (html of the ⋯ plate), plateTitle }
export function dframe(o) {
  const dock = (o.left || '') + '<span class="sp"></span>' + (o.right || '');
  return dHead({ ...o, more: !!o.plate })
    + (o.bar === false ? '' : `<div class="dprog"><div class="bar"><i id="${o.barId || 'pbar'}" style="width:0%"></i></div></div>`)
    + `<div class="dstage">${o.stage}</div>`
    + (o.line === undefined ? '' : `<div class="fline dline">${o.line}</div>`)
    + (o.kb || '')
    + `<div class="dock ddock">${dock}</div>`
    + (o.plate ? plate(o.plateTitle || 'This round', o.plate) : '');
}
export const dkb = (id = 'kbblk', cls = '') => `<div class="dkb${cls ? ' ' + cls : ''}" id="${id}"><div class="kb" id="kbw"></div></div>`;
// a number of the round in the plate
export const pnum = (id, label, extra = '') => `<div class="frow"><span class="g">${label}</span><span class="kpi num"${id ? ` id="${id}"` : ''}>—</span>${extra}</div>`;
export const psec = (cap, html) => `<section class="fsec">${cap ? `<p class="cap">${cap}</p>` : ''}${html}</section>`;

// The time a note (or a move) has, as two short bars that fill one after the other (mockup "played without looking"; a ring until 0.107)
export const beats = (frac = 0, cls = '') => `<div class="beats ${cls}" id="prg"><i><b style="width:${half(frac, 0)}%"></b></i><i><b style="width:${half(frac, 1)}%"></b></i></div>`;
const half = (frac, i) => Math.round(Math.max(0, Math.min(1, frac * 2 - i)) * 100);
export function setBeats(el, frac) { if (el) [...el.querySelectorAll('b')].forEach((b, i) => { b.style.width = half(frac, i) + '%'; }); }
// − 30 + of a drill on the beat. A new tempo starts the round again; a lesson sets its own tempo (hidden there by CSS)
export const tempoStep = (act, bpm) => `<span class="stepper dstep" role="group" aria-label="Tempo"><button data-act="${act}" data-v="-5" aria-label="5 bpm slower">−</button><span class="v num">${bpm}</span><button data-act="${act}" data-v="5" aria-label="5 bpm faster">+</button></span>`;
