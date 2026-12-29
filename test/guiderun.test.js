// 0.52.0 Guided Learning runner rules (thread E): a block's steps on the song screen, the in-step cadence, offers, rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars } from '../js/engine/song.js';
import { guideContext, guideNext, guidePlan } from '../js/engine/guide.js';
import { blockSteps, stepAfter, withOffer, easierOffers, sitRows, sitLine, guideRows, gBlockLine, cleanRow } from '../js/engine/guiderun.js';
import { guideMemory } from '../js/engine/guide.js';

guideMemory(true); // from memory planning is off since 0.100.0; these tests check the path itself

const BS = bars(SONG), T0 = Date.UTC(2026, 11, 16, 14, 0), TZ = 300;
const ctx0 = () => guideContext(SONG, [], { now: T0, tz: TZ, guide: {} });

test('first sitting on an empty history: new material, listen + understand first, a wrong key waits', () => {
  const b = guideNext(ctx0(), { minutes: 30, type: 'normal', now: T0, start: T0, done: [] });
  assert.equal(b.kind, 'new');
  const st = blockSteps(b, SONG, BS);
  assert.equal(st[0].mode, 'listen');
  const ids = st.map((s) => s.id);
  assert.ok(ids.includes('memory'), ids.join());
  const play = st.filter((s) => s.mode === 'notes');
  assert.ok(play.length >= 1);
  for (const s of play) { assert.equal(s.stage, 'explore'); assert.equal(s.wait, true); }
  const mem = st.find((s) => s.id === 'memory');
  assert.equal(mem.mode, 'recall'); assert.equal(mem.wait, true); assert.equal(mem.need, 1);
  for (const s of st) { assert.ok(s.from >= 0 && s.to <= BS.length && s.to > s.from, s.id); }
  // bars 1-4: the left hand rests, so no hands-apart steps; the step is the right hand, stored as both hands
  assert.ok(!ids.includes('R') && !ids.includes('L'), ids.join());
  const b1 = st.find((s) => s.id === 'B');
  assert.equal(b1.hands, 'B'); assert.equal(b1.alone, 'R'); assert.equal(b1.title, 'Right hand');
  assert.ok(!easierOffers(b1).includes('hands'));
});

test('Light on an empty history plans nothing new', () => {
  const p = guidePlan(ctx0(), { minutes: 30, type: 'light', now: T0 });
  assert.equal(p.blocks.filter((b) => b.kind === 'new').length, 0);
});

test('one-try blocks end after one run, whatever it was', () => {
  for (const kind of ['cold', 'recheck', 'control']) {
    const b = { kind, from: 0, to: 4, hands: 'B', minutes: 2, wrongKey: 'wait' };
    const [s] = blockSteps(b, SONG, BS);
    assert.equal(s.mode, 'recall'); assert.ok(s.once);
    assert.deepEqual(stepAfter(b, s, [{ ok: false }]), { act: 'end', ok: false });
    assert.deepEqual(stepAfter(b, s, [{ ok: true }]), { act: 'end', ok: true });
  }
});

test('a step passes on one clean run; three failed bring one offer; time over while failing is marked', () => {
  const b = { kind: 'join', from: 4, to: 8, hands: 'B', minutes: 6, wrongKey: 'move' };
  const [s] = blockSteps(b, SONG, BS);
  assert.equal(s.need, 1); assert.equal(s.wait, false);
  assert.equal(stepAfter(b, s, [{ ok: true }]).act, 'pass');
  assert.equal(stepAfter(b, s, [{ ok: false }, { ok: true }]).act, 'pass');
  const off = stepAfter(b, s, [{ ok: false }, { ok: false }, { ok: false }]);
  assert.equal(off.act, 'offer'); assert.deepEqual(off.offers, ['smaller', 'hands']);
  assert.equal(stepAfter(b, s, [{ ok: false }, { ok: false }, { ok: false }, { ok: false }]).act, 'again');
  const t = stepAfter(b, s, [{ ok: true }, { ok: false }], { elapsedMin: 7 });
  assert.equal(t.act, 'again'); assert.ok(t.timeUp);
  // Practice this more: he asked for two more clean runs, the step waits for them
  assert.equal(stepAfter(b, { ...s, need: 3 }, [{ ok: false }, { ok: true }], { elapsedMin: 7, more: true }).act, 'again');
});

