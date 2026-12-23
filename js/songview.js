// Song screens: static two-hand timeline (SVG string) and the song list / practice / import markup.
// Pure string builders, no DOM access. The timeline never moves: the whole range is visible, the current step is highlighted.
import * as E from './engine/index.js';
import * as LP from './lpview.js';
import * as RV from './rtview.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EPS = 1 / 48;

// opts: { from, to, hands ('R'|'L'|'B'), curT (onset of the current step in wait mode, or null),
//         names, fingers (show labels), eye (note letters drawn hidden, class `eyl`: shown by CSS while the eye is held, 0.44.0), playT (Listen position, beats), wrongT (onset where a wrong key was played),
//         st: Map(note -> { press, rel, j, short }) what was played in this run (ms; j = Rhythm verdict),
//         now (ms), beatMs, phT (Rhythm playhead, beats, or null), blank (bars and beats only, no notes: Rhythm Blank view),
//         bad: Set(note) notes with a wrong key in the run (Recall review),
//         pills: Map(note -> { text, sel }) red pill with the key(s) played for that note, on the box's bottom edge (0.28.0) }
// A note block fills from the left while its key is held (press..rel against the note's length at the tempo).
const MARK = { ok: '✓', early: '←', late: '→', miss: '✕', short: '⇤' };
export function timeline(song, o) {
  const bs = E.bars(song);
  const t0 = bs[o.from].t;
  const tEnd = o.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[o.to].t;
  const beats = tEnd - t0;
  // pixels per beat: fill the given width, but never narrower than 52 px per beat (then the box scrolls sideways)
  const PX = Math.max(52, Math.floor(((o.width || 768) - 2) / beats));
  const W = beats * PX;
  // 0.20.0: o.chords = harmony segments (accomp.js harmSegs) draw a chord lane above the tracks (names where the chord
  // changes; o.late = { t, ms } marks a late change); o.lhChords = the left hand as chord names only (song-book view);
  // o.pedal = a pedal lane under the tracks (press after each chord, lift at the next), o.pedRes = pedalCheck result.
  const HEAD0 = 20, CHL = o.chords && o.chords.length ? 22 : 0, TRK = o.blank ? 34 : 66, GAP = 8, PED = o.pedal && o.chords ? 26 : 0;
  const HEAD = HEAD0 + CHL;
  const H = HEAD + TRK * 2 + GAP + PED, HT = H - PED;
  const x = (t) => (t - t0) * PX;
  const st = o.st || new Map(), now = o.now || 0, bm = o.beatMs || 500, pills = [];
  const out = [];
  out.push(`<svg class="tl" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Timeline, bars ${o.from + 1} to ${o.to}">`);
  const trackY = { R: HEAD, L: HEAD + TRK + GAP };
  for (const h of ['R', 'L']) {
    const off = o.hands !== 'B' && o.hands !== h;
    out.push(`<rect class="trk ${h === 'R' ? 'rh' : 'lh'}${off ? ' off' : ''}" x="0" y="${trackY[h]}" width="${W}" height="${TRK}" rx="10"/>`);
  }
  for (const b of bs) {
    if (b.t < t0 - EPS || b.t >= tEnd - EPS) continue;
    const step = (4 / b.den) * (b.den === 8 && b.num % 3 === 0 ? 3 : 1); // 6/8 counts in dotted quarters
    for (let k = step; k < b.len - EPS; k += step) out.push(`<line class="beat" x1="${x(b.t + k)}" x2="${x(b.t + k)}" y1="${HEAD - 4}" y2="${HT}"/>`);
    out.push(`<line class="barl" x1="${x(b.t)}" x2="${x(b.t)}" y1="0" y2="${HT}"/><text class="barn" x="${x(b.t) + 5}" y="13">${b.i + 1}</text>`);
  }
  if (CHL) { // chord lane: a name where the chord changes and at every bar start
    let prev = null;
    for (const c of o.chords) {
      if (c.t < t0 - EPS || c.t >= tEnd - EPS) { prev = c.c; continue; }
      const bar = bs.find((b) => Math.abs(b.t - c.t) < EPS);
      if (c.c !== prev || bar) {
        const late = o.late && Math.abs(o.late.t - c.t) < EPS;
        out.push(`<text class="chn${late ? ' late-c' : ''}" x="${x(c.t) + 6}" y="${HEAD0 + 15}">${esc(c.c)}</text>`);
        if (late) out.push(`<text class="late" x="${x(c.t) + 14 + c.c.length * 10}" y="${HEAD0 + 15}">late${o.late.ms ? ' ' + o.late.ms + ' ms' : ''}</text>`);
      }
      prev = c.c;
    }
  }
  if (PED) { // pedal lane: press just after each chord, lift exactly at the next one
    const y0 = H - PED + 6, y1 = H - 6, segs = o.chords.filter((c) => c.t >= t0 - EPS && c.t < tEnd - EPS);
    out.push(`<text class="pedl" x="4" y="${y0 + 3}">Ped.</text>`);
    segs.forEach((c, i) => {
      const a = x(c.t) + Math.min(PX * 0.25, 12) + (i === 0 ? 26 : 0), b = x(c.t + c.d) - 2;
      if (b - 6 > a) out.push(`<path class="ped" d="M${a} ${y0} L${a} ${y1} L${b - 6} ${y1} L${b} ${y0 + 4}"/>`);
      if (o.pedRes && i > 0 && o.pedRes.blur.includes(c.bar) && c.c !== segs[i - 1].c) out.push(`<rect class="blurx" x="${x(c.t) - 18}" y="${HEAD - 4}" width="36" height="${H - HEAD}" rx="6"/>`);
    });
  }
  if (o.blank) {
    if (o.phT != null && o.phT >= t0 - EPS) { const px = x(Math.min(o.phT, tEnd)); out.push(`<line class="ph" x1="${px}" x2="${px}" y1="${HEAD - 6}" y2="${HT}"/>`); }
    out.push('</svg>');
    return out.join('');
  }
  if (o.curT != null) {
    const nxt = song.notes.filter((n) => n.t > o.curT + EPS && n.t < tEnd - EPS && (o.hands === 'B' || n.h === o.hands)).map((n) => n.t);
    const w = ((nxt.length ? Math.min(...nxt) : tEnd) - o.curT) * PX;
    out.push(`<rect class="col" x="${x(o.curT)}" y="${HEAD - 4}" width="${Math.max(10, w)}" height="${HT - HEAD + 4}" rx="8"/>`);
  }
  // rests: gaps of at least half a beat inside a track
  const notes = E.sliceNotes(song, o.from, o.to, 'B', bs);
  for (const h of ['R', 'L']) {
    const hn = notes.filter((n) => n.h === h);
    if (!hn.length) continue;
    let end = t0;
    const gaps = [];
    for (const n of hn) { if (n.t - end >= 0.5 - EPS) gaps.push([end, n.t]); end = Math.max(end, n.t + n.d); }
    if (tEnd - end >= 0.5 - EPS) gaps.push([end, tEnd]);
    for (const [a, b] of gaps) out.push(`<g class="rest"><rect x="${x(a) + 3}" y="${trackY[h] + 8}" width="${(b - a) * PX - 6}" height="${TRK - 16}" rx="7"/><text x="${x(a) + ((b - a) * PX) / 2}" y="${trackY[h] + TRK / 2 + 4}">rest</text></g>`);
  }
  // note blocks; simultaneous notes in one hand split the track height (lowest at the bottom)
  const groups = new Map();
  for (const n of notes) {
    const k = n.h + Math.round(n.t * 48);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(n);
  }
  // a note held while the same hand plays on (Shchedryk: D3 under B♭3 A3 B♭3 G3) keeps the bottom half of the track and
  // the moving notes the top half, so the later notes do not cover it (0.29.0)
  const heldSet = new Set(notes.filter((n) => notes.some((q) => q.h === n.h && q.t > n.t + EPS && q.t < n.t + n.d - EPS)));
  const hasHeld = { R: notes.some((n) => n.h === 'R' && heldSet.has(n)), L: notes.some((n) => n.h === 'L' && heldSet.has(n)) };
  let id = 0;
  for (const g of groups.values()) {
    g.sort((a, b) => b.m - a.m);
    const h = g[0].h;
    const off = (o.hands !== 'B' && o.hands !== h) || (!!o.win && (g[0].t < o.win[0] - 1e-6 || g[0].t >= o.win[1] - 1e-6)); // 0.42.0: outside the beat window = dimmed
    if (h === 'L' && o.lhChords && o.chords) { // song-book view: one block per hit with the chord's name, no keys
      const n = g[0], c = o.chords.find((q) => q.t <= n.t + EPS && n.t < q.t + q.d - EPS);
      const bx = x(n.t) + 2, bw = Math.max(8, Math.min(Math.max(...g.map((q) => q.d)), tEnd - n.t) * PX - 4), by = trackY.L + 4, bh = TRK - 8;
      const cur = o.curT != null && Math.abs(n.t - o.curT) < EPS && !off;
      const done = !off && g.every((q) => { const z = st.get(q); return z && z.press != null; });
      const bad = !off && ((o.wrongT != null && cur && Math.abs(n.t - o.wrongT) < EPS) || (!!o.bad && g.some((q) => o.bad.has(q))));
      const js = !off && g.map((q) => (st.get(q) || {}).j).filter(Boolean);
      const j = js && js.length ? (js.find((q) => q !== 'ok') || 'ok') : null;
      out.push(`<g class="nb lh chblk${off ? ' off' : ''}${done ? ' past' : ''}${cur ? ' cur' : ''}${bad ? ' bad' : ''}${j ? ' j-' + j : ''}"><rect class="base" x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/>${bw >= 22 && c ? `<text class="cn" x="${bx + 7}" y="${by + bh / 2 + 6}">${esc(c.c)}</text>` : ''}<rect class="edge" x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/>`);
      if (j && bh >= 20) { const mx = bx + Math.max(1, Math.min(bw - 23, bw - 26)); out.push(`<rect class="mkb" x="${mx}" y="${by + bh - 21}" width="20" height="18" rx="9"/><text class="mk ${j}" x="${mx + 10}" y="${by + bh - 7.5}">${MARK[j]}</text>`); }
      const pc = o.pills && g.map((q) => o.pills.get(q)).find(Boolean);
      if (pc && !off) pills.push(pill(bx, by, bw, bh, pc));
      out.push('</g>');
      continue;
    }
    g.forEach((n) => {
      const part = hasHeld[h] ? g.filter((q) => heldSet.has(q) === heldSet.has(n)) : g;
      const area = hasHeld[h] ? (TRK - 8) / 2 : TRK - 8, top = hasHeld[h] && heldSet.has(n) ? area : 0, hh = area / part.length, i = part.indexOf(n);
      const bx = x(n.t) + 2, bw = Math.max(8, Math.min(n.d, tEnd - n.t) * PX - 4), by = trackY[h] + 4 + top + i * hh, bh = hh - 3;
      const s = off ? null : st.get(n);
      let frac = 0;
      if (s && s.press != null) frac = Math.max(0.06, Math.min(1, ((s.rel == null ? now : s.rel) - s.press) / (n.d * bm)));
      const cur = o.curT != null && Math.abs(n.t - o.curT) < EPS && !off;
      const play = o.playT != null && n.t <= o.playT + EPS && o.playT < n.t + n.d - EPS;
      if (play) frac = Math.max(0.06, Math.min(1, (o.playT - n.t) / n.d));
      const bad = (o.wrongT != null && Math.abs(n.t - o.wrongT) < EPS) || (!!o.bad && o.bad.has(n));
      const past = s && s.press != null && s.rel != null;
      const cls = ['nb', h === 'R' ? 'rh' : 'lh', off ? 'off' : '', past ? 'past' : '', cur ? 'cur' : '', play ? 'play' : '', bad && (cur || (o.bad && o.bad.has(n))) ? 'bad' : '', s && s.j ? 'j-' + s.j : '', s && s.short ? 'short' : ''].filter(Boolean).join(' ');
      const nn = hasHeld[h] ? part.length + 1 : g.length; // a half track reads like a two-key chord
      const big = Math.max(nn > 2 ? 9 : 11, Math.min(nn === 1 ? 15 : nn === 2 ? 12 : 10, Math.floor((bw - 6) / 2.2)));
      const tx = bw < 40 ? 4 : 7, fw = bw * frac, k = id++, ty = by + bh / 2 + big / 3;
      out.push(`<g class="${cls}"><clipPath id="tla${k}"><rect x="${bx}" y="${by}" width="${fw}" height="${bh}"/></clipPath><clipPath id="tlb${k}"><rect x="${bx + fw}" y="${by}" width="${bw - fw}" height="${bh}"/></clipPath><clipPath id="tlr${k}"><rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/></clipPath>`);
      out.push(`<rect class="base" x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/><g clip-path="url(#tlr${k})"><rect class="fill" x="${bx}" y="${by}" width="${fw}" height="${bh}"/></g>`);
      const two = (c, a) => `<text class="${c} t0" clip-path="url(#tlb${k})" ${a}</text><text class="${c} t1" clip-path="url(#tla${k})" ${a}</text>`;
      // 0.27.1: every note shows its finger, eighths too (before, cells under 30 px hid it). One note: the finger in the
      // top right corner, the name below it. A chord key: the finger at the right end of its row; a name that does not
      // fit beside it gets smaller, and is left out below 8 px (the finger wins: the keyboard still names the keys).
      const fg = o.fingers && E.fOf(n);
      let nb = big;
      const lbl = (o.names || o.eye) && bw >= 20 ? E.songLabel(song, n.m) : '';
      if (lbl && fg && nn > 1) { const room = bw - tx - 12; while (nb > 8 && lbl.length * nb * 0.62 > room) nb--; }
      if (lbl && (!fg || nn === 1 || lbl.length * nb * 0.62 <= bw - tx - 12)) out.push(two(o.eye ? 'nn eyl' : 'nn', `x="${bx + tx}" y="${nn === 1 ? ty : by + bh / 2 + nb / 3}" style="font-size:${nb}px">${esc(lbl)}`));
      if (fg) out.push(two('fg' + (n.pf ? ' mine' : ''), `x="${bx + bw - (bw < 30 ? 5 : 7)}" y="${by + (nn === 1 ? 15 : bh / 2 + 4)}">${fg}`));
      out.push(`<rect class="edge" x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/>`);
      if (s && (s.j || s.short) && bh >= 20) {
        const kind = s.j === 'ok' && s.short ? 'short' : s.j || 'short';
        const both = s.short && (s.j === 'early' || s.j === 'late');
        const mw = both ? 34 : 20, mx = bx + Math.max(1, Math.min(bw - mw - 3, 5));
        out.push(`<rect class="mkb" x="${mx}" y="${by + bh - 21}" width="${mw}" height="18" rx="9"/><text class="mk ${kind}" x="${mx + mw / 2}" y="${by + bh - 7.5}">${MARK[kind]}${both ? ' ⇤' : ''}</text>`);
      }
      if (o.pills && !off && o.pills.has(n)) pills.push(pill(bx, by, bw, bh, o.pills.get(n)));
      out.push('</g>');
    });
  }
  out.push(...pills); // drawn last, at full strength over played (faded) notes
  if (o.phT != null && o.phT >= t0 - EPS) { const px = x(Math.min(o.phT, tEnd)); out.push(`<line class="ph" x1="${px}" x2="${px}" y1="${HEAD - 6}" y2="${HT}"/>`); }
  out.push('</svg>');
  return out.join('');
}

