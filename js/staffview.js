// Songs on the staff (0.26.0, mockup approved by Viktor 2026-12-11 "Строить, по умолчанию Staff"): a grand staff per
// system, right hand on the treble staff, left hand on the bass staff, ALWAYS, in the timeline's hand colours. Same units
// and drawing as Read notes (views.js staff()): 5 units per step, noteheads rx 7.2 ry 5.2 rotated -20, the same clef
// paths. Pure string builder, no DOM. Ported from the mockup's engraver (piano-staff/src/staff.js); notes are matched by
// object identity (the app's song notes), not by key strings.
import * as E from './engine/index.js';
const EPS = 1 / 48;
const KEYSIG = { 'C major': 0, 'A minor': 0, 'G major': 1, 'E minor': 1, 'D major': 2, 'B minor': 2, 'A major': 3, 'F♯ minor': 3, 'E major': 4, 'C♯ minor': 4, 'B major': 5, 'G♯ minor': 5, 'F♯ major': 6, 'D♯ minor': 6, 'F major': -1, 'D minor': -1, 'B♭ major': -2, 'G minor': -2, 'E♭ major': -3, 'C minor': -3, 'A♭ major': -4, 'F minor': -4, 'D♭ major': -5, 'B♭ minor': -5, 'G♭ major': -6, 'E♭ minor': -6 };
const FL_ORD = 'BEADGCF', SH_ORD = 'FCGDAEB';
const FL_T = [6, 9, 5, 8, 4, 7, 3], SH_T = [10, 7, 11, 8, 5, 9, 6];
const LET = 'CDEFGAB';
const ACC_CH = { '-1': '♭', 1: '♯', 0: '♮' };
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
function onsetW(d) { return 11 + 15 * Math.sqrt(Math.max(0.25, d)); }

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
//      fitH, rows (play frame: the stage height in px and its rows; a range that fits them is drawn big enough to fill it) }
// Returns { systems: [{ html, first, last, tFrom, tTo, xAt(t) }], bps, scale }; xAt gives the playhead x in the svg.
const PED_H = 44; // the optional pedal line under a system (pedalview.js PED_H)
const BEAT_H = 16; // the counted beats under a system (Guided Flow)
const RIB_H = 34, HEAD_L = 7; // the Flow result's line under a system; a note head's half width
const FIT = new Map(); // play frame: range + size -> the scale that fills the stage (0 = the usual one)
export function songStaff(o) {
  const song = o.song, bs = o.bars, ks = keyAlts(song.keyName);
  let scale = o.widthPx < 600 ? 1.1 : o.widthPx < 1100 ? 1.28 : 1.4;
  const sig = song.sigs[0];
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
      return { t, w: onsetW(d), pre: acc ? 9 : 0 };
    });
    // the time signature (0.63.0): at the piece's start, where the metre changes, and at the start of the range of a piece
    // with more than one metre (Nuvole Bianche: 4/4 and 12/8)
    const tsig = b === 0 || (b > 0 && meterOf(bs[b - 1]) !== meterOf(B)) || (b === o.from && multi);
    const nat = 10 + slots.reduce((a, s) => a + s.w + s.pre, 0) + 4;
    barInfo.push({ b, B, ns, rests, slots, nat, tsig });
  }
  const kn = Math.abs(ks.n);
  const head = (first) => (o.guides ? 22 : 4) + 40 + kn * 8 + (first ? 20 : 0) + 4;
  const fitsW0 = (grp) => head(grp[0].tsig) + grp.reduce((a, x, i) => a + x.nat + (i && x.tsig ? TSW : 0), 0);
  // wide screens: a bigger staff, up to 8 bars on a line
  if (o.widthPx >= 1100) { const nat8 = fitsW0(barInfo.slice(0, 8).map((x, i) => (i ? x : { ...x, tsig: true }))); scale = Math.max(1.4, Math.min(2, o.widthPx / (nat8 * 1.25))); }
  // bars per line: the largest of n, 8, 4, 2, 1 that fits most lines; a line that does not fit is split
  const nb = barInfo.length;
  const group = (Wu, mb = 8) => { // mb: at most this many bars on a line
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
  const draw = (L) => L.systems.map((grp, si) => drawSystem(o, grp, ks, head(grp[0].tsig), L.Wu, sig, L.bps, si, named));
  let lay = group(Math.max(200, Math.floor(o.widthPx / scale)));
  // Play frame (0.70.4, Viktor 2026-12-20 "Это что нахуй за поле серое снизу?"): a short range on one line left half of the
  // stage empty. When the whole range fits in the frame's rows (o.rows lines in o.fitH px), the staff is made as big as the
  // stage allows and fills its height: a bigger line, or the range on two lines. Cached per range and size (not per note).
  if (o.fitH > 80 && lay.systems.length <= (o.rows || 2)) {
    const ck = [song.id, o.from, o.to, o.hands, o.widthPx, o.fitH, o.rows, o.guides, o.fingers, o.lhChords, !!o.chords, o.mode, !!o.ribbon, !!o.beats, !!o.pedal].join('|');
    let fs = FIT.get(ck);
    if (fs == null) {
      const rows = o.rows || 2, htOf = (sys) => Math.max(...sys.map((q) => +((q.html.match(/viewBox="0 0 [\d.]+ ([\d.]+)"/) || [])[1] || 1)));
      const best = new Map(); // lines -> the biggest scale that lays the range on that many lines
      for (let s2 = 2.4; s2 >= scale - 1e-6; s2 -= 0.1) { const L = group(Math.max(200, Math.floor(o.widthPx / s2))); const n = L.systems.length; if (n <= rows && !best.has(n)) best.set(n, s2); }
      let pick = null;
      for (const [n, s2] of best) {
        const ht = htOf(draw(group(Math.max(200, Math.floor(o.widthPx / s2))))), e = Math.min(s2, o.fitH / (n * ht)), fill = (n * ht * e) / o.fitH;
        const c = { s: e, fill, ok: fill >= 0.8, n };
        if (!pick || (c.ok && (!pick.ok || c.s > pick.s)) || (!c.ok && !pick.ok && c.fill > pick.fill)) pick = c;
      }
      // the scale the height allows could lay the bars on fewer lines: keep the measured count (at most nb / n bars a line)
      fs = pick && pick.s > scale ? { s: pick.s, mb: Math.ceil(nb / pick.n) } : 0;
      if (FIT.size > 200) FIT.clear();
      FIT.set(ck, fs);
    }
    if (fs) { scale = fs.s; lay = group(Math.max(200, Math.floor(o.widthPx / scale)), fs.mb); }
  }
  return { systems: draw(lay), bps: lay.bps, scale };
}

