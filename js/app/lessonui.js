// js/app/lessonui.js: the running lesson as one screen (0.104.0, new design stage 3): what its header, step line, foot and plan show, for
// a song step (a sitting of guided.js, the old ladder, a run of a Today lesson) and for a drill step alike. HTML: lessonview.js.
import * as E from '../engine/index.js';
import * as LS from '../lessonview.js';
import { ST } from './state.js';
import { $, S, cfg, saveCfg } from './store.js';
import { G, gdAct, gdInfo, gdLeft, gdOn, gdPlan } from './guided.js';
import { SES_SCREENS, inSes, sesObj } from './today.js';
import { ladInfo, sesCarryOn, sesEnd, sesLine } from './ladder.js';
import { go, paintSheet, show } from './screens.js';
import { abandon } from './songcore.js';
import { paintSong } from './songpaint.js';
import { recLine } from './recording.js';
import { feelPause } from './byfeel.js';
import { rhyPause } from './drills.js';
import { shPause } from './shifts.js';
import { mvPause } from './moves.js';
import { cfPause } from './chfeel.js';

const MIN = 60000;
// A Today lesson runs on the screen `name`
const sesHere = (name) => S.ses.on && SES_SCREENS.includes(name) && inSes(sesObj(name));
// A sitting of its own (not the song step of a Today lesson) runs on the song screen
const sitHere = (name) => name === 'song' && gdOn() && !!S.sp && S.sp.gdId === G.id;
export const lesOn = (name = S.screen) => !!(sesHere(name) || sitHere(name));

// What is left of the lesson: the step's minutes and the steps after it. A step over its minutes takes nothing from the next ones.
export function sesLeft() {
  const ses = S.ses;
  return ses.blocks.reduce((a, b, i) => (i > ses.block ? a + b.min * MIN + (b.bonus || 0) : i === ses.block && !ses.wait ? a + Math.max(0, ses.bEnd - performance.now()) : a), 0);
}
export const leftText = (x) => (!x ? '' : x.none ? Math.floor(x.ms / MIN) + ' min' : x.ms <= 0 ? 'Time is up' : Math.ceil(x.ms / MIN) + ' min left');

const songName = (t) => String(t || '').split(',')[0].split(' (')[0];
// The plan names a first try by its skill ("Five-finger position from C"): a warm-up piece drilling it is not renamed.
const coldName = (b, s) => {
  const it = s.warm && (b.p.items || []).map((x) => E.skillOf(x.skill)).find((k) => k && k.drills.some((d) => d.song === s.id));
  return it ? it.title : songName(s.title);
};

// { title, goal, left, over, clock, segs, n, of, more, last, say } or null when no lesson runs on this screen
export function lesInfo(name = S.screen) {
  if (!lesOn(name)) return null;
  const g = name === 'song' ? gdInfo() : null, song = name === 'song', open = !!S.fsetup;
  if (!sesHere(name)) {
    const left = gdLeft(), of = Math.max(G.of, G.n);
    return { src: 'gd', g, title: g ? g.title : 'Lesson', goal: g ? g.goal : '', left: leftText(left), over: !left.none && left.ms <= 0, clock: 'gdclock', segs: Array.from({ length: of }, (_, i) => ({ w: 1, st: i < G.n - 1 ? 'd' : i === G.n - 1 ? 'n' : '' })), n: G.n, of, more: true, open };
  }
  const ses = S.ses, b = ses.blocks[ses.block], l = song && !g ? ladInfo() : null, last = ses.block === ses.blocks.length - 1, ms = sesLeft();
  const title = g ? g.title : l ? l.title : ['cold', 'check'].includes(b.part) ? `Do you still know ${song ? coldName(b, S.sp.song) : b.title || 'it'}?` : b.title;
  const goal = g ? g.goal : l ? [l.sub ? l.sub[0].toUpperCase() + l.sub.slice(1) + '.' : '', l.count].filter(Boolean).join(' ') : String(b.adj || (b.text === title ? '' : b.text) || ''); // the goal line never repeats the title
  return { src: g ? 'gd' : l ? 'lad' : song ? 'song' : 'drill', g, l, title, goal, left: leftText({ ms }), over: ms <= 0, clock: 'sesT', segs: ses.blocks.map((x, i) => ({ w: x.min + 1, st: i < ses.block ? 'd' : i === ses.block ? 'n' : '' })), n: ses.block + 1, of: ses.blocks.length, more: song, open, last,
    say: ses.over && !last ? 'This step had its minutes. It ends after this round.' : '', stepOver: ses.over };
}

export const lesHead = (name) => { const m = lesInfo(name); return m ? LS.lesHead(m) : ''; };
export const lesFoot = (name) => { const m = lesInfo(name); return m && m.src === 'drill' ? LS.drillFoot({ ...m, over: m.stepOver }) : ''; };

