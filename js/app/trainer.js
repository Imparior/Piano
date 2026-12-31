// js/app/trainer.js: Practice rounds: notes, intervals and chords (startRound, nextTask, trainKey, record, finishRound).. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as HV from '../harmonyview.js';
import { rangeForWidth } from '../keyboard.js';
import * as V from '../views.js';
import { ST } from './state.js';
import { readStart } from './readnotes.js';
import { $, S, cfg, held, saveCfg, saveData, toast } from './store.js';
import { go, mountKb, show } from './screens.js';
import { inSes, sesBlockDone, sesOwn } from './today.js';
import { whyGate } from './explain.js';
import { hFinish, hPaint, hWrong, kindWord } from './harmony.js';
import { breakFeed, tones, touch } from './hub.js';
import { hesc } from './songcore.js';

/* ---------- training ---------- */
const TIMES = () => [...(ST.data.sessions || []).map((s) => s.a), ...ST.data.rounds.map((r) => r.t), ...(ST.prog.log || []).map((r) => r.t)];

// opts.teach: the round is a teaching repeat (a lesson's New block); a round of fewer than 3 different items is one too.
// Its answers are logged as dependent (dep teach) and never move an item up.
export function startRound(kind, list, opts = {}) {
  if (kind === 'read') return readStart();
  let pools;
  // Kinds are never shuffled one by one: a list is grouped by kind, a weak round gets one pool per kind, a mixed round
  // takes its trainers in runs of 5-8 tasks (R.run), and the screen says what the run is ("Now: chords").
  if (kind === 'again') pools = [E.groupKeys(list || [])];
  else if (kind === 'weak') { const w = E.weakest(ST.data.items, 10); pools = [...new Set(w.map(E.groupOf))].map((g) => w.filter((k) => E.groupOf(k) === g)); }
  else if (kind === 'mix') pools = E.mixPools(cfg);
  else if (kind === 'staff') pools = [E.readPool(cfg.read.clef)];
  else pools = [E.poolFor(kind, cfg)];
  pools = pools.filter((p) => p.length);
  if (!pools.length) { toast('Nothing to practice. Turn on at least one option.'); return; }
  if (['note', 'interval', 'chord', 'weak'].includes(kind)) { cfg.lastKind = kind; saveCfg(); }
  // pi: which pool is next (mixed rounds take the trainers in turn); queue: missed tasks that come back two tasks later
  const distinct = new Set(pools.flat().map(E.baseKey)).size;
  // A Weak spot round is no longer than three tasks per weak item: one weak item was asked ten times in a row (2026-12-11).
  const total = kind === 'again' ? pools[0].length : kind === 'weak' ? Math.min(cfg.round, Math.max(3, distinct * 3)) : cfg.round, groups = kind === 'again' ? new Set(pools[0].map(E.groupOf)).size : pools.length;
  const pi0 = kind === 'mix' ? Math.floor(Math.random() * pools.length) : 0;
  const runLen = E.runLength(total, groups), even = kind !== 'again' && pools.some((x) => itemsOf(x) < 2);
  S.round = newRound({ avoid: opts.avoid || null, teach: !!opts.teach || distinct < 3, check: !!opts.check, keys: !!opts.keys, kind, pools, multi: groups > 1, runLen, even, run: { pi: pi0, left: runOf({ even, runLen }, pools[pi0]) }, list: kind === 'again' ? pools[0] : null, total });
  if (S.screen === 'train') show('train'); else go('train');
}

// Each kind comes as one block (a run), as long as every kind has two or more items. A kind with a single item would be
// asked a whole run in a row (one weak note five times, 2026-12-11): then every kind gives each of its items once and
// the kinds take turns, so all items get the same number of tries and none comes twice in a row.
const itemsOf = (pool) => new Set(pool.map(E.baseKey)).size;

const runOf = (R, pool) => (R.even ? Math.min(R.runLen, itemsOf(pool)) : R.runLen);

