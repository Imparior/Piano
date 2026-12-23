// One generic answer matcher for every trainer. Pure logic, no DOM, no clock: callers pass timestamps (ms).
//
// A task is steps[]; a step is one expected answer (a note = 1 id, a chord = 3-4 ids, a sequence = several steps):
//   { ids: [..], exact: false, neutral: [..], bass: null }
//   ids     what must be played: pitch classes (any octave), or midi numbers when exact = true
//   neutral keys that are allowed but neither help nor hurt (e.g. the reference note of an interval)
//   bass    optional pitch class that must be the lowest key (chord inversions)
//   pair    the one id must be played twice, two different keys with the same pitch class (the same note in two
//           octaves, one per hand)
//   keep    keys still held from the previous step that belong to this step count as pressed (common tones of a
//           chord progression stay down; an interval is finished by adding the second note to the held first one)
//   derive  optional function(prevMidis) -> fields merged into the step when it begins. prevMidis = [the key that
//           finished the previous step]. An interval accepts its first note in any octave and derives the second
//           note from the key that was pressed. The task's steps[i] is replaced by the resolved step.
//
// Rules:
//  - Keys already held when a step starts ("ghost" keys) are ignored until released. This covers keys still held
//    from the previous task and, in a sequence, from the previous step.
//  - A key whose id is not in ids is wrong: counted, shown red while held, blocks completion while held.
//  - A step is complete when every id is covered and no wrong key is held. Covered = held now, or pressed within
//    `windowMs` of the latest press (so a quick rolled chord counts even if a finger already lifted).
//    Completion is checked on every press and release (releasing the wrong key can complete the answer).
//  - Wrong bass counts one error per attempt (until all keys are up).
//  - Echo (option echoMs, 0 = off; the song screen uses ECHO_MS): the CHORD just accepted (a step of 2+ keys) struck
//    again: two or more of its keys within windowMs of each other, before any other key of the new step and within
//    echoMs of the acceptance. The first of those keys is judged wrong when it comes (nothing tells yet); the second
//    one returns { type: 'echo', undo: first key }: that error is taken back (errs - 1, the key no longer held bad),
//    and every later key of the chord in the window is 'echo' too. The player was not sure the chord counted and played
//    it again; that is not a wrong note (plan W1-A, 2026-12-13). One key of it played again stays wrong: in a melody
//    that is a real slip (the note before instead of the next one).
//
//  - Move on (option moveOn, the song screen's Learn and Learn from memory; Viktor 2026-12-13 "ошибаешься и все оно
//    зависает и не дает дальше играть с ошибкой, убрать нахер"): a wrong key is still counted and returned as 'wrong',
//    but it also stands for the nearest note of the step not covered yet (`fill`) and never blocks while held. When every
//    note of the step is covered, by right or wrong keys, the step is over: the wrong result carries `adv` = the step /
//    done result. A key of a note just filled by a wrong key, pressed again within FIX_MS before any other key, is the
//    player fixing it: { type: 'fix' }, neither right nor wrong, and the run goes on from the next step. When the note a
//    wrong key stands for is played in the same strike after all, the wrong key stands for the nearest note still open:
//    the result says `moved` = { midi, from, to }.
//  - Left behind (moveOn; one slip must not break the run, Viktor's yes 2026-12-23): a note left out used to hold the run on
//    its chord while the player went on, and every right key after it was wrong. Keys at most SAME_MS apart, none twice,
//    are one strike. Two ways to go on, both close the steps the player has left:
//     1. leave: a key that is not in this chord but in the next one, when an earlier strike had a right key of this chord.
//        The whole strike counts in the next chord, unless one of its keys belongs to this chord only: then the key is a
//        slip inside the chord, as before.
//     2. jump: `alt` follows a second reading of the keys, one step ahead. It begins with a wrong key that belongs to the
//        next step (a step skipped, or only a slip onto that key) and with a chord struck again that is also the next
//        chord. As long as both readings hold, the run stays where it is; a key only the reading ahead can explain
//        moves the run there.
//    The key is judged in the step it belongs to, and its result carries `left` = { from, to, miss: [{ index, ids }], errs }:
//    the steps from..to-1 are closed, ids = notes nobody played, errs = the new mistakes in it: 1, or 0 when a wrong key was
//    already counted for them. A key in a chord both steps share belongs to the step that waits. For FIX_MS after a leave
//    the notes of the closed chord, played late, are 'fix'.
//
// Results of press/release: { type: 'ok'|'wrong'|'step'|'done'|'ghost'|'neutral'|'release'|'ignored'|'echo'|'fix', errs, ... }
//   wrong carries midi and id (what was pressed, for confusion stats) and reason ('note' | 'bass');
//   step carries index of the finished step (more steps follow); done means the whole task is answered.
//
// trace: every key event since startTask as [t, midi, velocity (0 = release), result type], for the attempt log.

