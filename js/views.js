// HTML for every screen. Pure string builders: take state in, return markup. No DOM access, no side effects.
import * as E from './engine/index.js';
import * as DV from './drillviews.js';
import * as BK from './backup.js';
import * as LS from './lessonview.js';
import * as TV from './todayview.js';
import { dframe, dkb, psec } from './drillframe.js';
import { ICON, plateBody } from './frameparts.js';
import * as DR from './drillsview.js';

export const APP_VERSION = '0.107.0';
export const KIND_LABEL = { feel: 'Notes by feel', note: 'Notes', interval: 'Intervals', chord: 'Chords', build: 'Build a chord', weak: 'Weak points', mix: 'Mixed drills', again: 'Repeat of missed', read: 'Read notes', staff: 'Play from the staff', keys: 'Keyboard step by step', pat: 'Rhythm pattern', shift: 'Shifts', readp: 'Read notes on the piano', check: 'Notes · 1 min check' };
const I = {
  home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  practice: '<path d="M5 6h14M5 12h14M5 18h9"/>',
  play: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M8 5.5v7M12 5.5v13M16 5.5v7"/>',
  chart: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  gear: '<circle cx="12" cy="12" r="3.3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
};
const ic = (n) => `<svg viewBox="0 0 24 24">${I[n]}</svg>`;
export const NAV = [['home', 'Today', 'home'], ['songs', 'Songs', 'music'], ['practice', 'Drills', 'practice'], ['play', 'Free play', 'play'], ['progress', 'Progress', 'chart'], ['settings', 'Settings', 'gear']];
export const NAV_OF = { home: 'home', path: 'home', connect: 'home', train: 'home', summary: 'home', lessons: 'home', warmups: 'home', lesdone: 'home', sesdone: 'home', skills: 'home', history: 'home', read: 'practice', readdone: 'practice', feel: 'practice', feeldone: 'practice', rhy: 'practice', rhydone: 'practice', shift: 'practice', shiftdone: 'practice', readp: 'practice', readpdone: 'practice', check: 'practice', checkdone: 'practice', keys: 'practice', keysdone: 'practice', practice: 'practice', hsum: 'practice', beat: 'practice', bsum: 'practice', play: 'play', progress: 'progress', settings: 'settings', songs: 'songs', song: 'songs', lhm: 'songs', recs: 'songs', recplay: 'songs', reccmp: 'songs' };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const fmt = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
export const when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Controls
export const seg = (path, opts, cur) =>
  `<div class="seg">${opts.map(([v, l]) => `<button aria-pressed="${String(v) === String(cur)}" data-act="cfg" data-p="${path}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
export const sw = (path, on) => `<button class="sw" role="switch" aria-checked="${!!on}" data-act="tog" data-p="${path}"></button>`;
const row = (t, m, right) => `<div class="row"><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</div>`;
const tapRow = (act, t, m, right) => `<button class="row" ${act}><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</button>`;

export const midiOk = (m) => !!(m.inputId && m.inputs.find((i) => i.id === m.inputId && i.connected));
export const midiName = (m) => { const i = m.inputs.find((x) => x.id === m.inputId); return i ? i.name : ''; };
export const chip = (m) => `<button class="chip" data-go="connect" data-chip><span class="dot ${midiOk(m) ? '' : 'off'}"></span><span>${esc(midiOk(m) ? midiName(m) : 'No piano')}</span></button>`;
const top = (t, left, right) => `<div class="top">${left || ''}<h1>${t}</h1>${right === undefined ? '' : right}</div>`;
const topChip = (t, m, left) => top(t, left, chip(m));
const back = (to = 'home') => `<button class="btn sq" data-go="${to}" aria-label="Back">‹</button>`;

// Words of a lesson's steps (its header and plan: lessonview.js)
// "Shchedryk (Carol of the Bells), bars 7–8" -> "Shchedryk"
const lessonName = (t) => String(t || '').split(',')[0].split(' (')[0];
const nextLine = (nx) => (nx ? `<p class="meta" style="margin:0">Next: ${esc(nx.title)} · ${nx.min} min<br><span class="wy">${esc(nx.why)}</span></p>` : '');
// Between two steps: what is done, more of the same step, what comes next and why. 0.26.0: the step ended at a natural point (a
// round or try that ended, a lesson's From the start); Keep going stays in it until the next one. 0.104.0: the copper button
// fills and goes on by itself (auto ms), like the one after a clean try.
export function vSesNext(ses, line, auto = 0, at = 0) {
  const b = ses.blocks[ses.block], nx = ses.blocks[ses.block + 1], piece = (x) => x.lad || x.part === 'piece';
  return LS.betweenSheet({
    cap: (piece(b) ? lessonName(b.title) : b.title) + (ses.why === 'next' ? '' : ': done'), line: b.lad ? b.lad.L.goal + '. ' + line : line, auto, at,
    more: b.lad && b.lad.st.end ? 'Another lesson' : 'Keep going',
    next: nx ? { t: piece(nx) ? lessonName(nx.title) : nx.title, s: piece(nx) ? [nx.text, nx.why].filter(Boolean).join('. ') : nx.why || nx.text, min: nx.min, subs: nx.lad ? nx.lad.L.steps.map((x) => x.title + ', ' + x.sub) : null } : null,
  });
}
// The block may close early (too easy, its series passed, six rounds of the same): its minutes go to the next block
// (bonus = that block when it can use them, nx = the block that follows).
export function vSesEarly(ses, line, left, bonus, cap, nx = bonus) {
  return `<p class="cap" style="margin:0">${esc(cap || 'Too easy · step ends early')}</p><div class="h2">${esc(line)}</div><p class="meta" style="margin:0">${bonus ? 'The ' + left + ' min left go to the next step.' : nx ? 'The next step follows.' : 'The lesson can end here.'}</p>${nextLine(nx)}<div class="btns eq"><button class="btn" data-act="ses-keep">Keep going</button></div><div class="btns eq"><button class="btn" data-act="ses-end">End lesson</button>${nx ? `<button class="btn pri lg" data-act="ses-early">Next: ${esc(nx.title)}</button>` : '<button class="btn pri lg" data-act="ses-early">Finish lesson</button>'}</div>`;
}
// Two misses in a row: step back (first option suggested), or keep as is.
export function vSesStep(opts, pick) {
  return `<p class="cap" style="margin:0">Two misses in a row</p><div class="h2">Take a step back, then go up again</div><div class="opts" id="opts">${opts.map((o, i) => `<button class="opt" role="radio" aria-checked="${i === pick}" data-act="ses-pick" data-v="${i}"><span class="rd"></span><div class="g"><div class="t">${esc(o.title)}${i === 0 ? ' <span class="meta">· suggested</span>' : ''}</div><div class="meta">${esc(o.text)}</div></div></button>`).join('')}</div><p class="meta" style="margin:0">Steps back are practice: they do not count against the skill.</p><div class="btns eq"><button class="btn" data-act="ses-keep">Keep as is</button><button class="btn pri lg" data-act="ses-step" data-v="${esc((opts[pick] || opts[0]).id)}" id="stepGo">Try this</button></div>`;
}
// Still hard after the step back: go to what this needs.
export function vSesPrereq(p) {
  return `<p class="cap" style="margin:0">Still hard after the step back</p><div class="h2">Go to what this needs: ${esc(p.title)}</div><p class="meta" style="margin:0">${esc(p.text)}</p><div class="btns eq"><button class="btn" data-act="ses-keep">Keep as is</button></div><div class="btns eq"><button class="btn" data-act="ses-skip">Skip this step</button><button class="btn pri lg" data-act="ses-prereq">Go to ${esc(p.title)}</button></div>`;
}

