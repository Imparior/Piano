// Adaptive practice: per-item stats, weighting, weighted pick, merge of two backups. Pure functions.
// stat = { n, first, err, hints, streak, avg, last, box }
//   n attempts, first = correct on first try without hints, err = wrong presses, avg = smoothed answer time (ms),
//   last = timestamp (ms) of last practice, box = Leitner box 0..4 (4 = solid).

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const DAY = 86400000;

export function emptyData() {
  return { v: 1, items: {}, rounds: [] };
}

// Mutates items[key]. res = { ms, errs, hints, skipped }
export function recordAnswer(items, key, res, now = Date.now()) {
  const s = items[key] || (items[key] = { n: 0, first: 0, err: 0, hints: 0, streak: 0, avg: 0, last: 0, box: 0 });
  const clean = !res.skipped && !res.errs && !res.hints;
  s.n++;
  s.err += res.errs || 0;
  s.hints += res.hints || 0;
  if (clean) {
    s.first++;
    s.streak++;
    s.box = Math.min(4, s.box + (res.ms < 4000 ? 1 : 0));
  } else {
    s.streak = 0;
    s.box = Math.max(0, s.box - (res.skipped || res.errs ? 1 : 0));
  }
  if (!res.skipped) {
    const ms = clamp(res.ms, 200, 10000);
    s.avg = s.avg ? Math.round(s.avg * 0.7 + ms * 0.3) : Math.round(ms);
  }
  s.last = now;
  return s;
}

// Higher = shown more often: new, weak, slow, often confused, not seen for long. Solid items stay at a low floor.
export function weight(s, now = Date.now()) {
  if (!s || !s.n) return 3;
  const acc = s.first / s.n;
  const days = (now - s.last) / DAY;
  let w = 1 + (4 - s.box) * 0.9 + (1 - acc) * 2.5 + clamp((s.avg - 1500) / 3000, 0, 1) * 2 + clamp(days / 7, 0, 1) * 1.5;
  if (s.box >= 4) w = Math.max(0.35, w * 0.35);
  return w;
}

// 0 new, 1 weak, 2 learning, 3 solid
export function mastery(s) {
  if (!s || !s.n) return 0;
  const acc = s.first / s.n;
  if (s.box >= 3 && acc >= 0.7) return 3;
  if (s.box === 0 || acc < 0.5) return 1;
  return 2;
}

export function pickItem(pool, items, { now = Date.now(), rnd = Math.random, avoid = null } = {}) {
  const cands = pool.length > 1 ? pool.filter((k) => k !== avoid) : pool;
  const ws = cands.map((k) => weight(items[k], now));
  let r = rnd() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < cands.length; i++) {
    r -= ws[i];
    if (r <= 0) return cands[i];
  }
  return cands[cands.length - 1];
}

// Weakest seen items first (for the Weak points round and lists).
export function weakest(items, count = 8, now = Date.now()) {
  return Object.keys(items)
    .filter((k) => items[k].n > 0 && mastery(items[k]) <= 2)
    .sort((a, b) => weight(items[b], now) - weight(items[a], now))
    .slice(0, count);
}

export function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : Math.round((s[h - 1] + s[h]) / 2);
}

// Merge a backup into local data. Per item the record with the later `last` wins; rounds are united by timestamp.
// Never deletes anything from `local`. Returns { data, added, updated, kept }.
export function mergeData(local, incoming) {
  const data = { v: 1, items: { ...local.items }, rounds: [...local.rounds] };
  let added = 0, updated = 0, kept = 0;
  for (const [k, s] of Object.entries(incoming.items || {})) {
    const cur = data.items[k];
    if (!cur) { data.items[k] = s; added++; }
    else if ((s.last || 0) > (cur.last || 0)) { data.items[k] = s; updated++; }
    else kept++;
  }
  const have = new Set(data.rounds.map((r) => r.t));
  for (const r of incoming.rounds || []) if (!have.has(r.t)) data.rounds.push(r);
  data.rounds.sort((a, b) => a.t - b.t);
  data.rounds = data.rounds.slice(-300);
  return { data, added, updated, kept };
}

export function validBackup(o) {
  return !!o && o.v === 1 && typeof o.items === 'object' && o.items !== null && Array.isArray(o.rounds || []);
}
