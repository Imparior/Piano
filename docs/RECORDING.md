# Sound recording

Approved mockup: "Piano recording screens" (Viktor, 2026-12-25). Built: stage 3, the manual recorder (0.93.0), stage 4,
Auto with retention and sound to key sync (0.94.0), stage 5, the library, export, share and the phone folder (0.95.0),
and stage 6, the player, the comparison of two recordings and the manual sync slider (0.96.0).

## Rules
- The microphone opens only while a recording runs, the Recording sheet shows its level, or (Auto) a song is open with the
  piano connected and the app on the screen; it is let go at once after.
- Modes: Off (default), Manual, Auto. Tap on the button: Off, Auto or blocked opens the sheet, Manual starts and stops. Long press always opens the sheet.
- One recording runs through every screen until it is stopped. One at a time over all windows (Web Lock `piano.rec`).
- Sound: processing off, 48 kHz, mono on the Fold; Opus 256 kbps, or lossless (webm/pcm, 32 bit, about 11 MB a minute).
- Never a silent failure: whatever ends a recording early is said with the time, and stays in the row as `why`.
- Sound is not in the backup, the stats export or the GitHub sync. It leaves the phone only by his tap (share, download,
  export ZIP) or through the folder he picked.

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
(he took the star away), all: `tries, sync, nudge`. Length to show = `ms - from`, time to show = `t + from` (`lenOf`, `timeOf`). `ev` = `[ms, midi, velocity, delay]`, velocity 0 = let go, `[ms, -64, 1|0]` = pedal.
File time 0 is the call of `MediaRecorder.start()`. `ev` times are raw, see Sound and keys.
`tries` = the song tries heard in the file, also by hand: `{ id (attempt archive), song, pid, arr, from, to (bars), hands, mode,
bpm, tempo, errs, n (notes), win, end, full, part, a, z }`; `a` = file time of the zero of the try's key rows, so key row `k` of
the archived try sits at `a + k[0]`; `z` = its end. Bars, mistakes and pauses come from the archived try, they are not copied.

## Library (0.95.0, js/app/reclib.js)
- "One take a week" on top, then All | Full pieces | Starred | By hand. A row: play, name (tap = its sheet), length,
  mistakes, his own tempo (from the archived try), star, more. Sheet: Rename, Share the sound, Download the sound, Export
  for AI analysis, Delete.
- "Keys only" rows: finished tries of 16+ bars from bar 1, older than the first recording. The FP-10 plays them, they
  export without sound, they are practice history: no rename, star or delete here.

## Player and compare (0.96.0, js/app/recplayer.js, reccompare.js)
- Open a recording: tap its name or its week card (the dots keep the sheet; the round button still plays it in the list).
- `js/rec/playmodel.js` (pure) turns a row into passes over the bars (from `report()`), so times, mistakes and pauses are
  the same as in the export. A pause = at least 1 s longer than his own pace. A recording with no song try has the sound,
  the wave and the keys, no staff and no comparison.
- Sound: the cut file (as for export) in an `<audio>` element, so 0.5× and 0.75× keep the pitch; the wave is its peaks
  at 8 kHz, drawn from the keys instead for one over 30 minutes. A keys-only try plays on the FP-10 (else the phone)
  through `transport.playTake`, with the same seek, speed and A-B.
- A-B starts as two bars from the playhead; the handles snap to bar lines.
- Compare: same song, same hands, at least 4 common bars (all of a shorter piece), only the bars both reached. The older
  take is first. Switching what he listens to keeps the bar.
- "Sound and keys": `nudge` in the row, ms, added to `offsetOf()`, so the player and the export both use it.
- Never sounds while a recording runs.

## What leaves the app (js/rec/audiofile.js, report.js, zip.js)
- The recorder's WebM is never handed out as it is: it starts up to 30 s before the first note. `cutSound()` cuts it to
  `from`..`ms` without encoding again: Opus into Ogg (`.ogg`, sample exact by pre-skip and end position), lossless PCM
  into a 32 bit float WAV. The WAV choice of the export is 16 bit, decoded from that cut file (offered up to 20 min).
- Export ZIP (stored, no compression, download only: Android refuses to share a ZIP): `performance.wav|ogg`,
  `performance.mid` (keys and pedal CC64), `performance.json`, `score.json`, `summary.txt`. All times are seconds from
  the start of the sound; keys are moved by `offsetOf()`. Name: `Song_YYYY-MM-DD_HH-mm_M1-69` (his own name wins).
- Share: the sound alone through `navigator.share`; download when sharing is not there.

## Phone folder for the NAS (js/rec/folder.js)
- `showDirectoryPicker`, the handle in database `piano.folder`. Every kept recording is written once as the cut sound
  file (`row.copied` = id of the folder pick), 13 s after it is saved (Undo), never while recording or in a live try.
  A new pick copies everything again. The app never reads or deletes what is in the folder.
- After a restart Android may ask again: a line with Allow, and the same button in Settings and Recordings. Whether the
  permission stays on his Fold is not known yet.
