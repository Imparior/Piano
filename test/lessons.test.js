import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { LESSON_SONGS, WARMUPS, DRILLS, CIRCLE, ODE, JINGLE, SAINTS } from '../js/songs/lessonsongs.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const songs = [SHCHEDRYK, ...LESSON_SONGS, ...WARMUPS, ...CIRCLE, ...DRILLS];
const WHITE = [0, 2, 4, 5, 7, 9, 11];

test('lesson songs, warm-ups and drills: full bars, white keys, right hand of the songs stays in the C position', () => {
  for (const s of [...LESSON_SONGS, ...WARMUPS, ...DRILLS]) {
    const bs = E.bars(s);
    assert.equal(E.songEnd(s), bs.length * bs[0].len, s.id + ' ends on a bar line');
    for (const h of ['R', 'L']) {
      const ns = s.notes.filter((n) => n.h === h);
      if (!ns.length) continue;
      for (const b of bs) {
        const inBar = ns.filter((n) => n.t >= b.t - 1e-6 && n.t < b.t + b.len - 1e-6);
        const end = Math.max(0, ...inBar.map((n) => n.t + n.d));
        assert.ok(end <= b.t + b.len + 1e-6, `${s.id} ${h} bar ${b.i + 1} does not spill over`);
      }
    }
    if (!s.scale) assert.ok(s.notes.every((n) => WHITE.includes(n.m % 12)), s.id + ' uses white keys only'); // scales G and F (0.24.0) have F♯ and B♭
  }
  for (const s of [ODE, JINGLE, SAINTS]) {
    const rh = s.notes.filter((n) => n.h === 'R');
    assert.ok(rh.every((n) => n.m >= 60 && n.m <= 67 && n.f === [1, 0, 2, 0, 3, 4, 0, 5][n.m - 60]), s.id + ': C4..G4 with fingers 1-5');
    assert.equal(E.finalHands(s), 'B');
  }
  assert.deepEqual(ODE.notes.filter((n) => n.h === 'R').slice(0, 8).map((n) => n.m), [64, 64, 65, 67, 67, 65, 64, 62]);
  assert.deepEqual(JINGLE.notes.filter((n) => n.h === 'R').slice(0, 11).map((n) => n.m), [64, 64, 64, 64, 64, 64, 64, 67, 60, 62, 64]);
  assert.deepEqual(SAINTS.notes.filter((n) => n.h === 'R').slice(0, 4).map((n) => [n.m, n.t]), [[60, 1], [64, 2], [65, 3], [67, 4]]);
});

test('Circle progression: twelve chains vi-ii-V-I, bass holds the root, right hand rocks third and fifth', () => {
  assert.equal(CIRCLE.length, 24);
  assert.deepEqual(CIRCLE[0].chords, ['Am', 'Dm', 'G', 'C']);
  assert.deepEqual(CIRCLE[1].chords, ['Em', 'Am', 'D', 'G']);
  assert.deepEqual(CIRCLE[11].chords, ['E♭m', 'A♭m', 'D♭', 'G♭']);
  const a = CIRCLE[0];
  assert.deepEqual(a.notes.filter((n) => n.h === 'L').map((n) => [n.m % 12, n.t, n.d]), [[9, 0, 4], [2, 4, 4], [7, 8, 4], [0, 12, 4], [0, 16, 4]]);
  assert.deepEqual(a.notes.filter((n) => n.h === 'R' && n.t < 4).map((n) => n.m % 12), [0, 4, 0, 4, 0, 4, 0, 4]);
  for (const s of CIRCLE) {
    const bass = s.notes.filter((n) => n.h === 'L' && n.t < 16 && (s.level === 1 || n.t % 4 === 0));
    assert.deepEqual(bass.map((n) => n.m % 12), [0, 5, 10, 3].map((d) => (E.CIRCLE_ROOTS_PC ? 0 : (s.notes.find((n) => n.h === 'L').m + d) % 12)));
    assert.ok(s.notes.filter((n) => n.h === 'R').every((n) => n.m > Math.max(...s.notes.filter((x) => x.h === 'L' && x.t === Math.floor(n.t / 4) * 4).map((x) => x.m))), s.id + ': right hand above the bass');
    assert.equal(E.bars(s).length, 5);
  }
  assert.deepEqual(CIRCLE[12].notes.filter((n) => n.h === 'L' && n.t < 4).map((n) => n.m % 12), [9, 0, 4, 0]); // rolling bass: root, third, fifth, third
  // the first chain that is not steady yet; level 2 only after every key
  assert.equal(E.circleNext(CIRCLE, E.emptyProgress()).id, 'wu-circle-0');
  const prog = E.emptyProgress();
  for (let i = 0; i < 3; i++) E.recordRun(prog, 'wu-circle-0', '0-5', { hands: 'B', errs: 0, ms: 1, tempo: 60, mode: 'notes', solidStreak: 3 });
  assert.equal(E.circleNext(CIRCLE, prog).id, 'wu-circle-1');
});

