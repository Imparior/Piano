// What to do today: the learning path (six stages with a clear test each) and the 20-minute session plan.
// Pure: reads item stats, song progress and the song list; callers pass `now`.

import { mastery, weight, DAY, DUE_DAYS } from './adaptive.js';
import { stage, modeStat, rangeKey, suggestNext, finalHands, DEFAULT_THRESHOLDS } from './songprogress.js';

// Order follows a usual adult method book. `test` decides "done" from data the app has; stages 5 and 6 have no
// exercises in the app yet, so they never complete here.
export const PATH = [
  { title: 'Keyboard', what: 'All white keys, black key groups, finger numbers', crit: 'Every white key found first try, under 2 s on average' },
  { title: 'One hand at a time', what: 'Five-finger position, note lengths, landmarks on the staff', crit: 'A song phrase with each hand: Notes and Rhythm clean 3 times in a row' },
  { title: 'Both hands', what: 'Melody over long left-hand notes, intervals from 2nd to 5th', crit: 'A phrase with both hands at 80 % tempo without hints, clean again the next day' },
  { title: 'Chords C, F, G, Am', what: 'The four chords of most songs, then G7, Dm, Em and the I – IV – I – V7 – I progression', crit: 'C, F, G and Am steady, the progression in C played clean' },
  { title: 'Scales and keys', what: 'C, G and F scales over one octave, A minor and D minor', crit: 'Each scale with each hand, even, at 80 bpm', soon: true },
  { title: 'Pieces and reading', what: 'A new piece every week or two, a little sight-reading every day', crit: 'A Book 1 level piece from the page in one session', soon: true },
];

const WHITE = [0, 2, 4, 5, 7, 9, 11];

// [{ ...PATH[i], state: 'done'|'now'|'later', got, of }] plus index of the current stage.
export function pathState({ items = {}, prog, songs = [], th = DEFAULT_THRESHOLDS } = {}) {
  const phr = (fn) => songs.reduce((n, s) => n + s.phrases.filter((p) => fn(s, rangeKey(p.from, p.to))).length, 0);
  const st = (s, k, h) => stage(modeStat(prog, s.id, k, h), th, h === finalHands(s));
  const whites = WHITE.filter((pc) => { const x = items['note:' + pc]; return x && x.ind && x.ind.n >= 3 && x.box >= 2 && x.avg > 0 && x.avg < 2000; }).length;
  const apart = phr((s, k) => ['R', 'L'].every((h) => !s.notes.some((n) => n.h === h) || st(s, k, h) >= 2));
  const both = phr((s, k) => finalHands(s) === 'B' && st(s, k, 'B') === 4);
  const ch = ['chord:major:C', 'chord:major:F', 'chord:major:G', 'chord:minor:A'].filter((k) => mastery(items[k]) >= 2).length + (items['prog:C'] && items['prog:C'].ind && items['prog:C'].ind.first ? 1 : 0);
  const got = [[whites, 7], [Math.min(apart, 1), 1], [Math.min(both, 1), 1], [ch, 5], [0, 1], [0, 1]];
  let cur = got.findIndex(([a, b]) => a < b);
  if (cur < 0) cur = PATH.length - 1;
  return { cur, stages: PATH.map((p, i) => ({ ...p, got: got[i][0], of: got[i][1], state: i < cur ? 'done' : i === cur ? 'now' : 'later' })) };
}

// Items whose review time has come (seen before, not solid-and-fresh).
export function dueCount(items, now = Date.now()) {
  return Object.values(items).filter((s) => s.n > 0 && (now - s.last) / DAY >= DUE_DAYS[s.box]).length;
}

// The session: up to four blocks. song = the song practiced last (or the first one).
//   check   the phrase and hands played on an earlier day, wait mode, hints hidden        (only if there is one)
//   drills  mixed round of what is due
//   song    the next phrase and hands by progress; Notes until they are clean, then Rhythm
//   finish  the same phrase once in Rhythm mode with the metronome
// Each block: { id, title, text, min, song?, from?, to?, hands?, mode?, hide?, metro? }.
export function planSession({ items = {}, prog, songs = [], th = DEFAULT_THRESHOLDS, now = Date.now(), tzMin = 0 } = {}) {
  const out = [];
  if (!songs.length) return [{ id: 'drills', title: 'Drills', text: 'Notes, intervals and chords, mixed', min: 10 }];
  const day = (t) => Math.floor((t - tzMin * 60000) / DAY);
  const log = (prog.log || []).filter((r) => !r.ab && songs.some((s) => s.id === r.song));
  const lastRun = log[log.length - 1];
  const song = (lastRun && songs.find((s) => s.id === lastRun.song)) || songs[0];
  const hl = { R: 'right hand', L: 'left hand', B: 'both hands' };
  const name = (s, from, to) => { const i = s.phrases.findIndex((p) => p.from === from && p.to === to); return i >= 0 ? 'phrase ' + (i + 1) : 'bars ' + (from + 1) + '–' + to; };
  const before = [...log].reverse().find((r) => day(r.t) < day(now) && r.song === song.id);
  if (before) {
    const [from, to] = before.range.split('-').map(Number);
    out.push({ id: 'check', title: 'Check', text: `${song.title}: ${name(song, from, to)}, ${hl[before.hands]}, no hints`, min: 2, song: song.id, from, to, hands: before.hands, mode: 'notes', hide: true });
  }
  const due = dueCount(items, now);
  out.push({ id: 'drills', title: 'Drills', text: (due ? due + (due === 1 ? ' item' : ' items') + ' due: ' : 'New items: ') + 'notes, intervals, chords, mixed', min: 5 });
  const nx = suggestNext(song, prog, th, now);
  const p = nx ? song.phrases[nx.phrase] : { from: 0, to: song.phrases.length ? song.phrases[song.phrases.length - 1].to : 1 };
  const hands = nx ? nx.hands : finalHands(song);
  const stg = nx ? nx.stage : 4;
  const what = nx ? name(song, p.from, p.to) : 'the whole song';
  const mode = stg === 0 ? 'notes' : 'rhythm';
  out.push({ id: 'song', title: 'Song', text: `${song.title}: ${what}, ${hl[hands]}: ${['Notes first, then Rhythm', 'Rhythm with the line', 'Rhythm at 80 % without hints', 'one clean run confirms yesterday', 'keep it fresh'][stg]}`, min: 8, song: song.id, from: p.from, to: p.to, hands, mode, hide: stg >= 2 && stg < 4 });
  out.push({ id: 'finish', title: 'Finish', text: `Play ${what} once with the metronome`, min: 2, song: song.id, from: p.from, to: p.to, hands, mode: 'rhythm', metro: true });
  return out;
}
