import test from 'node:test';
import assert from 'node:assert/strict';
import { dt1, rq1, rolandSum, tempoData, beatData, metroToggle, rolandHello, readStatus, parseSysex, metroFields, gridSnap, RADDR, IDENTITY_REQUEST } from '../js/engine/roland.js';

const hex = (a) => a.map((x) => x.toString(16).padStart(2, '0').toUpperCase()).join(' ');

test('DT1 and RQ1 match the messages logged from the Roland app (FP-30)', () => {
  // master volume 65, as logged by fp30remote
  assert.equal(hex(dt1(0x01000213, [0x41])), 'F0 41 10 00 00 00 28 12 01 00 02 13 41 29 F7');
  // read 8 bytes at 01000700
  assert.equal(hex(rq1(0x01000700, 8)), 'F0 41 10 00 00 00 28 11 01 00 07 00 00 00 00 08 70 F7');
  assert.equal(rolandSum([0x01, 0x00, 0x02, 0x13, 0x41]), 0x29);
});

test('metronome messages', () => {
  assert.equal(hex(metroToggle()), 'F0 41 10 00 00 00 28 12 01 00 05 09 00 71 F7');
  // 100 bpm = 00 64, 300 bpm = 02 2C (7 bits per byte)
  assert.deepEqual(tempoData(100), [0x00, 0x64]);
  assert.deepEqual(tempoData(300), [0x02, 0x2c]);
  assert.deepEqual(tempoData(4), [0x00, 10]);
  assert.deepEqual(tempoData(99.6), [0x00, 100]);
  assert.equal(hex(dt1(RADDR.TEMPO, tempoData(100))), 'F0 41 10 00 00 00 28 12 01 00 03 09 00 64 0F F7');
  assert.deepEqual([3, 4, 2, 6, 1, 7].map((n) => beatData(n)[0]), [2, 3, 1, 5, 0, 0]);
  assert.deepEqual(rolandHello().map(hex), ['F0 41 10 00 00 00 28 12 01 00 03 06 01 75 F7', 'F0 41 10 00 00 00 28 12 01 00 03 00 00 01 7B F7']);
  assert.equal(hex(readStatus()), 'F0 41 10 00 00 00 28 11 01 00 01 00 00 00 00 40 3E F7');
  assert.equal(hex(IDENTITY_REQUEST), 'F0 7E 10 06 01 F7');
});

test('every message checksum adds up to 0 in 7 bits', () => {
  for (const m of [metroToggle(), dt1(RADDR.BEAT, beatData(3)), dt1(RADDR.TEMPO, tempoData(237)), readStatus(), ...rolandHello()]) {
    const body = m.slice(8, -1);
    assert.equal(body.reduce((a, b) => a + b, 0) % 128, 0, hex(m));
  }
});

test('identity replies: FP-10 (Roland document), FP-30, other makers', () => {
  assert.deepEqual(parseSysex([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x19, 0x03, 0x00, 0x00, 0x10, 0x01, 0x00, 0x00, 0xf7]), { type: 'id', roland: true, name: 'FP-10' });
  assert.deepEqual(parseSysex([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x42, 0x00, 0x00, 0x20, 0x00, 0x01, 0x00, 0x00, 0xf7]), { type: 'id', roland: true, name: 'FP-30' });
  assert.equal(parseSysex([0xf0, 0x7e, 0x7f, 0x06, 0x02, 0x43, 0x00, 0x41, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xf7]).roland, false);
  assert.equal(parseSysex([0x90, 60, 100]), null);
  assert.equal(parseSysex([0xf0, 0x43, 0x10, 0xf7]), null);
});

test('status block and notifications: metronome on/off and tempo', () => {
  const block = new Array(0x40).fill(0);
  block[0x0f] = 1; // 0100010F metronome on
  block[0x08] = 0x00; block[0x09] = 0x78; // 01000108 = 120 bpm
  const reply = dt1(RADDR.STATUS, block);
  const p = parseSysex(reply);
  assert.equal(p.type, 'dt1');
  assert.equal(p.ok, true);
  assert.equal(p.addr, RADDR.STATUS);
  assert.deepEqual(metroFields(p), { on: true, bpm: 120 });
  // a single-address change report
  assert.deepEqual(metroFields(parseSysex(dt1(RADDR.METRO_ON, [0]))), { on: false });
  // other addresses say nothing about the metronome
  assert.deepEqual(metroFields(parseSysex(dt1(0x01000213, [50]))), {});
  // a broken checksum is ignored
  const bad = dt1(RADDR.METRO_ON, [1]);
  bad[bad.length - 2] ^= 1;
  assert.deepEqual(metroFields(parseSysex(bad)), {});
});

test('gridSnap: nearest click, also for a note off the beat', () => {
  // clicks at 1000, 1600, 2200 ...
  assert.equal(gridSnap(1650, 1000, 600), 1600);
  assert.equal(gridSnap(1950, 1000, 600), 2200);
  assert.equal(gridSnap(650, 1000, 600), 400);
  // the first note sits half a beat after a click
  assert.equal(gridSnap(2000, 1000, 600, 0.5), 1900);
});