test('24 lessons: every block can run, minutes add up, one new thing per lesson', () => {
  assert.equal(E.LESSON_COUNT, 24);
  for (let n = 1; n <= 24; n++) {
    for (const minutes of E.LENGTHS) {
      const p = E.planLesson({ n, minutes, songs });
      assert.equal(p.blocks.reduce((a, b) => a + b.min, 0), minutes, `lesson ${n}, ${minutes} min`);
      for (const b of p.blocks) {
        if (b.run.type === 'song') {
          const s = songs.find((x) => x.id === b.run.song);
          assert.ok(s && E.sliceNotes(s, b.run.from, b.run.to, b.run.hands).length, `lesson ${n} ${b.id}: ${b.run.song} has notes for ${b.run.hands}`);
        } else for (const k of b.run.keys) assert.ok(E.makeTask(k, {}).steps.length, k);
      }
      // no two blocks of the same kind next to each other
      assert.ok(p.blocks.every((b, i) => !i || b.id !== p.blocks[i - 1].id), `lesson ${n}: blocks alternate`);
    }
    const p = E.planLesson({ n, songs });
    assert.equal(p.blocks.filter((b) => b.id === 'new').length, E.LESSONS[n - 1].nw ? 1 : 0);
    assert.equal(p.blocks[0].id, 'warm');
    assert.equal(p.blocks[p.blocks.length - 1].id, 'play');
  }
  assert.deepEqual(E.planLesson({ n: 4, songs }).blocks.map((b) => [b.id, b.min]), [['warm', 3], ['review', 3], ['new', 4], ['weak', 3], ['song', 5], ['play', 2]]);
  // 0.14.0: a 10-minute lesson has a short New block, so it can open the next lesson (Viktor was stuck on lesson 2)
  assert.deepEqual(E.planLesson({ n: 4, songs, minutes: 10 }).blocks.map((b) => [b.id, b.min]), [['warm', 2], ['new', 3], ['weak', 2], ['song', 3]]);
  // basics first: the chords come in the order C, G, F, A minor
  const firstChord = (k) => E.LESSONS.findIndex((l) => l.nw && l.nw.keys && l.nw.keys[0] === k) + 1;
  assert.deepEqual(['chord:major:C', 'chord:major:G', 'chord:major:F', 'chord:minor:A', 'chord:dom7:G'].map(firstChord), [2, 4, 7, 13, 19]);
});