// The backup mark (S1, backup.js): set by the app; the sidebar shows dot + text, the bottom bar a dot on Settings.
let markFn = null;
export const setMark = (f) => { markFn = f; };
let midiNow = null; // () => S.midi, for the foot of the rail
export const setRail = (f) => { midiNow = f; };
// What the foot of the rail says: the model ("FP-10") fits 56 px, the whole name is in the title.
export const railName = (m) => { if (!m || !midiOk(m)) return 'No piano'; const n = midiName(m); const x = /[A-Z]{1,3}-?\d+\w*/.exec(n); return x ? x[0] : n; };
// The play frame (0.62.0, "Fold landscape screens"): a landscape screen at least 700 px wide (his Fold open, a tablet, a
// computer) plays without scrolling; browse screens get the rail instead of the bottom tab bar.
export const FRAME_Q = '(min-width:700px) and (orientation:landscape)';
// The song screen is the play frame at every size since 0.103.0 (frameview.js).
export const frameOn = () => typeof matchMedia === 'function' && matchMedia(FRAME_Q).matches;

// the drills played in the new frame, and the screens that end a round of one (new look, stage 5)
const DPLAY = ['train', 'read', 'feel', 'beat', 'rhy', 'shift', 'moves', 'chfeel', 'readp', 'check', 'keys', 'lhm', 'rcx', 'rcxdone', 'sread', 'srintro'];
const DEND = ['summary', 'readdone', 'feeldone', 'rhydone', 'shiftdone', 'movesdone', 'chfeeldone', 'readpdone', 'sreaddone', 'checkdone', 'keysdone', 'hsum', 'bsum'];

// lesson = { head, foot }: a lesson runs on this screen (lessonview.js): its header stands above the step, its foot below a drill
export function shell(screen, body, banner, lesson = null) {
  const cur = NAV_OF[screen];
  const mark = (n) => (n === 'settings' && markFn ? `<span class="smwrap">${ic('gear')}${markFn(false)}</span>` : null);
  const items = NAV.map((n) => `<button class="nav" data-go="${n[0]}" aria-label="${n[1]}" title="${n[1]}" ${cur === n[0] ? 'aria-current="page"' : ''}>${mark(n[0]) || ic(n[2])}<span class="lbl">${n[1]}</span></button>`).join('');
  // rcx (the rhythm lesson) and sread (the staff course) are drills too: no tab bar inside a drill (0.62.0, Fold landscape)
  const full = ['train', 'song', 'read', 'feel', 'beat', 'rhy', 'shift', 'moves', 'chfeel', 'readp', 'check', 'keys', 'lhm', 'rcx', 'sread', 'srintro', 'recplay', 'reccmp'].includes(screen) || !!lesson;
  const cls = lesson ? ' les' : DPLAY.includes(screen) ? ' dplay' : DEND.includes(screen) ? ' dend' : screen === 'practice' ? ' dmain' : '';
  // the foot of the rail: the piano (hub.js keeps it up to date when the piano comes or goes)
  const m = midiNow && midiNow(), on = !!m && midiOk(m), pname = on ? midiName(m) : 'No piano';
  const railDev = `<button class="nav dev" data-go="connect" data-rail aria-label="Piano: ${esc(pname)}" title="${esc(pname)}"><span class="dot${on ? '' : ' off'}"></span><span>${esc(railName(m))}</span></button>`;
  return `<aside aria-label="Main" class="side${full ? ' sfull' : ''}">${items}${railDev}</aside><div class="main${cls}">${banner || ''}${lesson ? lesson.head : ''}${body}${lesson ? lesson.foot : ''}${full ? '' : `<nav class="bbar" aria-label="Main">${items}</nav>`}</div>`;
}

// Grand staff with one or two notes. notes = [{ m: midi, name: 'E♭' }]; the name decides the line (E♭ sits on E).
const LET = 'CDEFGAB';
const stepOf = (n) => {
  const li = Math.max(0, LET.indexOf((n.name || 'C')[0])), nat = [0, 2, 4, 5, 7, 9, 11][li];
  const acc = /♯|#/.test(n.name || '') ? 1 : /♭/.test(n.name || '') ? -1 : 0;
  return { st: (Math.round((n.m - acc - nat) / 12) - 5) * 7 + li, acc };
};
// clef 'grand' (default) draws both staves; 'treble' or 'bass' draws one, bigger, with room for ledger lines.
export function staff(notes, clef = 'grand') {
  const one = clef !== 'grand', w = one ? 200 : 250, y = (st) => 75 - st * 5;
  const vb = !one ? `0 0 ${w} 150` : clef === 'treble' ? `5 -8 ${w - 10} 100` : `5 62 ${w - 10} 100`;
  const o = [`<svg class="staff${one ? ' one' : ''}" viewBox="${vb}" role="img" aria-label="${one ? (clef === 'treble' ? 'Treble' : 'Bass') + ' staff' : 'Grand staff'}">`];
  const lines = clef === 'treble' ? [2, 4, 6, 8, 10] : clef === 'bass' ? [-2, -4, -6, -8, -10] : [2, 4, 6, 8, 10, -2, -4, -6, -8, -10];
  for (const st of lines) o.push(`<line class="sl" x1="10" x2="${w - 10}" y1="${y(st)}" y2="${y(st)}"/>`);
  const [t0, t1] = clef === 'treble' ? [25, 65] : clef === 'bass' ? [85, 125] : [25, 125];
  o.push(`<line class="sl" x1="10" x2="10" y1="${t0}" y2="${t1}"/><line class="sl" x1="${w - 10}" x2="${w - 10}" y1="${t0}" y2="${t1}"/>`);
  if (clef !== 'bass') o.push('<path class="clef" transform="translate(20,25)" d="M9,54 C5,58 12,63 14,56 L10,-6 C9,-15 17,-17 17,-6 C17,5 2,13 2,27 C2,38 11,43 16,40 C23,36 21,26 14,25 C8,24 5,31 10,35"/>');
  if (clef !== 'treble') o.push('<path class="clef" transform="translate(20,85)" d="M5,12 C4,4 15,1 19,9 C23,19 12,29 3,35"/><circle class="cd" cx="25.5" cy="97" r="2.8"/><circle class="cd" cx="48" cy="90" r="2.2"/><circle class="cd" cx="48" cy="100" r="2.2"/>');
  notes.forEach((n, i) => {
    const { st, acc } = stepOf(n), x = one ? 128 : w / 2 + 10 + (notes.length > 1 ? (i - 0.5) * 50 : 0);
    const led = st === 0 ? [0] : st > 10 ? [...Array(Math.floor((st - 10) / 2))].map((_, k) => 12 + k * 2) : st < -10 ? [...Array(Math.floor((-st - 10) / 2))].map((_, k) => -12 - k * 2) : [];
    for (const l of led) o.push(`<line class="sl" x1="${x - 13}" x2="${x + 13}" y1="${y(l)}" y2="${y(l)}"/>`);
    if (acc) o.push(`<text class="acc" x="${x - 19}" y="${y(st) + 6}">${acc > 0 ? '♯' : '♭'}</text>`);
    o.push(`<ellipse class="nh" cx="${x}" cy="${y(st)}" rx="7.2" ry="5.2" transform="rotate(-20 ${x} ${y(st)})"/>`);
  });
  return o.join('') + '</svg>';
}

