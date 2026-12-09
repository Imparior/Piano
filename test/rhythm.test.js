import test from 'node:test';
import assert from 'node:assert/strict';
import { createRhythm } from '../js/engine/rhythm.js';

const st = (t, notes) => ({ t, ids: notes.map((n) => n.m), notes: notes.map((n) => ({ t, ...n })) });
const BEAT = 1000;

test('long note let go too early is a hold mistake', () => {
  const r = createRhythm({ beatMs: BEAT });
  r.step(st(0, [{ m: 48, d: 3 }]), 0, new Map([[48, 0]]), new Set([48]));
  const is = r.release(48, 1000);
  assert.equal(is.type, 'hold');
  assert.equal(is.need, 2100);
});

test('long note held long enough is fine, and so is a short note', () => {
  const r = createRhythm({ beatMs: BEAT });
  r.step(st(0, [{ m: 48, d: 3 }, { m: 72, d: 0.5 }]), 0, new Map([[48, 0], [72, 0]]), new Set([48, 72]));
  assert.equal(r.release(72, 50), null);
  assert.equal(r.release(48, 2200), null);
});

test('slow player: note counts as held once the step where it ends is played', () => {
  const r = createRhythm({ beatMs: BEAT });
  r.step(st(0, [{ m: 48, d: 3 }]), 0, new Map([[48, 0]]), new Set([48]));
  r.step(st(1, [{ m: 72, d: 1 }]), 900, new Map([[72, 900]]), new Set([48, 72]));
  assert.equal(r.waiting(), true);
  r.step(st(3, [{ m: 74, d: 1 }]), 1500, new Map([[74, 1500]]), new Set([48, 74]));
  assert.equal(r.release(48, 1600), null); // step at beat 3 reached the end of the 3-beat note
});

test('rest: rushing is an early mistake, waiting is not', () => {
  const r = createRhythm({ beatMs: BEAT });
  r.step(st(0, [{ m: 60, d: 1 }]), 0, new Map([[60, 0]]), new Set([60]));
  const out = r.step(st(2, [{ m: 62, d: 1 }]), 600, new Map([[62, 600]]), new Set());
  assert.equal(out.some((x) => x.type === 'early'), true);
  const r2 = createRhythm({ beatMs: BEAT });
  r2.step(st(0, [{ m: 60, d: 1 }]), 0, new Map([[60, 0]]), new Set([60]));
  assert.equal(r2.step(st(2, [{ m: 62, d: 1 }]), 5000, new Map([[62, 5000]]), new Set([62])).length, 0);
});

test('consecutive steps one beat apart are not checked for rushing', () => {
  const r = createRhythm({ beatMs: BEAT });
  r.step(st(0, [{ m: 60, d: 0.5 }]), 0, new Map(), new Set());
  assert.equal(r.step(st(0.5, [{ m: 62, d: 0.5 }]), 50, new Map(), new Set()).length, 0);
});

test('note released before its step completed is judged by its hold', () => {
  const r = createRhythm({ beatMs: BEAT });
  const out = r.step(st(0, [{ m: 60, d: 2 }]), 100, new Map([[60, 0]]), new Set(), new Map([[60, 200]]));
  assert.equal(out[0].type, 'hold');
});
