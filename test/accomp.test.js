// Accompaniment (0.20.0, redesign stage 6): left-hand patterns from a chord chart, root position, progress per pattern.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../js/engine/accomp.js';
import { bars, sliceNotes } from '../js/engine/song.js';
import { emptyProgress, recordRun } from '../js/engine/songprogress.js';
import { createTiming } from '../js/engine/timing.js';
import { ODE, ODE2, JINGLE, SAINTS, WARMUPS, DRILLS, CIRCLE } from '../js/songs/lessonsongs.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const lh = (s) => s.notes.filter((n) => n.h === 'L').map((n) => [n.m, n.t, n.d, n.f].join(':')).join(' ');

test('root position: the lowest key names the chord, roots in F2..E3', () => {
  assert.deepEqual(A.triad(A.chordOf('C')), [48, 52, 55]);
  assert.deepEqual(A.triad(A.chordOf('G')), [43, 47, 50]);
  assert.deepEqual(A.triad(A.chordOf('F')), [41, 45, 48]);
  assert.deepEqual(A.triad(A.chordOf('Am')), [45, 48, 52]);
  assert.equal(A.chordOf('E♭').name, 'E♭');
  for (const c of ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'G', 'A', 'B♭', 'B']) { const r = A.chordOf(c).root; assert.ok(r >= 41 && r <= 52, c); }
});

test('the keep pattern is the song as it was: same id, same left hand (progress stays)', () => {
  const o = A.withPattern(ODE, 'bass'), s = A.withPattern(SHCHEDRYK, 'line');
  assert.equal(o.id, 'ode'); assert.equal(lh(o), lh(ODE));
  assert.equal(s.id, 'shchedryk'); assert.equal(lh(s), lh(SHCHEDRYK));
  assert.equal(A.withPattern(ODE, 'chord1').id, 'ode~chord1');
  assert.equal(A.withPattern(JINGLE, 'chord1').id, 'jingle~chord1'); // the chords changed from close position: fresh
  assert.equal(A.withPattern(A.withPattern(ODE, 'chord1'), 'broken').id, 'ode~broken'); // a variant resolves to its piece
});

test('every pattern fills every bar, keeps the right hand, and stays in root position', () => {
  for (const song of [ODE, JINGLE, SAINTS, SHCHEDRYK]) {
    const bs = bars(song);
    for (const pid of A.patternsOf(song)) {
      const v = A.withPattern(song, pid);
      assert.equal(v.notes.filter((n) => n.h === 'R').length, song.notes.filter((n) => n.h === 'R').length, song.id + ' ' + pid);
      for (const b of bs) {
        const ns = sliceNotes(v, b.i, b.i + 1, 'L', bs);
        assert.ok(ns.length, song.id + ' ' + pid + ' bar ' + (b.i + 1));
        const end = Math.max(...ns.map((n) => n.t + n.d));
        assert.ok(Math.abs(end - (b.t + b.len)) < 1e-6, song.id + ' ' + pid + ' bar ' + (b.i + 1) + ' is full');
      }
      // chords: the lowest key of each left-hand onset with 3 keys is the chord root
      const segs = A.harmSegs(song);
      const by = new Map();
      for (const n of v.notes.filter((x) => x.h === 'L')) by.set(n.t, (by.get(n.t) || []).concat(n.m));
      for (const [t, ms] of by) if (ms.length === 3) { const c = A.chordOf(A.segAt(segs, t).c, song.lhp.onBass ? A.segAt(segs, t).bass : null); assert.equal(Math.min(...ms), c.root, song.id + ' ' + pid + ' @' + t); }
    }
  }
});

test('the old "· chords" songs are root position now and point at their pattern', () => {
  assert.deepEqual(ODE2.alias, { base: 'ode', pat: 'chord1' });
  assert.equal(lh(ODE2), lh(A.withPattern(ODE, 'chord1')));
  const F = ODE2.notes.filter((n) => n.h === 'L' && n.t === 4).map((n) => n.m);
  assert.deepEqual(F, [43, 47, 50]); // G = G2 B2 D3, not B2 D3 G3
});

test('warm-ups in root position, new Waltz in 3/4', () => {
  const four = WARMUPS.find((w) => w.id === 'wu-four'), w = WARMUPS.find((x) => x.id === 'wu-waltz');
  assert.deepEqual(four.notes.filter((n) => n.h === 'R' && n.t === 4).map((n) => n.m), [55, 59, 62]); // G = G3 B3 D4
  assert.equal(w.sigs[0].num, 3);
  assert.deepEqual(w.notes.filter((n) => n.h === 'L' && n.t === 3).map((n) => n.m), [41]); // F2 on beat 1 of bar 2
});

