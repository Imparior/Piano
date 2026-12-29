// js/rtresult.js: Rhythm Trainer stages Along / Guided / Alone (plan 2026-12-18, stage W2-E): the stage line, the short
// line after a run, and the Result sheet (numbers kept apart + the timeline of expected and played onsets). Pure HTML / SVG.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
import { ALONG, HELPS } from './engine/index.js';
import { ICON } from './frameparts.js';

const sec = (ms) => (Math.abs(ms) >= 1000 ? (Math.abs(ms) / 1000).toFixed(1) + ' s' : Math.round(Math.abs(ms) / 10) * 10 + ' ms');
const sgn = (ms) => (ms > 0 ? '+' : ms < 0 ? '−' : '') + sec(ms);
const seg = (act, x, cur, opts) => `<span class="seg">${opts.map(([v, l]) => `<button aria-pressed="${cur === v}" data-act="${act}" data-x="${x}" data-v="${v}">${esc(l)}</button>`).join('')}</span>`;

// ⋯ of Along / With click / Alone (0.105.0: it stood under the staff). x: { st, al, fade, lv (0..1 the app's level now), helps, err, cinBars }
export function stageLine(x) {
  const err = `<div class="rtl">${seg('rte', 'err', x.err, [['learn', 'Learning'], ['perf', 'Performance']])}<span class="meta">${x.err === 'learn' ? 'A big slip stops the click; any key counts you in again.' : 'Nothing stops; a slip is judged once.'}</span></div>`;
  if (x.st === 'along') {
    const lvl = x.al === 'quiet' ? 'quiet' : x.lv > 0 ? Math.round(x.lv * 100) + ' %' : 'off';
    return `<div class="rtl">${seg('rte', 'along', x.al, ALONG)}<span class="tog meta">Fade the app<button class="sw" role="switch" aria-checked="${!!x.fade}" data-act="rte" data-x="fade" aria-label="Fade the app"></button></span><span class="meta">App ${lvl}.${x.fade && x.al !== 'quiet' ? ' After each clean try it plays quieter: 100, 60, 30, off.' : ''} Only your part is judged.</span></div>${err}`;
  }
  if (x.st === 'guided') return `${err}<div class="meta">Count-in ${x.cinBars > 1 ? x.cinBars + ' bars' : 'one bar'}. The next keys light one beat ahead.</div>`;
  const h = x.helps || {};
  return `<div class="rtl"><span class="meta">Helps off, one by one:</span><span class="rthelps">${HELPS.map(([k, l], i) => `<button class="chip${h[k] ? ' on' : ' off'}" aria-pressed="${!!h[k]}" data-act="rte" data-x="help" data-v="${k}">${i + 1}. ${esc(l)}</button>`).join('')}</span></div>${err}<div class="meta">${!h.click ? 'No click: play at your own tempo; the result reads it at that tempo.' : 'After 2 clean tries the next help is offered.'}</div>`;
}
export const beatDots = (n) => Array.from({ length: Math.max(1, n || 3) }, (_, i) => `<i class="${i ? '' : 'one'}"></i>`).join('');

// the stop in Learning, in the feedback line: what went wrong. x: { bar, from, why, ms, twice: { from, to } | null }
export function stopLine(x) {
  const what = x.why === 'wrong' ? 'Wrong keys for the chord.' : x.why === 'early' ? 'You came in one click early.' : 'Two notes in a row were not on their beat.';
  // an early entry (0.70.0): where 1 is, in words; the count-in plays again
  const tip = x.why === 'early' ? ` Count ${x.count || '1 2 3'} with the clicks, then play on the next 1.` : '';
  return `<span class="neg">Stopped in bar ${x.bar + 1}.</span> ${what}${tip} Any key counts you in again.`;
}
export const goBtn = (x) => `<button class="btn pri" data-act="rte" data-x="go">Go from bar ${x.from + 1}</button>`;
export const stopLoop = (x) => (x.twice ? `<button class="btn" data-act="rte" data-x="loop2" data-v="${x.twice.from}">Loop ${x.twice.from + 1}–${x.twice.to}</button>` : '');

