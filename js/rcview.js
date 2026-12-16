// Screens of the rhythm course (0.41.0, Viktor 2026-12-13 "Да, как в макете"; mockup
// https://claude.ai/artifact/MWVS5Cty7nJLA5yYVMTnKF): the course list in Practice › Rhythm, the theme screen with its five
// steps (real rhythm notes with the count under each note, the lit count, no running line), "which one", the result.
// Pure string builders; app.js owns the clock and the state (S.rc).
import * as E from './engine/index.js';
import { segH, LOCK } from './drillviews.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const row = (t, m, right) => `<div class="row"><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</div>`;
const sgn = (x) => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(Math.round(x));
const nm = (m) => E.noteName(m, 'flat').replace(/\d+$/, '');

/* ================= the notes ================= */
// One line of rhythm notes: U px a beat, bar lines, time signature, the count under each note ("1 – 2", "1 &", rests
// "(2)"), a hold track under long notes. o = { bars, sig, roles, lit { bi, b (beat, .5 = &) }, res { ni: kind },
// fill { ni: { v 0..1, c } }, extra [beats from the first bar shown], ts, lead, hold, hand ('R' | 'L' | ''), names }
const U = 64, PAD = 22, TS = 34;
const KCOL = { ok: 'var(--pos)', early: 'var(--warn)', late: 'var(--warn)', miss: 'var(--neg)' };
export function staffSvg(o) {
  const sig = o.sig, lead = o.lead !== false, top = o.names ? 18 : 0, LY = 62 + top, CY = 104 + top, H = 122 + top;
  let x = lead ? TS + 8 : 8;
  const xs = [];
  for (let i = 0; i < o.bars.length; i++) { xs.push(x); x += PAD + sig * U + 4; }
  const W = x + 6, bx = (bi, b) => xs[bi] + PAD + b * U;
  const out = [`<svg class="rcst" viewBox="0 0 ${W} ${H}" role="img" aria-label="rhythm">`];
  out.push(`<line x1="2" x2="${W - 4}" y1="${LY}" y2="${LY}" class="sl"/>`);
  if (lead && o.ts !== false) out.push(`<text x="${TS - 14}" y="${LY - 4}" class="tsg">${sig}</text><text x="${TS - 14}" y="${LY + 18}" class="tsg">4</text>`);
  if (o.hand) out.push(`<text x="4" y="${LY - 30}" class="hnd ${o.hand === 'L' ? 'l' : 'r'}">${o.hand === 'L' ? 'L' : 'R'}</text>`);
  o.bars.forEach((bar, bi) => {
    const x0 = xs[bi], role = o.roles ? o.roles[bi] : 'you', app = role === 'app';
    if (bi > 0) out.push(`<line x1="${x0 - 2}" x2="${x0 - 2}" y1="${LY - 24}" y2="${LY + 24}" class="sl"/>`);
    if (o.roles) out.push(`<text x="${x0 + PAD - 4}" y="${14 + top}" class="rl ${app ? 'app' : 'you'}">${app ? 'LISTEN' : 'YOU'}</text>`);
    if (app) out.push(`<rect x="${x0 + 2}" y="${22 + top}" width="${PAD + sig * U - 6}" height="${CY - 28 - top}" rx="10" class="appbg"/>`);
    // beams: two eighths that share a beat
    const eighth = (n) => !n.r && n.d < 0.75;
    const beamed = new Set();
    for (const n of bar) { if (!eighth(n) || !Number.isInteger(n.t)) continue; const m = bar.find((y) => Math.abs(y.t - n.t - 0.5) < 1e-6 && eighth(y)); if (m) { beamed.add(n.ni); beamed.add(m.ni); } }
    for (const n of bar) {
      const xn = bx(bi, n.t), r = o.res && o.res[n.ni], f = o.fill && o.fill[n.ni];
      const col = r ? KCOL[r] || 'var(--ink)' : app ? 'var(--lh)' : 'var(--ink)';
      if (!n.r && n.d >= E.RC.HOLD_MIN && o.hold) { // hold track: fills while it sounds / while the key is down
        const x1 = bx(bi, n.t + n.d) - 10, w = x1 - (xn + 4);
        out.push(`<rect x="${xn + 4}" y="${LY + 13}" width="${w}" height="6" rx="3" class="trk"/>`);
        if (f && f.v > 0) out.push(`<rect x="${xn + 4}" y="${LY + 13}" width="${Math.max(6, w * Math.min(1, f.v))}" height="6" rx="3" fill="${f.c}"/>`);
      }
      out.push(glyph(n, xn, col, LY, beamed.has(n.ni) ? (Number.isInteger(n.t) ? 'L' : 'R') : ''));
      if (o.names && n.name && n.name.length) out.push(`<text x="${xn + 9}" y="${14}" class="nn">${esc(n.name.map(nm).join(' '))}</text>`);
      if (r === 'early' || r === 'late') out.push(`<text x="${xn + 9}" y="${LY - 46}" class="arr">${r === 'early' ? '←' : '→'}</text>`);
    }
    for (const n of bar) if (beamed.has(n.ni) && Number.isInteger(n.t)) { // the beam over a pair
      const a = bx(bi, n.t) + 16.2, b = bx(bi, n.t + 0.5) + 16.2, r1 = o.res && o.res[n.ni];
      out.push(`<rect x="${a - 1}" y="${LY - 41}" width="${b - a + 2}" height="5" fill="${r1 ? KCOL[r1] : app ? 'var(--lh)' : 'var(--ink)'}"/>`);
    }
    out.push(counts(bar, bi, sig, bx, o.lit && o.lit.bi === bi ? o.lit.b : null, app, CY));
  });
  for (const p of o.extra || []) { const bi = Math.max(0, Math.min(o.bars.length - 1, Math.floor(p / sig))), xx = bx(bi, p - bi * sig) + 9; out.push(`<line x1="${xx}" x2="${xx}" y1="${LY - 14}" y2="${LY + 14}" class="xt"/>`); }
  return out.join('') + '</svg>';
}
// A note, a rest; beam 'L' | 'R' = part of a beamed pair (no flag).
function glyph(n, x, col, LY, beam) {
  const hx = x + 9;
  if (n.r) return `<path d="M${hx - 3} ${LY - 20} l7 8 l-6 7 l7 9 q-9 -3 -6 6" fill="none" stroke="${col}" stroke-width="2.4" stroke-linejoin="round"/>`;
  const d = n.d, whole = d >= 3.5, open = d >= 1.75, dot = (d >= 2.5 && d < 3.5) || (d >= 1.25 && d < 1.75), eighth = d < 0.75;
  const s = [`<ellipse cx="${hx}" cy="${LY}" rx="8.6" ry="6.2" transform="rotate(-22 ${hx} ${LY})" fill="${open ? 'none' : col}" stroke="${col}" stroke-width="${open ? 2.4 : 0}"/>`];
  if (!whole) s.push(`<line x1="${hx + 7.2}" y1="${LY - 2}" x2="${hx + 7.2}" y2="${LY - 40}" stroke="${col}" stroke-width="2"/>`);
  if (dot) s.push(`<circle cx="${hx + 15}" cy="${LY - 4}" r="2.6" fill="${col}"/>`);
  if (eighth && !beam) s.push(`<path d="M${hx + 7.2} ${LY - 40} q2 9 10 14 q-4 -7 -10 -9" fill="${col}" stroke="${col}" stroke-width="1.5"/>`);
  return s.join('');
}
// Counts under a bar: the onset count bright, counts a long note covers dim with a dash before them, a rest's count grey
// in brackets, "&" under an eighth off the beat; lit = the count the click is on now (a pill behind it, it jumps).
function counts(bar, bi, sig, bx, lit, dimRole, CY) {
  const s = [];
  const pill = (x, w = 30) => s.push(`<rect x="${x - w / 2}" y="${CY - 19}" width="${w}" height="27" rx="13.5" class="lit"/>`);
  for (let k = 0; k < sig; k++) {
    const x = bx(bi, k) + 9, own = bar.find((n) => Math.abs(n.t - k) < 1e-6), cover = bar.find((n) => !n.r && n.t < k - 1e-6 && n.t + n.d > k + 1e-6);
    const on = lit === k, note = own && !own.r;
    if (on) pill(x);
    const cls = on ? 'cn on' : note ? 'cn b' + (dimRole ? ' m' : '') : 'cn';
    s.push(`<text x="${x}" y="${CY}" class="${cls}">${own && own.r ? '(' + (k + 1) + ')' : k + 1}</text>`);
    if (cover && !on) s.push(`<text x="${x - U / 2}" y="${CY - 1}" class="cn">–</text>`);
    const and = bar.find((n) => !n.r && Math.abs(n.t - k - 0.5) < 1e-6);
    if (and) { const xa = bx(bi, k + 0.5) + 9, al = lit === k + 0.5; if (al) pill(xa, 26); s.push(`<text x="${xa}" y="${CY}" class="${al ? 'cn on' : 'cn b' + (dimRole ? ' m' : '')}">&amp;</text>`); }
  }
  return s.join('');
}

