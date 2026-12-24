# Flow: how timing is measured, scored and kept

Flow (0.77.0 to 0.88.0) teaches a piece to go on without stopping. Three ways to play, all on the song screen:

- **Free Flow** (default): play at your own tempo, no click, no count-in. Nothing waits. The result comes after the pass.
- **Guided**: the same bars on a click (count-in, count aloud, soft piano guide). Fixed or adaptive tempo. The click never waits.
- **Transitions**: one hard move cut out of the piece, seven suggested steps, then back into the piece.

Learn, From memory and Perform keep their own rules. Their tries are read by the same analysis in the background.
Way in: the `Flow` button in the dock of the song screen, or Setup > Stage. Start Learning has a sitting type Flow.

## 1. Which key was which note (`js/engine/align.js`)

Keys struck within 60 ms or a tenth of a beat are one chord. A bounded search lays the chords he struck on the written ones
by order and pitch; time only breaks ties. Costs: note left out 1, extra 0.8, wrong pitch up to 0.9, going back 1.6 and at
most 6 beats, so bars that look alike cannot pull the place away. The cursor uses the same costs live; every result comes
from the whole pass. He may start at any bar, go back, or leave a bar out.

## 2. Timing (`js/engine/flow.js`)

For every two neighbouring notes: `dt` = ms between the attacks, `db` = their written distance in beats, rests included.

| Step | Rule |
|---|---|
| Natural tempo | median of `dt / db`; gaps above 1.35 x or below 0.55 x it are left out and the median is taken again. A pause cannot slow it |
| Expected gap | `db` x the median of up to 4 even gaps on each side (at least 3, else the tempo of the pass). A gradual change is no mistake |
| In time | off by at most 80 ms or 15 % of a beat |
| Late, early | beyond that |
| Pause | extra time over 200 ms **and** 35 % of a beat |
| Stop | extra time from 700 ms **and** 1 beat |
| Moved note | late, and the next gap is as much shorter: one fault, not two |
| Searching | a wrong key inside the pause: kept beside it |
| Not measured (gray) | a missed note on either side, the letters shown, the app was waiting for the key, under 3 measured gaps |

Key release is measured apart. The silence between two chords, a key held over the next chord and a key let go early are
shown under Technical and never make a note late: staccato in time scores 100 % rhythm. Under the pedal a released key is not
short and a held key not too long. No note-off in the data means "unknown", never a guess.

With a click the expected gap is the click's own; his constant lag is shown once ("about 90 ms behind the click"). The sound
delay calibration moves the click times only.

Guided for a player who pauses on the way: when the click has passed the last bar, the pass waits for his last notes (until
he is silent for 3 beats more than the next written note needs), so late notes are not called missed.

## 3. Numbers

There is no total score. Each fault counts once.

| Shown as | Formula |
|---|---|
| Notes | right / (written + extra) |
| Rhythm | mean over the gaps that flowed: in time 1, late or early 0.5. Pauses are not in it |
| No stopping | musical time / (musical time + time lost in pauses, stops and going back) |
| Bar lines smooth | bar lines crossed without a pause, of those measured |
| Hands together | notes written for both hands struck within 60 ms or 10 % of a beat, and which hand comes later |
| Your tempo | the natural tempo; speed changes no other number |

Confidence: good = 16+ measured gaps and 85 % of the notes found, fair = 8+ and 60 %, below that no percentages are shown.

One recommendation, the first that fits: notes under 90 % (these bars in Practice), a pause (its connection; bar lines first,
those that keep coming back first), rhythm under 85 %, hands under 80 %, else a longer part made of bars he already knows, or
about 5 bpm more after 3 good passes.

Example, his own bars 17-20 of Dec 23: 85 bpm, notes 100 %, rhythm 92 %, no stopping 81 %, 0 of 3 bar lines smooth
(+0.5, +0.7, +0.6 s). `test/fixtures/flow-reference.json`.

## 4. Tempo (`js/engine/flowtempo.js`)

- Start: 85 % of his recent own tempo (even bpm), or what he set.
- Adaptive: decided at bar lines from the last 8 even gaps. Needs 6 votes, a spread up to 12 %, and 4 % off on the same side in
  both of the last 2 bars. Moves half of the way, at most 4 % a bar, within 20 % of the start. A pause never votes.
- Between runs: +3-5 bpm after 3 clean even runs, slower after 2 broken ones. Always a suggestion, unless "Raise it without
  asking" is on (off by default). How strict: Easy 1.4 x, Normal, Strict 0.7 x the in-time limit. Pauses do not depend on it.

## 5. Connections (`js/engine/flowstats.js`, `flowtrans.js`)

Weak = a pause in 3 of the last 5 crossings and a median extra of 35 % of a beat or more. Bar lines crossed fewer than 5 times
come last in the list: there he is still finding the notes. Smooth = the last 3 without a pause. Stable = smooth on 2 days.

Trainer: last 2 and first 2 beats (1-4), lead-in 0-2 bars. Steps: Listen, Play freely, Without the pause, With the pulse
(80 % of his tempo), With the metronome, Longer context, Inside the piece. Three good tries in a row suggest the next step.
Nothing is forced and a slip takes nothing back. Later passes of 4+ bars tell whether it holds inside the music.

Start Learning: type Flow plays only bars he knows. Normal and Song take at most one connection per started 15 minutes, never
instead of new bars and never the same one twice a day.

## 6. Data

A try is stored as before (`attempts` rows). New optional fields, ignored by older versions:

| Field | Meaning |
|---|---|
| `fl` | `{ v, c: free/guided/trainer/bg, bpm, no, rh, co, sy, sm, dr, cf, ln: [smooth, all], h: [[beat, extra ms, 1 pause / 2 stop / 3 searching]] }` |
| `ctx` | `wait` = the app held the step for the right key, `on` = it moved on |
| `ped` | `[[ms, 1 or 0]]`, sustain pedal |
| `clk` | the click of a Guided pass: `{ points: [[beat, ms]], lat, set }` |
| `win` | a trainer try: a few beats, gives no bar status |

`data.flow = { s: trainer progress per connection, off: hint quiet until }`, joined between devices, synced with Piano-Data.
`cfg.flow` = settings.

Old tries are never rewritten. Their raw keys are read again in a worker, and the reading is cached on the device
(IndexedDB `flow:<engine>:<try>`), so it can always be made anew. Another arrangement is never mixed in. Explore tries are
left out of the connection numbers. A pass in Flow without a wrong or missed note counts as a clean run of its bars.

## 7. Limits

- One single lengthening may be music or habit: the app cannot know. A gradual change over 3+ notes is never a fault, and a
  pause that comes back in the same place is called one that keeps coming back.
- A hand with one note per bar gives only bar-line gaps: an equal wait at each of them is a slower tempo, not a pause.
- No pedal in tries before 0.79.0, no pauses in tries without stored keys.
- With the piano's own click (FP-10) the tempo is fixed and there is no count-in, accent or voice.
- A Guided click is silent after the last bar: a late player finishes without it.

## 8. Tests

`test/flow*.test.js`, `test/replay.test.js` (synthetic players and his real try), `e2e/flow.mjs`, `flowtrain.mjs`,
`flowprog.mjs`, `flowhist.mjs`, `guideflow.mjs` (a browser with a MIDI piano). All in `node tools/gate.mjs`.
