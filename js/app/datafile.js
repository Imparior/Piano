// js/app/datafile.js: Export, backup file and Restore.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { $, LIB_KEY, S, allSongs, arc, arcIds, arcInfo, cfg, findSong, fpOn, planSongs, realSongs, replaceCfg, saveCfg, saveData, saveFp, savePe, saveProg, snapshot, songHistory, th, toast, write } from './store.js';
import { ST } from './state.js';
import { copyText } from './hub.js';
import { paintSheet, show } from './screens.js';
import { flowRecords } from './flowhist.js';

const DAY_MS = 86400000;

// win: '90' (default: summaries + the last 90 days of raw attempts) | 'all' (every attempt the archive holds)
export async function exportStats(win = String(E.HIST_DAYS)) {
  toast('Preparing the stats file…');
  let hist = ST.prog.log;
  try { hist = await songHistory(); } catch (_) { /* the archive failed: the log alone, as before */ }
  const now = Date.now(), since = win === 'all' ? 0 : now - (+win || E.HIST_DAYS) * DAY_MS;
  let sx = null, flow = null;
  try { flow = await flowRecords(); } catch (_) { /* the export goes without the Flow summary */ }
  try { sx = E.songExport(hist, findSong, { flow, since, now, tz: (t) => new Date(t).getTimezoneOffset() }); } catch (e) { sx = { error: String(e && e.message) }; }
  const o = E.fullStats(ST.data, { settings: cfg, version: V.APP_VERSION, chordWindowMs: cfg.window, tzMin: (t) => new Date(t).getTimezoneOffset() });
  o.fields = { ...o.fields, kc: 'Keyboard course (0.33.0). kc.it[key] = { lv: help level 1 shown with the key lit, 2 name only, 3 no keys on the screen / another octave, 4 mixed; run: right first tries in a row at this level (2 = up); n answers; ok first tries; t last; oct octave of the last right key }, kc.done[step id] = time the step was first all at level 4. Keys: note:<pc>, pitch:<midi>, kgrp:2 / kgrp:3 (any black key of a group of two / three; not in items). Log entries mode keys: lv = the level the key was asked at, rd = round (start time), sp = # or b for a black key, dep always written (teach at level 1, hint after Show or Listen).', harmony: 'Harmony drills (0.18.0, rules of 0.22.4; Practice › Chords › Steps | Changes and Build a chord). harmony.ch[C|F|G|Am|G7|Dm|Em] = { now: step to do next 1-6 (7 = all done; Practiced from step 5 on), res: last result per step (done | { first, n, med ms } | { on, n, bpm } for step 5), bpm: step 5 tempo }; steps: 1 tones and 2 shape (teaching, keys shown, attempts dep teach), 3 by name between two note tasks (4 of 4 first try; since 0.22.5 only the chord tasks decide: every chord first try), 4 mixed (5 of 6 first try, each under 3 s; since 0.22.4 only with other chords that reached step 3, else between single note tasks; since 0.40.5 never single notes: the other chords by name once each, then chords to build from a root, build:triad@<chord>, basics first, which do not decide; since 0.22.5 the note tasks do not decide: 5 of 6 chords, or all of 3 or 4), 5 to the metronome (land, lift, land; since 0.22.4 it starts at 60 bpm and passes with 7 of 8 on the beat at 60; half or more off the beat = 10 bpm slower, never under 40), 6 a clean Learn run of the left hand of a piece bar range that has the chord. Root position only: by name accepts any octave with the root lowest. harmony.pairs["C-G"] = { bpm, p = time Practiced; since 0.22.4 Practiced is kept once reached }, harmony.chains["C>F>G>C"] = { bpm, p, last }, harmony.dirs["C>G"] = newest 16 changes of that direction [on the beat 1|0, change ms, bpm]; harmony.build = { now 1-6, res; res[i].miss = tasks missed in the last round of step i+1, served first in the next one (0.22.4) }. Changes: the click runs at Start, the first right chord sets the start (nearest click), then a chord is due every 2 or 4 beats; tempo since 0.22.4: a counted round with 7 of 8 on the beat goes straight to 60 bpm, half or more off the beat = 10 bpm slower (it added 5 bpm a round before), a new pair or chain starts at 60 once one pair is Practiced; a round with a chord every 4 beats or with the right hand is a warm-up (nothing counted); the calibrated piano delay is taken off every key (0.22.4), a right chord far before the click is early; on the beat = within max(' + E.H_RULES.beat.tolMs + ' ms, ' + Math.round(E.H_RULES.beat.tolShare * 100) + ' % of a beat); change ms = from the last key of the chord before let go to the whole chord down. log entries kind drill: change:C>G = the window of the last 8 changes of that direction (bpm = slowest in it, n, ok = on the beat, ms median), written after every counted round (since 0.22.4 not for a chain round slower than what the window already holds); change:C>F>G>C = one chain round (n 8); land:major:C = a step 5 round; dep: [hint] = a Hint was shown, not counted; dep: [easy] = a warm-up round (0.22.4), not counted. A pair is Practiced when both directions have 7 of their last 8 on the beat at 60 bpm. Task attempts: mode harmony, hs = kind:chord:step, dep always written ([] = independent); Build a chord items build:third, build:fifth, build:octave, build:third-major, build:third-minor, build:triad (rep = build:<what>@<root midi or chord>).' };
  o.fields = { ...o.fields, rc: 'Rhythm course (0.41.0 themes; Practice › Rhythm › Course and Today Rhythm blocks): rc.u[theme] = { at (index of the step to do next in hear, which, echo, read, alone; real-notes themes have no which; at = number of steps: all done), bpm (starts 80, +10 after 2 clean alone runs up to the theme target 100, eighths 90, Shchedryk 84; a learned theme -10 after 2 failed alone runs, floor 70), n judged runs, pass, fail (failed runs in a row; 2 = one step back, never below echo), up / down (alone passes / fails in a row), wr (right picks in a row in which one; 3 = done), done { step: time }, learned (time alone first passed), last { step, pass, hit, total, mad, bias } }; rc.v = 2 after the one-time move from the 0.32.0 ladder (rc.ex kept as it was). Log entries key pat:rc.<theme>, mode rcourse: step echo|read|alone|keep (keep = the click drops out in bars 3-4 of 6), md e|r|a|d, n notes, ok on time (window -tolE ... +tol ms, i.e. -150 ... +90, narrowed to 30 % of the shortest gap), miss, extra (incl. wrong keys), short (notes of 2+ beats let go before 75 %), mad (mean |ms|), bias (mean signed ms, minus = early), sd (spread of gap errors, ms), dev = ms off per expected note (null = missed), xt = ms of extra presses from beat 1 of bar 1, lat = calibrated delay taken off every press, dep [teach] (echo) / [hint] (read, lit count). Key times are put on the Web Audio clock that schedules the clicks. Pass = 85 % on time, at most 1 missed, 1 extra, 1 short. Older entries (0.32.0-0.40.x) have md e|v|s|d, step 0-6 and a symmetric tol.', harmony: 'Harmony drills (0.18.0, rules of 0.22.4; Practice › Chords › Steps | Changes and Build a chord). harmony.ch[C|F|G|Am|G7|Dm|Em] = { now: step to do next 1-6 (7 = all done; Practiced from step 5 on), res: last result per step (done | { first, n, med ms } | { on, n, bpm } for step 5), bpm: step 5 tempo }; steps: 1 tones and 2 shape (teaching, keys shown, attempts dep teach), 3 by name between two note tasks (4 of 4 first try; since 0.22.5 only the chord tasks decide: every chord first try), 4 mixed (5 of 6 first try, each under 3 s; since 0.22.4 only with other chords that reached step 3, else between single note tasks; since 0.40.5 never single notes: the other chords by name once each, then chords to build from a root, build:triad@<chord>, basics first, which do not decide; since 0.22.5 the note tasks do not decide: 5 of 6 chords, or all of 3 or 4), 5 to the metronome (land, lift, land; since 0.22.4 it starts at 60 bpm and passes with 7 of 8 on the beat at 60; half or more off the beat = 10 bpm slower, never under 40), 6 a clean Learn run of the left hand of a piece bar range that has the chord. Root position only: by name accepts any octave with the root lowest. harmony.pairs["C-G"] = { bpm, p = time Practiced; since 0.22.4 Practiced is kept once reached }, harmony.chains["C>F>G>C"] = { bpm, p, last }, harmony.dirs["C>G"] = newest 16 changes of that direction [on the beat 1|0, change ms, bpm]; harmony.build = { now 1-6, res; res[i].miss = tasks missed in the last round of step i+1, served first in the next one (0.22.4) }. Changes: the click runs at Start, the first right chord sets the start (nearest click), then a chord is due every 2 or 4 beats; tempo since 0.22.4: a counted round with 7 of 8 on the beat goes straight to 60 bpm, half or more off the beat = 10 bpm slower (it added 5 bpm a round before), a new pair or chain starts at 60 once one pair is Practiced; a round with a chord every 4 beats or with the right hand is a warm-up (nothing counted); the calibrated piano delay is taken off every key (0.22.4), a right chord far before the click is early; on the beat = within max(' + E.H_RULES.beat.tolMs + ' ms, ' + Math.round(E.H_RULES.beat.tolShare * 100) + ' % of a beat); change ms = from the last key of the chord before let go to the whole chord down. log entries kind drill: change:C>G = the window of the last 8 changes of that direction (bpm = slowest in it, n, ok = on the beat, ms median), written after every counted round (since 0.22.4 not for a chain round slower than what the window already holds); change:C>F>G>C = one chain round (n 8); land:major:C = a step 5 round; dep: [hint] = a Hint was shown, not counted; dep: [easy] = a warm-up round (0.22.4), not counted. A pair is Practiced when both directions have 7 of their last 8 on the beat at 60 bpm. Task attempts: mode harmony, hs = kind:chord:step, dep always written ([] = independent); Build a chord items build:third, build:fifth, build:octave, build:third-major, build:third-minor, build:triad (rep = build:<what>@<root midi or chord>).' };
  // the twelve skills judged apart (0.34.0): rows of the map per area, how many Introduced / Practiced / Retained
  o.fields = { ...o.fields, rt: 'Rhythm Trainer data for the analysis of rhythm (0.65.0-0.69.0). Song run (progress.log, songs.attempts) fields of a Rhythm run: bpm (the tempo set), keys rows [ms from the run start, midi, velocity, hold ms, EXPECTED beat of the note it matched (song beats), ok 1 / 0] (the real MIDI timestamps and where each press was expected), rt = { v: 1, ck: { bpm, sub, cin } (the click that really ran: tempo, subdivision, count-in bars), st (trainer stage: listen, see, tap, along, guided, alone), err (l = Learning, p = Performance), j: { clk 1 = judged on the click grid, own 1 = on his own tempo grid, on / pl / n = onsets on time / played / written, w m x = wrong, missed, extra notes, hit = [[bar index, beat, ms]] hitches (one slip is one event), st = [[bar, beat, ms]] stops, stab = tempo stability, pace = played / set tempo, bpm = tempo he played at, sync = hands together (ms, left minus right), late = mean offset in beats, behind = ms he stayed behind after a slip, kp = onsets off the click while he stayed behind after a slip (0.70.0: not on time, not another mistake) } }, ts = { s: stage, e: l | p, a: Along hands, v: Along level, h: Alone helps taken off }. data.rt["<piece>:<from>-<to>:<hands>"] = { l: Listen runs, s: See, t: Tap runs, tok: clean Tap runs, last }. data.rtap = the last 60 Tap runs { at, song, from, to, hands, mode (beats, R, L, both), bpm, n (onsets), on (on time), miss, extra, ms (median offset of the taps, + = late), hitches, pass } (pitch is never judged in Tap). data.guide[song].days[day].blocks[] with kind "rhythm" (0.69.0: a Rhythm block of Guided Practice on memorized bars: Listen, Tap, Guided at tempo % / bpm; ok, tries, minutes). cfg.metro (settings) holds the metronome: bpm lives per piece in cfg.song.tempo[piece] (% of the written tempo), cfg.lat the measured delays (0.70.0: cfg.lat.mo = the piano\'s own delay for notes the app plays on it, minus = later).' };
  o.areas = E.areaReport(ST.data);
  o.guide = ST.data.guide || {}; // Guided Learning sittings (0.59.0): per piece days -> blocks { kind, from, to (bars, 0-based, to exclusive), hands, mode, t, end, ok, tries, minutes }
  o.fields = { ...o.fields, kg: 'Keep Going (W1 B) on a Rhythm / Performance run with the Keep going switch: { lost: [{ bar (index, 0 = bar 1), beats (beats until he was back, null = never back) }], back (every loss came back on the first entry point lit), inTime (bars with no lost, missed, early or late note), bars }. Notes inside a loss are not in rhythm one by one: one row { what: "lost" } per bar; errs = counted issues + extra keys outside the losses + one per loss; a run with a loss never passes.' };
  o.fields = { ...o.fields, areas: 'The twelve skills judged apart (0.34.0, Viktor 2026-12-12): per area the map rows (SKILL_AREAS in skills.js), of = rows, I / P / R = rows Introduced / Practiced / Retained. Each row keeps its own state in skills[id]; hinted answers never count.', lessonParts: 'Today lessons since 0.34.0 (lessons[] course 2): blocks in the order cold (first tries of the day = review), tech with sec notes | read | rhythm | hands (Keys, Staff, Rhythm, Hands together), check (first tries without help on what the lesson trained; none in 10 min), piece (the piece lesson). Lengths 10 (quick), 15, 20, 30, 45, 60; minutes per section by length (generator.js SESSION_PARTS: 30 = 3 / 4 / 5 / 5 / 3 / 1 / 9), staff or rhythm far behind the keys get 1-2 minutes of the keys block. calm on a Rhythm block = the piece has new bars today, so the rhythm course repeats learned exercises. Records of 0.19-0.33 (cold / tech / piece / free) read the same.' };
  o.songs = {
    about: 'Song practice, progress schema 2 (0.15.0; progress.v = 2, progress.mig = { from: 1, t, runs replayed, skipped } when it was migrated from v1; the raw v1 string is kept in localStorage piano.songs.v1.bak1). progress.songs[songId].ranges["from-to"] (0-based bars, to exclusive).modes[R|L|B] = runs (finished runs), clean, streak, best streak, errs, avgMs per run, bestTempo (SET tempo % of a clean run in any mode: in Notes the real speed is free, so it is not an achieved tempo; the achieved tempo is r.bestTempo, Rhythm only), ab (runs broken off after a mistake: each is a failed attempt and resets the streaks, since 0.15.0), lg: 1 (counters from before 0.15.0: abandoned runs did not reset streaks, bestTempo included Notes runs), missed (expected midi -> count where it went wrong), n = { streak, best } of Notes mode, r = { runs, clean, streak, best, bestTempo, fast, q, conf } of Rhythm mode. Notes mode (wait mode): the next note waits, only keys are checked, clean = no wrong key. Rhythm mode: no count-in, the first key of the first note starts the line, fixed tempo; every expected note gets a verdict: ok within ' + Math.round(E.TIMING_DEFAULTS.ok * 100) + ' % of a beat (at least ' + E.TIMING_DEFAULTS.okMinMs + ' ms), early or late within ' + Math.round(E.TIMING_DEFAULTS.near * 100) + ' %, else miss; notes of 1 beat or longer released before ' + Math.round(E.TIMING_DEFAULTS.hold * 100) + ' % of their length are short; a key that matches no note is extra, except the right key pressed within one beat after a missed note (that note becomes late) and, in a bar loop, the first notes of the next repeat at the very end of the run (ignored); below 60 bpm the Rhythm click stays on even with the metronome off; with the metronome off the first bar after the first note still clicks (0.14.0). pm (0.13.0, Metronome on piano) = the metronome of the Roland piano clicked instead of the app: it starts at Start, and the first key puts the line on the nearest piano beat, estimated as the moment the on-message was sent + rtt (measured round trip to the piano, ms); snap = ms the line was moved from the first key to that beat (positive = the key came early); the piano has no MIDI clock, so this is an estimate. Ladder per phrase and hand: Notes (settings.song.solid clean runs in a row), Rhythm (same), then for the final hand mode ' + E.FAST_TEMPO + ' % tempo with hints hidden, then one more such run at least ' + E.CONFIRM_GAP / 3600000 + ' h later = solid. Songs modes (0.17.0): log mode notes = Learn, recall = Recall (from memory, no timeline; hint: 1 = a Hint or Listen was used: logged only, counted nowhere), rhythm = Rhythm, perf = Performance (blank, does not wait). Rhythm and Performance start: with the metronome on the click runs from Start and the first note is placed on the nearest click (snap = ms moved, positive = the key came early), with it off the first note starts the line. lat = ms subtracted from every key time (tap calibration settings.lat = { ms, t, spread }, else the audio output latency as a guess). Graded result (Rhythm and Performance): pass, sc = { on (notes on the beat), total, missed, extra, long (notes of 1 beat or longer played), short (released early), tempo steady|rushing|dragging|null, pace (played / set tempo) }; Rhythm pass = at most ' + E.RHYTHM_PASS.maxMiss + ' missed note, at most ' + E.RHYTHM_PASS.maxExtra + ' extra, at least ' + Math.round(E.RHYTHM_PASS.onBeatPass * 100) + ' % on the beat; Performance adds stops (silences of ' + E.PERF_PASS.stopBeats + '+ beat where notes were due: two notes or more, or coming back late) and notes (share of right notes, extra keys count against it); pass = no stops, notes >= ' + E.PERF_PASS.notes + ', on the beat >= ' + Math.round(E.PERF_PASS.onBeat * 100) + ' %. Range counters c = Recall { runs, clean, streak, best, bestTempo }, p = Performance (clean = passed); they leave the Notes / Rhythm ladder alone. progress.songs[songId].bars[bar 0-based][R|L|B][n Learn | c Recall | r Rhythm | p Performance] = { runs, clean (no mistake in that bar), errs, streak, last, rec = last ' + E.BAR_REC + ' results newest last, 1 clean 0 mistake }: per-bar summaries over every finished run and every run broken off after a mistake that reached the bar (a bar left half-played without a mistake is not counted); built from the log on migration, never thinned. progress.log = newest ' + E.MAX_RUNS + ' runs (off: 1 = played in a lesson but not the block\'s song, bars, hands and mode: not counted in the block result; thin: 1 = keys and dev dropped to keep storage under ' + Math.round(E.SONG_BUDGET / 1000) + ' KB, nk = how many keys there were; runs from 2026-12-08 (0.4.0) have no hide / metro flags: false there means unknown): mode notes|rhythm, hide (hints hidden), metro (metronome on), loop (one bar repeated after a mistake), tempo %, bpm, errs, rhythm = issues [{ bar, m, h, what, ms off the beat }], dev = ms off the beat per expected note (null = missed), keys = [ms from the first key (Notes) or from the first beat of the range (Rhythm), midi, velocity 1-127, hold ms (null = held past the end), beat of the expected note, result 1 right / 0 wrong or extra / 2 held over]. ab: 1 = run not finished (restarted, stopped or left), bar = 0-based bar where it stopped, step of steps, errs = mistakes so far (Rhythm since 0.15.0: judged notes so far + extra keys, rhythm = their issues; before: extra keys only). A lesson block counts only runs that match it; its hands / mode / hints / metronome no longer change settings.song (0.15.0). Runs without a mode field are from before 0.5.0 (wait mode with a hold check: rhythm = [{type hold|early, ...}]). MIDI shows notes, timing and velocity only, not hand position or technique.',
    library: allSongs().filter((x) => !x.drill).map((x) => ({ id: x.id, title: x.title, composer: x.composer, bpm: x.bpm, bars: E.bars(x).length, phrases: x.phrases, builtin: !!x.builtin })),
    lib: ST.lib, // the imported songs themselves (0.23.1): this file restores them, as a backup does
    fingers: ST.fp, // the player's own fingering (0.37.0)
    pedal: ST.pe, // his own pedal places per bar (0.89.0)
    pedalAbout: 'Optional pedal practice (0.89.0, localStorage ' + E.PEDAL_KEY + '): s["<song id>|<arrangement hash>"]["<bar index, 0 = bar 1>"] = change | hold | none, his edits over the app\'s places. attempts[].ped = the pedal (CC64) as [ms from the first key, 1 down | 0 up]; attempts[].pd = { n changes judged, ok clean ones, bad: [[beat, long | caught | gap | again, ms]] }, only with pedal practice on, never counted in any status.',
    fingersAbout: 'Personal fingering (0.37.0, localStorage ' + E.FINGERS_KEY + '): s["<song>|<hand R|L>|<arrangement hash>"]["<hand>:<onset in 1/48 beats>:<midi>"] = finger 1-5 the player set on the staff; the written finger stays in the song data (lib / built-in notes f). Right hand keyed by the piece (shared by all left-hand patterns), left hand by the pattern variant id. Display only: MIDI cannot tell which finger played, so fingering is in no statistic, and a change resets nothing.',
    progress: ST.prog,
    next: Object.fromEntries(realSongs().map((x) => [x.id, E.suggestNext(x, ST.prog, th())])),
    // 0.39.0 (W2-D): the full history from the archive and what the app computes from it; songs.rules says how
    archive: { on: arcInfo.state === 'on', state: arcInfo.state, attempts: arcInfo.n, persisted: arcInfo.persisted, migration: ST.prog.m3 || null, schema: ST.prog.sch || 2 },
    ...(sx || {}),
  };
  o.songs.about += ' 0.39.0 (W2-D): progress.sch = 3 = every log entry carries the attempt fields (id, kind, shown, end, gapH, cold, pace, ev, es; see songs.rules.fields); progress.v stays 2 (fields are only added). progress.m3 = what the one-time pass did. songs.attempts = every attempt of the window (songs.attemptsAbout), raw keys from the archive (IndexedDB) where progress.log thinned them; songs.buckets / mastery / trouble / retention / classes are computed from the whole history with songs.rules.';
  // 0.49.0: the attempts go in one compact line each (indent 1 would put every key number on a line of its own: a six-month file of 20 000 attempts grew several times over)
  let text;
  const att = o.songs && Array.isArray(o.songs.attempts) ? o.songs.attempts : null;
  if (att) {
    const lines = att.map((a) => JSON.stringify(a));
    o.songs.attempts = lines.map((_, i) => '@@A' + i + '@@');
    text = JSON.stringify(o, null, 1).replace(/"@@A(\d+)@@"/g, (_, i) => lines[+i]);
    o.songs.attempts = att;
  } else text = JSON.stringify(o, null, 1);
  saveFile(text, 'piano-stats-' + new Date().toISOString().slice(0, 10) + (win === 'all' ? '-all' : '') + '.json', 'Full stats copied');
}