// What the notes of a run look like now: results per note, hold fills, the lit count, extra presses.
// o = { pos (beats from bar 1, null = still), M, presses, final (the run is over), heldTo }
export function staffState(P, o = {}) {
  const res = {}, fill = {}, extra = [];
  const pos = o.pos, M = o.M, presses = o.presses || [], bm = P.beatMs;
  if (M) {
    P.exp.forEach((e, i) => {
      const x = M.notes[i];
      if (!x || x.kind === 'wait') return;
      const shown = o.final || x.p !== null || (pos != null && pos > e.t + 0.5);
      if (!shown) return;
      const k = x.p === null ? 'miss' : x.kind;
      const prev = res[e.ni], rank = { ok: 0, early: 1, late: 1, miss: 2 };
      if (!prev || rank[k] > rank[prev]) res[e.ni] = k;
      if (x.p !== null && P.hold && e.d >= E.RC.HOLD_MIN) {
        const p = presses[x.p], up = p.up != null ? p.up : o.final ? p.t + e.d * bm : pos * bm;
        const short = p.up != null && x.short;
        fill[e.ni] = { v: Math.max(0, (up - e.t * bm) / (e.d * bm)), c: short ? 'var(--warn)' : 'var(--pos)' };
      }
    });
    for (const j of [...(M.extra || []), ...(M.wrong || [])]) if (presses[j]) extra.push(presses[j].t / bm);
  }
  if (pos != null) for (const n of P.app) if (n.d >= E.RC.HOLD_MIN && pos >= n.t) fill[n.ni] = { v: Math.min(1, (pos - n.t) / n.d), c: 'var(--lh)' };
  let lit = null;
  if (P.lit && pos != null && pos >= 0 && pos < P.nBars * P.sig) {
    const b = Math.floor(pos + 0.02), half = pos - b >= 0.48 && P.sub ? 0.5 : 0;
    lit = { bi: Math.floor(b / P.sig), b: (b % P.sig) + half };
  }
  return { res, fill, extra, lit };
}
// Rows of bars: 2 a row under 1100 px, 4 above; both hands = a row per hand. Time signature on the first row only.
export function staffHtml(P, st = {}, width = 1000) {
  const per = width < 1100 && !(P.staves.length > 1 && width >= 700) ? 2 : 4, rows = []; // both hands: 4 bars a row from Fold width, else two hands x 4 bars would be a tower
  for (let r0 = 0; r0 < P.nBars; r0 += per) {
    for (const sv of P.staves) {
      rows.push(staffSvg({ bars: sv.bars.slice(r0, r0 + per), sig: P.sig, roles: P.roles ? P.roles.slice(r0, r0 + per) : null, hold: P.hold, hand: sv.h, names: !P.anyKey,
        lit: st.lit && st.lit.bi >= r0 && st.lit.bi < r0 + per ? { bi: st.lit.bi - r0, b: st.lit.b } : null, res: st.res, fill: st.fill, ts: r0 === 0,
        extra: (st.extra || []).filter((x) => x >= r0 * P.sig && x < (r0 + per) * P.sig).map((x) => x - r0 * P.sig) }));
    }
  }
  return rows.join('');
}

