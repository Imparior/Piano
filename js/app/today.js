// js/app/today.js: Today: the generated session, block by block (plan, session run, blocks, summary).. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import { ST } from './state.js';
import { S, allSongs, cfg, findSong, histKey, planSongs, realSongs, saveCfg, saveData, songLog, toast } from './store.js';
import { addLog, pm, pmFree } from './hub.js';
import { srOwn, srPoolOf, srStart } from './staffcourse.js';
import { G, SIT_TYPE, gdAct, gdCan, gdForecast, gdKept, gdOn, gdPlan, gdStart, gdStop, gdTodayPlan, gdWaiting } from './guided.js';
import { leftText, sesLeft } from './lessonui.js';
import { songWords } from './songpaint.js';
import { hRound, startRound } from './trainer.js';
import { beatStart, beatStop } from './harmony.js';
import { rhyStop, rpStart } from './drills.js';
import { rcHush, rcStart } from './rhythmcourse.js';
import { shStart, shStop } from './shifts.js';
import { mvStart, mvStop } from './moves.js';
import { kcStart, kcTm } from './keycourse.js';
import { cfStart, cfStop } from './chfeel.js';
import { rp2List, rp2Start } from './readpiano.js';
import { readStart } from './readnotes.js';
import { feelPause, feelStart } from './byfeel.js';
import { MODE_CODE, abandon, openSong, setTempo, tempoPct, tid } from './songcore.js';
import { paintSong } from './songpaint.js';
import { ladInfo, ladListenGo, ladMove, ladNext, ladRunObj, paintSesStrip, paintSesTime, sesCarryOn, sesEnd, sesLine, sesStore } from './ladder.js';
import { paintSheet, show } from './screens.js';
import { metro, stopListen } from './listen.js';
import { appStop } from './joinhands.js';

/* ---------- today: the generated session, block by block (redesign stage 3) ---------- */
// The session comes from the generator (js/engine/generator.js): cold check, technique blocks, the piece, play
// through without hints. Each part becomes runs the app already has (task rounds, Read notes, By feel, song runs,
// js/engine/today.js partRuns); the block clock runs only while a drill screen is open. Inside a block the results
// are watched (adaptBlock): too easy closes it early, two misses offer a step back, one more the prerequisite.
export let sesTm = 0;

export const tzNow = () => new Date().getTimezoneOffset();

// Drill kinds this build can run (0.22.0: all of them, see E.DRILLS_ALL): task rounds, Read notes, By feel, song runs,
// Harmony (chord steps, Build a chord, Changes on the beat), Rhythm patterns, Shifts, Read notes on the piano.
export const SES_DRILLS = E.DRILLS_ALL;

const LIVE = ['train', 'song', 'read', 'feel', 'beat', 'rhy', 'shift', 'readp', 'moves', 'chfeel', 'sread', 'srintro', 'rcx', 'keys'];

export const BUSY = [...LIVE, 'check']; // screens where something runs: nothing from outside repaints or reloads them

export const SES_SCREENS = [...LIVE, 'summary', 'readdone', 'feeldone', 'movesdone', 'chfeeldone', 'rcxdone', 'keysdone'];

ST.skSig = '';

// Brings data.skills up to date with the logs (repeatable, cheap when nothing changed). Returns the changes.
export function syncSk(force) {
  const lg = ST.data.log || [], pl = ST.prog.log || [];
  const sig = lg.length + ':' + ((lg[lg.length - 1] || {}).t || 0) + ':' + pl.length + ':' + ((pl[pl.length - 1] || {}).t || 0) + ':' + E.dayOf(Date.now(), tzNow());
  if (!force && sig === ST.skSig) return [];
  ST.skSig = sig;
  try { const ch = E.syncSkills(ST.data, { prog: E.skillProg(ST.prog, planSongs()), songs: planSongs(), now: Date.now(), tzMin: tzNow() }); E.kcPlace(ST.data, { now: Date.now(), tzMin: tzNow() }); return ch; } catch (err) { addLog('skills: ' + err.message); return []; } // the keyboard course skips what the map shows he knows
}

// The progress the plan, the piece block and the piece card read. As E.skillProg, and a piece whose picked left-hand
// pattern is stored under its own id (`shchedryk~fifth`, `ode~chord1`) shows the runs of that pattern under the
// piece's id: right hand from the piece, left and both hands from the pattern, exactly what the song screen reads
// (PV). Without it the plan asked for bar 1 forever while he played another left hand. The skill checks keep
// E.skillProg (syncSk): the map rows name their arrangement.
export function planProg() {
  // the whole history (not only the newest tries of the log): a bar he learned must not come back as new
  const base = { ...E.skillProg({ ...ST.prog, log: songLog() }, planSongs()), hrev: histKey() };
  let out = base;
  for (const s of realSongs()) {
    if (!E.hasPatterns(s)) continue;
    const v = findSong(s.id);
    if (!v || v.id === s.id || (!s.lhp.keep && v.pat === s.lhp.pat0)) continue; // stored under the piece's id, or filed there by skillProg
    if (out === base) out = { ...base, songs: { ...base.songs }, log: base.log || [] };
    out.songs[s.id] = E.patProg(ST.prog, v).songs[v.id] || { last: 0, ranges: {}, bars: {} };
    out.log = out.log.map((e) => (e && e.song === v.id ? { ...e, song: s.id } : e));
  }
  // 0.49.4: a bar the song screen calls Ready (or better) is settled for the plan too: no more bars 1-8 over and over
  for (const s of realSongs()) { try { out = E.settleProg(s, out); } catch (err) { addLog('settle: ' + err.message); } }
  return out;
}

// "Another 10 min" is a one-off (for that day): the length picked on Today stays as it was.
export const sesLen = () => (S.lenOnce && S.lenDay === E.dayOf(Date.now(), tzNow()) ? S.lenOnce : cfg.lesLen);

// Main piece (0.55.0, thread G, plan "Lessons from the main piece"): the piece he chose in Songs or on Today, cfg.mainSong.
// Empty = the piece played last, as before. A "Songs only" piece can be chosen too. Lessons, the Reading block's notes and
// Today's piece card follow it; picking it again in Songs clears it.
export const mainPiece = () => (cfg.mainSong ? realSongs().find((s) => s.id === cfg.mainSong) || null : null);

export const genSession = (min, cold, song, only) => E.buildSession({ data: ST.data, main: mainPiece(), prog: planProg(), songs: planSongs(), minutes: min, now: Date.now(), tzMin: tzNow(), drills: SES_DRILLS, ahead: cfg.song.lhAhead || null, poolOf: srPoolOf, ...(cold ? { cold } : {}), ...(song ? { song } : {}), ...(only ? { only } : {}) });

ST.planCache = null; // the plan on Today stays the same until the data, the length, the left-hand patterns or the day changes

export function todayPlan() {
  const key = sesLen() + ':' + ST.skSig + ':' + (ST.data.lessons || []).length + ':' + JSON.stringify(cfg.song.lh || {}) + ':' + histKey() + ':' + E.dayOf(Date.now(), tzNow()) + ':' + (cfg.mainSong || ''); // a song run, a new day or another main piece plans again
  if (!ST.planCache || ST.planCache.key !== key) ST.planCache = { key, ses: genSession(sesLen()) };
  return ST.planCache.ses;
}

const skillsIn = (ses) => ses.parts.flatMap((p) => (p.skill ? [p.skill] : (p.items || []).map((x) => x.skill)));

const lowFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const songShort = (songs, id) => ((songs.find((x) => x.id === id) || { title: '' }).title).split(' (')[0].split(' · ')[0];
// The plan row of a piece block that runs the planner's sitting (not the old ladder).
const plannedRow = (row, part, songs, f) => ({ ...row, title: songShort(songs, part.song) + ', ' + E.barsText(f.from, f.to), text: f.title + ' · ' + f.sub, why: f.why });