const newRound = (o) => ({ teach: false, check: false, same: false, dep: null, hintBeforeErr: false, multi: false, runLen: 99, run: { pi: 0, left: 99 }, list: null, results: [], queue: [], served: 0, task: null, m: E.createMatcher({ windowMs: cfg.window }), t0: 0, hint: 0, hs: 0, had: 0, pt: 0, flat: false, listens: 0, errs: 0, wrong: [], fb: '', fbc: '', done: false, show: null, again: false, finished: false, tm: 0, avoid: null, ...o });


// Harmony drills (stage 4): chord steps 1-4 and Build a chord are rounds of this trainer with a fixed task list.
// R.h = { kind: 'chord' | 'build', id, step }. Steps 1-2 are teaching rounds (keys shown, not scored).
export function hRound(kind, id, step) {
  const h = E.hState(ST.data);
  // Build a chord: the tasks missed in the round before come first; triads stay on white keys until "Major or minor
  // third" is passed (a session can start the triad step early)
  const L = kind === 'chord' ? E.stepTasks(h, id, step) : { keys: E.buildTasks(step, undefined, undefined, { first: ((h.build.res || [])[step - 1] || {}).miss || [], white: (h.build.now || 1) < 5 }), teach: false };
  S.round = newRound({ kind: kind === 'chord' ? 'chord' : 'build', h: { kind, id, step }, teach: L.teach, list: [...L.keys], pools: [L.keys], total: L.keys.length, prevRep: null });
  if (S.screen === 'train') show('train'); else go('train');
}

export const hCap = (R) => (R.h.kind === 'chord' ? R.h.id + ' · step ' + R.h.step + ' · ' + HV.STEP_T[R.h.step - 1] : 'Build a chord · ' + E.H_BUILD[R.h.step - 1].t);

const hTitle = (T) => (T.kind === 'build' ? T.title + ' ' + T.sub : T.h === 'shape' ? T.title + ' · ' + (T.hand === 'l' ? 'left' : 'right') + ' hand' : T.h ? T.title : E.itemLabel(T.key, cfg.blackNames));


export const counted = (R) => R.results.filter((r) => !r.again).length;

export function nextTask() {
  const R = S.round;
  clearTimeout(R.tm);
  const n = counted(R);
  if (S.ses.over && sesOwn(R)) return sesBlockDone(); // the block's time is up: stop between two tasks
  if (n >= R.total) return finishRound();
  let key, again = false;
  if (R.multi && !R.list && R.run.left <= 0) { R.run.pi++; R.run.left = runOf(R, R.pools[R.run.pi % R.pools.length]); } // the next kind starts
  const pool0 = R.list ? null : R.pools[R.run.pi % R.pools.length], curG = E.groupOf(R.list ? R.list[n] : pool0[0]);
  // a missed task comes back inside a run of its own kind, never right after the same item (it waits one more task)
  const prevB = R.avoid ? E.baseKey(R.avoid) : null;
  // (harmony rounds compare the exact task: every Build a chord task of a step has the same base key, so a missed one
  // never came back although the screen said it would; and it does not jump in right before its own place in the list)
  const q = R.queue.findIndex((x) => x.at <= R.served && (!R.multi || E.groupOf(x.key) === curG) && (R.teach || (R.h ? x.key !== R.avoid && x.key !== R.list[n] : E.baseKey(x.key) !== prevB)));
  if (R.multi && !R.list) R.run.left--;
  if (q >= 0) { key = R.queue.splice(q, 1)[0].key; again = true; }
  else if (R.list) {
    // a check round never serves the same item twice in a row when a later task differs: swap that one in (a lesson's New block keeps its order)
    // (not in harmony rounds: their list is already spread by root, and the swap turned "Major or minor third" into a strict major, minor, major, minor)
    if (!R.teach && !R.h && E.baseKey(R.list[n]) === prevB) { const j = R.list.findIndex((k, i) => i > n && E.baseKey(k) !== prevB); if (j > 0) [R.list[n], R.list[j]] = [R.list[j], R.list[n]]; }
    key = R.list[n];
  } else {
    const pool = pool0;
    // progressions: one key at a time until it is settled (C, then G, then F), then mix; never twice in a row
    const fresh = pool[0].startsWith('prog:') ? pool.find((k) => !(ST.data.items[k] && ST.data.items[k].box >= 2)) : null;
    key = (fresh !== prevB && fresh) || E.pickItem(pool, ST.data.items, { avoid: R.avoid, unlock: R.kind !== 'weak', open: pool[0].startsWith('pitch:') ? 5 : undefined });
  }
  R.same = prevB !== null && E.baseKey(key) === prevB; // only where the pool has one item, or in a New block
  if (R.h) { R.same = R.prevRep === key; R.prevRep = key; } // harmony: build:third@52 then build:third@55 are different tasks
  R.served++;
  R.avoid = key;
  R.task = E.makeTask(key, cfg);
  R.m.startTask(R.task, [...held.keys()]);
  R.hint = 0; R.hs = 0; R.had = 0; clearTimeout(R.pt); clearTimeout(R.wt); R.flash = 0; R.wpend = false; R.played = null; R.stuck = null; R.listens = 0; R.errs = 0; R.wrong = []; R.fb = ''; R.fbc = ''; R.done = false; R.show = null; R.again = again; R.hintBeforeErr = false; R.dep = null; R.u = 0; if (R.keys && !R.h) R.hs = 3; /* a teaching repeat of a session: the key is lit (the sheet says so) */
  R.flat = isFlatTask(R.task);
  R.t0 = performance.now();
  fitKb(R.task);
  paintTrain();
  whyGate(R);
}


