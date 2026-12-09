// Song screens: static two-hand timeline (SVG string) and the song list / practice / import markup.
// Pure string builders, no DOM access. The timeline never moves: the whole range is visible, the current step is highlighted.
import * as E from './engine/index.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EPS = 1 / 48;

// opts: { from, to, hands ('R'|'L'|'B'), curT (onset of the current step, or null), doneT (onsets before this are played),
//         names, fingers (show labels), playT (playback position, beats), wrongT (onset where a wrong key was played) }
export function timeline(song, o) {
  const bs = E.bars(song);
  const t0 = bs[o.from].t;
  const tEnd = o.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[o.to].t;
  const beats = tEnd - t0;
  // pixels per beat: fill the given width, but never narrower than 52 px per beat (then the box scrolls sideways)
  const PX = Math.max(52, Math.floor(((o.width || 768) - 2) / beats));
  const W = beats * PX;
  const HEAD = 20, TRK = 66, GAP = 8, LBL = 0;
  const H = HEAD + TRK * 2 + GAP;
  const x = (t) => LBL + (t - t0) * PX;
  const out = [];
  out.push(`<svg class="tl" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Timeline, bars ${o.from + 1} to ${o.to}">`);
  // track backgrounds
  const trackY = { R: HEAD, L: HEAD + TRK + GAP };
  for (const h of ['R', 'L']) {
    const off = o.hands !== 'B' && o.hands !== h;
    out.push(`<rect class="trk ${h === 'R' ? 'rh' : 'lh'}${off ? ' off' : ''}" x="0" y="${trackY[h]}" width="${W}" height="${TRK}" rx="10"/>`);
  }
  // beats and bars
  for (const b of bs) {
    if (b.t < t0 - EPS || b.t >= tEnd - EPS) continue;
    const step = (4 / b.den) * (b.den === 8 && b.num % 3 === 0 ? 3 : 1); // 6/8 counts in dotted quarters
    for (let k = step; k < b.len - EPS; k += step) out.push(`<line class="beat" x1="${x(b.t + k)}" x2="${x(b.t + k)}" y1="${HEAD - 4}" y2="${H}"/>`);
    out.push(`<line class="barl" x1="${x(b.t)}" x2="${x(b.t)}" y1="0" y2="${H}"/><text class="barn" x="${x(b.t) + 5}" y="13">${b.i + 1}</text>`);
  }
  // current step column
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
  for (const g of groups.values()) {
    g.sort((a, b) => b.m - a.m);
    const h = g[0].h;
    const off = o.hands !== 'B' && o.hands !== h;
    const hh = (TRK - 8) / g.length;
    g.forEach((n, i) => {
      const bx = x(n.t) + 2, bw = Math.max(8, Math.min(n.d, tEnd - n.t) * PX - 4), by = trackY[h] + 4 + i * hh, bh = hh - 3;
      const done = o.doneT != null && n.t < o.doneT - EPS;
      const cur = o.curT != null && Math.abs(n.t - o.curT) < EPS;
      const play = o.playT != null && n.t <= o.playT + EPS && o.playT < n.t + n.d - EPS;
      const bad = o.wrongT != null && Math.abs(n.t - o.wrongT) < EPS;
      const cls = ['nb', h === 'R' ? 'rh' : 'lh', off ? 'off' : '', done ? 'done' : '', cur ? 'cur' : '', play ? 'play' : '', bad && cur ? 'bad' : ''].filter(Boolean).join(' ');
      const big = Math.max(g.length > 2 ? 9 : 11, Math.min(g.length === 1 ? 15 : g.length === 2 ? 12 : 10, Math.floor((bw - 6) / 2.2)));
      const tx = bw < 40 ? 4 : 7;
      out.push(`<g class="${cls}"><rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="7"/>`);
      if (o.names && bw >= 20) out.push(`<text class="nn" x="${bx + tx}" y="${by + bh / 2 + big / 3}" style="font-size:${big}px">${esc(E.noteLabel(n.m, song.flats))}</text>`);
      if (o.fingers && n.f && bw >= 30) out.push(`<text class="fg" x="${bx + bw - 7}" y="${by + (g.length === 1 ? 15 : bh / 2 + 4)}">${n.f}</text>`);
      out.push('</g>');
    });
  }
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
  return ['R', 'L', 'B'].map((h) => E.level(E.modeStat(prog, song.id, k, h), th));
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
  <div class="grid"><div class="blk"><p class="cap">How it works</p><div class="meta">Each song is split into short phrases. Learn a phrase with the right hand, then the left, then both, with no time pressure: the next note waits for you. Three clean runs in a row make a mode solid; solid ones are not suggested again.</div>
  <div class="legend meta"><span>${dots([2, 0, 0])} right</span><span>${dots([0, 2, 0])} left</span><span>${dots([0, 0, 2])} both</span><span><i class="lgd lv1"></i>learning</span><span><i class="lgd lv2"></i>solid</span></div></div>
  <div class="blk"><p class="cap">Import</p><div class="meta">A standard MIDI file (.mid). You choose which track is the right and the left hand; phrases are suggested from bars and rests.</div></div></div></div></div>`;
}

export function vSong(S, cfg, chip) {
  const P = S.sp, s = P.song, bs = E.bars(s);
  const c = cfg.song;
  const tempo = c.tempo[s.id] || 60;
  const opts = (cur, min) => bs.map((b) => `<option value="${b.i}" ${b.i === cur ? 'selected' : ''} ${b.i < min ? 'disabled' : ''}>${b.i + 1}</option>`).join('');
  const ph = s.phrases.map((p, i) => `<button aria-pressed="${p.from === P.from && p.to === P.to}" data-act="song-ph" data-v="${i}" title="${esc(p.name)}">${i + 1}</button>`).join('');
  return `<div class="top"><button class="btn sq" data-go="songs" aria-label="Close">×</button><h1>${esc(s.title)}</h1>${chip}</div>
  <div class="scroll songsc">
   <div class="srow">
    <div class="seg" id="phSeg">${ph}<button aria-pressed="${P.from === 0 && P.to === bs.length}" data-act="song-all">All</button></div>
    <label class="bars meta">Bars <select data-act="song-from" aria-label="From bar">${opts(P.from, 0)}</select>–<select data-act="song-to" aria-label="To bar">${bs.map((b) => `<option value="${b.i + 1}" ${b.i + 1 === P.to ? 'selected' : ''} ${b.i + 1 <= P.from ? 'disabled' : ''}>${b.i + 1}</option>`).join('')}</select></label>
   </div>
   <div class="blk tlw"><div class="tlh"><b id="phName"></b><span class="meta" id="phMeta"></span><span class="sp"></span><span class="lvchip" id="phLv"></span></div><div class="tlbox" id="tl"></div></div>
   <div class="srow">
    <div class="seg">${HANDS.map(([v, l]) => `<button aria-pressed="${P.hands === v}" data-act="song-hands" data-v="${v}" class="h${v}">${l}</button>`).join('')}</div>
    <button class="btn" data-act="song-listen" id="lsBtn">Listen</button>
    <button class="btn" data-act="song-restart">Restart</button>
    <label class="tempo meta"><span class="num" id="tpv">${tempo}%</span><input type="range" min="25" max="100" step="5" value="${tempo}" data-act="song-tempo" aria-label="Tempo"></label>
    <span class="metro meta">Metronome ${`<button class="sw" role="switch" aria-checked="${!!c.metro}" data-act="song-metro"></button>`}</span>
    <button class="btn${c.rhythm !== false ? ' pri' : ''}" data-act="song-rhythm" aria-pressed="${c.rhythm !== false}" title="Check that notes are held for their full length and rests are not rushed">${c.rhythm !== false ? 'Rhythm: on' : 'Rhythm: off'}</button>
    <button class="btn${c.hide ? ' pri' : ''}" data-act="song-hide" id="hideBtn" aria-pressed="${!!c.hide}">${c.hide ? 'Show hints' : 'Hide hints'}</button>
   </div>
   <div class="fbline"><span class="fb" id="sfb">&nbsp;</span><span class="holdbar" id="hb" hidden><i></i><b></b></span><span class="sp"></span><span class="meta num" id="sst"></span><button class="btn pri" id="nxBtn" data-act="song-next" hidden></button></div>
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
