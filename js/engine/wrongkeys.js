// Wrong keys in a song run (0.28.0, design "Show the wrong key", approved by Viktor 2026-12-11): which key was played
// for which note, and how far it was. Pure: no DOM, no clock. Names come from the caller (label(m), e.g. songLabel).
//
// Key rows are the run's raw key log P.keys: [ms, midi, vel, hold, beat, kind]. Learn / Recall (matcher): beat = onset of
// the step that waited, kind 0 = wrong key. Rhythm / Performance (timing.js): beat = onset of the note it matched or null,
// kind 0 = extra key.

const EPS = 1e-6;
const LETTERS = 'CDEFGAB';

// Staff step of a spelled name ("G5", "B♭4", "F♯3"): letter + 7 per octave. White keys and staff lines / spaces count alike.
export function staffStep(name) {
  const x = /^([A-G])[♯♭#b]*(-?\d+)$/.exec(String(name).trim());
  return x ? LETTERS.indexOf(x[1]) + 7 * +x[2] : null;
}

// How far the played key m is from the wanted key, in white keys (= staff steps).
//   { d, text: 'one white key too high. Go down one white key: G5', short: 'one white key too high' }
// Same letter, other key ("G♯5" for "G5"): 'G5 is the white key just left'.
export function howFar(m, want, label) {
  const a = staffStep(label(want)), b = staffStep(label(m));
  if (a === null || b === null) return { d: 0, text: '', short: '' };
  const d = b - a, k = Math.abs(d);
  if (d === 0) {
    const side = m > want ? 'left' : 'right';
    const t = `${label(want)} is the ${isW(want) ? 'white' : 'black'} key just ${side}`;
    return { d, text: t, short: t };
  }
  const words = k === 7 ? 'an octave' : k === 14 ? 'two octaves' : k === 1 ? 'one white key' : k + ' white keys';
  const short = `${words} too ${d > 0 ? 'high' : 'low'}`;
  return { d, short, text: `${short}. Go ${d > 0 ? 'down' : 'up'} ${words}: ${label(want)}` };
}
const isW = (m) => [0, 2, 4, 5, 7, 9, 11].includes(((m % 12) + 12) % 12);

// The note of a step a wrong key belongs to: the nearest in pitch (the hand that went wrong), ties to the first.
export function nearestNote(notes, m) {
  let best = null;
  for (const n of notes) if (!best || Math.abs(n.m - m) < Math.abs(best.m - m)) best = n;
  return best;
}

// Order of the card: time, then right hand before left.
const byTime = (a, c) => a.t - c.t || (a.h === c.h ? 0 : a.h === 'R' ? -1 : 1);

function add(map, n, m) {
  let g = map.get(n);
  if (!g) { g = { t: n.t, h: n.h, n, want: n.m, played: [], count: 0 }; map.set(n, g); }
  g.count++;
  if (!g.played.includes(m)) g.played.push(m);
  return g;
}

// Learn / Recall: one group per note that got a wrong key: { t, h, n, want, played: [midi, in order], count }.
export function wrongGroups(keys, steps) {
  const map = new Map();
  for (const k of keys || []) {
    if (k[5] !== 0 || k[4] == null) continue;
    const st = steps.find((s) => Math.abs(s.t - k[4]) < EPS);
    if (!st || !st.notes.length) continue;
    add(map, nearestNote(st.notes, k[1]), k[1]);
  }
  return [...map.values()].sort(byTime);
}

// Rhythm / Performance: a wrong pitch is a missed note plus an extra key. Each extra key is paired with a missed note whose
// onset is within `win` beats of it (nearest in pitch, then in time); those become groups as above. Extra keys with no
// missed note near stay extras: [{ m, beat }]. states: timing.js states (n, at, j); t0 = time of key ms 0.
// 0.40.3 (Viktor 2026-12-13, "надо сыграть бб4 я сыграл бб4 и это ошибка"): the RIGHT key of a missed note played too far
// off its time is not a wrong key: it goes to offTime [{ n, m, ms }] (ms = key time minus the note's time), never a group.
export function pairExtras(states, keys, { t0 = 0, beatMs = 500, win = 0.5 } = {}) {
  const map = new Map(), extras = [], offTime = [];
  const misses = (states || []).filter((s) => s.j === 'miss');
  for (const k of keys || []) {
    if (k[5] !== 0) continue;
    const t = t0 + k[0];
    const same = (states || []).filter((s) => s.j === 'miss' && s.n.m === k[1] && Math.abs(t - s.at) <= win * beatMs).sort((a, c) => Math.abs(t - a.at) - Math.abs(t - c.at))[0];
    if (same) { offTime.push({ n: same.n, m: k[1], ms: Math.round(t - same.at) }); continue; }
    let best = null;
    for (const s of misses) {
      if (Math.abs(t - s.at) > win * beatMs) continue;
      if (!best || Math.abs(s.n.m - k[1]) < Math.abs(best.n.m - k[1]) || (Math.abs(s.n.m - k[1]) === Math.abs(best.n.m - k[1]) && Math.abs(t - s.at) < Math.abs(t - best.at))) best = s;
    }
    if (best) add(map, best.n, k[1]);
    else {
      const ref = (states || [])[0];
      extras.push({ m: k[1], beat: ref ? ref.n.t + (t - ref.at) / beatMs : null });
    }
  }
  return { groups: [...map.values()].sort(byTime), extras, offTime };
}

// Note number of n inside its bar, counted over the onsets of its hand (the card's "Bar 17 · note 3").
export function noteInBar(notes, bars, n) {
  const b = bars.find((x) => n.t >= x.t - EPS && n.t < x.t + x.len - EPS);
  if (!b) return 1;
  const ts = [...new Set(notes.filter((q) => q.h === n.h && q.t >= b.t - EPS && q.t < b.t + b.len - EPS).map((q) => +q.t.toFixed(4)))].sort((a, c) => a - c);
  return Math.max(1, ts.indexOf(+n.t.toFixed(4)) + 1);
}

// The bar with the most wrong keys (the card's Loop button): barOf(t) -> bar index.
export function worstBar(groups, barOf) {
  const by = new Map();
  for (const g of groups) { const b = barOf(g.t); by.set(b, (by.get(b) || 0) + g.count); }
  let best = null;
  for (const [b, c] of by) if (best === null || c > by.get(best) || (c === by.get(best) && b < best)) best = b;
  return best;
}

// "4 wrong keys on 3 notes"
export const wrongCount = (groups) => {
  const k = groups.reduce((s, g) => s + g.count, 0), n = groups.length;
  return `${k} wrong ${k === 1 ? 'key' : 'keys'} on ${n} ${n === 1 ? 'note' : 'notes'}`;
};
