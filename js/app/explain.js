// js/app/explain.js: Explain layer (why cards).. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as XV from '../explainview.js';
import { buildKeyboard, attachPointers } from '../keyboard.js';
import { ST } from './state.js';
import { cfg, $, S, saveData, toast } from './store.js';
import { flowOn, smode } from './songcore.js';
import { paintSheet } from './screens.js';
import { feelPause } from './byfeel.js';
import { rhyPause } from './drills.js';
import { shPause } from './shifts.js';
import { mvPause } from './moves.js';
import { cfPause } from './chfeel.js';
import { note, tones, touch } from './hub.js';
import { paintTrain } from './trainer.js';

/* ---------- Explain layer (0.51.0, thread W1-D) ---------- */
// "? I don't understand" on every task and drill screen, and the term gate: a task that uses a term he has not met
// opens the card of that term first. The sheet is S.sheet === 'why'; while it is open the task waits (its clock is
// moved on by the time spent) and the keys of the piano answer the sheet's own "Your turn" step.
const XD = () => (ST.data.explain = ST.data.explain && ST.data.explain.seen ? ST.data.explain : E.emptyExplain());

const gateOn = () => !(navigator.webdriver && !/[?&]explain=1/.test(location.search)); // browser tests of other features do not meet the gate

export function whyCtx() {
  if (S.screen === 'train') { const R = S.round; return R && R.task && !R.check && !R.done ? { id: E.typeOf(R.task), task: R.task } : null; }
  const id = E.screenType(S.screen, S.screen === 'song' ? (flowOn() ? 'flow' : smode()) : undefined);
  return id ? { id, task: null } : null;
}

function whyOpen(o) {
  if (S.why || !E.entryOf(o.id)) return;
  S.why = { id: o.id, task: o.task || null, lang: XD().lang || 'ru', i: 0, help: Math.min(4, XD().help.ivl || 0), got: [], wrongRow: 0, fb: '', fbc: '', queue: o.terms ? [...o.terms] : [], term: null, gate: !!o.gate, user: !!o.user, t0: performance.now(), ex: false };
  whyLoad();
  S.sheet = 'why';
  paintSheet();
}

function whyLoad() {
  const W = S.why;
  if (W.queue.length) { W.term = W.queue.shift(); W.lesson = E.termLesson(W.term, W.lang); E.markSeen(XD(), W.term); } else { W.term = null; W.lesson = E.lessonFor(W.id, W.task, W.lang); }
  W.i = 0; W.got = []; W.fb = ''; W.fbc = ''; W.ex = false;
}

export function whyGate(R) {
  if (!gateOn() || S.why || R.check || !R.task) return;
  const id = E.typeOf(R.task), need = id ? E.unseenTerms(XD(), id) : [];
  if (need.length) whyOpen({ id, task: R.task, terms: need, gate: true });
}

export function whyClick() {
  if (S.why) return;
  const c = whyCtx();
  if (!c || !c.id) { toast('Nothing to explain here'); return; }
  const D = { feel: S.feel, rhy: S.rr, shift: S.sh, moves: S.mv, chfeel: S.cf }[S.screen];
  if (D && !D.started) { toast('Tap ? once the exercise has started'); return; }
  // 0.55.0 (thread G): the song screen and the rhythm course are timed by the music, not paused: ? opens between runs only
  if (S.screen === 'song' && S.sp && (!['idle', 'done'].includes(S.sp.rs) || (S.sp.flow && S.sp.flow.pass))) { toast('Tap ? before you start or after the run'); return; }
  if (S.screen === 'rcx' && S.rc && ['run', 'wake'].includes(S.rc.st)) { toast('Tap ? before you start or after the run'); return; }
  ({ feel: feelPause, rhy: rhyPause, shift: shPause, moves: mvPause, chfeel: cfPause }[S.screen] || (() => {}))();
  whyOpen({ ...c, user: true });
}

export function whyPaint() {
  const W = S.why;
  if (!W) return;
  const L = W.lesson;
  $('sheet').innerHTML = `<div class="sheetbg" data-act="why-close" data-bg><div class="sheet">${XV.whyHtml(W)}</div></div>`;
  // optional pedal practice (0.90.0): its how-to sits under "?" once the line under the notes is on
  if (S.screen === 'song' && cfg.song.pedal) $('whybox').insertAdjacentHTML('beforeend', '<button class="btn ghost" data-act="sg" data-x="pedhow">How to change the pedal</button>');
  if (L.steps[W.i].kb === false) { W.kb = null; return; }
  let lo = L.lo, hi = L.hi;
  while (hi - lo < 15) { lo--; hi++; }
  while (!E.isWhite(lo)) lo--;
  const host = $('whykb');
  W.kb = buildKeyboard(host, Math.max(21, lo), Math.min(108, hi), 110);
  W.kbIn = attachPointers(host, () => W.kb && W.kb.svg, (m, on) => note(m, on, 'screen'));
  whyKbPaint();
}

