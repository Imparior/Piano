// Nuvole Bianche: built in for Songs only, never in lessons (0.50.0). Since 0.63.0 it is Viktor's score MIDI (4/4 and
// 12/8, 102 bars, tracks = hands); the old live-performance version's progress moved to nuvole-bianche-v1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NUVOLE } from '../js/songs/nuvole.js';
import { validSong, bars, parseTimed, phraseOnsets, joinSilentPhrases, noteLabel, clickList, clickUnit } from '../js/engine/song.js';
import { upgradeProgress, retireOldNuvole, retireSongData, retireSongCfg, RETIRED_NUV, emptyProgress } from '../js/engine/songprogress.js';
import { notePieces, songStaff } from '../js/staffview.js';
import { readFileSync, readdirSync } from 'node:fs';

const bs = bars(NUVOLE);
const L = (m) => noteLabel(m, true);
const inBar = (b, h) => NUVOLE.notes.filter((n) => n.h === h && n.t >= bs[b - 1].t - 1e-6 && n.t < bs[b - 1].t + bs[b - 1].len - 1e-6);
const show = (b, h) => inBar(b, h).map((n) => L(n.m) + '@' + (n.t - bs[b - 1].t) + ':' + n.d).join(' ');

test('Nuvole Bianche is his score MIDI: 102 bars, 4/4 then 12/8, tracks as hands, every note fingered', () => {
  assert.ok(validSong(NUVOLE));
  assert.equal(NUVOLE.id, 'nuvole-bianche');
  assert.equal(bs.length, 102);
  assert.equal(NUVOLE.notes.filter((n) => n.h === 'R').length, 904); // 909 in the file: 4 twins and 1 grace note out
  assert.equal(NUVOLE.notes.filter((n) => n.h === 'L').length, 845);
  assert.deepEqual(bs.filter((b) => b.num === 4 && b.den === 4).map((b) => b.i + 1), [1, 2, 3, 4, 60, 61, 62, 63]);
  assert.ok(bs.filter((b) => b.num !== 4).every((b) => b.num === 12 && b.den === 8 && b.len === 6));
  assert.equal(NUVOLE.bpm, 120);
  assert.equal(NUVOLE.keyName, 'F minor');
  assert.ok(NUVOLE.notes.every((n) => n.f >= 1 && n.f <= 5 && n.d > 0));
  // from bar 1, as in the file
  assert.equal(show(1, 'R'), 'C4@0:2 D♭4@2:2');
  assert.equal(show(1, 'L'), 'F3@0:2 A♭3@0:2 D♭3@2:2 F3@2:2 A♭3@2:2');
  assert.equal(show(5, 'R'), 'F4@0:3 B♭4@0:0.5 A♭4@0.5:1 A♭4@1.5:1 A♭4@2.5:0.5 F4@3:3 B♭4@3:0.5 A♭4@3.5:1 A♭4@4.5:1 A♭4@5.5:0.5');
  assert.equal(show(5, 'L'), 'F2@0:6 C3@0:6 F3@0:6');
  assert.equal(show(13, 'L'), 'F2@0:0.5 C3@0.5:0.5 F3@1:0.5 C3@1.5:0.5 F3@2:0.5 C3@2.5:0.5 F2@3:0.5 C3@3.5:0.5 F3@4:0.5 C3@4.5:0.5 F3@5:0.5 C3@5.5:0.5');
  // the hands are the file's tracks: the left hand plays above middle C in places, the right below it
  assert.ok(NUVOLE.notes.some((n) => n.h === 'L' && n.m >= 60) && NUVOLE.notes.some((n) => n.h === 'R' && n.m < 60));
  // nothing twice: one key, one hand, one onset
  const seen = new Set(NUVOLE.notes.map((n) => n.h + n.m + '@' + n.t));
  assert.equal(seen.size, NUVOLE.notes.length);
});

test('fingers: a finger that holds a key is not used for another key, a chord goes along the hand', () => {
  for (const h of ['R', 'L']) {
    const hn = NUVOLE.notes.filter((n) => n.h === h);
    for (const n of hn) {
      const clash = hn.find((x) => x !== n && x.m !== n.m && x.f === n.f && x.t > n.t + 1e-6 && x.t < n.t + n.d - 1e-6);
      assert.ok(!clash, `${h} ${L(n.m)} finger ${n.f} still held when ${clash && L(clash.m)} takes it (bar ${bs.findIndex((b) => n.t < b.t + b.len) + 1})`);
      const same = hn.filter((x) => Math.abs(x.t - n.t) < 1e-6 && x !== n);
      for (const x of same) assert.ok((h === 'R') === (x.m > n.m) ? x.f > n.f : x.f < n.f, `${h} chord ${L(n.m)}${n.f} ${L(x.m)}${x.f}`);
    }
  }
  // the theme: F4 held by the thumb under B♭4 A♭4 (4 3); the left hand's open fifth and octave 5 3 1
  assert.deepEqual(inBar(5, 'R').slice(0, 3).map((n) => n.f), [1, 4, 3]);
  assert.deepEqual(inBar(13, 'L').slice(0, 3).map((n) => n.f), [5, 3, 1]);
});