// The newest practice outside lessons, when it is newer than the last lesson: the Home card shows it.
const since = (days, last, now, tz) => {
  const p = days[0];
  return p && (!last || p.t > Math.max(last.end || 0, last.t + (last.ms || 0)) + 60000) ? { ...E.practiceSum(p), when: E.whenText(p.t, now, tz) } : null;
};

export function todayInfo() {
  syncSk();
  const now = Date.now(), tz = tzNow(), songs = planSongs(), on = S.ses.on;
  const ses = on ? { ...S.ses.gen, parts: S.ses.blocks.map((b) => b.p) } : todayPlan();
  // the record of the running session is written block by block (sesStore): it is not "done today" or "last session" yet
  const hist = on ? (ST.data.lessons || []).filter((x) => !(x && x.course === 2 && x.t === S.ses.t0)) : ST.data.lessons || [];
  const kind = E.dayKind({ data: on ? { ...ST.data, lessons: hist } : ST.data, prog: ST.prog, now, tzMin: tz, songs });
  const last = E.lastSession(hist);
  const rows = on ? S.ses.blocks : E.planRows(ses, { songs, data: ST.data });
  let title = E.planTitle(ses, kind.kind, songs), card = E.pieceCard(ses, { songs, prog: planProg() });
  // z30: the piece block and Start Learning are the planner's sittings, so the headline, the row and the card name what
  // it opens now, not the bars of the old ladder
  const at = ses.parts.findIndex((p) => p.part === 'piece' && p.ladder), part = ses.parts[at];
  if (part && !on) {
    const f = gdForecast(part.song, part.min || 10, 'song');
    if (f) {
      rows[at] = plannedRow(rows[at], part, songs, f);
      if (kind.kind !== 'first' && kind.kind !== 'brk') title = songShort(songs, part.song) + ' ' + E.barsText(f.from, f.to);
    }
  }
  if (card && card.lesson) {
    const c = gdKept(), f = gdForecast(card.song, c.minutes, c.type);
    if (f) card = { ...card, step: 'Next lesson: ' + lowFirst(f.title) + ', ' + lowFirst(f.sub), why: f.why, from: f.from, to: f.to };
  }
  // 0.104.0 (new design stage 3): the rows as the new screen draws them, the kind of lesson, a sitting that waits, his week
  const base = card && findSong(card.song), W = base ? songWords(base) : null, wait = on ? null : gdWaiting();
  const lesKind = card && SIT_TYPE[cfg.lesKind] ? cfg.lesKind : 'full';
  const list = rows.map((b, i) => {
    const piece = b.part === 'piece' || b.lad || b.lesson, st = !on ? '' : i < S.ses.block ? 'd' : i === S.ses.block ? 'n' : '', none = st === 'd' && !b.n;
    return { st, no: none, t: piece ? songShort(songs, (b.p || ses.parts[i]).song) : b.title, s: none ? 'Skipped' : b.text === b.title ? '' : String(b.text).replace(' · ', '. '), why: b.why, role: b.part === 'tech' ? [b.role, b.track].filter(Boolean).join(', ') : '', min: b.min + ' min' };
  });
  const rep = E.practiceReport(ST.data, now, tz), today = E.dayOf(now, tz);
  const week = Array.from({ length: 7 }, (_, i) => { const day = today - 6 + i, d = rep.days.find((x) => x.day === E.dayLabel(day)); return { min: d ? Math.round(d.ms / 60000) : 0, name: i === 6 ? 'Today' : new Date(day * 86400000).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }) }; });
  return {
    list, lesKind, week, wait: wait && { ...wait, left: leftText(wait.left), rows: wait.rows.map((r) => ({ ...r, min: r.min || '' })) }, left: on ? leftText({ ms: sesLeft() }) : '',
    sit: !on && !wait && lesKind !== 'full' ? gdTodayPlan(card.song, lesKind) : null,
    ses: S.ses, plan: ses, kind, len: sesLen(),
    rows,
    title,
    piece: card && { ...card, title: songShort(songs, card.song), words: W ? W[E.finalHands(base)] : [], main: !!mainPiece() && mainPiece().id === card.song },
    last, lastWhen: last ? E.whenText(last.t, now, tz) : '', practice: since(practiced(hist, allSongs(), tz), last, now, tz),
    tracks: E.nextPerTrack(ST.data, { songs, now, tzMin: tz, inSession: skillsIn(ses) }),
    songsIn: realSongs().filter((s) => ST.prog.songs[s.id]).length,
  };
}

export const kindsInfo = () => { const t = todayInfo(); return { cur: t.lesKind, song: t.piece ? t.piece.title : '' }; };

export function mapInfo() {
  syncSk();
  const now = Date.now(), tz = tzNow(), songs = planSongs();
  const ses = S.ses.on ? { parts: S.ses.blocks.map((b) => b.p) } : todayPlan();
  return { all: !!S.mapAll, tracks: E.skillMap(ST.data, { songs, now, tzMin: tz, inSession: skillsIn(ses), all: !!S.mapAll }) };
}

export function skillInfo(id) {
  const s = E.skillOf(id);
  if (!s) return null;
  const now = Date.now(), tz = tzNow();
  return { s, track: E.trackTitle(s.track), stepTitle: E.MAP_STEPS[s.step - 1], ladder: E.skillLadder(ST.data, s, { now, tzMin: tz }), series: E.seriesText(s), opens: E.opensOf(s).map((x) => x.title), can: !!E.drillFor(s, SES_DRILLS) };
}

const practiced = (hist, songs, tz) => E.practiceOutside({ lessons: hist, sessions: ST.data.sessions || [], guide: ST.data.guide || {}, log: songLog() }, { songs, tzMin: tz });
export function histInfo() { const tz = tzNow(); return { days: E.historyDays(ST.data.lessons || [], { now: Date.now(), tzMin: tz, practice: practiced(ST.data.lessons || [], allSongs(), tz) }) }; }


// Starts one run of a block (or, without a session, a drill on its own).
export let sesNow = null; // the run being started: the drill gets its sesRun only when its start call is back, the screen is drawn before

export function runStart(r) {
  Object.assign(r, { seen: 0, cn: 0, cok: 0, okSeen: 0, doneAt: 0, ending: false, judged: false, void: false, res: null });
  sesNow = r;
  try { runOpen(r); } finally { sesNow = null; }
}

