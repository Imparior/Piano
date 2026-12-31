// HTML and drawing of the player and of the comparison (audio stage 6): the top line, the marks on the staff, the waves on
// their canvases, the lit keyboard, the tempo of every bar and the two sheets ("Compare with", "Sound and keys").
// Strings and canvas calls only; js/app/recplayer.js and reccompare.js hold the state. Look: the mockup of 2026-12-25.
import { clock, dayN, esc } from './recview.js';
import { ICON } from './frameparts.js';
import { BIN, barBpm, timeOfPos } from './rec/playmodel.js';
import { mistakeText } from './rec/report.js';

export { clock, dayN, esc };
const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.200v11.600a.6.6 0 0 0 .9.5l9.300-5.800a.6.6 0 0 0 0-1L4.900 1.700A.6.6 0 0 0 4 2.200z"/></svg>';
const PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.500h3v11H4zM9 2.500h3v11H9z"/></svg>';
const PREV = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3h2v10H3zM13.500 3.200v9.600L6 8z"/></svg>';
const NEXT = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11 3h2v10h-2zM2.500 3.200v9.600L10 8z"/></svg>';
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.600l2.600 5.300 5.800.8-4.200 4.100 1 5.800-5.200-2.700-5.200 2.700 1-5.800-4.200-4.100 5.800-.8z"/></svg>';
export const CK = ['#9aa0ad', '#e8a07c']; // the older take, the newer one

const act = (x, v, inner, cls = 'btn', more = '') => `<button class="${cls}" data-act="rec" data-x="${x}" data-v="${esc(v)}"${more}>${inner}</button>`;
const seg = (x, cur, list) => `<div class="seg recseg">${list.map(([v, n]) => `<button aria-pressed="${String(v) === String(cur)}" data-act="rec" data-x="${x}" data-v="${v}">${n}</button>`).join('')}</div>`;
const day = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const hour = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const whenShort = (t) => `${day(t)}, ${hour(t)}`;

/* ---------- the player ---------- */
// h: { id, name, meta, star (bool | null = cannot be starred), canCompare }
// A line breaks between its parts, never inside one
const nb = (t) => String(t).split(' · ').map((x, i, a) => `<span class="nb">${esc(x)}${i < a.length - 1 ? ' ·' : ''}</span>`).join(' ');
export const backBtn = `<button class="ib" data-go="recs" aria-label="Back">${ICON.back}</button>`;
export function playTop(h) {
  return `${backBtn}<div class="ltt"><h1>${esc(h.name)}</h1><span class="lgoal fst">${nb(h.meta)}</span></div>${h.star == null ? '' : act('star', h.id, STAR, 'recib' + (h.star ? ' st1' : ''), ` aria-pressed="${h.star}" aria-label="Star"`)}${h.canCompare ? act('cmpw', h.id, 'Compare', 'btn wide') : ''}${act('exp', h.id, 'Export', 'btn wide')}${act('more', h.id, ICON.more, 'recib recdots', ' aria-label="More"')}`;
}
export function playBody(v) {
  return `${v.staff ? '<div class="pstaff"><div class="sv" id="plStaff"></div><div class="plsay" id="plSay"></div></div>' : '<div class="pstaff plno"><div class="plsay" id="plSay"></div></div>'}
   <div class="pwave"><canvas id="plOv" aria-label="Whole recording"></canvas><canvas id="plDt" aria-label="These bars"></canvas></div>
   <div class="pkb" id="plKb"></div>
   <div class="pdock">${act('pl-mk', -1, PREV, 'btn sq', ' aria-label="Mistake or pause before"')}${act('pl-pp', '', PLAY, 'pp', ' id="plPp" aria-label="Play"')}${act('pl-mk', 1, NEXT, 'btn sq', ' aria-label="Next mistake or pause"')}<span class="tm" id="plTm"></span><span class="sp"></span>${seg('pl-rate', v.rate, [[0.5, '0.5×'], [0.75, '0.75×'], [1, '1×']])}${act('pl-ab', '', 'A–B', 'btn', ` id="plAb" aria-pressed="${!!v.loop}"`)}</div>`;
}
export const ppIcon = (on) => (on ? PAUSE : PLAY);