// Exact-key tasks: slide the on-screen keyboard by whole octaves so the target keys are on it.
export function fitKb(task) {
  if (!ST.kb || S.screen !== 'train' || (ST.kbInput && ST.kbInput.busy())) return;
  const ex = task.steps.filter((s) => s.exact || s.hv === 'hands').flatMap((s) => s.disp);
  let [lo, hi] = rangeForWidth($('kbw').clientWidth || 360);
  if (ex.length) { const a = Math.min(...ex), b = Math.max(...ex); while (a < lo && lo > 21) { lo -= 12; hi -= 12; } while (b > hi && hi < 108) { lo += 12; hi += 12; } }
  if (lo !== ST.kb.lo || hi !== ST.kb.hi) mountKb([lo, hi], true);
}


// Names on the screen follow the task: E♭ major says E♭, never D♯. Exact tasks add the octave.
const isFlatTask = (T) => (T.prog ? /♭/.test(T.steps.map((x) => x.tones).join(' ')) : T.kind === 'chord' ? /♭/.test(T.tones || '') : T.kind === 'interval' ? /♭/.test(T.answer || '') : cfg.blackNames === 'flat');

const nameOf = (R, st, m, oct = false) => ((st.lab || {})[m % 12] || (R.flat ? E.FLAT : E.SHARP)[m % 12]) + (oct ? E.octaveOf(m) : '');

const toWord = (n) => (n === 1 ? 'one octave' : n === 2 ? 'two octaves' : n + ' octaves');


