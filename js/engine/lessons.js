// Lessons: a numbered course of 24 lessons. One button starts a lesson of short timed blocks:
//   warm    a warm-up pattern that sounds like music, with the metronome; only evenness is reported
//   review  a few mixed tasks whose review time has come (what the previous lesson taught comes first)
//   new     the one new thing of this lesson (every lesson that has one, any length, any time of day; 0.16.0 removed the Extra lesson)
//   weak    one drill picked from the statistics (weakSpots), only on what the course taught so far and what his pieces use
//   song    the lesson's song phrase: Notes first, then Rhythm
//   play    something already learned, played through with the metronome
// Pure: no DOM, no clock. Songs are referenced by id (js/songs/lessonsongs.js, js/songs/shchedryk.js).
// A block: { id, title, text, min, run } with run = { type: 'song', song, from, to, hands, mode, hide, metro, loop }
// or { type: 'round', keys: [item keys in order], fill }. A chord drill adds chords: { weak, rival } and keys like chord:major:E♭:1@3.

import { DAY, DUE_DAYS, weight, weakest, indAcc } from './adaptive.js';
import { itemLabel, repKey, baseKey } from './tasks.js';
import { CHORDS, chordNotes, parseName, pcOf, rootFor, detectChord } from './theory.js';
import { modeStat, stage, rangeKey, DEFAULT_THRESHOLDS } from './songprogress.js';
import { bars } from './song.js';

const rep = (k, n) => Array(n).fill(k);
const C = 'chord:major:C', F = 'chord:major:F', G = 'chord:major:G', Am = 'chord:minor:A', G7 = 'chord:dom7:G', Dm = 'chord:minor:D', Em = 'chord:minor:E';
const song = (id, from, to, hands, mode = 'auto', hide = false) => ({ song: id, from, to, hands, mode, hide });
const items = (keys) => ({ keys });

// [warm-up id, warm-up hands, what is new, new block, song block]. A warm-up id of '' = the app picks one already seen.
// Order follows a usual adult method: C position, the chord C, note lengths, G, F, I-IV-V, eighths, A minor,
// the pop progression, broken chords, the staff, G7, D minor and E minor, 3/4, the C major scale.
// The Circle progression (Am, Dm, G, C) is not a lesson warm-up since 0.16.0: it uses chords the course teaches in
// lessons 13 and 20. It stays in Practice > Warm-ups.
const L = [
  ['walk', 'R', 'C position: finger numbers, left hand', song('wu-walk', 0, 4, 'L', 'notes'), song('shchedryk', 0, 4, 'R')],
  ['walk', 'B', 'C chord: three keys at once', items(rep(C, 6)), song('ode', 0, 4, 'R', 'notes')],
  ['mirror', 'B', 'Quarter and half notes: counting', song('dr-count', 0, 4, 'R', 'rhythm'), song('ode', 0, 4, 'R', 'rhythm')],
  ['skips', 'R', 'G chord and the C–G change', items([G, G, G, C, G, C, G, C, G]), song('ode', 4, 8, 'R')],
  ['broken', 'R', 'Melody over one bass note', song('dr-bass', 0, 4, 'B', 'notes'), song('ode', 0, 4, 'B')],
  ['', 'B', '', null, song('ode', 0, 8, 'B')],
  ['harp', 'B', 'F chord', items([F, F, F, C, F, C, F, G, C]), song('jingle', 0, 8, 'R', 'notes')],
  ['broken', 'B', 'C–F–C–G–C progression', items(rep('prog:C', 3)), song('jingle', 0, 8, 'R', 'rhythm')],
  ['harp', 'B', 'Whole notes: a chord for a whole bar', song('dr-whole', 0, 4, 'L', 'rhythm'), song('jingle', 0, 8, 'L')],
  ['skips', 'B', 'Melody and a chord on beat one', song('dr-both', 0, 4, 'B', 'notes'), song('jingle', 0, 8, 'B')],
  ['hanon', 'R', 'Eighth notes: counting 1-and', song('dr-eighths', 0, 4, 'R', 'rhythm'), song('shchedryk', 0, 4, 'R', 'rhythm')],
  ['', 'B', '', null, song('jingle', 0, 16, 'B')],
  ['four', 'L', 'Am chord', items([Am, Am, Am, C, Am, F, Am, G, Am]), song('saints', 0, 8, 'R', 'notes')],
  ['four', 'B', 'C–G–Am–F progression', items([C, G, Am, F, C, G, Am, F, C, G, Am, F]), song('saints', 0, 8, 'R', 'rhythm')],
  ['alberti', 'L', 'Broken chord in the left hand', song('wu-alberti', 0, 5, 'B', 'notes'), song('saints', 0, 15, 'L')],
  ['hanon', 'B', 'Staff landmarks: C4, G4, F3', items(['staff:60', 'staff:67', 'staff:53', 'staff:67', 'staff:60', 'staff:53', 'staff:60', 'staff:53', 'staff:67']), song('saints', 0, 8, 'B')],
  ['harp', 'B', 'Pickup notes and rests', song('dr-rests', 0, 4, 'R', 'rhythm'), song('shchedryk', 0, 8, 'B')],
  ['', 'B', '', null, song('saints', 0, 15, 'B')],
  ['canon', 'L', 'G7 and the G7–C resolution', items([G7, G7, G7, C, G7, C, G7, C]), song('ode2', 0, 8, 'B')],
  ['canon', 'B', 'Dm and Em chords', items([Dm, Dm, Dm, Em, Em, Em, Dm, Em, Am, Dm]), song('jingle2', 0, 8, 'B')],
  ['alberti', 'B', '3/4 time and moving the hand', song('dr-34', 0, 5, 'R', 'notes'), song('shchedryk', 0, 12, 'B', 'rhythm', true)],
  ['scale', 'R', 'C major scale, right hand', song('wu-scale', 0, 5, 'R', 'rhythm'), song('ode2', 8, 16, 'B')],
  ['scale', 'L', 'C major scale, left hand', song('wu-scale', 0, 5, 'L', 'rhythm'), song('jingle', 8, 16, 'B')],
  ['', 'B', '', null, song('saints', 0, 15, 'B')],
];
export const WEEKS = ['Hand and C position', 'F and the three main chords', 'A minor and the pop progression', 'Flow'];
export const LESSONS = L.map(([warm, wh, title, nw, sg], i) => ({ n: i + 1, week: Math.floor(i / 6), warm, warmHands: wh, title: title || (i === 23 ? 'Mini concert, nothing new' : 'Review lesson, nothing new'), nw, song: sg }));
export const LESSON_COUNT = LESSONS.length;
export const LENGTHS = [10, 20, 30];
// minutes per block: warm, review, new, weak, song, play
const MIN = { 10: [2, 0, 3, 2, 3, 0], 20: [3, 3, 4, 3, 5, 2], 30: [3, 3, 4, 3, 5, 4] };
export const NEW_PASS = 0.8; // share of first-try answers in the New block that opens the next lesson