// The line under the staff: the mistake or pause he is at, else the bar.
export function sayHtml(m, pass) {
  if (m && m.k === 'e') return `<b>Bar ${m.bar + 1}</b>, ${clock(m.at)}: ${mistakeText({ ...m, played: m.played && esc(m.played), written: m.written.map(esc) }, (x) => `<b>${x}</b>`)}`;
  if (m) return `<b>Bar ${m.bar + 1}</b>, ${clock(m.at)}: stopped for <b>${(m.ex / 1000).toFixed(1)} s</b>`;
  return pass || '';
}

const TIMED = { early: 'early', late: 'late', 'let go too soon': 'short' };
const markText = (m) => (m.played ? '✗ ' + m.played : TIMED[m.kind] || '○ ' + (m.written[0] || ''));

/* ---------- marks on a system of the staff ---------- */
// sys: one system of songStaff (box, colAt); marks: the model's, with their index; beatOfBar(bar) for one without a beat.
export function staffMarks(sys, marks, beatOfBar) {
  const { barX, top, mid, bottom } = sys.box;
  let h = '', last = -99;
  for (let b = sys.first; b <= sys.last; b++) {
    const j = b - sys.first;
    h += `<rect class="barhit" data-bar="${b}" x="${barX[j]}" y="0" width="${Math.max(1, barX[j + 1] - barX[j])}" height="${bottom + 6}"/>`;
  }
  for (const m of marks) {
    if (m.bar < sys.first || m.bar > sys.last) continue;
    const c = sys.colAt(m.beat == null ? beatOfBar(m.bar) : m.beat), x = c.x + c.w / 2;
    if (m.k === 'e') {
      let y = mid - 6;
      if (Math.abs(x - last) < 34) y += 15;
      last = x;
      const t = markText(m);
      h += `<rect class="eb" x="${c.x}" y="${top + 4}" width="${c.w}" height="${bottom - top - 4}" rx="6"/><g data-mk="${m.i}"><rect class="e" x="${x - 16}" y="${y}" width="32" height="12.500" rx="6"/><text class="e" x="${x}" y="${y + 9.3}">${esc(t)}</text></g>`;
    } else {
      const px = Math.max(16, x - 14), y = mid - 21;
      h += `<g data-mk="${m.i}"><rect class="p" x="${px - 0.6}" y="${y}" width="1.200" height="42"/><rect class="p" x="${px - 15}" y="${y}" width="30" height="12" rx="6"/><text class="p" x="${px}" y="${y + 9}">${(m.ex / 1000).toFixed(1)} s</text></g>`;
    }
  }
  return `<g class="rmk">${h}</g>`;
}

/* ---------- canvases ---------- */
const colours = () => {
  const s = getComputedStyle(document.documentElement), v = (n, d) => (s.getPropertyValue(n) || d).trim();
  return { ink: v('--ink', '#f3f3f4'), mut: v('--mut', '#a9acb3'), wave: '#c9cbd1', dim: '#5d606a', acc: v('--acc', '#e8a07c'), neg: v('--neg', '#f0857a'), warn: v('--warn', '#e8a07c') };
};
// The canvas at the size it is shown, ready to draw in CSS pixels.
export function canvas(el) {
  const r = window.devicePixelRatio || 1, w = el.clientWidth, h = el.clientHeight;
  if (el.width !== Math.round(w * r) || el.height !== Math.round(h * r)) { el.width = Math.round(w * r); el.height = Math.round(h * r); }
  const x = el.getContext('2d');
  x.setTransform(r, 0, 0, r, 0, 0);
  x.clearRect(0, 0, w, h);
  x.font = "500 11px 'Inter Tight', system-ui, sans-serif";
  return [x, w, h];
}
// The sound between t0 and t1 drawn from x0 to x1: peaks when there are any, else one stick per key.
export function wave(x, src, t0, t1, x0, x1, y, h, col) {
  x.fillStyle = col;
  if (t1 <= t0 || x1 <= x0) return;
  if (!src.peaks) {
    for (const n of src.notes) if (n.t >= t0 && n.t < t1) { const q = x0 + ((n.t - t0) / (t1 - t0)) * (x1 - x0), a = h * (0.15 + 0.85 * ((n.vel || 64) / 127)); x.fillRect(q, y + h - a, 1.5, a); }
    return;
  }
  const e = src.peaks, per = (t1 - t0) / (x1 - x0) / BIN;
  for (let q = x0; q < x1; q += 3) {
    const a = t0 / BIN + (q - x0) * per, z = a + 3 * per;
    let m = 0;
    for (let i = Math.max(0, Math.floor(a)); i <= Math.min(e.length - 1, Math.floor(z)); i++) if (e[i] > m) m = e[i];
    const v = Math.max(1, m * h);
    x.fillRect(q, y + (h - v) / 2, 2, v);
  }
}
const played = (x, w, h, to, draw) => { x.save(); x.beginPath(); x.rect(0, 0, to, h); x.clip(); draw(); x.restore(); };

