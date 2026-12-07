import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMidi, writeMidi } from '../js/engine/midifile.js';

test('round trip: notes, tempo, time signature, track names', () => {
  const bytes = writeMidi({
    ppq: 96,
    tempos: [{ tick: 0, us: 600000 }, { tick: 96 * 6, us: 500000 }],
    timeSigs: [{ tick: 0, num: 3, den: 4 }],
    tracks: [
      { name: 'Right', ch: 0, notes: [{ m: 70, tick: 0, dur: 96 }, { m: 69, tick: 96, dur: 48 }, { m: 70, tick: 144, dur: 48 }, { m: 67, tick: 192, dur: 96 }] },
      { name: 'Left', ch: 1, notes: [{ m: 55, tick: 0, dur: 288 }, { m: 62, tick: 0, dur: 288 }] },
    ],
  });
  const mid = parseMidi(bytes);
  assert.equal(mid.ppq, 96);
  assert.equal(mid.format, 1);
  assert.equal(mid.tracks.length, 3);
  assert.deepEqual(mid.tempos, [{ tick: 0, us: 600000 }, { tick: 576, us: 500000 }]);
  assert.deepEqual(mid.timeSigs, [{ tick: 0, num: 3, den: 4 }]);
  const [, r, l] = mid.tracks;
  assert.equal(r.name, 'Right');
  assert.deepEqual(r.notes.map((n) => [n.m, n.tick, n.dur]), [[70, 0, 96], [69, 96, 48], [70, 144, 48], [67, 192, 96]]);
  assert.deepEqual(l.channels, [1]);
  assert.deepEqual(l.notes.map((n) => [n.m, n.tick, n.dur]), [[55, 0, 288], [62, 0, 288]]);
});

test('running status, note-on with velocity 0 as note-off, defaults when meta is missing', () => {
  // format 0, one track: C4 on, (running status) E4 on, C4 off via vel 0, E4 off
  const trk = [0x00, 0x90, 60, 100, 0x00, 64, 90, 0x60, 60, 0, 0x30, 64, 0, 0x00, 0xff, 0x2f, 0x00];
  const bytes = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, trk.length, ...trk]);
  const mid = parseMidi(bytes);
  assert.equal(mid.format, 0);
  assert.deepEqual(mid.tracks[0].notes.map((n) => [n.m, n.tick, n.dur, n.vel]), [[60, 0, 96, 100], [64, 0, 144, 90]]);
  assert.deepEqual(mid.tempos, [{ tick: 0, us: 500000 }]);
  assert.deepEqual(mid.timeSigs, [{ tick: 0, num: 4, den: 4 }]);
});

test('overlapping same key closes the earliest note first; open notes close at track end', () => {
  const trk = [0, 0x90, 60, 80, 10, 0x90, 60, 80, 10, 0x80, 60, 0, 30, 0xff, 0x2f, 0];
  const bytes = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, trk.length, ...trk]);
  const n = parseMidi(bytes).tracks[0].notes;
  assert.deepEqual(n.map((x) => [x.tick, x.dur]), [[0, 20], [10, 40]]);
});

test('rejects junk and unsupported files with a reason', () => {
  assert.throws(() => parseMidi(new Uint8Array([1, 2, 3, 4, 5])), /Not a MIDI file/);
  const smpte = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 1, 0xe7, 0x28]);
  assert.throws(() => parseMidi(smpte), /SMPTE/);
});
