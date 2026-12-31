// js/app/harmony.js: Harmony drills: chord steps, Build a chord and Chord changes on the beat.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as HV from '../harmonyview.js';
import * as V from '../views.js';
import { $, S, cfg, held, realSongs, saveData, toast } from './store.js';
import { ST } from './state.js';
import { counted, hCap, hRound, paintTrain, wrongText } from './trainer.js';
import { hesc, latGuess, latMs, openSong } from './songcore.js';
import { sesDrillDone, sesOwn } from './today.js';
import { go, show } from './screens.js';
import { PM_NONE, PM_UNSURE, pm, pmFree, pmGo, pmGrid, touch } from './hub.js';
import { audio } from './listen.js';
import { clickAt } from './rhythmmode.js';

/* ---------- Harmony drills: chord steps, Build a chord, chords on the beat (redesign stage 4) ---------- */
cfg.harmony = { cmode: 'steps', bmode: 'build', hand: 'l', every: 2, ...(cfg.harmony || {}) };

// What the Practice screen lists (Chords › Steps / Changes, Build a chord). A cold-check line only once the skill map runs.
// Step 6 "In a piece": a piece with left-hand patterns is taken with whole chords ("Chord on beat 1"), whatever pattern
// is picked for it in Songs; its left-hand runs are stored under that variant's id, which is what pieceDone reads.
const hSongs = () => realSongs().filter((s) => !s.songOnly).map((s) => (E.hasPatterns(s) && s.lhp.pats.includes('chord1') ? E.withPattern(s, 'chord1') : s));

S.hmodel = () => {
  const H = E.hModel(ST.data, { songs: hSongs(), prog: ST.prog });
  let closed = false;
  for (const c of H.chords) {
    // the bars of the piece had a clean Learn run: the sixth step is done (nothing ever set it before)
    if (c.now === 6 && c.pieceDone && E.stepSixDone(E.hState(ST.data), c.id)) { c.now = 7; c.res = E.hState(ST.data).ch[c.id].res; closed = true; }
    const sk = (ST.data.skills || {})['ha.name.' + E.hChordKey(c.id).slice(6)]; if (sk && 'PR'.includes(sk.s) && c.now >= 5) c.cold = 'Check: tomorrow, then in 4+ days. The first try of the day counts.';
  }
  if (closed) saveData();
  return H;
};


// A wrong answer in a harmony task: wait a moment for the rest of the chord, then say what was played and what is right.
// The answer lights up for a while (it is a retry from now on, so it is not counted anyway); it also comes back later.
export function hWrong(R, m, r) {
  const T = R.task, si = R.m.stepIndex, mine = T, n0 = R.m.trace.length; // the wrong press is the last event of the trace
  clearTimeout(R.wt);
  R.wpend = true;
  const say = () => {
    R.wpend = false;
    if (S.round !== R || R.task !== mine || R.done || R.show) return;
    // the keys down with the wrong one (since the task began), and the ones pressed right after it
    const down = new Set();
    R.m.trace.forEach((e, i) => { if (e[2] > 0) down.add(e[1]); else if (i < n0) down.delete(e[1]); });
    const keys = [...down, m];
    // the single notes of steps 3 and 4 are plain tasks: they get the trainer's own text (hWrongText threw on them)
    const text = T.h ? E.hWrongText(T, keys, si, r.reason) : wrongText(R, R.m.step || T.steps[0], m, r).replace(/\.$/, '');
    R.fb = text + (R.h && !T.show ? '. Try again; it also comes back later' : '');
    R.fbc = 'bad';
    if (R.h && !T.show) { R.flash = performance.now() + 2600; R.wt = setTimeout(() => { if (S.round === R && R.task === mine) { R.flash = 0; paintTrain(); } }, 2650); }
    paintTrain();
  };
  if (r.reason === 'bass' || T.h === 'tone' || !T.h) say(); else R.wt = setTimeout(say, 160);
}

const fitOct = (ms) => { if (!ST.kb || !ms.length) return ms; let s = 0; while (ms[0] + s < ST.kb.lo) s += 12; while (ms[ms.length - 1] + s > ST.kb.hi && ms[0] + s - 12 >= ST.kb.lo) s -= 12; return ms.map((m) => m + s); };

