// Screens of the rhythm course (0.32.0): the course list in Practice › Rhythm, the trainer with its moving lane, the
// result. Pure string builders plus one canvas painter (drawLane); app.js owns the clock and the state (S.rc).
import * as E from './engine/index.js';
import { barSvg, segH, LOCK } from './drillviews.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const row = (t, m, right) => `<div class="row"><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</div>`;
const ms = (x) => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(Math.round(x)) + ' ms';
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const MODE_WORD = { echo: 'Repeat after the app', lane: 'With the lane', sound: 'Click only', drop: 'Click drops out', listen: 'Listen' };
const MODE_HOW = {
  echo: 'The app plays a bar, you play it back in the next bar. The click goes on all the time.',
  lane: 'The lane shows this bar and the next; nothing runs along it, so count with the click. A short block = press and let go. A block with a long bar after it = press, then hold for the beats it covers.',
  sound: 'Nothing moves on screen: listen to the click and play. You see the result after the run.',
  drop: 'Click only; bars 3 and 4 are silent. Keep counting, the click comes back in bar 5.',
  listen: 'The app plays the exercise with the click. Just listen and count along.',
};

// The pattern of an exercise as bars for miniSvg (the real-notes ones: their onsets, one hand).
function exBars(ex, song) {
  if (!ex.key) return { sig: ex.sig, bars: ex.bars };
  const ns = E.rcSongNotes(ex, song), out = [];
  const nb = ex.key.to - ex.key.from;
  for (let b = 0; b < Math.min(nb, 2); b++) {
    const on = [...new Set(ns.filter((n) => n.bar === b).map((n) => n.t - b * ex.sig))].sort((x, y) => x - y);
    out.push(on.map((t) => [t, Math.max(...ns.filter((n) => n.bar === b && Math.abs(n.t - b * ex.sig - t) < 1e-6).map((n) => n.d))]));
  }
  return { sig: ex.sig, bars: out };
}
// Note names of a real-notes exercise, by hand: "R: B♭ A B♭ G · L: G F E♭ D"
export function noteLine(ex, song) {
  if (!ex.key) return '';
  const ns = E.rcSongNotes(ex, song), name = (m) => E.noteName(m).replace(/\d+$/, '').replace('A#', 'B♭').replace('D#', 'E♭').replace('G#', 'A♭').replace('C#', 'D♭').replace('F#', 'F♯');
  const per = (h) => { const xs = ns.filter((n) => n.h === h && n.bar < 1); return xs.length ? (h === 'R' ? 'Right: ' : 'Left: ') + xs.map((n) => name(n.m)).join(' ') : ''; };
  return [per('R'), per('L')].filter(Boolean).join(' · ') + (ex.key.to - ex.key.from > 1 ? ' …' : '');
}

