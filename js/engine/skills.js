// Skill map (redesign stage 3): six tracks, five steps, about 90 skills, each with its own prerequisites, one
// control series and the drills that train it. Pure: no DOM, no clock (callers pass `now` and the time zone).
//
// State of a skill, kept in data.skills[id] (absent = not started):
//   { s: 'I' | 'P' | 'R', i, p, r, ok, cold, d, c, fail, t }
//   I Introduced  done at least once (help allowed)                               i = when
//   P Practiced   the control series of independent attempts passed               p = when; this opens new skills
//   R Retained    the first try of a day passed twice: on a later day and 4+ days after that   r = when
//   ok = cold checks passed in a row (2 = Retained, then checks after 14 and 30 days), cold = time of the last one,
//   d = last day looked at for cold checks, c = cold checks count only after this time (seeding from history sets it
//   to "now", so no skill becomes Retained from old data), fail = time of a failed cold check (the skill returns to
//   Practiced, goes into the next session and needs its control series again), t = last evidence.
// Evidence is read from what the app already stores (data contract of schema 2 in the redesign hand-off):
//   data.log   task attempts; `dep` lists why an attempt is dependent (again, same, hint, teach), none = independent.
//              By feel attempts (mode 'feel') are grouped into rounds. Results of the drills still to be built are
//              expected here as one entry per series: { t, kind: 'drill', key: 'change:C>G' | 'pat:<id>' | 'shift:<id>',
//              bpm, n, ok (hits or on-beat count), tags: [...], dep }.
//   prog.log   song runs (mode notes | rhythm | recall | perf, ab = abandoned, hint = Hint or Listen used, pass =
//              graded Rhythm pass, stops and notes (share 0..1) for Performance).
//   prog.songs[id].bars[bar][R|L|B][n|r|c|p] = { runs, clean, errs, streak, last }   per-bar summaries.
// Not counted as mastery, by construction: a retry, the same task as the one before, a hinted answer, teaching
// repeats, a series with fewer than three different items (flag `teach`), and a single success.

import { dayOf } from './session.js';
import { baseKey } from './tasks.js';
import { bars, sliceNotes } from './song.js';
import { detectChord, chordTitle } from './theory.js';

export const TRACKS = [
  { id: 'kb', title: 'Keyboard' }, { id: 'rh', title: 'Rhythm' }, { id: 'ha', title: 'Harmony' },
  { id: 'co', title: 'Coordination' }, { id: 're', title: 'Repertoire' }, { id: 'rd', title: 'Reading' },
];
export const trackTitle = (id) => (TRACKS.find((t) => t.id === id) || {}).title || id;
export const MAP_STEPS = ['First sounds', 'Melody over a bass', 'Chords in the left hand', 'Moving accompaniment', 'Expression and independence'];

// Control series, starting thresholds (tune on real data). `cold` = how many first tries of a day make a cold check.
export const SERIES = {
  name: { of: 10, need: 9, med: 2000, cold: 3 }, // note by name: 9 of 10 first try, median under 2 s
  one: { of: 6, need: 5, med: 3000, cold: 2 }, // one or two items mixed with known ones
  chord: { of: 6, need: 5, each: 3000, cold: 1 }, // chord by name, mixed with two others: 5 of 6, each under 3 s
  shape: { of: 3, need: 3, allow: ['teach', 'same'], cold: 1 }, // chord tones and shape: three times right without a hint
  feel: { bpm: 60, n: 20, miss: 1 }, // a By feel round of 20 with at most one miss at 60 bpm
  change: { bpm: 60, n: 8, need: 7 }, // 8 changes at 60 bpm, a chord per two beats, 7 of 8 on the beat
  shift: { bpm: 60, n: 12, miss: 1 },
  pattern: { share: 0.85, row: 2 }, // two different patterns in a row, 85 % on the beat each (check.same: the same one twice)
  recall: { row: 2 }, // two clean Recall runs in a row without Hint
  tempo: { tempo: 70, count: 2 }, // fragment in rhythm: two passes at 70 % tempo
  perf: { tempo: 80, notes: 0.9 }, // Performance without stops: 90 % of the notes and a rhythm pass at 80 % tempo
  runs: { row: 2 }, // a warm-up or drill: two clean runs in a row
  moves: { bpm: 60, n: 20, miss: 1 }, // a Moves round of 20 with at most one miss at 60 bpm (as By feel)
  groups: { bpm: 60, n: 5, miss: 1 }, // Groups of four: 5 groups, at most one failed, at 60 bpm
  chfeel: { bpm: 60, n: 12, miss: 1 }, // Chords by feel: a round of 12+ chords with at most one miss at 60 bpm
  scale: { row: 2 }, // a scale: two clean Performance runs in a row with each hand (perf rule per run)
  // keyboard course (0.33.0, Viktor 2026-12-12: "90% точности без подсказок ... стабильность в нескольких раундах"):
  // 9 of the last 10 independent first tries, over at least two rounds, no time limit (speed is kb.white / kb.exact)
  course: { of: 10, need: 9, rounds: 2, cold: 2 },
  sread: { bpm: 0, n: 10, need: 9 }, // a Staff course drill round: 10 answers without help, 9 right first try (0.31.0)
};
// Days that must pass before the next cold check, by checks already passed: next day, 4+ days, then 14 and 30.
export const COLD_GAP = [1, 4, 14, 30];
// At most this many open (Introduced, not Practiced) skills per track before a new one opens. No calendar limit.
export const MAX_OPEN_SKILLS = 3;
// Drill kinds the app could run in 0.14.0. The generator schedules a skill only through a drill that exists.
export const DRILLS_NOW = ['notes', 'feel', 'chords', 'intervals', 'read', 'song'];
// Every kind the app runs since 0.22.0 (Today sessions): + Songs Recall and Performance, Harmony (chord steps, Build a
// chord, Changes), Rhythm patterns, Shifts, Read notes on the piano. The first kind of a skill's list that is here wins.
// 0.24.1: + Moves (By feel › Moves), Chords by feel, scales through the song modes (today.js drillRuns 'scale').
// 0.32.0: + the rhythm course (rcourse.js; Practice › Rhythm › Course), listed before Rhythm patterns in the rows it trains.
// 0.31.0: + the Staff course (sread.js), first for every Reading skill. 0.33.0: + the keyboard course (keycourse.js).
export const DRILLS_ALL = [...DRILLS_NOW, 'recall', 'perf', 'steps', 'build', 'changes', 'patterns', 'shifts', 'readplay', 'moves', 'chfeel', 'scale', 'sread', 'rcourse', 'keys'];

const n = (pcs) => pcs.map((pc) => 'note:' + pc);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const CH = { C: 'major:C', F: 'major:F', G: 'major:G', Am: 'minor:A', G7: 'dom7:G', Dm: 'minor:D', Em: 'minor:E' };
const chordName = (k) => { const [type, root] = k.split(':'); return chordTitle(root, type); };
const pat = (tags, songs = [], extra = {}) => ({ type: 'pattern', tags, songs, ...extra });
const play = (songs, hands) => ({ type: 'runs', songs, ...(hands ? { hands } : {}) });
const both = (feature, songs = []) => ({ type: 'runs', songs, feature, hands: 'B' });
const song = (id) => ['song', { song: id }];
const LATER = { type: 'later' }; // nothing in the app can train or measure it yet

