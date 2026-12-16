// Left hand memory (0.51.0): positions from the real notes, the exercises' tasks, judging, hits, the record, Restore merge.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import * as LS from '../js/songs/lessonsongs.js';

const S = SHCHEDRYK, map = E.lhBars(S), name = (k) => E.lhKeysName(k, S);
const fixed = (v) => () => v;

test('positions come from the real left-hand notes of Shchedryk', () => {
  const at = (bar) => name(map[bar - 1].first);
  assert.deepEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map(at), ['G3', 'F3', 'E♭3', 'D3', 'E♭3 + G3', 'D3 + F3', 'C3', 'G2 + D3', 'E♭3 + C4', 'G3 + D4', 'C4 + E♭4', 'G3 + D4']);
  assert.equal(map[0].played, false); // bars 1-4: the left hand rests
  assert.equal(map[12].groups.length, 4); // bar 13: the same chord four times
  assert.equal(map[12].pos.length, 1); // ... one position
  assert.equal(name(map[20].first), 'B♭3 + D4'); // bar 21: B♭3 + D4, A3, B♭3, G3 under one hand
  assert.equal(map[20].pos.length, 1);
  assert.deepEqual(map[20].keys, [55, 57, 58, 62]);
});

test('repeat letters follow piece.js patterns: bar 16 repeats bar 14', () => {
  assert.equal(map[15].letter, map[13].letter);
  assert.equal(map[15].repeat, 13);
  assert.equal(map[13].repeat, -1);
  assert.notEqual(map[12].letter, map[13].letter);
  assert.equal(map[0].letter, '');
});

test('fragments: runs of bars with left-hand onsets, 12 bars each from the start of the run', () => {
  const bl = E.lhBlocks(map);
  assert.deepEqual(bl.slice(0, 3), [{ from: 4, to: 16 }, { from: 16, to: 28 }, { from: 28, to: 33 }]);
  assert.deepEqual(E.lhBlockOf(map, 12), { from: 4, to: 16 });
  assert.deepEqual(E.lhBlockOf(map, 0), { from: 4, to: 16 }); // a rest before the run: the next block
});

test('changes fold a bar that starts like the one before; bars 19-20 are one change', () => {
  const ch = E.lhChanges(map, 4, 16);
  assert.equal(ch.length, 12);
  const ch2 = E.lhChanges(map, 16, 28);
  const c = ch2.find((x) => x.bar === 18);
  assert.deepEqual(c.bars, [18, 19]);
  assert.equal(E.lhChangeBars(c), 'bars 19–20');
  assert.equal(E.lhChangeBars(ch[0]), 'bar 5');
  assert.equal(E.lhChangeAt(ch2, 19), ch2.indexOf(c));
});

test('the written notes are never touched', () => {
  const before = JSON.stringify(S.notes);
  E.lhBars(S); E.lhChanges(map, 4, 16);
  assert.equal(JSON.stringify(S.notes), before);
});

test('every built-in song with a left hand has fragments; songs without one have none', () => {
  for (const s of Object.values(LS).filter((x) => x && x.notes)) {
    const m = E.lhBars(s), has = s.notes.some((n) => n.h === 'L');
    assert.equal(E.lhBlocks(m).length > 0, has, s.id);
  }
});

test('judge: exact keys, octave counts, a half chord waits, any key outside is bad', () => {
  const w = [55, 62];
  assert.equal(E.lhJudge(w, [55, 62]).st, 'ok');
  assert.equal(E.lhJudge(w, [62, 55]).st, 'ok'); // any order
  assert.equal(E.lhJudge(w, [55]).st, 'part');
  assert.deepEqual(E.lhJudge(w, [55]).miss, [62]);
  const b = E.lhJudge(w, [55, 74]); // D5, not D4
  assert.equal(b.st, 'bad'); assert.deepEqual(b.bad, [74]);
  assert.equal(E.lhJudge(w, [55, 62, 57]).st, 'bad'); // a third key is an extra, not part of the chord
  assert.equal(E.lhJudge([55], [55, 55]).st, 'ok'); // the same key twice is one key
  assert.equal(E.lhStale(1000, 1000 + E.LHM.IDLE_MS + 1), true);
  assert.equal(E.lhStale(1000, 1500), false);
  assert.equal(E.lhStale(null, 5000), false);
});

