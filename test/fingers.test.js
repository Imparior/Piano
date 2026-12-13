// Personal fingering (0.37.0): a layer over the written fingers, per song + hand + arrangement, never in the song data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyFingers, applyFingers, setFinger, resetFingers, fOf, countMine, mergeFingers, fpSongKey, validFingers } from '../js/engine/fingers.js';
import { withPattern, hasPatterns } from '../js/engine/accomp.js';
import { sliceNotes, bars } from '../js/engine/song.js';
import { ODE } from '../js/songs/lessonsongs.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { backupExtras, toBackup, emptyData } from '../js/engine/store.js';

const copy = (s) => ({ ...s, notes: s.notes.map((n) => ({ ...n })) });

test('a set finger is shown by fOf, the written one stays and is never serialised', () => {
  const s = copy(SHCHEDRYK), st = emptyFingers();
  const n = s.notes.find((x) => x.h === 'R' && x.f !== 1);
  const orig = n.f;
  setFinger(st, s, n, 1);
  assert.equal(fOf(n), 1);
  assert.equal(n.f, orig);
  assert.equal(JSON.parse(JSON.stringify(n)).pf, undefined, 'pf is not enumerable');
  assert.equal({ ...n }.pf, undefined, 'a copy of a note has no personal finger');
  assert.equal(countMine(s), 1);
  // a fresh copy of the same song gets it back from the store
  const s2 = applyFingers(st, copy(SHCHEDRYK));
  assert.equal(fOf(s2.notes[s.notes.indexOf(n)]), 1);
});

test('the original finger or null removes the entry; chord keys are separate', () => {
  const s = copy(SHCHEDRYK), st = emptyFingers();
  const t = s.notes.find((x, i, a) => a.filter((y) => y.h === x.h && y.t === x.t).length > 1);
  const ch = s.notes.filter((y) => y.h === t.h && y.t === t.t);
  setFinger(st, s, ch[0], ch[0].f === 5 ? 4 : 5);
  setFinger(st, s, ch[1], ch[1].f === 3 ? 2 : 3);
  assert.equal(countMine(s), 2);
  setFinger(st, s, ch[0], ch[0].f);
  assert.equal(countMine(s), 1);
  assert.equal(fOf(ch[0]), ch[0].f);
  setFinger(st, s, ch[1], null);
  assert.equal(countMine(s), 0);
  assert.deepEqual(st.s, {});
});

test('reset a bar, reset the piece', () => {
  const s = copy(SHCHEDRYK), st = emptyFingers(), bs = bars(s);
  const b1 = sliceNotes(s, 0, 1, 'B', bs), b2 = sliceNotes(s, 1, 2, 'B', bs);
  for (const n of [...b1, ...b2]) setFinger(st, s, n, n.f === 2 ? 3 : 2);
  assert.equal(countMine(s), b1.length + b2.length);
  resetFingers(st, s, b1);
  assert.equal(countMine(s), b2.length);
  assert.ok(b1.every((n) => fOf(n) === n.f));
  resetFingers(st, s);
  assert.equal(countMine(s), 0);
  assert.deepEqual(st.s, {});
});

test('right hand shared by left-hand patterns; left hand per pattern', () => {
  if (!hasPatterns(ODE)) return;
  const pats = ODE.lhp.pats, a = withPattern(ODE, pats[0]), b = withPattern(ODE, pats[1] || pats[0]), st = emptyFingers();
  assert.equal(fpSongKey(a, 'R'), fpSongKey(b, 'R'));
  const r = a.notes.find((n) => n.h === 'R');
  setFinger(st, a, r, r.f === 1 ? 2 : 1);
  applyFingers(st, b);
  assert.equal(fOf(b.notes.find((n) => n.h === 'R' && n.t === r.t && n.m === r.m)), fOf(r));
  if (pats.length > 1) assert.notEqual(fpSongKey(a, 'L'), fpSongKey(b, 'L'));
});

test('another arrangement does not take the fingers', () => {
  const s = copy(SHCHEDRYK), st = emptyFingers();
  const n = s.notes.find((x) => x.h === 'R');
  setFinger(st, s, n, n.f === 1 ? 2 : 1);
  const other = copy(SHCHEDRYK); other.notes = other.notes.map((x) => ({ ...x }));
  other.notes[other.notes.length - 1] = { ...other.notes[other.notes.length - 1], m: other.notes[other.notes.length - 1].m + 1, h: 'R' };
  applyFingers(st, other);
  assert.equal(countMine(other), 0);
});

test('backup carries fingers; restore fills what this device has not set', () => {
  const s = copy(SHCHEDRYK), mine = emptyFingers(), inc = emptyFingers();
  const [n1, n2] = s.notes.filter((x) => x.h === 'R');
  setFinger(mine, s, n1, 1);
  setFinger(inc, s, n1, 2);
  setFinger(inc, s, n2, n2.f === 3 ? 4 : 3);
  const ex = backupExtras(toBackup(emptyData(), { songs: { fingers: inc } }));
  assert.ok(ex && validFingers(ex.fingers));
  const m = mergeFingers(mine, ex.fingers);
  assert.equal(m.added, 1);
  applyFingers(m.store, s);
  assert.equal(fOf(n1), 1);
  assert.equal(fOf(n2), n2.f === 3 ? 4 : 3);
});