// What to say after a wrong key: where the answer is (single notes), what does not belong (chords), what to press (pairs).
export function wrongText(R, st, m, r) {
  const T = R.task, N = (k, oct = st.exact) => nameOf(R, st, k, oct);
  if (r.reason === 'bass') return 'Right notes, but ' + ((st.lab || {})[st.bass] || E.SHARP[st.bass]) + ' must be the lowest';
  if (st.hv === 'pair') { // the third step of an interval: name every wrong key and the two to press
    const v = R.m.view(), bad = Object.keys(v).filter((k) => v[k] === 'bad').map(Number);
    if (!bad.includes(m)) bad.push(m);
    const [a, b] = st.disp.map((k) => (st.hintLab || {})[k]);
    return 'That is ' + bad.sort((x, y) => x - y).map((k) => N(k, true)).join(' + ') + '. Press the two lit keys, ' + a + ' and ' + b + ', at the same time.';
  }
  if (st.ids.length > 2 && st.exact && st.hv === 'chord') { // a chord in exact octaves: a right letter in another octave
    const want = st.ids.find((id) => id % 12 === m % 12);
    if (want !== undefined) { const d = Math.round((want - m) / 12); return 'Right note, wrong octave. ' + N(want, true) + ' is ' + toWord(Math.abs(d)) + ' to the ' + (d > 0 ? 'right' : 'left') + '.'; }
  }
  if (st.ids.length > 2) {
    const title = st.name || T.title;
    return N(m, false) + ' is not in ' + title + (R.errs >= 2 && (st.tones || T.tones) ? ' · ' + title + ' is ' + (st.tones || T.tones) + ' (counts as a hint)' : '');
  }
  const pc = m % 12, black = !E.isWhite(m);
  if (st.any) { // first note of an interval, any octave: how to find the letter
    const want = st.ids[0];
    return 'That is ' + N(m, true) + '. First find ' + E.article(E.SHARP[want]) + ': ' + E.landmark(want, 'it');
  }
  const want = st.exact ? st.ids[0] : null;
  if (st.exact && pc === want % 12) { // right letter, other octave
    const d = Math.round((want - m) / 12);
    return 'Right note, wrong octave. ' + N(want, true) + ' is ' + toWord(Math.abs(d)) + ' to the ' + (d > 0 ? 'right' : 'left') + '.';
  }
  let best = want;
  if (best === null) for (let k = m - 6; k <= m + 6; k++) if (E.pcOf(k) === st.ids[0] && (best === null || Math.abs(k - m) < Math.abs(best - m))) best = k;
  const subj = T.kind === 'note' && T.title ? T.title.split(' / ')[0] : T.kind === 'interval' ? 'Your second note' : 'The note';
  const side = best > m ? 'right' : 'left', dist = Math.abs(best - m), tw = E.isWhite(best);
  let where;
  if (dist > 12) where = 'more than an octave to the ' + side;
  else if (black && tw && dist === 1) where = 'the white key just to the ' + side;
  else if (!black && !tw && dist === 1) where = 'the black key just to the ' + side;
  else if (!black && tw) { let wk = 0; for (let k = Math.min(m, best) + 1; k <= Math.max(m, best); k++) if (E.isWhite(k)) wk++; where = wk + (wk === 1 ? ' white key' : ' white keys') + ' to the ' + side; }
  else where = dist + ' keys to the ' + side + ' (black keys count)';
  return 'That is ' + N(m) + (black ? ' (black key)' : '') + '. ' + subj + ' is ' + where + '.';
}


// A chord that is only partly down says how many keys are missing; letting go says to hold them.
function chordNudge(R) {
  clearTimeout(R.pt);
  const st = R.m.step;
  if (!st || (st.hv !== 'chord' && st.hv !== 'hands') || R.done || R.show) return;
  const v = R.m.view();
  if (!Object.keys(v).some((k) => v[k] === 'ok') || Object.keys(v).some((k) => v[k] === 'bad')) return;
  const mine = R.task, k = R.m.stepIndex;
  R.pt = setTimeout(() => {
    if (S.round !== R || R.task !== mine || R.m.stepIndex !== k || R.done || R.show || S.screen !== 'train') return;
    const w = R.m.view(), have = [...new Set(Object.keys(w).filter((x) => w[x] === 'ok').map((x) => +x % 12))];
    if (!have.length || Object.keys(w).some((x) => w[x] === 'bad') || have.length >= st.ids.length && st.hv !== 'hands') return;
    if (st.hv === 'hands') { R.fb = 'One ' + st.one + ' is down. Keep it down and play ' + E.article(st.one) + ' in another octave with your other hand.'; R.fbc = 'warn'; paintTrain(); return; }
    const n = st.ids.length, miss = n - have.length, title = st.name || R.task.title, names = have.map((p) => (st.lab || {})[p] || E.SHARP[p]);
    R.fb = n > 3 ? have.length + ' of ' + n + ' keys. ' + title + ' has ' + (n === 4 ? 'four' : n) + ' notes: add ' + (miss === 1 ? 'one more' : miss + ' more') + '.'
      : have.length + ' of ' + n + ' keys: ' + names.join(' and ') + '. ' + title + ' has ' + (miss === 1 ? 'one more note' : miss + ' more notes') + '. Keep them down and add ' + (miss === 1 ? 'it' : 'them') + '.';
    R.fbc = 'warn';
    paintTrain();
  }, 1000);
}


