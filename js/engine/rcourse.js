// Rhythm course as lessons (0.41.0; Viktor 2026-12-13 11:12 AM ET, "Да, как в макете": plan of the thread "Research how
// to teach rhythm intuitively", doc https://claude.ai/artifact/G7o8o6PAyxakxJCTbZryvY + its mockup). It replaces the
// exercise ladder of 0.32.0 (echo, moving lane, click only at ±150/±100/±75/±50 ms).
//
// Every school goes sound → echo → notation → reading → without help. So the course is a list of themes (units: quarter
// notes, half notes, whole notes, rests, 3/4 and the dotted half, eighths, the Shchedryk motif and its real notes, mixed
// reading). Each theme is 3-4 one-bar patterns written as real rhythm notes with the count under each note, played in
// five short steps:
//   hear  the app plays two bars, the lit count digit jumps with each click; nothing is judged
//   which the app plays one bar, tap the picture you heard (3 right in a row)
//   echo  the app plays a bar, you play it back in the next one (A A B B)
//   read  4 bars from the notes with the click and the lit count
//   alone the same without the lit count = learned, the next theme opens
// "Keep the count" (the click stops for bars 3-4 of 6) is its own run of a learned theme, not a step of every pattern.
// Pass rule as before: ≥ 85 % on time, at most 1 missed / extra / short. 2 failed runs in a row = one step back, never
// below echo. On time = −150 … +90 ms (novices land ~50 ms early, Bluetooth MIDI adds jitter), capped at 30 % of the
// shortest gap. Start 80 bpm; +10 after 2 clean alone runs up to the theme's target (100, eighths 90, Shchedryk 84);
// on a learned theme 2 failed alone runs = −10 (floor 70).
// Pure: no DOM, no clock. Times are ms from beat 1 of bar 1 (callers convert from the audio clock and take off the
// calibrated delay before they get here).
//
//   data.rc = { v: 2, u: { [unit]: { at (index of the step to do next in rcSteps(unit); = length: all done), bpm, n
//               (judged runs), pass, fail (failed runs in a row), up / down (alone passes / fails in a row, tempo),
//               wr (right picks in a row, which), done { [step]: t }, learned (t), t, last { step, pass, hit, total,
//               mad, bias } } }, ex (0.32.0 ladder records, kept for history and Restore), seeded, intro }
//   log entry per judged run: { t, kind: 'drill', key: 'pat:rc.<unit>', mode: 'rcourse', bpm, n, ok, tags, pass, miss,
//               extra, short, step (echo|read|alone|keep), md (e|r|a|d), tol (late ms), tolE (early ms), mad, bias, sd,
//               dev [ms|null per note], xt [ms of extra keys], lat, dep (echo: teach, read: hint), check }
//   The key starts with "pat:" so the skill map reads it as a rhythm run of these tags (skills.js type 'pattern').

import { bars as songBars } from './song.js';

export const RC = { EARLY: 150, LATE: 90, CAP: 0.3, PASS: 0.85, MAX_MISS: 1, MAX_EXTRA: 1, MAX_SHORT: 1, START: 80, UP: 10, FLOOR: 70, MAX: 100,
  UP_AFTER: 2, DOWN_AFTER: 2, BACK_AFTER: 2, BARS: 4, DROP_BARS: 6, QUIET: [2, 3], HOLD: 0.75, HOLD_MIN: 2, WHICH_N: 3, SIDE_MS: 80 };

// The steps. lit = the count digit under the notes lights with each click; dep = how the skill map counts the run.
export const RC_STEP = {
  hear: { name: 'Hear', title: 'Hear it', lit: true },
  which: { name: 'Which', title: 'Which one did you hear?' },
  echo: { name: 'Repeat', title: 'Repeat after the app', lit: true, md: 'e', dep: ['teach'] },
  read: { name: 'Read', title: 'Play from the notes', lit: true, md: 'r', dep: ['hint'] },
  alone: { name: 'Alone', title: 'Play from the notes, count yourself', md: 'a', dep: [] },
  keep: { name: 'Keep the count', title: 'Keep the count', md: 'd', dep: [] },
  listen: { name: 'Listen', title: 'Listen first', lit: true },
};
export const RC_JUDGED = ['echo', 'read', 'alone', 'keep'];

