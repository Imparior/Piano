# Piano

Personal piano trainer: find a note, find an interval, play a chord, learn songs phrase by phrase, on a real piano over Web MIDI (Roland FP-10 or any MIDI keyboard). Vanilla HTML/CSS/JS, no build step, no backend. Progress lives in `localStorage`; back up and restore it as JSON (Progress or Settings).

## Open it
- Android (Galaxy Z Fold): Chrome. Windows: Chrome or Edge. Both have Web MIDI.
- iPad: Safari and Chrome on iOS have no Web MIDI. Use a MIDI browser (MIDIWeb Browser) and pair the piano there.
- No piano: tap the on-screen keys, or press A S D F G H J (white) and W E T Y U (black) on a keyboard.
- Open Free play for MIDI diagnostics: events, velocity, hold time, held keys, chord name.

## Read notes (no piano)
- Home > Read notes, or Practice > Read notes. A note appears on the staff, tap its letter C D E F G A B. Works on a phone with no piano and no MIDI, in 2-5 minutes; on a keyboard the keys C to G answer too.
- Order: treble clef C4-G5, ledger lines above (A5-C6), then the bass clef (G2-B3) and below it (C2-F2). The next note opens when fewer than three are unsettled, so the bass clef starts by mastery. Practice > Read notes > Clef can limit it to one clef.
- Practice > Read notes > Answer with Piano plays the same notes on the piano: the exact key is needed. Same item keys (`staff:<midi>`) as the Notes trainer with Prompt Staff, so both feed the same stats and weak spots.
- Practice > Notes > Hands > Both: the same note in two octaves at once, left hand the lower, right hand the higher (`hands:<pc>`).
- Rounds that mix kinds (Mixed, Weak points, lesson Review) serve one kind for 5-8 tasks, headed "Now: ...", then the next kind.

## Songs
- Songs tab: Shchedryk (Carol of the Bells, Leontovych) as an original beginner arrangement, plus any MIDI file you import.
- A song is split into phrases of up to 4 bars. Pick a phrase or any bar range, the hand (right, left, both) and practise step by step: the next note or chord waits for you, wrong keys are shown but do not stop the run.
- Timeline: right hand green, left hand blue, width = duration, finger numbers, bar and beat lines. The keyboard below shows the next keys with finger numbers; hints can be reduced to keys only, or off.
- Listen plays the selection at the chosen tempo (25-100 %) on the piano over MIDI out, or in the browser. Metronome clicks at the same tempo.
- Progress per phrase and hand is kept in `localStorage` (`piano.songs.v1`) and included in Export full stats. Three clean runs in a row (setting) make a mode solid; Continue suggests the next one that is not.
- Import MIDI: choose which track is the right and the left hand (or split at middle C); phrases are suggested from bars and rests.

## Backup to GitHub (Settings › Backup)
- A copy of all practice goes to the private repository `Imparior/Piano-Data`. Make a fine-grained key on GitHub (Settings › Backup › Make a key on GitHub: Only select repositories › Piano-Data, Contents: Read and write) and paste it once on each device. The key stays in that browser's IndexedDB only: never in the app, a backup file or an export. No server.
- The device saves at once as before; a sync (at start, every 5 minutes on screens where nothing runs, after a sitting, when the connection returns) takes in what other devices wrote and writes this device's own files in one commit. An empty browser that connects gets everything back (drills, songs, key history, imported songs, fingering, settings). Layout: `js/engine/sync.js`.

## Export (Export full stats, JSON)
- Settings › Data › Export full stats: **Last 90 days** (summaries + raw attempts of the window) or **Everything** (every attempt in the archive). The file is `piano-stats-<date>[-all].json`; Restore accepts files of every version (new fields only ever added, missing = unknown or inferred).
- `songs.attempts[]`: one song run each, with its raw `keys` and, since 0.49.0, the derived fields `sit` (sitting id), `stage` (+ `stageInferred`), `names`, `hintN` / `hintMs`, `steps` / `reached` / `depth`, `empty`, `endRead`, `win`, `join`, `drill`, and `ev2` (per step: expected midis, played keys, pause before it, chord spread, retries, wrong, hesitation).
- `songs.scores[piece]`: the written steps (beat, bar, beat in bar, hand, midis, length), `songs.transitions`, `songs.sessions`, and per bucket `window`, `depth`, `completion`, `snapshots`, `gates` in `songs.buckets`. `songs.rules.fields` says what every field and unit means and how it is computed, so a reader needs no app code; `songs.rules.mastery` has every number.
- Speed (Chromium at 4x CPU slowdown, 22 000 attempts in the archive): app start about 0.3 s, song screen opens in about 0.2 s (it reads only the newest runs in localStorage), export of everything about 10 s and 38 MB. Check: `node e2e/exportperf.mjs`.

## Develop
    python3 -m http.server 8123      # any static server; ES modules need http, not file://
    npm test                         # engine unit tests (node --test)
    node tools/gate.mjs              # before a merge: unit + main browser tests, ends red if any is red
    node tools/replay-matcher.mjs    # his stored keys through the old and new answer matcher
    node e2e/round.mjs               # full rounds in headless Chromium with a fake MIDI piano (needs playwright)
    node e2e/hints.mjs               # every hint, error text and sheet message of 0.7.0
    node e2e/read.mjs                # Read notes with no piano (phone size; W=360 H=640 etc.)
    node e2e/hands.mjs               # both hands, play from the staff, runs of one kind
    node e2e/song.mjs                # song mode at Fold landscape size: steps, hands, ranges, Listen, import

Version lives in three places: `VERSION`, `js/views.js` (`APP_VERSION`) and `sw.js` (`VERSION`); bump all three (`npm test` checks they match). A new service worker installs in the background and the page shows "New version · tap to update"; Settings has Install app and Check for updates. PWA scope is relative, so it works under `/Piano/`.

See `docs/CODEMAP.md` for where things live.
