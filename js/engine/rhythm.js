// Song rhythm check for step mode: held notes and rests. Pure: no DOM, no clock (callers pass ms timestamps).
//
// Step mode waits for you, so there is no fixed schedule. Two things are still checked, relative to the tempo:
//  - Hold: a note of one beat or longer must stay down for `hold` (default 70 %) of its written length at the
//    chosen tempo: need = hold x beats x ms per beat. A dotted half (3 beats) at 72 bpm needs 1.75 s, at 30 bpm 4.2 s;
//    a quarter needs 0.58 s and 1.4 s. Playing on into the next notes does not shorten it (0.2.1 did, so long notes
//    were "held" as soon as the next bar was reached, whatever their length and tempo).
//    Released earlier = a mistake ({ type: 'hold' }).
//  - Rest: a gap of one beat or more before a step (a rest, or a long note before it) must not be rushed:
//    the step may not come sooner than `early` (default 60 %) of the written gap after the previous step.
//    Playing later is fine, because the next note waits for you ({ type: 'early' }).
// One rush is one mistake: a rushed step and a note it cut short are counted once.
// The tempo can change while notes are pending (setBeatMs): their need follows it.
// A key that is still down from the previous step is a ghost for the matcher, so a long note cannot count twice;
// the same pitch has to be released and pressed again.

const EPS = 1 / 48;
export const RHYTHM_DEFAULTS = { hold: 0.7, early: 0.6, minBeats: 1 };

export function createRhythm({ beatMs, hold = RHYTHM_DEFAULTS.hold, early = RHYTHM_DEFAULTS.early, minBeats = RHYTHM_DEFAULTS.minBeats } = {}) {
  let pend = new Map(); // midi -> { m, h, d, tOn, need, beat (start), ok, rushed }
  let prev = null; // { t (ms), beat }
  let holdSincePrev = false; // a hold mistake happened since the previous step
  const issues = [];

  const needMs = (d) => Math.round(d * beatMs * hold);

  const self = {
    issues,
    get beatMs() { return beatMs; },
    needMs,
    pending: () => [...pend.values()],
    // Tempo changed: notes still down now need hold x their length at the new tempo.
    setBeatMs(ms) {
      if (!(ms > 0)) return;
      beatMs = ms;
      for (const p of pend.values()) if (!p.ok) p.need = needMs(p.d);
    },
    // A step was completed at time `t` (ms). on: Map midi -> press ms; down: set of midi still held now;
    // off: Map midi -> release ms for keys already up. Returns the new issues.
    step(step, t, on, down, off = new Map()) {
      const out = [];
      if (prev && step.t - prev.beat >= minBeats - EPS) {
        const want = (step.t - prev.beat) * beatMs * early;
        if (t - prev.t < want) {
          // the same rush as a note just let go too early: already counted
          if (!holdSincePrev) out.push({ type: 'early', m: step.ids[0], ids: step.ids, beat: step.t, ms: Math.round(t - prev.t), need: Math.round(want) });
          for (const p of pend.values()) if (!p.ok && p.beat + p.d <= step.t + EPS) p.rushed = true;
        }
      }
      prev = { t, beat: step.t };
      holdSincePrev = false;
      for (const n of step.notes) {
        if (n.d < minBeats - EPS) continue;
        const tOn = on.has(n.m) ? on.get(n.m) : t;
        const p = { m: n.m, h: n.h, d: n.d, tOn, need: needMs(n.d), beat: n.t, ok: false, rushed: false };
        if (!down.has(n.m)) { // already released before the step completed
          const held = (off.get(n.m) ?? t) - tOn;
          if (held < p.need) { out.push({ type: 'hold', m: n.m, beat: n.t, ms: Math.round(held), need: p.need }); holdSincePrev = true; }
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
      if (p.rushed) return null; // its step was already counted as rushed
      const is = { type: 'hold', m, beat: p.beat, ms: Math.round(held), need: p.need };
      holdSincePrev = true;
      issues.push(is);
      return is;
    },
    // Mark notes that have been held long enough; returns [{ m, h, frac, ms, need, ok }] for every pending note,
    // for the hold cue.
    tick(t) {
      const out = [];
      for (const p of pend.values()) {
        const ms = Math.max(0, t - p.tOn);
        if (ms >= p.need) p.ok = true;
        out.push({ m: p.m, h: p.h, frac: p.ok ? 1 : p.need ? ms / p.need : 1, ms: Math.round(ms), need: p.need, ok: p.ok });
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
    reset() { pend = new Map(); prev = null; holdSincePrev = false; issues.length = 0; },
  };
  return self;
}
