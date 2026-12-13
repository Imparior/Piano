// Synthetic song history "like Viktor's data" (W2-D storage tests; shape and rates from the analyses in project memory,
// no real data). Built with the app's own recordRun / logAbandoned / upgradeProgress, so the stored text is exactly what
// 0.38.0 writes:
//   Dec 8 (0.4.0)    old 24-bar Shchedryk, bars 0-4 / 4-8 both hands, wait mode, no mode field, no hide / metro flags
//   Dec 9-10         old Shchedryk Notes and Rhythm (no graded pass: legacy), Ode right hand bars 0-4 Notes
//   upgrade          before 0.29.0: legacy marks, the old Shchedryk moved to shchedryk-v1 (as on his device)
//   Dec 11           Ode in the new modes: Learn, Recall (one with a Hint), Rhythm and Performance with pass, stops
//   Dec 12           new 69-bar Shchedryk (his MIDI): Learn in sections, abandoned runs, hands apart, Rhythm
//   Dec 13 (0.38.0)  runs with the schema 3 fields (ctx = { song })
// Enough runs that the log is trimmed to MAX_RUNS and the oldest raw keys are thinned past SONG_BUDGET.
import { SHCHEDRYK } from '../../js/songs/shchedryk.js';
import { ODE } from '../../js/songs/lessonsongs.js';
import { SHCHEDRYK as SH_V1 } from '../shchedryk-v1.js';
import { emptyProgress, recordRun, logAbandoned, upgradeProgress, saveProgress, rangeKey, SONG_KEY } from '../../js/engine/songprogress.js';
import { bars, sliceNotes, steps as songSteps } from '../../js/engine/song.js';

export const ET = (d, h, m = 0) => Date.UTC(2026, 11, d, h + 5, m); // Dec d, h:m Florida time
export const SONGS = { shchedryk: SHCHEDRYK, ode: ODE, 'shchedryk-v1': SH_V1 };
export const songOf = (id) => SONGS[id] || null;

export function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}

// Key rows of one run. Learn: steps one after the other at `pace` of the written tempo, a wrong neighbour key before the
// right one with probability pWrong. Timed: every note near its beat, issues where a note came late.
function synth(song, from, to, hands, { rnd, pWrong = 0.1, pace = 0.6, timed = false, tempo = 100 }) {
  const bs = bars(song), st = songSteps(sliceNotes(song, from, to, hands, bs));
  const beatMs = 60000 / ((song.bpm * tempo) / 100);
  const keys = [], missed = [], issues = [];
  let t = 0, errs = 0;
  for (let i = 0; i < st.length; i++) {
    const s = st[i];
    if (timed) {
      const at = Math.round((s.t - st[0].t) * beatMs);
      const late = rnd() < pWrong;
      for (const m of s.ids) keys.push([at + (late ? 180 : Math.round(rnd() * 30)), m, 30 + Math.floor(rnd() * 30), Math.round(beatMs * 0.8), s.t, 1]);
      if (late) { errs++; const b = bs.findIndex((x) => s.t < x.t + x.len - 1e-6); issues.push({ bar: b, m: s.ids[0], h: hands, what: 'late', ms: 180 }); }
      continue;
    }
    if (rnd() < pWrong) { keys.push([t, s.ids[0] + (rnd() < 0.5 ? 1 : 2), 40, 120, s.t, 0]); errs++; missed.push(s.ids[0]); t += 400; }
    s.ids.forEach((m, j) => keys.push([t + j * 15, m, 35 + Math.floor(rnd() * 25), 250, s.t, 1]));
    const next = st[i + 1];
    t += Math.round(((next ? next.t - s.t : 1) * beatMs) / pace) + (rnd() < 0.05 ? 2500 : 0);
  }
  return { keys, errs, ms: keys.length ? keys[keys.length - 1][0] + 300 : 0, missed, issues };
}

