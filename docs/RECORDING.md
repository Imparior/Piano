# Sound recording

Approved mockup: "Piano recording screens" (Viktor, 2026-12-25). Built so far: stage 3, the manual recorder (0.93.0).

## Rules
- The microphone opens only while a recording runs or the Recording sheet shows its level; both let it go at once after.
- Modes: Off (default) and Manual. Auto comes with stage 4 and is not shown before it works.
- Tap on the button: Off or blocked opens the sheet, Manual starts and stops. Long press always opens the sheet.
- One recording runs through every screen until it is stopped. One at a time over all windows (Web Lock `piano.rec`).
- Sound: processing off, 48 kHz, mono on the Fold; Opus 256 kbps, or lossless (webm/pcm, 32 bit, about 11 MB a minute).
- Never a silent failure: whatever ends a recording early is said with the time, and stays in the row as `why`.
- Nothing reads `piano.audio` except the recorder: sound is not in the backup, the exports or the GitHub sync.

## Crash safety
The file is written every 2 s with strict durability, with the keys played meanwhile. A row stays `state: 'rec'` until it is
closed. At the next start `recover()` closes what is open, but only when the lock is free (no window records).

## What ends a recording
| why | when | end of the usable part |
|---|---|---|
| mic | track ended, or muted for 1.5 s (a call) | the moment it was muted |
| silent | 3 s of digital zero | where the zero began |
| hidden | the app was away and the sound was cut there, or away over 30 s | where the sound was cut, else the moment he left |
| full, store | under 5 MB left, or a piece failed twice | the last stored piece |
| stall, self | no piece for 8 s, or the phone's recorder stopped | the last piece, or now |
| cut | crash or closed app | the last stored piece |

`ms` is the usable length, `fileMs` the file's; playback stops at `ms`.

## A row (`recs`)
`id, t (start, wall clock), name, scr (what was open), mode, quality, mime, kbps, set { rate, ch, ec, ns, agc, mic }, ms, fileMs,
bytes, n, why, peak, clip, ev, del`. `ev` = `[ms, midi, velocity, delay]`, velocity 0 = let go, `[ms, -64, 1|0]` = pedal.
File time 0 is the call of `MediaRecorder.start()`. `ev` times are not corrected for the delay of the microphone: stage 4
finds the offset from the sound itself (`js/mic/analyze.js` sync()).

## Pre-roll (decided for stage 4)
Record from "armed" and trim: the recorder runs from the moment a try can start, the row keeps where the first note is, and
playback and export begin 2 s before it. While nothing is played, a second recorder takes over about every 30 s and the idle
file is dropped, so the lead never grows. Not chosen: worklet ring + AudioEncoder (the Fold has it), because it needs our own
WebM writer and moves the audio through the page, where a busy moment loses sound; it would win only an exact cut in the file.