/* ---------- history ---------- */
// data.lessons = [{ t, n, course: 1, min, passed, ms, blocks: [{ id, key, text, res }] }], oldest first.
// Records before 0.16.0 may have extra: true (a second lesson of the day without New); they count for nothing but history.
export const COURSE = 1; // the 24 numbered lessons; a later course (skill map sessions) gets another number in the same history
export const cleanLessons = (a) => (Array.isArray(a) ? a.filter((x) => x && Number.isFinite(x.t) && Number.isFinite(x.n)) : []);
// The lesson to take now: the one after the last passed lesson (the last lesson stays when the course is done).
export function currentLesson(hist = []) {
  const top = hist.reduce((a, x) => (x.passed ? Math.max(a, x.n) : a), 0);
  return Math.min(LESSON_COUNT, top + 1);
}
export const attemptsOf = (hist, n) => hist.filter((x) => x.n === n && !x.extra).length;

/* ---------- warm-ups ---------- */
export const WARM_ORDER = ['walk', 'mirror', 'skips', 'broken', 'circle', 'harp', 'hanon', 'four', 'alberti', 'canon', 'scale'];

// Circle progression (songs with .circle = key index 0..11 and .level 1 | 2): the first chain that is not yet steady
// (solidStreak clean runs in a row with both hands); every key at level 1 first, then level 2 (rolling bass).
export function circleNext(songs, prog, th = DEFAULT_THRESHOLDS) {
  const all = songs.filter((s) => s.circle !== undefined).sort((a, b) => a.level - b.level || a.circle - b.circle);
  const open = all.find((s) => { const m = modeStat(prog, s.id, rangeKey(0, bars(s).length), 'B'); return !(m && ((m.n && m.n.best >= th.solidStreak) || (m.r && m.r.best >= th.solidStreak))); });
  return open || all[all.length - 1] || null;
}
// Warm-ups a lesson may use: every one introduced up to this lesson (never the Circle progression).
export function warmupsUpTo(n) {
  const seen = new Set();
  for (const l of LESSONS) if (l.n <= n && l.warm) seen.add(l.warm);
  return WARM_ORDER.filter((w) => seen.has(w));
}
// The lesson's own warm-up the first time; another one already seen when the lesson is repeated or has none.
export function pickWarmup(lesson, attempt = 0) {
  const pool = warmupsUpTo(lesson.n);
  if (lesson.warm && !attempt) return lesson.warm;
  const base = lesson.warm ? pool.indexOf(lesson.warm) : pool.length - 1;
  return pool[(((base - attempt) % pool.length) + pool.length) % pool.length];
}

