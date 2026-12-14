// Song history export (plan "Learn vs Perform", stage W2-D). Pure: no DOM, no clock (callers pass now and a tz).
//
// songExport(hist, songOf, opts) builds the blocks the stats file adds under `songs`:
//   attempts       every attempt of the chosen window, raw keys included (the archive's copy: never thinned)
//   attemptsAbout  window, counts, where the attempts come from
//   buckets        per piece, per comparable bucket: first 5 / last 5, best 3 in a row, streaks, trends, tempo, days
//   mastery        per piece, per bar and hands: status, attention and reasons, and the attempts that decided it
//   trouble        per piece and hands: trouble bars, beats, seams, together, solved
//   retention      per piece and bucket: the cold set against the sitting before, recovery
//   classes        per piece: counts by error class, Learn and Perform apart
//   rules          MASTERY (every number) and, per field, its unit and how it is computed, so an outside reader can
//                  recompute every number from attempts[].keys with the same rules
// The computed blocks always read the whole history (not only the window), counted attempts only (no Hint / Listen,
// no lesson teaching step, no legacy run): the same numbers the song screen shows.

import { MASTERY, readAttempt, bucketKey, attemptId, songHash } from './attempts.js';
import { readSong, buckets, bucketStats, songStatus, retention, trouble, classCounts, STATUS_NAME, sittings } from './mastery.js';
import { bars } from './song.js';

export const HIST_DAYS = 90; // the default export window: summaries + the last 90 days of raw attempts
const DAY = 86400000;

// Which finished attempts decided a bar's status: the last 5 finished Learn attempts on the bar and the Perform
// attempts on it (newest 6), as ids.
function decidedBy(list, bar, hands) {
  const on = list.filter((a) => a.counted && a.hands === hands && a.bars[bar]);
  const L = on.filter((a) => a.kind === 'learn' && a.done).slice(-MASTERY.consistent.of).map((a) => a.id);
  const P = on.filter((a) => a.kind === 'perform').slice(-6).map((a) => a.id);
  return { learn: L, perform: P };
}

const slim = (A) => ({ id: A.id, t: A.t, problem: A.problem, wrong: A.wrong, retries: A.retries, hes: A.hes, ms: A.ms, pace: A.pace, pass: A.pass, clean: A.clean });

// hist = full history (archive.js historyOf), oldest first. songOf(id) -> the piece or pattern variant (null when it is
// no longer in the app). opts = { since (ms; 0 = everything), now, tz (minutes or function) }.
export function songExport(hist, songOf, opts = {}) {
  const since = opts.since || 0, tz = opts.tz || 0;
  const ids = [...new Set(hist.map((e) => e && e.song).filter(Boolean))];
  const out = { buckets: {}, mastery: {}, trouble: {}, retention: {}, classes: {}, unread: [] };
  for (const id of ids) {
    let song = null;
    try { song = songOf(id); } catch (_) { song = null; }
    if (!song || !Array.isArray(song.notes) || !song.notes.length) { out.unread.push(id); continue; }
    const bl = bars(song);
    let list;
    try { list = readSong(hist, song, { id, barList: bl }); } catch (_) { out.unread.push(id); continue; }
    if (!list.length) continue;
    const B = {}, R = {};
    for (const [k, xs] of buckets(list)) {
      const s = bucketStats(xs, { tz });
      B[k] = { ...s, ids: { first: xs.filter((a) => a.done).slice(0, s.cmp || MASTERY.cmpBig).map((a) => a.id), last: xs.filter((a) => a.done).slice(-(s.cmp || MASTERY.cmpBig)).map((a) => a.id) } };
      const r = retention(xs);
      if (r) R[k] = r;
    }
    out.buckets[id] = B;
    if (Object.keys(R).length) out.retention[id] = R;
    const st = songStatus(list, song, { barList: bl });
    out.mastery[id] = {
      arr: songHash(song),
      bars: st.bars.map((b) => {
        const o = { bar: b.bar };
        for (const h of ['R', 'L', 'B']) {
          const x = b[h];
          if (!x || x.status === 'new') continue;
          o[h] = { status: x.status, name: STATUS_NAME[x.status], attention: x.attention, reasons: x.reasons, learn: x.learn, passes: x.passes, ...(x.at ? { at: x.at } : {}), ...(x.mem ? { mem: 1 } : {}), why: x.why, next: x.next, decided: decidedBy(list, b.bar, h) };
        }
        return o;
      }).filter((o) => o.R || o.L || o.B),
    };
    const T = {};
    for (const h of ['R', 'L', 'B']) {
      if (!list.some((a) => a.hands === h)) continue;
      const t = trouble(list, song, { hands: h, barList: bl, status: st });
      if (t.bars.length || t.seams.length || t.together.length || t.solved.length) T[h] = t;
    }
    if (Object.keys(T).length) out.trouble[id] = T;
    out.classes[id] = { learn: classCounts(list.filter((a) => a.kind === 'learn')), perform: classCounts(list.filter((a) => a.kind === 'perform')) };
  }
  const attempts = hist.filter((e) => e && (e.t || 0) >= since);
  out.attempts = attempts.map((e) => (e.id ? e : { id: attemptId(e), ...e }));
  out.attemptsAbout = {
    window: since ? 'last ' + Math.round(((opts.now || Date.now()) - since) / DAY) + ' days' : 'everything',
    since: since || null, n: attempts.length, total: hist.length,
    oldest: hist.length ? hist[0].t : null, newest: hist.length ? hist[hist.length - 1].t : null,
    withKeys: attempts.filter((e) => Array.isArray(e.keys) && e.keys.length).length,
    thinned: attempts.filter((e) => e.thin && !(e.keys && e.keys.length)).length,
  };
  out.rules = RULES;
  return out;
}