import { pcOf } from './theory.js';

export const ECHO_MS = 1500;
export const FIX_MS = 1500;
export const SAME_MS = 150; // keys at most this far apart are one strike
export const ON_MS = 2000; // a longer wait before a key: the player looks for a key or corrects, and did not simply play on
export const REDO_MS = 5000; // a chord with a wrong or a missing key, played again to put it right, is no new mistake for this long

export function createMatcher({ windowMs = 250, echoMs = 0, moveOn = false } = {}) {
  let steps = [];
  let si = 0;
  let step = null;
  let ghost = new Set();
  let held = new Map(); // midi -> 'good' | 'bad' | 'neutral'
  let recent = []; // [{ id, midi, t }] good presses
  let errs = 0;
  let done = false;
  let bassErr = false;
  let lastGood = null;
  let trace = [];
  let filled = new Set(); // moveOn: ids of this step covered by a wrong key
  let fix = null; // moveOn: { ids, lost, t } the step before had a wrong or a missing key: its ids, and those lost to wrong keys
  let strike = []; // moveOn: [{ id, midi, t, ok }] the keys of the strike going on; ok = right in this step
  let got = new Set(); // moveOn: ids of this step played right in earlier strikes
  let slips = 0; // moveOn: wrong keys counted in this step
  let swap = null; // moveOn: { m, id } the wrong key of this strike and the note it stands for
  let slow = false; // moveOn: the player waited longer than ON_MS before this key
  let alt = null; // moveOn: { from, i, got, miss } the reading one step ahead: where it began, its step, the ids played there, a mistake not counted yet
  let echo = null; // { ids: Set of the accepted chord's ids, t: acceptance, first, ft: its first key again and when, conf }
  const MAX_TRACE = 64;
  const note = (t, m, v, r) => {
    if (trace.length < MAX_TRACE) trace.push([t, m, v, r.type]);
    return r;
  };

  const idOf = (m) => (step.exact ? m : pcOf(m));

  function begin(i, heldNow, prev = []) {
    si = i;
    let s = steps[i];
    if (s.derive) s = steps[i] = { ...s, ...s.derive(prev), derive: undefined };
    step = { ids: s.ids, exact: !!s.exact, neutral: s.neutral || [], bass: s.bass ?? null, pair: !!s.pair };
    ghost = new Set(heldNow);
    held = new Map();
    if (s.keep && i > 0) for (const m of heldNow) if (step.ids.includes(idOf(m))) { ghost.delete(m); held.set(m, 'good'); }
    recent = [];
    bassErr = false;
    filled = new Set();
    got = new Set();
    slips = 0;
    swap = null;
    for (const k of strike) k.ok = false;
  }

  function check(now) {
    if (done) return null;
    if (!moveOn) for (const kind of held.values()) if (kind === 'bad') return null;
    const live = recent.filter((r) => now - r.t <= windowMs);
    const cov = new Set([...live.map((r) => r.id), ...filled]);
    const good = live.map((r) => r.midi);
    for (const [m, kind] of held) if (kind === 'good') { cov.add(idOf(m)); good.push(m); }
    if (!step.ids.every((i) => cov.has(i))) return null;
    if (step.pair && new Set(good).size < 2) return null;
    if (step.bass !== null) {
      const low = Math.min(...good);
      if (pcOf(low) !== pcOf(step.bass)) {
        if (bassErr) return null;
        bassErr = true;
        errs++;
        return { type: 'wrong', reason: 'bass', midi: low, id: idOf(low), errs };
      }
    }
    if (si < steps.length - 1) {
      const index = si;
      const was = new Set(step.ids);
      fix = filled.size ? { ids: new Set(step.ids), lost: new Set(filled), t: now } : null;
      begin(si + 1, [...ghost, ...held.keys()], lastGood === null ? [] : [lastGood]);
      echo = echoMs > 0 && was.size > 1 ? { ids: was, t: now, first: null, ft: 0, conf: false } : null;
      // with keep, the next step can already be complete (both notes of an interval are down)
      return (steps[si].keep && check(now)) || { type: 'step', index, errs };
    }
    done = true;
    fix = null;
    return { type: 'done', errs };
  }

  // the note of the step a wrong key stands for: the nearest one in pitch not covered yet (moveOn)
  function nearestOpen(m, now) {
    const cov = new Set(filled);
    for (const r of recent) if (now - r.t <= windowMs) cov.add(r.id);
    for (const [k, kind] of held) if (kind === 'good') cov.add(idOf(k));
    const d = (i) => (step.exact ? Math.abs(i - m) : Math.min((i - pcOf(m) + 12) % 12, (pcOf(m) - i + 12) % 12));
    let best = null;
    for (const i of step.ids) if (!cov.has(i) && (best === null || d(i) < d(best))) best = i;
    return best;
  }

  // Close the steps before step `to` and judge the key there, with the keys of its strike (`using`: the ids played there).
  function goTo(to, using, miss, add, m, id, t) {
    const from = si, ids = step.ids;
    const down = new Set([...ghost, ...held.keys()]);
    const mine = strike.filter((k) => k.midi !== m && using.has(k.id) && t - k.t <= windowMs);
    errs += add;
    begin(to, [...down].filter((k) => !mine.some((x) => x.midi === k)));
    for (const x of using) if (x !== id && !mine.some((k) => k.id === x)) got.add(x);
    for (const k of mine) { k.ok = true; recent.push({ id: k.id, midi: k.midi, t: k.t }); if (down.has(k.midi)) held.set(k.midi, 'good'); }
    echo = null;
    fix = null;
    const r = right(m, id, t);
    return { r: { ...r, left: { from, to, miss: miss.filter((x) => x.ids.length), errs: add } }, ids };
  }

  const openNow = () => step.ids.filter((x) => !got.has(x) && !filled.has(x) && !strike.some((k) => k.ok && k.id === x));

  // The reading ahead takes the key: true when it still holds.
  function altTakes(id) {
    const ids = steps[alt.i].ids, next = steps[alt.i + 1];
    if (ids.includes(id) && !alt.got.has(id)) { alt.got.add(id); return true; }
    if (next && !next.derive && next.ids.includes(id) && ids.every((x) => alt.got.has(x))) { alt.i++; alt.got = new Set([id]); return true; }
    return false;
  }

  // "Left behind": the result of a key that belongs to a later step, or null when the key is judged in this one.
  function goOn(m, id, t) {
    const last = strike[strike.length - 1];
    if (last && (t - last.t > SAME_MS || strike.some((k) => k.id === id))) { for (const k of strike) if (k.ok) got.add(k.id); strike = []; swap = null; }
    strike.push({ id, midi: m, t, ok: false });
    slow = !!last && t - last.t > ON_MS;
    if (alt && (slow || !altTakes(id))) alt = null;
    const next = steps[si + 1];
    if (!next || next.derive || step.neutral.includes(id)) return null;
    if (step.ids.includes(id)) {
      // the chord is struck again and the keys are in the next one too: a new try, or the player is one step ahead
      const now = strike.map((k) => k.id);
      if (!alt && got.size && openNow().length && now.every((x) => next.ids.includes(x))) alt = { from: si, i: si + 1, got: new Set(now), miss: { index: si, ids: openNow() } };
      return null;
    }
    if (fix && fix.lost.has(id) && t - fix.t <= FIX_MS) return null; // a note just lost to a wrong key, played again: the fix comes first
    if (alt && alt.i > si && !(echo && echo.ids.has(id) && t - echo.t <= echoMs)) {
      const a = alt;
      alt = null;
      return goTo(a.i, a.got, [a.miss || { index: si, ids: a.from === si ? openNow() : [] }], a.miss && !slips ? 1 : 0, m, id, t).r;
    }
    // the first key of what could have been the last chord struck again was a plain wrong key: it stands for the one open note
    if (echo && echo.first != null && !echo.conf && next.ids.includes(id) && openNow().length === 1 && !(echo.ids.has(id) && echo.first !== m && t - echo.ft <= windowMs)) return goTo(si + 1, new Set(), [], 0, m, id, t).r;
    if (got.size && next.ids.includes(id) && strike.every((k) => !k.ok || next.ids.includes(k.id))) {
      for (const k of strike) k.ok = false;
      const open = openNow(), add = open.length && !slips ? 1 : 0;
      const { r, ids } = goTo(si + 1, new Set(strike.map((k) => k.id).filter((x) => next.ids.includes(x))), [{ index: si, ids: open }], add, m, id, t);
      alt = null;
      if (!done) fix = { ids: new Set(r.type === 'ok' ? ids : [...ids, id]), lost: new Set(), t };
      return r;
    }
    return null;
  }

  function pressInner(m, t) {
    if (!step || done) return { type: 'ignored', errs };
    if (ghost.has(m)) return { type: 'ghost', errs };
    const id = idOf(m);
    if (moveOn) { const on = goOn(m, id, t); if (on) return on; }
    if (fix) {
      const f = fix;
      fix = null; // any other key ends the window
      const inTime = f.lost.has(id) && t - f.t <= FIX_MS, again = f.ids.size > 1 && f.ids.has(id) && t - f.t <= REDO_MS;
      if ((inTime || again) && !step.ids.includes(id) && !step.neutral.includes(id)) { held.set(m, 'neutral'); if (f.ids.size > 1) fix = f; return { type: 'fix', midi: m, errs }; }
    }
    let cand = false; // the first key of a possible echo: judged wrong, but it fills nothing until it is known
    if (echo) {
      const e = echo;
      if (e.ids.has(id) && !step.ids.includes(id) && !step.neutral.includes(id) && t - e.t <= echoMs) {
        if (e.conf) return { type: 'echo', midi: m, errs };
        if (e.first != null && e.first !== m && t - e.ft <= windowMs) {
          e.conf = true;
          errs--;
          slips = Math.max(0, slips - 1);
          if (alt && !alt.miss) alt.miss = { index: si, ids: step.ids.slice() }; // that wrong key was the mistake of the reading ahead
          held.delete(e.first);
          return { type: 'echo', midi: m, undo: e.first, errs };
        }
        if (e.first == null) { e.first = m; e.ft = t; cand = true; } // judged wrong below; the window stays open for a second key
        else echo = null;
      } else echo = null; // any other key of the new step ends the echo window, whatever it is
    }
    if (step.neutral.includes(id) && !step.ids.includes(id)) {
      held.set(m, 'neutral');
      return { type: 'neutral', errs };
    }
    if (!step.ids.includes(id)) {
      held.set(m, 'bad');
      errs++;
      slips++;
      const r = { type: 'wrong', reason: 'note', midi: m, id, errs };
      const next = steps[si + 1];
      if (moveOn && !alt && !slow && next && !next.derive && next.ids.includes(id)) alt = { from: si, i: si + 1, got: new Set(strike.map((k) => k.id).filter((x) => next.ids.includes(x))), miss: null };
      if (moveOn && !cand) {
        const fill = nearestOpen(m, t);
        if (fill != null) { filled.add(fill); swap = { m, id: fill }; r.fill = fill; const adv = check(t); if (adv && (adv.type === 'step' || adv.type === 'done')) r.adv = adv; }
      }
      return r;
    }
    return right(m, id, t);
  }

  function right(m, id, t) {
    held.set(m, 'good');
    lastGood = m;
    recent = recent.filter((r) => t - r.t <= windowMs);
    recent.push({ id, midi: m, t });
    if (!moveOn) return check(t) || { type: 'ok', midi: m, errs };
    const k = strike[strike.length - 1];
    if (k) k.ok = true;
    let moved = null;
    if (swap && swap.id === id) {
      const to = nearestOpen(swap.m, t);
      if (to != null) { filled.delete(id); filled.add(to); moved = { midi: swap.m, from: id, to }; }
      swap = null;
    }
    const r = check(t) || { type: 'ok', midi: m, errs };
    return moved ? { ...r, moved } : r;
  }

  function releaseInner(m, t) {
    if (ghost.delete(m)) return { type: 'ghost', errs };
    if (!step || done || !held.has(m)) return { type: 'ignored', errs };
    held.delete(m);
    if (!held.size) bassErr = false;
    return check(t) || { type: 'release', errs };
  }

  const api = {
    // Start a whole task (all its steps). heldNow = keys held right now; they become ghosts.
    startTask(task, heldNow = [], windowOverride) {
      if (windowOverride) windowMs = windowOverride;
      steps = task.steps;
      lastGood = null;
      errs = 0;
      trace = [];
      echo = null;
      fix = null;
      done = false;
      strike = [];
      slow = false;
      alt = null;
      begin(0, heldNow);
    },
    // Start a single step (same as a task with one step).
    start(s, heldNow = [], windowOverride) {
      api.startTask({ steps: [s] }, heldNow, windowOverride);
    },
    press(m, t, vel = 64) {
      return note(t, m, vel || 1, pressInner(m, t));
    },
    release(m, t) {
      return note(t, m, 0, releaseInner(m, t));
    },
    // Display state per held key: 'ok' | 'bad' (ghost and neutral keys are not painted).
    view() {
      const o = {};
      for (const [m, kind] of held) if (kind !== 'neutral') o[m] = kind === 'good' ? 'ok' : 'bad';
      return o;
    },
    get errs() { return errs; },
    get done() { return done; },
    get stepIndex() { return si; },
    get step() { return steps[si]; },
    get trace() { return trace; },
  };
  return api;
}
