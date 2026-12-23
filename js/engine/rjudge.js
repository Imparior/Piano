// The rhythm judge (Rhythm Trainer plan 2026-12-18, stage W1 B). Pure: no DOM, no clock; judges a finished run from its keys.
// timing.js stays for the live line (marks while he plays) and for the old runs and tests; this one gives the result.
//
// Why (audit on his 16-17 Dec runs): timing.js judges every note against the absolute grid, so one late move (0.3 s into
// bar 12) made every later note "late" (3-12 notes off a run where 1-3 gaps really moved); a wrong key on time was a missed
// note plus an extra key; Performance without a click was judged on the set tempo while he played 96-107 bpm.
//
// 1. Onsets: notes written together are one onset; keys within max(groupMin ms, group x beat) are one played onset.
// 2. Matching by order: dynamic programming of written onsets to played onsets with a cost for a skipped onset (miss), an
//    extra played onset (extra), a wrong pitch (share of the onset's keys that differ; 0 in Tap) and the time of the gap
//    from the previous match (so a hitch costs once, not on every later onset). A wrong key on time is a wrong note in
//    Notes and on time in Rhythm. A played onset split in two (hands 90 ms apart) is joined back when it holds its notes.
// 3. One slip, one event: each matched onset is measured against the click (d) and against his running phase (r = d minus
//    the mean offset of his last 3 onsets that were on his phase). When r leaves the on-time window and the next 1-2 onsets
//    stay where this one went, that is one hitch (with its size), and the phase moves there: he stays behind the click
//    without every later note being late. Back on the click is never a mistake. Otherwise the onset is early or late alone.
// 4. No click (Performance without the metronome, Alone): never the set tempo. Each gap is read against his local tempo (the
//    median beat length of the 4 gaps either side, stops left out): a stop is a stop (continuity), a gap out of proportion
//    is early or late, a slow slide of tempo is not a row of mistakes. Rhythm share = on time of the onsets that are not stops.
// 5. Numbers kept apart (never one mixed score): notes (right / wrong / missed / extra), rhythm (on time of the onsets he
//    played), hitches, stops (a gap stopX longer than written and stopMin ms more), tempo stability (spread of the beat
//    lengths without hitches and stops), pace, hands together (left minus right, signed), long notes held, early/late by
//    beat position, time lost at bar lines. Under minN played onsets the numbers are marked not enough.
// 6. A click he did not follow (his own tempo more than `ignore` off it all run long): read at his own tempo, flagged
//    ignoredClick, never a pass.
// The on-time window is today's: max(80 ms, 15 % of a beat).
import { tempoOf } from './tempo.js';

export const RJ = {
  okMin: 80, ok: 0.15, groupMin: 60, group: 0.1, joinBeat: 0.25,
  miss: 1, extra: 0.8, pitch: 0.6, timeCap: 1.2, look: 8,
  stopX: 1.75, stopMin: 400, ignore: 0.12, hold: 0.6, holdMin: 1, minN: 8, syncMin: 3, tendMin: 3,
  pass: { onTime: 0.85, notesErr: 0.05, notes: 0.9, hitches: 1, offBeat: 0.25 },
};