// Keyboard of a harmony task: the keys stay hidden unless the step teaches them, a hint lights them or after a miss.
function hView(R) {
  const T = R.task, st = R.show || R.m.step, o = {}, lab = {}, fg = {}, hl = st.hintLab || {};
  const lit = T.show || R.hs >= 3 || !!R.show || (R.flash && performance.now() < R.flash);
  const disp = st.exact ? st.disp : fitOct(st.disp), dl = Object.fromEntries(disp.map((m, i) => [m, hl[st.disp[i]]]));
  if (T.root !== undefined) { o[T.root] = 'root'; lab[T.root] = hl[T.root]; }
  if (T.h === 'tone' && !R.done && !R.show) {
    const all = T.steps[T.steps.length - 1].ids, i = R.m.stepIndex;
    all.forEach((m, j) => { o[m] = i >= all.length ? 'tgt' : j < i ? 'ok' : j === i ? 'tgt' : 'cnt'; lab[m] = hl[m]; });
  } else if (R.done && !st.exact && R.played && R.played.length && R.played.every((m) => m >= ST.kb.lo && m <= ST.kb.hi)) {
    // an any-octave answer: the keys he played stay green (the app used to light the same chord in a second octave)
    R.played.forEach((m) => { o[m] = 'ok'; lab[m] = (st.lab || {})[m % 12] || E.SHARP[m % 12]; });
  } else if (lit || R.done) disp.forEach((m) => { o[m] = m === T.root ? 'root' : R.done ? 'ok' : 'tgt'; lab[m] = dl[m]; });
  if (T.fingers && lit) Object.assign(fg, T.fingers);
  const v = R.m.view(), names = st.lab || {};
  for (const m in v) { o[m] = v[m]; lab[m] = hl[m] || names[m % 12] || E.SHARP[m % 12]; }
  if (R.stuck != null && !R.show && !R.done && (o[R.stuck] == null || o[R.stuck] === 'cnt' || o[R.stuck] === 'band')) { o[R.stuck] = 'bad'; lab[R.stuck] = hl[R.stuck] || names[R.stuck % 12] || E.SHARP[R.stuck % 12]; }
  return [o, lab, fg];
}

// The word under a big letter in a chord round: "F chord" or "F note", so a chord and a single note never look the same.
export const kindWord = (T) => (T.kind === 'chord' || T.what === 'triad' ? '<span class="tkind">chord</span>' : T.kind === 'note' ? '<span class="tkind">note</span>' : '');