// Red pill with the key(s) played instead of this note (0.28.0), centred on the bottom edge of its box.
function pill(bx, by, bw, bh, p) {
  const w = Math.max(26, p.text.length * 6.6 + 10), px = bx + bw / 2 - w / 2, py = by + bh - 9;
  return `<g class="wpill${p.sel ? ' sel' : ''}"><rect x="${px}" y="${py}" width="${w}" height="17" rx="8.5"/><text x="${bx + bw / 2}" y="${py + 12.5}">${esc(p.text)}</text></g>`;
}

// After a run (0.28.0): the Wrong keys card, one row per note in time order (at most 5), tap a row = both keys on the
// keyboard; Loop of the bar with the most wrong keys (the bar sheet's Loop). w = { rows: [{ bar, no, h, want, played,
// count, far }], keys, notes, sel, both, loop (bar index or null), extra (line or '') }
export function wkCard(w) {
  if (!w || (!w.rows.length && !w.extra)) return '';
  const cap = w.keys ? `Wrong keys · ${w.keys} on ${w.rows.filter((r) => !r.left).length} ${w.rows.filter((r) => !r.left).length === 1 ? 'note' : 'notes'}${w.rows.some((r) => r.left) ? ` · ${w.rows.filter((r) => r.left).length} left out` : ''}` : `Left out · ${w.notes} ${w.notes === 1 ? 'note' : 'notes'}`;
  if (w.rows.length && !w.open) return `<div class="blk wk"><button class="wkfold" data-act="sg" data-x="wkopen" data-v="1"><span class="cap" style="margin:0">${cap}</span><span class="meta">Show</span></button></div>`;
  const rows = w.rows.slice(0, 5).map((r, i) => `<button class="wkr${i === w.sel ? ' on' : ''}" data-act="sg" data-x="wk" data-v="${i}"><span class="wb num">Bar ${r.bar + 1} · note ${r.no}${w.both ? ' · ' + (r.h === 'R' ? 'RH' : 'LH') : ''}</span><span class="wn"><b class="${r.h === 'R' ? 'rh-t' : 'lh-t'}">${esc(r.want)}</b>${r.left ? '<span class="meta neg">left out</span>' : `<span class="meta">you played</span><b class="neg">${esc(r.played.join(', '))}</b>`}${r.count > 1 ? `<span class="meta num">×${r.count}</span>` : ''}</span><span class="meta wf">${esc(r.far)}</span></button>`).join('');
  const head = w.rows.length ? cap : 'Extra keys';
  return `<div class="blk wk"><div class="wkh"><p class="cap" style="margin:0">${head}</p>${w.rows.length ? `<span class="meta">Tap a row: ${w.rows.every((r) => r.left) ? 'the key lights' : 'both keys light'} up below</span><button class="wkfold" data-act="sg" data-x="wkopen" data-v="0" style="margin-left:auto"><span class="meta">Hide</span></button>` : ''}</div>${rows}${w.rows.length > 5 ? `<div class="meta wkmore">and ${w.rows.length - 5} more ${w.rows.length - 5 === 1 ? 'note' : 'notes'}</div>` : ''}${w.extra ? `<div class="meta wkmore">${esc(w.extra)}</div>` : ''}${w.loop != null ? `<div class="btns" style="margin-top:8px"><button class="btn" data-act="sg" data-x="barloop" data-from="${w.loop}" data-to="${w.loop + 1}">Loop bar ${w.loop + 1}</button></div>` : ''}</div>`;
}

const HANDS = [['R', 'Right'], ['L', 'Left'], ['B', 'Both']];
export const HAND_LABEL = { R: 'right hand', L: 'left hand', B: 'both hands' };
const LV = ['lv0', 'lv1', 'lv2'];

// Level of one phrase per hand mode (0.2.0 dots, kept for other screens): [R, L, B]
export function phraseLevels(song, prog, p, th) {
  const k = E.rangeKey(p.from, p.to);
  const fin = E.finalHands(song);
  return ['R', 'L', 'B'].map((h) => E.level(E.modeStat(prog, song.id, k, h), th, h === fin));
}
export const dots = (lv) => `<span class="dots">${lv.map((l, i) => `<i class="${LV[l]} ${'rlb'[i]}"></i>`).join('')}</span>`;

/* ---------- Songs modes (0.16.0, redesign stage 2) ---------- */
// Hand-set song tempo bounds (0.25.1)
export const BPM_MIN = 20, BPM_MAX = 240;
export const MODES = [['notes', 'Learn'], ['recall', 'Recall'], ['rhythm', 'Rhythm'], ['perf', 'Performance']];
const MODE_OF = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' };
export const MODE_LABEL = { notes: 'Learn', recall: 'Recall', rhythm: 'Rhythm', perf: 'Performance' };
export const MLINE = {
  notes: 'Notes and fingers on the timeline; letters only while you hold the eye. The next note or chord waits for you; for a chord all its keys count, in any order. A wrong key is marked red and you play on.',
  recall: 'From memory: no timeline, no marker. Hint shows the next note or chord; a run with a Hint or Listen does not count.',
  rhythm: 'The line moves at the tempo and does not wait. Graded: on the beat, chord changes on time, note lengths, steady tempo.',
  perf: 'Play it through. Nothing on screen helps, nothing waits or stops. The first try of the day counts.',
};
// The same line for the staff view (0.26.0)
export const MLINE_STAFF = {
  notes: 'Notes and fingers on the staff (letters only while you hold the eye): right hand on the top staff, left hand on the bottom one. The next note or chord waits for you; for a chord all its keys count, in any order. A wrong key is marked red and you play on. Tap a finger number or a note to change the finger.',
  recall: 'From memory: the staff shows only the bars, each note appears as you play it. Hint shows the next note or chord; a run with a Hint or Listen does not count.',
};
export const barsText = (from, to) => (to - from === 1 ? 'Bar ' + (from + 1) : 'Bars ' + (from + 1) + '–' + to);

