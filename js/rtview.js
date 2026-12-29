// js/rtview.js: the Rhythm Trainer's chips, stage lines and the rhythm lane (Rhythm Trainer plan, stage W2-D, 0.67.0).
// Pure string builders and geometry: no DOM, no clock. The painter is js/app/rtrainer.js.
//
// The lane (mockup "Rhythm Trainer and metronome", approved 2026-12-18 "Почини"): the bars of the range in rows, each bar
// the same width; thick lines on the beats (the bar line thicker, beat 1 shaded), thin lines on the subdivisions, the count
// under them ("1 & 2 & 3 &"); one bar per note as long as the note sounds, right hand green on top, left hand blue below,
// so a key held while the other hand plays is a bar that goes on. No letters: notes by letters stay behind the eye.
import * as E from './engine/index.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EPS = 1e-6;
const f1 = (x) => Math.round(x * 10) / 10;

// The six stages of the trainer (plan "Rhythm Trainer inside Songs"). D builds Listen, See, Tap; E Along, Guided, Alone.
export const RT_STAGES = [['listen', 'Listen'], ['see', 'See'], ['tap', 'Tap'], ['along', 'Along'], ['guided', 'With click'], ['alone', 'Alone']];
export const RT_IDS = RT_STAGES.map(([k]) => k);
export const RT_OWN = ['listen', 'see', 'tap']; // the stages this file's painter runs (no judged run of the song)

// The chip row: the stage on, a dot on the one the app suggests (never forced).
export function rtChips(st, sug) {
  return `<div class="rtchips" id="rtchips" role="tablist" aria-label="Rhythm stage">${RT_STAGES.map(([k, l], i) => `<button class="rtc${st === k ? ' on' : ''}${sug === k && st !== k ? ' sug' : ''}" role="tab" aria-selected="${st === k}" data-act="rt" data-x="stage" data-v="${k}"${sug === k && st !== k ? ' title="Suggested next"' : ''}><span class="n">${i + 1}</span>${l}</button>`).join('')}</div>`;
}

const seg = (x, cur, opts) => `<span class="seg rtseg">${opts.map(([v, l]) => `<button aria-pressed="${cur === v}" data-act="rt" data-x="${x}" data-v="${v}">${l}</button>`).join('')}</span>`;

export const TAP_MODES = [['beats', 'Beats'], ['R', 'Right rhythm'], ['L', 'Left rhythm'], ['both', 'Both']];

// The one line of a stage before he plays (0.105.0). o: { st, err ('learn' | 'perf'), click (does anything click) }
export function stageSay(o) {
  if (o.st === 'listen') return 'Listen once. Follow the marks with your eyes.';
  if (o.st === 'see') return 'Say the count aloud. Tap a beat or a note to hear it.';
  if (o.st === 'tap') return 'Tap the rhythm on any key.';
  if (o.st === 'along') return 'Play with the app.';
  if (o.st === 'guided') return o.click === false ? 'Play the first note: the count starts with it.' : o.err === 'perf' ? 'Play with the click. Nothing stops it.' : 'Play with the click. A big slip stops it.';
  return 'Play alone, without the app.';
}
// The stage after this one, in the order of the tabs (null after Alone)
export const nextStage = (st) => RT_STAGES[RT_IDS.indexOf(st) + 1] || null;

// ⋯ of Listen / See / Tap. o: { st, bars (text), lh (listen hands), tap (tap mode), hands (screen hands) }
export function rtLine(o) {
  if (o.st === 'listen') return `${o.hands === 'B' ? seg('lh', o.lh, [['B', 'Both hands'], ['R', 'Right'], ['L', 'Left']]) : ''}<button class="btn sm" data-act="rt" data-x="mix">Volumes</button><span class="t">The app plays ${esc(o.bars)} with the click and the count, again and again until Stop. Nothing is judged.</span>`;
  if (o.st === 'see') return '<span class="t">Notes on a thick line sound with a click. Notes on a thin line sound on the “and”, between clicks. Drag to move.</span>';
  if (o.st === 'tap') {
    const modes = TAP_MODES.filter(([v]) => v === 'beats' || v === 'both' || o.hands === 'B' || o.hands === v);
    return `${seg('tm', o.tap, modes)}<span class="t">Pitch does not matter. Without the piano, tap the button at the bottom.</span>`;
  }
  return '';
}

