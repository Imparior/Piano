// Screens of the Rhythm and Keyboard drills (redesign stage 5, mockup W1-F approved 2026-12-10): Rhythm patterns, Shifts,
// Read notes answered on the piano, the Notes one-minute check. Pure string builders, like views.js; app.js paints live parts.
import * as E from './engine/index.js';
import { chip, fmt } from './views.js';
import { beats, dframe, dkb, psec, pnum, tempoStep } from './drillframe.js';
import { accAt, glyphAt } from './glyphs.js';
import { endView, endRows, endText } from './endview.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const row = (t, m, right) => `<div class="row"><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</div>`;
// seg with labels as markup (the NEW mark); values are plain
export const segH = (path, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<button aria-pressed="${String(v) === String(cur)}" data-act="cfg" data-p="${path}" data-v="${esc(v)}">${l}</button>`).join('')}</div>`;
export const NW = '<span class="nw">NEW</span>';
export const LOCK = '<svg class="lock-i" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const handTag = (h) => `<div class="hnd hand">${h === 'r' ? 'Right hand' : h === 'l' ? 'Left hand' : 'Both hands'}</div>`;
const stepT = (i, t) => `step ${i + 1}, ${esc(t).replace(/(^|· )([RLBG])(?=[a-z])/g, (m, a, b) => a + b.toLowerCase()).replace(/ · /g, ', ')}`;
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
  if (['ten', 'five', 'jump'].includes(M.why) && M.up === M.bpm) return { head: `${ms}: ${M.bpm} bpm is the fastest here.`, why: `${on}: fast enough to go faster, but ${M.bpm} bpm is the top tempo.`, cap, cls: '' }; // never "120 → 120 bpm, so +10"
  return { head, why, cap, cls: M.up > M.bpm ? 'pos' : M.up < M.bpm ? 'neg' : '' };
}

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
// list = patterns with { st: pass|now|open|lock, best, why, note }; sel = index; bpm = tempo of the selected pattern.
// The setups of the Drills list (drillsview.js) return { text, start, note, body }.
export function vRhySetup(S, cfg, list, sel, bpm) {
  const drop = cfg.rhythm.drop !== 'steady', src = cfg.rhythm.src, p = list[sel];
  const rows = list.map((x, i) => {
    const st = x.st, r = st === 'lock' ? esc(x.why) : st === 'pass' ? `pass · ${x.best} bpm` : esc(x.note || 'not tried');
    return `<button class="lstep ${st === 'pass' ? 'done' : st === 'now' ? 'now' : st === 'lock' ? 'lock' : ''}${i === sel ? ' sel' : ''}" data-act="rp-pat" data-v="${i}"><span class="lnum">${st === 'pass' ? '✓' : i + 1}</span><span class="g"><span class="t">${esc(x.name)}</span><span class="pm">${miniSvg(x)}</span><div class="meta">${x.where ? esc(x.where) + ' · ' : x.sig + '/4 · '}${r}</div></span>${st === 'lock' ? '<span class="r">' + LOCK + '</span>' : ''}</button>`;
  }).join('');
  const settings = `<div class="blk flush"><p class="cap">Settings</p>
    ${row('Metronome', drop ? 'Bars 3 and 4 have no click and no moving line: keep the tempo yourself' : 'Clicks in every bar', segH('rhythm.drop', [['steady', 'Steady'], ['drop', 'Drops out']], drop ? 'drop' : 'steady'))}
    ${row('Key', 'Play any one key, any hand. Only the timing counts here', '<span class="meta">Any key</span>')}
    ${p ? row('Tempo', 'Quarter note = 1 beat', `<div class="btns" style="flex-wrap:nowrap;align-items:center"><button class="btn sq" data-act="rp-bpm" data-v="-5" aria-label="Slower">−</button><span class="num" style="min-width:64px;text-align:center;font-weight:600">${bpm} bpm</span><button class="btn sq" data-act="rp-bpm" data-v="5" aria-label="Faster">+</button></div>`) : ''}
  </div>`;
  const pats = `<div class="blk flush plist"><p class="cap">${src === 'piece' ? 'Patterns · Shchedryk · 3/4' : src === 'random' ? 'Patterns · random' : 'Patterns · basics'}</p>${list.length ? `<div class="lad">${rows}</div>` : '<div class="empty">Pass one of the Basic patterns first: random bars use only what you have passed.</div>'}
    ${src === 'random' ? (list.length ? '<div class="btns" style="margin:8px 0"><button class="btn" data-act="rp-new">New pattern</button></div>' : '') : '<p class="meta">Two different patterns passed in a row make the rhythm skill Practiced.</p>'}</div>`;
  const look = p ? `<div class="blk"><p class="cap">${esc(p.name)} · ${p.sig}/4</p>
    <div class="pbig rbars" style="grid-template-columns:repeat(${p.bars.length},1fr)">${p.bars.map((b) => `<div class="rbar">${barSvg(b, p.sig)}</div>`).join('')}</div>
    <p class="meta">${bpm} bpm · ${E.PAT.RUN_BARS} bars${drop ? ' · no click in bars 3 and 4' : ''}. Count out loud with the numbers under the notes. The click starts at Start. Come in on beat 1 of any bar: your first note sets bar 1 on the nearest click.</p>
    <p class="meta"><b style="color:var(--ink)">Pass:</b> every note played, at most 1 extra, at least 85 % on the beat. Two passes: tempo +10 %.</p>
    ${p.st === 'lock' ? `<p class="meta">${LOCK} ${esc(p.why)}. You can still try it.</p>` : ''}</div>` : '';
  return { text: SRC_META[src] + '. Play them on one key, on the beat.', start: p ? '<button class="btn pri" data-act="rp-start">Start</button><button class="btn" data-act="rp-listen">Listen</button>' : '', body: look + pats + settings };
}
export function vRhy(S) {
  const D = S.rr, p = D.p;
  return dframe({
    close: 'data-act="rp-close"', why: true, title: 'Play the rhythm', goal: `${esc(p.name)} · ${p.sig}/4 · any one key · <span class="num" id="rcount"></span>`, chip: `<span class="chip acc num bpm">${D.bpm} bpm</span>`, barId: 'rprog',
    stage: `<div class="rrun"><div class="rhead"><span class="mstate" id="mst"></span></div>
   <div class="rbars" id="rbars"></div>
   <div class="rbeats" id="rbeats">${Array.from({ length: p.sig }, () => '<i></i>').join('')}</div>
   <div class="rlg"><span><i style="background:var(--pos)"></i>on the beat</span><span><i style="background:var(--warn)"></i>early, late or short</span><span><i style="background:var(--neg)"></i>missed or extra</span><span><i style="background:var(--ink);width:3px"></i>your note</span></div>
   <div id="rpause"></div></div>
   <button class="tapbtn" id="tap">No piano? Tap here or press Space</button>`,
    line: '<div class="fl m" id="rfl">&nbsp;</div>',
    left: '<button class="btn" data-act="rp-pause" id="pauseBtn">Pause</button>',
    plate: psec('This try', pnum('rk1', 'On the beat') + pnum('rk2', 'Lengths held')) + psec(D.quiet.length ? 'Why bars 3 and 4 are quiet' : 'Metronome', `<p class="meta">${D.quiet.length ? 'The click and the moving line stop for two bars. When the click comes back, the app checks how far your tempo drifted.' : 'Metronome is Steady: every bar clicks.'}</p>`),
  });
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
  return D.paused ? `<div class="pausebg"><div class="h2">Stopped</div><div class="meta">${D.J ? 'The try was stopped before its end: it is stored as not finished.' : 'Nothing was played yet.'}</div><div class="btns"><button class="btn" data-act="rp-close">Close</button><button class="btn pri" data-act="rp-again">Start again</button></div></div>` : '';
}
export function vRhyDone(S) {
  const M = S.rpSum, sc = M.sc, r = M.r, bpm = M.bpm;
  const tw = { steady: ['pos', 'steady'], rushing: ['warn', 'rushing'], dragging: ['warn', 'dragging'] }[sc.tempo] || ['mut', '—'];
  const qFast = sc.qTempo != null && sc.qTempo > bpm * 1.04, qSlow = sc.qTempo != null && sc.qTempo < bpm * 0.96;
  let head;
  if (r.practiced) head = `<b>Pass. Two different patterns in a row: ${esc(E.TAG_SKILL[r.practiced] || r.practiced)} is Practiced.</b> Next time it is checked cold, on another day.`;
  else if (r.pass && r.second) head = `<b>Second pass at ${bpm} bpm: next try is ${r.up} bpm.</b>`;
  else if (r.pass) head = `<b>Pass${sc.missed ? ' with 1 missed note' : ''}.</b> One more pass at ${bpm} bpm and the tempo goes up 10 %.`;
  else head = `<b>Not yet.</b> ${M.complete === false ? 'Stopped before the end. ' : ''}${E.patWhy(sc)}.${M.drop && qFast ? ' Without the click you sped up.' : M.drop && qSlow ? ' Without the click you slowed down.' : ''}`;
  const strip = `<div class="rstrip" style="grid-template-columns:repeat(${sc.per.length},1fr)">${sc.per.map((b, i) => { const f = b.n ? b.on / b.n : 0; const c = f >= 0.85 ? 'var(--pos)' : f >= 0.6 ? 'var(--warn)' : 'var(--neg)'; return `<div class="${b.q ? 'q' : ''}" style="background:${c}">${i + 1}</div>`; }).join('')}</div><div class="rlg">${M.drop ? '<span><i style="box-shadow:inset 0 0 0 1.5px var(--warn)"></i>no click</span>' : ''}<span>colour = share on the beat in that bar</span></div>`;
  const held = E.tempoHeld(sc.qTempo, bpm);
  const q = M.drop ? `${row('Without the click · bars 3–4', sc.qTempo == null ? 'Too few notes there to tell the tempo' : qFast ? `You played at ${sc.qTempo} bpm instead of ${bpm}` : qSlow ? `You slowed to ${sc.qTempo} bpm` : `You kept ${sc.qTempo} bpm`, sc.qTempo == null ? '' : `<span class="chip ${held ? '' : 'acc'}">${held ? 'held' : (sc.qTempo > bpm ? '+' : '') + Math.round(((sc.qTempo - bpm) / bpm) * 100) + ' %'}</span>`)}${row('When the click came back · bar 5', sc.backOff == null ? 'No note there' : Math.abs(sc.backOff) <= 0.15 ? 'You were on the beat' : `You were ${Math.abs(sc.backOff) >= 0.4 ? 'almost half a beat' : 'a little'} ${sc.backOff < 0 ? 'early' : 'late'}`, '')}` : '';
  const next = r.practiced ? 'Another pattern, or the same rhythm in your piece: Songs › Rhythm.' : r.pass ? (r.second ? `Next try is ${r.up} bpm. Or go on to the next pattern.` : 'Same pattern again: one more pass and the tempo goes up. Or the next pattern.') : `Same pattern, same tempo. Count out loud with the numbers under the notes${M.drop ? ', also in bars 3 and 4' : ''}.`;
  return endView({
    name: 'Basic patterns', sub: `${esc(M.p.name)}, ${bpm} bpm`, back: 'data-act="rp-back"', big: `${sc.onBeat} of ${sc.total}`, unit: 'on the beat', line: head,
    btns: `${r.pass && M.hasNext ? '<button class="btn pri" data-act="rp-nextpat">Next pattern</button>' : ''}<button class="btn${r.pass && M.hasNext ? '' : ' pri'}" data-act="rp-again">Again${r.up !== bpm ? ' · ' + r.up + ' bpm' : ''}</button>`,
    facts: [['Lengths held', `${sc.lengthsHeld} of ${sc.total}`], ['Tempo', tw[1]], ['Missed notes', sc.missed], ['Extra notes', sc.extra]],
    left: [['Next', endText(next)]],
    right: [['Bar by bar', strip], q && ['Without the click', q], ['What passes', endText(`At most ${E.PAT.MAX_MISS} missed, at most 1 extra, 85 % on the beat.`)]],
  });
}