// How even a run was. onsets = [{ ms, beat }] of the steps in order (the first press of each step).
// ratio = median of played gap / written gap: below 0.85 the playing runs ahead of the metronome, above 1.2 it drags.
// spread = mean distance from that median: above 0.2 the notes are uneven.
export function evenness(onsets, beatMs) {
  const r = [];
  for (let i = 1; i < onsets.length; i++) {
    const db = onsets[i].beat - onsets[i - 1].beat;
    if (db > 0) r.push((onsets[i].ms - onsets[i - 1].ms) / (db * beatMs));
  }
  if (r.length < 3) return { ratio: 1, spread: 0, verdict: 'even', n: r.length };
  const s = [...r].sort((a, b) => a - b), ratio = s[Math.floor(s.length / 2)];
  const spread = r.reduce((a, x) => a + Math.abs(x - ratio), 0) / r.length / ratio;
  const verdict = spread > 0.2 ? 'uneven' : ratio < 0.85 ? 'rushing' : ratio > 1.2 ? 'slow' : 'even';
  return { ratio: Math.round(ratio * 100) / 100, spread: Math.round(spread * 100) / 100, verdict, n: r.length };
}

/* ---------- weak spots ---------- */
/* ---------- the chord drill ---------- */
// What is pressed instead of a chord: the chord (major or minor) that holds the most of the wrong keys (its root counts double), ties to the
// one nearest to the weak chord. Falls back to a basic chord.
function rivalOf(weak, items) {
  const conf = {}, own = new Set();
  for (const k of weak) {
    const [, type, root] = k.split(':');
    chordNotes(parseName(root), type).midis.forEach((m) => own.add(pcOf(m)));
    for (const [id, c] of Object.entries((items[k] || {}).conf || {})) conf[((+id % 12) + 12) % 12] = (conf[((+id % 12) + 12) % 12] || 0) + c;
  }
  let best = null, bs = 0;
  for (const type of ['major', 'minor']) {
    for (let pc = 0; pc < 12; pc++) {
      const name = rootFor(pc, type).n, k = 'chord:' + type + ':' + name;
      if (weak.includes(k)) continue;
      const pcs = chordNotes(parseName(name), type).midis.map(pcOf);
      const sc = pcs.reduce((a, p) => a + (conf[p] || 0), 0) + (conf[pc] || 0) + 0.01 * pcs.filter((p) => own.has(p)).length + (type === weak[0].split(':')[1] ? 0.05 : 0);
      if (sc > bs) { bs = sc; best = k; }
    }
  }
  return best && bs >= 1 ? best : [C, F, G, Am].find((k) => !weak.includes(k)) || null;
}