// The per-bar strip. model = E.stripModel(song, prog). o: { sm (small: no letters, not tappable), from, to, hands }
export function strip(model, o = {}) {
  const sm = !!o.sm, n = model.n, cols = `grid-template-columns:repeat(${n},minmax(${sm ? 0 : 10}px,1fr))`; // sm: the Songs card fits any width (audit P2-7)
  const rows = [['R', 'Right'], ['L', 'Left'], ['B', 'Both']].filter(([h]) => h !== 'B' || model.fin === 'B').filter(([h]) => h === 'B' || model.count[h].bars).map(([h, l]) => `<div class="sr"><span class="sl">${l}</span><div class="cells" style="${cols}">${model.rows[h].map((c, b) => {
    const inr = !sm && o.from != null && b >= o.from && b < o.to && (o.hands === 'B' || o.hands === h);
    const cls = ['c', c.lv < 0 ? 'rest' : 'l' + c.lv, inr ? 'in' : '', c.rep && !sm ? 'rep' : ''].filter(Boolean).join(' ');
    return sm ? `<i class="${cls}"></i>` : `<button class="${cls}" data-act="sg" data-x="bar" data-v="${b}" title="Bar ${b + 1}${c.p ? ' · pattern ' + c.p : ''}">${h === 'B' ? '' : c.p}</button>`;
  }).join('')}</div></div>`).join('');
  const bn = sm ? '' : `<div class="sr"><span></span><div class="bn" style="${cols}">${Array.from({ length: n }, (_, b) => `<span>${b % 4 === 0 ? b + 1 : ''}</span>`).join('')}</div></div>`;
  return `<div class="strip${sm ? ' sm' : ''}">${rows}${bn}</div>`;
}
// Song screen map (0.36.0, Viktor 2026-12-13 "дох места занимает"): folded by default to one line, where you are and how
// much is learned, with a thin one-row map of the bars (the both-hands row, or the one hand of a one-hand piece). Tap opens
// the full strip (rows per hand, pattern letters, tap a bar); "Hide map" folds it again. Remembered: cfg.song.map.
export function stripBox(model, o = {}, open = false) {
  const n = model.n, h = model.fin, row = model.rows[h].filter((c) => c.lv >= 0), tot = row.length;
  const known = row.filter((c) => c.lv >= 1).length, mem = row.filter((c) => c.lv >= 2).length;
  const where = o.from != null ? barsText(o.from, o.to) + ' of ' + n : n + ' bars';
  const sum = `<span class="mapw">${where}</span><span class="meta">${known} of ${tot} with notes · ${mem} from memory</span>`;
  if (open) return `<div class="maph"><b>Map</b>${sum}<span class="sp"></span><button class="btn ghost sm" data-act="sg" data-x="map" aria-expanded="true">Hide map</button></div>${strip(model, o)}`;
  const mini = `<div class="smap" style="grid-template-columns:repeat(${n},1fr)">${model.rows[h].map((c, b) => `<i class="${c.lv < 0 ? 'rest' : 'l' + c.lv}${o.from != null && b >= o.from && b < o.to ? ' in' : ''}"></i>`).join('')}</div>`;
  return `<button class="mapfold" data-act="sg" data-x="map" aria-expanded="false"><span class="maph"><b>Map</b>${sum}<span class="sp"></span><span class="chev" aria-hidden="true">▾</span></span>${mini}</button>`;
}
const stripLegend = () => `<div class="slg">${E.STRIP_LEVELS.map((l, i) => `<span><i class="l${i}"></i>${l}</span>`).join('')}<span class="meta">Letter = pattern; same letter = same bar, learned once</span></div>`;

// A next step (piece.js nextStep) in words: { cap, title, btn }
export function stepWords(st) {
  const mode = MODE_OF[st.mode] || 'notes';
  const where = barsText(st.from, st.to) + ' · ' + HAND_LABEL[st.hands];
  const title = st.kind === 'loop' ? 'Loop ' + barsText(st.from, st.to).toLowerCase() : st.kind === 'joint' ? 'Joint · ' + barsText(st.from, st.to).toLowerCase() : where + (mode === 'recall' ? ', from memory' : '');
  const btn = st.kind === 'loop' ? 'Start the loop' : st.kind === 'pattern' ? 'Learn ' + barsText(st.from, st.to).toLowerCase() + ', ' + HAND_LABEL[st.hands] : st.kind === 'joint' ? 'Play ' + barsText(st.from, st.to).toLowerCase() : 'Start ' + MODE_LABEL[mode];
  return { cap: 'Next · ' + MODE_LABEL[mode], title: st.kind === 'loop' || st.kind === 'joint' ? title + ' · ' + HAND_LABEL[st.hands] : title, btn, mode };
}

// Songs list: per piece the strip, patterns per hand, the next step with its reason, Performance status.
// x: { model(song), next(song) -> step or null, perf(song) -> text }
export function vSongs(S, songs, x) {
  const rows = songs.map((s) => {
    const bs = E.bars(s), sig = s.sigs[0], md = x.model(s), nx = x.next(s);
    const meta = [s.composer, s.keyName, sig.num + '/' + sig.den, bs.length + ' bars', Math.round(s.bpm) + ' bpm'].filter(Boolean).join(' · ');
    const pc = ['R', 'L'].filter((h) => md.count[h].bars).map((h) => { const c = md.count[h]; return `${h === 'R' ? 'Right' : 'Left'} hand: ${c.patterns} ${c.patterns === 1 ? 'pattern' : 'patterns'} in ${c.bars} bars, ${c.known} known${c.memory ? ', ' + c.memory + ' from memory' : ''}`; }).join(' · ');
    const w = nx && stepWords(nx), lh = x.lh ? x.lh(s) : null;
    // Guided Learning (0.61.0, audit P2-8): one advice per card, the block Start Learning plays first; the old next step
    // and its Continue stay for pieces Start Learning does not cover
    const gl = !!(x.gl && x.gl(s)), gn = gl && x.gnext ? x.gnext(s) : null;
    const card = gl ? `<div class="cardnx"><span class="meta">Next · Start Learning</span><span class="t">${esc(gn ? gn.title : 'Nothing due right now')}</span><span class="meta">${esc(gn ? gn.why : 'Play freely, or come back later.')}</span></div>` : nx ? `<div class="cardnx"><span class="meta">${esc(w.cap)}</span><span class="t">${esc(w.title)}</span><span class="meta">${esc(nx.why)}</span></div>` : '<div class="cardnx"><span class="meta">Next</span><span class="t">Nothing due</span><span class="meta">The whole piece is learned. Play it in Performance whenever you like.</span></div>';
    // 0.55.0 (thread G): the main piece is chosen here and on Today; lessons follow it
    const isMain = x.main && x.main(s);
    const mainBtn = `<button class="btn${isMain ? '' : ' ghost'} sm mainbtn" data-act="sg" data-x="main" data-id="${esc(s.base || s.id)}" aria-pressed="${!!isMain}" title="${isMain ? 'Lessons follow this piece. Tap to go back to the piece played last.' : 'Lessons follow this piece'}">${isMain ? '★ Main piece' : '☆ Make main'}</button>`;
    return `<div class="blk"><div class="h2" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">${esc(s.title)}${mainBtn}</div><div class="meta" style="margin:2px 0 12px">${esc(meta)}</div>
      ${strip(md, { sm: 1 })}
      <div class="meta" style="margin-top:8px">${esc(pc)}</div>
      ${lh ? `<div class="meta" style="margin-top:4px">${lh.line}</div>` : ''}
      ${lh && lh.next ? lh.next : card}
      <div class="btns" style="margin-top:12px">${x.gl && x.gl(s) ? `<button class="btn pri" data-act="gd" data-x="open" data-v="${esc(s.id)}">Start Learning</button>` : ''}${nx ? `<button class="btn${gl ? ' ghost' : ' pri'}"${gl ? ` title="${esc(stepWords(nx).title)}"` : ''} data-act="sg" data-x="go" data-id="${esc(s.id)}" data-mode="${nx.mode}" data-from="${nx.from}" data-to="${nx.to}" data-hands="${nx.hands}"${nx.tempo ? ` data-tempo="${nx.tempo}"` : ''}${nx.kind === 'loop' ? ' data-loop="1"' : ''}>Continue</button>` : ''}<button class="btn${nx || (lh && lh.next) ? '' : ' pri'}" data-act="song-open" data-id="${esc(s.id)}" data-ph="0">Open</button>${lh ? `<button class="btn" data-act="sg" data-x="lhlist" data-id="${esc(s.id)}">Left hand…</button>` : ''}</div>
      <div class="meta" style="margin-top:10px">${esc(x.perf(s))}</div></div>`;
  }).join('');
  return `<div class="top"><h1>Songs</h1><button class="btn" data-act="song-import">Import MIDI</button></div>
  <div class="scroll"><div class="grid g2"><div class="grid">${rows}</div>
  <div class="grid"><div class="blk"><p class="cap">How it works</p><div class="meta">Each piece has four modes. <b class="hi">Learn</b>: the timeline shows notes and fingers, the next note waits. <b class="hi">Recall</b>: the same from memory; a Hint shows one note, and a run with a Hint does not count. <b class="hi">Rhythm</b>: the line moves; on the beat, lengths and tempo are graded. <b class="hi">Performance</b>: play through, nothing helps or waits.<br><br>Bars that are the same are one pattern: learned once, counted everywhere. A piece is learned when the first Performance try of the day passes twice: the next day and 4 or more days later.</div>${stripLegend()}</div>
  <div class="blk"><p class="cap">Left hand</p><div class="meta">Every piece keeps one melody and can take several left-hand patterns: Bass note, Root and fifth, Chord on beat 1, Chord on 1 and 3, Broken chord, Alberti, and Waltz in 3/4. Chords are in root position: the lowest key is the chord's name.<br><br>The right hand's progress is kept for every pattern. Left hand and both hands start fresh with a new pattern, but bars that are the same are learned once.<br><br>The app offers the next pattern when the piece passes Performance with the current one. A pattern ahead of your skill map is never locked: it adds a short drill before the piece.</div></div>
  <div class="blk"><p class="cap">Old songs</p><div class="meta">“Ode to Joy · chords” and “Jingle Bells · broken chords” are left-hand patterns of their pieces now. Their old runs stay in History. Left-hand bars start fresh: the chords changed from close position (F = C F A) to root position (F = F A C).</div></div>
  <div class="blk"><p class="cap">Import</p><div class="meta">A standard MIDI file (.mid). You choose which track is the right and the left hand; phrases are suggested from bars and rests.</div></div></div></div></div>`;
}

// Rhythm Trainer (0.67.0, stage W2-D): x.rt = { st (stage), own (Listen / See / Tap run here), sug, lane, main, line, pad }.
// The lane sits under the staff; the stage's line (and Tap's pad) under the board. Classes on the screen: rt-<stage>, rt-own.
const rtLane = (x) => (x.rt ? `<div class="rtlane${x.rt.st === 'see' ? ' big' : ''}" id="rtlane"${x.rt.lane ? '' : ' hidden'}></div>` : '');
const rtBelow = (x) => (x.rt ? `<div class="rtline" id="rtline">${x.rt.line}</div>${x.rt.pad ? RV.tapPad() : ''}` : '');
const RT_GEAR = '<button class="btn sq ghost mtgear" data-act="mt-open" aria-label="Metronome settings" title="Metronome settings: tempo, tap tempo, sound, subdivisions, count-in">⚙</button>'; // the trainer always clicks: its stages keep the metronome sheet (stage C) without the switch
const rtCls = (x) => (x.rt ? ' rt-' + x.rt.st + (x.rt.own ? ' rt-own' : '') : '');

// Performance: which bars. The open bars stay (z25); a step the piece offers elsewhere is one more choice, not a swap.
function scopeSeg(x) {
  const on = x.perfAll ? 'all' : x.stp && x.stpOn ? 'step' : 'sec';
  const opts = [['sec', x.sec ? barsText(x.sec.from, x.sec.to) : 'Section'], ...(x.stp ? [['step', 'Next: ' + barsText(x.stp.from, x.stp.to).toLowerCase()]] : []), ['all', 'Whole piece']];
  return `<div class="seg">${opts.map(([v, l]) => `<button aria-pressed="${v === on}" data-act="sg" data-x="scope" data-v="${v}">${l}</button>`).join('')}</div>`;
}