// One-bar patterns: [start, length] in beats, a third item 1 = a rest. say = the picture's name in words.
const N = (t, d = 1) => [t, d], R = (t, d = 1) => [t, d, 1];
const E8 = (t) => [N(t, 0.5), N(t + 0.5, 0.5)];
export const RC_PATS = {
  q4: { sig: 4, bar: [N(0), N(1), N(2), N(3)], say: 'four quarter notes' },
  h2: { sig: 4, bar: [N(0, 2), N(2, 2)], say: 'two half notes' },
  hqq: { sig: 4, bar: [N(0, 2), N(2), N(3)], say: 'half, quarter, quarter' },
  qqh: { sig: 4, bar: [N(0), N(1), N(2, 2)], say: 'quarter, quarter, half' },
  w: { sig: 4, bar: [N(0, 4)], say: 'one whole note' },
  r24: { sig: 4, bar: [N(0), R(1), N(2), R(3)], say: 'rests on 2 and 4' },
  r4: { sig: 4, bar: [N(0), N(1), N(2), R(3)], say: 'three quarters, rest on 4' },
  hr: { sig: 4, bar: [N(0, 2), N(2), R(3)], say: 'half, quarter, rest' },
  e8: { sig: 4, bar: [...E8(0), ...E8(1), ...E8(2), ...E8(3)], say: 'eight eighth notes' },
  qe: { sig: 4, bar: [N(0), ...E8(1), N(2), ...E8(3)], say: 'quarter, two eighths, twice' },
  qqeq: { sig: 4, bar: [N(0), N(1), ...E8(2), N(3)], say: 'quarter, quarter, two eighths, quarter' },
  qer: { sig: 4, bar: [N(0), ...E8(1), R(2), N(3)], say: 'quarter, two eighths, rest, quarter' },
  q3: { sig: 3, bar: [N(0), N(1), N(2)], say: 'three quarter notes' },
  dh: { sig: 3, bar: [N(0, 3)], say: 'one dotted half' },
  hq: { sig: 3, bar: [N(0, 2), N(2)], say: 'half, quarter' },
  e3: { sig: 3, bar: [...E8(0), ...E8(1), ...E8(2)], say: 'six eighth notes' },
  shm: { sig: 3, bar: [N(0), ...E8(1), N(2)], say: 'quarter, two eighths, quarter' },
  shb: { sig: 3, bar: [N(0), ...E8(1), ...E8(2)], say: 'quarter, four eighths' },
};