/* ================= Shifts ================= */
export function vShiftSetup(S, data) {
  const lad = E.shiftLadder(data.shift), sel = Math.max(0, Math.min(S.shiftSel == null ? lad.open - 1 : S.shiftSel, lad.open - 1)), s = E.SHIFT_STEPS[sel], bpm = E.shiftStep(lad, sel).bpm;
  const steps = `<div class="blk flush"><p class="cap">Steps</p>${ladderHtml(E.SHIFT_STEPS, lad.open, sel, 'sh-step', (i, st) => E.shiftStep(lad, i).bpm + (st === 'done' ? ' bpm' : ' bpm now'))}
    <p class="meta">The next step opens after a round with at most 1 miss at ${E.SHIFT.GOAL} bpm. Steps 3 to 5 are for the left hand and both hands: chords in the left hand need them.</p></div>`;
  const about = `<div class="blk"><p class="cap">Step ${sel + 1} of ${E.SHIFT_STEPS.length} · ${esc(s.t)}</p><p class="meta">${esc(s.text)}</p>
    <p class="meta">The screen shows where to go and what comes next. Look at the screen, not at your hand: move on the first beat, land on the second. ${s.key === 'bass' || s.key === 'roots' ? 'One key, the fifth finger.' : 'Both keys of the position must sound together; one key off means the hand landed wrong.'}</p>
    <p class="cap">Tempo after a round</p>${ruleHtml(E.moveMs(bpm), 'the move time', E.SHIFT.START)}</div>`;
  return { text: 'Move the whole hand without looking: land a position or a bass note on the beat.', start: `<button class="btn pri" data-act="sh-start" data-v="${sel}">Start</button>`, note: `${bpm} bpm · ${E.SHIFT.MOVES} moves`, body: steps + about };
}
export function vShift(S) {
  const D = S.sh;
  return dframe({
    close: 'data-act="sh-close"', why: true, title: 'Move there and land on the beat', goal: `<span id="pcount" class="num"></span> · ${stepT(D.step, E.SHIFT_STEPS[D.step].t)} · a move every ${fmt(E.moveMs(D.bpm))}<span class="num bpm"> · ${D.bpm} bpm</span>`,
    stage: '<div class="feel shift" id="feel"></div>',
    left: '<button class="btn" data-act="sh-pause" id="pauseBtn">Pause</button>' + tempoStep('sh-bpm', D.bpm),
    plate: psec('', pnum('sAcc2', 'Clean so far') + '<div class="stats"><span id="sAcc"></span><span id="sMed"></span></div>') + psec('Moves', '<div id="alog"><div class="empty">Each move shows here with its time.</div></div>'),
  });
}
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
  if (D.st === 'count') return `<div class="hnd">Get ready</div><div class="fbig beat" id="ring"><div class="nname cnt">${D.count}</div></div>${beats()}<div class="shnext">&nbsp;</div><div class="fl m">First move on the next beat. Eyes on the screen.</div>`;
  const x = D.cur, nx = D.q[D.i], st = D.st, bad = st === 'bad' || st === 'late', c = st === 'ok' ? 'ok' : bad ? 'bad' : '';
  const one = x.kind === 'bass';
  const where = one ? `fifth finger · ${E.pitchName(x.keys[0])}` : x.kind === 'both' ? `left ${E.pitchName(x.root)} · thumb ${E.pitchName(x.thumb)} · pinky ${E.pitchName(x.pinky)}` : `thumb ${E.pitchName(x.thumb)} · pinky ${E.pitchName(x.pinky)}`;
  const fl = st === 'ok' ? `<div class="fl ok">Landed in ${fmt(D.ms)}</div>` : st === 'late' ? `<div class="fl bad">Too late · ${esc(x.title)}${one ? '' : ' position'} is here</div>` : st === 'bad' ? `<div class="fl bad">${esc(D.why)}</div>` : `<div class="fl m">${one ? 'Land the key' : x.kind === 'both' ? 'Land both hands' : 'Land thumb and pinky'}. Do not look at your hands.</div>`;
  const marks = {};
  if (bad) { for (const k of x.keys) marks[k] = 'tgt'; for (const k of D.pressed || []) marks[k] = x.keys.includes(k) ? 'ok' : 'bad'; }
  const lo = Math.min(...x.keys, ...(D.pressed || [])) - 2, kb = bad ? (() => { const a = Math.floor(lo / 12) * 12, b = Math.max(a + 23, Math.ceil((Math.max(...x.keys, ...(D.pressed || [])) + 1) / 12) * 12 - 1); return `<div class="reveal"><div class="kb">${kbSvg(a, b, marks, x.fingers)}</div></div>`; })() : '';
  let h = `${handTag(x.hand)}<div class="fbig" id="ring"><div style="text-align:center"><div class="pos ${c}" style="color:${c === 'ok' ? 'var(--pos)' : c === 'bad' ? 'var(--neg)' : ''}">${esc(x.title.replace(/\d/, ''))}${/\d/.test(x.title) ? `<sub>${x.title.match(/\d/)[0]}</sub>` : ''}</div>${one ? '' : '<div class="posw">position</div>'}<div class="meta" style="margin-top:6px">${where}</div></div></div>${beats(D.frac || 0, c)}${nx ? `<div class="shnext">Next: <b>${esc(nx.title)}</b>${nx.kind === 'bass' ? '' : ' position'}</div>` : '<div class="shnext">Last move</div>'}${fl}${kb}`;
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
  const slow = M.slow.slice(0, 5).map((x) => ({ t: x.move, s: `Landed ${x.ok} of ${x.n}${x.ok < x.n ? ': ' + (WHY[x.whys.find((y) => WHY[y])] || 'a wrong landing') : ''}`, ok: x.ok === x.n, res: (x.ok === x.n && x.slowest ? 'slowest, ' : '') + (x.med ? fmt(x.med) : '—') }));
  const pri = M.unlock != null ? `<button class="btn pri" data-act="sh-start" data-v="${M.unlock}">Step ${M.unlock + 1}</button><button class="btn" data-act="sh-start" data-v="${M.step}">Stay on step ${M.step + 1}</button>` : `<button class="btn pri" data-act="sh-start" data-v="${M.step}">Another round · ${M.up} bpm</button>`;
  return endView({
    name: 'Shifts', sub: `step ${M.step + 1}, ${esc(s.t).replace(' · ', ', ')}`, back: 'data-act="sh-back"', big: `${M.hits} of ${M.n}`, unit: 'landed',
    line: `<b>${head}</b>${M.unlock == null && M.step === M.open - 1 && M.step < E.SHIFT_STEPS.length - 1 ? ` Step ${M.step + 2} opens after a round with at most 1 miss at ${E.SHIFT.GOAL} bpm or faster.` : ''}`,
    btns: pri, facts: [['Median time of a move', M.med ? fmt(M.med) : '—'], ['One key off', M.off]],
    left: [[`Why the tempo ${w.cap}`, `${beatShare(M.moveMs, M.med, 'move')}<p class="why">A move gets 2 beats: ${fmt(M.moveMs)} at ${M.bpm} bpm. ${w.why}</p>`]],
    right: [['Missed first, then slowest', endRows(slow, 'No moves.')]],
  });
}

