// The rhythm judge (js/engine/rjudge.js, Rhythm Trainer plan W1 B): synthetic runs at known times, then Viktor's real runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { judgeRun, judgeText } from '../js/engine/rjudge.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { bars, sliceNotes } from '../js/engine/song.js';

const bar34 = (n) => Array.from({ length: n }, (_, i) => ({ i, t: i * 3, len: 3, num: 3, den: 4 }));
const bar44 = (n) => Array.from({ length: n }, (_, i) => ({ i, t: i * 4, len: 4, num: 4, den: 4 }));
// a Shchedryk-like 3/4 motif: quarter, eighth, eighth, quarter (beats 0, 1, 1.5, 2), right hand; left hand a dotted half per bar
const motif = (nb, lh = false) => {
  const out = [];
  for (let b = 0; b < nb; b++) {
    const t = b * 3;
    out.push({ m: 70, t, d: 1, h: 'R' }, { m: 69, t: t + 1, d: 0.5, h: 'R' }, { m: 70, t: t + 1.5, d: 0.5, h: 'R' }, { m: 67, t: t + 2, d: 1, h: 'R' });
    if (lh) out.push({ m: 43, t, d: 3, h: 'L' });
  }
  return out;
};
// keys exactly on the notes at bpm, shifted by f(note) ms; held 90 % of the written length
const play = (notes, bpm, f = () => 0, o = {}) => {
  const bm = 60000 / bpm;
  return notes.filter((n) => !(o.skip && o.skip(n))).map((n) => ({ t: n.t * bm + f(n), m: o.pitch ? o.pitch(n) : n.m, hold: n.d * bm * 0.9 }));
};
const J = (notes, keys, bpm, o = {}) => judgeRun({ notes, keys, beatMs: 60000 / bpm, t0: 0, fromBeat: 0, bars: o.bars || bar34(16), ...o });

test('in time at 84, 40, 120 and 200 bpm: every onset on time, no slips, pass', () => {
  for (const bpm of [40, 84, 120, 200]) {
    const ns = motif(4, true);
    const r = J(ns, play(ns, bpm, (n) => ((n.t * 7) % 3) * 10), bpm);
    assert.equal(r.numbers.rhy.on, r.numbers.rhy.total, bpm + ' bpm');
    assert.equal(r.hitches.length, 0);
    assert.equal(r.numbers.notes.right, ns.length);
    assert.ok(r.passRhythm && r.passPerf);
    assert.ok(r.enough);
  }
});

test('one late move is one slip: 0.3 s lost into bar 3 and behind after it (audit F2)', () => {
  const ns = motif(4, true);
  const r = J(ns, play(ns, 84, (n) => (n.t >= 6 ? 300 : 0)), 84);
  assert.equal(r.hitches.length, 1);
  assert.equal(r.hitches[0].bar, 2);
  assert.ok(Math.abs(r.hitches[0].ms - 300) < 5);
  // 0.70.0 (stage G P1 2): one mistake, but the notes after it are off the click (kept late), not on time
  assert.equal(r.issues.filter((x) => x.what === 'late' || x.what === 'early').length, 1, 'one mistake, not a row of them');
  assert.equal(r.onsets.filter((o) => (o.v === 'late' || o.v === 'early') && !o.kept).length, 0);
  assert.equal(r.numbers.kept, 7, 'the 7 onsets after the slip are off the click');
  assert.ok(Math.abs(r.numbers.behind - 300) < 5);
  assert.equal(r.numbers.rhy.on, r.numbers.rhy.total - 8);
  assert.ok(!r.passRhythm, 'still 0.3 s behind the click at the end: not a pass');
  const r2 = J(ns, play(ns, 84, (n) => (n.t >= 6 ? 150 : 0)), 84);
  assert.equal(r2.hitches.length, 1);
  assert.ok(!r2.passRhythm, '150 ms behind the click to the end (window 107 ms) does not pass');
  const r3 = J(ns, play(ns, 84, (n) => (n.t >= 6 && n.t < 7 ? 150 : 0)), 84);
  assert.ok(r3.passRhythm, 'one late note, the rest on the click: passes');
  assert.match(r.text.join(' '), /One slip: lost 300 ms into bar 3 and stayed behind the click \(7 notes off the click\)/);
});

test('coming back to the click after a slip is not a second mistake', () => {
  const ns = motif(4);
  // late 300 ms from bar 2, back on the click from bar 3 beat 1
  const r = J(ns, play(ns, 84, (n) => (n.t >= 3 && n.t < 6 ? 300 : 0)), 84);
  assert.equal(r.hitches.length, 1);
  assert.equal(r.onsets.filter((o) => o.v !== 'ok' && o.v !== 'hitch' && !o.kept).length, 0, 'no second mistake');
  assert.equal(r.numbers.kept, 3, 'the 3 onsets while behind are off the click');
  assert.ok(Math.abs(r.numbers.behind) < 20, 'back on the click at the end');
});

