// The words of a Flow pass and the stage switch
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as E from '../js/engine/index.js';
import { flowLine, flowResult, flowSum } from '../js/flowview.js';
import { songTabs, tabOf } from '../js/frameview.js';
import { songStaff } from '../js/staffview.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';

const F = JSON.parse(fs.readFileSync(new URL('./fixtures/flow-reference.json', import.meta.url)));
const bars = E.bars(SONG);
function pass(keys, from = F.from, to = F.to) {
  const p = E.createPass({ notes: E.sliceNotes(SONG, from, to, 'B'), bars, from, to, bm: 700 });
  for (const [t, m] of keys) p.press(m, t);
  const x = p.result();
  return { r: x.r, errs: x.errs, from: x.from, to, bar: x.bar, end: null };
}
const model = (o) => ({ live: false, wait: 'after', loop: false, show: true, note: '', recall: false, empty: false, from: F.from, to: F.to, hands: 'B', ...o });

test('the reference try: the pauses named, the numbers of the hand-off', () => {
  const q = flowSum(pass(F.keys));
  assert.equal(q.title, 'You wait before every new bar');
  assert.match(q.sub, /^All notes are right and your own tempo is 85 bpm\. About 0\.6 s is lost each time\.$/);
  assert.deepEqual(q.nums.map((x) => x.join(' ')), ['100 % right notes', '92 % in time', '0 of 3 bar lines without a wait', '85 your bpm']);
  assert.deepEqual(q.more, [['No stopping', '81 %']]);
});

test('few notes: no percentages of the rhythm, the result says why', () => {
  const q = flowSum(pass(F.keys.slice(0, 6)));
  assert.match(q.sub, /Too short to measure the rhythm/);
  assert.ok(!q.nums.some(([, l]) => /in time|bar line|bpm/.test(l)));
});

test('the line of words and the card follow the state', () => {
  const res = pass(F.keys);
  assert.match(flowLine(model({ wait: 'open', show: false })), /Play when you want, at your own speed/);
  assert.match(flowLine(model({ live: true, res })), /Playing/);
  assert.equal(flowResult(model({ live: true, res })), '');
  assert.match(flowLine(model({ res, loop: true, show: false })), /The next pass starts when you play/);
  assert.match(flowLine(model({ res })), /<span class="neg">You wait before every new bar\.<\/span> All notes are right\./);
  assert.match(flowResult(model({ res })), /<b class="num">0 of 3<\/b><span>bar lines without a wait/);
  assert.match(flowLine(model({ note: '<b>', wait: 'open', show: false })), /&lt;b&gt;/);
});

test('Flow is a tab only where it can be used, and the frame has one tab on', () => {
  assert.ok(!songTabs('learn', { flow: false }).includes('axFlow'));
  assert.ok(!songTabs('learn', { scored: false }).includes('axFlow'));
  assert.match(songTabs(tabOf('notes', false)), /aria-pressed="false"[^>]*id="axFlow"/);
  const on = songTabs(tabOf('recall', true));
  assert.match(on, /aria-pressed="true"[^>]*id="axFlow"/);
  assert.match(on, /aria-pressed="false"[^>]*id="axLearn"/);
  assert.equal(on.match(/aria-pressed="true"/g).length, 1);
});

test('from memory the staff keeps its size while the notes come out, and the cursor knows its columns', () => {
  const o = { song: SONG, bars, label: (m) => E.songLabel(SONG, m), from: 16, to: 20, hands: 'B', widthPx: 860, fingers: true, guides: true, mode: 'recall', show: 'all', past: new Set(), cursor: true };
  const size = (r) => r.systems.map((s) => s.html.match(/viewBox="[^"]+"/)[0]).join();
  const all = songStaff(o), none = songStaff({ ...o, ghost: new Set(SONG.notes) });
  assert.equal(size(none), size(all));
  const heads = none.systems[0].html.match(/<g class="nt[^"]*"/g);
  assert.ok(heads.length && heads.every((x) => / gh/.test(x)));
  const s = all.systems[0], a = s.colAt(bars[16].t), b = s.colAt(bars[17].t);
  assert.ok(b.x > a.x && a.w >= 22); // the column of the 0.103.0 look: wider than a head (12) with its dot
});