// The tap button of the dock (Tap): for a finger when no piano is at hand; the piano's keys work too.
export const tapPad = (txt = 'Tap here') => `<button class="btn rtpad" id="rtpad" data-rtpad aria-label="Tap the rhythm">${esc(txt)}</button>`;

// The count under a grid line: the beat number, or the subdivision ("&", "e & a", "& a").
export function countLabel(c) {
  if (c.lvl < 3) return String(c.k + 1);
  const parts = c.parts || 2;
  if (parts === 2) return '&';
  if (parts === 4) return ['', 'e', '&', 'a'][c.part] || '';
  if (parts === 6) return ['', '', '&', '', 'a', ''][c.part] || '';
  return ['', '&', 'a'][c.part] || '';
}

// The structure of the bars' rhythm for the lane's thin lines: the metronome's choice when he set one, else the shortest
// common value of the notes (clock.js autoSub read as if slow: the lane always shows the "&" the notes need).
export function laneSub(notes, bar, set) {
  if (set === 'off' || set === 1) return 1;
  if (set === 2 || set === 3 || set === 4) return set;
  return E.autoSub(notes, bar, 2000);
}

/* Lane geometry. o: { song, bs, from, to, hands ('B'|'R'|'L'), win, sub, width, big (See: tall rows), notes (optional) }
   Returns { html, rows, per, bw, left, rowH, laneTop(r), xy(beat) → { x, row }, beatAt(x, y), segs, notes, hands, t0, t1 }.
   segs: one per note piece in a row: { i (index in notes), h, x, w, y, hh, a, b (beats the piece covers) }. */