test('no piece, warm-up, drill or left-hand pattern asks both hands for one key at the same time', () => {
  const all = [SHCHEDRYK, ODE, JINGLE, SAINTS, ...WARMUPS, ...DRILLS, ...CIRCLE].flatMap((s) => (A.hasPatterns(s) ? A.patternsOf(s).map((p) => A.withPattern(s, p)) : [s]));
  assert.ok(all.length > 30);
  for (const s of all) {
    const R = s.notes.filter((n) => n.h === 'R'), L = s.notes.filter((n) => n.h === 'L');
    for (const r of R) for (const l of L) assert.ok(!(r.m === l.m && r.t < l.t + l.d - 1e-6 && l.t < r.t + r.d - 1e-6), `${s.id}: both hands on key ${r.m} at beat ${Math.max(r.t, l.t)}`);
  }
  const b = WARMUPS.find((w) => w.id === 'wu-broken');
  assert.deepEqual(b.notes.filter((n) => n.h === 'L').map((n) => n.m), [48, 53, 48, 43, 48]); // bar 4: G2 under the right hand's G3
});

test('progress: right hand shared by all patterns, left and both hands per pattern', () => {
  const prog = emptyProgress(), v = A.withPattern(ODE, 'chord1'), bs = bars(v);
  const run = (id, hands, errs = 0) => recordRun(prog, id, '0-4', { hands, errs, mode: 'notes', keys: [] }, 1000, bs);
  run(A.progId(v, 'R'), 'R');
  run(A.progId(v, 'L'), 'L');
  run('ode', 'L', 2); // a bass-note left-hand run: not this pattern's
  assert.equal(A.progId(v, 'R'), 'ode');
  assert.equal(A.progId(v, 'B'), 'ode~chord1');
  const view = A.patProg(prog, v), m = view.songs['ode~chord1'];
  assert.equal(m.ranges['0-4'].modes.R.runs, 1);
  assert.equal(m.ranges['0-4'].modes.L.runs, 1);
  assert.equal(m.ranges['0-4'].modes.L.errs, 0);
  assert.ok(m.bars[0].R && m.bars[0].L);
  assert.ok(view.log.every((e) => e.song === 'ode~chord1'));
  assert.equal(view.log.length, 2);
  assert.equal(A.patProg(prog, ODE), prog); // no pattern variant: the same object
});

test('0.23.0: the right hand played clean with both hands in another pattern counts as known in a new pattern', () => {
  const prog = emptyProgress(), v = A.withPattern(ODE, 'chord1'), bs = bars(v);
  for (let k = 0; k < 2; k++) recordRun(prog, 'ode', '0-4', { hands: 'B', errs: 0, mode: 'notes', keys: [] }, 1000 + k, bs); // with the bass line
  recordRun(prog, 'ode~fifth', '4-8', { hands: 'B', errs: 0, mode: 'recall', keys: [] }, 2000, bs); // with another pattern
  const m = A.patProg(prog, v).songs['ode~chord1'];
  assert.equal(m.bars[0].R.n.clean, 2);
  assert.equal(m.bars[5].R.c.clean, 1);
  assert.ok(!m.bars[0].B, 'both hands in this pattern start fresh');
  assert.ok(!prog.songs.ode.bars[0].R, 'the stored progress is not changed');
});

test('pattern states: ahead of the map until its skills are Practiced; next pattern on the ladder', () => {
  const st = A.patternStates(ODE, { skills: {} }, { cur: 'bass', learned: (p) => p === 'bass', started: () => false });
  assert.equal(st.find((x) => x.id === 'bass').st, 'ok');
  assert.equal(st.find((x) => x.id === 'chord1').st, 'ahead');
  const skills = {}; for (const id of A.patternNeeds(ODE, 'chord1')) skills[id] = { s: 'P' };
  assert.equal(A.patternStates(ODE, { skills }, { cur: 'bass', learned: () => false, started: () => false }).find((x) => x.id === 'chord1').st, 'ready');
  assert.equal(A.nextPattern(ODE, 'bass', (p) => p === 'fifth'), 'chord1');
  assert.equal(A.patName(SHCHEDRYK, 'fifth'), 'Bass and fifth');
});

test('chord feedback: partial, not root position, octave, another chord', () => {
  const C = [{ h: 'L', m: 48 }, { h: 'L', m: 52 }, { h: 'L', m: 55 }], seg = { c: 'C' };
  assert.equal(A.chordFeedback(C, [48, 55], seg).kind, 'partial');
  assert.match(A.chordFeedback(C, [52, 55, 60], seg).text, /E3 is the lowest key/);
  assert.match(A.chordFeedback(C, [60, 64, 67], seg).text, /one octave high/);
  assert.match(A.chordFeedback(C, [43, 48, 50], seg).text, /^Not C: you played G2 C3 D3\. C = C E G\.$/);
  assert.equal(A.chordFeedback(C, [48, 52, 55], seg), null);
  assert.equal(A.chordFeedback([{ h: 'L', m: 48 }], [50], seg), null); // one key: not a chord step
  assert.equal(A.chordFeedback([...C, { h: 'R', m: 64 }], [48, 55, 64], seg).kind, 'partial'); // the melody key is not part of it
});

