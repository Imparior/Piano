// js/app/keycourse.js: Keyboard course: Notes > Learn and the keyboard blocks of Today.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import { rangeForWidth } from '../keyboard.js';
import * as V from '../views.js';
import * as KV from '../keysview.js';
import { ST } from './state.js';
import { sesBlockDone, sesDrillDone, sesOwn, syncSk, tzNow } from './today.js';
import { $, S, saveData } from './store.js';
import { go, mountKb, show } from './screens.js';
import { tones, touch } from './hub.js';

/* ---------- Keyboard course (0.33.0): Practice › Notes › Learn, and the Keyboard blocks of Today (keycourse.js) ---------- */
// One key at a time, no clock. A new key is shown first (name + lit key + where it is); its help fades per key: name
// only, then no keys on the screen and another place, then mixed with what he knows. A wrong key shows both keys (the
// one he played red, the right one lit) and one line why; the task waits for the right key. Show lights the key (that
// try does not count); Listen plays it (the same). Every try is logged with its level (lv) and its dep.
export let kcTm = 0;

const KC_OK_MS = 450, KC_FIX_MS = 1100; // after a right first try the next key comes almost at once

export function kcStart(step, o = {}) {
  clearTimeout(kcTm);
  E.kcPlace(ST.data, { now: Date.now(), tzMin: tzNow() });
  const open = E.kcOpen(ST.data), last = E.KC_STEPS.length - 1;
  step = Math.max(0, Math.min(Number.isFinite(step) ? step : open, last));
  if (!o.force && !E.kcStepOpen(ST.data, step)) step = Math.min(open, last); // a locked step opens after the one before
  S.kcSel = step;
  S.kcSum = null;
  S.kc = Object.assign(E.kcRound(ST.data, step, { focus: o.keys || null, check: !!o.check, total: o.check ? Math.max(2, o.n || 2) : E.KC.ROUND }), { rd: Date.now(), res: [], task: null, finished: false, near: 60 });
  if (S.screen === 'keys') show('keys'); else go('keys');
}

export function kcNextTask() {
  const R = S.kc;
  clearTimeout(kcTm);
  if (!R || R.finished) return;
  if (S.ses.over && sesOwn(R)) return sesBlockDone(); // the block's time is up: stop between two keys
  if (R.n >= R.total) return kcDone();
  const T = E.kcNext(ST.data, R);
  if (!T) return kcDone();
  const same = R.hist[R.hist.length - 1] === T.key;
  R.hist.push(T.key); R.n++;
  R.task = { ...T, same, st: 'wait', errs: 0, hint: false, lit: T.lv === 1, wrong: [], marks: {}, fb: '', fbc: '', t0: performance.now() };
  kcKb();
  kcPaint();
}

// The keys on the screen: around the key asked (an exact key: its octave in view), hidden from level 3 on while he
// plays the piano (back after a miss or Show). Without a piano the on-screen keys stay: they are the only input.
export function kcKb() {
  const R = S.kc, host = $('kbw');
  if (!host || !R || !R.task) return;
  const T = R.task, tg = E.kcTarget(T.key, R.near);
  let [lo, hi] = rangeForWidth(host.clientWidth || 360);
  const oct = Math.round((hi - lo + 1) / 12), a = Math.min(...tg), b = Math.max(...tg);
  while (a < lo && lo > 24) { lo -= 12; hi -= 12; }
  while (b > hi && hi < 107) { lo += 12; hi += 12; }
  if (oct < 1) return;
  if (!ST.kb || ST.kb.lo !== lo || ST.kb.hi !== hi) mountKb([lo, hi], true);
}

const kcPiano = () => V.midiOk(S.midi);

const kcHidden = (T) => T.lv >= 3 && !T.lit && !T.errs && kcPiano();

export function kcPaint() {
  const R = S.kc;
  if (S.screen !== 'keys' || !R || !R.task) return;
  const T = R.task, s = E.KC_STEPS[R.step], name = E.kcName(T.key, T.spell);
  $('tk').textContent = R.check ? 'Check · first try · no help' : 'Step ' + (R.step + 1) + ' · ' + s.t + (T.intro ? ' · new' : '');
  $('tt').textContent = name;
  $('tt').className = 'big' + (name.length > 7 ? ' sm' : '');
  const any = T.key.startsWith('note:') || T.key.startsWith('kgrp:');
  $('ts').textContent = T.st === 'ok' ? ' ' : T.errs ? 'Now press the lit key' : T.lit ? (T.key.startsWith('kgrp:') ? 'Press a lit black key' : 'Press the lit key') + (any ? ' · any octave' : '')
    : T.lv >= 4 ? (any ? 'Any octave' : 'Find it') : T.lv === 3 ? (any && T.oct !== null && T.oct !== undefined ? 'Find it in another octave than last time' : 'Find it · no keys on the screen') : 'Find it' + (any ? ' · any octave' : '');
  const x = $('tx');
  x.textContent = T.lit || T.hint ? E.kcExplain(T.key) : '';
  const f = $('tf'); f.className = 'fb ' + T.fbc; f.textContent = T.fb || ' ';
  const blk = $('kbblk'); if (blk) blk.classList.toggle('kbhide', kcHidden(T));
  if (ST.kb) {
    const marks = { ...T.marks };
    if ((T.lit || T.hint) && T.st === 'wait') for (const m of E.kcTarget(T.key, R.near)) if (!marks[m]) marks[m] = 'tgt';
    ST.kb.paint(marks, {});
  }
  $('kcshow').disabled = T.st !== 'wait' || T.lit || T.hint;
  $('kclisten').disabled = T.key.startsWith('kgrp:');
  $('kclv').innerHTML = KV.kcLevelBox(T);
  const own = R.res.filter((r) => !r.dep.length);
  $('sAcc2').textContent = own.length ? own.filter((r) => r.first).length + ' of ' + own.length : '—';
  $('pbar').style.width = Math.round((Math.min(R.n - (T.st === 'wait' ? 1 : 0), R.total) / R.total) * 100) + '%';
  $('pcount').textContent = Math.min(R.n, R.total) + ' of ' + R.total;
  if (R.res.length) $('alog').innerHTML = KV.kcLog(R.res);
}

