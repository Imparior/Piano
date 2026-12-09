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

test('playing on into the next bar does not shorten a long note (0.2.1 bug)', () => {
  // both hands, bar 5 of Shchedryk: G3 dotted half + RH Bb4 q, A4 e, Bb4 e, G4 q, then bar 6
  const r = createRhythm({ beatMs: BEAT });
  r.step(st(0, [{ m: 55, d: 3, h: 'L' }, { m: 70, d: 1, h: 'R' }]), 0, new Map([[55, 0], [70, 0]]), new Set([55, 70]));
  r.step(st(1, [{ m: 69, d: 0.5 }]), 750, new Map([[69, 750]]), new Set([55, 69]));
  r.release(70, 760);
  r.step(st(1.5, [{ m: 70, d: 0.5 }]), 900, new Map([[70, 900]]), new Set([55, 70]));
  r.step(st(2, [{ m: 67, d: 1 }]), 1000, new Map([[67, 1000]]), new Set([55, 67]));
  r.step(st(3, [{ m: 53, d: 3 }, { m: 70, d: 1 }]), 1700, new Map([[53, 1700], [70, 1700]]), new Set([55, 53, 70]));
  assert.equal(r.issues.length, 0);
  const is = r.release(55, 1710); // G3 down 1.71 s, needs 70 % of 3 s
  assert.equal(is && is.type, 'hold');
  assert.equal(is.need, 2100);
});

test('slow player holds long notes longer than needed: fine', () => {
  const r = createRhythm({ beatMs: BEAT });
  r.step(st(0, [{ m: 48, d: 3 }]), 0, new Map([[48, 0]]), new Set([48]));
  r.step(st(1, [{ m: 72, d: 1 }]), 1500, new Map([[72, 1500]]), new Set([48, 72]));
  assert.equal(r.release(72, 2400), null);
  assert.equal(r.release(48, 4000), null);
  assert.equal(r.step(st(3, [{ m: 74, d: 1 }]), 4100, new Map([[74, 4100]]), new Set([74])).length, 0);
  assert.equal(r.issues.length, 0);
});

test('need = 70 % of written length at the chosen tempo', () => {
  const at = (pct) => createRhythm({ beatMs: 60000 / ((120 * pct) / 100) }); // Shchedryk: q = 120 at 100 %
  assert.equal(at(60).needMs(1), 583); // quarter at 72 bpm
  assert.equal(at(60).needMs(2), 1167); // half
  assert.equal(at(60).needMs(3), 1750); // dotted half
  assert.equal(at(25).needMs(1), 1400); // 30 bpm
  assert.equal(at(25).needMs(3), 4200);
  assert.equal(at(100).needMs(3), 1050);
});

test('tempo change while a note is down changes what it needs', () => {
  const r = createRhythm({ beatMs: 833.33 });
  r.step(st(0, [{ m: 55, d: 3, h: 'L' }]), 0, new Map([[55, 0]]), new Set([55]));
  assert.equal(r.pending()[0].need, 1750);
  r.setBeatMs(2000);
  assert.equal(r.pending()[0].need, 4200);
  assert.equal(r.readyAt(), 4200);
  assert.equal(r.release(55, 3000).type, 'hold');
});

test('tick reports every note that is down with its own need and hand', () => {
  const r = createRhythm({ beatMs: BEAT });
  r.step(st(0, [{ m: 55, d: 3, h: 'L' }, { m: 70, d: 1, h: 'R' }]), 0, new Map([[55, 0], [70, 0]]), new Set([55, 70]));
  const a = r.tick(700);
  const g = a.find((x) => x.m === 55), b = a.find((x) => x.m === 70);
  assert.deepEqual([g.h, g.need, g.ok, b.h, b.need, b.ok], ['L', 2100, false, 'R', 700, true]);
  assert.equal(Math.round(g.frac * 100), 33);
  assert.equal(r.waiting(), true);
  assert.equal(r.tick(2100).every((x) => x.ok), true);
  assert.equal(r.waiting(), false);
});

test('one rush is one mistake', () => {
  // quarter let go at 0.3 beat, next note at 0.4 beat: hold mistake only
  const r = createRhythm({ beatMs: BEAT });
  r.step(st(0, [{ m: 60, d: 1 }]), 0, new Map([[60, 0]]), new Set([60]));
  assert.equal(r.release(60, 300).type, 'hold');
  assert.equal(r.step(st(1, [{ m: 62, d: 1 }]), 400, new Map([[62, 400]]), new Set([62])).length, 0);
  assert.equal(r.issues.length, 1);
  // next note at 0.4 beat while the quarter is still down, then let go: early mistake only
  const r2 = createRhythm({ beatMs: BEAT });
  r2.step(st(0, [{ m: 60, d: 1 }]), 0, new Map([[60, 0]]), new Set([60]));
  assert.equal(r2.step(st(1, [{ m: 62, d: 1 }]), 400, new Map([[62, 400]]), new Set([60, 62]))[0].type, 'early');
  assert.equal(r2.release(60, 450), null);
  assert.equal(r2.issues.length, 1);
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
