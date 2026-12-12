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
import { rcSkillToday } from './rcourse.js';
import { SKILLS, DRILLS_NOW, MAX_OPEN_SKILLS, skillOf, allSkills, skillState, isPracticed, openSkills, coldDue, coldOverdue, fragmentSkills, trackTitle } from './skills.js';

export const SESSION_LENGTHS = [10, 20, 30];
// Minutes of the short drill before the piece when its left-hand pattern is ahead of the map.
export const AHEAD_MIN = 2;
// Rhythm in every session (0.32.0, Viktor 2026-12-12: rhythm and the metronome "должны присутствовать регулярно, даже
// если пользователь пока плохо с ними справляется"): when no technique block is a Rhythm one, the last block that does
// not prepare the piece becomes the rhythm course's next step; with one technique block a short rhythm block of RH_MIN
// minutes is added; its minutes come off that technique block (off the piece when the block is short).
export const RH_MIN = 2;
// Minutes of the daily Reading block (0.31.0) by session length; taken from the piece.
export const READ_MIN = { 10: 2, 20: 3, 30: 5 };
export const SESSION_PARTS = { 10: { cold: 1, tech: [4], piece: 4, free: 1 }, 20: { cold: 2, tech: [4, 4], piece: 8, free: 2 }, 30: { cold: 3, tech: [4, 4, 4], piece: 12, free: 3 } };
// Technique time is shared by these three over a week; Keyboard and Reading get a block of their own when they lag.
const MAIN_TRACKS = ['ha', 'rh', 'co'];
// Rough seconds one cold check takes, to fill the cold part.
const COLD_SEC = { tasks: 8, feel: 30, drill: 25, pattern: 30, runs: 40, recall: 45, perf: 60, tempo: 45 };

const shortTitle = (s) => s.title.split(' (')[0].split(' · ')[0];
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
  if (!skill || seen.has(skill.id) || isPracticed(data, skill.id)) return null;
  seen.add(skill.id);
  for (const id of skill.needs) { const x = firstUnmet(data, skillOf(id), drills, skip, seen); if (x) return x; }
  if (!drillFor(skill, drills)) return null;
  return skip.has(skill.id) ? WAIT : skill;
}

// Next skill of a track: the way to its first skill that is not Practiced, which may lead into another track
// (a Harmony skill that waits for the white keys gives a Keyboard block). A skill already started comes before a new
// one, and a new one opens only while its track has fewer than MAX_OPEN_SKILLS open.
function nextInTrack(data, track, drills, skip) {
  const cands = [];
  for (const s of SKILLS) {
    if (s.track !== track || isPracticed(data, s.id)) continue;
    const x = firstUnmet(data, s, drills, skip);
    if (x && x !== WAIT && x.core && !cands.includes(x)) cands.push(x);
  }
  return cands.find((x) => skillState(data, x.id) === 'I') || cands.find((x) => openSkills(data, x.track).length < MAX_OPEN_SKILLS) || null;
}

