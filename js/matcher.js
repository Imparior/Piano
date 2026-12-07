// One generic answer matcher for every trainer. Pure logic, no DOM, no clock: callers pass timestamps (ms).
//
// A step describes one expected answer:
//   { ids: [..], exact: false, neutral: [..] }
//   ids     what must be played; pitch classes, or midi numbers when exact = true (any octave otherwise)
//   neutral keys that are allowed but neither help nor hurt (e.g. the reference note of an interval)
//
// Rules:
//  - Keys already held when the step starts ("ghost" keys) are ignored until released.
//  - A key whose id is not in ids is wrong: counted once, shown red while held, blocks completion while held.
//  - The answer is complete when every id is covered and no wrong key is held. Covered = held now OR pressed
//    within `windowMs` of the latest press, so a chord does not need to be held all at once or pressed together.

export function createMatcher({ windowMs = 250 } = {}) {
  let step = null;
  let ghost = new Set();
  let held = new Map(); // midi -> 'good' | 'bad' | 'neutral'
  let recent = []; // [{ id, t }] good presses
  let errs = 0;
  let done = false;

  const idOf = (m) => (step.exact ? m : ((m % 12) + 12) % 12);

  function covered(now) {
    const cov = new Set();
    for (const [m, kind] of held) if (kind === 'good') cov.add(idOf(m));
    for (const r of recent) if (now - r.t <= windowMs) cov.add(r.id);
    return cov;
  }

  function check(now) {
    if (done) return false;
    for (const kind of held.values()) if (kind === 'bad') return false;
    const cov = covered(now);
    if (step.ids.every((i) => cov.has(i))) {
      done = true;
      return true;
    }
    return false;
  }

  return {
    start(s, heldNow = [], windowOverride) {
      step = { ids: s.ids, exact: !!s.exact, neutral: s.neutral || [] };
      if (windowOverride) windowMs = windowOverride;
      ghost = new Set(heldNow);
      held = new Map();
      recent = [];
      errs = 0;
      done = false;
    },
    press(m, t) {
      if (!step || done) return { type: 'ignored' };
      if (ghost.has(m)) return { type: 'ghost' };
      const id = idOf(m);
      if (step.neutral.includes(id) && !step.ids.includes(id)) {
        held.set(m, 'neutral');
        return { type: 'neutral' };
      }
      if (!step.ids.includes(id)) {
        held.set(m, 'bad');
        errs++;
        return { type: 'wrong', midi: m, errs };
      }
      held.set(m, 'good');
      recent = recent.filter((r) => t - r.t <= windowMs);
      recent.push({ id, t });
      return check(t) ? { type: 'done', errs } : { type: 'ok', midi: m, errs };
    },
    release(m, t) {
      if (ghost.delete(m)) return { type: 'ghost' };
      if (!step || !held.has(m)) return { type: 'ignored' };
      held.delete(m);
      return check(t) ? { type: 'done', errs } : { type: 'release', errs };
    },
    // Display state per held key: 'ok' | 'bad' (ghost and neutral keys are not painted).
    view() {
      const o = {};
      for (const [m, kind] of held) if (kind !== 'neutral') o[m] = kind === 'good' ? 'ok' : 'bad';
      return o;
    },
    get errs() { return errs; },
    get done() { return done; },
  };
}
