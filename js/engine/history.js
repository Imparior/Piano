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
import { readSong, buckets, bucketStats, songStatus, retention, trouble, classCounts, transitions, STATUS_NAME, sittings } from './mastery.js';
import { bars, steps as songSteps } from './song.js';
import { mapExport } from './guidemap.js';
import { flowSong, flowTransitions } from './flowstats.js';

export const HIST_DAYS = 90; // the default export window: summaries + the last 90 days of raw attempts
const DAY = 86400000;

// Which finished attempts decided a bar's status: the last 5 finished Learn attempts on the bar and the Perform
// attempts on it (newest 6), as ids.
function decidedBy(list, bar, hands) {
  const on = list.filter((a) => a.counted && a.hands === hands && a.bars[bar]);
  const L = on.filter((a) => a.kind === 'learn' && a.done).slice(-MASTERY.consistent.of).map((a) => a.id);
  const P = on.filter((a) => a.kind === 'perform').slice(-6).map((a) => a.id);
  const T = on.filter((a) => !a.empty && (a.kind === 'learn' || (a.done && !a.bars[bar].p))).slice(-MASTERY.trips.of).map((a) => a.id); // the last times through it (reason trips)
  return { learn: L, perform: P, last: T };
}

const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
const rb = (b) => Math.round(b * 48) / 48;

// 0.49.0 (G): the derived fields of one read attempt, added to its exported copy. The stored fields stay as they were.
function derived(A, e, sit) {
  const d = { sit, stage: A.stage, stageInferred: A.stageInferred, names: A.names, depth: A.depth, steps: A.steps, reached: A.reached, empty: A.empty };
  if (A.end) d.endRead = A.end;
  if (A.win) d.win = A.win;
  if (A.join) d.join = A.join;
  if (e.drill) d.drill = e.drill;
  if (A.hintN || A.names !== 'unknown') { d.hintN = A.hintN; d.hintMs = A.hintMs; }
  if (A.events && Array.isArray(e.keys)) {
    // played keys of each step, by the step beat in the key row
    const by = new Map();
    for (const k of e.keys) if (Array.isArray(k) && k[4] != null) { const b = rb(k[4]); if (!by.has(b)) by.set(b, []); by.get(b).push([k[1], k[5], k[3], k[0]]); }
    d.ev2 = A.events.map((x) => [x.beat, x.bar, x.ids, (by.get(x.beat) || []).sort((a, b) => a[3] - b[3]).map((q) => [q[0], q[1], q[2]]), x.prep, x.spread, x.retries, x.wrong, x.hes || 0]);
  }
  return d;
}
const EV_COLS = ['beat', 'bar', 'expected midis', 'played [midi, result 1 right | 0 wrong | 2 held over | 3 echo, hold ms or null]', 'prepMs', 'spreadMs', 'retries', 'wrong', 'hesMs'];

// sitting to sitting, per comparable bucket: one row per sitting that played it
function sessionRows(list, sit) {
  const m = new Map();
  list.forEach((a, i) => {
    if (!m.has(a.bucket)) m.set(a.bucket, new Map());
    const g = m.get(a.bucket);
    if (!g.has(sit[i])) g.set(sit[i], []);
    g.get(sit[i]).push(a);
  });
  const out = {};
  for (const [k, g] of m) {
    let prevEnd = null;
    out[k] = [...g].map(([s, xs]) => {
      const dn = xs.filter((a) => a.done), avg = (f) => (xs.length ? r1(xs.reduce((q, a) => q + (f(a) || 0), 0) / xs.length) : null);
      const row = {
        sit: s, from: xs[0].t, to: xs[xs.length - 1].t + (xs[xs.length - 1].ms || 0), n: xs.length, done: dn.length,
        gapH: prevEnd == null ? null : r1((xs[0].t - prevEnd) / 3600000),
        problem: dn.length ? r1(dn.reduce((q, a) => q + a.problem, 0) / dn.length) : null,
        ms: dn.length ? Math.round(dn.reduce((q, a) => q + a.ms, 0) / dn.length) : null,
        depthMax: xs.reduce((q, a) => Math.max(q, a.depth || 0), 0), clean: xs.filter((a) => a.clean).length,
        hints: avg((a) => a.hintN), stages: [...new Set(xs.map((a) => a.stage))],
      };
      prevEnd = row.to;
      return row;
    });
  }
  return out;
}

