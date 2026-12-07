// Exercise engine: pure logic, no DOM, no clock (callers pass timestamps). Import everything from here.
//   theory.js   note names, spelling by context, intervals, chords, chord detection
//   matcher.js  one answer matcher for notes, chords and sequences (ghost keys, 250 ms chord window)
//   tasks.js    item pools and task generators for the Note, Interval and Chord trainers
//   adaptive.js per-item stats, weights, gradual unlock, weighted pick
//   store.js    progress schema, localStorage, backup and merge
// Tests: `npm test` (node --test).

export * from './theory.js';
export * from './matcher.js';
export * from './tasks.js';
export * from './adaptive.js';
export * from './store.js';
