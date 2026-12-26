// The text of a recording for the backup repository (0.97.0), and how a sync writes it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { makeSong } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { recIndex, recPath, recSig, recText } from '../js/rec/repotext.js';
import { ghMock } from './fixtures/ghmock.js';

const song = { ...makeSong({ id: 'tune', title: 'Tune (test)', bpm: 60, rh: 'C4:1 D4:1 E4:1 F4:1 | G4:1 A4:1 B4:1 C5:1 | D5:1 E5:1 F5:1 G5:1', lh: '' }) };
const keys = [[0, 60, 70, 500, 0, 1], [1000, 62, 71, 500, 1, 1], [2000, 64, 72, 500, 2, 1], [2500, 66, 40, 100, 3, 0], [3000, 65, 73, 500, 3, 1], [4000, 67, 74, 500, 4, 1], [5000, 69, 75, 500, 5, 1]];
const attempt = { id: 'e1', t: new Date(2026, 11, 24, 22, 45, 30).getTime(), song: 'tune', range: '0-3', hands: 'R', mode: 'notes', bpm: 60, tempo: 100, errs: 1, ms: 9500, keys, ped: [], arr: songHash(song) };
const row = { id: 'r1', t: new Date(2026, 11, 24, 22, 45, 7).getTime(), name: 'Tune', mode: 'man', ms: 20000, from: 0,
  tries: [{ id: 'e1', song: 'tune', arr: songHash(song), from: 0, to: 3, hands: 'R', mode: 'notes', bpm: 60, tempo: 100, errs: 1, n: 7, a: 5000 }],
  ev: [[1000, 48, 60, 20], [1500, 48, 0, 20], ...keys.flatMap((k) => [[5000 + k[0], k[1], k[2], 20], [5000 + k[0] + k[3], k[1], 0, 20]]), [6000, -64, 1], [7000, -64, 0]].sort((a, b) => a[0] - b[0]) };
const about = { tries: new Map([['e1', attempt]]), songOf: (id) => (id === 'tune' ? song : null), offset: { ms: 0, from: 'none' } };

test('the text of a recording: summary, bar by bar, free keys, pedal; no sound file is named', () => {
  const r = recText(row, about);
  assert.equal(r.file, '2026-12-24_22-45-07.md');
  assert.match(r.text, /^# Tune, bars 1-3, right hand\n/);
  assert.match(r.text, /### Bar 1, at 5\.00 s\nwritten: 1 R C4 1 \| 2 R D4 1 \| 3 R E4 1 \| 4 R F4 1\nplayed: 5\.00 C4 v70 0\.50s @1 \|/);
  assert.match(r.text, /7\.50 F♯4 v40 0\.10s @4 WRONG/);
  assert.match(r.text, /mistakes: played F♯4, written F4/);
  assert.match(r.text, /Bars 3-3 were not reached\./);
  assert.match(r.text, /## Keys outside the song tries\n[\s\S]*1\.00 C3 v60 0\.50s/);
  assert.match(r.text, /## Pedal\n\n6\.00 down \| 7\.00 up/);
  assert.doesNotMatch(r.text, /performance\.|sound file|\.wav|\.ogg/);
  assert.equal(r.line, '2026-12-24 22:45 · Tune, bars 1-3, right hand · 0:20, 1 mistake');
});

test('the signature follows what the text is made from', () => {
  const have = new Set(['e1']), a = recSig(row, have);
  assert.equal(recSig({ ...row, star: 1, copied: 'x' }, have), a);
  assert.notEqual(recSig({ ...row, name: 'Mine' }, have), a);
  assert.notEqual(recSig({ ...row, nudge: 30 }, have), a);
  assert.notEqual(recSig(row, new Set()), a);
});

test('the index keeps what the phone no longer has, newest first', () => {
  const old = recIndex('fold-a', '', [{ file: '2026-12-24_22-45-07.md', line: 'first' }]);
  const next = recIndex('fold-a', old, [{ file: '2026-12-25_10-00-00.md', line: 'second' }]);
  assert.deepEqual(next.split('\n').filter((l) => l.startsWith('- ')), ['- [second](fold-a/2026-12-25_10-00-00.md)', '- [first](fold-a/2026-12-24_22-45-07.md)']);
});

test('a sync writes the texts and the list once, and a broken provider does not stop the backup', async () => {
  const gh = ghMock(), arc = E.memoryArchive(), state = {}, dev = { id: 'fold-abc123', name: 'Fold' };
  const item = { id: 'r1', sig: recSig(row, new Set()), path: recPath(dev.id, row), ...recText(row, about) };
  const ctx = (recordings) => ({ gh: E.ghRepo({ token: 'tok', fetch: gh.fetch }), dev, app: '0.97.0', now: Date.UTC(2026, 11, 25), tzMin: 0, state, arc, local: () => ({ data: '{}' }), isEmpty: () => false, mergeIn: async () => ({}), mergeAttempts: async () => 0, recordings });
  const r = await E.syncOnce(ctx(async (id, sent) => (sent.r1 === item.sig ? [] : [item])));
  assert.equal(r.pushed.recordings, 1);
  assert.equal(gh.files().get('recordings/fold-abc123/2026-12-24_22-45-07.md'), item.text);
  assert.match(gh.files().get('recordings/fold-abc123.md'), /\(fold-abc123\/2026-12-24_22-45-07\.md\)/);
  assert.equal(state.recs.r1, item.sig);
  const again = await E.syncOnce(ctx(async (id, sent) => (sent.r1 === item.sig ? [] : [item])));
  assert.equal(again.pushed.commit, null);
  state.seen = {};
  const broken = await E.syncOnce(ctx(async () => { throw new Error('no'); }));
  assert.equal(broken.pushed.recordings || 0, 0);
});