function runOpen(r) {
  if (r.type === 'round' && r.h) { hRound(r.h.kind, r.h.id, r.h.step); if (S.round) S.round.sesRun = r; }
  else if (r.type === 'round') { const pr = S.round, b = S.ses.on && S.ses.blocks[S.ses.block], prev = pr && b && pr.sesRun && b.runs.includes(pr.sesRun) ? pr.avoid : null; startRound('again', [...r.keys], { teach: !!r.teach, check: !!r.check, keys: !!r.show, avoid: prev }); if (S.round) S.round.sesRun = r; } // the next series never opens with the item that ended the last one
  else if (r.type === 'beat') { beatStart(r.bt, [...r.arg]); if (S.beat) S.beat.sesRun = r; }
  else if (r.type === 'pattern') { const p = r.p || E.BASICS.find((x) => x.id === r.pat); if (p) { rpStart(p, { drop: !!r.drop }); S.rr.sesRun = r; } } // r.p: a random pattern or a bar rhythm of a piece
  else if (r.type === 'rc') { // rhythm course: the exercise is decided now (the ladder moved with the run before)
    const b = S.ses.on && S.ses.blocks.find((x) => x.runs.includes(r)), prev = b ? b.runs.slice(0, b.runs.indexOf(r)).reverse().find((x) => x.type === 'rc' && x.ex0) : null;
    const x = E.rcResolve(ST.data, r, { last: prev ? prev.ex0 : null });
    r.ex0 = x.id;
    rcStart(x.id, { step: x.step, mode: x.mode, check: !!r.check, sesRun: r });
  }
  else if (r.type === 'guide' && gdOn() && G.sesRun === r) gdAct('resume'); // Resume of the session: the same sitting goes on
  else if (r.type === 'guide') { if (!gdStart(r.song, { minutes: r.min, type: 'song', sesRun: r })) { r.void = true; setTimeout(() => { if (S.ses.on && S.ses.blocks[S.ses.block] && S.ses.blocks[S.ses.block].run === r) sesBlockDone(false, 'tasks'); }, 0); } }
  else if (r.type === 'shift') { shStart(r.step, true); S.sh.sesRun = r; }
  else if (r.type === 'moves') { mvStart(r.step, true); S.mv.sesRun = r; }
  else if (r.type === 'keys') { kcStart(r.step, { force: true, keys: r.keys, check: !!r.check, n: r.n }); S.kc.sesRun = r; }
  else if (r.type === 'chfeel') { if (cfStart(r.step, true, r.also || [])) S.cf.sesRun = r; else r.void = true; }
  else if (r.type === 'sread') srStart(r.unit, { check: !!r.check, n: r.n || 0, sesRun: r });
  else if (r.type === 'readp') { rp2Start(r.step, r.keys ? r.keys.map(notePhrase) : r.n ? rp2List(r.step, r.n) : null, true); S.rp2.sesRun = r; }
  else if (r.type === 'read') { readStart([...r.keys], { check: !!r.check }); if (S.read) S.read.sesRun = r; }
  else if (r.type === 'feel') { feelStart(r.step, true); if (S.feel) S.feel.sesRun = r; }
  else { const sg = r.tempo && allSongs().find((x) => x.id === r.song); if (sg && (tempoPct(sg) < r.tempo || (r.lad && r.step === 'rhythm' && tempoPct(sg) > r.tempo))) { setTempo(sg, r.tempo); saveCfg(); } // a scale run counts only at its ladder tempo or faster; a lesson's rhythm part plays slowly (0.30.0)
    openSong(r.own ? ownArr(r.song) : r.song, null, r.hands, { from: r.from, to: r.to, mode: r.mode, hide: !!r.hide, metro: !!r.metro }); if (S.sp) { S.sp.sesRun = r; r.r0 = S.sp.runs || 0; r.c0 = S.sp.cleans || 0; if (r.lad && S.screen === 'song') paintSong(); } // the ladder card needs the run
    if (r.listen) setTimeout(() => ladListenGo(r), 150); } // a lesson's Listen step: the bars play once by themselves
}

// One staff note as a Read-on-the-piano phrase (the Reading skills are played, one note at a time).
const notePhrase = (key) => { const m = +String(key).slice(6), name = E.noteName(m); return { id: 'staff:' + m, notes: [{ m, name }], clef: E.clefOf(m), barAt: [], title: name }; };

// A check of a piece plays the left hand its map row names (the written one, or the default pattern), whatever
// pattern is picked for learning now: that is where its runs are read from.
const ownArr = (id) => { const s = allSongs().find((x) => x.id === id); return s && E.hasPatterns(s) ? id + '~' + (s.lhp.keep || s.lhp.pat0) : id; };

function setBlocks(parts, from) {
  const songs = allSongs(), rows = E.planRows({ parts }, { songs, data: ST.data });
  const made = parts.slice(from).map((p, i) => ({ ...rows[from + i], p, runs: E.partRuns(p, { data: ST.data, songs, prog: ST.prog }).map((r) => (p.part === 'cold' && r.type === 'song' ? { ...r, own: true } : r)), ri: -1, run: null, ms: 0, n: 0, ok: 0, res: [], adj: '', bonus: 0, closed: '', steps: [] }));
  // a piece lesson (0.26.0): the ladder decides the runs of the block, one step after another (ladMove)
  for (const b of made) if (b.p.part === 'piece' && b.p.ladder) {
    // 0.52.0: the piece block is a Guided Learning sitting of its minutes (one planner for Songs and Today); the ladder
    // stays for a piece the planner has nothing for now
    // the old piece-only lesson (no button since 0.54.0, kept for its tests) keeps its ladder
    if (!(S.ses.gen && S.ses.gen.kind === 'piece') && gdCan(b.p.song, b.min || b.p.min || 10)) {
      const min = b.min || b.p.min || 10, f = gdForecast(b.p.song, min, 'song');
      if (f) Object.assign(b, plannedRow(b, b.p, songs, f));
      b.runs = [{ type: 'guide', song: b.p.song, min }]; b.gdr = true; continue;
    }
    b.lad = { L: b.p.ladder, st: E.ladderStart(), pend: false }; const r = ladRunObj(b); b.runs = r ? [r] : [];
  }
  S.ses.blocks.splice(from, S.ses.blocks.length - from, ...made);
}

// The drill on a screen belongs to the running session (it was started by one of its blocks). A session left open
// while he practices something else on his own waits on Today's Resume: no strip, no clock, no session sheets there.
export const sesObj = (name) => ({ train: S.round, summary: S.round, read: S.read, readdone: S.read, feel: S.feel, feeldone: S.feel, beat: S.beat, rhy: S.rr, rcx: S.rc, rcxdone: S.rc, shift: S.sh, readp: S.rp2, sread: S.sr, srintro: S.sri, song: S.sp, moves: S.mv, movesdone: S.mv, chfeel: S.cf, chfeeldone: S.cf, keys: S.kc, keysdone: S.kc }[name] || null);

export const inSes = (o) => { const r = sesNow || (o && o.sesRun); return !!(S.ses.on && r && S.ses.blocks.some((b) => b.runs.includes(r))); };

const sesActive = () => inSes(sesObj(S.screen));

export function sesStart(only) {
  syncSk(true);
  const gen = only === 'piece' ? genSession(10, null, null, 'piece') : genSession(sesLen());
  ST.planCache = null;
  S.ses = { on: true, gen, blocks: [], block: 0, t0: Date.now(), bEnd: 0, last: performance.now(), over: false, wait: false, why: '', changes: [], replanned: false, tempo0: {} };
  setBlocks(gen.parts, 0);
  clearInterval(sesTm);
  sesTm = setInterval(sesTick, 500);
  sesGo(0);
}

// The open lesson as plain data, for paused.js; null = none. Clock values of performance.now() are kept as what is left.
export function sesSave() {
  const ses = S.ses;
  if (!ses || !ses.on) return null;
  return { ...ses, moveTm: null, bEnd: 0, bLeft: ses.bEnd ? ses.bEnd - performance.now() : 0, sheetAt: 0, autoAt: 0, auto: 0,
    blocks: ses.blocks.map((b) => { const at = b.run ? b.runs.indexOf(b.run) : -1; return { ...b, run: at < 0 ? b.run : null, runAt: at }; }) };
}

export function sesRestore({ bLeft, ...x }) {
  if (S.ses.on) return;
  const now = performance.now();
  const blocks = x.blocks.map(({ runAt, ...b }) => {
    if (runAt >= 0) b.run = b.runs[runAt];
    // the run starts anew: nothing of it is waiting to end; a piece block's sitting gets the minutes that are left
    if (b.run) Object.assign(b.run, { doneAt: 0, ending: false }, b.run.type === 'guide' && b.ms > 60000 ? { min: Math.max(2, b.run.min - Math.floor(b.ms / 60000)) } : {});
    return b;
  });
  S.ses = { ...x, blocks, last: now, bEnd: bLeft ? now + bLeft : 0 };
  clearInterval(sesTm);
  sesTm = setInterval(sesTick, 500);
}

