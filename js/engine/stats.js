// Full statistics for analysis (by a person or an AI): the raw attempt log plus per-item stats, rounds,
// the engine's current rules and the user's settings, with a plain description of every field.
// UI flow per answered task:  logAttempt(data, attemptEntry({ task, res, trace: matcher.trace, shownAt, now }))
// Export button:              fullStatsJSON(data, { settings, version, now })  -> text to copy or download.

import { FAST_MS, MAX_OPEN, DUE_DAYS, weight, mastery, median } from './adaptive.js';
import { itemLabel, kindOf, RANGE } from './tasks.js';
import { MAX_LOG, SCHEMA } from './store.js';

const MAX_KEYS = 40;

// One raw attempt. task from makeTask; res = { ms, errs, hints, skipped, wrong } (same object as for recordAnswer);
// trace = matcher.trace ([t, midi, vel, result]); shownAt = time the task appeared, same clock as trace.
export function attemptEntry({ task, res, trace = [], shownAt = 0, now = Date.now(), mode = null }) {
  const clean = !res.skipped && !res.errs && !res.hints;
  return {
    t: now,
    kind: task.kind,
    key: task.key,
    mode,
    exp: task.steps.map((s) => s.ids),
    exact: task.steps.some((s) => s.exact) ? 1 : 0,
    ms: Math.round(res.ms || 0),
    errs: res.errs || 0,
    hints: res.hints || 0,
    skip: res.skipped ? 1 : 0,
    first: clean ? 1 : 0,
    wrong: res.wrong || [],
    keys: trace.slice(0, MAX_KEYS).map(([t, m, v, r]) => [Math.round(t - shownAt), m, v, r]),
  };
}

const FIELDS = {
  about: 'Piano trainer progress for one browser. Times are ms; timestamps are ms since 1970 (UTC). ' +
    'MIDI 60 = C4. Pitch class (pc) 0..11, 0 = C. Item keys: note:<pc>, int:<+|-><semitones>, chord:<type>:<root>[:<inversion>].',
  engine: 'Rules that decide what is shown next. box = Leitner level 0..4: a clean answer faster than fastMs moves up, ' +
    'an error or skip moves down. Due days per box: item is due again after that many days. maxOpen = unsettled items ' +
    '(box < 2) allowed in rotation; new items unlock in teaching order when fewer are open. chordWindowMs = presses ' +
    'that close together count as one chord.',
  items: 'Per item: n attempts, first = clean first-try answers (no errors, no hints), err = wrong presses, hints, ' +
    'streak, avg = smoothed answer time, last = last practice, box, conf = {wrong id: count} what was pressed instead ' +
    '(decays with clean answers). Derived: label, mastery 0 new/1 weak/2 learning/3 solid, weight = current pick weight, accuracy.',
  rounds: 'Finished rounds: t, kind, n tasks, ok first-try, med = median answer time.',
  log: 'Every answered task, oldest first (newest ' + MAX_LOG + ' kept): t, kind, key, mode (continue/practice/weak), ' +
    'exp = expected ids per step (pitch classes, or midi when exact = 1), ms answer time, errs, hints, skip, ' +
    'first = clean first try, wrong = ids pressed instead, keys = key events [ms since task shown, midi, velocity (0 = release), ' +
    'result: ok/wrong/step/done/ghost (held from before, ignored)/neutral/release/ignored].',
  summary: 'Per trainer: attempts, first-try accuracy, median time, median time of first-try answers, errors per attempt.',
};

function summarize(log) {
  const out = {};
  for (const a of log) (out[a.kind] || (out[a.kind] = [])).push(a);
  for (const k in out) {
    const as = out[k];
    const firsts = as.filter((a) => a.first);
    out[k] = {
      attempts: as.length,
      accuracy: +(firsts.length / as.length).toFixed(3),
      medianMs: median(as.filter((a) => !a.skip).map((a) => a.ms)),
      medianFirstMs: median(firsts.map((a) => a.ms)),
      errsPerAttempt: +(as.reduce((s, a) => s + a.errs, 0) / as.length).toFixed(3),
    };
  }
  return out;
}

// Everything in one object. settings = the UI's settings object (names, round length, chord window...).
export function fullStats(data, { settings = {}, version = null, now = Date.now(), chordWindowMs = 250 } = {}) {
  const items = {};
  for (const [k, s] of Object.entries(data.items)) {
    items[k] = {
      label: itemLabel(k, 'both'), kind: kindOf(k), ...s,
      accuracy: s.n ? +(s.first / s.n).toFixed(3) : null,
      mastery: mastery(s), weight: +weight(s, now).toFixed(2),
    };
  }
  const log = data.log || [];
  return {
    format: 'piano-full-stats', v: SCHEMA, version, exportedAt: now, // v: this file also works as a backup for Restore
    fields: FIELDS,
    engine: { fastMs: FAST_MS, dueDays: DUE_DAYS, maxOpen: MAX_OPEN, chordWindowMs, taskRange: RANGE },
    settings,
    summary: summarize(log),
    items,
    rounds: data.rounds || [],
    log,
  };
}

export const fullStatsJSON = (data, opts) => JSON.stringify(fullStats(data, opts), null, 1);