/* ================= Read notes on the piano ================= */
export function vReadPSetup(S, cfg, data) {
  const lad = E.readpLadder(data.readp), sel = Math.max(0, Math.min(S.readpSel == null ? lad.open - 1 : S.readpSel, lad.open - 1)), st = E.READP_STEPS[sel];
  const clefTxt = sel === 3 ? 'treble clef, the right hand' : cfg.read.clef === 'Bass' ? 'bass clef, F2–C4' : sel === 0 ? (cfg.read.clef === 'Treble' ? 'treble clef' : 'treble and bass clef') : 'treble clef, C4–G5';
  const steps = `<div class="blk flush"><p class="cap">Steps</p>${ladderHtml(E.READP_STEPS, lad.open, sel, 'rp2-step', (i, s) => { const x = E.readpStep(lad, i); return s === 'done' ? 'done' : x.n ? x.best + ' of 10 first try' : 'not tried'; })}<p class="meta">The next step opens after a round with 9 of 10 phrases right first try. Reading never blocks your pieces.</p></div>`;
  const about = `<div class="blk"><p class="cap">Step ${sel + 1} of ${E.READP_STEPS.length} · ${esc(st.t)}</p><p class="meta">${esc(st.text)} · ${clefTxt}</p>
    <p class="meta">${sel === 0 ? 'One note on the staff: play that key, exact octave.' : sel === 3 ? 'Two bars of a melody at a time, every different line once. Play the notes left to right; each one turns green.' : 'A phrase shows 2 to 4 notes. Play them left to right; each one turns green.'} A wrong key shows where you were and waits for the right one. No rhythm here and no clock: take the time to read.</p></div>`;
  const settings = `<div class="blk flush"><p class="cap">Settings</p>
    ${row('Clef', 'Auto starts with the treble clef and adds the bass clef as the notes settle in', segH('read.clef', E.READ_CLEFS.map((c) => [c, c]), cfg.read.clef))}
    ${row('Round', 'Phrases per round', segH('read.plen', [[10, '10'], [20, '20']], cfg.read.plen))}</div>`;
  return { text: 'Play what you see on the piano. Exact octave. This is what counts for reading.', start: `<button class="btn pri" data-act="rp2-start" data-v="${sel}">Start</button>`, note: `${cfg.read.plen} phrases`, body: steps + about + settings };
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
  if (clef === 'treble') o.push(glyphAt('gClef', 17, 55, 'clef'));
  else o.push(glyphAt('fClef', 17, 95, 'clef'));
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
    if (acc) o.push(accAt(acc, x - 9, y(st)));
    o.push(`<ellipse class="nh ${i < k ? 'done' : ''}" cx="${x}" cy="${y(st)}" rx="7.2" ry="5.2" transform="rotate(-20 ${x} ${y(st)})"/>`);
    if (i === k) o.push(`<path class="car" d="M${x - 5} ${cy} L${x + 5} ${cy} L${x} ${cy - 6} Z"/>`);
    if (i === k && wrong != null) { // the key he pressed, with its sign: in the same column, left of the note when it stands right there
      const wn = E.noteName(wrong, /♭/.test(name) ? 'flat' : 'sharp'), ws = stOf(wrong, wn), wx = Math.abs(ws - st) > 1 ? x : x - (acc ? 27 : 16), wa = /♯/.test(wn) ? '♯' : /♭/.test(wn) ? '♭' : '';
      o.push(ledg(wx, ws) + `<ellipse class="nh wr" cx="${wx}" cy="${y(ws)}" rx="6.6" ry="4.8" transform="rotate(-20 ${wx} ${y(ws)})"/>${wa ? accAt(wa, wx - (wx === x && acc && Math.abs(ws - st) < 5 ? 20 : 9), y(ws), 'acc wr') : ''}`);
    }
    if (showNames || i < k) o.push(`<text class="nl" x="${x}" y="${ty}" style="fill:${i < k ? 'var(--pos)' : 'var(--acc)'}">${esc(name)}</text>`);
    if (barAt.includes(i) && i < n - 1) o.push(`<line class="bl" x1="${x + gap / 2}" x2="${x + gap / 2}" y1="${t0}" y2="${t1}"/>`);
  });
  return o.join('') + '</svg>';
}
export function vReadP(S) {
  return dframe({
    close: 'data-act="rp2-close"', why: true, title: 'Play the notes, left to right', goal: '<span id="pcount" class="num"></span> · exact octave · first try counts', chip: chip(S.midi),
    stage: '<div class="blk"><div class="prompt"><div class="k" id="rk"></div><div id="rstaff"></div><div class="s" id="rs"></div></div></div>',
    line: '<div class="fb" id="rf">&nbsp;</div>', kb: dkb(),
    left: '<button class="btn ghost" data-act="rp2-show" id="rshow">Don\'t know</button>', right: '<button class="btn pri" data-act="rp2-next" id="rnext" hidden>Next phrase</button>',
    plate: psec('', '<div class="frow"><span class="g">Right first try<small id="sAccL">phrases right first try</small></span><span class="kpi num" id="sAcc2">—</span></div>' + pnum('sMed2', 'Median per note'))
      + psec('', '<p class="cap" id="alogCap">Phrases</p><div id="alog"></div>'),
  });
}
export const readpLog = (res) => logRows(res.map((r) => [r.title, r.first, r.skipped ? 0 : r.ms]));
export function vReadPDone(S) {
  const M = S.rpdSum, st = E.READP_STEPS[M.step], unit = M.step === 0 ? 'notes' : 'phrases';
  const head = M.unlock != null ? `<b>Step ${M.unlock + 1} is open: ${esc(E.READP_STEPS[M.unlock].t)}.</b>`
    : M.step === M.open - 1 && M.step < E.READP_STEPS.length - 1 ? `Step ${M.step + 2} (${esc(E.READP_STEPS[M.step + 1].t.toLowerCase())}) opens at 9 of 10.` : '';
  const mix = M.mix.slice(0, 4).map((x) => ({ t: `${E.noteName(x.m, 'flat')} played as ${E.noteName(x.as, 'flat')}`, ok: false, res: x.n > 1 ? x.n + ' times' : '' })).concat(M.slow.slice(0, 2).map((x) => ({ t: x.name, s: 'slow', ok: true, res: fmt(x.ms) })));
  const top1 = M.mix[0];
  const why = top1 && E.stageOf(top1.m) >= 0 ? `${esc(E.noteName(top1.m, 'flat'))} sits on ${esc(E.whereText(top1.m))}.${top1.n > 1 ? ' ' + (top1.n === 2 ? 'Twice' : top1.n + ' times') + ' you played' : ' You played'} ${esc(E.noteName(top1.as, 'flat'))}${E.isWhite(top1.as) && E.stageOf(top1.as) >= 0 ? ', on ' + esc(E.whereText(top1.as, E.clefOf(top1.m))) : ''}.` : '';
  return endView({
    name: 'Phrases on the piano', sub: esc(st.t.toLowerCase()), back: 'data-act="rp2-back"', big: `${M.first} of ${M.n}`, unit: `${unit} right first try`, line: head,
    btns: `<button class="btn pri" data-act="rp2-start" data-v="${M.unlock != null ? M.unlock : M.step}">${M.unlock != null ? 'Step ' + (M.unlock + 1) : 'Another round'}</button>${M.again ? '<button class="btn" data-act="rp2-again">Practice these now</button>' : ''}`,
    facts: [['Notes played', M.notes], ['Median time of a note', M.med ? fmt(M.med) : '—']],
    right: [['Mixed up', endRows(mix, 'Nothing mixed up.') + (why && M.mix.length ? endText(why) : '')],
      ['Counts toward', endRows([M.step === 0 ? { t: 'Landmarks on the staff', s: 'Middle C, treble G and bass F, played from the staff' } : { t: 'Staff reading, phrases', s: 'Practiced at 5 of 6 phrases right first try', res: `${M.first} of ${M.n}` }, { t: 'Note names', s: 'A right key is a right name too: every note played first try also goes to the note stats' }])]],
  });
}

