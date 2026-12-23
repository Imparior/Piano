// Learn / Perform song screen (0.40.0, plan "Learn vs Perform" stage W2-E, mockup approved by Viktor 2026-12-13 "Да да").
// Pure string builders over the attempt engine (attempts.js, mastery.js, perform.js): no DOM access.
//   axisSegs(mode, scored)      Learn | Perform and Notes | From memory: the four old modes are the four combinations
//   mapBox(o)                   the bar map coloured by status (grey, blue, orange, green; dot = confirmed, ring = kept)
//   learnResult(r)              the short block after every Learn try: this try, first 5 / last 5, hardest spot, streak
//   performResult(r)            the nine separate numbers after a Perform try, the passes still needed for Confirmed
//   progressPanel(r)            the folding Progress panel: status and the rule for the next one, numbers, trend,
//                               after a break, where it goes wrong (each with a practice button), counts by kind
// Words on screen stay plain ("tries", "trouble spots", "steady", "confirmed"); the eight status names of the brief
// are in the panel.
import * as E from './engine/index.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const barsText = (from, to) => (to - from === 1 ? 'Bar ' + (from + 1) : 'Bars ' + (from + 1) + '–' + to);
const HANDS = { R: 'Right hand', L: 'Left hand', B: 'Both hands' };
const spots = (n) => (n === 1 ? '1 trouble spot' : fmt(n) + ' trouble spots');
const fmt = (x) => (x == null ? '—' : Math.round(x * 10) / 10 + '').replace(/\.0$/, '');
const msTxt = (ms) => (ms >= 60000 ? Math.round(ms / 60000) + ' min' : Math.max(1, Math.round(ms / 1000)) + ' s');

// mode <-> the two switches
export const AXIS = { notes: ['learn', 1], recall: ['learn', 0], rhythm: ['perform', 1], perf: ['perform', 0] };
export const modeOf = (axis, shown) => (axis === 'learn' ? (shown ? 'notes' : 'recall') : shown ? 'rhythm' : 'perf');
// Practice upgrade (thread D, 0.45.0): scored songs get Explore | Practice | Perform. Explore = Learn with notes, its tries
// are saved but never count for a level; Practice = Learn (notes or from memory); Perform = the two timed modes. The
// buttons keep the ids axExplore / axLearn (Practice) / axPerform. Warm-ups and drills keep Learn | Perform.
export const stageOf = (mode, pick) => (AXIS[mode] || AXIS.notes)[0] === 'perform' ? 'perform' : pick === 'explore' && mode === 'notes' ? 'explore' : 'practice';
export function axisSegs(mode, scored, stage) {
  const [ax, sh] = AXIS[mode] || AXIS.notes;
  const b = (v, on, l, id, act = 'song-mode') => `<button aria-pressed="${on}" data-act="${act}" data-v="${v}"${id ? ` id="${id}"` : ''}>${l}</button>`;
  if (!scored) return `<div class="seg" id="modeSeg">${b(modeOf('learn', 1), ax === 'learn', 'Learn', 'axLearn')}${b(modeOf('perform', 1), ax === 'perform', 'Perform', 'axPerform')}</div>`;
  const st = stage || stageOf(mode);
  const a = `<div class="seg" id="modeSeg">${b('explore', st === 'explore', 'Explore', 'axExplore', 'song-stage')}${b('practice', st === 'practice', 'Practice', 'axLearn', 'song-stage')}${b('perform', st === 'perform', 'Perform', 'axPerform', 'song-stage')}</div>`;
  if (st === 'explore') return a; // Explore shows the notes: no From memory
  return a + `<div class="seg" id="showSeg">${b(modeOf(ax, 1), sh === 1, 'Notes', 'shNotes')}${b(modeOf(ax, 0), sh === 0, 'From memory', 'shMemory')}</div>`;
}
export const STAGE_LINE = {
  explore: 'Explore: find the notes and hand positions, no time limit. Mistakes here are saved, but do not lower your level.',
  practice: 'Practice: your own tempo, every note checked, pauses and repeats measured.',
};
// One line under the switches (mockup wording)
export const MODE_LINE = {
  notes: 'Learn: the next note waits for you; a wrong key is marked red and you play on. Pauses and repeats are free. Nothing here counts as a performance.',
  recall: 'Learn from memory: the next note waits, the notes are hidden; a wrong key is marked red and you play on. Hint shows one note; a try with a Hint or Listen does not count.',
  rhythm: 'Perform: the line runs at the set tempo and never waits. Mistakes do not stop it.',
  perf: 'Perform from memory: the line runs at the set tempo, the notes are hidden. Nothing waits or stops.',
};

