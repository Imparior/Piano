import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  recordAnswer, weight, mastery, activePool, pickItem, weakest, median, topConfusion, newStat, DAY, PROMOTE_GAP, depReasons, indAcc,
} from '../js/engine/adaptive.js';
import { poolFor } from '../js/engine/tasks.js';

const T0 = Date.UTC(2026, 11, 7);
const lcg = (seed = 1) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

test('recordAnswer: clean fast answer moves up a box, error moves down and records confusion', () => {
  const items = {};
  recordAnswer(items, 'note:5', { ms: 1200, errs: 0, hints: 0 }, T0);
  assert.deepEqual(items['note:5'], { n: 1, first: 1, err: 0, hints: 0, streak: 1, avg: 1200, last: T0, box: 1, conf: {}, up: T0, ind: { n: 1, first: 1, last: T0 } });
  recordAnswer(items, 'note:5', { ms: 1200 }, T0 + 1);
  assert.equal(items['note:5'].box, 2);
  recordAnswer(items, 'note:5', { ms: 2500, errs: 1, wrong: [4] }, T0 + 2);
  const s = items['note:5'];
  assert.equal(s.box, 1);
  assert.equal(s.streak, 0);
  assert.equal(s.err, 1);
  assert.deepEqual(s.conf, { 4: 1 });
  assert.equal(topConfusion(s), 4);
  recordAnswer(items, 'note:5', { ms: 1000 }, T0 + 3); // clean answer decays confusion
  assert.deepEqual(items['note:5'].conf, {});
  assert.equal(topConfusion(items['note:5']), null);
});

test('recordAnswer: boxes 3 and 4 need time, not just more clean answers in one round', () => {
  const items = {}, k = 'note:0', ok = { ms: 1000 };
  for (let i = 0; i < 6; i++) recordAnswer(items, k, ok, T0 + i * 1000);
  assert.equal(items[k].box, 2); // stops at 2 inside one session
  assert.equal(mastery(items[k]), 2); // learning, not solid
  recordAnswer(items, k, ok, T0 + PROMOTE_GAP[3] - 60000);
  assert.equal(items[k].box, 2);
  recordAnswer(items, k, ok, T0 + DAY); // next day
  assert.equal(items[k].box, 3);
  assert.equal(mastery(items[k]), 3);
  recordAnswer(items, k, ok, T0 + 2 * DAY);
  assert.equal(items[k].box, 3); // box 4 needs three more days
  recordAnswer(items, k, ok, T0 + 4 * DAY + 1000);
  assert.equal(items[k].box, 4);
  // stats saved before this rule have no `up`: the last practice time stands in
  const old = { 'note:2': { ...newStat(), n: 4, first: 4, box: 2, last: T0 } };
  recordAnswer(old, 'note:2', ok, T0 + 1000);
  assert.equal(old['note:2'].box, 2);
  recordAnswer(old, 'note:2', ok, T0 + DAY);
  assert.equal(old['note:2'].box, 3);
});

test('recordAnswer: slow, hinted and skipped answers', () => {
  const items = {};
  recordAnswer(items, 'chord:major:C', { ms: 5000 }, T0); // chord threshold is 6 s
  assert.equal(items['chord:major:C'].box, 1);
  recordAnswer(items, 'note:0', { ms: 5000 }, T0); // note threshold is 3 s: clean but slow
  assert.equal(items['note:0'].box, 0);
  assert.equal(items['note:0'].first, 1);
  recordAnswer(items, 'note:0', { ms: 1000, hints: 2 }, T0);
  assert.equal(items['note:0'].first, 1);
  assert.equal(items['note:0'].box, 0);
  recordAnswer(items, 'note:0', { skipped: true }, T0);
  assert.equal(items['note:0'].n, 3);
  assert.equal(items['note:0'].avg, Math.round(5000 * 0.7 + 1000 * 0.3)); // skip does not touch time
  recordAnswer(items, 'note:2', { ms: 120000 }, T0); // a long pause is capped
  assert.equal(items['note:2'].avg, 15000);
});

test('weight: new > weak > solid, slow and confused count, due items come back', () => {
  const weak = { ...newStat(), n: 5, first: 2, box: 0, avg: 2000, last: T0 };
  const solid = { ...newStat(), n: 20, first: 19, box: 4, avg: 1200, last: T0 };
  assert.ok(weight(undefined, T0) > weight(solid, T0));
  assert.ok(weight(weak, T0) > weight(undefined, T0));
  assert.ok(weight(solid, T0) >= 0.35);
  assert.ok(weight({ ...weak, avg: 6000 }, T0, 2000) > weight(weak, T0, 2000));
  assert.ok(weight({ ...weak, conf: { 4: 1 } }, T0) > weight(weak, T0));
  assert.ok(weight(solid, T0 + 40 * DAY) > weight(solid, T0));
});

