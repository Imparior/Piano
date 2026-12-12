// Piece lesson ladder (0.26.0, plan "Fix abrupt song block in lessons", approved by Viktor 2026-12-11 1:07 PM ET:
// "Да: лесенка в сессии + урок"). A piece is taught like a teacher would: listen, remind what you know with the notes,
// the new bars with the notes, the new bars from memory, join them to what you know, then once from the start.
// piece.js stays the judge of WHAT is learned (nextStep, its counters and rules); the ladder only decides the ORDER of
// one lesson and the rules inside a step. Pure: no DOM, no clock (callers pass now).
//
// pieceLesson(song, prog, { now, tzMin, step, pat }) -> { song, goal, focus: { from, to }, phrase, kind, steps } | null
//   kind front (0.30.0): the lesson from the first bar not learned with the notes (see frontLesson below); pat = data.pat
//   (Rhythm patterns progress) adds the rhythm part of known bars
//   steps: [{ id, mode, from, to, hands, need, row, any, warm, seq, title, sub, why }]
//     id    listen | remind | new | memory | join | step (an engine step: joint, pair, section, piece, check, rhythm) | start
//           | through (front lesson: known bars into the new ones) | rhythm (the rhythm part; max = its own try limit)
//     mode  listen (the app plays the bars, nothing counts) | n Learn | c Recall | r Rhythm | p Performance | key (the
//           bars' rhythm on one key: a Rhythm patterns run of `pat`, a piecePatterns entry)
//     need  clean runs that pass the step (row: in a row); any: any run passes (one run, result shown)
//     warm  first one run with the notes (mode n), any result, then the step's own mode (Remind)
//     seq   hands in order for a Learn step (a busy bar: one hand, the other, then together), need clean in a row each
// ladderRun(lesson, st) -> the run to play now { step, mode, from, to, hands, sub, hide, tempo }
// ladderAfter(lesson, st, { ok, help }, facts) -> { st, passed, sub, toast, done }
// ladderToStart(lesson, st) -> st at the From the start step (time is up, or 8 runs of a step without passing)
// startRange(song, prog, lesson) -> { from, to, mode, hide } the From the start run, read when that step opens

import { bars } from './song.js';
import { nextStep, pieceFacts } from './piece.js';
import { piecePatterns, patPassed } from './patterns.js';
import { stopsAt } from './transitions.js';

export const LESSON = {
  chunk: 2, // bars of a new chunk (piece.js recallChunk)
  learnRow: 2, // clean Learn runs in a row (per hand of a busy bar): piece.js learnStreak
  joinRow: 2, // clean runs in a row from memory of the joined bars: piece.js recallStreak
  missToNotes: 2, // misses in a row from memory: one run with the notes, then from memory again
  missToHard: 3, // misses in a row with the notes: the worst bar (entered from the bar before) or one hand
  hardRow: 2, // clean runs of that sub-step before the step's own bars again
  maxRuns: 8, // runs of one step without passing: enough for today, From the start
  listenMax: 8, // bars: longer ranges are not played to him first
};

const P1 = (b) => b + 1;
const DASH = '–';
export const ladBars = (from, to) => (to - from === 1 ? 'bar ' + P1(from) : 'bars ' + P1(from) + DASH + to);
const nums = (from, to) => (to - from === 1 ? String(P1(from)) : P1(from) + DASH + to);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const HAND = { R: 'right hand', L: 'left hand', B: 'both hands' };

// The 2-bar chunks of a phrase, counted from its start; the last chunk of an odd phrase moves one bar back.
function chunks(p, n = LESSON.chunk) {
  if (p.to - p.from <= n) return [{ from: p.from, to: p.to }];
  const out = [];
  for (let a = p.from; a < p.to; a += n) {
    const from = Math.max(p.from, Math.min(a, p.to - n));
    out.push({ from, to: Math.min(p.to, from + n) });
  }
  return out;
}

// Hands of a Learn step on bars [from, to): together, unless a bar has both hands busy (piece.js drillHands): then the
// busier hand alone, the other, then together, each needing its clean runs in a row.
function handSeq(X, from, to) {
  const F = X.F;
  for (let b = from; b < to; b++) {
    if (!F.played(b) || X.learnOpen(b)) continue;
    if (!(F.busy(b, 'R') && F.busy(b, 'L'))) continue;
    const d = X.drillHands(b, 'n', from, to);
    if (d.hands === 'B') return [F.fin];
    const other = d.hands === 'R' ? 'L' : 'R';
    return F.busy(b, other) ? [d.hands, other, F.fin] : [d.hands, F.fin];
  }
  // a range one hand plays: that hand
  const hs = new Set();
  for (let b = from; b < to; b++) if (F.played(b)) hs.add(F.has(b, 'R') && F.has(b, 'L') ? 'B' : F.has(b, 'R') ? 'R' : 'L');
  return [hs.size === 1 ? [...hs][0] : F.fin];
}

