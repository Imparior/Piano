// Memory modes and transitions (thread F): fade levels, first notes, start in the middle, lead-in, next-position preview.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const S = SHCHEDRYK, bs = E.bars(S), map = E.lhBars(S, bs);

test('fade: a clean try moves one level toward None, a failed one back, both stop at the ends', () => {
  assert.deepEqual(E.FADE_IDS, ['full', 'heads', 'first', 'off']);
  assert.equal(E.fadeAfter('full', true), 'heads');
  assert.equal(E.fadeAfter('heads', true), 'first');
  assert.equal(E.fadeAfter('first', true), 'off');
  assert.equal(E.fadeAfter('off', true), 'off');
  assert.equal(E.fadeAfter('first', false), 'heads');
  assert.equal(E.fadeAfter('full', false), 'full');
  assert.equal(E.fadeAfter('nonsense', true), 'heads'); // unknown reads as the first level
  assert.equal(E.fadeOf('nonsense').id, 'off'); // an unknown setting is today's Recall
});

test('only None is from memory: every level with notes on the screen is help', () => {
  assert.deepEqual(E.FADE_IDS.map((id) => E.fadeShowsNotes(id)), [true, true, true, false]);
  assert.equal(E.fadeOf('full').fingers, true);
  assert.equal(E.fadeOf('heads').fingers, false);
});

test('first notes: the notes of the first onset of each bar, per hands', () => {
  const both = E.firstOnsets(S, bs, 4, 8, 'B');
  const times = [...new Set(both.map((n) => n.t))];
  assert.equal(times.length, 4); // one onset per bar
  for (let i = 0; i < 4; i++) assert.ok(times[i] >= bs[4 + i].t - 1e-6 && times[i] < bs[4 + i].t + bs[4 + i].len);
  const left = E.firstOnsets(S, bs, 4, 8, 'L');
  assert.ok(left.every((n) => n.h === 'L'));
  assert.equal(E.firstOnsets(S, bs, 0, 4, 'L').length, 0); // bars 1-4: the left hand rests
  // a window leaves out the bars it does not touch
  const w = E.firstOnsets(S, bs, 4, 8, 'B', [bs[6].t, bs[8].t]);
  assert.ok(w.every((n) => n.t >= bs[6].t - 1e-6));
});

test('random start: a bar of the range after the first, with notes, never the same twice in a row', () => {
  assert.equal(E.pickStart(S, bs, 4, 5, 'B', () => 0), null); // one bar: nowhere to start but the start
  for (let i = 0; i < 20; i++) {
    const b = E.pickStart(S, bs, 4, 8, 'B', () => i / 20);
    assert.ok(b > 4 && b < 8);
  }
  const first = E.pickStart(S, bs, 4, 8, 'B', () => 0);
  const again = E.pickStart(S, bs, 4, 8, 'B', () => 0, first);
  assert.notEqual(again, first);
  // the right hand of bars 1-4 plays in every bar; the left hand rests there
  assert.equal(E.pickStart(S, bs, 0, 4, 'L', () => 0), null);
  assert.ok(E.pickStart(S, bs, 0, 4, 'R', () => 0) > 0);
});

test('start in the middle runs to the end of the range; the lead-in is the bar before', () => {
  const w = E.startWin(bs, 4, 8, 6);
  assert.deepEqual(w, [bs[6].t, bs[8].t]);
  assert.deepEqual(E.startWin(bs, 60, bs.length, 62), [bs[62].t, bs[bs.length - 1].t + bs[bs.length - 1].len]);
  assert.deepEqual(E.leadWin(bs, 4, 6), [bs[5].t, bs[6].t]);
  assert.equal(E.leadWin(bs, 4, 4), null); // no bar before inside the range
});

test('preview: the next left-hand position shows in the last beat before the seam, not elsewhere', () => {
  // Shchedryk bars 5 -> 6: left hand G3 then F3 (0-based 4 -> 5)
  const last = bs[4].t + bs[4].len - 0.5;
  const base = { song: S, bs, map, from: 4, to: 8, hands: 'B' };
  const p = E.previewAt({ ...base, beat: last });
  assert.ok(p && p.bar === 5);
  assert.deepEqual(p.keys, map[5].first);
  assert.equal(E.previewAt({ ...base, beat: bs[4].t + 0.2 }), null); // first beat of the bar: not yet
  assert.equal(E.previewAt({ ...base, beat: last, hands: 'R' }), null); // right hand alone: no left hand to move
  // the last bar of the range has no seam inside it
  assert.equal(E.previewAt({ ...base, beat: bs[7].t + bs[7].len - 0.5 }), null);
  // after a clean crossing it fades out; an open seam keeps it
  assert.equal(E.previewAt({ ...base, beat: last, seam: () => ({ clean: 1, state: 'joining' }) }), null);
  assert.ok(E.previewAt({ ...base, beat: last, seam: () => ({ clean: 1, state: 'open' }) }));
  assert.ok(E.previewAt({ ...base, beat: last, seam: () => ({ clean: 0, state: 'new' }) }));
  // the hand stays where it is (bar 13 -> 14 of the same chord four times is a position change, bar 14 -> 15 too; bar 13 within itself is not a seam)
  const same = map.findIndex((m, i) => i > 0 && m.played && map[i - 1].played && JSON.stringify(map[i - 1].pos[map[i - 1].pos.length - 1].keys) === JSON.stringify(m.first));
  if (same > 0) assert.equal(E.previewAt({ ...base, from: same - 1, to: same + 2, beat: bs[same - 1].t + bs[same - 1].len - 0.5 }), null);
});