export function sesTick() {
  const ses = S.ses;
  if (!ses.on) { clearInterval(sesTm); return; }
  const now = performance.now(), b = ses.blocks[ses.block];
  // in the background (phone locked, another app) timers stop or crawl: hidden, or a gap of more than 3 s between two
  // ticks, is time away and never practice
  const here = !document.hidden && now - ses.last < 3000;
  const live = here && LIVE.includes(S.screen) && sesActive() && !ses.wait && !S.sheet && !(S.feel && S.feel.paused && S.screen === 'feel') && !(S.rr && S.rr.paused && S.screen === 'rhy') && !(S.rc && S.rc.st === 'stopped' && S.screen === 'rcx') && !(S.sh && S.sh.paused && S.screen === 'shift') && !(S.mv && S.mv.paused && S.screen === 'moves') && !(S.cf && S.cf.paused && S.screen === 'chfeel');
  if (live) b.ms += now - ses.last; else ses.bEnd += now - ses.last; // the block clock stops outside the exercise
  ses.last = now;
  if (!here) { paintSesTime(); return; }
  paintSesTime();
  if (ses.wait || S.sheet) return;
  if ((S.screen === 'feeldone' && b.run && S.feel && S.feel.sesRun === b.run) || (S.screen === 'readdone' && b.run && S.read && S.read.sesRun === b.run)) { sesRunDone(); return; }
  if (!live) { if (ses.over && !ses.wait && !sesActive()) ses.over = false; return; } // he left the block: it ends when he is back in it
  if (sesWatch()) return;
  if (now < ses.bEnd || ses.over) return;
  // Soft time (0.26.0, Viktor 2026-12-11: "убрать эти жесткие 10 или 20 мин. Пусть как ориентир на блок"): the clock
  // never ends a block. Over its minutes the clock shows +m:ss and Next lights up; the block ends at its next natural
  // point: a technique round or run that ends (sesRunDone, sesBlockDone), a piece lesson step that passes (then From
  // the start, ladMove).
  ses.over = true;
  paintSesStrip();
  if (S.screen === 'song' && ladInfo()) paintSong(); // the lesson card carries the time-up note (0.40.4)
}

// New results of the running block: kept for the record and judged (adaptBlock). True when a sheet or a new run took over.
function sesWatch() {
  const ses = S.ses, b = ses.blocks[ses.block], r = b && b.run;
  if (!r || r.void) return false;
  if (r.type === 'guide') { if (G && G.sesRun === r && G.over && !r.ending) { r.ending = true; sesRunDone(); return true; } return false; } // the piece block's sitting ended (0.52.0)
  let fresh = [];
  if (r.type === 'round' && S.round && S.round.sesRun === r) { fresh = S.round.results.slice(r.seen).map((x) => ({ ok: !!x.first, fast: x.ms < 3000, dep: x.dep || (x.again ? ['again'] : []), id: E.baseKey(x.key) })); r.seen = S.round.results.length; }
  else if (r.type === 'read' && S.read && S.read.sesRun === r) { fresh = S.read.results.slice(r.seen).map((x) => ({ ok: !!x.first, fast: x.ms < 4000, dep: x.dep || (x.again ? ['again'] : []), id: x.key })); r.seen = S.read.results.length; }
  else if (r.type === 'sread' && S.sr && S.sr.sesRun === r) { fresh = S.sr.res.slice(r.seen).map((x) => ({ ok: !!x.ok, fast: true, dep: x.dep || [], id: x.key })); r.seen = S.sr.res.length; }
  else if (r.type === 'readp' && S.rp2 && S.rp2.sesRun === r) { fresh = S.rp2.res.slice(r.seen).map((x) => ({ ok: !!x.first, fast: x.ms < 4000 * x.notes.length, dep: x.again ? ['again'] : [], id: x.id })); r.seen = S.rp2.res.length; }
  else if (r.type === 'song' && S.sp && S.sp.sesRun === r) {
    const runs = (S.sp.runs || 0) - r.r0;
    for (let k = r.seen; k < runs; k++) if (!((S.sp.rlog || [])[r.r0 + k] || {}).ab) fresh.push({ ok: (S.sp.cleans || 0) - r.c0 > (r.okSeen || 0), id: r.song + ':' + S.sp.from + '-' + S.sp.to, help: !!((S.sp.rlog || [])[r.r0 + k] || {}).help });
    if (fresh.length) { r.okSeen = (S.sp.cleans || 0) - r.c0; r.seen = runs; }
    if (r.max && !r.ending && runs >= r.max && !S.sp.live) { if (!r.doneAt) r.doneAt = performance.now() + 1500; else if (performance.now() > r.doneAt) { r.ending = true; sesRunDone(); return true; } }
  }
  if (!fresh.length) return false;
  b.res.push(...fresh);
  // the piece engine's repeat rules read every run of the block: { mode n|c|r|p, from, to, hands, ok }
  if (r.type === 'song' && b.p.part === 'piece') for (const f of fresh) b.steps.push({ mode: MODE_CODE[r.mode] || 'n', from: r.from, to: r.to, hands: r.hands, ok: !!f.ok });
  if (r.teach || b.p.part === 'cold' || b.p.part === 'check' || b.p.part === 'free' || r.max) return false; // checks and teaching repeats are not judged
  return judge(b, r, fresh);
}

// What the block does with fresh results. Only an independent result is a reason to ask (an answer with a hint, a
// retry or a taught one never brings a sheet back), and only what came after the last sheet is counted again.
//   the piece: two clean runs in a row open the next step (pieceMove); it never closes early
//   technique: the control series passed (seriesDone), or too easy (tasks: the first five right and fast, or above
//   90 % of the last ten) = the block may close early; two misses in a row = a step back; one more miss right after
//   a step back = the prerequisite; under 70 % of the last ten = a step back too
function judge(b, r, fresh) {
  if (r.type === 'song' && b.lad) return ladMove(b, r, fresh); // a Hint run counts in the ladder too (neither way)
  // the Staff course makes itself easier (help comes back per note): the block only watches for the series to pass
  if (r.type === 'sread') return b.p.part === 'tech' && fresh.some((x) => x.ok && !(x.dep && x.dep.length)) && seriesDone(b);
  const ind = fresh.filter((x) => !(x.dep && x.dep.length));
  if (!ind.length) return false;
  const song = r.type === 'song', tech = b.p.part === 'tech';
  if (song && b.p.part === 'piece' && pieceMove(b, r)) return true;
  if (tech && ind.some((x) => x.ok) && seriesDone(b)) return true;
  const kind = song ? 'runs' : 'tasks';
  const a = E.adaptBlock(b.res.slice(b.mark || 0), { kind, can: song ? backWays(r) : ['hint'] });
  const ask = (name) => { b.mark = b.res.length; return sheetOn(name); };
  if (b.afterBack) { b.afterBack = false; if (!ind[0].ok && !b.preAsked && prereqFor(b)) { b.preAsked = true; return ask('prereq'); } }
  // too easy closes early only a block whose skill needs no series today (Practiced before it, or no skill): a skill in
  // the middle of its series waits for "Series passed", else it stays Introduced and the next session asks it again
  if (tech && kind === 'tasks' && (a.act === 'close' || a.act === 'harder') && !b.closeAsked && (b.done0 || !b.p.skill)) return earlyOn(b, 'Too easy · step ends early');
  if (tech && song && a.act === 'change' && !b.closeAsked) return earlyOn(b, 'Six rounds of the same · enough for now');
  if (a.act === 'back' || a.act === 'prereq' || a.act === 'easier') {
    if (stepOptions(b).length) { b.how = a.how; b.mark = b.res.length; return stepBackOn(b); }
    if (!b.preAsked && prereqFor(b)) { b.preAsked = true; return ask('prereq'); }
    b.mark = b.res.length; // nothing easier to offer: count again from here
  }
  return false;
}

// The early-close sheet, once per block.
function earlyOn(b, cap) {
  if (b.closeAsked) return false;
  b.closeAsked = true;
  b.earlyCap = cap;
  b.early = b.title + ': ' + sesLine(b);
  return sheetOn('early');
}

// The block's skill passed its control series in this block (the map says Practiced): nothing left to prove today,
// the block may close and its minutes go on. True when the sheet is up.
function seriesDone(b) {
  if (b.closeAsked || b.done0 || !b.p.skill) return false;
  S.ses.changes.push(...syncSk(true));
  const rec = (ST.data.skills || {})[b.p.skill];
  if (!rec || !'PR'.includes(rec.s) || rec.fail) return false;
  return earlyOn(b, 'Series passed · Practiced');
}