export function hPaint(R) {
  const T = R.task, st = R.show || R.m.step;
  // a task of another chord or a single note mixed into this chord's round: the header must not name this round's
  // chord over another letter (Viktor 2026-12-13: "C · step 4 · Mixed · Play the chord" over a big F)
  const mixIn = R.h.kind === 'chord' && T.chord !== R.h.id;
  $('tk').textContent = (R.again ? 'Again · ' : '') + (mixIn ? 'Mixed in · ' + (T.kind === 'chord' ? 'play another chord' : T.kind === 'build' ? 'build a chord from its root' : 'play one note') : hCap(R) + ' · ' + T.k);
  $('th').innerHTML = HV.handTag(T.hand);
  $('tstaff').innerHTML = '';
  const tt = $('tt');
  tt.innerHTML = hesc(T.title) + kindWord(T);
  tt.className = 'big' + (T.title.length > 4 ? ' sm' : '');
  const si = R.m.stepIndex;
  $('tp').innerHTML = T.chips ? T.chips.map((c, j) => `<span class="${R.done || j < si ? 'done' : j === si ? 'cur' : ''}">${c}</span>`).join('')
    : T.rep4 !== undefined ? ['L1', 'L2', 'R1', 'R2'].map((c, j) => `<span class="${j < T.rep4 || (R.done && j === T.rep4) ? 'done' : j === T.rep4 ? 'cur' : ''}">${c}</span>`).join('') : '';
  $('ts').textContent = T.h === 'tone' ? (R.done ? T.sub : st.say) : T.kind === 'note' ? 'one key · any octave' : T.sub;
  const hl = !R.fb && R.hs && !R.done && !R.show ? (st.hints || [])[R.hs - 1] || '' : '';
  const f = $('tf');
  // Build a chord: what to play, in one line; until the step is passed the rule itself stands next to it (a session
  // starts the round without the setup screen, so "Third up from B3" alone said nothing to a first-timer)
  const gen = T.gen && ((R.h.kind === 'build' && (E.hState(ST.data).build.now || 1) <= R.h.step) || mixIn) ? '. ' + T.gen : '';
  const mixHow = !mixIn ? '' : T.kind === 'chord' ? 'Another chord you know, mixed in with ' + R.h.id + '.' : 'One key, not a chord.';
  const how = !R.fb && !hl && !R.done && !R.show && (T.how || mixHow) ? (T.how ? T.how + gen : mixHow) : '';
  f.className = 'fb ' + (hl ? 'hint' : how ? '' : R.fbc);
  f.textContent = R.fb || hl || how || ' ';
  const n = counted(R);
  $('pbar').style.width = (n / R.total) * 100 + '%';
  $('pcount').textContent = Math.min(n + (R.again || R.done || R.show ? 0 : 1), R.total) + ' of ' + R.total;
  const hb = $('hintBtn');
  hb.textContent = R.hs ? 'Hint ' + (R.hs >= 3 ? 2 : 1) + '/2' : 'Hint';
  hb.disabled = !!T.show || R.hs >= 3 || R.done || !!R.show;
  $('whyBtn').hidden = !!R.check || !E.typeOf(R.task) || R.done || !!R.show;
  $('nextBtn').hidden = !((R.done && !cfg.autoNext) || R.show);
  const own = R.results.filter((r) => !(r.dep && r.dep.length) && !r.again && !r.teach), firsts = own.filter((r) => r.first).length;
  const med = E.median(own.filter((r) => r.first).map((r) => r.ms));
  $('sAcc').textContent = own.length ? firsts + ' of ' + own.length + ' first try' : R.teach ? 'Learning step: not scored' : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) : '';
  $('sAcc2').textContent = own.length ? firsts + ' of ' + own.length : '—';
  $('sAccL').textContent = 'first try, counted answers';
  $('alog').innerHTML = HV.hAnswers(R.results);
  const [o, labels, fg] = hView(R);
  ST.kb.paint(o, labels, fg);
}

// Hint: harmony tasks have two (the rule in words, then the keys lit); the other trainers three.
export function hintTask() {
  const R = S.round;
  if (!R || R.done || R.show || R.check) return; // a check of a session: first tries, no hints
  // a harmony task inside a Weak spot round has the same two (its second rung was an empty line over lettered white keys)
  if (R.h || R.task.h) { if (R.task.show || R.hs >= 3) return; R.hs = R.hs ? 3 : 1; R.hint = Math.max(R.hint, R.hs); R.fb = ''; R.fbc = ''; clearTimeout(R.wt); paintTrain(); return; }
  if (R.hs < 3) { R.hs++; R.hint = Math.max(R.hint, R.hs); R.fb = ''; R.fbc = ''; paintTrain(); }
}

export function hFinish(R) {
  const h = E.hState(ST.data), res = R.results.map((r) => ({ ok: r.first, ms: r.ms, dep: r.dep || [], teach: !!r.teach, again: r.again, title: r.title, rep: r.rep }));
  const M = R.h.kind === 'chord' ? E.finishSteps(h, R.h.id, R.h.step, res, Date.now()) : E.finishBuild(h, R.h.step, res, Date.now());
  if (M.pass) { if (R.h.kind === 'build') S.hbsel = 0; else S.hssel = 0; } // Practice shows the step that just opened, not the passed one with Start on it
  M.what = R.h.kind === 'chord' ? R.h.id + ' · step ' + R.h.step + ' · ' + HV.STEP_T[R.h.step - 1] : 'Build a chord · ' + E.H_BUILD[R.h.step - 1].t;
  const own = R.results.filter((r) => !(r.dep && r.dep.length) && !r.again);
  ST.data.rounds.push({ t: Date.now(), kind: R.kind, n: R.results.filter((r) => !r.again).length, ok: R.results.filter((r) => !r.again && r.first).length, med: E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms)), ni: own.length, oki: own.filter((r) => r.first).length, hs: M.what });
  ST.data.rounds = ST.data.rounds.slice(-300);
  saveData();
  S.hsum = M;
  if (sesOwn(R)) return sesDrillDone(M.what + ': ' + (M.teach ? 'done' : M.first + ' of ' + M.n + ' first try'));
  go('hsum');
}