/* ---------- bar map ---------- */
// The colour of one bar: s-new grey, s-learn blue, s-ok green; att = orange (needs attention, a flag on any stage);
// mark: dot = confirmed by Perform, ring = kept after a break.
export function barLook(x) {
  if (!x) return { cls: 'rest', word: 'no notes for this hand' };
  const c = E.STATUS_COLOR[x.status];
  const cls = x.attention ? 'att' : c === 'grey' ? 'new' : c === 'blue' ? 'lrn' : 'ok';
  const word = x.attention ? 'needs attention' : x.status === 'new' ? 'not started' : c === 'blue' ? 'learning' : x.status === 'retained' ? 'kept after a break' : x.status === 'verified' ? 'confirmed by Perform' : 'steady';
  return { cls, word, mark: x.status === 'retained' ? 'ring' : x.status === 'verified' ? 'dot' : '' };
}
const REASON = {
  worse: 'The last 5 tries had more trouble spots than the 5 before.',
  stuck: '15 tries without a clear trend down.',
  seam: 'You stop before this bar in 2 of the last 3 tries.',
  cold: 'The last try after a break did not pass.',
  trips: 'A stop or a wrong key in at least 3 of the last 5 times through it.',
  slipped: 'It was confirmed, then two Perform tries in a row did not pass.',
  hands: 'Each hand alone is steady; together it is not.',
};
// What a tap on a bar offers: one line why, one button. { title, why, btn, go: { mode, from, to } }
export function barOffer(bar, x, n, cur) {
  const lk = barLook(x), learnMode = cur.shown ? 'notes' : 'recall', perfMode = cur.shown ? 'rhythm' : 'perf';
  const title = 'Bar ' + (bar + 1) + ' · ' + lk.word;
  if (!x) return { title, why: 'This hand does not play in this bar.', btn: null };
  if (x.attention) {
    const r = E.practiceRange(bar, n), why = x.reasons.map((k) => REASON[k]).filter(Boolean).join(' ');
    return { title, why: why || x.why, btn: r.to - r.from > 1 ? 'Practice ' + barsText(r.from, r.to).toLowerCase() : 'Practice this bar', go: { mode: learnMode, ...r } };
  }
  const one = { from: bar, to: Math.min(n, bar + 1) };
  if (x.status === 'new') return { title, why: 'No tries yet.', btn: 'Start here', go: { mode: 'notes', ...one } };
  if (E.STATUS_COLOR[x.status] === 'blue') return { title, why: x.why + ' Next: ' + lc(x.next), btn: 'Practice this bar', go: { mode: learnMode, ...one } };
  if (x.status === 'consistent' || x.status === 'ready') return { title, why: 'Steady in Learn: ' + x.why.replace(/\.$/, '') + '. Not confirmed in Perform yet.', btn: 'Check in Perform', go: { mode: perfMode, ...one } };
  return { title, why: x.why + (x.mem ? ' Also from memory.' : ''), btn: 'Check again', go: { mode: perfMode, ...one } };
}
const lc = (s) => s[0].toLowerCase() + s.slice(1);

