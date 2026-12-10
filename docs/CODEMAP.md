# Code map

| Feature | Key files | Tests |
|---|---|---|
| Answer checking (ghost keys, chord window, extra notes) | `js/engine/matcher.js` | `test/matcher.test.js` |
| Read notes: staff stages, tasks, answer check, task groups for runs | `js/engine/read.js`, screen in `js/app.js` (section read notes), `vRead`, `staff()` in `js/views.js` | `test/read.test.js`, `e2e/read.mjs` |
| Same note with both hands (`hands:<pc>`, matcher step `pair`) | `js/engine/tasks.js`, `js/engine/matcher.js` | `test/tasks.test.js`, `test/matcher.test.js`, `e2e/hands.mjs` |
| Note spelling, chords, intervals, chord detection | `js/engine/theory.js` | `test/theory.test.js` |
| Task generation: notes (letter, exact octave, staff), named intervals in three steps, chords (basics first: C F G Am), progressions, mixed pools | `js/engine/tasks.js`, `js/app.js` (fitKb), `js/views.js` (staff) | `test/tasks.test.js` |
| Trainer flow: direction in the error text, Skip shows the answer, Listen counts as a hint, a missed task returns two tasks later, Practice these now | `js/app.js` (section "training") | `e2e/learn.mjs`, `e2e/round.mjs` |
| Hint ladder and messages (0.7.0): words, letters, key (only the answer is orange); interval first note in any octave, later notes counted from the key pressed (`derive` in a step); wrong-key texts, chord partial / release nudges, spelling by task, Circle chord line, fingers on keys, Rhythm verdict (one bar to fix + one tip), block-end sheet with +2 / +5 min | `js/engine/tasks.js` (hints, landmark, intervalRule), `js/engine/matcher.js` (derive), `js/app.js` (trainView, hintLine, wrongText, chordNudge, rhythmText, sesExtend), `js/keyboard.js`, `js/views.js` (vLesNext) | `test/tasks.test.js`, `e2e/hints.mjs` |
| Lessons: 24 numbered lessons, one button, timed blocks (warm-up, review, new, weak spot, song, play), lengths 10/20/30 (10 min has a 3-min New block since 0.14.0), extra lesson, pass rule, weak spot picker (chord drill: 2-3 weak chords + a rival, exact-octave reps `chord:type:root[:inv]@oct`), lesson summary and history | `js/engine/lessons.js`, `js/app.js` (section "today": sesStart, sesGo, sesBlockDone, sesEnd, warmVerdict), `js/views.js` (vHome, sesStrip, vLesNext, vLessons, vLessonDone), `js/engine/store.js` (data.lessons) | `test/lessons.test.js`, `e2e/lesson.mjs` |
| Lesson songs (Ode to Joy, Jingle Bells, When the Saints), warm-up library with Listen, Circle progression in 12 keys, drills for the New block (data) | `js/songs/lessonsongs.js`, `js/app.js` (preview), `js/views.js` (vWarmups) | `test/lessons.test.js`, `e2e/lesson.mjs` |
| Path (six stages); `planSession` is the 0.5.0 session plan, kept, not used by the UI | `js/engine/plan.js`, `js/app.js` (section "today"), `js/views.js` (vHome, vPath, sesStrip) | `test/stats.test.js`, `e2e/learn.mjs` |
| Practice sessions: active time, days, device, MIDI delay; abandoned song runs; chord tone gaps | `js/engine/session.js`, `js/engine/stats.js`, `js/engine/songprogress.js` (logAbandoned), `js/midi.js` (lag) | `test/stats.test.js`, `e2e/song.mjs` |
| Progress practice time (0.9.0): total h min, last 7 days, days in a row, 14-day bars, row per day (time, tasks, accuracy, song runs, lessons); `practiceReport` also feeds the export `days` | `js/engine/session.js` (practiceReport, dayOf with a tz function), `js/views.js` (practiceBlock, dur, vProgress), `js/engine/stats.js` | `test/stats.test.js`, `e2e/progress.mjs` |
| Practice time before 0.5.0 and in every mode (0.10.1): old answers, rounds, lessons and song runs become estimated sessions once (`est: 1`, `data.est`), any tap counts as presence | `js/engine/session.js` (estimateSessions, backfillSessions), `js/engine/store.js` (merge keeps one copy), `js/app.js` (pointerdown touch, backfill at start) | `test/stats.test.js`, `e2e/progress.mjs` |
| Adaptive practice (stats, weights, unlock, pick) | `js/engine/adaptive.js` | `test/adaptive.test.js` |
| Progress storage, backup, merge | `js/engine/store.js` | `test/store.test.js` |
| Web MIDI input/output, device select | `js/midi.js` | `e2e/round.mjs` (fake MIDI) |
| On-screen keyboard, touch and QWERTY input | `js/keyboard.js` | `e2e/round.mjs` |
| Screens (markup only) | `js/views.js`, `css/style.css` | `e2e/round.mjs` |
| State, routing, input hub, training flow | `js/app.js` | `e2e/round.mjs` |
| Songs: model, text format, bars, phrases, steps, MIDI import | `js/engine/song.js` | `test/song.test.js` |
| MIDI file reader (and tiny writer) | `js/engine/midifile.js` | `test/midifile.test.js` |
| Song progress per bar range and hand, what to practice next | `js/engine/songprogress.js` | `test/song.test.js` |
| Song modes: Notes (wait mode, keys only) and Rhythm (starts on the first note, moving line, verdict per note, hold judged at release, summary by bar, loop a bar, tempo +10 %) | `js/engine/timing.js`, `js/app.js` (songKey, rhythmStart, rhythmEnd, songFrame), `js/songview.js` (timeline: note fill, marks) | `test/timing.test.js`, `e2e/song.mjs` |
| Song ladder per phrase and hand: Notes, Rhythm, 80 % without hints, next day | `js/engine/songprogress.js` (stage, suggestNext) | `test/song.test.js` |
| 0.2.x hold check for wait mode (kept, not used by the UI) | `js/engine/rhythm.js` | `test/rhythm.test.js` |
| Shchedryk arrangement (data) | `js/songs/shchedryk.js` | `test/song.test.js` |
| Song screens: timeline, list, import sheet (markup) | `js/songview.js`, `css/style.css` | `e2e/song.mjs` |
| Song practice flow, Listen, metronome, import | `js/app.js` (section "songs") | `e2e/song.mjs` |