// Start a chord step: 1-4 are task rounds, 5 is on the beat, 6 opens the piece in Songs (left hand, Learn).
export function hStep(id, step) {
  if (step <= 4) return hRound('chord', id, step);
  if (step === 5) return beatStart('step5', id);
  const c = S.hmodel().chords.find((x) => x.id === id);
  if (!c || !c.piece) { toast('None of your pieces uses ' + id + ' yet'); return; }
  if (c.piece.need) { toast(c.piece.title + ' also has ' + c.piece.need.join(' and ') + ': step 6 opens when ' + (c.piece.need.length > 1 ? 'they reach' : 'it reaches') + ' step 3'); return; }
  openSong(c.piece.song, c.piece.ph, 'L', { from: c.piece.from, to: c.piece.to, mode: 'notes', hide: false, metro: false });
}

export function hAct(a, v, t) {
  const H = () => S.hmodel();
  switch (a) {
    case 'h-toast': toast(v); break;
    case 'h-csel': S.hsel = +v; S.hssel = 0; show('practice'); if (window.innerWidth < 600) { const c = $('ccard'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); } break;
    case 'h-ssel': S.hssel = +v; show('practice'); break;
    case 'h-psel': S.hpsel = v.startsWith('c') ? v : +v; show('practice'); break;
    case 'h-bsel': S.hbsel = +v; show('practice'); break;
    case 'h-cstart': hStep(t.dataset.id, +v); break;
    case 'h-bdstart': S.hbsel = +v; hRound('build', null, +v); break;
    case 'h-beat': { const M = H(); if (v === 'chain') beatStart('chain', M.chains[+t.dataset.i].seq); else { const p = M.pairs[+t.dataset.i]; beatStart('pair', [p.a, p.b]); } break; }
    case 'h-again': { const M = S.hsum; if (M) hRound(M.kind, M.id, M.step); break; }
    case 'h-bagain': { const M = S.bsum; if (M) beatStart(M.type, M.type === 'pair' ? M.key.split('-') : M.type === 'chain' ? M.key.split('>') : M.key); break; }
    case 'h-bend': { const D = S.beat; if (D && D.marks.length > 1 && !D.done) beatEnd(); else { beatStop(); go('practice'); } break; }
    case 'h-bhint': { const D = S.beat; if (D && !D.done) { D.hint = true; beatKbShow(); beatPaint(); } break; }
    case 'h-close': beatStop(); if (S.beat) { S.beat.done = true; pmFree(S.beat); } go('practice'); break;
    case 'h-back': go('practice'); break;
  }
}


// ---- chords on the beat: Chord changes (pairs, chains) and chord step 5 ----
// The click runs from Start; the first right chord sets the start (snapped to the nearest click, as Songs start C);
// then chord i is due on beat b0 + i * every. A landing = every key of the chord down (root lowest); keys held from
// the chord before count when they belong to the new one (common tones), stray old keys being let go are ignored.
let beatRaf = 0, beatTm = 0;

export function beatStop() { cancelAnimationFrame(beatRaf); clearTimeout(beatTm); }

// o: { hand, every } for a caller that wants its own; a session always plays the course form (left hand, a chord
// every 2 beats), the Hand / Chord every switches of Practice are for free rounds.
export function beatStart(type, arg, o = {}) {
  beatStop();
  const set = S.ses.on ? { hand: 'l', every: 2 } : { hand: cfg.harmony.hand, every: +cfg.harmony.every };
  const P = E.beatPlan(E.hState(ST.data), type, arg, { ...set, ...o });
  try { audio(); latGuess(); } catch (_) { /* no sound: the dots still show the beat */ }
  const bm = 60000 / P.bpm;
  // lat: the delay between the click that is heard and the key the app gets (tap calibration, as Songs Rhythm): every key time is moved back by it
  if (S.beat) pmFree(S.beat);
  S.beat = { ...P, beatMs: bm, tol: E.beatTol(bm), lat: latMs().ms, marks: [], i: 0, started: false, t0: performance.now() + 400, b0: 0, beatN: -1, sched: -1, last: null, done: false, hint: false, fresh: new Map(), prev: [], rel: new Map(), landT: 0, frame: 0 };
  beatPm(S.beat);
  if (S.screen === 'beat') show('beat'); else go('beat');
}