// [id, track, step, title, needs, check, drills (first available kind wins), extra]
const ROWS = [
  // ---- Keyboard
  // keyboard course (0.33.0): the course screen (drill kind keys, keycourse.js) teaches with help that fades; the plain
  // trainer stays as the second drill (cold checks of note keys are merged into its first-try round)
  ['kb.grp', 'kb', 1, 'Groups of two and three black keys', [], { type: 'tasks', keys: ['kgrp:2', 'kgrp:3'], ...SERIES.course, kinds: 2 }, [['keys', { step: 0 }]]],
  ['kb.landmarks', 'kb', 1, 'C and F by the black keys', ['kb.grp'], { type: 'tasks', keys: n([0, 5]), ...SERIES.one, med: 0 }, [['keys', { step: 1 }], ['notes', { pcs: [0, 5] }]]],
  ['kb.c4g4', 'kb', 1, 'C4 D4 E4 F4 G4 from middle C', ['kb.landmarks'], { type: 'tasks', keys: [60, 62, 64, 65, 67].map((m) => 'pitch:' + m), ...SERIES.course, kinds: 3 }, [['keys', { step: 2 }]]],
  ['kb.c5', 'kb', 1, 'Up to C5: A4 B4 C5', ['kb.c4g4'], { type: 'tasks', keys: [69, 71, 72].map((m) => 'pitch:' + m), ...SERIES.course, kinds: 3 }, [['keys', { step: 3 }]]],
  ['kb.white', 'kb', 1, 'All white keys by name', ['kb.landmarks', 'kb.c5'], { type: 'tasks', keys: n([0, 2, 4, 5, 7, 9, 11]), ...SERIES.name }, [['keys', { step: 4 }], ['notes', { pcs: [0, 2, 4, 5, 7, 9, 11] }]]],
  ['kb.cpos', 'kb', 1, 'Five-finger position from C', ['kb.landmarks'], play(['wu-walk']), [song('wu-walk')]],
  ['kb.exact', 'kb', 2, 'The exact key in octaves 3 to 5', ['kb.white'], { type: 'tasks', keys: range(48, 83).map((m) => 'pitch:' + m), ...SERIES.name, med: 3000 }, [['keys', { step: 5 }], ['notes', { octave: 'Exact', span: 'near' }]]],
  ['kb.black', 'kb', 2, 'Black keys: sharps and flats', ['kb.white'], { type: 'tasks', keys: n([1, 3, 6, 8, 10]), ...SERIES.course, kinds: 3 }, [['keys', { step: 6 }]]],
  ['kb.black.10', 'kb', 2, 'B♭', ['kb.white'], { type: 'tasks', keys: ['note:10'], ...SERIES.one }, [['keys', { step: 6, keys: ['note:10'] }], ['notes', { pcs: [10] }]]],
  ['kb.black.3', 'kb', 2, 'E♭', ['kb.white'], { type: 'tasks', keys: ['note:3'], ...SERIES.one }, [['keys', { step: 6, keys: ['note:3'] }], ['notes', { pcs: [3] }]]],
  ['kb.feel.r4', 'kb', 2, 'By feel: right hand, octave 4', ['kb.white', 'kb.cpos'], { type: 'feel', steps: [0], ...SERIES.feel }, [['feel', { step: 0 }]]],
  ['kb.feel.l3', 'kb', 2, 'By feel: left hand, octave 3', ['kb.white', 'kb.cpos'], { type: 'feel', steps: [1], ...SERIES.feel }, [['feel', { step: 1 }]]],
  ['kb.feel.two', 'kb', 3, 'By feel over two octaves', ['kb.feel.r4', 'kb.feel.l3'], { type: 'feel', steps: [2], ...SERIES.feel }, [['feel', { step: 2 }]]],
  ['kb.shifts', 'kb', 3, 'Shifts: positions C, F and G without looking', ['kb.feel.r4'], { type: 'drill', keys: ['shift:pos'], ...SERIES.shift }, [['shifts', { id: 'pos' }]]],
  ['kb.shifts.bass', 'kb', 3, 'Shifts: the bass by an octave and the roots C, F, G, A', ['kb.feel.l3'], { type: 'drill', keys: ['shift:bass', 'shift:roots'], ...SERIES.shift }, [['shifts', { id: 'bass' }]]],
  // Keyboard without looking (0.24.1): Moves by step, skip and up to a fifth (both hands), Groups of four; scales one
  // hand at a time through Learn (fingers), Rhythm and Performance without keys (C at step 2 in quarter notes, approved
  // 2026-12-11 "Как советуешь").
  ['kb.moves.step', 'kb', 2, 'Moves: a step from the last key, no looking', ['kb.feel.r4'], { type: 'drill', keys: ['moves:step'], ...SERIES.moves }, [['moves', { step: 0 }]]],
  ['kb.moves.skip', 'kb', 2, 'Moves: steps and skips', ['kb.moves.step', 'ha.skip'], { type: 'drill', keys: ['moves:skip'], ...SERIES.moves }, [['moves', { step: 1 }]]],
  ['kb.moves.wide', 'kb', 3, 'Moves up to a fifth, both hands', ['kb.moves.skip', 'kb.feel.l3'], { type: 'drill', keys: ['moves:wide', 'moves:wideL'], all: true, ...SERIES.moves }, [['moves', { steps: [2, 3] }]]],
  ['kb.groups', 'kb', 3, 'Groups of four notes by name', ['kb.moves.skip'], { type: 'drill', keys: ['moves:groups'], ...SERIES.groups }, [['moves', { step: 4 }]]],
  ['kb.scale.C', 'kb', 2, 'C major scale, one octave', ['kb.cpos'], { type: 'scale', song: 'wu-scale' }, [['scale', { song: 'wu-scale' }]]],
  ['kb.scale.G', 'kb', 3, 'G major scale, one octave', ['kb.scale.C'], { type: 'scale', song: 'wu-scale-G' }, [['scale', { song: 'wu-scale-G' }]]],
  ['kb.scale.F', 'kb', 3, 'F major scale, one octave', ['kb.scale.C', 'kb.black.10'], { type: 'scale', song: 'wu-scale-F' }, [['scale', { song: 'wu-scale-F' }]]],
  ['kb.scale.Am', 'kb', 3, 'A minor scale, one octave', ['kb.scale.C'], { type: 'scale', song: 'wu-scale-Am' }, [['scale', { song: 'wu-scale-Am' }]]],
  ['kb.feel.wide', 'kb', 4, 'By feel across the working range', ['kb.feel.two'], { type: 'feel', steps: [5], ...SERIES.feel }, [['feel', { step: 5 }]]],
  ['kb.dynamics', 'kb', 5, 'Soft and loud', ['kb.feel.two'], LATER, []],
  ['kb.legato', 'kb', 5, 'Legato: joined notes', ['kb.scale.C'], LATER, []],
  // ---- Rhythm
  ['rh.pulse', 'rh', 1, 'A steady pulse with the click', [], pat(['pulse'], ['dr-count'], { same: true, of: 3 }), [['rcourse', { tags: ['pulse'] }], ['patterns', { tags: ['pulse'] }], song('dr-count')]], // a pulse is one pattern: two good runs of it, one miss between them allowed (of: 3)
  ['rh.quarters', 'rh', 1, 'Quarter and half notes', ['rh.pulse'], pat(['quarters'], ['dr-count']), [['rcourse', { tags: ['quarters'] }], ['patterns', { tags: ['quarters'] }], song('dr-count')]],
  ['rh.44', 'rh', 1, 'Counting in 4/4', ['rh.pulse'], pat(['4/4'], ['dr-count', 'dr-bass']), [['rcourse', { tags: ['4/4'] }], ['patterns', { tags: ['4/4'] }], song('dr-bass')]],
  ['rh.eighths', 'rh', 2, 'Eighth notes in pairs', ['rh.quarters'], pat(['eighths'], ['dr-eighths']), [['rcourse', { tags: ['eighths'] }], ['patterns', { tags: ['eighths'] }], song('dr-eighths')]],
  ['rh.34', 'rh', 2, '3/4 time', ['rh.quarters'], pat(['3/4'], ['dr-34']), [['rcourse', { tags: ['3/4'] }], ['patterns', { tags: ['3/4'] }], song('dr-34')]],
  // 0.32.0 rhythm course stage 7: the motif of Shchedryk (quarter, two eighths, quarter) on one key, then its real notes
  ['rh.shch', 'rh', 2, 'Shchedryk rhythm: quarter, two eighths, quarter', ['rh.eighths', 'rh.34'], pat(['shch']), [['rcourse', { tags: ['shch'] }]]],
  ['rh.whole', 'rh', 2, 'Whole and dotted half notes', ['rh.quarters'], pat(['long'], []), [['rcourse', { tags: ['long'] }], ['patterns', { tags: ['long'] }]]],
  ['rh.rests', 'rh', 2, 'Rests', ['rh.quarters'], pat(['rests'], ['dr-rests']), [['rcourse', { tags: ['rests'] }], ['patterns', { tags: ['rests'] }], song('dr-rests')]],
  ['rh.dotquarter', 'rh', 3, 'Dotted quarter and eighth', ['rh.eighths'], pat(['dotted-quarter']), [['patterns', { tags: ['dotted-quarter'] }]]],
  ['rh.fade', 'rh', 3, 'Keeping the tempo when the metronome drops out', ['rh.eighths'], pat(['fade']), [['rcourse', { tags: ['fade'] }], ['patterns', { tags: ['fade'] }]]],
  ['rh.accomp8', 'rh', 4, 'Eighths in the accompaniment', ['rh.eighths', 'co.bassbar'], pat(['lh-eighths']), [['patterns', { tags: ['lh-eighths'] }]]],
  ['rh.sync', 'rh', 4, 'Syncopation', ['rh.dotquarter'], pat(['sync']), [['patterns', { tags: ['sync'] }]]],
  ['rh.free', 'rh', 4, 'Playing without the metronome, tempo checked', ['rh.fade'], pat(['free']), [['patterns', { tags: ['free'] }]]],
  ['rh.dotted', 'rh', 5, 'Dotted rhythm', ['rh.dotquarter'], pat(['dotted']), [['patterns', { tags: ['dotted'] }]]],
  ['rh.ties', 'rh', 5, 'Tied notes', ['rh.dotquarter'], pat(['ties']), [['patterns', { tags: ['ties'] }]]],
  ['rh.68', 'rh', 5, '6/8 time', ['rh.34', 'rh.eighths'], pat(['6/8']), [['patterns', { tags: ['6/8'] }]]],
  // ---- Harmony (root position only, lead-sheet names)
  ['ha.step', 'ha', 1, 'Step: the next key', ['kb.white'], { type: 'tasks', keys: ['int:+2', 'int:-2', 'int:+1', 'int:-1'], ...SERIES.one }, [['intervals', { semis: [2] }]]],
  ['ha.skip', 'ha', 1, 'Skip: over one key, a third', ['ha.step'], { type: 'tasks', keys: ['build:third', 'int:+4', 'int:+3', 'int:-4', 'int:-3'], ...SERIES.one }, [['build', { what: 'third' }], ['intervals', { semis: [4, 3] }], song('wu-skips')]],
  ['ha.triad', 'ha', 2, 'The triad: root, third, fifth', ['ha.skip'], { type: 'tasks', keys: ['build:triad', 'build:fifth', 'int:+7'], ...SERIES.one }, [['build', { what: 'triad' }], ['intervals', { semis: [7] }]]],
  ['ha.thirds', 'ha', 2, 'Major and minor third', ['ha.skip'], { type: 'tasks', keys: ['build:third-major', 'build:third-minor', 'int:+4', 'int:+3'], ...SERIES.one, kinds: 2 }, [['build', { what: 'thirds' }], ['intervals', { semis: [4, 3] }]]],
  ...['C', 'F', 'G', 'Am'].map((c) => ['ha.shape.' + CH[c], 'ha', 2, c + ': tones and shape', ['ha.triad'], { type: 'tasks', keys: ['chord:' + CH[c]], ...SERIES.shape }, [['steps', { chord: c, stage: 'shape' }], ['chords', { keys: [CH[c]], stage: 'shape' }]]]),
  ...['C', 'F', 'G', 'Am'].map((c) => ['ha.name.' + CH[c], 'ha', 3, c + ' by name, no help', ['ha.shape.' + CH[c]], { type: 'tasks', keys: ['chord:' + CH[c]], ...SERIES.chord }, [['steps', { chord: c, stage: 'name' }], ['chords', { keys: [CH[c]], stage: 'name' }]]]),
  ...[['C', 'F'], ['C', 'G'], ['F', 'G'], ['G', 'Am'], ['Am', 'F']].map(([a, b]) => ['ha.change.' + a + '-' + b, 'ha', 3, 'Chord change ' + a + ' ↔ ' + b, ['ha.name.' + CH[a], 'ha.name.' + CH[b], 'kb.shifts.bass'],
    { type: 'drill', keys: ['change:' + a + '>' + b, 'change:' + b + '>' + a], all: true, ...SERIES.change }, [['changes', { seq: [a, b] }]]]),
  ['ha.chain.CFGC', 'ha', 3, 'C – F – G – C to the metronome', ['ha.change.C-F', 'ha.change.F-G', 'ha.change.C-G'], { type: 'drill', keys: ['change:C>F>G>C'], ...SERIES.change }, [['changes', { seq: ['C', 'F', 'G', 'C'] }]]],
  ['ha.chain.CGAmF', 'ha', 3, 'C – G – Am – F to the metronome', ['ha.change.C-G', 'ha.change.G-Am', 'ha.change.Am-F', 'ha.change.C-F'], { type: 'drill', keys: ['change:C>G>Am>F'], ...SERIES.change }, [['changes', { seq: ['C', 'G', 'Am', 'F'] }]]],
  ...['G7', 'Dm', 'Em'].map((c) => ['ha.name.' + CH[c], 'ha', 4, c + ' by name, no help', ['C', 'F', 'G', 'Am'].map((x) => 'ha.name.' + CH[x]), { type: 'tasks', keys: ['chord:' + CH[c]], ...SERIES.chord }, [['steps', { chord: c, stage: 'name' }], ['chords', { keys: [CH[c]], stage: 'name' }]]]),
  // Chords by feel (0.24.1): the chord name only, no keys on the screen; one row per step of its ladder (chfeel.js)
  ['ha.feel.basic', 'ha', 3, 'C F G Am by feel, left hand', ['C', 'F', 'G', 'Am'].map((x) => 'ha.name.' + CH[x]), { type: 'drill', keys: ['chfeel:0'], ...SERIES.chfeel }, [['chfeel', { step: 0 }]]],
  ['ha.feel.right', 'ha', 3, 'Chords by feel, right hand', ['ha.feel.basic'], { type: 'drill', keys: ['chfeel:1'], ...SERIES.chfeel }, [['chfeel', { step: 1 }]]],
  ['ha.feel.two', 'ha', 4, 'Chords by feel, left hand over two octaves', ['ha.feel.basic'], { type: 'drill', keys: ['chfeel:2'], ...SERIES.chfeel }, [['chfeel', { step: 2 }]]],
  ['ha.feel.more', 'ha', 4, 'G7, Dm and Em by feel', ['ha.feel.basic', ...['G7', 'Dm', 'Em'].map((x) => 'ha.name.' + CH[x])], { type: 'drill', keys: ['chfeel:3'], ...SERIES.chfeel }, [['chfeel', { step: 3 }]]],
  ['ha.broken', 'ha', 4, 'Broken chords', ['ha.name.major:C', 'ha.name.major:F', 'ha.name.major:G'], play(['wu-broken']), [song('wu-broken')]],
  ['ha.alberti', 'ha', 4, 'Alberti bass', ['ha.broken'], play(['wu-alberti']), [song('wu-alberti')]],
  ['ha.waltz', 'ha', 4, 'Waltz pattern', ['ha.broken'], play(['wu-waltz']), [song('wu-waltz')]],
  ['ha.circle', 'ha', 4, 'Circle Am – Dm – G – C', ['ha.name.minor:A', 'ha.name.minor:D', 'ha.name.major:G', 'ha.name.major:C', 'ha.broken'], play(['wu-circle-0']), [song('wu-circle-0')]],
  ['ha.close', 'ha', 5, 'Close position (inversions)', ['ha.chain.CFGC', 'ha.chain.CGAmF'], LATER, []],
  ['ha.chart', 'ha', 5, 'Playing from a chord chart', ['ha.chain.CGAmF'], LATER, []],
  // ---- Coordination
  ['co.turns', 'co', 1, 'Hands in turn', ['kb.cpos'], play(['wu-harp'], 'B'), [song('wu-harp')]],
  ['co.mirror', 'co', 1, 'Mirror: both hands move apart and back', ['kb.cpos'], play(['wu-mirror'], 'B'), [song('wu-mirror')]],
  ['co.longbass', 'co', 2, 'A long bass note under the melody', ['kb.cpos'], both('longbass', ['dr-bass']), [song('dr-bass')]],
  ['co.bassbar', 'co', 2, 'The bass changes every bar', ['co.longbass'], both('bassbar', ['dr-bass']), [song('dr-bass')]],
  ['co.chord1', 'co', 3, 'A chord on beat one under the melody', ['co.longbass', 'ha.change.C-F', 'ha.change.C-G'], both('chord1', ['dr-both']), [song('dr-both')]],
  ['co.bass5', 'co', 3, 'Bass with a fifth', ['co.bassbar'], both('bass5'), [['bass5', {}]]],
  ['co.pattern', 'co', 4, 'A steady left-hand pattern under a free melody', ['ha.broken', 'co.chord1'], both('lhpattern', ['wu-alberti']), [song('wu-alberti')]],
  ['co.poly', 'co', 4, 'Different rhythms in the two hands', ['co.pattern'], both('poly'), [['poly', {}]]],
  ['co.balance', 'co', 5, 'Melody louder than the accompaniment', ['co.pattern'], LATER, []],
  ['co.pedal', 'co', 5, 'Pedal', ['co.chord1'], LATER, []],
  // ---- Repertoire (a piece is never blocked: `needs` only orders the map)
  ['re.ode.line', 're', 1, 'Ode to Joy: the first line, right hand', ['kb.cpos'], { type: 'recall', song: 'ode', from: 0, to: 4, hands: 'R' }, []],
  // Shchedryk = Viktor's MIDI arrangement since 2026-12-12 (69 bars, bars 37-64 repeat 5-32); new row ids, so nothing
  // stored for the old 24-bar arrangement (re.shch.1-16, re.shch.17-24) carries over
  ['re.shch.1-12', 're', 2, 'Shchedryk: bars 1 to 12', ['re.ode.line'], { type: 'recall', song: 'shchedryk', from: 0, to: 12, hands: 'B' }, []],
  ['re.shch.rhythm12', 're', 2, 'Shchedryk: bars 1 to 12 in rhythm at 70 %', ['re.shch.1-12'], { type: 'tempo', song: 'shchedryk', from: 0, to: 12, hands: 'B' }, []],
  ['re.ode', 're', 2, 'Ode to Joy with the bass, whole', ['re.ode.line', 'co.longbass'], { type: 'recall', song: 'ode', hands: 'B' }, []],
  ['re.shch.13-36', 're', 3, 'Shchedryk: bars 13 to 36', ['re.shch.1-12'], { type: 'recall', song: 'shchedryk', from: 12, to: 36, hands: 'B' }, []],
  ['re.shch.all', 're', 3, 'Shchedryk: the whole piece in Performance', ['re.shch.13-36'], { type: 'perf', song: 'shchedryk', hands: 'B' }, []],
  ['re.ode2', 're', 3, 'Ode to Joy with chords', ['re.ode', 'co.chord1'], { type: 'perf', song: 'ode2', hands: 'B' }, []],
  ['re.jingle', 're', 3, 'Jingle Bells with chords', ['co.chord1'], { type: 'perf', song: 'jingle', hands: 'B' }, []],
  ['re.saints', 're', 3, 'When the Saints Go Marching In', ['co.chord1'], { type: 'perf', song: 'saints', hands: 'B' }, []],
  ['re.jingle2', 're', 4, 'Jingle Bells with broken chords', ['re.jingle', 'co.pattern'], { type: 'perf', song: 'jingle2', hands: 'B' }, []],
  ['re.byheart', 're', 5, 'Whole pieces by heart, without the app', ['re.shch.all'], LATER, []],
  ['re.chart', 're', 5, 'Pieces from a chord chart', ['ha.chart'], LATER, []],
  // ---- Reading (blocks nothing: no skill of another track needs it). Since 0.31.0 the Staff course (sread.js) teaches
  // it from zero: note by note on the piano, the six help stages per note, then reading by direction, lines, clefs,
  // the grand staff, notes at once, accidentals. Only answers without help count (the course logs dep teach / hint).
  // The letter buttons of Read notes name a note without playing it, so their answers only introduce a skill.
  ['rd.tr.c4', 'rd', 1, 'Treble clef: C4, D4, E4', [], { type: 'tasks', must: true, keys: ['staff:60', 'staff:62', 'staff:64'], of: 6, need: 5, cold: 2 }, [['sread', { unit: 't1' }], ['readplay', { notes: [60, 62, 64] }]]],
  ['rd.tr.fg', 'rd', 1, 'Treble clef: F4 and G4', ['rd.tr.c4'], { type: 'tasks', must: true, keys: ['staff:65', 'staff:67'], of: 6, need: 5, kinds: 2, cold: 2 }, [['sread', { unit: 't2' }], ['readplay', { notes: [65, 67] }]]],
  ['rd.tr.five', 'rd', 1, 'Treble clef: C4 to G4 mixed', ['rd.tr.fg'], { type: 'tasks', must: true, keys: [60, 62, 64, 65, 67].map((m) => 'staff:' + m), ...SERIES.name, med: 0 }, [['sread', { unit: 't3' }]]],
  ['rd.dir', 'rd', 2, 'Next note: higher, lower or the same', ['rd.tr.fg'], { type: 'drill', keys: ['sread:dir'], ...SERIES.sread }, [['sread', { unit: 'r1' }]]],
  ['rd.tr.c5', 'rd', 2, 'Treble clef: A4, B4, C5', ['rd.tr.five'], { type: 'tasks', must: true, keys: ['staff:69', 'staff:71', 'staff:72'], of: 6, need: 5, kinds: 2, cold: 2 }, [['sread', { unit: 't4' }]]],
  ['rd.move', 'rd', 2, 'Step, skip or repeat from a key you know', ['rd.dir'], { type: 'drill', keys: ['sread:move'], ...SERIES.sread }, [['sread', { unit: 'r2' }]]],
  ['rd.steps', 'rd', 2, 'Treble clef: C4 up to F5', ['rd.tr.c5'], { type: 'tasks', must: ['staff:74', 'staff:76', 'staff:77'], keys: [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77].map((m) => 'staff:' + m), ...SERIES.name, med: 4000 }, [['sread', { unit: 't5' }], ['readplay', { stage: 'treble' }], ['read', { stage: 'treble' }]]],
  ['rd.tr.hi', 'rd', 3, 'Treble clef: G5 and A5', ['rd.steps'], { type: 'tasks', must: true, keys: ['staff:79', 'staff:81'], of: 6, need: 5, kinds: 2, cold: 2 }, [['sread', { unit: 't6' }]]],
  ['rd.phrases', 'rd', 2, 'Short lines of 3 or 4 notes from the staff', ['rd.move', 'rd.tr.c5'], { type: 'tasks', keys: ['phrase:'], prefix: true, ...SERIES.one, med: 0 }, [['sread', { unit: 'ln' }], ['readplay', {}]]],
  ['rd.bs.f3', 'rd', 3, 'Bass clef: C4 down to F3', ['rd.steps'], { type: 'tasks', must: true, keys: [59, 57, 55, 53].map((m) => 'staff:' + m), of: 6, need: 5, kinds: 3, cold: 2 }, [['sread', { unit: 'b1' }]]],
  ['rd.bs.c3', 'rd', 3, 'Bass clef: E3, D3, C3', ['rd.bs.f3'], { type: 'tasks', must: true, keys: ['staff:52', 'staff:50', 'staff:48'], of: 6, need: 5, kinds: 2, cold: 2 }, [['sread', { unit: 'b2' }]]],
  ['rd.landmarks', 'rd', 3, 'Treble and bass in turns: C4, G4, F3', ['rd.bs.f3'], { type: 'tasks', must: true, keys: ['staff:60', 'staff:67', 'staff:53'], ...SERIES.one, med: 4000 }, [['sread', { unit: 'cl' }], ['readplay', { notes: [60, 67, 53] }], ['read', { notes: [60, 67, 53] }]]],
  ['rd.bass', 'rd', 3, 'Bass clef: C4 down to G2', ['rd.bs.c3'], { type: 'tasks', must: ['staff:47', 'staff:45', 'staff:43'], keys: [53, 48, 55, 57, 50, 52, 59, 43, 45, 47].map((m) => 'staff:' + m), ...SERIES.name, med: 4000 }, [['sread', { unit: 'b3' }], ['readplay', { stage: 'bass' }], ['read', { stage: 'bass' }]]],
  ['rd.bs.up', 'rd', 3, 'Bass clef: D4, E4, F4 above middle C', ['rd.bass'], { type: 'tasks', must: true, keys: ['bstaff:62', 'bstaff:64', 'bstaff:65'], of: 6, need: 5, kinds: 2, cold: 2 }, [['sread', { unit: 'b4' }]]],
  ['rd.bs.lo', 'rd', 3, 'Bass clef: F2 and E2 below the staff', ['rd.bass'], { type: 'tasks', must: true, keys: ['staff:41', 'staff:40'], of: 6, need: 5, kinds: 2, cold: 2 }, [['sread', { unit: 'b5' }]]],
  ['rd.ivl', 'rd', 3, 'Intervals by number: 2nd to 5th', ['rd.move', 'rd.bass'], { type: 'drill', keys: ['sread:ivl'], ...SERIES.sread }, [['sread', { unit: 'iv' }]]],
  ['rd.ivl.w', 'rd', 4, 'Intervals by number: 6th to octave', ['rd.ivl'], { type: 'drill', keys: ['sread:ivlw'], ...SERIES.sread }, [['sread', { unit: 'iw' }]]],
  ['rd.melody', 'rd', 3, 'Right-hand melodies of known pieces from the staff', ['rd.phrases'], LATER, []],
  ['rd.grand', 'rd', 4, 'The grand staff: both clefs at once', ['rd.landmarks', 'rd.bs.c3'], { type: 'drill', keys: ['sread:grand'], ...SERIES.sread }, [['sread', { unit: 'gs' }]]],
  ['rd.oct', 'rd', 4, 'The same note in other octaves', ['rd.grand'], { type: 'drill', keys: ['sread:oct'], ...SERIES.sread }, [['sread', { unit: 'oc' }]]],
  ['rd.two', 'rd', 4, 'A note in each clef at once', ['rd.grand'], { type: 'drill', keys: ['sread:two'], ...SERIES.sread }, [['sread', { unit: 'tw' }]]],
  ['rd.chords', 'rd', 4, 'Two and three notes at once', ['rd.tr.c5', 'rd.move'], { type: 'drill', keys: ['sread:chord'], ...SERIES.sread }, [['sread', { unit: 'ch' }]]],
  ['rd.acc', 'rd', 4, 'Sharps, flats and naturals', ['rd.steps'], { type: 'drill', keys: ['sread:acc'], ...SERIES.sread }, [['sread', { unit: 'ac' }]]],
  ['rd.keysig', 'rd', 5, 'Key signatures: G major and F major', ['rd.acc'], { type: 'drill', keys: ['sread:keysig'], ...SERIES.sread }, [['sread', { unit: 'ks' }]]],
  ['rd.keymin', 'rd', 5, 'Key signatures: G minor and D minor', ['rd.keysig'], { type: 'drill', keys: ['sread:keymin'], ...SERIES.sread }, [['sread', { unit: 'km' }]]],
  ['rd.sight', 'rd', 5, 'Sight-reading simple pieces with both hands', ['rd.grand', 'rd.melody'], LATER, []],
];