/* ================= Notes Classic · one-minute check ================= */
export function checkCard(cfg, data) {
  const nz = cfg.notes.zone === 'new', sp = { near: 'C3–B5', wide: 'C2–B6', full: 'all 88 keys' }[cfg.notes.span] || 'C2–B6';
  const exact = nz || cfg.notes.octave === 'Exact';
  const mid = [];
  for (let m = 48; m < 84; m++) if (E.isWhite(m)) { const s = data.items['pitch:' + m]; if (s && s.ind && s.ind.n) mid.push(s.ind); }
  const n = mid.reduce((a, s) => a + s.n, 0), f = mid.reduce((a, s) => a + s.first, 0);
  const settled = nz && n >= 10 ? `Your white keys in octaves 3 to 5: ${Math.round((f / n) * 10)} of 10 first try, so the check looks where you are less sure.` : 'As many notes as fit in one minute. A wrong key shows the right one and the next note comes.';
  return { text: 'Only the first try counts. No Hint, no Listen; Skip if you don\'t know. The same key never comes twice in a row.', start: '<button class="btn pri" data-act="ck-start">Start</button>', note: '1 minute', body: `<div class="blk"><p class="cap">${nz ? 'Black keys, octaves 2 and 6' : exact ? 'All keys, ' + sp : 'Every note name, any octave'}</p><p class="meta">${settled}</p></div>` };
}
export function vCheck(S) {
  return dframe({
    close: 'data-act="ck-close"', title: 'Play as many keys as you can', goal: 'One minute · only the first try counts', chip: '<span class="clock" id="ckclock">1:00</span>' + chip(S.midi),
    stage: '<div class="blk"><div class="prompt"><div class="k" id="tk"></div><div class="big" id="tt"></div><div class="s" id="ts"></div></div></div>',
    line: '<div class="fb" id="tf">&nbsp;</div>', kb: dkb(),
    right: '<button class="btn" data-act="ck-skip" id="ckskip">Skip</button>',
    plate: psec('', pnum('sAcc2', 'First try') + '<div class="stats"><span id="sAcc"></span><span id="sMed"></span></div>') + psec('Answers', '<div id="alog"></div>'),
  });
}
export const checkLog = (res) => logRows(res.map((r) => [r.title, r.skipped ? null : r.ok, r.ok ? r.ms : 0]));
export function vCheckDone(S) {
  const M = S.ckSum;
  const zones = M.zones.map((z) => row(esc(z.title), z.mix ? esc(z.mix) : '', `<span class="meta num">${z.ok} of ${z.n}${z.med ? ' · ' + fmt(z.med) : ''}</span>`)).join('');
  const weak = M.zones.filter((z) => z.n && z.ok / z.n < 0.9), fine = M.zones.filter((z) => z.n >= 3 && z.ok === z.n);
  const verdict = M.zones.length > 1 ? (weak.length ? ` ${weak.map((z) => z.title).join(', ')} need${weak.length === 1 ? 's' : ''} more time${fine.length ? '; ' + fine.map((z) => z.title.toLowerCase()).join(', ') + ' ' + (fine.length === 1 ? 'is' : 'are') + ' fine' : ''}.` : ' Every zone was right first try.') : '';
  return endView({
    name: 'One-minute check', sub: M.nz ? 'new zones' : 'all notes', back: 'data-act="ck-back"', big: `${M.ok} of ${M.n}`, unit: 'right first try',
    line: `<b>${M.n} note${M.n === 1 ? '' : 's'} in a minute.</b>${verdict}`,
    btns: '<button class="btn pri" data-act="ck-start">Check again</button>',
    facts: [['Median time of a note', M.med ? fmt(M.med) : '—'], ['Skipped', M.skipped]],
    left: [['What happens next', endText(`Every answer went to the note stats as a first try on your own. Zones under 9 of 10 come up more often in Notes rounds${M.nz ? ', and black keys come up in By feel with Keys: All' : ''}. Do the check again on another day to see what stays.`)]],
    right: [['By zone', zones ? `<div class="zones">${zones}</div>` : endText('No notes answered.')]],
  });
}