// v: { src, len, t, win: [a, z], marks, loop }
export function drawOverview(el, v) {
  const C = colours(), [x, w, h] = canvas(el), X = (q) => (q / v.len) * w;
  x.fillStyle = 'rgba(255,255,255,.09)';
  x.beginPath(); x.roundRect(X(v.win[0]), 0, Math.max(4, X(v.win[1]) - X(v.win[0])), h, 4); x.fill();
  wave(x, v.src, 0, v.len, 0, w, 6, h - 6, C.mut);
  played(x, w, h, X(v.t), () => wave(x, v.src, 0, v.len, 0, w, 6, h - 6, C.wave));
  for (const m of v.marks) { x.fillStyle = m.k === 'e' ? C.neg : C.warn; x.fillRect(X(m.at) - 1, 0, 2, 5); }
  if (v.loop) { x.fillStyle = C.acc; x.fillRect(X(v.loop[0]), h - 2, X(v.loop[1]) - X(v.loop[0]), 2); }
  x.fillStyle = C.ink; x.fillRect(X(v.t) - 0.75, 0, 1.5, h);
}
// The bars on the staff line. v: { src, t, win, bars: [{ t0, bar }], marks, loop }
export function drawDetail(el, v) {
  const C = colours(), [x, w, h] = canvas(el), [a, z] = v.win, Y = (q) => ((q - a) / (z - a)) * w;
  const pauses = v.marks.filter((m) => m.k === 'p' && m.to > a && m.at < z);
  for (const m of pauses) { x.fillStyle = 'rgba(255,255,255,.09)'; x.fillRect(Y(m.at), 16, Y(m.to) - Y(m.at), h - 16); }
  if (v.loop) { x.fillStyle = 'rgba(232,160,124,.16)'; x.fillRect(Y(v.loop[0]), 16, Y(v.loop[1]) - Y(v.loop[0]), h - 16); }
  wave(x, v.src, a, z, 0, w, 20, h - 24, C.dim);
  played(x, w, h, Y(v.t), () => wave(x, v.src, a, z, 0, w, 20, h - 24, C.wave));
  for (const b of v.bars) { const q = Y(b.t0); x.fillStyle = 'rgba(255,255,255,.2)'; x.fillRect(q, 4, 1, h - 4); x.fillStyle = C.mut; x.fillText(b.bar + 1, q + 5, 12); }
  for (const m of v.marks) {
    if (m.k !== 'e' || m.at < a || m.at >= z) continue;
    const q = Y(m.at);
    x.fillStyle = C.neg; x.fillRect(q - 1, 16, 2, h - 16);
    x.textAlign = q > w - 40 ? 'right' : 'left';
    x.fillText(markText(m), q + (q > w - 40 ? -5 : 5), 27);
    x.textAlign = 'left';
  }
  for (const m of pauses) if (Y(m.to) - Y(m.at) > 30) { x.fillStyle = C.warn; x.textAlign = 'center'; x.fillText((m.ex / 1000).toFixed(1) + ' s', (Y(m.at) + Y(m.to)) / 2, h - 5); x.textAlign = 'left'; }
  if (v.loop) {
    for (const l of v.loop) {
      const q = Y(l);
      if (q < -8 || q > w + 8) continue;
      const g = Math.max(0, Math.min(w - 18, q - 9));
      x.fillStyle = C.acc; x.fillRect(Math.min(w - 2, q - 1), 16, 2, h - 16);
      x.beginPath(); x.roundRect(g, h / 2 - 8, 18, 28, 6); x.fill();
      x.fillStyle = '#1a1209'; x.fillRect(g + 6, h / 2, 1.5, 12); x.fillRect(g + 10.5, h / 2, 1.5, 12);
    }
  }
  x.fillStyle = C.ink; x.fillRect(Y(v.t) - 1, 14, 2, h - 14);
}

