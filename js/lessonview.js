// The lesson in the play frame (0.104.0, new design stage 3, mockup approved by Viktor 2026-12-28 "Да, как в макете"): one header for
// every step of a lesson, a song step and a drill alike: ‹ (leaves, the lesson waits on Today) | what to do, and one line with
// what counts | how much is left (opens the plan) | ? | ⋯. Under it one line with the steps. Pure HTML from what
// app/lessonui.js reads out of the running lesson.
import * as E from './engine/index.js';
import { esc, ICON, plateBody, txt } from './frameparts.js';

/* ---------- the header ---------- */
// m = lesInfo(): { title, goal, left, over, clock (id of the clock), segs: [{ w, st: d | n | '' }], n, of, more }
export function lesHead(m) {
  const segs = m.segs.length > 1 ? `<div class="segs" role="img" aria-label="Step ${m.n} of ${m.of}">${m.segs.map((s) => `<i class="${s.st}" style="--w:${s.w}"></i>`).join('')}</div>` : '';
  return `<header class="lhead" id="lhead"><div class="top ftop"><button class="ib" data-act="les" data-v="leave" aria-label="Leave the lesson" title="Leave. The lesson waits on Today">${ICON.back}</button><button class="ltt" data-act="les" data-v="plan" aria-label="Show the lesson plan"><h1 id="lesTitle">${esc(m.title)}</h1><span class="lgoal" id="lesGoal">${esc(m.goal)}</span></button><button class="ltm${m.over ? ' over' : ''}" data-act="les" data-v="plan" id="${m.clock}" title="Show the lesson plan">${esc(m.left)}</button><button class="ib q" data-act="why" aria-label="I don't understand" title="I don't understand">?</button>${m.more ? `<button class="ib q" data-act="fsetup" id="setupBtn" aria-label="This step" aria-expanded="${!!m.open}">${ICON.more}</button>` : ''}</div>${segs}</header>`;
}

/* ---------- the foot of a drill step ---------- */
// The drill keeps its own buttons (their frame is stage 5); the one way on is always in the same corner
export const nextStep = (m) => `<button class="btn${m.over ? ' pri' : ''}" data-act="ses-next" id="sesNext">${m.last ? 'Finish lesson' : m.over ? 'Next step' : 'Skip step'}</button>`;
export const drillFoot = (m) => `<div class="dock ldock" id="ldock"><span class="lsay">${esc(m.say || '')}</span><span class="sp"></span>${nextStep(m)}</div>`;

/* ---------- a sitting's step on the song screen ---------- */
const gd = (x, t, cls = 'btn', v = '', extra = '') => `<button class="${cls}" data-act="gd" data-x="${x}"${v !== '' ? ` data-v="${esc(v)}"` : ''}${extra}>${t}</button>`;
const chip = (x, t, v = '') => gd(x, t, 'btn sm', v);

// The words that take the place of the notes: what stays and changes, the break. '' for a step that is played.
export function stepBody(g) {
  const s = g.step || {};
  if (s.mode === 'understand') return `<div class="lund" id="lund">${(s.lines || []).map((l) => `<p>${esc(l)}</p>`).join('')}</div>`;
  if (s.mode === 'break') return `<div class="lbrk"><b class="hero" id="gdbreak">${g.breakClock ? esc(g.breakClock) : 'Take a break'}</b><p class="meta">${esc(g.breakClock ? 'Stand up, stretch, shake out the hands.' : g.why || 'A short break: stand up, stretch, then go on.')}</p></div>`;
  return '';
}

// The line under the notes, when the lesson has something to say: { html, cls } or null (the try's own words stay).
export function stepSay(g) {
  const s = g.step || {};
  if (g.pend) return g.say ? { t: g.say, cls: g.sayOk ? 'ok' : s.cut ? 'warn' : '' } : null;
  if (g.offer && g.offer.length) { const n = (g.list || []).filter((ok) => !ok).length; return { t: `${n > 3 ? n + ' tries' : 'Three tries'} with a slip or a stop. Make it easier?`, cls: '', btns: g.offer.map((o) => chip('offer', esc(E.OFFER_TITLE[o]), o)).join('') + chip('nooffer', 'Keep trying') }; }
  const whole = s.cut ? gd('whole', 'Whole again', 'btn sm', '', ' id="gdWhole"') : s.mine ? gd('unmemory', 'Back to notes', 'btn sm', '', ' id="gdUnmem"') : '';
  if (g.msg) return { t: g.msg, cls: g.msgOk ? 'ok' : 'warn', btns: whole };
  if (s.mode === 'listen') return { t: g.listening ? 'Playing. Follow the notes.' : 'The bars play once by themselves.', cls: '' };
  if (s.mode === 'understand' || s.mode === 'break') return { t: '', cls: '' };
  if (g.timeUp) return { t: 'Time is up: the next clean try ends this step.', cls: '', btns: whole };
  return whole ? { btns: whole } : null;
}

// ✕ ✓ of the step's last tries and which one is next: "Try 3", "Try 2 of 3"
export function triesMarks(g) {
  const s = g.step || {};
  if (['listen', 'understand', 'break'].includes(s.mode) || s.rt === 'listen') return '';
  const t = g.list || [], n = t.length + 1;
  return `${t.slice(-6).map((ok) => `<i class="try ${ok ? 'ok' : 'no'}">${ok ? ICON.ok : ICON.x}</i>`).join('')}${g.pend ? '' : `<span>Try ${s.max ? Math.min(s.max, n) + ' of ' + s.max : n}</span>`}`;
}