const mk = ([id, track, step, title, needs, check, drills, extra]) => ({ id, track, step, title, needs, check: check.must === true ? { ...check, must: check.keys } : check, drills: drills.map(([kind, o]) => ({ kind, ...o })), core: true, ...extra });
export const SKILLS = ROWS.map(mk);
// The twelve skills Viktor named to be judged apart (2026-12-12, "Раздельно оценивать навыки"): each is a set of rows
// of the map, every row judged on its own series. Success in one area opens nothing in another: a row's prerequisites
// are rows of its own track (Harmony and Coordination build on the keys, never the other way round, and on no rhythm
// row), and the piece (Repertoire) needs nothing to be played. Used by the export and the tests.
export const SKILL_AREAS = [
  { id: 'names', title: 'Note names on the keys', ids: ['kb.white', 'kb.black', 'kb.black.10', 'kb.black.3'] },
  { id: 'orient', title: 'Finding your way on the keyboard', ids: ['kb.grp', 'kb.landmarks', 'kb.cpos', 'kb.feel.r4', 'kb.feel.l3', 'kb.feel.two', 'kb.moves.step', 'kb.moves.skip', 'kb.moves.wide', 'kb.groups', 'kb.shifts', 'kb.shifts.bass', 'kb.feel.wide'] },
  { id: 'octave', title: 'The exact octave', ids: ['kb.c4g4', 'kb.c5', 'kb.exact'] },
  { id: 'treble', title: 'Reading the treble clef', ids: ['rd.tr.c4', 'rd.tr.fg', 'rd.tr.five', 'rd.tr.c5', 'rd.steps', 'rd.tr.hi'] },
  { id: 'bass', title: 'Reading the bass clef', ids: ['rd.bs.f3', 'rd.bs.c3', 'rd.bass', 'rd.bs.up', 'rd.bs.lo', 'rd.landmarks', 'rd.grand', 'rd.oct', 'rd.two'] },
  { id: 'intervals', title: 'Reading steps, skips and lines', ids: ['rd.dir', 'rd.move', 'rd.ivl', 'rd.ivl.w', 'rd.phrases', 'rd.chords'] },
  { id: 'pulse', title: 'Feeling the pulse', ids: ['rh.pulse', 'rh.44', 'rh.34', 'rh.fade'] },
  { id: 'duration', title: 'Holding notes for their length', ids: ['rh.quarters', 'rh.whole', 'rh.rests', 'rh.dotquarter'] },
  { id: 'timing', title: 'Rhythmic accuracy', ids: ['rh.eighths', 'rh.shch', 'rh.sync', 'rh.accomp8', 'rh.dotted'] },
  { id: 'hands', title: 'Hands together', ids: ['co.turns', 'co.mirror', 'co.longbass', 'co.bassbar', 'co.chord1', 'co.pattern'] },
  { id: 'chords', title: 'Chords', ids: ['ha.step', 'ha.skip', 'ha.triad', 'ha.thirds', 'ha.shape.major:C', 'ha.shape.major:F', 'ha.shape.major:G', 'ha.shape.minor:A', 'ha.name.major:C', 'ha.name.major:F', 'ha.name.major:G', 'ha.name.minor:A', 'ha.change.C-F', 'ha.change.C-G', 'ha.feel.basic'] },
  { id: 'pieces', title: 'Playing pieces', ids: ['re.ode.line', 're.shch.1-12', 're.shch.rhythm12', 're.ode', 're.shch.13-36', 're.shch.all'] },
];
// Per area: how many rows, and how many are Introduced, Practiced, Retained (export, summary of the map).
export function areaReport(data = {}) {
  const sk = data.skills || {};
  return SKILL_AREAS.map((a) => {
    const st = a.ids.map((id) => (sk[id] || {}).s || '');
    return { id: a.id, title: a.title, of: a.ids.length, I: st.filter((x) => x === 'I').length, P: st.filter((x) => x === 'P').length, R: st.filter((x) => x === 'R').length };
  });
}