// A drill run that ended by itself (a Rhythm pattern, a round of changes, Shifts, By feel) is one result of the block.
function drillResult(b) {
  const r = b.run;
  if (!r || r.judged || r.void || r.teach || r.max || b.p.part !== 'tech' || !['pattern', 'beat', 'shift', 'feel', 'moves', 'chfeel', 'rc'].includes(r.type)) return null;
  const d = drillTally(r);
  if (!d || !d.n) return null;
  r.judged = true;
  const res = { ok: r.type === 'pattern' || r.type === 'rc' ? d.ok > 0 : d.ok >= d.n - 1, near: r.type === 'pattern' && !!(r.res && r.res.near), id: r.type === 'pattern' ? 'pat:' + r.pat : r.type === 'rc' ? 'rc:' + r.ex0 : r.type === 'beat' ? 'beat:' + r.arg.join('>') : r.type + ':' + r.step };
  b.res.push(res);
  return res;
}

// Two failed runs in a row offer the drill slower (where it can be made slower: a Rhythm pattern; By feel, Shifts and
// Changes lower their own tempo); six runs of the same thing in a row are enough for one block.
function drillAdapt(b, res) {
  const a = E.adaptBlock(b.res.slice(b.mark || 0).map((x) => (x.near ? { ...x, ok: true } : x)), { kind: 'runs', can: ['slower'] });
  // a near miss (on the beat, one note missed) is no reason to play slower: the block only counts it
  if (!res.ok && !res.near && ['back', 'prereq', 'easier'].includes(a.act) && stepOptions(b).length) { b.how = 'slower'; b.mark = b.res.length; return stepBackOn(b); }
  let same = 0;
  for (let i = b.res.length - 1; i >= 0 && b.res[i].id === res.id; i--) same++;
  return same >= E.ADAPT.same ? earlyOn(b, 'Six rounds of the same · enough for now') : false;
}

// Two misses in a row: the step-back sheet. Once he took a step back in this block (his first yes), the next ones come
// by themselves with a one-line notice: the way he picked when it is offered again, else the suggested one.
function stepBackOn(b) {
  if (!b.autoBack) { S.pick = 0; return sheetOn('stepback'); }
  const opts = stepOptions(b), o = opts.find((x) => x.id === b.autoBack) || opts[0];
  if (S.round) clearTimeout(S.round.tm);
  if (S.read) clearTimeout(S.read.tm);
  if (S.rp2) clearTimeout(S.rp2.tm);
  b.autoN = (b.autoN || 0) + 1;
  stepBack(o.id);
  toast('Two misses in a row · ' + o.title);
  return true;
}

function sheetOn(name) {
  const ses = S.ses;
  if (S.round) clearTimeout(S.round.tm);
  if (S.read) clearTimeout(S.read.tm);
  if (S.rp2) clearTimeout(S.rp2.tm);
  if (S.screen === 'feel' && S.feel && !S.feel.finished) feelPause();
  ses.sheetAt = performance.now();
  S.sheet = name;
  paintSheet();
  return true;
}

// The piece follows the piece engine: two clean runs in a row of the step and the next step opens in the same block;
// six runs of the same step in a row and the engine changes it (piece.js, opts.recent = b.steps). The engine reads the
// progress the plan read (planProg: the left-hand pattern he plays), never the raw store.
function pieceMove(b, r) {
  const ses = S.ses, song = allSongs().find((s) => s.id === r.song);
  if (!song) return false;
  const last = b.res.slice(-2), two = last.length === 2 && last.every((x) => x.ok) && b.res.length - (b.moved || 0) >= 2;
  // 2026-12-11 (Viktor: "Прошел 2 раза а оно ниче"): a step the engine gave (r.eng) moves on by the engine's own rule,
  // e.g. from memory two bars at a time = one clean run; two in a row are asked only of a step the block chose itself
  const one = !!r.eng && last.length > 0 && last[last.length - 1].ok && b.res.length - (b.moved || 0) >= 1;
  let st = E.pieceStep(song, planProg(), { now: Date.now(), tzMin: tzNow(), drills: SES_DRILLS, recent: b.steps });
  let mode = E.SONG_MODE[st.mode] || 'notes';
  if (st.from === r.from && st.to === r.to && st.hands === r.hands && mode === r.mode) {
    // The engine keeps the step although it went clean twice in a row (or ran six times): a one-bar loop in Learn was
    // played clean 40 times in a simulated block. Go back up to the step of this block he came down from.
    const up = (two || st.changed === 'repeats') && upStep(b, r);
    if (!up) return false;
    st = { ...up, up: true, why: 'Two clean in a row: back to ' + E.barsText(up.from, up.to) + (up.mode === 'c' ? ' from memory' : '') };
    mode = E.SONG_MODE[st.mode] || 'notes';
  }
  if (!two && !one && st.changed !== 'repeats') return false; // after misses the step-back sheet asks first
  b.moved = b.mark = b.res.length;
  b.afterBack = false;
  const nr = { type: 'song', song: r.song, from: st.from, to: st.to, hands: st.hands, mode, hide: !!st.hide, metro: st.mode === 'r', ...(st.up ? {} : { eng: true }) };
  collectRun(b);
  b.runs.splice(b.ri + 1, 0, nr);
  b.ri++; b.run = nr;
  // the strip names the new step and its own rule; the plan's why-line belonged to the step the block started with
  b.adj = E.stepText(st);
  b.why2 = st.why || 'Next step';
  const what = st.changed === 'repeats' && !two && !one ? 'Six tries of the same bars' : two ? '2 clean in a row' : 'Clean';
  toast(what + ' · next: ' + E.barsText(st.from, st.to));
  paintSesStrip();
  if (S.sp && S.sp.sesRun === r && st.changed !== 'repeats') { S.sp.fb = (mode === 'recall' || r.mode === 'recall' ? 'Clean from memory' : 'Clean') + ' · next: ' + E.barsText(st.from, st.to).toLowerCase(); S.sp.fbc = 'ok'; paintSong(); }
  // the finished run stays on screen for a moment; if he left the song screen meanwhile, Resume starts the new step
  clearTimeout(ses.moveTm);
  ses.moveTm = setTimeout(() => { if (S.ses.on && S.ses.blocks[S.ses.block] === b && b.run === nr && !S.ses.wait && !S.sheet && S.screen === 'song' && !(S.sp && S.sp.sesRun === nr)) runStart(nr); }, 1400);
  return true;
}

// The harder step of this block the current one came down from: the newest earlier step that holds its bars and asks
// more (from memory or in rhythm instead of Learn, more bars, or hands together). null when there is none.
const MODE_RANK = { n: 0, r: 1, c: 2, p: 3 };

function upStep(b, r) {
  const m = MODE_CODE[r.mode] || 'n';
  for (let i = b.steps.length - 1; i >= 0; i--) {
    const x = b.steps[i];
    if (x.from > r.from || x.to < r.to) continue;
    // never easier in any way (mode, bars, hands), harder in at least one
    if ((MODE_RANK[x.mode] || 0) < (MODE_RANK[m] || 0) || (r.hands === 'B' && x.hands !== 'B') || (r.hands !== 'B' && x.hands !== 'B' && x.hands !== r.hands)) continue;
    const harder = (MODE_RANK[x.mode] || 0) > (MODE_RANK[m] || 0) || x.to - x.from > r.to - r.from || (x.hands === 'B' && r.hands !== 'B');
    if (harder) return { mode: x.mode, from: x.from, to: x.to, hands: x.hands };
  }
  return null;
}

// Ways a song block can be made easier now, the generator's suggestion first.
function backWays(r) {
  const w = [];
  if (r.mode === 'rhythm' || r.mode === 'perf') w.push('slower');
  if (r.hands === 'B') w.push('one hand');
  if (r.to - r.from >= 2) w.push('shorter');
  if (r.hide || r.mode === 'recall' || r.mode === 'perf') w.push('hint');
  return w.length ? w : ['shorter'];
}