// Today (0.104.0): todayview.js
const LOCK_I = '<svg class="lock-i" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const offline = (m) => (midiOk(m) ? '' : `<div class="banner neg"><div class="g"><b>Piano not connected.</b> Connect it, or play on the on-screen keys.</div><button class="btn" data-go="connect">Connect</button></div>`);
export const vHome = (S, T) => topChip('Today', S.midi) + TV.vToday(S, T, offline(S.midi));
// End of a lesson (or a past one opened from History), and of a sitting of one song
export const vSesDone = (S, D, rows) => top('Lesson' + (D.rec.done === false ? ', ended early' : ''), back(D.fresh ? 'home' : 'history'), '') + TV.vSesEnd(D.rec, rows, { fresh: !!D.fresh, moved: E.movedOf(D.rec), when: D.fresh ? '' : E.whenText(D.rec.t, Date.now(), new Date(D.rec.t).getTimezoneOffset()) });
export const vGuideDone = (x) => top('Lesson', '<button class="btn sq" data-act="gd" data-x="back" aria-label="Back">‹</button>', '') + TV.vSitEnd(x);

// Skill map: six tracks, the steps around the current one (or all), a legend; tap a skill for its sheet.
export function vSkillSheet(x) {
  return `<p class="cap" style="margin:0">${esc(x.track)} · step ${x.s.step} · ${esc(x.stepTitle)}</p><div class="h2">${esc(x.s.title)}</div><div class="lad lad2">${x.ladder.map((l, i) => `<div class="lstep ${l.c}"><span class="lnum">${l.c === 'done' ? '✓' : l.c === 'lock' ? LOCK_I : i + 1}</span><div class="g"><div class="t">${l.t}</div>${l.m ? `<div class="meta">${esc(l.m)}</div>` : ''}</div></div>`).join('')}</div>
   <div class="meta"><b style="color:var(--ink);font-weight:500">Practiced when:</b> ${esc(x.series)}</div>${x.opens.length ? `<div class="meta"><b style="color:var(--ink);font-weight:500">Opens:</b> ${esc(x.opens.join(', '))}</div>` : ''}
   <div class="btns eq"><button class="btn" data-act="sheet" data-v="">Close</button><button class="btn pri" data-act="skill-go" data-v="${esc(x.s.id)}" ${x.can ? '' : 'disabled'}>Practice now</button></div>`;
}

export function vOldSheet(rec, title) {
  const res = (b) => { const r = b.res; return !r ? 'not reached' : r.n !== undefined ? r.ok + ' of ' + r.n : r.runs !== undefined ? r.runs + ' tries, ' + (r.clean || 0) + ' clean' : '—'; };
  return `<p class="cap" style="margin:0">Old course · ${esc(when(rec.t))}</p><div class="h2">Lesson ${rec.n}${title ? ' · ' + esc(title) : ''}</div><div class="rows" style="margin:0">${(rec.blocks || []).map((b) => `<div class="row"><div class="g"><div class="t">${esc(b.title || b.id)}</div><div class="meta">${esc(b.text || '')}</div></div><span class="meta">${esc(res(b))}</span></div>`).join('')}</div><div class="meta">Recorded by the old course and kept as it was. ${rec.extra ? 'Extra lesson.' : rec.passed ? 'Passed.' : rec.done === false ? 'Ended early.' : 'Not passed.'}</div><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Close</button></div>`;
}

// All 24 lessons by week: done, today, later.
export function vLessons(S, T) {
  const passed = new Set(T.hist.filter((x) => x.passed).map((x) => x.n));
  const card = (l) => { const stt = passed.has(l.n) ? 'done' : l.n === T.cur ? 'now' : 'lock'; return `<div class="lcard ${stt}"><small>${stt === 'done' ? 'Done' : stt === 'now' ? 'Today' : 'Lesson'} · ${l.n}</small><b>${esc(l.title)}</b><small class="m">${esc(E.WARM_TITLE[l.warm] || 'Warm-up of your choice')} · ${esc(l.songTitle)}</small></div>`; };
  return top('Lessons', back(), '<button class="btn" data-go="warmups">Warm-ups</button>') + `<div class="scroll">${E.WEEKS.map((w, k) => `<p class="cap" style="margin:8px 4px 0">Week ${k + 1} · ${esc(w)}</p><div class="lgrid">${T.lessonList.slice(k * 6, k * 6 + 6).map(card).join('')}</div>`).join('')}
   <div class="meta" style="padding:0 4px">The next lesson opens when the new material of the current one is steady. Until then the lesson repeats with another warm-up.</div></div>`;
}

