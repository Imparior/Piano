// Exercise engine: pure logic, no DOM, no clock (callers pass timestamps). Import everything from here.
//   theory.js   note names, spelling by context, intervals, chords, chord detection
//   matcher.js  one answer matcher for notes, chords and sequences (ghost keys, 250 ms chord window)
//   tasks.js    item pools and task generators for the Note, Interval and Chord trainers
//   adaptive.js per-item stats, weights, gradual unlock, weighted pick
//   store.js    progress schema, localStorage, backup and merge, raw attempt log
//   stats.js    attempt log entries and the full statistics export for analysis
//   midifile.js Standard MIDI File reader (and a tiny writer for tests and export)
//   song.js     songs: text format, bars, phrases, practice steps, MIDI import
//   pedal.js    optional pedal practice (0.89.0): where the pedal goes, his edits per bar, clean change verdicts
//   fingering.js automatic fingering for notes without one (MIDI imports): chord spreads, Viterbi over finger-pair spans
//   songprogress.js  song practice progress per bar range and hand, what to practice next
//   align.js    Flow (0.77.0): score following by order and pitch, whole run and live, no clock needed
//   flow.js     Flow (0.77.0): timing at his own tempo (pauses, bar lines, hands, key release), score numbers, one tip
//   flowrun.js  Flow (0.80.0): one Free Flow pass: live place, how it ends, the run row
//   replay.js   Flow (0.82.0): his pass and the written notes as timed events to play back
//   flowguide.js  Flow (0.83.0): Guided at a fixed tempo: the count, the start tempo, when a pass on the click ends
//   flowtempo.js  Flow (0.84.0): Guided adaptive tempo, tempo steps, how strict late and early are
//   flowtrans.js  Flow (0.85.0): the Transition Trainer: spots, what each of the 7 steps plays and judges, progress
//   flowsit.js    Flow in Start Learning (0.87.0): the Flow sitting type, one short connection in Normal and Song
//   flowstats.js  Flow history (0.79.0): a stored try read again, numbers per bar line, bar and piece, weak list
//   rhythm.js   0.2.x hold and rest check for wait mode (kept; Rhythm mode uses timing.js)
//   timing.js   Rhythm mode: real-time verdict per note (ok, early, late, miss), hold judged at release
//   perform.js  Perform measures: hands together, chord keys together, tempo stability, pedal-aware lengths, tolerances by tempo
//   session.js  practice sessions: active time, device, MIDI delay, days in a row
//   plan.js     learning path (six stages) and the plan of today's session
//   read.js     Read notes: staff reading with letter buttons, no piano (stages, tasks, answer check)
//   feel.js     By feel: notes on a beat without looking, steps by octave and hand, tempo per step
//   moves.js    Moves and Groups of four: notes as steps / skips / jumps from the note before, without looking (By feel › Moves)
//   chfeel.js   Chords by feel: chord names only, no keys, a chord every two beats (Chords › By feel)
//   piece.js    piece analysis: identical-bar patterns, per-bar state, next step in a song (Songs screen since 0.16.0)
//   ladder.js   piece lesson ladder: listen, remind, new bars, from memory, join, from the start (the ORDER of a lesson);
//               since 0.30.0 a front lesson starts at the first bar not learned (review, join a seam, hands apart, rhythm)
//   transitions.js stops between bars read from the key times of Learn runs (where two groups of bars were learned apart)
//   harmony.js  Harmony drills: chords in six steps, Build a chord tasks, chord changes on the beat (state in data.harmony)
//   roland.js   Roland piano SysEx: metronome on/off, tempo and beat (trial, FP-30 protocol), beat grid snap
//   songmodes.js Songs modes: the per-bar strip, path chips, Performance score with stops, tap calibration
//   skills.js   skill map: six tracks, five steps, states Introduced / Practiced / Retained, control series, cold checks
//   generator.js  session generator: cold check, technique, piece, play without hints; adaptation inside a block
//   today.js    Today screen and the generated session: runs per part, plan rows, piece card, skill map, history
//   accomp.js   accompaniment: left-hand patterns from a chord chart (root position), progress per pattern, chord feedback, balance, pedal
//   rcourse.js  rhythm course (0.41.0): themes in five steps (hear, which, echo, read, alone), press matching, tempo, tip
//   sread.js    Staff course: reading the staff from zero on the piano, six help stages per note, reading drills
//   wrongkeys.js  wrong keys in a song run: the key played per note, how far, Rhythm extra keys paired with missed notes
//   attempts.js   attempt engine (0.38.0): attempt kind / bucket, Learn events and error classes, schema 3 fields
//   mastery.js    statuses New..Retained per bar, attention, first 5 / last 5, streaks, retention, trouble spots
//   archive.js    attempt archive (0.39.0): every song attempt with raw keys in IndexedDB, full history = archive + log
//   history.js    song history export (0.39.0): attempts window, buckets, mastery, trouble, retention, classes, rules
//   eyelog.js     the eye button's hint log (0.44.0): rows of holds per run, pure
//   sync.js       backup to the private repository Piano-Data (track S1): per-device files, one commit per sync, pull + merge
//   seams.js      seam records per bar boundary and hands: stops, wrong first steps, restarts, alone vs inside a run (0.51.0)
//   barword.js    one set of status words for a bar on every screen (0.73.0): word of a bar or range, mark, counts
//   facets.js     bar facets and the seven shown statuses (Not started .. Performance ready), four plain measures, advice
//   needs.js      what a fragment asks (notes, range, positions, intervals, repeats, shifts, rhythm) and Understand lines
//   guide.js      Guided Learning planner: blocks of a sitting from history, block by block, in-block rule, day memory
//   rtplan.js     Rhythm blocks of Guided Practice (0.69.0): weak rhythm of memorized bars, block minutes, Listen / Tap / Guided steps
//   guiderun.js   Guided Learning runner rules: a block's steps on the song screen, after a run, offers, summary rows (0.52.0)
//   keycourse.js  keyboard course: black key groups to sharps and flats, each item shown first, help fading per item
//   lhmap.js      left hand memory (0.56.0): positions of the left hand per bar, helper exercises, record data.lhm
//   guidemap.js   piece map and sitting summary (0.59.0): bar detail with four plain measures + one sentence, what a sitting changed, export map
// Tests: `npm test` (node --test).

