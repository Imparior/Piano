// Song practice progress: per song, per bar range ("phrase"), per hand mode. Pure except load/save (take a Storage).
// prog = { v: 1, songs: { [songId]: { last, ranges: { ['from-to']: R } } } }
//   R = { last, modes: { R|L|B: M } }
//   M = { runs, clean, streak, best, errs, avgMs, bestTempo, last, missed: { [midi]: n }, v, n, r, old } (ladder fields: see stage())
//     runs: finished runs; clean: runs with no wrong key; streak: clean runs in a row; best: longest streak
//     errs: wrong keys over all runs; avgMs: mean time per run; bestTempo: highest tempo % of a clean run
//     missed: expected keys at the steps where a wrong key was played (where it goes wrong)
// prog.log = newest MAX_RUNS finished runs, raw, for later analysis (dynamics, timing):
//   { t, song, range, hands, mode 'notes'|'rhythm', hide (hints hidden), metro (metronome on), loop (a bar looped after a mistake),
//     tempo, bpm, errs, rhythm: [issue], dev, ms, keys: [[ms, midi, velocity 1-127, holdMs, stepBeat, result]] }
//   Rhythm mode: rhythm = [{ bar, m, h, what 'early'|'late'|'miss'|'short'|'early+short'|'late+short', ms off the beat }],
//     dev = ms off the beat for every expected note in order (null = missed), errs = issues + extra keys, extra = extra keys.
//   Runs before 0.5.0 (no mode field): wait mode with the old hold check, rhythm = [{type 'hold'|'early', m, beat, ms, need}].
//   An abandoned run (restarted, stopped or left before the end) has ab: 1, bar = 0-based bar where it stopped,
//     step / steps = how far it got; it changes no streak or counter.
//   ms from the first key of the run; holdMs = how long the key was held (null if still down at the end);
//   stepBeat = beat position (quarter = 1) of the step that was expected; result 1 right, 0 wrong, 2 ignored (held over).
// Thresholds are settings, not constants: { solidStreak } (default 3 clean runs in a row).

export const SONG_KEY = 'piano.songs.v1';
export const DEFAULT_THRESHOLDS = { solidStreak: 3 };
export const rangeKey = (from, to) => from + '-' + to;

export const MAX_RUNS = 500;
export const emptyProgress = () => ({ v: 1, songs: {}, log: [] });

export function modeStat(prog, songId, key, hands) {
  const s = prog.songs[songId];
  return (s && s.ranges[key] && s.ranges[key].modes[hands]) || null;
}

// Learning ladder of one phrase and hand mode (0.5.0). A run is played in wait mode ('notes': keys only) or in
// Rhythm mode ('rhythm': real time, judged by timing.js). Stages, in order:
//   0 Notes     until solidStreak clean wait-mode runs in a row
//   1 Rhythm    until solidStreak clean Rhythm runs in a row, any tempo
//   2 Fast      until solidStreak clean Rhythm runs in a row at FAST_TEMPO % or faster with hints hidden   (final mode only)
//   3 Next day  until one more such run at least CONFIRM_GAP later (a night in between)                    (final mode only)
//   4 Solid
// The final mode is both hands (or the only hand of a one-hand song): hands apart are a step towards it, so they are
// solid after stage 1. M gets: v = 2, n = { streak, best } (wait mode), r = { runs, clean, streak, best, bestTempo,
// fast (streak of qualifying runs), q (time the fast streak was reached), conf (time confirmed) }.
// Phrases that were solid under the old rule (3 clean wait-mode runs) stay solid: M.old = 1.
export const FAST_TEMPO = 80;
export const CONFIRM_GAP = 8 * 3600000;
export const STAGES = ['Notes', 'Rhythm', 'Fast', 'Next day', 'Solid'];

export function stage(m, th = DEFAULT_THRESHOLDS, full = true) {
  if (!m || !m.runs) return 0;
  if (m.old || (m.v !== 2 && m.best >= th.solidStreak)) return 4;
  // clean Rhythm runs prove the notes too: whoever starts in Rhythm does not have to go back to Notes
  const rOk = !!m.r && m.r.best >= th.solidStreak;
  if (!rOk && (!m.n || m.n.best < th.solidStreak)) return 0;
  if (!rOk) return 1;
  if (!full) return 4;
  if (!m.r.q) return 2;
  return m.r.conf ? 4 : 3;
}