test('progress through the lessons: passed opens the next, a failed New repeats the lesson with another warm-up', () => {
  assert.equal(E.currentLesson([]), 1);
  const p4 = E.planLesson({ n: 4, songs });
  const iNew = p4.blocks.findIndex((b) => b.id === 'new');
  const res = (ok) => { const r = []; r[iNew] = { n: 9, ok, rate: ok / 9 }; return r; };
  assert.equal(E.lessonPassed(p4, res(8), true), true);
  assert.equal(E.lessonPassed(p4, res(5), true), false);
  const p10 = E.planLesson({ n: 2, songs, minutes: 10 }), i10 = p10.blocks.findIndex((b) => b.id === 'new');
  assert.ok(i10 > 0, 'a 10 minute lesson has New');
  const r10 = []; r10[i10] = { n: 9, ok: 8, rate: 8 / 9 };
  assert.equal(E.lessonPassed(p10, r10, true), true, 'a 10 minute lesson opens the next one');
  assert.equal(E.lessonPassed(E.planLesson({ n: 6, songs, minutes: 10 }), [], true), true, 'a 10 minute review lesson passes when played to the end');
  assert.equal(E.lessonPassed(E.planLesson({ n: 6, songs }), [], true), true, 'a review lesson passes when it is played to the end');
  assert.equal(E.lessonPassed(E.planLesson({ n: 6, songs }), [], false), false);
  const hist = [{ t: 1, n: 1, min: 20, passed: true, blocks: [] }, { t: 2, n: 2, min: 20, passed: true, blocks: [] }, { t: 3, n: 3, min: 20, passed: true, blocks: [] }, { t: 4, n: 4, min: 20, passed: false, blocks: [] }];
  assert.equal(E.currentLesson(hist), 4);
  const again = E.planLesson({ n: 4, songs, hist });
  assert.ok(again.blocks[0].run.song !== p4.blocks[0].run.song, 'another warm-up: ' + again.blocks[0].run.song);
  assert.ok(again.blocks.some((b) => b.id === 'new'));
  // 0.16.0: no Extra lesson. A second lesson the same day (even after a dropped 20-minute one) is the next number
  // when the last one passed, has its New block and can pass; the Circle progression is never a lesson warm-up.
  assert.equal(E.isExtra, undefined);
  const now = 10 * E.DAY + 5000;
  const day = [{ t: now - 3000, n: 4, min: 20, passed: true, blocks: [] }, { t: now - 1000, n: 5, min: 20, passed: false, done: false, blocks: [] }];
  assert.equal(E.currentLesson(day), 5);
  const second = E.planLesson({ n: E.currentLesson(day), songs, hist: day, now });
  const iN = second.blocks.findIndex((b) => b.id === 'new');
  assert.ok(iN > 0, 'the second lesson of the day has New');
  const rs = []; rs[iN] = { n: 9, ok: 9, rate: 1 };
  assert.equal(E.lessonPassed(second, rs, true), true, 'and can pass');
  for (let n = 1; n <= E.LESSON_COUNT; n++) {
    for (const attempt of [0, 1, 2, 5]) {
      const hist = Array.from({ length: attempt }, (_, i) => ({ t: i, n, min: 20, passed: false, blocks: [] }));
      const w = E.planLesson({ n, songs, hist }).blocks.find((b) => b.id === 'warm');
      assert.ok(!w || !/circle/.test(w.run.song), `lesson ${n} attempt ${attempt}: ${w && w.run.song}`);
    }
  }
  // old records keep extra: true and stay out of the attempt count
  assert.equal(E.attemptsOf([{ t: 1, n: 2, extra: true, blocks: [] }, { t: 2, n: 2, blocks: [] }], 2), 1);
});