export function kcKey(m, on, t) {
  const R = S.kc;
  if (!on || !R || R.finished || !R.task || R.task.st !== 'wait' || S.screen !== 'keys' || t < R.task.t0) return;
  const T = R.task, j = E.kcJudge(T.key, m, { lv: T.lv, oct: T.oct });
  if (j === 'place') { T.fb = 'Right note, the same octave as last time: find ' + E.kcName(T.key, T.spell) + ' in another octave'; T.fbc = 'warn'; T.marks = { [m]: 'ok' }; kcPaint(); return; }
  if (j === 'bad') {
    T.errs++; T.wrong.push(m); T.lit = true;
    T.marks = { [m]: 'bad' };
    for (const x of E.kcTarget(T.key, m)) T.marks[x] = 'tgt'; // both keys: his red, the right one lit
    T.fb = E.kcWrongText(T.key, m, R.near); T.fbc = 'bad';
    kcKb(); kcPaint();
    return;
  }
  const ms = Math.max(0, t - T.t0), first = !T.errs && !T.hint;
  const dep = R.check ? E.kcDep({ lv: 4, hint: T.hint, same: T.same }) : E.kcDep({ lv: T.lv, hint: T.hint, same: T.same });
  const ch = E.kcAnswer(ST.data, T.key, { first, hint: T.hint, m, now: Date.now() });
  if (!T.key.startsWith('kgrp:')) E.recordAnswer(ST.data.items, T.key, { ms, errs: T.errs, hints: T.hint ? 1 : 0, skipped: false, wrong: T.wrong, dep: dep.length ? dep : null });
  E.logAttempt(ST.data, E.kcEntry({ key: T.key, lv: R.check ? 4 : T.lv, spell: T.spell, rd: R.rd, ms, errs: T.errs, hint: T.hint, wrong: T.wrong, dep, m, now: Date.now() }));
  R.res.push({ key: T.key, lv: T.lv, spell: T.spell, first, dep, ms, from: ch.from, to: ch.to, hint: T.hint });
  R.near = m;
  T.st = 'ok'; T.marks = { [m]: 'ok' }; T.fbc = 'ok';
  T.fb = ch.to > ch.from ? 'Right · ' + (ch.to === 4 ? 'learned: it now comes mixed with the others' : 'next time: ' + KV.LV_TEXT[ch.to].toLowerCase())
    : first ? (T.lv >= 4 ? 'Right · ' + V.fmt(ms) : 'Right') : T.hint ? 'Right · after Show, not counted' : 'Right · not first try: the help comes back for a while';
  touch('task');
  saveData();
  kcPaint();
  kcTm = setTimeout(() => { if (S.kc === R && !R.finished && S.screen === 'keys') kcNextTask(); }, first ? KC_OK_MS : KC_FIX_MS);
}

export function kcShow() {
  const R = S.kc, T = R && R.task;
  if (!T || T.st !== 'wait' || T.lit) return;
  T.hint = true;
  T.fb = ''; T.fbc = '';
  kcPaint();
}

export function kcListen() {
  const R = S.kc, T = R && R.task;
  if (!T || T.key.startsWith('kgrp:')) return;
  tones([E.kcTarget(T.key, R.near)[0]]);
  if (T.st === 'wait' && !T.lit) { T.hint = true; kcPaint(); } // hearing the answer is a hint, as in the other trainers
}

function kcDone() {
  const R = S.kc;
  clearTimeout(kcTm);
  R.finished = true;
  const was = R.step, open = E.kcOpen(ST.data);
  const sum = E.kcSummary(R.res);
  ST.data.rounds.push({ t: Date.now(), kind: 'keys', step: R.step, n: sum.n, ok: sum.ok, ni: sum.n, oki: sum.ok, ...(R.check ? { check: 1 } : {}) });
  ST.data.rounds = ST.data.rounds.slice(-300);
  saveData();
  syncSk(true);
  S.kcSum = { ...sum, step: was, opened: E.kcStepDone(ST.data, was) && open > was && !R.check ? open : null, taught: R.res.filter((r) => r.dep.includes('teach')).length, hints: R.res.filter((r) => r.hint).length };
  if (sesOwn(R)) return sesDrillDone('Keyboard: ' + sum.ok + ' of ' + sum.n + ' first try' + (sum.up.length ? ' · ' + sum.up.length + ' with less help' : ''));
  go('keysdone');
}

export function kcClose() {
  const R = S.kc;
  clearTimeout(kcTm);
  if (R) R.finished = true;
  if (ST.sessDirty || (R && R.res.length)) saveData();
  S.ptab = 'notes';
  go('practice');
}