export function trainKey(m, on, t, vel) {
  const R = S.round;
  if (!R || !R.task || R.finished || R.show) return;
  const st = R.m.step;
  const r = on ? R.m.press(m, t, vel) : R.m.release(m, t);
  // 0.28.0: the wrong key stays red on the keyboard until the next key or the next task (it used to show only while held)
  if (on && r.type !== 'ghost') R.stuck = r.type === 'wrong' ? m : null;
  if (r.type === 'wrong') {
    if (!R.errs) R.hintBeforeErr = hintsOf(R) > 0; // a hint or Listen already used: this attempt was not alone
    R.errs++;
    if (r.id !== undefined) R.wrong.push(st.exact && R.task.kind === 'chord' ? r.id % 12 : r.id); // what was pressed instead, as a note letter
    clearTimeout(R.pt);
    if (R.h || R.task.h) hWrong(R, m, r); // a harmony task says what was played, also inside a Weak spot round
    else { R.fb = wrongText(R, st, m, r); R.fbc = 'bad'; }
    if (!R.h) {
      if (st.hv === 'chord' && R.errs >= 2 && R.hs < 1) { R.hs = 1; R.hint = Math.max(R.hint, 1); } // naming the tones is a hint
      if (R.errs === 3 && R.hs < 3) { R.hs = 3; R.hint = 3; } // third miss: show the key (the message above says what to play)
    }
  } else if (r.type === 'step') { // the hint text stays after the wrong key is let go: it says where to look
    R.fb = ''; R.fbc = ''; R.hs = 0; R.had = 0; clearTimeout(R.pt); clearTimeout(R.wt); R.flash = 0;
    if (R.task.kind === 'interval') fitKb(R.task); // the next notes are counted from the key that was pressed
  } else if (r.type === 'done') {
    clearTimeout(R.pt);
    stepDone(t);
  } else if (r.type === 'ok') {
    R.had++;
    const v = R.m.view();
    if (R.fbc && !Object.keys(v).some((k) => v[k] === 'bad')) { R.fb = ''; R.fbc = ''; } // the old message goes with the first good key
    chordNudge(R);
  } else if (r.type === 'release' && st.hv === 'chord' && R.had && R.fbc !== 'bad' && !R.wpend && !Object.keys(R.m.view()).length) {
    R.had = 0; clearTimeout(R.pt);
    R.fb = st.ids.length === 2 ? 'Keep both keys down: they must sound together.' : 'Keep the keys down: all notes of the chord must sound together.'; R.fbc = 'warn';
  } else if (r.type === 'release') chordNudge(R);
  paintTrain();
}


// One place that stores an answered or skipped task: item stats plus the raw attempt log.
// dep: why the answer does not show what is known alone (E.depReasons); a hint counts only when it came before any wrong key.
function record(res) {
  const R = S.round;
  R.dep = E.depReasons({ again: R.again, same: R.same, hint: res.hints > 0 && (!R.errs || R.hintBeforeErr), teach: R.teach, explain: !!R.u });
  res.dep = R.dep;
  E.recordAnswer(ST.data.items, R.task.key, res);
  breakFeed({ ok: !!res.first, ms: res.ms });
  const ent = E.attemptEntry({ task: R.task, res, trace: R.m.trace, shownAt: R.t0, now: Date.now(), mode: R.h ? 'harmony' : inSes(R) ? 'session' : ['weak', 'mix', 'again'].includes(R.kind) ? R.kind : 'practice' });
  if (R.h) { ent.dep = [...(R.dep || [])]; ent.hs = R.h.kind + ':' + (R.h.id ? R.h.id + ':' : '') + R.h.step; }
  if (R.u) ent.u = 1; // "? I don't understand" was opened: not a wrong answer, a task that was not understood
  { const cz = res.errs ? E.causeOf(R.task, res.wrong) : null; if (cz) ent.cause = cz; }
  E.logAttempt(ST.data, ent);
  touch('task');
  saveData();
}