export function laneModel(o) {
  const bs = o.bs, from = o.from, to = Math.min(o.to, bs.length), nb = Math.max(1, to - from);
  const W = Math.max(240, Math.round(o.width || 360));
  const narrow = W < 520;
  const left = narrow ? 20 : 26, right = 6;
  const minBar = o.big ? (narrow ? 150 : 170) : narrow ? 150 : 165;
  const per = Math.max(1, Math.min(nb, Math.floor((W - left - right) / minBar)));
  const rows = Math.ceil(nb / per);
  const bw = (W - left - right) / per;
  const notes = (o.notes || E.winNotes(E.sliceNotes(o.song, from, to, o.hands || 'B', bs), o.win)).slice().sort((a, b) => a.t - b.t || b.m - a.m);
  const hs = o.hands === 'R' || o.hands === 'L' ? [o.hands] : ['R', 'L'].filter((h) => notes.some((n) => n.h === h));
  if (!hs.length) hs.push(o.hands === 'L' ? 'L' : 'R');
  const TOP = 13, LAB = o.big ? 24 : 15, GAPR = 6; // See: the count band under the lane is a strip of beats to tap
  // See: the rows share the height there is (o.height), 120-300 px a row; else a fixed height
  const fit = o.big && o.height ? Math.floor(o.height / rows) - (TOP + LAB + GAPR) : 0;
  const laneH = o.big ? Math.max(120, Math.min(300, fit || (narrow ? 150 : 210))) : hs.length > 1 ? (narrow ? 92 : 112) : narrow ? 62 : 74;
  const rowH = TOP + laneH + LAB + GAPR;
  const H = rows * rowH;
  const laneTop = (r) => r * rowH + TOP;
  const t0 = bs[from].t, t1 = to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[to].t;
  const barOf = (beat) => { let i = from; while (i + 1 < to && bs[i + 1].t <= beat + EPS) i++; return i; };
  const xy = (beat) => {
    const bc = Math.max(t0, Math.min(t1 - EPS, beat)), i = barOf(bc), bi = i - from, row = Math.floor(bi / per), col = bi % per;
    const B = bs[i];
    return { x: left + col * bw + ((bc - B.t) / B.len) * bw, row, bar: i };
  };
  const beatAt = (x, y) => {
    const row = Math.max(0, Math.min(rows - 1, Math.floor(y / rowH)));
    const col = Math.max(0, Math.min(per - 1, Math.floor((x - left) / bw)));
    const i = Math.min(to - 1, from + row * per + col), B = bs[i];
    const fr = Math.max(0, Math.min(1 - EPS, (x - left - col * bw) / bw));
    return B.t + fr * B.len;
  };
  // the lane of a hand inside a row: [top, height]
  const half = (r, h) => {
    const top = laneTop(r) + 4, inner = laneH - 8;
    if (hs.length === 1) return [top, inner];
    const hh = (inner - 6) / 2;
    return h === 'R' ? [top, hh] : [top + hh + 6, hh];
  };
  let s = `<svg class="lane" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMinYMin meet" role="img" aria-label="Rhythm lane">`;
  for (let r = 0; r < rows; r++) {
    const lt = laneTop(r), first = from + r * per, last = Math.min(to, first + per);
    const xr = left + (last - first) * bw;
    s += `<rect class="lbg" x="${left}" y="${lt}" width="${f1(xr - left)}" height="${laneH}" rx="8"/>`;
    if (o.big) s += `<rect class="lbeat" x="${left}" y="${lt + laneH + 2}" width="${f1(xr - left)}" height="${LAB - 2}" rx="5"/>`;
    for (let i = first; i < last; i++) {
      const B = bs[i], bx = left + (i - first) * bw, M = E.metreOf(B);
      s += `<rect class="l1" x="${f1(bx)}" y="${lt}" width="${f1((Math.min(M.unit, B.len) / B.len) * bw)}" height="${laneH}"/>`;
      s += `<text class="lbn" x="${f1(bx + 3)}" y="${lt - 3}">${B.i + 1}</text>`;
      const cl = E.barClicks(B, o.sub || 1);
      const minGap = cl.length > 1 ? (bw * Math.min(...cl.slice(1).map((c, k) => c.b - cl[k].b))) / B.len : bw;
      for (const c of cl) {
        const x = f1(bx + (c.b / B.len) * bw), cls = c.lvl === 0 ? 'lg0' : c.lvl < 3 ? 'lg2' : 'lg3';
        if (c.lvl > 0) s += `<line class="${cls}" x1="${x}" x2="${x}" y1="${lt}" y2="${lt + laneH}"/>`;
        const lab = countLabel(c);
        if (lab && (c.lvl < 3 || minGap >= 13)) s += `<text class="lc${c.lvl < 3 ? ' b' : ''}${c.lvl === 0 ? ' one' : ''}" x="${f1(+x + 3)}" y="${lt + laneH + (o.big ? 17 : 11)}">${lab}</text>`;
      }
      s += `<line class="lg0" x1="${f1(bx)}" x2="${f1(bx)}" y1="${lt}" y2="${lt + laneH}"/>`;
    }
    s += `<line class="lg0" x1="${f1(xr)}" x2="${f1(xr)}" y1="${lt}" y2="${lt + laneH}"/>`;
    for (const h of hs) { const [top, hh] = half(r, h); s += `<text class="lhd ${h === 'R' ? 'rh' : 'lh'}" x="${left - 5}" y="${f1(top + hh / 2 + 4)}">${h}</text>`; }
  }
  // note bars: chords stack inside their hand's lane, the highest key on top
  const segs = [];
  const byT = new Map();
  notes.forEach((n) => { const k = n.h + Math.round(n.t * 48); byT.set(k, (byT.get(k) || 0) + 1); });
  const seen = new Map();
  notes.forEach((n, i) => {
    const k = n.h + Math.round(n.t * 48), cnt = byT.get(k), j = seen.get(k) || 0;
    seen.set(k, j + 1);
    let a = n.t;
    const end = Math.min(t1, n.t + n.d);
    while (a < end - EPS) {
      const p = xy(a), B = bs[p.bar], rowEndBar = Math.min(to, from + (p.row + 1) * per);
      const rowEnd = rowEndBar >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[rowEndBar].t;
      const b = Math.min(end, rowEnd);
      const pb = b >= rowEnd - EPS ? { x: left + (rowEndBar - from - p.row * per) * bw } : xy(b);
      const [top, hh0] = half(p.row, n.h);
      const hh = Math.max(4, hh0 / cnt - (cnt > 1 ? 2 : 0));
      const y = top + j * (hh0 / cnt);
      segs.push({ i, h: n.h, x: f1(p.x + 1), w: f1(Math.max(3, pb.x - p.x - 2)), y: f1(y), hh: f1(hh), a, b, first: a === n.t });
      a = b;
      if (!B) break;
    }
  });
  segs.forEach((g, k) => {
    const c = g.h === 'R' ? 'rh' : 'lh';
    s += `<rect class="lnb ${c}${g.first ? '' : ' cont'}" data-ln="${g.i}" x="${g.x}" y="${g.y}" width="${g.w}" height="${g.hh}" rx="3"/><rect class="lnf ${c}" id="lnf${k}" x="${g.x}" y="${g.y}" width="0" height="${g.hh}" rx="3"/>`;
  });
  for (let r = 0; r < rows; r++) s += `<g class="lmk" id="lmk${r}"></g><line class="lcur" id="lcur${r}" x1="-9" x2="-9" y1="${laneTop(r) - 2}" y2="${laneTop(r) + laneH + 2}" visibility="hidden"/>`;
  s += '</svg>';
  return { html: s, W, H, rows, per, bw, left, rowH, laneH, laneTop, xy, beatAt, segs, notes, hands: hs, t0, t1 };
}