function saveFile(text, name, copied) {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('Saved ' + name);
  } catch (_) { copyText(text).then((ok) => toast(ok ? copied : 'Export failed')); }
}

// Backup as a file (0.39.0): what Copy JSON holds plus every archived attempt (songs.attempts, raw keys included), so a
// Restore on another device brings the whole key history. Too big for the clipboard once the archive grows.
export async function backupFile() {
  let attempts = [];
  try { if (arc) attempts = await arc.all(); } catch (_) { /* the log in songs.progress still goes along */ }
  const ex = S.backupExtra();
  saveFile(E.toBackup(ST.data, { ...ex, songs: { ...ex.songs, attempts } }), 'piano-backup-' + new Date().toISOString().slice(0, 10) + '.json', 'Backup copied');
}

async function arcMerge(list, undo) {
  try {
    const inA = list.map((e) => ({ ...e }));
    E.migrateAttempts({ log: inA }, findSong);
    const res = await arc.put(inA);
    res.addedIds.forEach((id) => arcIds.add(id));
    undo.arcAdded = [...undo.arcAdded, ...res.addedIds];
    arcInfo.n = await arc.count();
    if (S.undo === undo) { S.mergeInfo += ' ' + res.addedIds.length + ' song attempts added to the key history.'; if (S.sheet === 'done') paintSheet(); }
  } catch (_) { if (S.undo === undo) { S.mergeInfo += ' The key history archive could not take the older attempts.'; if (S.sheet === 'done') paintSheet(); } }
}

