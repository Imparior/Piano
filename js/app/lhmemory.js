// js/app/lhmemory.js: Left hand memory.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as LV from '../lhview.js';
import { $, S, findSong, realSongs, saveData, toast } from './store.js';
import { inSes, mainPiece } from './today.js';
import { go, mountKb, show } from './screens.js';
import { PV, openSong } from './songcore.js';
import { ST } from './state.js';
import { tones, touch } from './hub.js';
import { joinPick } from './joinhands.js';

/* ---------- Left hand memory (0.56.0, guided learning thread C, mockup "Left hand memory", Viktor 2026-12-15 plan) ---------- */
// The left-hand position of every bar of a fragment, read from the real notes (engine/lhmap.js), and seven exercises on it:
// Whole left hand, With app right hand and Right with app left call the existing Learn and Join hands; Only the changes,
// What comes next, Start anywhere and Rebuild from memory are helper tasks answered on the piano, no clock. They are logged in
// data.lhm and never touch a bar's notes status. A wrong key shows his key red and the right position lit and the task waits;
// Hint and Listen light / play the answer (that try does not count). Rebuild shows nothing until the try is over.
export let lhTm = 0;

const LH_OK_MS = 450, LH_FIX_MS = 1100;

export const lhmOk = () => { const P = S.sp; return !!P && !inSes(P) && !P.song.warm && !P.song.scale && E.sliceNotes(P.song, P.from, P.to, 'L').length > 0; }; // the bars on screen have a left hand

export function lhmInit(song, bar, ex) {
  const map = E.lhBars(song, E.bars(song)), fr = E.lhBlockOf(map, bar);
  if (!fr) return false;
  const ch = E.lhChanges(map, fr.from, fr.to);
  S.lh = { song, map, fr, ch, ex: ex || 'next', sel: Math.max(fr.from, Math.min(fr.to - 1, bar)), T: null, at: ch.length ? E.lhChangeAt(ch, bar) : null, prev: -1, note: '' };
  return true;
}

export function lhmOpen() {
  const P = S.sp;
  if (!P || !lhmOk() || !lhmInit(P.song, P.from)) return;
  go('lhm');
}
// Drills > Left hand memory: the main piece, or else the first piece that has a left hand.
const leftOf = (s) => !!s && !s.songOnly && !s.warm && !s.scale && s.notes.some((n) => n.h === 'L');
export const lhmSong = () => [mainPiece(), ...realSongs()].find(leftOf) || null;
export function lhmDrill() {
  const s = lhmSong();
  if (!s || !lhmInit(findSong(s.id), 0)) return toast('No piece with a left hand yet');
  S.lh.from = 'practice';
  go('lhm');
}

// Songs > ⋯ > Left hand memory: that song, ‹ goes back to Songs
export function lhmPiece(id) {
  const s = findSong(id);
  if (!s || !lhmInit(s, 0)) return toast('This song has no left hand');
  S.lh.from = 'songs';
  go('lhm');
}

const lhmEnd = () => { clearTimeout(lhTm); };

function lhmBack() { lhmEnd(); const f = S.lh && S.lh.from; go(f === 'practice' ? 'practice' : f === 'songs' ? 'songs' : S.sp ? 'song' : 'songs'); }

const lhmCap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const lhmStep = () => ({ errs: 0, hint: false, lit: false, got: [], lastT: null, marks: {}, fb: '', fbc: '', st: 'wait', t0: performance.now() });

const lhmWant = () => { const T = S.lh && S.lh.T; return T && T.want && T.cur ? T.want[T.ex === 'next' ? 0 : T.k].keys : []; };

function lhmLearned() {
  const L = S.lh;
  try { const m = E.stripModel(L.song, PV(L.song)); return (bar) => ((m.rows.L[bar] || {}).lv || 0) >= 1; } catch (_) { return () => true; }
}

// A new task for the exercise now on (the bar tapped on the strip, L.at, decides where it starts).
function lhmTask() {
  const L = S.lh, at = L.at;
  clearTimeout(lhTm);
  L.T = null; L.at = null;
  if (E.lhEx(L.ex).kind === 'open') return;
  const rnd = Math.random;
  const t = L.ex === 'chg' ? E.lhChangesTask(L.ch, at == null ? 0 : at) : L.ex === 'next' ? E.lhNextTask(L.ch, rnd, L.prev, at)
    : L.ex === 'rand' ? E.lhStartTask(L.ch, rnd, lhmLearned(), L.prev, at) : E.lhRebuildTask(L.ch, rnd, L.prev, at);
  if (!t) { L.T = { ex: L.ex, none: true }; return; }
  L.prev = t.i;
  L.T = { ...t, k: L.ex === 'chg' ? t.k0 : 0, res: [], presses: [], st: 'play', cur: lhmStep(), note: L.note || '' };
  L.note = '';
}