export * from './theory.js';
export * from './matcher.js';
export * from './tasks.js';
export * from './adaptive.js';
export * from './store.js';
export * from './stats.js';
export * from './midifile.js';
export * from './song.js';
export * from './fingering.js';
export * from './fingers.js';
export * from './pedal.js';
export * from './songprogress.js';
export * from './rhythm.js';
export * from './timing.js';
export * from './perform.js';
export * from './session.js';
export * from './plan.js';
export * from './lessons.js';
export * from './read.js';
export * from './feel.js';
export * from './shifts.js';
export * from './moves.js';
export * from './chfeel.js';
export * from './patterns.js';
export * from './roland.js';
export * from './piece.js';
export * from './ladder.js';
export * from './settled.js';
export * from './transitions.js';
export * from './harmony.js';
export * from './songmodes.js';
export * from './skills.js';
export * from './generator.js';
export * from './today.js';
export * from './rcourse.js';
export * from './accomp.js';
export * from './wrongkeys.js';
export * from './keycourse.js';
export * from './sread.js';
export * from './attempts.js';
export * from './mastery.js';
export * from './archive.js';
export * from './eyelog.js';
export * from './history.js';
export * from './drill.js';
export * from './joinhands.js';
export * from './lhmap.js';
export * from './guidemap.js';
export * from './sync.js';
export * from './seams.js';
export * from './facets.js';
export * from './barword.js';
export * from './needs.js';
export * from './guide.js';
export * from './guiderun.js';
export * from './explain.js';
export * from './memmodes.js';
export * from './tempo.js';
export * from './rjudge.js';
export * from './ownpace.js';
export * from './clock.js';
export * from './tap.js';
export * from './rtstage.js';
export * from './rtplan.js';
export * from './errlog.js';
export * from './align.js';
export * from './flow.js';
export * from './flowrun.js';
export * from './flowstats.js';
export * from './replay.js';
export * from './flowguide.js';
export * from './flowtempo.js';
export * from './flowtrans.js';
export * from './flowsit.js';