const hintsOf = (R) => Math.max(R.hint, R.listens ? 1 : 0); // Listen plays the answer: it is a hint


function stepDone(t) {
  const R = S.round, key = R.task.key;
  const ms = Math.max(0, t - R.t0);
  const hints = hintsOf(R);
  const first = !R.errs && !hints;
  const tm = E.answerTiming(R.m.trace, R.t0, R.m.step.ids.length);
  record({ ms, errs: R.errs, hints, listens: R.listens, skipped: false, wrong: R.wrong, span: tm.span, again: R.again });
  const gap = tm.gaps.length ? Math.max(...tm.gaps) : 0; // ms between the keys of a chord
  R.results.push({ key, rep: R.task.rep || key, title: R.h ? hTitle(R.task) : E.itemLabel(key, cfg.blackNames), ms, errs: R.errs, hints, first, skipped: false, again: R.again, gap, dep: R.dep, teach: R.teach });
  if (R.errs && !R.again && !R.teach && !R.check) R.queue.push({ at: R.served + 2, key: R.task.rep || key }); // a check asks each item once
  R.done = true; clearTimeout(R.wt); R.flash = 0;
  { const v = R.m.view(); R.played = Object.keys(v).filter((k) => v[k] === 'ok').map(Number); }
  R.fb = R.h ? (R.teach ? 'Right · learning step, with help' : (R.dep || []).length ? 'Right · ' + (R.dep.includes('hint') ? 'after a hint' : R.dep.includes('again') ? 'second try' : 'same task again') + ', not counted' : !first ? 'Right · ' + V.fmt(ms) + ' · not first try' : V.fmt(ms) + (R.h.kind === 'chord' && R.h.step === 4 ? (ms < E.H_RULES.mixed.each ? ' · under 3 s' : ' · first try, over 3 s') : ' · first try'))
    : 'Correct · ' + V.fmt(ms) + (first ? ' · first try' : '') + (key.startsWith('chord:') && tm.span > E.CHORD_SPAN_MS ? ' · next time press it in one move' : '');
  R.fbc = 'ok';
  if (cfg.autoNext) {
    const mine = R;
    R.tm = setTimeout(() => { if (S.round === mine && S.screen === 'train') nextTask(); }, 1000);
  }
}


// Skip: store it, then show and play the answer before moving on.
export function skip() {
  const R = S.round;
  if (R.done || R.show) return nextTask();
  const key = R.task.key, hints = hintsOf(R);
  record({ ms: 0, errs: R.errs, hints, listens: R.listens, skipped: true, wrong: R.wrong, again: R.again });
  R.results.push({ key, rep: R.task.rep || key, title: R.h ? hTitle(R.task) : E.itemLabel(key, cfg.blackNames), ms: 0, errs: Math.max(1, R.errs), hints, first: false, skipped: true, again: R.again, dep: R.dep, teach: R.teach });
  if (!R.again && !R.teach && !R.check) R.queue.push({ at: R.served + 2, key: R.task.rep || key });
  const st = R.task.prog ? R.m.step : R.task.steps[R.task.steps.length - 1];
  R.show = st;
  tones(st.disp);
  R.fb = (R.h ? 'Skipped · here it is: ' : 'Answer: ') + st.disp.map((m) => (st.hintLab || {})[m] || E.SHARP[m % 12]).join(' – ') + (R.h && !R.teach ? '. It comes back later' : '');
  R.fbc = R.h ? 'bad' : '';
  const mine = R;
  R.tm = setTimeout(() => { if (S.round === mine && S.screen === 'train') nextTask(); }, 2300);
  paintTrain();
}