const EPS = 1e-6;
const med = (a) => { const s = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const r1 = (x) => (x == null ? null : Math.round(x));

// bar index and position of a beat; bars: [{ t, len, beats? }] (song.js bars). pos: '1', '2', '3' .., '&' (half beat), '.' other
function where(bars, b) {
  if (!bars || !bars.length) return { bar: 0, n: Math.floor(b + EPS) + 1, pos: Math.abs(b % 1) < EPS ? String(Math.floor(b) + 1) : Math.abs((b % 1) - 0.5) < EPS ? '&' : '.' };
  let k = 0;
  while (k + 1 < bars.length && bars[k + 1].t <= b + EPS) k++;
  const B = bars[k], unit = B.unit || (B.den ? 4 / B.den : 1), x = (b - B.t) / unit;
  const f = x - Math.floor(x + EPS);
  return { bar: k, n: Math.floor(x + EPS) + 1, pos: f < EPS || f > 1 - EPS ? String(Math.round(x - f) + 1) : Math.abs(f - 0.5) < EPS ? '&' : '.' };
}

// o = { notes: [{ m, t (beats), d, h }], keys: [{ t (ms), m, hold (ms or null) }], beatMs, t0 (ms of beat fromBeat), fromBeat,
//       clock (a click sounded: judge against it; false: his own tempo), tap (any key, pitch not judged), offsetMs, bars }
export function judgeRun(o) {
  const c = { ...RJ, ...(o.rules || {}) };
  const tap = !!o.tap, clock = o.clock !== false, bm0 = o.beatMs, fromBeat = o.fromBeat || 0, t0 = o.t0 || 0, off = o.offsetMs || 0;
  // written onsets
  const byT = new Map();
  (o.notes || []).forEach((n, k) => { const key = Math.round(n.t * 48); if (!byT.has(key)) byT.set(key, { t: key / 48, ns: [] }); byT.get(key).ns.push({ n, k }); });
  const W = [...byT.values()].sort((a, b) => a.t - b.t);
  // played onsets
  const keys = (o.keys || []).filter((x) => x && isFinite(x.t)).slice().sort((a, b) => a.t - b.t);
  const grp = Math.max(c.groupMin, c.group * bm0);
  const K = [];
  for (const x of keys) { const g = K[K.length - 1]; if (g && x.t - g.t <= grp) g.keys.push(x); else K.push({ t: x.t, keys: [x] }); }
  const n = W.length, m = K.length;
  const out = { onsets: [], extra: [], hitches: [], stops: [], numbers: null, issues: [], text: [], pass: false, enough: false, tap, clock };
  if (!n) return out;

  // 2. matching
  const want = (i) => new Set(W[i].ns.map((x) => x.n.m));
  const got = (j) => new Set(K[j].keys.map((x) => x.m));
  const pitchCost = (i, j) => {
    if (tap) return 0;
    const A = want(i), B = got(j);
    let inter = 0; for (const p of A) if (B.has(p)) inter++;
    return c.pitch * (1 - inter / Math.max(A.size, B.size));
  };
  const expAt = (i) => t0 + (W[i].t - fromBeat) * bm0;
  const timeCost = (i, j, pi, pj) => {
    if (pi < 0) return clock ? Math.min(c.timeCap, Math.abs(K[j].t - expAt(i) - off) / bm0) : 0;
    return Math.min(c.timeCap, Math.abs((K[j].t - K[pj].t) - (W[i].t - W[pi].t) * bm0) / bm0);
  };
  const INF = 1e18;
  const M = Array.from({ length: n }, () => new Float64Array(m).fill(INF));
  const back = Array.from({ length: n }, () => new Int32Array(m).fill(-1)); // packed prev i * m + j, -1 = start
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const pc = pitchCost(i, j);
      // without a click nothing says where the first key belongs: of equal readings take the one that starts earliest (in a
      // repeating figure, bars 17-19 played so far would otherwise read as bars 18-20 and the run would look finished)
      let best = i * (c.miss + (clock ? 0 : 1e-6)) + j * c.extra + pc + timeCost(i, j, -1, -1), bp = -1;
      for (let pi = Math.max(0, i - c.look); pi < i; pi++) {
        for (let pj = Math.max(0, j - c.look); pj < j; pj++) {
          const prev = M[pi][pj];
          if (prev >= INF) continue;
          const v = prev + (i - pi - 1) * c.miss + (j - pj - 1) * c.extra + pc + timeCost(i, j, pi, pj);
          if (v < best) { best = v; bp = pi * m + pj; }
        }
      }
      M[i][j] = best; back[i][j] = bp;
    }
  }
  let end = -1, endCost = n * c.miss + m * c.extra;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const v = M[i][j] + (n - 1 - i) * c.miss + (m - 1 - j) * c.extra; if (v < endCost) { endCost = v; end = i * m + j; } }
  const match = new Array(n).fill(-1), used = new Array(m).fill(false);
  for (let p = end; p >= 0;) { const i = Math.floor(p / m), j = p % m; match[i] = j; used[j] = true; p = back[i][j]; }
  // a played onset split in two (hands apart more than the group window): join it to its neighbour when it holds notes of it
  const joined = new Map(); // j -> extra keys joined from unmatched onsets
  const into = new Map(); // a joined onset -> the matched onset its keys went to (a chord rolled in three parts or more)
  for (let j = 0; j < m; j++) {
    if (used[j]) continue;
    for (const nj of [j - 1, j + 1]) {
      if (nj < 0 || nj >= m || !used[nj] || Math.abs(K[j].t - K[nj].t) > c.joinBeat * bm0) continue;
      // the neighbour may itself be a joined part: the keys then go where its keys went
      const to = into.has(nj) ? into.get(nj) : nj;
      const i = match.indexOf(to);
      const have = new Set([...K[to].keys, ...(joined.get(to) || [])].map((x) => x.m));
      const A = want(i);
      const helps = tap || K[j].keys.some((x) => A.has(x.m) && !have.has(x.m));
      if (!helps) continue;
      joined.set(to, [...(joined.get(to) || []), ...K[j].keys]);
      into.set(j, to);
      used[j] = true;
      break;
    }
  }
  // keys after the piece's end (he played on past the range): not extra keys, counted apart
  const lastI = match.reduce((a, j, i) => (j >= 0 ? i : a), -1);
  const endBeat = Math.max(...(o.notes || []).map((x) => x.t + x.d));
  const okEnd = Math.max(c.okMin, c.ok * bm0);
  out.after = 0;
  out.afterKeys = [];
  for (let j = 0; j < m; j++) {
    if (used[j]) continue;
    if (lastI >= 0 && j > match[lastI] && K[j].t >= K[match[lastI]].t + (endBeat - W[lastI].t) * bm0 * (clock ? 1 : 0.8) - okEnd) { out.after += K[j].keys.length; out.afterKeys.push(...K[j].keys); continue; }
    for (const x of K[j].keys) out.extra.push({ t: Math.round(x.t - t0), m: x.m });
  }

  // grid: the click, or his own tempo from this run
  let bm = bm0, base0 = 0, pace = null, own = null;
  const L = []; for (let i = 0; i < n; i++) if (match[i] >= 0) L.push(i);
  const atOf = (i) => { const j = match[i]; return Math.min(K[j].t, ...(joined.get(j) || []).map((x) => x.t)); };
  const fit = tempoOf([L.map((i) => [W[i].t, atOf(i)])]);
  if (fit) { own = fit; pace = Math.round((bm0 / fit.keptMs) * 100) / 100; }
  // a click he did not follow (8 %+ off for the whole run, Viktor 17 Dec: 107 bpm against 84): the rhythm is read at his
  // own tempo, and the run says so (it never passes Rhythm: following the click is the task there)
  const ignored = clock && !!fit && fit.conf !== 'low' && Math.abs(pace - 1) > c.ignore;
  out.ignoredClick = ignored;
  let dOf;
  if (clock && !ignored) dOf = (i) => atOf(i) - expAt(i) - off;
  else {
    if (fit) bm = fit.keptMs;
    const raw = (i) => atOf(i) - (W[i].t - fromBeat) * bm;
    const c0 = med(L.slice(0, 3).map(raw)) ?? 0;
    dOf = (i) => raw(i) - c0;
  }
  const okWin = Math.max(c.okMin, c.ok * bm);

  // 3. phase and hitches
  let base = base0;
  const res = new Array(n);
  const ownMode = !clock || ignored;
  if (ownMode) {
    // no click to follow: each gap against his local tempo (median beat length of the gaps around it, stops left out), so
    // a slow slide of tempo over 8 bars (rubato) is not a row of late notes; a gap that is a stop is a stop, not a rhythm error
    const G = [];
    for (let k = 1; k < L.length; k++) { const a = L[k - 1], b = L[k], db = W[b].t - W[a].t, dt = atOf(b) - atOf(a); G.push({ k, db, dt, v: dt / db, stop: dt >= c.stopX * db * bm && dt - db * bm >= c.stopMin }); }
    if (L.length) res[L[0]] = { d: 0, r: 0, v: 'ok' };
    G.forEach((g, x) => {
      const near = G.filter((h, y) => y !== x && Math.abs(y - x) <= 4 && !h.stop).map((h) => h.v);
      const loc = near.length >= 2 ? med(near) : bm;
      const r = g.dt - g.db * loc, i = L[g.k];
      res[i] = { d: Math.round(dOf(i)), r: Math.round(r), v: g.stop ? 'stop' : Math.abs(r) <= okWin ? 'ok' : r < 0 ? 'early' : 'late' };
    });
  }
  let win = []; // offsets of his last onsets that were on his phase (early / late ones left out): the running phase
  for (let k = 0; k < L.length && !ownMode; k++) {
    const i = L[k], d = dOf(i);
    const ph = win.length ? win.reduce((a, x) => a + x, 0) / win.length : 0;
    const r = d - ph;
    let v = 'ok';
    if (Math.abs(r) <= okWin) win = [...win, d].slice(-3);
    else if (Math.abs(d) <= okWin) win = [d]; // back on the click (after a hitch): never a mistake
    else {
      const nx = L.slice(k + 1, k + 3).map(dOf);
      const kept = nx.length > 0 && Math.abs(med(nx) - d) <= okWin; // the next onsets stay where this one went
      if (kept) {
        v = 'hitch';
        const w = where(o.bars, W[i].t);
        out.hitches.push({ i, beat: W[i].t, bar: w.bar, pos: w.pos, ms: Math.round(r), first: k === 0 });
        win = [d];
      } else v = r < 0 ? 'early' : 'late';
    }
    base = ph;
    res[i] = { d: Math.round(d), r: Math.round(r), v };
    // 0.70.0 (stage G P1 2): with a click, an onset on his phase but off the click is not on time: after a slip he stays
    // behind (or ahead of) the click and must see it. It is not another mistake (the slip counted once): `kept`, no issue.
    if (v === 'ok' && Math.abs(d) > okWin) res[i] = { d: Math.round(d), r: Math.round(d), v: d < 0 ? 'early' : 'late', kept: 1 };
  }
  if (!ownMode && win.length) base = win.reduce((a, x) => a + x, 0) / win.length;

  // per onset: notes and verdicts
  let right = 0, wrong = 0, missed = 0, total = 0, xk = 0, onT = 0, played = 0, onClick = 0;
  const holds = { judged: 0, short: 0 };
  const sync = [];
  for (let i = 0; i < n; i++) {
    const w = where(o.bars, W[i].t), ns = W[i].ns;
    total += ns.length;
    const row = { t: W[i].t, bar: w.bar, pos: w.pos, notes: ns.map((x) => x.n.m), at: null, d: null, r: null, v: 'miss', right: [], wrong: [], missed: [], xkeys: [] };
    if (match[i] < 0) {
      row.missed = ns.map((x) => x.n.m); missed += ns.length;
      for (const x of ns) out.issues.push({ bar: w.bar, n: w.n, m: x.n.m, h: x.n.h, what: 'miss', ms: 0, k: x.k });
      out.onsets.push(row);
      continue;
    }
    const j = match[i], ks = [...K[j].keys, ...(joined.get(j) || [])];
    Object.assign(row, { at: Math.round(atOf(i) - t0), ...res[i] });
    played++;
    if (row.v === 'ok') onT++;
    if (clock && Math.abs(atOf(i) - expAt(i) - off) <= okWin) onClick++;
    // notes
    const byM = new Map(); for (const x of ks) if (!byM.has(x.m)) byM.set(x.m, x);
    // which key was which note, and the right keys struck again: ownpace.js builds the key rows from them
    row.hits = {}; row.dups = [];
    for (const x of ks) if (row.notes.includes(x.m)) { if (byM.get(x.m) === x) row.hits[x.m] = x; else row.dups.push(x); }
    if (tap) { row.right = row.notes.slice(); right += ns.length; }
    else {
      const miss = [], ext = new Set([...byM.keys()].filter((p) => !ns.some((x) => x.n.m === p)));
      for (const x of ns) { if (byM.has(x.n.m)) { row.right.push(x.n.m); right++; } else miss.push(x); }
      // a missing note and a key not written here pair up as a wrong note (nearest pitch first)
      for (const x of miss) {
        let bestP = null; for (const p of ext) if (bestP === null || Math.abs(p - x.n.m) < Math.abs(bestP - x.n.m)) bestP = p;
        if (bestP !== null) { ext.delete(bestP); row.wrong.push({ want: x.n.m, got: bestP }); wrong++; out.issues.push({ bar: w.bar, n: w.n, m: x.n.m, h: x.n.h, what: 'wrong', got: bestP, ms: 0, k: x.k }); }
        else { row.missed.push(x.n.m); missed++; out.issues.push({ bar: w.bar, n: w.n, m: x.n.m, h: x.n.h, what: 'miss', ms: 0, k: x.k }); }
      }
      row.xkeys = [...ext]; xk += ext.size;
      for (const p of ext) out.extra.push({ t: Math.round(byM.get(p).t - t0), m: p, in: i });
    }
    // one timing issue per onset (a hitch is one event)
    if (row.v !== 'ok' && !row.kept) out.issues.push({ bar: w.bar, n: w.n, m: ns[0].n.m, h: ns[0].n.h, what: res[i].v === 'hitch' || res[i].v === 'stop' ? (res[i].r < 0 ? 'early' : 'late') : res[i].v, ms: res[i].r, k: ns[0].k, ...(res[i].v === 'hitch' ? { hitch: 1 } : res[i].v === 'stop' ? { stop: 1 } : {}) });
    // long notes held
    for (const x of ns) {
      const key = byM.get(x.n.m);
      if (!key || x.n.d < c.holdMin - EPS || key.hold == null) continue;
      holds.judged++;
      if (key.hold < c.hold * x.n.d * bm) { holds.short++; out.issues.push({ bar: w.bar, n: w.n, m: x.n.m, h: x.n.h, what: 'short', ms: Math.round(key.hold), k: x.k }); }
    }
    // hands together: first right key of each hand
    if (!tap) {
      const hs = (h) => ks.filter((x) => ns.some((y) => y.n.h === h && y.n.m === x.m) && !ns.some((y) => y.n.h !== h && y.n.m === x.m)).map((x) => x.t);
      const l = hs('L'), rr = hs('R');
      if (l.length && rr.length) sync.push(Math.min(...l) - Math.min(...rr));
    }
    out.onsets.push(row);
  }
  for (const e of out.extra) if (e.in === undefined) xk++;

  // gaps: stops, stability, moves
  const gaps = [];
  for (let k = 1; k < L.length; k++) {
    const a = L[k - 1], b = L[k];
    const dt = atOf(b) - atOf(a), db = W[b].t - W[a].t, wms = db * bm;
    const stop = dt >= c.stopX * wms && dt - wms >= c.stopMin;
    const wa = where(o.bars, W[a].t), wb = where(o.bars, W[b].t);
    gaps.push({ from: a, to: b, dt, db, ex: dt - wms, stop, hitch: res[b].v === 'hitch', cross: wa.bar !== wb.bar, bar: wb.bar, beat: W[b].t });
    if (stop) out.stops.push({ bar: wb.bar, pos: wb.pos, beat: W[b].t, ms: Math.round(dt - wms) });
    // a silence: written onsets skipped with no key at all, a beat or longer, two onsets or more (or back late) = a stop too
    // (perfScore's rule, kept: a bar left out in time is a stop, one forgotten note while the rest goes on is a missed note)
    else if (b - a > 1) {
      const from = atOf(a) + (W[a + 1].t - W[a].t) * bm, silent = !keys.some((x) => x.t > atOf(a) + grp && x.t < atOf(b) - grp);
      if (silent && (W[b].t - W[a + 1].t) >= 1 - EPS && (b - a - 1 >= 2 || res[b].v === 'late' || res[b].v === 'hitch')) {
        const wa1 = where(o.bars, W[a + 1].t);
        out.stops.push({ bar: wa1.bar, pos: wa1.pos, beat: W[a + 1].t, ms: Math.round(atOf(b) - from), silent: 1 });
      }
    }
  }
  const steadyGaps = gaps.filter((g) => !g.stop && !g.hitch);
  let stab = null;
  if (steadyGaps.length >= c.minN) {
    const vs = steadyGaps.map((g) => g.dt / g.db), mv = med(vs);
    stab = mv ? Math.round(med(vs.map((v) => Math.abs(v - mv) / mv)) * 1000) / 1000 : null;
  }
  const inside = steadyGaps.filter((g) => !g.cross).map((g) => g.ex), across = gaps.filter((g) => g.cross && !g.stop);
  const worst = across.filter((g) => g.ex > okWin).sort((x, y) => y.ex - x.ex).slice(0, 3).map((g) => ({ bar: g.bar, ms: Math.round(g.ex) }));
  // early / late by beat position (onsets judged from his phase, hitches left out)
  const byPos = new Map();
  for (const row of out.onsets) if (row.r != null && row.v !== 'hitch' && row.v !== 'stop') byPos.set(row.pos, [...(byPos.get(row.pos) || []), row.r]);
  const tend = [...byPos.entries()].filter(([, xs]) => xs.length >= c.tendMin).map(([pos, xs]) => ({ pos, ms: r1(med(xs)), beat: Math.round((med(xs) / bm) * 100) / 100, n: xs.length }));
  const allR = out.onsets.filter((x) => x.r != null && x.v !== 'hitch' && x.v !== 'stop').map((x) => x.r);

  const nStop = out.onsets.filter((x) => x.v === 'stop').length;
  const nKept = out.onsets.filter((x) => x.kept).length;
  const notesErr = tap ? out.onsets.filter((x) => x.v === 'miss').length : wrong + missed + xk;
  out.enough = played >= c.minN;
  out.numbers = {
    notes: tap ? null : { right, wrong, missed, extra: xk, total, share: total ? Math.round((right / (total + xk)) * 1000) / 1000 : 0 },
    rhy: { on: onT, played, total: n, share: played - nStop ? Math.round((onT / (played - nStop)) * 1000) / 1000 : 0, onClick: clock ? onClick : null, missedOnsets: n - played, own: !clock || ignored },
    hitches: out.hitches.length, behind: Math.round(base), kept: nKept, stops: out.stops.length,
    stab, pace, bpm: own ? Math.round((60000 / own.keptMs) * 10) / 10 : null, set: Math.round((60000 / bm0) * 10) / 10,
    sync: sync.length >= c.syncMin ? { ms: r1(med(sync)), n: sync.length } : null,
    hold: holds,
    tend: { late: allR.length >= c.tendMin ? Math.round((med(allR) / bm) * 100) / 100 : null, byPos: tend },
    moves: { inside: inside.length >= c.tendMin ? r1(med(inside)) : null, across: across.length >= c.tendMin ? r1(med(across.map((g) => g.ex))) : null, worst },
    okWin: Math.round(okWin), beatMs: Math.round(bm),
  };
  const N = out.numbers;
  const errMax = Math.max(1, Math.floor(c.pass.notesErr * total));
  // with a click: at most one hitch, and back on the click at the end (0.70.0: within the on-time window; it was a quarter
  // beat, 300 ms at 50 bpm passed as on the click)
  const clickOk = !clock || ignored ? !ignored : N.hitches <= c.pass.hitches && Math.abs(base) <= okWin;
  out.passRhythm = played > 0 && clickOk && N.rhy.share >= c.pass.onTime - EPS && notesErr <= errMax;
  out.passPerf = played > 0 && clickOk && !N.stops && N.rhy.share >= c.pass.onTime - EPS && (tap || N.notes.share >= c.pass.notes - EPS);
  out.pass = out.passRhythm;
  // why a run did not pass, first reason only (said once under the result)
  const share = Math.round(N.rhy.share * 100);
  out.why = (perf) => {
    if (!played) return 'nothing played';
    if (ignored) return `you played about ${Math.round(N.bpm)} bpm, not with the click (${Math.round(N.set)})`;
    if (clock && N.hitches > c.pass.hitches) return `${N.hitches} slips (one may pass)`;
    if (clock && Math.abs(base) > okWin) return `you stayed ${sec(base)} ${base > 0 ? 'behind' : 'ahead of'} the click to the end`;
    if (perf && N.stops) return `${N.stops} stop${N.stops > 1 ? 's' : ''}`;
    if (N.rhy.share < c.pass.onTime - EPS) return `${share} % on time (85 % passes)`;
    if (perf && !tap && N.notes.share < c.pass.notes - EPS) return `${Math.round(N.notes.share * 100)} % right notes (90 % passes)`;
    if (!perf && notesErr > errMax) return `${notesErr} notes wrong, missed or extra (${errMax} may pass)`;
    return '';
  };
  out.text = judgeText(out);
  return out;
}