// The separate rhythm exercises (the Rhythm track: rhythm course, Rhythm patterns) are his choice (0.78.0, Viktor
// 2026-12-24: "упражения на ритм отдельные убери в необязательно"): no lesson plans one and no other row waits for one.
// The rows stay on the map and keep counting what he plays from Practice.
export const isOptional = (skill) => !!skill && skill.track === 'rh';

const BY_ID = new Map(SKILLS.map((s) => [s.id, s]));

const BLACK = { 1: 'C♯', 3: 'E♭', 6: 'F♯', 8: 'A♭', 10: 'B♭' };
// A skill by id. Chords, black keys and pieces outside the table get a skill made on the spot (core: false): they
// can be Introduced or Practiced from free Practice, but no mandatory block takes them until a piece needs them.
export function skillOf(id) {
  const s = BY_ID.get(id);
  if (s) return s;
  let m;
  if ((m = /^ha\.name\.([a-z0-9]+:[^:.]+)$/.exec(id))) return mk([id, 'ha', 4, chordName(m[1]) + ' by name, no help', [], { type: 'tasks', keys: ['chord:' + m[1]], ...SERIES.chord }, [['chords', { keys: [m[1]], stage: 'name' }]], { core: false }]);
  if ((m = /^kb\.black\.(\d+)$/.exec(id)) && BLACK[m[1]]) return mk([id, 'kb', 4, BLACK[m[1]], ['kb.white'], { type: 'tasks', keys: ['note:' + m[1]], ...SERIES.one }, [['keys', { step: 6, keys: ['note:' + m[1]] }], ['notes', { pcs: [+m[1]] }]], { core: false }]);
  if ((m = /^re\.song\.(.+)$/.exec(id))) return mk([id, 're', 4, 'A piece of your choice', [], { type: 'perf', song: m[1], hands: 'B' }, [], { core: false }]);
  return null;
}