// From the start: bar 1 to the last bar clean from memory, today's bars counted as clean. A gap before today's bars =
// today's bars alone (never bars that were not played from memory yet).
function startTo(X, total, lo, hi) {
  let to = 0;
  while (to < total && (!X.F.played(to) || X.memSelf(to) || (to >= lo && to < hi))) to++;
  return to >= hi ? { from: 0, to } : { from: lo, to: hi };
}

const STEP_TITLE = { listen: 'Listen', remind: 'Remind', new: 'New bars', memory: 'From memory', join: 'Join', start: 'From the start' };
const ENGINE_TITLE = { joint: 'Join phrases', pair: 'Two phrases', section: 'Without stops', piece: 'Whole piece', check: 'Check', rhythm: 'In rhythm', loop: 'Loop', learn: 'With notes', recall: 'From memory', pattern: 'New bars' };

function startStep(X, total, lo, hi) {
  const r = startTo(X, total, lo, hi);
  return { id: 'start', mode: 'c', from: r.from, to: r.to, hands: X.F.fin, any: true, need: 1, title: STEP_TITLE.start, sub: ladBars(r.from, r.to),
    why: "One run, no hints, no stops. Mistakes are shown after; nothing is lost." };
}

// The lesson for the piece now. step = a step to teach instead of the engine's (a fragment that failed its cold check).
// nextStep = the piece engine to ask (default piece.js nextStep; the generator's tests pass their own).
export function pieceLesson(song, prog, { now = 0, tzMin = 0, step = null, nextStep: ask = null, pat = null } = {}) {
  if (!song || !song.notes || !song.notes.length) return null;
  const X = pieceFacts(song, prog), F = X.F, total = F.bs.length, fin = F.fin;
  const st = step || (ask || nextStep)(song, prog, now, { tzMin });
  if (!st) {
    // nothing due: the whole piece once, without stops
    const s = { id: 'step', mode: 'p', from: 0, to: total, hands: fin, need: 1, any: true, kind: 'piece', title: 'Whole piece', sub: ladBars(0, total), why: 'Nothing is due: the whole piece once, without stopping.' };
    return { song: song.id, kind: 'piece', goal: 'The whole piece, once without stops', why: 'Nothing is due', focus: { from: 0, to: total }, phrase: null, steps: [s] };
  }
  const phraseKinds = ['pattern', 'learn', 'recall', 'loop'];
  // 0.30.0: the notes went further than memory (he learns new bars with the notes while earlier phrases are not ready
  // from memory yet): the lesson starts at the first bar he has not learned, with a short review of what he passed
  if (!step) { const fr = frontLesson(song, prog, X, st, total, pat); if (fr) return fr; }
  if (!step && phraseKinds.includes(st.kind) && st.phrase != null && F.phrases[st.phrase]) return phraseLesson(song, X, F.phrases[st.phrase], total, pat);
  return engineLesson(song, X, st, total);
}