test('weak spots come from the statistics', () => {
  const now = 100 * E.DAY;
  // chords answered right first try too seldom -> 2-3 of them plus the chord pressed instead
  // counts are independent attempts (ind); the legacy n / first say nothing here
  const st = (n, first, conf = {}) => ({ ...E.newStat(), n: n + 10, first: first + 10, last: now, conf, ind: { n, first, last: now } });
  const citems = { 'chord:major:F': st(8, 2, { 4: 4 }), 'chord:minor:D': st(8, 3), 'chord:minor:A': st(10, 5), 'chord:major:C': st(20, 19), 'chord:major:G': st(4, 0) };
  let w = E.weakSpots({ items: citems, now });
  assert.equal(w[0].id, 'chords');
  assert.deepEqual(w[0].chords.weak, ['chord:major:F', 'chord:minor:D', 'chord:minor:A'], 'lowest first-try share first, at least 5 answers (G has 4)');
  assert.equal(w[0].chords.rival, 'chord:major:E', 'E was pressed instead of F');
  assert.equal(w[0].was['chord:major:F'].ok, 2);
  const keys = w[0].run.keys;
  assert.ok(keys.length >= 10 && keys.length <= 12 && keys.every((k, i) => !i || E.baseKey(k) !== E.baseKey(keys[i - 1])), 'interleaved, never the same chord twice in a row');
  assert.ok(keys.every((k) => /@\d$/.test(k)) && new Set(keys).size === keys.length, 'every rep is exact and different');
  assert.ok(!E.weakSpots({ items: citems, now }).some((x) => x.id === 'together'));
  // a chord that reached 85 % in its last two drills drops out
  const h2 = [0, 1].map((i) => ({ t: i, n: 1, blocks: [{ id: 'weak', key: 'x', res: { n: 6, ok: 6, rate: 1, by: { 'chord:major:F': { n: 4, ok: 4 } } } }] }));
  assert.ok(!E.weakSpots({ items: citems, now, hist: h2 })[0].chords.weak.includes('chord:major:F'));
  // one bar of a song that collects the hold mistakes -> loop that bar in Rhythm
  const prog = E.emptyProgress();
  for (let i = 0; i < 14; i++) prog.log.push({ t: now - 1000, song: 'shchedryk', range: '4-8', hands: 'R', mode: 'rhythm', rhythm: [{ bar: 5, what: 'short', m: 67 }] });
  w = E.weakSpots({ prog, songs: [SHCHEDRYK], now });
  assert.equal(w[0].id, 'loopbar');
  assert.deepEqual([w[0].run.song, w[0].run.from, w[0].run.to, w[0].run.mode], ['shchedryk', 5, 6, 'rhythm']);
  assert.ok(/released early/.test(w[0].why));
  // a note mixed up with its neighbours -> only these keys
  // (A is not one of the five notes the course reviews: it counts because a piece he played has it)
  const items = { 'note:9': { ...E.newStat(), n: 30, first: 28, last: now, conf: { 7: 3, 11: 2 }, ind: { n: 24, first: 19, last: now } } };
  const jprog = { songs: { jingle: {} }, log: [] };
  assert.ok(!E.weakSpots({ items, now }).some((x) => x.id === 'neighbours'), 'no piece with A played yet');
  w = E.weakSpots({ items, now, prog: jprog, songs: [JINGLE] });
  assert.equal(w[0].id, 'neighbours');
  assert.deepEqual([...new Set(w[0].run.keys)].sort(), ['note:11', 'note:7', 'note:9']);
  assert.ok(w[0].run.keys.every((k, i) => !i || k !== w[0].run.keys[i - 1]), 'never the same key twice in a row');
  // closed after two good lessons in a row
  const hist = [0.9, 0.9].map((rate, i) => ({ t: i, n: 1, blocks: [{ id: 'weak', key: 'neighbours:note:9', res: { n: 10, ok: 9, rate } }] }));
  assert.ok(E.weakSpots({ items, now, hist, prog: jprog, songs: [JINGLE] })[0].score < w[0].score);
  // nothing known yet: the first habit
  assert.equal(E.weakSpots({ now, n: 1 })[0].key, 'notes:cg');
  assert.equal(E.weakSpots({ now, n: 2 })[0].key, 'chords:chord:major:C');
});

test('review: what the last lesson taught first, at most three single notes, kinds mixed', () => {
  const now = 50 * E.DAY, items = {};
  for (const pc of [0, 2, 4, 5, 7, 9]) items['note:' + pc] = { ...E.newStat(), n: 5, first: 4, last: now - 5 * E.DAY };
  for (const k of ['int:+2', 'int:+4', 'chord:major:C']) items[k] = { ...E.newStat(), n: 5, first: 3, last: now - 5 * E.DAY };
  const keys = E.reviewKeys({ items, lesson: E.LESSONS[4], now });
  assert.equal(keys[0], 'chord:major:G', 'lesson 4 taught G');
  assert.equal(keys.filter((k) => k.startsWith('note:')).length, 3);
  assert.ok(keys.includes('chord:major:C'));
  assert.ok(!keys.some((k) => k.startsWith('int:')), 'no lesson teaches intervals: they stay out of Review');
  assert.ok(keys.every((k) => E.taughtKeys(5).has(k)), 'only what lessons 1-4 taught');
});

