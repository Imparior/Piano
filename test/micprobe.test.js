import test from 'node:test';
import assert from 'node:assert/strict';
import { addBlock, flux, levels, onsetTimes, silentRuns, stereoWord, sync } from '../js/mic/analyze.js';

const SR = 48000;

// Piano-like notes at the given times, with a room echo and noise; the sound starts `off` seconds after the note time.
function play(times, off, noise = 0.003) {
  const y = new Float32Array(Math.ceil((times[times.length - 1] + 3) * SR));
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  times.forEach((t, k) => {
    const f = 440 * 2 ** ((48 + (k * 7) % 25 - 69) / 12), from = Math.round((t + off) * SR);
    for (let i = 0; i < SR * 0.6 && from + i < y.length; i++) {
      const x = i / SR;
      let s = 0;
      for (let m = 1; m <= 4; m++) s += Math.sin(2 * Math.PI * f * m * x) / m ** 1.5;
      y[from + i] += s * Math.exp(-x * 2.2) * Math.min(1, x / 0.004) * (x > 0.45 ? Math.exp(-(x - 0.45) * 15) : 1) * 0.15;
    }
  });
  const echo = Math.round(0.031 * SR);
  for (let i = y.length - 1; i >= echo; i--) y[i] += 0.35 * y[i - echo];
  for (let i = 0; i < y.length; i++) y[i] += (rnd() - 0.5) * 2 * noise;
  return y;
}

const times = (() => { let t = 1; return Array.from({ length: 90 }, (_, i) => (t += [0.36, 0.71, 0.36, 0.52, 0.93][i % 5] + (i % 7) * 0.013)); })();

test('the offset between the sound and the note times is found within 8 ms', () => {
  for (const off of [-0.04, 0, 0.042, 0.213]) {
    const y = sync(flux(play(times, off), SR), times);
    assert.ok(Math.abs(y.offset - off) <= 0.008, `true ${off}, measured ${y.offset}`);
    assert.ok(y.matched >= y.total * 0.9, `matched ${y.matched}/${y.total}`);
    assert.ok(y.dev <= 0.012, `spread ${y.dev}`);
    assert.ok(Math.abs(y.first - off) <= 0.01 && Math.abs(y.last - off) <= 0.01);
  }
});

test('too few notes give no offset', () => {
  assert.equal(sync(flux(play([1, 2, 3], 0), SR), [1, 2, 3]).offset, null);
});

test('a chord is one onset', () => {
  assert.deepEqual(onsetTimes([1, 1.01, 1.02, 2]), [1, 2]);
});

test('a stretch the phone cut to pure silence is reported, quiet room noise is not', () => {
  const y = play(times.slice(0, 20), 0);
  y.fill(0, 4 * SR, 7 * SR);
  assert.deepEqual(silentRuns(y, SR), [[4, 7]]);
});

test('two identical channels are called mono, different ones stereo', () => {
  const block = (diff) => ({ ch: 2, n: 100, peakL: 0.5, peakR: 0.5, clip: 0, sqL: 1, sqR: 1, sqDiff: diff });
  assert.match(stereoWord(addBlock(levels(), block(0), 1), 2), /identical/);
  assert.match(stereoWord(addBlock(levels(), block(0.3), 1), 2), /real stereo/);
  assert.match(stereoWord(addBlock(levels(), { ...block(0), ch: 1 }, 1), 1), /one channel/);
});