/* ================= course list (Practice › Rhythm › Course) ================= */
export function vRcCourse(S, cfg, X, tabRow) {
  const { course, lat } = X;
  const rows = course.map((u) => {
    const cur = u.st === 'now';
    const dash = cur ? `<div class="sd">${u.steps.map((s, i) => `<i class="${u.done[s] || i < u.at ? 'ok' : i === u.at ? 'cur' : ''}"></i>`).join('')}</div>` : '';
    const right = cur ? '<span class="btn pri">Continue</span>' : u.st === 'lock' ? `<span class="meta">${LOCK} locked</span>` : u.st === 'done' ? `<span class="meta">${u.bpm}${u.bpm < u.max ? ' → ' + u.max : ''} bpm</span>` : '';
    return `<button class="th ${u.st}" data-act="rc-unit" data-v="${u.id}"><span class="num">${u.st === 'done' ? '✓' : u.n}</span><span class="g"><span class="t">${esc(u.title)}</span><span class="meta">${esc(u.meta)}</span>${dash}</span>${right}</button>`;
  }).join('');
  const left = `<div class="blk flush">
    ${row('Rhythm', 'Course: from zero, theme by theme', segH('rhythm.src', [['course', 'Course'], ['basics', 'Basics'], ['piece', 'Shchedryk'], ['random', 'Random']], 'course'))}
    ${row('Delay', lat.guess ? 'Not measured yet: ' + lat.ms + ' ms is a guess. Measure it once per device (and again for Bluetooth)' : 'Measured: ' + lat.ms + ' ms between the click you hear and the key the app gets. It is taken off every press', `<button class="btn" data-act="rc-cal">${lat.guess ? 'Measure' : 'Again'}</button>`)}
  </div>`;
  const list = `<div class="blk rccourse"><p class="cap">Practice › Rhythm › Course</p>${rows}
    <p class="meta" style="margin:10px 0 0">Every theme: hear it, pick it by ear, repeat it, play it from the notes with the lit count, then without it. Tempo goes up by itself after clean runs.</p></div>`;
  return `<div class="scroll"><div class="grid g21"><div class="grid">${tabRow}${left}</div>${list}</div></div>`;
}