// A phrase that is not ready: K = the bars before the new chunk (or the last two bars of the phrase before), N = the
// next chunk not clean from memory.
function phraseLesson(song, X, p, total, pat = null) {
  const F = X.F, fin = F.fin;
  const memElse = (b, from, to) => { const g = X.sig(b); for (let x = 0; x < total; x++) if ((x < from || x >= to) && X.F.played(x) && X.sig(x) === g && X.memSelf(x)) return true; return false; };
  const recalled = (b, ch) => !F.played(b) || X.memSelf(b) || memElse(b, ch.from, ch.to);
  const known = (b, ch) => !F.played(b) || X.learnOpen(b) || recalled(b, ch);
  const cs = chunks(p);
  let N = cs.find((ch) => { for (let b = ch.from; b < ch.to; b++) if (!recalled(b, ch)) return true; return false; }) || null;
  const steps = [];
  if (!N) {
    // every bar was clean from memory once: the phrase in one go, two clean in a row (phrase ready)
    const prev = p.i > 0 ? F.phrases[p.i - 1] : null;
    const lo = prev ? Math.max(prev.from, p.from - LESSON.chunk) : p.from;
    if (p.to - lo <= LESSON.listenMax) steps.push(listenStep(lo, p.to, fin, p.from > lo ? lo : null, p.from));
    steps.push({ id: 'remind', mode: 'c', warm: true, from: p.from, to: p.to, hands: fin, need: 1, title: STEP_TITLE.remind, sub: ladBars(p.from, p.to), why: 'Once with the notes, then once from memory: no notes, Hint shows one note (a run with Hint does not count).' });
    steps.push({ id: 'join', mode: 'c', from: lo, to: p.to, hands: fin, need: LESSON.joinRow, row: true, title: STEP_TITLE.join, sub: ladBars(lo, p.to), why: 'Two clean in a row from memory and ' + p.name + ' is done.' });
    addRhythm(song, X, steps, p.to, pat);
    steps.push(startStep(X, total, lo, p.to));
    return { song: song.id, kind: 'phrase', phrase: p.i, focus: { from: p.from, to: p.to }, goal: 'Today: ' + p.name + ', ' + ladBars(p.from, p.to) + ' from memory in one go', why: p.name + ': every bar from memory once, now in one go', steps };
  }
  let K = null;
  if (N.from > p.from) K = { from: p.from, to: N.from };
  else if (p.i > 0) { const a = F.phrases[p.i - 1]; K = { from: Math.max(a.from, p.from - LESSON.chunk), to: p.from }; }
  const lo = K ? K.from : N.from, hi = N.to;
  const isNew = (() => { for (let b = N.from; b < N.to; b++) if (!known(b, N)) return true; return false; })();
  if (hi - lo <= LESSON.listenMax) steps.push(listenStep(lo, hi, fin, K ? K.from : null, N.from, song, isNew));
  if (K) steps.push({ id: 'remind', mode: 'c', warm: true, from: K.from, to: K.to, hands: fin, need: 1, title: STEP_TITLE.remind, sub: ladBars(K.from, K.to), why: 'Once with the notes, then once from memory: no notes, Hint shows one note (a run with Hint does not count).' });
  if (isNew) {
    const seq = handSeq(X, N.from, N.to);
    const apart = seq.length > 1 ? ' ' + cap(HAND[seq[0]]) + ' alone first: both hands are busy here, then ' + (seq.length > 2 ? 'the other hand, then ' : '') + 'together.' : '';
    steps.push({ id: 'new', mode: 'n', from: N.from, to: N.to, hands: seq[seq.length - 1], seq, need: LESSON.learnRow, row: true, title: STEP_TITLE.new, sub: nums(N.from, N.to) + ' with notes',
      why: 'The next note waits for you. Two clean in a row, then from memory.' + apart });
  }
  // from memory: one clean run (piece.js chunk rule); a two-bar phrase with nothing to join to needs two in a row
  const whole = N.from === p.from && N.to === p.to;
  const memNeed = !K && whole ? LESSON.joinRow : 1;
  steps.push({ id: 'memory', mode: 'c', from: N.from, to: N.to, hands: fin, need: memNeed, row: memNeed > 1, title: STEP_TITLE.memory, sub: ladBars(N.from, N.to),
    why: 'No notes. ' + (memNeed > 1 ? 'Two clean runs in a row.' : 'One clean run.') + ' Hint shows one note; a run with Hint does not count.' });
  if (K) {
    const done = hi >= p.to && K.from <= p.from;
    steps.push({ id: 'join', mode: 'c', from: lo, to: hi, hands: fin, need: LESSON.joinRow, row: true, title: STEP_TITLE.join, sub: ladBars(lo, hi),
      why: 'In one go, from memory. Two clean in a row' + (done ? ' and the phrase ' + p.name + ' is done.' : '.') });
  }
  const st0 = startStep(X, total, lo, hi), prev = steps[steps.length - 1];
  addRhythm(song, X, steps, N.from, pat);
  if (!(prev && prev.mode === 'c' && prev.from === st0.from && prev.to === st0.to)) steps.push(st0); // the same bars again from memory: no
  const goal = 'Today: ' + ladBars(N.from, N.to) + ' from memory' + (K ? ', joined to ' + nums(K.from, K.to) : '');
  const why = p.name + ': ' + (K ? nums(K.from, K.to) + ' from memory, ' : '') + nums(N.from, N.to) + ' next';
  return { song: song.id, kind: 'phrase', phrase: p.i, focus: { from: N.from, to: N.to }, goal, why, steps };
}

function listenStep(from, to, hands, kFrom, nFrom, song, isNew = true) {
  const known = kFrom != null && nFrom > kFrom ? ' ' + cap(nums(kFrom, nFrom)) + ' you know; ' + nums(nFrom, to) + (isNew ? ' are new.' : ' you played before.') : '';
  return { id: 'listen', mode: 'listen', from, to, hands, any: true, need: 1, title: STEP_TITLE.listen, sub: ladBars(from, to), why: 'The app plays them once at your tempo, keys light up.' + known };
}