// The themes in course order. hear / echo / read = pattern ids of those runs (echo: the app plays each, you repeat it);
// which = pairs to tell apart by ear; key = the real notes of a piece instead of patterns (one key = any key).
// old = 0.32.0 exercises it replaces (migration). tip = what the theme's notes mean, said when you hear it.
export const RC_UNITS = [
  { id: 'quarters', title: 'Beat and quarter notes', meta: '4/4 · 1 2 3 4', sig: 4, hear: ['q4', 'q4'], echo: ['q4', 'q4'], read: ['q4', 'q4', 'q4', 'q4'], count: 2,
    tags: ['pulse', 'quarters', '4/4'], old: ['pulse', 'q44'], tip: 'A quarter note lasts 1 count: one press with each click. Beat 1 is the loud click.' },
  { id: 'halves', title: 'Half notes', meta: '1 – 2 · hold through the second count', sig: 4, hear: ['h2', 'hqq'], which: [['q4', 'h2'], ['hqq', 'qqh'], ['h2', 'hqq']], echo: ['h2', 'hqq'], read: ['h2', 'hqq', 'qqh', 'h2'],
    tags: ['quarters', '4/4'], old: ['halves', 'halfq'], tip: 'A half note lasts 2 counts: it sounds through the second count.' },
  { id: 'wholes', title: 'Whole notes', meta: '1 – 2 – 3 – 4', sig: 4, hear: ['w', 'h2'], which: [['w', 'h2'], ['w', 'q4'], ['h2', 'qqh']], echo: ['w', 'qqh'], read: ['w', 'h2', 'qqh', 'w'],
    tags: ['long', '4/4'], old: ['wholes'], tip: 'A whole note lasts 4 counts: press on 1, hold through 2, 3 and 4.' },
  { id: 'rests', title: 'Rests', meta: 'count it, do not play it', sig: 4, hear: ['r24', 'r4'], which: [['q4', 'r24'], ['r24', 'r4'], ['r4', 'hr']], echo: ['r24', 'r4'], read: ['r24', 'r4', 'hr', 'q4'],
    tags: ['rests', '4/4'], old: ['rests'], tip: 'A rest is counted, not played: its count, in brackets, stays silent.' },
  { id: 'w34', title: '3/4 and dotted half', meta: '1 – 2 – 3 · Shchedryk left hand', sig: 3, hear: ['q3', 'dh'], which: [['q3', 'dh'], ['dh', 'hq'], ['q3', 'hq']], echo: ['q3', 'dh'], read: ['q3', 'hq', 'dh', 'q3'],
    tags: ['3/4', 'long'], old: ['w34', 'w34h'], tip: '3/4 = three counts in a bar. A dotted half lasts all three: 1 – 2 – 3.' },
  { id: 'eighths', title: 'Eighth notes', meta: '1 & 2 &', sig: 4, hear: ['qe', 'e8'], which: [['q4', 'e8'], ['qe', 'qqeq'], ['e8', 'qe']], echo: ['qe', 'qqeq'], read: ['qe', 'qqeq', 'e8', 'qer'],
    tags: ['eighths', 'quarters'], old: ['eighths', 'qe', 'rests2', 'w34e'], max: 90, tip: 'Two eighth notes share one count: 1 & 2 &. The & is exactly halfway between two clicks.' },
  { id: 'shch', title: 'Shchedryk motif', meta: 'quarter, two eighths, quarter', sig: 3, hear: ['shm', 'shm'], which: [['shm', 'q3'], ['shm', 'shb'], ['shm', 'e3']], echo: ['shm', 'shb'], read: ['shm', 'shm', 'shb', 'shm'],
    tags: ['shch', '3/4', 'eighths'], old: ['sh-motif', 'sh-bells'], max: 84, tip: 'The motif of Shchedryk: 1, 2 &, 3. Quarter, two eighths, quarter.' },
  { id: 'sh-rh', title: 'Shchedryk on the notes: right hand', meta: 'bars 1–4, the motif on B♭ A B♭ G', sig: 3, key: { song: 'shchedryk', from: 0, to: 4, hands: 'R' },
    tags: ['shch', '3/4'], old: ['sh-rh'], max: 84, tip: 'The same motif, now on the real notes of the right hand.' },
  { id: 'sh-lh', title: 'Shchedryk on the notes: left hand', meta: 'bars 5–8, dotted halves', sig: 3, key: { song: 'shchedryk', from: 4, to: 8, hands: 'L' },
    tags: ['shch', '3/4', 'long'], old: ['sh-lh'], max: 84, tip: 'One dotted half a bar: press on 1, hold through 2 and 3.' },
  { id: 'sh-both', title: 'Shchedryk on the notes: both hands', meta: 'bars 5–8, motif over held bass', sig: 3, key: { song: 'shchedryk', from: 4, to: 8, hands: 'B' },
    tags: ['shch', '3/4'], old: ['sh-both'], max: 84, tip: 'Right hand plays the motif while the left hand holds its dotted half.' },
  { id: 'mixed', title: 'Read rhythms', meta: 'mixed bars of what you know', sig: 4, hear: ['qqeq', 'hqq'], which: [['qqeq', 'qe'], ['hqq', 'qqh'], ['r24', 'r4']], echo: ['qqeq', 'hr'], read: ['qqeq', 'hqq', 'qe', 'r4'],
    tags: ['eighths', 'quarters', '4/4', 'rests'], old: ['mix1'], tip: 'Everything so far, mixed: read each bar and count.' },
].map((u, i) => ({ ...u, n: i + 1 }));
export const rcUnit = (id) => RC_UNITS.find((u) => u.id === id) || RC_UNITS.find((u) => u.old.includes(id)) || null;
export const rcEx = rcUnit; // 0.32.0 name, still used by callers that pass an old exercise id
// The steps of a theme: real-notes themes have no "which one" (their bars are not patterns to tell apart).
export const rcSteps = (u) => (u.which ? ['hear', 'which', 'echo', 'read', 'alone'] : ['hear', 'echo', 'read', 'alone']);
const unitSub = (u) => !!u.sub || (u.key ? false : [...(u.read || []), ...(u.hear || [])].some((p) => RC_PATS[p].bar.some(([t]) => !Number.isInteger(t))));
const unitHold = (u) => (u.key ? u.key.hands !== 'R' : [...(u.read || []), ...(u.hear || []), ...(u.echo || [])].some((p) => RC_PATS[p].bar.some(([, d, r]) => !r && d >= RC.HOLD_MIN)));
// The one-key Shchedryk drill other screens may start (piece lessons): an old exercise id, mapped to its theme.
export const RC_SHCH_ONE_KEY = 'sh-motif';
// Map rows (skills.js) the course trains; tags of each row.
export const RC_SKILL_TAGS = { 'rh.pulse': ['pulse'], 'rh.quarters': ['quarters'], 'rh.44': ['4/4'], 'rh.whole': ['long'], 'rh.eighths': ['eighths'], 'rh.rests': ['rests'], 'rh.34': ['3/4'], 'rh.fade': ['fade'], 'rh.shch': ['shch'] };
// What the step asks, in words (the line under the step title).
export function rcDo(u, step) {
  const any = !u.key, where = any ? 'on any key' : 'on the notes shown';
  const hold = unitHold(u) ? ' Hold long notes until their next count comes.' : '';
  const cnt = u.sig === 3 ? '1 2 3' : '1 2 3 4';
  return {
    hear: 'Listen and count out loud with it: ' + cnt + '. ' + u.tip,
    which: 'The app plays one bar. Tap the picture you heard.',
    echo: 'The app plays a bar, you play it back in the next bar ' + where + '.' + hold,
    read: 'Play the 4 bars ' + where + ' while the click runs. Count out loud. The lit count shows where you are.',
    alone: 'Same notes, no lit count: keep counting yourself. This is the check.',
    keep: 'Same notes; the click stops in bars 3 and 4. Keep counting and playing: it comes back in bar 5.',
    listen: 'The app plays these bars with the click. Listen and count along.',
  }[step] || '';
}