/* ================= course list (Practice › Rhythm › Course) ================= */
export function vRcCourse(S, cfg, X, tabRow) {
  const { course, sel, lat, song } = X;
  const all = course.flatMap((s) => s.ex), cur = all.find((x) => x.id === sel) || all.find((x) => x.st === 'now') || all[0];
  const stages = course.map((sg) => {
    const done = sg.ex.every((x) => x.st === 'done');
    const items = sg.ex.map((x) => {
      const r = x.st === 'lock' ? 'opens after the one before' : x.st === 'done' ? (x.top ? 'all steps · ' + x.bpm + ' bpm' : 'learned · ' + esc(x.stepTitle.toLowerCase())) : esc(x.stepTitle) + (x.last ? ' · last ' + pct(x.last.hit, x.last.total) + ' %' : '');
      return `<button class="lstep ${x.st === 'done' ? 'done' : x.st === 'now' ? 'now' : x.st === 'lock' ? 'lock' : ''}${cur && x.id === cur.id ? ' sel' : ''}" data-act="rc-sel" data-v="${x.id}"><span class="lnum">${x.st === 'done' ? '✓' : sg.n}</span><span class="g"><span class="t">${esc(x.title)}</span><div class="meta">${r}</div></span>${x.st === 'lock' ? '<span class="r">' + LOCK + '</span>' : ''}</button>`;
    }).join('');
    return `<p class="cap" style="padding-top:10px">${sg.n} · ${esc(sg.title)}${done ? ' · done' : ''}</p><div class="lad">${items}</div>`;
  }).join('');
  const left = `<div class="blk flush">
    ${row('Rhythm', 'Course: from zero, step by step', segH('rhythm.src', [['course', 'Course'], ['basics', 'Basics'], ['piece', 'Shchedryk'], ['random', 'Random']], 'course'))}
    ${row('Delay', lat.guess ? 'Not measured yet: ' + lat.ms + ' ms is a guess. Measure it once per device (and again for Bluetooth)' : 'Measured: ' + lat.ms + ' ms between the click you hear and the key the app gets. It is taken off every press', `<button class="btn" data-act="rc-cal">${lat.guess ? 'Measure' : 'Again'}</button>`)}
  </div><div class="blk flush">${stages}<p class="meta" style="margin:4px 0 12px">Each exercise: repeat after the app, with the lane, click only, then tighter windows (±150, ±100, ±75, ±50 ms) and a click that drops out. Click only at ±150 opens the next one.</p></div>`;
  let right = '';
  if (cur) {
    const ex = E.rcEx(cur.id), sg = E.rcStage(ex.stage), b = exBars(ex, song), st = E.RC_STEPS[cur.step];
    const lock = cur.st === 'lock';
    right = `<div class="blk" style="align-self:start"><p class="cap">Stage ${sg.n} · ${esc(sg.title)}</p><div class="h2">${esc(ex.title)}</div>
      <div class="pbig rbars" style="grid-template-columns:repeat(${b.bars.length},1fr);margin:10px 0">${b.bars.map((x) => `<div class="rbar">${barSvg(x, b.sig)}</div>`).join('')}</div>
      ${ex.key ? `<p class="meta" style="margin:0 0 8px">${esc(noteLine(ex, song))}</p>` : '<p class="meta" style="margin:0 0 8px">Any one key, any hand: only the timing counts.</p>'}
      <p class="meta" style="margin:0 0 6px"><b style="color:var(--ink)">Now: ${esc(st.title)}</b> · ±${E.RC.TOL[st.tol]} ms · ${cur.bpm} bpm · ${ex.sig}/4</p>
      <p class="meta" style="margin:0 0 12px">${MODE_HOW[st.mode]}</p>
      ${ex.sub ? row('& click', 'A soft click halfway through each beat', segH('rhythm.sub', [['on', 'On'], ['off', 'Off']], cfg.rhythm.sub === 'off' ? 'off' : 'on')) : ''}
      ${lock ? `<p class="meta" style="margin:0 0 10px">${LOCK} Opens when the exercise before it is learned. You can still try it.</p>` : ''}
      <div class="btns eq"><button class="btn" data-act="rc-intro" data-v="${ex.id}">How it works</button><button class="btn" data-act="rc-listen" data-v="${ex.id}">Listen</button><button class="btn pri lg" data-act="rc-start" data-v="${ex.id}">Start</button></div></div>`;
  }
  return `<div class="scroll"><div class="grid g21"><div class="grid">${tabRow}${left}</div>${right}</div></div>`;
}

