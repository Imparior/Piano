// Optional pedal practice, what is drawn (0.90.0, stage 2; mockup approved by Viktor 2026-12-24). Pure strings: the
// state is app/pedalui.js, the rules are engine/pedal.js. No note letters in any pedal text (eye rule).

import { ICON } from './frameparts.js';

export const PED_H = 44; // room under a staff system / the timeline for the line, the verdict marks and their words
export const PED_NOTE = '<div class="meta">Pedal: shows under the notes where to press and lift it, and tells you after the pass how the changes went. Never graded.</div>';
export const PED_FOOT = '<span class="foot" id="pfoot" hidden><i></i><span>Pedal up</span></span>';
export const PED_BTN = '<button class="btn pedb" data-act="sg" data-x="pedal" aria-pressed="true" title="Turn the pedal practice off">Pedal on</button>';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const EPS = 1e-6;
const f1 = (v) => Math.round(v * 10) / 10;
export const secs = (ms) => (ms / 1000).toFixed(1) + ' s';

// The beat his hands were on at `ms` of the pass (evs = flow onsets { t beat, at ms }).
export function beatAtPass(evs, ms) {
  if (evs.length < 2) return evs.length ? evs[0].t : 0;
  let i = 0;
  while (i < evs.length - 2 && evs[i + 1].at <= ms) i++;
  const a = evs[i], b = evs[i + 1];
  return a.t + ((ms - a.at) / (b.at - a.at || 1)) * (b.t - a.t);
}

// g (the geometry of one staff system or of the timeline): lx left edge, endX, yP top of the lane, barX [x of each bar
// line, then the end], first / last bar index, tFrom / tTo beats, x(beat), pad (room the first press leaves the label).
// o: segs, kinds (engine pedalBars), edit, ed (bar being edited), res { items, ped [[ms, 1|0]], evs }, sel (item index).
export function pedalLane(g, o) {
  const y1 = g.yP + 2, y2 = g.yP + 13, h = [], x0 = g.lx + 2;
  h.push(`<text class="plab" x="${x0}" y="${y2 + 1}">Pedal</text>`);
  for (const s of o.segs) {
    if (!(s.to > g.tFrom + EPS && s.from < g.tTo - EPS)) continue;
    const prev = o.segs.some((p) => Math.abs(p.to - s.from) < EPS), next = o.segs.some((p) => Math.abs(p.from - s.to) < EPS), starts = s.from >= g.tFrom - EPS;
    const a = f1(Math.max(starts ? g.x(s.from) : g.x(g.tFrom) - 14, g.lx + (g.pad || 0))), e = f1(s.to < g.tTo - EPS ? g.x(s.to) : g.endX - 2);
    let d;
    if (!starts) d = `M${a} ${y2}`;
    else if (prev) d = (Math.abs(s.from - g.tFrom) < EPS ? `M${a - 5} ${y2} L${a} ${y1}` : `M${a} ${y1}`) + ` L${a + 5} ${y2}`;
    else d = `M${a} ${y1} V${y2}`;
    if (s.to > g.tTo - EPS) d += ` H${e}` + (next ? '' : ` V${y1}`);
    else d += next ? ` H${e - 5} L${e} ${y1}` : ` H${e - 3} V${y1}`;
    h.push(`<g class="pseg-l" data-a="${s.from}" data-b="${s.to}"><path class="pl" d="${d}"/></g>`);
  }
  for (let i = g.first; i <= g.last; i++) {
    const k = i - g.first, xa = g.barX[k], xb = g.barX[k + 1] ?? g.endX;
    if (o.kinds[i] && o.kinds[i].kind === 'none') h.push(`<text class="pnone" x="${f1((xa + xb) / 2)}" y="${y2}">no pedal</text>`);
    if (o.edit) h.push(`<rect class="phit" data-act="sg" data-x="pedbar" data-v="${i}" x="${f1(xa + 2)}" y="${y1 - 8}" width="${f1(Math.max(0, xb - xa - 4))}" height="42" rx="6"><title>Pedal in bar ${i + 1}</title></rect>`);
    if (o.edit && o.ed === i) h.push(`<rect class="psel" x="${f1(xa + 3)}" y="${y1 - 5}" width="${f1(Math.max(0, xb - xa - 6))}" height="24" rx="6"/>`);
  }
  if (o.res) marks(g, o, y2 + 6, h);
  return `<g class="pedal">${h.join('')}</g>`;
}

