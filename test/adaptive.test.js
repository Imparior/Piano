import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  recordAnswer, weight, mastery, activePool, pickItem, weakest, median, topConfusion, newStat, DAY, PROMOTE_GAP,
} from '../js/engine/adaptive.js';
import { poolFor } from '../js/engine/tasks.js';

const T0 = Date.UTC(2026, 11, 7);
const lcg = (seed = 1) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

test('recordAnswer: clean fast answer moves up a box, error moves down and records confusion', () => {
  const items = {};
  recordAnswer(items, 'note:5', { ms: 1200, errs: 0, hints: 0 }, T0);
  assert.deepEqual(items['note:5'], { n: 1, first: 1, err: 0, hints: 0, streak: 1, avg: 1200, last: T0, box: 1, conf: {}, up: T0 });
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
  assert.equal(mastery({ ...newStat(), n: 4, first: 1, box: 1 }), 1);
  assert.equal(mastery({ ...newStat(), n: 4, first: 3, box: 2 }), 2);
  assert.equal(mastery({ ...newStat(), n: 10, first: 9, box: 3 }), 3);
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
    a: { ...newStat(), n: 5, first: 1, box: 0, last: T0 },
    b: { ...newStat(), n: 5, first: 5, box: 4, last: T0 },
    c: { ...newStat(), n: 5, first: 3, box: 2, last: T0 },
    d: newStat(),
  };
  assert.deepEqual(weakest(items, 8, T0), ['a', 'c']);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 3);
  assert.equal(median([]), 0);
});