test('named phrases: in order over every bar, both hands play in each, none over a change of metre', () => {
  const P = NUVOLE.phrases;
  assert.equal(P.length, 26);
  assert.equal(P[0].from, 0);
  P.forEach((q, i) => i && assert.equal(q.from, P[i - 1].to, 'phrases stay one after another'));
  assert.equal(P[P.length - 1].to, bs.length);
  assert.equal(new Set(P.map((q) => q.name)).size, P.length);
  for (const q of P) {
    assert.ok(phraseOnsets(NUVOLE, q, 'R') > 0 && phraseOnsets(NUVOLE, q, 'L') > 0, q.name + ': both hands play');
    assert.equal(new Set(bs.slice(q.from, q.to).map((b) => b.num + '/' + b.den)).size, 1, q.name + ': one metre');
    assert.ok(!/^Bars \d/.test(q.name));
  }
  // the silent bars 59 and 96 (the file holds the chord there) end a phrase with notes in it
  assert.ok(P.some((q) => q.from < 58 && q.to === 59) && P.some((q) => q.from < 95 && q.to === 96));
  // a leading silent phrase joins the one after it (0.62.3)
  const s = { ...NUVOLE, notes: NUVOLE.notes.filter((n) => n.t >= 8) };
  assert.deepEqual(joinSilentPhrases(s, [{ from: 0, to: 2 }, { from: 2, to: 4 }]), [{ from: 0, to: 4 }]);
});

test('parseTimed takes one length per bar (a piece whose metre changes)', () => {
  const ns = parseTimed(['C4@0:4', 'D4@1.5:1.5', 'E4@0:6'], 'R', [4, 6, 6]);
  assert.deepEqual(ns.map((n) => n.t), [0, 5.5, 10]);
  assert.throws(() => parseTimed(['C4@0:1', 'D4@0:1'], 'R', [4]));
});

test('Nuvole Bianche stays out of lessons: flagged songOnly and filtered in app.js', () => {
  // 0.60.1: app.js was split into js/app/*.js; the source is every file of the app
  const app = ['app.js', ...readdirSync(new URL('../js/app/', import.meta.url)).map((f) => 'app/' + f)].map((f) => readFileSync(new URL('../js/' + f, import.meta.url), 'utf8')).join('\n');
  assert.match(app, /NUVOLE\.songOnly = true/);
  // 0.55.0: except the one he made his main piece himself (plan "Lessons from the main piece": Songs only pieces can be chosen)
  assert.match(app, /planSongs = \(\) => allSongs\(\)\.filter\(\(s\) => !s\.songOnly \|\| s\.id === cfg\.mainSong\)/);
  assert.ok(!/songs: allSongs\(\)/.test(app), 'engine calls must use planSongs()');
});

test('the old piece\'s progress moves to nuvole-bianche-v1, once, nothing deleted', () => {
  const p = { v: 2, up: 2, songs: { 'nuvole-bianche': { bars: { 3: { B: { n: { runs: 4 } } } } }, shchedryk: { bars: {} } }, log: [{ t: 1, song: 'nuvole-bianche', range: '0-4', hands: 'B' }, { t: 2, song: 'shchedryk', range: '0-4', hands: 'R' }], ret: { shchedryk: { to: 'shchedryk-v1', t: 0, songs: 0, runs: 0 } } };
  upgradeProgress(p, () => null);
  assert.equal(p.up, 3);
  assert.equal(p.songs['nuvole-bianche'], undefined);
  assert.equal(p.songs[RETIRED_NUV].bars[3].B.n.runs, 4);
  assert.deepEqual(p.log.map((e) => e.song), [RETIRED_NUV, 'shchedryk']);
  assert.equal(p.ret.nuvole.runs, 1);
  // once: a run of the new piece after that stays
  p.log.push({ t: 3, song: 'nuvole-bianche' });
  assert.equal(retireOldNuvole(p), 0);
  assert.equal(p.log[2].song, 'nuvole-bianche');
  // a fresh start has nothing to move
  assert.equal(emptyProgress().up, 3);
  // attempts of a Restore: those played on the new arrangement stay (keep)
  const a = { songs: {}, log: [{ song: 'nuvole-bianche', arr: 'old' }, { song: 'nuvole-bianche', arr: 'new' }] };
  retireOldNuvole(a, 0, (e) => e.arr === 'new');
  assert.deepEqual(a.log.map((e) => e.song), [RETIRED_NUV, 'nuvole-bianche']);
});