test('seam block: the jump is a beat window, one clean run per level, left hand first when asked', () => {
  const b = { kind: 'seam', bar: 12, from: 11, to: 13, hands: 'B', minutes: 5, lhFirst: true, wrongKey: 'move', ladder: [{ win: true, from: 11, to: 13 }, { from: 11, to: 13 }, { from: 10, to: 14 }, { from: 8, to: 16 }] };
  const st = blockSteps(b, SONG, BS);
  assert.equal(st[0].hands, 'L');
  const jump = st.find((s) => s.id === 'jump');
  assert.ok(Array.isArray(jump.win) && jump.win[1] > jump.win[0]);
  assert.equal(jump.win[0] < BS[12].t && jump.win[1] > BS[12].t, true);
  assert.ok(st.every((s) => s.need === 1));
  // a review of an old seam: the two bars around it, one try
  const one = blockSteps({ ...b, once: true }, SONG, BS);
  assert.deepEqual(one.map((s) => [s.from, s.to, s.once]), [[11, 13, true]]);
  assert.equal(st[st.length - 1].from, 8); assert.equal(st[st.length - 1].to, 16);
  assert.ok(!easierOffers(jump).includes('smaller')); // a window is not split
});

test('offers put easier steps in front of the step, which is played again after them', () => {
  const b = { kind: 'learn', from: 12, to: 16, hands: 'B', minutes: 6, wrongKey: 'move', steps: [{ id: 'B' }, { id: 'memory' }] };
  const st = blockSteps(b, SONG, BS);
  const sm = withOffer(st, 0, 'smaller');
  assert.equal(sm.steps.length, st.length + 2);
  assert.deepEqual([sm.steps[0].from, sm.steps[0].to, sm.steps[1].from, sm.steps[1].to], [12, 14, 14, 16]);
  assert.equal(sm.steps[2], st[0]);
  const hd = withOffer(st, 0, 'hands');
  assert.deepEqual(hd.steps.slice(0, 2).map((s) => s.hands), ['R', 'L']);
  const lt = withOffer(st, 1, 'letters');
  assert.equal(lt.steps[1].mode, 'notes'); assert.equal(lt.steps[2].mode, 'recall');
  assert.equal(withOffer(st, 0, 'letters').steps, st); // notes already: nothing easier of that kind
});

test('summary rows and words: ended by choice is never a failure', () => {
  assert.equal(sitLine({ kind: 'learn', end: 'choice', ok: null }), 'Ended by choice');
  assert.equal(sitLine({ kind: 'cold', end: 'done', ok: false }), 'Not yet');
  assert.equal(sitLine({ kind: 'seam', end: 'done', ok: true, tries: 4 }), 'Clean');
  assert.equal(sitLine({ kind: 'seam', end: 'skip' }), 'Skipped');
  const rows = sitRows([{ kind: 'seam', bar: 12, from: 11, to: 13, end: 'done', ok: true, tries: 3, ms: 150000 }]);
  assert.equal(rows[0].title, 'Join bars 12 and 13'); assert.equal(rows[0].min, 2.5);
  assert.match(gBlockLine({ kind: 'seam', bar: 12, from: 11, to: 13 }).title, /bars 12 and 13/);
  const p = guidePlan(ctx0(), { minutes: 10, type: 'normal', now: T0 });
  const r = guideRows(p);
  assert.equal(r.length, p.blocks.length);
  assert.ok(r.every((x) => x.title && x.min > 0));
  assert.equal(cleanRow([{ ok: false }, { ok: true }, { ok: true }]), 2);
});