function whyKbPaint() {
  const W = S.why;
  if (!W || !W.kb) return;
  const st = W.lesson.steps[W.i];
  if (st.turn) { const v = E.turnView(st.turn, W.ex ? 0 : W.help, W.got, W.bad || []); W.kb.paint(v.marks, v.labels, v.nums); } else W.kb.paint(st.marks || {}, st.labels || {}, st.nums || {});
}

export function whyStep(d) {
  const W = S.why;
  if (!W) return;
  const n = W.lesson.steps.length;
  if (d > 0 && W.i >= n - 1) { if (W.queue.length) { whyLoad(); whyPaint(); } else whyClose(); return; }
  W.i = Math.max(0, Math.min(n - 1, W.i + d)); W.got = []; W.bad = []; W.fb = ''; W.fbc = ''; W.ex = false;
  whyPaint();
}

export function whyLang(v) {
  const W = S.why;
  if (!W || !['ru', 'en'].includes(v)) return;
  W.lang = v; XD().lang = v;
  W.lesson = W.term ? E.termLesson(W.term, v) : E.lessonFor(W.id, W.task, v);
  W.fb = ''; W.fbc = '';
  whyPaint();
}

export function whyPlay(id) {
  const W = S.why, p = W && (W.lesson.steps[W.i].play || []).find((x) => x.id === id);
  if (p) tones(p.ids, p.gap);
}

export function whyExample() {
  const W = S.why;
  if (!W) return;
  W.ex = true; W.fb = W.lang === 'en' ? 'Look at the lit keys, then press them yourself.' : 'Смотри на подсвеченные клавиши и нажми их сам.'; W.fbc = '';
  tones(W.lesson.ids, 0);
  const f = $('wfb'); if (f) { f.textContent = W.fb; f.className = 'fb'; }
  whyKbPaint();
}

// A key while the sheet is open: only the "Your turn" step listens.
export function whyKey(m, on, src) {
  const W = S.why;
  if (!W || !on || m < 0) return;
  if (src !== 'midi') tones([m]);
  const st = W.lesson.steps[W.i];
  if (!st || !st.turn) return;
  const ids = st.turn.ids;
  if (ids.includes(m)) { W.bad = []; if (!W.got.includes(m)) W.got.push(m); } else { const prev = W.got.filter((k) => ids.includes(k)); W.got = []; W.bad = [m]; W.wrongRow++; W.fb = W.lesson.bad([...prev, m]); W.fbc = 'bad'; W.help = E.nextHelp(W.help, false, W.wrongRow); XD().help.ivl = W.help; W.ex = false; whyAfterKey(); return; }
  if (ids.every((k) => W.got.includes(k))) { W.fb = W.lesson.good; W.fbc = 'ok'; W.wrongRow = 0; W.help = E.nextHelp(W.help, true); XD().help.ivl = W.help; W.ex = false; } else { W.fb = ''; W.fbc = ''; }
  whyAfterKey();
}

function whyAfterKey() {
  const W = S.why;
  const f = $('wfb'); if (f) { f.textContent = W.fb; f.className = 'fb ' + (W.fbc || ''); }
  const h = $('whelp'); if (h) h.textContent = E.helpNote(W.help, W.lang) + ' · ' + (W.lang === 'en' ? 'Help' : 'Помощь') + ' ' + (W.help + 1) + '/5: ' + (W.lang === 'en' ? E.HELP_LEVELS : E.HELP_RU)[W.help];
  whyKbPaint();
}

export function whyClose() {
  const W = S.why;
  if (!W) return;
  const X = XD();
  E.markSeen(X, [W.term, ...W.queue, ...(W.user ? E.termsFor(W.id) : [])].filter(Boolean)); // seen, or skipped by choice: not asked again
  X.lang = W.lang;
  S.why = null; S.sheet = null;
  paintSheet();
  const R = S.round;
  if (S.screen === 'train' && R && R.task && !R.done) { R.t0 += performance.now() - W.t0; if (W.user) R.u = 1; paintTrain(); }
  touch('tap');
  saveData();
}
