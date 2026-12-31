// Session generator (redesign stage 3): builds today's session fresh from the skill map, the piece and what was
// done today. Pure: no DOM, no clock. Four parts:
//   cold   first tries of the day on skills that are due a check (this replaces the warm-up)
//   tech   technique blocks of 4 minutes; the one that prepares today's bars sits right before the piece
//   piece  the next step of the piece (piece.js nextStep(song, prog, now, opts) -> { mode n|c|r|p, from, to, hands, why })
//   free   play what is known without hints
// Minutes: 10 = 1 / 4 / 4 / 1, 20 = 2 / 8 (two blocks) / 8 / 2, 30 = 3 / 12 (three blocks) / 12 / 3.
// What goes into the technique blocks, in this order: skills today's bars need that are not Practiced (pulled forward
// through their own prerequisites; the piece itself is never blocked); skills that failed a cold check; the next skill
// of the track with the least time this week; new skills whose prerequisites are ready while the track has fewer
// than three open ones. No lesson numbers, no calendar limit, nothing done today comes back the same day.
// Every block carries one line of why.

import { DAY } from './adaptive.js';
import { dayOf } from './session.js';
import { bars } from './song.js';
import { nextStep as pieceNextStep, PIECE_MODES } from './piece.js';
import { pieceLesson } from './ladder.js';
import { BASICS } from './patterns.js';
import { pieceNeeds, needSkills } from './needs.js';
import { srFragPool, srCheckLen } from './sread.js';
import { SKILLS, DRILLS_NOW, MAX_OPEN_SKILLS, skillOf, allSkills, skillState, isPracticed as practiced, openSkills, coldDue, coldOverdue, fragmentSkills, trackTitle, isOptional, knownSkills, KNOWN } from './skills.js';

// Lesson lengths (0.34.0, Viktor 2026-12-12: "Предусмотреть длительность 15, 20, 30, 45 и 60 минут"); 10 stays for
// "Another 10 min" and for a length picked before 0.34.0.
export const SESSION_LENGTHS = [10, 15, 20, 30, 45, 60];
// Minutes of the short drill before the piece when its left-hand pattern is ahead of the map.
export const AHEAD_MIN = 2;
const FREED_MAX = 20; // minutes: up to here what he knows leaves its minutes to the piece
// Sections of a lesson, in order, and their minutes by length (0.34.0). 30: 3 warm-up and keyboard orientation (the
// first tries of the day when something is due), 5 notes and weak spots, 5 staff, 3 chords or hands together, 14 the
// piece; one of the five notes minutes is the check without help before the piece. Reading is in every lesson, also
// while he is weak at it (the course makes the task simpler then). No rhythm section (0.78.0, Viktor 2026-12-24: the
// separate rhythm exercises are optional); its minutes went to the piece.
//   warm    the first tries of the day (review); without any, its minutes join the notes block
//   notes   Keyboard: a skill that failed its check, one the piece needs, the next one, else a review
//   read    Reading (Staff course), hands  Harmony or Coordination
//   check   first tries without help on what this lesson trained (none in the quick 10 min)
//   piece   the piece lesson (listen, with notes, new bars, from memory, join, from the start = music)
export const SESSION_PARTS = {
  10: { warm: 1, notes: 1, read: 2, hands: 0, check: 0, piece: 6 },
  15: { warm: 1, notes: 2, read: 3, hands: 0, check: 1, piece: 8 },
  20: { warm: 2, notes: 3, read: 3, hands: 2, check: 1, piece: 9 },
  30: { warm: 3, notes: 4, read: 5, hands: 3, check: 1, piece: 14 },
  45: { warm: 4, notes: 6, read: 7, hands: 5, check: 2, piece: 21 },
  60: { warm: 5, notes: 8, read: 9, hands: 7, check: 2, piece: 29 },
};
// Tracks of each technique section.
export const SECTION_TRACKS = { notes: ['kb'], read: ['rd'], hands: ['ha', 'co'] };
// New keys, chords or hand skills (not started yet) one lesson may open, by length, the piece's new bars counted as one:
// never new notes, new bars and a new chord all at once (Viktor 2026-12-12: "Не повышать одновременно темп, количество новых нот и ритмическую сложность").
const BASIC_SHAPES = ['ha.shape.major:C', 'ha.shape.major:F', 'ha.shape.major:G', 'ha.shape.minor:A'];
export const NEW_MAX = { 10: 1, 15: 1, 20: 2, 30: 2, 45: 3, 60: 3 };
// The old name (0.31.0): the reading block is a section now.
export const READ_MIN = { 10: 2, 15: 3, 20: 3, 30: 5, 45: 7, 60: 9 };
const MAIN_TRACKS = ['ha', 'rh', 'co'];
// Practiced on the map, or answered right 9 times of the last 10 (0.101.0, skills.js knownSkills, put on data by buildSession):
// both open what builds on the skill, and neither is trained again.
const isPracticed = (data, id) => practiced(data, id) || !!(data.known && data.known.has(id));
// Rough seconds one cold check takes, to fill the cold part.
const COLD_SEC = { tasks: 8, feel: 30, drill: 25, pattern: 30, runs: 40, recall: 45, perf: 60, tempo: 45 };