/* ---------- the keyboard ---------- */
const BLACK = [1, 3, 6, 8, 10];
const isBlack = (m) => BLACK.includes(((m % 12) + 12) % 12);
export function keyboard(lo, hi) {
  while (isBlack(lo)) lo--;
  while (isBlack(hi)) hi++;
  const white = [];
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) white.push(m);
  const w = 1000 / white.length;
  let a = '', b = '';
  white.forEach((m, i) => {
    a += `<rect data-k="${m}" x="${i * w + 0.5}" y="0" width="${w - 1}" height="100" rx="3" fill="var(--wk)"/>`;
    if (m % 12 === 0) a += `<text x="${i * w + w / 2}" y="93" text-anchor="middle" font-size="11" font-weight="500" fill="var(--keyink)">C${m / 12 - 1}</text>`;
    if (isBlack(m + 1) && m < hi) b += `<rect data-k="${m + 1}" x="${(i + 1) * w - w * 0.31}" y="0" width="${w * 0.62}" height="62" rx="2" fill="var(--bk)"/>`;
  });
  return `<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">${a}${b}</svg>`;
}
export const keyColour = (n) => (n.wrong ? 'var(--neg)' : n.h === 'L' ? 'var(--lh)' : 'var(--rh)');

/* ---------- compare ---------- */
// v: { title, stats: [a, b], takes: [{ day, when, keysOnly }], hear, labels: [..], playing }
export function compareHtml(v) {
  const [a, b] = v.stats;
  const tile = (n, k, f = (q) => q) => `<div><span class="meta">${n}</span><span class="n"><i>${f(a[k])}</i> → ${f(b[k])}</span></div>`;
  const row = (t, i) => `<div class="cw${v.hear === i ? ' hear' : ''}" data-w="${i}"><div class="ln"><span class="key" style="background:${CK[i]}"></span><b>Day ${t.day}</b><span class="meta">${esc(t.when)}${t.keysOnly ? ' · keys only' : ''}</span><span class="sp"></span>${act('cm-chg', i, 'Change', 'btn sm')}${act('popen', t.id, 'Open', 'btn sm')}</div><canvas id="cm${i}"></canvas></div>`;
  return `<div class="ct">${tile('Length', 'ms', clock)}${tile('Mistakes', 'errs')}${tile('Pauses over 1 s', 'pauses')}${tile('Average tempo', 'bpm', (q) => q + ' bpm')}</div>
   ${row(v.takes[0], 0)}${row(v.takes[1], 1)}
   <div class="cw ctempo"><div class="ln"><b>Tempo of every bar</b><span class="meta" id="cmBt"></span></div><canvas id="cm2"></canvas></div>
   <div class="pdock">${act('cm-pp', '', v.playing ? PAUSE : PLAY, 'pp', ' id="cmPp" aria-label="Play"')}<span class="tm" id="cmTm"></span><span class="sp"></span><span class="meta">Listen to</span>${seg('cm-hear', v.hear, [[0, v.labels[0]], [1, v.labels[1]]])}</div>`;
}
export const compareTop = (title) => `${backBtn}<div class="ltt"><h1>Compare</h1><span class="lgoal fst">${esc(title)}</span></div>`;