test('review pool: notes C to G first, chords only after a lesson taught them', () => {
  assert.deepEqual(E.reviewPool(1), ['note:0', 'note:2', 'note:4', 'note:5', 'note:7']);
  assert.ok(!E.reviewPool(2).some((k) => k.startsWith('chord:')));
  assert.ok(E.reviewPool(3).includes('chord:major:C'));
  assert.ok(!E.reviewPool(3).includes('chord:major:G'));
  assert.ok(E.reviewPool(24).includes('staff:60') && E.reviewPool(24).includes('prog:C'));
  const p1 = E.planLesson({ n: 1, minutes: 20, songs: [], items: { 'int:+2': { ...E.newStat(), n: 5, first: 1, last: 0 }, 'chord:major:F': { ...E.newStat(), n: 5, first: 1, last: 0 } }, now: 99 * E.DAY });
  const rv = p1.blocks.find((b) => b.id === 'review');
  assert.equal(rv.text, 'Review: notes you have learned');
  assert.ok(rv.run.keys.every((k) => k.startsWith('note:')));
  const wk = E.planLesson({ n: 1, minutes: 20, songs: [], now: 99 * E.DAY }).blocks.find((b) => b.id === 'weak');
  assert.equal(wk.text, 'Find the notes C to G · no weak spots yet');
  assert.ok(wk.run.keys.every((k) => k.startsWith('note:')) && true);
  const p2 = E.planLesson({ n: 2, minutes: 20, songs: [], now: 99 * E.DAY });
  assert.equal(p2.blocks.find((b) => b.id === 'weak').key, 'chords:chord:major:C', 'from lesson 2 on the C chord is known');
});

test('block line for the sheet between blocks', () => {
  assert.equal(E.blockLine({ title: 'Warm-up', text: 'Five-finger walk · right hand · with the metronome' }, { runs: 4, clean: 3 }), 'Five-finger walk · 4 runs, 3 clean');
  assert.equal(E.blockLine({ title: 'Review', text: 'Review: notes you have learned' }, { n: 9, ok: 7 }), 'Review: notes you have learned · 7 of 9 first try');
  assert.equal(E.blockLine({ title: 'Weak spot', text: 'Chord together: C major' }, { n: 10, ok: 6, together: 8 }), 'Chord together: C major · 8 of 10 together');
});

test('evenness of a warm-up round', () => {
  const on = (gaps) => { let ms = 0; return [{ ms: 0, beat: 0 }, ...gaps.map((g, i) => ({ ms: (ms += g), beat: i + 1 }))]; };
  assert.equal(E.evenness(on([1000, 990, 1010, 1005, 995]), 1000).verdict, 'even');
  assert.equal(E.evenness(on([700, 720, 690, 710, 705]), 1000).verdict, 'rushing');
  assert.equal(E.evenness(on([1500, 1450, 1520, 1480]), 1000).verdict, 'slow');
  assert.equal(E.evenness(on([600, 1500, 700, 1600, 500, 1400]), 1000).verdict, 'uneven');
});

test('lesson summary and storage', () => {
  const rec = { t: 5, n: 4, min: 20, extra: false, passed: true, done: true, ms: 1200000, blocks: [
    { id: 'warm', title: 'Warm-up', text: 'Skips', res: { runs: 3, clean: 3, rate: 1, even: true, tempo: 70 } },
    { id: 'new', title: 'New', text: 'G chord and the C–G change', res: { n: 9, ok: 8, rate: 8 / 9 } },
    { id: 'weak', title: 'Weak spot', key: 'together:chord:major:C', text: 'Chord together: C major', res: { n: 10, ok: 10, together: 8, rate: 0.8 } },
    { id: 'song', title: 'Song', text: 'Ode to Joy', res: { runs: 4, clean: 0, rate: 0 } }] };
  const before = [{ t: 1, n: 3, passed: true, blocks: [{ id: 'weak', key: 'together:chord:major:C', text: 'Chord together: C major', res: { n: 10, ok: 10, together: 4, rate: 0.4 } }] }];
  const s = E.lessonSummary(rec, before);
  assert.equal(s.better, 'Chord together: C major: 8 of 10 together, was 4 of 10 together.');
  assert.ok(/Song · Ode to Joy/.test(s.weak));
  assert.equal(s.tomorrow, 'Lesson 5: Melody over one bass note.');
  assert.ok(/Lesson 4 again/.test(E.lessonSummary({ ...rec, passed: false }, before).tomorrow));
  // lessons survive backup, restore and merge
  const data = E.emptyData();
  data.lessons.push(rec);
  const back = E.parseBackup(E.toBackup(data));
  assert.equal(back.lessons.length, 1);
  assert.equal(E.mergeData(E.emptyData(), back).data.lessons[0].n, 4);
  assert.equal(E.mergeData(data, back).data.lessons.length, 1);
  assert.equal(E.fullStats(data).lessons.length, 1);
});