export function lhmMount() {
  const L = S.lh;
  if (!L) return;
  const cur = document.querySelector('.lhs [aria-pressed=true]');
  if (cur) { const box = cur.parentNode; box.scrollLeft = cur.offsetLeft - box.offsetLeft - (box.clientWidth - cur.offsetWidth) / 2; }
  if (E.lhEx(L.ex).kind === 'open') { ST.kb = null; ST.kbInput = null; return; }
  const ks = L.map.slice(L.fr.from, L.fr.to).flatMap((b) => b.keys);
  let lo = Math.min(...ks) - 2, hi = Math.max(...ks) + 2;
  const white = (m) => [0, 2, 4, 5, 7, 9, 11].includes(((m % 12) + 12) % 12), whites = () => { let n = 0; for (let m = lo; m <= hi; m++) if (white(m)) n++; return n; };
  while (!white(lo)) lo--;
  while (!white(hi)) hi++;
  for (let i = 0; whites() < 15 && i < 12; i++) { if (i % 2) { hi++; while (!white(hi)) hi++; } else { lo--; while (!white(lo)) lo--; } }
  lo = Math.max(21, lo); hi = Math.min(108, hi);
  mountKb([lo, hi], true);
  if (!L.T) lhmTask();
  lhmPaint();
}

function lhmStrip() { // the counts under the bars move after an answer; the strip keeps its place
  const el = $('lhs');
  if (!el || !S.lh) return;
  const h = LV.lhStripHtml(lhmModel().strip);
  if (el.dataset.k !== h) { const x = el.scrollLeft; el.dataset.k = h; el.innerHTML = h; el.scrollLeft = x; }
}

function lhmPaint() {
  const L = S.lh, T = L && L.T;
  if (S.screen !== 'lhm' || !T || !$('lhk')) return;
  lhmStrip();
  const nm = (k) => E.lhKeysName(k, L.song), c = T.cur;
  let k = '', big = '', s = '', fb = '', fbc = '', marks = {};
  if (T.none) { k = E.lhEx(L.ex).label; big = 'One position'; s = 'The left hand does not move here. Pick other bars with the arrows.'; } else if (T.ex === 'seq') {
    const n = T.want.length;
    k = 'Rebuild from memory';
    big = `${n} positions`;
    if (T.st === 'play') { const h = E.lhHits(T.presses).length; s = `From bar ${T.want[0].bar + 1}: play ${n} positions in order. Nothing is shown.${h ? ' ' + Math.min(h, n) + ' of ' + n + ' played.' : ''}`; fb = T.note; fbc = 'warn'; } else {
      const ok = T.score.rows.filter((r) => r.ok).length;
      s = `Bars ${E.lhBarsText(T.want[0].bar, T.want[n - 1].bars[T.want[n - 1].bars.length - 1])}`;
      fb = ok === n ? 'All right, from memory' : `${ok} of ${n} right`; fbc = ok === n ? 'ok' : 'warn';
    }
  } else {
    const want = T.want[T.ex === 'next' ? 0 : T.k], more = c.lit ? 'Press the lit keys' : '';
    marks = {};
    if (T.ex === 'next') for (const m of T.shown.keys) marks[m] = 'lh2';
    if (c.lit) for (const m of want.keys) marks[m] = 'tgt';
    Object.assign(marks, c.marks);
    if (T.ex === 'chg') { k = `Only the changes · ${T.k + 1} of ${T.want.length}`; big = lhmCap(E.lhChangeBars(want)); s = more || 'Play the first sound of this bar'; }
    else if (T.ex === 'next') { k = 'What comes next'; big = `${lhmCap(E.lhChangeBars(T.shown))}: ${nm(T.shown.keys)}`; s = more || `What comes in ${E.lhChangeBars(want)}?`; }
    else { k = `Start anywhere · ${T.k + 1} of ${T.want.length}`; big = T.k === 0 ? `Start at bar ${want.bar + 1}` : lhmCap(E.lhChangeBars(want)); s = more || (T.k === 0 ? 'Play its first sound, then go on bar by bar. No keys are shown.' + (T.learned ? '' : ' No bar is learned yet: any bar.') : 'Go on'); }
    fb = c.fb || T.note; fbc = c.fb ? c.fbc : 'warn';
    if (c.st === 'ok') marks = Object.fromEntries(want.keys.map((m) => [m, 'ok']));
  }
  $('lhk').textContent = k; $('lhbig').textContent = big; $('lhs2').textContent = s;
  const f = $('lhfb'); f.className = 'fb ' + fbc; f.textContent = fb || ' ';
  const hint = $('lhhint'), lis = $('lhlisten'), nx = $('lhnext');
  if (ST.kb) ST.kb.paint(marks, {});
  if (T.none) { hint.disabled = lis.disabled = nx.disabled = true; $('lhres').innerHTML = ''; return; }
  nx.disabled = false;
  if (T.ex === 'seq') { hint.textContent = T.st === 'play' ? 'Done' : 'Again'; hint.disabled = false; lis.disabled = T.st === 'play'; $('lhres').innerHTML = T.st === 'result' ? LV.lhResult(T.score.rows.map((r, i) => ({ ok: r.ok, bar: lhmCap(E.lhChangeBars(T.want[i])), name: nm(r.want), got: r.got ? nm(r.got) : null }))) : ''; }
  else { hint.textContent = 'Hint'; hint.disabled = c.st !== 'wait' || c.lit; lis.disabled = false; $('lhres').innerHTML = ''; }
}