// ---------- state ----------
const blank = () => ({ at: 0, bpm: RC.START, n: 0, pass: 0, fail: 0, up: 0, down: 0, wr: 0, done: {}, learned: 0, t: 0 });
export function rcState(data, id) {
  const u = rcUnit(id), rc = (data && data.rc) || {}, s = u && rc.u && rc.u[u.id];
  return { ...blank(), ...(s || {}), done: { ...((s && s.done) || {}) } };
}
const put = (data, id, s) => { const rc = data.rc || (data.rc = {}); rc.u = rc.u || {}; rc.u[rcUnit(id).id] = s; };
export const rcLearned = (data, id) => !!rcState(data, id).learned;
// The step a run of this theme plays now: the first one not done; a learned theme: alone (review).
export function rcStepNow(data, id) {
  const u = rcUnit(id), st = rcSteps(u), s = rcState(data, id);
  return s.at >= st.length ? 'alone' : st[Math.max(0, s.at)];
}
// Seen with the notes and the sound (echo passed, or further): a cold check may ask for it without help.
export const rcShown = (data, id) => { const s = rcState(data, id), st = rcSteps(rcUnit(id)); return !!s.learned || !!s.done.echo || s.at > st.indexOf('echo'); };
// The theme the course teaches next: the first one not learned (all learned = null).
export function rcCurrent(data) {
  const u = RC_UNITS.find((x) => !rcLearned(data, x.id));
  return u ? u.id : null;
}
export function rcOpen(data) {
  const cur = rcCurrent(data), out = [];
  for (const u of RC_UNITS) { out.push(u.id); if (u.id === cur) break; }
  return out;
}
// A learned theme to repeat: the one played longest ago, then the slowest; never `avoid`.
export function rcReview(data, { avoid = null, tags = null, any = true } = {}) {
  const list = RC_UNITS.filter((u) => rcLearned(data, u.id) && u.id !== avoid && (any || !u.key) && (!tags || u.tags.some((t) => tags.includes(t))));
  if (!list.length) return null;
  list.sort((a, b) => rcState(data, a.id).t - rcState(data, b.id).t || rcState(data, a.id).bpm - rcState(data, b.id).bpm);
  return list[0].id;
}
// The theme a Today block for a rhythm skill plays: the course's next theme while the course has not reached this
// skill yet (the way to it), else a theme of this skill (the least recent), else the review. fade: a learned theme
// without real notes (Keep the count).
export function rcForSkill(data, tags = [], { avoid = null } = {}) {
  const cur = rcCurrent(data), idx = (id) => RC_UNITS.findIndex((u) => u.id === id);
  const mine = RC_UNITS.filter((u) => u.tags.some((t) => tags.includes(t)));
  const fade = tags.includes('fade');
  if (cur && (!mine.length || idx(cur) <= idx(mine[0].id)) && !fade) return cur;
  const own = (fade ? RC_UNITS.filter((u) => !u.key && rcLearned(data, u.id)) : mine.filter((u) => rcLearned(data, u.id) || u.id === cur)).filter((u) => u.id !== avoid);
  if (own.length) {
    if (!fade && cur && own.some((u) => u.id === cur)) return cur;
    own.sort((a, b) => rcState(data, a.id).t - rcState(data, b.id).t);
    return own[0].id;
  }
  return cur || rcReview(data, { avoid }) || RC_UNITS[0].id;
}
export const rcSkillEx = (tags) => (RC_UNITS.find((u) => u.tags.some((t) => tags.includes(t))) || {}).id || null;
// The map skill a theme belongs to (first tag that has a row).
export function rcSkillOf(id) {
  const u = rcUnit(id);
  if (!u) return null;
  const order = ['rh.shch', 'rh.34', 'rh.rests', 'rh.eighths', 'rh.whole', 'rh.quarters', 'rh.44', 'rh.pulse'];
  return order.find((k) => RC_SKILL_TAGS[k].some((t) => u.tags.includes(t))) || 'rh.pulse';
}
export function rcSkillToday(data) {
  const id = rcCurrent(data) || rcReview(data);
  return id ? rcSkillOf(id) : null;
}

// The theme and step of a Today run (today.js type 'rc'), decided when it starts. last = the theme of the run before
// in this block (a review is never that one). check = a cold check: alone, but never a theme he has not been shown.
// mode 'drop' = Keep the count of a learned theme.
export function rcResolve(data, r = {}, { last = null } = {}) {
  const tags = r.tags || [];
  let id = r.ex && rcUnit(r.ex) ? rcUnit(r.ex).id : null;
  if (!id && r.pick === 'review') id = rcReview(data, { avoid: last });
  if (!id) id = rcForSkill(data, tags, { avoid: r.pick === 'review' ? last : null });
  const u = rcUnit(id);
  let step = rcStepNow(data, id);
  if (r.mode === 'drop' && rcLearned(data, id) && !u.key) step = 'keep';
  else if (r.check && rcShown(data, id)) step = 'alone';
  return { id, unit: id, step, mode: step };
}

// 0.41.0 migration, once: a theme whose old exercises were all learned with the picture (not only moved up from Basics)
// counts as learned; the theme of the current old exercise starts at echo, so he sees the new notes once.
const oldShown = (s) => !!s && (!!s.seen || (!s.seed && ((s.best ?? -1) >= 0 || (s.step || 0) > 0)));
export function rcMigrate(data, now = 0) {
  const rc = data.rc || (data.rc = {});
  if (rc.v >= 2) return null;
  rc.v = 2;
  rc.u = rc.u || {};
  const ex = rc.ex || {}, out = { learned: [], at: null };
  let first = true;
  for (const u of RC_UNITS) {
    if (rc.u[u.id]) continue;
    const olds = u.old.map((id) => ex[id]).filter(Boolean);
    if (olds.length === u.old.length && olds.every((s) => s.learned && oldShown(s))) {
      rc.u[u.id] = { ...blank(), at: rcSteps(u).length, learned: now || 1, done: { alone: now || 1 } };
      out.learned.push(u.id);
      continue;
    }
    if (first && olds.some((s) => s.n > 0 || s.seed)) { rc.u[u.id] = { ...blank(), at: rcSteps(u).indexOf('echo') }; out.at = u.id; }
    first = false;
  }
  return out;
}
// 0.32.0 seeded exercises from Basics; the themes do not (Viktor 2026-12-13: never skip what was not shown).
export function rcSeed(data, now = 0) { rcMigrate(data, now); return []; }