/* ================= Moves and Groups of four (0.24.0): Notes › By feel › Task Moves ================= */
// Skill map rows of the Chords by feel steps (skills.js ha.feel.*)
export const CHF_SKILL = ['C F G Am by feel, left hand', 'Chords by feel, right hand', 'Chords by feel, left hand over two octaves', 'G7, Dm and Em by feel'];
export const MOVE_SKILL = ['Moves: a step from the last key', 'Moves: steps and skips', 'Moves up to a fifth, both hands (with step 4)', 'Moves up to a fifth, both hands (with step 3)', 'Groups of four notes by name'];
export function vMovesSetup(S, data) {
  const lad = E.moveLadder(data.feel), sel = Math.max(0, Math.min(S.moveSel == null ? lad.open - 1 : S.moveSel, lad.open - 1)), s = E.MOVE_STEPS[sel], bpm = E.moveStep(lad, sel, data.feel).bpm, beat = 60000 / bpm, grp = !!s.group;
  const steps = `<div class="blk flush"><p class="cap">Steps</p>${ladderHtml(E.MOVE_STEPS, lad.open, sel, 'mv-step', (i, st) => E.moveStep(lad, i, data.feel).bpm + (st === 'done' ? ' bpm' : ' bpm now'))}
    <p class="meta">A step opens after a round with at most ${E.MOVE.SLIP} miss at ${E.MOVE.GOAL} bpm. Each step keeps the moves of the steps before it, so a round never goes back and forth between two keys. White keys only.</p></div>`;
  const about = `<div class="blk"><p class="cap">Step ${sel + 1} of ${E.MOVE_STEPS.length} · ${esc(s.t)}</p><p class="meta">${esc(s.text)}</p>
    <p class="meta">${grp ? 'The screen shows four names. Play them one per beat, then the next four come. A wrong key ends the group; it comes back later in the round.' : 'The screen shows the next note and how far it is from the one you just played: <b>↑ step</b>, <b>↓ third</b>. Feel the distance, do not look for the key.'}</p>
    <p class="cap">Tempo after a round · same as By feel</p>${ruleHtml(beat)}
    <p class="meta">${lad.steps[sel] && lad.steps[sel].n ? '' : sel ? 'A step you never played starts 20 below the step before it. ' : 'Starts 20 below your By feel tempo on step 1. '}Counts for the skill <b>${esc(MOVE_SKILL[sel])}</b>: a round with at most ${E.MOVE.SLIP} miss at ${E.MOVE.PRACTICED} bpm.</p></div>`;
  return { text: 'Each note is a step, a skip or a jump from the note before. Your hand travels, the eyes stay on the screen.', start: `<button class="btn pri" data-act="mv-start" data-v="${sel}">Start</button>`, note: `${bpm} bpm · ${grp ? E.MOVE.GROUPS * E.MOVE.GROUP : E.MOVE.ROUND} notes`, body: steps + about };
}
export function vMoves(S) {
  const D = S.mv;
  return dframe({
    close: 'data-act="mv-close"', why: true, title: D.grp ? 'Play four notes, one a beat' : 'Play each note on the beat', goal: `<span id="pcount" class="num"></span> · ${stepT(D.step, E.MOVE_STEPS[D.step].t)}<span class="num bpm"> · ${D.bpm} bpm</span>`,
    stage: '<div class="feel" id="feel"></div>',
    left: '<button class="btn" data-act="mv-pause" id="pauseBtn">Pause</button>' + tempoStep('mv-bpm', D.bpm),
    plate: psec('', pnum('sAcc2', D.grp ? 'Groups clean' : 'Clean so far') + pnum('sFast', 'Notes under 1 s') + `<div class="stats"><span id="sAcc"></span><span class="num">beat ${fmt(60000 / D.bpm)}</span><span id="sMed"></span></div>`)
      + psec(D.grp ? 'Groups' : 'Moves', `<div id="alog"><div class="empty">Each ${D.grp ? 'group' : 'move'} shows here with its time.</div></div>`),
  });
}
const pn = (m) => esc(E.pitchName(m));
const pnSub = (m) => { const t = E.pitchName(m); return `${esc(t.replace(/-?\d+$/, ''))}<sub>${t.match(/-?\d+$/)[0]}</sub>`; };
// small keyboard over the step's range (whole octaves), marks { midi: tgt|bad|ok }
function moveKb(step, marks) {
  const s = E.MOVE_STEPS[step], lo = Math.floor(s.lo / 12) * 12;
  return `<div class="reveal"><div class="kb">${kbSvg(lo, Math.max(s.hi, lo + 11), marks)}</div></div>`;
}
export function movesCard(D, arrows = true) {
  const s = E.MOVE_STEPS[D.step];
  let h;
  if (D.st === 'count') h = `<div class="hnd">Get ready</div><div class="fbig beat" id="ring"><div class="nname cnt">${D.count}</div></div>${beats()}<div class="shnext">${esc(s.text.split(' · ').pop())}</div><div class="fl m">${D.grp ? 'First group' : 'First note'} on the next beat. Eyes on the screen.</div>`;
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
    h = `${handTag(s.hand)}<div class="grp4">${cells}</div><div class="bdots">${dots}</div>${fl}${bad ? moveKb(D.step, marks) : ''}`;
  } else {
    const x = D.cur, st = D.st, bad = st === 'bad' || st === 'late', c = st === 'ok' ? 'ok' : bad ? 'bad' : '';
    const again = bad && (D.res || []).filter((r) => !r.ok && r.m === x.m).length >= 2; // keyboard only for a note missed twice
    const say = x.mv ? E.moveSay(x.mv) + ' from ' + pn(x.from) : 'the first note';
    const fl = st === 'ok' ? `<div class="fl ok">${fmt(D.ms)}${D.ms < E.MOVE.UNDER ? ' · under 1 s' : D.ms > E.MOVE.FAST ? ' · slow' : ''}</div>`
      : st === 'late' ? `<div class="fl bad">Too late · ${pn(x.m)} is ${say}</div>`
        : st === 'bad' ? `<div class="fl bad">You played ${pn(D.wrong)} · ${pn(x.m)} is ${say}</div>`
          : '<div class="fl m">Do not look at your hands.</div>';
    const marks = { [x.m]: 'tgt' }; if (D.wrong != null) marks[D.wrong] = 'bad';
    const chip = x.mv ? `<div><span class="ichip${bad ? ' dim' : ''}">${E.moveWord(x.mv)}</span> <span class="from">from <b>${pn(x.from)}</b></span></div>` : '<div><span class="ichip dim">start</span> <span class="from">then each note moves from the one before</span></div>';
    h = `${handTag(s.hand)}<div class="fbig" id="ring"><div class="nname ${c}">${pnSub(x.m)}</div></div>${chip}${beats(D.frac || 0, c)}<div class="shnext">${D.nx ? `Next: <b>${pn(D.nx.m)}</b>` : 'Last note'}</div>${fl}${again ? moveKb(D.step, marks) : ''}`;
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
    ? endRows(M.missed.slice(0, 6).map((r) => ({ t: r.notes.map(E.pitchName).join(' '), s: r.late ? `Too late on note ${r.k + 1}` : `Note ${r.k + 1}: ${E.pitchName(r.wrong)} instead of ${E.pitchName(r.notes[r.k])}`, ok: false })), 'Every group was clean.')
    : endRows(M.groups.slice(0, 8).map((x) => ({ t: UP(x.mv), s: `${x.ok} of ${x.n}${x.ok < x.n ? ': ' + x.miss.slice(0, 2).map((r) => E.pitchName(r.from) + ' → ' + E.pitchName(r.m) + (r.late ? ' late' : r.wrong != null ? ' (' + E.pitchName(r.wrong) + ')' : '')).join(', ') : ''}`, ok: x.ok === x.n, res: x.med ? fmt(x.med) : '—' })), 'No moves.');
  const pri = M.unlock != null ? `<button class="btn pri" data-act="mv-start" data-v="${M.unlock}">Step ${M.unlock + 1}</button><button class="btn" data-act="mv-start" data-v="${M.step}">Stay on step ${M.step + 1}</button>` : `<button class="btn pri" data-act="mv-start" data-v="${M.step}">Another round · ${M.up} bpm</button>`;
  return endView({
    name: 'Moves', sub: `step ${M.step + 1}, ${esc(s.t).replace(' · ', ', ')}`, back: 'data-act="mv-back"', big: `${M.okAll} of ${M.rounds}`, unit: M.grp ? 'groups clean' : 'clean', line: `<b>${head}</b>${opens}`, btns: pri,
    facts: [[`Median time${M.grp ? ' of a note' : ''}`, M.med ? fmt(M.med) : '—'], ['Under 1 s', M.fast]],
    left: [[`Why the tempo ${w.cap}`, `${beatShare(beat, M.med)}<p class="why">${w.why}</p>`]],
    right: [[M.grp ? 'Missed groups' : 'Missed first, then slowest', list], ['Counts toward', endRows([{ t: MOVE_SKILL[M.step], s: `Practiced: a round with at most ${E.MOVE.SLIP} miss at ${E.MOVE.PRACTICED} bpm`, res: `${Math.min(Math.max(M.bpm, M.up), E.MOVE.PRACTICED)} of ${E.MOVE.PRACTICED} bpm` }])]],
  });
}