export function listenTask() {
  const R = S.round, st = R.show || R.m.step;
  if (R.check && !R.done && !R.show) return; // Listen plays the answer: not in a check
  if (R.task.kind === 'interval') tones(R.task.steps[2].disp, 450); else tones(st.disp);
  if (!R.done && !R.show) { R.listens++; R.fb = 'Listen counts as a hint for this task.'; R.fbc = ''; paintTrain(); }
}


function finishRound() {
  const R = S.round;
  R.finished = true;
  if (R.h) return hFinish(R);
  const own = R.results.filter((r) => !r.again), ind = R.results.filter((r) => !r.dep);
  ST.data.rounds.push({ t: Date.now(), kind: R.kind, n: own.length, ok: own.filter((r) => r.first).length, med: E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms)), ni: ind.length, oki: ind.filter((r) => r.first).length });
  ST.data.rounds = ST.data.rounds.slice(-300);
  saveData();
  if (inSes(R)) return sesBlockDone(); // in a session the next block follows, the session has its own summary
  go('summary');
}


// The hint ladder. Only the answer is ever orange; every step also writes a line in the message field (hintLine).
//   notes:     1 outline of the black-key group next to the answer, 2 letters on the white keys, 3 the key
//   intervals: 1 the rule in words, 2 the keys counted 1, 2, 3 from the first note, 3 the second key
//   chords:    1 the notes in words, 2 letters on the white keys, 3 the keys of the chord
function trainView() {
  const R = S.round, st = R.show || R.m.step, o = {}, labels = {}, h = R.show ? 3 : R.hs;
  // a Build a chord task keeps its own spelling (a minor third up from F is A♭, it was labelled G♯3 after the answer)
  const lab = (m) => (R.task.h && (st.hintLab || {})[m]) || nameOf(R, st, m, !!(st.exact || st.any || st.hv === 'hands'));
  if (st.root !== undefined) { o[st.root] = 'root'; labels[st.root] = (st.hintLab || {})[st.root]; }
  if (R.task.h === 'build' && R.task.root !== undefined) { o[R.task.root] = 'root'; labels[R.task.root] = (st.hintLab || {})[R.task.root]; } // Build a chord in a Weak spot round: the given note is lit
  if ((st.hv === 'land' || st.hv === 'hands') && h >= 1 && h < 3) { // outline the black keys that surround the answer
    for (const m0 of st.disp) {
      const c = Math.floor(m0 / 12) * 12;
      for (const pc of E.groupSize(m0) === 2 ? [1, 3] : [6, 8, 10]) if (c + pc >= ST.kb.lo && c + pc <= ST.kb.hi) o[c + pc] = 'grp';
    }
  }
  if (h === 2 && (st.hv === 'land' || st.hv === 'chord' || st.hv === 'hands')) for (let m = ST.kb.lo; m <= ST.kb.hi; m++) if (E.isWhite(m)) labels[m] = m % 12 === 0 ? 'C' + E.octaveOf(m) : E.SHARP[m % 12];
  if (st.hv === 'count' && h >= 2) (st.count || []).forEach((c) => { o[c.m] = 'cnt'; labels[c.m] = String(c.n); });
  if (R.task.band !== undefined && st.hv === 'chord' && !R.done && !R.show && h < 3) for (let m = 12 * (R.task.band + 1); m < 12 * (R.task.band + 2); m++) if (m >= ST.kb.lo && m <= ST.kb.hi) o[m] = 'band'; // the octave to play in
  if (h >= 3 || st.hv === 'pair') { st.disp.forEach((m) => (o[m] = 'tgt')); Object.assign(labels, st.hintLab); }
  const v = R.m.view();
  for (const m in v) { o[m] = v[m]; labels[m] = lab(+m); }
  if (R.stuck != null && !R.show && !R.done && [undefined, 'grp', 'band', 'cnt'].includes(o[R.stuck])) { o[R.stuck] = 'bad'; labels[R.stuck] = lab(R.stuck); }
  return [o, labels];
}