// A phrase is ready, or a step was given: listen (short ranges), remind with the notes, the step, from the start.
function engineLesson(song, X, st, total) {
  const fin = X.F.fin, steps = [];
  const check = st.kind === 'check';
  if (!check && st.to - st.from <= LESSON.listenMax) steps.push(listenStep(st.from, st.to, st.hands || fin, null, st.from, song, false));
  if (!check && st.mode !== 'n') steps.push({ id: 'remind', mode: 'n', from: st.from, to: st.to, hands: st.hands || fin, need: 1, any: true, title: STEP_TITLE.remind, sub: ladBars(st.from, st.to) + ' with notes', why: 'Once with the notes: what the bars are before you play them ' + (st.mode === 'c' ? 'from memory.' : st.mode === 'r' ? 'in rhythm.' : 'without stops.') });
  const rowNeed = check ? 1 : 2;
  const title = ENGINE_TITLE[st.kind] || (st.mode === 'c' ? 'From memory' : st.mode === 'r' ? 'In rhythm' : st.mode === 'p' ? 'Without stops' : 'With notes');
  steps.push({ id: 'step', kind: st.kind || '', mode: st.mode, from: st.from, to: st.to, hands: st.hands || fin, need: rowNeed, row: rowNeed > 1, any: check, ...(st.tempo ? { tempo: st.tempo } : {}),
    title, sub: ladBars(st.from, st.to), why: st.why || '' });
  if (!(st.from === 0 && st.to >= total)) {
    const s = startStep(X, total, st.from, st.to);
    if (!(s.from === st.from && s.to === st.to && st.mode !== 'n')) steps.push(s);
  }
  const mw = st.mode === 'c' ? ' from memory' : st.mode === 'r' ? ' in rhythm' : st.mode === 'p' ? ' without stops' : ' with notes';
  return { song: song.id, kind: st.kind || 'step', phrase: st.phrase ?? null, focus: { from: st.from, to: st.to }, goal: 'Today: ' + ladBars(st.from, st.to) + mw, why: st.why || '', steps };
}

// ---------- from the unlearned part (0.30.0) ----------
// Viktor 2026-12-12: "когда щедрика учу в уроках то оно начинало именно с невыученной части и предлагало повторить
// пройденное, совместить группы тактов если это ещё не сделано". He learns the piece with the notes further than he
// knows it from memory (bars 1-16 with the notes, 17-20 now, bars 1-2 not yet from memory): a lesson that opened on
// "bars 1–2 from memory" sent him back to the start. The front lesson:
//   listen     the new bars (two known bars before them as the way in), keys lit
//   review     what he passed: the piece engine's memory step (the first phrase not ready), once with the notes, then
//              once from memory (the Remind step)
//   join       two neighbouring groups of bars learned apart: two bars each side of the seam, with the notes, two clean
//              in a row. A seam where he stops in 2 of the last 3 runs (transitions.js, real key times against the
//              score) comes first, then one never played clean in one run. One seam per lesson.
//   new        the new bars untimed: right hand alone, left hand alone (each only when it is busy there and not learned
//              alone yet), then together, two clean in a row each
//   through    the last two known bars and the new ones in one run, with the notes: the new group joined to the old
//   rhythm     the first phrase he knows with the notes whose rhythm is not there yet, one part per lesson: its bar
//              rhythm on one key (Rhythm patterns), right hand in rhythm, left hand in rhythm, both hands slowly
//              (60 %). A clean run that waits for the notes is no proof of rhythm. Up to RHYTHM_MAX runs, then the
//              lesson ends without it (it comes back next time).
export const FRONT = { newMax: 4, lead: 2, seam: 2, rhythmTempo: 60, rhythmMax: 4 };

// Bars he can play with the notes: clean twice in a row in Learn, or the same bar (both hands) learned elsewhere.
function notesKnown(X) {
  const F = X.F, total = F.bs.length, by = new Map();
  for (let b = 0; b < total; b++) if (F.played(b) && X.learnOpen(b)) by.set(X.sig(b), true);
  return (b) => !F.played(b) || X.learnOpen(b) || by.has(X.sig(b));
}

// The first bar he has not learned with the notes, or -1.
export function frontBar(song, prog) {
  if (!song || !song.notes || !song.notes.length) return -1;
  const X = pieceFacts(song, prog), known = notesKnown(X);
  for (let b = 0; b < X.F.bs.length; b++) if (!known(b)) return b;
  return -1;
}

// The seam to join before bar `upTo`: a stop first (the newest place he stops), else the first seam never played in one
// run whose same two bars (both hands) were not joined anywhere else either. Returns { bar, stop: { ms } | null } or null.
function seamToJoin(song, prog, X, upTo) {
  const F = X.F;
  const stops = stopsAt(song, prog, { hands: F.fin }).filter((s) => s.bar > 0 && s.bar < upTo && F.played(s.bar - 1) && F.played(s.bar));
  if (stops.length) return { bar: stops[0].bar, stop: stops[0] };
  const done = new Set();
  for (let b = 1; b < F.bs.length; b++) if (F.played(b - 1) && F.played(b) && X.joined(b)) done.add(X.sig(b - 1) + '|' + X.sig(b));
  for (let b = 1; b < upTo; b++) {
    if (!F.played(b - 1) || !F.played(b)) continue;
    if (!done.has(X.sig(b - 1) + '|' + X.sig(b))) return { bar: b, stop: null };
  }
  return null;
}

