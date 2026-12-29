// Rhythm Trainer stages Along, Guided, Alone (plan 2026-12-18, stage W2-E). Pure: no DOM, no clock.
//
// Along: he plays with the app. App both · you both / App left · you right / App right · you left / You both · app quiet.
//   Fade: after each clean pass the app's part drops a step (100, 60, 30, off). Only his part is judged.
// Guided: he plays alone with the click and every help (count-in, the next keys lit one beat ahead, early / late marks).
// Alone: helps come off one by one, in this order; after 2 clean runs with the same helps the next one is offered:
//   (1) app reference, (2) subdivision clicks, (3) lane, (4) key hints, (5) staff, (6) click (then he plays at his own tempo
//   and the run is read afterwards at that tempo).
// Learning (default in Along and Guided): a serious mistake (2 onsets in a row missed or more than half a beat off his
//   phase, or a wrong chord) stops the clock; a one-bar count-in from that bar (or the bar before, when the mistake was the
//   move into the bar) starts it again. The bar that stopped twice is offered as a 2-bar loop.
// Performance (default in Alone): time never stops; the judge (rjudge.js) re-aligns after a slip.

export const RT_STAGES = ['along', 'guided', 'alone'];
export const ALONG = [['appB', 'App both · you both'], ['appL', 'App left · you right'], ['appR', 'App right · you left'], ['quiet', 'You both · app quiet']];
export const ALONG_FADE = [1, 0.6, 0.3, 0];
export const QUIET = 0.25; // "You both · app quiet": the app's both hands under him
export const REF = 0.3; // Alone, help 1: the app's reference, quiet
export const HELPS = [['ref', 'App reference'], ['sub', 'Subdivision clicks'], ['lane', 'Lane'], ['keys', 'Key hints'], ['staff', 'Staff'], ['click', 'Click']];
export const HELPS_ON = { ref: false, sub: true, lane: true, keys: true, staff: true, click: true }; // Alone starts with the reference already off
export const HELP_CLEAN = 2;

// The trainer's own settings (cfg.song.rt), with defaults for what is missing.
export function rtDefaults(c = {}) {
  const h = { ...HELPS_ON, ...(c.helps || {}) };
  return { along: ALONG.some(([k]) => k === c.along) ? c.along : 'appL', fade: c.fade !== false, helps: h, err: { along: 'learn', guided: 'learn', alone: 'perf', ...(c.err || {}) } };
}

// his hands and the app's hands of an Along choice ('B' | 'L' | 'R'); the app's level (0..1.5) of a note
export const alongUser = (al) => (al === 'appL' ? 'R' : al === 'appR' ? 'L' : 'B');
export const alongApp = (al) => (al === 'appL' ? 'L' : al === 'appR' ? 'R' : 'B');
export const alongLevel = (al, step) => (al === 'quiet' ? QUIET : ALONG_FADE[Math.max(0, Math.min(ALONG_FADE.length - 1, step | 0))]);
// an Along choice for the hands he picked (Right → the app plays the left, …); Both keeps a choice where he plays both
export const alongFor = (hands, cur) => (hands === 'R' ? 'appL' : hands === 'L' ? 'appR' : cur === 'quiet' ? 'quiet' : 'appB');
// the app plays his own part (App both, You both · app quiet, Alone's reference): the run is help, logged only (res.hint)
export const appOwnPart = (st, al, helps, step) => (st === 'along' && (al === 'appB' || al === 'quiet') && alongLevel(al, step) > 0) || (st === 'alone' && !!(helps && helps.ref));

// helps of Alone that are off now, in order (for the record and the line)
export const helpsOff = (h) => HELPS.map(([k]) => k).filter((k) => !h[k]);
// the next help to take off: the first in order that is still on (the reference first only when it is on)
export const helpNext = (h) => (HELPS.find(([k]) => h[k]) || [null])[0];
// a help offer after his last runs with the same helps: [{ clean, hk }] newest last; hk = helpsOff().join()
export function helpOffer(runs, h) {
  const nx = helpNext(h), hk = helpsOff(h).join();
  if (!nx) return null;
  const same = [];
  for (let i = runs.length - 1; i >= 0 && runs[i].hk === hk; i--) same.unshift(runs[i]);
  const last = same.slice(-HELP_CLEAN);
  return last.length === HELP_CLEAN && last.every((r) => r.clean) ? { k: nx, label: (HELPS.find(([k]) => k === nx) || [])[1] } : null;
}

