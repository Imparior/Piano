# Code map

| Feature | Key files | Tests |
|---|---|---|
| Answer checking (ghost keys, chord window, extra notes) | `js/engine/matcher.js` | `test/matcher.test.js` |
| Note spelling, chords, intervals, chord detection | `js/engine/theory.js` | `test/theory.test.js` |
| Task generation (Note incl. exact octave, Interval, Chord) | `js/engine/tasks.js`, `js/app.js` (fitKb) | `test/tasks.test.js` |
| Adaptive practice (stats, weights, unlock, pick) | `js/engine/adaptive.js` | `test/adaptive.test.js` |
| Progress storage, backup, merge | `js/engine/store.js` | `test/store.test.js` |
| Web MIDI input/output, device select | `js/midi.js` | `e2e/round.mjs` (fake MIDI) |
| On-screen keyboard, touch and QWERTY input | `js/keyboard.js` | `e2e/round.mjs` |
| Screens (markup only) | `js/views.js`, `css/style.css` | `e2e/round.mjs` |
| State, routing, input hub, training flow | `js/app.js` | `e2e/round.mjs` |
| Songs: model, text format, bars, phrases, steps, MIDI import | `js/engine/song.js` | `test/song.test.js` |
| MIDI file reader (and tiny writer) | `js/engine/midifile.js` | `test/midifile.test.js` |
| Song progress per bar range and hand, what to practice next | `js/engine/songprogress.js` | `test/song.test.js` |
| Song rhythm check: hold length of long notes (by length x tempo, live with the slider), rushed rests, "Rhythm" toggle, one hold bar per held note | `js/engine/rhythm.js`, `js/app.js` (rhythmIssues, paintHold), `js/midi.js` (event time) | `test/rhythm.test.js`, `e2e/song.mjs` |
| Shchedryk arrangement (data) | `js/songs/shchedryk.js` | `test/song.test.js` |
| Song screens: timeline, list, import sheet (markup) | `js/songview.js`, `css/style.css` | `e2e/song.mjs` |
| Song practice flow, Listen, metronome, import | `js/app.js` (section "songs") | `e2e/song.mjs` |

Rules of thumb: engine has no DOM and no clock; the UI imports only `js/engine/index.js`; the keyboard SVG is built once per screen and only repainted, so a touch is never interrupted by a re-render.
| Install as app, offline cache, update banner and Check for updates | `sw.js`, `manifest.webmanifest`, `icons/`, `js/app.js` (initSW, checkUpdate), `js/views.js` (installRow) | `test/pwa.test.js`, `e2e/pwa.mjs` |