// Song screen. x: { mode, scored (not a warm-up or drill), model, sec: { from, to } (Performance section), stp (the step piece.js offers elsewhere), stpOn, perfAll, view, lat }
export function vSong(S, cfg, chip, x) {
  const P = S.sp, s = P.song, bs = E.bars(s), c = cfg.song, m = x.mode;
  const tempo = c.tempo[s.base || s.id] || x.tempoPct || 60; // x.tempoPct: the piece's start tempo from his own playing (0.69.0)
  const opts = (cur, min) => bs.map((b) => `<option value="${b.i}" ${b.i === cur ? 'selected' : ''} ${b.i < min ? 'disabled' : ''}>${b.i + 1}</option>`).join('');
  const ph = s.phrases.map((p, i) => (p.from === P.from && p.to === P.to) || E.phraseOnsets(s, p, P.hands) ? `<button aria-pressed="${p.from === P.from && p.to === P.to}" data-act="song-ph" data-v="${i}" title="${esc(p.name)}">${i + 1}</button>` : '').join('');
  // 0.40.0 (plan "Learn vs Perform", W2-E): Learn | Perform and Notes | From memory replace the row of four modes; the
  // four old modes are the four combinations (Learn + Notes = Learn, + From memory = Recall; Perform + Notes = Rhythm,
  // + From memory = Performance). Warm-ups and drills: Learn | Perform with the notes shown.
  const modeSeg = LP.axisSegs(m, x.scored, x.stage);
  // one hand control for every mode; Performance (0.25.4, Viktor 2026-12-11 "Хуль нельзя одну руку выбрать") has it too
  const handSeg = `<div class="seg" id="handSeg">${HANDS.map(([v, l]) => `<button aria-pressed="${P.hands === v}" data-act="song-hands" data-v="${v}" class="h${v}">${l}</button>`).join('')}</div>`;
  const rangeCtl = m === 'perf' ? handSeg : `<div class="seg" id="phSeg">${ph}<button aria-pressed="${P.from === 0 && P.to === bs.length}" data-act="song-all">All</button></div>
    <label class="bars meta">Bars <select data-act="song-from" aria-label="From bar">${opts(P.from, 0)}</select>–<select data-act="song-to" aria-label="To bar">${bs.map((b) => `<option value="${b.i + 1}" ${b.i + 1 === P.to ? 'selected' : ''} ${b.i + 1 <= P.from ? 'disabled' : ''}>${b.i + 1}</option>`).join('')}</select></label>
    ${handSeg}`;
  const sw = (act, on, l, extra = '') => `<span class="tog meta">${l}<button class="sw" role="switch" aria-checked="${!!on}" data-act="${act}"${extra} aria-label="${l}"></button></span>`;
  // Tempo (0.25.1, Viktor 2026-12-11 "сделай чтобы я мог и руками бпм указать"): the % slider (25-100) and the bpm it
  // gives, which he can type or step by 5 (BPM_MIN-BPM_MAX, above 100 % too: the slider then stays at its end).
  const tempoCtl = `<span class="tempo meta"><span class="num" id="tpv">${Math.round(tempo)}%</span><input type="range" min="25" max="100" step="5" value="${Math.min(100, tempo)}" data-act="song-tempo" aria-label="Tempo in percent"><span class="bpmset"><button class="btn sq" data-act="song-bpm" data-v="-5" aria-label="5 bpm slower">−</button><input type="number" class="num" id="tpb" inputmode="numeric" enterkeyhint="done" min="${BPM_MIN}" max="${BPM_MAX}" step="1" value="${Math.round((s.bpm * tempo) / 100)}" data-act="song-bpmv" aria-label="Tempo in bpm"><span>bpm</span><button class="btn sq" data-act="song-bpm" data-v="5" aria-label="5 bpm faster">+</button></span></span>`;
  const metroCtl = `<span class="metro meta"${S.pianoClick ? ' title="The piano clicks (Settings › Metronome on piano)"' : ''}>Metronome <button class="sw" role="switch" aria-checked="${!!c.metro}" data-act="song-metro" aria-label="Metronome"></button><button class="btn sq ghost mtgear" data-act="mt-open" aria-label="Metronome settings" title="Metronome settings: tempo, tap tempo, sound, subdivisions, count-in">⚙</button><span class="msrc" id="msrc"></span></span>`;
  const delay = `<button class="btn ghost" data-act="sg" data-x="cal" id="calBtn" title="Delay between the click you hear and the key the app gets">Delay ${x.lat.ms} ms${x.lat.guess ? ' (guess)' : ''}</button><button class="btn ghost" data-act="mt-fmt0" title="Play these bars without the click; the app reads your own tempo">Find my tempo</button>`;
  // Songs on the staff (0.26.0): one View switch per mode (Learn Timeline | Staff, Recall Blank | Staff, Rhythm Timeline |
  // Staff | Blank); x.view = the view of this mode. On the staff there is no Names switch since 0.44.0 (the eye button
  // shows the letters while it is held); Guides (G4, F3, C4) is cfg.song.guides, default on.
  const vseg = (opts, hide) => `<div class="seg vseg" id="viewSeg"${hide ? ' hidden' : ''}>${opts.map(([v, l]) => `<button aria-pressed="${x.view === v}" data-act="sg" data-x="view" data-v="${v}">${l}</button>`).join('')}</div>`;
  const stf = x.view === 'staff';
  const guides = sw('sg', c.guides !== false, 'Guides', ' data-x="guides"');
  let ctl;
  if (m === 'notes') ctl = `<button class="btn" data-act="song-restart" id="runBtn">Restart</button><button class="btn" data-act="song-listen" id="lsBtn">Listen</button>${vseg([['tl', 'Timeline'], ['staff', 'Staff']])}${sw('sg', c.fingers !== false, 'Fingers', ' data-x="fingers"')}${stf ? guides : ''}${tempoCtl}${metroCtl}`;
  else if (m === 'recall') ctl = `<button class="btn pri" data-act="sg" data-x="hint" id="hintBtn">Hint</button><button class="btn" data-act="song-listen" id="lsBtn">Listen</button><button class="btn" data-act="song-restart" id="runBtn">Restart</button>${vseg([['blank', 'Blank'], ['staff', 'Staff']], !!(x.mem && x.mem.fade !== 'off'))}<span class="meta">Both count as help: the run is kept but not counted.</span>${x.mem ? memCtl(x.mem) : ''}`;
  else if (m === 'rhythm' && x.rt && x.rt.own) ctl = `<button class="btn pri" data-act="rt" data-x="go" id="runBtn">${x.rt.main}</button>${tempoCtl}${RT_GEAR}${x.rt.st !== 'see' ? vseg([['tl', 'Timeline'], ['staff', 'Staff'], ['blank', 'Blank']]) : ''}${delay}`; // Rhythm Trainer Listen / See / Tap (0.67.0): the trainer's own Start, always with the click
  else if (m === 'rhythm') ctl = `<button class="btn pri" data-act="song-start" id="runBtn">Start</button><button class="btn" data-act="song-listen" id="lsBtn">Listen</button>${tempoCtl}${metroCtl}${stf ? guides : ''}${vseg([['tl', 'Timeline'], ['staff', 'Staff'], ['blank', 'Blank']])}${delay}`;
  else ctl = `<button class="btn pri" data-act="song-start" id="runBtn">Start</button>${scopeSeg(x)}${tempoCtl}${metroCtl}${delay}`;
  const mlineHtml = `${x.scored ? (x.stage === 'explore' ? LP.STAGE_LINE.explore : m === 'rhythm' && x.rt && x.rt.on ? '' : LP.MODE_LINE[m]) + (m === 'notes' && stf ? ' Tap a finger number or a note to change the finger.' : '') : (stf && MLINE_STAFF[m]) || MLINE[m]}${x.lh && x.lh.view === 'chords' ? ' <b class="hi">Chord names:</b> the left hand sees only C, G… as in a song book; you build the chord (root position, the lowest key names it).' : ''}`;
  if (x.frame) return songFrameHtml({ S, s, c, m, x, chip, mlineHtml, modeSeg, handSeg, ph, opts, bs, sw, tempo, metroCtl, delay, vseg, stf, guides });
  return `<div class="top"><button class="btn sq" data-go="songs" aria-label="Close">×</button><h1>${esc(s.title)}</h1><button class="btn sq" data-act="why" aria-label="I don't understand" title="I don't understand">?</button>${x.gl ? `<button class="btn pri gltop" data-act="gd" data-x="open" data-v="${esc(s.id)}">Start Learning</button>` : ''}${chip}</div>
  <div class="scroll songsc${x.guide ? ' inles' : x.ladder ? ' inles' + (x.ladder.ctl ? ' ctlon' : '') : ''}${rtCls(x)}">
   <div class="srow">${modeSeg}${rangeCtl}</div>
   ${x.rt ? RV.rtChips(x.rt.st, x.rt.sug) : ''}
   ${x.lh ? lhBar(x.lh) : ''}<div class="mline">${mlineHtml}</div>
   <div id="ladc">${x.guide ? x.guideHtml : x.ladder ? ladderCard(x.ladder) : ''}</div>
   <div id="drillbox"></div>
   <div id="joinw" class="joinw"></div>
   ${x.scored ? `<div class="blk stripw${x.mapOpen ? '' : ' fold'}" id="stripw"></div>` : ''}
   <div class="blk tlw"><div class="tlh"><b id="phName"></b><span class="meta" id="phMeta"></span><span class="sp"></span><span class="path" id="path"></span>${stf && m !== 'perf' ? '<button class="btn ghost sm" data-act="sg" data-x="howto" id="howBtn">How to read</button>' : ''}</div><div class="chln" id="chln" hidden></div>${x.nxp ? '<div class="nxslot" id="nxslot"></div>' : ''}<div class="tlbox" id="tl"></div>${rtLane(x)}<div id="fpan"></div></div>${rtBelow(x)}
   <div class="eyebar" id="eyebar"${m === 'perf' || x.view === 'blank' ? ' hidden' : ''}><span class="meta" id="eyeLine">No letters. Hold the eye to see them; let go and they are gone.</span><button class="eyebtn" id="eyeBtn" data-eye aria-label="Hold to see the note letters" title="Hold to see the note letters (on a computer: hold the \` key)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div>
   <div class="meta fleg" id="fleg" hidden>Fingers: 1 thumb · 2 index · 3 middle · 4 ring · 5 little. Same numbers in both hands.</div>
   
   <div class="ctl" id="ctl">${ctl}</div>
   <div class="fbline"><span class="fb" id="sfb">&nbsp;</span><span class="sp"></span><span class="meta num" id="sst"></span><span class="btns" id="sumBtns"></span></div>
   ${m === 'rhythm' ? '<div class="legend tlg"><span><b class="mk ok">✓</b> on time</span><span><b class="mk early">←</b> early</span><span><b class="mk late">→</b> late</span><span><b class="mk miss">✕</b> missed</span><span><b class="mk short">⇤</b> released early</span></div>' : ''}
   <div id="sres"></div>
   <div id="satw"></div>
   <div id="snext"></div>
   <div id="ppw"></div>
   <div class="blk kbblk" id="kbblk"${x.kbOff ? ' hidden' : ''}><div class="kbtop" id="kbTop"${x.kbCan ? '' : ' hidden'}><span class="meta">Screen piano</span><button class="btn ghost sm" data-act="sg" data-x="kb">Hide</button></div><div class="kb" id="kbw"></div></div>
   <button class="btn ghost sm kbshow" data-act="sg" data-x="kb" id="kbShow"${x.kbOff ? '' : ' hidden'}>Show screen piano</button>
  </div>`;
}