test('chord feedback: a wrong melody key is never reported as a wrong chord (0.22.3: "Not C: you played C3 E3 G3 F4")', () => {
  const v = A.withPattern(ODE, 'chord1'), st = sliceNotes(v, 0, 1, 'B').filter((n) => n.t === 0); // bar 1, beat 1: C chord + E4
  assert.deepEqual(st.map((n) => n.h + n.m).join(' '), 'L48 L52 L55 R64');
  const seg = A.segAt(A.harmSegs(v), 0), fb = (held) => A.chordFeedback(st, held, seg, v.flats, A.spellOf(v));
  // the chord is right, the right hand pressed F4, D4 or a chord tone (G4) for E4: nothing to say about the chord
  for (const wrong of [65, 62, 67, 60, 72]) assert.equal(fb([48, 52, 55, wrong]), null, 'melody key ' + wrong);
  // a wrong melody key alone, the chord not down yet
  for (const wrong of [65, 62, 60]) assert.equal(fb([wrong]), null);
  // the chord half down and a wrong melody key: still only the chord's own nudge (the app keeps "That is F4")
  assert.equal(fb([48, 52, 65]).kind, 'partial');
  // a wrong key at the chord is the chord's: named without the melody key
  assert.equal(fb([48, 53, 55, 65]).text, 'Not C: you played C3 F3 G3. C = C E G.');
  // the chord an octave up lies in the right hand's keys: still told apart (three keys, the chord shape)
  assert.equal(fb([60, 64, 67]), null); // E4 is the right melody key here: C4 and G4 around it are not the chord
  assert.equal(A.chordFeedback(st.filter((n) => n.h === 'L'), [60, 64, 67], seg).kind, 'oct');
  // the right keys by name, one in another octave
  assert.equal(fb([36, 52, 55]).text, 'C sits at C3 E3 G3 here: C2 is in another octave.');
  assert.equal(fb([36, 40]).text, 'C sits at C3 E3 G3 here: C2 E2 are in another octave.');
});

test('waltz: no left-hand key strikes a semitone against the melody, and every beat keeps a key (Viktor 2026-12-11)', () => {
  for (const base of [SHCHEDRYK, ODE, JINGLE, SAINTS]) {
    if (!A.patternsOf(base).includes('waltz')) continue;
    const w = A.withPattern(base, 'waltz'), R = w.notes.filter((n) => n.h === 'R'), L = w.notes.filter((n) => n.h === 'L');
    for (const l of L) for (const r of R) if (r.t < l.t + l.d - 1e-6 && l.t < r.t + r.d - 1e-6) assert.ok(![1, 11].includes((((r.m - l.m) % 12) + 12) % 12), `${base.id}: ${l.m} under ${r.m} at beat ${l.t}`);
    const last = Math.max(...L.map((n) => n.t + n.d));
    for (let t = 0; t < last - 1e-6; t++) assert.ok(L.some((n) => Math.abs(n.t - t) < 1e-6), `${base.id}: beat ${t} has a left-hand key`);
  }
});

test('spelling: chord tones are named from the chord; Shchedryk shows F♯ in its D chord, not G♭', () => {
  const names = (c, root) => A.chordLetters(A.chordOf(c, root)).join(' ');
  assert.equal(names('D'), 'D F♯ A');
  assert.equal(names('Gm'), 'G B♭ D');
  assert.equal(names('E♭'), 'E♭ G B♭');
  assert.equal(names('Cm'), 'C E♭ G');
  assert.equal(names('F'), 'F A C');
  assert.equal(names('Am'), 'A C E');
  assert.equal(names('B'), 'B D♯ F♯');
  assert.equal(names('F♯m'), 'F♯ A C♯');
  assert.equal(names('B♭m'), 'B♭ D♭ F');
  const w = A.withPattern(SHCHEDRYK, 'waltz');
  assert.deepEqual(A.spellOf(w), { 6: 'F♯' });
  assert.deepEqual(A.spellOf(SHCHEDRYK), { 6: 'F♯' });
  assert.equal(A.songLabel(w, 54), 'F♯3');
  assert.equal(A.songLabel(w, 58), 'B♭3'); // the rest stays in flats
  assert.equal(A.songLabel(w, 51), 'E♭3');
  // every left-hand key of the D bars
  const bs = bars(w), d = w.notes.filter((n) => n.h === 'L' && n.t >= bs[7].t && n.t < bs[8].t).map((n) => A.songLabel(w, n.m));
  assert.deepEqual(d, ['D3', 'F♯3', 'A3']); // 0.23.1: A3 under B♭4 and F♯3 under G4 are left out (no semitone clash)
  // the chord text of a wrong chord in a D bar where beat 2 has both keys (bar 16)
  const st = sliceNotes(w, 15, 16, 'B').filter((n) => n.h === 'L' && Math.abs(n.t - (bs[15].t + 1)) < 1e-6), seg = A.segAt(A.harmSegs(w), bs[15].t + 1);
  assert.equal(A.chordFeedback(st, [53, 57], seg, w.flats, A.spellOf(w)).text, 'Not D: you played F3 A3. D = D F♯ A.');
  assert.equal(A.chordFeedback(st, [54], seg, w.flats, A.spellOf(w)).text, 'D: you hold F♯3. Missing: A3.');
  // pieces in C have nothing to respell
  assert.equal(A.spellOf(ODE), null);
  assert.equal(A.songLabel(ODE, 61), 'C♯4');
  assert.equal(A.spellOf({ id: 'x', notes: [] }), null);
});