const hintLine = (R, st) => (R.hs && !R.done && !R.show && (st.hints || [])[R.hs - 1] ? (R.keys ? '' : 'Hint ' + R.hs + ' · ') + st.hints[R.hs - 1] : ''); // a teaching repeat shows the key: no hint number


export function paintTrain() {
  const R = S.round;
  if (S.screen !== 'train' || !R || !R.task || !ST.kb) return;
  if (R.h) return hPaint(R);
  const T = R.task, st = R.show || R.m.step, open = R.hs || R.done || R.show;
  $('tk').textContent = (R.again ? 'Again · ' : '') + (R.multi ? 'Now: ' + E.GROUP_LABEL[E.groupOf(T.key)] : T.k);
  const withStaff = T.staff && (T.kind === 'note' || cfg.intervals.prompt === 'Staff');
  const sb = $('tstaff'), sk = withStaff ? T.key + T.title : '';
  if (sb.dataset.k !== sk) { sb.dataset.k = sk; sb.innerHTML = withStaff ? V.staff(T.staff, T.kind === 'note' && T.clef ? T.clef : 'grand') : ''; }
  const tt = $('tt');
  if (T.h === 'chord') tt.innerHTML = hesc(T.title) + kindWord(T);
  else tt.textContent = T.prog ? st.name : T.title || (R.done || R.show ? T.answer : '');
  tt.className = 'big' + (T.kind === 'interval' || T.prog || withStaff ? ' sm' : '');
  $('tp').innerHTML = T.prog ? T.prog.map((c, i) => `<span class="${R.done || i < R.m.stepIndex ? 'done' : i === R.m.stepIndex ? 'cur' : ''}">${c}</span>`).join('') : '';
  const tones = st.tones || T.tones;
  $('ts').textContent = T.prog ? (open ? tones + ' · ' : '') + 'chord ' + (R.m.stepIndex + 1) + ' of ' + T.prog.length + ' · ' + T.sub
    : T.kind === 'chord' ? (open ? tones + ' · ' : '') + T.sub
      : T.kind === 'interval' ? (R.done ? T.summary : st.say) : T.sub;
  const f = $('tf'), hl = R.fb ? '' : hintLine(R, st);
  const how = !R.fb && !hl && !R.done && !R.show && T.h && T.how ? T.how + (T.gen ? '. ' + T.gen : '') : ''; // a harmony task in a Weak spot round: what to play, in one line
  f.className = 'fb ' + (hl ? 'hint' : how ? '' : R.fbc);
  f.textContent = R.fb || hl || how || ' ';
  const n = counted(R);
  $('pbar').style.width = (n / R.total) * 100 + '%';
  $('pcount').textContent = Math.min(n + (R.again || R.done || R.show ? 0 : 1), R.total) + ' of ' + R.total; // the number of the task on the screen (it used to jump ahead once the task was answered)
  $('hintBtn').textContent = 'Hint' + (R.hs ? ' · ' + (T.h ? (R.hs >= 3 ? 2 : 1) + '/2' : R.hs + '/3') : '');
  $('whyBtn').hidden = !!R.check || !E.typeOf(R.task) || R.done || !!R.show; $('hintBtn').hidden = !!R.check || !!R.keys; $('listenBtn').hidden = !!R.check && !R.done && !R.show;
  $('nextBtn').hidden = !((R.done && !cfg.autoNext) || R.show);
  const own = R.results.filter((r) => !r.again);
  const firsts = own.filter((r) => r.first).length;
  const acc = own.length ? Math.round((firsts / own.length) * 100) + '%' : '—';
  const med = E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms));
  $('sAcc').textContent = 'Accuracy ' + acc;
  $('sMed').textContent = 'Median ' + (med ? V.fmt(med) : '—');
  $('sAcc2').textContent = acc;
  $('alog').innerHTML = V.answersLog(R.results);
  const [o, labels] = trainView();
  ST.kb.paint(o, labels);
}