const ch = E.lhChanges(map, 4, 16);
test('What comes next: the change after the one shown, the first after the last, never the same twice', () => {
  const t = E.lhNextTask(ch, fixed(0.3), -1);
  assert.equal(t.i, Math.floor(0.3 * 12));
  assert.equal(t.want[0].bar, ch[t.i + 1].bar);
  assert.deepEqual(t.shown, ch[t.i]);
  const last = E.lhNextTask(ch, fixed(0.99), -1);
  assert.equal(last.i, 11); assert.equal(last.want[0].bar, ch[0].bar); // wraps to the first bar of the fragment
  for (let k = 0; k < 40; k++) { const a = E.lhNextTask(ch, Math.random, 5); assert.notEqual(a.i, 5); }
  assert.equal(E.lhNextTask(ch, Math.random, -1, 4).i, 4); // a bar tapped on the strip
  assert.equal(E.lhNextTask(ch, Math.random, -1, 99).i, 11);
  assert.equal(E.lhNextTask(ch.slice(0, 1)), null); // one position only: nothing to ask
});

test('Only the changes: the whole list in order, from the bar tapped', () => {
  const t = E.lhChangesTask(ch, 3);
  assert.equal(t.want.length, 12); assert.equal(t.k0, 3);
  assert.deepEqual(t.want.map((w) => w.bar), ch.map((c) => c.bar));
  assert.equal(E.lhChangesTask([]), null);
});

test('Start anywhere: four changes in a row from a learned bar (any when none is learned), not the same start twice', () => {
  const learned = (bar) => bar >= 12 && bar <= 14;
  for (let k = 0; k < 40; k++) {
    const t = E.lhStartTask(ch, Math.random, learned, -1);
    assert.equal(t.want.length, E.LHM.START_LEN);
    assert.ok(t.want[0].bars.some(learned) && t.learned, 'starts at a learned bar');
    assert.deepEqual(t.want.map((w) => w.bar), ch.slice(t.i, t.i + 4).map((c) => c.bar));
  }
  const none = E.lhStartTask(ch, fixed(0), () => false, -1);
  assert.equal(none.learned, false); assert.equal(none.want.length, 4);
  for (let k = 0; k < 40; k++) assert.notEqual(E.lhStartTask(ch, Math.random, () => true, 3).i, 3);
  assert.equal(E.lhStartTask(ch.slice(0, 3), fixed(0.5)).want.length, 3); // a short fragment: all of it
});

test('Rebuild: 3 to 6 positions in a row', () => {
  const seen = new Set();
  for (let k = 0; k < 200; k++) { const t = E.lhRebuildTask(ch, Math.random, -1); seen.add(t.want.length); assert.ok(t.want.length >= 3 && t.want.length <= 6); assert.deepEqual(t.want.map((w) => w.bar), ch.slice(t.i, t.i + t.want.length).map((c) => c.bar)); }
  assert.deepEqual([...seen].sort(), [3, 4, 5, 6]);
  assert.equal(E.lhRebuildTask(ch.slice(0, 2), Math.random).want.length, 2);
});

test('hits: keys within the chord window are one chord, a later key is the next position', () => {
  const h = E.lhHits([{ m: 55, t: 0 }, { m: 62, t: 200 }, { m: 53, t: 900 }, { m: 53, t: 920 }]);
  assert.deepEqual(h.map((x) => x.keys), [[55, 62], [53]]);
  assert.equal(E.lhHits([{ m: 55, t: 0 }, { m: 62, t: 260 }]).length, 2);
});