// ---------- a run ----------
// The "on time" window: −150 … +90 ms (one window of ±120 shifted 30 ms early), scaled down where notes are close: its
// width is never more than 30 % of the shortest gap either side.
export function rcWin(beatMs, gapBeats = 1) {
  const cap = RC.CAP * gapBeats * beatMs;
  return { e: Math.round(Math.min(RC.EARLY, cap * 1.25)), l: Math.round(Math.min(RC.LATE, cap * 0.75)) };
}
// Notes of the real piece for a key theme: [{ t (beats from the range start), d, m, h, bar }].
export function rcSongNotes(u, song) {
  const bs = songBars(song), a = bs[u.key.from], z = bs[u.key.to] || { t: bs[bs.length - 1].t + bs[bs.length - 1].len };
  return song.notes.filter((n) => n.t >= a.t - 1e-6 && n.t < z.t - 1e-6 && (u.key.hands === 'B' || n.h === u.key.hands))
    .map((n) => ({ t: n.t - a.t, d: n.d, m: n.m, h: n.h, bar: Math.floor((n.t - a.t) / u.sig + 1e-6) }));
}
// The bars a run shows and plays: [{ src: pattern id | piece bar index, role: 'app' | 'you' }].
function runBars(u, step) {
  const you = (ids) => ids.map((src) => ({ src, role: 'you' }));
  if (u.key) {
    const nb = u.key.to - u.key.from, all = Array.from({ length: nb }, (_, i) => i);
    if (step === 'hear' || step === 'listen') return all.map((src) => ({ src, role: 'app' }));
    if (step === 'echo') return [0, 1].flatMap((src) => [{ src, role: 'app' }, { src, role: 'you' }]);
    return you(all);
  }
  if (step === 'hear') return u.hear.map((src) => ({ src, role: 'app' }));
  if (step === 'listen') return u.read.map((src) => ({ src, role: 'app' }));
  if (step === 'echo') return u.echo.flatMap((src) => [{ src, role: 'app' }, { src, role: 'you' }]);
  if (step === 'keep') return you([...u.read, ...u.read].slice(0, RC.DROP_BARS));
  return you(u.read);
}
// The plan of one run (step hear | echo | read | alone | keep | listen):
//   { unit, ex, step, mode, bpm, beatMs, sig, count, nBars, roles, staves, exp, app, quiet, win, tolMs, gap, sub, hold,
//     anyKey, lit, listen }
//   staves  what the notes look like: [{ h ('R' | 'L' | ''), bars: [[{ t, d, r (rest), name, ni }]] }]; ni = index of
//           the note across all staves (the colour of its result)
//   exp     notes he plays: [{ t (beats from bar 1), d, m (0 = any key), h, bar, i, ni }]; app = notes the app plays
export function rcPlan(uid, { step = 'read', bpm = RC.START, song = null, count = null } = {}) {
  const u = typeof uid === 'string' ? rcUnit(uid) : uid;
  const sig = u.sig, beatMs = 60000 / bpm, list = runBars(u, step), roles = list.map((b) => b.role);
  const exp = [], app = [], staves = [];
  let ni = 0;
  if (u.key) {
    const ns = rcSongNotes(u, song), hands = u.key.hands === 'B' ? ['R', 'L'] : [u.key.hands];
    for (const h of hands) staves.push({ h: hands.length > 1 ? h : '', bars: list.map(() => []) });
    list.forEach((b, bi) => hands.forEach((h, hi) => {
      const mine = ns.filter((n) => n.bar === b.src && n.h === h), on = [...new Set(mine.map((n) => Math.round((n.t - b.src * sig) * 48) / 48))].sort((x, y) => x - y);
      for (const t of on) {
        const at = mine.filter((n) => Math.abs(n.t - b.src * sig - t) < 1e-6), d = Math.max(...at.map((n) => n.d)), k = ni++;
        staves[hi].bars[bi].push({ t, d, r: false, name: at.map((n) => n.m), ni: k });
        for (const n of at) (b.role === 'app' ? app : exp).push({ t: bi * sig + t, d: n.d, m: n.m, h, bar: bi, ni: k });
      }
    }));
  } else {
    const bars = list.map((b, bi) => RC_PATS[b.src].bar.map(([t, d, r]) => {
      const k = ni++;
      if (!r) (b.role === 'app' ? app : exp).push({ t: bi * sig + t, d, m: 0, h: 'R', bar: bi, ni: k });
      return { t, d, r: !!r, name: null, ni: k };
    }));
    staves.push({ h: '', bars });
  }
  exp.sort((a, b) => a.t - b.t || a.m - b.m).forEach((x, i) => { x.i = i; });
  app.sort((a, b) => a.t - b.t);
  const on = [...new Set([...exp, ...app].map((x) => Math.round(x.t * 48) / 48))].sort((a, b) => a - b);
  let gap = sig;
  for (let i = 1; i < on.length; i++) gap = Math.min(gap, on[i] - on[i - 1]);
  const win = rcWin(beatMs, gap);
  const S = RC_STEP[step] || RC_STEP.read;
  return { unit: u.id, ex: u.id, step, mode: step, bpm, beatMs, sig, count: count != null ? count : u.count || 1, nBars: list.length, roles: roles.every((r) => r === 'you') ? null : roles,
    staves, exp, app, quiet: step === 'keep' ? RC.QUIET.slice() : [], win, tolMs: win.l, gap, sub: unitSub(u), hold: unitHold(u), anyKey: !u.key, lit: !!S.lit, listen: step === 'hear' || step === 'listen', nNotes: ni };
}