// The header and the foot again in place when what they say changed (a new step, a new task, the time)
export function paintLes() {
  const h = $('lhead'), m = lesInfo();
  if (!h || !m) return;
  const put = (el, html) => { if (el && el._k !== html) { const was = el._k; const t = document.createElement('template'); t.innerHTML = html; const n = t.content.firstElementChild; n._k = html; if (was !== undefined || el.outerHTML !== n.outerHTML) { const mic = el.querySelector('.recb'); if (mic) n.querySelector('.ltm').before(mic); el.replaceWith(n); } else el._k = html; } };
  put(h, LS.lesHead(m));
  put($('ldock'), m.src === 'drill' ? LS.drillFoot({ ...m, over: m.stepOver }) : '');
}
// The clock: written in place, the rest of the header stays
export function lesTime() {
  const h = $('lhead'), m = h && lesInfo(), el = m && $(m.clock);
  if (!el) return;
  if (el.textContent !== m.left) el.textContent = m.left;
  el.classList.toggle('over', m.over);
}
ST.lesTime = lesTime; ST.lesPaint = paintLes;

/* ---------- the plan ---------- */
export function planInfo() {
  const ses = S.ses, inS = S.ses.on && (S.screen === 'home' || sesHere(S.screen)), rec = S.screen !== 'song' && lesOn() ? recLine() : '';
  if (!inS) return gdOn() ? { cap: G.minutes == null ? 'Lesson, no limit' : `Lesson: ${G.minutes} min`, rows: gdPlan(), add: G.minutes != null, next: false, rec: '' } : null;
  const rows = ses.blocks.map((b, i) => {
    const st = i < ses.block ? 'd' : i === ses.block ? 'n' : '', gr = b.gdr && i === ses.block && gdOn() && G.sesRun ? gdPlan().filter((r) => r.st !== '') : null;
    const name = b.part === 'piece' || b.lad ? songName(b.title) : b.title;
    const none = st === 'd' && /^No /.test(sesLine(b));
    return { st, no: none, t: name, s: none ? 'Skipped' : st === 'd' ? sesLine(b) : b.why || b.text, min: b.min + ' min', subs: gr ? gr.map((r) => ({ t: r.t, st: r.st })) : b.lad && i === ses.block ? E.ladderRows(b.lad.L, b.lad.st).map((r) => ({ t: r.t + ', ' + r.sub, st: r.k === 'done' ? 'd' : r.k === 'cur' ? 'n' : '' })) : null };
  });
  return { cap: `Lesson: ${ses.blocks.reduce((a, b) => a + b.min, 0)} min`, rows, add: true, next: true, last: ses.block === ses.blocks.length - 1, rec };
}
export const planHtml = () => { const p = planInfo(); return p ? LS.planSheet(p) : ''; };

// While the plan is open a drill waits, as it does for ?; it goes on when the plan is closed (paintSheet calls planClosed).
let planAt = 0;
function planOpen() {
  if (S.screen !== 'song') {
    for (const x of [S.round, S.read, S.rp2]) if (x) clearTimeout(x.tm);
    ({ feel: feelPause, rhy: rhyPause, shift: shPause, moves: mvPause, chfeel: cfPause }[S.screen] || (() => {}))();
  }
  planAt = performance.now();
  S.sheet = 'lesplan';
  paintSheet();
}
export function planClosed() {
  const t = planAt;
  planAt = 0;
  if (!t || S.sheet || !S.ses.on || S.ses.wait || S.screen === 'song' || !sesHere(S.screen)) return;
  if (S.screen === 'train' && S.round && S.round.task && !S.round.done) S.round.t0 += performance.now() - t; // the time over the plan is no thinking time
  sesCarryOn();
}

/* ---------- its buttons ---------- */
export function lesAct(v) {
  const [x, n] = String(v).split(':'), ses = S.ses;
  switch (x) {
    case 'plan': planOpen(); return;
    case 'leave': // ‹ and Pause: always out in one tap; Today says "Lesson paused"
      planAt = 0; S.sheet = null; S.fsetup = false;
      if (S.screen === 'song' && S.sp && S.sp.live) abandon('left');
      go('home'); return;
    case 'finish': planAt = 0; S.sheet = null; S.fsetup = false; if (S.ses.on && (S.screen === 'home' || lesInfo() && sesHere(S.screen) || ses.wait)) sesEnd(false); else gdAct('finish'); return;
    case 'add': { // more minutes: the step he is on gets them
      if (ses.on && (S.screen === 'home' || sesHere(S.screen))) {
        const b = ses.blocks[ses.block];
        b.min += +n; ses.bEnd = Math.max(ses.bEnd, performance.now()) + n * MIN; ses.over = false;
        if (gdOn() && G.sesRun && G.minutes != null) G.minutes += +n;
      } else gdAct('add', n);
      paintSheet(); if (S.screen === 'song') paintSong(); paintLes(); return;
    }
    case 'kind': cfg.lesKind = n; saveCfg(); S.sheet = null; S.lesRow = null; show('home'); return;
    case 'row': S.lesRow = S.lesRow === +n ? null : +n; show('home'); return; // why this step is in the lesson
  }
}