// The rhythm part due: the first phrase before `upTo` with every bar known with the notes whose rhythm parts are not
// all passed. pat = data.pat (Rhythm patterns progress). Returns a step or null.
function rhythmStep(song, X, upTo, known, pat) {
  const F = X.F;
  let pats = null;
  for (const p of F.phrases) {
    if (p.to > upTo) break;
    let all = true;
    for (let b = p.from; b < p.to; b++) if (!known(b)) all = false;
    if (!all) break;
    const hs = ['R', 'L'].filter((h) => { for (let b = p.from; b < p.to; b++) if (F.has(b, h)) return true; return false; });
    if (!hs.length) continue;
    const one = hs.length === 1 ? hs[0] : null;
    const both = one || F.fin;
    if (X.rhythmPassed(p.from, p.to, both)) continue; // the phrase in rhythm with all its hands: done here (speed is the Rhythm ladder's)
    // 1 the bar rhythm on one key: the first rhythm of these bars (right hand first) that has not passed
    pats = pats || piecePatterns(song);
    for (const h of hs) {
      const hn = h === 'R' ? 'Right hand' : 'Left hand';
      for (let b = p.from; b < p.to; b++) {
        const pp = pats.find((x) => (x.at[hn] || []).includes(b));
        if (!pp || (pat && patPassed({ pat }, pp.id))) continue;
        if (!pat) break; // no rhythm progress given: skip the one-key part
        return { id: 'rhythm', mode: 'key', pat: pp, from: p.from, to: p.to, hands: h, need: 1, max: FRONT.rhythmMax, title: 'Rhythm on one key', sub: pp.name.toLowerCase() + ' (' + HAND[h] + ', ' + ladBars(p.from, p.to) + ')',
          why: 'Any one key, with the click: the rhythm of ' + ladBars(p.from, p.to) + ' before the notes in rhythm. Count 1 2 3, play ahead of the click, not after it.' };
      }
    }
    // 2 each hand in rhythm, 3 both hands slowly
    const seq = one ? [one] : [...hs.filter((h) => { for (let b = p.from; b < p.to; b++) if (F.busy(b, h)) return true; return false; }), F.fin];
    for (const h of seq) {
      if (X.rhythmPassed(p.from, p.to, h)) continue;
      const bothNow = h === F.fin && !one;
      return { id: 'rhythm', mode: 'r', from: p.from, to: p.to, hands: h, tempo: FRONT.rhythmTempo, need: 1, max: FRONT.rhythmMax, title: bothNow ? 'Both hands in rhythm, slowly' : cap(HAND[h]) + ' in rhythm',
        sub: ladBars(p.from, p.to) + ' at ' + FRONT.rhythmTempo + ' %',
        why: 'With the click, at ' + FRONT.rhythmTempo + ' %: the notes come on time now, nothing waits. Every note you know already; one pass and the next part.' + (bothNow ? '' : ' Hands apart first, together after.') };
    }
  }
  return null;
}

// The rhythm part in the usual lesson too (before From the start), for bars before `upTo` that he knows with the notes.
// Only when the caller gives the Rhythm patterns progress (pat = data.pat; the app always does): the engine's own
// tests of the 0.26.0 order run without it.
function addRhythm(song, X, steps, upTo, pat) {
  if (!pat) return;
  const rs = rhythmStep(song, X, upTo, notesKnown(X), pat);
  if (rs) steps.push(rs);
}