// The result under the line: green where his foot was down, red where the old sound stayed, a dashed gap.
function marks(g, o, y, h) {
  const { res } = o, evs = res.evs;
  if (!evs.length) return;
  const at = (beat) => { const e = evs.find((q) => Math.abs(q.t - beat) < EPS); return e ? e.at : null; };
  const clampX = (beat) => Math.min(g.endX - 2, g.x(Math.max(g.tFrom, Math.min(g.tTo, beat))));
  let dn = null;
  const own = (t0, t1) => {
    const a = Math.max(beatAtPass(evs, t0), g.tFrom), b = Math.min(beatAtPass(evs, t1), g.tTo);
    if (b - a > 0.02) h.push(`<rect class="own" x="${f1(clampX(a))}" y="${y}" width="${f1(Math.max(2, clampX(b) - clampX(a)))}" height="6" rx="3"/>`);
  };
  for (const [ms, down] of res.ped) {
    if (down) { if (dn == null) dn = ms; } else if (dn != null) { own(dn, ms); dn = null; }
  }
  if (dn != null) own(dn, evs[evs.length - 1].at + 1000);
  res.items.forEach((it, i) => {
    if (it.beat < g.tFrom - EPS || it.beat >= g.tTo - EPS || it.kind === 'ok' || it.kind === 'gray' || it.kind === 'none') return;
    const x = g.x(it.beat), t = at(it.beat);
    let a = x - 8, b = x + 24;
    if (it.kind === 'long' || it.kind === 'caught') {
      const xe = Math.max(x + 8, t == null ? x + 16 : clampX(beatAtPass(evs, t + it.ms)));
      b = xe + 8;
      h.push(`<rect class="pbad" x="${f1(x)}" y="${y - 3}" width="${f1(xe - x)}" height="12" rx="3"/><text class="pt l" x="${f1((x + xe) / 2)}" y="${y + 20}">${it.kind === 'caught' ? 'too soon' : '+' + secs(it.ms)}</text>`);
    } else if (it.kind === 'gap') {
      const w = Math.max(16, ((x - clampX(it.beat - 0.5)) * (it.ms || 0)) / 375), xs = x - Math.min(w, 60);
      a = xs - 8; b = x + 8;
      h.push(`<rect class="pgap" x="${f1(xs)}" y="${y - 2}" width="${f1(x - xs - 1)}" height="10" rx="3"/><text class="pt g" x="${f1((x + xs) / 2)}" y="${y + 20}">gap</text>`);
    } else {
      h.push(`<rect class="pgap" x="${f1(x)}" y="${y - 2}" width="20" height="10" rx="3"/><text class="pt g" x="${f1(x + 10)}" y="${y + 20}">not again</text>`);
    }
    if (o.sel === i) h.push(`<rect class="psel" x="${f1(a + 3)}" y="${y - 7}" width="${f1(b - a - 6)}" height="32" rx="6"/>`);
    h.push(`<rect class="phit" data-act="sg" data-x="peditem" data-v="${i}" x="${f1(Math.min(a, (a + b) / 2 - 22))}" y="${y - 14}" width="${f1(Math.max(44, b - a))}" height="42"><title>This pedal change</title></rect>`);
  });
}

/* ---------- the result ---------- */

export const viewSeg = (view) => `<div class="seg pvseg" role="group" aria-label="What the line shows">${[['pedal', 'Pedal'], ['timing', 'Timing']].map(([v, t]) => `<button data-act="sg" data-x="pedview" data-v="${v}" aria-pressed="${view === v}">${t}</button>`).join('')}</div>`;
export const keyRow = (view) => `<div class="flkey">${viewSeg(view)}<span><i class="ok"></i>Your pedal</span><span><i class="pause"></i>Held too long</span><span><i class="gapk"></i>Gap in the sound</span></div>`;

