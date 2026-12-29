// What Progress shows (progressview.js): the time report, what is hardest now and the skill counts.
import * as E from '../engine/index.js';
import { dayTitle, isWeak } from '../progressview.js';
import { REASON } from '../lpview.js';
import { ST } from './state.js';
import { cfg, findSong, planSongs, realSongs } from './store.js';
import { addLog } from './hub.js';
import { histInfo, mainPiece, syncSk, tzNow } from './today.js';
import { facetsOf, songWords } from './songpaint.js';
import { finH } from './songcore.js';

const DRILL_OF = { pitch: 'find', note: 'find', staff: 'read', int: 'ivl', chord: 'free', build: 'build' };

// The song the lessons follow, else the one played last
function hardSong() {
  const main = mainPiece();
  if (main) return findSong(main.id);
  const last = (ST.prog.log || []).slice(-1)[0];
  const s = last && findSong(last.song);
  return s || findSong((realSongs()[0] || {}).id);
}

// Where the song goes wrong: the joins he stops at, then the bars that need attention
function songSpots() {
  const s = hardSong();
  if (!s || s.warm) return [];
  const fin = finH(s), F = facetsOf(s), W = songWords(s), n = E.bars(s).length, out = [], used = new Set();
  const go = (from, to) => ({ act: 'sg', data: { x: 'go', id: s.id, mode: 'notes', from, to, hands: fin } });
  for (const [, r] of F.seams) {
    if (out.length >= 2) break;
    if (r.hands !== fin || r.state !== 'open' || r.bar < 1) continue;
    out.push({ t: `Bar ${r.bar} into ${r.bar + 1}`, why: 'You stop here in the last tries', ...go(r.bar - 1, r.bar + 1) });
    used.add(r.bar); used.add(r.bar - 1);
  }
  for (let b = 0; b < n && out.length < 4; b++) {
    if (W[fin][b] !== 'attention' || used.has(b)) continue;
    const why = ((F.bars[b][fin] || {}).reasons || []).map((k) => REASON[k]).filter(Boolean)[0];
    if (!why) continue;
    const r = E.practiceRange(b, n);
    out.push({ t: `Bar ${b + 1}`, why, ...go(r.from, r.to) });
  }
  return out;
}

// The drill answers that are weak on their own
function weakItems(room) {
  const d = ST.data;
  return E.weakest(d.items, 40).filter((k) => isWeak(d.items[k]) && DRILL_OF[k.split(':')[0]]).slice(0, room).map((k) => {
    const i = d.items[k].ind || { n: 0, first: 0 };
    return { t: E.itemLabel(k, cfg.blackNames), why: i.n ? `${i.first} of ${i.n} first try` : 'No answer on your own yet', act: 'drill', data: { v: DRILL_OF[k.split(':')[0]] } };
  });
}

function skillTracks() {
  syncSk();
  return E.skillMap(ST.data, { songs: planSongs(), now: Date.now(), tzMin: tzNow(), inSession: [], all: true }).map((t) => {
    const all = t.steps.flatMap((s) => s.skills);
    return { id: t.id, title: t.title, total: all.length, known: all.filter((s) => s.code === 'r' || s.code === 'p').length };
  });
}

export function progressInfo() {
  const now = Date.now(), tz = (t) => new Date(t).getTimezoneOffset();
  let spots = [];
  try { spots = songSpots(); } catch (err) { addLog('progress: ' + err.message); }
  return {
    rep: E.practiceReport(ST.data, now, tz), today: E.dayLabel(E.dayOf(now, tz)),
    hard: [...spots, ...weakItems(Math.max(2, 5 - spots.length))].slice(0, 5), tracks: skillTracks(),
  };
}

// History with the time of each day beside its name
export function historyInfo() {
  const now = Date.now(), tz = (t) => new Date(t).getTimezoneOffset(), rep = E.practiceReport(ST.data, now, tz), today = E.dayLabel(E.dayOf(now, tz));
  return { days: histInfo().days, mins: Object.fromEntries(rep.days.map((x) => [dayTitle(x.day, today).replace(/^(Today|Yesterday) · /, ''), x.ms])) };
}