// Table skills plus the ones the data and the song list call for (free-Practice chords, imported pieces).
export function allSkills(data = {}, songs = []) {
  const ids = new Set(Object.keys(data.skills || {}));
  for (const k of Object.keys(data.items || {})) if (k.startsWith('chord:')) ids.add('ha.name.' + baseKey(k).slice(6));
  for (const e of data.log || []) if (typeof e.key === 'string' && e.key.startsWith('chord:')) ids.add('ha.name.' + baseKey(e.key).slice(6));
  const inTable = new Set(SKILLS.filter((s) => s.check.song).map((s) => s.check.song));
  for (const s of songs) if (!s.warm && !s.drill && !inTable.has(s.id)) ids.add('re.song.' + s.id);
  const out = [...SKILLS];
  for (const id of ids) if (!BY_ID.has(id)) { const s = skillOf(id); if (s) out.push(s); }
  return out;
}

// ---------- state ----------
export const skillState = (data, id) => ((data && data.skills && data.skills[id]) || {}).s || '';
export const isPracticed = (data, id) => 'PR'.includes(skillState(data, id) || '-');
export const STATE_LABEL = { '': 'Not started', I: 'Introduced', P: 'Practiced', R: 'Retained' };
// Prerequisites ready = every one Practiced or Retained (Retained never blocks, Reading is never a prerequisite).
export const skillReady = (data, skill) => skill.needs.every((id) => isPracticed(data, id));
export const openSkills = (data, track) => SKILLS.filter((s) => s.track === track && skillState(data, s.id) === 'I');
// What a skill waits for, for the map screen: [] when it can start.
export const waitsFor = (data, skill) => skill.needs.filter((id) => !isPracticed(data, id)).map((id) => skillOf(id));