// The play frame (0.62.0, mockup "Fold landscape screens", built on Viktor's word 2026-12-16 11:49 PM ET "начинай делать
// уже в осн"): on a landscape screen 700 px wide or more nothing scrolls while he plays. Top line (close, title + status,
// Right | Left | Both in quick access as he asked, ?, Start Learning, MIDI), a thin bar map, the stage with the staff or
// timeline (two lines on the staff, the line being read never moves), one line of words, the dock. Everything else is in
// the Setup side sheet; results and the Next card rise in a sheet over the lower line after a run. Same ids as the
// scrolling layout, so the painters do not care which one is on screen. Nothing is removed.
function songFrameHtml(a) {
  const { S, s, c, m, x, chip, mlineHtml, modeSeg, handSeg, ph, opts, bs, sw, tempo, delay, vseg, stf, guides } = a;
  const P = S.sp;
  const eye = `<span class="eyebar" id="eyebar"${m === 'perf' || x.view === 'blank' ? ' hidden' : ''}><button class="eyebtn" id="eyeBtn" data-eye aria-label="Hold to see the note letters" title="Hold to see the note letters (on a computer: hold the \` key)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button></span>`;
  const bpmSet = `<span class="bpmset meta"><button class="btn sq" data-act="song-bpm" data-v="-5" aria-label="5 bpm slower">−</button><input type="number" class="num" id="tpb" inputmode="numeric" enterkeyhint="done" min="${BPM_MIN}" max="${BPM_MAX}" step="1" value="${Math.round((s.bpm * tempo) / 100)}" data-act="song-bpmv" aria-label="Tempo in bpm"><span>bpm</span><button class="btn sq" data-act="song-bpm" data-v="5" aria-label="5 bpm faster">+</button></span>`;
  const tempoPct = `<span class="tempo meta">Tempo <span class="num" id="tpv">${Math.round(tempo)}%</span><input type="range" min="25" max="100" step="5" value="${Math.min(100, tempo)}" data-act="song-tempo" aria-label="Tempo in percent"></span>`;
  const metro = `<span class="metro meta"${S.pianoClick ? ' title="The piano clicks (Settings › Metronome on piano)"' : ''}>Metronome <button class="sw" role="switch" aria-checked="${!!c.metro}" data-act="song-metro" aria-label="Metronome"></button><button class="btn sq ghost mtgear" data-act="mt-open" aria-label="Metronome settings" title="Metronome settings: tempo, tap tempo, sound, subdivisions, count-in">⚙</button></span>`;
  const msrc = '<span class="msrc" id="msrc"></span>';
  const open = !!S.fsetup;
  const setupBtn = `<button class="btn" data-act="fsetup" id="setupBtn" aria-expanded="${open}">Setup</button>`;
  const scope = scopeSeg(x);
  let dock, set;
  if (m === 'notes') {
    dock = `<button class="btn" data-act="song-restart" id="runBtn">Restart</button><button class="btn" data-act="song-listen" id="lsBtn">Listen</button>${bpmSet}${metro}`;
    set = `${vseg([['tl', 'Timeline'], ['staff', 'Staff']])}<div class="frow">${sw('sg', c.fingers !== false, 'Fingers', ' data-x="fingers"')}${stf ? guides : ''}</div>${tempoPct}${msrc}`;
  } else if (m === 'recall') {
    dock = `<button class="btn pri" data-act="sg" data-x="hint" id="hintBtn">Hint</button><button class="btn" data-act="song-listen" id="lsBtn">Listen</button><button class="btn" data-act="song-restart" id="runBtn">Restart</button>`;
    set = `${vseg([['blank', 'Blank'], ['staff', 'Staff']], !!(x.mem && x.mem.fade !== 'off'))}<span class="meta">Hint and Listen both count as help: the run is kept but not counted.</span>${x.mem ? memCtl(x.mem) : ''}`;
  } else if (m === 'rhythm' && x.rt && x.rt.own) {
    dock = `<button class="btn pri" data-act="rt" data-x="go" id="runBtn">${x.rt.main}</button>${bpmSet}${RT_GEAR}`;
    set = `${x.rt.st !== 'see' ? vseg([['tl', 'Timeline'], ['staff', 'Staff'], ['blank', 'Blank']]) : ''}<div class="frow">${stf ? guides : ''}</div>${tempoPct}${delay}`;
  } else if (m === 'rhythm') {
    dock = `<button class="btn pri" data-act="song-start" id="runBtn">Start</button><button class="btn" data-act="song-listen" id="lsBtn">Listen</button>${bpmSet}${metro}`;
    set = `${vseg([['tl', 'Timeline'], ['staff', 'Staff'], ['blank', 'Blank']])}<div class="frow">${stf ? guides : ''}</div>${tempoPct}${msrc}${delay}`;
  } else {
    dock = `<button class="btn pri" data-act="song-start" id="runBtn">Start</button>${scope}${bpmSet}${metro}`;
    set = `${tempoPct}${msrc}${delay}`;
  }
  const range = m === 'perf' ? '' : `<div class="seg" id="phSeg">${ph}<button aria-pressed="${P.from === 0 && P.to === bs.length}" data-act="song-all">All</button></div>
    <label class="bars meta">Bars <select data-act="song-from" aria-label="From bar">${opts(P.from, 0)}</select>–<select data-act="song-to" aria-label="To bar">${bs.map((b) => `<option value="${b.i + 1}" ${b.i + 1 === P.to ? 'selected' : ''} ${b.i + 1 <= P.from ? 'disabled' : ''}>${b.i + 1}</option>`).join('')}</select></label>`;
  const sec = (t, h) => `<div class="fsec"><p class="cap">${t}</p>${h}</div>`;
  const setup = `<aside class="fsetup${open ? ' open' : ''}" id="fsetup" aria-label="Setup"><div class="fshead"><b>Setup</b><span class="sp"></span><button class="btn sq" data-act="fsetup" aria-label="Close setup">×</button></div><div class="fsbody">
    ${sec('Stage', `<div class="srow">${modeSeg}</div><div class="mline">${mlineHtml}</div>`)}
    ${range ? sec('Bars', `<div class="srow">${range}</div>`) : ''}
    ${sec('View', `${set}${stf && m !== 'perf' ? '<button class="btn ghost sm" data-act="sg" data-x="howto" id="howBtn">How to read</button>' : ''}<div class="frow">${sw('sg', !x.kbOff, 'Screen piano', ' data-x="kb"')}${x.scored ? sw('sg', x.mapOpen, 'Bar map open', ' data-x="map"') : ''}</div><div class="meta fleg" id="fleg" hidden>Fingers: 1 thumb · 2 index · 3 middle · 4 ring · 5 little. Same numbers in both hands.</div>`)}
    ${x.lh ? sec('Left hand', lhBar(x.lh)) : ''}
    ${sec('Practice', '<div id="seamw"></div><div id="joinw" class="joinw"></div>')}
    ${x.scored ? sec('Progress', '<div id="satw"></div><div id="ppw"></div>') : '<div id="satw"></div><div id="ppw"></div>'}
  </div></aside>`;
  return `<div class="top ftop"><button class="btn sq" data-go="songs" aria-label="Close">×</button><div class="ftt"><h1>${esc(s.title)}</h1><div class="fst"><b id="phName"></b><span class="meta" id="phMeta"></span><span class="path" id="path"></span></div></div>${handSeg}<button class="btn sq" data-act="why" aria-label="I don't understand" title="I don't understand">?</button>${x.gl ? `<button class="btn pri gltop" data-act="gd" data-x="open" data-v="${esc(s.id)}">Start Learning</button>` : ''}${chip}</div>
  <div class="scroll songsc frame${x.guide ? ' inles' : x.ladder ? ' inles' + (x.ladder.ctl ? ' ctlon' : '') : ''}${x.kbOff ? '' : ' kbon'}${rtCls(x)}">
   ${x.scored ? `<div class="stripw${x.mapOpen ? '' : ' fold'}" id="stripw"></div>` : ''}
   ${x.rt ? RV.rtChips(x.rt.st, x.rt.sug) : ''}
   <div id="ladc">${x.guide ? x.guideHtml : x.ladder ? ladderCard(x.ladder) : ''}</div>
   <div id="drillbox"></div>
   <div class="fstage tlw" id="fstage"><div class="chln" id="chln" hidden></div>${x.nxp ? '<div class="nxslot" id="nxslot"></div>' : ''}<div class="tlbox" id="tl"></div>${rtLane(x)}<div id="fpan"></div>
    <div class="blk kbblk" id="kbblk"${x.kbOff ? ' hidden' : ''}><div class="kbtop" id="kbTop" hidden></div><div class="kb" id="kbw"></div></div><button class="kbshow" id="kbShow" hidden></button>
    <div class="rsheet min" id="rsheet"><button class="btn ghost sm rshide" data-act="rshide" aria-label="Hide results">Hide</button><div id="sres"></div><div id="snext"></div>${m === 'rhythm' ? '<div class="legend tlg"><span><b class="mk ok">✓</b> on time</span><span><b class="mk early">←</b> early</span><span><b class="mk late">→</b> late</span><span><b class="mk miss">✕</b> missed</span><span><b class="mk short">⇤</b> released early</span></div>' : ''}<div class="rsbar"><span class="sp"></span><button class="btn ghost sm" data-act="fsetup" data-v="progress">Progress</button></div></div>
   </div>
   ${rtBelow(x)}
   <div class="fline"><span class="fb" id="sfb">&nbsp;</span><span class="meta" id="eyeLine">No letters. Hold the eye to see them; let go and they are gone.</span><span class="meta num" id="sst"></span><span class="btns" id="sumBtns"></span><button class="btn sm rsshow" data-act="rshide" hidden id="rsShow" aria-expanded="false">Results</button></div>
   <div class="dock ctl" id="ctl">${dock}<span class="sp"></span>${eye}${setupBtn}</div>
   ${setup}
  </div>`;
}

// Where the metronome clicks (0.23.0), next to the Metronome switch: the app or the piano's own metronome (the option of
// Settings › Piano, switched in place). x: { show (a piano is connected), piano (the option is on), note (its state, or '') }
export function metroSrc(x) {
  if (!x.show) return '';
  return `<span class="seg" title="Where the metronome clicks">${[['app', 'App click'], ['piano', 'Piano click']].map(([v, l]) => `<button aria-pressed="${(v === 'piano') === !!x.piano}" data-act="sg" data-x="msrc" data-v="${v}">${l}</button>`).join('')}</span>${x.note ? `<span class="meta">${esc(x.note)}</span>` : ''}`;
}