// Warm-up library. open = ids (without "wu-") already used in lessons; the rest can be listened to and tried too.
export function vWarmups(S, groups) {
  const name = (w) => (w.circle !== undefined ? 'Circle progression' : w.title);
  const what = (w) => (w.circle !== undefined ? w.chords.join(' – ') + ' · ' + w.what : w.what);
  const rowOf = ({ w, tag, line }) => `<div class="wurow"><div><div class="t">${esc(name(w))}${tag ? ` <span class="stag">${esc(tag)}</span>` : ''}</div><div class="d">${esc(what(w))}</div><div class="d">${esc(line)}</div></div><div class="btns"><button class="btn${S.pv && S.pv.id === w.id ? '' : ' pri'}" data-act="preview" data-id="${esc(w.id)}">${S.pv && S.pv.id === w.id ? 'Stop' : 'Listen'}</button><button class="btn" data-act="song-open" data-id="${esc(w.id)}" data-hands="${w.hands || 'R'}" data-warm="1">Play</button></div></div>`;
  return top('Warm-ups', back(), '') + `<div class="scroll"><div class="grid g2">${groups.map((g) => `<div class="blk"><p class="cap">${esc(g.title)}</p>${g.rows.map(rowOf).join('')}</div>`).join('')}
   <div class="blk"><p class="cap">How warm-ups are picked</p><div class="meta">A lesson's warm-up follows the skill you work on or the pattern your piece needs next. All warm-ups stay open in Drills › Warm-ups; nothing is removed.</div></div></div>
   <div class="meta" style="padding:0 4px">Warm-ups are not scored. Play with the metronome; after two even rounds the tempo goes up by itself. Listen plays through your piano when a MIDI output is selected, otherwise through this device.</div></div>`;
}

// End of a lesson. D = { rec, sum } from the engine (lessonSummary).
export function vLessonDone(S, D) {
  const { rec, sum } = D;
  const line = (cap, text) => `<div class="sumrow"><small>${cap}</small>${esc(text)}</div>`;
  return top((rec.extra ? 'Extra lesson' : 'Lesson ' + rec.n) + ' · ' + (rec.done ? 'done' : 'ended early'), back(), '') + `<div class="scroll"><div class="grid g21"><div class="blk">
    <p class="cap">${Math.max(1, Math.round(rec.ms / 60000))} min · ${rec.blocks.filter((b) => b.res).length} steps${rec.passed ? ' · lesson passed' : ''}</p>
    ${line('Better', sum.better)}${line('Still weak', sum.weak)}${line('Tomorrow', sum.tomorrow)}
    <div class="btns" style="margin-top:14px"><button class="btn pri" data-go="home">Done</button><button class="btn" data-go="lessons">All lessons</button></div></div>
   <div class="blk"><p class="cap">Steps</p><div class="rows" style="margin:0">${sum.blocks.map((b) => row(esc(b.title), esc(b.text), `<span class="meta">${esc(b.line)}</span>`)).join('')}</div></div></div></div>`;
}

export function vPath(S, path) {
  const chipOf = (p) => `<span class="lvchip ${p.state === 'done' ? 'lv2' : p.state === 'now' ? 'lv1' : ''}">${p.state === 'done' ? 'Done' : p.state === 'now' ? 'Now' + (p.of > 1 ? ' · ' + p.got + '/' + p.of : '') : p.soon ? 'Not in the app yet' : 'Later'}</span>`;
  return top('Your path', back(), '') + `<div class="scroll"><div class="blk flush">${path.stages.map((p, i) => row(`${i + 1} · ${esc(p.title)}`, `${esc(p.what)}<br><b>To move on:</b> ${esc(p.crit)}`, chipOf(p))).join('')}</div>
   <div class="meta" style="padding:0 4px">Drills and Songs stay open at every stage. The path only decides what Today suggests.</div></div>`;
}

// a round since 0.16.0 also has ni / oki (independent answers only): that share is shown; older rounds show their own

export function vConnect(S) {
  const m = S.midi;
  let body;
  if (!m.supported) {
    body = `<div class="blk"><div class="h2">This browser cannot talk to a piano</div><p class="meta" style="margin:6px 0 12px">Web MIDI is missing in Safari and Chrome on iPad and iPhone. Open this page in a MIDI browser, or use Chrome on Android or Windows.</p><div class="chips"><span class="chip acc">iPad: MIDIWeb Browser</span><span class="chip">Android, Windows: Chrome</span></div><div class="btns" style="margin-top:14px"><button class="btn pri" data-go="play">Play on screen</button></div></div>`;
  } else if (!m.access) {
    body = `<div class="blk"><div class="h2">Allow MIDI access</div><p class="meta" style="margin:6px 0 12px">${m.error ? midiErr(m.error) : 'The browser will ask for permission to use MIDI devices. Tap Allow, then pick your piano.'}</p><div class="btns"><button class="btn pri" data-act="midi-connect">Allow MIDI</button></div></div>`;
  } else if (!m.inputs.length) {
    const steps = [['Piano is on, Bluetooth is on', 'FP-10: hold the Bluetooth button until the light blinks.'], ['iPad', 'Pair inside the MIDI browser (Bluetooth MIDI dialog), then reload.'], ['Android', 'Connect in the Roland app or use a USB cable, then reload.'], ['Windows', 'Use a USB cable; Bluetooth MIDI is unreliable here.']];
    body = `<div class="blk"><div class="h2">No piano found</div><p class="meta" style="margin:6px 0 0">Check these in order:</p></div><div class="blk flush">${steps.map((s) => row(s[0], s[1])).join('')}</div><div class="btns"><button class="btn pri" data-act="midi-scan">Scan again</button><button class="btn ghost" data-go="play">Play on screen</button></div>`;
  } else {
    const opt = (list, cur) => list.map((p) => `<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''} ${p.connected ? '' : 'disabled'}>${esc(p.name)}${p.connected ? '' : ' (offline)'}</option>`).join('');
    body = `<div class="blk"><div style="display:flex;align-items:center;gap:10px"><span class="dot ${midiOk(m) ? '' : 'off'}"></span><div class="h2">${esc(midiName(m) || 'No input selected')}</div></div><div class="meta" style="margin:4px 0 12px">${midiOk(m) ? 'Input ready' + (m.outputId ? ', output ready' : ', no output') : 'Choose an input below.'}</div><div class="btns"><button class="btn" data-act="midi-test" ${m.outputId ? '' : 'disabled'}>Test sound</button><button class="btn" data-go="play">Open diagnostics</button></div></div>
    <div class="blk flush">${row('Input', '', `<select data-act="midi-in" aria-label="MIDI input">${opt(m.inputs, m.inputId)}</select>`)}${row('Output', 'Used by Test sound', `<select data-act="midi-out" aria-label="MIDI output"><option value="">None</option>${opt(m.outputs, m.outputId)}</select>`)}</div>`;
  }
  return top('Connect piano', back(), '') + `<div class="scroll"><div class="grid g2"><div class="grid">${body}<div class="blk"><p class="cap">No piano</p><div class="meta">Tap the on-screen keys, or press A S D F G H J (C4 to B4) and W E T Y U (black keys) on a keyboard.</div></div></div></div></div>`;
}