const today = (now, tzMin) => dayOf(now, tzMin);
// Is a cold check due at `now`? One per day; the gap grows with the checks already passed.
export function coldDue(rec, now, tzMin = 0) {
  if (!rec || !'PR'.includes(rec.s) || rec.fail) return false;
  const d = today(now, tzMin);
  if (rec.d >= d) return false;
  const from = dayOf(Math.max(rec.cold || 0, rec.p || 0), tzMin);
  return d - from >= COLD_GAP[Math.min(rec.ok || 0, COLD_GAP.length - 1)];
}
// How far past its date a cold check is (1 = just due); for the order of the cold part.
export const coldOverdue = (rec, now, tzMin = 0) => (today(now, tzMin) - dayOf(Math.max(rec.cold || 0, rec.p || 0), tzMin)) / COLD_GAP[Math.min(rec.ok || 0, COLD_GAP.length - 1)];

// ---------- evidence ----------
const MODE = { notes: 'n', learn: 'n', n: 'n', rhythm: 'r', r: 'r', recall: 'c', c: 'c', perf: 'p', performance: 'p', p: 'p' };
const SAME_GAP = 10 * 60000;

// Reads the logs once: task units per item key, By feel rounds, drill results, song runs.
// A unit = { t, id, ok, ms, dep: [reasons], done } ; ok is the unit's own success, the series decides the rest.
export function evidenceIndex(data = {}, prog = null, songs = []) {
  const tasks = new Map(), drills = [], rounds = [];
  let prev = null, cur = null;
  const close = () => { if (cur && cur.n) rounds.push({ t: cur.t, id: 'feel:' + cur.step, step: cur.step, bpm: cur.bpm, n: cur.n, miss: cur.miss, dep: [], done: true }); cur = null; };
  for (const e of data.log || []) {
    if (!e || typeof e.key !== 'string') continue;
    if (e.mode === 'feel') {
      if (cur && (cur.step !== e.step || cur.bpm !== e.bpm || e.t - cur.t > 60000 || cur.n >= 20)) close();
      cur = cur || { step: e.step, bpm: e.bpm, n: 0, miss: 0, t: e.t };
      if (!e.again) { cur.n++; if (!e.first) cur.miss++; }
      cur.t = e.t;
      continue;
    }
    if (e.kind === 'drill') { drills.push({ t: e.t, id: e.key, bpm: e.bpm || 0, n: e.n || 0, hits: e.ok || 0, tags: e.tags || [], dep: e.dep || [], done: true, ...(e.pass !== undefined ? { pass: !!e.pass } : {}) }); continue; }
    const id = baseKey(e.key);
    // Entries written before schema 2 have no `dep`: the old flags and "same key as the one before" stand in.
    const dep = e.dep ? [...e.dep] : [];
    if (!e.dep) {
      if (e.again) dep.push('again');
      if (e.hints || e.listens) dep.push('hint');
      if (prev && baseKey(prev.key) === id && e.t - prev.t < SAME_GAP && !e.again) dep.push('same');
    }
    if (e.mode === 'read' && !dep.includes('hint')) dep.push('hint'); // letter buttons without the piano: seen, not played
    if (!tasks.has(id)) tasks.set(id, []);
    tasks.get(id).push({ t: e.t, id, ok: e.first === 1, ms: e.ms || 0, dep, done: !e.skip, ...(e.rd ? { rd: e.rd } : {}) });
    prev = e;
  }
  close();
  const runs = [];
  for (const r of (prog && prog.log) || []) {
    if (!r || typeof r.range !== 'string' || (r.ab && !r.errs) || r.win) continue; // a beat window (0.42.0) is no run of bars; // abandoned without an error: not an attempt
    const [from, to] = r.range.split('-').map(Number);
    const mode = MODE[r.mode || 'notes'] || 'n';
    runs.push({ t: r.t, song: r.song, from, to, hands: r.hands, mode, ab: !!r.ab, clean: !r.ab && !r.errs, errs: r.errs || 0, hint: !!r.hint,
      pass: r.pass !== undefined ? !!r.pass : !r.ab && !r.errs, tempo: r.tempo || 0, stops: r.stops || 0, notes: r.notes === undefined ? (r.errs ? 0 : 1) : r.notes });
  }
  return { tasks, drills, rounds, runs, prog, songs: new Map(songs.map((s) => [s.id, s])), feat: new Map() };
}

// One Rhythm pattern run, good or not: d = { n, hits, pass } (a log entry: n, ok = on the beat, pass).
export const patOk = (d) => (d.pass !== undefined ? !!d.pass : d.n > 0 && (d.hits !== undefined ? d.hits : d.ok || 0) / d.n >= SERIES.pattern.share - 1e-9);
const covers = (r, c, total) => r.song === c.song && r.from <= (c.from || 0) && r.to >= (c.to || total || r.to) && (r.hands === c.hands || r.hands === 'B');
// The piece a run belongs to: `shchedryk~fifth` -> shchedryk, an arrangement alias (ode2) -> its base (ode).
const pieceOf = (ix, id) => { if (typeof id !== 'string') return id; const i = id.indexOf('~'); if (i > 0) return id.slice(0, i); const s = ix.songs.get(id); return (s && s.alias && s.alias.base) || id; };
const songBars = (ix, id) => { const s = ix.songs.get(id); return s ? bars(s).length : 0; };