// ---------- Learning: the live watch ----------
// notes [{ t, m, h }], beatMs, t0 (ms of the beat fromBeat), fromBeat. Returns a watcher: step(keys, now) → null | stop.
// keys: [{ t (ms, same clock as t0), m }] or P.keys rows [ms after t0, m, …]. An onset is settled half a beat after its time (on his running phase).
// stop = { i (onset index where the trouble began), t (its beat), why: 'miss' | 'wrong', ms (how far his phase was) }
export function learnWatch(o) {
  const bm = o.beatMs, half = bm / 2, t0 = o.t0, fb = o.fromBeat || 0;
  const byT = new Map();
  for (const n of o.notes || []) { const k = Math.round(n.t * 48); if (!byT.has(k)) byT.set(k, { t: k / 48, ms: new Set(), hs: new Set() }); byT.get(k).ms.add(n.m); byT.get(k).hs.add(n.h); }
  const W = [...byT.values()].sort((a, b) => a.t - b.t);
  const used = new Set(), offs = [];
  let i = 0, bad = 0, badAt = -1;
  const exp = (w) => t0 + (w.t - fb) * bm;
  // keys: { t, m } or the run's own rows [ms after t0, m, …] (P.keys)
  const kt = (k) => (Array.isArray(k) ? k[0] + t0 : k.t), km = (k) => (Array.isArray(k) ? k[1] : k.m);
  const phase = () => { const l = offs.slice(-3); return l.length ? l.reduce((a, x) => a + x, 0) / l.length : 0; };
  const W1 = { W, step, settled: () => i };
  // pre: keys of the count-in that the run left out (too early for its first note), for the early entry only
  function step(keys, now, pre = []) {
    while (i < W.length) {
      const w = W[i], e = exp(w) + phase();
      if (now < e + half) return null;
      // keys around this onset that no earlier onset took. An eighth played a little early is half a beat before the next
      // one, so it would be in reach here too: a key of the next onset that is nearer to it is left for it, unless this
      // onset asks for the same key and has none yet.
      const near = [], nx = W[i + 1], en = nx ? exp(nx) + phase() : 0;
      keys.forEach((k, j) => {
        const t = kt(k), m = km(k);
        if (used.has(j) || Math.abs(t - e) > half) return;
        if (nx && nx.ms.has(m) && Math.abs(t - en) < Math.abs(t - e) && (!w.ms.has(m) || near.some((x) => km(keys[x]) === m))) return;
        near.push(j);
      });
      const right = near.filter((j) => w.ms.has(km(keys[j])));
      // 0.70.0 (stage G P1 3): nothing matched yet and the right keys came about one click early (on the last click of the
      // count-in, the commonest first-timer slip): an early entry, said as such, not two notes "not played"
      if (!offs.length && i <= 1 && !right.some((j) => Math.abs(kt(keys[j]) - exp(w)) <= bm * 0.25)) {
        const ck = o.clickMs || bm, ex = exp(w);
        const early = [...keys.filter((k, j) => !used.has(j)), ...pre].filter((k) => w.ms.has(km(k)) && kt(k) < ex - half && kt(k) >= ex - ck * 1.5);
        if (early.length) return { i, t: w.t, why: 'early', ms: Math.round(Math.min(...early.map(kt)) - ex) };
      }
      if (right.length) {
        const first = Math.min(...right.map((j) => kt(keys[j])));
        for (const j of near) used.add(j);
        offs.push(first - exp(w));
        bad = 0; i++; continue;
      }
      if (near.length && w.ms.size >= 2) { for (const j of near) used.add(j); return { i, t: w.t, why: 'wrong', ms: Math.round(phase()) }; }
      if (near.length) { for (const j of near) used.add(j); bad = 0; i++; continue; } // one wrong key on time: on time for the rhythm
      if (!bad) badAt = i;
      bad++; i++;
      if (bad >= 2) return { i: badAt, t: W[badAt].t, why: 'miss', ms: Math.round(phase()) };
    }
    return null;
  }
  return W1;
}

// The bar a Learning stop counts in from: the bar of the onset, or the bar before when that onset opens its bar (the move
// into the bar). bars: [{ t, len }], from: the first bar of the range (never before it).
export function restartBar(bars, t, from) {
  let k = 0;
  while (k + 1 < bars.length && bars[k + 1].t <= t + 1e-6) k++;
  const opens = Math.abs(bars[k].t - t) < 1e-6;
  return Math.max(from, opens ? k - 1 : k);
}

// ---------- the result: the timeline of expected and played onsets ----------
// J = judgeRun result, notes = the run's notes (for the hands of each onset), bm = ms per beat.
// Rows: { t (written beat), hs ['R','L'], at (played beat or null), off (ms vs the click, or his own tempo), v, miss, wrong }.
export function tlRows(J, notes, bm) {
  const hands = new Map();
  for (const n of notes || []) { const k = Math.round(n.t * 48); if (!hands.has(k)) hands.set(k, new Set()); hands.get(k).add(n.h); }
  return (J.onsets || []).map((o) => {
    const off = o.at == null ? null : J.clock && !(J.numbers && J.numbers.rhy.own) ? o.d : o.r;
    return { t: o.t, bar: o.bar, hs: [...(hands.get(Math.round(o.t * 48)) || ['R'])].sort().reverse(), at: off == null ? null : o.t + off / bm, off, v: o.v, miss: o.v === 'miss', wrong: o.wrong.length > 0, xk: o.xkeys.length };
  });
}
