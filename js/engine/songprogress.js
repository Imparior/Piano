// Song practice progress: per song, per bar range ("phrase"), per hand mode. Pure except load/save (take a Storage).
// prog = { v: 1, songs: { [songId]: { last, ranges: { ['from-to']: R } } } }
//   R = { last, modes: { R|L|B: M } }
//   M = { runs, clean, streak, best, errs, avgMs, bestTempo, last, missed: { [midi]: n } }
//     runs: finished runs; clean: runs with no wrong key; streak: clean runs in a row; best: longest streak
//     errs: wrong keys over all runs; avgMs: mean time per run; bestTempo: highest tempo % of a clean run
//     missed: expected keys at the steps where a wrong key was played (where it goes wrong)
// prog.log = newest MAX_RUNS finished runs, raw, for later analysis (dynamics, timing):
//   { t, song, range, hands, tempo, bpm, errs (wrong keys + rhythm mistakes), rhythm: [{type 'hold'|'early', m, beat, ms, need}], ms, keys: [[ms, midi, velocity 1-127, holdMs, stepBeat, result]] }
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

// Store one finished run. res = { hands, errs, ms, tempo, missed: [midi] }. Returns the updated mode stat.
export function recordRun(prog, songId, key, res, now = Date.now()) {
  const s = (prog.songs[songId] = prog.songs[songId] || { last: 0, ranges: {} });
  const r = (s.ranges[key] = s.ranges[key] || { last: 0, modes: {} });
  const m = (r.modes[res.hands] = r.modes[res.hands] || { runs: 0, clean: 0, streak: 0, best: 0, errs: 0, avgMs: 0, bestTempo: 0, last: 0, missed: {} });
  const clean = !res.errs;
  m.runs++;
  m.errs += res.errs;
  m.avgMs = Math.round(m.avgMs + ((res.ms || 0) - m.avgMs) / m.runs);
  if (clean) { m.clean++; m.streak++; m.best = Math.max(m.best, m.streak); m.bestTempo = Math.max(m.bestTempo, res.tempo || 0); } else m.streak = 0;
  for (const x of res.missed || []) m.missed[x] = (m.missed[x] || 0) + 1;
  m.last = r.last = s.last = now;
  if (res.keys) {
    prog.log = prog.log || [];
    prog.log.push({ t: now, song: songId, range: key, hands: res.hands, tempo: res.tempo || 0, bpm: res.bpm || 0, errs: res.errs, rhythm: res.rhythm || [], ms: res.ms || 0, keys: res.keys });
    if (prog.log.length > MAX_RUNS) prog.log.splice(0, prog.log.length - MAX_RUNS);
  }
  return m;
}

// 0 new, 1 learning (played), 2 solid (clean streak reached at some point)
export function level(m, th = DEFAULT_THRESHOLDS) {
  if (!m || !m.runs) return 0;
  return m.best >= th.solidStreak ? 2 : 1;
}

// What to practice next in a song, by actual results, in this order per phrase:
// right hand, left hand, both hands. The first phrase that is not solid with both hands is suggested.
// Phrases already solid are not repeated. Returns { phrase index, hands } or null when all are solid.
export function suggestNext(song, prog, th = DEFAULT_THRESHOLDS) {
  for (let i = 0; i < song.phrases.length; i++) {
    const p = song.phrases[i];
    const k = rangeKey(p.from, p.to);
    const has = (h) => song.notes.some((n) => n.h === h);
    for (const h of ['R', 'L', 'B']) {
      if (h !== 'B' && !has(h)) continue;
      if (level(modeStat(prog, song.id, k, h), th) < 2) return { phrase: i, hands: h };
    }
  }
  return null;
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