const beatDue = (D, i) => D.t0 + (D.b0 + i * D.every) * D.beatMs;

// Piano click (0.49.3): the piano's metronome gives the beat of the changes (a bar = one chord's beats); the phone does not click.
const beatPer = (D) => (D.every >= 2 && D.every <= 6 ? D.every : 4);

function beatPm(D) {
  D.pm = Number.isInteger(D.bpm) && pmGo(D.bpm, beatPer(D), D) ? { since: performance.now(), on: 0 } : null;
  if (D.pm) D.lat = 0; // the piano's clicks and keys share its delay
  D.pmNote = D.pm && !pm.state().ready ? PM_UNSURE : '';
}

function beatPmWait(D, now) {
  const M = D.pm;
  if (!M || M.on || D.started) return;
  const g = pmGrid(D.beatMs);
  if (g) { M.on = 1; D.t0 = g.t + Math.max(0, Math.ceil((now + 400 - g.t) / D.beatMs)) * D.beatMs; D.sched = Math.floor((now - D.t0) / D.beatMs); }
  else if (now - M.since > 2500) { M.on = 2; D.pmNote = PM_NONE; beatPaint(); }
  else D.t0 = Math.max(D.t0, now + 400);
}

const BEAT_GAP = 1200; // ms without a frame = the app was in the background (frames stop there)

export function beatLoop() {
  const D = S.beat;
  const f = () => {
    if (S.screen !== 'beat' || !D || D.done || S.beat !== D) return;
    const now = performance.now();
    // Back from the background (screen locked, a call, another app): the round starts over. It used to mark every
    // chord that had been due as missed, count the round and fire all the skipped clicks at once.
    if (D.frame && now - D.frame > BEAT_GAP) {
      const was = D.started;
      Object.assign(D, { marks: [], i: 0, started: false, t0: now + 400, b0: 0, beatN: -1, sched: -1, last: was ? { k: 'paused' } : D.last, fresh: new Map(), prev: [], rel: new Map(), landT: 0 });
      if (D.pm) beatPm(D); // the piano's metronome was stopped while away
      beatPaint();
    }
    D.frame = now;
    beatPmWait(D, now);
    const b = Math.floor((now - D.t0) / D.beatMs);
    // schedule the next click a little ahead so the audio clock places it exactly (never a click that is already a beat old)
    while (D.sched < b + 1) { D.sched++; const at = D.t0 + D.sched * D.beatMs; if (D.sched >= 0 && at > now - D.beatMs && !D.pm) clickAt(at, D.started && (((D.sched - D.b0) % D.every) + D.every) % D.every === 0); }
    if (b !== D.beatN) { D.beatN = b; const el = $('bdots'); if (el) el.innerHTML = HV.beatDots(D, b); }
    if (D.kbOpen && D.type !== 'step5' && now >= (D.kbUntil || 0)) beatPaintKb(); // the two beats with keys are over
    if (D.started && D.i < D.seq.length && now - (D.lat || 0) > beatDue(D, D.i) + E.lateLimit(D.beatMs, D.every)) {
      D.marks[D.i] = { k: 'miss' }; D.last = { k: 'miss', c: D.seq[D.i] }; D.i++; D.fresh = new Map(); beatPaint();
      if (D.i >= D.seq.length) { beatTm = setTimeout(beatEnd, 600); return; }
    }
    beatRaf = requestAnimationFrame(f);
  };
  beatRaf = requestAnimationFrame(f);
}

const beatNames = (id) => E.hNotes(id).names.join(' ');

function beatWrongText(id, keys, r) {
  const ks = [...keys].sort((a, b) => a - b);
  if (r.wrong === 'bass') return id + ' with ' + E.SHARP[ks[0] % 12] + ' at the bottom · the root ' + E.hNotes(id).names[0] + ' goes at the bottom';
  return E.beatPlayedText(id, ks); // 0.28.0: names what was played ('You played C E♭ G (Cm, red) · C is C E G: E, not E♭')
}

