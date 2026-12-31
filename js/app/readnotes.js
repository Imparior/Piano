// js/app/readnotes.js: Read notes: the staff answered with letter buttons.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { $, S, cfg, saveData, toast } from './store.js';
import { go, show } from './screens.js';
import { ST } from './state.js';
import { touch } from './hub.js';

/* ---------- read notes: the staff, answered with letter buttons, no piano ---------- */
const READ_GO = 450, READ_GO_SHOWN = 2600; // ms before the next note: after a right answer, after the answer was shown

export function readStart(list, opts = {}) {
  const pool = list ? [...list] : E.readPool(cfg.read.clef);
  if (!pool.length) { toast('Nothing to practice.'); return; }
  S.read = { check: !!opts.check, teach: new Set(pool).size < 3, same: false, dep: null, pool, list: list || null, total: list ? pool.length : cfg.read.len, results: [], queue: [], served: 0, task: null, avoid: null, tm: 0, finished: false, errs: 0, wrong: [], t0: 0, done: false, show: false, again: false, fb: '', fbc: '', marks: {}, intro: '' };
  if (S.screen === 'read') show('read'); else go('read');
}

const readCounted = (R) => R.results.filter((r) => !r.again).length;

export function readNext() {
  const R = S.read;
  clearTimeout(R.tm);
  const n = readCounted(R);
  if (n >= R.total) return readFinish();
  let key, again = false;
  const q = R.queue.findIndex((x) => x.at <= R.served && x.key !== R.avoid); // never the same note twice in a row
  if (q >= 0) { key = R.queue.splice(q, 1)[0].key; again = true; }
  else if (R.list) {
    if (R.list[n] === R.avoid) { const j = R.list.findIndex((k, i) => i > n && k !== R.avoid); if (j > 0) [R.list[n], R.list[j]] = [R.list[j], R.list[n]]; }
    key = R.list[n];
  } else key = E.pickItem(R.pool, ST.data.items, { avoid: R.avoid });
  R.same = key === R.avoid;
  R.served++;
  R.avoid = key;
  R.task = E.makeReadTask(key);
  R.intro = E.stageIntro(ST.data.items, key); // a stage met for the first time says how its lines are named
  R.errs = 0; R.wrong = []; R.done = false; R.show = false; R.skipped = false; R.again = again; R.fb = ''; R.fbc = ''; R.marks = {};
  R.t0 = performance.now();
  paintRead();
}

function readRecord(res) {
  const R = S.read;
  R.dep = E.depReasons({ again: R.again, same: R.same, teach: R.teach }); // no hints here: the answer is shown only after two wrong letters
  res.dep = R.dep;
  E.recordAnswer(ST.data.items, R.task.key, res);
  E.logAttempt(ST.data, E.attemptEntry({ task: R.task, res, trace: [], shownAt: R.t0, now: Date.now(), mode: 'read' }));
  touch('task');
  saveData();
}

function readReveal() { // the answer is shown: only its letter is highlighted, the line says where the note sits
  const R = S.read, T = R.task;
  R.show = true;
  R.fb = `It is ${T.letter}: ${T.where}. Tap ${T.letter} to go on.`; R.fbc = '';
}