// what to do, by the kind of round
const TRAIN_T = { note: 'Play this note', interval: 'Play the two notes', chord: 'Play this chord', build: 'Build this chord', weak: 'Play your weak points', mix: 'Play what is asked', again: 'Play the ones you missed' };
export function vTrain(S, cfg) {
  const R = S.round;
  return dframe({
    close: 'data-go="practice"', title: TRAIN_T[R.kind] || KIND_LABEL[R.kind] || 'Play', goal: '<span id="pcount" class="num"></span> · first try counts', chip: chip(S.midi),
    why: '<button class="ib q" data-act="why" id="whyBtn" aria-label="I don\'t understand" title="I don\'t understand" hidden>?</button>',
    stage: '<div class="prompt"><div class="k" id="tk"></div><div id="th"></div><div id="tstaff"></div><div class="big" id="tt"></div><div class="pchips" id="tp"></div><div class="s" id="ts"></div></div>',
    line: '<div class="fb" id="tf">&nbsp;</div>', kb: dkb(),
    left: '<button class="btn" data-act="hint" id="hintBtn">Hint</button><button class="btn" data-act="listen" id="listenBtn">Listen</button>',
    right: '<button class="btn" data-act="skip">Skip</button><button class="btn pri" data-act="next" id="nextBtn" hidden>Next</button>',
    plate: psec('', `<div class="frow"><span class="g">Right first try<small id="sAccL">first-try accuracy</small></span><span class="kpi num" id="sAcc2">—</span></div><div class="stats"><span id="sAcc"></span><span id="sMed"></span></div><div class="frow"><span class="g">Auto-next<small>Move on after a correct answer</small></span>${sw('autoNext', cfg.autoNext)}</div>`) + psec('Answers', '<div id="alog"></div>'),
  });
}

export function answersLog(results) {
  return results.slice(-8).reverse().map((r) => `<div class="row" style="min-height:40px"><div class="g">${esc(r.title)}</div><span class="meta num">${r.again ? 'again · ' : ''}${r.skipped ? 'skipped' : fmt(r.ms)}</span><span style="color:var(--${r.first ? 'pos' : 'neg'});width:14px;text-align:right">${r.first ? '✓' : '×'}</span></div>`).join('');
}

export function vSummary(S, cfg) {
  const R = S.round;
  const firsts = R.results.filter((r) => r.first).length;
  const med = E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms));
  const seen = new Set();
  const slow = R.results.filter((r) => !r.first || r.ms > 2500).sort((a, b) => b.errs - a.errs || b.ms - a.ms).filter((r) => !seen.has(r.key) && seen.add(r.key)).slice(0, 6);
  const missed = R.results.some((r) => !r.first);
  return top('Round done', back(), '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="blk"><p class="cap">${KIND_LABEL[R.kind]}</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><div><div class="kpi num">${pct(firsts, R.results.length)}</div><div class="meta">first try</div></div><div><div class="kpi num">${med ? fmt(med) : '—'}</div><div class="meta">median</div></div><div><div class="kpi num">${firsts}/${R.results.length}</div><div class="meta">clean</div></div></div></div>
   <div class="blk"><p class="cap">Missed or slow</p>${slow.length ? `<div class="chips">${slow.map((r) => `<span class="chip acc">${esc(r.title)} · ${r.skipped ? 'skipped' : fmt(r.ms)}</span>`).join('')}</div>` : '<div class="empty">Everything was quick and clean.</div>'}</div>
   <div class="btns eq">${S.ses && S.ses.on ? '' : '<button class="btn" data-go="home">Home</button>'}${missed ? '<button class="btn pri" data-act="start-again">Practice these now</button>' : ''}<button class="btn${missed ? '' : ' pri'}" data-act="start" data-kind="${R.kind === 'again' ? 'mix' : R.kind}">Another round</button></div>
  </div></div></div>`;
}

// Read notes: the staff, the letter buttons, one line of feedback. Painted by paintRead (app.js), never re-rendered per answer.
export function vRead(S, cfg) {
  return dframe({
    close: 'data-go="practice"', title: 'Name the note', goal: '<span id="pcount" class="num"></span> · tap the letter, no piano needed', why: true,
    stage: '<div class="prompt"><div class="k" id="rk"></div><div id="rstaff"></div><div class="s" id="rs"></div></div>',
    line: '<div class="fb" id="rf">&nbsp;</div>',
    kb: `<div class="pad" id="rpad">${E.LETTERS.map((l) => `<button class="lt" data-act="read-ans" data-v="${l}" aria-label="${l}">${l}</button>`).join('')}</div>`,
    right: '<button class="btn" data-act="read-skip" id="rskip">Don\'t know</button>',
    plate: psec('', `<div class="frow"><span class="g">Right first try</span><span class="kpi num" id="sAcc2">—</span></div><div class="stats"><span id="rAcc"></span><span id="rMed"></span></div>`) + psec('Answers', '<div id="alog"></div>'),
  });
}

export function vReadDone(S, cfg, data) {
  const R = S.read, rs = R.results, own = rs.filter((r) => !r.again);
  const firsts = own.filter((r) => r.first).length;
  const med = E.median(rs.filter((r) => !r.skipped).map((r) => r.ms));
  const seen = new Set();
  const slow = rs.filter((r) => !r.first || r.ms > 2500).sort((a, b) => b.errs - a.errs || b.ms - a.ms).filter((r) => !seen.has(r.key) && seen.add(r.key)).slice(0, 6);
  const missed = rs.some((r) => !r.first), rp = E.readProgress(data.items, cfg.read.clef);
  return top('Round done', back(), '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="blk"><p class="cap">Read notes</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><div><div class="kpi num">${pct(firsts, own.length)}</div><div class="meta">first try</div></div><div><div class="kpi num">${med ? fmt(med) : '—'}</div><div class="meta">median</div></div><div><div class="kpi num">${own.length}</div><div class="meta">notes</div></div></div></div>
   <div class="blk"><p class="cap">Missed or slow</p>${slow.length ? `<div class="chips">${slow.map((r) => `<span class="chip acc">${esc(r.title)} · ${r.skipped ? 'skipped' : fmt(r.ms)}</span>`).join('')}</div>` : '<div class="empty">Everything was quick and clean.</div>'}</div>
   <div class="blk"><p class="cap">Where you are</p><div class="h2">${rp.done ? 'All ' + rp.all + ' notes known' : esc(rp.title) + ' · ' + rp.got + ' of ' + rp.of + ' known'}</div><div class="bar" style="margin:10px 0 0"><i style="width:${Math.round((rp.total / rp.all) * 100)}%"></i></div></div>
   <div class="btns eq"><button class="btn" data-go="home">Home</button>${missed ? '<button class="btn pri" data-act="read-again">Practice these now</button>' : ''}<button class="btn${missed ? '' : ' pri'}" data-act="start" data-kind="read">Another round</button></div>
  </div></div></div>`;
}