// The front lesson, or null when the lesson's usual order fits (the first bar not learned is in the phrase the piece
// engine works on, or nothing is ahead).
function frontLesson(song, prog, X, st, total, pat) {
  const F = X.F, known = notesKnown(X);
  let fb = -1;
  for (let b = 0; b < total; b++) if (!known(b)) { fb = b; break; }
  if (fb < 0) return null;
  const ph = F.phrases[F.phraseOf(fb)] || { from: fb, to: total, name: 'Bars', i: -1 };
  // the engine's step is in the phrase of the first unknown bar (or later): its own lesson teaches it
  if (st.from >= ph.from) return null;
  // only when he really played on with the notes: a bar after the engine's phrase learned in Learn itself (bars that
  // only repeat a known bar do not move the lesson ahead of memory)
  const sp = F.phrases[F.phraseOf(st.from)], past = Math.max(st.to, sp ? sp.to : 0);
  let ahead = false;
  for (let b = past; b < fb && !ahead; b++) if (F.played(b) && X.learnOpen(b)) ahead = true;
  if (!ahead) return null;
  const N = { from: fb, to: Math.min(ph.to, fb + FRONT.newMax) };
  while (N.to > N.from + 1 && !F.played(N.to - 1)) N.to--;
  const steps = [];
  const lead = Math.max(0, N.from - FRONT.lead);
  if (N.to - lead <= LESSON.listenMax) steps.push(listenStep(lead, N.to, F.fin, lead < N.from ? lead : null, N.from, song, true));
  // review: the piece engine's step (memory of the first phrase not ready), short
  const rv = st.mode === 'c' || st.mode === 'n' ? { from: st.from, to: Math.min(st.to, st.from + LESSON.listenMax) } : null;
  if (rv && rv.to <= N.from) {
    const mem = st.mode === 'c';
    steps.push({ id: 'remind', mode: mem ? 'c' : 'n', warm: mem, from: rv.from, to: rv.to, hands: st.hands || F.fin, need: 1, title: 'Review', sub: ladBars(rv.from, rv.to) + (mem ? '' : ' with notes'),
      why: (mem ? 'Bars you passed: once with the notes, then once from memory (a run with Hint does not count).' : 'Bars you passed, once clean with the notes.') + ' Then the new bars.' });
  }
  // join: one seam of groups learned apart, before the new bars
  const sm = seamToJoin(song, prog, X, N.from);
  if (sm) {
    const from = Math.max(0, sm.bar - FRONT.seam), to = Math.min(N.from, sm.bar + FRONT.seam);
    if (to - from >= 2) steps.push({ id: 'join', mode: 'n', from, to, hands: F.fin, need: LESSON.joinRow, row: true, title: 'Join', sub: ladBars(from, to) + ' with notes',
      why: (sm.stop ? 'You stop before bar ' + P1(sm.bar) + ' (about ' + (Math.round(sm.stop.ms / 100) / 10) + ' s in ' + sm.stop.stops + ' of the last ' + sm.stop.runs + ' runs).'
        : 'Bars ' + P1(sm.bar - 1) + ' and ' + P1(sm.bar) + ' were learned apart, never in one run.') + ' Two clean in a row across the seam, no stop.' });
  }
  // new bars: right hand, left hand, together
  const busyIn = (h) => { for (let b = N.from; b < N.to; b++) if (F.busy(b, h)) return true; return false; };
  const learnt = (h) => { for (let b = N.from; b < N.to; b++) if (F.has(b, h) && !X.handLearnt(b, h)) return false; return true; };
  const seq = F.fin === 'B' ? [...['R', 'L'].filter((h) => busyIn(h) && !learnt(h)), 'B'] : [F.fin];
  const apart = seq.length > 1 ? ' ' + seq.slice(0, -1).map((h) => cap(HAND[h])).join(', then ') + ' alone first, then together.' : '';
  steps.push({ id: 'new', mode: 'n', from: N.from, to: N.to, hands: seq[seq.length - 1], seq, need: LESSON.learnRow, row: true, title: STEP_TITLE.new, sub: nums(N.from, N.to) + ' with notes',
    why: 'No clock: the next note waits for you. Two clean in a row.' + apart });
  // through: the new bars joined to the known ones
  if (lead < N.from) steps.push({ id: 'through', mode: 'n', from: lead, to: N.to, hands: F.fin, need: 1, hide: true, title: 'Join old and new', sub: ladBars(lead, N.to) + ' with notes',
    why: 'The bars you know run into the new ones, no stop at bar ' + P1(N.from) + '. Key names hidden, the keys still light up.' });
  const rs = rhythmStep(song, X, N.from, known, pat);
  if (rs) steps.push(rs);
  const goal = 'Today: ' + ladBars(N.from, N.to) + ' with notes' + (lead < N.from ? ', joined to ' + nums(lead, N.from) : '');
  const why = (fb > 0 ? cap(ladBars(0, fb)) + ' you play with the notes; ' : '') + nums(N.from, N.to) + ' are new';
  return { song: song.id, kind: 'front', phrase: ph.i, focus: { from: N.from, to: N.to }, goal, why, steps };
}

// ---------- inside a lesson ----------
// State: { i (step), runs (of this step), row (clean in a row), cmiss / nmiss (misses in a row from memory / with the
// notes), sub (null | 'notes' | 'hard'), hard (the sub-step's run), srow (clean in a row of the sub-step), hi (hand of a
// Learn step's seq), warm (Remind's run with the notes played), done (steps passed, ids), over (lesson ended) }
export const ladderStart = () => ({ i: 0, runs: 0, row: 0, cmiss: 0, nmiss: 0, sub: null, hard: null, srow: 0, hi: 0, warm: false, passed: [], end: false });

export function ladderRun(lesson, st) {
  const s = lesson.steps[st.i];
  if (!s) return null;
  const base = { step: s.id, from: s.from, to: s.to, hands: s.hands };
  if (s.mode === 'listen') return { ...base, mode: 'listen' };
  if (st.sub === 'hard' && st.hard) return { ...base, ...st.hard, sub: 'hard' };
  if (st.sub === 'notes') return { ...base, mode: 'n', sub: 'notes' };
  if (s.warm && !st.warm) return { ...base, mode: 'n', sub: 'warm' };
  if (s.seq) return { ...base, mode: 'n', hands: s.seq[Math.min(st.hi, s.seq.length - 1)] };
  if (s.mode === 'key') return { ...base, mode: 'key', pat: s.pat };
  return { ...base, mode: s.mode, ...(s.mode === 'c' || s.mode === 'p' || s.hide ? { hide: true } : {}), ...(s.tempo ? { tempo: s.tempo } : {}) };
}