export function beatKey(m, on, t) {
  const D = S.beat;
  if (!D || D.done) return;
  t -= D.lat || 0;
  if (!on) { D.rel.set(m, t); beatPaintKb(); return; }
  D.fresh.set(m, t);
  const n = D.seq.length;
  if (D.started && D.i >= n) return;
  const target = D.started ? D.seq[D.i] : D.seq[0], pcs = E.hPcs(target);
  const keys = [...held.keys()].filter((k) => D.fresh.has(k) || (D.type !== 'step5' && D.started && pcs.includes(k % 12)));
  const r = E.landCheck(target, keys, D.hand);
  if (!r) { beatPaintKb(); return; }
  if (!D.started) {
    if (r !== 'ok') { D.last = { k: 'wrong0', c: target, text: beatWrongText(target, keys, r), keys: [...keys] }; D.fresh = new Map(); beatKbShow(); beatPaint(); return; }
    D.started = true; D.b0 = Math.round((t - D.t0) / D.beatMs); D.marks[0] = { k: 'start' }; D.i = 1; D.last = { k: 'start', c: target };
    beatLand(keys, t); beatPaint(); return;
  }
  const off = t - beatDue(D, D.i), RB = E.H_RULES.beat;
  let j = r === 'ok' ? E.judgeOff(off, D.beatMs) : off < -RB.early * D.beatMs ? null : 'wrong', far = false;
  // The right chord far before its beat is early, and the screen says so. It used to be dropped without a word and then
  // shown as "missed its beat" (or as late for the beat before). Not for step 5 when it is a second strike right after
  // a landing (a bounce), or the late arrival of a landing that was just marked missed (one slip, not two).
  if (j === null && r === 'ok') {
    const prev = D.marks[D.i - 1];
    if (D.type !== 'step5' || (t - D.landT >= RB.bounce && !(prev && prev.k === 'miss'))) { j = 'early'; far = true; }
  }
  if (j === null) { beatPaintKb(); return; } // not taken as this chord
  let ms = 0;
  if (j !== 'wrong') { // change time: from the last key of the chord before let go to the whole new chord down
    const ups = D.prev.filter((k) => !keys.includes(k) && D.rel.has(k)).map((k) => D.rel.get(k));
    const from = ups.length ? Math.max(...ups) : Math.min(...keys.filter((k) => D.fresh.has(k)).map((k) => D.fresh.get(k)));
    ms = Number.isFinite(from) ? Math.max(0, Math.round(t - from)) : 0;
  }
  const mk = j === 'wrong' ? { k: 'wrong', off, ms: 0 } : { k: j, off, ms, ...(far ? { far: 1 } : {}) };
  D.marks[D.i] = mk; D.last = { ...mk, c: target, from: D.seq[D.i - 1], text: j === 'wrong' ? beatWrongText(target, keys, r) : '', ...(j === 'wrong' ? { keys: [...keys] } : {}) }; D.i++;
  if (j === 'wrong') beatKbShow();
  beatLand(keys, t);
  beatPaint();
  if (D.i >= n) { clearTimeout(beatTm); beatTm = setTimeout(beatEnd, 700); }
}

function beatLand(keys, t) { const D = S.beat; D.prev = [...keys]; D.fresh = new Map(); D.rel = new Map(); D.landT = t; }

// Changes (0.24.0, Viktor 2026-12-11 "Как советуешь": no keys during the run, for all pairs and chains): the keyboard
// is hidden while the click runs and shows for two beats after a wrong chord or a Hint (D.kbUntil). Step 5 keeps it.
const BEAT_KB_BEATS = 2;

function beatKbShow() { const D = S.beat; if (D) D.kbUntil = performance.now() + BEAT_KB_BEATS * D.beatMs; }