/* ================= Chords by feel (0.24.0): Practice › Chords › By feel ================= */
export function chfSetup(S, data) {
  const O = E.chfOpen(data);
  const text = 'Any chord you know, by name only, no keys on the screen.';
  if (!O.open) {
    const st = (now) => (now >= 5 ? ['Practiced', 'ready'] : now >= 3 ? ['Step ' + now + ' · ' + (now === 3 ? 'by name' : 'mixed'), 'step ' + now] : ['Step ' + now + (now === 2 ? ' · shape and fingers' : now === 1 ? ' · tones' : ''), 'step ' + now]);
    const first = O.all.find((c) => c.now < 5);
    return { text, start: first ? `<button class="btn pri" data-act="cf-steps" data-v="${esc(first.id)}">Chord steps · ${esc(first.id)}</button>` : '', body: `<div class="blk flush"><p class="cap">Opens when ${E.CHF.NEED} chords are Practiced</p><p class="meta">By feel asks only chords you already play by name without help. A chord joins when it passes step 4 in Chord steps.</p>
      ${O.all.map((c) => { const [t, tag] = st(c.now); return row(esc(c.id), t, `<span class="meta">${tag}</span>`); }).join('')}</div>` };
  }
  const lad = E.chfLadder(data), sel = Math.max(0, Math.min(S.chfSel == null ? lad.open - 1 : S.chfSel, lad.open - 1)), s = E.CHF_STEPS[sel], cur = E.chfStep(lad, sel, data), chords = E.chfChords(data, sel) || [];
  const later = E.H_CHORDS.map((c) => c.id).filter((id) => !chords.includes(id) && (sel === 3 || E.H_BASICS.includes(id)));
  const steps = `<div class="blk flush"><p class="cap">Steps</p>${ladderHtml(E.CHF_STEPS, lad.open, sel, 'cf-step', (i, st) => E.chfStep(lad, i, data).bpm + (st === 'done' ? ' bpm' : ' bpm now'))}
    <p class="meta">A step opens after a round with at most ${E.CHF.SLIP} miss at ${E.CHF.GOAL} bpm. Root position only, lead-sheet names.</p></div>`;
  const about = `<div class="blk"><p class="cap">Step ${sel + 1} of ${E.CHF_STEPS.length} · ${esc(s.t)}</p><p class="meta">${esc(s.text)}</p>
    <p class="meta">The screen shows the chord name and the next one. Move on the first beat, land all keys together on the second. Every change between your chords comes up in a round; never the same chord twice in a row.</p>
    <p class="cap">Your chords</p><div class="chips">${chords.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}${later.map((c) => `<span class="chip" style="opacity:.5">${esc(c)} · not Practiced yet</span>`).join('')}</div>
    <p class="cap">Tempo after a round · same as Shifts</p>${ruleHtml(E.chordMs(cur.bpm), 'the chord time', E.CHF.MIN)}
    <p class="meta">${lad.steps[sel] && lad.steps[sel].n ? '' : sel ? 'A step you never played starts 20 below the step before it. ' : `Starts at ${cur.bpm}: your Changes tempo minus 20, at least ${E.CHF.START}. `}Counts for the skill <b>${esc(CHF_SKILL[sel])}</b>: a round with at most ${E.CHF.SLIP} miss at ${E.CHF.PRACTICED} bpm.</p></div>`;
  return { text, start: `<button class="btn pri" data-act="cf-start" data-v="${sel}">Start</button>`, note: `${cur.bpm} bpm · ${Math.max(E.CHF.ROUND, Math.min(E.CHF.ROUND_MAX, chords.length * (chords.length - 1) + 1))} chords`, body: steps + about };
}
export function vChf(S) {
  const D = S.cf;
  return dframe({
    close: 'data-act="cf-close"', why: true, title: 'Play each chord on the beat', goal: `<span id="pcount" class="num"></span> · ${stepT(D.step, E.CHF_STEPS[D.step].t)} · a chord every ${fmt(E.chordMs(D.bpm))}<span class="num bpm"> · ${D.bpm} bpm</span>`,
    stage: '<div class="feel shift" id="feel"></div>',
    left: '<button class="btn" data-act="cf-pause" id="pauseBtn">Pause</button>' + tempoStep('cf-bpm', D.bpm),
    plate: psec('', pnum('sAcc2', 'Landed') + '<div class="stats"><span id="sAcc"></span><span id="sMed"></span></div>') + psec('Changes', '<div id="alog"><div class="empty">Each chord shows here with its time.</div></div>'),
  });
}
export function chfCard(D) {
  if (D.st === 'count') return `<div class="hnd">Get ready</div><div class="fbig beat" id="ring"><div class="nname cnt">${D.count}</div></div>${beats()}<div class="shnext">&nbsp;</div><div class="fl m">First chord on the next beat. Eyes on the screen.</div>`;
  const x = D.cur, nx = D.q[D.i], st = D.st, bad = st === 'bad' || st === 'late', c = st === 'ok' ? 'ok' : bad ? 'bad' : '';
  const fl = st === 'ok' ? `<div class="fl ok">Landed ${fmt(D.ms)} after it showed</div>` : st === 'late' ? `<div class="fl bad">Too late · ${esc(x.id)}</div>` : st === 'bad' ? `<div class="fl bad">${esc(D.why)}</div>` : '<div class="fl m">Land all keys together. Do not look at your hands.</div>';
  let kb = '';
  if (bad && D.res.filter((r) => !r.ok && r.to === x.id + (E.CHF_STEPS[D.step].octs.length > 1 ? x.oct : '')).length >= 2) { // keyboard only for a chord missed twice
    const marks = {};
    for (const k of x.keys) marks[k] = 'tgt';
    for (const k of D.pressed || []) marks[k] = x.keys.includes(k) ? 'ok' : 'bad';
    const all = [...x.keys, ...(D.pressed || [])], a = Math.floor((Math.min(...all) - 1) / 12) * 12, b = Math.max(a + 23, Math.ceil((Math.max(...all) + 1) / 12) * 12 - 1);
    kb = `<div class="reveal"><div class="kb">${kbSvg(a, b, marks, x.fingers)}</div></div>`;
  }
  let h = `${handTag(x.hand)}<div class="fbig" id="ring"><div style="text-align:center"><div class="chname ${c}">${esc(x.id)}</div><div class="meta" style="margin-top:4px">root ${E.chfPitch(x.root)}</div></div></div>${beats(D.frac || 0, c)}${nx ? `<div class="shnext">Next: <b>${esc(nx.id)}</b>${E.CHF_STEPS[D.step].octs.length > 1 ? ' · root ' + E.chfPitch(nx.root) : ''}</div>` : '<div class="shnext">Last chord</div>'}${fl}${kb}`;
  if (D.paused) h += `<div class="pausebg"><div class="h2">Paused</div><div class="meta">${D.away ? 'No key for 3 chords, so the round waits for you. ' : ''}${D.res.length} of ${D.q.length} chords</div><div class="btns"><button class="btn" data-act="cf-end">End round</button><button class="btn pri" data-act="cf-resume">Resume</button></div></div>`;
  return h;
}
export const chfLog = (res) => logRows(res.map((r) => [(r.from ? r.from + ' → ' : 'Start · ') + r.to, r.ok, r.ok ? r.ms : 0]));
export function vChfDone(S) {
  const M = S.cfSum, s = E.CHF_STEPS[M.step], w = tempoWords(M, M.moveMs, 'chord time');
  const head = M.unlock != null ? `Step ${M.unlock + 1} is open: ${esc(E.CHF_STEPS[M.unlock].t)}.${M.up !== M.bpm ? ` And ${M.bpm} → ${M.up} bpm here.` : ''}` : w.head;
  const WHY = { partial: 'not all keys', octave: 'wrong octave', bass: 'not root position', extra: 'an extra key', wrong: 'another chord', late: 'too late' };
  const slow = M.slow.slice(0, 6).map((x) => ({ t: x.move, s: `${x.ok} of ${x.n}${x.ok < x.n ? ': ' + (WHY[x.whys[0]] || 'missed') : ''}`, ok: x.ok === x.n, res: x.med ? fmt(x.med) : '—' }));
  const last = M.step === E.CHF_STEPS.length - 1, opens = M.unlock == null && M.step === M.open - 1 && !last ? (M.step + 1 === E.CHF_STEPS.length - 1 ? ` Step ${M.step + 2} opens after a round with at most ${E.CHF.SLIP} miss at ${E.CHF.GOAL} bpm, once G7, Dm or Em is Practiced in Steps.` : ` Step ${M.step + 2} opens after a round with at most ${E.CHF.SLIP} miss at ${E.CHF.GOAL} bpm or faster.`) : '';
  const pri = M.unlock != null ? `<button class="btn pri" data-act="cf-start" data-v="${M.unlock}">Step ${M.unlock + 1}</button><button class="btn" data-act="cf-start" data-v="${M.step}">Stay on step ${M.step + 1}</button>` : `<button class="btn pri" data-act="cf-start" data-v="${M.step}">Another round · ${M.up} bpm</button>`;
  return endView({
    name: 'Chords by feel', sub: `step ${M.step + 1}, ${esc(s.t).replace(' · ', ', ')}`, back: 'data-act="cf-back"', big: `${M.hits} of ${M.rounds}`, unit: 'landed', line: `<b>${head}</b>${opens}`, btns: pri,
    facts: [['Median time', M.med ? fmt(M.med) : '—'], ['Wrong octave', M.octs]],
    left: [[`Why the tempo ${w.cap}`, `${beatShare(M.moveMs, M.med, 'chord time (2 beats)')}<p class="why">${w.why}</p>`]],
    right: [['Missed first, then slowest', endRows(slow, 'No changes.')], ['Counts toward', endRows([{ t: CHF_SKILL[M.step], s: `Practiced: a round with at most ${E.CHF.SLIP} miss at ${E.CHF.PRACTICED} bpm`, res: `${Math.min(Math.max(M.bpm, M.up), E.CHF.PRACTICED)} of ${E.CHF.PRACTICED} bpm` }])]],
  });
}