const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const num = (n) => NUM[n] || String(n);
const and = (l) => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0] || '');
// The line after a try (0.105.0): how many were in time, then the one or two things that went wrong, by place.
// x: { pass, J, perf, at (beat → "bar 22, beat 2") } → { head, rest, cls }
export function resultLine(x) {
  const J = x.J, N = J.numbers, cls = x.pass ? 'pos' : 'neg';
  if (!N || !N.rhy.played) return { head: 'Nothing played.', rest: '', cls: 'neg' };
  const nt = N.notes, out = [];
  const bad = nt ? [nt.wrong ? `${num(nt.wrong)} wrong ${nt.wrong > 1 ? 'notes' : 'note'}` : '', nt.missed ? `${nt.missed} missed` : '', nt.extra ? `${nt.extra} extra` : ''].filter(Boolean).join(', ') : '';
  if (bad) out.push(bad[0].toUpperCase() + bad.slice(1) + '.');
  if (!J.enough) return { head: nt ? `${nt.right} of ${nt.total} notes right.` : `${N.rhy.played} notes played.`, rest: [...out, 'Too few notes to judge the rhythm.', ...(!x.pass && J.why(x.perf) ? [`Not yet: ${J.why(x.perf)}.`] : [])].join(' '), cls };
  if (J.ignoredClick) out.push(`You played about ${Math.round(N.bpm)} bpm, the click was ${Math.round(N.set)}.`);
  else if (J.hitches.length === 1) out.push(`One slip at ${x.at(J.hitches[0].beat)}: ${sec(J.hitches[0].ms)}.`);
  else if (J.hitches.length) out.push(`${num(J.hitches.length)} slips, the first at ${x.at(J.hitches[0].beat)}.`);
  if (J.stops.length && (!J.clock || x.perf)) out.push(`${num(J.stops.length)} stop${J.stops.length > 1 ? 's' : ''}, ${J.stops.length > 1 ? 'the first ' : ''}at ${x.at(J.stops[0].beat)}.`);
  for (const w of ['late', 'early']) {
    const l = J.onsets.filter((o) => o.v === w && !o.kept);
    if (l.length && out.length < 2) out.push(`${num(l.length)} came ${w}: ${l.length <= 2 ? and(l.map((o) => x.at(o.t))) : 'first at ' + x.at(l[0].t)}.`);
  }
  const why = x.pass ? '' : J.why(x.perf);
  // the reason is said once: the slips and the stops are in the list already
  if (why && !/^\d+ (slips|stops?)/.test(why) && !J.ignoredClick) out.push(`Not yet: ${why}.`);
  else if (!x.pass) out.push('Not yet.');
  return { head: `${N.rhy.on} of ${N.rhy.played} in time.`, rest: out.slice(-3).join(' '), cls };
}