// Which song the session works on: the one asked for, else the piece worked on last, else the first Repertoire skill
// of the map that is not Practiced, else the first song. A run inside a session whose piece was another song (a cold
// check of Ode on a Shchedryk day) does not change the piece. Runs of a left-hand pattern (`ode~chord1`) count for
// their piece.
const baseId = (id) => String(id || '').split('~')[0];
export function pickSong({ data, prog, songs = [], song = null }) {
  const list = songs.filter(real);
  if (song) return typeof song === 'string' ? list.find((s) => s.id === baseId(song)) || null : song;
  // a piece that is Retained as a whole is done: the session moves on
  const whole = (id) => SKILLS.find((k) => k.check.type === 'perf' && k.check.song === id) || skillOf('re.song.' + id);
  const done = (id) => skillState(data, whole(id).id) === 'R';
  const log = (prog && prog.log) || [];
  const ses = ((data && data.lessons) || []).filter((x) => x && x.course === 2 && Number.isFinite(x.t));
  const aside = (e) => ses.some((x) => e.t >= x.t && e.t <= (x.end || x.t) && !(x.blocks || []).some((b) => (b.id === 'piece' || b.id === 'free') && baseId(b.song) === baseId(e.song)));
  for (let i = log.length - 1; i >= 0; i--) {
    if (!log[i] || aside(log[i])) continue;
    // runs of the old Shchedryk arrangement (moved to shchedryk-v1 in 0.29.0) still say which piece he works on
    const b0 = baseId(log[i].song), s = list.find((x) => x.id === (b0 === 'shchedryk-v1' ? 'shchedryk' : b0));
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
      : { mode: 'n', from: p.from, to: p.to, hands, why: learned ? 'One more clean run, then the next bars' : 'The next bars of the piece' };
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
export function buildSession({ data = {}, prog = null, songs = [], song = null, nextStep = null, minutes = 20, now = Date.now(), tzMin = 0, drills = DRILLS_NOW, history = null, cold = null, ahead = null, only = null, ladder: lad = true } = {}) {
  if (only === 'piece') return pieceOnly({ data, prog, songs, song, nextStep, minutes, now, tzMin, drills });
  const min = SESSION_PARTS[minutes] ? minutes : 20;
  const plan = SESSION_PARTS[min];
  const hist = history || data.lessons || [];
  const sk = data.skills || {};
  const piece = pickSong({ data, prog, songs, song });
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

  // ---- cold part
  let coldPart = cold;
  if (!coldPart) {
    const due = allSkills(data, songs).filter((s) => (s.core || frag.includes(s.id)) && coldDue(sk[s.id], now, tzMin) && drillFor(s, drills))
      .sort((a, b) => frag.includes(b.id) - frag.includes(a.id) || coldOverdue(sk[b.id], now, tzMin) - coldOverdue(sk[a.id], now, tzMin) || (sk[a.id].p || 0) - (sk[b.id].p || 0));
    const items = [];
    let left = plan.cold * 60;
    for (const s of due) {
      const sec = (COLD_SEC[s.check.type] || 20) * (s.check.type === 'tasks' ? s.check.cold || 1 : 1);
      if (items.length && sec > left) continue;
      left -= sec;
      const rec = sk[s.id];
      const last = Math.max(rec.cold || 0, rec.p || 0);
      items.push({ skill: s.id, title: s.title, drill: drillFor(s, drills), sec, n: s.check.type === 'tasks' ? s.check.cold || 1 : 1,
        why: frag.includes(s.id) ? 'Needed for ' + where : rec.ok ? 'Not checked for ' + (dayOf(now, tzMin) - dayOf(last, tzMin)) + ' days' : 'Worked ' + ago(last, now, tzMin) + ': did it stay?' });
      if (left <= 0) break;
    }
    if (items.length) coldPart = { part: 'cold', min: plan.cold, items, why: 'The first try of the day shows what stayed' };
  }

  // ---- technique blocks
  const skip = doneToday(hist, now, tzMin);
  const picks = [];
  const take = (s, src, why) => { if (s && picks.length < plan.tech.length && !skip.has(s.id)) { skip.add(s.id); picks.push({ s, src, why }); } };
  for (const id of frag) { const x = firstUnmet(data, skillOf(id), drills, skip); if (x !== WAIT) take(x, 'piece', 'Needed for ' + where); }
  const failed = allSkills(data, songs).filter((s) => s.track !== 're' && sk[s.id] && sk[s.id].fail && (s.core || frag.includes(s.id)) && drillFor(s, drills)).sort((a, b) => sk[b.id].fail - sk[a.id].fail);
  for (const s of failed) take(s, 'failed', 'Missed in the check ' + ago(sk[s.id].fail, now, tzMin));
  const time = trackTime(hist, now);
  const main = Math.min(...MAIN_TRACKS.map((t) => frontier(data, t, drills)));
  const tracks = [...MAIN_TRACKS, ...['kb', 'rd'].filter((t) => frontier(data, t, drills) < main)]
    .sort((a, b) => time[a] - time[b] || frontier(data, a, drills) - frontier(data, b, drills));
  // when the three have nothing to give, Keyboard and Reading fill in
  const order = [...tracks, ...['kb', 'rd'].filter((t) => !tracks.includes(t))];
  for (let round = 0; round < plan.tech.length && picks.length < plan.tech.length; round++) {
    for (const t of order) {
      const s = nextInTrack(data, t, drills, skip);
      if (!s) continue;
      const st = skillState(data, s.id);
      const least = round === 0 && t === tracks[0] && s.track === t && !picks.some((p) => p.src === 'balance');
      take(s, least ? 'balance' : st ? 'open' : 'new',
        s.track !== t ? 'The next ' + trackTitle(t) + ' skill builds on this'
          : least ? (time[t] ? trackTitle(t) + ' had the least time this week' : 'No ' + trackTitle(t) + ' practice this week yet')
            : st ? 'Started ' + ago(sk[s.id].i || now, now, tzMin) + ', not steady yet' : 'Next skill: what it builds on is ready');
    }
  }
  // rhythm in every session: the course's next exercise (or the one to review), even when it was done earlier today
  let rhx = null;
  if (drills.includes('rcourse') && !picks.some((p) => p.s.track === 'rh')) {
    const id = rcSkillToday(data), rs = id && skillOf(id);
    if (rs && drillFor(rs, drills)) {
      const why = 'Rhythm comes in every session';
      const at = picks.map((p, i) => (['piece', 'failed', 'ahead'].includes(p.src) ? -1 : i)).filter((i) => i >= 0).pop();
      if (picks.length < plan.tech.length) picks.push({ s: rs, src: 'rhythm', why });
      else if (at !== undefined && plan.tech.length > 1) picks[at] = { s: rs, src: 'rhythm', why };
      else rhx = { part: 'tech', min: RH_MIN, track: 'rh', skill: rs.id, title: rs.title, drill: drillFor(rs, drills), src: 'rhythm', why };
    }
  }
  // Reading every day (0.31.0, Viktor 2026-12-12: the staff in every lesson, simpler when it goes badly): when no block
  // reads, a short Reading block joins, its minutes taken from the piece. The Staff course inside it picks the help.
  let daily = null;
  if (!picks.some((p) => p.s.track === 'rd')) {
    const s = nextInTrack(data, 'rd', drills, skip);
    const d = s && drillFor(s, drills);
    if (s && s.track === 'rd' && d && d.kind === 'sread') { skip.add(s.id); daily = { s, src: 'daily', why: 'The staff every day, a few minutes' }; }
  }
  // the blocks that prepare today's bars go last, right before the piece
  picks.sort((a, b) => (a.src === 'piece') - (b.src === 'piece'));
  const tech = picks.map((p, i) => ({ part: 'tech', min: plan.tech[i], track: p.s.track, skill: p.s.id, title: p.s.title, drill: drillFor(p.s, drills), src: p.src, why: p.why }));
  const readMin = daily && (step || tech.length) ? READ_MIN[min] || 3 : 0;
  if (readMin) tech.splice(tech.filter((t) => t.src !== 'piece').length, 0, { part: 'tech', min: readMin, track: 'rd', skill: daily.s.id, title: daily.s.title, drill: drillFor(daily.s, drills), src: 'daily', why: daily.why });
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
    if (at >= 0) { const [t] = tech.splice(at, 1); tech.push({ ...t, src: 'ahead', why }); } // blocks are all 4 min here
    else prep = { part: 'tech', min: AHEAD_MIN, track: x.track, skill: x.id, title: x.title, drill: drillFor(x, drills), src: 'ahead', why };
    break;
  }

  // ---- minutes nobody took go to the first technique block, else to the piece
  let spare = (coldPart ? 0 : plan.cold) + plan.tech.slice(picks.length).reduce((a, b) => a + b, 0);
  const first = tech.find((t) => t.src !== 'daily');
  if (first && !coldPart) { first.min += plan.cold; spare -= plan.cold; }
  let rhTaken = 0;
  if (rhx) {
    const from = tech.find((t) => t.src !== 'daily' && t.src !== 'piece' && t.src !== 'ahead' && t.min >= rhx.min + 2);
    if (from) from.min -= rhx.min; else rhTaken = rhx.min;
    const k = tech.findIndex((t) => t.src === 'piece'); tech.splice(k >= 0 ? k : tech.length, 0, rhx);
  }
  const parts = [...(coldPart ? [coldPart] : []), ...tech, ...(prep ? [prep] : [])];
  const taken = (prep ? prep.min : 0) + rhTaken + readMin;
  // lad = false: the step-by-step piece block of 0.19-0.25 (kept for tests of the piece engine's path and old records)
  if (ladder) parts.push(ladderPart(piece, ladder, plan.piece + plan.free + spare - taken));
  else if (step) {
    parts.push({ part: 'piece', min: plan.piece + spare - taken, track: 're', song: piece.id, ...step, why: step.why || 'The next step of ' + shortTitle(piece) });
    parts.push(freePart(piece, prog, step, { drills, min: plan.free, now, tzMin }));
  } else if (tech.length) tech[tech.length - 1].min += plan.piece + plan.free + spare - readMin - rhTaken;
  return { t: now, min, song: piece ? piece.id : null, parts };
}

// The piece part of a lesson: its bars are the lesson's new bars (focus), its mode the step that teaches them.
function ladderPart(piece, ladder, min) {
  const main = ladder.steps.find((s) => s.id === 'memory' || s.id === 'join' || s.id === 'step') || ladder.steps[ladder.steps.length - 1];
  return { part: 'piece', min, track: 're', song: piece.id, mode: main.mode === 'listen' ? 'n' : main.mode, from: ladder.focus.from, to: ladder.focus.to, hands: main.hands, kind: ladder.kind, ladder, why: ladder.why || 'The next lesson of ' + shortTitle(piece) };
}

// Today's "Lesson: <piece>" (0.26.0): the piece alone, about 10 minutes; a skill its bars need that is not met yet gets
// a 2-minute drill first.
function pieceOnly({ data, prog, songs, song, nextStep, minutes, now, tzMin, drills }) {
  const min = minutes || 10;
  const piece = pickSong({ data, prog, songs, song });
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
export const UNIT = { clean: ['run clean', 'runs clean'], pass: ['run passed', 'runs passed'], beat: ['change on the beat', 'changes on the beat'], moves: ['move clean', 'moves clean'], found: ['found on the beat', 'found on the beat'], first: ['first try', 'first try'], groups: ['group clean', 'groups clean'], landed: ['chord landed', 'chords landed'] };
export const unitText = (u, n) => (UNIT[u] || UNIT.first)[n === 1 ? 0 : 1];
const label = (p, songs) => {
  if (p.part === 'tech') return p.title;
  if (p.part === 'cold') return 'First tries';
  const s = (songs || []).find((x) => x.id === p.song);
  return (s ? shortTitle(s) + ', ' : '') + barsText(p.from, p.to) + (p.part === 'free' ? ' without hints' : '');
};
const score = (r) => (r && r.n ? (r.ok || 0) / r.n : null);

// The record of a finished session for the history (data.lessons, next to the old numbered lessons: course 2, n 0).
// results[i] belongs to session.parts[i]: { ms, n (tries: independent tasks or runs), ok (good ones), u (unit, see UNIT), closed }.
export function sessionRecord(session, results = [], now = Date.now()) {
  const blocks = session.parts.map((p, i) => {
    const r = results[i] || {};
    return { id: p.part, ...(p.track ? { track: p.track } : {}), ...(p.skill ? { skill: p.skill, src: p.src } : {}), ...(p.items ? { skills: p.items.map((x) => x.skill) } : {}),
      ...(p.song ? { song: p.song, mode: p.mode, range: p.from + '-' + p.to, hands: p.hands } : {}), text: p.why, min: p.min, ms: r.ms || 0, n: r.n || 0, ok: r.ok || 0, ...(r.u ? { u: r.u } : {}), ...(r.closed ? { closed: r.closed } : {}) };
  });
  return { t: session.t, course: 2, n: 0, min: session.min, ...(session.kind ? { kind: session.kind } : {}), ms: blocks.reduce((a, b) => a + b.ms, 0), end: now, blocks };
}

// Three lines: what worked (with a number), what did not yet, where the next session starts.
// changes = what syncSkills returned during the session; next = the session buildSession gives after it (optional).
export function sessionSummary(session, results = [], { changes = [], next = null, songs = [] } = {}) {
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
  const start = lesson ? 'Next time: ' + (ps ? shortTitle(ps) + ' lesson, ' : '') + lesson.goal.replace(/^Today: /, '')
    : np ? 'Next time: ' + label(np, songs) + (np.part === 'piece' ? ' in ' + (PIECE_MODES[np.mode] || np.mode) : '') : 'Next time: pick a piece in Songs';
  return { good, bad, next: start };
}
