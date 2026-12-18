// Stage W2-C: tap tempo and the keys of Find My Tempo (js/engine/tap.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

test('tap tempo: median of the last taps, a pause starts a new count', () => {
  const tap = (bpm, n, t0 = 0) => Array.from({ length: n }, (_, i) => t0 + (i * 60000) / bpm);
  assert.equal(E.tapBpm(tap(90, 3)).ready, false, 'three taps are not enough');
  assert.equal(E.tapBpm(tap(90, 4)).bpm, 90);
  assert.equal(E.tapBpm(tap(76, 8)).bpm, 76);
  // one late tap does not move the median
  const t = tap(80, 8); t[5] += 180;
  assert.ok(Math.abs(E.tapBpm(t).bpm - 80) <= 1, 'a slow tap is an outlier: ' + E.tapBpm(t).bpm);
  // a pause of 3 s: only the taps after it count
  const a = [...tap(60, 5), ...tap(120, 4, 12000)];
  const r = E.tapBpm(a);
  assert.equal(r.bpm, 120);
  assert.equal(r.n, 4);
  const after = E.tapBpm([...tap(60, 5), 20000]);
  assert.equal(after.n, 1);
  assert.equal(after.ready, false);
  // outside 30..240: no bpm, but said why
  const slow = E.tapBpm(tap(25, 5));
  assert.equal(slow.bpm, null);
  assert.equal(slow.out, true);
  assert.equal(E.tapBpm(tap(300, 5)).out, true);
});

const bar = (i) => ({ t: i * 3, m: 72 }); // one note per quarter, three a bar
const song = [];
for (let i = 0; i < 12; i++) song.push({ t: i, m: 60 + (i % 5) });

test('matchKeys: right keys in order, wrong keys and repeats skipped', () => {
  const keys = song.map((n, i) => ({ ms: 1000 + i * 700, m: n.m }));
  keys.splice(4, 0, { ms: 1000 + 3.5 * 700, m: 50 }); // a wrong key between two notes
  const r = E.matchKeys(song, keys);
  assert.equal(r.matched, 12);
  assert.equal(r.wrong, 1);
  assert.ok(r.done);
  assert.deepEqual(r.pts[3], [3, 1000 + 3 * 700]);
});

test('matchKeys: a chord counts once, a missed note leaves a gap in the points', () => {
  const notes = [{ t: 0, m: 60 }, { t: 0, m: 64 }, { t: 1, m: 62 }, { t: 2, m: 65 }, { t: 3, m: 67 }];
  const keys = [{ ms: 100, m: 64 }, { ms: 130, m: 60 }, { ms: 800, m: 62 }, { ms: 2200, m: 67 }];
  const r = E.matchKeys(notes, keys);
  assert.equal(r.matched, 3, 'onsets 0, 1 and 3 matched, onset 2 missed');
  assert.equal(r.total, 4);
  assert.equal(r.wrong, 0, 'the chord keys and the later note all belong to an onset');
});

test('Find My Tempo: own tempo from a free play with a stop and a wrong key', () => {
  // quarters and eighths at 88 bpm (682 ms), a stop of 900 ms before beat 8, wrong key at 5
  const notes = [];
  let b = 0;
  for (let i = 0; i < 20; i++) { notes.push({ t: b, m: 60 + (i % 7) }); b += i % 3 === 2 ? 0.5 : 1; }
  const mpb = 682;
  const keys = [];
  notes.forEach((n, i) => {
    const stop = n.t >= 8 ? 900 : 0;
    keys.push({ ms: 1000 + n.t * mpb + stop + (i % 2 ? 4 : -3), m: n.m });
    if (i === 5) keys.push({ ms: 1000 + n.t * mpb + 200, m: 30 });
  });
  const mt = E.matchKeys(notes, keys);
  assert.equal(mt.matched, notes.length);
  const t = E.tempoOf([mt.pts]);
  assert.ok(t, 'tempo read');
  assert.ok(Math.abs(t.bpm - 88) < 2, 'about 88 bpm: ' + t.bpm);
  assert.ok(t.stops.length >= 1, 'the stop is left out and reported');
  assert.equal(t.off, false);
  const start = E.startTempo(t.bpm, 84);
  assert.equal(start, 74, '85 % of 88 = 74.8 -> 74, below the written 84');
});

test('Find My Tempo: too few notes read nothing, key presses are not a tempo', () => {
  const few = E.matchKeys(song.slice(0, 3), [{ ms: 0, m: 60 }, { ms: 500, m: 61 }, { ms: 1000, m: 62 }]);
  assert.equal(E.tempoOf([few.pts]), null);
  // eighths played as long as quarters: key speed, not the written rhythm
  const notes = [];
  let b = 0;
  for (let i = 0; i < 24; i++) { notes.push({ t: b, m: 60 + (i % 7) }); b += i % 2 ? 0.5 : 1; }
  const keys = notes.map((n, i) => ({ ms: i * 500, m: n.m }));
  const t = E.tempoOf([E.matchKeys(notes, keys).pts]);
  assert.ok(t && t.off && t.even, 'the rhythm check says the notes were not played as written');
  assert.equal(t.conf, 'low');
});