test('Rhythm: chord changes on time, the late one named', () => {
  const v = A.withPattern(ODE, 'chord1'), notes = sliceNotes(v, 0, 4, 'B');
  const T = createTiming({ notes, beatMs: 1000, t0: 0 });
  for (const s of T.states) T.press(s.n.m, s.at + (s.n.h === 'L' && s.n.t === 4 ? 250 : 0));
  const r = A.chordChanges(T.states, A.harmSegs(v), 0, 16);
  assert.equal(r.total, 3);
  assert.equal(r.on, 2);
  assert.deepEqual([r.late.bar, r.late.from, r.late.to, r.late.ms], [1, 'C', 'G', 250]);
});

test('Balance and Pedal observations', () => {
  const notes = [{ h: 'R', m: 64, t: 0 }, { h: 'L', m: 48, t: 0 }, { h: 'R', m: 65, t: 4 }, { h: 'L', m: 43, t: 4 }];
  const keys = [[0, 64, 60, 0, 0, 1], [0, 48, 90, 0, 0, 1], [4000, 65, 70, 0, 4, 1], [4000, 43, 50, 0, 4, 1]];
  const b = A.balance(keys, notes, (beat) => Math.floor(beat / 4));
  assert.deepEqual([b.rh, b.lh, b.loud, b.bars], [65, 70, [0], [0, 1]]);
  const segs = [{ c: 'C', t: 0, d: 4, bar: 0 }, { c: 'G', t: 4, d: 4, bar: 1 }, { c: 'C', t: 8, d: 4, bar: 2 }];
  const held = A.pedalCheck([{ t: 100, down: true }], segs, 0, 500, 0, 12);
  assert.deepEqual([held.used, held.total, held.ok, held.blur], [true, 2, 0, [1, 2]]);
  const good = A.pedalCheck([{ t: 100, down: true }, { t: 2005, down: false }, { t: 2100, down: true }, { t: 4010, down: false }, { t: 4120, down: true }], segs, 0, 500, 0, 12);
  assert.deepEqual([good.ok, good.blur], [2, []]);
  assert.equal(A.pedalCheck([], segs, 0, 500, 0, 12).used, false);
});

test('skill map view: pattern runs count under the ids before 0.20.0 (ode2, jingle)', () => {
  const prog = emptyProgress(), v = A.withPattern(ODE, 'chord1'), j = A.withPattern(JINGLE, 'chord1');
  recordRun(prog, 'jingle', '0-4', { hands: 'B', errs: 0, mode: 'notes', keys: [] }, 500, bars(j)); // before 0.20.0
  recordRun(prog, v.id, '0-4', { hands: 'B', errs: 0, mode: 'notes', keys: [] }, 1000, bars(v));
  recordRun(prog, j.id, '4-8', { hands: 'L', errs: 0, mode: 'notes', keys: [] }, 1000, bars(j));
  const view = A.skillProg(prog, [ODE, ODE2, JINGLE, SAINTS]);
  assert.equal(view.songs.ode2.ranges['0-4'].modes.B.runs, 1);
  assert.equal(view.songs.jingle.ranges['0-4'].modes.B.runs, 1); // the old run kept
  assert.equal(view.songs.jingle.ranges['4-8'].modes.L.runs, 1);
  assert.ok(view.log.some((e) => e.song === 'ode2') && view.log.every((e) => !String(e.song).includes('~')));
  assert.equal(prog.log.filter((e) => e.song === 'ode~chord1').length, 1); // the stored log is not touched
});
