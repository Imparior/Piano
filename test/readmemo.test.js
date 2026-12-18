// 0.62.4 ("the app hangs" on the Fold): readSong keeps each log entry's read (readAttempt) while the entry is unchanged.
// A kept read must give exactly what a fresh read gives, every caller gets its own copy, and a thinned entry is read again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSong } from '../js/engine/mastery.js';
import { thinLog } from '../js/engine/songprogress.js';
import { buildHistory, SONGS } from './fixtures/songhistory.js';

const fresh = (log) => JSON.parse(JSON.stringify(log)); // new entry objects: nothing kept for them yet
const plain = (list) => JSON.parse(JSON.stringify(list));

test('a kept read equals a fresh read of the same log', () => {
  const { prog } = buildHistory();
  for (const s of Object.values(SONGS)) {
    const a = readSong(prog.log, s, { all: true });
    const b = readSong(prog.log, s, { all: true }); // second time: from what was kept
    assert.ok(a.length > 0 || s.id === 'ode', s.id + ' has runs');
    assert.deepEqual(plain(b), plain(a), s.id);
    assert.deepEqual(plain(readSong(fresh(prog.log), s, { all: true })), plain(a), s.id + ' vs fresh objects');
  }
});

test('each call gets its own objects: changing one result does not leak into the next read', () => {
  const { prog } = buildHistory();
  const s = SONGS.shchedryk;
  const a = readSong(prog.log, s);
  const want = plain(a);
  a.forEach((x) => { x.stage = 'changed'; x.lvl = 'changed'; x.counted = 'changed'; });
  assert.deepEqual(plain(readSong(prog.log, s)), want);
});

test('a thinned entry (keys dropped) is read again, as a fresh read of the thinned log gives', () => {
  const { prog } = buildHistory();
  const s = SONGS.shchedryk;
  readSong(prog.log, s, { all: true });
  const len = JSON.stringify(prog).length;
  const n = thinLog(prog, Math.floor(len * 0.8), len);
  assert.ok(n > 0, 'some runs were thinned');
  assert.deepEqual(plain(readSong(prog.log, s, { all: true })), plain(readSong(fresh(prog.log), s, { all: true })));
});

test('an entry changed in place (end, keys pushed) is read again', () => {
  const { prog } = buildHistory();
  const s = SONGS.shchedryk;
  const e = prog.log.filter((x) => x.song === s.id && Array.isArray(x.keys) && x.keys.length > 1).pop();
  readSong(prog.log, s, { all: true });
  e.keys.pop(); e.end = 'restarted'; e.ab = 1;
  assert.deepEqual(plain(readSong(prog.log, s, { all: true })), plain(readSong(fresh(prog.log), s, { all: true })));
});

test('a hold time set in place after the run ended (key let go late) is read again', () => {
  const { prog } = buildHistory();
  const s = SONGS.shchedryk;
  // a wrong key right next to a right one: held long it is a wrong key, let go fast it is a graze
  const e = prog.log.filter((x) => x.song === s.id && x.mode !== 'rhythm' && Array.isArray(x.keys) && x.keys.some((r) => r[5] === 1)).pop();
  const p = e.keys.filter((r) => r[5] === 1).pop();
  e.keys.push([p[0] + 10, p[1] + 1, 20, null, p[4], 0]);
  const before = plain(readSong(prog.log, s, { all: true }));
  e.keys[e.keys.length - 1][3] = 30; // let go after the run ended: set in place, same array
  const after = plain(readSong(prog.log, s, { all: true }));
  assert.notDeepEqual(after, before, 'the hold changes the read');
  assert.deepEqual(after, plain(readSong(fresh(prog.log), s, { all: true })));
});