// Returns { prog (as 0.38.0 holds it in memory), storage (piano.songs.v1 as saved), text, counts }.
export function buildHistory({ seed = 7 } = {}) {
  let a = seed;
  const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const prog = emptyProgress();
  prog.up = 0; // stored before 0.23.0: upgradeProgress runs below, as on his device
  const n = { runs: 0 };
  const learn = (song, from, to, hands, t, o = {}) => {
    const r = synth(song, from, to, hands, { rnd, ...o });
    const res = { hands, mode: o.mode || 'notes', hide: false, metro: false, loop: false, errs: r.errs, ms: r.ms, missed: r.missed, tempo: o.tempo || 90, bpm: Math.round((song.bpm * (o.tempo || 90)) / 100), keys: r.keys, ...(o.hint ? { hint: 1 } : {}) };
    recordRun(prog, o.id || song.id, rangeKey(from, to), res, t, bars(song), o.ctx ? { song } : null);
    n.runs++;
    return prog.log[prog.log.length - 1];
  };
  const timed = (song, from, to, hands, t, o = {}) => {
    const r = synth(song, from, to, hands, { rnd, timed: true, tempo: o.tempo || 80, pWrong: o.pWrong ?? 0.08 });
    const pass = o.pass === undefined ? undefined : r.issues.length <= 1;
    const res = { hands, mode: o.mode || 'rhythm', hide: false, metro: true, loop: false, errs: r.issues.length, ms: r.ms, missed: r.issues.map((i) => i.m), tempo: o.tempo || 80, bpm: Math.round((song.bpm * (o.tempo || 80)) / 100), keys: r.keys, rhythm: r.issues, dev: r.keys.map(() => 10), extra: 0, ...(pass !== undefined ? { pass, sc: { on: r.keys.length - r.issues.length, total: r.keys.length, missed: 0, extra: 0, long: 0, short: 0, tempo: 'steady', pace: 1 } } : {}), ...(o.mode === 'perf' ? { stops: 0, notes: 0.97, pf: { sync: 18, syncOut: 1, spread: 22, loose: 0, rhyMs: 40, early: 1, late: r.issues.length, stab: 0.92, drift: 0.01, lenShort: 0, lenSkip: 2, prob: r.issues.length } } : {}) };
    recordRun(prog, song.id, rangeKey(from, to), res, t, bars(song), o.ctx ? { song } : null);
    n.runs++;
    return prog.log[prog.log.length - 1];
  };
  const OLD = { ...SH_V1, id: 'shchedryk' }; // before 0.29.0 the old arrangement had this id
  // Dec 8, 0.4.0: 118 runs of the old piece, no mode field
  let t = ET(8, 20, 32);
  for (let i = 0; i < 118; i++) { const e = learn(OLD, i < 60 ? 0 : 4, i < 60 ? 4 : 8, 'B', (t += 40000), { pWrong: 0.25 }); delete e.mode; delete e.hide; delete e.metro; }
  // Dec 9-10: old piece Notes and Rhythm (no pass), Ode right hand Notes; many runs (fills the log past its cap)
  t = ET(9, 11, 48);
  for (let i = 0; i < 900; i++) learn(OLD, [0, 4, 8, 12][i % 4], [4, 8, 12, 16][i % 4], ['B', 'R', 'L'][i % 3], (t += 30000), { pWrong: 0.15 });
  for (let i = 0; i < 120; i++) timed(OLD, 12, 16, 'B', (t += 30000), { tempo: 60 });
  t = ET(10, 10, 39);
  for (let i = 0; i < 300; i++) learn(ODE, 0, 4, 'R', (t += 25000), { tempo: 70, pWrong: 0.2 });
  // before 0.29.0 (Dec 12): the upgrade passes his device ran (legacy marks, old Shchedryk -> shchedryk-v1)
  const barsOf = (id) => (id === 'ode' ? bars(ODE) : id === 'shchedryk' ? bars(OLD) : null);
  upgradeProgress(prog, barsOf);
  // Dec 11: Ode in the new modes
  t = ET(11, 11, 0);
  for (let i = 0; i < 80; i++) learn(ODE, 0, 4, 'R', (t += 30000), { pWrong: Math.max(0.02, 0.3 - i * 0.004), pace: 0.5 + i * 0.004 });
  for (let i = 0; i < 20; i++) learn(ODE, 0, 4, 'R', (t += 30000), { mode: 'recall', pWrong: 0.1, hint: i === 3 });
  for (let i = 0; i < 30; i++) timed(ODE, 0, 4, 'R', (t += 30000), { tempo: i < 15 ? 70 : 90, pass: true });
  for (let i = 0; i < 8; i++) timed(ODE, 0, 4, 'R', (t += 30000), { mode: 'perf', tempo: 90, pass: true });
  // Dec 12: the new Shchedryk (his MIDI, 69 bars) in sections, abandoned runs with a mistake
  t = ET(12, 13, 0);
  for (let i = 0; i < 400; i++) {
    const f = [0, 4, 8, 12][i % 4], h = ['R', 'L', 'B', 'B'][i % 4];
    learn(SHCHEDRYK, f, f + 4, h, (t += 35000), { pWrong: Math.max(0.03, 0.25 - i * 0.0005), tempo: 60 });
    if (i % 25 === 0) { logAbandoned(prog, 'shchedryk', rangeKey(f, f + 4), { hands: h, mode: 'notes', errs: 2, ms: 4000, tempo: 60, bpm: 50, keys: [[0, 67, 40, 200, 0, 1], [600, 69, 40, 100, 1, 0]], bar: f, step: 2, steps: 20 }, (t += 5000), bars(SHCHEDRYK)); n.runs++; }
  }
  // Dec 13, 0.38.0: schema 3 fields on new runs
  t = ET(13, 0, 10);
  for (let i = 0; i < 40; i++) learn(SHCHEDRYK, 0, 4, 'B', (t += 30000), { ctx: true, pWrong: 0.05, tempo: 60 });
  const storage = memStorage();
  saveProgress(storage, prog);
  return { prog, storage, text: storage.getItem(SONG_KEY), runs: n.runs };
}