// The written score of a piece: every step of the arrangement, so an outside reader needs no app code.
function scoreOf(song, bl) {
  const st = songSteps(song.notes);
  const barOf = (t) => { for (let i = bl.length - 1; i >= 0; i--) if (t >= bl[i].t - 1e-6) return i; return 0; };
  return {
    arr: songHash(song), bpm: song.bpm || null, bars: bl.length, sig: bl.length ? bl[0].num + '/' + bl[0].den : null,
    cols: ['beat (quarter = 1, absolute)', 'bar (0-based)', 'beat in bar (1-based)', 'hand R|L', 'midis', 'length in beats (longest note)'],
    steps: st.map((x) => { const b = barOf(x.t); return [rb(x.t), b, Math.round((x.t - bl[b].t) * 1000) / 1000 + 1, [...new Set(x.notes.map((n) => n.h))].join(''), x.ids, Math.max(...x.notes.map((n) => n.d))]; }),
  };
}

const slim = (A) => ({ id: A.id, t: A.t, problem: A.problem, wrong: A.wrong, retries: A.retries, hes: A.hes, ms: A.ms, pace: A.pace, pass: A.pass, clean: A.clean });

// hist = full history (archive.js historyOf), oldest first. songOf(id) -> the piece or pattern variant (null when it is
// no longer in the app). opts = { since (ms; 0 = everything), now, tz (minutes or function) }.
export function songExport(hist, songOf, opts = {}) {
  const since = opts.since || 0, tz = opts.tz || 0;
  const ids = [...new Set(hist.map((e) => e && e.song).filter(Boolean))];
  const out = { buckets: {}, map: {}, mastery: {}, trouble: {}, retention: {}, classes: {}, transitions: {}, sessions: {}, scores: {}, unread: [] };
  // one sitting id across every piece: no gap over MASTERY.sittingMin minutes between attempts (any piece)
  const lite = hist.filter((e) => e && e.t).map((e) => ({ t: e.t, ms: e.ms || 0, id: attemptId(e) })).sort((a, b) => a.t - b.t);
  const gs = sittings(lite), gsit = new Map(lite.map((a, i) => [a.id, gs[i]]));
  const dmap = new Map(); // attempt id -> derived fields (0.49.0)
  for (const id of ids) {
    let song = null;
    try { song = songOf(id); } catch (_) { song = null; }
    if (!song || !Array.isArray(song.notes) || !song.notes.length) { out.unread.push(id); continue; }
    const bl = bars(song);
    let list, all;
    try { all = readSong(hist, song, { id, barList: bl, all: true }); list = all.filter((a) => a.counted); } catch (_) { out.unread.push(id); continue; }
    if (!all.length) continue;
    try {
      const sit = all.map((a) => gsit.get(a.id) ?? null);
      const src = new Map(hist.filter((e) => e && e.song === id).map((e) => [attemptId(e), e]));
      all.forEach((a, i) => { const e = src.get(a.id); if (e) dmap.set(a.id, derived(a, e, sit[i])); });
      if (list.length) out.sessions[id] = sessionRows(list, list.map((a) => gsit.get(a.id) ?? null));
      out.scores[id] = scoreOf(song, bl);
      const TR = {};
      for (const h of ['R', 'L', 'B']) { if (!list.some((a) => a.hands === h && a.kind === 'learn')) continue; const t = transitions(list, song, { hands: h, barList: bl }); if (t.length) TR[h] = t; }
      if (Object.keys(TR).length) out.transitions[id] = TR;
    } catch (_) { /* the derived blocks are extras: the rest of the export stands */ }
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
    try { out.map[id] = mapExport(list, song, { barList: bl, log: hist, tz: typeof tz === 'function' ? tz(opts.now || 0) : tz, arr: songHash(song) }); } catch (_) { /* extra block */ }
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
  // 0.79.0: the timing summary of every piece (opts.flow = the Flow records, flowstats.js flowRec), over the whole history
  if (opts.flow) out.flow = { pieces: flowSong(opts.flow, { tzMin: typeof tz === 'function' ? tz(opts.now || 0) : tz }), lines: flowTransitions(opts.flow, { tzMin: typeof tz === 'function' ? tz(opts.now || 0) : tz }) };
  const attempts = hist.filter((e) => e && (e.t || 0) >= since);
  out.attempts = attempts.map((e) => {
    const x = e.id ? e : { id: attemptId(e), ...e };
    let d = dmap.get(x.id);
    if (!d) { try { d = derived(readAttempt(e, {}), e, gsit.get(x.id) ?? null); } catch (_) { d = null; } } // a piece the app no longer has: read from the keys alone
    return d ? { ...d, ...x, ...(x.stage ? {} : { stage: d.stage }) } : x; // a stored field always wins over a derived one
  });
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
  version: 'W2-D 0.39.0 (plan "Learn vs Perform", approved by Viktor 2026-12-13); progression fields 0.49.0 (practice upgrade, approved 2026-12-13, thread G). Numbers are starting values, not verified on the FP-10. Files exported before 0.49.0 lack the derived fields below: read them with the same rules (stage inferred, names unknown); Restore accepts both.',
  mastery: M,
  fields: {
    'attempts[] derived (0.49.0)': 'Added to every exported attempt next to the stored fields (a stored field is never changed): sit = sitting id, one across all pieces (no gap over ' + M.sittingMin + ' min between attempts of any piece; null when the attempt has no time); stage explore | practice | perform with stageInferred true when the run stored none (runs of a bucket before its first finished run = explore, later Learn runs = practice, timed runs = perform); explore never counts for level, status or streak; names hold | unknown (letters shown only while the eye was held; unknown = not recorded); hintN / hintMs = eye holds and total ms held (written when the run recorded its eye state); steps = steps of the range and hands (hands and window as played); reached = steps accepted (finished run = steps); depth = reached / steps 0-1; empty = stopped at 0-1 steps with no wrong key in under 3 s (counts nowhere); endRead = how it ended (done | stopped | restarted | left | switched); win = [beatFrom, beatTo) absolute beats when the range was narrower than whole bars (stored win); join = appL | appR when the app sounded that hand (stored join); drill = { kind: \'seam\', back } for a trouble spot drill (stored drill). Old runs: missing = unknown or inferred, never rewritten.',
    'attempts[].ev2': 'Learn attempts with raw keys: one row per step of the score, columns ' + EV_COLS.join(' | ') + '. expected = the midis written for the step; played = every key pressed for it in time order [midi, result, hold ms]; prepMs = ms from the previous step\'s acceptance to the first press of this step (null for the first step or after a gap in the steps); spreadMs = first to last right key of a multi-key step; retries, wrong as in events; hesMs = hesitation over the run\'s own pace (0 = none). Pause and spread are never merged.',
    transitions: 'Per piece, per hands R | L | B (Learn, counted attempts, eye-held steps flagged): the pause before each step over the attempts. Row { hands, at (beat), prev (previous step beat), bar (0-based), beat (1-based in the bar), seam (first step of its bar), beats (written beats between the two steps), n, first, latest (prepMs), pct (latest vs first, negative = shorter), series (last ' + M.prog.window + ': { t, id, ms, h 1 = eye held then }) }.',
    window: 'In every bucket (buckets[piece][bucket].window): the last ' + M.prog.window + ' attempts, oldest first, { id, t, done, stage, depth, reached, steps, problem, ms, hints (null = names unknown), end, empty, stopErr, firstErr, clean }; also depth, completion, firstErr, row, snapshots, nextDayFirst, backToBest, afterSwitch, hints, gates (need / have per sample gate) in the same bucket object. A number below its gate is not drawn by the app and is not a finding.',
    sessions: 'Per piece, per bucket: one row per sitting that played it, oldest first: { sit (same ids as attempts[].sit), from, to (ms), n attempts, done finished, gapH since the bucket was last played, problem (mean per finished), ms (mean per finished), depthMax, clean, hints (eye holds per attempt), stages }. Counted attempts only.',
    scores: 'Per piece (the arrangement the app has now, arr = hash): the written steps, so attempts[].keys can be read without app code. cols = beat (quarter = 1, absolute) | bar (0-based) | beat in bar (1-based) | hand (R, L or RL) | midis | length (longest note, beats). bpm = the written tempo, sig = the first time signature. Pieces the app no longer holds are listed under unread.',
    'attempts[].fl': 'Flow tag of the try (0.79.0, engine flow.js), written when it was stored; c = bg (read after a normal run) | free | guided | trainer. bpm = own tempo; no notes right, rh rhythm, co no stopping, sy hands together (0..1, null = not judged); sm = left minus right ms; dr = tempo of the last third against the first; cf confidence 2 good | 1 fair | 0 low; ln = [bar lines crossed without a pause, judged]; h = halts [beat, extra ms, 1 pause | 2 stop | 3 with a wrong key], at most 24, largest first. Older tries have none: nothing is rewritten, the summary under songs.flow reads them from their keys. ctx = wait | on: the app waited for the right key, or went on. ped is also stored for Learn and Recall (ms from the first key, negative = before it).',
    'attempts[].clk': 'Guided Flow only (0.83.0): the click he played to, { points: [[beat, ms from the first key]] (two points = one steady tempo; an adaptive click, 0.84.0, has one at each change), lat: ms of click delay, set: the tempo he set, bpm }.',
    flow: 'songs.flow (0.79.0), computed from the raw keys of every try of the history with confidence fair or better (a narrow window try: with 75 % of its notes), per piece, arrangement and hands. pieces = { runs, since, rhythm (median of the last tries, 0..1), stableBars (where the stable tempo was played), tempo (median own bpm of the last 10), longest (bars in a row without a pause), stableTempo (the third highest tempo of runs with rhythm 90 %+ and no pause), cleanRow (latest runs without a pause), retention (first run after 24 h or more: gapH, co, rh, bpm), bars [{ bar, tries, rhythm, pauses } over the last 8 tries] }. lines = one per bar line and notes | memory (mem 1): from, to (bar numbers), tries, days, best (smallest |extra ms|), median (extra ms of the last 8), firstToday (first try of the latest day), lastClean, cleanShare, cleanRow, weak (a pause in 3+ of the last 5 and median extra of them at least 35 % of a beat), smooth (last 3 without a pause), context (also inside a run of 4+ bars), stable (smooth on 2 days), score (median extra x share of pauses), bands (own tempo under 60 % | under 85 % | the rest of the written tempo).',
    'attempts[]': 'One logged song run (progress.log schema 3; see songs.about for the base fields). id = time-random for runs since 0.38.0, time:range:hands for older runs (the merge key). kind learn (the next note waits: mode notes, recall) | perform (timeline does not wait: rhythm, perf, with a graded pass) | legacy (Learn runs of the old Notes screen before 0.17.0 or before this device moved to schema 2, lg: 1; timed runs without a graded pass). shown 1 notes shown (notes, rhythm) | 0 from memory (recall, perf). arr = arrangement hash (FNV-1a over onset, key, hand, length of every note; runs without it were played on the arrangement the app has now). end done|stopped|restarted|left. src free|lesson|check|teach (missing on runs before 0.38.0). gapH = hours since the previous attempt on the same piece, hands and overlapping bars; cold = 1-3 for the first three finished attempts after a gap of ' + M.gap.coldH + ' h or more. pace = real pace as a share of the original tempo (written beats over the time from the first press of the first event to the acceptance of the last). ev = problem events [beat, wrong presses, retries, hesitation ms, classes s slip / o other / a ahead / g graze / e echo]; es = totals { p problem events, w wrong notes, r retries, h hesitations, a ahead, g graze, e echo }. keys = [ms from the first key (Learn) or from the first beat (Perform), midi, velocity, hold ms (null = still down at the end), beat of the expected step, result 1 right / 0 wrong or extra / 2 held over / 3 echo]. pf = Perform measures (perform.js): sync median hand offset ms, syncOut onsets with hands apart, spread median chord spread ms, loose chords, rhyMs median |ms| off the beat, early, late, stab tempo stability 0-1, drift, lenShort, lenSkip (pedal held), prob problem onsets. ped = pedal [ms, 1 down | 0 up]. names = \'hold\' (0.44.0: note letters are shown only while the eye button is held; runs before have no names field = unknown). hints = one row per hold of the eye [ms from the run zero (same zero as keys; negative = before the first key), ms held, bar (0-based), beat in the bar (1-based), step index, expected midis, hands]; [] = no hold in this run, missing = unknown. A hold is a hint, never a wrong key. thin: 1 = raw keys dropped from localStorage (nk = how many); ak: 1 = those keys are in the archive (this file has them when the archive holds the attempt).',
    events: 'Learn attempts only, recomputed from keys (attempts.js learnEvents). An event = one step of the score: a note, or all keys that start together. A press that is not right is echo (the chord just accepted, 2+ of its keys again within ' + M.echoPairMs + ' ms of each other and ' + M.echoMs + ' ms of acceptance: no error), graze (held under ' + M.graze.holdMs + ' ms or velocity under ' + M.graze.vel + ', within ' + M.graze.nearMs + ' ms of a right key of the step, at most ' + M.graze.semis + ' semitones away: no error), ahead (a key of the next step: coordination), slip (1-' + M.slip + ' semitones from a key of the step) or other. Wrong notes = slip + other. Retries = each new try after a wrong key, or after every key of the event was lifted. Hesitation = the gap before the event over ' + M.hes.ratio + ' x the run\'s median gap per written beat and at least ' + M.hes.minMs + ' ms (needs ' + M.hes.minEvents + '+ events). Problem event = wrong note, ahead key or retry. Clean Learn attempt = finished, no problem event, no hesitation. Perform: problem = judged issues (miss, early, late, short), clean = passed.',
    buckets: 'Per piece, per comparable bucket "song|arr|range|hands|kind|shown|band" (band only for perform: set tempo under ' + M.bands.mid + ' % lo, ' + M.bands.mid + '-' + (M.bands.full - 1) + ' % mid, ' + M.bands.full + ' % and more full). Counted attempts only. attempts, completed, abandoned, activeMs (sum of run ms), enough (completed >= ' + M.enough + '), cmp = ' + M.cmpBig + ' (first 5 / last 5, with ' + M.cmpBigNeed + '+ completed) | ' + M.cmpSmall + ' (6-9 completed) | 0 (not enough data); first / last = averages over those attempts { n, problem, wrong, retries, hes, ms, gap (median ms between events) }; best3 = 3 completed in a row with the fewest problem events { at (index among completed), problem, ms }; streak / bestStreak = clean completed attempts in a row (a stopped attempt with a mistake breaks it); trend = per completed attempt problem, ms, gap; tempo = highest set tempo % of a passed Perform attempt, tempoConfirmed = highest tempo reached by ' + M.verify.passes + ' passes at it or above; lastT; days = practice days (local time); ids.first / ids.last = the attempts compared.',
    map: 'Per piece (0.59.0, Guided Learning piece map): the shown statuses over the stored ones. bars = one row per bar and hands { bar (0-based), hands R | L | B, shown (not-started, learning, notes, memorized, connected, rhythm, ready = Not started, Learning, Notes learned, Memorized, Connected, Rhythm stable, Performance ready), notes, steadiness, rhythm, memory (the four plain measures, 0..1 = share of the last tries that were clean, null = not enough tries yet), seamIn / seamOut (new, open = he stops there, joining, connected, settled; null at the ends), tempo (the passing tempo, %) }. phrases = the same for a phrase (its weakest bar, inner seams only) plus open (bars he stops before) and advice (the one sentence the app shows). The data.guide days (blocks of each sitting) are under guide in the file root.',
    mastery: 'Per piece (arr = the arrangement read), per bar (0-based) and hands R / L / B: status new | exploring (under ' + M.explore + ' finished Learn) | learning | improving (' + M.improve.min + '+ finished Learn and problem events of the last ' + M.improve.n + ' at most ' + Math.round(M.improve.ratio * 100) + ' % of the first ' + M.improve.n + ' or of the ' + M.improve.n + ' before) | consistent (' + M.consistent.clean + ' of the last ' + M.consistent.of + ' finished Learn clean in the bar, the letters not opened in it, from ' + M.consistent.sittings + '+ sittings; a sitting = no gap over ' + M.sittingMin + ' min) | ready (consistent, and the real pace of the last ' + M.ready.last + ' clean ones at least ' + Math.round(M.ready.pace * 100) + ' % of the original tempo) | verified (' + M.verify.passes + ' Perform passes of the bar in separate attempts at ' + M.verify.full + ' %+ tempo; at ' + M.verify.low + '-' + (M.verify.full - 1) + ' %: at = ' + M.verify.low + ') | retained (verified, and a cold Perform attempt, ' + M.gap.coldH + ' h+ after the one before, passed ' + M.retainH + ' h+ after verification). Never consistent or better when ' + M.trips.bad + ' of the last ' + M.trips.of + ' times through the bar had a stop or a wrong key (broken-off and first tries count here, a Perform pass is a good one): improving, reason trips. A Perform attempt passes a bar when it finished with no issue in that bar. attention = flag, reasons worse (last 5 Learn ' + M.attention.worse + 'x worse than the 5 before) | stuck (' + M.attention.stuck + ' finished attempts without improving) | seam (a stop into the bar in ' + M.attention.seamNeed + ' of the last ' + M.attention.seamOf + ' runs that crossed into it) | cold (the last cold attempt failed) | slipped (' + M.attention.dropFails + ' failed Perform in a row after verification) | trips (see above) | hands (both hands two stages under each hand alone). decided = ids of the last ' + M.consistent.of + ' finished Learn attempts on the bar and the newest Perform attempts on it, last = the last ' + M.trips.of + ' times through it. Statuses recommend; nothing is locked.',
    trouble: 'Per piece and hands, from the newest 10 results per bar: bars { bar, problems, of, hes } most trouble first; beats { bar, beat (1-based in the bar), n problem events }; seams { bar entered, stops (hesitation entering it), of (Learn runs that crossed into it) }; together = bars where each hand alone is consistent or better and both hands two stages lower; solved = bars whose first 5 Learn results averaged one problem or more and are now consistent or better.',
    retention: 'Per piece and bucket, the newest sitting against the one before: gapH = real hours between them (not calendar days), cls warm (under ' + M.gap.warmH + ' h) | break | cold (' + M.gap.coldH + ' h+); before = last 5 of the sitting before; coldSet = first ' + M.coldSet + ' of this sitting (cold gap only); now = last 5 of this sitting (more than ' + M.coldSet + ' attempts); recovery = finished attempts this sitting took to reach the level of the sitting before (null = not yet); inSession = first / last of this sitting; between = before / now. Each side { n, problem, wrong, retries, hes, ms, gap }. Nothing here says why a number changed.',
    classes: 'Per piece, Learn and Perform apart: sums over counted attempts of wrong, problem, retries, hes, missed, extra, timing, coord (ahead keys in Learn, onsets with hands apart in Perform), echo, graze, short, stops.',
    archive: 'Raw attempts are kept in the browser\'s IndexedDB (database ' + 'piano.archive, store attempts) on this device; localStorage keeps the summaries and the newest runs (progress.log). When the browser has no IndexedDB the app keeps only progress.log (newest runs, raw keys thinned past the storage budget), as before 0.39.0.',
  },
};
