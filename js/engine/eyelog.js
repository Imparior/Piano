// The eye button's hint log (0.44.0, plan "Practice upgrade" thread B). Pure: no DOM, no clock.
// A hold of the eye (letters shown while a button is held) is one row of the run:
//   [ms, heldMs, bar, beat, step, [expected midis], hands]
//   ms     start of the hold on the run's zero: the same zero as the key rows (first key of a Learn run, first beat of a
//          timed run, the Rhythm / Performance delay already taken off); negative = held before the first key
//   bar    0-based bar of the expected step;  beat  1-based beat in that bar (1 = bar start, may be fractional)
//   step   index in the run's steps (E.steps of the range) of the step expected when the hold began
// A hold is information, not a mistake: it is never an error and never sets a run's `hint`.
// Runs from before 0.44.0 carry no `names` and no `hints`: unknown. Runs since carry names 'hold' and hints [] (none) or rows.

// The step expected at beat `beat` of a timed run: the first step not more than a quarter beat behind it.
export function stepAtBeat(steps, beat) {
  if (!steps.length) return -1;
  const i = steps.findIndex((x) => x.t + 0.25 >= beat);
  return i < 0 ? steps.length - 1 : i;
}

// The state of a run when a hold begins. steps = E.steps(...), idx = the step expected now, bars = E.bars(song).
export function holdStart(steps, idx, bars, at, hands) {
  if (!steps.length) return null;
  const i = Math.max(0, Math.min(idx, steps.length - 1)), st = steps[i];
  let b = bars.findIndex((q) => st.t < q.t + q.len - 1e-6);
  if (b < 0) b = bars.length - 1;
  return { at, bar: b, beat: Math.round((st.t - bars[b].t + 1) * 100) / 100, step: i, exp: [...new Set(st.notes.map((n) => n.m))].sort((a, c) => a - c), hands };
}

// Rows for the run record. holds = [{ at, dur, bar, beat, step, exp, hands }] (clock ms), zero = the run's zero on that clock,
// shift = the delay taken off the keys of a timed run (the same shift the key rows had).
export function holdRows(holds, zero, shift = 0) {
  return (holds || []).map((r) => [Math.round(r.at - shift - (zero || r.at)), Math.round(r.dur), r.bar, r.beat, r.step, r.exp.slice(), r.hands]);
}
