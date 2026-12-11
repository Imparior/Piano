// Song screens: static two-hand timeline (SVG string) and the song list / practice / import markup.
// Pure string builders, no DOM access. The timeline never moves: the whole range is visible, the current step is highlighted.
import * as E from './engine/index.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EPS = 1 / 48;

// opts: { from, to, hands ('R'|'L'|'B'), curT (onset of the current step in wait mode, or null),
//         names, fingers (show labels), playT (Listen position, beats), wrongT (onset where a wrong key was played),
//         st: Map(note -> { press, rel, j, short }) what was played in this run (ms; j = Rhythm verdict),
//         now (ms), beatMs, phT (Rhythm playhead, beats, or null), blank (bars and beats only, no notes: Rhythm Blank view),
//         bad: Set(note) notes with a wrong key in the run (Recall review) }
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
  const HEAD = 20, TRK = o.blank ? 34 : 66, GAP = 8;
  const H = HEAD + TRK * 2 + GAP;
  const x = (t) => (t - t0) * PX;
  const st = o.st || new Map(), now = o.now || 0, bm = o.beatMs || 500;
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
    for (let k = step; k < b.len - EPS; k += step) out.push(`<line class="beat" x1="${x(b.t + k)}" x2="${x(b.t + k)}" y1="${HEAD - 4}" y2="${H}"/>`);
    out.push(`<line class="barl" x1="${x(b.t)}" x2="${x(b.t)}" y1="0" y2="${H}"/><text class="barn" x="${x(b.t) + 5}" y="13">${b.i + 1}</text>`);
  }
  if (o.blank) {
    if (o.phT != null && o.phT >= t0 - EPS) { const px = x(Math.min(o.phT, tEnd)); out.push(`<line class="ph" x1="${px}" x2="${px}" y1="${HEAD - 6}" y2="${H}"/>`); }
    out.push('</svg>');
    return out.join('');
  }
  if (o.curT != null) {
    const nxt = song.notes.filter((n) => n.t > o.curT + EPS && n.t < tEnd - EPS && (o.hands === 'B' || n.h === o.hands)).map((n) => n.t);
    const w = ((nxt.length ? Math.min(...nxt) : tEnd) - o.curT) * PX;
    out.push(`<rect class="col" x="${x(o.curT)}" y="${HEAD - 4}" width="${Math.max(10, w)}" height="${H - HEAD + 4}" rx="8"/>`);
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
  let id = 0;
  for (const g of groups.values()) {
    g.sort((a, b) => b.m - a.m);
    const h = g[0].h;
    const off = o.hands !== 'B' && o.hands !== h;
    const hh = (TRK - 8) / g.length;
    g.forEach((n, i) => {
      const bx = x(n.t) + 2, bw = Math.max(8, Math.min(n.d, tEnd - n.t) * PX - 4), by = trackY[h] + 4 + i * hh, bh = hh - 3;
      const s = off ? null : st.get(n);
      let frac = 0;
      if (s && s.press != null) frac = Math.max(0.06, Math.min(1, ((s.rel == null ? now : s.rel) - s.press) / (n.d * bm)));
      const cur = o.curT != null && Math.abs(n.t - o.curT) < EPS && !off;
      const play = o.playT != null && n.t <= o.playT + EPS && o.playT < n.t + n.d - EPS;
      if (play) frac = Math.max(0.06, Math.min(1, (o.playT - n.t) / n.d));
      const bad = (o.wrongT != null && Math.abs(n.t - o.wrongT) < EPS) || (!!o.bad && o.bad.has(n));
      const past = s && s.press != null && s.rel != null;
      const cls = ['nb', h === 'R' ? 'rh' : 'lh', off ? 'off' : '', past ? 'past' : '', cur ? 'cur' : '', play ? 'play' : '', bad && (cur || (o.bad && o.bad.has(n))) ? 'bad' : '', s && s.j ? 'j-' + s.j : '', s && s.short ? 'short' : ''].filter(Boolean).join(' ');
      const big = Math.max(g.length > 2 ? 9 : 11, Math.min(g.length === 1 ? 15 : g.length === 2 ? 12 : 10, Math.floor((bw - 6) / 2.2)));
      const tx = bw < 40 ? 4 : 7, fw = bw * frac, k = id++, ty = by + bh / 2 + big / 3;
      out.push(`<g class="${cls}"><clipPath id="tla${k}"><rect x="${bx}" y="${by}" width="${fw}" height="${bh}"/></clipPath><clipPath id="tlb${k}"><rect x="${bx + fw}" y="${by}" width="${bw - fw}" height="${bh}"/></clipPath><clipPath id="tlr${k}"><rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/></clipPath>`);
      out.push(`<rect class="base" x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/><g clip-path="url(#tlr${k})"><rect class="fill" x="${bx}" y="${by}" width="${fw}" height="${bh}"/></g>`);
      const two = (c, a) => `<text class="${c} t0" clip-path="url(#tlb${k})" ${a}</text><text class="${c} t1" clip-path="url(#tla${k})" ${a}</text>`;
      if (o.names && bw >= 20) out.push(two('nn', `x="${bx + tx}" y="${ty}" style="font-size:${big}px">${esc(E.noteLabel(n.m, song.flats))}`));
      if (o.fingers && n.f && bw >= 30) out.push(two('fg', `x="${bx + bw - 7}" y="${by + (g.length === 1 ? 15 : bh / 2 + 4)}">${n.f}`));
      out.push(`<rect class="edge" x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/>`);
      if (s && (s.j || s.short) && bh >= 20) {
        const kind = s.j === 'ok' && s.short ? 'short' : s.j || 'short';
        const both = s.short && (s.j === 'early' || s.j === 'late');
        const mw = both ? 34 : 20, mx = bx + Math.max(1, Math.min(bw - mw - 3, 5));
        out.push(`<rect class="mkb" x="${mx}" y="${by + bh - 21}" width="${mw}" height="18" rx="9"/><text class="mk ${kind}" x="${mx + mw / 2}" y="${by + bh - 7.5}">${MARK[kind]}${both ? ' ⇤' : ''}</text>`);
      }
      out.push('</g>');
    });
  }
  if (o.phT != null && o.phT >= t0 - EPS) { const px = x(Math.min(o.phT, tEnd)); out.push(`<line class="ph" x1="${px}" x2="${px}" y1="${HEAD - 6}" y2="${H}"/>`); }
  out.push('</svg>');
  return out.join('');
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
export const MODES = [['notes', 'Learn'], ['recall', 'Recall'], ['rhythm', 'Rhythm'], ['perf', 'Performance']];
const MODE_OF = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' };
export const MODE_LABEL = { notes: 'Learn', recall: 'Recall', rhythm: 'Rhythm', perf: 'Performance' };
export const MLINE = {
  notes: 'Notes, names and fingers on the timeline. The next note waits for you; only the keys are checked.',
  recall: 'From memory: no timeline, no marker. Hint shows the next note; a run with a Hint or Listen does not count.',
  rhythm: 'The line moves at the tempo and does not wait. Graded: on the beat, note lengths, steady tempo.',
  perf: 'Play it through. Nothing on screen helps, nothing waits or stops. The first try of the day counts.',
};
export const barsText = (from, to) => (to - from === 1 ? 'Bar ' + (from + 1) : 'Bars ' + (from + 1) + '–' + to);

// The per-bar strip. model = E.stripModel(song, prog). o: { sm (small: no letters, not tappable), from, to, hands }
export function strip(model, o = {}) {
  const sm = !!o.sm, n = model.n, cols = `grid-template-columns:repeat(${n},minmax(${sm ? 4 : 14}px,1fr))`;
  const rows = [['R', 'Right'], ['L', 'Left'], ['B', 'Both']].filter(([h]) => h !== 'B' || model.fin === 'B').filter(([h]) => h === 'B' || model.count[h].bars).map(([h, l]) => `<div class="sr"><span class="sl">${l}</span><div class="cells" style="${cols}">${model.rows[h].map((c, b) => {
    const inr = !sm && o.from != null && b >= o.from && b < o.to && (o.hands === 'B' || o.hands === h);
    const cls = ['c', c.lv < 0 ? 'rest' : 'l' + c.lv, inr ? 'in' : '', c.rep && !sm ? 'rep' : ''].filter(Boolean).join(' ');
    return sm ? `<i class="${cls}"></i>` : `<button class="${cls}" data-act="sg" data-x="bar" data-v="${b}" title="Bar ${b + 1}${c.p ? ' · pattern ' + c.p : ''}">${h === 'B' ? '' : c.p}</button>`;
  }).join('')}</div></div>`).join('');
  const bn = sm ? '' : `<div class="sr"><span></span><div class="bn" style="${cols}">${Array.from({ length: n }, (_, b) => `<span>${b % 4 === 0 ? b + 1 : ''}</span>`).join('')}</div></div>`;
  return `<div class="strip${sm ? ' sm' : ''}">${rows}${bn}</div>`;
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
    const w = nx && stepWords(nx);
    const card = nx ? `<div class="cardnx"><span class="meta">${esc(w.cap)}</span><span class="t">${esc(w.title)}</span><span class="meta">${esc(nx.why)}</span></div>` : '<div class="cardnx"><span class="meta">Next</span><span class="t">Nothing due</span><span class="meta">The whole piece is learned. Play it in Performance whenever you like.</span></div>';
    return `<div class="blk"><div class="h2">${esc(s.title)}</div><div class="meta" style="margin:2px 0 12px">${esc(meta)}</div>
      ${strip(md, { sm: 1 })}
      <div class="meta" style="margin-top:8px">${esc(pc)}</div>
      ${card}
      <div class="btns" style="margin-top:12px">${nx ? `<button class="btn pri" data-act="sg" data-x="go" data-id="${esc(s.id)}" data-mode="${nx.mode}" data-from="${nx.from}" data-to="${nx.to}" data-hands="${nx.hands}"${nx.kind === 'loop' ? ' data-loop="1"' : ''}>Continue</button>` : ''}<button class="btn${nx ? '' : ' pri'}" data-act="song-open" data-id="${esc(s.id)}" data-ph="0">Open</button></div>
      <div class="meta" style="margin-top:10px">${esc(x.perf(s))}</div></div>`;
  }).join('');
  return `<div class="top"><h1>Songs</h1><button class="btn" data-act="song-import">Import MIDI</button></div>
  <div class="scroll"><div class="grid g2"><div class="grid">${rows}</div>
  <div class="grid"><div class="blk"><p class="cap">How it works</p><div class="meta">Each piece has four modes. <b class="hi">Learn</b>: the timeline shows notes and fingers, the next note waits. <b class="hi">Recall</b>: the same from memory; a Hint shows one note, and a run with a Hint does not count. <b class="hi">Rhythm</b>: the line moves; on the beat, lengths and tempo are graded. <b class="hi">Performance</b>: play through, nothing helps or waits.<br><br>Bars that are the same are one pattern: learned once, counted everywhere. A piece is learned when the first Performance try of the day passes twice: the next day and 4 or more days later.</div>${stripLegend()}</div>
  <div class="blk"><p class="cap">Import</p><div class="meta">A standard MIDI file (.mid). You choose which track is the right and the left hand; phrases are suggested from bars and rests.</div></div></div></div></div>`;
}