export function lhmKey(m, on, t, src) {
  const L = S.lh, T = L && L.T;
  if (!on || !T || T.none || S.screen !== 'lhm') return;
  if (src !== 'midi' && m >= 0) tones([m]); // the piano sounds by itself; a tap on the screen keys does not
  if (T.ex === 'seq') {
    if (T.st !== 'play') return;
    T.presses.push({ m, t });
    clearTimeout(lhTm);
    lhTm = setTimeout(() => lhmSeqCheck(false), E.LHM.CHORD_MS + 40);
    lhmPaint();
    return;
  }
  const c = T.cur, want = lhmWant();
  if (c.st !== 'wait') return;
  if (E.lhStale(c.lastT, t)) { c.got = []; c.marks = {}; }
  c.lastT = t;
  if (!c.got.includes(m)) c.got.push(m);
  const j = E.lhJudge(want, c.got);
  if (j.st === 'bad') {
    c.errs++; c.lit = true; c.got = []; c.marks = Object.fromEntries(j.bad.map((x) => [x, 'bad']));
    c.fb = `${E.lhKeysName(j.bad, L.song)} is not in it. It is ${E.lhKeysName(want, L.song)}.`; c.fbc = 'bad';
    lhmPaint();
    return;
  }
  if (j.st === 'part') { c.marks = Object.fromEntries(j.have.map((x) => [x, 'ok'])); c.fb = ''; c.fbc = ''; lhmPaint(); return; }
  lhmRight();
}

function lhmRight() {
  const L = S.lh, T = L.T, c = T.cur, w = T.want[T.ex === 'next' ? 0 : T.k];
  const first = !c.errs && !c.hint, ms = Math.max(0, Math.round(performance.now() - c.t0));
  E.lhRecord(ST.data, L.song.id, { t: Date.now(), ex: T.ex, bar: w.bar, ok: first, hint: c.hint, errs: c.errs, ms });
  T.res.push({ bar: w.bar, first, hint: c.hint, errs: c.errs });
  c.st = 'ok'; c.fbc = 'ok';
  c.fb = first ? 'Right, from memory' : c.hint ? 'Right · after the hint, not counted' : 'Right · not first try';
  touch('task');
  saveData();
  lhmPaint();
  lhTm = setTimeout(lhmAdvance, first ? LH_OK_MS : LH_FIX_MS);
}

function lhmAdvance() {
  const L = S.lh, T = L && L.T;
  clearTimeout(lhTm);
  if (!T || T.none || S.screen !== 'lhm') return;
  if (T.ex === 'next' || T.ex === 'seq') { lhmTask(); lhmPaint(); return; }
  T.k++;
  if (T.k >= T.want.length) { // a pass is over: the next one starts at once, with its count
    const ok = T.res.filter((r) => r.first).length;
    L.note = T.res.length ? `Last pass: ${ok} of ${T.res.length} first try.` : '';
    L.at = T.ex === 'chg' ? 0 : null;
    lhmTask();
  } else T.cur = lhmStep();
  lhmPaint();
}

function lhmSeqCheck(force) {
  const L = S.lh, T = L && L.T;
  if (!T || T.ex !== 'seq' || T.st !== 'play' || S.screen !== 'lhm') return;
  if (!force && E.lhHits(T.presses).length < T.want.length) return;
  clearTimeout(lhTm);
  T.score = E.lhScoreRebuild(T.want.map((w) => w.keys), T.presses);
  T.st = 'result';
  const now = Date.now();
  T.score.rows.forEach((r, i) => E.lhRecord(ST.data, L.song.id, { t: now + i, ex: 'seq', bar: T.want[i].bar, ok: r.ok, hint: false, errs: r.ok ? 0 : 1, ms: 0 }));
  touch('task');
  saveData();
  lhmPaint();
}

