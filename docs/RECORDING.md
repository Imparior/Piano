# Sound recording

Approved mockup: "Piano recording screens" (Viktor, 2026-12-25). Built: stage 3, the manual recorder (0.93.0), stage 4,
Auto with retention and sound to key sync (0.94.0), stage 5, the library, export, share and the phone folder (0.95.0),
stage 6, the player, the comparison of two recordings and the manual sync slider (0.96.0), and stage 7, the check of all of it
(0.96.1; the short list for the real phone is at the end).

## Rules
- The microphone opens only while a recording runs, the Recording sheet shows its level, or (Auto) a piece is open in Perform or Flow with the
  piano connected and the app on the screen; it is let go at once after.
- Modes: Off (default), Manual, Auto. Tap on the button: Off, Auto or blocked opens the sheet, Manual starts and stops. Long press always opens the sheet.
- One recording runs through every screen until it is stopped. One at a time over all windows (Web Lock `piano.rec`).
- Sound: processing off, 48 kHz, mono on the Fold; Opus 256 kbps, or lossless (webm/pcm, 32 bit, about 11 MB a minute).
- Never a silent failure: whatever ends a recording early is said with the time, and stays in the row as `why`.
- Sound is not in the backup, the stats export or the GitHub sync. It leaves the phone only by his tap (share, download,
  export ZIP) or through the folder he picked. A text of the notes of each recording goes to GitHub with the backup (below).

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
Since 0.99.0 (Viktor 2026-12-26) Auto records only a piece he performs: the Perform tab (Rhythm, Performance) and Flow.
Explore, Practice (notes and from memory), lessons and Start Learning are never recorded by themselves, the microphone stays
closed there and no line of Auto lies over the notes. On those screens the sheet has "Record now" (a manual recording).
Every song try Auto records is its own file, from 2 s before its first note (`PRE`) to 3 s after its last key is let go (`TAIL`, a chord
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
  one, then the piece with more notes (no main piece chosen: Ode to Joy must not take the week from Shchedryk), then fewest mistakes per note, then the later one. A better one in the same week takes it over; after the week it stays.
- By hand: a recording that is mostly one whole piece counts as a full piece and can be the take of the week (`fullByHand`).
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
  mistakes, his own tempo (from the archived try), star, share, more. Sheet: Rename, Share the sound, Download the sound,
  Export for AI analysis, Delete.
- One tap share (0.98.0): the row and the "Saved" line have Share, the same as "Share the sound" (Android sheet, he picks
  the app). No sound ("Keys only"), no button.
- "Keys only" rows: finished tries of 16+ bars from bar 1, older than the first recording. The FP-10 plays them, they
  export without sound, they are practice history: no rename, star or delete here.

## Player and compare (0.96.0, js/app/recplayer.js, reccompare.js)
- Open a recording: tap its name or its week card (the dots keep the sheet; the round button still plays it in the list).
- Mistakes (`report.js`): as many as the app counted in the try, checked on all his stored Learn and Recall tries. Learn and
  Recall: wrong keys and notes left out (`lo` of the try). Rhythm and Perform: the issues of their judge (`rhythm`), so a
  late note or one let go too soon is named so, and a key the run marked wrong but the judge heard right is right.
- Tempo: `actual_bpm` = average from his first right note to the last, stops included (list, summary); `pace_bpm` = between
  two notes, without the stops. A recording of several tries shows no tempo in the list.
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
- Never sounds while a recording runs, an old try on the piano neither.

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

## Text in Piano-Data (0.97.0, js/rec/repotext.js)
With the backup connected every saved recording is also written to Imparior/Piano-Data as text, for an AI that reads the
repository (Viktor 2026-12-25): `recordings/<dev>.md` is the list, newest first, `recordings/<dev>/<date_time>.md` one
recording: the export's summary, then per song try bar by bar the written notes, the keys played with force and length,
mistakes and stops; keys outside a try and the pedal. No sound and no binary file.
- It goes with the normal sync (at most 25 recordings a sync), by itself, also those recorded before 0.97.0.
- Written again when the row changes what the text says (`recSig`: name, length, sync, nudge, tries). Raise `TEXT_V` to
  rewrite all. Deleting a recording on the phone keeps its text and its line in the list, like the day files.
- Not sent: a recording waiting for its Undo or "Keep it", and keys-only old tries (their raw keys are in `attempts/`).
- A text that cannot be made never stops the backup; it stays counted in "Pending changes".

## Only the real phone can tell (Fold + FP-10)
1. Auto, one whole piece with both hands: "Saved" comes by itself 3 s after the last note, the take opens from the week card.
2. Settings > Recording > "What the phone gives": keys heard, their delay, "Sound ... ms after the keys".
3. In the player: the lit keys against the sound, also at 0.5x. If they run early or late: More > Sound and keys.
4. A loud chord: is the sound clean (his microphone test peaked at 0.0 dB)?
5. A call, or the screen locked, in the middle of a manual recording: the line says when it stopped, the part before plays.
6. Listen and the metronome with the microphone open: their sound does not get quiet or switch to the earpiece.
7. Share the sound (Android sheet) and the export ZIP in Downloads.
8. The phone folder: choose it, close the app, open it again: does Android ask again? Does the sync app take the files?
9. An old take (Keys only) from the player on the FP-10; the player on the closed Fold.
