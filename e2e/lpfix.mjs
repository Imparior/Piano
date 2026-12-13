// Fixture for the Learn / Perform song screen (0.39.0, W2-E): a Shchedryk history built with the app's own recordRun, so
// the bar map, the result block and the Progress panel have real attempts to read. Run in the page:
//   await page.evaluate(lpFixture, { now: Date.now() })
// Story (both hands): bars 1-4 learned over three days, two Perform passes at 90 %, a cold pass a day later (kept);
// bars 5-8 learned, two passes (confirmed); bars 9-16 steady in Learn; bars 17-20 learning, bar 19 beat 2 a wrong key in
// most runs and a long stop into it; bars 21-24 two messy runs.
export function lpFixture({ now }) {
  const P = window.__piano, E = P.E, prog = P.prog(), song = P.allSongs().find((x) => x.id === 'shchedryk'), bs = E.bars(song);
  const H = 3600000;
  const learn = (from, to, t, o = {}) => {
    const st = E.steps(E.sliceNotes(song, from, to, 'B', bs));
    const keys = [];
    let ms = 0, errs = 0;
    st.forEach((s, i) => {
      const bar = bs.findIndex((b) => s.t < b.t + b.len - 1e-6);
      const beat = Math.floor(s.t - bs[bar].t + 1e-6) + 1;
      if (i) ms += 420;
      if (o.stop && bar === o.stop && beat === 1 && s.t === bs[bar].t) ms += 2600;
      if (o.bad && o.bad.some(([b, bt]) => b === bar && bt === beat) && !keys.some((k) => k[4] === s.t && k[5] === 0)) {
        keys.push([ms, s.ids[0] + 1, 70, 120, s.t, 0]); errs++; ms += 380;
      }
      for (const m of s.ids) keys.push([ms, m, 80, 300, s.t, 1]);
    });
    const res = { hands: 'B', mode: o.mode || 'notes', src: 'free', hide: false, metro: false, loop: false, tempo: 60, bpm: 50.4, solidStreak: 2, keys, errs, ms: ms + 400, missed: [] };
    E.recordRun(prog, 'shchedryk', E.rangeKey(from, to), res, t, bs, { song });
  };
  const perf = (from, to, t, o = {}) => {
    const rhythm = (o.miss || []).map(([bar, m]) => ({ bar, what: 'miss', m, h: 'L', k: 0 }));
    const res = { hands: 'B', mode: o.mode || 'rhythm', src: 'free', hide: false, metro: true, loop: false, tempo: o.tempo || 90, bpm: 75.6, solidStreak: 2, keys: [], errs: rhythm.length, extra: 0, rhythm, ms: (to - from) * 2200, missed: [], pass: o.pass !== false, sc: { on: 40, total: 44, missed: rhythm.length, extra: 0, long: 6, short: 0, tempo: 'steady', pace: 1 }, ...(o.mode === 'perf' ? { stops: 0, notes: 0.98 } : {}) };
    E.recordRun(prog, 'shchedryk', E.rangeKey(from, to), res, t, bs, { song });
  };
  let t = now - 3 * 24 * H;
  // day 1: bars 1-4 from messy to clean, bars 5-8 a first look
  for (let i = 0; i < 6; i++) { learn(0, 4, t, { bad: i < 4 ? [[1, 2], [2, 1], [3, 3]].slice(0, 3 - Math.floor(i / 2)) : [] }); t += 90000; }
  for (let i = 0; i < 4; i++) { learn(4, 8, t, { bad: i < 2 ? [[5, 1]] : [] }); t += 90000; }
  // day 2: clean in Learn, two passes in Perform at 90 %
  t = now - 2 * 24 * H;
  for (let i = 0; i < 4; i++) { learn(0, 4, t); t += 80000; }
  for (let i = 0; i < 5; i++) { learn(4, 8, t); t += 80000; }
  for (let i = 0; i < 6; i++) { learn(8, 16, t, { bad: i < 2 ? [[10, 2]] : [] }); t += 120000; }
  perf(0, 4, t); t += 60000; perf(0, 4, t); t += 60000;
  perf(4, 8, t); t += 60000; perf(4, 8, t); t += 60000;
  for (let i = 0; i < 5; i++) { learn(16, 20, t, { bad: [[16, 1], [18, 2], [19, 1], [17, 3]].slice(0, 4 - Math.floor(i / 2)), stop: 18 }); t += 100000; }
  // day 3 (yesterday): bars 9-16 clean again, bars 17-20 better
  t = now - 26 * H;
  for (let i = 0; i < 3; i++) { learn(8, 16, t); t += 120000; }
  for (let i = 0; i < 6; i++) { learn(16, 20, t, { bad: i < 4 ? [[18, 2], [19, 1]] : [[18, 2]], stop: i % 3 === 0 ? 18 : null }); t += 100000; }
  perf(0, 4, t, { mode: 'perf' }); t += 60000;
  // today: a cold set on bars 17-20, then two messy runs of 21-24
  t = now - 40 * 60000;
  for (let i = 0; i < 5; i++) { learn(16, 20, t, { bad: i < 2 ? [[18, 2], [16, 1]] : i < 4 ? [[18, 2]] : [], stop: i === 0 ? 18 : null }); t += 100000; }
  for (let i = 0; i < 2; i++) { learn(20, 24, t, { bad: [[20, 1], [21, 1], [21, 2], [22, 3], [23, 1]] }); t += 100000; }
  E.saveProgress(localStorage, prog);
  return prog.log.length;
}