/* ================= trainer ================= */
// Bars of the still pattern a click-only run shows: the exercise's pattern bars (real notes: the first two).
export const earShow = (plan) => { const ex = E.rcEx(plan.ex); return ex.key ? Math.min(2, plan.nBars) : ex.bars.length; };
export function vRc(S) {
  const R = S.rc, ex = E.rcEx(R.plan.ex), sg = E.rcStage(ex.stage), ear = R.plan.mode === 'sound' || R.plan.mode === 'drop';
  const sub = ex.sub ? `<button class="btn${R.subOn ? ' pri' : ''}" data-act="rc-sub" id="rcsub" aria-pressed="${R.subOn}">&amp; click</button>` : '';
  return `<div class="top"><button class="btn sq" data-act="rc-close" aria-label="Close">×</button><div class="bar"><i id="rcprog" style="width:0%"></i></div><span class="meta num" id="rccount"></span><span class="chip acc num bpm">${R.plan.bpm} bpm</span>${sub}</div>
  <div class="scroll"><div class="rcwrap">
   <div class="blk rcrun"><div class="rhead"><div class="g"><div class="h2">${esc(ex.title)}</div><div class="meta">Stage ${sg.n} · ${MODE_WORD[R.plan.mode]} · ±${R.plan.tolMs} ms · ${ex.sig}/4${ex.key ? '' : ' · any key'}</div></div><span class="mstate on" id="rcst"></span></div>
    <div class="rcbig" id="rcbig"><span class="n">·</span><span class="w"></span></div>
    <div class="rcbeats" id="rcbeats">${Array.from({ length: ex.sig }, (_, k) => `<i class="${k === 0 ? 'one' : ''}"></i>`).join('')}</div>
    ${ear ? `<p class="rcsay" id="rcsay"><b>Play this:</b> ${esc(E.rcSay(ex) || (ex.key ? 'the notes below, in this rhythm (bars 1–' + earShow(R.plan) + ' shown).' : ''))}</p>` : ''}
    <div class="rclanew${ear ? ' blind' : ''}"><canvas id="rclane"></canvas><div class="rcblind" id="rcblind"></div></div>
    ${ear ? '<p class="rcsay" style="margin:6px 0 0;font-size:12px;color:var(--dim)">Nothing moves: count with the click.</p>' : ''}
    ${ex.key ? `<p class="meta" style="margin:8px 0 0;text-align:center">${esc(noteLine(ex, S.rcSong))}</p>` : ''}
    <div class="fl m rcfb" id="rcfb">&nbsp;</div>
    <div class="rlg">${ex.hold ? '<span><i style="background:var(--acc);opacity:.6"></i>press</span><span><i style="background:var(--acc);opacity:.3;width:22px;height:6px"></i>hold</span>' : '<span><i style="background:var(--acc);opacity:.6"></i>press</span>'}<span><i style="background:var(--pos)"></i>on time</span><span><i style="background:var(--warn)"></i>early / late</span><span><i style="background:var(--neg)"></i>missed / extra</span><span><i style="background:var(--ink);width:3px"></i>your press</span></div>
    <div id="rcover"></div></div>
   <button class="tapbtn" id="rctap">No piano? Tap here or press Space</button>
  </div></div>`;
}
// The stage intro (before the first exercise of a stage, or "How it works").
export function introHtml(R) {
  const ex = E.rcEx(R.plan.ex), sg = E.rcStage(ex.stage);
  return `<div class="pausebg rcintro"><p class="cap" style="margin:0">Stage ${sg.n}</p><div class="h2">${esc(sg.title)}</div>${sg.lines.map((l) => `<p class="meta" style="margin:0;font-size:14px;color:var(--ink)">${esc(l)}</p>`).join('')}
    <p class="meta" style="margin:0">${MODE_HOW[R.plan.mode] || ''}</p>
    <div class="btns"><button class="btn" data-act="rc-demo">${R.demo ? 'Stop' : 'Listen to an example'}</button><button class="btn pri" data-act="rc-go">Start</button></div></div>`;
}
// The pattern as a still picture with the lane's shapes (0.40.1): a short block = press; a held note (hold exercises,
// 2 beats or more) = block + bar to the beat where you let go + "hold N". Counts under it, the pressed ones bright.
export function patSvg(ex, song) {
  const b = exBars(ex, song), U = 64, gap = 14, H = 78, y0 = 14, h = 30, sig = b.sig;
  const W = b.bars.length * sig * U + (b.bars.length - 1) * gap, s = [`<svg class="rcpat" viewBox="0 0 ${W} ${H}">`];
  b.bars.forEach((bar, bi) => {
    const x0 = bi * (sig * U + gap);
    s.push(`<rect class="bg" x="${x0}" y="0" width="${sig * U}" height="${H}" rx="10"/>`);
    for (let k = 1; k < sig; k++) s.push(`<line class="bt" x1="${x0 + k * U}" x2="${x0 + k * U}" y1="${y0 - 4}" y2="${y0 + h + 4}"/>`);
    const on = new Set(bar.map(([t]) => t));
    for (let q = 0; q < sig * 2; q++) { const t = q / 2; if (!Number.isInteger(t) && !on.has(t)) continue; s.push(`<text class="ct${on.has(t) ? ' on' : ''}" x="${x0 + t * U + 14}" y="${H - 8}">${Number.isInteger(t) ? t + 1 : '&'}</text>`); }
    for (const [t, d] of bar) {
      const x = x0 + t * U + 4, hx = Math.min(24, d * U * 0.45);
      if (ex.hold && d >= E.RC.HOLD_MIN) {
        const x1 = x0 + (t + d) * U - 4;
        s.push(`<rect class="tail" x="${x + hx - 4}" y="${y0 + h / 2 - 7}" width="${x1 - x - hx + 4}" height="14" rx="5"/><rect class="end" x="${x1 - 3}" y="${y0 + 3}" width="3" height="${h - 6}"/>`);
        s.push(`<text class="hl" x="${(x + hx + x1) / 2}" y="${y0 + h / 2 + 4}">hold ${d}</text>`);
      }
      s.push(`<rect class="head" x="${x}" y="${y0}" width="${hx}" height="${h}" rx="6"/>`);
    }
  });
  return s.join('') + '</svg>';
}
function showHtml(R, song) {
  const ex = E.rcEx(R.plan.ex), say = E.rcSay(ex);
  return `<div class="pausebg rcintro rcshow"><p class="cap" style="margin:0">Next: ${esc(MODE_WORD[R.plan.mode].toLowerCase())}</p><div class="h2">${esc(ex.title)}</div>
    ${patSvg(ex, song)}
    <p class="meta" style="margin:0;font-size:15px;color:var(--ink)">${say ? esc(say) : esc(noteLine(ex, song))}</p>
    <p class="meta" style="margin:0">${ex.hold ? 'Short block = press and let go. Block with a long bar = press and keep the key down until the line. ' : ''}First listen: the app plays it with the click and shows it on the lane. Then you play it with the click only: the picture stays still, nothing moves.</p>
    <div class="btns"><button class="btn" data-act="rc-go">Skip, I know it</button><button class="btn pri" data-act="rc-hear">Listen first</button></div></div>`;
}
export function overHtml(R, song) {
  if (R.st === 'intro') return introHtml(R);
  if (R.st === 'show') return showHtml(R, song);
  if (R.st === 'heard') return `<div class="pausebg"><div class="h2">That was ${esc(E.rcEx(R.plan.ex).title.toLowerCase())}</div><div class="meta">${R.then && E.rcEx(R.then) && (R.thenO || {}).step >= 2 ? 'Your turn: the same, with the click only. The picture stays still and nothing moves. A count-in comes first.' : 'Your turn: the same with the click. A count-in comes first.'}</div><div class="btns"><button class="btn" data-act="rc-relisten">Listen again</button><button class="btn pri" data-act="rc-go">Start</button></div></div>`;
  if (R.st === 'nosound') return `<div class="pausebg"><div class="h2">No sound</div><div class="meta">The phone stopped the app's sound, so the click would be silent. Tap to turn it on: the run starts again from the count-in. Still nothing? Turn up the media volume.</div><div class="btns"><button class="btn" data-act="rc-close">Close</button><button class="btn pri" data-act="rc-sound">Turn sound on</button></div></div>`;
  if (R.st === 'stopped') return `<div class="pausebg"><div class="h2">Stopped</div><div class="meta">${R.fb && R.fb[0] === 'm' ? esc(R.fb[1]) : 'A run that was stopped is not stored.'}</div><div class="btns"><button class="btn" data-act="rc-close">Close</button><button class="btn pri" data-act="rc-again">Start again</button></div></div>`;
  return '';
}

