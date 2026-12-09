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
//
// Results of press/release: { type: 'ok'|'wrong'|'step'|'done'|'ghost'|'neutral'|'release'|'ignored', errs, ... }
//   wrong carries midi and id (what was pressed, for confusion stats) and reason ('note' | 'bass');
//   step carries index of the finished step (more steps follow); done means the whole task is answered.
//
// trace: every key event since startTask as [t, midi, velocity (0 = release), result type], for the attempt log.

import { pcOf } from './theory.js';

export function createMatcher({ windowMs = 250 } = {}) {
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
  }

  function check(now) {
    if (done) return null;
    for (const kind of held.values()) if (kind === 'bad') return null;
    const live = recent.filter((r) => now - r.t <= windowMs);
    const cov = new Set(live.map((r) => r.id));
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
      begin(si + 1, [...ghost, ...held.keys()], lastGood === null ? [] : [lastGood]);
      // with keep, the next step can already be complete (both notes of an interval are down)
      return (steps[si].keep && check(now)) || { type: 'step', index, errs };
    }
    done = true;
    return { type: 'done', errs };
  }

  function pressInner(m, t) {
    if (!step || done) return { type: 'ignored', errs };
    if (ghost.has(m)) return { type: 'ghost', errs };
    const id = idOf(m);
    if (step.neutral.includes(id) && !step.ids.includes(id)) {
      held.set(m, 'neutral');
      return { type: 'neutral', errs };
    }
    if (!step.ids.includes(id)) {
      held.set(m, 'bad');
      errs++;
      return { type: 'wrong', reason: 'note', midi: m, id, errs };
    }
    held.set(m, 'good');
    lastGood = m;
    recent = recent.filter((r) => t - r.t <= windowMs);
    recent.push({ id, midi: m, t });
    return check(t) || { type: 'ok', midi: m, errs };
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
      done = false;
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