// Restore from a file (0.39.0): a backup file or a full stats file, read and merged as if pasted.
export function pickRestoreFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.onchange = async () => { const f = inp.files && inp.files[0]; if (!f) return; try { await merge(await f.text()); } catch (_) { toast('That file could not be read'); } };
  inp.click();
}


// Restore (0.23.1): task data, then song progress, imported songs and settings when the backup has them. Undo puts all
// four back.
S.backupExtra = () => ({ songs: { progress: ST.prog, lib: ST.lib, fingers: ST.fp, pedal: ST.pe }, settings: cfg });

const copyOf = (o) => JSON.parse(JSON.stringify(o));

export async function merge(fileText = null) {
  const text = fileText != null ? fileText : $('sheetText').value;
  if (!E.parseBackup(text)) { toast('That is not a Piano backup'); return; }
  await snapshot('before Restore'); // 0.50.3: the last 5 copies stay in the archive; Undo keeps working as before
  const undo = { data: ST.data, prog: copyOf(ST.prog), lib: copyOf(ST.lib), cfg: copyOf(cfg), fp: copyOf(ST.fp), pe: copyOf(ST.pe), arcAdded: [] };
  const m = mergeText(text, undo);
  S.mergeInfo = m.r.added + m.r.updated + ' items added or updated, ' + m.r.kept + ' kept as newer on this device.' + (m.more.length ? ' ' + m.more.join(', ') + '.' : '');
  S.sheet = 'done';
  show(S.screen);
}