// Units of one skill in time order, each already judged by the skill's own rule.
export function skillUnits(skill, ix) {
  const c = skill.check;
  let out = [];
  if (c.type === 'tasks') {
    for (const [k, us] of ix.tasks) if (c.prefix ? c.keys.some((p) => k.startsWith(p)) : c.keys.includes(k)) out.push(...us);
  } else if (c.type === 'feel') {
    out = ix.rounds.filter((r) => c.steps.includes(r.step)).map((r) => ({ ...r, ok: r.n >= c.n && r.miss <= c.miss && r.bpm >= c.bpm }));
  } else if (c.type === 'drill') {
    out = ix.drills.filter((d) => c.keys.includes(d.id)).map((d) => ({ ...d, ok: d.n >= c.n && d.bpm >= c.bpm && d.hits >= (c.need !== undefined ? c.need : d.n - c.miss) }));
  } else if (c.type === 'pattern') {
    // a run is good when the Rhythm screen said "pass" (85 % on the beat, no note left out, at most one extra key): the
    // map never says Practiced after runs the screen called "not yet"; entries without that verdict go by the share
    out = ix.drills.filter((d) => d.id.startsWith('pat:') && c.tags.some((t) => d.tags.includes(t))).map((d) => ({ ...d, ok: patOk(d) }));
    out.push(...ix.runs.filter((r) => c.songs.includes(r.song) && r.mode === 'r').map((r) => ({ t: r.t, id: 'run:' + r.song + ':' + r.t, ok: r.pass, dep: r.hint ? ['hint'] : [], done: !r.ab })));
  } else if (c.type === 'runs') {
    // A both-hands run of a real piece counts when the bars played need this very skill (long bass, chord on one...).
    const feat = (r) => {
      const s = ix.songs.get(r.song);
      if (!c.feature || r.hands !== 'B' || !s || s.warm || s.drill) return false;
      const k = r.song + ':' + r.from + '-' + r.to;
      if (!ix.feat.has(k)) ix.feat.set(k, fragmentSkills(s, r.from, r.to, 'B'));
      return ix.feat.get(k).includes(skill.id);
    };
    out = ix.runs.filter((r) => r.mode !== 'p' && (!c.hands || r.hands === c.hands) && (c.songs.includes(r.song) || feat(r)))
      .map((r) => ({ t: r.t, id: r.song, ok: r.mode === 'r' ? r.pass : r.clean, dep: r.hint ? ['hint'] : [], done: !r.ab }));
  } else if (c.type === 'scale') {
    // a scale: Performance runs of the whole scale, one hand at a time (perf rule per run); Learn and Rhythm runs
    // introduce it
    const total = songBars(ix, c.song);
    out = ix.runs.filter((r) => r.song === c.song).map((r) => {
      const full = r.mode === 'p' && r.from === 0 && r.to >= total && r.hands !== 'B';
      const ok = full && !r.hint && !r.ab && !r.stops && r.notes >= SERIES.perf.notes && r.pass && r.tempo >= SERIES.perf.tempo;
      return { t: r.t, id: c.song, hands: r.hands, ok, dep: full ? (r.hint ? ['hint'] : []) : ['teach'], done: !r.ab };
    });
  } else if (c.type === 'recall' || c.type === 'perf' || c.type === 'tempo') {
    // The piece's own skills count its runs with any left-hand pattern (`<piece>~<pattern>`, or an arrangement filed
    // under its old id, as ode2 = Ode with chords): the piece is the same whatever the left hand plays. A skill of an
    // arrangement (re.ode2, re.jingle2...) still counts only its own runs.
    const total = songBars(ix, c.song), want = c.type === 'recall' ? 'c' : c.type === 'perf' ? 'p' : 'r';
    out = ix.runs.filter((r) => r.song === c.song || pieceOf(ix, r.song) === c.song).map((r) => {
      const full = covers({ ...r, song: c.song }, c, total) && r.mode === want;
      const ok = full && !r.hint && (want === 'c' ? r.clean : want === 'r' ? r.pass && r.tempo >= SERIES.tempo.tempo : !r.ab && !r.stops && r.notes >= SERIES.perf.notes && r.pass && r.tempo >= SERIES.perf.tempo);
      // Learn runs and runs of a part of the fragment introduce it; only a full run in the right mode is a try.
      return { t: r.t, id: r.song, ok, dep: full ? (r.hint ? ['hint'] : []) : ['teach'], done: !r.ab };
    });
  }
  return out.sort((a, b) => a.t - b.t);
}

const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const free = (u, allow = []) => u.dep.every((d) => allow.includes(d));

// Time the control series passed (0 = not yet), looking only at units after `since`.
export function seriesPass(skill, units, ix, since = 0) {
  const c = skill.check;
  const us = units.filter((u) => u.t > since && free(u, c.allow));
  if (c.type === 'later') return 0;
  if (c.type === 'recall') {
    // Per-bar summaries: two clean Recall runs in a row on every bar of the fragment (identical bars and other
    // ranges count there), or the same from the run log.
    const sg = ix.prog && ix.prog.songs && ix.prog.songs[c.song];
    const total = songBars(ix, c.song) || c.to || 0;
    if (sg && sg.bars && total) {
      let t = 0, all = true;
      for (let b = c.from || 0; b < (c.to || total) && all; b++) {
        const m = (sg.bars[b] || {})[c.hands], x = m && m.c;
        if (x && x.streak >= SERIES.recall.row && x.last > since) t = Math.max(t, x.last); else all = false;
      }
      if (all && t) return t;
    }
  }
  if (!us.length) return 0;
  const last = us[us.length - 1].t;
  if (c.type === 'tasks') {
    const w = us.slice(-c.of);
    const good = w.filter((u) => u.ok);
    if (w.length < c.of || good.length < c.need) return 0;
    if (c.med && med(good.map((u) => u.ms)) >= c.med) return 0;
    if (c.each && good.some((u) => u.ms >= c.each)) return 0;
    if (c.kinds && new Set(good.map((u) => u.id)).size < c.kinds) return 0;
    // several rounds (course): among the last 2 x `of` tries, at least this many rounds of 3+ tries each at the
    // series' share (old entries without a round: 10-minute stretches)
    if (c.rounds) {
      const by = new Map();
      for (const u of us.slice(-c.of * 2)) { const k = u.rd || 'm' + Math.floor(u.t / 600000); const b = by.get(k) || { n: 0, ok: 0 }; b.n++; if (u.ok) b.ok++; by.set(k, b); }
      if ([...by.values()].filter((b) => b.n >= 3 && b.ok / b.n >= c.need / c.of - 1e-9).length < c.rounds) return 0;
    }
    if (c.must && !c.must.every((k) => good.some((u) => u.id === k))) return 0; // each of these right at least once in the window (0.31.0)
    return last;
  }
  if (c.type === 'scale') {
    // each hand: its last two Performance runs clean
    const hand = (h) => { const mine = us.filter((u) => u.hands === h).slice(-SERIES.scale.row); return mine.length === SERIES.scale.row && mine.every((u) => u.ok); };
    return hand('R') && hand('L') ? last : 0;
  }
  if (c.type === 'drill' && c.all) return c.keys.every((k) => { const mine = us.filter((u) => u.id === k); return mine.length && mine[mine.length - 1].ok; }) ? last : 0;
  if (c.type === 'feel' || c.type === 'drill' || c.type === 'perf') return us[us.length - 1].ok ? last : 0;
  if (c.type === 'tempo') return us.filter((u) => u.ok).length >= SERIES.tempo.count ? last : 0;
  const row = c.type === 'pattern' ? SERIES.pattern.row : c.type === 'recall' ? SERIES.recall.row : SERIES.runs.row;
  // of: the last `of` runs may hold one miss, the last run good (rh.pulse: two clean Quarters runs pass it, a miss
  // between them costs one run, never six)
  if (c.of) { const w = us.slice(-c.of); return w.length >= row && w[w.length - 1].ok && w.filter((u) => u.ok).length >= row ? last : 0; }
  const tail = us.slice(-row);
  if (tail.length < row || !tail.every((u) => u.ok)) return 0;
  // runs of the rhythm course (pat:rc.*) climb their own ladder (help off, windows tighter), so two passes of one exercise count
  if (c.type === 'pattern' && !c.same && tail.every((u) => u.id.startsWith('pat:') && !u.id.startsWith('pat:rc.')) && new Set(tail.map((u) => u.id)).size < row) return 0;
  return last;
}

// The cold check of one day: the first tries on the skill that day. true / false, or null when there are not enough.
function coldResult(skill, dayUnits) {
  const need = skill.check.cold || 1;
  let got = 0;
  for (const u of dayUnits) {
    if (u.dep.some((d) => d === 'same' || d === 'teach')) continue; // a repeat or a part of the fragment is not a try
    if (!u.ok || u.dep.length) return false;
    if (++got >= need) return true;
  }
  return null;
}