function holdWord(plan, pos) {
  const ns = [...(plan.app || []), ...(plan.exp || [])].sort((x, y) => x.t - y.t);
  const on = ns.find((n) => pos >= n.t - 0.05 && pos < n.t + Math.min(0.5, n.d));
  if (on) return n2(on);
  const held = ns.find((n) => n.d >= 2 && pos > n.t && pos < n.t + n.d);
  if (held) return pos > n2t(held) - 1 ? 'hold · let go on ' + ((((Math.round(n2t(held)) % plan.sig) + plan.sig) % plan.sig) + 1) : 'hold';
  return ns.some((n) => n.t <= pos) && !ns.some((n) => n.t < pos + 0.05 && pos < n.t + n.d) ? 'rest' : '';
  function n2(n) { return n.d >= 2 ? 'press · hold ' + (Number.isInteger(n.d) ? n.d : n.d.toFixed(1)) : 'press'; }
  function n2t(n) { return n.t + n.d; }
}
// Big count: the beat in the bar (1 2 3 4), & on the half beat when the exercise has eighths. pos = beats from bar 1.
export function bigCount(plan, pos) {
  if (pos == null) return { n: '·', w: '', cls: '' };
  const sig = plan.sig, b = Math.floor(pos + 1e-6), k = ((b % sig) + sig) % sig, half = pos - b >= 0.5;
  const bar = Math.floor(b / sig);
  const end = plan.nBars * sig;
  if (pos >= end) return { n: '✓', w: 'done', cls: '' };
  if (pos >= 0 && (plan.mode === 'sound' || plan.mode === 'drop')) return { n: '♪', w: plan.quiet.includes(bar) ? 'no click · keep counting' : 'by ear', cls: ' ear' }; // click only: nothing timed on screen
  let w = pos < 0 ? 'count-in' : plan.mode === 'echo' ? (bar % 2 ? 'you' : 'listen') : plan.mode === 'listen' ? 'listen' : plan.quiet.includes(bar) ? 'no click · keep counting' : '';
  // 0.35.2: where holding counts, the word says what the key does now: press · hold 2, hold, let go, rest
  if (pos >= 0 && plan.hold) { const d = holdWord(plan, pos); if (d) w = w ? w + ' · ' + d : d; }
  return { n: half && plan.sub ? '&' : String(k + 1), w, cls: (k === 0 && !half ? 'one' : '') + (half && plan.sub ? ' and' : '') + (pos < 0 ? ' cnt' : '') };
}

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const KIND_COL = { ok: '--pos', early: '--warn', late: '--warn', miss: '--neg' };
// The lane: notes as blocks moving to the left, the now line at 22 % of the width; two bars ahead are visible.
// o = { blind (click-only steps: the pattern drawn still, o.show bars, never judged), review (whole run) }
export function drawLane(cv, R, pos, o = {}) {
  if (!cv) return;
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  // click only (0.40.1, Viktor 2026-12-13 "непонятно ж"): the lane is not empty any more. It shows the pattern once, still,
  // like a printed bar (press and hold shapes, counts); nothing moves and nothing says where you are: that is by ear.
  const still = o.blind && !o.review;
  const P = R.plan, sig = P.sig, end = P.nBars * sig, two = !P.anyKey && P.exp.some((e) => e.h === 'L') && P.exp.some((e) => e.h === 'R');
  const C = { ink: css('--ink'), mut: css('--mut'), dim: css('--dim'), line: css('--line2'), acc: css('--acc'), blk2: css('--blk2'), pos: css('--pos'), warn: css('--warn'), neg: css('--neg'), lh: css('--lh'), rh: css('--rh') };
  // the view: review = the whole run; else from (pos - 0.9 bar) to (pos + 2 bars)
  let a, z, nowX = null;
  if (o.review) { a = -0.25; z = end + 0.25; }
  else if (still) { a = -0.12; z = (o.show || 1) * sig + 0.12; }
  // 0.35.2 (Viktor 2026-12-12, "эта бегущая полоса ... её убрать нужно"): nothing runs. The lane shows this bar and the
  // next and steps on one bar at each bar line; where you are comes from the count and the click, not from a line.
  else { const p = pos == null ? -P.count * sig : pos, b0 = Math.floor((p + 1e-6) / sig) * sig; a = b0 - 0.12; z = b0 + 2 * sig + 0.12; }
  const X = (t) => ((t - a) / (z - a)) * W;
  const top = 22, laneH = H - top - 18, lanes = two ? [['R', top, laneH / 2 - 3], ['L', top + laneH / 2 + 3, laneH / 2 - 3]] : [['*', top, laneH]];
  // count-in and quiet / app bars shaded
  // shaded spans, their word in the middle behind the notes
  const shade = (b0, b1, col, txt) => { const x0 = Math.max(0, X(b0)), x1 = Math.min(W, X(b1)); if (x1 <= x0) return; g.fillStyle = col; g.fillRect(x0, top - 4, x1 - x0, laneH + 8); if (txt && x1 - x0 > 60) { g.fillStyle = C.dim; g.font = '600 10px Inter Tight, system-ui'; const w = g.measureText(txt).width; g.fillText(txt, (x0 + x1 - w) / 2, top + laneH / 2 + 4); } };
  if (!still) shade(-P.count * sig, 0, 'rgba(255,255,255,.035)', 'COUNT-IN');
  if (!still) for (const q of P.quiet || []) shade(q * sig, (q + 1) * sig, 'rgba(236,198,95,.07)', o.review || !o.blind ? '' : 'NO CLICK');
  if (P.mode === 'echo') for (let b = 0; b < P.nBars; b += 2) shade(b * sig, (b + 1) * sig, 'rgba(134,174,240,.07)', '');
  // grid: beats, bars, counts
  g.font = '500 11px Inter Tight, system-ui';
  for (let b = Math.ceil(a * 2) / 2; b <= z; b += 0.5) {
    const x = X(b), whole = Number.isInteger(b), bar = whole && ((b % sig) + sig) % sig === 0;
    if (!whole && !P.sub) continue;
    g.strokeStyle = bar ? C.line : 'rgba(255,255,255,.06)';
    g.lineWidth = bar ? 1.5 : 1;
    g.beginPath(); g.moveTo(x, top - 6); g.lineTo(x, top + laneH + 6); g.stroke();
    if (b >= (still ? 0 : -P.count * sig) && b < (still ? (o.show || 1) * sig : end)) { g.fillStyle = bar ? C.mut : C.dim; g.fillText(whole ? String((((b % sig) + sig) % sig) + 1) : '&', x + 3, 13); }
  }
  const M = R.M || { notes: [] }, presses = R.presses || [], bm = P.beatMs;
  if (still) { // the pattern: its notes, never judged
    for (const n of P.exp) {
      if (n.bar >= (o.show || 1)) continue;
      const ln = lanes.find((l) => l[0] === '*' || l[0] === n.h) || lanes[0];
      const hx = noteShape(g, X, n, ln, hexA(C.acc, 0.6), hexA(C.acc, 0.3), P.hold, C);
      if (!P.anyKey && hx > 16) { g.fillStyle = C.ink; g.font = '600 11px Inter Tight, system-ui'; const t = E.noteName(n.m).replace(/\d+$/, ''); g.fillText(t, X(n.t) + 2 + (hx - g.measureText(t).width) / 2, ln[1] + ln[2] / 2 + 4); }
    }
    return;
  }
  // app notes (echo, listen)
  for (const n of P.app || []) {
    const ln = lanes.find((l) => l[0] === '*' || l[0] === n.h) || lanes[0];
    const x0 = X(n.t), x1 = X(n.t + n.d);
    if (x1 < 0 || x0 > W) continue;
    noteShape(g, X, n, ln, 'rgba(134,174,240,.5)', 'rgba(134,174,240,.3)', P.hold, C);
  }
  // expected notes
  P.exp.forEach((n, i) => {
    const ln = lanes.find((l) => l[0] === '*' || l[0] === n.h) || lanes[0];
    const x0 = X(n.t), x1 = X(n.t + n.d);
    if (x1 < 0 || x0 > W) return;
    const res = M.notes[i] || { kind: 'wait' }, judged = res.kind !== 'wait' && (o.review || res.p !== null || (pos != null && pos * bm > n.t * bm + bm / 2));
    const col = judged ? C[KIND_COL[res.kind]?.slice(2)] || C.mut : C.acc, al = judged ? (res.kind === 'miss' ? 0.2 : 0.5) : 0.42;
    const hx = noteShape(g, X, n, ln, hexA(col, al), hexA(col, al * 0.55), P.hold, C);
    if (judged && res.kind === 'miss') { g.strokeStyle = C.neg; g.lineWidth = 1.5; rr(g, x0 + 2, ln[1] + 6, hx, ln[2] - 12, 6); g.stroke(); }
    if (!P.anyKey && hx > 16) { g.fillStyle = C.ink; g.font = '600 11px Inter Tight, system-ui'; const t = E.noteName(n.m).replace(/\d+$/, ''); g.fillText(t, x0 + 2 + (hx - g.measureText(t).width) / 2, ln[1] + ln[2] / 2 + 4); }
    // hold fill
    if (res.p !== null && res.p !== undefined && P.hold && n.d >= E.RC.HOLD_MIN) {
      const pr = presses[res.p], up = pr.up != null ? pr.up : pos != null ? pos * bm : pr.t;
      const f0 = X(pr.t / bm), f1 = Math.min(X(up / bm), x1 - 2);
      if (f1 > f0) { g.fillStyle = hexA(res.short ? C.warn : C.pos, 0.9); rr(g, f0, ln[1] + ln[2] / 2 - 4, f1 - f0, 8, 4); g.fill(); }
    }
  });
  // presses: a tick at the time played, ms off the note above it
  const extra = new Set([...(M.extra || []), ...(M.wrong || [])]);
  const own = new Map(); M.notes.forEach((x, i) => { if (x.p !== null && x.p !== undefined) own.set(x.p, x); });
  const stride = Math.max(1, Math.ceil(30 / Math.max(1, W / Math.max(1, presses.length)))); // review: ms labels at least 30 px apart
  presses.forEach((p, j) => {
    const x = X(p.t / bm);
    if (x < -10 || x > W + 10) return;
    const mine = own.get(j), ex = extra.has(j);
    const col = ex ? C.neg : mine ? C[KIND_COL[mine.kind].slice(2)] : C.ink;
    g.strokeStyle = col; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(x, top - 2); g.lineTo(x, top + laneH + 2); g.stroke();
    if (mine && (!o.review || own.size <= 1 || j % stride === 0)) { g.fillStyle = col; g.font = '600 10px Inter Tight, system-ui'; const t = (mine.dev > 0 ? '+' : '') + mine.dev; g.fillText(t, x - g.measureText(t).width / 2, top + laneH + 14); }
    if (ex) { g.fillStyle = C.neg; g.font = '700 11px Inter Tight, system-ui'; g.fillText('×', x - 3, top + laneH + 14); }
  });
}
// One note on the lane (0.35.2, Viktor: "как я должен понять когда длинно когда клик просто"): a short block = the press.
// Held notes (hold exercises, 2 beats or more) add a bar to the beat where you let go, a line there, and "hold N".
// Press-only exercises show just the press: how long the key stays down does not count there. Returns the block width.
function noteShape(g, X, n, ln, head, tail, hold, C) {
  const x0 = X(n.t), x1 = X(n.t + n.d), hx = Math.max(6, Math.min(26, X(n.t + Math.min(n.d, 1) * 0.45) - x0 - 2));
  const y = ln[1] + 6, h = ln[2] - 12, mid = ln[1] + ln[2] / 2;
  if (hold && n.d >= E.RC.HOLD_MIN) {
    const tx = x0 + 2 + hx - 4, tw = x1 - 3 - tx;
    if (tw > 2) {
      g.fillStyle = tail; rr(g, tx, mid - 7, tw, 14, 5); g.fill();
      g.fillStyle = head; g.fillRect(x1 - 4, y + 4, 2.5, h - 8); // let go here
      if (n.d >= 2 && tw > 54) { g.fillStyle = C.ink; g.font = '600 11px Inter Tight, system-ui'; const t = 'hold ' + (Number.isInteger(n.d) ? n.d : n.d.toFixed(1)); g.fillText(t, tx + (tw - g.measureText(t).width) / 2, y + 12); }
    }
  }
  g.fillStyle = head; rr(g, x0 + 2, y, hx, h, 6); g.fill();
  return hx;
}
function rr(g, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function hexA(c, al) {
  const m = /^#([0-9a-f]{6})$/i.exec(c || '');
  if (!m) return c || 'rgba(255,255,255,' + al + ')';
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${al})`;
}

/* ================= result ================= */
export function vRcDone(S, data) {
  const M = S.rcSum, sc = M.sc, r = M.r, ex = E.rcEx(M.plan.ex), sg = E.rcStage(ex.stage), P = M.plan;
  const stepT = (i) => E.RC_STEPS[Math.max(0, Math.min(E.RC_STEPS.length - 1, i))].title;
  let head;
  if (r.learned) head = `<div class="banner pos" style="margin:0"><div class="g"><b>Learned.</b> ${M.nextEx ? 'Next exercise opens: ' + esc(E.rcEx(M.nextEx).title) + '.' : 'That was the last exercise of the course.'}</div></div>`;
  else if (r.up) head = `<div class="banner pos" style="margin:0"><div class="g"><b>Every step passed.</b> Tempo goes up: ${E.rcState(data, P.ex).bpm} bpm.</div></div>`;
  else if (r.pass) head = `<div class="banner pos" style="margin:0"><div class="g"><b>Pass.</b> ${r.to !== r.from ? 'Next step: ' + esc(stepT(r.to)) + '.' : M.check ? 'Check passed.' : ''}</div></div>`;
  else head = `<div class="banner" style="margin:0"><div class="g"><b>Not yet: ${sc.hit} of ${sc.total} on time</b> (${Math.round(E.RC.PASS * 100)} % passes).${r.to < r.from ? ' Back to: ' + esc(stepT(r.to)) + ', with more help.' : ''}</div></div>`;
  const side = sc.side === 'early' ? ['warn', 'ahead'] : sc.side === 'late' ? ['warn', 'behind'] : ['pos', 'centred'];
  const k = (v, l, col) => `<div><div class="kpi num"${col ? ` style="color:var(--${col})"` : ''}>${v}</div><div class="meta">${l}</div></div>`;
  const q = sc.quiet ? row('Bars 3–4 without the click', sc.quiet.total ? `${sc.quiet.hit} of ${sc.quiet.total} on time${sc.quiet.bias != null ? ' · ' + ms(sc.quiet.bias) + ' on average' : ''}` : '—', '') + row('When the click came back', sc.quiet.back == null ? 'No press there' : Math.abs(sc.quiet.back) <= sc.tolMs ? 'You were on time' : 'You were ' + Math.abs(sc.quiet.back) + ' ms ' + (sc.quiet.back < 0 ? 'early' : 'late'), '') : '';
  const next = M.nextLabel;
  return `<div class="top"><button class="btn sq" data-act="rc-back" aria-label="Back">‹</button><h1>Run done</h1></div><div class="scroll"><div class="grid g2"><div class="grid">${head}
   <div class="blk"><p class="cap">${esc(ex.title)} · ${esc(MODE_WORD[P.mode])} · ${P.bpm} bpm · ±${P.tolMs} ms</p><div class="k3">
     ${k(pct(sc.hit, sc.total) + ' %', sc.hit + ' of ' + sc.total + ' on time')}
     ${k(sc.played ? sc.mad + ' ms' : '—', 'average off the click')}
     ${k(sc.played ? ms(sc.bias) : '—', 'you were ' + side[1], sc.side ? side[0] : '')}</div>
     <div class="k3" style="margin-top:12px">
     ${k(sc.sd != null ? '±' + sc.sd + ' ms' : '—', 'evenness of the gaps')}
     ${k(sc.missed, 'missed', sc.missed > E.RC.MAX_MISS ? 'neg' : '')}
     ${k(sc.extra, sc.wrong ? 'extra (' + sc.wrong + ' wrong key' + (sc.wrong > 1 ? 's' : '') + ')' : 'extra', sc.extra > E.RC.MAX_EXTRA ? 'neg' : '')}</div>
     ${P.hold ? `<p class="meta" style="margin:10px 0 0">${sc.short ? sc.short + ' long note' + (sc.short > 1 ? 's' : '') + ' let go too early' : 'Long notes held to their length'}.</p>` : ''}
     <p class="meta" style="margin:10px 0 0">Delay taken off every press: ${M.lat} ms${M.latGuess ? ' (a guess: measure it in Practice › Rhythm › Course)' : ''}.</p></div>
   <div class="blk"><p class="cap">The run · every press</p><div class="rclanew review"><canvas id="rcreview"></canvas></div></div>
  </div><div class="grid">
   <div class="blk"><p class="cap">Tip</p><p style="margin:0;font-size:15px">${esc(M.tip)}</p></div>
   ${q ? `<div class="blk flush"><p class="cap" style="padding-top:10px">Drop-out</p>${q}</div>` : ''}
   <div class="blk"><p class="cap">Stage ${sg.n} · ${esc(sg.title)}</p><p class="meta" style="margin:0">Now: ${esc(stepT(E.rcStepNow(data, P.ex)))} · ${E.rcState(data, P.ex).bpm} bpm</p></div>
   <div class="btns eq"><button class="btn" data-act="rc-back">Course</button><button class="btn" data-act="rc-listen" data-v="${P.ex}">Listen</button><button class="btn pri" data-act="rc-next">${esc(next)}</button></div>
  </div></div></div>`;
}