// The items of a task run, the ones missed in this block first.
function ownKeys(b, r) {
  const missed = new Set(b.res.filter((x) => !x.ok && x.id).map((x) => x.id)), own = [...new Set(r.keys || [])];
  return [...own.filter((k) => missed.has(E.baseKey(k))), ...own.filter((k) => !missed.has(E.baseKey(k)))];
}

const patSlower = (id) => { const bpm = E.patBpm(ST.data, id); return { bpm, slow: Math.max(E.PAT.MIN, Math.round(bpm / E.PAT.UP)) }; };

// Step-back options for the sheet: [{ id, title, text }]; none = nothing easier to offer.
export function stepOptions(b) {
  const r = b.run;
  if (r.h && r.h.kind === 'chord') return [{ id: 'teach', title: r.h.id + ': shape and fingers again', text: 'The keys are shown, then ' + (r.h.step >= 4 ? 'mixed' : 'by name') + ' again' }];
  // Build a chord has no round with help: the step before is the way back
  if (r.h) return r.h.step > 1 ? [{ id: 'easier', title: 'Build a chord · ' + E.H_BUILD[r.h.step - 2].t, text: 'The step before, then this one again' }] : [];
  if (r.type === 'rc') return []; // the course steps back by itself: two failed runs = one step more help (rcourse.js)
  if (r.type === 'pattern') { const t = patSlower(r.pat); return t.slow < t.bpm ? [{ id: 'slower', title: 'Slower: ' + t.bpm + ' → ' + t.slow + ' bpm', text: 'The same pattern, more time between the clicks' }] : []; }
  if (r.type !== 'song') {
    if (!r.keys) return [];
    const own = ownKeys(b, r), out = [];
    if (r.type === 'round') out.push({ id: 'teach', title: 'Learn it again with help', text: 'The same items with the keys shown, then the mixed series again' });
    if (own.length > 2) out.push({ id: 'fewer', title: 'Fewer at once', text: own.slice(0, 2).map((k) => E.itemLabel(k, cfg.blackNames)).join(', ') + ' only, then the others come back' });
    return out;
  }
  const sng = findSong(r.song), pct = tempoPct(sng);
  const half = Math.max(r.from + 1, Math.floor((r.from + r.to) / 2));
  const all = {
    slower: { id: 'slower', title: 'Slower: ' + pct + ' → ' + Math.max(30, pct - 10) + ' %', text: 'Same bars, more time between clicks' },
    'one hand': { id: 'one hand', title: 'Right hand only', text: E.barsText(r.from, r.to) + ', melody only, then hands together' },
    shorter: { id: 'shorter', title: E.barsText(r.from, half).replace(/^b/, 'B') + ' only', text: 'Shorter, then the rest comes back' },
    hint: { id: 'hint', title: 'With the timeline and hints', text: 'Learn mode where the misses are, then from memory again' },
  };
  const ways = backWays(r).filter((x) => x !== 'slower' || pct > 30);
  const first = ways.includes(b.how) ? b.how : ways[0];
  return [first, ...ways.filter((x) => x !== first)].map((x) => all[x]);
}

export function stepBack(id) {
  const ses = S.ses, b = ses.blocks[ses.block], r = b.run;
  b.autoBack = id; // his yes: the next step back in this block comes without the sheet (stepBackOn)
  S.sheet = null; paintSheet();
  let nr = null;
  if (r.h) {
    nr = id === 'easier' ? { type: 'round', h: { ...r.h, step: r.h.step - 1 } } : { type: 'round', h: { kind: 'chord', id: r.h.id, step: 2 }, teach: true };
    b.adj = id === 'easier' ? 'The step before' : 'Shape and fingers again';
    b.runs.splice(b.ri + 1, 0, nr, { type: 'round', h: { ...r.h }, adj: '' }); // adj: what the strip says when this run starts
  } else if (r.type === 'pattern') {
    // the pattern's own tempo goes one step down; two passes in a row take it up again (patterns.js)
    const t = patSlower(r.pat), pat = ST.data.pat || (ST.data.pat = {});
    pat[r.pat] = { n: 0, best: 0, ...(pat[r.pat] || {}), bpm: t.slow, pass: 0 };
    nr = { ...r };
    b.adj = 'Slower: ' + t.slow + ' bpm';
    b.runs.splice(b.ri + 1, 0, nr);
  } else if (r.type !== 'song') {
    // both are teaching repeats (keys shown, or two items only): they are not judged and count for nothing
    const own = ownKeys(b, r), few = id === 'teach' ? own.slice(0, 3) : own.slice(0, 2);
    nr = { type: r.type, ...(r.type === 'readp' ? { step: 0 } : {}), keys: E.spread(id === 'teach' ? [...few, ...few] : [...few, ...few, ...few]), teach: true, ...(id === 'teach' ? { show: true } : {}) };
    b.adj = id === 'teach' ? 'With help again' : 'Fewer at once';
    b.runs.splice(b.ri + 1, 0, nr, ...E.partRuns(b.p, { data: ST.data, songs: planSongs(), prog: ST.prog }).map((x, i) => (i ? x : { ...x, adj: '' })));
  } else {
    nr = { ...r };
    if (id === 'slower') {
      // for this session only: the tempo he set for the piece in Songs comes back when the session ends (sesEnd)
      const sng = findSong(r.song), k = tid(sng), v = Math.max(30, tempoPct(sng) - 10);
      if (!ses.tempo0[k]) ses.tempo0[k] = { was: cfg.song.tempo[k] };
      ses.tempo0[k].set = v;
      setTempo(sng, v);
      b.adj = 'Slower: ' + v + ' %';
    }
    if (id === 'one hand') { nr.hands = 'R'; b.adj = 'Right hand only'; }
    if (id === 'shorter') { nr.to = Math.max(r.from + 1, Math.floor((r.from + r.to) / 2)); b.adj = E.barsText(nr.from, nr.to) + ' only'; }
    if (id === 'hint') { nr.hide = false; if (nr.mode === 'recall' || nr.mode === 'perf') nr.mode = 'notes'; b.adj = 'With the timeline'; }
    b.runs.splice(b.ri + 1, 0, nr);
  }
  collectRun(b);
  b.mark = b.res.length;
  b.afterBack = !nr.teach; // one more miss right after the step back leads to the prerequisite
  b.ri++; b.run = nr;
  runStart(nr);
}

// The prerequisite a block goes to after the step back did not help: the skill it needs (technique), or the same bars
// in Learn with the timeline (the piece).
export function prereqFor(b) {
  const r = b.run;
  if (b.p.part === 'tech') {
    const s = E.skillOf(b.p.skill), pre = s && E.prereqOf(ST.data, s);
    const runs = pre ? E.drillRuns(pre, E.drillFor(pre, SES_DRILLS), { data: ST.data, songs: planSongs(), prog: ST.prog }) : [];
    return runs.length ? { title: pre.title, text: 'Two minutes on it, then this step goes on, or the next lesson starts with it', runs: runs.map((x) => (x.type === 'song' ? { ...x, max: 2 } : x)) } : null;
  }
  if (b.p.part === 'piece' && r.type === 'song' && (r.mode !== 'notes' || r.hide || r.hands === 'B')) {
    const nr = r.mode !== 'notes' || r.hide ? { ...r, mode: 'notes', hide: false, metro: false, max: 2 } : { ...r, hands: 'R', max: 2 };
    return { title: E.barsText(r.from, r.to) + (nr.hands === 'R' && r.hands === 'B' ? ', right hand' : ' with the timeline'), text: 'Learn mode, two tries, then this step goes on', runs: [nr] };
  }
  return null;
}

export function prereqGo() {
  const ses = S.ses, b = ses.blocks[ses.block], p = prereqFor(b);
  S.sheet = null; paintSheet();
  if (!p) return;
  const was = b.adj;
  b.adj = 'Prerequisite: ' + p.title;
  collectRun(b);
  b.runs.splice(b.ri + 1, 0, ...p.runs, { ...b.run, adj: was });
  ses.bEnd = Math.max(ses.bEnd, performance.now() + 120000);
  b.ri++; b.run = b.runs[b.ri];
  toast('2 min on ' + p.title + ', then back');
  runStart(b.run);
}