// o: { n bars, st: [status per bar for the hands shown, null = rest], from, to, hands, open, sel (bar or null), cur: { shown },
//      cols (cells per row) }
export function mapBox(o) {
  const looks = o.st.map(barLook);
  const real = looks.filter((l) => l.cls !== 'rest');
  const steady = real.filter((l) => l.cls === 'ok').length, conf = o.st.filter((x) => x && !x.attention && (x.status === 'verified' || x.status === 'retained')).length;
  const att = real.filter((l) => l.cls === 'att').length, lrn = real.filter((l) => l.cls === 'lrn').length;
  const where = o.from != null ? barsText(o.from, o.to) + ' of ' + o.n : o.n + ' bars';
  const parts = [steady + ' steady', conf ? conf + ' confirmed by Perform' : '', lrn ? lrn + ' learning' : '', att ? att + (att === 1 ? ' needs attention' : ' need attention') : ''].filter(Boolean);
  const sum = `<span class="mapw">${where}</span><span class="meta">${parts.join(' · ')}</span>`;
  const inR = (b) => o.from != null && b >= o.from && b < o.to;
  if (!o.open) {
    const mini = `<div class="smap" style="grid-template-columns:repeat(${o.n},1fr)">${looks.map((l, b) => `<i class="${l.cls}${inR(b) ? ' in' : ''}"></i>`).join('')}</div>`;
    return `<button class="mapfold" data-act="sg" data-x="map" aria-expanded="false"><span class="maph"><b>Map</b>${sum}<span class="sp"></span><span class="chev" aria-hidden="true">▾</span></span>${mini}</button>`;
  }
  const cells = looks.map((l, b) => `<button class="mc ${l.cls}${inR(b) ? ' in' : ''}${o.sel === b ? ' sel' : ''}" data-act="sg" data-x="mbar" data-v="${b}" aria-label="Bar ${b + 1}, ${esc(l.word)}"${o.sel === b ? ' aria-pressed="true"' : ''}><span>${b + 1}</span>${l.mark ? `<i class="${l.mark}"></i>` : ''}</button>`).join('');
  const lg = [['new', 'Not started'], ['lrn', 'Learning'], ['att', 'Needs attention'], ['ok', 'Steady'], ['ok dot', 'Confirmed by Perform'], ['ok ring', 'Kept after a break']].map(([c, l]) => { const [k, m] = c.split(' '); return `<span><i class="mc ${k}">${m ? `<i class="${m}"></i>` : ''}</i>${l}</span>`; }).join('');
  let line = '';
  if (o.sel != null && o.sel < o.n) {
    const f = barOffer(o.sel, o.st[o.sel], o.n, o.cur);
    line = `<div class="mline2"><div class="mtx"><div class="t">${esc(f.title)}</div><div class="meta">${esc(f.why)}</div></div><div class="btns">${f.btn ? `<button class="btn pri" data-act="sg" data-x="mgo" data-v="${f.go.mode}:${f.go.from}:${f.go.to}">${esc(f.btn)}</button>` : ''}${o.dr != null ? `<button class="btn" data-act="sg" data-x="dgo" data-v="${o.dr}">Practice this spot</button>` : ''}<button class="btn" data-act="sg" data-x="bar" data-v="${o.sel}">Details</button></div></div>`;
  }
  return `<div class="maph"><b>Map</b>${sum}<span class="sp"></span><button class="btn ghost sm" data-act="sg" data-x="map" aria-expanded="true">Hide map</button></div>
   <div class="mgrid" style="grid-template-columns:repeat(${o.cols},minmax(0,1fr))">${cells}</div>
   <div class="mlg">${lg}<span class="meta">${esc(HANDS[o.hands] || '')} · tap a bar</span></div>${line}`;
}

/* ---------- status pill (phrase header) ---------- */
export function statusPill(f) {
  if (!f) return '';
  const c = f.attention ? 'att' : E.STATUS_COLOR[f.status] === 'grey' ? 'new' : E.STATUS_COLOR[f.status] === 'blue' ? 'lrn' : 'ok';
  return `<span class="spill ${c}" title="${f.attention ? 'Needs attention' : ''}">${esc(E.STATUS_NAME[f.status])}${f.attention ? ' · needs attention' : ''}</span>`;
}