// Drills: the list and the picked drill (drillsview.js). X = what app/drills.js works out: { h, sr, course, rc, rhy }.
export function vPractice(S, cfg, data, X = {}) {
  return topChip('Drills', S.midi) + DR.vDrills(S, cfg, data, X, feelSel);
}

export function vPlay(S) {
  const m = S.midi;
  return topChip('Free play', m) + `<div class="scroll fplay"><div class="fpname"><div class="fpbig" id="pc">Play any keys</div><div class="chips" id="ph"></div></div>
   <div class="kb" id="kbw"></div>
   <button class="tlink fpconn" data-act="sheet" data-v="freeconn" aria-haspopup="dialog"><span id="pconn">Connection: ${esc(midiOk(m) ? midiName(m) : 'No piano')}</span>${ICON.right}</button></div>`;
}

// Free play › Connection: what the piano sends, and the three actions on it.
export const connSheet = () => plateBody('freeconn', 'Connection', `<p class="meta" id="pstat"></p><div class="code" id="pl" style="max-height:40vh"></div><div class="btns"><button class="btn" data-act="midi-test">Test output</button><button class="btn" data-act="clear">Clear stuck notes</button><button class="btn" data-act="copylog">Copy log</button></div>`);

export function playStatus(m) {
  if (!m.supported) return 'Web MIDI is not available in this browser. On-screen keys and QWERTY still work.';
  if (!m.access) return 'MIDI access not granted yet. Open Connect to allow it.';
  return midiOk(m) ? 'Input: ' + midiName(m) + ' · output: ' + ((m.outputs.find((o) => o.id === m.outputId) || {}).name || 'none') : 'No piano found. Open Connect.';
}

// Time as "2 h 05 min", "42 min", "<1 min". Total time never rounds a minute up to a fake hour.
export function dur(ms) {
  const m = Math.floor((ms || 0) / 60000);
  if (m < 1) return ms > 0 ? '<1 min' : '0 min';
  return m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min' : m + ' min';
}
function installRow(S) {
  const i = S.install ? S.install() : {};
  if (i.standalone) return row('Install app', 'Running as an installed app', '<span class="meta">Installed</span>');
  if (i.canInstall) return tapRow('data-act="install"', 'Install app', 'Add Piano to the home screen, works offline', '<span class="meta">›</span>');
  if (i.ios) return row('Install app', 'Share › Add to Home Screen. Web MIDI does not work in iOS Safari or its installed app; use a MIDI browser for the piano.', '');
  return row('Install app', 'Use the browser menu › Install app or Add to Home screen', '');
}

// Metronome on piano (0.13.0, trial): who clicks, a status line, and a test once a Roland piano answered.
function pianoMetroRows(S, cfg) {
  const m = S.midi, p = S.pm ? S.pm() : { phase: 'off' };
  const from = [['piano', 'Piano'], ['phone', 'Phone']].map(([v, n]) => `<button data-act="pm-tog" data-v="${v}" aria-pressed="${(v === 'piano') === !!cfg.pianoMetro}">${n}</button>`).join('');
  let meta;
  if (!cfg.pianoMetro) meta = m.sysexErr ? 'Piano control was not allowed. Tap the lock icon next to the address › Permissions › MIDI › Allow, then pick Piano again.' : 'Piano is a trial for Roland pianos: songs use its own metronome, and the app sets the tempo.';
  else if (!m.supported || !m.access) meta = 'Connect the piano first.';
  else if (!m.sysex) meta = 'Waiting for piano control permission.';
  else if (!midiOk(m) || !m.outputId) meta = 'Choose the piano as input and output.';
  else if (p.phase === 'ask') meta = 'Asking the piano…';
  else if (p.phase === 'none') meta = 'No Roland piano answered. Songs use the app click.';
  else if (p.ready) meta = esc(p.name) + ' answered' + (p.rtt != null ? ' · round trip ' + p.rtt + ' ms' : '') + (p.read != null ? ' · its metronome reads ' + (p.read ? 'on' : 'off') : '') + '. Songs: the Metronome switch now uses the piano.';
  else meta = 'Waiting for the piano.';
  return row('Click comes from', meta, `<div class="seg" role="group" aria-label="Click comes from">${from}</div>`) + (cfg.pianoMetro && p.ready ? tapRow('data-act="pm-test"', 'Test the piano click', '8 clicks at 80 bpm', '<span class="meta">›</span>') : '');
}

const midiErr = (e) => e === 'InvalidStateError'
  ? 'Chrome could not start MIDI (InvalidStateError). The Android MIDI service is stuck. In MIDI BLE Connect tap the red cross next to the piano and connect it again, close Chrome completely (recent apps, swipe away), open Piano, tap Allow MIDI.'
  : e === 'SecurityError' || e === 'NotAllowedError'
    ? 'MIDI is blocked for this site. Tap the lock icon next to the address, Permissions, allow MIDI, then try again.'
    : 'Access failed: ' + esc(e) + '. Allow MIDI in the site settings of this browser, then try again.';

export function vSettings(S, cfg) {
  const h = (t) => `<div class="sech"><h2>${t}</h2></div>`, go = '<span class="meta">›</span>';
  const tap = (act, t, m) => tapRow(act, t, m, go);
  const lat = cfg.lat && cfg.lat.ms != null ? `${cfg.lat.ms} ms, measured` : 'Not measured. Do it once for each device';
  const left = h('Lessons') + row('Go on after a right answer', '', sw('autoNext', cfg.autoNext)) + row('Offer a break', 'When playing gets worse', sw('breakOffer', cfg.breakOffer !== false))
    + row('Notes in a round', '', seg('round', [[10, '10'], [20, '20'], [30, '30']], cfg.round)) + row('Black keys', '', seg('blackNames', [['sharp', 'C♯'], ['flat', 'D♭'], ['both', 'Both']], cfg.blackNames))
    + row('Chord keys may be apart', '', seg('window', [[150, '150'], [250, '250'], [400, '400 ms']], cfg.window)) + row('A song step is done after', 'Clean tries in a row, for Notes and for Rhythm', seg('song.solid', [[2, '2'], [3, '3'], [5, '5'], [8, '8']], cfg.song.solid))
    + (S.recSet ? S.recSet() : '');
  const dev = midiOk(S.midi);
  const right = h('Piano') + tapRow('data-go="connect"', `<span class="dot ${dev ? '' : 'off'}"></span> ${esc(dev ? (midiName(S.midi) || 'Piano') + ' is connected' : 'No piano')}`, '', go)
    + pianoMetroRows(S, cfg)
    + row('Sound delay', '<span id="latMeta">' + lat + '</span>', '<button class="btn" data-act="sg" data-x="cal">Measure</button>')
    + tap('data-act="mictest"', 'Test the microphone', 'Check how this phone records the piano')
    + (S.recSet2 ? S.recSet2() : '')
    + h('Data') + BK.blockHtml(S.bk, S)
    + tap('data-act="sheet" data-v="export"', 'Back up as a file', 'Copy as JSON or save a file') + tap('data-act="sheet" data-v="import"', 'Restore', 'Adds to what is here, deletes nothing')
    + tap('data-act="export-stats"', 'Export all statistics', 'Every attempt and setting as JSON, for analysis') + row('Key history', arcLine(S.arcInfo), '')
    + h('App') + installRow(S) + row('Version ' + APP_VERSION, S.checking ? 'Checking…' : S.newVersion ? 'Update ready' : 'Up to date', '<button class="btn" data-act="check-update">Check</button>')
    + (S.newVersion ? tap('data-act="reload"', 'Update now', 'Reload with the new version') : '');
  return topChip('Settings', S.midi) + `<div class="scroll two sgx"><div class="pn">${left}</div><div class="pn">${right}</div></div>`;
}