// ---------- which one ----------
// The k-th question of a theme's "which one": a pair of its patterns, the one the app plays (0 or 1).
export function rcWhichAsk(uid, k = 0, rnd = Math.random) {
  const u = rcUnit(uid);
  if (!u || !u.which) return null;
  const pair = u.which[k % u.which.length];
  return { k, pair, ans: rnd() < 0.5 ? 0 : 1 };
}
// A pick: right ones in a row; RC.WHICH_N in a row = the step is done. Returns { right, wr, done }.
export function rcWhichPick(data, uid, right, now = 0) {
  const u = rcUnit(uid), s = rcState(data, u.id), st = rcSteps(u), i = st.indexOf('which');
  s.wr = right ? (s.wr || 0) + 1 : 0;
  let done = false;
  if (s.wr >= RC.WHICH_N) { s.wr = 0; done = true; s.done.which = now || 1; if (s.at <= i) s.at = i + 1; }
  s.t = now || s.t;
  put(data, u.id, s);
  return { right, wr: done ? RC.WHICH_N : s.wr, done };
}
// Hear played to its end: the step is done.
export function rcHeard(data, uid, now = 0) {
  const u = rcUnit(uid), s = rcState(data, u.id), i = rcSteps(u).indexOf('hear');
  s.done.hear = now || 1;
  if (s.at <= i) s.at = i + 1;
  put(data, u.id, s);
}

// ---------- matching ----------
// Presses to expected notes, one to one and in order, so two neighbouring presses can never both claim one note or
// swap notes. Per pitch (any-key exercises: one group). Each note has a capture window = half the gap to its
// neighbours of the same group (at most half a beat): a press inside it is that note's press (on time when within the window,
// else early / late); outside every window it is an extra key. Among several ways the one with the smallest total cost
// wins (dynamic programming: a match costs |dev| / window < 1, a missed note 1, an extra key 1).
//   exp: [{ t (beats), m }], presses: [{ t (ms), m, up (ms or null) }]; any = every key counts as m 0.
// Returns { notes: [{ p (press index) | null, dev, kind: ok|early|late|miss, held, short }], extra: [press index], wrong: [press index] }
export function rcMatch(exp, presses, { beatMs, tolMs, win = null, any = true, hold = false, holdShare = RC.HOLD, upTo = Infinity } = {}) {
  const tE = win ? win.e : tolMs, tL = win ? win.l : tolMs; // 0.41.0: the window is shifted early (win = rcWin)
  const notes = exp.map(() => ({ p: null, dev: null, kind: 'miss', held: null, short: false }));
  const pm = (p) => (any ? 0 : p.m);
  const groups = new Map();
  exp.forEach((e, i) => { const k = any ? 0 : e.m; if (!groups.has(k)) groups.set(k, { e: [], p: [] }); groups.get(k).e.push(i); });
  const extra = [], wrong = [];
  presses.forEach((p, j) => { const g = groups.get(pm(p)); if (g) g.p.push(j); else wrong.push(j); });
  for (const g of groups.values()) {
    const E = g.e.map((i) => exp[i].t * beatMs), P = g.p.map((j) => presses[j].t), n = E.length, m = P.length;
    const cap = E.map((x, k) => Math.min(beatMs / 2, k > 0 ? (x - E[k - 1]) / 2 : Infinity, k < n - 1 ? (E[k + 1] - x) / 2 : Infinity));
    // D[i][j] = least cost for the first i notes and first j presses
    const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)), B = Array.from({ length: n + 1 }, () => new Int8Array(m + 1));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      if (!i && !j) continue;
      let best = Infinity, how = 0;
      if (i > 0 && D[i - 1][j] + 1 < best) { best = D[i - 1][j] + 1; how = 1; } // note i-1 missed
      if (j > 0 && D[i][j - 1] + 1 < best) { best = D[i][j - 1] + 1; how = 2; } // press j-1 extra
      if (i > 0 && j > 0) { const d = Math.abs(P[j - 1] - E[i - 1]); if (d <= cap[i - 1] && D[i - 1][j - 1] + d / cap[i - 1] < best) { best = D[i - 1][j - 1] + d / cap[i - 1]; how = 3; } }
      D[i][j] = best; B[i][j] = how;
    }
    for (let i = n, j = m; i > 0 || j > 0;) {
      const how = B[i][j];
      if (how === 3) { const ni = g.e[i - 1], pj = g.p[j - 1], dev = Math.round(P[j - 1] - E[i - 1]); notes[ni] = { p: pj, dev, kind: dev >= -tE && dev <= tL ? 'ok' : dev < 0 ? 'early' : 'late', held: null, short: false }; i--; j--; }
      else if (how === 1) i--;
      else { extra.push(g.p[j - 1]); j--; }
    }
  }
  // a note not reached yet (live view) is not missed
  exp.forEach((e, i) => { if (notes[i].p === null && e.t * beatMs > upTo) notes[i].kind = 'wait'; });
  if (hold) exp.forEach((e, i) => {
    const x = notes[i];
    if (x.p === null || e.d < RC.HOLD_MIN - 1e-6) return; // 0.35.2: only long notes (2 beats+) are held; shorter ones are a press
    const p = presses[x.p];
    if (p.up == null) return;
    x.held = Math.round(p.up - p.t);
    x.short = x.held < holdShare * e.d * beatMs;
  });
  extra.sort((a, b) => a - b);
  return { notes, extra, wrong };
}