// The timeline: written onsets (rings on their beat) and his onsets (dots), right hand above, left below; bar 1 lit; a slip
// that cost time is a red mark with its size. x: { rows (tlRows), bars [{ t, len, beats, unit }], from, to, hitches, stops, bm }
export function tlSvg(x) {
  const bars = x.bars.slice(x.from, x.to);
  if (!bars.length) return '';
  const B0 = bars[0].t, B1 = bars[bars.length - 1].t + bars[bars.length - 1].len;
  const W = Math.max(320, Math.min(1400, bars.length * 150)), H = 120, L = 20, R = 8;
  const X = (b) => L + ((b - B0) / (B1 - B0)) * (W - L - R);
  const Y = { R: 34, L: 76 };
  let s = `<svg class="rttl" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMid meet" role="img" aria-label="Expected and played notes">`;
  for (const b of bars) {
    const u = b.unit || (b.den ? 4 / b.den : 1), n = Math.max(1, Math.round(b.len / u));
    s += `<rect x="${X(b.t).toFixed(1)}" y="10" width="${(X(b.t + u) - X(b.t)).toFixed(1)}" height="${H - 34}" fill="rgba(232,160,124,.08)"/>`;
    for (let k = 0; k < n; k++) s += `<line x1="${X(b.t + k * u).toFixed(1)}" x2="${X(b.t + k * u).toFixed(1)}" y1="10" y2="${H - 24}" stroke="rgba(255,255,255,${k ? '.16' : '.45'})"/>`;
    s += `<text x="${(X(b.t) + 3).toFixed(1)}" y="${H - 8}" fill="#6c6f78" font-size="11">bar ${b.i + 1}</text>`;
  }
  s += `<text x="4" y="${Y.R + 4}" fill="#a9acb3" font-size="11">R</text><text x="4" y="${Y.L + 4}" fill="#a9acb3" font-size="11">L</text>`;
  for (const r of x.rows) {
    for (const h of r.hs) {
      const y = Y[h] || Y.R, xe = X(r.t);
      s += `<circle cx="${xe.toFixed(1)}" cy="${y}" r="5" fill="none" stroke="rgba(255,255,255,.5)"/>`;
      if (r.miss) { s += `<path d="M${(xe - 4).toFixed(1)} ${y - 4} l8 8 M${(xe + 4).toFixed(1)} ${y - 4} l-8 8" stroke="#f0857a" stroke-width="2"/>`; continue; }
      if (r.at == null) continue;
      const xp = Math.max(L, Math.min(W - R, X(r.at))), ok = r.v === 'ok', col = r.wrong ? '#f0857a' : ok ? '#7ed3a1' : '#e8a07c';
      s += `<line x1="${xe.toFixed(1)}" x2="${xp.toFixed(1)}" y1="${y}" y2="${y}" stroke="${col}" stroke-width="2"/><circle cx="${xp.toFixed(1)}" cy="${y}" r="3.8" fill="${col}"/>`;
    }
  }
  for (const h of x.hitches || []) {
    const xe = X(h.beat);
    s += `<path d="M${(xe - 6).toFixed(1)} 12 L${(xe + 6).toFixed(1)} 12 L${xe.toFixed(1)} 20 Z" fill="#f0857a"/><text x="${(xe + 8).toFixed(1)}" y="19" fill="#f0857a" font-size="11">${sgn(h.ms)}</text>`;
  }
  for (const p of x.stops || []) {
    const xe = X(p.beat);
    s += `<rect x="${(xe - 7).toFixed(1)}" y="${H - 30}" width="14" height="5" rx="2" fill="#f0857a"/><text x="${(xe + 9).toFixed(1)}" y="${H - 25}" fill="#f0857a" font-size="11">stop ${sec(p.ms)}</text>`;
  }
  return s + '</svg>';
}

const tile = (k, v, d, na) => `<div class="rtm${na ? ' na' : ''}"><div class="k">${esc(k)}${d ? `<small class="d">${esc(d)}</small>` : ''}</div><div class="v">${esc(v)}</div></div>`;