// Recompute the comparable-bucket numbers of an exported file from its attempts alone (used by the tests, and the
// recipe an outside reader follows): read every attempt with its piece, group by bucket, bucketStats.
export function recompute(attempts, songOf, opts = {}) {
  const out = {};
  for (const id of [...new Set(attempts.map((e) => e.song))]) {
    const song = songOf(id);
    if (!song) continue;
    const list = readSong(attempts, song, { id });
    out[id] = {};
    for (const [k, xs] of buckets(list)) out[id][k] = bucketStats(xs, opts);
  }
  return out;
}

// Re-exported for the rules text and tests.
export { bucketKey, readAttempt, sittings };

const M = MASTERY;
// Every field of the blocks above, its unit and how it is computed. Plain text: printed in the export as `rules.fields`.
export const RULES = {
  version: 'W2-D 0.39.0 (plan "Learn vs Perform", approved by Viktor 2026-12-13). Numbers are starting values, not verified on the FP-10.',
  mastery: M,
  fields: {
    'attempts[]': 'One logged song run (progress.log schema 3; see songs.about for the base fields). id = time-random for runs since 0.38.0, time:range:hands for older runs (the merge key). kind learn (the next note waits: mode notes, recall) | perform (timeline does not wait: rhythm, perf, with a graded pass) | legacy (Learn runs of the old Notes screen before 0.17.0 or before this device moved to schema 2, lg: 1; timed runs without a graded pass). shown 1 notes shown (notes, rhythm) | 0 from memory (recall, perf). arr = arrangement hash (FNV-1a over onset, key, hand, length of every note; runs without it were played on the arrangement the app has now). end done|stopped|restarted|left. src free|lesson|check|teach (missing on runs before 0.38.0). gapH = hours since the previous attempt on the same piece, hands and overlapping bars; cold = 1-3 for the first three finished attempts after a gap of ' + M.gap.coldH + ' h or more. pace = real pace as a share of the original tempo (written beats over the time from the first press of the first event to the acceptance of the last). ev = problem events [beat, wrong presses, retries, hesitation ms, classes s slip / o other / a ahead / g graze / e echo]; es = totals { p problem events, w wrong notes, r retries, h hesitations, a ahead, g graze, e echo }. keys = [ms from the first key (Learn) or from the first beat (Perform), midi, velocity, hold ms (null = still down at the end), beat of the expected step, result 1 right / 0 wrong or extra / 2 held over / 3 echo]. pf = Perform measures (perform.js): sync median hand offset ms, syncOut onsets with hands apart, spread median chord spread ms, loose chords, rhyMs median |ms| off the beat, early, late, stab tempo stability 0-1, drift, lenShort, lenSkip (pedal held), prob problem onsets. ped = pedal [ms, 1 down | 0 up]. names = \'hold\' (0.42.0: note letters are shown only while the eye button is held; runs before have no names field = unknown). hints = one row per hold of the eye [ms from the run zero (same zero as keys; negative = before the first key), ms held, bar (0-based), beat in the bar (1-based), step index, expected midis, hands]; [] = no hold in this run, missing = unknown. A hold is a hint, never a wrong key. thin: 1 = raw keys dropped from localStorage (nk = how many); ak: 1 = those keys are in the archive (this file has them when the archive holds the attempt).',
    events: 'Learn attempts only, recomputed from keys (attempts.js learnEvents). An event = one step of the score: a note, or all keys that start together. A press that is not right is echo (the chord just accepted, 2+ of its keys again within ' + M.echoPairMs + ' ms of each other and ' + M.echoMs + ' ms of acceptance: no error), graze (held under ' + M.graze.holdMs + ' ms or velocity under ' + M.graze.vel + ', within ' + M.graze.nearMs + ' ms of a right key of the step, at most ' + M.graze.semis + ' semitones away: no error), ahead (a key of the next step: coordination), slip (1-' + M.slip + ' semitones from a key of the step) or other. Wrong notes = slip + other. Retries = each new try after a wrong key, or after every key of the event was lifted. Hesitation = the gap before the event over ' + M.hes.ratio + ' x the run\'s median gap per written beat and at least ' + M.hes.minMs + ' ms (needs ' + M.hes.minEvents + '+ events). Problem event = wrong note, ahead key or retry. Clean Learn attempt = finished, no problem event, no hesitation. Perform: problem = judged issues (miss, early, late, short), clean = passed.',
    buckets: 'Per piece, per comparable bucket "song|arr|range|hands|kind|shown|band" (band only for perform: set tempo under ' + M.bands.mid + ' % lo, ' + M.bands.mid + '-' + (M.bands.full - 1) + ' % mid, ' + M.bands.full + ' % and more full). Counted attempts only. attempts, completed, abandoned, activeMs (sum of run ms), enough (completed >= ' + M.enough + '), cmp = ' + M.cmpBig + ' (first 5 / last 5, with ' + M.cmpBigNeed + '+ completed) | ' + M.cmpSmall + ' (6-9 completed) | 0 (not enough data); first / last = averages over those attempts { n, problem, wrong, retries, hes, ms, gap (median ms between events) }; best3 = 3 completed in a row with the fewest problem events { at (index among completed), problem, ms }; streak / bestStreak = clean completed attempts in a row (a stopped attempt with a mistake breaks it); trend = per completed attempt problem, ms, gap; tempo = highest set tempo % of a passed Perform attempt, tempoConfirmed = highest tempo reached by ' + M.verify.passes + ' passes at it or above; lastT; days = practice days (local time); ids.first / ids.last = the attempts compared.',
    mastery: 'Per piece (arr = the arrangement read), per bar (0-based) and hands R / L / B: status new | exploring (under ' + M.explore + ' finished Learn) | learning | improving (' + M.improve.min + '+ finished Learn and problem events of the last ' + M.improve.n + ' at most ' + Math.round(M.improve.ratio * 100) + ' % of the first ' + M.improve.n + ' or of the ' + M.improve.n + ' before) | consistent (' + M.consistent.clean + ' of the last ' + M.consistent.of + ' finished Learn clean in the bar, from ' + M.consistent.sittings + '+ sittings; a sitting = no gap over ' + M.sittingMin + ' min) | ready (consistent, and the real pace of the last ' + M.ready.last + ' clean ones at least ' + Math.round(M.ready.pace * 100) + ' % of the original tempo) | verified (' + M.verify.passes + ' Perform passes of the bar in separate attempts at ' + M.verify.full + ' %+ tempo; at ' + M.verify.low + '-' + (M.verify.full - 1) + ' %: at = ' + M.verify.low + ') | retained (verified, and a cold Perform attempt, ' + M.gap.coldH + ' h+ after the one before, passed ' + M.retainH + ' h+ after verification). A Perform attempt passes a bar when it finished with no issue in that bar. attention = flag, reasons worse (last 5 Learn ' + M.attention.worse + 'x worse than the 5 before) | stuck (' + M.attention.stuck + ' finished attempts without improving) | seam (a stop into the bar in ' + M.attention.seamNeed + ' of the last ' + M.attention.seamOf + ' runs that crossed into it) | cold (the last cold attempt failed) | slipped (' + M.attention.dropFails + ' failed Perform in a row after verification) | hands (both hands two stages under each hand alone). decided = ids of the last ' + M.consistent.of + ' finished Learn attempts on the bar and the newest Perform attempts on it. Statuses recommend; nothing is locked.',
    trouble: 'Per piece and hands, from the newest 10 results per bar: bars { bar, problems, of, hes } most trouble first; beats { bar, beat (1-based in the bar), n problem events }; seams { bar entered, stops (hesitation entering it), of (Learn runs that crossed into it) }; together = bars where each hand alone is consistent or better and both hands two stages lower; solved = bars whose first 5 Learn results averaged one problem or more and are now consistent or better.',
    retention: 'Per piece and bucket, the newest sitting against the one before: gapH = real hours between them (not calendar days), cls warm (under ' + M.gap.warmH + ' h) | break | cold (' + M.gap.coldH + ' h+); before = last 5 of the sitting before; coldSet = first ' + M.coldSet + ' of this sitting (cold gap only); now = last 5 of this sitting (more than ' + M.coldSet + ' attempts); recovery = finished attempts this sitting took to reach the level of the sitting before (null = not yet); inSession = first / last of this sitting; between = before / now. Each side { n, problem, wrong, retries, hes, ms, gap }. Nothing here says why a number changed.',
    classes: 'Per piece, Learn and Perform apart: sums over counted attempts of wrong, problem, retries, hes, missed, extra, timing, coord (ahead keys in Learn, onsets with hands apart in Perform), echo, graze, short, stops.',
    archive: 'Raw attempts are kept in the browser\'s IndexedDB (database ' + 'piano.archive, store attempts) on this device; localStorage keeps the summaries and the newest runs (progress.log). When the browser has no IndexedDB the app keeps only progress.log (newest runs, raw keys thinned past the storage budget), as before 0.39.0.',
  },
};