test('Rebuild score: each position against its own hit; missing, extra and extra hits are told', () => {
  const want = [[55], [53], [51], [50]];
  const ok = E.lhScoreRebuild(want, [{ m: 55, t: 0 }, { m: 53, t: 600 }, { m: 51, t: 1200 }, { m: 50, t: 1800 }]);
  assert.equal(ok.ok, true); assert.equal(ok.rows.length, 4);
  const bad = E.lhScoreRebuild(want, [{ m: 55, t: 0 }, { m: 54, t: 600 }, { m: 51, t: 1200 }]);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.rows.map((r) => r.ok), [true, false, true, false]);
  assert.deepEqual(bad.rows[1].extra, [54]); assert.deepEqual(bad.rows[1].miss, [53]);
  assert.equal(bad.rows[3].got, null);
  const more = E.lhScoreRebuild([[55]], [{ m: 55, t: 0 }, { m: 56, t: 700 }]);
  assert.equal(more.ok, false); assert.equal(more.extraHits, 1); // an extra position is not a pass
});

test('record: asked, right first try, help; known after three clean asks in a row; log capped', () => {
  const data = {};
  const rec = (bar, ok, hint = false, t = 1) => E.lhRecord(data, 'shchedryk', { t, ex: 'next', bar, ok, hint, errs: ok ? 0 : 1, ms: 900 });
  rec(13, true); rec(13, false, true); rec(13, true); rec(13, true); rec(13, true);
  assert.deepEqual(E.lhStat(data, 'shchedryk', 13), { n: 5, ok: 4, hint: 1, last: 1 });
  assert.equal(E.lhKnown(data, 'shchedryk', 13), true);
  rec(13, false);
  assert.equal(E.lhKnown(data, 'shchedryk', 13), false);
  assert.equal(E.lhKnown(data, 'shchedryk', 14), false);
  assert.deepEqual(E.lhStat(data, 'shchedryk', 99), { n: 0, ok: 0, hint: 0, last: 0 });
  for (let i = 0; i < 400; i++) rec(5, true, false, i);
  assert.equal(data.lhm.s.shchedryk.log.length, E.LHM.LOG);
  assert.equal(data.lhm.v, 1);
  assert.equal(E.lhStat({}, 'x', 1).n, 0);
});

test('Restore merges: more asks win per bar, the log is the union, nothing is lost', () => {
  const a = {}, b = {};
  E.lhRecord(a, 's', { t: 1, ex: 'next', bar: 5, ok: true });
  E.lhRecord(b, 's', { t: 1, ex: 'next', bar: 5, ok: true });
  E.lhRecord(b, 's', { t: 2, ex: 'next', bar: 5, ok: false });
  E.lhRecord(b, 't', { t: 3, ex: 'chg', bar: 1, ok: true });
  const m = E.mergeLhm(a.lhm, b.lhm);
  assert.equal(m.s.s.bars['5'].n, 2);
  assert.equal(m.s.s.log.length, 2); // t 1 is in both, once
  assert.ok(m.s.t);
  assert.equal(E.mergeLhm(null, b.lhm), b.lhm);
  assert.equal(E.mergeLhm(a.lhm, null), a.lhm);
  const full = E.mergeData({ ...E.emptyData(), lhm: a.lhm }, { ...E.emptyData(), lhm: b.lhm }).data;
  assert.equal(full.lhm.s.s.bars['5'].n, 2);
  assert.ok(full.lhm.s.t);
  const only = E.mergeData(E.emptyData(), { ...E.emptyData(), lhm: b.lhm }).data; // a fresh device takes the backup's
  assert.equal(only.lhm.s.s.bars['5'].n, 2);
});

test('an old store without data.lhm loads and merges unchanged', () => {
  const d = E.emptyData();
  assert.equal(d.lhm, undefined);
  assert.equal(E.mergeData(d, E.emptyData()).data.lhm, undefined);
});