test('300 ms behind the click after a slip at 50 bpm is not a pass (stage G learner case a)', () => {
  const ns = motif(4);
  const r = J(ns, play(ns, 50, (n) => (n.t >= 3 ? 300 : 0)), 50);
  assert.equal(r.hitches.length, 1);
  assert.ok(!r.passRhythm);
  assert.ok(r.numbers.rhy.on <= 5, 'on the click ' + r.numbers.rhy.on);
  assert.ok(r.numbers.tend.late > 0.2, 'early / late reads late against the click: ' + r.numbers.tend.late);
});

test('a wrong key on time is a wrong note, on time in rhythm, never missed + extra (audit F3)', () => {
  const ns = motif(4);
  const r = J(ns, play(ns, 50.4, () => 0, { pitch: (n) => (n.m === 67 ? 69 : n.m) }), 50.4);
  assert.equal(r.numbers.notes.wrong, 4);
  assert.equal(r.numbers.notes.missed, 0);
  assert.equal(r.numbers.notes.extra, 0);
  assert.equal(r.numbers.rhy.on, r.numbers.rhy.total);
  assert.ok(!r.passRhythm, 'four wrong notes do not pass');
  assert.match(r.text[0], /4 wrong notes: you played A4 for G4 every time/);
  assert.equal(r.issues.filter((i) => i.what === 'wrong').length, 4);
  assert.equal(r.issues.filter((i) => i.what === 'miss').length, 0);
});

test('a skipped note then back in place: one missed onset, the rest on time', () => {
  const ns = motif(4);
  const r = J(ns, play(ns, 84, () => 0, { skip: (n) => n.t === 4 }), 84);
  assert.equal(r.numbers.rhy.missedOnsets, 1);
  assert.equal(r.numbers.notes.missed, 1);
  assert.equal(r.numbers.rhy.on, r.numbers.rhy.played);
  assert.equal(r.hitches.length, 0);
  assert.ok(r.passRhythm, 'one missed note passes (Viktor 2026-12-11)');
});

test('an extra key between notes is one extra, the rhythm stays judged', () => {
  const ns = motif(4);
  const ks = play(ns, 84);
  ks.push({ t: 5.5 * (60000 / 84), m: 60, hold: 100 });
  const r = J(ns, ks, 84);
  assert.equal(r.numbers.notes.extra, 1);
  assert.equal(r.numbers.rhy.on, r.numbers.rhy.total);
});

test('repeated notes of one pitch match in order', () => {
  const ns = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((t) => ({ m: 65, t, d: 1, h: 'R' }));
  const r = J(ns, play(ns, 90, (n) => (n.t === 5 ? 200 : 0)), 90, { bars: bar44(3) });
  assert.equal(r.numbers.notes.right, 12);
  assert.equal(r.onsets[5].v, 'late');
  assert.equal(r.onsets.filter((o) => o.v !== 'ok').length, 1);
});

test('rests, syncopation and a pickup: onsets judged where written', () => {
  // pickup on beat 3 (t 2), syncopated "&" notes and a rest on beat 2 of bar 2
  const ns = [{ m: 67, t: 2, d: 1, h: 'R' }, { m: 70, t: 3, d: 0.5, h: 'R' }, { m: 72, t: 3.5, d: 1, h: 'R' }, { m: 70, t: 5, d: 0.5, h: 'R' }, { m: 69, t: 5.5, d: 0.5, h: 'R' }, { m: 67, t: 6, d: 3, h: 'R' }, { m: 65, t: 9, d: 1, h: 'R' }, { m: 67, t: 10.5, d: 0.5, h: 'R' }, { m: 70, t: 11, d: 1, h: 'R' }];
  const r = J(ns, play(ns, 84), 84, { bars: bar34(4) });
  assert.equal(r.numbers.rhy.on, ns.length);
  assert.deepEqual(r.onsets.map((o) => o.pos), ['3', '1', '&', '3', '&', '1', '1', '&', '3']);
});

test('chords: keys of both hands within the group window are one onset; left hand 90 ms late is joined and named', () => {
  const ns = motif(6, true);
  const r = J(ns, play(ns, 84, (n) => (n.h === 'L' ? 90 : 0)), 84, { bars: bar34(6) });
  assert.equal(r.numbers.notes.extra, 0, 'split chord joined back');
  assert.equal(r.numbers.notes.right, ns.length);
  assert.ok(r.numbers.sync && Math.abs(r.numbers.sync.ms - 90) < 2);
  assert.match(judgeText(r).join(' '), /left hand comes about 90 ms after the right/);
});