// Store one finished run. res = { hands, errs, ms, tempo, missed: [midi], mode: 'notes'|'rhythm', hide, full, solidStreak }.
// Returns the updated mode stat.
export function recordRun(prog, songId, key, res, now = Date.now()) {
  const s = (prog.songs[songId] = prog.songs[songId] || { last: 0, ranges: {} });
  const r = (s.ranges[key] = s.ranges[key] || { last: 0, modes: {} });
  const m = (r.modes[res.hands] = r.modes[res.hands] || { runs: 0, clean: 0, streak: 0, best: 0, errs: 0, avgMs: 0, bestTempo: 0, last: 0, missed: {} });
  const need = res.solidStreak || DEFAULT_THRESHOLDS.solidStreak;
  if (m.v !== 2) { if (m.best >= need) m.old = 1; m.v = 2; }
  const clean = !res.errs;
  m.runs++;
  m.errs += res.errs;
  m.avgMs = Math.round(m.avgMs + ((res.ms || 0) - m.avgMs) / m.runs);
  if (clean) { m.clean++; m.streak++; m.best = Math.max(m.best, m.streak); m.bestTempo = Math.max(m.bestTempo, res.tempo || 0); } else m.streak = 0;
  if (res.mode === 'rhythm') {
    const x = (m.r = m.r || { runs: 0, clean: 0, streak: 0, best: 0, bestTempo: 0, fast: 0, q: 0, conf: 0 });
    const fast = clean && (res.tempo || 0) >= FAST_TEMPO && !!res.hide;
    x.runs++;
    if (clean) { x.clean++; x.streak++; x.best = Math.max(x.best, x.streak); x.bestTempo = Math.max(x.bestTempo, res.tempo || 0); } else x.streak = 0;
    if (x.q && !x.conf && fast && now - x.q >= CONFIRM_GAP) x.conf = now;
    x.fast = fast ? x.fast + 1 : 0;
    if (!x.q && x.fast >= need) x.q = now;
  } else {
    const x = (m.n = m.n || { streak: 0, best: 0 });
    if (clean) { x.streak++; x.best = Math.max(x.best, x.streak); } else x.streak = 0;
  }
  for (const x of res.missed || []) m.missed[x] = (m.missed[x] || 0) + 1;
  m.last = r.last = s.last = now;
  if (res.keys) {
    prog.log = prog.log || [];
    prog.log.push({ ...runEntry(songId, key, res, now), errs: res.errs, rhythm: res.rhythm || [], ...(res.dev ? { dev: res.dev, extra: res.extra || 0 } : {}) });
    if (prog.log.length > MAX_RUNS) prog.log.splice(0, prog.log.length - MAX_RUNS);
  }
  return m;
}

const runEntry = (songId, key, res, now) => ({
  t: now, song: songId, range: key, hands: res.hands, mode: res.mode || 'notes', hide: !!res.hide, metro: !!res.metro, loop: !!res.loop,
  tempo: res.tempo || 0, bpm: res.bpm || 0, ms: res.ms || 0, keys: res.keys || [],
  ...(res.pm ? { pm: res.pm } : {}), // Metronome on piano: { rtt, snap }
});

// A run that was not finished: restarted, stopped, or the screen was left. Logged only (no stats change), so the
// analysis sees where runs break off. res = recordRun's res plus { bar, step, steps, errs }.
export function logAbandoned(prog, songId, key, res, now = Date.now()) {
  prog.log = prog.log || [];
  prog.log.push({ ...runEntry(songId, key, res, now), ab: 1, bar: res.bar ?? null, step: res.step || 0, steps: res.steps || 0, errs: res.errs || 0 });
  if (prog.log.length > MAX_RUNS) prog.log.splice(0, prog.log.length - MAX_RUNS);
}

// 0 new, 1 learning (played), 2 solid
export function level(m, th = DEFAULT_THRESHOLDS, full = true) {
  if (!m || !m.runs) return 0;
  return stage(m, th, full) === 4 ? 2 : 1;
}

// The final hand mode of a song: both hands, or the only hand it has.
export function finalHands(song) {
  const has = (h) => song.notes.some((n) => n.h === h);
  return has('R') && has('L') ? 'B' : has('R') ? 'R' : 'L';
}

// What to practice next in a song, by actual results. Per phrase the order is right hand, left hand, both hands.
// First anything waiting for its next-day check that is now due; then the first mode that is not solid and not
// waiting for tomorrow; if everything left is waiting, the first of those with wait = true.
// Returns { phrase index, hands, stage, due?, wait? } or null when all are solid.
export function suggestNext(song, prog, th = DEFAULT_THRESHOLDS, now = Date.now()) {
  const fin = finalHands(song);
  const has = (h) => song.notes.some((n) => n.h === h);
  let first = null, waiting = null;
  for (let i = 0; i < song.phrases.length; i++) {
    const p = song.phrases[i];
    const k = rangeKey(p.from, p.to);
    for (const h of ['R', 'L', 'B']) {
      if (h !== 'B' && !has(h)) continue;
      if (h === 'B' && fin !== 'B') continue;
      const m = modeStat(prog, song.id, k, h);
      const st = stage(m, th, h === fin);
      if (st === 4) continue;
      if (st === 3) {
        if (now - m.r.q >= CONFIRM_GAP) return { phrase: i, hands: h, stage: st, due: true };
        if (!waiting) waiting = { phrase: i, hands: h, stage: st, wait: true };
        continue;
      }
      if (!first) first = { phrase: i, hands: h, stage: st };
    }
  }
  return first || waiting;
}

export function loadProgress(storage) {
  try {
    const o = JSON.parse(storage.getItem(SONG_KEY));
    if (o && o.v === 1 && o.songs && typeof o.songs === 'object') { if (!Array.isArray(o.log)) o.log = []; return o; }
  } catch (_) { /* fall through */ }
  return emptyProgress();
}

export function saveProgress(storage, prog) {
  try { storage.setItem(SONG_KEY, JSON.stringify(prog)); return true; } catch (_) { return false; }
}