// Result block of a Rhythm run. r = { pass, sc (rhythmScore), lad: text, tempoLine, where }
export function rhythmResult(r) {
  const sc = r.sc, pct = sc.total ? Math.round((100 * sc.onBeat) / sc.total) : 0;
  const held = sc.lengths.total - sc.lengths.short;
  const tw = sc.tempo ? sc.tempo[0].toUpperCase() + sc.tempo.slice(1) : '—';
  const cg = r.chg && r.chg.total ? `<div><div class="kpi">${r.chg.on} of ${r.chg.total}</div><div class="meta">chord changes on time${r.chg.late ? ` · <b>bar ${r.chg.late.bar + 1} late</b>` : ''}</div></div>` : '';
  return `<div class="blk"><div class="vrow"><span class="verdict ${r.pass ? 'ok' : 'no'}">${r.pass ? 'Pass' : 'Not yet'}</span><span class="meta">${esc(r.lad)}</span></div>
   <div class="res${cg ? ' r4' : ''}"><div><div class="kpi">${sc.onBeat} of ${sc.total}</div><div class="meta">on the beat (${pct} %)</div></div>${cg}<div><div class="kpi">${sc.lengths.total ? held + ' of ' + sc.lengths.total : '—'}</div><div class="meta">long notes held${sc.lengths.short ? ` · <b>${sc.lengths.short} released early</b>` : ''}</div></div><div><div class="kpi">${tw}</div><div class="meta">${esc(r.tempoLine)}</div></div></div>
   <div class="meta">Missed ${sc.missed} · extra ${sc.extra}. Pass = at most 1 missed note, at most 1 extra, at least 85 % on the beat.${r.where ? ' ' + esc(r.where) : ''}</div></div>`;
}

// Result block of a Performance run. r = perfScore result + { first, line, tempoLine, where }
export function perfResult(r) {
  const chip = !r.first ? ['mut', 'Practice run'] : r.pass ? ['ok', 'Pass'] : ['no', 'Not yet'];
  const st = r.stops.length;
  return `<div class="blk"><div class="vrow"><span class="verdict ${chip[0]}">${chip[1]}</span><span class="meta">${esc(r.line)}</span></div>
   <div class="res"><div><div class="kpi">${Math.round(r.notes * 100)} %</div><div class="meta">right notes</div></div><div><div class="kpi">${Math.round(r.onBeatShare * 100)} %</div><div class="meta">on the beat</div></div><div><div class="kpi">${st}</div><div class="meta">${st ? (st === 1 ? 'stop' : 'stops') + ' · ' + r.stops.map((x) => 'bar ' + (x.bar + 1) + ', ' + (x.ms / 1000).toFixed(1) + ' s').join('; ') : 'stops'}</div></div></div>
   <div class="meta">Tempo: ${esc(r.tempoLine)}. Pass = no stops, 90 % of notes right and 85 % on the beat.${r.where ? ' ' + esc(r.where) : ''}</div></div>`;
}

// Next card after a run: the step, its reason, the step and "again".
export function nextCard(st, againLabel) {
  const w = stepWords(st);
  return `<div class="nextc"><p class="cap" style="margin:0">Next</p><div class="h2">${esc(w.cap.replace('Next · ', '') + ' · ' + w.title)}</div><div class="why">${esc(st.why)}</div><div class="btns">${st.drill ? `<button class="btn pri" data-act="sg" data-x="hpair" data-v="${esc(st.drill.join('>'))}">Drill ${esc(st.drill.join(' → '))}</button>` : ''}<button class="btn${st.drill ? '' : ' pri'}" data-act="sg" data-x="next">${esc(w.btn)}</button><button class="btn" data-act="song-restart">${esc(againLabel)}</button>${st.alt && st.alt.mode === 'r' ? `<button class="btn" data-act="sg" data-x="alt">Rhythm at ${st.alt.tempo} %</button>` : ''}</div></div>`;
}

// Bar sheet: per hand the pattern, the bars that share it, its level; both hands per mode; Loop.
export function barSheet(song, info) {
  const LVC = ['', 'lv1', 'lv1', 'lv2'];
  const notes = (h) => song.notes.filter((n) => n.h === h && n.t >= E.bars(song)[info.bar].t - 1e-6 && n.t < E.bars(song)[info.bar].t + E.bars(song)[info.bar].len - 1e-6).sort((a, b) => a.t - b.t).map((n) => E.songLabel(song, n.m)).join(' ');
  const ranges = (arr) => { const out = []; let s = arr[0], p = arr[0]; for (const b of arr.slice(1).concat([null])) { if (b === p + 1) { p = b; continue; } out.push(s === p ? `${s + 1}` : `${s + 1}–${p + 1}`); s = p = b; } return out.join(', '); };
  const row = (h) => {
    const x = info.hands[h];
    if (!x) return '';
    const others = x.bars.filter((b) => b !== info.bar);
    const pn = h === 'L' && song.pat ? ' · ' + E.patName(song, song.pat) : '';
    const chs = h === 'L' && song.lhp ? E.harmSegs(song).filter((c) => c.bar === info.bar).map((c) => c.c).filter((c, i, a) => a.indexOf(c) === i).join(' then ') + ' · ' : '';
    return `<div class="row"><div class="g"><div class="t"><span class="hand ${h === 'R' ? 'r' : 'l'}">${h === 'R' ? 'Right' : 'Left'}${esc(pn)} · ${esc(x.p)}</span> <span class="meta">${esc(chs + notes(h))}</span></div><div class="meta">${others.length ? `Same as ${others.length === 1 ? 'bar' : 'bars'} ${ranges(others)}: progress is shared (${x.bars.length} bars)` : 'Only in this bar'}${h === 'R' && song.base ? ' · kept for every left-hand pattern' : ''}</div></div><span class="lvchip ${LVC[x.lv]}">${E.STRIP_LEVELS[x.lv]}</span></div>`;
  };
  const md = (k, l) => { const v = info.modes[k]; return l + ' ' + (v ? v.clean + '/' + v.runs : '—'); };
  const both = info.both === 'B' ? `<div class="row"><div class="g"><div class="t"><span class="hand b">Both</span></div><div class="meta">Clean runs: ${[md('n', 'Learn'), md('c', 'Recall'), md('r', 'Rhythm'), md('p', 'Performance')].join(' · ')}</div></div><span class="lvchip ${LVC[Math.max(0, info.lvB)]}">${E.STRIP_LEVELS[Math.max(0, info.lvB)]}</span></div>` : `<div class="row"><div class="g"><div class="meta">Clean runs: ${[md('n', 'Learn'), md('c', 'Recall'), md('r', 'Rhythm'), md('p', 'Performance')].join(' · ')}</div></div></div>`;
  const from = Math.max(0, info.bar - 1), to = Math.max(from + 2, info.bar + 1);
  return `<div class="h2">Bar ${info.bar + 1}</div><div class="blk flush">${row('R')}${row('L')}${both}</div>
   <p class="meta" style="margin:0">Per bar, per hand, per mode the app keeps runs, clean runs, errors and the last time. They survive when old runs are trimmed.</p>
   <div class="btns eq"><button class="btn" data-act="sheet" data-v="">Close</button><button class="btn pri" data-act="sg" data-x="barloop" data-from="${from}" data-to="${Math.min(to, E.bars(song).length)}">Loop ${barsText(from, Math.min(to, E.bars(song).length)).toLowerCase()}</button></div>`;
}

// Delay calibration sheet. c = { st: 'tap'|'ok'|'bad', taps, ms, spread, old }
export function calSheet(c) {
  // three steps (0.64.0): sound delay (phone clicks), piano click delay (the piano's own metronome), check
  const pmName = c.kind === 'pm', what = pmName ? 'Piano click delay' : c.kind === 'check' ? 'Check' : 'Delay calibration';
  const more = `<div class="btns eq">${c.canPm && !pmName ? '<button class="btn" data-act="sg" data-x="calpm">Piano click delay</button>' : ''}${c.kind !== 'check' ? '<button class="btn" data-act="sg" data-x="calchk">Check</button>' : ''}</div>`;
  let body;
  if (c.st === 'tap' && !c.ready) body = `<div class="cal"><div class="big">…</div></div><p class="meta" style="margin:0;text-align:center">Waiting for the piano's metronome.</p><div class="btns eq"><button class="btn" data-act="sg" data-x="calstop">Cancel</button></div>`;
  else if (c.st === 'tap') body = `<div class="taps">${Array.from({ length: 8 }, (_, i) => `<i class="${i < c.taps ? 'on' : i === c.taps ? 'now' : ''}"></i>`).join('')}</div><div class="cal"><div class="big">${c.taps} of 8</div></div><p class="meta" style="margin:0;text-align:center">Play any key on the piano exactly with each click${c.piano ? ' of the piano' : ''}.</p><div class="btns eq"><button class="btn" data-act="sg" data-x="calstop">Cancel</button></div>`;
  else if (c.st === 'chk') body = `<div class="cal"><div class="big">${c.chk.after > 0 ? '+' : ''}${c.chk.after} ms</div></div><p class="meta" style="margin:0;text-align:center">Your taps against the ${c.piano ? 'piano' : 'phone'} click: ${Math.abs(c.chk.before)} ms ${c.chk.before >= 0 ? 'after' : 'before'} it as they arrive, ${Math.abs(c.chk.after)} ms ${c.chk.after >= 0 ? 'after' : 'before'} it with the ${c.lat} ms correction (${c.chk.n} taps). Within ±30 ms is good.</p><div class="btns eq"><button class="btn" data-act="sg" data-x="${c.piano ? 'calpm' : 'cal'}">Calibrate again</button><button class="btn pri" data-act="mt-cal">Done</button></div>`;
  else if (c.st === 'ok') body = `<div class="cal"><div class="big">${c.ms} ms</div></div><p class="meta" style="margin:0;text-align:center">${pmName ? `Your note reaches the app ${c.ms} ms after the piano's click as the app places it` : `Your note reaches the app ${c.ms} ms after the click you hear`} (middle of ${c.n} taps, spread ${c.spread} ms). Saved for this device. ${pmName ? 'Runs with Piano click' : 'Rhythm and Performance'} shift every note by this much.</p><div class="btns eq"><button class="btn" data-act="sg" data-x="${pmName ? 'calpm' : 'cal'}">Again</button><button class="btn pri" data-act="mt-cal">Done</button></div>${more}`;
  else body = `<div class="cal"><div class="big" style="color:var(--warn)">Too uneven</div></div><p class="meta" style="margin:0;text-align:center">${c.n < 6 ? `Only ${c.n} of 8 taps came with a click` : `Taps were spread over ${c.spread} ms`}, so the delay is not clear. Keep ${c.old} ms, or try again and play with the click, not after it.</p><div class="btns eq"><button class="btn" data-act="mt-cal">Keep ${c.old} ms</button><button class="btn pri" data-act="sg" data-x="${c.kind === 'pm' ? 'calpm' : c.kind === 'check' ? 'calchk' : 'cal'}">Try again</button></div>`;
  const intro = pmName ? "The piano's own metronome clicks 8 times. The app only estimates when it clicks, so this measures that and the MIDI delay together. About 10 seconds." : c.kind === 'check' ? 'Play 8 notes with the click. The app shows how far off they are before and after the correction.' : "The app clicks 8 times through this device's speaker. Bluetooth MIDI and the speaker both add delay; this measures both together. About 10 seconds.";
  return `<div class="h2">${what}</div><p class="meta" style="margin:0">${intro}</p>${body}`;
}

