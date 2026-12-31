// js/app/readpiano.js: Read on the piano.. Split out of js/app.js (0.60.1), no behaviour change.
import { LESSON_SONGS } from '../songs/lessonsongs.js';
import { SHCHEDRYK } from '../songs/shchedryk.js';
import * as E from '../engine/index.js';
import * as V from '../views.js';
import * as DV from '../drillviews.js';
import { $, S, cfg, saveData } from './store.js';
import { ST } from './state.js';
import { go, mountKb, show } from './screens.js';
import { sesBlockDone, sesDrillDone, sesOwn } from './today.js';
import { touch } from './hub.js';

/* Read notes on the piano: one note or a phrase on the staff, played left to right, exact octave; a wrong key waits. */
const RP2_GO = 1200;

function rp2Items(step) {
  if (step === 3) {
    const ode = LESSON_SONGS.find((s) => s.id === 'ode');
    // the melody = the top key of each right-hand onset (Shchedryk's thirds read as their upper line); names spelled as
    // in the piece (F♯ in Shchedryk, not G♭)
    const top = (s) => s.notes.filter((n) => n.h === 'R' && !s.notes.some((x) => x.h === 'R' && Math.abs(x.t - n.t) < 1e-6 && x.m > n.m)).sort((a, b) => a.t - b.t);
    const of = (s) => { const bl = E.bars(s)[0].len; return E.melodyChunks(s.id, top(s), bl, !!s.flats).map((c) => ({ ...c, notes: c.notes.map((n) => ({ ...n, name: E.songLabel(s, n.m) })), clef: 'treble', title: s.title.split(' (')[0] + ' · ' + c.title })); };
    return [...(ode ? of(ode) : []), ...of(SHCHEDRYK)];
  }
  return null;
}

function rp2Phrase(step, avoid, served, seen) {
  const ms = E.makePhrase(step, { clef: cfg.read.clef, avoid, served, seen });
  const notes = ms.map((m) => ({ m, name: E.noteName(m) }));
  const clef = step === 0 ? (cfg.read.clef === 'Treble' ? 'treble' : cfg.read.clef === 'Bass' ? 'bass' : E.clefOf(ms[0])) : cfg.read.clef === 'Bass' ? 'bass' : 'treble';
  return { id: E.phraseId(ms), notes, clef, barAt: [], title: notes.map((n) => n.name).join(' ') };
}

// n phrases of a step, made in advance (a session's cold check)
export function rp2List(step, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(rp2Phrase(step, out.length ? out[out.length - 1].id : null, i, out.map((x) => x.id)));
  return out;
}

export function rp2Start(step, list, force) {
  const lad = E.readpLadder(ST.data.readp);
  step = Math.max(0, Math.min(step || 0, force ? 2 : lad.open - 1));
  S.readpSel = step;
  let mel = null;
  if (step === 3) { mel = rp2Items(3).sort(() => Math.random() - 0.5); }
  const total = list ? list.length : step === 3 ? Math.min(cfg.read.plen, mel.length) : cfg.read.plen;
  S.rp2 = { step, list: list || null, mel, total, res: [], queue: [], served: 0, ph: null, k: 0, errAt: new Set(), errs: 0, wrong: [], mix: [], per: [], t0: 0, tNote: 0, st: 'wait', shown: false, again: false, avoid: null, tm: 0, finished: false, fb: '', fbc: '' };
  if (S.screen === 'readp') show('readp'); else go('readp');
}

const rp2Counted = (R) => R.res.filter((r) => !r.again).length;

export function rp2Next() {
  const R = S.rp2;
  if (!R || R.finished) return;
  clearTimeout(R.tm);
  if (S.ses.on && S.ses.over && sesOwn(R)) return sesBlockDone(); // the block's time is up: stop between two phrases
  const n = rp2Counted(R);
  if (n >= R.total) return rp2Finish();
  let ph, again = false;
  const q = R.queue.findIndex((x) => x.at <= R.served && x.ph.id !== R.avoid);
  if (q >= 0) { ph = R.queue.splice(q, 1)[0].ph; again = true; }
  else if (R.list) ph = R.list[n];
  else if (R.mel) ph = R.mel[n % R.mel.length];
  else ph = rp2Phrase(R.step, R.avoid, R.served, R.res.map((x) => x.id));
  R.served++; R.avoid = ph.id; R.ph = ph; R.again = again;
  R.k = 0; R.errAt = new Set(); R.errs = 0; R.wrong = []; R.mix = []; R.per = []; R.st = 'wait'; R.shown = false; R.wrongNow = null; R.fb = ''; R.fbc = '';
  R.t0 = R.tNote = performance.now();
  rp2Kb();
  rp2Paint();
}