test('sittings, left hand memory, tempo of the old piece move with it', () => {
  const data = { guide: { 'nuvole-bianche': { days: { x: 1 } }, shchedryk: { days: {} } }, lhm: { v: 1, s: { 'nuvole-bianche': { bars: { 1: {} } } } } };
  assert.equal(retireSongData(data, 'nuvole-bianche', RETIRED_NUV), 2);
  assert.deepEqual(Object.keys(data.guide).sort(), [RETIRED_NUV, 'shchedryk']);
  assert.deepEqual(data.lhm.s[RETIRED_NUV], { bars: { 1: {} } });
  const song = { tempo: { 'nuvole-bianche': 55, ode: 80 }, lh: {} };
  assert.equal(retireSongCfg(song, 'nuvole-bianche', RETIRED_NUV), 1);
  assert.deepEqual(song.tempo, { ode: 80, [RETIRED_NUV]: 55 });
});

test('12/8 metronome: dotted quarter clicks, quarters in the 4/4 bars, each bar accented', () => {
  assert.equal(clickUnit(bs[0]), 1);
  assert.equal(clickUnit(bs[4]), 1.5);
  assert.equal(clickUnit({ num: 3, den: 4 }), 1);
  assert.equal(clickUnit({ num: 6, den: 8 }), 1.5);
  assert.equal(clickUnit({ num: 2, den: 2 }), 2, '2/2 clicks half notes (0.64.0, stage W1-A)');
  assert.equal(clickUnit({ num: 3, den: 8 }), 0.5, '3/8 clicks eighths (0.64.0)');
  const c = clickList(bs, 3, bs[6].t); // bars 4-6
  assert.deepEqual(c.map((x) => x.b), [0, 1, 2, 3, 4, 5.5, 7, 8.5, 10, 11.5, 13, 14.5]);
  assert.deepEqual(c.filter((x) => x.acc).map((x) => x.b), [0, 4, 10]);
  // a window ending mid-bar stops there
  assert.equal(clickList(bs, 4, bs[4].t + 3).length, 2);
});

test('12/8 on the staff: written values tied at the beats, eighths beamed in threes, the time signature where it changes', () => {
  const B7 = bs[6];
  // E♭4 held 2.5 from the bar's middle: a dotted quarter tied to a quarter
  assert.deepEqual(notePieces(B7.t + 3, B7.t + 5.5, B7).map(([a, z]) => [a - B7.t, z - B7.t]), [[3, 4.5], [4.5, 5.5]]);
  // off the beat: a quarter from the second eighth ends on the beat; from 2.5 to the end of the bar: an eighth, a dotted half
  assert.deepEqual(notePieces(B7.t + 0.5, B7.t + 1.5, B7).map(([a, z]) => [a - B7.t, z - B7.t]), [[0.5, 1.5]]);
  assert.deepEqual(notePieces(B7.t + 2.5, B7.t + 6, B7).map(([a, z]) => [a - B7.t, z - B7.t]), [[2.5, 3], [3, 6]]);
  // a simple metre keeps its written values where they are, as before
  const B44 = { t: 0, len: 4, num: 4, den: 4 };
  assert.deepEqual(notePieces(1, 3, B44), [[1, 3]]);
  assert.deepEqual(notePieces(0, 2.5, B44), [[0, 2], [2, 2.5]]);
  const st = songStaff({ song: NUVOLE, bars: bs, label: (m) => L(m), from: 3, to: 5, hands: 'B', widthPx: 840, names: false, fingers: true, show: 'all' });
  const html = st.systems.map((x) => x.html).join('');
  assert.ok(/<text class="tsg"[^>]*>12<\/text>/.test(html) && /<text class="tsg"[^>]*>4<\/text>/.test(html), 'bar 4 shows 4/4, bar 5 shows 12/8');
  const st13 = songStaff({ song: NUVOLE, bars: bs, label: (m) => L(m), from: 12, to: 13, hands: 'L', widthPx: 840, names: false, fingers: true, show: 'all' });
  assert.equal((st13.systems.map((x) => x.html).join('').match(/class="beam /g) || []).length, 4, 'bar 13 left hand: four beams of three eighths');
});
