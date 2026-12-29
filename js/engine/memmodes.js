// Memory modes and transitions on the song screen (plan "Guided learning", thread F, approved by Viktor 2026-12-16).
// Pure: no DOM, no clock (callers pass beats and a random function).
//
//   FADE, fadeOf, fadeAfter, fadeKey   the help levels of Recall: Notes -> Heads -> First notes -> None, one clean try moves
//                                      one level down, a failed one level up
//   firstOnsets(song, bs, from, to, hands, win)  the notes at the first onset of every bar (the "First notes" level)
//   pickStart(...)                     a random bar of the range to start from (never the first, never twice in a row)
//   startWin(bs, from, to, bar), leadWin(bs, bar)  the beat windows of a start in the middle and of its lead-in bar
//   previewAt(o)                       the left-hand position that comes next, shown in the last beat before a seam
//
// Counting rule: a Recall try with notes on the screen (Notes, Heads, First notes) is practice, never from memory: the
// run is kept with hint 1 (counts neither way). Only None counts as Recall. A start in the middle is a window run
// (logged only, it never moves a bar's status): it is the "start from the middle" measure of the plan.
import { beatLen } from './song.js';

export const FADE = [
  { id: 'full', label: 'Notes', notes: 'all', fingers: true, line: 'Notes and fingers on the staff' },
  { id: 'heads', label: 'Heads', notes: 'all', fingers: false, line: 'Note heads, no fingers' },
  { id: 'first', label: 'First notes', notes: 'first', fingers: false, line: 'Bar lines and the first note of each bar' },
  { id: 'off', label: 'None', notes: 'none', fingers: false, line: 'Nothing on the staff' },
];
export const FADE_IDS = FADE.map((f) => f.id);
export const FADE_START = { off: 'off', start: 'start' }; // defaults: today's Recall, from the first bar
export const fadeOf = (id) => FADE.find((f) => f.id === id) || FADE[FADE.length - 1];
export const fadeShowsNotes = (id) => fadeOf(id).notes !== 'none'; // such a try is help, not memory

// One clean try: one level toward None; a try with a mistake: one level back toward Notes.
export function fadeAfter(id, clean) {
  const i = Math.max(0, FADE_IDS.indexOf(id));
  return FADE_IDS[Math.max(0, Math.min(FADE_IDS.length - 1, i + (clean ? 1 : -1)))];
}
// A try of a fragment that does not count (help, off the block) neither fades nor un-fades it: the caller skips fadeAfter.
export const fadeKey = (songId, from, to, hands) => `${songId}:${from}-${to}:${hands}`;

const EPS = 1e-6;
const inBar = (b, t) => t >= b.t - EPS && t < b.t + b.len - EPS;
const handsOk = (n, hands) => hands === 'B' || n.h === hands;

// The notes of the first onset of each bar in from..to (both hands when `hands` is B). A window keeps only the bars it
// touches (a note outside the window is not on the screen).
export function firstOnsets(song, bs, from, to, hands = 'B', win = null) {
  const out = [];
  for (let b = from; b < to && b < bs.length; b++) {
    const ns = song.notes.filter((n) => handsOk(n, hands) && inBar(bs[b], n.t) && (!win || (n.t >= win[0] - EPS && n.t < win[1] - EPS)));
    if (!ns.length) continue;
    const t0 = Math.min(...ns.map((n) => n.t));
    for (const n of ns) if (Math.abs(n.t - t0) < EPS) out.push(n);
  }
  return out;
}

// Bars of from..to where a note of `hands` starts, after the first bar of the range (the run needs something to play
// before the end and the first bar is the plain start).
export function startBars(song, bs, from, to, hands = 'B') {
  const out = [];
  for (let b = from + 1; b < to && b < bs.length; b++) if (song.notes.some((n) => handsOk(n, hands) && inBar(bs[b], n.t))) out.push(b);
  return out;
}
// rnd() in [0, 1). prev = the bar picked last time (not picked again while another bar is left).
export function pickStart(song, bs, from, to, hands, rnd = Math.random, prev = null) {
  let c = startBars(song, bs, from, to, hands);
  if (!c.length) return null;
  if (c.length > 1 && prev != null) c = c.filter((b) => b !== prev);
  return c[Math.min(c.length - 1, Math.floor(rnd() * c.length))];
}
// The beat window of a start in the middle: from the bar to the end of the range.
export const startWin = (bs, from, to, bar) => [bs[bar].t, to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[to].t];
// The lead-in: the bar before the start, played by the app. Needs a bar before the start inside the range.
export const leadWin = (bs, from, bar) => (bar > from ? [bs[bar - 1].t, bs[bar].t] : null);