// the keyboard covers the phrase: from the C at or below its lowest note, at least two octaves
export function rp2Kb() {
  const ms = S.rp2.ph.notes.map((n) => n.m), lo = Math.max(21, Math.floor(Math.min(...ms) / 12) * 12 - 12), hi = Math.min(108, Math.max(lo + 35, Math.floor(Math.max(...ms) / 12) * 12 + 11)); // three octaves, as in the mockup: the keys stay small enough to keep the buttons on screen
  if (!ST.kb || ST.kb.lo !== lo || ST.kb.hi !== hi) mountKb([lo, hi], true);
  // On a short and wide screen (Fold open) the keys are kept low and the keyboard narrower, centred as in the mockup,
  // so that "Don't know" stays on screen; until 0.22.4 it sat below the fold there.
  if (ST.kb && ST.kb.svg) { const vb = ST.kb.svg.viewBox.baseVal, h = Math.max(110, Math.min(200, window.innerHeight * 0.22)); ST.kb.svg.style.maxWidth = Math.round((h * vb.width) / vb.height) + 'px'; ST.kb.svg.style.margin = '0 auto'; }
}

export function rp2Key(m, on, t) {
  const R = S.rp2;
  if (!on || !R || R.finished || !R.ph || R.st === 'done' || S.screen !== 'readp') return;
  const want = R.ph.notes[R.k].m;
  if (m === want) {
    R.per.push(t - R.tNote); R.tNote = t; R.k++; R.wrongNow = null;
    if (R.k >= R.ph.notes.length) return rp2Done(t);
    R.st = 'wait'; R.fb = ''; R.fbc = '';
  } else {
    R.errs++; R.errAt.add(R.k); R.wrong.push(m); R.mix.push([want, m]); R.wrongNow = m; R.st = 'bad';
    R.fb = `You played ${E.noteName(m, /♭/.test(R.ph.notes[R.k].name) ? 'flat' : 'sharp')}. Look again: line or space? It waits for the right key`; R.fbc = 'bad';
  }
  rp2Paint();
}

export function rp2Show() {
  const R = S.rp2;
  if (!R || R.finished || R.st === 'done' || R.shown) return;
  R.shown = true;
  R.fb = R.again ? 'Names shown. Play it now' : 'Names shown. Play it now; it comes back later in the round'; R.fbc = 'warn';
  rp2Paint();
}

function rp2Done(t) {
  const R = S.rp2, ph = R.ph, ms = t - R.t0, first = !R.errs && !R.shown;
  const dep = R.again ? ['again'] : [];
  const res = { ms, errs: R.errs, shown: R.shown, again: R.again, wrong: R.wrong, per: R.per, dep, t1: R.per[0] };
  E.logAttempt(ST.data, E.phraseAttempt({ id: ph.id, notes: ph.notes.map((n) => n.m), res, step: R.step, now: Date.now() }));
  // each note of the phrase also goes to the staff note stats (a right key is a right name too)
  ph.notes.forEach((n, i) => {
    const key = 'staff:' + n.m;
    if (!E.isReadKey(key)) return;
    const bad = R.errAt.has(i);
    E.recordAnswer(ST.data.items, key, { ms: R.per[i] || 0, errs: bad ? 1 : 0, hints: R.shown ? 1 : 0, skipped: false, wrong: bad ? R.mix.filter((x, k) => x[0] === n.m).map((x) => x[1]) : [], dep });
  });
  R.res.push({ ph, id: ph.id, title: ph.title, first, again: R.again, ms, per: R.per, mix: R.mix, notes: ph.notes, skipped: false });
  if (!first && !R.again && !R.list) R.queue.push({ at: R.served + 2, ph });
  touch('task');
  R.st = 'done';
  R.fb = (first ? 'Right first try' : 'Done · not counted as first try') + ' · ' + V.fmt(ms / ph.notes.length) + ' per note'; R.fbc = first ? 'ok' : 'warn';
  rp2Paint();
  const mine = R;
  R.tm = setTimeout(() => { if (S.rp2 === mine && S.screen === 'readp' && mine.st === 'done') rp2Next(); }, RP2_GO);
}

