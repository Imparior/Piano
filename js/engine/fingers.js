// Personal fingering (0.37.0, W1-C of the Learn / Perform plan; Viktor 2026-12-13, brief section 7).
// Pure: no DOM, no clock. The written finger stays in the song data (n.f, the original); the player's own finger is a
// layer stored apart (localStorage FINGERS_KEY) and put on each note as n.pf, a non-enumerable property: it is shown
// everywhere a finger is shown (fOf), but never written into the song library, an export of the songs or a copy of a
// note. MIDI cannot tell which finger played, so fingering never enters any statistic and a change resets nothing.
//
// Store: { v: 1, s: { "<song>|<hand>|<arrangement>": { "<hand>:<beat*48>:<midi>": finger 1-5 } } }.
// <song> = the piece for the right hand (shared by all left-hand patterns, as its progress is), the variant id for the
// left hand (each pattern has its own notes). <arrangement> = a short hash of that hand's notes (key, onset, length):
// a changed arrangement starts clean, and its old fingers are kept but no longer shown.

export const FINGERS_KEY = 'piano.fingers.v1';
export const emptyFingers = () => ({ v: 1, s: {} });
export const fOf = (n) => (n && (n.pf || n.f)) || 0;
export const fpNoteKey = (n) => n.h + ':' + Math.round(n.t * 48) + ':' + n.m;

const arrMemo = new WeakMap();
function arrHash(song, h) {
  let memo = arrMemo.get(song.notes);
  if (!memo) { memo = {}; arrMemo.set(song.notes, memo); }
  if (memo[h]) return memo[h];
  let x = 2166136261 >>> 0;
  for (const n of song.notes) {
    if (n.h !== h) continue;
    const s = n.m + ',' + Math.round(n.t * 48) + ',' + Math.round(n.d * 48) + ';';
    for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619) >>> 0;
  }
  return (memo[h] = x.toString(36));
}
export const fpSongKey = (song, h) => (h === 'R' && song.base ? song.base : song.id) + '|' + h + '|' + arrHash(song, h);

export function validFingers(o) {
  return !!o && typeof o === 'object' && o.v === 1 && !!o.s && typeof o.s === 'object' && !Array.isArray(o.s);
}
const okF = (f) => Number.isInteger(f) && f >= 1 && f <= 5;

// Put the player's fingers on the song's notes (n.pf; 0 = the original). Returns the song.
export function applyFingers(store, song) {
  if (!song || !Array.isArray(song.notes)) return song;
  const maps = { R: (store && store.s[fpSongKey(song, 'R')]) || null, L: (store && store.s[fpSongKey(song, 'L')]) || null };
  for (const n of song.notes) {
    const mp = maps[n.h], f = mp ? mp[fpNoteKey(n)] : 0;
    const v = okF(f) && f !== n.f ? f : 0;
    if (v || n.pf) Object.defineProperty(n, 'pf', { value: v, writable: true, configurable: true, enumerable: false });
  }
  return song;
}

// Set one note's finger (f 1-5; f = null or the original = back to the original). Changes store; returns it.
export function setFinger(store, song, n, f) {
  const k = fpSongKey(song, n.h), nk = fpNoteKey(n);
  const mp = store.s[k] || {};
  if (!okF(f) || f === n.f) delete mp[nk]; else mp[nk] = f;
  if (Object.keys(mp).length) store.s[k] = mp; else delete store.s[k];
  applyFingers(store, song);
  return store;
}

// Back to the original: the notes given (a note, a bar), or the whole song (notes = null), both hands.
export function resetFingers(store, song, notes = null) {
  for (const h of ['R', 'L']) {
    const k = fpSongKey(song, h), mp = store.s[k];
    if (!mp) continue;
    if (!notes) delete store.s[k];
    else {
      for (const n of notes) if (n.h === h) delete mp[fpNoteKey(n)];
      if (!Object.keys(mp).length) delete store.s[k];
    }
  }
  applyFingers(store, song);
  return store;
}

// How many notes of the list (default: the whole song) carry the player's own finger.
export const countMine = (song, notes = null) => (notes || song.notes).filter((n) => n.pf).length;

// Restore: fingers from a backup fill what this device has not set (a finger set here stays).
export function mergeFingers(cur, inc) {
  const out = { v: 1, s: JSON.parse(JSON.stringify((cur && cur.s) || {})) };
  let added = 0;
  if (!validFingers(inc)) return { store: out, added };
  for (const [k, mp] of Object.entries(inc.s)) {
    if (typeof k !== 'string' || !mp || typeof mp !== 'object') continue;
    for (const [nk, f] of Object.entries(mp)) {
      if (!okF(f) || typeof nk !== 'string') continue;
      const m = out.s[k] || (out.s[k] = {});
      if (m[nk] == null) { m[nk] = f; added++; }
    }
  }
  return { store: out, added };
}
