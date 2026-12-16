// Full statistics for analysis (by a person or an AI): the raw attempt log plus per-item stats, rounds,
// the engine's current rules and the user's settings, with a plain description of every field.
// UI flow per answered task:  logAttempt(data, attemptEntry({ task, res, trace: matcher.trace, shownAt, now }))
// Export button:              fullStatsJSON(data, { settings, version, now })  -> text to copy or download.

import { FAST_MS, MAX_OPEN, DUE_DAYS, PROMOTE_GAP, CHORD_SPAN_MS, weight, mastery, median } from './adaptive.js';
import { practiceReport, SESSION_GAP, PIANO_GAP, ACTIVE_GAP } from './session.js';
import { itemLabel, kindOf, RANGE } from './tasks.js';
import { MAX_LOG, SCHEMA } from './store.js';

const MAX_KEYS = 40;

// One raw attempt. task from makeTask; res = { ms, errs, hints, skipped, wrong } (same object as for recordAnswer);
// trace = matcher.trace ([t, midi, vel, result]); shownAt = time the task appeared, same clock as trace.
// Timing of the keys that made the answer, from the matcher trace: t1 = ms from the task appearing to the first
// right key; gaps = ms between the right keys of the last step in the order they were pressed (a chord pressed in
// one move has gaps of a few ms, a chord built key by key has gaps of seconds); span = their sum.
export function answerTiming(trace = [], shownAt = 0, size = 1) {
  const good = trace.filter(([, , v, r]) => v > 0 && (r === 'ok' || r === 'step' || r === 'done'));
  if (!good.length) return { t1: null, gaps: [], span: 0 };
  const last = good.slice(-Math.max(1, size));
  const gaps = last.slice(1).map((e, i) => Math.round(e[0] - last[i][0]));
  return { t1: Math.round(good[0][0] - shownAt), gaps, span: gaps.reduce((a, b) => a + b, 0) };
}

export function attemptEntry({ task, res, trace = [], shownAt = 0, now = Date.now(), mode = null }) {
  const clean = !res.skipped && !res.errs && !res.hints;
  const tm = answerTiming(trace, shownAt, task.steps[task.steps.length - 1].ids.length);
  return {
    t: now,
    kind: task.kind,
    key: task.key,
    ...(task.rep ? { rep: task.rep } : {}),
    mode,
    exp: task.steps.map((s) => s.ids),
    exact: task.steps.some((s) => s.exact) ? 1 : 0,
    ms: Math.round(res.ms || 0),
    errs: res.errs || 0,
    hints: res.hints || 0,
    listens: res.listens || 0,
    again: res.again ? 1 : 0,
    ...(res.dep && res.dep.length ? { dep: [...res.dep] } : {}),
    t1: tm.t1,
    ...(task.kind === 'chord' ? { gaps: tm.gaps } : {}),
    skip: res.skipped ? 1 : 0,
    first: clean ? 1 : 0,
    wrong: res.wrong || [],
    keys: trace.slice(0, MAX_KEYS).map(([t, m, v, r]) => [Math.round(t - shownAt), m, v, r]),
  };
}