// Song screen. x: { mode, scored (not a warm-up or drill), model, sec: { from, to } (Performance section), perfAll, view, lat }
export function vSong(S, cfg, chip, x) {
  const P = S.sp, s = P.song, bs = E.bars(s), c = cfg.song, m = x.mode;
  const tempo = c.tempo[s.id] || 60;
  const opts = (cur, min) => bs.map((b) => `<option value="${b.i}" ${b.i === cur ? 'selected' : ''} ${b.i < min ? 'disabled' : ''}>${b.i + 1}</option>`).join('');
  const ph = s.phrases.map((p, i) => `<button aria-pressed="${p.from === P.from && p.to === P.to}" data-act="song-ph" data-v="${i}" title="${esc(p.name)}">${i + 1}</button>`).join('');
  const modes = x.scored ? MODES : [['notes', 'Learn'], ['rhythm', 'Rhythm']];
  const modeSeg = `<div class="seg" id="modeSeg">${modes.map(([v, l]) => `<button aria-pressed="${m === v}" data-act="song-mode" data-v="${v}">${l}</button>`).join('')}</div>`;
  const rangeCtl = m === 'perf' ? '' : `<div class="seg" id="phSeg">${ph}<button aria-pressed="${P.from === 0 && P.to === bs.length}" data-act="song-all">All</button></div>
    <label class="bars meta">Bars <select data-act="song-from" aria-label="From bar">${opts(P.from, 0)}</select>–<select data-act="song-to" aria-label="To bar">${bs.map((b) => `<option value="${b.i + 1}" ${b.i + 1 === P.to ? 'selected' : ''} ${b.i + 1 <= P.from ? 'disabled' : ''}>${b.i + 1}</option>`).join('')}</select></label>
    <div class="seg">${HANDS.map(([v, l]) => `<button aria-pressed="${P.hands === v}" data-act="song-hands" data-v="${v}" class="h${v}">${l}</button>`).join('')}</div>`;
  const sw = (act, on, l, extra = '') => `<span class="tog meta">${l}<button class="sw" role="switch" aria-checked="${!!on}" data-act="${act}"${extra} aria-label="${l}"></button></span>`;
  const tempoCtl = `<label class="tempo meta"><span class="num" id="tpv">${tempo}%</span><input type="range" min="25" max="100" step="5" value="${tempo}" data-act="song-tempo" aria-label="Tempo"></label>`;
  const metroCtl = `<span class="metro meta"${S.pianoClick ? ' title="The piano clicks (Settings › Metronome on piano)"' : ''}>Metronome <button class="sw" role="switch" aria-checked="${!!c.metro}" data-act="song-metro" aria-label="Metronome"></button></span>`;
  const delay = `<button class="btn ghost" data-act="sg" data-x="cal" id="calBtn" title="Delay between the click you hear and the key the app gets">Delay ${x.lat.ms} ms${x.lat.guess ? ' (guess)' : ''}</button>`;
  let ctl;
  if (m === 'notes') ctl = `<button class="btn" data-act="song-restart" id="runBtn">Restart</button><button class="btn" data-act="song-listen" id="lsBtn">Listen</button>${sw('song-hide', !c.hide, 'Names')}${sw('sg', c.fingers !== false, 'Fingers', ' data-x="fingers"')}${tempoCtl}${metroCtl}`;
  else if (m === 'recall') ctl = `<button class="btn pri" data-act="sg" data-x="hint" id="hintBtn">Hint</button><button class="btn" data-act="song-listen" id="lsBtn">Listen</button><button class="btn" data-act="song-restart" id="runBtn">Restart</button><span class="meta">Both count as help: the run is kept but not counted.</span>`;
  else if (m === 'rhythm') ctl = `<button class="btn pri" data-act="song-start" id="runBtn">Start</button><button class="btn" data-act="song-listen" id="lsBtn">Listen</button>${tempoCtl}${metroCtl}<div class="seg">${[['tl', 'Timeline'], ['blank', 'Blank']].map(([v, l]) => `<button aria-pressed="${x.view === v}" data-act="sg" data-x="view" data-v="${v}">${l}</button>`).join('')}</div>${delay}`;
  else ctl = `<button class="btn pri" data-act="song-start" id="runBtn">Start</button><div class="seg">${[['sec', x.sec ? barsText(x.sec.from, x.sec.to) : 'Section'], ['all', 'Whole piece']].map(([v, l]) => `<button aria-pressed="${(v === 'all') === !!x.perfAll}" data-act="sg" data-x="scope" data-v="${v}">${l}</button>`).join('')}</div>${tempoCtl}${metroCtl}${delay}`;
  return `<div class="top"><button class="btn sq" data-go="songs" aria-label="Close">×</button><h1>${esc(s.title)}</h1>${chip}</div>
  <div class="scroll songsc">
   <div class="srow">${modeSeg}${rangeCtl}</div>
   <div class="mline">${MLINE[m]}</div>
   ${x.scored ? `<div class="blk stripw" id="stripw">${strip(x.model, { from: P.from, to: P.to, hands: P.hands })}</div>` : ''}
   <div class="blk tlw"><div class="tlh"><b id="phName"></b><span class="meta" id="phMeta"></span><span class="sp"></span><span class="path" id="path"></span></div><div class="chln" id="chln" hidden></div><div class="tlbox" id="tl"></div></div>
   <div class="meta fleg" id="fleg" hidden>Fingers: 1 thumb · 2 index · 3 middle · 4 ring · 5 little. Same numbers in both hands.</div>
   <div class="ctl" id="ctl">${ctl}</div>
   <div class="fbline"><span class="fb" id="sfb">&nbsp;</span><span class="sp"></span><span class="meta num" id="sst"></span><span class="btns" id="sumBtns"></span></div>
   ${m === 'rhythm' ? '<div class="legend tlg"><span><b class="mk ok">✓</b> on time</span><span><b class="mk early">←</b> early</span><span><b class="mk late">→</b> late</span><span><b class="mk miss">✕</b> missed</span><span><b class="mk short">⇤</b> released early</span></div>' : ''}
   <div id="sres"></div>
   <div id="snext"></div>
   <div class="blk kbblk" id="kbblk"><div class="kb" id="kbw"></div></div>
  </div>`;
}