test('mastery levels', () => {
  assert.equal(mastery(undefined), 0);
  assert.equal(mastery({ ...newStat(), n: 4, first: 1, box: 1, ind: { n: 4, first: 1, last: 0 } }), 1);
  assert.equal(mastery({ ...newStat(), n: 4, first: 3, box: 2, ind: { n: 4, first: 3, last: 0 } }), 2);
  assert.equal(mastery({ ...newStat(), n: 10, first: 9, box: 3, ind: { n: 10, first: 9, last: 0 } }), 3);
  // legacy counters do not decide: 9 of 10 counting retries, 2 of 5 alone = weak
  assert.equal(mastery({ ...newStat(), n: 10, first: 9, box: 3, ind: { n: 5, first: 2, last: 0 } }), 1);
  assert.equal(mastery({ ...newStat(), n: 6, first: 6, box: 2 }), 1, 'answered, but never alone');
});

test('independent attempts (0.16.0): only they count in ind, a dependent success never moves up, an error still moves down', () => {
  assert.equal(depReasons({}), null);
  assert.deepEqual(depReasons({ again: true, hint: true }), ['again', 'hint']);
  assert.deepEqual(depReasons({ same: true, teach: true }), ['same', 'teach']);
  const items = {}, k = 'chord:major:C';
  recordAnswer(items, k, { ms: 1000, dep: ['teach'] }, T0);
  recordAnswer(items, k, { ms: 1000, dep: ['same'] }, T0 + 1);
  recordAnswer(items, k, { ms: 1000, dep: ['again'] }, T0 + 2);
  assert.equal(items[k].box, 0, 'three dependent clean answers: still box 0');
  assert.deepEqual([items[k].n, items[k].first, items[k].ind.n, items[k].ind.first], [3, 3, 0, 0], 'legacy counts them, ind does not');
  assert.equal(indAcc(items[k]), null);
  recordAnswer(items, k, { ms: 1000 }, T0 + 3);
  assert.equal(items[k].box, 1);
  assert.deepEqual(items[k].ind, { n: 1, first: 1, last: T0 + 3 });
  recordAnswer(items, k, { ms: 1000, errs: 2, dep: ['again'] }, T0 + 4);
  assert.equal(items[k].box, 0, 'a dependent error still moves down');
  assert.equal(items[k].ind.n, 1);
  recordAnswer(items, k, { ms: 0, skipped: true }, T0 + 5);
  assert.deepEqual(items[k].ind, { n: 2, first: 1, last: T0 + 5 }, 'an independent skip is a failed first try');
  // an item seen only with help is weighted like a weak one
  const helped = { ...newStat(), n: 8, first: 8, box: 2, last: T0, ind: { n: 0, first: 0, last: 0 } };
  const alone = { ...newStat(), n: 8, first: 8, box: 2, last: T0, ind: { n: 8, first: 8, last: T0 } };
  assert.ok(weight(helped, T0) > weight(alone, T0));
});

test('pickItem avoid: a chord rep counts as its chord', () => {
  const pool = ['chord:major:C', 'chord:major:G'];
  for (let i = 0; i < 20; i++) assert.equal(pickItem(pool, {}, { avoid: 'chord:major:C:1@3', unlock: false, rnd: () => i / 20 }), 'chord:major:G');
});

test('activePool: starts with 3, unlocks one more as items settle', () => {
  const pool = poolFor('note', { notes: { keys: 'All' } });
  const items = {};
  assert.deepEqual(activePool(pool, items), ['note:0', 'note:5', 'note:4']);
  items['note:0'] = { ...newStat(), n: 3, first: 3, box: 2, last: T0 };
  assert.deepEqual(activePool(pool, items), ['note:0', 'note:5', 'note:4', 'note:11']);
  items['note:5'] = { ...newStat(), n: 3, first: 0, box: 0, last: T0 };
  items['note:4'] = { ...newStat(), n: 3, first: 0, box: 0, last: T0 };
  items['note:11'] = { ...newStat(), n: 3, first: 0, box: 0, last: T0 };
  assert.deepEqual(activePool(pool, items), ['note:0', 'note:5', 'note:4', 'note:11']); // 3 open: no new
});

test('pickItem: respects unlock, avoid and weights', () => {
  const pool = poolFor('note', { notes: { keys: 'White' } });
  const rnd = lcg(7);
  const counts = {};
  for (let i = 0; i < 300; i++) {
    const k = pickItem(pool, {}, { now: T0, rnd });
    counts[k] = (counts[k] || 0) + 1;
  }
  assert.deepEqual(Object.keys(counts).sort(), ['note:0', 'note:4', 'note:5']);
  for (let i = 0; i < 50; i++) assert.notEqual(pickItem(pool, {}, { now: T0, rnd, avoid: 'note:0' }), 'note:0');
  const all = new Set();
  for (let i = 0; i < 300; i++) all.add(pickItem(pool, {}, { now: T0, rnd, unlock: false }));
  assert.equal(all.size, 7);
  assert.equal(pickItem(['note:0'], {}, { now: T0, avoid: 'note:0' }), 'note:0');
  assert.equal(pickItem([], {}, { now: T0 }), null);
});

