// Song screens: static two-hand timeline (SVG string) and the song list / practice / import markup.
// Pure string builders, no DOM access. The timeline never moves: the whole range is visible, the current step is highlighted.
import * as E from './engine/index.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EPS = 1 / 48;

// opts: { from, to, hands ('R'|'L'|'B'), curT (onset of the current step in wait mode, or null),
//         names, fingers (show labels), playT (Listen position, beats), wrongT (onset where a wrong key was played),
//         st: Map(note -> { press, rel, j, short }) what was played in this run (ms; j = Rhythm verdict),
//         now (ms), beatMs, phT (Rhythm playhead, beats, or null) }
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
  const HEAD = 20, TRK = 66, GAP = 8;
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
      const bad = o.wrongT != null && Math.abs(n.t - o.wrongT) < EPS;
      const past = s && s.press != null && s.rel != null;
      const cls = ['nb', h === 'R' ? 'rh' : 'lh', off ? 'off' : '', past ? 'past' : '', cur ? 'cur' : '', play ? 'play' : '', bad && cur ? 'bad' : '', s && s.j ? 'j-' + s.j : '', s && s.short ? 'short' : ''].filter(Boolean).join(' ');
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
const LV_TEXT = ['new', 'learning', 'solid'];

// Level of one phrase per hand mode, for dots: [R, L, B]
export function phraseLevels(song, prog, p, th) {
  const k = E.rangeKey(p.from, p.to);
  const fin = E.finalHands(song);
  return ['R', 'L', 'B'].map((h) => E.level(E.modeStat(prog, song.id, k, h), th, h === fin));
}
const dots = (lv) => `<span class="dots">${lv.map((l, i) => `<i class="${LV[l]} ${'rlb'[i]}"></i>`).join('')}</span>`;

export function vSongs(S, songs, prog, th) {
  const rows = songs.map((s) => {
    const nx = E.suggestNext(s, prog, th);
    const bs = E.bars(s);
    const sig = s.sigs[0];
    const meta = [s.composer, s.keyName, sig.num + '/' + sig.den, bs.length + ' bars', Math.round(s.bpm) + ' bpm'].filter(Boolean).join(' · ');
    const ph = s.phrases.map((p, i) => `<button class="phx" data-act="song-open" data-id="${esc(s.id)}" data-ph="${i}"><span class="num">${i + 1}</span>${dots(phraseLevels(s, prog, p, th))}</button>`).join('');
    return `<div class="blk"><div class="h2">${esc(s.title)}</div><div class="meta" style="margin:2px 0 12px">${esc(meta)}</div>
      <div class="phs">${ph}</div>
      <div class="btns" style="margin-top:12px"><button class="btn pri" data-act="song-open" data-id="${esc(s.id)}" ${nx ? `data-ph="${nx.phrase}" data-hands="${nx.hands}"` : ''}>${nx ? `Continue · phrase ${nx.phrase + 1}, ${HAND_LABEL[nx.hands]}` : 'Play the whole song'}</button></div></div>`;
  }).join('');
  return `<div class="top"><h1>Songs</h1><button class="btn" data-act="song-import">Import MIDI</button></div>
  <div class="scroll"><div class="grid g2"><div class="grid">${rows}</div>
  <div class="grid"><div class="blk"><p class="cap">How it works</p><div class="meta">Each song is split into short phrases. Learn a phrase with the right hand, then the left, then both. Notes first: the next note waits for you and only the keys are checked. Then Rhythm: the line starts with your first note, moves at the tempo, and every note is marked on time, early, late or released early. Both hands are solid after clean runs at 80 % tempo without hints and one more the next day.</div>
  <div class="legend meta"><span>${dots([2, 0, 0])} right</span><span>${dots([0, 2, 0])} left</span><span>${dots([0, 0, 2])} both</span><span><i class="lgd lv1"></i>learning</span><span><i class="lgd lv2"></i>solid</span></div></div>
  <div class="blk"><p class="cap">Import</p><div class="meta">A standard MIDI file (.mid). You choose which track is the right and the left hand; phrases are suggested from bars and rests.</div></div></div></div></div>`;
}