export function beatPaintKb() {
  const D = S.beat;
  if (!ST.kb || !D || S.screen !== 'beat') return;
  const o = {}, lab = {}, L = D.last;
  const open = D.type === 'step5' || performance.now() < (D.kbUntil || 0), blk = $('kbblk');
  if (blk) blk.classList.toggle('kbhide', !open);
  D.kbOpen = open;
  const show = open && (D.type === 'step5' ? D.hint || (L && (L.k === 'wrong' || L.k === 'wrong0')) : true);
  const target = D.started ? (D.i < D.seq.length ? D.seq[D.i] : null) : D.seq[0];
  if (show && target) { const { midis, names } = E.hNotes(target, D.hand === 'r' ? 4 : 3); fitOct(midis).forEach((m, i) => { o[m] = 'cnt'; lab[m] = names[i]; }); }
  const cur = L && L.c ? E.hPcs(L.c) : [];
  // 0.28.0: for the two beats after a wrong chord the keys played stay on the keyboard: wrong ones red, right ones green,
  // the missing tone marked (it used to show E♭ red only while it was held)
  const rev = {};
  if (open && L && (L.k === 'wrong' || L.k === 'wrong0') && L.keys && L.keys.length) {
    const { byPc } = E.beatPlayed(L.c, L.keys), lo = Math.min(...L.keys), { midis, names } = E.hNotes(L.c, Math.floor(lo / 12) - 1);
    for (const m of L.keys) { rev[m] = cur.includes(m % 12) ? 'ok' : 'bad'; lab[m] = byPc.get(m % 12) || E.SHARP[m % 12]; }
    midis.forEach((m, i) => { if (!L.keys.some((k) => k % 12 === m % 12) && m >= ST.kb.lo && m <= ST.kb.hi) { rev[m] = 'tgt'; lab[m] = names[i]; } });
    Object.assign(o, rev);
  }
  held.forEach((_, m) => { if (rev[m] === 'ok' || rev[m] === 'bad') return; o[m] = cur.includes(m % 12) || (target && E.hPcs(target).includes(m % 12)) ? 'held' : 'bad'; lab[m] = E.SHARP[m % 12]; });
  ST.kb.paint(o, lab);
}

export function beatPaint() {
  const D = S.beat, el = $('chg');
  if (!el || !D) return;
  const nCh = D.seq.length - 1, done = Math.max(0, D.i - 1);
  $('pbar').style.width = Math.round((done / nCh) * 100) + '%';
  $('pcount').textContent = (D.type === 'step5' ? 'landing ' : 'change ') + Math.min(done + (D.started ? 1 : 0), nCh) + ' of ' + nCh;
  el.innerHTML = HV.beatPanel(D, Object.fromEntries(D.seq.map((c) => [c, c + ' is ' + beatNames(c) + ' · play it on any click to start'])));
  const dots = $('bdots'); if (dots) dots.innerHTML = HV.beatDots(D, D.beatN);
  const ch = D.marks.slice(1).filter(Boolean), on = ch.filter((m) => m.k === 'ok').length, med = E.median(ch.filter((m) => m.ms > 0).map((m) => m.ms));
  $('sOn').textContent = ch.length ? on + ' of ' + ch.length : '—';
  // one chord (step 5): how far from the click the landings are; the change time means nothing there (it read "0,0 s")
  const offs = ch.filter((m) => Number.isFinite(m.off) && m.k !== 'wrong').map((m) => Math.abs(m.off));
  $('sMs').textContent = D.type === 'step5' ? (offs.length ? Math.round(E.median(offs)) + ' ms' : '—') : med ? V.fmt(med) : '—';
  $('bhint').textContent = D.hint ? 'Hint shown · round not counted' : 'Hint';
  beatPaintKb();
}

export function beatEnd() {
  const D = S.beat;
  if (!D || D.done) return;
  D.done = true; beatStop(); pmFree(D);
  const M = E.finishBeat(E.hState(ST.data), D, D.marks, { hint: D.hint, now: Date.now() });
  for (const e of M.entries) E.logAttempt(ST.data, e);
  if (M.entries.length) touch('task');
  saveData();
  S.bsum = M;
  if (sesOwn(D)) return sesDrillDone(M.title + ': ' + (M.counts ? M.on + ' of ' + M.n + ' on the beat' + (M.next > M.bpm ? ' · next time ' + M.next + ' bpm' : '') : 'not counted'));
  go('bsum');
}