// The reps of a drill, in order. Root position only (inversions are a lesson of their own, later). Every rep of a chord differs: another octave (the lowest key moves
// by at least an octave), the hands alternate (right hand: lowest key in octave 4 or 5, left hand: 2 or 3). The chords
// are interleaved and never the same one twice in a row (unless there is only one chord).
export function chordDrill({ weak, rival = null, total = 12 }) {
  const names = rival ? [...weak, rival] : [...weak];
  const rc = rival ? (weak.length === 1 ? Math.floor(total / 2) : 2) : 0;
  const counts = weak.map((_, i) => Math.floor((total - rc) / weak.length) + (i < (total - rc) % weak.length ? 1 : 0));
  if (rival) counts.push(rc);
  const reps = names.map((base, ci) => {
    const [, type, root] = base.split(':'), out = [];
    let prev = null;
    for (let i = 0; i < counts[ci]; i++) {
      const inv = 0, right = (i + ci) % 2 === 0;
      const low = (o) => 12 * (o + 1) + pcOf(chordNotes(parseName(root), type, 60, inv).midis[0]);
      const opts = right ? (i % 4 < 2 ? [4, 5] : [5, 4]) : (i % 4 < 2 ? [3, 2] : [2, 3]);
      let oct = opts[0];
      if (prev !== null) { const far = opts.filter((o) => Math.abs(low(o) - prev) >= 12); oct = far.length ? far[0] : opts.sort((a, b) => Math.abs(low(b) - prev) - Math.abs(low(a) - prev))[0]; }
      prev = low(oct);
      out.push(repKey(base, inv, oct));
    }
    return out;
  });
  // place chord c's j-th rep at the fraction (j + .5) / count of the drill, then undo any pair that touches
  const slots = [];
  reps.forEach((r, ci) => r.forEach((k, j) => slots.push({ ci, k, at: (j + 0.5) / r.length + ci * 1e-4 })));
  slots.sort((a, b) => a.at - b.at);
  for (let i = 1; i < slots.length; i++) {
    if (slots[i].ci !== slots[i - 1].ci) continue;
    const j = slots.findIndex((x, q) => q > i && x.ci !== slots[i].ci && (q + 1 >= slots.length || slots[q + 1].ci !== slots[i].ci));
    if (j > 0) [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  return slots.map((x) => x.k);
}

// 2-3 chords with the lowest first-try share (at least 5 answers, below 80 %, the weakest below 70 %) plus the rival.
// A chord that reached 85 % in the last two drills it was in is left out until the Review block finds it weak again.
function weakChords({ items, log, hist, blackNames, now, ok = () => true }) {
  const closed = (k) => {
    const mine = hist.map((h) => (h.blocks || []).find((b) => b.id === 'weak' && b.res && b.res.by && b.res.by[k])).filter(Boolean).slice(-2);
    return mine.length === 2 && mine.every((b) => b.res.by[k].n >= 3 && b.res.by[k].ok / b.res.by[k].n >= 0.85);
  };
  // first-try share of independent attempts only (a retry, a repeat or a hinted answer says little)
  const acc = (s) => indAcc(s), nI = (s) => (s.ind ? s.ind.n : 0), fI = (s) => (s.ind ? s.ind.first : 0);
  const cand = Object.entries(items).filter(([k, s]) => /^chord:[^:]+:[^:]+$/.test(k) && ok(k) && nI(s) >= 5 && acc(s) < 0.8 && !closed(k)).sort((a, b) => acc(a[1]) - acc(b[1]));
  if (!cand.length || acc(cand[0][1]) >= 0.7) return null;
  const weak = cand.slice(0, 3).map(([k]) => k), rival = rivalOf(weak, items);
  const was = {};
  for (const k of weak) {
    const own = log.filter((a) => a.key === k && a.kind === 'chord' && !a.again && !(a.dep && a.dep.length)).sort((a, b) => b.t - a.t).slice(0, 6);
    const s = items[k], m = Math.min(6, nI(s));
    was[k] = own.length >= 3 ? { n: own.length, ok: own.filter((a) => a.first).length } : { n: m, ok: Math.round(acc(s) * m) };
  }
  const L = (k) => itemLabel(k, blackNames), pct = (k) => `${L(k)} ${fI(items[k])} of ${nI(items[k])}`;
  return { id: 'chords', key: 'chords:' + [...weak].sort().join(','), score: 0.3 + (1 - acc(items[weak[0]])) / 2,
    title: 'Chords: ' + weak.map(L).join(', ') + (rival ? ' · with ' + L(rival) : ''), text: 'These chords in other octaves, mixed. Only the name is shown',
    why: `Right first try: ${weak.map(pct).join(', ')}.` + (rival ? ` ${L(rival)} comes in as the chord you press instead.` : ''),
    chords: { weak, rival }, was, run: { type: 'round', keys: chordDrill({ weak, rival }) } };
}

const shareOf = (a, fn) => (a.length ? a.filter(fn).length / a.length : 0);

// Item keys the pieces he has played use: note:<pc> for every note, chord:<type>:<root> for every 3+ note sound that
// one hand plays at once and that forms a chord (any voicing counts for its chord). songs = the real pieces (no warm-ups, no drills); played = has progress.
export function pieceKeys(songs = [], prog = { songs: {} }) {
  const out = new Set();
  for (const s of songs) {
    if (!prog.songs || !prog.songs[s.id] || !Array.isArray(s.notes)) continue;
    const at = new Map();
    for (const n of s.notes) {
      out.add('note:' + pcOf(n.m));
      const k = n.h + Math.round(n.t * 48); // per hand: a melody note on top of a left-hand chord is not part of it
      (at.get(k) || at.set(k, []).get(k)).push(n.m);
    }
    for (const ms of at.values()) { const c = ms.length >= 3 && detectChord(ms); if (c) out.add('chord:' + c.type + ':' + c.root); }
  }
  return out;
}

// Candidates, best first. Looks at the last `days` days of the attempt log and the song run log.
// Each: { id, key, score, title, text, why, run }. `key` names the exact target so history can follow one weak spot.
// Only items the course taught before lesson n (taughtKeys) or the pieces he has played use (pieceKeys) are picked:
// a chord met only in free Practice (E♭ in lesson 1) stays in Practice. n = 99: everything the 24 lessons teach.
export function weakSpots({ items = {}, log = [], prog = { log: [] }, songs = [], hist = [], now = Date.now(), days = 3, blackNames = 'both', n = 99 } = {}) {
  const since = now - days * DAY, out = [];
  const allowed = new Set([...taughtKeys(n), ...pieceKeys(songs, prog)]), ok = (k) => allowed.has(k);
  const items0 = items;
  items = Object.fromEntries(Object.entries(items0).filter(([k]) => ok(k)));
  const recent = log.filter((a) => a.t >= since && !a.skip);

  // one bar of a song that collects the timing and hold mistakes
  const bar = {};
  for (const r of prog.log || []) {
    if (r.t < since || r.ab || !Array.isArray(r.rhythm)) continue;
    for (const i of r.rhythm) { const k = r.song + '|' + i.bar + '|' + r.hands; (bar[k] = bar[k] || { n: 0, what: {} }).n++; bar[k].what[i.what] = (bar[k].what[i.what] || 0) + 1; }
  }
  const bk = Object.keys(bar).sort((a, b) => bar[b].n - bar[a].n)[0];
  if (bk && bar[bk].n >= 5) {
    const [id, b, hands] = bk.split('|'), s = songs.find((x) => x.id === id);
    if (s && +b < bars(s).length) {
      const what = Object.keys(bar[bk].what).sort((x, y) => bar[bk].what[y] - bar[bk].what[x])[0];
      const word = /short/.test(what) ? 'notes released early' : what === 'miss' ? 'missed notes' : 'notes off the beat';
      out.push({ id: 'loopbar', key: 'loopbar:' + bk, score: Math.min(0.95, 0.4 + bar[bk].n / 40), title: `Loop bar ${+b + 1}: ${s.title}`, text: 'One bar in a loop, in Rhythm mode, until it is on time',
        why: `Bar ${+b + 1} gave ${bar[bk].n} mistakes in the last ${days} days, mostly ${word}.`, run: { type: 'song', song: id, from: +b, to: +b + 1, hands, mode: 'rhythm', hide: false, metro: false, loop: true } });
    }
  }

  // one note mixed up with its neighbours
  const notes = Object.entries(items).filter(([k, s]) => k.startsWith('note:') && s.ind && s.ind.n >= 10 && indAcc(s) < 0.85).sort((a, b) => indAcc(a[1]) - indAcc(b[1]));
  if (notes.length) {
    const [k, s] = notes[0], pc = +k.slice(5);
    const conf = Object.entries(s.conf || {}).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => 'note:' + (((+id % 12) + 12) % 12));
    const set = [...new Set([k, ...conf, 'note:' + ((pc + 2) % 12), 'note:' + ((pc + 10) % 12)])].filter((x) => ([0, 2, 4, 5, 7, 9, 11].includes(+x.slice(5)) && ok(x)) || x === k).slice(0, 3);
    const keys = [];
    for (let i = 0; i < 12; i++) keys.push(set[(i * 2 + (i % 3 === 0 ? 0 : 1)) % set.length]);
    for (let i = 1; i < keys.length; i++) if (keys[i] === keys[i - 1]) keys[i] = set[(set.indexOf(keys[i]) + 1) % set.length];
    out.push({ id: 'neighbours', key: 'neighbours:' + k, score: 0.35 + (1 - s.first / s.n), title: 'Neighbours: ' + set.map((x) => itemLabel(x, blackNames)).join(', '), text: 'Only these keys, mixed',
      why: `${itemLabel(k, blackNames)} was right first try ${Math.round(indAcc(s) * 100)} % of the time; it gets mixed up with the keys next to it.`, run: { type: 'round', keys } });
  }

  // chords that are still often wrong: 2-3 of them plus the chord you press instead (chordDrill)
  const pick = weakChords({ items: items0, log, hist, blackNames, now, ok });
  if (pick) out.push(pick);

  // fallback: the weakest items overall
  const weak = weakest(items, 6, now);
  if (weak.length >= 3) out.push({ id: 'items', key: 'items', score: 0.2, title: 'Weakest items', text: weak.slice(0, 3).map((k) => itemLabel(k, blackNames)).join(', ') + (weak.length > 3 ? ' and more' : ''), why: 'These have the most mistakes or are the slowest.', run: { type: 'round', keys: [...weak, ...weak].slice(0, 10) } });
  if (!out.length && n < 2) out.push({ id: 'notes', key: 'notes:cg', score: 0.1, title: 'Find the notes C to G · no weak spots yet', text: 'The five notes under your hand, mixed', why: 'No statistics yet. The C chord comes in lesson 2; until then the five notes of the hand position are the thing to know by heart.', run: { type: 'round', keys: ['note:0', 'note:4', 'note:2', 'note:7', 'note:5', 'note:0', 'note:7', 'note:2', 'note:5', 'note:4'] } });
  else if (!out.length) {
    const basic = n >= 4 ? [C, G] : [C];
    out.push({ id: 'chords', key: 'chords:' + basic.join(','), score: 0.1, title: 'Chords: ' + basic.map((k) => itemLabel(k, blackNames)).join(', '), text: 'Chords in other octaves, mixed', why: 'No statistics yet. Finding a chord in any octave is the first habit to build.',
      chords: { weak: basic, rival: null }, was: null, run: { type: 'round', keys: chordDrill({ weak: basic, rival: null, total: 8 }) } });
  }

  // History: a weak spot that reached 85 % in two lessons in a row is closed for now; the same one is not
  // given more than three lessons in a row.
  const past = hist.map((h) => (h.blocks || []).find((b) => b.id === 'weak')).filter(Boolean);
  for (const c of out) {
    const mine = past.filter((b) => b.key === c.key).slice(-2);
    if (mine.length === 2 && mine.every((b) => b.res && b.res.rate >= 0.85)) c.score *= 0.3;
    const last3 = past.slice(-3);
    if (last3.length === 3 && last3.every((b) => b.key === c.key) && out.length > 1) c.score *= 0.2;
    c.last = mine.length ? mine[mine.length - 1].res : null;
  }
  return out.sort((a, b) => b.score - a.score);
}

/* ---------- the lesson plan ---------- */
const HL = { R: 'right hand', L: 'left hand', B: 'both hands' };
const reviewWhat = (n) => ([...taughtKeys(n)].some((k) => !k.startsWith('note:')) ? 'notes and chords you have learned' : 'notes you have learned');
const rangeText = (s, from, to) => (from === 0 && to >= bars(s).length ? 'all' : 'bars ' + (from + 1) + '–' + to);

// What a lesson may ask in Review: the five notes C D E F G (lesson 1 sits the hand on them) and every task a lesson
// before it taught (chords, progressions, staff). Intervals are not taught by any lesson, so they never appear.
export const REVIEW_NOTES = ['note:0', 'note:2', 'note:4', 'note:5', 'note:7'];
export function taughtKeys(n) {
  const set = new Set(REVIEW_NOTES);
  for (const l of LESSONS) if (l.n < n && l.nw && l.nw.keys) l.nw.keys.forEach((k) => set.add(k));
  return set;
}
// Pool for filling a Review block: the notes first, then what was taught, in teaching order.
export const reviewPool = (n) => [...taughtKeys(n)];

// Review list: what the previous lesson taught first, then the items that are due and already taught, at most three single notes.
export function reviewKeys({ items = {}, lesson, now = Date.now(), count = 9 } = {}) {
  const prev = LESSONS[lesson.n - 2];
  const first = prev && prev.nw && prev.nw.keys ? [...new Set(prev.nw.keys)] : [];
  const ok = taughtKeys(lesson.n);
  const due = Object.entries(items).filter(([k, s]) => ok.has(k) && s.n > 0 && (now - s.last) / DAY >= DUE_DAYS[s.box]).sort((a, b) => weight(b[1], now) - weight(a[1], now)).map(([k]) => k);
  const out = [];
  let notes = 0;
  for (const k of [...first, ...due]) {
    if (out.includes(k)) continue;
    if (/^(note|pitch):/.test(k) && ++notes > 3) continue;
    out.push(k);
    if (out.length >= count) break;
  }
  // do not put two tasks of one kind next to each other when there is a choice
  const kind = (k) => k.split(':')[0];
  for (let i = 1; i < out.length - 1; i++) if (kind(out[i]) === kind(out[i - 1])) { const j = out.findIndex((k, x) => x > i && kind(k) !== kind(out[i])); if (j > 0) [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

const songRun = (spec, songs, prog, th) => {
  const s = songs.find((x) => x.id === spec.song);
  if (!s) return null;
  const to = Math.min(spec.to, bars(s).length);
  let mode = spec.mode;
  if (mode === 'auto') mode = stage(modeStat(prog, s.id, rangeKey(spec.from, to), spec.hands), th, false) === 0 ? 'notes' : 'rhythm';
  return { s, run: { type: 'song', song: s.id, from: spec.from, to, hands: spec.hands, mode, hide: !!spec.hide, metro: mode === 'notes' } };
};

// The blocks of one lesson. n = lesson number, minutes = 10 | 20 | 30. Every lesson with new material has its New block,
// also the second or third one of a day (0.16.0: no Extra lesson).
export function planLesson({ n, minutes = 20, items = {}, log = [], prog = { songs: {}, log: [] }, songs = [], hist = [], th = DEFAULT_THRESHOLDS, now = Date.now(), blackNames = 'both' } = {}) {
  const lesson = LESSONS[Math.max(1, Math.min(LESSON_COUNT, n)) - 1];
  const min = [...(MIN[minutes] || MIN[20])];
  const withNew = !!lesson.nw && min[2] > 0;
  if (!withNew && min[2]) { min[4] += min[2] - 1; min[1] += 1; min[2] = 0; }
  const out = [];
  const attempt = attemptsOf(hist, lesson.n);

  // the lesson's own warm-up, another one already seen when the lesson is repeated
  const pick = pickWarmup(lesson, attempt);
  const w = songs.find((x) => x.id === 'wu-' + pick);
  if (w && min[0]) {
    const hands = pick === lesson.warm ? lesson.warmHands : w.hands || 'R';
    out.push({ id: 'warm', title: 'Warm-up', text: `${w.title} · ${HL[hands]}${pick === 'four' && hands === 'L' ? ': bass notes C G A F' : ''} · with the metronome`, min: min[0], run: { type: 'song', song: w.id, from: 0, to: bars(w).length, hands, mode: 'notes', hide: !!w.hide, metro: true } });
  }

  if (min[1]) {
    const keys = reviewKeys({ items, lesson, now });
    out.push({ id: 'review', title: 'Review', text: 'Review: ' + reviewWhat(lesson.n) + (keys.length >= 6 ? ' · ' + keys.length + ' tasks due' : ''), min: min[1], run: { type: 'round', keys, fill: 9 } });
  }

  if (withNew) {
    if (lesson.nw.keys) out.push({ id: 'new', title: 'New', text: lesson.title, min: min[2], run: { type: 'round', keys: lesson.nw.keys } });
    else { const r = songRun(lesson.nw, songs, prog, th); if (r) out.push({ id: 'new', title: 'New', text: lesson.title, min: min[2], run: r.run }); }
  }

  const spots = weakSpots({ items, log, prog, songs: songs.filter((s) => !s.warm && !s.drill), hist, now, blackNames, n: lesson.n });
  const weakBlock = (c) => ({ id: 'weak', title: 'Weak spot', text: c.title, why: c.why, key: c.key, last: c.last, ...(c.was ? { was: c.was } : {}), min: min[3], run: c.run });
  if (min[3]) out.push(weakBlock(spots[0]));

  const sg = songRun(lesson.song, songs, prog, th);
  const songBlock = () => ({ id: 'song', title: 'Song', text: `${sg.s.title} · ${rangeText(sg.s, sg.run.from, sg.run.to)} · ${HL[sg.run.hands]} · ${sg.run.mode === 'notes' ? 'Notes, then Rhythm' : 'Rhythm'}`, min: min[4], run: sg.run });
  if (sg && min[4]) out.push(songBlock());
  if (minutes === 30) {
    // a second weak spot, or more mixed review when the statistics name only one; then the song once more
    if (spots[1]) out.push(weakBlock(spots[1]));
    else out.push({ id: 'review', title: 'Review', text: 'More review: ' + reviewWhat(lesson.n), min: min[3], run: { type: 'round', keys: [], fill: 9 } });
    if (sg) out.push({ ...songBlock(), text: songBlock().text + ' · once more' });
  }

  // Play: the song of the previous lesson (already learned); in lesson 1 the warm-up with both hands.
  const prev = LESSONS[lesson.n - 2];
  const pl = prev ? songRun({ ...prev.song, mode: 'notes', hide: false }, songs, prog, th) : w ? { s: w, run: { type: 'song', song: w.id, from: 0, to: bars(w).length, hands: 'B', mode: 'notes', hide: false, metro: true } } : null;
  if (pl && min[5]) out.push({ id: 'play', title: 'Play', text: `${pl.s.title} · ${rangeText(pl.s, pl.run.from, pl.run.to)} · ${HL[pl.run.hands]} · play it through with the metronome`, min: min[5], run: { ...pl.run, metro: true } });
  // the blocks always add up to the chosen length: the last song block takes the difference
  const diff = minutes - out.reduce((x, b) => x + b.min, 0), ls = [...out].reverse().find((b) => b.id === 'song');
  if (diff && ls) ls.min = Math.max(2, ls.min + diff);
  return { lesson, minutes, withNew, blocks: out };
}

// Did the New block go well enough to open the next lesson? res = { n, ok } for tasks or { runs, clean } for a drill.
export function newPassed(res) {
  if (!res) return false;
  if (res.runs !== undefined) return res.clean >= 1;
  return res.n >= 3 && res.ok / res.n >= NEW_PASS;
}
// A lesson counts as passed when its New block went well; a lesson without new material when it was played to the end.
export function lessonPassed(plan, results, finished) {
  if (!plan.lesson.nw) return !!finished;
  if (!plan.withNew) return false;
  const i = plan.blocks.findIndex((b) => b.id === 'new');
  return newPassed(results[i]);
}

// "E♭ 4 of 6, was 2 of 6 · D 3 of 4" for a chord drill.
const chordsLine = (r, was) => Object.entries(r.by).map(([k, v]) => `${itemLabel(k)} ${v.ok} of ${v.n}` + (was && was[k] ? `, was ${was[k].ok} of ${was[k].n}` : '')).join(' · ');
const resText = (b) => {
  const r = b.res;
  if (!r) return 'Skipped';
  if (r.runs !== undefined) return b.id === 'warm' ? (r.even ? `Even · ${r.tempo} bpm` : r.runs ? `${r.runs} ${r.runs === 1 ? 'round' : 'rounds'} · not even yet` : 'Not played') : b.id === 'play' ? (r.runs ? 'Played' : 'Not played') : r.runs ? `${r.clean} clean of ${r.runs} ${r.runs === 1 ? 'try' : 'tries'}` : 'Not played';
  if (r.together !== undefined) return `${r.together} of ${r.n} together`; // lessons stored before 0.11.0
  if (r.by) return chordsLine(r, b.was);
  return r.n ? `${r.ok} of ${r.n} first try` : 'Not played';
};
// One line about a finished block for the sheet between blocks: "Five-finger walk · 4 runs, 3 clean".
export function blockLine(b, r) {
  const head = (b.text || b.title).split(' · ')[0];
  if (!r) return head;
  if (r.runs !== undefined) return head + ' · ' + r.runs + (r.runs === 1 ? ' try' : ' tries') + ', ' + r.clean + ' clean';
  if (r.together !== undefined) return head + ' · ' + r.together + ' of ' + r.n + ' together';
  return head + ' · ' + r.ok + ' of ' + r.n + ' first try';
}
// Three lines for the end of a lesson. rec = the stored lesson record, hist = records before it.
export function lessonSummary(rec, hist = []) {
  const blocks = rec.blocks.map((b) => ({ ...b, line: resText(b) }));
  const weak = rec.blocks.find((b) => b.id === 'weak' && b.res && b.res.n);
  const before = weak && [...hist].reverse().map((h) => (h.blocks || []).find((b) => b.id === 'weak' && b.key === weak.key && b.res && b.res.n)).find(Boolean);
  const wl = (b) => (b.res.together !== undefined ? `${b.res.together} of ${b.res.n} together` : `${b.res.ok} of ${b.res.n}`);
  let better = '';
  const sum = (o, f) => Object.entries(o).reduce((x, [, v]) => x + v[f], 0);
  if (weak && weak.res.by && weak.was && sum(weak.res.by, 'n') && sum(weak.res.by, 'ok') / sum(weak.res.by, 'n') > sum(weak.was, 'ok') / Math.max(1, sum(weak.was, 'n'))) better = `${chordsLine(weak.res, weak.was)}.`;
  else if (weak && before && weak.res.rate > before.res.rate) better = `${weak.text}: ${wl(weak)}, was ${wl(before)}.`;
  else {
    const good = rec.blocks.find((b) => b.id === 'new' && newPassed(b.res)) || rec.blocks.find((b) => b.id === 'song' && b.res && b.res.clean) || rec.blocks.find((b) => b.id === 'warm' && b.res && b.res.even) || rec.blocks.find((b) => b.res && b.res.n && b.res.rate >= 0.8);
    better = good ? `${good.title} · ${good.text}: ${resText(good).toLowerCase()}.` : 'You sat down and played. That is what counts today.';
  }
  const nw = rec.blocks.find((b) => b.id === 'new');
  let weakLine = '';
  if (nw && !newPassed(nw.res)) weakLine = `${nw.text}: not steady yet.`;
  else {
    const bad = rec.blocks.filter((b) => b.res && ((b.res.n && b.res.rate < 0.7) || (b.id === 'song' && b.res.runs && !b.res.clean))).sort((a, b) => (a.res.rate || 0) - (b.res.rate || 0))[0];
    weakLine = bad ? `${bad.title} · ${bad.text}: ${resText(bad).toLowerCase()}.` : 'Nothing stood out today.';
  }
  const next = LESSONS[Math.min(LESSON_COUNT, rec.n + 1) - 1], same = LESSONS[rec.n - 1];
  const tomorrow = rec.extra ? `Lesson ${currentLesson([...hist, rec])}: ${LESSONS[currentLesson([...hist, rec]) - 1].title}.`
    : rec.passed ? (rec.n >= LESSON_COUNT ? 'The course is done. Lessons go on as review with your weak spots.' : `Lesson ${next.n}: ${next.title}.`)
      : `Lesson ${same.n} again with a different warm-up${same.nw ? '. Nothing new until “' + same.title + '” is steady' : ''}.`;
  return { blocks, better, weak: weakLine, tomorrow };
}

// Display name of a warm-up id as used in LESSONS (the library itself lives in js/songs/lessonsongs.js).
export const WARM_TITLE = { walk: 'Five-finger walk', mirror: 'Mirror', skips: 'Skips', broken: 'Broken chords', circle: 'Circle progression', harp: 'Harp', hanon: 'Hanon lite', four: 'Four chords', alberti: 'Alberti', canon: 'Canon', scale: 'Scale song' };
