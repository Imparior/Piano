// Find My Tempo, start tempo and tempo offers (js/engine/tempo.js, Rhythm Trainer plan W1 B).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempoOf, tempoGaps, startTempo, startPct, tempoFromLog, tempoOffer, tempoUp, runPoints } from '../js/engine/tempo.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { bars } from '../js/engine/song.js';

// a 3/4 motif (quarter, eighth, eighth, quarter) played at bpm; jitter and stops in ms by beat
const motifPts = (nb, bpm, f = () => 0) => {
  const bm = 60000 / bpm, out = [];
  for (let b = 0; b < nb; b++) for (const x of [0, 1, 1.5, 2]) { const t = b * 3 + x; out.push([t, t * bm + f(t)]); }
  return out;
};

test('musical tempo, not key speed: eighths and quarters give the same tempo', () => {
  const r = tempoOf([motifPts(8, 90)]);
  assert.ok(Math.abs(r.bpm - 90) < 0.5, r.bpm);
  assert.equal(r.conf, 'good');
  assert.ok(Math.abs(r.ratio - 0.5) < 0.01);
  assert.ok(!r.off);
});

test('stops to remember are left out and listed', () => {
  const r = tempoOf([motifPts(8, 96, (t) => (t >= 9 ? 900 : 0) + (t >= 18 ? 800 : 0))]);
  assert.ok(Math.abs(r.bpm - 96) < 0.5, r.bpm);
  assert.equal(r.stops.length, 2);
  assert.ok(Math.abs(r.stops[0].ms - 900) < 5);
});

test('chord keys within 80 ms are one onset; robust to a few slips', () => {
  const pts = motifPts(8, 80);
  pts.push([3, 3 * 750 + 40]); // a second key of the chord on beat 3
  const r = tempoOf([pts.map(([b, t], i) => [b, t + (i % 5 === 0 ? 30 : 0)])]);
  assert.ok(Math.abs(r.bpm - 80) < 3, r.bpm);
  assert.equal(tempoGaps([[0, 0], [1, 50], [2, 800]]).length, 1, 'a written gap played as one chord is not a gap');
});

test('even presses (eighths as long as quarters) are not a musical tempo', () => {
  const pts = []; let t = 0;
  for (let b = 0; b < 8; b++) for (const x of [0, 1, 1.5, 2]) { pts.push([b * 3 + x, t]); t += 600; }
  const r = tempoOf([pts]);
  assert.ok(r.off && r.even);
  assert.equal(r.conf, 'low');
});

test('too few gaps: no reading', () => {
  assert.equal(tempoOf([[[0, 0], [1, 700], [2, 1400]]]), null);
});

test('start tempo: 85 % of his own, rounded to 2, never above the written, at least 60 unless his own is under 70', () => {
  assert.equal(startTempo(88, 84), 74);
  assert.equal(startTempo(92, 84), 78);
  assert.equal(startTempo(107, 84), 84);
  assert.equal(startTempo(72, 84), 62);
  assert.equal(startTempo(66, 84), 56);
  assert.equal(startTempo(null, 84), 64, 'no reading: 75 % of the written, at least 60 (was 60 % = 50.4)');
  assert.equal(startTempo(null, 70), 60);
  assert.equal(tempoUp(76), 80); assert.equal(tempoUp(100), 105); assert.equal(tempoUp(82, 84), 84);
});

test('offers: up after 3 clean runs, down after 2 lost runs or late on average, faster when he plays ahead', () => {
  const clean = { bpm: 76, onTime: 0.94, stops: 0, hitches: 0, stab: 0.05, late: 0.02, pace: 1 };
  assert.deepEqual(tempoOffer([clean, clean, clean], 76, 84).kind, 'up');
  assert.equal(tempoOffer([clean, clean, clean], 76, 84).to, 80);
  assert.equal(tempoOffer([clean, clean], 76, 84), null, 'two are not enough');
  assert.equal(tempoOffer([clean, clean, { ...clean, hitches: 1 }], 76, 84), null, 'a slip is not clean');
  assert.equal(tempoOffer([clean, clean, clean], 84, 84), null, 'never above the written');
  assert.equal(tempoOffer([{ ...clean, bpm: 70 }, clean, clean], 76, 84), null, 'runs at another tempo do not count');
  const lost = { ...clean, onTime: 0.5, hitches: 3 };
  const d = tempoOffer([lost, lost], 76, 84);
  assert.equal(d.kind, 'down'); assert.equal(d.to, 71);
  assert.equal(tempoOffer([{ ...clean, late: 0.2 }, { ...clean, late: 0.18 }], 76, 84).kind, 'down');
  const f = tempoOffer([{ ...clean, bpm: 60, pace: 1.12, hitches: 2 }, { ...clean, bpm: 60, pace: 1.1, hitches: 2 }], 60, 84);
  assert.equal(f.kind, 'faster'); assert.equal(f.to, 66);
});

// ---- Viktor's real runs (16-17 Dec) ----
const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/viktor-rhythm-1216.json', import.meta.url), 'utf8')).runs;
const BS = bars(SHCHEDRYK);

test('his own tempo from his Learn / Recall runs: bars 9-12 about 85-95 bpm, start 72-80 instead of 50.4', () => {
  const now = Math.max(...FX.map((r) => r.t));
  const t = tempoFromLog(FX, SHCHEDRYK, 8, 12, BS, { now });
  assert.ok(t && t.bpm > 85 && t.bpm < 96, JSON.stringify(t && { bpm: t.bpm, n: t.n, conf: t.conf }));
  assert.ok(t.ratio > 0.4 && t.ratio < 0.6, 'his free rhythm is in proportion: ' + t.ratio);
  const sp = startPct(FX, SHCHEDRYK, 8, 12, BS, { now });
  assert.ok(sp.bpm >= 72 && sp.bpm <= 80, 'start ' + sp.bpm);
  assert.ok(sp.pct > 60, sp.pct + ' %');
});

test('his Performance runs of bars 1-8 read 95-110 bpm with no click', () => {
  for (const r of FX.filter((x) => x.mode === 'perf' && x.range === '0-8')) {
    const t = tempoOf([runPoints(r)]);
    assert.ok(t.bpm > 85 && t.bpm < 112, 'bpm ' + t.bpm);
  }
});