// The merge of a Restore, and of a backup pull from another device (S1, backup.js; undo = null there: nothing to
// take back, the pull only adds). Returns null when the text is not a backup.
export function mergeText(text, undo = null, { settings = true } = {}) {
  const inc = E.parseBackup(text);
  if (!inc) return null;
  const ex = E.backupExtras(text) || {};
  // a backup from before 0.63.0: its Nuvole Bianche is the old piece (runs, sittings, left hand memory, tempo)
  const oldNuv = !!ex.progress && !(ex.progress.up >= 3), newNuv = E.songHash(findSong('nuvole-bianche') || { notes: [] });
  if (oldNuv) { E.retireSongData(inc, 'nuvole-bianche', E.RETIRED_NUV); if (ex.settings && ex.settings.song) E.retireSongCfg(ex.settings.song, 'nuvole-bianche', E.RETIRED_NUV); }
  const r = E.mergeData(ST.data, inc);
  if (undo) S.undo = undo;
  ST.data = r.data;
  const more = [];
  let runs = 0;
  const retire = (o) => { if (o && !(o.up >= 2)) E.retireOldShchedryk(o); }; // a backup from before 0.29.0: its Shchedryk runs are of the old arrangement
  retire(ex.progress);
  if (ex.attempts && ex.attempts.length && !(ex.progress && ex.progress.up >= 2)) retire({ songs: {}, log: ex.attempts });
  const keepNew = (e) => !!e && e.arr === newNuv; // an attempt played on the new Nuvole Bianche stays with it
  if (ex.progress && oldNuv) E.retireOldNuvole(ex.progress, Date.now(), keepNew);
  if (ex.attempts && ex.attempts.length) E.retireOldNuvole({ songs: {}, log: ex.attempts }, Date.now(), keepNew); // by arr: any file
  if (ex.progress) {
    const m = E.mergeSongProgress(ST.prog, ex.progress, E.MAX_RUNS); ST.prog = m.prog; for (const sg of Object.values(ST.prog.songs)) if (sg && !sg.bars) sg.bars = {};
    if (arc) E.migrateAttempts(ST.prog, findSong); // 0.39.0: the attempt fields for merged runs of an older backup (the same one-time pass)
    if (undo) undo.arcAdded = E.pendingFor(ST.prog.log, arcIds).map((e) => E.attemptId(e)); // saveProg archives them; Undo takes them back
    saveProg();
    runs = m.runs;
    if (m.songs || m.runs) more.push(m.songs + ' songs updated, ' + m.runs + ' song runs added');
  }
  // 0.39.0: the archive takes the runs of songs.attempts (the full key history of a backup file or a stats file) in the
  // background; Undo takes back what this Restore added to it
  if (ex.attempts && ex.attempts.length) {
    if (arc) arcMerge(ex.attempts, undo || { arcAdded: [] });
    else more.push('older key history skipped: this browser keeps no archive');
  }
  if (ex.lib) { const m = E.mergeLib(ST.lib, ex.lib.filter((x) => E.validSong(x)).map(E.fingerSong)); if (m.added) { ST.lib = m.lib; write(LIB_KEY, ST.lib); more.push(m.added + ' imported songs added'); } }
  if (ex.fingers) { const m = E.mergeFingers(ST.fp, ex.fingers); if (m.added) { ST.fp = m.store; saveFp(); ST.fpRev++; allSongs().forEach(fpOn); if (S.sp) fpOn(S.sp.song); more.push(m.added + ' fingers of yours added'); } }
  if (ex.pedal) { const m = E.mergePedalEdits(ST.pe, ex.pedal); if (m.added) { ST.pe = m.store; savePe(); more.push(m.added + ' pedal places of yours added'); } }
  if (ex.settings && settings) { replaceCfg(E.mergeSettings(cfg, ex.settings)); saveCfg(); more.push('settings restored'); }
  try { E.seedSkills(ST.data, { prog: E.skillProg(ST.prog, planSongs()), songs: planSongs(), now: Date.now(), tzMin: new Date().getTimezoneOffset() }); ST.skSig = ''; } catch (_) { /* the map catches up at the next sync */ }
  saveData();
  return { r, more, runs };
}
