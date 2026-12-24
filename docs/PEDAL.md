# Optional pedal practice (0.89.0 engine, 0.90.0 screen)

Viktor, 2026-12-24: the pedal is never required, only something he can turn on. Off by default. On or off, pedal results
never touch bar status, clean runs, Notes / Rhythm / No stopping, `flowNext`, Start Learning, Today or the trainers.
CC64 is recorded as before, also with the setting off.

## Where the pedal goes (`js/engine/pedal.js`)

A segment = foot down just after `from`, up as the note at `to` sounds. A change = a segment starting where the one
before it ends. First source that applies:

1. `song.pedalBars`: hand marks, 1-based bar ranges, one change a bar (Shchedryk 5-18, 29-33, 37-50, 61-69; `[]` for
   warm-ups that move key by key).
2. `song.cc64`: the sustain pedal of an imported MIDI file (`pedalFromCC`).
3. `pedalSuggest`: a change where the left hand strikes at the bar line; none with 6+ note names in the bar.

His edits per bar on top (`change` | `hold` | `none`): `piano.pedal.v1` = `{ v: 1, s: { "<song id>|<arrangement>": {
"<bar index>": kind } } }`. API: `pedalSegs`, `pedalBars` (per bar: kind, base, edited), `setPedalBar`.

## Verdict per change (`readPedal`, `pedalOfRow` for a stored try)

Measured from his own new note, not the click: works at any pace, needs no sound delay.

| Kind | Rule |
|---|---|
| `ok` | old notes gone in time, pedal down again |
| `long` | the pedal keeps an old note sounding over min(250 ms, 0.35 beat) after the new note |
| `caught` | the foot came down again before the finger let the old note go |
| `gap` | silence over 150 ms before the new note (foot and finger both up) |
| `again` | not down again within 1 beat |
| `none` / `gray` | no pedal pressed around it / a note of it missed: not counted |

A held finger is never a pedal fault. Notes written to sound on are left out. Pressing where no pedal is marked is no
fault. Waiting (Practice) runs get no verdict: the app waits there.

A try keeps `pd: { n, ok, bad: [[beat, kind, ms]] }` (`pedalSummary`) when the setting is on, the pedal was pressed and
at least one change was judged. It can always be worked out again from `keys` and `ped` (`pedalOfRow`).

## The screen (0.90.0, `js/app/pedalui.js`, `js/pedalview.js`)

- Switch: Setup › View › Pedal (the Left hand bar's Pedal switch is the same setting). Off = no line, no dock button, no
  card; the only trace is the switch. Performance's own screen has no switch (it draws no staff).
- First time on: "How to change the pedal" (sound examples, signal test); later from the result card and under "?".
- Line under each staff system and under the timeline; tap a bar = Change here / Keep holding / No pedal.
- Flow result: Pedal | Timing (`cfg.song.pedView`, Pedal first). Rhythm / Performance: the card under the result.
- Tap a red or yellow mark: what happened, Mine, Correct, Left hand + pedal.
- Not drawn in lessons, Start Learning or the Transition Trainer.

Not checked on the real FP-10: whether CC64 arrives over Bluetooth.