test('chord drill: every rep differs, root position, exact octave, hands alternate, at least an octave between reps of a chord', () => {
  const keys = E.chordDrill({ weak: ['chord:major:E♭', 'chord:major:D', 'chord:minor:G'], rival: 'chord:major:A♭' });
  assert.equal(keys.length, 12);
  assert.ok(keys.every((k, i) => !i || E.baseKey(k) !== E.baseKey(keys[i - 1])));
  for (const base of new Set(keys.map(E.baseKey))) {
    const mine = keys.filter((k) => E.baseKey(k) === base).map((k) => E.makeTask(k).steps[0].ids);
    mine.forEach((ids, i) => {
      if (!i) return;
      assert.ok(Math.abs(ids[0] - mine[i - 1][0]) >= 12, base + ': lowest key moves by an octave or more');
      assert.notDeepEqual(ids, mine[i - 1], base + ': other octave');
      assert.equal(ids[0] % 12, mine[i - 1][0] % 12, base + ': root position only');
    });
    assert.ok(mine.every((ids) => ids[0] >= 36 && ids[0] < 84));
  }
  assert.ok(keys.some((k) => E.makeTask(k).steps[0].ids[0] < 60) && keys.some((k) => E.makeTask(k).steps[0].ids[0] >= 60), 'the hands alternate: low (left hand) and high (right hand) octaves');
  const one = E.chordDrill({ weak: ['chord:major:C'], rival: 'chord:major:G' });
  assert.ok(one.every((k, i) => !i || E.baseKey(k) !== E.baseKey(one[i - 1])), 'one weak chord alternates with the rival');
});

test('chord drill summary: first try on the weak chords, was', () => {
  const rec = { t: 5, n: 4, min: 20, extra: false, passed: true, done: true, ms: 1, blocks: [
    { id: 'weak', title: 'Weak spot', key: 'chords:a', text: 'Chords: E♭', was: { 'chord:major:E♭': { n: 6, ok: 2 } }, res: { n: 6, ok: 4, rate: 4 / 6, by: { 'chord:major:E♭': { n: 6, ok: 4 } } } }] };
  assert.equal(E.lessonSummary(rec, []).better, 'E♭ 4 of 6, was 2 of 6.');
  assert.equal(E.blockLine(rec.blocks[0], rec.blocks[0].res), 'Chords: E♭ · 4 of 6 first try');
});

test('weak spot (0.16.0): only what the course taught before this lesson or his pieces use', () => {
  const now = 100 * E.DAY;
  const st = (n, first, conf = {}) => ({ ...E.newStat(), n, first, last: now, conf, ind: { n, first, last: now } });
  // E♭ met in free Practice is weak, but lesson 1 has taught no chord: it stays out
  const items = { 'chord:major:E♭': st(10, 2), 'chord:minor:F': st(10, 3), 'chord:major:C': st(10, 4), 'chord:major:G': st(10, 5) };
  const l1 = E.weakSpots({ items, now, n: 1 });
  assert.ok(l1.every((x) => !(x.chords && x.chords.weak.some((k) => /E♭|minor:F/.test(k)))), JSON.stringify(l1.map((x) => x.key)));
  assert.equal(E.planLesson({ n: 1, songs, items, now }).blocks.find((b) => b.id === 'weak').key, 'notes:cg');
  // lesson 5: C and G are taught (lessons 2 and 4), so they are the drill
  const l5 = E.weakSpots({ items, now, n: 5 });
  assert.deepEqual(l5[0].chords.weak, ['chord:major:C', 'chord:major:G']);
  // a played piece with that chord brings it in
  assert.deepEqual([...E.pieceKeys([JINGLE], { songs: { jingle: {} } })].filter((k) => k.startsWith('chord:')).sort(), ['chord:major:C', 'chord:major:F', 'chord:major:G']);
  assert.equal(E.pieceKeys([JINGLE], { songs: {} }).size, 0, 'a piece never played adds nothing');
  // log entries with dep do not count for "was"
  const log = [];
  for (let i = 0; i < 6; i++) log.push({ t: now - 100 + i, kind: 'chord', key: 'chord:major:C', first: 1, ...(i < 4 ? { dep: ['same'] } : {}) });
  for (let i = 0; i < 3; i++) log.push({ t: now - 10 + i, kind: 'chord', key: 'chord:major:C', first: 0 });
  const w = E.weakSpots({ items, log, now, n: 5 });
  assert.deepEqual(w[0].was['chord:major:C'], { n: 5, ok: 2 });
});