export function rp2Paint() {
  const R = S.rp2;
  if (S.screen !== 'readp' || !R || !R.ph) return;
  const ph = R.ph, one = ph.notes.length === 1;
  $('rk').textContent = (R.again ? 'Again · ' : '') + (ph.title && ph.title.includes('·') ? ph.title : one ? 'Play this note · exact octave' : 'Phrase · ' + ph.notes.length + ' notes · ' + ph.clef + ' clef');
  $('rstaff').innerHTML = DV.phraseStaff(ph.notes, R.k, R.wrongNow, ph.barAt, R.shown, ph.clef);
  $('rs').textContent = one ? '' : ph.barAt.length ? 'Play the melody left to right. Rhythm does not count here' : 'Play the notes left to right, exact octave';
  const f = $('rf'); f.className = 'fb ' + R.fbc; f.textContent = R.fb || ' ';
  const marks = {}, labels = {};
  if (R.wrongNow != null) marks[R.wrongNow] = 'bad';
  ph.notes.slice(0, R.k).forEach((n) => { marks[n.m] = marks[n.m] || 'ok'; });
  if (R.shown) ph.notes.slice(R.k).forEach((n) => { labels[n.m] = n.name.replace(/\d/, ''); });
  if (ST.kb) ST.kb.paint(marks, labels);
  $('rshow').disabled = R.st === 'done' || R.shown;
  $('rnext').hidden = R.st !== 'done';
  const n = rp2Counted(R), own = R.res.filter((r) => !r.again), firsts = own.filter((r) => r.first).length;
  $('pbar').style.width = (n / R.total) * 100 + '%';
  $('pcount').textContent = Math.min(n + (R.again || R.st === 'done' ? 0 : 1), R.total) + ' of ' + R.total;
  const med = E.median(R.res.flatMap((r) => r.per));
  $('sAcc2').textContent = own.length ? firsts + ' of ' + own.length : '—';
  $('sAccL').textContent = R.step === 0 ? 'notes right first try' : 'phrases right first try';
  $('sMed2').textContent = med ? V.fmt(med) : '—';
  $('alog').innerHTML = DV.readpLog(R.res);
}

export function rp2Close() {
  const R = S.rp2;
  if (R) { clearTimeout(R.tm); R.finished = true; }
  if (ST.sessDirty || (R && R.res.length)) saveData();
  S.ptab = 'read';
  go('practice');
}

function rp2Finish() {
  const R = S.rp2;
  clearTimeout(R.tm);
  R.finished = true;
  const r = R.list ? { n: R.res.filter((x) => !x.again).length, first: R.res.filter((x) => !x.again && x.first).length, unlock: null } : E.readpFinish(ST.data, R.step, R.res, true);
  const own = R.res.filter((x) => !x.again), per = R.res.flatMap((x) => x.per);
  ST.data.rounds.push({ t: Date.now(), kind: 'readp', n: own.length, ok: own.filter((x) => x.first).length, med: E.median(per), ni: own.length, oki: own.filter((x) => x.first).length, step: R.step });
  ST.data.rounds = ST.data.rounds.slice(-300);
  saveData();
  if (r.unlock != null) S.readpSel = r.unlock;
  const slow = R.res.flatMap((x) => x.notes.map((n, i) => ({ name: n.name, ms: x.per[i] || 0 }))).filter((x) => x.ms > 3000).sort((a, b) => b.ms - a.ms);
  if (sesOwn(R)) return sesDrillDone('Read on the piano: ' + own.filter((x) => x.first).length + ' of ' + own.length + ' first try');
  S.rpdSum = { step: R.step, n: own.length, first: own.filter((x) => x.first).length, share: own.length ? own.filter((x) => x.first).length / own.length : 0, unlock: r.unlock, open: E.readpLadder(ST.data.readp).open, notes: per.length, med: E.median(per), mix: E.mixUps(R.res), slow, again: R.res.some((x) => !x.first) };
  go('readpdone');
}
