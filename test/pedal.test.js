import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { analyse } from '../js/engine/flow.js';
import { SHCHEDRYK as song } from '../js/songs/shchedryk.js';
import { WARMUPS } from '../js/songs/lessonsongs.js';

const bars = E.bars(song);
const barNo = (t) => bars.findIndex((b) => t >= b.t - 1e-6 && t < b.t + b.len - 1e-6) + 1;
const SEGS = E.pedalSegs(song);

// 13 synthetic players over his piece: pedal times are seconds after the new note (lift) and the press after it.
function player({ from = 4, to = 12, bpm = 80, lift = 0.08, again = 0.22, legato = 0.95, pause = 0, per = {}, pedal = true, jit = 0 } = {}) {
  const b = 60000 / bpm, notes = song.notes.filter((n) => n.t >= bars[from].t && n.t < bars[to].t);
  const segs = SEGS.filter((s) => s.from >= bars[from].t && s.to <= bars[to].t + 1e-6);
  let r = 7;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5) * jit, seen = new Map();
  const J = (t) => { if (!seen.has(t)) seen.set(t, rnd()); return seen.get(t); };
  const T = (t) => (t - bars[from].t) * b + bars.filter((q) => q.t > bars[from].t && q.t <= t + 1e-6).length * pause;
  const keys = notes.map((n) => ({ t: T(n.t) + J(n.t), m: n.m, hold: n.d * b * (per[barNo(n.t)]?.legato || legato) })), ped = [];
  if (pedal) {
    segs.forEach((s, i) => {
      const o = { lift, again, ...(per[barNo(s.from)] || {}) }, t = T(s.from) + J(s.from);
      if (i && !o.skip) ped.push({ t: t + o.lift * 1000, down: false });
      if ((!o.skip || !i) && !o.no) ped.push({ t: t + (i ? o.again : 0.1) * 1000, down: true });
    });
    ped.push({ t: T(bars[to].t), down: false });
  }
  const R = analyse({ notes, keys, bars, ped, setBm: b });
  return E.readPedal({ evs: R.evs, keys, ped, segs, notes: song.notes, beatMs: R.bm || b });
}
const kinds = (o) => player(o).items.map((x) => x.kind);
const bad = (o) => player(o).items.filter((x) => x.kind !== 'ok' && x.kind !== 'none').map((x) => barNo(x.beat) + ':' + x.kind);
const allOk = (o) => { const x = player(o); assert.equal(x.ok, x.n, JSON.stringify(x.items)); assert.ok(x.n >= 4); };

test('places of Shchedryk: the bars written by hand, one change a bar', () => {
  const on = SEGS.map((s) => barNo(s.from));
  const want = [[5, 18], [29, 33], [37, 50], [61, 69]].flatMap(([a, z]) => Array.from({ length: z - a + 1 }, (_, i) => a + i));
  assert.deepEqual(on, want);
});

test('clean changes are clean at any tempo, with jitter and with pauses at bar lines', () => {
  for (const bpm of [40, 80, 126]) allOk({ bpm });
  allOk({ jit: 60 });
  allOk({ pause: 500 });
  allOk({ pause: 500, lift: 0.1 });
  allOk({ legato: 1.08, lift: 0.1, again: 0.4 }); // a finger overlap with a clean foot is no pedal fault
});

test('a late lift is long, at that change only', () => {
  assert.deepEqual(bad({ per: { 8: { lift: 0.42, again: 0.55 } } }), ['8:long']);
  assert.deepEqual(bad({ per: { 8: { skip: true } } }), ['8:long']);
  assert.ok(player({ per: { 8: { lift: 0.42, again: 0.55 } } }).items.find((x) => x.kind === 'long').ms > 250);
});

test('up early: a gap only when the fingers let go too', () => {
  assert.ok(kinds({ legato: 0.6, lift: -0.3, again: 0.1 }).includes('gap'));
  assert.ok(!kinds({ legato: 1, lift: -0.1, again: 0.1 }).includes('gap'));
});

test('down again before the finger lets go is caught', () => {
  assert.ok(kinds({ legato: 1.1, lift: 0, again: 0.05 }).includes('caught'));
});

test('not pressed again, and no pedal at all', () => {
  assert.deepEqual(bad({ per: { 8: { no: true } } }), ['8:again']);
  const x = player({ pedal: false });
  assert.equal(x.used, false);
  assert.equal(x.n, 0);
  assert.equal(E.pedalSummary(x), null);
});

test('a note written to sound on is not a fault (G3 in bars 29-32)', () => allOk({ from: 28, to: 33 }));

test('the summary kept on a try', () => {
  const s = E.pedalSummary(player({ per: { 8: { lift: 0.42, again: 0.55 } } }));
  assert.equal(s.n - s.ok, 1);
  assert.equal(s.bad.length, 1);
  assert.equal(s.bad[0][1], 'long');
  assert.equal(barNo(s.bad[0][0]), 8);
});