// ---------- the result ----------
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
// Stats of a judged run. M = rcMatch result, plan = rcPlan.
//   hit / total, rate; played (pressed at all); missed; extra (incl. wrong keys); short (held notes let go early);
//   mad = mean |ms off| of played notes; bias = mean signed ms (minus = early); sd = how even the gaps are: the spread
//   of (gap played - gap written) between neighbouring played notes; side 'early' | 'late' | '' (only past RC.SIDE_MS:
//   novices land about 50 ms early and that is fine); quiet = { hit, total, bias, back } in the bars without click; pass.
export function rcScore(M, plan, presses = []) {
  const { exp } = plan, total = exp.length;
  const played = M.notes.filter((x) => x.p !== null), devs = played.map((x) => x.dev);
  const hit = M.notes.filter((x) => x.kind === 'ok').length, missed = M.notes.filter((x) => x.p === null).length;
  const extra = M.extra.length + M.wrong.length, short = M.notes.filter((x) => x.short).length;
  const mad = Math.round(mean(devs.map(Math.abs))), bias = Math.round(mean(devs));
  const byOnset = new Map();
  exp.forEach((e, i) => { const k = Math.round(e.t * 48); if (!byOnset.has(k) && M.notes[i].p !== null) byOnset.set(k, { t: e.t, at: presses[M.notes[i].p] ? presses[M.notes[i].p].t : null }); });
  const on = [...byOnset.values()].filter((x) => x.at !== null).sort((a, b) => a.t - b.t), gaps = [];
  for (let i = 1; i < on.length; i++) gaps.push(on[i].at - on[i - 1].at - (on[i].t - on[i - 1].t) * plan.beatMs);
  const sd = gaps.length >= 2 ? Math.round(Math.sqrt(mean(gaps.map((g) => g * g)))) : null;
  const side = devs.length >= 3 && Math.abs(bias) > RC.SIDE_MS ? (bias < 0 ? 'early' : 'late') : '';
  let quiet = null;
  if (plan.quiet && plan.quiet.length) {
    const qi = exp.map((e, i) => (plan.quiet.includes(e.bar) ? i : -1)).filter((i) => i >= 0), qd = qi.map((i) => M.notes[i]).filter((x) => x.p !== null).map((x) => x.dev);
    quiet = { hit: qi.filter((i) => M.notes[i].kind === 'ok').length, total: qi.length, bias: qd.length ? Math.round(mean(qd)) : null };
    const back = exp.findIndex((e) => e.bar > Math.max(...plan.quiet));
    quiet.back = back >= 0 && M.notes[back].p !== null ? M.notes[back].dev : null;
  }
  const rate = total ? hit / total : 0;
  const pass = total > 0 && rate >= RC.PASS - 1e-9 && missed <= RC.MAX_MISS && extra <= RC.MAX_EXTRA && short <= RC.MAX_SHORT;
  return { hit, total, rate, played: played.length, missed, extra, wrong: M.wrong.length, short, mad, bias, sd, side, quiet, pass, tolMs: plan.tolMs, win: plan.win };
}

// One short tip after a run, the most useful first (the mockup's order).
export function rcTip(sc, plan) {
  if (!sc.total) return '';
  const long = plan.hold ? 'long notes' : 'notes';
  if (sc.played < sc.total / 2) return 'Press a key for every note, even when it is off: the click does not stop, so keep going.';
  if (sc.missed > RC.MAX_MISS) return 'Some notes were missed. After a slip, come back in on the next count: the click keeps going.';
  if (sc.short > RC.MAX_SHORT) return 'Long notes were let go early. Keep the key down through their counts and let go as the next count comes.';
  if (sc.side === 'early') return 'You land before the click. Wait for it a little.';
  if (sc.side === 'late') return 'You land after the click: you are answering it. Count ahead and land with it.';
  if (sc.quiet && sc.quiet.total && sc.quiet.hit < sc.quiet.total * 0.6) return 'Without the click you drifted. Count out loud in the quiet bars.';
  if (sc.extra > RC.MAX_EXTRA) return plan.anyKey ? 'Extra presses: one press per note, nothing while a ' + (plan.hold ? 'long note sounds or a rest is counted.' : 'rest is counted.') : 'Wrong or extra keys: one press per note, look at the names first.';
  if (sc.short === 1) return (sc.pass ? 'Pass. ' : '') + 'One of the ' + long + ' was let go early: keep the key down through its counts.';
  return sc.pass ? 'Clean. Counting out loud works.' : 'Once more, counting out loud.';
}