// Settings › Data (0.39.0): where the song attempts are kept on this device.
function arcLine(a) {
  if (!a || a.state === 'opening') return 'Opening…';
  if (a.state === 'on') return a.n + ' song attempt' + (a.n === 1 ? '' : 's') + ' kept with every key on this device' + (a.persisted === false ? ' · the browser may clear it when space runs low' : '');
  if (a.state === 'error') return 'The archive failed to open: only the newest ' + E.MAX_RUNS + ' tries are kept';
  return 'This browser keeps no archive: only the newest ' + E.MAX_RUNS + ' tries are kept';
}

export function vSheet(S, d) {
  const s = S.sheet;
  if (!s) return '';
  const body = {
    export: `<div class="h2">Back up progress</div><p class="meta" style="margin:0">Each device keeps its own data. Copy this and restore it on another device: notes, drills, songs and settings.</p><textarea class="code" id="sheetText" readonly>${esc(E.toBackup(d, S.backupExtra ? S.backupExtra() : null))}</textarea><p class="meta" style="margin:0">Save as file also carries the whole key history of every song attempt.</p><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Close</button><button class="btn" data-act="backup-file">Save as file</button><button class="btn pri" data-act="copyjson">Copy JSON</button></div>`,
    import: `<div class="h2">Restore</div><p class="meta" style="margin:0">Paste a backup or a full stats file. Newer records win per item and per song; nothing on this device is deleted. Settings come from the backup, except the piano connection and delay of this device.</p><textarea class="code" id="sheetText" placeholder="Paste JSON here"></textarea><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Cancel</button><button class="btn" data-act="restore-file">Open file</button><button class="btn pri" data-act="merge">Merge</button></div>`,
    xstats: `<div class="h2">Export full stats</div><p class="meta" style="margin:0">A JSON file for analysis: every setting, task and song summary, and the song attempts with every key.${S.arcInfo && S.arcInfo.state === 'on' ? ' ' + S.arcInfo.n + ' attempts are kept on this device.' : ''}</p><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Cancel</button><button class="btn" data-act="export-stats" data-v="all">Everything</button><button class="btn pri" data-act="export-stats" data-v="${E.HIST_DAYS}">Last ${E.HIST_DAYS} days</button></div>`,
    done: `<div class="h2">Merged</div><p class="meta" style="margin:0">${S.mergeInfo}</p><div class="btns eq"><button class="btn" data-act="undo-merge">Undo</button><button class="btn pri" data-act="sheet" data-v="">Done</button></div>`,
  }[s];
  return `<div class="sheetbg" data-act="sheet" data-v="" data-bg><div class="sheet">${body}</div></div>`;
}

/* ---------- By feel (0.12.0): Drills > Find keys by feel ---------- */
export const feelSel = (S, lad) => Math.max(0, Math.min(S.feelSel == null ? lad.open - 1 : S.feelSel, lad.open - 1));

// Drill screen: the frame only. app.js paints #feel (feelCard) and the counters on every beat.
export function vFeel(S) {
  const D = S.feel;
  return dframe({
    close: 'data-act="feel-close"', title: 'Play it on the beat, eyes on the screen', goal: `<span id="pcount" class="num"></span> · <span class="chip acc num bpm">${D.bpm} bpm</span>`, why: true,
    stage: '<div class="blk feel" id="feel"></div>',
    left: '<button class="btn" data-act="feel-pause" id="pauseBtn">Pause</button>',
    plate: psec('', '<div class="frow"><span class="g">Clean so far</span><span class="kpi num" id="sAcc2">—</span></div><div class="frow"><span class="g">Under 1 s</span><span class="kpi num" id="sFast">—</span></div><div class="stats"><span id="sAcc"></span><span id="sMed"></span></div>')
      + psec('Answers', '<div id="alog"><div class="empty">Each answer shows here with its time.</div></div>'),
  });
}