const FIELDS = {
  about: 'Piano trainer progress for one browser. Times are ms; timestamps are ms since 1970 (UTC). ' +
    'MIDI 60 = C4. Pitch class (pc) 0..11, 0 = C. Item keys: note:<pc>, pitch:<midi> (exact octave), staff:<midi> (read from the staff; answered on the piano or with letter buttons), hands:<pc> (the same note in two octaves at once, one per hand), ' +
    'int:<+|-><semitones>, chord:<type>:<root>[:<inversion>], prog:<key> (I-IV-I-V7-I).',
  engine: 'Rules that decide what is shown next. box = Leitner level 0..4: a clean answer faster than fastMs moves up, ' +
    'an error or skip moves down. Due days per box: item is due again after that many days. maxOpen = unsettled items ' +
    '(box < 2) allowed in rotation; new items unlock in teaching order when fewer are open. chordWindowMs = presses ' +
    'that close together count as one chord. promoteGapMs[box] = time since the last move up before an item may enter that box ' +
    '(box 3 needs a later session, box 4 three more days). chordSpanMs: a chord whose tones took longer than this from first to ' +
    'last is counted as correct but does not move up (still searching key by key). Since schema 2 (0.16.0) only an independent clean answer ' +
    '(no dep, see log) moves an item up; any error or skip still moves it down; mastery and the accuracy part of weight use ind (independent attempts).',
  items: 'Per item: ind = { n, first, last } independent attempts only (no dep): n, clean first tries, last time; this is the honest number. ' +
    'Legacy, every attempt counted (retries after a mistake, repeats of the same task, hinted and teaching tasks included): n attempts, ' +
    'first = clean first-try answers (no errors, no hints), err = wrong presses, hints, streak, avg = smoothed answer time (all answers). ' +
    'last = last practice, box (boxes reached before schema 2 may come from dependent repeats: legacy), conf = {wrong id: count} what was pressed instead ' +
    '(decays with clean answers). Derived: label, mastery 0 new/1 weak/2 learning/3 solid (from ind), weight = current pick weight, ' +
    'accuracy = legacy first/n, indAccuracy = ind.first/ind.n (null = no independent attempt yet). ' +
    'Schema 2 migration filled ind by replaying the log of that time (data.mig).',
  rounds: 'Finished rounds: t, kind, n tasks, ok first-try, med = median answer time (n and ok leave out tasks that came back after a mistake); ' +
    'ni, oki (0.16.0) = the same for independent tasks only (no dep).',
  log: 'Every answered task, oldest first (newest ' + MAX_LOG + ' kept): t, kind, key, mode (practice/weak/mix/again/session/read/feel; feel = By feel, notes on a beat: bpm, step (0-based), late = 1 when the beat ran out, ms = beat length then; read = answered with the letter buttons on the phone, no piano: keys is empty and wrong holds the nearest key of the wrong letter), ' +
    'exp = expected ids per step (pitch classes, or midi when exact = 1), ms answer time, errs, hints, skip, ' +
    'listens = taps on Listen (each use also counts as one hint), again = 1 when the task came back after a mistake, ' +
    'dep = why the attempt is dependent (absent = independent): again (came back after a mistake or skip), same (same item as the previous task of the round), ' +
    'hint (a hint or Listen before any wrong key), teach (New block of a lesson, or a round of fewer than 3 different items), explain ("? I don\'t understand" was opened on this task: it also sets u = 1); entries before schema 2 got dep from a replay ' +
    '(same = previous entry of the same mode had the same key within 30 min; teach = a stretch of one mode with pauses under 3 min holding fewer than 3 different keys; their mig = 1), ' +
    'u = 1 when "? I don\'t understand" was opened on the task (a task not understood, not a wrong answer), cause = why the last wrong key was wrong on an interval / Build a chord task: letters (wrong number of letters), sign (right letters, one semitone off: major / minor), direction (below instead of above), black (a black key where white was asked), other, ' +
    't1 = ms to the first right key, gaps (chords) = ms between the right keys of the answer in press order, ' +
    'first = clean first try, wrong = ids pressed instead, keys = key events [ms since task shown, midi, velocity (0 = release), ' +
    'result: ok/wrong/step/done/ghost (held from before, ignored)/neutral/release/ignored].',
  summary: 'Per trainer: attempts, first-try accuracy (legacy, all attempts), median time, median time of first-try answers, errors per attempt, ' +
    'independent = attempts without dep, indAccuracy = first-try share of those. drill (Rhythm patterns, Shifts, chord changes; one log entry per ' +
    'finished run or round) is counted its own way: runs, counted = runs without dep (a warm-up round of the chord changes has dep easy, 0.22.4), units = notes / moves / changes in them, ok = those on the beat or landed, share = ok / units, passed = runs with pass.',
  sessions: 'Practice sessions, oldest first: a = start, b = last activity, ms = active time (since 0.35.0 only the time between two inputs of his, keys or taps, at most ' + ACTIVE_GAP / 1000 + ' s apart, and not across the app being in the background (w = 1 marks that); answers and runs a drill records on its own add no time; before 0.35.0 every pause up to ' + SESSION_GAP / 60000 +
    ' min counted and any activity moved the clock; a pause over ' + SESSION_GAP / 60000 + ' min starts a new session), keys = key presses, tasks = answered trainer tasks, runs = finished song runs, ' +
    'dev = { w, h viewport px, land = landscape, os, app = installed app }, in = MIDI input name, lag = delay of MIDI events ' +
    '(time received minus the event timestamp, ms): n events, sum, max, off = events whose timestamp was on another clock. ' +
    'est: 1 = estimated afterwards from the saved answers, rounds, lessons and song runs of the time before sessions were measured (0.10.1): ' +
    'keys and dev are empty there, ms is the time from the first to the last activity of a stretch with pauses under 2 min. ' +
    'Since 0.25.0: pk = keys from the real piano (MIDI), pms = piano time (part of ms: time between two piano keys at most ' + PIANO_GAP / 1000 + ' s apart), ' +
    'pt = last piano key; app-only time = ms - pms (taps, letter buttons, on-screen keys, reading). Sessions without pms (before 0.25.0) and estimated ones count as piano time in days and time (Viktor 2026-12-12); they are stored unchanged.',
  feel: 'By feel ladder per Keys setting (White, All): open = steps open (1..7), steps[i] (0-based) = { bpm = tempo of the next round, n = rounds played, hist = median answer ms of the last rounds, newest last }. Tempo rule since 0.21.0: at most 1 miss and median answer under 60 % of the beat +10 bpm, under 80 % +5, 2-3 misses or slower = same, 4+ misses -5 (never below 30); a round with at most 1 miss at 40 bpm or faster on the newest step opens the next step (0.14.0-0.20.0: +5 bpm after at most 1 miss, a clean round at 40 bpm opened the next step). Moves (0.24.0, By feel › Task Moves) is a third ladder, feel.Moves = { open 1..5, steps }: steps C4–C5, + thirds C4–G5, up to a fifth C4–C6, left hand C2–B3, groups of four; same tempo rule; each finished round adds a log entry kind drill, key moves:step|skip|wide|groups, mode moves, step, bpm, n (notes or groups asked the first time), ok, miss, med. Chords by feel (0.24.0, Chords › By feel): harmony.feel = { open 1..4, steps } (left hand octave 3, right hand octave 4, left hand octaves 2-3, + G7 Dm Em), a chord every 2 beats, log entry kind drill, key chfeel:<step>, mode chfeel.',
  pat: 'Rhythm patterns (0.21.0), per pattern id (Basics: quarters, halves, rests, eighths, three, dotq, sync; Shchedryk: <song>:<rhythm>; Random: rnd:<hash>): { bpm = tempo of the next run, n = runs, pass = passes in a row at bpm, best = top passed bpm, last = { t, pass, on, total } }. A run is 6 bars; with Drops out the click is silent in bars 3-4. Pass = at most 1 missed note (until 0.22.5: none), at most 1 extra, at least 85 % on the beat; two passes in a row = +10 % tempo. Each finished run is also a log entry kind drill, key pat:<id>, mode pattern, bpm, n, ok (on the beat), tags, pass, miss, extra, pace, drop.',
  shift: 'Shifts ladder (0.21.0, Notes mode): open = steps open (1..5), steps[i] = { bpm, n, hist = median move ms }. A move every 2 beats; a landing = all keys of the target within 250 ms; partial landing = miss. Same tempo rule as By feel (share of the move time). Each complete round is a log entry kind drill, key shift:<step key>, mode shift, bpm, n moves, ok, miss.',
  readp: 'Read notes on the piano (0.21.0): open = steps open (1..4: landmarks one note, 2-note phrases, 3-4 note phrases, melodies you know), steps[i] = { n = rounds, best = best share first try, hist }. A round with 9 of 10 phrases right first try opens the next step. Each phrase is a log entry mode readplay, kind note (one note, key staff:<midi>) or phrase (key phrase:<a-b-c> or phrase:<song>:<bar>), per = ms per note, first = right first try. Rounds kind readp; the 1 min check of Notes Classic is a round kind check with log mode check.',
  lessons: 'Lessons taken, oldest first: t, n = lesson number, course = 1 (the 24 numbered lessons), min = planned minutes, extra = second lesson of the day without new material ' +
    '(only records before 0.16.0: the Extra lesson is gone, every lesson has its New block and can pass), ' +
    'passed = the new material went well and the next lesson opened, ms = time spent, blocks = [{ id: warm|review|new|weak|song|play, key (weak spot id), text, ' +
    'res: tasks { n, ok, rate, by: { chordKey: { n, ok } } for a chord drill } or runs { runs, clean, even, tempo } }]. ' +
    'course = 2 (0.17.0): a session built by the skill map, n = 0, min = planned minutes, ms = time in the blocks, end, done (false = ended early), reached = blocks started, titles, ' +
    'blocks = [{ id: cold (first tries of the day) | tech | piece | free (play through without hints), track, skill, src, skills (cold), song, mode n|c|r|p, range, hands, text = the why-line, min, ms, ' +
    'n, ok = independent tasks and first-try right ones, or finished runs and clean ones, u (0.22.0, only when not tasks) = what n and ok count: pass = Rhythm pattern runs and passed ones, beat = chord changes and those on the beat, moves = Shifts moves and clean ones, found = By feel notes and those found on the beat; src ahead = the drill a left-hand pattern picked ahead of the map needs, closed: early }], sum = { good, bad, next } (the three summary lines), moved = [{ id, text }] skills that moved.',
  mig: 'Schema migrations of this data: [{ from, to, t = when, log = log entries replayed, items = items given ind, bak = 1 when the old text was copied to the backup key }].',
  time: 'Practice time totals (0.25.0): totalMs, pianoMs (time at the real piano), splitMs (time of sessions that measure piano time; app only = splitMs - pianoMs, since 0.35.0 splitMs = totalMs: sessions without the split count as piano time, oldMs = that part of pianoMs), estimatedMs, and the same for the last 7 days (weekMs, weekPianoMs, weekSplitMs).',
  days: 'Per local calendar day with practice, oldest first: day, ms (active time of sessions that started that day), sessions, keys, tasks, runs (finished song runs), n and ok (answers and first-try answers in finished rounds, null if none; rounds since 0.16.0 count only their independent answers ni / oki), lessons (lessons finished), estMs (part of ms that is estimated), pianoMs (piano time, 0.25.0+), splitMs (ms of the sessions that measure piano time; app-only = splitMs - pianoMs; since 0.35.0 splitMs = ms, older unsplit time counts as piano).',
};