// The right corner of the dock: Skip, or the one copper button that goes on (after a clean try it fills in 3 s and goes on
// by itself, a tap goes now).
export function stepNext(g) {
  const s = g.step || {};
  if (g.pend) return `<button class="btn pri lnext" data-act="gd" data-x="fnext" id="gdNext"><span class="run" style="--ms:${g.hold}ms;--at:-${g.held}ms"></span><span>${esc(g.nextT || 'Next')}</span></button>`;
  if (s.mode === 'understand') return gd('got', 'Got it', 'btn pri');
  if (s.mode === 'listen') return gd('listen', 'Listen again') + gd('got', 'Next', 'btn pri');
  if (s.mode === 'break') return g.breakClock ? gd('breakdone', 'Go on', 'btn pri') : gd('breakskip', 'Skip the break') + gd('breaktake', 'Take 3 min', 'btn pri');
  if (s.rt || s.mode === 'rhythm') return gd('skiprhythm', 'Skip rhythm');
  return gd('skip', 'Skip', 'btn', '', ' id="gfskip"');
}

/* ---------- ⋯ This step ---------- */
export function stepMenu(g) {
  const ways = g.easier && g.easier.length > 1 ? g.easier : [];
  return `<div class="btns">${gd('easier', 'Easier')}${gd('harder', 'Harder')}${gd('again', 'Practice this more')}${g.mem ? gd('memory', 'From memory, ' + esc(g.mem), 'btn', '', ' id="gdMem"') : g.step && g.step.mine ? gd('unmemory', 'Back to notes') : ''}</div>
    ${ways.length ? `<div class="btns">${ways.map((o) => gd('offer', esc(E.OFFER_TITLE[o]), 'btn', o)).join('')}</div>` : ''}`;
}
export const finishRow = () => '<div class="btns"><button class="btn" data-act="les" data-v="finish">Finish lesson</button></div><p class="meta">Everything is saved. Ending early is never counted as a miss.</p>';

/* ---------- the plan ---------- */
// p = planInfo(): { cap, rows: [{ st: d | n | '', t, s, min, subs: [{ t, s, st }] }], add (minutes can be added), next (a session has
// a next step), last, rec (the recorder's line, where the step has no ⋯) }
export function planSheet(p) {
  const row = (r, i) => `<div class="prow2 ${r.st}${r.no ? ' no0' : ''}"><span class="no">${r.st === 'd' ? (r.no ? ICON.x : ICON.ok) : i + 1}</span><div class="g"><div class="t">${txt(r.t)}</div>${r.s ? `<div class="meta">${txt(r.s)}</div>` : ''}${r.subs && r.subs.length ? `<ol class="psub">${r.subs.map((x) => `<li class="${x.st}">${x.st === 'd' ? ICON.ok : '<i></i>'}<span>${txt(x.t)}</span></li>`).join('')}</ol>` : ''}</div>${r.min ? `<span class="meta num">${esc(r.min)}</span>` : ''}</div>`;
  const b = (v, t, cls = '') => `<button class="btn${cls}" data-act="les" data-v="${v}">${t}</button>`;
  return plateBody('plan', esc(p.cap), `<div class="plrows" id="lesPlan">${p.rows.map(row).join('')}</div>
    <div class="btns">${p.add ? b('add:5', '+5 min') + b('add:10', '+10 min') : ''}${b('leave', 'Pause')}${p.next && !p.last ? '<button class="btn" data-act="ses-next">Next step</button>' : ''}${b('finish', 'Finish lesson')}</div>
    <p class="meta">Minutes are a guide: nothing stops in the middle of a try. Everything is saved.</p>
    ${p.rec ? `<button class="frow" data-act="rec" data-x="mic"><span class="g">Record this try<small>${esc(p.rec)}</small></span>${ICON.right}</button>` : ''}`);
}

/* ---------- between two steps of a lesson ---------- */
// x = { cap, line, next: { t, s } | null, more (text of Keep going), auto (ms, 0 = waits for a tap), at (ms of it that are gone) }
export function betweenSheet(x) {
  const go = x.next ? `<button class="btn pri lnext" data-act="ses-cont" id="sesGoOn">${x.auto ? `<span class="run" style="--ms:${x.auto}ms;--at:-${x.at || 0}ms"></span>` : ''}<span>Next: ${txt(x.next.t)}</span></button>` : '<button class="btn pri" data-act="ses-finish">Finish lesson</button>';
  return `<div class="h2 xl">${txt(x.cap)}</div><p class="meta" style="margin:0">${txt(x.line)}</p>${x.next ? `<div class="fsec"><p class="cap">Next</p><div class="frow"><span class="g">${txt(x.next.t)}<small>${txt(x.next.s)}</small></span><span class="m">${x.next.min} min</span></div>${x.next.subs ? `<ol class="psub">${x.next.subs.map((t) => `<li><i></i><span>${esc(t)}</span></li>`).join('')}</ol>` : ''}</div>` : ''}<div class="btns">${go}<button class="btn" data-act="ses-more">${esc(x.more)}</button><button class="btn ghost" data-act="ses-end">End lesson</button></div>`;
}