export function vSong(S, cfg, chip) {
  const P = S.sp, s = P.song, bs = E.bars(s);
  const c = cfg.song;
  const tempo = c.tempo[s.id] || 60;
  const opts = (cur, min) => bs.map((b) => `<option value="${b.i}" ${b.i === cur ? 'selected' : ''} ${b.i < min ? 'disabled' : ''}>${b.i + 1}</option>`).join('');
  const ph = s.phrases.map((p, i) => `<button aria-pressed="${p.from === P.from && p.to === P.to}" data-act="song-ph" data-v="${i}" title="${esc(p.name)}">${i + 1}</button>`).join('');
  const rh = c.mode === 'rhythm';
  return `<div class="top"><button class="btn sq" data-go="songs" aria-label="Close">×</button><h1>${esc(s.title)}</h1>${chip}</div>
  <div class="scroll songsc">
   <div class="srow">
    <div class="seg" id="phSeg">${ph}<button aria-pressed="${P.from === 0 && P.to === bs.length}" data-act="song-all">All</button></div>
    <label class="bars meta">Bars <select data-act="song-from" aria-label="From bar">${opts(P.from, 0)}</select>–<select data-act="song-to" aria-label="To bar">${bs.map((b) => `<option value="${b.i + 1}" ${b.i + 1 === P.to ? 'selected' : ''} ${b.i + 1 <= P.from ? 'disabled' : ''}>${b.i + 1}</option>`).join('')}</select></label>
   </div>
   <div class="blk tlw"><div class="tlh"><b id="phName"></b><span class="meta" id="phMeta"></span><span class="sp"></span><span class="path" id="path"></span></div><div class="chln" id="chln" hidden></div><div class="tlbox" id="tl"></div></div>
   <div class="meta fleg" id="fleg" hidden>Fingers: 1 thumb · 2 index · 3 middle · 4 ring · 5 little. Same numbers in both hands.</div>
   <div class="srow">
    <div class="seg">${HANDS.map(([v, l]) => `<button aria-pressed="${P.hands === v}" data-act="song-hands" data-v="${v}" class="h${v}">${l}</button>`).join('')}</div>
    <div class="seg" id="modeSeg">${[['notes', 'Notes'], ['rhythm', 'Rhythm']].map(([v, l]) => `<button aria-pressed="${rh === (v === 'rhythm')}" data-act="song-mode" data-v="${v}" title="${v === 'notes' ? 'The next note waits for you; only the keys are checked' : 'The line starts with your first note and moves; timing and note length are checked'}">${l}</button>`).join('')}</div>
    ${rh ? '<button class="btn pri" data-act="song-start" id="runBtn">Start</button>' : '<button class="btn" data-act="song-restart" id="runBtn">Restart</button>'}
    <button class="btn" data-act="song-listen" id="lsBtn">Listen</button>
    <label class="tempo meta"><span class="num" id="tpv">${tempo}%</span><input type="range" min="25" max="100" step="5" value="${tempo}" data-act="song-tempo" aria-label="Tempo"></label>
    <span class="metro meta"${S.pianoClick ? ' title="The piano clicks (Settings › Metronome on piano)"' : ''}>Metronome ${`<button class="sw" role="switch" aria-checked="${!!c.metro}" data-act="song-metro" aria-label="Metronome"></button>`}</span>
    <button class="btn${c.hide ? ' pri' : ''}" data-act="song-hide" id="hideBtn" aria-pressed="${!!c.hide}">${c.hide ? 'Show hints' : 'Hide hints'}</button>
   </div>
   <div class="fbline"><span class="fb" id="sfb">&nbsp;</span><span class="sp"></span><span class="meta num" id="sst"></span><span class="btns" id="sumBtns"></span><button class="btn pri" id="nxBtn" data-act="song-next" hidden></button></div>
   ${rh ? '<div class="legend tlg"><span><b class="mk ok">✓</b> on time</span><span><b class="mk early">←</b> early</span><span><b class="mk late">→</b> late</span><span><b class="mk miss">✕</b> missed</span><span><b class="mk short">⇤</b> released early</span></div>' : ''}
   <div class="blk kbblk"><div class="kb" id="kbw"></div></div>
  </div>`;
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