function lhmHint() {
  const L = S.lh, T = L && L.T;
  if (!T || T.none) return;
  if (T.ex === 'seq') { if (T.st === 'play') lhmSeqCheck(true); else { T.st = 'play'; T.presses = []; T.score = null; lhmPaint(); } return; }
  const c = T.cur;
  if (c.st !== 'wait' || c.lit) return;
  c.hint = true; c.lit = true; c.fb = E.lhKeysName(lhmWant(), L.song); c.fbc = 'hint';
  lhmPaint();
}

function lhmListen() {
  const L = S.lh, T = L && L.T;
  if (!T || T.none) return;
  if (T.ex === 'seq') { if (T.st === 'result') T.want.forEach((w, i) => setTimeout(() => { if (S.lh === L && S.screen === 'lhm') tones(w.keys); }, i * 650)); return; }
  tones(lhmWant());
  if (T.cur.st === 'wait' && !T.cur.lit) { T.cur.hint = true; lhmPaint(); } // hearing the answer is a hint, as in the other trainers
}

function lhmSkip() { const T = S.lh && S.lh.T; if (!T || T.none) return; if (T.ex === 'chg' || T.ex === 'rand') { if (T.cur) T.cur.st = 'skip'; lhmAdvance(); } else { lhmTask(); lhmPaint(); } }

export function lhmModel() {
  const L = S.lh, song = L.song, bl = E.lhBlocks(L.map), bi = bl.findIndex((x) => x.from === L.fr.from), R = E.patterns(song, 'R'), played = L.map.slice(L.fr.from, L.fr.to).filter((b) => b.played);
  const strip = played.map((b) => { const st = E.lhStat(ST.data, song.id, b.bar); return { bar: b.bar, name: E.lhKeysName(b.first, song), more: b.pos.length - 1, letter: b.letter, rep: b.repeat >= 0 ? b.repeat + 1 : 0, sel: b.bar === L.sel, known: E.lhKnown(ST.data, song.id, b.bar), asked: st.n, ok: st.ok }; });
  const rc = new Set(played.map((b) => R.bar[b.bar]).filter((x) => x >= 0)).size, lc = new Set(played.map((b) => b.cls).filter((x) => x >= 0)).size, where = E.lhBarsText(L.fr.from, L.fr.to - 1);
  const note = !rc ? 'The left hand plays alone here.' : rc === 1 ? `The right hand plays the same bar through ${where}. Only the left hand changes.` : `The right hand has ${rc} different bars in ${where}, the left hand ${lc}.`;
  const x = E.lhEx(L.ex);
  return { title: song.title || 'Left hand', midi: S.midi, block: { text: 'bars ' + where, prev: bi > 0, next: bi >= 0 && bi < bl.length - 1 }, strip, note, ex: E.LHM_EX.map((e) => ({ id: e.id, label: e.label, on: e.id === L.ex })),
    open: x.kind === 'open' ? { k: x.label, title: 'Bars ' + where, line: x.line, btn: x.id === 'all' ? 'Open Learn, left hand' : 'Open Join hands' } : null };
}

// The three exercises that call what already exists: Learn with the left hand, Join hands (you left + app right, you right + app left).
function lhmOpenEx() {
  const L = S.lh, x = E.lhEx(L.ex);
  if (!L || x.kind !== 'open') return;
  lhmEnd();
  openSong(L.song.id, 0, x.id === 'rl' ? 'R' : 'L', { from: L.fr.from, to: L.fr.to, mode: 'notes' });
  if (x.join && lhmOk()) joinPick(x.join);
}

export function lhmAct(a, v) {
  const L = S.lh;
  switch (a) {
    case 'lhm-open': lhmOpen(); break;
    case 'lhm-back': lhmBack(); break;
    case 'lhm-bar': { const b = +v; L.sel = b; L.at = E.lhChangeAt(L.ch, b); L.T = null; if (E.lhEx(L.ex).kind === 'open' || L.ex === 'next') tones(L.map[b].first); show('lhm'); break; }
    case 'lhm-ex': L.ex = v; L.T = null; L.at = L.ch.length ? E.lhChangeAt(L.ch, L.sel) : null; show('lhm'); break;
    case 'lhm-block': { const bl = E.lhBlocks(L.map), i = bl.findIndex((x) => x.from === L.fr.from) + +v; if (!bl[i]) break; L.fr = bl[i]; L.ch = E.lhChanges(L.map, L.fr.from, L.fr.to); L.sel = L.fr.from; L.at = 0; L.T = null; L.prev = -1; show('lhm'); break; }
    case 'lhm-hint': lhmHint(); break;
    case 'lhm-listen': lhmListen(); break;
    case 'lhm-next': lhmSkip(); break;
    case 'lhm-open-ex': lhmOpenEx(); break;
    default: break;
  }
}