// A tap mark under the lane at the written onset `t` (song beats), `ms` early (−) or late (+); ok = inside the on-time window.
export function markSvg(M, t, ms, beatMs, ok, o = {}) {
  const p = M.xy(t);
  const pxPerBeat = (() => { const q = M.xy(Math.min(M.t1 - 0.01, t + 0.25)); return q.row === p.row && q.x > p.x ? (q.x - p.x) / 0.25 : M.bw / 4; })();
  const dx = Math.max(-M.bw / 2, Math.min(M.bw / 2, (ms / beatMs) * pxPerBeat));
  const y = M.laneTop(p.row) + M.laneH - 7 - (o.lane === 'L' ? 0 : o.lane === 'R' ? 10 : 0);
  const cls = o.miss ? 'miss' : ok ? 'ok' : 'off';
  if (o.miss) return `<circle class="lmx ${cls}" cx="${f1(p.x)}" cy="${y}" r="4"/>`;
  return `<circle class="lmw" cx="${f1(p.x)}" cy="${y}" r="4.5"/><line class="lml ${cls}" x1="${f1(p.x)}" x2="${f1(p.x + dx)}" y1="${y}" y2="${y}"/><circle class="lmd ${cls}" cx="${f1(p.x + dx)}" cy="${y}" r="3.6"/>${o.label ? `<text class="lmt ${cls}" x="${f1(p.x + dx + 6)}" y="${y - 5}">${esc(o.label)}</text>` : ''}`;
}

// the onsets to tap: every click of the bars, the right / left hand's onsets, or both hands' (a chord is one)
export function tapTargets(song, bs, from, to, win, hands, mode) {
  const a = win ? win[0] : bs[from].t, z = win ? win[1] : to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[to].t;
  if (mode === 'beats') return E.grid(bs, from, z, 1).map((c) => bs[from].t + c.b).filter((t) => t >= a - EPS && t < z - EPS);
  const ns = E.winNotes(E.sliceNotes(song, from, to, hands, bs), win).filter((n) => mode === 'both' || n.h === mode);
  return [...new Set(ns.map((n) => Math.round(n.t * 48)))].sort((x, y) => x - y).map((k) => k / 48);
}

// Tap result in words: o = judge output (rjudge judgeRun with tap) and the run's numbers.
export function tapResult(r) {
  if (!r) return '';
  const N = r.numbers;
  if (!N) return '';
  const on = N.rhy.on, played = N.rhy.played, total = N.rhy.total;
  const d = r.dMed; // median ms against the click of the taps on their onset
  const tend = d == null ? '' : Math.abs(d) < 15 ? 'On average right on the click.' : d > 0 ? `On average ${Math.round(d)} ms late.` : `On average ${Math.round(-d)} ms early.`;
  const miss = total - played;
  const lines = [`${on} of ${total} in time.`];
  if (miss || r.extraN) lines.push([miss ? `${miss} not tapped` : '', r.extraN ? `${r.extraN} extra` : ''].filter(Boolean).join(', ') + '.');
  if (r.hitches && r.hitches.length > 1) lines.push(`${r.hitches.length} slips.`);
  if (r.enough && tend) lines.push(tend);
  if (r.hitches && r.hitches[0]) {
    const hz = r.hitches[0], off = r.onsets ? r.onsets.filter((x) => x.t > hz.beat - 1e-6 && x.d != null && Math.abs(x.d) > N.okWin).length : 0;
    lines.push(`In bar ${hz.bar + 1} the taps moved ${Math.round(Math.abs(hz.ms))} ms ${hz.ms > 0 ? 'later' : 'earlier'} and stayed there: one slip${off > 1 ? `, not ${off} ${hz.ms > 0 ? 'late' : 'early'} taps` : ''}.`);
  }
  if (!r.enough) lines.push('Too few taps to say more.');
  return lines.join(' ');
}