// Stores a judged run (echo, read, alone, keep). Returns { pass, from, to (step names), learned (just now),
// up / down (bpm changed), back (one step back), entry (the log entry)}.
export function rcFinish(data, plan, sc, M, presses, { now = Date.now(), lat = 0, check = false } = {}) {
  const u = rcUnit(plan.unit), steps = rcSteps(u), s = rcState(data, u.id);
  const from = rcStepNow(data, u.id), idx = steps.indexOf(plan.step), was = s.at;
  s.n++; s.t = now;
  let learned = false, up = false, down = false, back = false;
  const own = !check && plan.step !== 'keep';
  if (sc.pass) {
    s.pass++; s.fail = 0;
    if (plan.step !== 'keep') s.done[plan.step] = now;
    if (own && idx >= 0 && s.at <= idx) s.at = idx + 1; // a later step passed moves him on as well
    if (plan.step === 'alone' && !check) {
      if (!s.learned) { s.learned = now; learned = true; }
      s.down = 0; s.up = (s.up || 0) + 1;
      if (s.up >= RC.UP_AFTER && s.bpm < (u.max || RC.MAX)) { s.bpm = Math.min(u.max || RC.MAX, s.bpm + RC.UP); s.up = 0; up = true; }
    }
  } else {
    s.fail = (s.fail || 0) + 1;
    if (plan.step === 'alone' && !check) { s.up = 0; s.down = (s.down || 0) + 1; }
    const cur = idx === Math.min(s.at, steps.length - 1) || (s.at >= steps.length && plan.step === 'alone');
    if (own && cur) {
      // a learned theme slows down first (floor 70); a theme still being learned gets its help back
      if (s.learned && plan.step === 'alone' && s.down >= RC.DOWN_AFTER && s.bpm > RC.FLOOR) { s.bpm = Math.max(RC.FLOOR, s.bpm - RC.UP); s.down = 0; s.fail = 0; down = true; }
      else if (s.fail >= RC.BACK_AFTER && idx > steps.indexOf('echo')) { s.at = idx - 1; s.fail = 0; s.down = 0; back = true; }
    }
  }
  s.last = { step: plan.step, pass: sc.pass ? 1 : 0, hit: sc.hit, total: sc.total, mad: sc.mad, bias: sc.bias };
  put(data, u.id, s);
  const st = RC_STEP[plan.step] || RC_STEP.read;
  const tags = [...u.tags, ...(plan.step === 'keep' && sc.pass ? ['fade'] : [])];
  const entry = { t: now, kind: 'drill', key: 'pat:rc.' + u.id, mode: 'rcourse', bpm: plan.bpm, n: sc.total, ok: sc.hit, tags, pass: sc.pass ? 1 : 0, miss: sc.missed, extra: sc.extra,
    short: sc.short, step: plan.step, md: st.md || 'r', tol: plan.win.l, tolE: plan.win.e, mad: sc.mad, bias: sc.bias, ...(sc.sd != null ? { sd: sc.sd } : {}),
    dev: M.notes.map((x) => (x.p === null ? null : x.dev)), xt: [...M.extra, ...M.wrong].map((j) => Math.round(presses[j].t)), ...(lat ? { lat: Math.round(lat) } : {}),
    ...(st.dep && st.dep.length ? { dep: st.dep.slice() } : {}), ...(check ? { check: 1 } : {}) };
  return { pass: sc.pass, from, to: rcStepNow(data, u.id), at: s.at, was, learned, up, down, back, entry };
}

// Restore (store.js): per theme (and per old exercise) the record with more runs; v / seeded / intro from either side.
export function mergeRc(a, b) {
  const ok = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
  if (!ok(a) || !ok(b)) return ok(a) ? a : ok(b) ? b : null;
  const pick = (A, B) => {
    const out = { ...(A || {}) };
    for (const [k, y] of Object.entries(B || {})) { if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue; const x = out[k]; out[k] = !ok(x) ? y : !ok(y) ? x : (y.n || 0) + (y.at || 0) > (x.n || 0) + (x.at || 0) ? y : x; }
    return out;
  };
  return { ...b, ...a, ex: pick(a.ex, b.ex), u: pick(a.u, b.u), intro: { ...(b.intro || {}), ...(a.intro || {}) }, seeded: a.seeded || b.seeded, v: Math.max(a.v || 0, b.v || 0) || undefined };
}

// Course list for the screen: [{ id, n, title, meta, st: done|now|open|lock, step, steps, done { step: t }, bpm, last, max }].
export function rcCourse(data) {
  const cur = rcCurrent(data), open = new Set(rcOpen(data));
  return RC_UNITS.map((u) => {
    const s = rcState(data, u.id), st = u.id === cur ? 'now' : s.learned ? 'done' : open.has(u.id) ? 'open' : 'lock';
    return { id: u.id, n: u.n, title: u.title, meta: u.meta, st, step: rcStepNow(data, u.id), steps: rcSteps(u), at: s.at, done: s.done, bpm: s.bpm, max: u.max || RC.MAX, last: s.last || null, n2: s.n };
  });
}
