// Songs on the staff (0.26.0, mockup approved by Viktor 2026-12-11 "Строить, по умолчанию Staff"): a grand staff per
// system, right hand on the treble staff, left hand on the bass staff, ALWAYS. The hand is the staff; the colour is the
// state (0.103.0, new design "Да, как в макете"): ink = to play, copper = now (class cur), green = played (past), red =
// wrong. 5 units per step (10 a staff space), clefs, accidentals and filled heads from the Bravura font (glyphs.js). Pure
// string builder, no DOM; notes are matched by object identity (the app's song notes), not by key strings.
import * as E from './engine/index.js';
import { ICON } from './frameparts.js';
import { GLYPHS } from './glyphs.js';
const EPS = 1 / 48;
const KEYSIG = { 'C major': 0, 'A minor': 0, 'G major': 1, 'E minor': 1, 'D major': 2, 'B minor': 2, 'A major': 3, 'F♯ minor': 3, 'E major': 4, 'C♯ minor': 4, 'B major': 5, 'G♯ minor': 5, 'F♯ major': 6, 'D♯ minor': 6, 'F major': -1, 'D minor': -1, 'B♭ major': -2, 'G minor': -2, 'E♭ major': -3, 'C minor': -3, 'A♭ major': -4, 'F minor': -4, 'D♭ major': -5, 'B♭ minor': -5, 'G♭ major': -6, 'E♭ minor': -6 };
const FL_ORD = 'BEADGCF', SH_ORD = 'FCGDAEB';
const FL_T = [6, 9, 5, 8, 4, 7, 3], SH_T = [10, 7, 11, 8, 5, 9, 6];
const LET = 'CDEFGAB';
const ACC_CH = { '-1': '♭', 1: '♯', 0: '♮' };
const ACC_GL = { '♭': 'accidentalFlat', '♯': 'accidentalSharp', '♮': 'accidentalNatural' };
// a glyph at x (its left edge), y (its line or space): the outlines are drawn 360 units a staff space, a space is 10 here
const f1 = (v) => Math.round(v * 10) / 10;
const glyph = (name, x, y, cls, k = 1) => `<path class="${cls}" transform="translate(${f1(x)},${f1(y)}) scale(${((10 / 360) * k).toFixed(4)})" d="${GLYPHS[name].d}"/>`;
const HW = 11.8; // a head's width
// The letters of the Letters button stand beside their notes at every size (0.108.0: they used to go into the heads of a big
// staff, two looks inside one lesson, and the sign of "F♯" ran off its head). Their room is part of the layout, shown or not:
// the button never moves the staff. Widths in em of Inter Tight 600; the size in units: 11 px (10 on a small staff, more on a big one).
const LETW = { A: 0.69, B: 0.62, C: 0.71, D: 0.69, E: 0.57, F: 0.55, G: 0.72 }, SIGW = 0.5;
const letF = (u) => Math.max(Math.max(10, Math.min(11, 11 / u)) * u, 8.6);
const letW = (xn, u) => (LETW[xn.letter] + (xn.alt ? SIGW : 0)) * letF(u);
// Play frame, more than one line: two lines are shown down to this many px a unit (7 px a staff space), below it one line at
// a time. Viktor 2026-12-31: with one line he saw the next bars only after its last note ("это неудобно").
const TWO_LINES = 0.7, TWO_LINES_READ = 0.5; // the second: a Flow result, where he reads and does not play
const MARK = { ok: '✓', early: '←', late: '→', miss: '✕', short: '⇤' };
const escS = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function parseName(nm) {
  const m = /^([A-G])([♯♭#b]?)(-?\d+)$/.exec(nm);
  if (!m) return { st: 0, alt: 0, letter: 'C', oct: 4 };
  const li = LET.indexOf(m[1]), oct = +m[3];
  return { st: (oct - 4) * 7 + li, alt: m[2] === '♭' || m[2] === 'b' ? -1 : m[2] ? 1 : 0, letter: m[1], oct };
}
export function keyAlts(keyName) {
  const k = KEYSIG[keyName] || 0, a = {};
  for (const L of LET) a[L] = 0;
  if (k < 0) for (let i = 0; i < -k; i++) a[FL_ORD[i]] = -1;
  if (k > 0) for (let i = 0; i < k; i++) a[SH_ORD[i]] = 1;
  return { n: k, a };
}


// Bars per system that fit: natural widths in units.
function onsetW(d) { return 8 + 14 * Math.sqrt(Math.max(0.25, d)); }

// Written note values (quarter = 1): a dotted whole (a 12/8 bar) down to a sixteenth.
const STD = [6, 4, 3, 2, 1.5, 1, 0.75, 0.5, 0.25];
const isStd = (d) => STD.some((v) => Math.abs(d - v) < EPS);
const meterOf = (B) => B.num + '/' + B.den;
const TSW = 24; // room for a time signature after a bar line
// The pieces of [a, z) inside bar B, as a score writes them, tied (0.63.0, Nuvole Bianche in 12/8): a value of STD; in a
// compound bar (6/8, 12/8: beats of a dotted quarter) a note off the beat ends at its beat, and only a whole bar crosses
// the middle of the bar. A simple metre keeps every written value where it is (as before) and splits only lengths no
// note value has (2.5, 3.5 ...) at its beats.
export function notePieces(a, z, B) {
  const bl = E.beatLen(B), comp = bl > 1 + EPS, half = B.len / 2;
  const onBeat = (t) => Math.abs((t - B.t) / bl - Math.round((t - B.t) / bl)) < EPS;
  const okOne = (s, e) => {
    if (!isStd(e - s)) return false;
    if (!comp) return true;
    if (!onBeat(s)) return Math.floor((s - B.t) / bl + EPS) === Math.floor((e - B.t) / bl - EPS);
    return !(s - B.t < half - EPS && e - B.t > half + EPS) || (s - B.t < EPS && e - B.t >= B.len - EPS);
  };
  const out = [];
  let s = a;
  for (let g = 0; s < z - EPS && g < 16; g++) {
    if (okOne(s, z)) { out.push([s, z]); return out; }
    let e = null;
    for (const v of STD) { const q = s + v; if (q > z + EPS) continue; if ((onBeat(q) || Math.abs(q - z) < EPS) && okOne(s, q)) { e = q; break; } }
    if (e == null) { out.push([s, z]); return out; } // no written value fits: one head, as before
    out.push([s, e]);
    s = e;
  }
  return out.length ? out : [[a, z]];
}

// o: { song, bars, label(m) -> 'B♭4', from, to, hands, widthPx, names, fingers, guides, chords (segs), lhChords,
//      mode 'learn'|'recall'|'rhythm', show: 'all' | Set(note) (Recall: what was played), past: Set(note), curT,
//      wrong { m, h, t } (the key played, drawn red on hand h's staff at onset t, default curT), wrongs [{ t, m, h, k }] (more red heads; k = nth at t), hint: Set(note), bad: Set(note),
//      marks: Map(note -> 'ok'|'early'|'late'|'miss'|'short'), ph (true = each system carries a hidden playhead line),
//      eye (true = every shown note also gets its letter + octave as a hidden overlay `.eyl`, shown by CSS while the eye button is held),
//      ghost (Set of notes kept in the layout but not seen: from memory in Flow, so the staff does not move as notes come out),
//      cursor (the Flow cursor, moved by the app with colAt),
//      beats (Guided Flow: [{ t (song beat), part, text }] the count under the staves, lit by the app: .bt data-t),
//      ribbon (Flow result: [{ i, from, to (beats), kind, label }] the timing of each move, a line under the staves),
//      fitH, rows (play frame: the stage height in px and the most lines it may show; the staff is made as big as both allow) }
// Returns { systems: [{ html, first, last, tFrom, tTo, xAt(t) }], bps, scale, rows }; xAt gives the playhead x in the svg,
// rows = how many lines the frame shows at once.
const PED_H = 44; // the optional pedal line under a system (pedalview.js PED_H)
const BEAT_H = 16; // the counted beats under a system (Guided Flow)
const RIB_H = 20, HEAD_L = 6; // the Flow result's line under a system; a note head's half width
const FIT = new Map(); // play frame: range + size -> { s: px a unit, mb: bars a line, rows, h: a line's height in units }
export function songStaff(o) {
  const song = o.song, bs = o.bars, ks = keyAlts(song.keyName);
  let scale = o.widthPx < 600 ? 1.1 : o.widthPx < 1100 ? 1.28 : 1.4;
  const rangeEnd = o.to >= bs.length ? 1e9 : bs[o.to].t;
  const all = song.notes.filter((n) => n.t >= bs[o.from].t - EPS && n.t < rangeEnd - EPS);
  // display pieces (0.29.0): a note held over a bar line is drawn once per bar, tied (Shchedryk's G3 held four bars);
  // t / d = the piece, n = the note (k = the note, so past / hint / marks follow it), tie = tied from the piece before
  const named = [];
  for (const n of all) {
    const nm = parseName(o.label(n.m)), end = Math.min(n.t + n.d, rangeEnd);
    let t = n.t, first = true;
    for (let guard = 0; t < end - EPS && guard < 64; guard++) {
      const B = bs.find((b) => t >= b.t - EPS && t < b.t + b.len - EPS) || bs[bs.length - 1];
      const z = Math.min(end, B.t + B.len);
      if (z <= t + EPS) { named.push({ n, k: n, ...nm, t, d: n.d, tie: !first, tieOut: false }); break; }
      for (const [a, e] of notePieces(t, z, B)) { named.push({ n, k: n, ...nm, t: a, d: e - a, tie: !first, tieOut: e < end - EPS }); first = false; }
      t = z;
    }
  }
  // per-bar layout
  const multi = new Set(bs.map(meterOf)).size > 1;
  const barInfo = [];
  for (let b = o.from; b < o.to; b++) {
    const B = bs[b], end = B.t + B.len;
    const ns = named.filter((x) => x.t >= B.t - EPS && x.t < end - EPS);
    const ts = new Set(ns.map((x) => Math.round(x.t * 48) / 48));
    // rests: gaps per hand
    const rests = [];
    for (const h of ['R', 'L']) {
      const hn = ns.filter((x) => x.n.h === h);
      if (!hn.length) { rests.push({ h, t: B.t, d: B.len, whole: true }); continue; }
      let cur = B.t;
      const bl = E.beatLen(B), comp = bl > 1 + EPS, onB = (t) => Math.abs((t - B.t) / bl - Math.round((t - B.t) / bl)) < EPS;
      // a compound bar rests by its beats: a dotted half, a dotted quarter, a quarter at the beat, else an eighth
      const restLen = (t, z) => (comp ? (onB(t) && z - t >= 3 - EPS && Math.abs((t - B.t) % 3) < EPS ? 3 : onB(t) && z - t >= bl - EPS ? bl : onB(t) && z - t >= 1 - EPS ? 1 : 0.5)
        : z - t >= 2 - EPS && Math.abs((t - B.t) % 2) < EPS ? 2 : z - t >= 1 - EPS && Math.abs((t - B.t) % 1) < EPS ? 1 : 0.5);
      const push = (a, z) => { let t = a; while (z - t >= 0.5 - EPS) { const d = restLen(t, z); rests.push({ h, t, d }); ts.add(Math.round(t * 48) / 48); t += d; } };
      for (const x of hn.sort((a, c) => a.t - c.t)) { if (x.t - cur >= 0.5 - EPS) push(cur, x.t); cur = Math.max(cur, x.t + x.d); }
      if (end - cur >= 0.5 - EPS) push(cur, end);
    }
    const on = [...ts].sort((a, c) => a - c);
    // accidentals with bar memory per staff
    const mem = { R: {}, L: {} };
    for (const x of ns.sort((a, c) => a.t - c.t || a.n.m - c.n.m)) {
      const key = x.letter + x.oct, h = x.n.h;
      const curAlt = key in mem[h] ? mem[h][key] : ks.a[x.letter];
      x.acc = x.alt !== curAlt && !x.tie ? ACC_CH[x.alt] : '';
      mem[h][key] = x.alt;
    }
    const slots = on.map((t, i) => {
      const d = (i + 1 < on.length ? on[i + 1] : end) - t;
      const acc = ns.some((x) => Math.abs(x.t - t) < EPS && x.acc);
      return { t, w0: onsetW(d), w: 0, p0: acc ? 10 : 0, pre: 0 };
    });
    const ext = slots.map((q) => ({ t: q.t, R: null, L: null }));
    const bi = { b, B, ns, rests, slots, nat: 0 };
    // the time signature (0.63.0): at the piece's start, where the metre changes, and at the start of the range of a piece
    // with more than one metre (Nuvole Bianche: 4/4 and 12/8)
    const tsig = b === 0 || (b > 0 && meterOf(bs[b - 1]) !== meterOf(B)) || (b === o.from && multi);
    for (const h of ['R', 'L']) {
      if (h === 'L' && o.lhChords) continue;
      const V = voices(ns.filter((x) => x.n.h === h), [bi], h);
      for (const e of ext) { const hs = V.groups.filter((G) => Math.abs(G.t - e.t) < EPS).flatMap((G) => G.heads); if (hs.length) e[h] = hs; }
    }
    barInfo.push(Object.assign(bi, { ext, tsig }));
  }
  // The widths at a scale: every onset gets its natural width, and at least what its heads, signs and letters need before the
  // next onset of the same hand (or the bar line).
  let prepU = 0;
  const prep = (u) => {
    if (prepU === u) return;
    prepU = u;
    for (const bi of barInfo) {
      let x = 10;
      const last = { R: null, L: null };
      bi.slots.forEach((q, i) => {
        q.pre = q.p0; q.w = q.w0;
        const rl = {};
        for (const h of ['R', 'L']) if (bi.ext[i][h]) rl[h] = reach(bi.ext[i][h], u, !!o.eye);
        if (!i) for (const h in rl) q.pre = Math.max(q.pre, rl[h].l + 2 - 16);
        x += q.pre;
        let miss = 0;
        for (const h in rl) if (last[h] != null) miss = Math.max(miss, last[h] + 1.5 + rl[h].l - (x + 6));
        if (miss > 0) { bi.slots[i - 1].w += miss; x += miss; }
        for (const h in rl) last[h] = x + 6 + rl[h].r;
        x += q.w;
      });
      const miss = Math.max(0, ...['R', 'L'].filter((h) => last[h] != null).map((h) => last[h] + 1.5 - (x + 4)));
      if (miss) { bi.slots[bi.slots.length - 1].w += miss; x += miss; }
      bi.nat = x + 4;
    }
  };
  const kn = Math.abs(ks.n);
  const gut = () => (o.guides ? 24 : 4) / scale; // the room of the guide names, in px
  const wide = barInfo.some((x) => x.B.num >= 10) ? 8 : 0; // 12/8: two digits stand clear of the last flat
  const head = (first) => gut() + 35 + kn * 9.5 + (first ? 20 + wide : 0) + 6;
  const fitsW0 = (grp) => head(grp[0].tsig) + grp.reduce((a, x, i) => a + x.nat + (i && x.tsig ? TSW : 0), 0);
  // wide screens: a bigger staff, up to 8 bars on a line
  if (o.widthPx >= 1100) { prep(1 / scale); const nat8 = fitsW0(barInfo.slice(0, 8).map((x, i) => (i ? x : { ...x, tsig: true }))); scale = Math.max(1.4, Math.min(2, o.widthPx / (nat8 * 1.25))); }
  // bars per line: the largest of n, 8, 4, 2, 1 that fits most lines; a line that does not fit is split
  const nb = barInfo.length;
  const group = (Wu, mb = 8) => { // mb: at most this many bars on a line
    prep(1 / scale);
    const fitsW = (grp) => fitsW0(grp) <= Wu;
    let bps = 1;
    for (const c of [...new Set([Math.min(nb, mb), 8, 4, 2, 1])].filter((c) => c <= Math.max(1, nb) && c <= mb).sort((a, b) => b - a)) {
      let n = 0, ok = 0;
      for (let i = 0; i < nb; i += c) { n++; if (fitsW(barInfo.slice(i, i + c))) ok++; }
      if (ok === n || (c <= 4 && ok >= 0.75 * n)) { bps = c; break; }
    }
    const systems = [];
    for (let i = 0; i < nb; i += bps) {
      const grp = barInfo.slice(i, i + bps);
      if (fitsW(grp) || grp.length === 1) { systems.push(grp); continue; }
      let cur = [];
      for (const bi of grp) { if (cur.length && !fitsW([...cur, bi])) { systems.push(cur); cur = []; } cur.push(bi); }
      if (cur.length) systems.push(cur);
    }
    return { Wu, bps, systems };
  };
  // a last line with fewer bars keeps the bar width of the lines above it
  const draw = (L, opt = {}) => {
    // the stretch that fills the line: the natural widths grow first where nothing needs the room
    const st = (grp) => {
      const wide = (f) => grp.reduce((a, x, i) => a + 14 + (i && x.tsig ? TSW : 0) + x.slots.reduce((q, z) => q + z.pre + slotW(z, f), 0), 0), room = L.Wu - head(grp[0].tsig);
      if (wide(1) >= room) return 1;
      let a = 1, z = 2;
      while (wide(z) < room && z < 512) z *= 2;
      for (let i = 0; i < 24; i++) { const m = (a + z) / 2; if (wide(m) > room) z = m; else a = m; }
      return a;
    };
    const full = L.systems.filter((g) => g.length === L.bps).map(st), avg = full.length ? full.reduce((a, x) => a + x, 0) / full.length : 1.5;
    return L.systems.map((grp, si) => drawSystem(o, grp, ks, { H: head(grp[0].tsig), lx: gut(), Wu: L.Wu, f: grp.length < L.bps && grp[grp.length - 1].b === o.to - 1 ? Math.min(st(grp), avg) : st(grp), si, u: 1 / scale, ...opt }, named));
  };
  const wu = () => Math.max(200, Math.floor(o.widthPx / scale));
  // Play frame: one size for every line. 8, 4 or 2 bars a line by the width (fewer when the notes are dense), the staff as
  // big as the width allows for that, then as the height allows for two lines; when two would be too small, one line.
  if (o.fitH > 80) {
    const ck = [song.id, o.from, o.to, o.hands, o.widthPx, o.fitH, o.rows, o.guides, o.fingers, o.lhChords, !!o.chords, o.mode, !!o.ribbon, !!o.beats, !!o.pedal, !!(o.arcs && o.arcs.length), !!o.lane, !!o.eye].join('|');
    let F = FIT.get(ck);
    if (!F) {
      const mb = o.widthPx >= 1500 ? 8 : o.widthPx >= 600 ? 4 : 2, low0 = o.widthPx < 600 ? 0.85 : 1;
      const ht = () => Math.max(...draw(group(wu(), mb), { probe: true }).map((q) => q.box.h));
      const lay = () => {
        // a single dense bar wider than the screen (Nuvole Bianche on a phone): a smaller staff with words of the usual size
        let low = low0;
        const wide = () => { scale = low; prep(1 / low); return barInfo.some((bi) => fitsW0([bi]) > wu()); };
        while (low > 0.6 && wide()) low -= 0.05;
        scale = low;
        const n0 = group(wu(), mb).systems.length;
        for (let q = 2.4; q > low + 1e-6; q -= 0.05) { scale = q; if (group(wu(), mb).systems.length <= n0) break; scale = low; }
        const fit = (rows, from) => { let q = from; for (let i = 0; i < 6; i++) { scale = q; const k = o.fitH / (rows * ht() * q); if (k >= 0.999) return q; q *= k; } return q; };
        const top = scale;
        o.laneLow = false;
        let rows = Math.min(o.rows || 2, n0), q = fit(rows, top);
        if (rows === 2 && o.lane && q < Math.min(0.95, top)) { o.laneLow = true; q = fit(2, top); }
        if (rows === 2 && q < Math.min(o.ribbon ? TWO_LINES_READ : TWO_LINES, top)) { rows = 1; o.laneLow = false; q = fit(1, top); }
        scale = q;
        return { s: q, mb, rows, low: o.laneLow, h: Math.max(ht(), o.fitH / rows / q) };
      };
      F = lay();
      if (FIT.size > 200) FIT.clear();
      FIT.set(ck, F);
    }
    scale = F.s; o.laneLow = F.low;
    const lay = group(wu(), F.mb);
    return { systems: draw(lay, { boxH: F.h }), bps: lay.bps, scale, rows: F.rows };
  }
  const lay = group(wu());
  return { systems: draw(lay), bps: lay.bps, scale, rows: 0 };
}

/* ---------- the arc over the bar line (0.105.0): one join, from the last note before it to the first after ---------- */
// a = { from, to (beats: the note left, the note reached), s 'want' | 'ok' | 'stop', t (words of a stop: "1.2 s"), i (the move of
// a Flow result: it can be tapped) }. A join over a line break is half an arc at the end of one line and half at the start of
// the next.
const ARC_H = 34;
function arcSvg(a, { tX, lx, endX, u, y, inLine }) {
  const up = 17 * u, cls = `arc ${a.s}`, len = a.s === 'ok' ? ' pathLength="100"' : '', P = (d) => `<path class="${cls}"${len} d="${d}"/>`;
  let x1, x2, out;
  if (!inLine(a.to)) { // left here, reached on the next line
    x1 = Math.min(tX(a.from), endX - 34 * u); x2 = endX;
    out = P(`M${f1(x1)} ${f1(y)} Q${f1((x1 + x2) / 2)} ${f1(y - up)} ${f1(x2)} ${f1(y - up)}`);
  } else if (!inLine(a.from)) { // reached here
    x2 = tX(a.to);
    const x0 = Math.max(lx - 6, x2 - 34 * u);
    out = P(`M${f1(x0)} ${f1(y - up)} Q${f1((x0 + x2) / 2)} ${f1(y - up)} ${f1(x2)} ${f1(y)}`) + (a.s === 'stop' && a.t ? `<text class="at" x="${f1(x0)}" y="${f1(y - 22 * u)}">${escS(a.t)}</text>` : '');
    x1 = x0;
  } else {
    x1 = tX(a.from); x2 = tX(a.to);
    const min = 56 * u; // two notes close together: the arc keeps a size that can be seen
    if (x2 - x1 < min) { const m = (x1 + x2) / 2; x1 = m - min / 2; x2 = m + min / 2; }
    const m = (x1 + x2) / 2;
    out = a.s === 'stop' ? P(`M${f1(x1)} ${f1(y)} Q${f1((x1 + m) / 2)} ${f1(y - up)} ${f1(m - 12 * u)} ${f1(y - up)}`) + P(`M${f1(m + 12 * u)} ${f1(y - up)} Q${f1((x2 + m) / 2)} ${f1(y - up)} ${f1(x2)} ${f1(y)}`) + (a.t ? `<text class="at m" x="${f1(m)}" y="${f1(y - 22 * u)}">${escS(a.t)}</text>` : '')
      : P(`M${f1(x1)} ${f1(y)} Q${f1(m)} ${f1(y - 2 * up)} ${f1(x2)} ${f1(y)}`);
  }
  const hit = a.i != null ? `<rect class="rbhit" data-act="flow" data-v="gap:${a.i}" x="${f1(x1 - 4)}" y="0" width="${f1(x2 - x1 + 8)}" height="${f1(y + 8 * u)}"><title>Timing of this join</title></rect>` : '';
  return `<g class="arcg" data-to="${a.to}">${out}${hit}</g>`;
}

/* ---------- the rhythm under the notes (0.105.0): one block per note to play, on the x of its head, the count under it ---------- */
// lane = { blocks [{ i, t, d }], counts [{ t, text, on }] } (js/app/rtrainer.js laneOf); the app paints what became of a block by
// class (state: ok | cur | late | early | miss | slip | short) and its word, without a redraw
const LANE_H = 58, LANE_LOW = 40; // low: two lines on a stage that has no room for the full blocks (Rhythm on the open Fold)
function laneSvg(lane, { tX, grp, barX, u, y, low }) {
  const bh = low ? 17 : 30, wy = low ? 13 : 20, cy = low ? 31 : 48;
  const a = grp[0].B.t, z = grp[grp.length - 1].B.t + grp[grp.length - 1].B.len, inG = (t) => t >= a - EPS && t < z - EPS, out = [];
  const bs = lane.blocks.filter((b) => inG(b.t));
  bs.forEach((b, i) => {
    const gi = grp.findIndex((q) => b.t < q.B.t + q.B.len - EPS), end = b.t + b.d, barEnd = barX[gi + 1];
    const nx = bs[i + 1] && bs[i + 1].t < end + EPS ? tX(bs[i + 1].t) - 6 : end >= z - EPS ? barEnd + 1 : end >= grp[gi].B.t + grp[gi].B.len - EPS ? barEnd + (grp[gi + 1] ? 6 : 0) : tX(end) - 6;
    const x = tX(b.t) - 6, w = Math.max(10, nx - x - 3);
    out.push(`<g class="lb" data-b="${b.i}" data-n="${Math.floor((w / u - 9) / 7)}"><rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(bh * u)}" rx="${f1(Math.min(6 * u, w / 3))}"/><text class="lw" x="${f1(x + 7 * u)}" y="${f1(y + wy * u)}"></text></g>`);
  });
  for (const c of lane.counts) if (inG(c.t)) out.push(`<text class="lct${c.on ? ' on' : ''}" data-c="${Math.round(c.t * 48)}" x="${f1(tX(c.t))}" y="${f1(y + cy * u)}">${c.text}</text>`);
  return `<g class="lanes${low ? ' low' : ''}">${out.join('')}</g>`;
}

const slotW = (s, f) => Math.max(s.w0 * f, s.w);

// The notes of one hand by onset, with everything that does not depend on where the onsets stand: voices, beams, stem
// directions and the heads (dx from the onset, the side of the letter). The layout asks for one bar, the drawing for a line.
function voices(hn, grp, h) {
  const mid = h === 'R' ? 6 : -6;
  // two voices in one hand (0.29.0): a note held while the same hand plays on (Shchedryk: D3 under B♭3 A3 B♭3 G3) is
  // its own group, stem down, and the moving notes stem up; otherwise notes of one onset are one chord
  const held = (xn) => hn.some((q) => q !== xn && q.t > xn.t + EPS && q.t < xn.t + xn.d - EPS);
  const byT = new Map();
  for (const xn of hn) { xn.v2 = held(xn) && hn.some((q) => q !== xn && !held(q) && q.t < xn.t + xn.d - EPS && q.t + q.d > xn.t + EPS); const k = Math.round(xn.t * 48) * 2 + (xn.v2 ? 1 : 0); if (!byT.has(k)) byT.set(k, []); byT.get(k).push(xn); }
  const v2span = hn.filter((q) => q.v2);
  const groups = [...byT.entries()].sort((a, b) => a[0] - b[0]).map(([k, ns]) => ({ t: Math.floor(k / 2) / 48, v2: k % 2 === 1, ns: ns.sort((a, b) => a.st - b.st), d: Math.max(...ns.map((q) => q.d)) }))
    .map((G) => ({ ...G, v1: !G.v2 && v2span.some((q) => G.t < q.t + q.d - EPS && G.t + G.d > q.t + EPS) }));
  // beams: eighths in one beat
  const beamOf = new Map();
  // the beat an onset is in: a quarter, a dotted quarter in 6/8 and 12/8 (eighths beam in threes there)
  const beatOf = (t) => { const bi = grp.find((q) => t >= q.B.t - EPS && t < q.B.t + q.B.len - EPS) || grp[0]; return bi.b * 64 + Math.floor((t - bi.B.t) / E.beatLen(bi.B) + EPS); };
  // triplets of a simple metre (imported files): eighths are beamed in threes and carry a 3, quarters carry a 3
  const barOf = (t) => grp.find((q) => t >= q.B.t - EPS && t < q.B.t + q.B.len - EPS) || grp[0];
  const trip = (G) => (Math.abs(G.d - 1 / 3) < 0.02 || Math.abs(G.d - 2 / 3) < 0.02) && E.beatLen(barOf(G.t).B) < 1 + EPS;
  const eighth = (G) => Math.abs(G.d - 0.5) < EPS || (G.d < 0.5 && trip(G));
  for (let i = 0; i < groups.length; i++) {
    const G = groups[i];
    if (!eighth(G) || beamOf.has(i) || G.v2) continue;
    const run = [i];
    for (let j = i + 1; j < groups.length; j++) {
      const Q = groups[j];
      if (Q.v2) continue;
      if (!eighth(Q) || Math.abs(Q.d - G.d) > 0.02 || beatOf(Q.t) !== beatOf(G.t) || Math.abs(Q.t - (groups[run[run.length - 1]].t + G.d)) > 0.02) break;
      run.push(j);
    }
    if (run.length > 1) run.forEach((j) => beamOf.set(j, run));
  }
  const dirOf = (idxs) => { const sts = idxs.flatMap((j) => groups[j].ns.map((q) => q.st)); const avg = (Math.max(...sts) + Math.min(...sts)) / 2; return avg < mid ? 'u' : 'd'; };
  groups.forEach((G, i) => {
    // a held note a second away from a moving note of the same onset sits right of it (Shchedryk bar 29: G3 under F3)
    const twin = G.v2 && groups.find((Q) => Q !== G && !Q.v2 && Math.abs(Q.t - G.t) < EPS);
    G.dx = twin && G.ns.some((a) => twin.ns.some((b) => Math.abs(a.st - b.st) <= 1)) ? HW + 1 : 0;
    const beam = beamOf.get(i);
    G.dir = G.v2 ? 'd' : G.v1 ? 'u' : beam ? dirOf(beam) : dirOf([i]);
    G.whole = G.d >= 4 - EPS;
    G.dotted = [6, 3, 1.5, 0.75].some((v) => Math.abs(G.d - v) < EPS);
    // heads a second apart stand on both sides of the stem
    let prevSt = null, prevShift = false;
    G.heads = (G.dir === 'u' ? G.ns : [...G.ns].reverse()).map((xn) => {
      let sh = 0;
      if (prevSt != null && Math.abs(xn.st - prevSt) === 1 && !prevShift) sh = G.dir === 'u' ? 10.8 : -10.8;
      prevShift = !!sh; prevSt = xn.st;
      return { xn, dx: G.dx + sh, G };
    });
    G.accX = G.dx - 17.4 - (G.heads.some((q) => q.dx < G.dx - 1) ? 10.8 : 0); // the signs of the chord, left of all its heads
  });
  // a letter stands right of its head; left of it (and of the signs) when another head stands there
  for (const G of groups) for (const q of G.heads) {
    const all = groups.filter((Q) => Math.abs(Q.t - G.t) < EPS).flatMap((Q) => Q.heads);
    q.left = all.some((z) => z !== q && z.dx - q.dx > 1 && z.dx - q.dx < 15 && Math.abs(z.xn.st - q.xn.st) <= 1);
    q.lx = q.left ? Math.min(q.dx - 7.3, ...all.filter((z) => z.xn.acc).map((z) => z.G.accX - 1.5)) : q.dx + (G.whole ? 10 : 7.3) + (G.dotted ? (G.whole ? 5.5 : 7) : 0);
  }
  return { groups, beamOf, trip, barOf };
}
// small notes keep readable letters, so the letters of a third would touch: they move apart just enough (q.ly, units)
function spreadLetters(groups, u) {
  const need = letF(u) * 0.73 + 1;
  for (const G of groups) for (const left of [false, true]) {
    if (groups.find((Q) => Math.abs(Q.t - G.t) < EPS) !== G) continue; // once an onset; a unison of two voices keeps one place
    const qs = groups.filter((Q) => Math.abs(Q.t - G.t) < EPS).flatMap((Q) => Q.heads).filter((q) => !q.xn.tie && q.left === left).sort((a, b) => b.xn.st - a.xn.st);
    let c = [];
    const flush = () => { // a run of letters that would touch: at even steps round its own middle
      const mid = c.reduce((s, q) => s - q.xn.st * 5, 0) / (c.length || 1);
      if (c.length > 1) c.forEach((q, i) => { for (const z of qs) if (z.xn.st === q.xn.st) z.ly = mid + (i - (c.length - 1) / 2) * need + q.xn.st * 5; });
      c = [];
    };
    for (const q of qs) { if (c.length && (c.at(-1).xn.st - q.xn.st) * 5 >= need) flush(); if (!c.length || c.at(-1).xn.st !== q.xn.st) c.push(q); }
    flush();
  }
}
// how far the heads of an onset reach left and right of it, in units
function reach(heads, u, letters) {
  let l = 6, r = 6;
  for (const q of heads) {
    const hw = q.G.whole ? 8.4 : 6;
    l = Math.max(l, hw - q.dx, q.xn.acc ? -q.G.accX : 0); r = Math.max(r, q.dx + (q.G.dotted ? 12 : hw));
    if (letters && !q.xn.tie) { if (q.left) l = Math.max(l, letW(q.xn, u) - q.lx); else r = Math.max(r, q.lx + letW(q.xn, u)); }
  }
  return { l, r };
}

// g: { H (x of the first bar), lx (the staff's left edge), Wu (the line's width), f (stretch), si, u (units a screen px),
//      boxH (play frame: the height every line gets: the staves move apart a little and the line stands in the middle),
//      probe (only the height is asked) }
function drawSystem(o, grp, ks, { H, lx, Wu, f, si, u, boxH, probe }, named) {
  const outWin = (t) => !!o.win && (t < o.win[0] - 1e-6 || t >= o.win[1] - 1e-6); // 0.42.0: outside the beat window
  const fs = Math.max(12, Math.min(17, 9.5 / u)) * u, rowH = fs * 1.18; // fingers: 12 to 17 px on the screen
  // x of every onset
  let x = H;
  const X = new Map(), barX = [];
  for (const [gi, bi] of grp.entries()) {
    barX.push(x);
    x += 10 + (gi && bi.tsig ? TSW : 0);
    for (const s of bi.slots) { x += s.pre; X.set(Math.round(s.t * 48), x + 6); x += slotW(s, f); }
    x += 4;
  }
  barX.push(x);
  const endX = x, W = Math.max(Wu, x + 1);
  const tX = (t) => {
    const k = Math.round(t * 48);
    if (X.has(k)) return X.get(k);
    const ks2 = [...X.keys()].sort((a, b) => a - b);
    let a = ks2[0], b = null;
    for (const q of ks2) { if (q <= k) a = q; else { b = q; break; } }
    const lastBar = grp[grp.length - 1].B, tEnd = lastBar.t + lastBar.len;
    const xb = b != null ? X.get(b) : endX - 4, tb = b != null ? b / 48 : tEnd;
    return X.get(a) + ((t - a / 48) / (tb - a / 48)) * (xb - X.get(a));
  };
  const handOff = (h) => o.hands !== 'B' && o.hands !== h;
  const shown = (xn) => o.show === 'all' || o.show.has(xn.k) || (o.hint && o.hint.has(xn.k)) || (o.bad && o.bad.has(xn.k) && o.show === 'all');
  // ---------- per staff block, local coords: top line at 0, bottom line at 40 ----------
  const blocks = {};
  for (const h of ['R', 'L']) {
    const yS = h === 'R' ? (st) => (10 - st) * 5 : (st) => (-2 - st) * 5;
    const g = [], over = [];
    let minY = -6, maxY = 46;
    const ext = (y) => { minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
    // staff lines
    for (let l = 0; l <= 40; l += 10) g.push(`<line class="sl" x1="${f1(lx)}" x2="${f1(endX)}" y1="${l}" y2="${l}"/>`);
    // clef, on its line: the G line, the F line
    g.push(h === 'R' ? glyph('gClef', lx + 5, 30, 'clef') : glyph('fClef', lx + 5, 10, 'clef'));
    // key signature
    let kx = lx + 35;
    const kpos = ks.n < 0 ? FL_T : SH_T;
    for (let i = 0; i < Math.abs(ks.n); i++) {
      const st = kpos[i] - (h === 'L' ? 14 : 0);
      g.push(glyph(ks.n < 0 ? 'accidentalFlat' : 'accidentalSharp', kx, yS(st), 'clef ks'));
      kx += 9.5;
    }
    // time signature: at the line's start (kx) and after a bar line where the metre changes
    grp.forEach((bi, gi) => {
      if (!bi.tsig) return;
      const tx = gi ? barX[gi] + 4 + TSW / 2 : kx + 9 + (bi.B.num >= 10 ? 6 : 0);
      g.push(`<text class="tsg" x="${f1(tx)}" y="17">${bi.B.num}</text><text class="tsg" x="${f1(tx)}" y="37">${bi.B.den}</text>`);
    });
    // notes: groups by onset
    const off = handOff(h);
    const hn = named.filter((xn) => xn.n.h === h && grp.some((bi) => bi.ns.includes(xn)));
    const { groups, beamOf, trip, barOf } = voices(hn, grp, h);
    if (o.eye) spreadLetters(groups, u);
    const rows = { name: [], fing: [], mark: [] };
    const stems = [];
    const headAt = new Map(); // piece -> its head { x, y }: ties are drawn after every head is placed
    const ghT = (t) => (o.ghost && groups.some((G) => Math.abs(G.t - t) < EPS && G.ns.some((q) => o.ghost.has(q.k))) ? ' gh' : '');
    const eyeT = []; // o.eye (0.44.0): the note letters of the eye button, drawn hidden over the staff, shown while the eye is held
    groups.forEach((G, i) => {
      let vis = G.ns.filter(shown);
      const x0 = tX(G.t);
      const xc = x0 + G.dx, dir = G.dir, beam = beamOf.get(i), slash = o.lhChords && h === 'L';
      // the room of a line is that of all its notes, seen or not: from memory the staff stands still while they come out
      for (const q of slash ? [{ st: -6 }] : G.ns) { ext(yS(q.st) - 6); ext(yS(q.st) + 6); if (G.d < 4 - EPS) ext(yS(q.st) + (dir === 'u' ? -31 : 31) * (q === (dir === 'u' ? G.ns[G.ns.length - 1] : G.ns[0]) || slash ? 1 : 0)); }
      if (!vis.length) return;
      // song-book view: one slash on the middle line per hit of the left hand, the chord name above the staff
      if (slash) vis = [Object.assign({}, vis[0], { st: -6, acc: '' })];
      const hollow = G.d >= 2 - EPS, whole = G.whole, dotted = G.dotted;
      const goff = off || outWin(G.t); // 0.42.0: notes outside the beat window are drawn dimmed, like the other hand
      const now = o.curT != null && o.mode !== 'recall' && !goff && Math.abs(G.t - o.curT) < EPS; // the notes to play now
      const cls = (xn) => ['nt', h === 'R' ? 'r' : 'l', now ? 'cur' : '', o.ghost && o.ghost.has(xn.k) ? 'gh' : '', goff ? 'off' : '', o.past && o.past.has(xn.k) && !now ? 'past' : '', o.hint && o.hint.has(xn.k) && !(o.past && o.past.has(xn.k)) ? 'hint' : '', o.bad && o.bad.has(xn.k) ? 'bad' : '', o.marks && o.marks.get(xn.k) ? 'j-' + o.marks.get(xn.k) : ''].filter(Boolean).join(' ');
      // the ring of a wrong or missing key sits on its own head only, never on the whole chord; the group's class says there is one
      const badN = (xn) => !!(o.bad && o.bad.has(xn.k)), low = cls(vis[0]), gcls = vis.some(badN) && !badN(vis[0]) ? low + ' bad' : low;
      const parts = [];
      const heads = slash ? [{ xn: vis[0], x: xc, y: yS(-6) }] : G.heads.filter((q) => vis.includes(q.xn)).map((q) => ({ xn: q.xn, x: x0 + q.dx, y: yS(q.xn.st), q }));
      for (const hd of heads) {
        const { xn } = hd;
        headAt.set(xn, { x: hd.x, y: hd.y, dir });
        if (o.eye && !xn.tie && !slash) {
          const cl = `${goff ? ' off' : ''}${o.past && o.past.has(xn.k) && !now ? ' past' : ''}${now ? ' cur' : ''}`, nm = xn.letter + (xn.alt ? ACC_CH[xn.alt] : '');
          eyeT.push(`<text class="eyt${hd.q.left ? ' lf' : ''}${cl}" data-n="${nm}" x="${f1(x0 + hd.q.lx)}" y="${f1(hd.y + (hd.q.ly || 0) + letF(u) * 0.36)}">${nm}</text>`);
        }
        // ledger lines
        const led = [];
        if (h === 'R') { if (xn.st <= 0) for (let l = 0; l >= xn.st; l -= 2) led.push(l); if (xn.st >= 12) for (let l = 12; l <= xn.st; l += 2) led.push(l); }
        else { if (xn.st >= 0) for (let l = 0; l <= xn.st; l += 2) led.push(l); if (xn.st <= -12) for (let l = -12; l >= xn.st; l -= 2) led.push(l); }
        for (const l of led) parts.push(`<line class="sl led" x1="${f1(hd.x - 10)}" x2="${f1(hd.x + 10)}" y1="${yS(l)}" y2="${yS(l)}"/>`);
        if (xn.acc) parts.push(glyph(ACC_GL[xn.acc], x0 + G.accX, hd.y, 'acc na'));
        if (slash) parts.push(`<path class="nh sl2${vis.some(badN) ? ' bad' : ''}" d="M${hd.x - 7} ${hd.y + 6} L${hd.x - 2} ${hd.y - 6} L${hd.x + 7} ${hd.y - 6} L${hd.x + 2} ${hd.y + 6} Z"/>`);
        else if (whole) parts.push(glyph('noteheadWhole', hd.x - 8.4, hd.y, 'nh' + (badN(xn) ? ' bad' : '')));
        else if (hollow) parts.push(`<ellipse class="nh o${badN(xn) ? ' bad' : ''}" cx="${f1(hd.x)}" cy="${hd.y}" rx="5.3" ry="4" transform="rotate(-22 ${f1(hd.x)} ${hd.y})"/>`);
        else parts.push(glyph('noteheadBlack', hd.x - HW / 2, hd.y, 'nh' + (badN(xn) ? ' bad' : '')));
        // dot
        if (dotted) parts.push(`<circle class="nh dot" cx="${f1(hd.x + (whole ? 12.5 : 10))}" cy="${hd.y - (xn.st % 2 === 0 ? 5 : 0)}" r="1.7"/>`);
      }
      // stem
      const ys = heads.map((q) => q.y);
      let stemEnd = null;
      if (!whole) {
        const sx = dir === 'u' ? xc + 5.3 : xc - 5.3;
        const y0 = dir === 'u' ? Math.max(...ys) : Math.min(...ys);
        const yTip = dir === 'u' ? Math.min(...ys) - 31 : Math.max(...ys) + 31;
        stemEnd = { sx, y0, yTip };
        stems.push({ i, sx, y0, yTip, dir, beam });
      }
      // flag for a single eighth
      if (!beam && stemEnd && G.d < 0.5 + EPS && !whole) {
        const { sx, yTip } = stemEnd, fl = (y) => (dir === 'u' ? `<path class="flag" d="M${sx} ${y} c1,7 10,9 9,20 c3,-9 -4,-13 -9,-15 z"/>` : `<path class="flag" d="M${sx} ${y} c1,-7 10,-9 9,-20 c3,9 -4,13 -9,15 z"/>`);
        parts.push(fl(yTip));
        if (G.d < 0.5 - EPS && !trip(G)) parts.push(fl(yTip + (dir === 'u' ? 7 : -7))); // a sixteenth (or shorter): two flags
      }
      if (/\bhint\b/.test(gcls)) { const top = heads.reduce((a, q) => (q.y < a.y ? q : a), heads[0]); parts.push(`<text class="hl" x="${top.x + 11}" y="${top.y - 8}">${escS(vis.map((q) => o.label(q.n.m)).join(' '))}</text>`); }
      g.push(`<g class="${gcls}" data-t="${G.t}">${parts.join('')}</g>`);
      // rows: names / fingers / marks collected with x
      // names and fingers once per note: not again under a tied piece; two voices at one onset share one column
      const fresh = vis.filter((q) => !q.tie).map((q) => q.n);
      const addRow = (list, vals) => { if (!fresh.length) return; const same = list.find((q) => Math.abs(q.x - x0) < 0.5); if (same) { same.ns = same.ns.concat(fresh).sort((a, b) => b.m - a.m); same.t = same.ns.map(vals); } else { const ns2 = fresh.slice().sort((a, b) => b.m - a.m); list.push({ x: x0, at: G.t, ns: ns2, t: ns2.map(vals), cls: gcls }); } };
      addRow(rows.name, (n) => o.label(n.m));
      addRow(rows.fing, (n) => E.fOf(n) || ''); // the player's own finger first (0.37.0)
      const mk = vis.map((q) => o.marks && o.marks.get(q.k)).filter(Boolean);
      if (mk.length && !o.lane) { const was = rows.mark.find((q) => Math.abs(q.x - x0) < 0.5), j = mk.find((q) => q !== 'ok') || 'ok'; if (!was) rows.mark.push({ x: x0, j }); else if (j !== 'ok') was.j = j; }
    });
    // stems and beams (beams flat at the extreme tip of the run)
    const done = new Set();
    for (const s of stems) {
      if (s.beam && !done.has(s.beam)) {
        done.add(s.beam);
        const run = stems.filter((q) => q.beam === s.beam);
        const tip = s.dir === 'u' ? Math.min(...run.map((q) => q.yTip)) : Math.max(...run.map((q) => q.yTip));
        run.forEach((q) => { q.yTip = tip; });
        const a = run[0], z = run[run.length - 1];
        const cOf = (q) => ((g.find((e) => e.includes(`data-t="${groups[q.i].t}"`)) || '').match(/class="([^"]+)"/) || [])[1] || '';
        // the beam of a pair that is half played stays ink; from memory it comes out with its last note
        const c1 = cOf(a), same = run.every((q) => cOf(q) === c1), cl = o.ghost ? cOf(z) : same ? c1 : c1.replace(/\b(cur|past|hint)\b/g, '');
        g.push(`<path class="beam ${cl}" data-t="${groups[z.i].t}" d="M${a.sx - 0.7} ${tip} L${z.sx + 0.7} ${tip} L${z.sx + 0.7} ${tip + (s.dir === 'u' ? 5 : -5)} L${a.sx - 0.7} ${tip + (s.dir === 'u' ? 5 : -5)} Z"/>`);
      }
    }
    for (const s of stems) {
      const cl = (g.find((e) => e.includes(`data-t="${groups[s.i].t}"`)) || '').match(/class="([^"]+)"/);
      g.push(`<line class="stem ${cl ? cl[1] : ''}" data-t="${groups[s.i].t}" x1="${s.sx}" x2="${s.sx}" y1="${s.y0}" y2="${s.yTip}"/>`);
    }
    // the 3 of a triplet, past the stems' tips (stems of one triplet share it)
    const trips = new Map();
    for (const s of stems) {
      const G = groups[s.i];
      if (!trip(G)) continue;
      const bi = barOf(G.t), k = bi.b + ':' + Math.floor((G.t - bi.B.t) / (3 * G.d) + 0.02) + ':' + Math.round(G.d * 3);
      if (!trips.has(k)) trips.set(k, []);
      trips.get(k).push(s);
    }
    for (const run of trips.values()) {
      const up = run[0].dir === 'u', tip = up ? Math.min(...run.map((q) => q.yTip)) : Math.max(...run.map((q) => q.yTip)), y = up ? tip - 4 : tip + 14;
      g.push(`<text class="tup${ghT(groups[run[0].i].t)}" x="${(run[0].sx + run[run.length - 1].sx) / 2}" y="${y}">3</text>`);
      ext(y - 10); ext(y + 2);
    }
    // the second half of a tie whose note began on the line above: a short arc into the line's first column
    for (const [xn, hd] of headAt) {
      if (!xn.tie || Math.abs(xn.t - grp[0].B.t) > EPS) continue;
      const s1 = hd.dir === 'd' ? -1 : 1, yy = hd.y + s1 * 6;
      g.push(`<path class="tie ${h === 'R' ? 'r' : 'l'}${o.ghost && o.ghost.has(xn.k) ? ' gh' : ''}" d="M${hd.x - 22} ${yy} Q${hd.x - 15} ${yy + s1 * 6} ${hd.x - 8} ${yy}"/>`);
    }
    // ties: from a piece to the next piece of the same note (to the line's end when that one is on the next line)
    for (const [xn, hd] of headAt) {
      if (!xn.tieOut) continue;
      const nx = [...headAt.entries()].find(([q]) => q.k === xn.k && Math.abs(q.t - (xn.t + xn.d)) < EPS);
      const x1 = hd.x + 8, x2 = nx ? nx[1].x - 8 : endX - 2, s1 = hd.dir === 'd' ? -1 : 1; // the tie bends away from the stem
      const yy = hd.y + s1 * 6, cy = yy + s1 * 7;
      g.push(`<path class="tie ${h === 'R' ? 'r' : 'l'}${o.ghost && o.ghost.has(xn.k) ? ' gh' : ''}" d="M${x1} ${yy} Q${(x1 + x2) / 2} ${cy} ${x2} ${yy}"/>`);
    }
    // rests
    if ((o.show === 'all' && !o.ghost) || o.restsAlways) for (const bi of grp) for (const r of bi.rests.filter((q) => q.h === h)) {
      const rx = r.whole ? (tX(bi.B.t) + (bi === grp[grp.length - 1] ? endX : barX[grp.indexOf(bi) + 1]) ) / 2 - 6 : tX(r.t);
      const oc = off || outWin(r.t) ? ' off' : '';
      if ([3, 1.5].some((v) => Math.abs(r.d - v) < EPS) && !r.whole) g.push(`<circle class="rest${oc}" cx="${rx + 10}" cy="${r.d >= 2 ? 13 : 15}" r="1.9"/>`); // a dotted rest (compound bars)
      if (r.whole || r.d >= 4 - EPS) g.push(`<rect class="rest${oc}" x="${rx - 6}" y="10" width="13" height="5"/>`);
      else if (r.d >= 2 - EPS) g.push(`<rect class="rest${oc}" x="${rx - 6}" y="15" width="13" height="5"/>`);
      else if (r.d >= 1 - EPS) g.push(`<path class="rest q${oc}" d="M${rx - 2} 6 l6 7 l-5 6 l6 8 c-5,-2 -8,1 -4,6 c-7,-3 -6,-9 0,-8 l-7,-7 l5,-5 z"/>`);
      else g.push(`<g class="rest${oc}"><circle cx="${rx - 2}" cy="16" r="2.6"/><path d="M${rx - 2} 18 L${rx + 4} 15 L${rx - 1} 30" class="rst"/></g>`);
    }
    // wrong keys: red heads at the pitch played, in the column of their note. One list { t, m, h } so an after-run list can
    // use the same drawing; live = the key just played at the current step (o.wrong). A head as near as a second to a note of
    // the column stands left of it, on what he has played already: never on the next note, never past the end of the line
    // (0.108.0). The staff keeps its place: a wrong key is not part of the layout.
    const inGrp = (t) => t != null && grp.some((bi) => t >= bi.B.t - EPS && t < bi.B.t + bi.B.len - EPS);
    const wl = (o.wrongs || []).concat(o.wrong && o.curT != null ? [{ t: o.wrong.t != null ? o.wrong.t : o.curT, m: o.wrong.m, h: o.wrong.h }] : []);
    const reds = [], wy2 = [0, 0];
    for (const q of wl) if (q.h === h && inGrp(q.t)) wrongHead(q);
    function wrongHead(q) {
      const w = parseName(o.label(q.m)), wy = yS(w.st), led = [], bx = tX(q.t);
      const col = [...headAt].filter(([xn]) => Math.abs(xn.t - q.t) < EPS).map(([xn, hd]) => ({ x: hd.x, st: xn.st, acc: xn.acc })).concat(reds.filter((r) => Math.abs(r.t - q.t) < EPS));
      const near = col.filter((c) => Math.abs(c.st - w.st) <= 1), signs = col.some((c) => c.acc && Math.abs(c.st - w.st) <= 5);
      let wx = bx, side = false;
      for (let k = 0; k < 4 && near.some((c) => Math.abs(c.x - wx) < 12); k++) { side = true; wx = Math.min(...near.map((c) => c.x)) - 12.8 * (k + 1) - (signs ? 11.5 : 0); }
      reds.push({ t: q.t, x: wx, st: w.st, acc: w.alt });
      if (h === 'R') { if (w.st <= 0) for (let l = 0; l >= w.st; l -= 2) led.push(l); if (w.st >= 12) for (let l = 12; l <= w.st; l += 2) led.push(l); }
      else { if (w.st >= 0) for (let l = 0; l <= w.st; l += 2) led.push(l); if (w.st <= -12) for (let l = -12; l >= w.st; l -= 2) led.push(l); }
      const F = letF(u), low = !near.length || w.st <= near[0].st; // its letter: beside it like every letter, or under / over it when the note itself stands there
      const at = side ? `class="wl m" x="${f1(wx - (w.alt ? 4 : 0))}" y="${f1(low ? wy + 6.5 + F * 0.75 : wy - 7.5)}"` : `class="wl" x="${f1(wx + 7.3)}" y="${f1(wy + F * 0.36)}"`;
      over.push(`<g class="wrg${q.sel ? ' sel' : ''}">${led.map((l) => `<line class="sl led" x1="${f1(wx - 10)}" x2="${f1(wx + 10)}" y1="${yS(l)}" y2="${yS(l)}"/>`).join('')}${w.alt ? glyph(ACC_GL[ACC_CH[w.alt]], wx - 17.4 - (!side && signs ? 11.5 : 0), wy, 'acc na') : ''}${glyph('noteheadBlack', wx - HW / 2, wy, 'nh')}<text ${at}>${w.letter + (w.alt ? ACC_CH[w.alt] : '')}</text></g>`);
      wy2[0] = Math.min(wy2[0], wy - 18); wy2[1] = Math.max(wy2[1], wy + 18);
    }
    blocks[h] = { g, over, minY, maxY, rows, eye: eyeT, wy2 };
  }
  // ---------- vertical placement ----------
  const R = blocks.R, L = blocks.L;
  const hasChords = o.chords && o.chords.length;
  const cnt = (list) => Math.max(1, ...list.map((q) => q.t.filter((v) => v !== '' && v != null).length));
  const rh = (list) => 10 * cnt(list) + 3, fh = (list) => rowH * cnt(list) + 3;
  const px12 = 12 * u;
  // the first row: bar numbers, with the first line of fingers; chord names get a row of their own
  // the arcs over the bar lines stand above everything else, in a row of their own
  const inLine = (t) => t >= grp[0].B.t - EPS && t < grp[grp.length - 1].B.t + grp[grp.length - 1].B.len - EPS;
  const arcs = (o.arcs || []).filter((a) => inLine(a.to) || inLine(a.from)), arcY = 31 * u;
  let y = 4 * u + px12 + (o.arcs && o.arcs.length ? ARC_H * u : 0);
  const chRow = hasChords && !o.lhChords && ((o.show === 'all' && !o.ghost) || o.chordsAlways);
  const topRow = y;
  const fingR = o.fingers && R.rows.fing.some((q) => q.t.some(Boolean));
  if (fingR) y += (chRow ? rowH : 0) + rowH * Math.max(chRow ? 0 : 1, cnt(R.rows.fing) - 1);
  const fingRy = fingR ? y : null;
  let TT = y + 5 * u - R.minY;
  const markRm = R.rows.mark.length ? 15 : 0, nameRm = o.names && R.rows.name.length ? rh(R.rows.name) : 0;
  let gap = Math.max(26, R.maxY - 40 + 4 + nameRm + markRm - L.minY + (o.lhChords ? 12 + px12 : 2));
  const nameLm = o.names && !o.lhChords && L.rows.name.length ? rh(L.rows.name) : 0, markLm = L.rows.mark.length ? 15 : 0;
  const fingL = o.fingers && !o.lhChords && L.rows.fing.some((q) => q.t.some(Boolean));
  const foot = L.maxY + 4 + nameLm + markLm + (fingL ? fh(L.rows.fing) + 2 * u : 0) + 4 + (o.beats ? BEAT_H : 0) + (o.ribbon ? RIB_H : 0) + (o.lane ? (o.laneLow ? LANE_LOW : LANE_H) * u : 0) + (o.pedal ? PED_H : 0);
  let Ht = TT + 40 + gap + foot;
  if (boxH > Ht) gap += Math.min(22, (boxH - Ht) * 0.45); // room to spare: the staves stand a little apart
  const nameRy = nameRm ? TT + R.maxY + 13 : null, markRy = markRm ? TT + R.maxY + 14 + nameRm : null;
  const BT = TT + 40 + gap;
  let yz = BT + L.maxY + 4;
  const nameLy = nameLm ? yz + 9 : null;
  yz += nameLm;
  const markLy = markLm ? yz + 10 : null;
  yz += markLm;
  const fingLy = fingL ? yz + fs * 0.8 + 2 * u : null;
  if (fingL) yz += fh(L.rows.fing) + 2 * u;
  Ht = BT + foot;
  if (probe) return { box: { h: Ht } };
  // the line stands in the middle of its box by its staves and fingers: an arc row over it or a line of results under it that
  // comes later uses the empty room and does not move the notes; padB = px kept free under it (the words of a Flow result)
  const VH = Math.max(Ht, boxH || 0), arcRm = o.arcs && o.arcs.length ? ARC_H * u : 0, resRm = o.ribbon ? RIB_H : 0;
  const pad = Math.max(0, Math.min((o.padB || 0) * u, VH - Ht)), off = Math.max(0, Math.min(VH - Ht, (VH - pad - (Ht - arcRm - resRm)) / 2 - arcRm));
  const wUp = Math.max(0, -off - TT - R.wy2[0], -off - BT - L.wy2[0]), wDn = Math.max(0, TT + R.wy2[1] - (VH - off), BT + L.wy2[1] - (VH - off)); // a wrong key far off the staff is still seen
  const out = [`<svg class="staff song" viewBox="0 ${f1(-off - wUp)} ${Math.ceil(W)} ${Math.ceil(VH + wUp + wDn)}" style="width:${Math.round((W / Wu) * 100)}%;--u:${u.toFixed(4)}px;--fs:${fs.toFixed(2)}px;--lf:${letF(u).toFixed(2)}px" data-sys="${si}" role="img" aria-label="Bars ${grp[0].b + 1} to ${grp[grp.length - 1].b + 1}, grand staff">`];
  // the notes to play now: a narrow copper column
  const colY = topRow - px12, colH = yz - colY, colOf = (t) => ({ x: tX(t) - 11, w: 22 });
  if (o.curT != null && o.mode !== 'recall') {
    const inSys = grp.some((bi) => o.curT >= bi.B.t - EPS && o.curT < bi.B.t + bi.B.len - EPS);
    if (inSys) out.push(`<rect class="col" x="${f1(colOf(o.curT).x)}" y="${f1(colY)}" width="22" height="${f1(colH)}" rx="${f1(8 * u)}"/>`);
  }
  // the Flow cursor (F3): the same column, moved by the app without redrawing the staff (colAt)
  if (o.cursor) out.push(`<rect class="col fcur" x="0" y="${f1(colY)}" width="22" height="${f1(colH)}" rx="${f1(8 * u)}" visibility="hidden"/>`);
  out.push(`<line class="sl" x1="${f1(lx)}" x2="${f1(lx)}" y1="${f1(TT)}" y2="${f1(BT + 40)}"/>`);
  // names of the lines he learned first: G4, F3 and middle C, left of the staff
  if (o.guides) {
    const c1 = TT + 50, c2 = BT - 10, gd = [[TT + 30, 'G4'], [c1, 'C4'], [BT + 10, 'F3'], ...(c2 - c1 > 12 * u ? [[c2, 'C4']] : [])];
    for (const [yy, t] of gd) out.push(`<text class="gdt" x="${f1(lx - 5 * u)}" y="${f1(yy + 4 * u)}">${t}</text>`);
  }
  // bar lines through both staves, bar numbers, chord names
  grp.forEach((bi, i) => {
    const bx = barX[i + 1];
    out.push(`<line class="sl bl" x1="${f1(bx)}" x2="${f1(bx)}" y1="${f1(TT)}" y2="${f1(BT + 40)}"/>`);
    out.push(`<text class="bno${o.hlBar === bi.b ? ' on' : ''}" x="${f1(barX[i] - (u > 0.9 ? 3 * u : 0))}" y="${f1(topRow)}">${bi.b + 1}</text>`);
  });
  if (chRow) {
    let prev = null;
    for (const c of o.chords) {
      const bi = grp.find((q) => c.t >= q.B.t - EPS && c.t < q.B.t + q.B.len - EPS);
      if (!bi) { prev = c.c; continue; }
      const atBar = Math.abs(c.t - bi.B.t) < EPS;
      if (c.c !== prev || atBar) out.push(`<text class="chn2" x="${f1(tX(c.t) - 4)}" y="${topRow}">${escS(c.c)}</text>`);
      prev = c.c;
    }
  }
  out.push(`<g transform="translate(0 ${TT})">${R.g.join('')}${R.over.join('')}</g><g transform="translate(0 ${BT})">${L.g.join('')}${L.over.join('')}</g>`);
  if (o.eye) out.push(`<g class="eyl" pointer-events="none"><g transform="translate(0 ${TT})">${R.eye.join('')}</g><g transform="translate(0 ${BT})">${L.eye.join('')}</g></g>`);
  const rowTxt = (list, y0, kind, up) => list.map((q) => {
    const t = q.t.filter((v) => v !== '' && v != null);
    if (!t.length) return '';
    return `<text class="${kind} ${q.cls}" x="${q.x}" y="${up ? y0 - (t.length - 1) * 10 : y0}">${t.map((v, i) => `<tspan x="${q.x}" dy="${i ? 10 : 0}">${escS(v)}</tspan>`).join('')}</text>`;
  }).join('');
  // fingers: one tspan per note; the player's own finger is tinted (mine), the column being edited is marked (sel)
  const fgTxt = (list, y0, up) => list.map((q) => {
    const ns = q.ns.filter((n) => E.fOf(n));
    if (!ns.length) return '';
    return `<text class="fgr ${q.cls}" data-t="${q.at}" x="${q.x}" y="${f1(up ? y0 - (ns.length - 1) * rowH : y0)}">${ns.map((n, i) => `<tspan x="${q.x}" dy="${i ? f1(rowH) : 0}"${n.pf || (o.fsel && o.fsel.has(n)) ? ` class="${[n.pf ? 'mine' : '', o.fsel && o.fsel.has(n) ? 'sel' : ''].filter(Boolean).join(' ')}"` : ''}>${E.fOf(n)}</tspan>`).join('')}</text>`;
  }).join('');
  if (fingRy) out.push(fgTxt(R.rows.fing, fingRy, true));
  if (nameRy) out.push(rowTxt(R.rows.name, nameRy, 'nml'));
  if (nameLy) out.push(rowTxt(L.rows.name, nameLy, 'nml'));
  if (fingLy) out.push(fgTxt(L.rows.fing, fingLy, false));
  // tap targets (o.fedit, Learn on the staff): one clear column per onset and hand, over its finger numbers and its
  // heads; the app opens the finger picker for the notes of that column (taps[h][i])
  const taps = { R: [], L: [] };
  if (o.fedit) {
    const col = (list, h, y0, y1) => list.forEach((q, i) => {
      if (!q.ns.length) return;
      const xs = list.map((z) => z.x), prev = i ? xs[i - 1] : -1e9, next = i < xs.length - 1 ? xs[i + 1] : 1e9;
      const a = Math.max(q.x - 13, (q.x + prev) / 2), z = Math.min(q.x + 13, (q.x + next) / 2);
      taps[h].push(q.ns);
      const on = o.fsel && q.ns.some((n) => o.fsel.has(n));
      out.push(`<rect class="ftap${on ? ' on' : ''}" data-act="sg" data-x="fing" data-v="${si}:${h}:${taps[h].length - 1}" x="${a}" y="${y0}" width="${Math.max(6, z - a)}" height="${y1 - y0}" rx="6"><title>Change the finger</title></rect>`);
    });
    if (fingR) col(R.rows.fing, 'R', fingRy - fh(R.rows.fing) + 2, TT + R.maxY);
    if (fingL) col(L.rows.fing, 'L', BT + L.minY, fingLy + 4);
  }
  const mkRow = (list, y0) => list.map((q) => `<text class="mk ${q.j}" x="${q.x}" y="${y0}">${MARK[q.j]}</text>`).join('');
  if (markRy) out.push(mkRow(R.rows.mark, markRy));
  if (markLy) out.push(mkRow(L.rows.mark, markLy));
  if (o.lhChords && hasChords) {
    // chord names above the bass staff for the song-book view
    let prev = null;
    for (const c of o.chords) {
      const bi = grp.find((q) => c.t >= q.B.t - EPS && c.t < q.B.t + q.B.len - EPS);
      if (!bi) continue;
      if (c.c !== prev || Math.abs(c.t - bi.B.t) < EPS) out.push(`<text class="chl" x="${tX(c.t) - 6}" y="${BT - 8}">${escS(c.c)}</text>`);
      prev = c.c;
    }
  }
  // playhead
  // playhead (Rhythm line, Listen): hidden here, moved by the app every frame without redrawing the staff (xAt)
 // The Flow result's line: one piece per move, from the note it leaves to the note it reaches, on the x of their heads;
  // a move over a line break stands before the note on the new line
  // the count under the notes: 1 2 3, and "and" where a note stands between two beats
  if (o.beats) {
    const a = grp[0].B.t, z = grp[grp.length - 1].B.t + grp[grp.length - 1].B.len;
    for (const q of o.beats) if (q.t >= a - EPS && q.t < z - EPS) out.push(`<text class="bt${q.part ? ' sub' : ''}" data-t="${Math.round(q.t * 48)}" x="${tX(q.t)}" y="${yz + 14}">${q.text}</text>`);
  }
  if (o.ribbon) {
    const hitH = Math.max(42, 46 * u), y = yz + 4 + (o.beats ? BEAT_H : 0), a = grp[0].B.t, z = grp[grp.length - 1].B.t + grp[grp.length - 1].B.len;
    for (const q of o.ribbon) {
      if (q.to < a - EPS || q.to >= z - EPS) continue;
      const x1 = tX(q.to) - HEAD_L - 4, x0 = q.from >= a - EPS ? Math.min(tX(q.from) - HEAD_L, x1 - 6) : Math.max(lx + 2, x1 - 30);
      // the colour of a note and the arc over the bar line say most of it; in words only what they cannot: a little late or
      // early, and a wait inside a bar (q.arc = the arc over the bar line says this one)
      const red = q.kind === 'pause' || q.kind === 'stop', mid = (x0 + x1) / 2;
      const tail = q.label && !q.arc ? `<text class="rbt" x="${red ? mid : x1 + HEAD_L + 4}" y="${y + 14 * u}">${escS(q.label)}</text>` : '';
      out.push(`<g class="rib k-${q.kind}" data-i="${q.i}"><rect class="rb" x="${x0}" y="${y + (red ? 0 : 3)}" width="${x1 - x0}" height="${red ? 12 : 6}" rx="3"/>${tail}<rect class="rbhit" data-act="flow" data-v="gap:${q.i}" x="${x0 - 2}" y="${f1(y + 18 - hitH)}" width="${Math.max(24, x1 - x0 + 4)}" height="${f1(hitH)}"><title>Timing of this move</title></rect></g>`);
    }
  }
  for (const a of arcs) out.push(arcSvg(a, { tX, lx, endX, u, y: arcY, inLine }));
  if (o.lane) out.push(laneSvg(o.lane, { tX, grp, barX, u, y: yz + 4 * u, low: o.laneLow }));
  if (o.pedal) out.push(o.pedal({ lx, endX, yP: yz + 4 + (o.beats ? BEAT_H : 0) + (o.ribbon ? RIB_H : 0) + (o.lane ? (o.laneLow ? LANE_LOW : LANE_H) * u : 0), barX, first: grp[0].b, last: grp[grp.length - 1].b, tFrom: grp[0].B.t, tTo: grp[grp.length - 1].B.t + grp[grp.length - 1].B.len, x: tX }));
  if (o.ph) out.push(`<line class="ph" x1="0" x2="0" y1="${TT - 14}" y2="${BT + 54}" visibility="hidden"/>`);
  out.push('</svg>');
  const colAt = colOf;
  const tFrom = grp[0].B.t, tTo = grp[grp.length - 1].B.t + grp[grp.length - 1].B.len;
  return { html: out.join(''), taps, first: grp[0].b, last: grp[grp.length - 1].b, tFrom, tTo, xAt: (t) => tX(Math.max(tFrom, Math.min(t, tTo - EPS))) - 8, colAt, box: { barX: barX.slice(), top: topRow, arc: arcs.length ? arcY : null, mid: (TT + 40 + BT) / 2, bottom: yz, w: W, h: Ht } };
}

// "How to read" sheet (staff view only): two staves two hands; where octave 4 is (G4 / F3 / C4 and a keyboard, mounted
// by the app into #hkb); one step = next white key; flats at the start; note lengths.
export const HOWTO_KEYS = { lo: 48, hi: 83, states: { 53: 'lh', 60: 'tgt', 67: 'rh', 70: 'rh' }, labels: { 53: 'F3', 60: 'C4', 67: 'G4', 70: 'B♭4' } };
export function howToHtml() {
  const mk = (rh, lh, o = {}) => {
    const s = E.makeSong({ id: 'howto', title: 'How to read', keyName: o.key || 'C major', flats: !!o.flats, bpm: 100, sig: o.sig || [4, 4], rh, lh });
    const bs = E.bars(s);
    return songStaff({ song: s, bars: bs, label: (m) => E.songLabel(s, m), from: 0, to: bs.length, hands: 'B', widthPx: 300, names: o.names !== false, fingers: false, guides: o.guides !== false, chords: [], show: 'all', past: new Set(), mode: 'learn' }).systems.map((q) => q.html).join('');
  };
  return `<div class="sh-top"><div class="h2">How to read the staff</div><button class="ib" data-act="sheet" data-v="" aria-label="Close">${ICON.x}</button></div>
  <div class="howto">
   <div class="hw"><p class="cap">Two staves, two hands</p><div class="meta">Top staff = <b>right hand</b>, bottom staff = <b>left hand</b>. Notes one above the other are played together.</div></div>
   <div class="hw"><p class="cap">Where octave 4 is</p>${mk('C4:1 G4:1 Bb4:1 C5:1', 'F3:2 C3:2', { flats: true })}<div class="hkb kb" id="hkb"></div><div class="meta">Three landmarks, shown by <b>Guides</b>: the treble clef curls around the <b>G4</b> line; the two dots of the bass clef sit around the <b>F3</b> line; <b>middle C (C4)</b> is the short line just under the top staff and just above the bottom one. The middle line of the top staff is B4, so Shchedryk's B♭4 sits right there: octave 4.</div></div>
   <div class="hw"><p class="cap">Up one step = next white key</p>${mk('C4:1 D4:1 E4:1 G4:1', 'r:4', { guides: false })}<div class="meta">Line, space, line: each step up is the next white key up. Line to the next line skips one key (C to E, E to G). So the distance on the staff is the distance for your finger.</div></div>
   <div class="hw"><p class="cap">Flats at the start</p>${mk('Bb4:1 A4:.5 Bb4:.5 G4:1 Eb5:1', 'G3:2 Eb3:2', { key: 'G minor', flats: true, guides: false })}<div class="meta">♭ on the B line and on the E space right after the clef: in this piece every B and E is flat (B♭, E♭), you play the black key. A ♭ ♯ or ♮ right before a note changes it until the end of the bar.</div></div>
   <div class="hw"><p class="cap">How long</p>${mk('G4:1 G4:.5 G4:.5 G4:2 | G4:3 G4:1', 'r:4 | r:4', { guides: false, names: false })}<div class="meta">Filled with a stem: 1 beat. Two joined by a beam: half a beat each. Hollow: 2 beats. A dot adds half: hollow with a dot = 3 beats, a whole bar in 3/4.</div></div>
  </div>`;
}