Rules of thumb: engine has no DOM and no clock; the UI imports only `js/engine/index.js`; the keyboard SVG is built once per screen and only repainted, so a touch is never interrupted by a re-render.
| Install as app, offline cache, update banner and Check for updates | `sw.js`, `manifest.webmanifest`, `icons/`, `js/app.js` (initSW, checkUpdate), `js/views.js` (installRow) | `test/pwa.test.js`, `e2e/pwa.mjs` |
| By feel (0.12.0): Practice > Notes > Mode By feel; 7 steps by octave and hand, one note per beat (start 30 bpm, +5 per round with at most 1 miss (0.14.0), next step at a clean 40), random order inside a phase, a missed note never comes back right after the same key (feelRequeue), ladder in the full stats export as `feel`, no keys on screen, mini keyboard only after a miss, summary with median trend; progress in `data.feel` per Keys setting, attempts logged with mode `feel` | `js/engine/feel.js`, `js/app.js` (section "By feel"), `js/views.js` (vFeelSetup, vFeel, feelCard, vFeelDone), `js/engine/store.js` (feel in backup and merge) | `test/feel.test.js`, `e2e/feel.mjs` |
| Metronome on piano (0.13.0, trial): Settings › Piano switch asks for SysEx, asks the piano who it is, then songs switch the Roland piano's own metronome on/off and set tempo and beat instead of the app click; Rhythm starts it at Start and puts the line on the nearest estimated piano beat (on-message sent + measured round trip); runs log `pm: { rtt, snap }`. Protocol from an FP-30 (fp30remote), not checked on an FP-10 | `js/engine/roland.js` (messages, parse, gridSnap), `js/pianometro.js` (link, toggle tracking, grid), `js/midi.js` (SysEx access and fallback), `js/app.js` (pmLink, metro, rhythmStart, rhythmGo, pm-tog), `js/views.js` (pianoMetroRows) | `test/roland.test.js`, `e2e/pianometro.mjs` |