// Import sheet: one row per track with notes, hand choice per track, title, phrase length.
export function vImportSheet(S) {
  const I = S.imp;
  const rows = I.mid.tracks.filter((t) => t.notes.length).map((t) => {
    const lo = Math.min(...t.notes.map((n) => n.m)), hi = Math.max(...t.notes.map((n) => n.m));
    const opts = [['R', 'Right'], ['L', 'Left'], ['S', 'Split at C4'], ['-', 'Skip']];
    return `<div class="row"><div class="g"><div class="t">${esc(t.name || 'Track ' + (t.index + 1))}</div><div class="meta">${t.notes.length} notes · ${E.noteLabel(lo)}–${E.noteLabel(hi)} · channel ${t.channels.map((c) => c + 1).join(', ')}</div></div>
      <div class="seg">${opts.map(([v, l]) => `<button aria-pressed="${I.assign[t.index] === v}" data-act="imp-hand" data-t="${t.index}" data-v="${v}">${l}</button>`).join('')}</div></div>`;
  }).join('');
  const sig = I.mid.timeSigs[0], bpm = Math.round(60000000 / I.mid.tempos[0].us);
  return `<div class="h2">Import MIDI</div><p class="meta" style="margin:0">${sig.num}/${sig.den} · ${bpm} bpm${I.mid.tempos.length > 1 ? ' · ' + I.mid.tempos.length + ' tempo changes' : ''}. MIDI files rarely mark hands reliably: check which track is which.</p>
   <label class="meta">Title <input class="inp" id="impTitle" value="${esc(I.title)}"></label>
   <div class="blk flush" style="max-height:40vh;overflow:auto">${rows}</div>
   <div class="row" style="border:0">${'<div class="g"><div class="t">Phrase length</div><div class="meta">Up to this many bars; breaks at rests</div></div>'}<div class="seg">${[2, 4].map((v) => `<button aria-pressed="${I.max === v}" data-act="imp-max" data-v="${v}">${v} bars</button>`).join('')}</div></div>
   <div class="btns eq"><button class="btn" data-act="sheet" data-v="">Cancel</button><button class="btn pri" data-act="imp-go">Import</button></div>`;
}

/* ---------- Accompaniment (0.20.0, redesign stage 6; mockup approved 2026-12-10) ---------- */
const DOWN = '<path d="M6 9l6 6 6-6"/>';
const TAGC = { ok: 'ok', now: 'now', ahead: 'ahead', ready: '' };
// Memory modes of Recall (thread F): the help the staff gives (Notes, Heads, First notes, None; a try with notes on the screen is
// practice, only None is from memory), whether the help fades by itself, and where a try starts. m = { fade, auto, start,
// canStart (the range has a bar to start from), line (what the level shows), hint (one line under it) }
export function memCtl(m) {
  const seg = (act, cur, opts, extra = '') => `<div class="seg" ${extra}>${opts.map(([v, l, d]) => `<button aria-pressed="${cur === v}" data-act="sg" data-x="${act}" data-v="${v}"${d ? ' disabled' : ''}>${l}</button>`).join('')}</div>`;
  const fades = E.FADE.map((f) => [f.id, f.label]);
  const starts = [['start', 'First bar'], ['random', 'Random bar', !m.canStart], ['lead', 'Lead-in bar', !m.canStart]];
  return `<div class="memrow" id="memrow"><div class="memg"><span class="meta">Help</span>${seg('fade', m.fade, fades, 'id="fadeSeg"')}</div>
   <div class="memg"><span class="tog meta">Fade by itself<button class="sw" role="switch" aria-checked="${!!m.auto}" data-act="sg" data-x="fadeauto" aria-label="Fade by itself"></button></span></div>
   <div class="memg"><span class="meta">Start</span>${seg('rstart', m.start, starts, 'id="startSeg" title="Random bar: a bar of the range, played to its end. Lead-in bar: the app plays the bar before it first."')}</div><span class="meta memln" id="memln">${esc(m.line)}</span></div>`;
}
// Bars that are not joined yet, one button each (thread F); the drill takes it from there. spots = dspotsOf entries { i, title, why, lhFirst }
export function seamRow(spots) {
  return `<div class="seamrow"><span class="meta">Not joined yet</span>${spots.map((x) => `<button class="btn sm" data-act="sg" data-x="dgo" data-v="${x.i}" title="${esc(x.why)}">${esc(x.title)}${x.lhFirst ? ' · left hand first' : ''}</button>`).join('')}</div>`;
}
// The next left-hand position, small, above the staff (keys without letters; the letters appear with the eye)
export function nextPosHtml(keys, names, bar) {
  const lo = Math.min(...keys), hi = Math.max(...keys), isBlack = (k) => [1, 3, 6, 8, 10].includes(((k % 12) + 12) % 12);
  let a = lo - 1, z = hi + 1;
  while (isBlack(a)) a--;
  while (isBlack(z)) z++;
  while (z - a < 11) { a--; while (isBlack(a)) a--; } // at least a fifth wide
  const whites = []; for (let k = a; k <= z; k++) if (!isBlack(k)) whites.push(k);
  const W = 9, H = 26, w = whites.length * W, set = new Set(keys);
  const pos = new Map(whites.map((k, i) => [k, i]));
  let svg = whites.map((k) => `<rect class="nw${set.has(k) ? ' on' : ''}" x="${pos.get(k) * W}" y="0" width="${W - 1}" height="${H}" rx="1.5"/>`).join('');
  for (let k = a; k <= z; k++) if (isBlack(k) && pos.has(k - 1)) svg += `<rect class="nb${set.has(k) ? ' on' : ''}" x="${pos.get(k - 1) * W + W - 3}" y="0" width="6" height="${Math.round(H * 0.6)}" rx="1"/>`;
  return `<div class="nxp" id="nxp" role="note" aria-label="Next left hand position"><span class="meta">Left hand next · bar ${bar + 1}</span><svg viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" aria-hidden="true">${svg}</svg><span class="nxn eyt">${esc(names)}</span></div>`;
}

// The "Left hand" bar on the song screen. lh = { name, step, st, label, view: 'keys'|'chords', pedal }
export function lhBar(lh) {
  return `<div class="lhbar"><p class="cap">Left hand</p><button class="lhpick" data-act="sg" data-x="pats">${esc(lh.name)}<svg viewBox="0 0 24 24">${DOWN}</svg></button><span class="stag">Step ${lh.step}</span><span class="stag ${TAGC[lh.st] || ''}">${esc(lh.label)}</span><span class="sp"></span>
    <button class="btn ghost" data-act="sg" data-x="chords">Chords</button>
    <div class="seg">${[['keys', 'Keys'], ['chords', 'Chord names']].map(([v, l]) => `<button aria-pressed="${lh.view === v}" data-act="sg" data-x="lhview" data-v="${v}">${l}</button>`).join('')}</div>
    <span class="tog meta">Pedal<button class="sw" role="switch" aria-checked="${!!lh.pedal}" data-act="sg" data-x="pedal" aria-label="Pedal"></button></span></div>`;
}

// A small keyboard (for sheets): states { midi: 'lh'|'root' }, fingers { midi: n }, keys lo..hi.
export function miniKb(states = {}, fingers = {}, lo = 40, hi = 64) {
  const WH = [0, 2, 4, 5, 7, 9, 11], KW = 24, Hh = 130, bh = Hh * 0.62, wh = [];
  for (let m = lo; m <= hi; m++) if (WH.includes(m % 12)) wh.push(m);
  const ix = new Map(wh.map((m, i) => [m, i])), out = [`<svg viewBox="0 0 ${wh.length * KW} ${Hh}" aria-hidden="true">`], txt = [];
  for (const m of wh) { out.push(`<rect class="wk ${states[m] || ''}" x="${ix.get(m) * KW}" y="0" width="${KW}" height="${Hh}" rx="3"/>`); if (m % 12 === 0) txt.push(`<text x="${ix.get(m) * KW + KW / 2}" y="${Hh - 8}">C${m / 12 - 1}</text>`); }
  for (let m = lo; m <= hi; m++) if (!WH.includes(m % 12) && ix.has(m - 1)) out.push(`<rect class="bk ${states[m] || ''}" x="${ix.get(m - 1) * KW + KW * 0.68}" y="0" width="${KW * 0.62}" height="${bh}" rx="2"/>`);
  for (const k in fingers) { const m = +k, w = WH.includes(m % 12); if (!(w ? ix.has(m) : ix.has(m - 1))) continue; const cx = w ? ix.get(m) * KW + KW / 2 : ix.get(m - 1) * KW + KW * 0.99, cy = w ? bh + 10 : 11; txt.push(`<circle class="fc" cx="${cx}" cy="${cy}" r="5.8"/><text class="fn" x="${cx}" y="${cy + 2.8}">${fingers[k]}</text>`); }
  return out.join('') + txt.join('') + '</svg>';
}

// Two bars of one pattern as blocks (pattern picker).
function miniPat(song, pid) {
  const bs = E.bars(song), end = bs[Math.min(2, bs.length) - 1].t + bs[Math.min(2, bs.length) - 1].len;
  const ns = E.lhNotes(song, pid).filter((n) => n.t < end - 1e-6);
  if (!ns.length) return '<svg class="mini" viewBox="0 0 104 40"></svg>';
  const lo = Math.min(...ns.map((n) => n.m)), hi = Math.max(...ns.map((n) => n.m)), span = Math.max(7, hi - lo), W = 104, H = 40, bw = W / end, BL = bs[0].len;
  const g = Array.from({ length: Math.round(end) - 1 }, (_, i) => `<line class="g" x1="${(i + 1) * bw}" x2="${(i + 1) * bw}" y1="${(i + 1) % BL === 0 ? 2 : 14}" y2="${H - 2}"/>`).join('');
  const r = ns.map((n) => `<rect class="n" x="${n.t * bw + 1.5}" y="${H - 7 - ((n.m - lo) / span) * (H - 12)}" width="${Math.max(3, n.d * bw - 3)}" height="4" rx="2"/>`).join('');
  return `<svg class="mini" viewBox="0 0 ${W} ${H}" aria-hidden="true">${g}${r}</svg>`;
}

// Pattern picker. states = E.patternStates(...); cur = pattern in use; sel = the row tapped.
export function patSheet(song, states, cur, sel) {
  const rows = states.map((x) => `<button class="prow${x.id === cur ? ' cur' : ''}" aria-pressed="${x.id === sel}" data-act="sg" data-x="psel" data-v="${x.id}">${miniPat(song, x.id)}<div><div class="t">${esc(x.name)} <span class="stag">Step ${x.step}</span><span class="stag ${TAGC[x.st] || ''}">${esc(x.label)}</span></div><div class="d">${esc(x.d)}</div>${x.st === 'ahead' && x.id === sel ? `<div class="w">Needs ${esc(x.waits.join(', '))}. You can still use it: the app puts a 2-minute drill of it right before the piece.</div>` : ''}</div><span class="btn ghost" data-act="sg" data-x="plisten" data-v="${x.id}">Listen</span></button>`).join('');
  const x = states.find((q) => q.id === sel) || states[0];
  const seg = E.harmSegs(song)[0], ns = E.lhNotes(song, x.id).filter((n) => n.t < seg.t + seg.d - 1e-6), fg = {}, st = {};
  ns.forEach((n) => { fg[n.m] = n.f; st[n.m] = 'lh'; });
  const keys = ns.filter((n, i, a) => a.findIndex((q) => q.m === n.m) === i).map((n) => E.songLabel(song, n.m) + ' (' + n.f + ')').join(' · ');
  const lo = Math.min(40, ...ns.map((n) => n.m)), hi = Math.max(64, ...ns.map((n) => n.m));
  const use = x.id === cur ? '<button class="btn" data-act="sheet" data-v="">Keep</button>' : `<button class="btn pri" data-act="sg" data-x="puse" data-v="${x.id}">${x.st === 'ahead' ? 'Use anyway · adds a short drill' : 'Use ' + esc(x.name)}</button>`;
  return `<div class="h2">Left hand in ${esc(song.title)}</div><p class="meta" style="margin:0">Pick how the left hand accompanies the melody. Listen plays bars 1–4 with the melody. Progress is kept per pattern; switching back loses nothing.</p>
   <div class="plist">${rows}</div>
   <div class="pdet"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>${esc(x.name)} on ${esc(seg.c)}</b><span class="meta">${esc(keys)}</span></div><div class="kb">${miniKb(st, fg, lo - (lo % 12 === 0 ? 0 : 0), hi)}</div>
   <div class="meta">Right hand stays as learned. Left hand and both hands start fresh for this pattern; bars that are the same are learned once.</div></div>
   <div class="btns eq"><button class="btn" data-act="sheet" data-v="">Close</button>${use}</div>`;
}

