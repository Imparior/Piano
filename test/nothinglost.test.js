// Nothing played is lost (big check F2): a chord rolled in three parts or more no longer breaks the judge, a run the
// judge could not read stays in the history and counts for nothing, the error diary, and the send on leaving.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { ghMock } from './fixtures/ghmock.js';

const bars = Array.from({ length: 4 }, (_, i) => ({ i, t: i * 4, len: 4, num: 4, den: 4 }));
const chords = [];
for (let b = 0; b < 4; b++) for (const m of [55, 60, 64, 67]) chords.push({ m, t: b * 4, d: 4, h: m < 60 ? 'L' : 'R' });
const BM = 60000 / 84;

test('a chord whose keys come one by one, 90 ms apart, is one chord: the run is judged, nothing extra or missed', () => {
  for (const gap of [75, 90, 120, 160]) {
    const keys = chords.map((n, i) => ({ t: n.t * BM + (n.t === 4 ? (i % 4) * gap : 0), m: n.m, hold: n.d * BM * 0.9 }));
    const J = E.judgeRun({ notes: chords, keys, beatMs: BM, t0: 0, fromBeat: 0, bars, clock: true });
    assert.equal(J.numbers.notes.missed, 0, gap + ' ms: missed');
    assert.equal(J.numbers.notes.extra, 0, gap + ' ms: extra');
    assert.equal(J.numbers.notes.right, chords.length, gap + ' ms: right');
  }
});

test('an unjudged run is in the history with its keys and counts for nothing', () => {
  const prog = E.emptyProgress(), now = Date.UTC(2026, 11, 20, 15);
  const keys = [[0, 60, 80, 300, 0, 1], [700, 62, 80, 300, 1, 1]];
  E.logAbandoned(prog, 'ode', '0-4', { hands: 'R', mode: 'perf', end: 'unjudged', bar: 0, step: 0, steps: 8, errs: 0, ms: 5000, tempo: 100, keys }, now);
  const e = prog.log[0];
  assert.deepEqual(e.keys, keys);
  assert.equal(e.end, 'unjudged');
  assert.equal(E.counted(e), false);
  assert.ok(!prog.songs.ode, 'no streak, no bar, no piece record');
  assert.equal(E.firstTry(prog, 'ode', 0, 4, 'R', now), true, 'it does not use up the first try of the day');
  assert.equal(E.readAttempt(e).clean, false);
});

test('error diary: text and place without keys or tokens, repeats folded, the newest 50 kept', () => {
  const err = new TypeError('cannot read ns of undefined');
  err.stack = 'TypeError: cannot read ns of undefined\n    at judgeRun (https://imparior.github.io/Piano/js/engine/rjudge.js?v=3:112:9)';
  assert.match(E.errText(err), /^TypeError: cannot read ns of undefined @ rjudge\.js/);
  const s = E.errText('GET https://api.github.com/x?access_token=abc123def456ghi789 failed: Bearer github_pat_' + 'A1'.repeat(30));
  assert.ok(!/abc123def456|A1A1|access_token/.test(s), s);
  let list = [];
  for (let i = 0; i < 70; i++) list = E.addError(list, { t: i, v: '1', scr: 'song', msg: 'e' + i });
  for (let i = 0; i < 9; i++) list = E.addError(list, { t: 100 + i, v: '1', scr: 'song', msg: 'e69' });
  assert.equal(list.length, E.ERR_MAX);
  assert.deepEqual(list.at(-1), { t: 108, v: '1', scr: 'song', msg: 'e69', n: 10 });
});

test('send only (leaving with a screen open): this device\'s files go, nothing of another device is merged', async () => {
  const gh = ghMock(), arc = E.memoryArchive(), state = {};
  let merged = 0, errors = null;
  const dev = (name, a, st) => (extra) => E.syncOnce({
    gh: E.ghRepo({ token: 'tok', fetch: gh.fetch }), dev: { id: name, name }, app: '1', now: Date.UTC(2026, 11, 20, 15), tzMin: 0, state: st, arc: a,
    local: () => ({ data: '{"items":{}}', progress: null, songs: null, fingers: null, settings: null, errors: name === 'fold-1' ? errors : null }),
    isEmpty: () => false, mergeIn: async () => { merged++; return {}; }, mergeAttempts: async (l) => { merged++; return (await a.put(l)).added; }, ...extra,
  });
  const fold = dev('fold-1', arc, state), pad = dev('pad-1', E.memoryArchive(), {});
  const never = await fold({ pushOnly: true });
  assert.equal(never.skipped, true, 'a device that never synced reads first');
  await fold();
  await pad();
  await dev('mac-1', E.memoryArchive(), {})(); // another device the fold has not seen
  merged = 0;
  await arc.put([{ id: 't1', t: Date.UTC(2026, 11, 20, 14), song: 'ode', range: '0-4', hands: 'R', keys: [] }]);
  errors = '[{"t":1,"msg":"x"}]';
  const r = await fold({ pushOnly: true });
  assert.equal(merged, 0, 'the other device is not merged');
  assert.equal(r.pushed.attempts, 1);
  assert.ok(gh.files().has('errors/fold-1.json'), 'the diary goes along');
  await fold();
  assert.ok(merged > 0, 'the next full sync merges it');
});