// What a run produced so far: { n (independent tries, or runs), ok (good ones), u (unit, E.UNIT) }; null = nothing to read.
export function runTally(r) {
  if (!r || r.void) return null; // void: stopped while the app was away, counted nowhere
  const own = (rs) => rs.filter((x) => !x.again && !(x.dep && x.dep.length));
  if (r.type === 'round' && S.round && S.round.sesRun === r) { const o = own(S.round.results); return { n: o.length, ok: o.filter((x) => x.first).length, u: 'first' }; }
  if (r.type === 'read' && S.read && S.read.sesRun === r) { const o = own(S.read.results); return { n: o.length, ok: o.filter((x) => x.first).length, u: 'first' }; }
  if (r.type === 'song' && S.sp && S.sp.sesRun === r) return { n: (S.sp.runs || 0) - r.r0, ok: (S.sp.cleans || 0) - r.c0, u: 'clean' };
  if (r.type === 'guide') return r.tally || null;
  return drillTally(r);
}

// Adds to the block what the running run gave since it was read last (r.cn / r.cok = what is in the block already):
// a block that goes on after "+2 min" is read again at its end and nothing is counted twice.
export function collectRun(b) {
  const r = b.run, d = runTally(r);
  if (!d) return;
  b.n += d.n - (r.cn || 0); b.ok += d.ok - (r.cok || 0);
  r.cn = d.n; r.cok = d.ok;
  if (d.u !== 'first' && d.u !== 'clean' && d.n) b.u = b.u || d.u;
}

// What a drill run that is not a task round, Read notes or a song gave so far: { n, ok, u } (u = unit, E.UNIT), else null.
function drillTally(r) {
  if (r.type === 'feel' && S.feel && S.feel.sesRun === r) return { n: S.feel.res.length, ok: S.feel.res.filter((x) => x.ok).length, u: 'found' };
  if (r.type === 'beat' && S.beat && S.beat.sesRun === r) { const ch = S.beat.marks.slice(1).filter(Boolean); return { n: S.beat.hint ? 0 : ch.length, ok: S.beat.hint ? 0 : ch.filter((m) => m.k === 'ok').length, u: 'beat' }; }
  if (r.type === 'pattern' && S.rr && S.rr.sesRun === r) return { n: r.res ? 1 : 0, ok: r.res && r.res.pass ? 1 : 0, u: 'pass' };
  if (r.type === 'rc' && S.rc && S.rc.sesRun === r) return { n: r.res ? 1 : 0, ok: r.res && r.res.pass ? 1 : 0, u: 'pass' };
  if (r.type === 'shift' && S.sh && S.sh.sesRun === r) return { n: S.sh.res.length, ok: S.sh.res.filter((x) => x.ok).length, u: 'moves' };
  if (r.type === 'moves' && S.mv && S.mv.sesRun === r) return { n: S.mv.res.length, ok: S.mv.res.filter((x) => x.ok).length, u: S.mv.grp ? 'groups' : 'found' };
  if (r.type === 'keys' && S.kc && S.kc.sesRun === r) return { n: S.kc.res.length, ok: S.kc.res.filter((x) => !x.dep.length && x.first).length, u: 'first' }; // a shown key is played (n) but never a first try
  if (r.type === 'chfeel' && S.cf && S.cf.sesRun === r) return { n: S.cf.res.length, ok: S.cf.res.filter((x) => x.ok).length, u: 'landed' };
  if (r.type === 'sread' && S.sr && S.sr.sesRun === r) { const o = srOwn(S.sr); return { n: o.length, ok: o.filter((x) => x.ok).length, u: 'first' }; }
  if (r.type === 'readp' && S.rp2 && S.rp2.sesRun === r) { const o = S.rp2.res.filter((x) => !x.again && !(x.dep && x.dep.length)); return { n: o.length, ok: o.filter((x) => x.first).length, u: 'first' }; }
  return null;
}

// In a session a drill run that ended by itself goes on to the next run; its own result screen is skipped and one
// line says how it went (as task rounds in a session, which go on without their summary).
export const sesOwn = (o) => !!(S.ses.on && !S.ses.wait && o && o.sesRun && S.ses.blocks[S.ses.block] && S.ses.blocks[S.ses.block].run === o.sesRun);

export function sesDrillDone(line) { if (line) toast(line); sesBlockDone(); }

export function stopActivity() {
  if (S.round) clearTimeout(S.round.tm);
  if (S.read) clearTimeout(S.read.tm);
  if (S.screen === 'feel' && S.feel && !S.feel.finished) feelPause();
  if (S.screen === 'beat' && S.beat && !S.beat.done) { beatStop(); S.beat.done = true; pmFree(S.beat); }
  if (S.screen === 'rhy' && S.rr && !S.rr.done) { rhyStop(); S.rr.done = true; } // a run cut short is not stored
  if (S.screen === 'rcx' && S.rc && S.rc.st !== 'done') { rcHush(); S.rc.st = 'stopped'; }
  if (S.screen === 'shift' && S.sh && !S.sh.finished) { shStop(); S.sh.finished = true; }
  if (S.screen === 'moves' && S.mv && !S.mv.finished) { mvStop(); S.mv.finished = true; }
  if (S.screen === 'keys' && S.kc && !S.kc.finished) { clearTimeout(kcTm); S.kc.finished = true; }
  if (S.screen === 'chfeel' && S.cf && !S.cf.finished) { cfStop(); S.cf.finished = true; }
  if (S.screen === 'readp' && S.rp2 && !S.rp2.finished) { clearTimeout(S.rp2.tm); S.rp2.finished = true; }
  if (S.screen === 'sread' && S.sr && !S.sr.finished) { clearTimeout(S.sr.tm); S.sr.finished = true; }
  if (S.screen === 'srintro' && S.sri && !S.sri.finished) S.sri.finished = true;
  if (S.screen === 'song' && S.sp) { abandon('left'); clearTimeout(S.sp.tm); stopListen(); appStop(S.sp); metro(false); S.sp.rs = 'idle'; S.sp.T = null; if (S.sp.pm) { S.sp.pm = false; pm.stop(); } }
}

export function sesGo(i) {
  const ses = S.ses;
  S.sheet = null;
  clearTimeout(ses.moveTm);
  if (i >= ses.blocks.length) { sesEnd(true); return; }
  if (i > 0 && !ses.replanned && ses.blocks[0].p.part === 'cold') { // the check decides the rest: failed checks land in this session
    ses.replanned = true;
    ses.changes.push(...syncSk(true));
    // the piece stays the one the plan promised, whatever piece the check played
    try { const g = genSession(ses.gen.min, ses.blocks[0].p, ses.gen.song); ses.gen = g; setBlocks(g.parts, 1); } catch (err) { addLog('plan: ' + err.message); }
    if (i >= ses.blocks.length) { sesEnd(true); return; }
  }
  freeReplan(i);
  ses.block = i; ses.over = false; ses.wait = false; ses.last = performance.now();
  const b = ses.blocks[i];
  if (!b.runs.length) { sesGo(i + 1); return; }
  ses.bEnd = performance.now() + b.min * 60000 + (b.bonus || 0);
  const rec = b.p.skill && (ST.data.skills || {})[b.p.skill];
  b.done0 = !!(rec && 'PR'.includes(rec.s) && !rec.fail); // its series stood before this block: nothing to wait for
  b.ri = 0; b.run = b.runs[0];
  runStart(b.run);
  paintSesTime();
}