// Chords of the piece in root position. chords = [{ name, keys: [midi] }]
export function chordSheet(song, chords, move) {
  const cards = chords.map((c) => { const st = {}, fg = {}; c.keys.forEach((m, i) => { st[m] = i ? 'lh' : 'root'; fg[m] = [5, 3, 1][i]; }); const lo = Math.min(40, ...c.keys), hi = Math.max(64, ...c.keys); return `<div class="chc"><div class="nm">${esc(c.name)}</div><div class="meta">${c.keys.map((m) => E.songLabel(song, m)).join(' ')} · fingers 5 3 1</div><div class="kb">${miniKb(st, fg, lo, hi)}</div></div>`; }).join('');
  return `<div class="h2">Chords in ${esc(song.title)}</div><p class="meta" style="margin:0">Root position only: the lowest key is the chord's name, then the third and the fifth. Outlined key = root.</p><div class="chgrid">${cards}</div><div class="note2">${esc(move)} Close position and inversions (fewer moves) come at step 5.</div><button class="btn" data-act="sheet" data-v="">Close</button>`;
}

// Balance (observation): b = accomp.js balance(); from = first bar of the range, n = bars in it.
export function balanceBlock(b, from, n) {
  const cells = Array.from({ length: n }, (_, i) => `<span class="${b.loud.includes(from + i) ? 'w' : b.bars.includes(from + i) ? 'k' : ''}"></span>`).join('');
  const L = b.loud.length;
  return `<div class="obs"><div class="hd"><b>Balance</b><span class="stag">Observation, not graded</span></div>
    <div class="two"><span>Melody</span><i class="r" style="width:${b.rh * 2.4}px"></i><b>${b.rh}</b><span>Left hand</span><i class="l" style="width:${b.lh * 2.4}px"></i><b>${b.lh}</b></div>
    <div class="meta">How hard the keys were struck: the median MIDI velocity per hand, 1 to 127.${L ? ` The left hand was louder than the melody in <b class="hi">${L} of ${b.bars.length} bars</b> (yellow). Try the left hand lighter, the melody on top.` : ' The melody was on top in every bar.'}</div>
    <div class="cells" style="grid-template-columns:repeat(${n},1fr)">${cells}</div>
    <div class="meta" style="font-size:12px">From step 5 this becomes a skill: melody louder in 13 of 16 bars, two runs in a row. The FP-10 sends velocity with every key, so nothing else is needed.</div></div>`;
}

// Pedal (observation): p = accomp.js pedalCheck().
export function pedalBlock(p) {
  const body = !p.used ? 'The pedal was not pressed in this run. Press it right after each chord and lift it exactly as the next chord sounds.'
    : p.blur.length ? `Changed in time at <b class="hi">${p.ok} of ${p.total}</b> chord changes. Held through the change in bar${p.blur.length > 1 ? 's' : ''} ${p.blur.map((x) => x + 1).join(' and ')} (yellow on the timeline): the two chords blurred. Lift exactly as the new chord sounds, press again right after.`
      : `Changed in time at all ${p.total} chord changes.`;
  return `<div class="obs"><div class="hd"><b>Pedal</b><span class="stag">Observation, not graded</span><span class="stag">Step 5</span></div><div class="meta">${body}</div><div class="meta" style="font-size:12px">From the piano's pedal signal (CC64). The app sees down or up, not half pedal.</div></div>`;
}

// Piece lesson (0.26.0): the ladder card above the bars while a session's lesson runs. l = app.js ladInfo():
// { rows: [{ t, sub, k: done | cur | todo | skip }], n, title, sub, count, why, warn, listen, off (0.40.3: the bars on
// screen are not the step's: a line and Back to step n), goal, open, ctl }
// 0.40.4 (Viktor 2026-12-13 "Шапка слишком громадная"): folded by default to one line of steps (done ✓ and later steps
// as numbers, the current step with its name), the lesson goal beside it, the step title + count, the why on one line,
// the warning. Tapping the steps or the why opens the full card (cfg.song.ladOpen, l.open). "Bars · hands" (l.ctl) shows
// the mode / bars / hands controls the lesson hides (cfg.song.lesCtl).
export function ladderCard(l) {
  const rows = l.rows.map((r, i) => `<span class="lstep ${r.k}" title="${esc(r.t + ' · ' + r.sub)}"><span class="d">${r.k === 'done' ? '✓' : r.k === 'skip' ? '–' : i + 1}</span><span class="g"><b>${esc(r.t)}</b><span class="s">${esc(r.sub)}</span></span></span>`).join('');
  const btns = l.off ? `<div class="lwarn">${esc(l.off)}</div><div class="btns"><button class="btn pri" data-act="lad" data-v="back">Back to step ${l.n}</button></div>` : l.listen ? '<div class="btns"><button class="btn" data-act="lad" data-v="again">Play again</button><button class="btn" data-act="lad" data-v="skip">I remember · skip</button></div>' : '';
  const goal = l.goal ? `<span class="lgoal">${esc(l.goal)}</span>` : '';
  return `<div class="blk ladc${l.open ? ' open' : ''}"><div class="lrow"><button class="lsteps" data-act="sg" data-x="ladopen" aria-expanded="${!!l.open}" aria-label="Lesson steps">${rows}${goal}<span class="car">▾</span></button><button class="btn ghost sm lctl" data-act="sg" data-x="lesctl" aria-pressed="${!!l.ctl}">Bars · hands</button></div><div class="lnow"><div class="lt"><b>${l.n} · ${esc(l.title)}</b>${l.sub ? `<span class="lsub">↳ ${esc(l.sub)}</span>` : ''}<span class="sp"></span><span class="lcount">${esc(l.count)}</span></div><button class="meta lwhy" data-act="sg" data-x="ladopen">${esc(l.why)}</button>${l.warn ? `<div class="lwarn">${esc(l.warn)}</div>` : ''}${btns}</div></div>`;
}

// Finger picker (0.37.0, mockup "Change a finger"): under the staff, for the notes of the column tapped. One row per key
// (a chord: each key its own finger), 1-5 and Original; back to the original for the bar or the whole piece.
// x: { title, rows: [{ lbl, f (in use), orig, mine }], bar (1-based), barMine, allMine }
export function fingerPanel(x) {
  const rows = x.rows.map((r, i) => `<div class="fprow">${x.rows.length > 1 ? `<span class="fpn">${esc(r.lbl)}</span>` : ''}<span class="fpk">${[1, 2, 3, 4, 5].map((f) => `<button class="fpb" aria-pressed="${r.f === f}" data-act="sg" data-x="fpk" data-v="${i}:${f}" aria-label="Finger ${f} for ${esc(r.lbl)}">${f}</button>`).join('')}</span><button class="btn fpo" data-act="sg" data-x="fpo" data-v="${i}"${r.mine ? '' : ' aria-pressed="true"'}>${r.orig ? 'Original: ' + r.orig : 'Original: none'}</button></div>`).join('');
  return `<div class="fpan" role="dialog" aria-label="${esc(x.title)}"><div class="fph"><b>${esc(x.title)}</b><span class="sp"></span><button class="btn ghost sq" data-act="sg" data-x="fpx" aria-label="Close">×</button></div>${rows}<div class="fpr meta"><span>Back to the original:</span><button class="btn ghost sm" data-act="sg" data-x="fpbar"${x.barMine ? '' : ' disabled'}>Bar ${x.bar}${x.barMine ? ' (' + x.barMine + ')' : ''}</button><button class="btn ghost sm" data-act="sg" data-x="fpall"${x.allMine ? '' : ' disabled'}>Whole piece${x.allMine ? ' (' + x.allMine + ')' : ''}</button><span>Your fingers are used in every mode. Progress is not touched.</span></div></div>`;
}

// Trouble spot drill panel (0.45.0): x = { title, why, chips: [{ label, on }], row, need, grew, last, back }
export function drillPanel(x) {
  const chips = x.chips.map((c) => `<span class="dchip${c.on ? ' on' : ''}">${esc(c.label)}</span>`).join('');
  return `<div class="blk drillc"><p class="cap" style="margin:0">Trouble spot</p><div class="dt">${esc(x.title)}</div><div class="meta">${esc(x.why)}</div><div class="dchips">${chips}</div>
   <div class="meta">${x.last ? 'This is the fragment you started from.' : 'Grows one size after ' + x.need + ' clean tries in a row. Now: ' + x.row + ' of ' + x.need + '.'}</div>${x.grew ? `<div class="meta">${esc(x.grew)}</div>` : ''}
   <div class="btns"><button class="btn" data-act="song-unloop">Back to ${esc(x.back.toLowerCase())}</button></div></div>`;
}

// Join hands (0.47.0): the button and, when open, the six steps. j = { open, where, status, line, steps: [{ id, label, sub, on, sug }] }
// lhm (0.51.0): the piece has a left hand to practise on its own, the Left hand memory button sits in the same row.
export function joinBlock(j, lhm) {
  if (!j && !lhm) return '';
  const lb = lhm ? '<button class="btn ghost" data-act="lhm-open">Left hand memory</button>' : '';
  const head = `<div class="jnbar">${j ? `<button class="btn${j.status ? '' : ' ghost'}" data-act="jn-open" aria-expanded="${j.open}">Join hands</button>` : ''}${lb}${j ? `<span class="meta" id="jnst">${esc(j.status)}</span>` : ''}</div>`;
  if (!j || !j.open) return head;
  return head + `<div class="jnbox"><div class="jnh"><b>Join hands · ${esc(j.where)}</b><button class="btn ghost sm" data-act="jn-open">Close</button></div>
    <div class="jngrid">${j.steps.map((s) => `<button class="jnb" aria-pressed="${s.on}" data-act="jn-pick" data-v="${s.id}"><span class="l">${esc(s.label)}${s.sug ? ' <i class="tag">Suggested</i>' : ''}</span><span class="s">${esc(s.sub)}</span></button>`).join('')}</div>
    <div class="meta">${esc(j.line)}</div><div class="meta">Pick any step, nothing is locked. All written notes stay as they are.</div></div>`;
}
