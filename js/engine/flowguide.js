// Guided Flow at a fixed tempo (stage F6, brief §4). Pure: no DOM, no audio. js/app/flowguide.js runs it on the one
// clock (transport.js); the result of a pass is flow.js with the click as `grid`.
//
//   GUIDE_DEF        what the guide does until he changes it (cfg.flow.guide)
//   countBars()      the count of each bar as the music has it: "ONE, TWO-and, THREE". A beat is counted always, a part of
//                    a beat ("and", in 6/8 "and", "a") only where a note of the played hands starts there
//   guideTempo()     the tempo to start at: his last choice, else the click of his last Guided try, else 85 % of the tempo
//                    of his recent tries
//   guidedPlace()    where his hands are once the click has passed the end
//   guidedPassEnd()  when a pass on the click is over (the click never waits for him, the pass waits for a late player)
import { metreOf } from './clock.js';
import { startTempo } from './tempo.js';
import { ALIGN, align, struck } from './align.js';

export const GUIDE_DEF = { click: true, accent: true, eighth: true, voice: true, piano: false, hand: 'B', beats: true, cin: 1, vol: 0.4 };
export const GUIDE_BPM = { min: 20, max: 240, recent: 5 };
export const GUIDE_END = {
  near: 2,     // the pass counts as played to the end when he reached one of the last two written onsets
  idle: 1.5,   // beats without a key after the end of the range: he has stopped
  over: 1,     // beats the click has to be past the range before silence ends the pass
  lag: 1,      // bars past the range before the pass is closed anyway (for a player who is not behind the click)
  behind: 0.5, // beats his hands are behind the click at his last key: he paused on the way and is still playing
  wait: 3,     // ... then the pass waits so many beats more than the written distance to his next note
  early: 0.45, // beats before the next loop pass in which its first notes already belong to it
};
const WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'];
const EPS = 1e-6;

const PART = { 2: ['', 'and'], 3: ['', 'and', 'a'] };

// bars: song.js bars(song); notes: [{ t }] of the played hands; bars [from, to).
// -> [{ bar, items: [{ t (song beat), k (beat, 0-based), part, parts, note, text }], words: ['ONE', 'TWO-and', ...] }]
export function countBars(bars, notes, from, to) {
  const on = new Set((notes || []).map((n) => Math.round(n.t * 48)));
  const out = [];
  for (let i = from; i < to && i < bars.length; i++) {
    const B = bars[i], M = metreOf(B), parts = M.compound ? 3 : 2, items = [], words = [];
    for (let k = 0; k * M.unit < B.len - EPS; k++) {
      let word = (WORDS[k] || String(k + 1)).toUpperCase();
      for (let p = 0; p < parts; p++) {
        const t = B.t + k * M.unit + (p * M.unit) / parts;
        if (t >= B.t + B.len - EPS) break;
        const note = on.has(Math.round(t * 48));
        if (p && !note) continue;
        items.push({ t, k, part: p, parts, note, text: p ? PART[parts][p] : String(k + 1) });
        if (p) word += '-' + PART[parts][p];
      }
      words.push(word);
    }
    out.push({ bar: i, items, words });
  }
  return out;
}

// Which click of the transport's grid ({ bar, k, part }) is spoken: every beat, a part of a beat only with a note on it
export function spokenParts(counts) {
  const set = new Set();
  for (const c of counts) for (const x of c.items) if (x.part) set.add(c.bar + ':' + x.k + ':' + x.part);
  return (e) => e.lvl < 3 || set.has(e.bar + ':' + e.k + ':' + e.part);
}

// log: stored tries (their fl field); written: the song's bpm; saved: the tempo he set here (bpm or 0); learn: the start
// tempo read from his Learn and Recall tries (tempo.js startPct(...).bpm with an own reading, else 0).
// -> { bpm, own (bpm of his recent tries or 0), start (the suggestion) }
export function guideTempo({ log = [], song, hands, written, saved = 0, learn = 0 }) {
  const got = [];
  let last = null; // his latest try with a tempo
  for (let i = log.length - 1; i >= 0 && got.length < GUIDE_BPM.recent; i--) {
    const e = log[i];
    if (e && e.song === song && e.hands === hands && e.fl && e.fl.bpm > 0 && e.fl.cf > 0 && (e.fl.c === 'free' || e.fl.c === 'guided')) { got.push(e.fl.bpm); last = last || e; }
  }
  got.sort((a, b) => a - b);
  const own = got.length ? Math.round(got.length % 2 ? got[got.length >> 1] : (got[got.length / 2 - 1] + got[got.length / 2]) / 2) : 0;
  // On the click his measured tempo is the click's own: a bit under it would sink with every run, so after a Guided try
  // the start stays where that click was (faster or slower is the tempo step's job, flowtempo.js)
  const click = last && last.fl.c === 'guided' ? (last.clk && last.clk.set) || last.bpm : 0;
  const start = click || (own ? startTempo(own, written) : learn || startTempo(null, written));
  return { bpm: clampBpm(saved || start), own, start: clampBpm(start) };
}
export const clampBpm = (b) => Math.max(GUIDE_BPM.min, Math.min(GUIDE_BPM.max, Math.round(b)));

// Where his hands are when the click is past the end: the whole pass matched again with the click (align.js). The live
// follower alone cannot tell a player who sat out two bars and came in again (he is at the end) from one who pauses
// before every bar (he still has notes to play).
// W: written onsets; keys [{ t (ms), m }]; click { at(beat) -> ms on the keys' clock, beat(beat) -> ms per beat }.
// -> { i (the last matched onset, -1 = none), behind (beats his last key is after the click), rest (beats to the next onset) }
export function guidedPlace(W, keys, bars, click) {
  if (!W.length || !keys.length) return { i: -1, behind: 0, rest: 0 };
  const beatMs = click.beat(W[0].t), K = struck(keys, beatMs), path = align(W, K, beatMs, ALIGN, bars, click), end = path[path.length - 1];
  if (!end) return { i: -1, behind: 0, rest: 0 };
  const [i, j] = end;
  return { i, behind: (K[j].t - click.at(W[i].t)) / click.beat(W[i].t), rest: i + 1 < W.length ? W[i + 1].t - W[i].t : 0 };
}

// over: beats the click is past the end of the pass (negative = still inside); done: the last written onset was struck;
// reach: index of the furthest onset reached, n: how many there are; idle: beats since his last key; held: keys down;
// bar: beats of a bar; next: keys of the next loop pass are already waiting; behind, rest: guidedPlace(); max: beats past
// the end after which even a late player's pass is closed (the length of the range).
// -> null (goes on) | 'end' (played to the end) | 'left' (broken off)
export function guidedPassEnd({ over, done, reach, n, idle, held = 0, bar = 4, next = false, behind = 0, rest = 0, max = Infinity }) {
  if (over < 0) return null;
  const near = reach >= n - GUIDE_END.near, late = !done && behind > GUIDE_END.behind;
  const stop = (done && (!held || over >= GUIDE_END.over))
    || (next && near)
    || (late ? idle >= rest + GUIDE_END.wait || over >= max : (over >= GUIDE_END.over && idle >= GUIDE_END.idle) || over >= GUIDE_END.lag * bar);
  return stop ? (near ? 'end' : 'left') : null;
}
