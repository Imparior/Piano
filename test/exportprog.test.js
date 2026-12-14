// Thread G (practice upgrade): the export carries the progression fields, per-step events, transitions, sessions and
// scores, so an outside reader needs no app code. Old files stay readable; the numbers still recompute from the file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songExport, recompute, RULES } from '../js/engine/history.js';

const SONG = SHCHEDRYK, BS = bars(SONG);
const T0 = Date.UTC(2026, 11, 13, 23, 0), H = 3600000;
const st = songSteps(sliceNotes(SONG, 20, 24, 'R', BS));
const mk = (i, o = {}) => {
  let ms = 0;
  const keys = st.flatMap((s, k) => { ms += k === 7 && i % 2 ? 2500 : 600; return s.ids.map((m, j) => [ms + j * 5, m, 60, 250, s.t, 1]); });
  return { t: T0 + i * 20 * 60000, song: 'shchedryk', range: '20-24', hands: 'R', mode: 'notes', tempo: 100, bpm: 84, ms, keys, errs: 0, ...o };
};
const log = [mk(0), mk(1, { names: 'hold', hints: [[1000, 700, 21, 1, 3, [60], 'R']] }), mk(2, { win: [80, 88] }), mk(3, { t: T0 + 30 * H }), mk(4, { ab: 1, step: 4, steps: st.length, bar: 21, t: T0 + 30 * H + 600000 })];
const songOf = (id) => (id === 'shchedryk' ? SONG : null);

test('export adds sitting, stage, depth, hints and per-step events to every attempt; stored fields stay', () => {
  const x = songExport(log, songOf, { since: 0, now: T0 + 40 * H, tz: 0 });
  assert.equal(x.attempts.length, 5);
  const [a0, a1, , a3, a4] = x.attempts;
  assert.equal(a0.sit, 0); assert.equal(a3.sit, 1); assert.equal(a4.sit, 1);
  assert.equal(a0.stage, 'practice'); assert.equal(a0.stageInferred, true); assert.equal(a3.stage, 'practice');
  assert.equal(a0.names, 'unknown'); assert.equal(a1.names, 'hold'); assert.equal(a1.hintN, 1); assert.equal(a1.hintMs, 700);
  assert.equal(a0.depth, 1); assert.equal(a4.depth, Math.round((4 / st.length) * 1000) / 1000); assert.equal(a4.endRead, 'stopped');
  assert.deepEqual(a1.hints, log[1].hints, 'stored hints untouched');
  assert.equal(x.attempts[2].win[0], 80);
  const row = a0.ev2[1];
  assert.equal(row.length, 9);
  assert.deepEqual(row[2], st[1].ids); assert.equal(row[3][0][0], st[1].ids[0]); assert.equal(row[4], 600);
  assert.ok(a1.ev2[7][4] === 2500, 'a long pause before step 8 is its own number (prepMs)');
});

test('export blocks: transitions, sessions, scores, window; rules describe them', () => {
  const x = songExport(log, songOf, { since: 0, now: T0 + 40 * H, tz: 0 });
  const tr = x.transitions.shchedryk.R.find((t) => t.at === st[7].t);
  assert.ok(tr && tr.n >= 3 && tr.series.length >= 3 && [20, 21].includes(tr.bar));
  const sess = Object.values(x.sessions.shchedryk)[0];
  assert.equal(sess.length, 2); assert.equal(sess[1].sit, 1); assert.ok(sess[1].gapH > 20);
  const sc = x.scores.shchedryk;
  assert.equal(sc.steps.length, songSteps(SONG.notes).length); assert.equal(sc.steps[0].length, 6);
  assert.ok(Object.values(x.buckets.shchedryk).every((b) => Array.isArray(b.window)));
  for (const k of ['attempts[] derived (0.49.0)', 'attempts[].ev2', 'transitions', 'window', 'sessions', 'scores']) assert.ok(RULES.fields[k].length > 80, k);
});

test('the numbers still recompute from the exported file alone', () => {
  const x = JSON.parse(JSON.stringify(songExport(log, songOf, { since: 0, now: T0 + 40 * H, tz: 0 })));
  const again = recompute(x.attempts, songOf, {});
  for (const [k, b] of Object.entries(x.buckets.shchedryk)) { const { ids, ...want } = b; assert.deepEqual(JSON.parse(JSON.stringify(again.shchedryk[k])), want, k); }
});

test('speed: export of 20 000 attempts (about 6 months)', () => {
  const big = [];
  const proto = mk(0).keys;
  for (let i = 0; i < 20000; i++) big.push({ ...mk(0), keys: proto, t: T0 + i * 800000, hands: ['R', 'L', 'B'][i % 3] === 'R' ? 'R' : 'R', ...(i % 6 === 3 ? { ab: 1, step: 4, steps: st.length, bar: 21 } : {}) });
  const t0 = performance.now();
  const x = songExport(big, songOf, { since: 0, now: Date.now(), tz: 0 });
  const ms = performance.now() - t0;
  assert.equal(x.attempts.length, 20000);
  console.log(`# export speed: 20 000 attempts, ${Math.round(ms)} ms, ${Math.round(JSON.stringify(x).length / 1e6)} MB`);
  assert.ok(ms < 8000, `took ${Math.round(ms)} ms`);
});

test('Restore of a stats file leaves the derived fields out (an inferred stage stays inferred)', async () => {
  const { backupExtras, emptyData } = await import('../js/engine/store.js');
  const { fullStats } = await import('../js/engine/stats.js');
  const x = songExport(log, songOf, { since: 0, now: T0 + 40 * H, tz: 0 });
  const file = { ...fullStats(emptyData(), {}), songs: { attempts: x.attempts } };
  const got = backupExtras(JSON.stringify(file)).attempts;
  assert.equal(got.length, 5);
  for (const e of got) for (const k of ['sit', 'depth', 'reached', 'empty', 'endRead', 'ev2', 'stageInferred']) assert.ok(!(k in e), k);
  assert.ok(!('stage' in got[0]) && !('names' in got[0]), 'inferred stage and unknown names dropped');
  assert.equal(got[1].names, 'hold'); assert.deepEqual(got[1].hints, log[1].hints);
  assert.deepEqual(got[0].keys, log[0].keys);
});