// Independent attempts only (no `dep`): how many, and their first-try share (null when none).
export function indSummary(log) {
  const ind = log.filter((a) => !(a.dep && a.dep.length));
  return { independent: ind.length, indAccuracy: ind.length ? +(ind.filter((a) => a.first).length / ind.length).toFixed(3) : null };
}

function summarize(log) {
  const out = {};
  for (const a of log) (out[a.kind] || (out[a.kind] = [])).push(a);
  for (const k in out) {
    const as = out[k];
    // drill entries (Rhythm patterns, Shifts, Changes: one entry per finished run or round) carry n and ok, no first / errs / ms
    if (k === 'drill') {
      const n = as.reduce((s, a) => s + (a.n || 0), 0), ok = as.reduce((s, a) => s + (a.ok || 0), 0);
      out[k] = { runs: as.length, counted: as.filter((a) => !(a.dep && a.dep.length)).length, units: n, ok, share: n ? +(ok / n).toFixed(3) : null, passed: as.filter((a) => a.pass).length };
      continue;
    }
    const firsts = as.filter((a) => a.first);
    out[k] = {
      attempts: as.length,
      accuracy: +(firsts.length / as.length).toFixed(3),
      medianMs: median(as.filter((a) => !a.skip).map((a) => a.ms)),
      medianFirstMs: median(firsts.map((a) => a.ms)),
      errsPerAttempt: +(as.reduce((s, a) => s + a.errs, 0) / as.length).toFixed(3),
      ...indSummary(as),
    };
  }
  return out;
}