export function readAnswer(letter) {
  const R = S.read;
  if (!R || !R.task || R.finished || R.done || S.screen !== 'read') return;
  const T = R.task, r = E.answerRead(T, letter);
  if (R.skipped) { if (r.ok) readNext(); return; } // after "Don't know" the answer is stored already: the right letter goes on
  if (R.marks[letter]) return;
  if (!r.ok) {
    R.errs++; R.wrong.push(r.id); R.marks[letter] = 'bad';
    if (R.errs >= 2) { readReveal(); R.fb = `Not ${letter}. ` + R.fb; } else { R.fb = `Not ${letter}. Try again.`; R.fbc = 'bad'; }
    paintRead();
    return;
  }
  const ms = Math.max(0, performance.now() - R.t0), first = !R.errs;
  readRecord({ ms, errs: R.errs, hints: 0, skipped: false, wrong: R.wrong, again: R.again });
  R.results.push({ key: T.key, title: E.itemLabel(T.key, cfg.blackNames), ms, errs: R.errs, hints: 0, first, skipped: false, again: R.again, dep: R.dep });
  if (R.errs && !R.again && !R.check) R.queue.push({ at: R.served + 2, key: T.key });
  R.done = true; R.marks[letter] = 'ok';
  R.fb = 'Correct · ' + V.fmt(ms) + (first ? ' · first try' : ''); R.fbc = 'ok';
  const mine = R;
  R.tm = setTimeout(() => { if (S.read === mine && S.screen === 'read') readNext(); }, R.errs ? 900 : READ_GO);
  paintRead();
}

export function readSkip() {
  const R = S.read;
  if (!R || !R.task || R.finished || R.done || S.screen !== 'read') return;
  if (R.skipped) return readNext();
  const T = R.task;
  readRecord({ ms: 0, errs: R.errs, hints: 0, skipped: true, wrong: R.wrong, again: R.again });
  R.results.push({ key: T.key, title: E.itemLabel(T.key, cfg.blackNames), ms: 0, errs: Math.max(1, R.errs), hints: 0, first: false, skipped: true, again: R.again, dep: R.dep });
  if (!R.again && !R.check) R.queue.push({ at: R.served + 2, key: T.key });
  R.skipped = true; // already stored: a tap on the letter only moves on
  readReveal();
  const mine = R;
  R.tm = setTimeout(() => { if (S.read === mine && S.screen === 'read') readNext(); }, READ_GO_SHOWN);
  paintRead();
}

function readFinish() {
  const R = S.read, own = R.results.filter((r) => !r.again), ind = R.results.filter((r) => !r.dep);
  R.finished = true;
  ST.data.rounds.push({ t: Date.now(), kind: 'read', n: own.length, ok: own.filter((r) => r.first).length, med: E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms)), ni: ind.length, oki: ind.filter((r) => r.first).length });
  ST.data.rounds = ST.data.rounds.slice(-300);
  saveData();
  go('readdone');
}

export function paintRead() {
  const R = S.read;
  if (S.screen !== 'read' || !R || !R.task) return;
  const T = R.task, ck = R.served + T.key;
  $('rk').textContent = (R.again ? 'Again · ' : '') + (R.intro ? 'New · ' + E.READ_STAGES[T.stage].title : 'Name this note');
  const sb = $('rstaff');
  if (sb.dataset.k !== ck) { sb.dataset.k = ck; sb.innerHTML = V.staff(T.staff, T.clef); }
  $('rs').textContent = R.intro && !R.done ? R.intro : '';
  const f = $('rf');
  f.className = 'fb ' + R.fbc;
  f.textContent = R.fb || ' ';
  document.querySelectorAll('#rpad .lt').forEach((b) => {
    const l = b.dataset.v;
    b.className = 'lt' + (R.marks[l] ? ' ' + R.marks[l] : R.show && l === T.letter ? ' tgt' : '');
    b.disabled = !!R.done || (!!R.marks[l] && !R.skipped);
  });
  $('rskip').disabled = !!R.done || R.show;
  const n = readCounted(R);
  $('pbar').style.width = (n / R.total) * 100 + '%';
  $('pcount').textContent = Math.min(n + (R.again ? 0 : 1), R.total) + ' of ' + R.total;
  const own = R.results.filter((r) => !r.again), firsts = own.filter((r) => r.first).length;
  const acc = own.length ? Math.round((firsts / own.length) * 100) + '%' : '—';
  const med = E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms));
  $('rAcc').textContent = 'Accuracy ' + acc;
  $('rMed').textContent = 'Median ' + (med ? V.fmt(med) : '—');
  $('sAcc2').textContent = acc;
  $('alog').innerHTML = V.answersLog(R.results);
}