// One take on the bar axis [from, to). v: { src, pass, from, to, pos, colour, on }
export function drawTake(el, v) {
  const C = colours(), [x, w, h] = canvas(el), n = v.to - v.from, bw = w / n;
  for (const b of v.pass.bars) {
    if (b.bar < v.from || b.bar >= v.to) continue;
    const q = (b.bar - v.from) * bw;
    x.fillStyle = 'rgba(255,255,255,.12)'; x.fillRect(q, 0, 1, h);
    wave(x, v.src, b.t0, b.t1, q + 1, q + bw, 15, h - 15, v.on ? v.colour : C.dim);
    if (bw > 22 || b.bar % 4 === 0) { x.fillStyle = C.mut; x.fillText(b.bar + 1, q + 3, 10); }
  }
  const at = (ms) => {
    for (const b of v.pass.bars) if (ms < b.t1) return b.bar + Math.max(0, (ms - b.t0) / (b.t1 - b.t0));
    return v.pass.bars[v.pass.bars.length - 1].bar + 1;
  };
  for (const m of v.pass.mistakes) if (m.bar >= v.from && m.bar < v.to) { x.fillStyle = C.neg; x.fillRect((at(m.at) - v.from) * bw - 1, 14, 2, h - 14); }
  for (const m of v.pass.pauses) {
    const a = Math.max(v.from, at(m.at)), z = Math.min(v.to, at(m.to));
    if (z > a) { x.fillStyle = 'rgba(255,255,255,.12)'; x.fillRect((a - v.from) * bw, 14, (z - a) * bw, h - 14); }
  }
  x.fillStyle = C.ink; x.fillRect((v.pos - v.from) * bw - 1, 12, 2, h - 12);
}
// Quarter notes a minute of every bar, both takes, against the written tempo.
export function drawTempo(el, v) {
  const C = colours(), [x, w, h] = canvas(el), n = v.to - v.from, bw = w / n;
  const lines = v.passes.map((p) => p.bars.filter((b) => b.bar >= v.from && b.bar < v.to).map((b) => ({ i: b.bar - v.from, v: barBpm(b) })));
  const top = Math.max(v.written * 1.2, ...lines.flat().map((q) => Math.min(q.v, v.written * 2))) * 1.05;
  const Y = (q) => h - 6 - (Math.min(q, top) / top) * (h - 16);
  x.strokeStyle = 'rgba(255,255,255,.22)'; x.setLineDash([3, 4]); x.beginPath(); x.moveTo(0, Y(v.written)); x.lineTo(w, Y(v.written)); x.stroke(); x.setLineDash([]);
  x.fillStyle = C.mut; x.fillText(`${v.written} written`, 2, Y(v.written) - 4);
  lines.forEach((l, i) => {
    x.strokeStyle = x.fillStyle = CK[i]; x.lineWidth = 2; x.lineJoin = 'round';
    x.beginPath(); l.forEach((q, j) => x[j ? 'lineTo' : 'moveTo']((q.i + 0.5) * bw, Y(q.v))); x.stroke();
    if (l.length === 1) x.fillRect((l[0].i + 0.5) * bw - 2, Y(l[0].v) - 2, 4, 4);
  });
  x.lineWidth = 1; x.fillStyle = C.ink; x.fillRect((v.pos - v.from) * bw - 1, 0, 2, h);
}
export const barTime = (pass, from, pos) => timeOfPos(pass, pos) - timeOfPos(pass, from);

/* ---------- sheets ---------- */
const panel = (title, body) => `<div class="ms rs" role="dialog" aria-label="${esc(title)}"><div class="ms-h"><div class="h2">${esc(title)}</div><span class="sp"></span><button class="btn sq ghost" data-act="sheet" data-v="" aria-label="Close">×</button></div><div class="recsheet">${body}</div></div>`;
// list: [{ id, name, meta, bars }]
export function pickHtml(list, opening) {
  const rows = list.map((c) => act('cm-pick', c.id, `<div class="g"><div class="t">${esc(c.name)}</div><div class="meta">${nb(c.meta)}</div></div><span class="meta">${c.bars}</span>`, 'row')).join('');
  return panel('Compare with', rows ? `<p class="meta recp">Recordings with the same bars, the same song and hands.</p><div>${rows}</div>` : `<p class="meta recp">${opening ? 'Opening…' : 'No other recording has these bars yet. Play them again with the microphone on.'}</p>`);
}
// v: { nudge, note, on }
export function syncHtml(v) {
  return panel('Sound and keys', `<p class="meta recp">The app lines the sound up with the keys by itself, from the strong notes of every recording. Move it by hand only if the keys on the screen light up early or late.</p>
   <div class="recbox"><div class="recl"><div class="g">${v.note}</div></div><div class="recl"><span class="meta">Earlier</span><input type="range" id="plOff" min="-150" max="150" step="5" value="${v.nudge}" aria-label="Move the keys" class="plrange"><span class="meta">Later</span></div><div class="recl"><div class="g num" id="plOffv">${v.nudge} ms by hand</div>${act('pl-off0', '', 'Back to 0')}</div></div>`);
}