export const shortTitle = (s) => s.title.split(' (')[0].split(' · ')[0];
export const barsText = (from, to) => (to - from === 1 ? 'bar ' + (from + 1) : 'bars ' + (from + 1) + '–' + to);
const ago = (t, now, tzMin) => { const d = dayOf(now, tzMin) - dayOf(t, tzMin); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
const real = (s) => !s.warm && !s.drill;
const handsOf = (song) => (['R', 'L'].every((h) => song.notes.some((x) => x.h === h)) ? 'B' : song.notes.some((x) => x.h === 'L') ? 'L' : 'R');

// Song modes are named as in piece.js: n Learn, c Recall, r Rhythm, p Performance.
const SONG_MODE = { recall: 'c', perf: 'p', tempo: 'r' };

// The drill that trains a skill with what the app can run today, or null.
export function drillFor(skill, drills = DRILLS_NOW) {
  const c = skill.check;
  if (c.type === 'recall' || c.type === 'perf' || c.type === 'tempo') {
    const kind = c.type === 'tempo' ? 'song' : c.type;
    return drills.includes(kind) ? { kind, song: c.song, from: c.from || 0, to: c.to, hands: c.hands, mode: SONG_MODE[c.type] } : null;
  }
  return skill.drills.find((d) => drills.includes(d.kind) && (!RUNNABLE[d.kind] || RUNNABLE[d.kind](d))) || null;
}
// Drill kinds that cover only part of what a skill row may ask: Rhythm patterns has the Basics (and the click that drops
// out for `fade`), so a tag no Basics pattern has (lh-eighths, free, dotted, ties, 6/8) is not runnable yet.
const RUNNABLE = { patterns: (d) => (d.tags || []).some((t) => t === 'fade' || BASICS.some((p) => p.tags.includes(t))) };

// Map sessions (course 2) of today and the skills their technique blocks trained.
const sessionsOf = (history, now, tzMin) => (history || []).filter((x) => x && x.course === 2 && dayOf(x.t, tzMin) === dayOf(now, tzMin));
// A block of a stored session that was really played: reached, and something was counted or at least 20 s went by.
// A session ended in block 1 leaves the other blocks for the next session of the day.
export const blockPlayed = (rec, i) => { const b = (rec.blocks || [])[i]; return !!b && (rec.reached === undefined || i < rec.reached) && ((b.n || 0) > 0 || (b.ms || 0) > 20000); };
const doneToday = (history, now, tzMin) => new Set(sessionsOf(history, now, tzMin).flatMap((x) => (x.blocks || []).filter((b, i) => b.id === 'tech' && b.skill && blockPlayed(x, i)).map((b) => b.skill)));

// Time per track over the last week, from the map sessions: { kb, rh, ha, co, re, rd } in ms.
export function trackTime(history, now, days = 7) {
  const out = { kb: 0, rh: 0, ha: 0, co: 0, re: 0, rd: 0 };
  for (const x of history || []) if (x && x.course === 2 && now - x.t < days * DAY && now >= x.t) for (const b of x.blocks || []) if (b.track in out) out[b.track] += b.ms || 0;
  return out;
}

// The lowest step of a track that still has a core skill to practice (6 = all done).
const frontier = (data, track, drills) => SKILLS.filter((s) => s.track === track && !isPracticed(data, s.id) && drillFor(s, drills)).reduce((a, s) => Math.min(a, s.step), 6);

// The first skill on the way to `skill` that is not Practiced and can be drilled: a prerequisite before the skill
// itself, so a piece ahead of the map pulls its missing skills forward in an order that can be learned.
// Returns the skill, WAIT when that step is already taken today (nothing to add until it is Practiced), or null.
// A prerequisite the app cannot drill yet does not hold the skill back.
const WAIT = 'wait';
function firstUnmet(data, skill, drills, skip, seen = new Set()) {
  if (!skill || isOptional(skill) || seen.has(skill.id) || isPracticed(data, skill.id)) return null;
  seen.add(skill.id);
  for (const id of skill.needs) { const x = firstUnmet(data, skillOf(id), drills, skip, seen); if (x) return x; }
  if (!drillFor(skill, drills)) return null;
  return skip.has(skill.id) ? WAIT : skill;
}

// Next skill of a track: the way to its first skill that is not Practiced, which may lead into another track
// (a Harmony skill that waits for the white keys gives a Keyboard block). A skill already started comes before a new
// one, and a new one opens only while its track has fewer than MAX_OPEN_SKILLS open. Open skills that wait for an
// unmet prerequisite are not counted (0.34.0): a key or a staff note shared by several rows introduces skills far ahead
// (staff:60 is in C4 D4 E4, in C4 to F5 and in the clefs in turns), and counting them closed the track for good.
const readyOpen = (data, track, drills) => openSkills(data, track).filter((s) => s.needs.every((id) => isPracticed(data, id) || !drillFor(skillOf(id), drills)));
function nextInTrack(data, track, drills, skip) {
  const cands = [];
  for (const s of SKILLS) {
    if (s.track !== track || isPracticed(data, s.id)) continue;
    const x = firstUnmet(data, s, drills, skip);
    if (x && x !== WAIT && x.core && !cands.includes(x)) cands.push(x);
  }
  return cands.find((x) => skillState(data, x.id) === 'I') || cands.find((x) => readyOpen(data, x.track, drills).length < MAX_OPEN_SKILLS) || null;
}

// Which song the session works on: the one asked for, else the piece worked on last, else the first Repertoire skill
// of the map that is not Practiced, else the first song. A run inside a session whose piece was another song (a cold
// check of Ode on a Shchedryk day) does not change the piece. Runs of a left-hand pattern (`ode~chord1`) count for
// their piece.
// 0.55.0 (thread G, plan "Lessons from the main piece"): `main` is the piece he chose himself (cfg.mainSong, in Songs or
// on Today); it comes before the piece played last and before the first piece of the map, also when it is "Songs only"
// (an object or an id). A piece that is not found falls back to the old choice.
const baseId = (id) => String(id || '').split('~')[0];
export function pickSong({ data, prog, songs = [], song = null, main = null }) {
  const list = songs.filter(real);
  if (song) return typeof song === 'string' ? list.find((s) => s.id === baseId(song)) || null : song;
  const m = main && (typeof main === 'string' ? songs.find((s) => s.id === baseId(main)) : main);
  if (m && m.notes) return m;
  // a piece that is Retained as a whole is done: the session moves on
  const whole = (id) => SKILLS.find((k) => k.check.type === 'perf' && k.check.song === id) || skillOf('re.song.' + id);
  const done = (id) => skillState(data, whole(id).id) === 'R';
  const log = (prog && prog.log) || [];
  const ses = ((data && data.lessons) || []).filter((x) => x && x.course === 2 && Number.isFinite(x.t));
  const aside = (e) => ses.some((x) => e.t >= x.t && e.t <= (x.end || x.t) && !(x.blocks || []).some((b) => (b.id === 'piece' || b.id === 'free') && baseId(b.song) === baseId(e.song)));
  for (let i = log.length - 1; i >= 0; i--) {
    if (!log[i] || aside(log[i])) continue;
    // runs of the old Shchedryk arrangement (moved to shchedryk-v1 in 0.29.0) and the old Nuvole Bianche (nuvole-bianche-v1,
    // 0.63.0) still say which piece he works on
    const b0 = baseId(log[i].song), s = list.find((x) => x.id === (b0 === 'shchedryk-v1' ? 'shchedryk' : b0 === 'nuvole-bianche-v1' ? 'nuvole-bianche' : b0));
    if (s) { if (done(s.id)) break; return s; }
  }
  for (const k of SKILLS) if (k.track === 're' && k.check.song && !isPracticed(data, k.id)) { const s = list.find((x) => x.id === k.check.song); if (s && !done(s.id)) return s; }
  return list.find((s) => !done(s.id)) || list[0] || null;
}

const barStat = (prog, song, b, hands, mode) => ((((prog && prog.songs && prog.songs[song.id]) || {}).bars || {})[b] || {})[hands]?.[mode] || null;

// Stand-in for the piece engine while the app has no Recall: the first phrase that is not known yet, in Learn, and
// two clean Learn runs in a row move on to the next phrase. With Recall it asks for two clean runs from memory, and
// a piece known phrase by phrase is played whole (in Performance when the app has it).
export function fallbackStep(song, prog, drills = DRILLS_NOW) {
  const hands = handsOf(song), total = bars(song).length, recall = drills.includes('recall');
  const phrases = song.phrases && song.phrases.length ? song.phrases : [{ from: 0, to: total }];
  for (const p of phrases) {
    const bs = Array.from({ length: p.to - p.from }, (_, i) => p.from + i);
    if (bs.every((b) => (barStat(prog, song, b, hands, recall ? 'c' : 'n') || {}).streak >= 2)) continue;
    const learned = bs.every((b) => (barStat(prog, song, b, hands, 'n') || {}).clean >= 1);
    return learned && recall ? { mode: 'c', from: p.from, to: p.to, hands, why: 'Clean with the timeline, not yet from memory' }
      : { mode: 'n', from: p.from, to: p.to, hands, why: learned ? 'One more clean try, then the next bars' : 'The next bars of the piece' };
  }
  return { mode: drills.includes('perf') ? 'p' : 'n', from: 0, to: total, hands, why: 'Every phrase is known: the whole piece in one go' };
}

// The step of the piece to play now. nextStep = the piece engine (default: piece.js once the app has Recall, the
// stand-in above until then); no answer from it (nothing due) also falls back. recent = steps of this session, for
// the engine's repeat rules. A mode the app cannot run yet is played in Learn with the hints hidden.
export function pieceStep(song, prog, { now = 0, tzMin = 0, drills = DRILLS_NOW, nextStep = null, recent = [] } = {}) {
  const ask = nextStep || (drills.includes('recall') ? pieceNextStep : null);
  const step = (ask && ask(song, prog, now, { tzMin, recent })) || fallbackStep(song, prog, drills);
  const can = step.mode === 'c' ? drills.includes('recall') : step.mode === 'p' ? drills.includes('perf') : true;
  return can ? step : { ...step, mode: 'n', hide: true };
}

// Bars to play without hints at the end: the longest stretch from the start already clean from memory (Recall or
// Performance), else today's bars. A clean run with the notes shown (Learn, Rhythm) is not a play-through without the
// app (2026-12-11: bars 1-16 without stops after only Learn runs).
function knownStretch(song, prog, hands, step) {
  const total = bars(song).length;
  let to = 0;
  while (to < total && ['c', 'p'].some((m) => (barStat(prog, song, to, hands, m) || {}).clean >= 1)) to++;
  return to >= 2 ? { from: 0, to, known: true } : { from: step.from, to: step.to, known: false };
}

// The closing play-through: what is clean from memory in Performance, else today's bars (step = { from, to, hands } of
// the piece block) in Learn with the key names hidden, something he can play. The session asks again when the piece
// block ends, with the bars the block really worked on.
// Performance always plays the piece's final hands and opens what the piece engine offers in that mode (the phrases
// ready from the start, a section, the whole piece), so the block names exactly those bars (app.js perfRange): a block
// that promised bars 1–8 and opened bars 1–4 counted no run and never ended.
export function freePart(piece, prog, step, { drills = DRILLS_NOW, min = 1, now = 0, tzMin = 0 } = {}) {
  const base = { part: 'free', min, track: 're', song: piece.id, hide: true };
  if (drills.includes('perf')) {
    const fin = handsOf(piece), st = pieceNextStep(piece, prog, now, { mode: 'p', tzMin });
    const k = st ? { from: st.from, to: st.to, known: true } : knownStretch(piece, prog, fin, step);
    if (k.known) return { ...base, mode: 'p', from: k.from, to: k.to, hands: fin, why: 'Can you play ' + barsText(k.from, k.to) + ' without the app?' };
  }
  return { ...base, mode: 'n', from: step.from, to: step.to, hands: step.hands, why: 'Today\'s bars once more, key names hidden' };
}

// Builds a session. data = progress (items, log, skills, lessons), prog = song progress, songs = every song the app
// has (pieces, warm-ups, drills), song = the piece asked for (optional), nextStep = piece engine (see pieceStep),
// drills = drill kinds the app can run, history = session records (default data.lessons), cold = a cold part to keep
// (when the technique is planned again after the cold check).
// Returns { t, min, song, parts: [{ part, min, why, ... }] }:
//   cold   { items: [{ skill, title, drill, sec, why }] }
//   tech   { track, skill, title, drill, src: 'piece' | 'failed' | 'balance' | 'open' | 'new' }
//   piece  { song, mode, from, to, hands } plus what the piece engine adds (kind, bar, slow, tempo, alt ...)
//   free   { song, mode, from, to, hands, hide }   mode p (Performance) or, until the app has it, n with hints hidden
// only = 'piece': the piece lesson outside a session (0.26.0, Today's "Lesson: <piece>"): the piece part alone, about
// `minutes` long, with a 2-minute drill first when a skill its bars need is not met yet (src 'piece'); kind 'piece'.
// The piece part carries `ladder` (ladder.js pieceLesson: listen, remind, new bars, from memory, join, from the start)
// once the app has Recall; its From the start step is the play-through, so no separate free part is planned then.
export function buildSession({ data = {}, prog = null, songs = [], song = null, nextStep = null, minutes = 20, now = Date.now(), tzMin = 0, drills = DRILLS_NOW, history = null, cold = null, ahead = null, only = null, ladder: lad = true, poolOf = null, main = null } = {}) {
  const known = knownSkills(data, tzMin);
  data = { ...data, known };
  if (only === 'piece') return pieceOnly({ data, prog, songs, song, main, nextStep, minutes, now, tzMin, drills });
  const min = SESSION_PARTS[minutes] ? minutes : 20;
  const plan = SESSION_PARTS[min];
  const hist = history || data.lessons || [];
  const sk = data.skills || {};
  const piece = pickSong({ data, prog, songs, song, main });
  // thread G: a piece he chose himself makes the lesson lean (see `lean` below)
  const lean = !!(main && piece && piece.id === (typeof main === 'string' ? baseId(main) : main.id));
  // 0.45.0: the notes of this piece that stopped the player (app: srPiecePool); the Reading block ends with them when there are some
  const pool = poolOf && piece ? poolOf(piece) : null;
  // a fragment of this piece that failed its cold check comes back first, from memory
  const lost = piece && allSkills(data, songs).filter((s) => s.track === 're' && s.check.song === piece.id && sk[s.id] && sk[s.id].fail && drillFor(s, drills)).sort((a, b) => sk[a.id].fail - sk[b.id].fail)[0];
  const step = !piece ? null : lost ? { mode: SONG_MODE[lost.check.type], from: lost.check.from || 0, to: lost.check.to || bars(piece).length, hands: lost.check.hands, why: 'Missed in the check ' + ago(sk[lost.id].fail, now, tzMin) }
    : pieceStep(piece, prog, { now, tzMin, drills, nextStep });
  // the piece lesson; a front lesson (0.30.0: new bars further on than memory) teaches its own bars, so what they need
  // is read from there
  const ladder = lad && step && drills.includes('recall') ? pieceLesson(piece, prog, { now, tzMin, step: lost ? step : null, nextStep, pat: data.pat || {} }) : null;
  const fstep = ladder && ladder.kind === 'front' ? { ...step, from: ladder.focus.from, to: ladder.focus.to } : step;
  // what the bars need is read from the whole phrase the step belongs to, with every hand of the piece: one bar or one
  // hand of it, drilled alone, does not show the hand move or the bass that comes with the rest
  const over = step ? (piece.phrases || []).filter((p) => p.from < fstep.to && p.to > fstep.from) : [];
  const span = step ? { from: Math.min(fstep.from, ...over.map((p) => p.from)), to: Math.max(fstep.to, ...over.map((p) => p.to)) } : null;
  const frag = step ? fragmentSkills(piece, span.from, span.to, handsOf(piece)) : [];
  const where = step ? barsText(span.from, span.to) + ' of ' + shortTitle(piece) : '';
  // thread G: what the fragment asks of the eyes and the hands (pieceNeeds) points to more skills of the map, each with
  // an example from the piece itself; they follow the skills fragmentSkills names (the general course goes on, the piece
  // only decides the order and the examples)
  const nsk = step ? needSkills(pieceNeeds(piece, span.from, span.to), piece).filter((x) => skillOf(x.id)) : [];
  const egOf = new Map(nsk.map((x) => [x.id, x.eg]));
  // the notes of the Reading block's last task: trouble notes first, then the notes of the fragment in work that he can
  // already read (a staff range not taught yet is not asked)
  const readable = (n) => (n.clef === 'treble' ? (n.m >= 79 ? isPracticed(data, 'rd.tr.hi') : isPracticed(data, 'rd.steps')) : n.m >= 62 ? isPracticed(data, 'rd.bs.up') : n.m >= 53 ? isPracticed(data, 'rd.bs.f3') : n.m >= 43 ? isPracticed(data, 'rd.bass') : isPracticed(data, 'rd.bs.lo'));
  const readPool = (() => {
    const out = pool && pool.notes ? pool.notes.slice(0, 12) : [];
    if (!step || out.length >= 6) return out;
    for (const f of srFragPool(piece, span.from, span.to, bars(piece))) if (out.length < 12 && readable(f) && !out.some((x) => x.m === f.m && x.clef === f.clef)) out.push(f);
    return out;
  })();

  // ---- cold part
  let coldPart = cold;
  if (!coldPart) {
    // what he knows is checked once a week, not on the days of the map (also when the last check slipped: 9 of 10 is known):
    // one such check a lesson, the longest not asked, after the checks of what he does not know yet
    const mine = (s) => !isOptional(s) && (s.core || frag.includes(s.id)) && drillFor(s, drills);
    const week = [...known.keys()].map(skillOf).filter((s) => mine(s) && sk[s.id] && dayOf(now, tzMin) - known.get(s.id) >= KNOWN.days).sort((a, b) => known.get(a.id) - known.get(b.id)).slice(0, 1);
    const due = allSkills(data, songs).filter((s) => mine(s) && !known.has(s.id) && coldDue(sk[s.id], now, tzMin))
      .sort((a, b) => frag.includes(b.id) - frag.includes(a.id) || coldOverdue(sk[b.id], now, tzMin) - coldOverdue(sk[a.id], now, tzMin) || (sk[a.id].p || 0) - (sk[b.id].p || 0));
    const items = [];
    let left = plan.warm * 60;
    for (const s of [...due, ...week]) {
      const sec = (COLD_SEC[s.check.type] || 20) * (s.check.type === 'tasks' ? s.check.cold || 1 : 1);
      if (items.length && sec > left) continue;
      left -= sec;
      const rec = sk[s.id];
      const last = Math.max(rec.cold || 0, rec.p || 0);
      items.push({ skill: s.id, title: s.title, drill: drillFor(s, drills), sec, n: s.check.type === 'tasks' ? s.check.cold || 1 : 1,
        why: known.has(s.id) ? 'You know it: one check a week' : frag.includes(s.id) ? 'Needed for ' + where : rec.ok ? 'Not checked for ' + (dayOf(now, tzMin) - dayOf(last, tzMin)) + ' days' : 'Worked ' + ago(last, now, tzMin) + ': did it stay?' });
      if (left <= 0) break;
    }
    if (items.length) coldPart = { part: 'cold', min: due.length ? plan.warm : 1, items, why: 'The first try of the day shows what stayed' };
  }

  // ---- sections (0.34.0): notes, read, hands; then the check, the piece
  const skip = doneToday(hist, now, tzMin);
  const mins = { ...plan };
  const time = trackTime(hist, now);
  // the piece brings new bars today: one new skill less opens (never new notes, new bars and more at once)
  const newBars = ladder ? ladder.steps.some((x) => x.id === 'new') : !!step && step.mode === 'n';
  // level of a track: the share of its first two steps that is Practiced; a staff far behind the keyboard gets minutes of
  // the notes block (Viktor 2026-12-12: finds the keys, cannot read the staff yet)
  const level = (t) => { const xs = SKILLS.filter((x) => x.track === t && x.step <= 2 && drillFor(x, drills)); return xs.length ? xs.filter((x) => isPracticed(data, x.id)).length / xs.length : 1; };
  if (mins.notes >= 2 && level('kb') - level('rd') >= 0.34) { const k = Math.min(mins.notes - 1, Math.max(1, Math.round(min / 30))); mins.notes -= k; mins.read += k; }
  const secOf = (t) => Object.keys(SECTION_TRACKS).find((k) => SECTION_TRACKS[k].includes(t)) || 'hands';
  const picks = {};
  // would the map alone have picked something he knows for this section?
  function knownPick(sec) {
    if (!known.size) return false;
    const map = { ...data, known: null }, tracks = SECTION_TRACKS[sec];
    for (const id of [...frag, ...nsk.map((x) => x.id)]) { const x = firstUnmet(map, skillOf(id), drills, skip); if (x && x !== WAIT && tracks.includes(x.track)) return known.has(x.id); }
    const lostOne = Object.keys(sk).filter((id) => sk[id].fail && !skip.has(id)).map(skillOf).find((x) => x && tracks.includes(x.track) && !isOptional(x) && drillFor(x, drills));
    if (lostOne) return known.has(lostOne.id);
    const x = tracks.map((t) => nextInTrack(map, t, drills, skip)).find(Boolean);
    return !!x && known.has(x.id);
  }
  let fresh = newBars ? 1 : 0;
  // thread G (plan "Simpler lessons, one topic per sitting"): a lesson of a piece he chose himself opens one new idea
  // (the new bars of the piece count as it; staff counts too) and has at most four sections
  const newMax = lean ? 1 : NEW_MAX[min];
  const isNew = (x) => !skillState(data, x.id);
  const take = (sec, x, src, why, { force = false, again = false } = {}) => {
    if (!x || picks[sec] || (skip.has(x.id) && !again) || !mins[sec] && !force) return false;
    // the staff comes in every lesson (its course paces the new material itself): only new keys, chords and the piece's
    // new bars count towards NEW_MAX
    const counts = isNew(x) && (lean || sec !== 'read');
    if (counts && !force && fresh >= newMax) return false;
    if (counts) fresh++;
    skip.add(x.id);
    picks[sec] = { s: x, src, why };
    return true;
  };
  // a section with no minutes in this length lends one from the piece and one from reading
  const lend = (sec) => { if (mins[sec]) return; mins[sec] = 2; mins.piece -= 1; mins.read -= 1; };
  // 0.101.0: in a lesson of FREED_MAX minutes or less a section that would have asked something he knows gives its minutes to
  // the piece; a longer lesson takes the next skill he does not know yet
  const freed = min <= FREED_MAX ? new Set(['notes', 'hands'].filter((sec) => mins[sec] && knownPick(sec))) : new Set();
  // 1. what today's bars need (the piece is never blocked)
  const wants = [...frag, ...nsk.map((x) => x.id).filter((id) => !frag.includes(id))];
  for (const id of wants) {
    const x = firstUnmet(data, skillOf(id), drills, skip);
    if (!x || x === WAIT) continue;
    const sec = secOf(x.track);
    if (picks[sec] || freed.has(sec)) continue;
    lend(sec);
    const eg = egOf.get(id);
    take(sec, x, 'piece', 'Needed for ' + where + (eg ? ': ' + eg : '') + (eg && x.id !== id ? ' (the step before it)' : ''), { force: true });
  }
  // 2. what failed its check
  const failed = allSkills(data, songs).filter((x) => x.track !== 're' && !isOptional(x) && sk[x.id] && sk[x.id].fail && !known.has(x.id) && (x.core || frag.includes(x.id)) && drillFor(x, drills)).sort((x, y) => sk[y.id].fail - sk[x.id].fail);
  for (const x of failed) if (!freed.has(secOf(x.track))) take(secOf(x.track), x, 'failed', 'Missed in the check ' + ago(sk[x.id].fail, now, tzMin));
  // 3. the next skill of each section; Harmony and Coordination by the least time this week
  const nextOf = (t, sk2 = skip) => nextInTrack(data, t, drills, sk2);
  const review = (t) => SKILLS.filter((x) => x.track === t && isPracticed(data, x.id) && !known.has(x.id) && !skip.has(x.id) && drillFor(x, drills) && !coldDue(sk[x.id], now, tzMin) && x.check.type !== 'later' && x.needs.every((id) => isPracticed(data, id) || !drillFor(skillOf(id), drills))).sort((x, y) => (sk[x.id].t || 0) - (sk[y.id].t || 0))[0];
  const hands = ['ha', 'co'].sort((x, y) => time[x] - time[y] || frontier(data, x, drills) - frontier(data, y, drills));
  // a chord by name waits while the next basic chord (C F G Am, in this order) is not even introduced: open its tones
  // and shape first (Viktor 2026-12-13: lessons ran only C and F by name, again and again, with notes stuck in)
  const nextShape = (x) => {
    if (!x || !x.id.startsWith('ha.name.')) return null;
    return BASIC_SHAPES.map(skillOf).find((s) => s && !skillState(data, s.id) && !skip.has(s.id) && drillFor(s, drills) && s.needs.every((id) => isPracticed(data, id))) || null;
  };
  const plain = (sec, x, t) => (!x ? '' : x.track !== t ? 'The next ' + trackTitle(t) + ' skill builds on this'
    : skillState(data, x.id) ? 'Started ' + ago(sk[x.id].i || now, now, tzMin) + ', not steady yet'
      : sec === 'hands' && !time[t] ? 'No ' + trackTitle(t) + ' practice this week yet' : 'Next skill: what it builds on is ready');
  for (const sec of ['read', 'notes', 'hands']) {
    if (picks[sec] || !mins[sec] || freed.has(sec)) continue;
    for (const t of sec === 'hands' ? hands : SECTION_TRACKS[sec]) {
      const x = nextOf(t), sh = sec === 'hands' ? nextShape(x) : null;
      if (sh && take(sec, sh, 'new', 'The next basic chord: ' + sh.title.split(':')[0] + ' joins the chords you mix')) break;
      if (x && take(sec, x, sec === 'hands' && t === hands[0] && x.track === t ? 'balance' : skillState(data, x.id) ? 'open' : 'new', plain(sec, x, t))) break;
    }
    // nothing new to open (or enough new today): a review of something Practiced keeps it fresh
    if (!picks[sec]) for (const t of sec === 'hands' ? hands : SECTION_TRACKS[sec]) if (take(sec, review(t), 'review', 'Review: keeps it fresh')) break;
  }
  // reading in every lesson, also when every reading skill was done today: the Staff course goes on where it stopped
  if (!picks.read && mins.read) { const x = lean && fresh >= newMax ? review('rd') || nextOf('rd', new Set()) : nextOf('rd', new Set()) || review('rd'); if (x && x.track === 'rd') take('read', x, 'daily', 'The staff in every lesson, a few minutes', { force: true, again: true }); }
  // a lean lesson keeps the piece and three more sections (plan: reading, a skill the piece needs, ...): the staff first
  // (every lesson), what the piece's bars need, the first tries of the day, a failed check, then keys and hands; the
  // check without help takes a section only when one is left
  const SLOTS = 3;
  let checkOk = true;
  if (lean) {
    const rank = (k) => (k === 'read' ? 0 : picks[k].src === 'piece' ? 1 : picks[k].src === 'failed' ? 4 : 5);
    const cands = [...Object.keys(picks).map((k) => ({ k, r: rank(k) })), ...(coldPart && !cold ? [{ k: 'cold', r: 2 }] : [])].sort((a, b) => a.r - b.r);
    const keep = new Set(cands.slice(0, SLOTS).map((x) => x.k));
    for (const k of Object.keys(picks)) if (!keep.has(k)) delete picks[k];
    if (!keep.has('cold') && coldPart && !cold) coldPart = null;
    checkOk = cands.length < SLOTS;
  }
  // always in this order (keys, staff, hands together), whatever prepares the piece: the notes block warms up
  const order = ['notes', 'read', 'hands'].filter((k) => picks[k]);
  const tech = order.map((k) => { const p = picks[k]; return { part: 'tech', sec: k, min: mins[k], track: p.s.track, skill: p.s.id, title: p.s.title, drill: drillFor(p.s, drills), src: p.src, why: p.why, ...(k === 'read' && readPool.length ? { pool: readPool } : {}) }; });
  // warm-up minutes without first tries to check: the keyboard block starts the lesson with them (orientation)
  let spare = 0;
  // (the minutes of checks that what he knows no longer needs go to the piece)
  if (coldPart && !cold) spare += mins.warm - coldPart.min;
  else if (!coldPart && [...known.keys()].some((id) => coldDue(sk[id], now, tzMin))) spare += mins.warm;
  else if (!coldPart) { const kb = tech.find((x) => x.sec === 'notes') || tech[0]; if (kb) kb.min += mins.warm; else spare += mins.warm; }
  for (const k of ['notes', 'read', 'hands']) if (!picks[k]) spare += mins[k];
  // a left-hand pattern picked ahead of the map ("Use anyway", accompaniment): a 2-minute drill of the first skill it
  // still needs goes right before the piece, its minutes taken from the piece
  // (a technique block that already drills it moves right before the piece and says why)
  const want = step && ahead && ahead[piece.id];
  let prep = null;
  for (const id of (want && want.need) || []) {
    const x = firstUnmet(data, skillOf(id), drills, new Set());
    if (!x || x === WAIT) continue;
    const why = 'Your left-hand pattern for ' + shortTitle(piece) + ' needs it';
    const at = tech.findIndex((t) => t.skill === x.id);
    if (at >= 0) { const [t] = tech.splice(at, 1); tech.push({ ...t, src: 'ahead', why }); }
    else prep = { part: 'tech', min: AHEAD_MIN, track: x.track, skill: x.id, title: x.title, drill: drillFor(x, drills), src: 'ahead', why };
    break;
  }
  // ---- the check: first tries without help on what this lesson trained (reading and keys first: quick tasks)
  let check = null;
  if (mins.check && !checkOk) { spare += mins.check; mins.check = 0; }
  if (mins.check) {
    const items = [];
    let left = mins.check * 60;
    for (const k of ['read', 'notes', 'hands']) {
      const p = picks[k];
      if (!p) continue;
      const d = drillFor(p.s, drills);
      if (!(p.s.check.type === 'tasks' || (d && d.kind === 'sread'))) continue;
      const n = Math.max(2, p.s.check.cold || 2), sec = d.kind === 'sread' ? 6 * srCheckLen(d.unit, n) : COLD_SEC.tasks * n;
      if (items.length && sec > left) continue;
      left -= sec;
      items.push({ skill: p.s.id, title: p.s.title, drill: d, sec, n, why: 'Without help: what stayed from this lesson' });
      if (left <= 0) break;
    }
    if (items.length) check = { part: 'check', min: mins.check, items, why: 'A check without help: what you learned today, on your own' };
    else spare += mins.check;
  }
  const parts = [...(coldPart ? [coldPart] : []), ...tech, ...(check ? [check] : []), ...(prep ? [prep] : [])];
  const taken = prep ? prep.min : 0;
  const pieceMin = mins.piece + spare - taken;
  // lad = false: the step-by-step piece block of 0.19-0.25 (kept for tests of the piece engine's path and old records)
  if (ladder) parts.push(ladderPart(piece, ladder, pieceMin));
  else if (step) {
    const fm = Math.max(1, Math.round(pieceMin / 5));
    parts.push({ part: 'piece', min: pieceMin - fm, track: 're', song: piece.id, ...step, why: step.why || 'The next step of ' + shortTitle(piece) });
    parts.push(freePart(piece, prog, step, { drills, min: fm, now, tzMin }));
  } else if (tech.length) tech[tech.length - 1].min += pieceMin;
  return { t: now, min, song: piece ? piece.id : null, parts };
}

// The piece part of a lesson: its bars are the lesson's new bars (focus), its mode the step that teaches them.
function ladderPart(piece, ladder, min) {
  const main = ladder.steps.find((s) => s.id === 'memory' || s.id === 'join' || s.id === 'step') || ladder.steps[ladder.steps.length - 1];
  return { part: 'piece', min, track: 're', song: piece.id, mode: main.mode === 'listen' ? 'n' : main.mode, from: ladder.focus.from, to: ladder.focus.to, hands: main.hands, kind: ladder.kind, ladder, why: ladder.why || 'The next lesson of ' + shortTitle(piece) };
}

// Today's "Lesson: <piece>" (0.26.0): the piece alone, about 10 minutes; a skill its bars need that is not met yet gets
// a 2-minute drill first.
function pieceOnly({ data, prog, songs, song, main, nextStep, minutes, now, tzMin, drills }) {
  const min = minutes || 10;
  const piece = pickSong({ data, prog, songs, song, main });
  if (!piece) return { t: now, min, song: null, kind: 'piece', parts: [] };
  const step = pieceStep(piece, prog, { now, tzMin, drills, nextStep });
  const ladder = drills.includes('recall') ? pieceLesson(piece, prog, { now, tzMin, nextStep, pat: data.pat || {} }) : null;
  const fs = ladder && ladder.kind === 'front' ? ladder.focus : step;
  const over = (piece.phrases || []).filter((p) => p.from < fs.to && p.to > fs.from);
  const span = { from: Math.min(fs.from, ...over.map((p) => p.from)), to: Math.max(fs.to, ...over.map((p) => p.to)) };
  const parts = [];
  for (const id of fragmentSkills(piece, span.from, span.to, handsOf(piece))) {
    const x = firstUnmet(data, skillOf(id), drills, new Set());
    if (!x || x === WAIT) continue;
    parts.push({ part: 'tech', min: AHEAD_MIN, track: x.track, skill: x.id, title: x.title, drill: drillFor(x, drills), src: 'piece', why: 'Needed for ' + barsText(span.from, span.to) + ' of ' + shortTitle(piece) });
    break;
  }
  const left = Math.max(2, min - parts.reduce((a, p) => a + p.min, 0));
  if (ladder) parts.push(ladderPart(piece, ladder, left));
  else parts.push({ part: 'piece', min: left, track: 're', song: piece.id, ...step, why: step.why || 'The next step of ' + shortTitle(piece) });
  return { t: now, min, song: piece.id, kind: 'piece', parts };
}

// ---------- inside a block ----------
// Target 80 to 90 % success: above, make it harder; under 70 %, simplify.
export const ADAPT = { easyN: 5, back: 2, prereq: 3, same: 6, lo: 0.7, hi: 0.9, window: 10, minN: 6 };
const BACK = ['slower', 'one hand', 'shorter', 'hint'];

// What to do after the results so far in one block. kind 'tasks': results = [{ ok, fast, dep, id }], only independent
// ones are judged; kind 'runs': [{ ok, id }]. can = the ways this block can be made easier (default: all for runs,
// a hint for tasks). Returns { act, how?, rate }:
//   close    too easy (first five independent tasks right and fast, or the first run clean): end the block early
//   back     two failures in a row: step back (how = slower | one hand | shorter | hint)
//   prereq   one more failure: go to the prerequisite (see prereqOf)
//   change   six repeats of the same thing in a row: change the task
//   easier / harder   success under 70 % / over 90 % of the last ten
//   go       carry on
export function adaptBlock(results, { kind = 'tasks', can = null } = {}) {
  const rs = kind === 'tasks' ? results.filter((r) => !r.dep || !r.dep.length) : results;
  const ways = can || (kind === 'tasks' ? ['hint'] : BACK);
  let fails = 0, backs = 0, run = 0;
  for (const r of rs) { run = r.ok ? 0 : run + 1; if (run === ADAPT.back) backs++; }
  for (let i = rs.length - 1; i >= 0 && !rs[i].ok; i--) fails++;
  const w = rs.slice(-ADAPT.window);
  const rate = w.length ? w.filter((r) => r.ok).length / w.length : 1;
  if (fails >= ADAPT.prereq) return { act: 'prereq', rate };
  if (fails === ADAPT.back) return { act: 'back', how: ways[Math.min(backs - 1, ways.length - 1)], rate };
  const allOk = rs.length > 0 && rs.every((r) => r.ok);
  if (allOk && (kind === 'tasks' ? rs.length >= ADAPT.easyN && rs.slice(0, ADAPT.easyN).every((r) => r.fast) : true)) return { act: 'close', rate };
  let same = 0;
  for (let i = results.length - 1; i >= 0 && results[i].id !== undefined && results[i].id === results[results.length - 1].id; i--) same++;
  if (same >= ADAPT.same) return { act: 'change', rate };
  if (w.length >= ADAPT.minN && rate < ADAPT.lo) return { act: 'easier', rate };
  if (w.length >= ADAPT.minN && rate > ADAPT.hi) return { act: 'harder', rate };
  return { act: 'go', rate };
}

// Where "go to the prerequisite" leads: the first prerequisite that is not Practiced, else the closest one.
export function prereqOf(data, skill) {
  const id = skill.needs.find((x) => !isPracticed(data, x)) || skill.needs[skill.needs.length - 1];
  return id ? skillOf(id) : null;
}

// ---------- after the session ----------
// What "ok of n" counts in a block: first tries (tasks), runs clean (pieces), or the drill's own unit (results[i].u).
export const UNIT = { clean: ['try clean', 'tries clean'], pass: ['try passed', 'tries passed'], beat: ['change on the beat', 'changes on the beat'], moves: ['move clean', 'moves clean'], found: ['found on the beat', 'found on the beat'], first: ['first try', 'first try'], groups: ['group clean', 'groups clean'], landed: ['chord landed', 'chords landed'] };
export const unitText = (u, n) => (UNIT[u] || UNIT.first)[n === 1 ? 0 : 1];
// "bars 24–25, 57–60": the bars that were really played (ranges [from, to), touching ones joined).
export function playedText(ranges) {
  const out = [];
  for (const [a, z] of [...ranges].sort((x, y) => x[0] - y[0] || x[1] - y[1])) { const l = out[out.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], z); else out.push([a, z]); }
  if (!out.length) return '';
  const one = out.length === 1 && out[0][1] - out[0][0] === 1;
  return (one ? 'bar ' : 'bars ') + out.map(([a, z]) => (z - a === 1 ? a + 1 : (a + 1) + '–' + z)).join(', ');
}
const label = (p, songs) => {
  if (p.part === 'tech') return p.title;
  if (p.part === 'cold') return 'First tries';
  if (p.part === 'check') return 'Check without help'; // it has no bars (0.100.1: the summary said "bars NaN–undefined")
  const s = (songs || []).find((x) => x.id === p.song);
  return (s ? shortTitle(s) + ', ' : '') + (p.played || barsText(p.from, p.to)) + (p.part === 'free' ? ' without hints' : ''); // played: what his lesson really went through, not the first plan
};
const score = (r) => (r && r.n ? (r.ok || 0) / r.n : null);