test('pickItem: weak item is picked more often than solid ones', () => {
  const pool = ['note:0', 'note:5', 'note:4'];
  const solid = { ...newStat(), n: 20, first: 20, box: 4, avg: 1000, last: T0 };
  const items = { 'note:0': solid, 'note:5': { ...solid }, 'note:4': { ...newStat(), n: 6, first: 1, box: 0, avg: 3000, last: T0, conf: { 5: 2 } } };
  const rnd = lcg(3);
  let weak = 0;
  for (let i = 0; i < 1000; i++) if (pickItem(pool, items, { now: T0, rnd }) === 'note:4') weak++;
  assert.ok(weak > 700, 'weak picked ' + weak);
  assert.ok(weak < 1000, 'solid items still come back');
});

test('a simulated learner unlocks the whole pool', () => {
  const pool = poolFor('note', { notes: { keys: 'All' } });
  const items = {};
  const rnd = lcg(11);
  let avoid = null;
  for (let i = 0; i < 400; i++) {
    const k = pickItem(pool, items, { now: T0 + i * 10000, rnd, avoid });
    const right = rnd() < 0.85;
    recordAnswer(items, k, right ? { ms: 1500 } : { ms: 3000, errs: 1, wrong: [0] }, T0 + i * 10000);
    avoid = k;
  }
  assert.equal(Object.keys(items).length, 12);
});

test('weakest and median', () => {
  const items = {
    a: { ...newStat(), n: 5, first: 1, box: 0, last: T0, ind: { n: 5, first: 1, last: T0 } },
    b: { ...newStat(), n: 5, first: 5, box: 4, last: T0, ind: { n: 5, first: 5, last: T0 } },
    c: { ...newStat(), n: 5, first: 3, box: 2, last: T0, ind: { n: 5, first: 3, last: T0 } },
    d: newStat(),
  };
  assert.deepEqual(weakest(items, 8, T0), ['a', 'c']);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 3);
  assert.equal(median([]), 0);
});

// 0.22.5, check thread: items that were answered slowly or wrong weigh more than new ones, so a round went on with
// two of them strictly in turn (7 % of all windows of four tasks; "F4 C4 F4 C4" as the opening of a round)
test('pickItem: no A B A B runs while other items can come', () => {
  let s = 12345; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const pool = ['pitch:60', 'pitch:65', 'pitch:67', 'pitch:72', 'pitch:53', 'pitch:48', 'pitch:55'];
  let abab = 0, total = 0;
  for (let k = 0; k < 200; k++) {
    const items = {}; let now = 1e12, avoid = null; const seq = [];
    for (let i = 0; i < 20; i++) {
      const key = pickItem(pool, items, { now, rnd, avoid, open: 5 });
      assert.notEqual(key, avoid);
      recordAnswer(items, key, { ms: 3600, errs: rnd() < 0.15 ? 1 : 0, hints: 0, skipped: false, wrong: [] }, now);
      seq.push(key); avoid = key; now += 4000;
    }
    for (let i = 3; i < seq.length; i++) { total++; if (seq[i] === seq[i - 2] && seq[i - 1] === seq[i - 3]) abab++; }
  }
  assert.ok(abab / total < 0.03, `A B A B in ${((abab / total) * 100).toFixed(1)} % of the windows`);
  // with two items there is nothing else to show: it still answers
  assert.equal(pickItem(['note:0', 'note:5'], {}, { avoid: 'note:0' }), 'note:5');
});

test('pickItem: three items in rotation do not go A B A B (2026-12-11, Read notes G4 C5 G4 C5 G4)', () => {
  const pool = ['note:0', 'note:4', 'note:7', 'note:11', 'note:2', 'note:5', 'note:9'];
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let abab = 0;
  for (let g = 0; g < 400; g++) {
    const items = {}, seq = [];
    let now = 1e12, avoid = null;
    for (let i = 0; i < 20; i++) {
      const k = pickItem(pool, items, { now, rnd, avoid });
      const ok = rnd() < 0.7;
      recordAnswer(items, k, { errs: ok ? 0 : 1, ms: 1500 + rnd() * 1000, wrong: ok ? [] : [1] }, now);
      seq.push(k); avoid = k; now += 3000;
    }
    for (let i = 3; i < seq.length; i++) if (seq[i] === seq[i - 2] && seq[i - 1] === seq[i - 3]) abab++;
  }
  assert.ok(abab / 400 < 0.4, 'A B A B per 20-task round: ' + (abab / 400).toFixed(2) + ' (0.85 before)');
});