const fresh = (st, i) => ({ ...st, i, runs: 0, row: 0, cmiss: 0, nmiss: 0, sub: null, hard: null, srow: 0, hi: 0, warm: false });

// One result of the current run. facts = pieceFacts(song, prog) for the hard sub-step (worst bar or one hand).
// Returns { st, passed (the step passed), sub (a sub-step started: 'notes' | 'hard' | 'back'), toast, done (lesson over) }
export function ladderAfter(lesson, st0, { ok = false, help = false } = {}, facts = null) {
  const s = lesson.steps[st0.i];
  let st = { ...st0, runs: st0.runs + 1 };
  if (!s) return { st: { ...st, end: true }, done: true };
  const pass = () => {
    const passed = [...st.passed, st.i];
    const next = st.i + 1;
    const n = fresh({ ...st, passed }, next);
    return { st: next >= lesson.steps.length ? { ...n, end: true } : n, passed: true, done: next >= lesson.steps.length };
  };
  if (s.any) return pass(); // Listen, a check, From the start: one run, the result is shown
  const run = ladderRun(lesson, st0);
  // a run with a Hint or Listen does not count either way
  if (help) return { st: tooMany(lesson, st) };
  if (run.sub === 'warm') { st.warm = true; return { st }; }
  if (run.sub === 'notes') {
    // one run with the notes, then from memory again; misses with the notes add up to the hard sub-step
    st.sub = null;
    st.nmiss = ok ? 0 : st.nmiss + 1;
    if (st.nmiss >= LESSON.missToHard) return hardStep(lesson, s, st, facts);
    return { st: tooMany(lesson, st), sub: 'back', toast: ok ? 'Clean with the notes · now from memory again' : 'Now from memory again' };
  }
  if (run.sub === 'hard') {
    st.srow = ok ? st.srow + 1 : 0;
    if (st.srow >= LESSON.hardRow) { st = { ...st, sub: null, hard: null, srow: 0, nmiss: 0, cmiss: 0, row: 0 }; return { st: tooMany(lesson, st), sub: 'back', toast: 'Two clean in a row · back to ' + ladBars(s.from, s.to) }; }
    return { st };
  }
  if (ok) {
    st.row += 1; st.cmiss = 0; st.nmiss = 0;
    if (s.seq && st.row >= s.need && st.hi < s.seq.length - 1) { st = { ...st, hi: st.hi + 1, row: 0 }; return { st, toast: 'Two clean in a row · now ' + (s.seq[st.hi] === 'B' ? 'hands together' : HAND[s.seq[st.hi]]) }; }
    if (st.row >= s.need) return pass();
    return { st: tooMany(lesson, st) };
  }
  st.row = 0;
  const mode = run.mode;
  if (mode === 'c' || mode === 'p') {
    st.cmiss += 1;
    if (st.cmiss >= LESSON.missToNotes) { st.cmiss = 0; st.sub = 'notes'; return { st: tooMany(lesson, st), sub: 'notes', toast: 'Two misses in a row · once with the notes, then from memory again' }; }
    return { st: tooMany(lesson, st) };
  }
  st.nmiss += 1;
  if (st.nmiss >= LESSON.missToHard) return hardStep(lesson, s, st, facts);
  return { st: tooMany(lesson, st) };
}

// 8 runs of one step without passing: enough for today, From the start.
function tooMany(lesson, st) {
  const s = lesson.steps[st.i];
  // a step with its own limit (the rhythm part of a front lesson): over it, the next step (or the end), not From the start
  if (s && s.max) {
    if (st.runs < s.max) return st;
    const next = st.i + 1, n = fresh({ ...st, skipped: [...(st.skipped || []), st.i] }, next);
    return { ...(next >= lesson.steps.length ? { ...n, end: true } : n), many: true };
  }
  if (!s || s.id === 'start' || st.runs < LESSON.maxRuns) return st;
  return { ...ladderToStart(lesson, st), many: true };
}