function drawSystem(o, grp, ks, H, Wu, sig, bps, si, named) {
  const outWin = (t) => !!o.win && (t < o.win[0] - 1e-6 || t >= o.win[1] - 1e-6); // 0.42.0: outside the beat window
  const natSum = grp.reduce((a, x, i) => a + x.nat + (i && x.tsig ? TSW : 0), 0);
  const slotSum = grp.reduce((a, x) => a + x.slots.reduce((q, s) => q + s.w, 0), 0);
  let f = 1 + Math.max(0, Wu - H - natSum) / slotSum;
  const short = grp.length < bps && grp[grp.length - 1].b === o.to - 1;
  if (short) f = Math.min(f, 1.5);
  const W = short ? Math.min(Wu, H + natSum + slotSum * (f - 1)) : Math.max(Wu, H + natSum);
  // x of every onset
  let x = H;
  const X = new Map(), barX = [];
  for (const [gi, bi] of grp.entries()) {
    barX.push(x);
    x += 10 + (gi && bi.tsig ? TSW : 0);
    for (const s of bi.slots) { x += s.pre; X.set(Math.round(s.t * 48), x + 6); x += s.w * f; }
    x += 4;
  }
  barX.push(x);
  const endX = x;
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
    const mid = h === 'R' ? 6 : -6;
    const g = [], over = [];
    let minY = 0, maxY = 40;
    const ext = (y) => { minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
    // staff lines
    for (let l = 0; l <= 40; l += 10) g.push(`<line class="sl" x1="${o.guides ? 22 : 4}" x2="${endX}" y1="${l}" y2="${l}"/>`);
    // guides: G4 / F3 line brighter, C4 ledger stub
    const gx = o.guides ? 22 : 4;
    if (o.guides) {
      const ly = h === 'R' ? yS(4) : yS(-4), lt = h === 'R' ? 'G4' : 'F3', cy = h === 'R' ? yS(0) : yS(0);
      g.push(`<line class="gdl" x1="${gx}" x2="${gx + 44}" y1="${ly}" y2="${ly}"/><text class="gdt" x="${gx - 3}" y="${ly + 3.5}">${lt}</text>`);
      g.push(`<line class="gdc" x1="${gx + 4}" x2="${gx + 22}" y1="${cy}" y2="${cy}"/><text class="gdt c4" x="${gx - 3}" y="${cy + 3.5}">C4</text>`);
      ext(cy + 4); ext(cy - 4);
    }
    // clef
    const cx = gx + 8;
    if (h === 'R') g.push(`<path class="clef" transform="translate(${cx},0)" d="M9,54 C5,58 12,63 14,56 L10,-6 C9,-15 17,-17 17,-6 C17,5 2,13 2,27 C2,38 11,43 16,40 C23,36 21,26 14,25 C8,24 5,31 10,35"/>`);
    else g.push(`<path class="clef" transform="translate(${cx},0)" d="M5,12 C4,4 15,1 19,9 C23,19 12,29 3,35"/><circle class="cd" cx="${cx + 5.5}" cy="12" r="2.8"/><circle class="cd" cx="${cx + 28}" cy="5" r="2.2"/><circle class="cd" cx="${cx + 28}" cy="15" r="2.2"/>`);
    if (h === 'R') { ext(-17); ext(63); } else { ext(-1); ext(36); }
    // key signature
    let kx = cx + 33;
    const kpos = ks.n < 0 ? FL_T : SH_T;
    for (let i = 0; i < Math.abs(ks.n); i++) {
      const st = kpos[i] - (h === 'L' ? 14 : 0);
      g.push(`<text class="acc ks" x="${kx}" y="${yS(st) + (ks.n < 0 ? 4 : 5)}">${ks.n < 0 ? '♭' : '♯'}</text>`);
      kx += 8;
    }
    // time signature: at the line's start (kx) and after a bar line where the metre changes
    grp.forEach((bi, gi) => {
      if (!bi.tsig) return;
      const tx = gi ? barX[gi] + 4 + TSW / 2 : kx + 8;
      g.push(`<text class="tsg" x="${tx}" y="17">${bi.B.num}</text><text class="tsg" x="${tx}" y="37">${bi.B.den}</text>`);
    });
    // notes: groups by onset
    const off = handOff(h);
    const hn = named.filter((xn) => xn.n.h === h && grp.some((bi) => bi.ns.includes(xn)));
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
    const rows = { name: [], fing: [], mark: [] };
    const stems = [];
    const headAt = new Map(); // piece -> its head { x, y }: ties are drawn after every head is placed
    const ghT = (t) => (o.ghost && groups.some((G) => Math.abs(G.t - t) < EPS && G.ns.some((q) => o.ghost.has(q.k))) ? ' gh' : '');
    const eyeT = []; // o.eye (0.44.0): the note letters of the eye button, drawn hidden over the staff, shown while the eye is held
    groups.forEach((G, i) => {
      let vis = G.ns.filter(shown);
      const x0 = tX(G.t);
      // a held note a second away from a moving note of the same onset sits right of it (Shchedryk bar 29: G3 under F3)
      const twin = G.v2 && groups.find((Q) => Q !== G && !Q.v2 && Math.abs(Q.t - G.t) < EPS);
      const xc = x0 + (twin && G.ns.some((a) => twin.ns.some((b) => Math.abs(a.st - b.st) <= 1)) ? 13 : 0);
      if (!vis.length) return;
      // song-book view: one slash on the middle line per hit of the left hand, the chord name above the staff
      if (o.lhChords && h === 'L') vis = [Object.assign({}, vis[0], { st: -6, acc: '' })];
      const beam = beamOf.get(i), dir = G.v2 ? 'd' : G.v1 ? 'u' : beam ? dirOf(beam) : dirOf([i]);
      const hollow = G.d >= 2 - EPS, whole = G.d >= 4 - EPS;
      const goff = off || outWin(G.t); // 0.42.0: notes outside the beat window are drawn dimmed, like the other hand
      const cls = (xn) => ['nt', h === 'R' ? 'r' : 'l', o.ghost && o.ghost.has(xn.k) ? 'gh' : '', goff ? 'off' : '', o.past && o.past.has(xn.k) ? 'past' : '', o.hint && o.hint.has(xn.k) && !(o.past && o.past.has(xn.k)) ? 'hint' : '', o.bad && o.bad.has(xn.k) ? 'bad' : '', o.marks && o.marks.get(xn.k) ? 'j-' + o.marks.get(xn.k) : ''].filter(Boolean).join(' ');
      // the ring of a wrong or missing key sits on its own head only, never on the whole chord; the group's class says there is one
      const badN = (xn) => !!(o.bad && o.bad.has(xn.k)), low = cls(vis[0]), gcls = vis.some(badN) && !badN(vis[0]) ? low + ' bad' : low;
      const parts = [];
      // heads with seconds offset
      let prevSt = null, prevShift = false;
      const heads = (dir === 'u' ? vis : [...vis].reverse()).map((xn) => {
        let sh = 0;
        if (prevSt != null && Math.abs(xn.st - prevSt) === 1 && !prevShift) sh = dir === 'u' ? 10.5 : -10.5;
        prevShift = !!sh; prevSt = xn.st;
        return { xn, x: xc + sh, y: yS(xn.st) };
      });
      for (const hd of heads) {
        const { xn } = hd;
        headAt.set(xn, { x: hd.x, y: hd.y, dir });
        // beside its head, on the side the stem is not; never part of the layout (no row, no height): the staff does not move
        if (o.eye && !xn.tie && !(o.lhChords && h === 'L')) eyeT.push(`<text class="eyt ${h === 'R' ? 'r' : 'l'}" x="${hd.x + 10 + (hd.x - xc > 1 ? 11 : 0) + ([6, 3, 1.5, 0.75].some((v) => Math.abs(G.d - v) < EPS) ? 8 : 0)}" y="${hd.y + 3.5}">${escS(o.label(xn.n.m))}</text>`);
        // ledger lines
        const led = [];
        if (h === 'R') { if (xn.st <= 0) for (let l = 0; l >= xn.st; l -= 2) led.push(l); if (xn.st >= 12) for (let l = 12; l <= xn.st; l += 2) led.push(l); }
        else { if (xn.st >= 0) for (let l = 0; l <= xn.st; l += 2) led.push(l); if (xn.st <= -12) for (let l = -12; l >= xn.st; l -= 2) led.push(l); }
        for (const l of led) parts.push(`<line class="sl led" x1="${hd.x - 11}" x2="${hd.x + 11}" y1="${yS(l)}" y2="${yS(l)}"/>`);
        if (xn.acc) parts.push(`<text class="acc na" x="${xc - 17}" y="${hd.y + (xn.acc === '♭' ? 4 : 5)}">${xn.acc}</text>`);
        if (o.lhChords && h === 'L') parts.push(`<path class="nh sl2${vis.some(badN) ? ' bad' : ''}" d="M${hd.x - 7} ${hd.y + 6} L${hd.x - 2} ${hd.y - 6} L${hd.x + 7} ${hd.y - 6} L${hd.x + 2} ${hd.y + 6} Z"/>`);
        else parts.push(`<ellipse class="nh${hollow ? ' o' : ''}${badN(xn) ? ' bad' : ''}" cx="${hd.x}" cy="${hd.y}" rx="7.2" ry="5.2" transform="rotate(-20 ${hd.x} ${hd.y})"/>`);
        // dot
        if ([6, 3, 1.5, 0.75].some((v) => Math.abs(G.d - v) < EPS)) parts.push(`<circle class="nh" cx="${hd.x + 12}" cy="${hd.y - (xn.st % 2 === 0 ? 5 : 0)}" r="1.9"/>`);
        ext(hd.y - 7); ext(hd.y + 7);
      }
      // stem
      const ys = heads.map((q) => q.y);
      let stemEnd = null;
      if (!whole) {
        const sx = dir === 'u' ? xc + 6.4 : xc - 6.4;
        const y0 = dir === 'u' ? Math.max(...ys) : Math.min(...ys);
        const yTip = dir === 'u' ? Math.min(...ys) - 33 : Math.max(...ys) + 33;
        stemEnd = { sx, y0, yTip };
        stems.push({ i, sx, y0, yTip, dir, beam });
      }
      // flag for a single eighth
      if (!beam && stemEnd && G.d < 0.5 + EPS && !whole) {
        const { sx, yTip } = stemEnd, fl = (y) => (dir === 'u' ? `<path class="flag" d="M${sx} ${y} c1,7 10,9 9,20 c3,-9 -4,-13 -9,-15 z"/>` : `<path class="flag" d="M${sx} ${y} c1,-7 10,-9 9,-20 c3,9 -4,13 -9,15 z"/>`);
        parts.push(fl(yTip));
        if (G.d < 0.5 - EPS && !trip(G)) parts.push(fl(yTip + (dir === 'u' ? 7 : -7))); // a sixteenth (or shorter): two flags
      }
      if (/\bhint\b/.test(gcls)) { const top = heads.reduce((a, q) => (q.y < a.y ? q : a), heads[0]); parts.push(`<text class="hl" x="${top.x + 11}" y="${top.y - 8}">${escS(vis.map((q) => o.label(q.n.m)).join(' '))}</text>`); ext(top.y - 18); }
      g.push(`<g class="${gcls}" data-t="${G.t}">${parts.join('')}</g>`);
      // rows: names / fingers / marks collected with x
      // names and fingers once per note: not again under a tied piece; two voices at one onset share one column
      const fresh = vis.filter((q) => !q.tie).map((q) => q.n);
      const addRow = (list, vals) => { if (!fresh.length) return; const same = list.find((q) => Math.abs(q.x - x0) < 0.5); if (same) { same.ns = same.ns.concat(fresh).sort((a, b) => b.m - a.m); same.t = same.ns.map(vals); } else { const ns2 = fresh.slice().sort((a, b) => b.m - a.m); list.push({ x: x0, ns: ns2, t: ns2.map(vals), cls: gcls }); } };
      addRow(rows.name, (n) => o.label(n.m));
      addRow(rows.fing, (n) => E.fOf(n) || ''); // the player's own finger first (0.37.0)
      const mk = vis.map((q) => o.marks && o.marks.get(q.k)).filter(Boolean);
      if (mk.length) { const was = rows.mark.find((q) => Math.abs(q.x - x0) < 0.5), j = mk.find((q) => q !== 'ok') || 'ok'; if (!was) rows.mark.push({ x: x0, j }); else if (j !== 'ok') was.j = j; }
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
        const cl = (g.find((e) => e.includes(`data-t="${groups[(o.ghost ? z : a).i].t}"`)) || '').match(/class="([^"]+)"/);
        g.push(`<path class="beam ${cl ? cl[1] : ''}" d="M${a.sx - 0.7} ${tip} L${z.sx + 0.7} ${tip} L${z.sx + 0.7} ${tip + (s.dir === 'u' ? 5 : -5)} L${a.sx - 0.7} ${tip + (s.dir === 'u' ? 5 : -5)} Z"/>`);
      }
    }
    for (const s of stems) {
      const cl = (g.find((e) => e.includes(`data-t="${groups[s.i].t}"`)) || '').match(/class="([^"]+)"/);
      g.push(`<line class="stem ${cl ? cl[1] : ''}" x1="${s.sx}" x2="${s.sx}" y1="${s.y0}" y2="${s.yTip}"/>`);
      ext(s.yTip);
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
    // wrong keys: red heads at the pitch played, right of their note, on this staff. One list { t, m, h } so an
    // after-run list can use the same drawing; live = the key just played at the current step (o.wrong).
    const inGrp = (t) => t != null && grp.some((bi) => t >= bi.B.t - EPS && t < bi.B.t + bi.B.len - EPS);
    const wl = (o.wrongs || []).concat(o.wrong && o.curT != null ? [{ t: o.wrong.t != null ? o.wrong.t : o.curT, m: o.wrong.m, h: o.wrong.h }] : []);
    for (const q of wl) if (q.h === h && inGrp(q.t)) wrongHead(q.m, tX(q.t) + 17 + (parseName(o.label(q.m)).alt ? 9 : 0) + (q.k || 0) * 15, q.sel); // an accidental needs room before the head
    function wrongHead(m, wx, sel) {
      const w = parseName(o.label(m)), wy = yS(w.st), led = [];
      if (h === 'R') { if (w.st <= 0) for (let l = 0; l >= w.st; l -= 2) led.push(l); if (w.st >= 12) for (let l = 12; l <= w.st; l += 2) led.push(l); }
      else { if (w.st >= 0) for (let l = 0; l <= w.st; l += 2) led.push(l); if (w.st <= -12) for (let l = -12; l >= w.st; l -= 2) led.push(l); }
      over.push(`<g class="wrg${sel ? ' sel' : ''}">${led.map((l) => `<line class="sl led" x1="${wx - 10}" x2="${wx + 10}" y1="${yS(l)}" y2="${yS(l)}"/>`).join('')}${w.alt ? `<text class="acc na" x="${wx - 14}" y="${wy + 4}">${ACC_CH[w.alt]}</text>` : ''}<ellipse class="nh" cx="${wx}" cy="${wy}" rx="6.4" ry="4.7" transform="rotate(-20 ${wx} ${wy})"/><text class="wl" x="${wx + 10}" y="${wy - 7}">${escS(o.label(m))}</text></g>`);
      ext(wy - 16); ext(wy + 8);
    }
    blocks[h] = { g, over, minY, maxY, rows, eye: eyeT };
  }
  // ---------- vertical placement ----------
  const R = blocks.R, L = blocks.L;
  const hasChords = o.chords && o.chords.length;
  const cnt = (list) => Math.max(1, ...list.map((q) => q.t.filter((v) => v !== '' && v != null).length));
  const rh = (list) => 10 * cnt(list) + 3;
  let y = 13; // bar numbers and chord names baseline
  const topRow = y;
  const fingR = o.fingers && R.rows.fing.some((q) => q.t.some(Boolean));
  y += 4;
  if (fingR) y += rh(R.rows.fing);
  const fingRy = fingR ? y - 4 : null;
  const TT = y - R.minY + 2;
  let yb = TT + R.maxY + 4;
  const nameRy = o.names && R.rows.name.length ? yb + 9 : null;
  if (nameRy) yb += rh(R.rows.name);
  const markRy = R.rows.mark.length ? yb + 10 : null;
  if (markRy) yb += 15;
  const BT = yb - L.minY + (o.lhChords ? 16 : 6);
  let yz = BT + L.maxY + 4;
  const nameLy = o.names && !o.lhChords && L.rows.name.length ? yz + 9 : null;
  if (nameLy) yz += rh(L.rows.name);
  const markLy = L.rows.mark.length ? yz + 10 : null;
  if (markLy) yz += 15;
  const fingL = o.fingers && !o.lhChords && L.rows.fing.some((q) => q.t.some(Boolean));
  const fingLy = fingL ? yz + 9 : null;
  if (fingL) yz += rh(L.rows.fing);
  const Ht = yz + 6 + (o.beats ? BEAT_H : 0) + (o.ribbon ? RIB_H : 0) + (o.pedal ? PED_H : 0);
  const out = [`<svg class="staff song" viewBox="0 0 ${Math.ceil(W)} ${Math.ceil(Ht)}" style="width:${Math.round((W / Wu) * 100)}%" data-sys="${si}" role="img" aria-label="Bars ${grp[0].b + 1} to ${grp[grp.length - 1].b + 1}, grand staff">`];
  // the current step: a column like the timeline's
  if (o.curT != null && o.mode !== 'recall') {
    const inSys = grp.some((bi) => o.curT >= bi.B.t - EPS && o.curT < bi.B.t + bi.B.len - EPS);
    if (inSys) {
      const ks2 = [...X.keys()].sort((a, b) => a - b), k = Math.round(o.curT * 48), nx = ks2.find((q) => q > k);
      const lastBar = grp[grp.length - 1].B;
      const x0 = tX(o.curT) - 13, x1 = Math.min((nx != null ? X.get(nx) : endX) - 13, endX - 2);
      out.push(`<rect class="col" x="${x0}" y="${topRow + 4}" width="${Math.max(26, x1 - x0)}" height="${Ht - topRow - 8}" rx="8"/>`);
    }
  }
  // the Flow cursor (F3): the same column, moved by the app without redrawing the staff (colAt)
  if (o.cursor) out.push(`<rect class="col fcur" x="0" y="${topRow + 4}" width="26" height="${Ht - topRow - 8}" rx="8" visibility="hidden"/>`);
  // brace-like hand bars at the left, in hand colours (the hand label)
  const lx = o.guides ? 22 : 4;
  out.push(`<line class="hbar r${handOff('R') ? ' off' : ''}" x1="${lx - 2.5}" x2="${lx - 2.5}" y1="${TT}" y2="${TT + 40}"/><line class="hbar l${handOff('L') ? ' off' : ''}" x1="${lx - 2.5}" x2="${lx - 2.5}" y1="${BT}" y2="${BT + 40}"/>`);
  out.push(`<line class="sl" x1="${lx}" x2="${lx}" y1="${TT}" y2="${BT + 40}"/>`);
  // bar lines through both staves, bar numbers, chord names
  grp.forEach((bi, i) => {
    const bx = barX[i + 1];
    out.push(`<line class="sl bl" x1="${bx}" x2="${bx}" y1="${TT}" y2="${BT + 40}"/>`);
    out.push(`<text class="bno${o.hlBar === bi.b ? ' on' : ''}" x="${barX[i] + (i === 0 ? H - barX[0] + 2 : 4)}" y="${topRow}">${bi.b + 1}</text>`);
  });
  if (hasChords && !o.lhChords && ((o.show === 'all' && !o.ghost) || o.chordsAlways)) {
    let prev = null;
    for (const c of o.chords) {
      const bi = grp.find((q) => c.t >= q.B.t - EPS && c.t < q.B.t + q.B.len - EPS);
      if (!bi) { prev = c.c; continue; }
      const atBar = Math.abs(c.t - bi.B.t) < EPS;
      if (c.c !== prev || atBar) out.push(`<text class="chn2" x="${tX(c.t) - 4 + (atBar ? 12 : 0)}" y="${topRow}">${escS(c.c)}</text>`);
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
    return `<text class="fgr ${q.cls}" x="${q.x}" y="${up ? y0 - (ns.length - 1) * 10 : y0}">${ns.map((n, i) => `<tspan x="${q.x}" dy="${i ? 10 : 0}"${n.pf || (o.fsel && o.fsel.has(n)) ? ` class="${[n.pf ? 'mine' : '', o.fsel && o.fsel.has(n) ? 'sel' : ''].filter(Boolean).join(' ')}"` : ''}>${E.fOf(n)}</tspan>`).join('')}</text>`;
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
    if (fingR) col(R.rows.fing, 'R', fingRy - rh(R.rows.fing) + 2, TT + R.maxY);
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
    const y = yz + 4 + (o.beats ? BEAT_H : 0), a = grp[0].B.t, z = grp[grp.length - 1].B.t + grp[grp.length - 1].B.len;
    for (const q of o.ribbon) {
      if (q.to < a - EPS || q.to >= z - EPS) continue;
      const x1 = tX(q.to) - HEAD_L - 4, x0 = q.from >= a - EPS ? Math.min(tX(q.from) - HEAD_L, x1 - 6) : Math.max(lx + 2, x1 - 30);
      const red = q.kind === 'pause' || q.kind === 'stop', mid = (x0 + x1) / 2;
      const tail = red ? `<path class="rbk" d="M${x0 + 2} ${y + 14} v4 H${x1 - 2} v-4"/><text class="rbt" x="${mid}" y="${y + 30}">${escS(q.label)}</text>`
        : q.label ? `<text class="rbt" x="${mid}" y="${y + 20}">${escS(q.label)}</text>` : '';
      out.push(`<g class="rib k-${q.kind}" data-i="${q.i}"><rect class="rb" x="${x0}" y="${y + (red ? 0 : 3)}" width="${x1 - x0}" height="${red ? 12 : 6}" rx="3"/>${tail}<rect class="rbhit" data-act="flow" data-v="gap:${q.i}" x="${x0 - 2}" y="${y - 6}" width="${Math.max(24, x1 - x0 + 4)}" height="42"><title>Timing of this move</title></rect></g>`);
    }
  }
  if (o.pedal) out.push(o.pedal({ lx, endX, yP: yz + 4 + (o.beats ? BEAT_H : 0) + (o.ribbon ? RIB_H : 0), barX, first: grp[0].b, last: grp[grp.length - 1].b, tFrom: grp[0].B.t, tTo: grp[grp.length - 1].B.t + grp[grp.length - 1].B.len, x: tX }));
  if (o.ph) out.push(`<line class="ph" x1="0" x2="0" y1="${TT - 14}" y2="${BT + 54}" visibility="hidden"/>`);
  out.push('</svg>');
  const cols = o.cursor ? [...X.keys()].sort((a, b) => a - b) : null;
  const colAt = (t) => { const nx = cols.find((q) => q > Math.round(t * 48)), x0 = tX(t) - 13; return { x: x0, w: Math.max(26, Math.min((nx != null ? X.get(nx) : endX) - 13, endX - 2) - x0) }; };
  const tFrom = grp[0].B.t, tTo = grp[grp.length - 1].B.t + grp[grp.length - 1].B.len;
  return { html: out.join(''), taps, first: grp[0].b, last: grp[grp.length - 1].b, tFrom, tTo, xAt: (t) => tX(Math.max(tFrom, Math.min(t, tTo - EPS))) - 8, colAt, box: { barX: barX.slice(), top: topRow, mid: (TT + 40 + BT) / 2, bottom: yz, w: W, h: Ht } };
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
  return `<div class="sh-top"><div class="h2">How to read the staff</div><button class="btn sq" data-act="sheet" data-v="" aria-label="Close">×</button></div>
  <div class="howto">
   <div class="hw"><p class="cap">Two staves, two hands</p><div class="meta">Top staff = <b class="rh-t">right hand</b>, bottom staff = <b class="lh-t">left hand</b>, in the same colours as the keys and the timeline. Notes one above the other are played together.</div></div>
   <div class="hw"><p class="cap">Where octave 4 is</p>${mk('C4:1 G4:1 Bb4:1 C5:1', 'F3:2 C3:2', { flats: true })}<div class="hkb kb" id="hkb"></div><div class="meta">Three landmarks, shown by <b>Guides</b>: the treble clef curls around the <b>G4</b> line; the two dots of the bass clef sit around the <b>F3</b> line; <b>middle C (C4)</b> is the short line just under the top staff and just above the bottom one. The middle line of the top staff is B4, so Shchedryk's B♭4 sits right there: octave 4.</div></div>
   <div class="hw"><p class="cap">Up one step = next white key</p>${mk('C4:1 D4:1 E4:1 G4:1', 'r:4', { guides: false })}<div class="meta">Line, space, line: each step up is the next white key up. Line to the next line skips one key (C to E, E to G). So the distance on the staff is the distance for your finger.</div></div>
   <div class="hw"><p class="cap">Flats at the start</p>${mk('Bb4:1 A4:.5 Bb4:.5 G4:1 Eb5:1', 'G3:2 Eb3:2', { key: 'G minor', flats: true, guides: false })}<div class="meta">♭ on the B line and on the E space right after the clef: in this piece every B and E is flat (B♭, E♭), you play the black key. A ♭ ♯ or ♮ right before a note changes it until the end of the bar.</div></div>
   <div class="hw"><p class="cap">How long</p>${mk('G4:1 G4:.5 G4:.5 G4:2 | G4:3 G4:1', 'r:4 | r:4', { guides: false, names: false })}<div class="meta">Filled with a stem: 1 beat. Two joined by a beam: half a beat each. Hollow: 2 beats. A dot adds half: hollow with a dot = 3 beats, a whole bar in 3/4.</div></div>
  </div>`;
}