// The Result sheet. x: { title, sub, J, pass, perf, tempoLine, rows, bars, from, to, bm, say [], loop: { from, to } | null,
//   offer (tempo.js) | null, help { k, label } | null }
export function resultSheet(x) {
  const J = x.J, N = J.numbers;
  let tiles = '';
  if (!N) tiles = tile('Notes', '—', 'nothing played', true);
  else {
    const nt = N.notes;
    tiles += nt ? tile('Notes', nt.right + ' of ' + nt.total, [nt.wrong ? nt.wrong + ' wrong' : '', nt.missed ? nt.missed + ' missed' : '', nt.extra ? nt.extra + ' extra' : ''].filter(Boolean).join(' · ') || 'right keys') : '';
    if (!J.enough) tiles += tile('In time', 'Not enough notes to tell', 'needs 8 or more played onsets', true);
    else {
      tiles += tile('In time', N.rhy.on + ' of ' + N.rhy.played, (N.rhy.own ? 'in proportion at your own tempo' : 'onsets on the click') + (J.hitches.length ? ' · a slip counts once' : ''));
      const tw = N.bpm == null ? 'not clear' : N.rhy.own ? 'your own tempo' : J.ignoredClick ? 'not with the click (' + Math.round(N.set) + ')' : (N.pace > 1.05 ? 'rushing' : N.pace < 0.95 ? 'dragging' : 'steady') + ', click ' + Math.round(N.set);
      tiles += tile('Tempo', N.bpm == null ? '—' : Math.round(N.bpm) + ' bpm', tw + (N.stab != null ? ' · spread ±' + Math.round(N.stab * 100) + ' %' : ''));
      tiles += N.sync ? tile('Hands together', sgn(N.sync.ms), (N.sync.ms > 0 ? 'left after right' : N.sync.ms < 0 ? 'left before right' : 'together') + ', ' + N.sync.n + ' shared onsets') : tile('Hands together', 'Not enough to tell', 'needs 3 onsets of both hands', true);
      if (x.spread && x.spread.chords) tiles += tile('Chord keys together', x.spread.medianMs + ' ms', 'spread of the keys of a chord');
      tiles += N.hold.judged ? tile('Held long enough', N.hold.judged - N.hold.short + ' of ' + N.hold.judged, 'long notes') : tile('Held long enough', '—', 'no long notes here', true);
      tiles += tile('Stops', String(N.stops), 'continuity');
      tiles += tile('Slips', String(J.hitches.length), J.hitches.length ? J.hitches.slice(0, 2).map((h) => 'bar ' + (h.bar + 1) + ' ' + sgn(h.ms)).join(', ') : 'none');
      const w = N.moves.worst && N.moves.worst[0];
      tiles += tile('Moves between bars', w ? 'into bar ' + (w.bar + 1) : 'fine', w ? sgn(w.ms) + ' lost there' : N.moves.across != null ? 'no time lost at the bar lines' : '');
      const t = N.tend.byPos.filter((p) => Math.abs(p.ms) > N.okWin * 0.6).sort((a, b) => Math.abs(b.ms) - Math.abs(a.ms))[0];
      tiles += N.tend.late == null ? tile('Early / late', 'Not enough notes to tell', 'needs 3 per beat', true) : tile('Early / late', Math.abs(N.tend.late) < 0.05 ? 'on the beat' : N.tend.late > 0 ? 'a little late' : 'a little early', t ? (t.pos === '&' ? 'the “&”' : 'beat ' + t.pos) + ' ' + sgn(t.ms) : 'about ' + sgn(N.tend.late * x.bm));
    }
  }
  const tl = J.enough && x.rows.length ? tlSvg(x) + '<div class="rtleg"><span><i class="ring"></i>written</span><span><i style="background:#7ed3a1"></i>on time</span><span><i style="background:#e8a07c"></i>off</span><span><i style="background:#f0857a"></i>wrong key · missed · a slip that cost time</span></div>' : '';
  const say = (x.say || []).length ? `<ul class="rtsay">${x.say.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
  const offers = [
    x.loop ? `<div class="rtoffer"><span>Practise the move: bars ${x.loop.from + 1}–${x.loop.to}, with the click.</span><button class="btn sm" data-act="rte" data-x="loop2" data-v="${x.loop.from}">Loop ${x.loop.from + 1}–${x.loop.to}</button></div>` : '',
    x.offer ? `<div class="rtoffer"><span>${esc(x.offer.why)}</span><button class="btn sm pri" data-act="song-tempo-to" data-v="${x.offer.to}">${x.offer.kind === 'down' ? 'Slower' : 'Try'} ${x.offer.to} bpm</button></div>` : '',
    x.help ? `<div class="rtoffer"><span>Two clean tries with these helps.</span><button class="btn sm pri" data-act="rte" data-x="helpoff" data-v="${x.help.k}">Turn off: ${esc(x.help.label)}</button></div>` : '',
  ].join('');
  return `<div class="rtres"><button class="ib rtx" data-act="sheet" data-v="" aria-label="Close">${ICON.x}</button><div class="h2">This try</div><div class="meta">${esc(x.title)}</div><div class="meta">${esc(x.sub)}</div>${x.lad || x.conf ? `<div class="meta rtlad">${esc([x.lad, x.conf].filter(Boolean).join(' '))}</div>` : ''}
   <div class="rtms">${tiles}</div>${tl}${say}${offers}
   <div class="btns"><button class="btn pri" data-act="rte" data-x="again">Again</button></div></div>`;
}
