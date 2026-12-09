// Song rhythm check for step mode: held notes and rests. Pure: no DOM, no clock (callers pass ms timestamps).
//
// Step mode waits for you, so there is no fixed schedule. Two things are still checked, relative to the tempo:
//  - Hold: a note of one beat or longer must be held for `hold` (default 70 %) of its length at the chosen tempo,
//    OR until you have played the step where that note ends in the music (so you may play slowly while holding).
//    Released earlier = a mistake ({ type: 'hold' }).
//  - Rest: a gap of one beat or more before a step (a rest, or a long note before it) must not be rushed:
//    the step may not come sooner than `early` (default 60 %) of the written gap after the previous step.
//    Playing later is fine, because the next note waits for you ({ type: 'early' }).
// A key that is still down from the previous step is a ghost for the matcher, so a long note cannot count twice;
// the same pitch has to be released and pressed again.

const EPS = 1 / 48;
export const RHYTHM_DEFAULTS = { hold: 0.7, early: 0.6, minBeats: 1 };

export function createRhythm({ beatMs, hold = RHYTHM_DEFAULTS.hold, early = RHYTHM_DEFAULTS.early, minBeats = RHYTHM_DEFAULTS.minBeats } = {}) {
  let pend = new Map(); // midi -> { m, tOn, need, end (beat), beat (start), ok }
  let prev = null; // { t (ms), beat }
  const issues = [];

  const needMs = (d) => Math.round(d * beatMs * hold);

  return {
    issues,
    pending: () => [...pend.values()],
    // A step was completed at time `t` (ms). on: Map midi -> press ms; down: set of midi still held now;
    // off: Map midi -> release ms for keys already up. Returns the new issues.
    step(step, t, on, down, off = new Map()) {
      const out = [];
      if (prev && step.t - prev.beat >= minBeats - EPS) {
        const want = (step.t - prev.beat) * beatMs * early;
        if (t - prev.t < want) out.push({ type: 'early', beat: step.t, ms: Math.round(t - prev.t), need: Math.round(want) });
      }
      prev = { t, beat: step.t };
      for (const p of pend.values()) if (p.end <= step.t + EPS) p.ok = true; // music has reached the end of that note
      for (const n of step.notes) {
        if (n.d < minBeats - EPS) continue;
        const tOn = on.has(n.m) ? on.get(n.m) : t;
        const p = { m: n.m, tOn, need: needMs(n.d), end: n.t + n.d, beat: n.t, ok: false };
        if (!down.has(n.m)) { // already released before the step completed
          const held = (off.get(n.m) ?? t) - tOn;
          if (held < p.need) out.push({ type: 'hold', m: n.m, beat: n.t, ms: Math.round(held), need: p.need });
          continue;
        }
        pend.set(n.m, p);
      }
      issues.push(...out);
      return out;
    },
    // Key released at t. Returns an issue if a pending note was let go too early.
    release(m, t) {
      const p = pend.get(m);
      if (!p) return null;
      pend.delete(m);
      const held = t - p.tOn;
      if (p.ok || held >= p.need) return null;
      const is = { type: 'hold', m, beat: p.beat, ms: Math.round(held), need: p.need };
      issues.push(is);
      return is;
    },
    // Mark notes that have been held long enough; returns [{ m, frac }] of what is still pending, for a progress cue.
    tick(t) {
      const out = [];
      for (const p of pend.values()) {
        const frac = p.need ? Math.min(1, (t - p.tOn) / p.need) : 1;
        if (frac >= 1) p.ok = true;
        out.push({ m: p.m, frac: p.ok ? 1 : frac, ok: p.ok });
      }
      return out;
    },
    // True while some note still needs to be held (the run cannot be finished yet).
    waiting: () => [...pend.values()].some((p) => !p.ok),
    // Time (ms) when the last waiting note is long enough, or null.
    readyAt: () => {
      const w = [...pend.values()].filter((p) => !p.ok);
      return w.length ? Math.max(...w.map((p) => p.tOn + p.need)) : null;
    },
    reset() { pend = new Map(); prev = null; issues.length = 0; },
  };
}