// Three misses with the notes: the worst bar entered from the bar before, or one hand (piece.js changeStep), until two
// clean in a row; then the step's bars again. Never other bars.
function hardStep(lesson, s, st, facts) {
  let h = null;
  if (facts) {
    const c = facts.changeStep({ mode: 'n', from: s.from, to: s.to, hands: st.sub === null && s.seq ? s.seq[Math.min(st.hi, s.seq.length - 1)] : s.hands });
    if (c && (c.from !== s.from || c.to !== s.to || c.hands !== s.hands)) h = { mode: 'n', from: c.from, to: c.to, hands: c.hands };
  }
  if (!h) { const many = tooMany(lesson, { ...st, sub: 'notes', nmiss: 0 }); return { st: many, sub: 'notes', toast: 'Three misses · once more with the notes' }; }
  const n = { ...st, sub: 'hard', hard: h, srow: 0, nmiss: 0, cmiss: 0 };
  const what = h.hands !== s.hands && h.from === s.from && h.to === s.to ? cap(HAND[h.hands]) + ' alone' : cap(ladBars(h.from, h.to)) + (h.hands !== s.hands ? ', ' + HAND[h.hands] : '');
  return { st: tooMany(lesson, n), sub: 'hard', toast: 'Three misses · ' + what + ' with the notes, two clean, then ' + ladBars(s.from, s.to) + ' again' };
}

// Time is up (after the step under way), or too many runs: the lesson goes to From the start.
export function ladderToStart(lesson, st) {
  const i = lesson.steps.findIndex((x) => x.id === 'start');
  if (i < 0) return { ...st, end: true };
  if (st.i >= i) return st;
  return fresh({ ...st, skipped: [...(st.skipped || []), ...lesson.steps.slice(st.i, i).map((_, k) => st.i + k)] }, i);
}

// The From the start run when its step opens: bar 1 to the last bar clean from memory now (today's runs are stored by
// then), in Performance when every phrase in it is ready, else from memory. Bars that never went clean from memory
// are not asked from memory: when today's bars did not get there, they are played once with the notes, names hidden.
export function startRange(song, prog, lesson) {
  const s = lesson.steps.find((x) => x.id === 'start');
  if (!s) return null;
  const X = pieceFacts(song, prog), total = bars(song).length, lo = lesson.focus.from, hi = lesson.focus.to;
  let to = 0;
  while (to < total && (!X.F.played(to) || X.memSelf(to))) to++;
  while (to > 0 && !X.F.played(to - 1)) to--; // trailing rests are not a bar to play
  if (to >= hi || (to > 0 && to >= lo)) {
    const ps = X.F.phrases.filter((p) => p.from < to && p.to > 0);
    const perf = ps.length > 0 && ps.every((p) => X.phraseReady(p)) && ps[ps.length - 1].to === to;
    return { from: 0, to, mode: perf ? 'p' : 'c', hide: true };
  }
  let mem = true;
  for (let b = lo; b < hi; b++) if (X.F.played(b) && !X.memSelf(b)) mem = false;
  return mem ? { from: lo, to: hi, mode: 'c', hide: true } : { from: lo, to: hi, mode: 'n', hide: true };
}

// Words for the screens: the ladder card rows and the count line of the current step.
export function ladderRows(lesson, st) {
  return lesson.steps.map((s, i) => ({ t: s.title, sub: s.sub, k: st.passed.includes(i) ? 'done' : (st.skipped || []).includes(i) ? 'skip' : i === st.i && !st.end ? 'cur' : 'todo' }));
}
export function ladderCount(lesson, st) {
  const s = lesson.steps[st.i];
  if (!s) return '';
  if (st.sub === 'hard') return 'Clean ' + st.srow + ' of ' + LESSON.hardRow + ' in a row';
  if (st.sub === 'notes') return 'One run with the notes';
  if (s.mode === 'listen') return 'Listening · nothing counts here';
  if (s.id === 'rhythm') return (s.mode === 'key' ? 'One pass on one key' : 'One pass in rhythm') + ' · try ' + Math.min(st.runs + 1, s.max) + ' of ' + s.max;
  if (s.any) return s.id === 'start' ? 'One run' : 'One run, it counts as it goes';
  if (s.warm) return (st.warm ? 'With notes ✓' : 'With notes 0 of 1') + ' · from memory ' + st.row + ' of ' + s.need;
  const h = s.seq && s.seq.length > 1 ? cap(s.seq[st.hi] === 'B' ? 'hands together' : HAND[s.seq[st.hi]]) + ': ' : '';
  return h + (s.mode === 'c' ? 'From memory ' : 'Clean ') + st.row + ' of ' + s.need + (s.row && s.need > 1 ? ' in a row' : '');
}
// One line for the plan row and the sheet before the block: "Listen, remind 5–6, new bars with notes, from memory, join 5–8, from the start"
export function ladderLine(lesson) {
  return cap(lesson.steps.map((s) => (s.id === 'listen' ? 'listen' : s.id === 'remind' ? (s.title === 'Review' ? 'review ' : 'remind ') + nums(s.from, s.to) : s.id === 'new' ? 'new bars with notes' : s.id === 'memory' ? 'from memory' : s.id === 'join' ? 'join ' + nums(s.from, s.to) : s.id === 'start' ? 'from the start' : s.id === 'through' ? 'join ' + nums(s.from, s.to) : s.id === 'rhythm' ? s.title.toLowerCase() : s.title.toLowerCase() + ' ' + nums(s.from, s.to))).join(', '));
}