// The next left-hand position, shown small above the staff while the last beat of a bar plays and the seam into the next
// bar is not yet joined. o = { song, bs, map (lhmap.lhBars), beat, from, to, hands, seam (bar entered -> seam record or null) }.
// Returns { bar (0-based, the bar entered), keys (midis of the first sound) } or null. Not on a hand that has no left
// hand to move, not when the hand stays where it is, not after a clean crossing (the seam record says it is joined).
export function previewAt(o) {
  const { bs, map, beat, from, to, hands } = o;
  if (hands === 'R' || beat == null || !map) return null;
  const b = bs.findIndex((x) => beat >= x.t - EPS && beat < x.t + x.len - EPS);
  if (b < from || b + 1 >= to || b + 1 >= bs.length) return null;
  if (beat < bs[b].t + bs[b].len - beatLen(bs[b]) - EPS) return null; // only the last beat of the bar
  const nx = map[b + 1], cur = map[b];
  if (!nx || !nx.played || !nx.first || !nx.first.length) return null;
  if (cur && cur.played && cur.pos && cur.pos.length && cur.pos[cur.pos.length - 1].keys && sameKeys(cur.pos[cur.pos.length - 1].keys, nx.first)) return null;
  const r = o.seam ? o.seam(b + 1) : null;
  if (r && r.clean >= 1 && r.state !== 'open') return null; // it fades out after the first clean crossing
  return { bar: b + 1, keys: nx.first.slice() };
}
const sameKeys = (a, b) => a.length === b.length && a.every((m, i) => m === b[i]);

// Seams to practise as drill spots (same shape as drill.js drillSpots, kind 'seam'): the bars of from..to whose entry is
// not joined yet: open (a stop or a wrong first key in 2 of the last 3 crossings), joining (crossed, not yet 2 clean in runs of
// 4+ bars), or never crossed in a run (played alone only: "learned 1-4 and 5-8, cannot join them").
// seam(bar, hands) -> seam record or null (seams.js seamOf). With both hands and the left hand's seam open (the right hand's
// not) the spot says lhFirst: the ladder starts with the left hand alone.
export function seamSpots(song, bs, from, to, hands, seam, max = 3) {
  const out = [];
  for (let b = Math.max(1, from + 1); b < to && b < bs.length; b++) {
    const r = seam(b, hands);
    if (!r || r.state === 'connected' || r.state === 'settled') continue;
    const alone = (r.alone && r.alone.n) || 0, entry = (r.entry && r.entry.n) || 0;
    if (r.state === 'new' && !alone && !entry) continue; // nothing was played there yet
    const rL = hands === 'B' ? seam(b, 'L') : null, rR = hands === 'B' ? seam(b, 'R') : null;
    const lhFirst = !!(rL && rL.state === 'open' && !(rR && rR.state === 'open')) && song.notes.some((n) => n.h === 'L');
    const why = r.state === 'open' ? 'A stop or a wrong first key here in 2 of the last 3 times it was played across.'
      : r.state === 'joining' ? `Played across ${r.n} ${r.n === 1 ? 'time' : 'times'}, ${r.cleanLong || 0} clean in tries of ${SEAM_LONG}+ bars so far (2 needed).`
        : 'Played in short tries only: it was never crossed inside a try of ' + SEAM_LONG + '+ bars.';
    const at = bs[b].t;
    out.push({ key: 'seam:' + Math.round(at * 48), kind: 'seam', bar: b, beat: 1, at: Math.round(at * 48) / 48, title: `Into bar ${b + 1}`, why: why + (lhFirst ? ' The left hand goes first.' : ''), lhFirst, u: r.state === 'open' ? 3 : r.state === 'joining' ? 2 : 1 });
  }
  return out.sort((a, c) => c.u - a.u || a.bar - c.bar).slice(0, max);
}
const SEAM_LONG = 4;