/* ================= a theme ================= */
const STEP_LBL = (s) => E.RC_STEP[s].name;
// Big count: the beat (1 2 3 4) where the count is lit, "♪" where you count yourself.
export function bigCount(P, pos, roleWord = true) {
  if (pos == null) return P.lit ? { n: '', w: '', cls: '' } : { n: '♪', w: 'no lit count', cls: ' ear' };
  const sig = P.sig, end = P.nBars * sig;
  if (pos < 0) { const k = ((Math.floor(pos + 0.02) % sig) + sig) % sig; return { n: String(k + 1), w: 'count-in', cls: k === 0 ? ' one' : '' }; }
  if (pos >= end) return { n: '✓', w: 'done', cls: '' };
  const b = Math.floor(pos + 0.02), k = b % sig, bar = Math.floor(b / sig);
  if (P.quiet.includes(bar)) return { n: '♪', w: 'no click · keep counting', cls: ' ear' };
  if (!P.lit) return { n: '♪', w: 'count yourself', cls: ' ear' };
  const w = !roleWord ? '' : P.roles ? (P.roles[bar] === 'app' ? 'listen' : 'you') : P.listen ? 'listen' : 'count';
  return { n: String(k + 1), w, cls: k === 0 ? ' one' : '' };
}
const legend = (P) => `<div class="rclegend">${P.app.length || P.listen ? '<span><i style="background:var(--lh)"></i>app plays</span>' : ''}${P.listen ? '' : '<span><i style="background:var(--pos)"></i>on time</span><span><i style="background:var(--warn)"></i>early ← / late →</span><span><i style="background:var(--neg)"></i>missed / extra</span>'}${P.lit ? '<span><i style="background:var(--acc)"></i>count now</span>' : ''}</div>`;