// The record of a finished session for the history (data.lessons, next to the old numbered lessons: course 2, n 0).
// results[i] belongs to session.parts[i]: { ms, n (tries: independent tasks or runs), ok (good ones), u (unit, see UNIT), closed }.
export function sessionRecord(session, results = [], now = Date.now()) {
  const blocks = session.parts.map((p, i) => {
    const r = results[i] || {};
    return { id: p.part, ...(p.track ? { track: p.track } : {}), ...(p.sec ? { sec: p.sec } : {}), ...(p.calm ? { calm: 1 } : {}), ...(p.skill ? { skill: p.skill, src: p.src } : {}), ...(p.items ? { skills: p.items.map((x) => x.skill) } : {}),
      ...(p.song ? { song: p.song, mode: p.mode, range: p.from + '-' + p.to, hands: p.hands } : {}), ...(p.played ? { played: p.played } : {}), text: p.why, min: p.min, ms: r.ms || 0, n: r.n || 0, ok: r.ok || 0, ...(r.u ? { u: r.u } : {}), ...(r.closed ? { closed: r.closed } : {}) };
  });
  return { t: session.t, course: 2, n: 0, min: session.min, ...(session.kind ? { kind: session.kind } : {}), ms: blocks.reduce((a, b) => a + b.ms, 0), end: now, blocks };
}