test('seam spots: bars whose entry is not joined yet, open first, left hand first when only its seam is open', () => {
  const rec = { open: { state: 'open', n: 3, cleanLong: 0, alone: { n: 3 }, entry: { n: 0 } }, join: { state: 'joining', n: 1, cleanLong: 1, alone: { n: 1 }, entry: { n: 0 } }, ok: { state: 'connected' }, none: { state: 'new', n: 0, alone: { n: 0 }, entry: { n: 0 } }, alone: { state: 'new', n: 0, alone: { n: 0 }, entry: { n: 2 } } };
  const by = { 'B|5': rec.open, 'B|6': rec.join, 'B|7': rec.ok, 'L|5': rec.open, 'R|5': rec.ok };
  const seam = (bar, h) => by[h + '|' + bar] || rec.none;
  const sp = E.seamSpots(S, bs, 4, 8, 'B', seam);
  assert.deepEqual(sp.map((x) => x.bar), [5, 6]); // 7 is connected, the bar after the range start 4 is 5
  assert.equal(sp[0].kind, 'seam');
  assert.equal(sp[0].title, 'Into bar 6');
  assert.equal(sp[0].lhFirst, true); // the left hand's seam is open, the right hand's is not
  assert.match(sp[0].why, /left hand goes first/);
  assert.equal(sp[1].lhFirst, false);
  assert.equal(sp[0].key, 'seam:' + Math.round(bs[5].t * 48)); // the key drill.js gives a seam spot: no duplicates
  assert.deepEqual(E.seamSpots(S, bs, 4, 8, 'R', seam), []); // the right hand's seam is joined, nothing else was played with it
  assert.equal(E.seamSpots(S, bs, 4, 8, 'L', seam)[0].lhFirst, false); // one hand alone: no ladder order to set
  // a seam never played anywhere is not offered; one played in short runs only is
  assert.deepEqual(E.seamSpots(S, bs, 4, 8, 'B', () => rec.none), []);
  assert.deepEqual(E.seamSpots(S, bs, 4, 8, 'B', () => rec.alone).length, 3);
});

test('left hand memory asks feed the memory facet of the left hand and never its notes status', () => {
  const H = 3600000, t0 = 1.7e12, bar = 4; // bar 5: G3 in the left hand
  const ask = (t, ok, hint = false) => ({ t, ex: 'next', bar, ok, hint, errs: ok ? 0 : 1, ms: 900 });
  const lhm = [ask(t0, true), ask(t0 + 13 * H, true), ask(t0 + 14 * H, true)];
  const F = E.barFacets([], S, { lhm });
  const L = F.bars[bar].L;
  assert.equal(L.memory, 1, 'three clean asks = memory 1 (from 2 asks)');
  assert.equal(L.flags.memory, true, 'two clean, one of them cold (13 h after the first)');
  assert.equal(L.flags.notes, false, 'the notes status is not lifted by it');
  assert.equal(L.shown, 'not-started', 'and the shown status stays where the real tries put it');
  // only the left hand, only its bar, a hint is not memory
  assert.equal(F.bars[bar].R.memory, null);
  assert.equal(F.bars[bar + 1].L.memory, null);
  const hint = E.barFacets([], S, { lhm: [ask(t0, true, true), ask(t0 + 13 * H, true, true)] }).bars[bar].L;
  assert.equal(hint.flags.memory, false);
  // not cold: two clean asks in a row on the same day are not Memorized
  const same = E.barFacets([], S, { lhm: [ask(t0, true), ask(t0 + H, true)] }).bars[bar].L;
  assert.equal(same.flags.memory, false);
  // the planner reads it too
  const ctx = E.guideContext(S, [], { now: t0 + 20 * H, tz: 0, lhm });
  assert.equal(ctx.F.bars[bar].L.flags.memory, true);
  // without it nothing changes
  assert.equal(E.barFacets([], S, {}).bars[bar].L.flags.memory, false);
});