/* ---------- result after a Learn try ---------- */
// r: { from, to, hands, A (this attempt, read), bs (bucketStats of its bucket), hard: { bar, beat } | null, practice: { from, to } | null }
export function learnResult(r) {
  const A = r.A, bs = r.bs, head = barsText(r.from, r.to) + ' · ' + HANDS[r.hands] + ' · this try: ' + (A.problem ? spots(A.problem) : A.hes ? 'no wrong notes' : 'clean');
  const rows = [];
  if (bs.cmp) {
    const better = bs.last.problem < bs.first.problem;
    rows.push(`<div>Last ${bs.cmp} tries: <b class="${better ? 'up' : ''}">${spots(bs.last.problem)}</b></div>`, `<div class="mut">First ${bs.cmp} tries: ${fmt(bs.first.problem)}</div>`);
  } else rows.push(`<div class="mut">Not enough tries to compare yet: ${bs.have} of ${bs.need} finished.</div>`);
  if (r.hard) rows.push(`<div>Hardest: bar ${r.hard.bar + 1}, beat ${r.hard.beat}</div>`);
  if (A.hes) rows.push(`<div class="mut">Long pauses: ${A.hes} (longest ${(Math.max(...A.events.filter((x) => x.hes).map((x) => x.hes)) / 1000).toFixed(1)} s). Pauses are free in Learn.</div>`);
  rows.push(`<div class="mut">Clean in a row: ${bs.streak} · best ${bs.bestStreak}</div>`);
  const btns = `<button class="btn pri" data-act="song-restart">Again</button>${r.spot != null ? `<button class="btn" data-act="sg" data-x="dgo" data-v="${r.spot}">Practice this spot</button>` : ''}${r.practice ? `<button class="btn" data-act="sg" data-x="mgo" data-v="${r.mode}:${r.practice.from}:${r.practice.to}">${esc(barsText(r.practice.from, r.practice.to))} only</button>` : ''}`;
  return `<div class="blk lres" id="lres"><div class="lrt"><div class="t">${esc(head)}</div>${rows.join('')}</div><div class="btns">${btns}</div></div>`;
}

