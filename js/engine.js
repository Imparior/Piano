// Single import point for the exercise engine. The UI imports only from here.
export { createMatcher } from './matcher.js';
export { poolFor, makeTask, itemLabel, kindOf } from './tasks.js';
export { recordAnswer, pickItem, weakest, mastery, median, emptyData, mergeData, validBackup } from './adaptive.js';
export { pcName, noteName, isWhite, detectChord, chordLabel, SHARP } from './theory.js';
