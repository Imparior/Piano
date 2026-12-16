// Soft "take a break" offer (W3 K). Pure: feed results, ask whether to offer. Never blocks anything.
// Signals (over the recent results of one sitting): acc = accuracy fell, slow = answers got slower, streak = 3 misses in a row.
// Offer when 2 signals hold continuously for 5+ min, at most once per 15 min. A pause over 3 min restarts the watch.
export const BW = { gap: 180000, hold: 300000, every: 900000, min: 12, base: 8, recent: 8, drop: 0.25, slowBy: 1.4 };
const med = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function createBreakWatch(o = {}) {
  const c = { ...BW, ...o };
  let res = [], since = 0, last = 0, offered = -Infinity;
  function signals() {
    if (res.length < c.min) return [];
    const base = res.slice(0, c.base), rec = res.slice(-c.recent), out = [];
    const rate = (a) => a.filter((x) => x.ok).length / a.length;
    if (rate(base) - rate(rec) >= c.drop) out.push('acc');
    const bm = base.filter((x) => x.ms > 0).map((x) => x.ms), rm = rec.filter((x) => x.ms > 0).map((x) => x.ms);
    if (bm.length >= 4 && rm.length >= 4 && med(rm) >= c.slowBy * med(bm)) out.push('slow');
    if (res.slice(-3).length === 3 && res.slice(-3).every((x) => !x.ok)) out.push('streak');
    return out;
  }
  return {
    // r: { ok: bool, ms?: number }; t: ms clock. Returns true when the offer should show now.
    feed(r, t) {
      if (last && t - last > c.gap) { res = []; since = 0; }
      last = t; res.push({ ok: !!r.ok, ms: r.ms || 0 });
      if (res.length > 60) res.shift();
      if (signals().length >= 2) { if (!since) since = t; } else since = 0;
      if (since && t - since >= c.hold && t - offered >= c.every) { offered = t; since = 0; return true; }
      return false;
    },
    signals,
    reset() { res = []; since = 0; last = 0; },
  };
}