// "Held too long into bar 8, a gap before bar 11." bar(beat) = the bar number as written on the sheet.
export function faultLine(items, bar) {
  const words = { long: (n) => `held too long into bar ${n}`, caught: (n) => `pressed again too soon in bar ${n}`, gap: (n) => `a gap before bar ${n}`, again: (n) => `not pressed again in bar ${n}` };
  const list = items.filter((x) => words[x.kind]).map((x) => words[x.kind](bar(x.beat)));
  if (!list.length) return '';
  const s = list.slice(0, 3).join(', ') + (list.length > 3 ? `, and ${list.length - 3} more` : '');
  return s[0].toUpperCase() + s.slice(1) + '.';
}

const btn = (x, t, cls = 'btn') => `<button class="${cls}" data-act="sg" data-x="${x}">${t}</button>`;
export function resultCard(res, bar, left) {
  if (!res.used) return `<div class="blk flcard pcard"><div><div class="h2">No pedal in this pass</div><div class="meta">That is fine, nothing depends on it. If you did press it, the piano sent no signal: check the plug at the back of the FP-10.</div></div><div class="flcb">${btn('pedal', 'Turn pedal off', 'btn sm ghost')}${btn('pedhow', 'Test the pedal')}</div></div>`;
  const title = res.n ? `Pedal: ${res.ok} of ${res.n} ${res.n === 1 ? 'change' : 'changes'} clean` : 'Pedal: no change could be judged';
  const faults = faultLine(res.items, bar), line = faults || (res.n ? 'Every judged change was clean.' : 'A change counts when the notes on both sides of it were played.');
  return `<div class="blk flcard pcard"><div><div class="h2">${title}</div><div class="meta">${esc(line)} Not graded.</div></div><div class="flcb">${btn('pedhow', 'How to change it')}${left ? btn('pedleft', 'Left hand + pedal') : ''}</div></div>`;
}

/* ---------- the sheets (the app's one sheet) ---------- */

const head = (t) => `<div class="sh-top"><div class="h2">${esc(t)}</div><button class="ib" data-act="sheet" data-v="" aria-label="Close">${ICON.x}</button></div>`;

export function howHtml({ seen, source }) {
  const r = (x, w, y, c, o = '') => `<rect x="${x}" y="${y}" width="${w}" height="12" rx="4" fill="${c}" ${o}/>`;
  const from = source === 'file' ? 'The places are the pedal marks of your MIDI file.' : 'This piece has no pedal marks, so the places are the app’s suggestion.';
  return `${head('How to change the pedal')}<div class="pedsheet">
  <svg class="zoom" viewBox="0 0 360 82" role="img" aria-label="The foot comes up as the new note sounds and goes down right after"><text x="0" y="24">Bass</text>${r(44, 108, 14, 'var(--lh)')}${r(150, 108, 14, 'var(--lh)', 'opacity=".7"')}${r(256, 100, 14, 'var(--lh)')}<text x="0" y="55">Foot</text>${r(54, 96, 45, 'var(--mut)')}${r(170, 86, 45, 'var(--mut)')}${r(276, 80, 45, 'var(--mut)')}<path d="M150 6V66M256 6V66" stroke="var(--acc)" stroke-width="1.4" stroke-dasharray="3 3"/><text x="160" y="78" text-anchor="middle">up, then down</text><text x="266" y="78" text-anchor="middle">up, then down</text></svg>
  <div class="steps3"><b>1</b><span>Play the new bass note.</span><b>2</b><span>At that very moment lift your foot.</span><b>3</b><span>Press again at once, while the finger still holds the note.</span></div>
  <div class="flacts"><button class="btn" data-act="sg" data-x="pedsnd" data-v="clean">Hear it clean</button><button class="btn" data-act="sg" data-x="pedsnd" data-v="blur">Hear it held too long</button></div>
  <div class="psig${seen ? ' ok' : ''}" id="psig"><i></i><span>${seen ? 'The pedal works: the app sees it.' : 'Press the pedal once to test it.'}</span></div>
  <p class="meta">${from} Nothing here is graded: bars, lessons and progress stay the same with the pedal on or off.</p></div>`;
}