test('a stored try reads the same, and pd goes on the run without touching what counts', () => {
  const b = 750, from = 4, to = 12, ns = song.notes.filter((n) => n.t >= bars[from].t && n.t < bars[to].t), t0 = bars[from].t;
  const keys = ns.map((n) => [Math.round((n.t - t0) * b), n.m, 80, Math.round(n.d * b * 0.95), n.t, 0]);
  const ped = [[100, 1]];
  for (const s of SEGS.filter((q) => q.from > t0 && q.from < bars[to].t)) ped.push([Math.round((s.from - t0) * b) + 80, 0], [Math.round((s.from - t0) * b) + 220, 1]);
  const row = { range: E.rangeKey(from, to), hands: 'B', mode: 'notes', ctx: 'on', bpm: 80, keys, ped };
  const res = E.pedalOfRow(row, song);
  assert.equal(res.ok, res.n);
  assert.equal(res.n, 7);
  const run = (pd) => {
    const prog = E.emptyProgress();
    E.recordRun(prog, song.id, row.range, { ...row, errs: 0, missed: [], tempo: 100, ms: 8000, ...(pd ? { pd } : {}) }, 1000, bars, { song });
    return prog;
  };
  const without = run(null), withPd = run(E.pedalSummary(res));
  assert.deepEqual(withPd.log[0].pd, { n: 7, ok: 7, bad: [] });
  const { pd, id: a, ...rest } = withPd.log[0], { id: b2, ...base } = without.log[0];
  assert.deepEqual(rest, base);
  assert.deepEqual(withPd.songs, without.songs);
});

test('his edits per bar: change, hold, none, and back to the app', () => {
  const at = (segs) => segs.map((s) => barNo(s.from) + '-' + barNo(s.to - 0.01));
  const st = E.emptyPedalEdits();
  E.setPedalBar(st, song, 6, 'hold'); // bar 7 keeps the pedal of bar 6
  E.setPedalBar(st, song, 8, 'none'); // bar 9 without
  E.setPedalBar(st, song, 18, 'change'); // bar 19 gets one
  const list = at(E.pedalSegs(song, st));
  assert.ok(list.includes('6-7') && !list.includes('7-7') && !list.includes('9-9') && list.includes('19-19'));
  const info = E.pedalBars(song, st);
  assert.deepEqual([info[6].kind, info[8].kind, info[18].kind, info[18].base], ['hold', 'none', 'change', 'none']);
  assert.equal(info.filter((x) => x.edited).length, 3);
  E.setPedalBar(st, song, 6, 'change'); // the app's own again
  E.setPedalBar(st, song, 8, null);
  E.setPedalBar(st, song, 18, 'none');
  assert.deepEqual(st, E.emptyPedalEdits());
  // the written places are untouched
  assert.deepEqual(E.pedalSegs(song, st), SEGS);
});

test('edits travel: backup, merge (a bar set here stays), sync state file', () => {
  const inc = E.setPedalBar(E.emptyPedalEdits(), song, 6, 'hold');
  const ex = E.backupExtras(E.toBackup(E.emptyData(), { songs: { pedal: inc } }));
  assert.deepEqual(ex.pedal, inc);
  const here = E.setPedalBar(E.emptyPedalEdits(), song, 6, 'none');
  const m = E.mergePedalEdits(here, ex.pedal);
  assert.equal(m.added, 0);
  assert.equal(E.mergePedalEdits(E.emptyPedalEdits(), ex.pedal).added, 1);
  assert.ok(E.STATE_FILES.includes('pedal'));
});

test('the suggestion for a piece without marks: bass at the bar line, not many names', () => {
  const bs = [{ t: 0, len: 4 }, { t: 4, len: 4 }, { t: 8, len: 4 }];
  const n = (t, m, h) => ({ t, m, h, d: 1 });
  const notes = [n(0, 48, 'L'), n(0, 64, 'R'), n(5, 67, 'R'), n(8, 48, 'L'), ...[60, 62, 64, 65, 67, 69].map((m, i) => n(8 + i / 2, m, 'R'))];
  assert.deepEqual(E.pedalSuggest(notes, bs), [{ from: 0, to: 4 }]);
});

test('scales and stepwise warm-ups have no pedal', () => {
  for (const id of ['wu-walk', 'wu-scale', 'wu-scale-G', 'wu-hanon']) assert.deepEqual(E.pedalSegs(WARMUPS.find((w) => w.id === id)), [], id);
  assert.ok(E.pedalSegs(WARMUPS.find((w) => w.id === 'wu-four')).length > 0);
});

test('the pedal of a MIDI file becomes its places', () => {
  // two tracks of one bar each, pedal: down, then lift at beat 4 and press again just after it
  const vl = (n) => (n < 128 ? [n] : [...vl(n >> 7).map((x) => x | 128), n & 127]);
  const trk = (ev) => { const b = [...ev.flatMap(([d, ...x]) => [...vl(d), ...x]), 0, 0xff, 0x2f, 0]; return [0x4d, 0x54, 0x72, 0x6b, 0, 0, b.length >> 8, b.length & 255, ...b]; };
  const bytes = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 1, 1, 0xe0, ...trk([[0, 0x90, 48, 80], [0, 0xb0, 64, 127], [1920, 0x80, 48, 0], [0, 0x90, 43, 80], [20, 0xb0, 64, 0], [60, 0xb0, 64, 100], [1840, 0x80, 43, 0], [0, 0xb0, 64, 0]])]);
  const mid = E.parseMidi(bytes);
  assert.equal(mid.pedal.length, 4);
  const s = E.fromMidi(mid, { [mid.tracks[0].index]: 'L' }, {});
  assert.deepEqual(s.cc64.map((e) => e[1]), [1, 0, 1, 0]);
  assert.deepEqual(E.pedalSegs(s), [{ from: 0, to: 4 }, { from: 4, to: 8 }]);
});