const NM = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const nm = (m) => NM[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
const at = (x) => (x.pos === '1' ? `into bar ${x.bar + 1}` : `at bar ${x.bar + 1}, ${x.pos === '&' ? 'an “&”' : x.pos === '.' ? 'between beats' : 'beat ' + x.pos}`);
const sec = (ms) => (Math.abs(ms) >= 1000 ? (Math.abs(ms) / 1000).toFixed(1) + ' s' : Math.round(Math.abs(ms) / 10) * 10 + ' ms');

// At most 3 sentences, each from a number that is sure (enough onsets); notes, then the slips, then one habit.
export function judgeText(J, o = {}) {
  const N = J.numbers, nameOf = o.nm || nm;
  if (!N) return [];
  const out = [];
  if (!J.enough) return ['Too few notes to judge the rhythm: play a few more bars.'];
  if (N.notes) {
    const ws = J.onsets.flatMap((x) => x.wrong.map((w) => ({ bar: x.bar, ...w })));
    if (!N.notes.wrong && !N.notes.missed && !N.notes.extra) out.push('All notes right.');
    else if (ws.length) {
      const w = ws[0];
      const same = ws.every((x) => x.want === w.want && x.got === w.got);
      out.push(`${N.notes.wrong} wrong note${N.notes.wrong > 1 ? 's' : ''}: you played ${nameOf(w.got)} for ${nameOf(w.want)}${same ? (ws.length > 1 ? ' every time' : ` in bar ${w.bar + 1}`) : ` first, in bar ${w.bar + 1}`}${N.notes.missed ? `, ${N.notes.missed} missed` : ''}${N.notes.extra ? `, ${N.notes.extra} extra` : ''}; ${J.clock ? 'they were on time, the rhythm counts them as played' : 'the tempo reads them as played'}.`);
    } else out.push(`${N.notes.missed ? N.notes.missed + ' missed' : ''}${N.notes.missed && N.notes.extra ? ', ' : ''}${N.notes.extra ? N.notes.extra + ' extra key' + (N.notes.extra > 1 ? 's' : '') : ''}.`.replace(/^./, (x) => x.toUpperCase()));
  }
  if (J.ignoredClick) out.push(`You played about ${Math.round(N.bpm)} bpm, the click was ${Math.round(N.set)}: you did not follow it, so the rhythm below is read at your own tempo.`);
  if (J.stops.length && (!J.clock || J.ignoredClick)) {
    const s = [...J.stops].sort((a, b) => b.ms - a.ms)[0];
    out.push(`${J.stops.length === 1 ? 'One stop' : J.stops.length + ' stops'}: the longest ${s.pos === '1' || !s.pos ? 'before bar ' + (s.bar + 1) : at(s)}, ${sec(s.ms)} more than written.`);
  } else if (J.hitches.length) {
    const h = J.hitches[0];
    const behind = J.hitches.length === 1 && Math.abs(N.behind) > N.okWin;
    const off = N.kept ? ` (${N.kept} note${N.kept > 1 ? 's' : ''} off the click)` : '';
    const beatOff = h.first && Math.abs(Math.abs(h.ms) - N.beatMs) <= N.beatMs * 0.25; // a whole click off: a count, not a slip
    out.push(beatOff
      ? `You came in one beat ${h.ms > 0 ? 'late' : 'early'}${h.ms < 0 ? ', on the last click of the count-in' : ''}: count the clicks and play on the next 1.`
      : h.first && J.hitches.length === 1
      ? `You came in ${sec(h.ms)} ${h.ms > 0 ? 'late' : 'early'}${behind ? ` and stayed ${N.behind > 0 ? 'behind' : 'ahead of'} the click to the end${off}: play your notes on the clicks you hear` : ', then came back to the click'}.`
      : J.hitches.length === 1
        ? `One slip: ${h.ms > 0 ? 'lost' : 'rushed'} ${sec(h.ms)} ${at(h)}${behind ? ` and stayed ${N.behind > 0 ? 'behind' : 'ahead of'} the click${off}` : ''}; it counts once as a mistake.`
        : `${J.hitches.length} slips: ${J.hitches.slice(0, 3).map((x) => `${at(x)} (${x.ms > 0 ? '+' : '−'}${sec(x.ms)})`).join(', ')}; each counts once.`);
  }
  if (out.length < 3) {
    const t = N.tend.byPos.filter((x) => Math.abs(x.ms) > N.okWin * 0.6).sort((a, b) => Math.abs(b.ms) - Math.abs(a.ms))[0];
    if (N.sync && Math.abs(N.sync.ms) >= 60) out.push(`The left hand comes about ${sec(N.sync.ms)} ${N.sync.ms > 0 ? 'after' : 'before'} the right when they play together.`);
    else if (t) out.push(`On ${t.pos === '&' ? 'the “&”' : 'beat ' + t.pos} you come ${t.ms > 0 ? 'late' : 'early'}, about ${sec(t.ms)}.`);
    else if (N.moves.across != null && N.moves.inside != null && N.moves.across - N.moves.inside > N.okWin) out.push(`Inside the bars the rhythm is steady; between bars you lose about ${sec(N.moves.across - N.moves.inside)}.`);
  }
  return out.slice(0, 3);
}