// Result block of a Rhythm run. r = { pass, sc (rhythmScore), lad: text, tempoLine, where }
export function rhythmResult(r) {
  const sc = r.sc, pct = sc.total ? Math.round((100 * sc.onBeat) / sc.total) : 0;
  const held = sc.lengths.total - sc.lengths.short;
  const tw = sc.tempo ? sc.tempo[0].toUpperCase() + sc.tempo.slice(1) : '—';
  return `<div class="blk"><div class="vrow"><span class="verdict ${r.pass ? 'ok' : 'no'}">${r.pass ? 'Pass' : 'Not yet'}</span><span class="meta">${esc(r.lad)}</span></div>
   <div class="res"><div><div class="kpi">${sc.onBeat} of ${sc.total}</div><div class="meta">on the beat (${pct} %)</div></div><div><div class="kpi">${sc.lengths.total ? held + ' of ' + sc.lengths.total : '—'}</div><div class="meta">long notes held${sc.lengths.short ? ` · <b>${sc.lengths.short} released early</b>` : ''}</div></div><div><div class="kpi">${tw}</div><div class="meta">${esc(r.tempoLine)}</div></div></div>
   <div class="meta">Missed ${sc.missed} · extra ${sc.extra}. Pass = no missed note, at most 1 extra, at least 85 % on the beat.${r.where ? ' ' + esc(r.where) : ''}</div></div>`;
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
  return `<div class="nextc"><p class="cap" style="margin:0">Next</p><div class="h2">${esc(w.cap.replace('Next · ', '') + ' · ' + w.title)}</div><div class="why">${esc(st.why)}</div><div class="btns"><button class="btn pri" data-act="sg" data-x="next">${esc(w.btn)}</button><button class="btn" data-act="song-restart">${esc(againLabel)}</button>${st.alt && st.alt.mode === 'r' ? `<button class="btn" data-act="sg" data-x="alt">Rhythm at ${st.alt.tempo} %</button>` : ''}</div></div>`;
}