test('no click: read at his own tempo, never the set one (audit F4); a stop is a stop', () => {
  const ns = motif(8);
  // set 84, he plays 108 with one 1 s stop before bar 5
  const own = 108, bm = 60000 / own;
  const ks = ns.map((n) => ({ t: n.t * bm + (n.t >= 12 ? 1000 : 0), m: n.m, hold: n.d * bm * 0.9 }));
  const r = J(ns, ks, 84, { clock: false, bars: bar34(8) });
  assert.ok(Math.abs(r.numbers.bpm - 108) < 2, 'his tempo ' + r.numbers.bpm);
  assert.equal(r.stops.length, 1);
  assert.equal(r.stops[0].bar, 4);
  assert.equal(r.numbers.rhy.on, r.numbers.rhy.played - 1);
  assert.equal(r.numbers.rhy.share, 1);
  assert.ok(!r.passPerf, 'a stop does not pass Performance');
  assert.match(r.text.join(' '), /One stop: the longest before bar 5, 1\.0 s/);
});

test('no click: a slow slide of tempo (rubato) is not a row of mistakes', () => {
  const ns = motif(8);
  let t = 0; const ks = []; let last = 0;
  for (const n of ns) { const bm = 600 + n.t * 6; t += (n.t - last) * bm; last = n.t; ks.push({ t, m: n.m, hold: 200 }); }
  const r = J(ns, ks, 84, { clock: false, bars: bar34(8) });
  assert.ok(r.numbers.rhy.share >= 0.95, 'share ' + r.numbers.rhy.share);
  assert.equal(r.stops.length, 0);
});

test('a click he does not follow: flagged, read at his tempo, never a pass', () => {
  const ns = motif(8);
  const bm = 60000 / 108;
  const r = J(ns, ns.map((n) => ({ t: n.t * bm, m: n.m, hold: 300 })), 84, { bars: bar34(8) });
  assert.ok(r.ignoredClick);
  assert.ok(!r.passRhythm && !r.passPerf);
  assert.equal(r.numbers.rhy.share, 1);
  assert.match(r.text.join(' '), /did not follow it/);
});

test('Tap: any key, pitch never judged', () => {
  const ns = motif(4);
  const r = J(ns, play(ns, 84, () => 0, { pitch: () => 60 }), 84, { tap: true });
  assert.equal(r.numbers.notes, null);
  assert.equal(r.numbers.rhy.on, r.numbers.rhy.total);
  assert.ok(r.passRhythm);
});

test('long notes let go early are counted apart from the rhythm', () => {
  const ns = motif(4);
  const ks = play(ns, 84).map((k, i) => (i % 4 === 3 ? { ...k, hold: 200 } : k));
  const r = J(ns, ks, 84);
  assert.equal(r.numbers.hold.short, 4);
  assert.equal(r.numbers.rhy.on, r.numbers.rhy.total);
});

test('4/4 and 6/8 bars: positions by the bar\'s beat', () => {
  const ns = [0, 1, 2, 3, 4, 4.5, 5, 6].map((t) => ({ m: 60, t, d: 0.5, h: 'R' }));
  const r = J(ns, play(ns, 100), 100, { bars: bar44(2) });
  assert.deepEqual(r.onsets.map((o) => o.pos), ['1', '2', '3', '4', '1', '&', '2', '3']);
  const b68 = [{ i: 0, t: 0, len: 3, num: 6, den: 8 }, { i: 1, t: 3, len: 3, num: 6, den: 8 }];
  const r2 = J([{ m: 60, t: 0, d: 0.5, h: 'R' }, { m: 62, t: 1.5, d: 0.5, h: 'R' }, { m: 64, t: 3.5, d: 0.5, h: 'R' }], play([{ m: 60, t: 0, d: 0.5 }, { m: 62, t: 1.5, d: 0.5 }, { m: 64, t: 3.5, d: 0.5 }], 100), 100, { bars: b68 });
  assert.deepEqual(r2.onsets.map((o) => o.pos), ['1', '4', '2']);
});

test('no keys at all: every onset missed, no crash, not enough to judge', () => {
  const ns = motif(2);
  const r = J(ns, [], 84);
  assert.equal(r.numbers.rhy.played, 0);
  assert.equal(r.numbers.notes.missed, ns.length);
  assert.ok(!r.enough && !r.passRhythm);
  assert.deepEqual(r.text, ['Too few notes to judge the rhythm: play a few more bars.']);
});

