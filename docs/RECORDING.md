# Sound recording

Approved mockup: "Piano recording screens" (Viktor, 2026-12-25). Built so far: stage 3, the manual recorder (0.93.0), and
stage 4, Auto with retention and sound to key sync (0.94.0).

## Rules
- The microphone opens only while a recording runs, the Recording sheet shows its level, or (Auto) a song is open with the
  piano connected and the app on the screen; it is let go at once after.
- Modes: Off (default), Manual, Auto. Tap on the button: Off, Auto or blocked opens the sheet, Manual starts and stops. Long press always opens the sheet.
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

## Auto (0.94.0)
Every song try is its own file, from 2 s before its first note (`PRE`) to 3 s after its last key is let go (`TAIL`, a chord
still held gets up to 8 s), or to the first note of the next try. All song modes tell where a try begins and ends through
`js/app/tries.js` (`tryOn`, `tryOff`); a new mode must call both.
- Pre-roll: "spare" files run in memory from the moment the song opens, a new one every 30 s, the older one goes when the new
  one is 2.5 s old. A try takes the youngest spare that has 2 s before its first note. One runs during a try as well, so a
  restart has its pre-roll too. Not chosen: worklet ring + AudioEncoder (needs our own WebM writer, and a busy page loses sound).
- A try goes to the disk after 10 s (`COMMIT`). Shorter ones that are not kept never touch it and are not mentioned.
- Kept (`js/rec/keep.js`): full pieces (first bar to last, finished, any hand; no warm-ups and scales) and tries over 30 s
  (15 / 30 / 60 / None), first to last key. One of 10 s and more that is not kept waits 13 s for "Keep it"
  (`del` set); while he already plays the next try nothing is shown over the notes.
- 60 s without a key inside a try: the file ends at the last key, the next key opens a second file for the same try (`part`).
- Stop on the pill ends only this try's file. Leaving the song: the last notes ring out, then the microphone goes.
- Away from the app: waiting = the microphone is let go at once; inside a try the 30 s rule above. After a call, or when the
  piano comes back, Auto listens again by itself (it looks every 2 s, after a fault every 5-10 s).
- One take a week (`wk` = week number, week 1 starts on Dec 8, 2026): the best full take, main piece first, both hands before
  one, then fewest mistakes per note, then the later one. A better one in the same week takes it over; after the week it stays.
- Limit 10 GB, looked at after a recording is saved. Ask me: a line, then a list. Delete the oldest: without a question. Only
  automatic ones without a star (`star`, `wk`) are ever offered or deleted.

## Sound and keys
`sync` in the row = how many ms later than its key a stroke is heard in the file: `{ v, off, n, got, dev, dev90, ratio, first,
last, ms }`, found from the sound itself (`js/mic/analyze.js` sync(), in `js/rec/syncworker.js`, while nothing is played, first
10 minutes of the file). `off: null` = no sure answer (`why`: few | unsure | error); then `offsetOf()` gives the usual offset of
this phone. Sound time of a key = its `ev` time + offset. The keys come over Bluetooth with their own delay, so `off` is the
difference of the two delays. Checked only against a fake piano (within 10 ms); not yet against the real FP-10.

## A row (`recs`)
`id, t (start, wall clock), name, scr (what was open), mode, quality, mime, kbps, set { rate, ch, ec, ns, agc, mic }, ms, fileMs,
bytes, n, why, peak, clip, ev, del`; Auto adds `from` (where it is played from), `on` (the first note), `song, full, star, wk, off`
(he took the star away), all: `tries, sync`. Length to show = `ms - from`, time to show = `t + from` (`lenOf`, `timeOf`). `ev` = `[ms, midi, velocity, delay]`, velocity 0 = let go, `[ms, -64, 1|0]` = pedal.
File time 0 is the call of `MediaRecorder.start()`. `ev` times are raw, see Sound and keys.
`tries` = the song tries heard in the file, also by hand: `{ id (attempt archive), song, pid, arr, from, to (bars), hands, mode,
bpm, tempo, errs, n (notes), win, end, full, part, a, z }`; `a` = file time of the zero of the try's key rows, so key row `k` of
the archived try sits at `a + k[0]`; `z` = its end. Bars, mistakes and pauses come from the archived try, they are not copied.
