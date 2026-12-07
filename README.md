# Piano

Personal piano trainer: find a note, find an interval, play a chord, on a real piano over Web MIDI (Roland FP-10 or any MIDI keyboard). Vanilla HTML/CSS/JS, no build step, no backend. Progress lives in `localStorage`; back up and restore it as JSON (Progress or Settings).

## Open it
- Android (Galaxy Z Fold): Chrome. Windows: Chrome or Edge. Both have Web MIDI.
- iPad: Safari and Chrome on iOS have no Web MIDI. Use a MIDI browser (MIDIWeb Browser) and pair the piano there.
- No piano: tap the on-screen keys, or press A S D F G H J (white) and W E T Y U (black) on a keyboard.
- Open Free play for MIDI diagnostics: events, velocity, hold time, held keys, chord name.

## Develop
    python3 -m http.server 8123      # any static server; ES modules need http, not file://
    npm test                         # engine unit tests (node --test)
    node e2e/round.mjs               # full rounds in headless Chromium with a fake MIDI piano (needs playwright)

Version is in `VERSION` and `js/views.js` (`APP_VERSION`); bump both, the page shows "New version · tap to update" when they differ.

See `docs/CODEMAP.md` for where things live.