const feelName = (m, bn) => E.pcName(m % 12, bn).replace(' / ', '/');
const feelId = (m, bn) => feelName(m, bn) + E.octaveOf(m);
const handTag = (h) => (h === 'r' ? '<span class="hand r">Right hand</span>' : '<span class="hand l">Left hand</span>');
// Small keyboard of the step's octaves, only after a miss: target orange, a wrong key inside it red.
function feelKb(step, target, wrong) {
  const W = 14, H = 52;
  let x = 0, wk = '', bk = '';
  for (const o of E.LADDER[step].oct) for (const pc of [0, 2, 4, 5, 7, 9, 11]) {
    const m = E.feelMidi(pc, o), cls = m === target ? 'tgt' : m === wrong ? 'bad' : '';
    wk += `<rect class="wk ${cls}" x="${x}" y="0" width="${W}" height="${H}" rx="1.5"/>`;
    if (pc === 0) wk += `<text x="${x + W / 2}" y="${H - 5}">C${o}</text>`;
    if (![4, 11].includes(pc)) { const b = m + 1, bc = b === target ? 'tgt' : b === wrong ? 'bad' : ''; bk += `<rect class="bk ${bc}" x="${x + W - 4.5}" y="0" width="9" height="${H * 0.6}" rx="1"/>`; }
    x += W;
  }
  return `<div class="kb"><svg viewBox="-1 -1 ${x + 2} ${H + 2}">${wk}${bk}</svg></div>`;
}
export const FEEL_C = 2 * Math.PI * 46;
export function feelCard(D, bn) {
  const F = E.FEEL, s = E.LADDER[D.step];
  const ring = (frac, cls) => `<svg viewBox="0 0 100 100"><circle class="tr" cx="50" cy="50" r="46"/><circle class="pr ${cls || ''}" cx="50" cy="50" r="46" stroke-dasharray="${FEEL_C}" stroke-dashoffset="${FEEL_C * (1 - frac)}" id="prg"/></svg>`;
  let h;
  if (D.st === 'count') {
    h = `<div class="k">Get ready · eyes on the screen</div><div class="ring beat" id="ring">${ring(0)}<div class="nname cnt">${D.count}</div></div><div class="fl m">${s.range} · ${D.bpm} bpm · first note on the next beat</div>`;
  } else {
    const x = D.cur, st = D.st, bad = st === 'bad' || st === 'late', c = st === 'ok' ? 'ok' : bad ? 'bad' : '';
    const nm = feelName(x.m, bn), id = feelId(x.m, bn);
    // Quiet after a miss: the keyboard and the answer show only when this same note was missed twice in the round.
    const again = bad && (D.res || []).filter((r) => !r.ok && r.m === x.m).length >= 2;
    const fl = st === 'ok' ? `<div class="fl ok">${fmt(D.ms)}${D.ms < F.UNDER ? ' · under 1 s' : D.ms > F.FAST ? ' · slow' : ''}</div>`
      : st === 'late' ? `<div class="fl bad">Too late${again ? ` · ${id} is here` : ''}</div>`
      : st === 'bad' ? `<div class="fl bad">You played ${esc(feelId(D.wrong, bn))}${again ? ` · ${id} is here` : ''}</div>`
      : '<div class="fl m">Play before the ring closes</div>';
    h = `<div class="k">Step ${D.step + 1} · ${esc(s.t)}</div>${handTag(x.hand)}<div class="ring" id="ring">${ring(D.frac || 0, c)}<div class="nname ${c}${nm.length > 2 ? ' long' : ''}">${esc(nm)}<sub>${E.octaveOf(x.m)}</sub></div></div>${fl}${again ? `<div class="reveal">${feelKb(D.step, x.m, D.wrong)}</div>` : ''}`;
  }
  if (D.paused) h += `<div class="pausebg"><div class="h2">Paused</div><div class="meta">${D.away ? 'No key for 3 notes, so the round waits for you. ' : ''}${D.res.length} of ${D.total} notes played</div><div class="btns"><button class="btn" data-act="feel-end">End round</button><button class="btn pri" data-act="feel-resume">Resume</button></div></div>`;
  return h;
}
export const feelLog = (res, bn) => res.slice(-8).reverse().map((r) => `<div class="row" style="min-height:40px"><div class="g">${esc(feelId(r.m, bn))}</div><span class="meta num">${r.late ? 'late' : fmt(r.ms)}</span><span style="color:var(--${r.ok ? 'pos' : 'neg'});width:14px;text-align:right">${r.ok ? '✓' : '×'}</span></div>`).join('');

export function vFeelDone(S, bn) {
  const F = E.FEEL, M = S.feelSum, s = E.LADDER[M.step], beat = M.beatMs || 60000 / M.bpm, w = DV.tempoWords(M, beat);
  const hist = M.med ? M.hist.concat(M.med) : M.hist.slice(), mx = Math.max(...hist, 2500);
  const bars = hist.map((v, i) => { const now = M.med && i === hist.length - 1; return `<div class="db${now ? ' now' : ''}"><span class="v num">${(v / 1000).toFixed(1).replace('.', ',')}</span><i style="height:${Math.max(6, Math.round((v / mx) * 78))}%"></i><span>${now ? 'Now' : '−' + (hist.length - 1 - i - (M.med ? 0 : -1))}</span></div>`; }).join('');
  const head = M.unlock != null ? `Step ${M.unlock + 1} is open: ${esc(E.LADDER[M.unlock].t)}.${M.up !== M.bpm ? ` And ${M.bpm} → ${M.up} bpm here.` : ''}` : w.head;
  const opens = M.unlock == null && M.step === M.open - 1 && M.step < E.LADDER.length - 1 ? (M.bpm >= F.GOAL ? ` Step ${M.step + 2} opens after a round with at most ${F.SLIP} miss.` : ` Step ${M.step + 2} opens at ${F.GOAL} bpm.`) : '';
  const pri = M.unlock != null ? `<button class="btn pri" data-act="feel-start" data-v="${M.unlock}">Step ${M.unlock + 1}</button><button class="btn" data-act="feel-start" data-v="${M.step}">Stay on step ${M.step + 1}</button>` : `<button class="btn pri" data-act="feel-start" data-v="${M.step}">Another round · ${M.up} bpm</button>`;
  const oct = s.oct.length === 1 ? 'octave ' + s.oct[0] : s.oct.length === 2 ? 'octaves ' + s.oct.join(' and ') : 'octaves ' + s.oct[0] + ' to ' + s.oct[s.oct.length - 1];
  const miss = M.slowList || [];
  return top('Round done', '<button class="btn sq" data-act="feel-back" aria-label="Back">‹</button>', '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="banner ${M.unlock != null ? 'pos' : w.cls}" style="margin:0"><div class="g"><b>${head}</b>${opens}</div></div>
   <div class="blk"><p class="cap">By feel · step ${M.step + 1} · ${esc(s.t)}</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><div><div class="kpi num">${M.ok}/${M.n}</div><div class="meta">clean</div></div><div><div class="kpi num">${M.med ? fmt(M.med) : '—'}</div><div class="meta">median</div></div><div><div class="kpi num">${M.fast}</div><div class="meta">under 1 s</div></div></div></div>
   <div class="blk"><p class="cap">Why the tempo ${w.cap} ${DV.NEW}</p>${DV.beatShare(beat, M.med)}<p class="why">${w.why}</p></div>
   <div class="blk"><p class="cap">Missed or slow</p>${miss.length ? `<div class="chips">${miss.map((r) => `<span class="chip acc">${esc(feelId(r.m, bn))} · ${r.late ? 'late' : r.ok ? fmt(r.ms) : 'wrong key'}</span>`).join('')}</div><p class="meta" style="margin:10px 0 0">Slow means over ${fmt(F.FAST)}.</p>` : '<div class="empty">Everything was on the beat.</div>'}</div>
  </div><div class="grid">
   <div class="blk"><p class="cap">Median time · this step</p>${hist.length ? `<div class="trend dbars">${bars}</div>` : ''}${M.hist.length ? '' : '<p class="meta" style="margin:8px 0 0">Your first round on this step. The trend shows after the next one.</p>'}</div>
   <div class="blk"><p class="cap">Counts toward ${DV.NEW}</p>${row('Key without looking · ' + oct, `Practiced at ${F.PRACTICED} bpm with at most ${F.SLIP} miss`, `<span class="meta num">${Math.min(Math.max(M.bpm, M.up), F.PRACTICED)} of ${F.PRACTICED} bpm</span>`)}${row('Exact key · ' + oct, 'Every first-try answer also goes to the note stats', `<span class="meta num">${M.ok} of ${M.n}</span>`)}</div>
   <div class="btns eq"><button class="btn" data-act="feel-back">Steps</button>${pri}</div>
  </div></div></div>`;
}
