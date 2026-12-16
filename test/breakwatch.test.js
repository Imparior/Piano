import test from 'node:test';
import assert from 'node:assert/strict';
import { createBreakWatch } from '../js/engine/breakwatch.js';
const feedN = (w, n, t0, step, f) => { let r = false, t = t0; for (let i = 0; i < n; i++) { t += step; r = w.feed(f(i), t) || r; } return [t, r]; };
test('good playing never offers', () => {
  const w = createBreakWatch();
  const [, r] = feedN(w, 100, 0, 10000, () => ({ ok: true, ms: 1500 }));
  assert.equal(r, false);
});
test('worse for 5+ min offers once, then not for 15 min', () => {
  const w = createBreakWatch();
  let [t] = feedN(w, 8, 0, 10000, () => ({ ok: true, ms: 1500 }));
  let offers = 0;
  for (let i = 0; i < 60; i++) { t += 10000; if (w.feed({ ok: i % 4 === 0, ms: 3000 }, t)) offers++; }
  assert.equal(offers, 1);
});
test('one signal alone does not offer', () => {
  const w = createBreakWatch();
  let [t] = feedN(w, 8, 0, 10000, () => ({ ok: true, ms: 1500 }));
  let r = false;
  for (let i = 0; i < 60; i++) { t += 10000; r = w.feed({ ok: true, ms: 3000 }, t) || r; }
  assert.equal(r, false);
});
test('a pause over 3 min restarts the watch', () => {
  const w = createBreakWatch();
  let [t] = feedN(w, 8, 0, 10000, () => ({ ok: true, ms: 1500 }));
  for (let i = 0; i < 20; i++) { t += 10000; w.feed({ ok: false, ms: 3000 }, t); }
  t += 200000; w.feed({ ok: true, ms: 1500 }, t);
  assert.deepEqual(w.signals(), []);
});
