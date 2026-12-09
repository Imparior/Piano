// Exercise engine: pure logic, no DOM, no clock (callers pass timestamps). Import everything from here.
//   theory.js   note names, spelling by context, intervals, chords, chord detection
//   matcher.js  one answer matcher for notes, chords and sequences (ghost keys, 250 ms chord window)
//   tasks.js    item pools and task generators for the Note, Interval and Chord trainers
//   adaptive.js per-item stats, weights, gradual unlock, weighted pick
//   store.js    progress schema, localStorage, backup and merge, raw attempt log
//   stats.js    attempt log entries and the full statistics export for analysis
//   midifile.js Standard MIDI File reader (and a tiny writer for tests and export)
//   song.js     songs: text format, bars, phrases, practice steps, MIDI import
//   songprogress.js  song practice progress per bar range and hand, what to practice next
// Tests: `npm test` (node --test).

export * from './theory.js';
export * from './matcher.js';
export * from './tasks.js';
export * from './adaptive.js';
export * from './store.js';
export * from './stats.js';
export * from './midifile.js';
export * from './song.js';
export * from './songprogress.js';
export * from './rhythm.js';