// Everything in one object. settings = the UI's settings object (names, round length, chord window...).
export function fullStats(data, { settings = {}, version = null, now = Date.now(), chordWindowMs = 250, tzMin = 0 } = {}) {
  const items = {};
  for (const [k, s] of Object.entries(data.items)) {
    items[k] = {
      label: itemLabel(k, 'both'), kind: kindOf(k), ...s,
      accuracy: s.n ? +(s.first / s.n).toFixed(3) : null,
      indAccuracy: s.ind && s.ind.n ? +(s.ind.first / s.ind.n).toFixed(3) : null,
      mastery: mastery(s), weight: +weight(s, now).toFixed(2),
    };
  }
  const log = data.log || [];
  // fields a later version (or another thread's feature) keeps in the data go along, so a restore from this file keeps them
  const more = {};
  for (const k of Object.keys(data)) if (!['v', 'items', 'rounds', 'log', 'sessions', 'lessons', 'feel', 'mig'].includes(k)) more[k] = data[k];
  return {
    ...more,
    format: 'piano-full-stats', v: SCHEMA, version, exportedAt: now, // v: this file also works as a backup for Restore
    fields: FIELDS,
    engine: { fastMs: FAST_MS, dueDays: DUE_DAYS, maxOpen: MAX_OPEN, promoteGapMs: PROMOTE_GAP, chordSpanMs: CHORD_SPAN_MS, chordWindowMs, taskRange: RANGE },
    settings,
    summary: summarize(log),
    items,
    rounds: data.rounds || [],
    log,
    sessions: data.sessions || [],
    lessons: data.lessons || [],
    ...(() => { const r = practiceReport(data, now, tzMin); return { days: r.days.reverse(), time: { totalMs: r.totalMs, pianoMs: r.pianoMs, splitMs: r.splitMs, oldMs: r.oldMs, estimatedMs: r.estimatedMs, weekMs: r.weekMs, weekPianoMs: r.weekPianoMs, weekSplitMs: r.weekSplitMs } }; })(),
    ...(data.mig ? { mig: data.mig } : {}),
    feel: data.feel || {},
  };
}

export const fullStatsJSON = (data, opts) => JSON.stringify(fullStats(data, opts), null, 1);