export function vRc(S, data, width) {
  const R = S.rc, u = E.rcUnit(R.u), steps = E.rcSteps(u), st = E.rcState(data, R.u), P = R.plan, run = R.st === 'run' || R.st === 'wake';
  const learned = !!st.learned, chips = learned && !u.key ? [...steps, 'keep'] : steps;
  const chipsHtml = `<div class="rcsteps">${chips.map((s, i) => { const ok = !!st.done[s] || (s !== 'keep' && i < st.at); return `<button data-act="rc-step" data-v="${s}" class="${ok ? 'done' : ''}" aria-current="${R.step === s}"><i>${ok ? '✓' : s === 'keep' ? '+' : i + 1}</i>${STEP_LBL(s)}</button>`; }).join('')}</div>`;
  const idx = steps.indexOf(R.step);
  const head = `<div class="rchead"><div class="g"><p class="cap">Theme ${u.n} · ${esc(u.title)} · ${idx >= 0 ? 'step ' + (idx + 1) + ' of ' + steps.length : 'after the theme'}</p><div class="h2">${esc(E.RC_STEP[R.step].title)}</div>
    <p class="do">${esc(E.rcDo(u, R.step))}</p><p class="meta" style="margin:6px 0 0">${u.sig}/4 · ${P.bpm} bpm${R.step === 'which' ? '' : u.key ? ' · the notes shown' : ' · any key'}${R.step === 'alone' || R.step === 'keep' ? ' · no lit count' : ''}</p></div>
    ${R.step !== 'which' ? `<div class="rcbig2${(() => { const c = bigCount(P, null); return c.cls; })()}" id="rcbig"><div class="n">${bigCount(P, null).n}</div><div class="w">${bigCount(P, null).w}</div></div>` : ''}</div>`;
  let body = '';
  if (R.step === 'which') body = whichHtml(R, u);
  else {
    const res = R.res && !R.res.listen ? R.res : null;
    const ss = res ? staffState(res.plan, { M: res.M, presses: res.presses, final: true }) : {};
    body = `<div class="rcstaff" id="rcstaff">${staffHtml(res ? res.plan : P, ss, width)}</div>${legend(P)}<div class="rcfb ${R.fb ? R.fb[0] : 'm'}" id="rcfb">${R.fb ? esc(R.fb[1]) : '&nbsp;'}</div>`;
    if (res) body += resHtml(R, res, data);
    else if (R.res && R.res.listen) body += `<div class="rcres"><b>That was ${esc(u.key ? u.title.replace(/^Shchedryk on the notes: /, '') : [...new Set(u.hear.map((p) => E.RC_PATS[p].say))].join(', then '))}.</b><div class="meta">${esc(u.tip)} Next: ${u.which ? 'pick it out by ear' : 'repeat it after the app'}.</div></div>`;
    body += `<div class="btns">${btns(R, u, steps, st)}</div>`;
  }
  const mi = S.midi && S.midi.inputId && (S.midi.inputs || []).find((i) => i.id === S.midi.inputId && i.connected);
  const pad = R.step !== 'hear' && R.step !== 'which' ? `<button class="tapbtn" id="rctap">${mi ? esc(mi.name) + ' connected: play ' + (u.key ? 'the notes' : 'any key') + '.<br>' : ''}No piano? Hold here or press Space</button>` : '';
  const sub = E.rcPlan(u, { step: 'read', song: S.rcSong }).sub ? `<button class="btn${R.subOn ? ' pri' : ''}" data-act="rc-sub" id="rcsub" aria-pressed="${R.subOn}">&amp; click</button>` : '';
  return `<div class="top"><button class="btn sq" data-act="rc-close" aria-label="Close">×</button><h1>Rhythm · ${esc(u.title)}</h1>${sub}<button class="btn sq" data-act="why" aria-label="I don't understand" title="I don't understand">?</button><span class="chip num">${P.bpm} bpm</span></div>
  <div class="scroll"><div class="rcwrap">${chipsHtml}<div class="blk rcrun">${head}${body}<div id="rcover">${overHtml(R)}</div></div>${pad}</div></div>`;
  function btns(R, u, steps, st) {
    if (run) return '<button class="btn lg" data-act="rc-stop">Stop</button>';
    const ses = R.sesRun && R.st === 'done', cont = ses ? '<button class="btn pri lg" data-act="rc-cont">Continue</button>' : '';
    if (R.step === 'hear') return `<button class="btn ${R.res ? '' : 'pri '}lg" data-act="rc-go">${R.res ? 'Listen again' : 'Listen'}</button>${cont || (R.res ? `<button class="btn pri lg" data-act="rc-step" data-v="${steps[1]}">Next: ${STEP_LBL(steps[1])}</button>` : '')}`;
    const res = R.res && !R.res.listen ? R.res : null;
    const first = R.step !== 'echo' ? '<button class="btn" data-act="rc-listen">Listen first</button>' : '';
    const go = `<button class="btn ${res && (res.sc.pass || ses) ? '' : 'pri '}lg" data-act="rc-go">${res ? (res.sc.pass ? 'Again' : 'Try again') : 'Start'}</button>`;
    let next = '';
    if (!ses && res && res.sc.pass && R.step !== 'keep') {
      const i = steps.indexOf(R.step);
      next = i >= 0 && i < steps.length - 1 ? `<button class="btn pri lg" data-act="rc-step" data-v="${steps[i + 1]}">Next: ${STEP_LBL(steps[i + 1])}</button>` : res.r.learned || R.step === 'alone' ? (E.rcCurrent(data) && E.rcCurrent(data) !== R.u ? `<button class="btn pri lg" data-act="rc-unit" data-v="${E.rcCurrent(data)}">Next theme</button>` : '') : '';
    }
    return first + go + next + cont;
  }
}
function whichHtml(R, u) {
  const W = R.which;
  if (!W) return '';
  const right = W.pick != null && W.pick === W.ans;
  const say = (p) => E.RC_PATS[p].say;
  const dots = Array.from({ length: E.RC.WHICH_N }, (_, i) => `<i class="${i < W.wr ? 'ok' : i === W.wr && W.pick != null && !right ? 'bad' : ''}"></i>`).join('');
  const P1 = (p, i) => staffSvg({ bars: [E.RC_PATS[p].bar.map(([t, d, r], k) => ({ t, d, r: !!r, ni: k }))], sig: E.RC_PATS[p].sig, lead: false, hold: true });
  return `<div class="rcwhich">${W.pair.map((p, i) => `<button data-act="rc-pick" data-v="${i}" class="${W.play === i ? 'play' : ''} ${W.pick != null && i === W.ans ? 'right' : ''} ${W.pick === i && i !== W.ans ? 'wrong' : ''}">${P1(p, i)}<div class="lb">${esc(say(p))}</div></button>`).join('')}</div>
    <div class="rcfb ${W.pick == null ? 'm' : right ? 'ok' : 'bad'}">${W.pick == null ? (W.play === 'ask' ? 'Listen…' : 'Listen, then tap one') : right ? 'Right' : 'Not this one: listen to both'}</div>
    <div class="rcdots">${dots}</div>
    <div class="btns">${W.pick != null && !right ? '<button class="btn" data-act="rc-both">Play both</button>' : ''}<button class="btn" data-act="rc-replay">Play again</button>${W.done ? (R.sesRun ? '<button class="btn pri lg" data-act="rc-cont">Continue</button>' : '<button class="btn pri lg" data-act="rc-step" data-v="echo">Next: Repeat</button>') : W.pick != null ? '<button class="btn pri lg" data-act="rc-wnext">Next</button>' : ''}</div>`;
}
function resHtml(R, res, data) {
  const { sc, r, plan } = res, u = E.rcUnit(plan.unit);
  const sub = [plan.hold ? (sc.short ? `${sc.short} long note${sc.short > 1 ? 's' : ''} let go early` : 'Long notes held through') : '', sc.missed ? `${sc.missed} missed` : '', sc.extra ? `${sc.extra} extra` : ''].filter(Boolean).join(' · ');
  const st = E.rcState(data, plan.unit);
  const what = r.learned ? `Theme learned.${E.rcCurrent(data) ? ' Next theme opens: ' + esc(E.rcUnit(E.rcCurrent(data)).title) + '.' : ''}` : r.up ? `Tempo goes up: ${st.bpm} bpm.` : r.down ? `Tempo goes down: ${st.bpm} bpm.` : r.back ? `Back to ${STEP_LBL(r.to)}: more help.` : '';
  return `<div class="rcres ${sc.pass ? '' : 'no'}"><b>${sc.pass ? 'Pass' : 'Not yet'}: ${sc.hit} of ${sc.total} on time</b>${sc.pass ? '' : ' (85 % passes)'}${sub ? `<div class="meta">${sub}</div>` : ''}
    <div class="meta" style="color:var(--ink);margin-top:6px">${esc(E.rcTip(sc, plan))}</div>${what ? `<div class="meta" style="color:var(--ink);margin-top:4px">${what}</div>` : ''}
    <details><summary>Details</summary><div class="meta">Average ${sc.played ? sgn(sc.bias) + ' ms' : '—'} from the click, ${sc.played ? sc.mad : '—'} ms off on average${sc.sd != null ? ', gaps even to ±' + sc.sd + ' ms' : ''}. On time = −${plan.win.e} … +${plan.win.l} ms (a natural lead counts as on time). Delay taken off every press: ${res.lat} ms${res.latGuess ? ' (a guess: measure it in Practice › Rhythm)' : ''}.${sc.quiet ? ` Bars 3–4 without the click: ${sc.quiet.hit} of ${sc.quiet.total} on time.` : ''} ${esc(u.title)} · ${plan.bpm} bpm.</div></details></div>`;
}
export function overHtml(R) {
  if (R.st === 'nosound') return `<div class="pausebg"><div class="h2">No sound</div><div class="meta">The phone stopped the app's sound, so the click would be silent. Tap to turn it on: the run starts again from the count-in. Still nothing? Turn up the media volume.</div><div class="btns"><button class="btn" data-act="rc-close">Close</button><button class="btn pri" data-act="rc-sound">Turn sound on</button></div></div>`;
  return '';
}