// Brings data.skills up to date with the evidence. Safe to call after every block, round and run: calling it again
// with the same data changes nothing. seed: true = first run over old history (Practiced where the log already
// passes the series, Introduced for the rest, cold checks start counting from `now`).
// Returns the changes: [{ id, from, to, t }] plus { id, cold: true|false } for each cold check judged.
export function syncSkills(data, { prog = null, songs = [], now = Date.now(), tzMin = 0, seed = false } = {}) {
  const sk = data.skills || (data.skills = {});
  const ix = evidenceIndex(data, prog, songs);
  const out = [];
  for (const skill of allSkills(data, songs)) {
    const units = skillUnits(skill, ix);
    let rec = sk[skill.id];
    let introT = (units.find((u) => u.done) || {}).t || 0;
    if (!introT && skill.check.song) introT = barsPlayed(ix, skill.check);
    if (!rec) {
      if (!introT) continue;
      rec = sk[skill.id] = { s: 'I', i: introT };
      out.push({ id: skill.id, from: '', to: 'I', t: introT });
    }
    if (units.length) rec.t = Math.max(rec.t || 0, units[units.length - 1].t);
    for (let guard = 0; guard < 50; guard++) {
      if (rec.s === 'I' || rec.fail) {
        const t = seriesPass(skill, units, ix, rec.fail || 0);
        if (!t) break;
        if (rec.s === 'I') out.push({ id: skill.id, from: 'I', to: 'P', t });
        Object.assign(rec, { s: 'P', p: t, ok: 0, c: seed ? now : t, d: Math.max(rec.d || 0, dayOf(t, tzMin)) });
        delete rec.fail;
        if (seed) break; // history gives Practiced at most
        continue;
      }
      // cold checks: the first tries of each later day, when one is due
      const next = units.find((u) => dayOf(u.t, tzMin) > (rec.d || 0) && u.t > (rec.c || 0));
      if (!next) break;
      const d = dayOf(next.t, tzMin);
      if (!coldDue({ ...rec, d: d - 1 }, next.t, tzMin)) { rec.d = d; continue; }
      const dayUnits = units.filter((u) => dayOf(u.t, tzMin) === d);
      if (dayUnits[0].t <= (rec.c || 0)) { rec.d = d; continue; } // the day had started before the count began
      const res = coldResult(skill, dayUnits);
      if (res === null) { if (d < today(now, tzMin)) { rec.d = d; continue; } break; } // today: wait for the rest
      const t = dayUnits[0].t;
      rec.d = d;
      rec.cold = t;
      out.push({ id: skill.id, cold: res, t });
      if (res) {
        rec.ok = (rec.ok || 0) + 1;
        if (rec.ok >= 2 && rec.s !== 'R') { rec.s = 'R'; rec.r = t; out.push({ id: skill.id, from: 'P', to: 'R', t }); }
      } else {
        if (rec.s === 'R') out.push({ id: skill.id, from: 'R', to: 'P', t });
        Object.assign(rec, { s: 'P', ok: 0, fail: t });
      }
    }
  }
  return out;
}

// What he answers right already (0.101.0, Viktor 2026-12-28 "Все пять", point 5: chords F G C, F♯ and A keys were asked in every lesson,
// each of them right 9-10 times of the last 10): keys, intervals and chords whose last KNOWN.of first tries hold at least
// KNOWN.need right ones. A second try and a key the app had just shown are not first tries; a Hint is not right. A lesson
// does not train them; each comes back as one check when it was not asked for KNOWN.days. Staff notes are never on this
// list (17-22 s a line, with slips). -> Map(skill id -> the day of his last try)
export const KNOWN = { of: 10, need: 9, days: 7 };
export function knownSkills(data, tzMin = 0) {
  const ix = evidenceIndex(data), out = new Map();
  // rows a piece asks for, beside the core map (F♯, D♭ by name): from the keys he was asked
  const ids = new Set([...Object.keys(data.skills || {}), ...[...ix.tasks.keys()].map((k) => (/^note:\d+$/.test(k) && BLACK[+k.slice(5)] ? 'kb.black.' + k.slice(5) : k.startsWith('chord:') ? 'ha.name.' + k.slice(6) : ''))]);
  const extra = [...ids].filter((id) => id && !SKILLS.some((s) => s.id === id)).map(skillOf).filter(Boolean);
  for (const s of [...SKILLS, ...extra]) {
    if (s.check.type !== 'tasks' || s.track === 'rd') continue;
    const us = skillUnits(s, ix), w = us.filter((u) => u.done && !u.dep.some((d) => d === 'again' || d === 'teach')).slice(-KNOWN.of);
    const good = w.filter((u) => u.ok && !u.dep.includes('hint'));
    if (w.length === KNOWN.of && good.length >= KNOWN.need && new Set(good.map((u) => u.id)).size >= (s.check.kinds || 1)) out.set(s.id, dayOf(us[us.length - 1].t, tzMin));
  }
  return out;
}

// First placement on the map from history (data migration, backup import). Changes only data.skills.
export const seedSkills = (data, opts = {}) => syncSkills(data, { ...opts, seed: true });

function barsPlayed(ix, c) {
  const sg = ix.prog && ix.prog.songs && ix.prog.songs[c.song];
  let t = 0;
  if (sg && sg.bars) for (const [b, hands] of Object.entries(sg.bars)) {
    if (+b < (c.from || 0) || (c.to && +b >= c.to)) continue;
    for (const modes of Object.values(hands || {})) for (const m of Object.values(modes || {})) if (m && m.runs) t = Math.max(t, m.last || 1);
  }
  return t;
}

// ---------- what a fragment of a piece needs ----------
const EPS = 1 / 48;
// Skill ids the bars [from, to) need, read from the notes: black keys, meter, note lengths, rests, hand moves,
// what the left hand does under the melody, the chords it plays. Order: keyboard, rhythm, harmony, coordination.
export function fragmentSkills(song, from, to, hands = 'B') {
  const bs = bars(song);
  const ns = sliceNotes(song, from, to, hands, bs);
  const out = [];
  const add = (id) => { if (!out.includes(id)) out.push(id); };
  if (!ns.length) return out;
  for (const pc of [...new Set(ns.map((x) => ((x.m % 12) + 12) % 12))].sort((a, b) => a - b)) if (BLACK[pc]) add('kb.black.' + pc);
  const R = ns.filter((x) => x.h === 'R'), L = ns.filter((x) => x.h === 'L');
  const span = (a) => (a.length ? Math.max(...a.map((x) => x.m)) - Math.min(...a.map((x) => x.m)) : 0);
  if (span(R) > 8) add('kb.shifts');
  const lOn = [...new Set(L.map((x) => Math.round(x.t * 48)))].map((t) => L.filter((x) => Math.round(x.t * 48) === t));
  if (L.length && span(lOn.map((g) => g.reduce((a, x) => (x.m < a.m ? x : a)))) > 8) add('kb.shifts.bass');
  const b0 = bs[Math.min(from, bs.length - 1)];
  if (b0.num === 3 && b0.den === 4) add('rh.34');
  if (String(song.id).split('~')[0] === 'shchedryk' && b0.num === 3) add('rh.shch'); // its motif, rhythm course stage 7
  if (b0.num === 6 && b0.den === 8) add('rh.68');
  const ds = new Set(ns.map((x) => Math.round(x.d * 48) / 48));
  if (ds.has(1) || ds.has(2)) add('rh.quarters');
  if (ds.has(0.5)) add('rh.eighths');
  if (ds.has(3) || ds.has(4)) add('rh.whole');
  if (ds.has(1.5)) add('rh.dotquarter');
  if (ds.has(0.75) || ds.has(0.25)) add('rh.dotted');
  const a = bs[Math.min(from, bs.length - 1)].t, end = to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[to].t;
  for (const h of [R, L]) {
    let at = a;
    for (const x of h) { if (x.t - at >= 0.5 - EPS) { add('rh.rests'); break; } at = Math.max(at, x.t + x.d); }
    if (h.length && end - at >= 0.5 - EPS) add('rh.rests');
  }
  for (const g of lOn) if (g.length >= 3) { const c = detectChord(g.map((x) => x.m)); if (c) add('ha.name.' + c.type + ':' + c.root); }
  if (hands === 'B' && R.length && L.length) {
    const perBar = bs.slice(from, to).map((b) => lOn.filter((g) => g[0].t >= b.t - EPS && g[0].t < b.t + b.len - EPS));
    const busy = Math.max(...perBar.map((g) => g.length));
    if (lOn.some((g) => g.length >= 3)) { add('co.longbass'); add('co.chord1'); }
    else if (lOn.some((g) => g.length === 2)) { add('co.longbass'); add('co.bass5'); }
    else if (busy <= 2) { add('co.longbass'); if (new Set(L.map((x) => x.m)).size > 1) add('co.bassbar'); } // one or two long notes a bar
    else { add('ha.broken'); add('co.pattern'); }
  }
  return out;
}