// Three lines: what worked (with a number), what did not yet, where the next session starts.
// changes = what syncSkills returned during the session; next = the session buildSession gives after it (optional).
export function sessionSummary(session, results = [], { changes = [], next = null, songs = [], opens = null } = {}) { // opens = the bars the piece planner opens next (text), it wins over the old ladder's goal
  const rows = session.parts.map((p, i) => ({ p, r: results[i], sc: score(results[i]) })).filter((x) => x.sc !== null);
  const num = (x) => label(x.p, songs) + ': ' + x.r.ok + ' of ' + x.r.n + ' ' + unitText(x.p.part === 'piece' || x.p.part === 'free' ? 'clean' : x.r.u, x.r.n);
  const up = changes.filter((c) => c.to === 'P' || c.to === 'R');
  const best = [...rows].sort((a, b) => b.sc - a.sc || b.r.n - a.r.n)[0];
  const worst = [...rows].sort((a, b) => a.sc - b.sc || b.r.n - a.r.n)[0];
  const good = best && best.sc > 0 ? num(best) + (up.length ? ' · ' + up.length + (up.length === 1 ? ' skill' : ' skills') + ' moved up' : '')
    : up.length ? skillOf(up[0].id).title + ': ' + (up[0].to === 'R' ? 'retained' : 'practiced') : 'You played ' + Math.round(results.reduce((a, r) => a + ((r && r.ms) || 0), 0) / 60000) + ' min';
  const lost = changes.find((c) => c.cold === false);
  const bad = worst && worst.sc < 0.8 && worst !== best ? num(worst) : lost ? skillOf(lost.id).title + ' slipped in the first try' : 'Nothing fell behind today';
  const np = next && (next.parts.find((p) => p.src === 'failed') || next.parts.find((p) => p.part === 'piece') || next.parts.find((p) => p.part === 'tech'));
  const lesson = np && np.part === 'piece' && np.ladder ? np.ladder : null;
  const ps = lesson && (songs || []).find((x) => x.id === np.song);
  const start = lesson && opens ? 'Next time: ' + (ps ? shortTitle(ps) + ', ' : '') + opens : lesson ? 'Next time: ' + (ps ? shortTitle(ps) + ' lesson, ' : '') + lesson.goal.replace(/^Today: /, '')
    : np ? 'Next time: ' + label(np, songs) + (np.part === 'piece' ? ' in ' + (PIECE_MODES[np.mode] || np.mode) : '') : 'Next time: pick a piece in Songs';
  // what was new in this lesson (0.34.0: the summary names the new material too)
  const met = [...new Set(changes.filter((c) => c.to === 'I').map((c) => c.id))].map(skillOf).filter(Boolean);
  const fresh = met.length ? met.slice(0, 3).map((x) => shortTitle(x)).join(' · ') + (met.length > 3 ? ' and ' + (met.length - 3) + ' more' : '') : '';
  return { good, bad, next: start, ...(fresh ? { fresh } : {}) };
}