/* ---------- result after a Perform try ---------- */
// r: { from, to, hands, tempo (%), ps (perfScore), pass, chip: [cls, text], line (meta), conf (text), where, tempoLine, extra (html) }
export function performResult(r) {
  const ps = r.ps, m = ps.m;
  const held = m.lengths.judged ? (m.lengths.judged - m.lengths.short) + ' of ' + m.lengths.judged : '—';
  const J = r.j, N = J ? J.numbers : null;
  const rows = [
    ['Right notes', ps.right + ' of ' + ps.total],
    ...(J && N.notes ? [['Wrong notes', ps.wrong]] : []),
    ['Missed', ps.missed],
    ['Extra', ps.extra],
    // judge (rjudge.js): on time = onsets he played on his phase (a chord is one); a slip is one event however long it lasts
    [J ? (N.rhy.own ? 'In proportion' : 'On time') : 'On the beat', J && !J.enough ? '—' : Math.round(ps.onBeatShare * 100) + ' %' + (J ? ' · ' + N.rhy.on + ' of ' + (N.rhy.played - (N.rhy.own ? ps.stops.length : 0)) : '')],
    ...(J && J.clock && !N.rhy.own ? [['Slips', J.hitches.length ? J.hitches.length + ' · ' + J.hitches.slice(0, 2).map((h) => 'bar ' + (h.bar + 1) + ' ' + (h.ms > 0 ? '+' : '−') + (Math.abs(h.ms) / 1000).toFixed(2) + ' s').join(', ') : 'none']] : []),
    ['Tempo', r.tempoLine],
    ['Hands together', N && N.sync ? (Math.abs(N.sync.ms) < 30 ? 'together' : 'left ' + Math.abs(N.sync.ms) + ' ms ' + (N.sync.ms > 0 ? 'after' : 'before') + ' right') : m.sync.pairs ? m.sync.medianMs + ' ms apart' : '—'],
    ['Chord keys together', m.spread.chords ? m.spread.medianMs + ' ms' : '—'],
    ['Long notes held', held + (m.lengths.skipped ? ' · ' + m.lengths.skipped + ' under the pedal' : '')],
    ['Stops', ps.stops.length],
  ];
  if (r.chg && r.chg.total) rows.push(['Chord changes on time', r.chg.on + ' of ' + r.chg.total + (r.chg.late ? ' · bar ' + (r.chg.late.bar + 1) + ' late' : '')]); // left-hand patterns (0.20.0)
  const first = m.problem.list[0];
  const why = { missed: 'missed', timing: 'off the beat', hands: 'hands apart', chord: 'chord keys apart' };
  const jf = J ? [...J.issues].sort((a, b) => a.k - b.k)[0] : null;
  const jw = { miss: 'missed', wrong: 'wrong note', early: 'early', late: 'late', short: 'let go early' };
  const fl = J ? (jf ? `First trouble spot: bar ${jf.bar + 1}, beat ${jf.n || 1}, ${jw[jf.what] || jf.what}${jf.hitch ? ' (a slip)' : ''}.` : 'No trouble spots.') : first ? `First trouble spot: bar ${first.bar + 1}, beat ${Math.floor(first.t - r.barT(first.bar) + 1e-6) + 1} (${first.why.map((w) => why[w]).join(', ')}).` : 'No trouble spots.';
  return `<div class="blk pres" id="pres"><div class="vrow"><span class="h2">${esc(barsText(r.from, r.to) + ' · ' + HANDS[r.hands] + ' · ' + Math.round(r.tempo) + ' % tempo')}</span><span class="verdict ${r.chip[0]}">${r.chip[1]}</span><span class="meta">${esc(r.conf)}</span></div>
   <div class="nrow">${rows.map(([k, v]) => `<div><span>${k}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
   <div class="meta">${esc(fl)}${r.where ? ' ' + esc(r.where) : ''}</div>
   ${r.line ? `<div class="meta">${esc(r.line)}</div>` : ''}
   <div class="btns"><button class="btn pri" data-act="song-start">Again</button>${r.offer ? `<button class="btn" data-act="song-tempo-to" data-v="${r.offer.to}">${r.offer.kind === 'down' ? 'Slower' : 'Try'} ${r.offer.to} bpm</button>` : ''}${r.loop != null ? `<button class="btn" data-act="sg" data-x="mgo" data-v="${r.loopMode}:${Math.max(0, r.loop - 1)}:${r.loop + 1}">Learn ${esc(barsText(Math.max(0, r.loop - 1), r.loop + 1).toLowerCase())}</button>` : ''}</div></div>${r.extra || ''}`;
}

/* ---------- Progress panel ---------- */
// r: { open, from, to, hands, kind 'learn'|'perform', fin (finished attempts of the bucket), bs, frag (fragment status),
//      low (status of its lowest bar), conf (confirmed tempo or null), trend: [{ p, cold }], ret (retention or null),
//      spots: [{ t, d, go: { mode, from, to }, a }], kinds (classCounts of the last 5) }
export function progressPanel(r) {
  const bs = r.bs;
  const hint = bs.completed ? bs.completed + ' finished ' + (bs.completed === 1 ? 'try' : 'tries') + ' · ' + bs.days + (bs.days === 1 ? ' day' : ' days') : 'no tries yet';
  const head = `<button class="pph" data-act="sg" data-x="pp" aria-expanded="${!!r.open}"><b>Progress</b><span class="meta">${esc(barsText(r.from, r.to).toLowerCase() + ' · ' + HANDS[r.hands].toLowerCase() + ' · ' + (r.kind === 'learn' ? 'Learn' : 'Perform') + ' · ' + hint)}</span><span class="chev" aria-hidden="true">${r.open ? 'Hide' : 'Show'}</span></button>`;
  if (!r.open) return `<div class="blk ppan" id="ppan">${head}</div>`;
  const cap = (t) => `<p class="cap">${t}</p>`;
  const st = r.frag ? E.STATUS_NAME[r.frag.status] : 'New';
  let trendTxt = '';
  if (bs.cmp && r.kind === 'learn') trendTxt = bs.last.problem < bs.first.problem ? ` Trouble spots fell from ${fmt(bs.first.problem)} to ${fmt(bs.last.problem)} a try.` : bs.last.problem > bs.first.problem ? ` Trouble spots rose from ${fmt(bs.first.problem)} to ${fmt(bs.last.problem)} a try.` : ` About ${fmt(bs.last.problem)} trouble spots a try, as at the start.`;
  else if (!bs.enough) trendTxt = ` Not enough tries to compare yet: ${bs.have} of ${bs.need} finished.`;
  const att = r.frag && r.frag.attention ? `<div class="meta warn">Needs attention: ${esc(r.frag.reasons.map((k) => REASON[k]).filter(Boolean).join(' '))}</div>` : '';
  const status = `<div>${cap('Status')}<div class="ptx"><b>${esc(st)}.</b>${esc(trendTxt)}</div><div class="meta">Next: ${esc(r.low ? r.low.next : 'Play it once in Learn.')} Statuses only suggest: nothing is locked.</div>${att}</div>`;
  const kp = [
    ['Tries', bs.attempts], ['Finished / stopped', bs.completed + ' / ' + bs.abandoned], ['Active time', bs.activeMs ? msTxt(bs.activeMs) : '—'],
    ['Days practiced', bs.days], ['Best 3 in a row', bs.best3 ? (bs.best3.problem === 1 ? '1 spot' : fmt(bs.best3.problem) + ' spots') : '—'], ['Confirmed tempo', r.conf ? r.conf + ' %' : 'none yet'],
  ];
  const kpis = `<div class="pkpi">${kp.map(([k, v]) => `<div><div class="meta">${k}</div><b>${esc(String(v))}</b></div>`).join('')}</div>`;
  const mx = Math.max(1, ...r.trend.map((x) => x.p));
  const trend = r.trend.length ? `<div>${cap('Trouble spots per finished try, oldest to newest')}<div class="ptrend">${r.trend.map((x) => `<i class="${x.cold ? 'cold' : ''}" style="height:${Math.max(4, Math.round((x.p / mx) * 100))}%" title="${x.p}"></i>`).join('')}</div><div class="meta">Light bars: the first try after a break of 12 hours or more. A bar at the bottom is a clean try.</div></div>` : '';
  let keep = '';
  if (r.ret) {
    const rows = [];
    const g = r.ret.gapH >= 48 ? Math.round(r.ret.gapH / 24) + ' days' : Math.round(r.ret.gapH) + ' h';
    if (r.ret.before) rows.push(['Last sitting, last ' + r.ret.before.n, fmt(r.ret.before.problem) + ' spots']);
    if (r.ret.coldSet) rows.push(['Now, first ' + r.ret.coldSet.n + ' (after ' + g + ')', fmt(r.ret.coldSet.problem) + ' spots']);
    if (r.ret.now) rows.push(['Now, last ' + r.ret.now.n, fmt(r.ret.now.problem) + ' spots']);
    if (r.ret.cls === 'cold') rows.push(['Back to the last sitting’s level', r.ret.recovery ? 'after ' + r.ret.recovery + (r.ret.recovery === 1 ? ' try' : ' tries') : 'not yet']);
    keep = `<div>${cap('After a break')}<div class="nrow">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div></div>`;
  }
  const sp = r.spots.length ? `<div>${cap('Where it goes wrong')}${r.spots.map((s) => `<div class="pspot"><div class="ptx"><b>${esc(s.t)}</b> <span class="mut">${esc(s.d)}</span></div>${s.dr != null ? `<button class="btn" data-act="sg" data-x="dgo" data-v="${s.dr}">Practice this spot</button>` : s.go ? `<button class="btn" data-act="sg" data-x="mgo" data-v="${s.go.mode}:${s.go.from}:${s.go.to}">${esc(s.a)}</button>` : ''}</div>`).join('')}</div>` : '';
  const k = r.kinds;
  const kinds = k && r.kind === 'learn' ? `<div class="meta">By kind, last 5 tries: wrong notes ${k.wrong} · trouble spots ${k.problem} · second tries ${k.retries} · long pauses ${k.hes} · other hand too early ${k.coord}.${k.graze || k.echo ? ` Not counted: ${[k.graze ? k.graze + ' brushed ' + (k.graze === 1 ? 'key' : 'keys') : '', k.echo ? k.echo + ' chord struck twice' : ''].filter(Boolean).join(', ')}.` : ''}</div>`
    : k ? `<div class="meta">By kind, last 5 tries: missed ${k.missed} · extra ${k.extra} · off the beat ${k.timing} · hands apart ${k.coord} · let go early ${k.short} · stops ${k.stops}.</div>` : '';
  return `<div class="blk ppan open" id="ppan">${head}<div class="ppb">${status}${kpis}${r.facts || ''}${trend}${keep}${sp}${kinds}</div></div>`;
}

/* ---------- attempt strip, insights, next stage (practice upgrade, thread D, 0.45.0) ---------- */
// What one try of the strip says: "Full pass, 2 mistakes, 14.3 s." / "Stopped at step 6 of 19, after a wrong key. Restarted."
const END_WORD = { restarted: 'Restarted', switched: 'Switched to something else', left: 'Left the screen' };
export function tryText(a, i) {
  const pre = 'Try ' + (i + 1) + (a.stage === 'explore' ? ' (Explore, not counted for the level)' : '') + ': ';
  if (a.empty) return pre + 'empty start, hardly a key played. Not counted as a failed try.';
  const hint = a.hints ? ' ' + a.hints + (a.hints === 1 ? ' eye hold.' : ' eye holds.') : '';
  if (a.done) return pre + 'full pass, ' + (a.problem ? spots(a.problem).replace('trouble spot', 'mistake') : 'clean') + (a.ms ? ', ' + (a.ms / 1000).toFixed(1) + ' s' : '') + '.' + hint;
  return pre + 'stopped at step ' + ((a.reached || 0) + 1) + (a.steps ? ' of ' + a.steps : '') + (a.stopErr ? ', right after a wrong key' : '') + '. ' + (END_WORD[a.end] || 'Stopped') + '.' + hint;
}
// o: { win (bucketStats().window), sel (index or null), insights [{ text }], offer { text, btn, stage } | null, hands }
export function attemptsBlock(o) {
  const w = o.win || [];
  if (!w.length) return '';
  const bars = w.map((a, i) => {
    const h = a.empty ? 4 : Math.max(6, Math.round((a.done ? 1 : Math.min(1, (a.reached || 0) / (a.steps || 1))) * 56));
    const c = a.empty ? 'e' : !a.done ? 's' : a.problem ? 'y' : 'g';
    return `<button class="atb ${c}${a.stage === 'explore' ? ' ex' : ''}${o.sel === i ? ' sel' : ''}" data-act="sg" data-x="tri" data-v="${i}" aria-label="${esc(tryText(a, i))}"${o.sel === i ? ' aria-pressed="true"' : ''}><span style="height:${h}px"></span></button>`;
  }).join('');
  const lg = '<span><i class="g"></i>clean</span><span><i class="y"></i>with mistakes</span><span><i class="s"></i>stopped</span><span>height = how far you got · tap a bar</span>';
  const ins = (o.insights || []).map((x) => `<div class="ati">${esc(x.text)}.</div>`).join('');
  const off = o.offer ? `<div class="atoffer"><span>${esc(o.offer.text)}</span><button class="btn" data-act="song-stage" data-v="${o.offer.stage}">${esc(o.offer.btn)}</button></div>` : '';
  return `<div class="blk atry" id="atry"><div class="atrh"><span class="cap">After this try · ${esc((HANDS[o.hands] || '').toLowerCase())}</span><span class="meta">last ${w.length} ${w.length === 1 ? 'try' : 'tries'}, oldest first</span></div>
   <div class="atbars">${bars}</div><div class="atleg meta">${lg}</div>
   ${o.sel != null && w[o.sel] ? `<div class="atsel">${esc(tryText(w[o.sel], o.sel))}</div>` : ''}${ins}${off}</div>`;
}

// Facts of the Progress panel from the bucket numbers: [[label, text]]; under a gate the row says how many tries are missing.
export function bucketFacts(bs) {
  const g = bs.gates || {}, short = (k) => 'Not enough tries yet (' + g[k].have + ' of ' + g[k].need + ')';
  const sn = bs.snapshots || {}, rows = [];
  const spotTxt = (x) => (x.problem == null ? '' : x.problem === 1 ? '1 mistake' : fmt(x.problem) + ' mistakes');
  const line = (x) => (!x ? '—' : x.done ? x.done + ' of ' + x.n + ' finished' + (x.problem != null ? ', ' + spotTxt(x) + ' a try' : '') + (x.ms ? ', ' + (x.ms / 1000).toFixed(1) + ' s' : '') : x.n + (x.n === 1 ? ' try, none finished' : ' tries, none finished'));
  if (sn.first) rows.push(['First tries', line(sn.first)]);
  if (sn.sessionStart) rows.push(['Start of this sitting', line(sn.sessionStart)]);
  if (bs.depth && bs.depth.steps) rows.push(['Deepest', g.depth && !g.depth.ok ? short('depth') : 'step ' + bs.depth.max + ' of ' + bs.depth.steps + (bs.depth.prevMax != null && bs.depth.newMax ? ' (before: ' + bs.depth.prevMax + ')' : '')]);
  if (bs.completion && bs.completion.tries) rows.push(['Finished', bs.completion.done + ' of ' + bs.completion.tries + (bs.completion.empty ? ' (' + bs.completion.empty + ' empty ' + (bs.completion.empty === 1 ? 'start' : 'starts') + ' left out)' : '')]);
  if (sn.bestStable) rows.push(['Best 3 in a row', spotTxt(sn.bestStable) + ', ' + (sn.bestStable.ms / 1000).toFixed(1) + ' s']);
  if (sn.current) rows.push(['Now (last 5)', g.level && !g.level.ok ? short('level') : line(sn.current)]);
  if (sn.betweenSessions && sn.betweenSessions.after) rows.push(['After a break', 'first try ' + Math.round(sn.betweenSessions.gapH) + ' h later: ' + line(sn.betweenSessions.after)]);
  const as = bs.afterSwitch;
  if (as) rows.push(['After switching hands', as.n != null ? 'back to level in ' + as.n + (as.n === 1 ? ' try' : ' tries') : 'not back yet']);
  const h = bs.hints, need = E.MASTERY.prog.timeNeed;
  if (h) rows.push(['Without letters', h.known < need ? 'Not enough tries yet (' + h.known + ' of ' + need + ')' : Math.round(h.share * 100) + ' % of steps · ' + h.perTry + ' eye holds a try']);
  return rows;
}
export const factsHtml = (rows) => (rows.length ? `<div><p class="cap">This fragment, in numbers</p><div class="nrow">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(String(v))}</b></div>`).join('')}</div></div>` : '');