const KINDS = [['change', 'Change here', 'Foot up with the first note of the bar, then down again.'], ['hold', 'Keep holding', 'Foot stays down from the bar before.'], ['none', 'No pedal', 'Foot stays up in this bar.']];
export function editHtml(bar, k) {
  const cur = KINDS.find((x) => x[0] === k.kind) || KINDS[2];
  return `${head('Pedal in bar ' + (bar + 1))}<div class="pedsheet"><div class="seg pedit">${KINDS.map(([v, t]) => `<button data-act="sg" data-x="pedset" data-v="${bar}:${v}" aria-pressed="${k.kind === v}">${t}</button>`).join('')}</div>
  <p>${cur[2]}</p><p class="meta">${k.kind === k.base ? 'This is the app’s suggestion.' : 'Your own place. The app keeps it and judges by it.'}</p>${k.kind === k.base ? '' : `<div class="flacts"><button class="btn" data-act="sg" data-x="pedset" data-v="${bar}:${k.base}">Use the suggestion</button></div>`}</div>`;
}

// d: { bar (number of the new bar), kind, ms, t (ms of the change in the pass), old [[from, rings until]], neu [..],
// foot [[down, up]], up (ms from his note to the foot coming up, or null), left }
export function detailHtml(d) {
  const W = 360, a = d.t - 1150, z = d.t + 1150, x = (t) => f1(62 + ((Math.max(a, Math.min(z, t)) - a) / (z - a)) * (W - 64));
  const r = ([t0, t1], y, c) => (t1 <= a || t0 >= z ? '' : `<rect x="${x(t0)}" y="${y}" width="${f1(Math.max(2, x(t1) - x(t0)))}" height="12" rx="4" fill="${c}"/>`);
  let s = d.old.map((q) => r(q, 12, 'var(--lh)') + (d.kind === 'long' || d.kind === 'caught' ? r([Math.max(q[0], d.t), q[1]], 12, 'var(--neg)') : '')).join('');
  s += d.neu.map((q) => r(q, 36, 'var(--lh)')).join('') + d.foot.map((q) => r(q, 60, 'var(--mut)')).join('');
  const text = {
    long: `Your foot came up ${secs(d.ms)} after the new bass note, so the old one kept ringing over it. Lift at the moment you play.`,
    caught: 'The foot went down again while a finger still held the old note, so the pedal caught it. Press again once the old finger is up.',
    gap: `The sound stopped ${secs(d.ms)} before bar ${d.bar}: finger and foot both let go too early. Hold one of them until the new note.`,
    again: 'The foot did not go down again after the new note. Press again at once.',
  }[d.kind] || '';
  return `${head(`Pedal, bar ${d.bar - 1} into ${d.bar}`)}<div class="pedsheet"><p>${text}</p>
  <svg class="zoom" viewBox="0 0 ${W} 92"><text x="0" y="22">Old bass</text><text x="0" y="46">New bass</text><text x="0" y="70">Your foot</text>${s}<path d="M${x(d.t)} 6V76" stroke="var(--acc)" stroke-width="1.4" stroke-dasharray="3 3"/><text x="${x(d.t)}" y="89" text-anchor="middle">bar ${d.bar}</text></svg>
  <div class="flacts"><button class="btn" data-act="sg" data-x="pedsnd" data-v="mine">Mine</button><button class="btn" data-act="sg" data-x="pedsnd" data-v="ok">Correct</button>${d.left ? btn('pedleft', 'Left hand + pedal') : ''}</div>
  <details><summary>Technical</summary><dl><dt>Foot up</dt><dd>${d.up == null ? 'not seen' : `${d.up > 0 ? '+' : ''}${Math.round(d.up)} ms from your note`}</dd><dt>Clean up to</dt><dd>+${d.late} ms</dd><dt>Measured from</dt><dd>your own keys, not the click</dd></dl></details></div>`;
}
