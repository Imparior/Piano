// Screens of the Rhythm and Keyboard drills (redesign stage 5, mockup W1-F approved 2026-12-10): Rhythm patterns, Shifts,
// Read notes answered on the piano, the Notes one-minute check. Pure string builders, like views.js; app.js paints live parts.
import * as E from './engine/index.js';
import { chip, fmt, staff } from './views.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const row = (t, m, right) => `<div class="row"><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</div>`;
const top = (t, left, right) => `<div class="top">${left || ''}<h1>${t}</h1>${right === undefined ? '' : right}</div>`;
// seg with labels as markup (the NEW mark); values are plain
export const segH = (path, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<button aria-pressed="${String(v) === String(cur)}" data-act="cfg" data-p="${path}" data-v="${esc(v)}">${l}</button>`).join('')}</div>`;
export const NW = '<span class="nw">NEW</span>';
export const NEW = '<span class="ntag">New</span>';
export const LOCK = '<svg class="lock-i" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const pcent = (a, b) => (b ? Math.round((a / b) * 100) : 0) + ' %';
const handTag = (h) => (h === 'r' ? '<span class="hand r">Right hand</span>' : h === 'l' ? '<span class="hand l">Left hand</span>' : '<span class="hand r">Both hands</span>');
const closeBtn = (act) => `<button class="btn sq" data-act="${act}" aria-label="Close">×</button>`;
const logRows = (a) => a.slice(-8).reverse().map(([t, ok, ms]) => `<div class="row" style="min-height:40px"><div class="g">${esc(t)}</div><span class="meta num">${ms ? fmt(ms) : ok === null ? 'skipped' : 'late'}</span><span style="color:var(--${ok ? 'pos' : 'neg'});width:14px;text-align:right">${ok ? '✓' : '×'}</span></div>`).join('');

// A step list (By feel, Shifts, Read on the piano): done ✓, now, locked; right side text by the caller.
export function ladderHtml(list, open, sel, act, rightOf) {
  return `<div class="lad">${list.map((s, i) => {
    const st = i < open - 1 ? 'done' : i === open - 1 ? 'now' : 'lock';
    return `<button class="lstep ${st}${i === sel ? ' sel' : ''}" data-act="${act}" data-v="${i}"><span class="lnum">${st === 'done' ? '✓' : i + 1}</span><span class="g"><span class="t">${esc(s.t)}</span><div class="meta">${esc(s.text || s.range || '')}</div></span><span class="r">${st === 'lock' ? LOCK : rightOf(i, st)}</span></button>`;
  }).join('')}</div>`;
}
// The tempo rule as a table; beatMs adds the times (unit = 'a beat' or 'the move time').
export function ruleHtml(beatMs, unit = 'a beat', min = E.FEEL.MIN) {
  const R = E.TEMPO_RULE;
  return `<div class="rule">
    <b class="pos">up to +${R.JUMP_MAX}</b><span>at most ${R.SLIP} miss and the median under ${R.JUMP * 100} % of ${unit}${beatMs ? ' (' + fmt(beatMs * R.JUMP) + ')' : ''}: straight to your speed</span>
    <b class="pos">+${R.TEN} bpm</b><span>at most ${R.SLIP} miss and the median under ${R.Z10 * 100} % of ${unit}${beatMs ? ' (' + fmt(beatMs * R.Z10) + ')' : ''}</span>
    <b class="pos">+${R.FIVE} bpm</b><span>at most ${R.SLIP} miss and the median under ${R.Z5 * 100} % of ${unit}${beatMs ? ' (' + fmt(beatMs * R.Z5) + ')' : ''}</span>
    <b class="mut">same</b><span>2 or ${R.HOLD} misses, or slower than that</span>
    <b class="neg">−${R.DOWN} bpm</b><span>${R.HOLD + 1} misses or more (never below ${min})</span></div>`;
}
// One beat (or move) as a bar with the +10 / +5 / same zones and the median on it.
export function beatShare(beatMs, med, unit = 'beat') {
  const R = E.TEMPO_RULE, f = Math.min(1, (med || 0) / beatMs), z0 = R.JUMP * 100, z1 = (R.Z10 - R.JUMP) * 100, z2 = (R.Z5 - R.Z10) * 100;
  return `<div class="bshare"><i class="z0" style="width:${z0}%"><b>up to +${R.JUMP_MAX}</b></i><i class="z1" style="width:${z1}%"><b>+${R.TEN}</b></i><i class="z2" style="width:${z2}%"><b>+${R.FIVE}</b></i><i class="z3" style="width:${100 - z0 - z1 - z2}%"><b>same</b></i>${med ? `<span class="md" style="left:${f * 100}%"></span>` : ''}</div>
  <div class="bsl2"><span style="left:0;transform:none">0</span><span style="left:${z0}%">${fmt(beatMs * R.JUMP)}</span><span style="left:${R.Z10 * 100}%">${fmt(beatMs * R.Z10)}</span><span style="left:${R.Z5 * 100}%">${fmt(beatMs * R.Z5)}</span><span style="left:100%;transform:translateX(-100%)">${fmt(beatMs)}</span></div>
  <p class="meta" style="margin:6px 0 0">The bar is one ${unit}, ${fmt(beatMs)}.${med ? ` White line: your median, ${fmt(med)}.` : ''}</p>`;
}
// Banner and reason of a tempo step (By feel and Shifts). M = { why, miss, bpm, up, med, unlock }, beatMs, unit word.
export function tempoWords(M, beatMs, unit = 'beat') {
  const R = E.TEMPO_RULE, arrow = `${M.bpm} → ${M.up} bpm`, ms = M.miss ? M.miss + ' missed' : 'Clean';
  const head = {
    ten: M.miss ? `${ms}: ${arrow}.` : `Fast and clean: ${arrow}.`,
    jump: `Much faster than the tempo: ${arrow}.`,
    five: `${ms}: ${arrow}.`,
    slow: `${ms}, not fast enough yet. Tempo stays at ${M.bpm} bpm.`,
    miss: `${M.miss} missed. Tempo stays at ${M.bpm} bpm.`,
    steady: `${ms}. One more round like this and the tempo goes up to ${M.to} bpm.`,
    down: M.up < M.bpm ? `${M.miss} missed: ${arrow}.` : `${M.miss} missed. Tempo stays at ${M.bpm} bpm, the slowest.`,
    short: `Round ended early. Tempo stays at ${M.up} bpm.`,
  }[M.why] || '';
  const on = `Median ${fmt(M.med || 0)} on a ${fmt(beatMs)} ${unit}`;
  const why = {
    ten: `${on}: under ${R.Z10 * 100} % of it, so +${R.TEN} bpm.`,
    jump: `${on}: under ${R.JUMP * 100} % of it, so the tempo goes straight to where your median is about ${R.JUMP_TO * 100} % of it (at most +${R.JUMP_MAX} bpm a round).`,
    five: `${on}: under ${R.Z5 * 100} % of it, so +${R.FIVE} bpm. Under ${fmt(beatMs * R.Z10)} would have been +${R.TEN}.`,
    slow: `${on}: over ${R.Z5 * 100} % of it (${fmt(beatMs * R.Z5)}). Faster answers move the tempo up.`,
    miss: `${M.med && M.med < R.Z5 * beatMs ? 'Fast enough, but ' : ''}2 or ${R.HOLD} misses keep the tempo. At most ${R.SLIP} miss moves it up.`,
    steady: `After a step back the tempo goes up again after two good rounds in a row, so it does not jump back to a tempo that was too fast. This was the first.`,
    down: M.up < M.bpm ? `${R.HOLD + 1} misses or more step the tempo back, so you find the keys again before speeding up.` : `${R.HOLD + 1} misses or more would step the tempo back, but ${M.bpm} bpm is the slowest. At most ${R.SLIP} miss moves it up.`,
    short: 'A round ended from the pause sheet is stored but does not change the tempo.',
  }[M.why] || '';
  const cap = M.up > M.bpm ? 'went up' : M.up < M.bpm ? 'went down' : 'stays';
  return { head, why, cap, cls: M.up > M.bpm ? 'pos' : M.up < M.bpm ? 'neg' : '' };
}
const trendBars = (hist, med) => {
  const h = med ? hist.concat(med) : hist.slice(), mx = Math.max(...h, 2500);
  return h.map((v, i) => { const now = med && i === h.length - 1; return `<div class="db${now ? ' now' : ''}"><span class="v num">${(v / 1000).toFixed(1).replace('.', ',')}</span><i style="height:${Math.max(6, Math.round((v / mx) * 78))}%"></i><span>${now ? 'Now' : '−' + (h.length - 1 - i)}</span></div>`; }).join('');
};

/* ================= Rhythm patterns ================= */
const cnt = (b) => (Number.isInteger(b) ? String(b + 1) : '&');
// One bar as SVG. o = { marks: [{ cls, at, len }] per note, ph: playhead in beats, quiet, n: bar number, extra: [beat positions] }
export function barSvg(bar, sig, o = {}) {
  const U = 60, W = sig * U, H = 74, y0 = 16, h = 26, s = [`<svg viewBox="0 0 ${W} ${H}">`];
  for (let b = 1; b < sig; b++) s.push(`<line class="bt" x1="${b * U}" x2="${b * U}" y1="${y0 - 4}" y2="${y0 + h + 4}"/>`);
  if (o.n) s.push(`<text class="bn" x="4" y="11">${o.n}</text>`);
  if (o.quiet) s.push(`<text class="ql" x="${W - 4}" y="11">No click</text>`);
  bar.forEach(([st, ln], i) => {
    const mk = (o.marks || [])[i];
    s.push(`<rect class="nb ${mk ? mk.cls : ''}" x="${st * U + 3}" y="${y0}" width="${Math.max(4, ln * U - 6)}" height="${h}" rx="6"/>`);
    if (mk && mk.at != null) {
      const x = mk.at * U + 3, c = mk.cls === 'ok' ? 'ok' : 'warn';
      if (mk.len != null) s.push(`<rect class="fill ${c}" x="${x}" y="${y0 + 4}" width="${Math.max(3, Math.min(mk.len * U, (st + ln - mk.at) * U) - 6)}" height="${h - 8}" rx="4"/>`);
      s.push(`<line class="tk ${mk.cls === 'short' ? 'ok' : mk.cls}" x1="${x}" x2="${x}" y1="${y0 - 3}" y2="${y0 + h + 3}"/>`);
    }
  });
  for (const p of o.extra || []) s.push(`<line class="tk extra" x1="${p * U}" x2="${p * U}" y1="${y0 - 5}" y2="${y0 + h + 5}"/>`);
  const on = new Set(bar.map(([st]) => st));
  for (let q = 0; q < sig * 2; q++) {
    const b = q / 2;
    if (!Number.isInteger(b) && !on.has(b)) continue;
    s.push(`<text class="ct${on.has(b) ? ' on' : ''}" x="${b * U + 14}" y="${H - 6}">${cnt(b)}</text>`);
  }
  if (o.ph != null) s.push(`<line class="ph" x1="${o.ph * U}" x2="${o.ph * U}" y1="${y0 - 8}" y2="${y0 + h + 8}"/>`);
  return s.join('') + '</svg>';
}
export function miniSvg(p) {
  const U = 12, W = p.bars.length * p.sig * U + (p.bars.length - 1) * 4, s = [`<svg class="pmini" viewBox="0 0 ${W} 16">`];
  let x0 = 0;
  for (const bar of p.bars) {
    for (const [st, ln] of bar) s.push(`<rect class="nb" x="${x0 + st * U + 1}" y="3" width="${Math.max(2, ln * U - 2)}" height="10" rx="3"/>`);
    x0 += p.sig * U + 4;
    if (x0 < W) s.push(`<line class="bt" x1="${x0 - 2}" x2="${x0 - 2}" y1="1" y2="15"/>`);
  }
  return s.join('') + '</svg>';
}
const SRC_META = { basics: 'The rhythm values in teaching order', piece: 'Every different rhythm in Shchedryk, one bar each. Identical bars count once', random: 'New bars made only from values you have passed' };
// list = patterns with { st: pass|now|open|lock, best, why, note }; sel = index; bpm = tempo of the selected pattern
export function vRhySetup(S, cfg, list, sel, bpm, tabRow) {
  const drop = cfg.rhythm.drop !== 'steady', src = cfg.rhythm.src, p = list[sel];
  const rows = list.map((x, i) => {
    const st = x.st, r = st === 'lock' ? esc(x.why) : st === 'pass' ? `pass · ${x.best} bpm` : esc(x.note || 'not tried');
    return `<button class="lstep ${st === 'pass' ? 'done' : st === 'now' ? 'now' : st === 'lock' ? 'lock' : ''}${i === sel ? ' sel' : ''}" data-act="rp-pat" data-v="${i}"><span class="lnum">${st === 'pass' ? '✓' : i + 1}</span><span class="g"><span class="t">${esc(x.name)}</span><span class="pm">${miniSvg(x)}</span><div class="meta">${x.where ? esc(x.where) + ' · ' : x.sig + '/4 · '}${r}</div></span>${st === 'lock' ? '<span class="r">' + LOCK + '</span>' : ''}</button>`;
  }).join('');
  const left = `<div class="blk flush">
    ${row('Patterns', SRC_META[src], segH('rhythm.src', [['course', 'Course'], ['basics', 'Basics'], ['piece', 'Shchedryk'], ['random', 'Random']], src))}
    ${row('Metronome', drop ? 'Bars 3 and 4 have no click and no moving line: keep the tempo yourself' : 'Clicks in every bar', segH('rhythm.drop', [['steady', 'Steady'], ['drop', 'Drops out']], drop ? 'drop' : 'steady'))}
    ${row('Key', 'Play any one key, any hand. Only the timing counts here', '<span class="chip">Any key</span>')}
    ${p ? row('Tempo', 'Quarter note = 1 beat', `<div class="btns" style="flex-wrap:nowrap;align-items:center"><button class="btn sq" data-act="rp-bpm" data-v="-5" aria-label="Slower">−</button><span class="num" style="min-width:64px;text-align:center;font-weight:600">${bpm} bpm</span><button class="btn sq" data-act="rp-bpm" data-v="5" aria-label="Faster">+</button></div>`) : ''}
  </div>
  <div class="blk flush plist"><p class="cap" style="padding-top:10px">${src === 'piece' ? 'Shchedryk · 3/4' : src === 'random' ? 'Random' : 'Basics'}</p>${list.length ? `<div class="lad">${rows}</div>` : '<div class="empty">Pass a pattern of Basics first: random bars use only what you have passed.</div>'}
  ${src === 'random' ? (list.length ? '<div class="btns" style="margin:4px 0 12px"><button class="btn" data-act="rp-new">New pattern</button></div>' : '') : '<p class="meta" style="margin:4px 0 12px">Two different patterns passed in a row make the rhythm skill Practiced.</p>'}</div>`;
  const right = p ? `<div class="blk" style="align-self:start"><p class="cap">Pattern · ${p.sig}/4</p><div class="h2">${esc(p.name)}</div>
    <div class="pbig rbars" style="grid-template-columns:repeat(${p.bars.length},1fr)">${p.bars.map((b) => `<div class="rbar">${barSvg(b, p.sig)}</div>`).join('')}</div>
    <p class="meta" style="margin:0 0 8px">${bpm} bpm · ${E.PAT.RUN_BARS} bars${drop ? ' · no click in bars 3 and 4' : ''}. Count out loud with the numbers under the notes.</p>
    <p class="meta" style="margin:0 0 8px">The click starts at Start. Come in on beat 1 of any bar: your first note sets bar 1 on the nearest click.</p>
    <p class="meta" style="margin:0 0 14px"><b style="color:var(--ink)">Pass:</b> every note played, at most 1 extra, at least 85 % on the beat. Two passes: tempo +10 %.</p>
    ${p.st === 'lock' ? `<p class="meta" style="margin:0 0 10px">${LOCK} ${esc(p.why)}. You can still try it.</p>` : ''}
    <div class="btns eq"><button class="btn" data-act="rp-listen">Listen</button><button class="btn pri lg" data-act="rp-start">Start</button></div></div>` : '';
  return `<div class="scroll"><div class="grid g21"><div class="grid">${tabRow}${left}</div>${right}</div></div>`;
}
export function vRhy(S) {
  const D = S.rr, p = D.p;
  return `<div class="top">${closeBtn('rp-close')}<div class="bar"><i id="rprog" style="width:0%"></i></div><span class="meta num" id="rcount"></span><span class="chip acc num bpm">${D.bpm} bpm</span><button class="btn" data-act="rp-pause" id="pauseBtn">Pause</button></div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk rrun"><div class="rhead"><div class="g"><div class="h2">${esc(p.name)}</div><div class="meta">${p.sig}/4 · any key · ${D.bpm} bpm</div></div><span class="mstate" id="mst"></span></div>
   <div class="rbars" id="rbars"></div>
   <div class="rbeats" id="rbeats">${Array.from({ length: p.sig }, () => '<i></i>').join('')}</div>
   <div class="fl m" id="rfl" style="margin-top:6px">&nbsp;</div>
   <div class="rlg"><span><i style="background:var(--pos)"></i>on the beat</span><span><i style="background:var(--warn)"></i>early, late or short</span><span><i style="background:var(--neg)"></i>missed or extra</span><span><i style="background:var(--ink);width:3px"></i>your note</span></div>
   <div id="rpause"></div></div>
   <button class="tapbtn" id="tap">No piano? Tap here or press Space</button>
  </div><div class="side2"><div class="blk"><p class="cap">This run</p><div class="kpi num" id="rk1">—</div><div class="meta">on the beat</div><div class="kpi num" id="rk2" style="margin-top:12px">—</div><div class="meta">lengths held</div></div><div class="blk"><p class="cap">${D.quiet.length ? 'Why bars 3 and 4 are quiet' : 'Metronome'}</p><p class="meta" style="margin:0">${D.quiet.length ? 'The click and the moving line stop for two bars. When the click comes back, the app checks how far your tempo drifted.' : 'Metronome is Steady: every bar clicks.'}</p></div></div></div></div>`;
}
// The bars of a running Rhythm pattern. D = run state (app.js), pos = beats since bar 1 (or -1 before the first key).
export function rhyBarsHtml(D, pos) {
  const st = D.J ? D.J.states : [], bi = D.t0 == null ? -1 : Math.floor(pos / D.p.sig), sig = D.p.sig, beat = 60000 / D.bpm;
  return E.patRunBars(D.p).map((b, i) => {
    const q = D.quiet.includes(i), now = i === bi;
    const marks = b.map((_, k) => {
      const s = st.find((x) => x.n.bar === i && x.n.i === k);
      if (!s || !s.j) return null;
      const at = s.press !== null ? (s.press - D.t0) / beat - i * sig : null;
      const len = s.press !== null ? ((s.rel !== null ? s.rel : D.now) - s.press) / beat : null;
      return { cls: s.j === 'miss' ? 'miss' : s.j === 'ok' && s.short ? 'short' : s.j, at, len };
    });
    const extra = (D.extraAt || []).filter((x) => Math.floor(x / sig) === i || (x < 0 && i === 0)).map((x) => x - i * sig);
    return `<div class="rbar${q ? ' quiet' : ''}${now ? ' now' : ''}${bi > i ? ' past' : ''}">${barSvg(b, sig, { n: i + 1, quiet: q, marks, ph: now && !q ? pos - i * sig : null, extra })}</div>`;
  }).join('');
}
export function rhyPauseHtml(D) {
  return D.paused ? `<div class="pausebg"><div class="h2">Stopped</div><div class="meta">${D.J ? 'The run was stopped before its end: it is stored as not finished.' : 'Nothing was played yet.'}</div><div class="btns"><button class="btn" data-act="rp-close">Close</button><button class="btn pri" data-act="rp-again">Start again</button></div></div>` : '';
}
export function vRhyDone(S) {
  const M = S.rpSum, sc = M.sc, r = M.r, bpm = M.bpm, share = sc.total ? sc.onBeat / sc.total : 0;
  const tw = { steady: ['pos', 'steady'], rushing: ['warn', 'rushing'], dragging: ['warn', 'dragging'] }[sc.tempo] || ['mut', '—'];
  const qFast = sc.qTempo != null && sc.qTempo > bpm * 1.04, qSlow = sc.qTempo != null && sc.qTempo < bpm * 0.96;
  let head;
  if (r.practiced) head = `<div class="banner pos" style="margin:0"><div class="g"><b>Pass. Two different patterns in a row: ${esc(E.TAG_SKILL[r.practiced] || r.practiced)} is Practiced.</b> Next time it is checked cold, on another day.</div></div>`;
  else if (r.pass && r.second) head = `<div class="banner pos" style="margin:0"><div class="g"><b>Second pass at ${bpm} bpm: next run is ${r.up} bpm.</b></div></div>`;
  else if (r.pass) head = `<div class="banner pos" style="margin:0"><div class="g"><b>Pass${sc.missed ? ' with 1 missed note' : ''}.</b> One more pass at ${bpm} bpm and the tempo goes up 10 %.</div></div>`;
  else head = `<div class="banner" style="margin:0"><div class="g"><b>Not yet.</b> ${M.complete === false ? 'Stopped before the end. ' : ''}${E.patWhy(sc)}.${M.drop && qFast ? ' Without the click you sped up.' : M.drop && qSlow ? ' Without the click you slowed down.' : ''}</div></div>`;
  const strip = `<div class="rstrip" style="grid-template-columns:repeat(${sc.per.length},1fr)">${sc.per.map((b, i) => { const f = b.n ? b.on / b.n : 0; const c = f >= 0.85 ? 'var(--pos)' : f >= 0.6 ? 'var(--warn)' : 'var(--neg)'; return `<div class="${b.q ? 'q' : ''}" style="background:${c}">${i + 1}</div>`; }).join('')}</div><div class="rlg">${M.drop ? '<span><i style="box-shadow:inset 0 0 0 1.5px var(--warn)"></i>no click</span>' : ''}<span>colour = share on the beat in that bar</span></div>`;
  const held = E.tempoHeld(sc.qTempo, bpm);
  const q = M.drop ? `${row('Without the click · bars 3–4', sc.qTempo == null ? 'Too few notes there to tell the tempo' : qFast ? `You played at ${sc.qTempo} bpm instead of ${bpm}` : qSlow ? `You slowed to ${sc.qTempo} bpm` : `You kept ${sc.qTempo} bpm`, sc.qTempo == null ? '' : `<span class="chip ${held ? '' : 'acc'}">${held ? 'held' : (sc.qTempo > bpm ? '+' : '') + Math.round(((sc.qTempo - bpm) / bpm) * 100) + ' %'}</span>`)}${row('When the click came back · bar 5', sc.backOff == null ? 'No note there' : Math.abs(sc.backOff) <= 0.15 ? 'You were on the beat' : `You were ${Math.abs(sc.backOff) >= 0.4 ? 'almost half a beat' : 'a little'} ${sc.backOff < 0 ? 'early' : 'late'}`, '')}` : '';
  const next = r.practiced ? 'Another pattern, or the same rhythm in your piece: Songs › Rhythm.' : r.pass ? (r.second ? `Next run is ${r.up} bpm. Or go on to the next pattern.` : 'Same pattern again: one more pass and the tempo goes up. Or the next pattern.') : `Same pattern, same tempo. Count out loud with the numbers under the notes${M.drop ? ', also in bars 3 and 4' : ''}.`;
  return top('Round done', '<button class="btn sq" data-act="rp-back" aria-label="Back">‹</button>', '') + `<div class="scroll"><div class="grid g2"><div class="grid">${head}
   <div class="blk"><p class="cap">Rhythm · ${esc(M.p.name)} · ${bpm} bpm</p><div class="k3">
     <div><div class="kpi num">${sc.onBeat}/${sc.total}</div><div class="meta">on the beat</div></div>
     <div><div class="kpi num">${sc.lengthsHeld}/${sc.total}</div><div class="meta">lengths held</div></div>
     <div><div class="kpi" style="font-size:22px;padding-top:4px;color:var(--${tw[0]})">${tw[1]}</div><div class="meta">tempo</div></div></div>
     <p class="meta" style="margin:10px 0 0">${sc.missed} missed · ${sc.extra} extra. Pass: at most ${E.PAT.MAX_MISS} missed, at most 1 extra, 85 % on the beat.</p></div>
   <div class="blk"><p class="cap">Bar by bar</p>${strip}</div>
  </div><div class="grid">
   ${q ? `<div class="blk flush"><p class="cap" style="padding-top:10px">Metronome drop-out ${NEW}</p>${q}</div>` : ''}
   <div class="blk"><p class="cap">Next</p><p class="meta" style="margin:0">${next}</p></div>
   <div class="btns eq"><button class="btn" data-act="rp-back">Patterns</button><button class="btn${r.pass && M.hasNext ? '' : ' pri'}" data-act="rp-again">Again${r.up !== bpm ? ' · ' + r.up + ' bpm' : ''}</button>${r.pass && M.hasNext ? '<button class="btn pri" data-act="rp-nextpat">Next pattern</button>' : ''}</div>
  </div></div></div>`;
}

/* ================= Shifts ================= */
export function vShiftSetup(S, data, modeRowHtml, tabRow) {
  const lad = E.shiftLadder(data.shift), sel = Math.max(0, Math.min(S.shiftSel == null ? lad.open - 1 : S.shiftSel, lad.open - 1)), s = E.SHIFT_STEPS[sel], bpm = E.shiftStep(lad, sel).bpm;
  const left = `<div class="blk flush">${modeRowHtml}</div>
    <div class="blk flush"><p class="cap" style="padding-top:10px">Steps</p>${ladderHtml(E.SHIFT_STEPS, lad.open, sel, 'sh-step', (i, st) => E.shiftStep(lad, i).bpm + (st === 'done' ? ' bpm' : ' bpm now'))}
    <p class="meta" style="margin:4px 0 12px">The next step opens after a round with at most 1 miss at ${E.SHIFT.GOAL} bpm. Steps 3 to 5 are for the left hand and both hands: chords in the left hand need them.</p></div>`;
  const right = `<div class="blk" style="align-self:start"><p class="cap">Step ${sel + 1} of ${E.SHIFT_STEPS.length}</p><div class="h2">${esc(s.t)}</div><div class="meta" style="margin:2px 0 12px">${esc(s.text)}</div>
     <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px"><div><div class="kpi num">${bpm}</div><div class="meta">bpm · a move every 2 beats</div></div><div><div class="kpi num">${E.SHIFT.MOVES}</div><div class="meta">moves</div></div></div>
     <p class="meta" style="margin:0 0 8px">The screen shows where to go and what comes next. Look at the screen, not at your hand: move on the first beat, land on the second. ${s.key === 'bass' || s.key === 'roots' ? 'One key, the fifth finger.' : 'Both keys of the position must sound together; one key off means the hand landed wrong.'}</p>
     <p class="cap" style="margin-top:10px">Tempo after a round</p>${ruleHtml(E.moveMs(bpm), 'the move time', E.SHIFT.START)}
     <button class="btn pri lg" style="width:100%" data-act="sh-start" data-v="${sel}">Start</button></div>`;
  return `<div class="scroll"><div class="grid g21"><div class="grid">${tabRow}${left}</div>${right}</div></div>`;
}
export function vShift(S) {
  const D = S.sh;
  return `<div class="top">${closeBtn('sh-close')}<div class="bar"><i id="pbar" style="width:0%"></i></div><span class="meta num" id="pcount"></span><span class="chip acc num bpm">${D.bpm} bpm</span><button class="btn" data-act="sh-pause" id="pauseBtn">Pause</button></div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk feel shift" id="feel"></div>
   <div class="stats"><span id="sAcc"></span><span class="num">${D.bpm} bpm · a move every ${fmt(E.moveMs(D.bpm))}</span><span id="sMed"></span></div>
  </div><div class="side2"><div class="blk"><p class="cap">This round</p><div class="kpi num" id="sAcc2">—</div><div class="meta">clean so far</div></div><div class="blk flush"><p class="cap" style="padding-top:10px">Moves</p><div id="alog"><div class="empty">Each move shows here with its time.</div></div></div></div></div></div>`;
}
const ring = (frac, cls) => `<svg viewBox="0 0 100 100"><circle class="tr" cx="50" cy="50" r="46"/><circle class="pr ${cls || ''}" cx="50" cy="50" r="46" stroke-dasharray="${FEEL_C}" stroke-dashoffset="${FEEL_C * (1 - frac)}" id="prg"/></svg>`;
const FEEL_C = 2 * Math.PI * 46;
// Small keyboard of a range, static: marks { midi: ok|bad|tgt }, fingers { midi: n }.
export function kbSvg(lo, hi, marks = {}, fingers = {}) {
  const W = 22, H = 84, isB = (m) => [1, 3, 6, 8, 10].includes(m % 12);
  let x = 0, wk = '', bk = '';
  for (let m = lo; m <= hi; m++) {
    if (isB(m)) continue;
    wk += `<rect class="wk ${marks[m] || ''}" x="${x}" y="0" width="${W}" height="${H}" rx="2"/>`;
    if (m % 12 === 0) wk += `<text x="${x + W / 2}" y="${H - 7}">C${Math.floor(m / 12) - 1}</text>`;
    if (fingers[m]) wk += `<circle class="fc" cx="${x + W / 2}" cy="${H - 22}" r="7" style="visibility:visible"/><text class="fn" x="${x + W / 2}" y="${H - 19.5}" style="visibility:visible">${fingers[m]}</text>`;
    if (m + 1 <= hi && isB(m + 1)) bk += `<rect class="bk ${marks[m + 1] || ''}" x="${x + W - 7}" y="0" width="14" height="${H * 0.6}" rx="1.5"/>`;
    x += W;
  }
  return `<svg viewBox="-1 -1 ${x + 2} ${H + 2}">${wk}${bk}</svg>`;
}
export function shiftCard(D) {
  const s = E.SHIFT_STEPS[D.step];
  if (D.st === 'count') return `<div class="k">Get ready · eyes on the screen</div><div class="ring beat" id="ring">${ring(0)}<div class="nname cnt">${D.count}</div></div><div class="fl m">${esc(s.t)} · ${D.bpm} bpm · first move on the next beat</div>`;
  const x = D.cur, nx = D.q[D.i], st = D.st, bad = st === 'bad' || st === 'late', c = st === 'ok' ? 'ok' : bad ? 'bad' : '';
  const one = x.kind === 'bass';
  const where = one ? `fifth finger · ${E.pitchName(x.keys[0])}` : x.kind === 'both' ? `left ${E.pitchName(x.root)} · thumb ${E.pitchName(x.thumb)} · pinky ${E.pitchName(x.pinky)}` : `thumb ${E.pitchName(x.thumb)} · pinky ${E.pitchName(x.pinky)}`;
  const fl = st === 'ok' ? `<div class="fl ok">Landed in ${fmt(D.ms)}</div>` : st === 'late' ? `<div class="fl bad">Too late · ${esc(x.title)}${one ? '' : ' position'} is here</div>` : st === 'bad' ? `<div class="fl bad">${esc(D.why)}</div>` : `<div class="fl m">${one ? 'Land the key' : x.kind === 'both' ? 'Land both hands' : 'Land thumb and pinky'} before the ring closes</div>`;
  const marks = {};
  if (bad) { for (const k of x.keys) marks[k] = 'tgt'; for (const k of D.pressed || []) marks[k] = x.keys.includes(k) ? 'ok' : 'bad'; }
  const lo = Math.min(...x.keys, ...(D.pressed || [])) - 2, kb = bad ? (() => { const a = Math.floor(lo / 12) * 12, b = Math.max(a + 23, Math.ceil((Math.max(...x.keys, ...(D.pressed || [])) + 1) / 12) * 12 - 1); return `<div class="reveal"><div class="kb">${kbSvg(a, b, marks, x.fingers)}</div></div>`; })() : '';
  let h = `<div class="k">Shifts · step ${D.step + 1} · ${esc(s.t.split(' · ')[1] || s.t)}</div>${handTag(x.hand)}<div class="ring" id="ring">${ring(D.frac || 0, c)}<div style="text-align:center"><div class="pos ${c}" style="color:${c === 'ok' ? 'var(--pos)' : c === 'bad' ? 'var(--neg)' : ''}">${esc(x.title.replace(/\d/, ''))}${/\d/.test(x.title) ? `<sub>${x.title.match(/\d/)[0]}</sub>` : ''}</div>${one ? '' : '<div class="posw">position</div>'}<div class="meta" style="margin-top:6px">${where}</div></div></div>${fl}${nx ? `<div class="shnext">Next: <b>${esc(nx.title)}</b>${nx.kind === 'bass' ? '' : ' position'}</div>` : '<div class="shnext">Last move</div>'}${kb}`;
  if (D.paused) h += `<div class="pausebg"><div class="h2">Paused</div><div class="meta">${D.away ? 'No key for 3 moves, so the round waits for you. ' : ''}${D.res.length} of ${D.q.length} moves</div><div class="btns"><button class="btn" data-act="sh-end">End round</button><button class="btn pri" data-act="sh-resume">Resume</button></div></div>`;
  return h;
}
export const shiftLog = (res) => logRows(res.map((r) => [r.move, r.ok, r.ok ? r.ms : 0]));
export function vShiftDone(S) {
  const M = S.shSum, s = E.SHIFT_STEPS[M.step], w = tempoWords(M, M.moveMs, 'move');
  const head = M.unlock != null ? `Step ${M.unlock + 1} is open: ${esc(E.SHIFT_STEPS[M.unlock].t)}.${M.up !== M.bpm ? ` And ${M.bpm} → ${M.up} bpm here.` : ''}` : w.head;
  // rows: the moves that missed first, then by time; the chip says which is which (until 0.22.4 the first row was
  // always marked "slowest", also when it was a missed move with the fastest time)
  const WHY = { narrow: 'the hand was too narrow', wide: 'the hand was too wide', low: 'the hand was one key too low', high: 'the hand was one key too high', thumb: 'the thumb was off', partial: 'only a part of the hand landed', extra: 'an extra key went down', late: 'too late' };
  const slow = M.slow.slice(0, 5).map((x) => row(esc(x.move), `Landed ${x.ok} of ${x.n}${x.ok < x.n ? ': ' + (WHY[x.whys.find((y) => WHY[y])] || 'a wrong landing') : ''}${x.med ? ', median ' + fmt(x.med) : ''}`, x.ok < x.n ? '<span class="chip acc">missed</span>' : x.slowest ? '<span class="chip acc">slowest</span>' : `<span class="meta num">${x.med ? fmt(x.med) : '—'}</span>`)).join('');
  const pri = M.unlock != null ? `<button class="btn pri" data-act="sh-start" data-v="${M.unlock}">Step ${M.unlock + 1}</button><button class="btn" data-act="sh-start" data-v="${M.step}">Stay on step ${M.step + 1}</button>` : `<button class="btn pri" data-act="sh-start" data-v="${M.step}">Another round · ${M.up} bpm</button>`;
  return top('Round done', '<button class="btn sq" data-act="sh-back" aria-label="Back">‹</button>', '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="banner ${M.unlock != null ? 'pos' : w.cls}" style="margin:0"><div class="g"><b>${head}</b>${M.unlock == null && M.step === M.open - 1 && M.step < E.SHIFT_STEPS.length - 1 ? ` Step ${M.step + 2} opens after a round with at most 1 miss at ${E.SHIFT.GOAL} bpm or faster.` : ''}</div></div>
   <div class="blk"><p class="cap">Shifts · step ${M.step + 1} · ${esc(s.t)}</p><div class="k3"><div><div class="kpi num">${M.hits}/${M.n}</div><div class="meta">landed</div></div><div><div class="kpi num">${M.med ? fmt(M.med) : '—'}</div><div class="meta">median move</div></div><div><div class="kpi num">${M.off}</div><div class="meta">one key off</div></div></div></div>
   <div class="blk"><p class="cap">Why the tempo ${w.cap}</p>${beatShare(M.moveMs, M.med, 'move')}<p class="why">A move gets 2 beats: ${fmt(M.moveMs)} at ${M.bpm} bpm. ${w.why}</p></div>
  </div><div class="grid">
   <div class="blk flush"><p class="cap" style="padding-top:10px">Missed and slowest moves ${NEW}</p>${slow || '<div class="empty">No moves.</div>'}</div>
   <div class="btns eq"><button class="btn" data-act="sh-back">Steps</button>${pri}</div>
  </div></div></div>`;
}

/* ================= Read notes on the piano ================= */
export function vReadPSetup(S, cfg, data, tabRow, inputRow) {
  const lad = E.readpLadder(data.readp), sel = Math.max(0, Math.min(S.readpSel == null ? lad.open - 1 : S.readpSel, lad.open - 1)), st = E.READP_STEPS[sel];
  const left = `<div class="blk flush">${inputRow}
    ${row('Clef', 'Auto starts with the treble clef and adds the bass clef as the notes settle in', segH('read.clef', E.READ_CLEFS.map((c) => [c, c]), cfg.read.clef))}
    ${row('Round', 'Phrases per round', segH('read.plen', [[10, '10'], [20, '20']], cfg.read.plen))}</div>
    <div class="blk flush"><p class="cap" style="padding-top:10px">Steps ${NEW}</p>${ladderHtml(E.READP_STEPS, lad.open, sel, 'rp2-step', (i, s) => { const x = E.readpStep(lad, i); return s === 'done' ? 'done' : x.n ? x.best + ' of 10 first try' : 'not tried'; })}<p class="meta" style="margin:4px 0 12px">The next step opens after a round with 9 of 10 phrases right first try. Reading never blocks your pieces.</p></div>`;
  const clefTxt = sel === 3 ? 'treble clef, the right hand' : cfg.read.clef === 'Bass' ? 'bass clef, F2–C4' : sel === 0 ? (cfg.read.clef === 'Treble' ? 'treble clef' : 'treble and bass clef') : 'treble clef, C4–G5';
  const right = `<div class="blk" style="align-self:start"><p class="cap">Step ${sel + 1} of ${E.READP_STEPS.length}</p><div class="h2">${esc(st.t)}</div><div class="meta" style="margin:2px 0 12px">${esc(st.text)} · ${clefTxt}</div>
    <p class="meta" style="margin:0 0 8px">${sel === 0 ? 'One note on the staff: play that key, exact octave.' : sel === 3 ? 'Two bars of a melody at a time, every different line once. Play the notes left to right; each one turns green.' : 'A phrase shows 2 to 4 notes. Play them left to right; each one turns green.'} A wrong key shows where you were and waits for the right one.</p>
    <p class="meta" style="margin:0 0 14px">No rhythm here and no clock: take the time to read. The time per note is recorded and shows in the summary.</p>
    <button class="btn pri lg" style="width:100%" data-act="rp2-start" data-v="${sel}">Start</button></div>`;
  return `<div class="scroll"><div class="grid g21"><div class="grid">${tabRow}${left}</div>${right}</div></div>`;
}
const LET = 'CDEFGAB';
const stOf = (m, name) => { const li = LET.indexOf(name[0]), nat = [0, 2, 4, 5, 7, 9, 11][li], acc = /♯|#/.test(name) ? 1 : /♭/.test(name) ? -1 : 0; return (Math.round((m - acc - nat) / 12) - 5) * 7 + li; };
// One staff with a line of notes: notes [{ m, name }], k = next index, wrong = midi played at k, barAt = indexes with a bar line after.
export function phraseStaff(notes, k, wrong, barAt = [], showNames = false, clef = 'treble') {
  const n = notes.length, gap = n > 5 ? 30 : 40, x0 = 62, w = x0 + gap * n + 14, y = (st) => 75 - st * 5;
  const lines = clef === 'treble' ? [2, 4, 6, 8, 10] : [-2, -4, -6, -8, -10], [t0, t1] = clef === 'treble' ? [25, 65] : [85, 125];
  const o = [`<svg class="staff one phr" style="width:min(100%,${Math.round(w * 2.3)}px)" viewBox="5 ${clef === 'treble' ? -8 : 52} ${w - 5} 112" role="img" aria-label="${clef === 'treble' ? 'Treble' : 'Bass'} staff">`];
  for (const st of lines) o.push(`<line class="sl" x1="10" x2="${w - 6}" y1="${y(st)}" y2="${y(st)}"/>`);
  o.push(`<line class="sl" x1="10" x2="10" y1="${t0}" y2="${t1}"/><line class="sl" x1="${w - 6}" x2="${w - 6}" y1="${t0}" y2="${t1}"/>`);
  if (clef === 'treble') o.push('<path class="clef" transform="translate(20,25)" d="M9,54 C5,58 12,63 14,56 L10,-6 C9,-15 17,-17 17,-6 C17,5 2,13 2,27 C2,38 11,43 16,40 C23,36 21,26 14,25 C8,24 5,31 10,35"/>');
  else o.push('<path class="clef" transform="translate(20,85)" d="M5,12 C4,4 15,1 19,9 C23,19 12,29 3,35"/><circle class="cd" cx="25.5" cy="97" r="2.8"/><circle class="cd" cx="48" cy="90" r="2.2"/><circle class="cd" cx="48" cy="100" r="2.2"/>');
  const ledg = (x, st) => {
    const out = [];
    if (clef === 'treble') { if (st <= 0) for (let l = 0; l >= st; l -= 2) out.push(l); if (st >= 12) for (let l = 12; l <= st; l += 2) out.push(l); }
    else { if (st >= 0) for (let l = 0; l <= st; l += 2) out.push(l); if (st <= -12) for (let l = -12; l >= st; l -= 2) out.push(l); }
    return out.map((l) => `<line class="sl" x1="${x - 12}" x2="${x + 12}" y1="${y(l)}" y2="${y(l)}"/>`).join('');
  };
  const ty = clef === 'treble' ? 101 : 161, cy = clef === 'treble' ? 90 : 150;
  notes.forEach(({ m, name }, i) => {
    const st = stOf(m, name), x = x0 + gap * i + gap / 2, acc = /♯/.test(name) ? '♯' : /♭/.test(name) ? '♭' : '';
    o.push(ledg(x, st));
    if (acc) o.push(`<text class="acc" x="${x - 15}" y="${y(st) + 6}" style="font-size:15px">${acc}</text>`);
    o.push(`<ellipse class="nh ${i < k ? 'done' : ''}" cx="${x}" cy="${y(st)}" rx="7.2" ry="5.2" transform="rotate(-20 ${x} ${y(st)})"/>`);
    if (i === k) o.push(`<path class="car" d="M${x - 5} ${cy} L${x + 5} ${cy} L${x} ${cy - 6} Z"/>`);
    if (i === k && wrong != null) { const ws = stOf(wrong, E.noteName(wrong, /♭/.test(name) ? 'flat' : 'sharp')); o.push(ledg(x + 15, ws) + `<ellipse class="nh wr" cx="${x + 15}" cy="${y(ws)}" rx="6" ry="4.4" opacity=".85" transform="rotate(-20 ${x + 15} ${y(ws)})"/>`); }
    if (showNames || i < k) o.push(`<text class="nl" x="${x}" y="${ty}" style="fill:${i < k ? 'var(--pos)' : 'var(--acc)'}">${esc(name)}</text>`);
    if (barAt.includes(i) && i < n - 1) o.push(`<line class="bl" x1="${x + gap / 2}" x2="${x + gap / 2}" y1="${t0}" y2="${t1}"/>`);
  });
  return o.join('') + '</svg>';
}
export function vReadP(S) {
  return `<div class="top">${closeBtn('rp2-close')}<div class="bar"><i id="pbar" style="width:0%"></i></div><span class="meta num" id="pcount"></span>${chip(S.midi)}</div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk"><div class="prompt"><div class="k" id="rk"></div><div id="rstaff"></div><div class="s" id="rs"></div><div class="fb" id="rf">&nbsp;</div></div></div>
   <div class="blk" style="padding:12px"><div class="kb" id="kbw"></div></div>
   <div class="btns eq"><button class="btn ghost" data-act="rp2-show" id="rshow">Don't know</button><button class="btn pri" data-act="rp2-next" id="rnext" hidden>Next phrase</button></div>
  </div><div class="side2"><div class="blk"><p class="cap">This round</p><div class="kpi num" id="sAcc2">—</div><div class="meta" id="sAccL">phrases right first try</div><div class="kpi num" id="sMed2" style="margin-top:12px">—</div><div class="meta">median per note</div></div><div class="blk flush"><p class="cap" style="padding-top:10px" id="alogCap">Phrases</p><div id="alog"></div></div></div></div></div>`;
}
export const readpLog = (res) => logRows(res.map((r) => [r.title, r.first, r.skipped ? 0 : r.ms]));
export function vReadPDone(S) {
  const M = S.rpdSum, st = E.READP_STEPS[M.step], unit = M.step === 0 ? 'notes' : 'phrases';
  const head = M.unlock != null ? `<div class="banner pos" style="margin:0"><div class="g"><b>${M.first} of ${M.n} ${unit} right first try. Step ${M.unlock + 1} is open: ${esc(E.READP_STEPS[M.unlock].t)}.</b></div></div>`
    : `<div class="banner${M.share >= 0.9 ? ' pos' : ''}" style="margin:0"><div class="g"><b>${M.first} of ${M.n} ${unit} right first try.</b>${M.step === M.open - 1 && M.step < E.READP_STEPS.length - 1 ? ` Step ${M.step + 2} (${esc(E.READP_STEPS[M.step + 1].t.toLowerCase())}) opens at 9 of 10.` : ''}</div></div>`;
  const mix = M.mix.slice(0, 4).map((x) => `<span class="chip acc">${esc(E.noteName(x.m, 'flat'))} played as ${esc(E.noteName(x.as, 'flat'))}${x.n > 1 ? ' · ' + x.n + '×' : ''}</span>`).join('') + M.slow.slice(0, 2).map((x) => `<span class="chip">${esc(x.name)} · slow, ${fmt(x.ms)}</span>`).join('');
  const top1 = M.mix[0];
  const why = top1 && E.stageOf(top1.m) >= 0 ? `${esc(E.noteName(top1.m, 'flat'))} sits on ${esc(E.whereText(top1.m))}.${top1.n > 1 ? ' ' + (top1.n === 2 ? 'Twice' : top1.n + ' times') + ' you played' : ' You played'} ${esc(E.noteName(top1.as, 'flat'))}${E.isWhite(top1.as) && E.stageOf(top1.as) >= 0 ? ', on ' + esc(E.whereText(top1.as, E.clefOf(top1.m))) : ''}.` : '';
  return top('Round done', '<button class="btn sq" data-act="rp2-back" aria-label="Back">‹</button>', '') + `<div class="scroll"><div class="grid g2"><div class="grid">${head}
   <div class="blk"><p class="cap">Read notes · ${esc(st.t.toLowerCase())}</p><div class="k3"><div><div class="kpi num">${M.first}/${M.n}</div><div class="meta">${unit} first try</div></div><div><div class="kpi num">${M.notes}</div><div class="meta">notes played</div></div><div><div class="kpi num">${M.med ? fmt(M.med) : '—'}</div><div class="meta">median per note</div></div></div></div>
   <div class="blk"><p class="cap">Mixed up</p>${mix ? `<div class="chips">${mix}</div>${why ? `<p class="why">${why}</p>` : ''}` : '<div class="empty">Nothing mixed up.</div>'}</div>
  </div><div class="grid">
   <div class="blk"><p class="cap">Counts toward ${NEW}</p>${M.step === 0 ? row('Landmarks on the staff', 'Middle C, treble G and bass F, played from the staff', '') : row('Staff reading · phrases', 'Practiced at 5 of 6 phrases right first try', `<span class="meta num">${M.first} of ${M.n}</span>`)}${row('Note names', 'A right key is a right name too: every note played first try also goes to the note stats', '')}</div>
   <div class="btns eq"><button class="btn" data-act="rp2-back">Steps</button>${M.again ? '<button class="btn" data-act="rp2-again">Practice these now</button>' : ''}<button class="btn pri" data-act="rp2-start" data-v="${M.unlock != null ? M.unlock : M.step}">${M.unlock != null ? 'Step ' + (M.unlock + 1) : 'Another round'}</button></div>
  </div></div></div>`;
}

/* ================= Notes Classic · one-minute check ================= */
export function checkCard(cfg, data) {
  const nz = cfg.notes.zone === 'new', sp = { near: 'C3–B5', wide: 'C2–B6', full: 'all 88 keys' }[cfg.notes.span] || 'C2–B6';
  const exact = nz || cfg.notes.octave === 'Exact';
  const mid = [];
  for (let m = 48; m < 84; m++) if (E.isWhite(m)) { const s = data.items['pitch:' + m]; if (s && s.ind && s.ind.n) mid.push(s.ind); }
  const n = mid.reduce((a, s) => a + s.n, 0), f = mid.reduce((a, s) => a + s.first, 0);
  const settled = nz && n >= 10 ? `<p class="meta" style="margin:0 0 14px">Your white keys in octaves 3 to 5: ${Math.round((f / n) * 10)} of 10 first try, so the check looks where you are less sure.</p>` : '';
  return `<div class="blk" style="align-self:start"><p class="cap">Check · 1 minute</p><div class="h2" style="margin-bottom:4px">${nz ? 'Black keys, octaves 2 and 6' : exact ? 'All keys, ' + sp : 'Every note name, any octave'}</div>
    <p class="meta" style="margin:0 0 10px">Only the first try counts. No Hint, no Listen; Skip if you don't know. The same key never comes twice in a row.</p>
    ${settled || '<p class="meta" style="margin:0 0 14px">As many notes as fit in one minute. A wrong key shows the right one and the next note comes.</p>'}
    <button class="btn pri lg" style="width:100%" data-act="ck-start">Start</button></div>`;
}
export function vCheck(S) {
  return `<div class="top">${closeBtn('ck-close')}<div class="bar"><i id="pbar" style="width:0%"></i></div><span class="clock" id="ckclock">1:00</span>${chip(S.midi)}</div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk"><div class="prompt"><div class="k" id="tk"></div><div class="big" id="tt"></div><div class="s" id="ts"></div><div class="fb" id="tf">&nbsp;</div></div></div>
   <div class="blk" style="padding:12px"><div class="kb" id="kbw"></div></div>
   <div class="btns eq"><button class="btn" data-act="ck-skip" id="ckskip">Skip</button></div>
   <div class="stats"><span id="sAcc"></span><span id="sMed"></span></div>
  </div><div class="side2"><div class="blk"><p class="cap">This check</p><div class="kpi num" id="sAcc2">—</div><div class="meta">first try</div></div><div class="blk flush"><p class="cap" style="padding-top:10px">Answers</p><div id="alog"></div></div></div></div></div>`;
}
export const checkLog = (res) => logRows(res.map((r) => [r.title, r.skipped ? null : r.ok, r.ok ? r.ms : 0]));
export function vCheckDone(S) {
  const M = S.ckSum;
  const zones = M.zones.map((z) => row(esc(z.title), z.mix ? esc(z.mix) : '', `<span class="meta num">${z.ok} of ${z.n}${z.med ? ' · ' + fmt(z.med) : ''}</span>`)).join('');
  const weak = M.zones.filter((z) => z.n && z.ok / z.n < 0.9), fine = M.zones.filter((z) => z.n >= 3 && z.ok === z.n);
  const verdict = M.zones.length > 1 ? (weak.length ? ` ${weak.map((z) => z.title).join(', ')} need${weak.length === 1 ? 's' : ''} more time${fine.length ? '; ' + fine.map((z) => z.title.toLowerCase()).join(', ') + ' ' + (fine.length === 1 ? 'is' : 'are') + ' fine' : ''}.` : ' Every zone was right first try.') : '';
  return top('Round done', '<button class="btn sq" data-act="ck-back" aria-label="Back">‹</button>', '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="banner${M.n && M.ok / M.n >= 0.9 ? ' pos' : ''}" style="margin:0"><div class="g"><b>${M.n} note${M.n === 1 ? '' : 's'} in a minute, ${M.ok} right first try.</b>${verdict}</div></div>
   <div class="blk"><p class="cap">Check · 1 minute · ${M.nz ? 'new zones' : 'all notes'}</p><div class="k3"><div><div class="kpi num">${M.ok}/${M.n}</div><div class="meta">first try</div></div><div><div class="kpi num">${M.med ? fmt(M.med) : '—'}</div><div class="meta">median</div></div><div><div class="kpi num">${M.skipped}</div><div class="meta">skipped</div></div></div></div>
  </div><div class="grid">
   <div class="blk flush zones"><p class="cap" style="padding-top:10px">By zone</p>${zones || '<div class="empty">No notes answered.</div>'}</div>
   <div class="blk"><p class="cap">What happens next</p><p class="meta" style="margin:0">Every answer went to the note stats as a first try on your own. Zones under 9 of 10 come up more often in Notes rounds${M.nz ? ', and black keys come up in By feel with Keys: All' : ''}. Run the check again on another day to see what stays.</p></div>
   <div class="btns eq"><button class="btn" data-act="ck-back">Notes</button><button class="btn pri" data-act="ck-start">Check again</button></div>
  </div></div></div>`;
}

/* ================= Moves and Groups of four (0.24.0): Notes › By feel › Task Moves ================= */
// Skill map rows of the Chords by feel steps (skills.js ha.feel.*)
export const CHF_SKILL = ['C F G Am by feel, left hand', 'Chords by feel, right hand', 'Chords by feel, left hand over two octaves', 'G7, Dm and Em by feel'];
export const MOVE_SKILL = ['Moves: a step from the last key', 'Moves: steps and skips', 'Moves up to a fifth, both hands (with step 4)', 'Moves up to a fifth, both hands (with step 3)', 'Groups of four notes by name'];
export function vMovesSetup(S, data, modeRowHtml, kindRowHtml, tabRow) {
  const lad = E.moveLadder(data.feel), sel = Math.max(0, Math.min(S.moveSel == null ? lad.open - 1 : S.moveSel, lad.open - 1)), s = E.MOVE_STEPS[sel], bpm = E.moveStep(lad, sel, data.feel).bpm, beat = 60000 / bpm, grp = !!s.group;
  const left = `<div class="blk flush">${modeRowHtml}${kindRowHtml}${row('Keys', 'White keys only in Moves', '<span class="meta">White</span>')}</div>
    <div class="blk flush"><p class="cap" style="padding-top:10px">Moves · steps</p>${ladderHtml(E.MOVE_STEPS, lad.open, sel, 'mv-step', (i, st) => E.moveStep(lad, i, data.feel).bpm + (st === 'done' ? ' bpm' : ' bpm now'))}
    <p class="meta" style="margin:4px 0 12px">A step opens after a round with at most ${E.MOVE.SLIP} miss at ${E.MOVE.GOAL} bpm. Each step keeps the moves of the steps before it, so a round never goes back and forth between two keys.</p></div>`;
  const right = `<div class="blk" style="align-self:start"><p class="cap">Step ${sel + 1} of ${E.MOVE_STEPS.length}</p><div class="h2">${esc(s.t)}</div><div class="meta" style="margin:2px 0 12px">${esc(s.text)}</div>
     <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px"><div><div class="kpi num">${bpm}</div><div class="meta">bpm · a beat is ${fmt(beat)}</div></div><div><div class="kpi num">${grp ? E.MOVE.GROUPS * E.MOVE.GROUP : E.MOVE.ROUND}</div><div class="meta">${grp ? 'notes · ' + E.MOVE.GROUPS + ' groups' : 'notes'}</div></div></div>
     <p class="meta" style="margin:0 0 10px">${grp ? 'The screen shows four names. Play them one per beat, then the next four come. A wrong key ends the group; it comes back later in the round.' : 'The screen shows the next note and how far it is from the one you just played: <b>↑ step</b>, <b>↓ third</b>. Feel the distance, do not look for the key.'}</p>
     <p class="cap" style="margin-top:4px">Tempo after a round · same as By feel</p>${ruleHtml(beat)}
     <p class="meta" style="margin:0 0 14px">${lad.steps[sel] && lad.steps[sel].n ? '' : sel ? 'A step you never played starts 20 below the step before it. ' : 'Starts 20 below your By feel tempo on step 1. '}Counts for the skill <b>${esc(MOVE_SKILL[sel])}</b>: a round with at most ${E.MOVE.SLIP} miss at ${E.MOVE.PRACTICED} bpm.</p>
     <button class="btn pri lg" style="width:100%" data-act="mv-start" data-v="${sel}">Start</button></div>`;
  return `<div class="scroll"><div class="grid g21"><div class="grid">${tabRow}${left}</div>${right}</div></div>`;
}
export function vMoves(S) {
  const D = S.mv;
  return `<div class="top">${closeBtn('mv-close')}<div class="bar"><i id="pbar" style="width:0%"></i></div><span class="meta num" id="pcount"></span><span class="chip acc num bpm">${D.bpm} bpm</span><button class="btn" data-act="mv-pause" id="pauseBtn">Pause</button></div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk feel" id="feel"></div>
   <div class="stats"><span id="sAcc"></span><span class="num">${D.bpm} bpm · beat ${fmt(60000 / D.bpm)}</span><span id="sMed"></span></div>
  </div><div class="side2"><div class="blk"><p class="cap">This round</p><div class="kpi num" id="sAcc2">—</div><div class="meta">${D.grp ? 'groups clean' : 'clean so far'}</div><div class="kpi num" id="sFast" style="margin-top:12px">—</div><div class="meta">notes under 1 s</div></div><div class="blk flush"><p class="cap" style="padding-top:10px">${D.grp ? 'Groups' : 'Moves'}</p><div id="alog"><div class="empty">Each ${D.grp ? 'group' : 'move'} shows here with its time.</div></div></div></div></div></div>`;
}
const pn = (m) => esc(E.pitchName(m));
const pnSub = (m) => { const t = E.pitchName(m); return `${esc(t.replace(/-?\d+$/, ''))}<sub>${t.match(/-?\d+$/)[0]}</sub>`; };
// small keyboard over the step's range (whole octaves), marks { midi: tgt|bad|ok }
function moveKb(step, marks) {
  const s = E.MOVE_STEPS[step], lo = Math.floor(s.lo / 12) * 12;
  return `<div class="reveal"><div class="kb">${kbSvg(lo, Math.max(s.hi, lo + 11), marks)}</div></div>`;
}
export function movesCard(D, arrows = true) {
  const s = E.MOVE_STEPS[D.step], k = `<div class="k">Moves · step ${D.step + 1} · ${esc(s.t.split(' · ').slice(1).join(' · ') || s.t)}</div>`;
  let h;
  if (D.st === 'count') h = `<div class="k">Get ready · eyes on the screen</div><div class="ring beat" id="ring">${ring(0)}<div class="nname cnt">${D.count}</div></div><div class="fl m">${esc(s.text.split(' · ').pop())} · ${D.bpm} bpm · ${D.grp ? 'first group' : 'first note'} on the next beat</div>`;
  else if (D.grp) {
    const g = D.cur, st = D.st, bad = st === 'bad' || st === 'late';
    const cells = g.notes.map((m, j) => { const cls = bad && j === D.k ? 'bad' : j < D.k || st === 'ok' ? 'ok' : j === D.k ? 'now' : ''; return `<div class="${cls}">${pnSub(m)}<small>${j === 0 ? 'start' : arrows ? E.moveWord(g.mvs[j]) : '&nbsp;'}</small></div>`; }).join('');
    const dots = [0, 1, 2, 3].map((j) => `<i class="${st === 'ok' || j <= Math.min(D.beatIx, 3) ? 'on' : ''}"></i>`).join('');
    const want = g.notes[D.k], prev = g.notes[D.k - 1];
    const fl = st === 'ok' ? '<div class="fl ok">Group clean · the next four come on the next beat</div>'
      : st === 'bad' ? `<div class="fl bad">You played ${pn(D.wrong)} · ${pn(want)} is ${D.k ? E.moveSay(g.mvs[D.k]) + ' from ' + pn(prev) : 'the first note'}. This group comes back later</div>`
        : st === 'late' ? `<div class="fl bad">Too late · ${pn(want)} was due on beat ${D.k + 1}. This group comes back later</div>`
          : `<div class="fl m">One note per beat · read ahead while you play</div>`;
    const marks = {}; if (bad) { g.notes.forEach((m) => (marks[m] = 'tgt')); if (D.wrong != null) marks[D.wrong] = 'bad'; }
    h = `${k}${handTag(s.hand)}<div class="grp4">${cells}</div><div class="bdots">${dots}</div>${fl}${bad ? moveKb(D.step, marks) : ''}`;
  } else {
    const x = D.cur, st = D.st, bad = st === 'bad' || st === 'late', c = st === 'ok' ? 'ok' : bad ? 'bad' : '';
    const again = bad && (D.res || []).filter((r) => !r.ok && r.m === x.m).length >= 2; // keyboard only for a note missed twice
    const say = x.mv ? E.moveSay(x.mv) + ' from ' + pn(x.from) : 'the first note';
    const fl = st === 'ok' ? `<div class="fl ok">${fmt(D.ms)}${D.ms < E.MOVE.UNDER ? ' · under 1 s' : D.ms > E.MOVE.FAST ? ' · slow' : ''}</div>`
      : st === 'late' ? `<div class="fl bad">Too late · ${pn(x.m)} is ${say}</div>`
        : st === 'bad' ? `<div class="fl bad">You played ${pn(D.wrong)} · ${pn(x.m)} is ${say}</div>`
          : '<div class="fl m">Play before the ring closes</div>';
    const marks = { [x.m]: 'tgt' }; if (D.wrong != null) marks[D.wrong] = 'bad';
    const chip = x.mv ? `<div><span class="ichip${bad ? ' dim' : ''}">${E.moveWord(x.mv)}</span> <span class="from">from <b>${pn(x.from)}</b></span></div>` : '<div><span class="ichip dim">start</span> <span class="from">then each note moves from the one before</span></div>';
    h = `${k}${handTag(s.hand)}<div class="ring" id="ring">${ring(D.frac || 0, c)}<div class="nname ${c}">${pnSub(x.m)}</div></div>${chip}${fl}${again ? moveKb(D.step, marks) : ''}`;
  }
  if (D.paused) h += `<div class="pausebg"><div class="h2">Paused</div><div class="meta">${D.away ? 'No key for 3 notes, so the round waits for you. ' : ''}${D.res.length} of ${D.total} ${D.grp ? 'groups' : 'notes'} played</div><div class="btns"><button class="btn" data-act="mv-end">End round</button><button class="btn pri" data-act="mv-resume">Resume</button></div></div>`;
  return h;
}
export const movesLog = (res) => logRows(res.map((r) => (r.notes ? [r.notes.map(E.pitchName).join(' '), r.ok, r.ok ? r.ms : 0] : [r.from ? E.pitchName(r.from) + ' → ' + E.pitchName(r.m) + ' · ' + E.moveWord(r.mv) : 'Start · ' + E.pitchName(r.m), r.ok, r.ok ? r.ms : 0])));
export function vMovesDone(S) {
  const M = S.mvSum, s = E.MOVE_STEPS[M.step], beat = M.beatMs, w = tempoWords(M, beat);
  const head = M.unlock != null ? `Step ${M.unlock + 1} is open: ${esc(E.MOVE_STEPS[M.unlock].t)}.${M.up !== M.bpm ? ` And ${M.bpm} → ${M.up} bpm here.` : ''}` : w.head;
  const opens = M.unlock == null && M.step === M.open - 1 && M.step < E.MOVE_STEPS.length - 1 ? (M.bpm >= E.MOVE.GOAL ? ` Step ${M.step + 2} opens after a round with at most ${E.MOVE.SLIP} miss.` : ` Step ${M.step + 2} opens at ${E.MOVE.GOAL} bpm.`) : '';
  const UP = (mv) => (mv.d > 0 ? 'Up ' : 'Down ') + (mv.s === 1 ? 'a step' : 'a ' + E.SIZE_WORD[mv.s]);
  const list = M.grp
    ? (M.missed.length ? M.missed.slice(0, 6).map((r) => row(esc(r.notes.map(E.pitchName).join(' ')), r.late ? `Too late on note ${r.k + 1}` : `Note ${r.k + 1}: ${esc(E.pitchName(r.wrong))} instead of ${esc(E.pitchName(r.notes[r.k]))}`, '<span class="chip acc">missed</span>')).join('') : '<div class="empty">Every group was clean.</div>')
    : (M.groups.length ? M.groups.slice(0, 8).map((x) => row(UP(x.mv), `${x.ok} of ${x.n}${x.ok < x.n ? ': ' + x.miss.slice(0, 2).map((r) => E.pitchName(r.from) + ' → ' + E.pitchName(r.m) + (r.late ? ' late' : r.wrong != null ? ' (' + E.pitchName(r.wrong) + ')' : '')).join(', ') : ''}`, x.ok < x.n ? '<span class="chip acc">missed</span>' : `<span class="meta num">${x.med ? fmt(x.med) : '—'}</span>`)).join('') : '<div class="empty">No moves.</div>');
  const pri = M.unlock != null ? `<button class="btn pri" data-act="mv-start" data-v="${M.unlock}">Step ${M.unlock + 1}</button><button class="btn" data-act="mv-start" data-v="${M.step}">Stay on step ${M.step + 1}</button>` : `<button class="btn pri" data-act="mv-start" data-v="${M.step}">Another round · ${M.up} bpm</button>`;
  return top('Round done', '<button class="btn sq" data-act="mv-back" aria-label="Back">‹</button>', '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="banner ${M.unlock != null ? 'pos' : w.cls}" style="margin:0"><div class="g"><b>${head}</b>${opens}</div></div>
   <div class="blk"><p class="cap">Moves · step ${M.step + 1} · ${esc(s.t)}</p><div class="k3"><div><div class="kpi num">${M.okAll}/${M.rounds}</div><div class="meta">${M.grp ? 'groups clean' : 'clean'}</div></div><div><div class="kpi num">${M.med ? fmt(M.med) : '—'}</div><div class="meta">median${M.grp ? ' a note' : ''}</div></div><div><div class="kpi num">${M.fast}</div><div class="meta">under 1 s</div></div></div></div>
   <div class="blk"><p class="cap">Why the tempo ${w.cap}</p>${beatShare(beat, M.med)}<p class="why">${w.why}</p></div>
  </div><div class="grid">
   <div class="blk flush"><p class="cap" style="padding-top:10px">${M.grp ? 'Missed groups' : 'Moves · missed first, then slowest'}</p>${list}</div>
   <div class="blk"><p class="cap">Counts toward</p>${row(esc(MOVE_SKILL[M.step]), `Practiced: a round with at most ${E.MOVE.SLIP} miss at ${E.MOVE.PRACTICED} bpm`, `<span class="meta num">${Math.min(Math.max(M.bpm, M.up), E.MOVE.PRACTICED)} of ${E.MOVE.PRACTICED} bpm</span>`)}</div>
   <div class="btns eq"><button class="btn" data-act="mv-back">Steps</button>${pri}</div>
  </div></div></div>`;
}

/* ================= Chords by feel (0.24.0): Practice › Chords › By feel ================= */
export function chfSetup(S, data) {
  const O = E.chfOpen(data);
  if (!O.open) {
    const st = (now) => (now >= 5 ? ['Practiced', 'p', 'ready'] : now >= 3 ? ['Step ' + now + ' · ' + (now === 3 ? 'by name' : 'mixed'), 'i', 'step ' + now] : ['Step ' + now + (now === 2 ? ' · shape and fingers' : now === 1 ? ' · tones' : ''), '', 'step ' + now]);
    const first = O.all.find((c) => c.now < 5);
    return [`<div class="blk" style="align-self:start"><p class="cap">Chords by feel</p><div class="h2">Opens when ${E.CHF.NEED} chords are Practiced</div><p class="meta" style="margin:4px 0 12px">By feel asks only chords you already play by name without help. A chord joins when it passes step 4 in Steps.</p>
      ${O.all.map((c) => { const [t, cls, tag] = st(c.now); return row(esc(c.id), t, `<span class="mst ${cls}">${tag}</span>`); }).join('')}
      ${first ? `<button class="btn pri lg" style="width:100%;margin-top:12px" data-act="cf-steps" data-v="${esc(first.id)}">Chords › Steps · ${esc(first.id)}</button>` : ''}</div>`, ''];
  }
  const lad = E.chfLadder(data), sel = Math.max(0, Math.min(S.chfSel == null ? lad.open - 1 : S.chfSel, lad.open - 1)), s = E.CHF_STEPS[sel], cur = E.chfStep(lad, sel, data), chords = E.chfChords(data, sel) || [];
  const later = E.H_CHORDS.map((c) => c.id).filter((id) => !chords.includes(id) && (sel === 3 || E.H_BASICS.includes(id)));
  const left = `<div class="blk flush"><p class="cap" style="padding-top:10px">Steps</p>${ladderHtml(E.CHF_STEPS, lad.open, sel, 'cf-step', (i, st) => E.chfStep(lad, i, data).bpm + (st === 'done' ? ' bpm' : ' bpm now'))}
    <p class="meta" style="margin:4px 0 12px">A step opens after a round with at most ${E.CHF.SLIP} miss at ${E.CHF.GOAL} bpm. Root position only, lead-sheet names.</p></div>`;
  const right = `<div class="blk" style="align-self:start"><p class="cap">Step ${sel + 1} of ${E.CHF_STEPS.length}</p><div class="h2">${esc(s.t)}</div><div class="meta" style="margin:2px 0 12px">${esc(s.text)}</div>
     <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px"><div><div class="kpi num">${cur.bpm}</div><div class="meta">bpm · a chord every 2 beats</div></div><div><div class="kpi num">${Math.max(E.CHF.ROUND, Math.min(E.CHF.ROUND_MAX, chords.length * (chords.length - 1) + 1))}</div><div class="meta">chords</div></div></div>
     <p class="meta" style="margin:0 0 8px">The screen shows the chord name and the next one. Move on the first beat, land all keys together on the second. Every change between your chords comes up in a round; never the same chord twice in a row.</p>
     <p class="cap" style="margin-top:10px">Your chords</p><div class="chips" style="margin-bottom:12px">${chords.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}${later.map((c) => `<span class="chip" style="opacity:.5">${esc(c)} · not Practiced yet</span>`).join('')}</div>
     <p class="cap">Tempo after a round · same as Shifts</p>${ruleHtml(E.chordMs(cur.bpm), 'the chord time', E.CHF.MIN)}
     <p class="meta" style="margin:0 0 14px">${lad.steps[sel] && lad.steps[sel].n ? '' : sel ? 'A step you never played starts 20 below the step before it. ' : `Starts at ${cur.bpm}: your Changes tempo minus 20, at least ${E.CHF.START}. `}Counts for the skill <b>${esc(CHF_SKILL[sel])}</b>: a round with at most ${E.CHF.SLIP} miss at ${E.CHF.PRACTICED} bpm.</p>
     <button class="btn pri lg" style="width:100%" data-act="cf-start" data-v="${sel}">Start</button></div>`;
  return [left, right];
}
export function vChf(S) {
  const D = S.cf;
  return `<div class="top">${closeBtn('cf-close')}<div class="bar"><i id="pbar" style="width:0%"></i></div><span class="meta num" id="pcount"></span><span class="chip acc num bpm">${D.bpm} bpm</span><button class="btn" data-act="cf-pause" id="pauseBtn">Pause</button></div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk feel shift" id="feel"></div>
   <div class="stats"><span id="sAcc"></span><span class="num">${D.bpm} bpm · a chord every ${fmt(E.chordMs(D.bpm))}</span><span id="sMed"></span></div>
  </div><div class="side2"><div class="blk"><p class="cap">This round</p><div class="kpi num" id="sAcc2">—</div><div class="meta">landed</div></div><div class="blk flush"><p class="cap" style="padding-top:10px">Changes</p><div id="alog"><div class="empty">Each chord shows here with its time.</div></div></div></div></div></div>`;
}
export function chfCard(D) {
  const s = E.CHF_STEPS[D.step];
  if (D.st === 'count') return `<div class="k">Get ready · eyes on the screen</div><div class="ring beat" id="ring">${ring(0)}<div class="nname cnt">${D.count}</div></div><div class="fl m">${esc(s.t)} · ${D.bpm} bpm · first chord on the next beat</div>`;
  const x = D.cur, nx = D.q[D.i], st = D.st, bad = st === 'bad' || st === 'late', c = st === 'ok' ? 'ok' : bad ? 'bad' : '';
  const fl = st === 'ok' ? `<div class="fl ok">Landed ${fmt(D.ms)} after it showed</div>` : st === 'late' ? `<div class="fl bad">Too late · ${esc(x.id)}</div>` : st === 'bad' ? `<div class="fl bad">${esc(D.why)}</div>` : '<div class="fl m">Land all keys together before the ring closes</div>';
  let kb = '';
  if (bad && D.res.filter((r) => !r.ok && r.to === x.id + (E.CHF_STEPS[D.step].octs.length > 1 ? x.oct : '')).length >= 2) { // keyboard only for a chord missed twice
    const marks = {};
    for (const k of x.keys) marks[k] = 'tgt';
    for (const k of D.pressed || []) marks[k] = x.keys.includes(k) ? 'ok' : 'bad';
    const all = [...x.keys, ...(D.pressed || [])], a = Math.floor((Math.min(...all) - 1) / 12) * 12, b = Math.max(a + 23, Math.ceil((Math.max(...all) + 1) / 12) * 12 - 1);
    kb = `<div class="reveal"><div class="kb">${kbSvg(a, b, marks, x.fingers)}</div></div>`;
  }
  let h = `<div class="k">Chords by feel · step ${D.step + 1} · ${esc(s.t.split(' · ')[1] || s.t)}</div>${handTag(x.hand)}<div class="ring" id="ring">${ring(D.frac || 0, c)}<div style="text-align:center"><div class="chname ${c}">${esc(x.id)}</div><div class="meta" style="margin-top:4px">root ${E.chfPitch(x.root)}</div></div></div>${fl}${nx ? `<div class="shnext">Next: <b>${esc(nx.id)}</b>${E.CHF_STEPS[D.step].octs.length > 1 ? ' · root ' + E.chfPitch(nx.root) : ''}</div>` : '<div class="shnext">Last chord</div>'}${kb}`;
  if (D.paused) h += `<div class="pausebg"><div class="h2">Paused</div><div class="meta">${D.away ? 'No key for 3 chords, so the round waits for you. ' : ''}${D.res.length} of ${D.q.length} chords</div><div class="btns"><button class="btn" data-act="cf-end">End round</button><button class="btn pri" data-act="cf-resume">Resume</button></div></div>`;
  return h;
}
export const chfLog = (res) => logRows(res.map((r) => [(r.from ? r.from + ' → ' : 'Start · ') + r.to, r.ok, r.ok ? r.ms : 0]));
export function vChfDone(S) {
  const M = S.cfSum, s = E.CHF_STEPS[M.step], w = tempoWords(M, M.moveMs, 'chord time');
  const head = M.unlock != null ? `Step ${M.unlock + 1} is open: ${esc(E.CHF_STEPS[M.unlock].t)}.${M.up !== M.bpm ? ` And ${M.bpm} → ${M.up} bpm here.` : ''}` : w.head;
  const WHY = { partial: 'not all keys', octave: 'wrong octave', bass: 'not root position', extra: 'an extra key', wrong: 'another chord', late: 'too late' };
  const slow = M.slow.slice(0, 6).map((x) => row(esc(x.move), `${x.ok} of ${x.n}${x.ok < x.n ? ': ' + (WHY[x.whys[0]] || 'missed') : ''}`, x.ok < x.n ? '<span class="chip acc">missed</span>' : `<span class="meta num">${x.med ? fmt(x.med) : '—'}</span>`)).join('');
  const last = M.step === E.CHF_STEPS.length - 1, opens = M.unlock == null && M.step === M.open - 1 && !last ? (M.step + 1 === E.CHF_STEPS.length - 1 ? ` Step ${M.step + 2} opens after a round with at most ${E.CHF.SLIP} miss at ${E.CHF.GOAL} bpm, once G7, Dm or Em is Practiced in Steps.` : ` Step ${M.step + 2} opens after a round with at most ${E.CHF.SLIP} miss at ${E.CHF.GOAL} bpm or faster.`) : '';
  const pri = M.unlock != null ? `<button class="btn pri" data-act="cf-start" data-v="${M.unlock}">Step ${M.unlock + 1}</button><button class="btn" data-act="cf-start" data-v="${M.step}">Stay on step ${M.step + 1}</button>` : `<button class="btn pri" data-act="cf-start" data-v="${M.step}">Another round · ${M.up} bpm</button>`;
  return top('Round done', '<button class="btn sq" data-act="cf-back" aria-label="Back">‹</button>', '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="banner ${M.unlock != null ? 'pos' : w.cls}" style="margin:0"><div class="g"><b>${head}</b>${opens}</div></div>
   <div class="blk"><p class="cap">Chords by feel · step ${M.step + 1} · ${esc(s.t)}</p><div class="k3"><div><div class="kpi num">${M.hits}/${M.rounds}</div><div class="meta">landed</div></div><div><div class="kpi num">${M.med ? fmt(M.med) : '—'}</div><div class="meta">median</div></div><div><div class="kpi num">${M.octs}</div><div class="meta">wrong octave</div></div></div></div>
   <div class="blk"><p class="cap">Why the tempo ${w.cap}</p>${beatShare(M.moveMs, M.med, 'chord time (2 beats)')}<p class="why">${w.why}</p></div>
  </div><div class="grid">
   <div class="blk flush"><p class="cap" style="padding-top:10px">Changes · missed first, then slowest</p>${slow || '<div class="empty">No changes.</div>'}</div>
   <div class="blk"><p class="cap">Counts toward</p>${row(esc(CHF_SKILL[M.step]), `Practiced: a round with at most ${E.CHF.SLIP} miss at ${E.CHF.PRACTICED} bpm`, `<span class="meta num">${Math.min(Math.max(M.bpm, M.up), E.CHF.PRACTICED)} of ${E.CHF.PRACTICED} bpm</span>`)}</div>
   <div class="btns eq"><button class="btn" data-act="cf-back">Steps</button>${pri}</div>
  </div></div></div>`;
}