test('keys after the range ends (he played on) are not extra keys', () => {
  const ns = motif(2);
  const ks = play(ns, 84).concat(play(motif(1), 84).map((k) => ({ ...k, t: k.t + 6 * (60000 / 84) })));
  const r = J(ns, ks, 84);
  assert.equal(r.numbers.notes.extra, 0);
  assert.equal(r.after, 4);
});

test('no drift: a 60-bar run in time stays on time to the end', () => {
  const ns = motif(60);
  const r = J(ns, play(ns, 84, (n) => ((n.t * 13) % 5) * 8 - 16), 84, { bars: bar34(60) });
  assert.equal(r.numbers.rhy.on, r.numbers.rhy.total);
  assert.equal(r.numbers.behind, r.numbers.behind); // number
  assert.ok(Math.abs(r.numbers.behind) < 40);
});

// ---- Viktor's real runs (Imparior/Piano-Data, 16-17 Dec 2026; Nuvole Bianche left out) ----
const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/viktor-rhythm-1216.json', import.meta.url), 'utf8')).runs;
const BS = bars(SHCHEDRYK);
const judgeFx = (r, o = {}) => {
  const [a, b] = r.range.split('-').map(Number);
  const ns = sliceNotes(SHCHEDRYK, a, b, r.hands, BS);
  return judgeRun({ notes: ns, keys: r.keys.map((k) => ({ t: k[0], m: k[1], hold: k[3] })), beatMs: 60000 / r.bpm, t0: 0, fromBeat: BS[a].t, bars: BS, clock: o.clock ?? true });
};

test('his bars 9-12 with the click (16 Dec): 0-2 slips a run instead of 3-12 notes off', () => {
  const runs = FX.filter((r) => r.mode === 'rhythm' && r.range === '8-12' && r.end === 'done');
  assert.equal(runs.length, 10);
  let oldOff = 0, events = 0, passed = 0;
  for (const r of runs) {
    const j = judgeFx(r);
    assert.ok(j.hitches.length <= 2, 'slips ' + j.hitches.length);
    const ev = j.onsets.filter((o) => o.v !== 'ok' && !o.kept).length;
    assert.ok(ev <= 3, 'events ' + ev);
    assert.equal(j.passRhythm, j.hitches.length <= 1 && Math.abs(j.numbers.behind) <= j.numbers.okWin && j.numbers.rhy.share >= 0.85 - 1e-6);
    assert.equal(j.numbers.notes.right, 23);
    oldOff += r.sc.total - r.sc.on; events += ev; if (j.passRhythm) passed++;
  }
  assert.ok(oldOff >= 75 && events <= 25, `old ${oldOff} notes off, now ${events} events`);
  assert.ok(passed <= 7, 'passes ' + passed); // 0.70.0: 120-230 ms behind the line at the end no longer passes
  // the moves he loses the click on: into bar 10 beat 3 and into bar 12
  const at = runs.flatMap((r) => judgeFx(r).hitches.map((h) => h.bar + 1 + ':' + h.pos));
  assert.ok(at.filter((x) => x === '10:3' || x.startsWith('12:')).length >= 4, at.join(' '));
});

test('his 17 Dec 22:42 run (50.4 bpm): 4 wrong notes A4 for G4, 0 missed, 0 extra, rhythm on time', () => {
  const r = FX.find((x) => x.mode === 'rhythm' && x.range === '0-4' && x.end === 'done');
  const j = judgeFx(r);
  assert.equal(j.numbers.notes.wrong, 4);
  assert.equal(j.numbers.notes.missed, 0);
  assert.equal(j.numbers.notes.extra, 0);
  assert.equal(j.hitches.length, 0, 'no slip'); // the wrong key is not a rhythm mistake
  assert.ok(j.issues.filter((x) => x.what === 'late' || x.what === 'early').length <= 1, 'at most one timing mistake');
  assert.equal(r.sc.missed, 4); assert.equal(r.sc.extra, 4); // what the old judge said
});

test('his Performance runs of bars 1-8 without a click (17 Dec): his own 95-110 bpm, not 3 of 36 on the beat', () => {
  const runs = FX.filter((x) => x.mode === 'perf' && x.range === '0-8');
  assert.equal(runs.length, 2);
  const js = runs.map((r) => judgeFx(r, { clock: false }));
  for (const j of js) {
    assert.ok(j.numbers.bpm > 95 && j.numbers.bpm < 112, 'bpm ' + j.numbers.bpm);
    assert.ok(j.numbers.rhy.share >= 0.9, 'in proportion ' + j.numbers.rhy.share);
    assert.equal(j.numbers.notes.missed + j.numbers.notes.wrong, 0);
  }
  assert.ok(runs[1].sc.on <= 3, 'the old judge said ' + runs[1].sc.on + ' of 36');
});