// Bar sheet: per hand the pattern, the bars that share it, its level; both hands per mode; Loop.
export function barSheet(song, info) {
  const LVC = ['', 'lv1', 'lv1', 'lv2'];
  const notes = (h) => song.notes.filter((n) => n.h === h && n.t >= E.bars(song)[info.bar].t - 1e-6 && n.t < E.bars(song)[info.bar].t + E.bars(song)[info.bar].len - 1e-6).sort((a, b) => a.t - b.t).map((n) => E.noteLabel(n.m, song.flats)).join(' ');
  const ranges = (arr) => { const out = []; let s = arr[0], p = arr[0]; for (const b of arr.slice(1).concat([null])) { if (b === p + 1) { p = b; continue; } out.push(s === p ? `${s + 1}` : `${s + 1}–${p + 1}`); s = p = b; } return out.join(', '); };
  const row = (h) => {
    const x = info.hands[h];
    if (!x) return '';
    const others = x.bars.filter((b) => b !== info.bar);
    return `<div class="row"><div class="g"><div class="t"><span class="hand ${h === 'R' ? 'r' : 'l'}">${h === 'R' ? 'Right' : 'Left'} · ${esc(x.p)}</span> <span class="meta">${esc(notes(h))}</span></div><div class="meta">${others.length ? `Same as ${others.length === 1 ? 'bar' : 'bars'} ${ranges(others)}: progress is shared (${x.bars.length} bars)` : 'Only in this bar'}</div></div><span class="lvchip ${LVC[x.lv]}">${E.STRIP_LEVELS[x.lv]}</span></div>`;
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
  let body;
  if (c.st === 'tap') body = `<div class="taps">${Array.from({ length: 8 }, (_, i) => `<i class="${i < c.taps ? 'on' : i === c.taps ? 'now' : ''}"></i>`).join('')}</div><div class="cal"><div class="big">${c.taps} of 8</div></div><p class="meta" style="margin:0;text-align:center">Play any key on the piano exactly with each click.</p><div class="btns eq"><button class="btn" data-act="sg" data-x="calstop">Cancel</button></div>`;
  else if (c.st === 'ok') body = `<div class="cal"><div class="big">${c.ms} ms</div></div><p class="meta" style="margin:0;text-align:center">Your note reaches the app ${c.ms} ms after the click you hear (middle of ${c.n} taps, spread ${c.spread} ms). Saved for this device. Rhythm and Performance shift every note by this much.</p><div class="btns eq"><button class="btn" data-act="sg" data-x="cal">Again</button><button class="btn pri" data-act="sheet" data-v="">Done</button></div>`;
  else body = `<div class="cal"><div class="big" style="color:var(--warn)">Too uneven</div></div><p class="meta" style="margin:0;text-align:center">${c.n < 6 ? `Only ${c.n} of 8 taps came with a click` : `Taps were spread over ${c.spread} ms`}, so the delay is not clear. Keep ${c.old} ms, or try again and play with the click, not after it.</p><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Keep ${c.old} ms</button><button class="btn pri" data-act="sg" data-x="cal">Try again</button></div>`;
  return `<div class="h2">Delay calibration</div><p class="meta" style="margin:0">The app clicks 8 times through this device's speaker. Bluetooth MIDI and the speaker both add delay; this measures both together. About 10 seconds.</p>${body}`;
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