// The closing play-through is planned again when the block before it ends (the sheet names its bars) and when it starts: with the bars the piece block really worked on
// today (it may have moved on from the step of the plan) and with what is clean from memory by now.
function freeReplan(i) {
  const ses = S.ses, b = ses.blocks[i];
  if (!b || b.p.part !== 'free') return;
  const songs = allSongs(), song = songs.find((x) => x.id === b.p.song), pb = ses.blocks.slice(0, i).reverse().find((x) => x.p.part === 'piece' && x.p.song === b.p.song);
  if (!song || !pb) return;
  const ok = pb.steps.filter((x) => x.ok), ref = ok[ok.length - 1] || pb.steps[pb.steps.length - 1] || pb.p;
  let from = ref.from, to = ref.to;
  // the other bars played clean today with the same hands join in while they touch (bar 1, then bar 2 = bars 1–2)
  for (let grown = true; grown;) { grown = false; for (const x of ok) if (x.hands === ref.hands && x.from <= to && x.to >= from && (x.from < from || x.to > to)) { from = Math.min(from, x.from); to = Math.max(to, x.to); grown = true; } }
  let p = null;
  try { p = E.freePart(song, planProg(), { from, to, hands: ref.hands }, { drills: SES_DRILLS, min: b.p.min, now: Date.now(), tzMin: tzNow() }); } catch (err) { addLog('plan: ' + err.message); }
  if (!p) return;
  Object.assign(b, E.planRows({ parts: [p] }, { songs, data: ST.data })[0], { p, runs: E.partRuns(p, { data: ST.data, songs, prog: ST.prog }) });
}

// A run of the block ended by itself (a round, a By feel round, the song runs it was given): the next run, another
// series while the block has time, or the sheet between blocks.
export function sesRunDone() {
  const ses = S.ses, b = ses.blocks[ses.block];
  if (!ses.on || ses.wait) return;
  // a lesson's rhythm on one key (0.30.0): its pass moves the ladder; not passed, the same pattern again (up to the step's limit)
  if (b.lad && b.run && b.run.type === 'pattern' && b.run.lad && !b.run.judged) {
    const r = b.run;
    r.judged = true;
    const ok = !!(r.res && r.res.pass);
    if (ladMove(b, r, [{ ok }])) return;
    if (!b.lad.st.end) { runStart(r); return; }
    return;
  }
  if (sesWatch()) return; // a sheet asks first; closing it moves on
  // a drill that ends by itself is judged here: its series passed = the block may close; two failed runs = slower;
  // six runs of the same = enough
  const res = drillResult(b);
  collectRun(b);
  if (res && ((res.ok && seriesDone(b)) || drillAdapt(b, res))) return;
  if (ses.over && !b.lad) { sesBlockDone(false, 'time'); return; } // over its minutes: the run that ended is the natural end
  if (b.ri + 1 < b.runs.length) { b.ri++; b.run = b.runs[b.ri]; if (b.run.adj !== undefined) b.adj = b.run.adj; runStart(b.run); return; }
  if (b.p.part === 'tech' && ses.bEnd - performance.now() > 45000) { // time left: another series of the same skill
    const more = E.partRuns(b.p, { data: ST.data, songs: planSongs(), prog: ST.prog });
    if (more.length) { b.runs.push(...more); b.ri++; b.run = b.runs[b.ri]; runStart(b.run); return; }
  }
  sesBlockDone(false, 'tasks');
}

export const runOver = () => {
  const r = S.ses.blocks[S.ses.block].run;
  return !!r && ((r.type === 'round' && S.round && S.round.sesRun === r && S.round.finished) || (r.type === 'read' && S.read && S.read.sesRun === r && S.read.finished)
    || (r.type === 'feel' && S.feel && S.feel.sesRun === r && S.feel.finished) || (r.type === 'song' && !!r.max && S.sp && S.sp.sesRun === r && (S.sp.runs || 0) - r.r0 >= r.max)
    || (r.type === 'beat' && S.beat && S.beat.sesRun === r && S.beat.done) || (r.type === 'pattern' && S.rr && S.rr.sesRun === r && S.rr.done) || (r.type === 'rc' && S.rc && S.rc.sesRun === r && S.rc.st === 'done')
    || (r.type === 'shift' && S.sh && S.sh.sesRun === r && S.sh.finished) || (r.type === 'readp' && S.rp2 && S.rp2.sesRun === r && S.rp2.finished) || (r.type === 'sread' && S.sr && S.sr.sesRun === r && S.sr.finished)
    || (r.type === 'moves' && S.mv && S.mv.sesRun === r && S.mv.finished) || (r.type === 'chfeel' && ((S.cf && S.cf.sesRun === r && S.cf.finished) || r.void))
    || (r.type === 'keys' && S.kc && S.kc.sesRun === r && S.kc.finished));
};

// The block is over (time is up, its runs ran out, or Next was pressed): keep its result and offer the next block.
export function sesBlockDone(manual = false, why = '') {
  const ses = S.ses;
  if (!ses.on || ses.wait) return;
  if (!manual && !why && !sesActive()) return; // a drill of his own asked, not the session's
  if (!manual && !why && !ses.over && runOver()) { sesRunDone(); return; } // a round ended inside a block that goes on
  const b = ses.blocks[ses.block];
  if (G && !G.over && G.sesRun && b.runs.includes(G.sesRun)) { G.sesRun.ending = true; gdStop('choice', true); } // Next / Finish on the strip ends the piece block's sitting
  ses.why = why || (ses.over ? 'time' : manual ? 'next' : 'tasks');
  ses.wait = true;
  clearTimeout(ses.moveTm);
  collectRun(b);
  b.closed = b.closed || (ses.why === 'early' ? 'early' : '');
  stopActivity();
  ses.changes.push(...syncSk(true));
  sesStore(false);
  saveData();
  if (ses.block >= ses.blocks.length - 1 && manual) { sesEnd(true); return; } // Finish pressed
  freeReplan(ses.block + 1); // the sheet names the bars the play-through will really open
  S.sheet = 'lesnext';
  // 0.104.0: a step that ended by itself goes on by itself in 3 s, like a clean try; after Skip step the choice waits for him
  ses.auto = !manual && ses.block < ses.blocks.length - 1 ? 3000 : 0; ses.autoAt = performance.now();
  if (ses.auto) ses.moveTm = setTimeout(() => { if (ses.on && ses.wait && S.sheet === 'lesnext' && !document.hidden) sesGo(ses.block + 1); else ses.auto = 0; }, ses.auto);
  paintSheet();
}

// "Keep going" on the sheet between blocks (0.26.0, replaces +2 / +5 min): the same block goes on until its next natural
// end (the next round or run that ends, the next lesson step); the clock keeps counting over its planned minutes. A
// piece lesson that was done starts the next lesson of the piece.
export function sesMore() {
  const ses = S.ses;
  if (!ses.on) return;
  const b = ses.blocks[ses.block];
  clearTimeout(ses.moveTm); ses.auto = 0;
  S.sheet = null; paintSheet();
  if (!ses.wait) { sesCarryOn(); return; } // the early-close sheet: keep going
  ses.wait = false;
  b.closed = '';
  paintSesTime();
  if (b.lad) {
    if (b.lad.st.end) { const L = ladNext(b); if (!L) { sesBlockDone(false, 'tasks'); return; } b.lad = { L, st: E.ladderStart(), pend: false, prev: [...(b.lad.prev || []), b.lad] }; }
    const nr = ladRunObj(b);
    if (!nr) { sesBlockDone(false, 'tasks'); return; }
    b.runs.push(nr); b.ri = b.runs.length - 1; b.run = nr; runStart(nr); paintSesStrip(); return;
  }
  const r = b.run;
  const finished = !r || runOver() || (r.type === 'song' && r.max);
  if (finished) { const more = b.p.part === 'tech' || b.p.part === 'cold' || b.p.part === 'check' ? E.partRuns(b.p, { data: ST.data, songs: planSongs(), prog: ST.prog }).map((x) => ({ ...x, max: undefined })) : [{ ...r, max: undefined }]; b.runs.push(...more); b.ri++; b.run = b.runs[b.ri]; runStart(b.run); return; }
  // the run goes on where it stopped (collectRun adds only what is new)
  if (r.type === 'song' && !(S.sp && S.sp.sesRun === r)) runStart(r); // the song screen went to another piece meanwhile
  else show(r.type === 'song' ? 'song' : S.screen);
}
