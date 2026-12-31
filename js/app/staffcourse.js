// js/app/staffcourse.js: Staff course: units, help levels and intro cards.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as DSR from '../sreadview.js';
import { mainPiece, sesBlockDone, sesDrillDone, sesNow, sesOwn, syncSk, tzNow } from './today.js';
import { ST } from './state.js';
import { $, S, realSongs, saveData, toast } from './store.js';
import { mst } from './songpaint.js';
import { go, mountKb, show } from './screens.js';
import { tones, touch } from './hub.js';

/* Staff course (0.31.0, Viktor 2026-12-12 "Обучение чтению нотного стана с нуля"): explanations, then notes one by one
   on the piano with six help stages (sread.js), reading drills; a wrong key shows both notes on the staff and keys. */
const SR_GO = { ok: 800, bad: 1500 };

const srDay = () => E.dayOf(Date.now(), tzNow());

const srOpts = () => ({ skillState: (id) => E.skillState(ST.data, id), ready: (id) => { const s = E.skillOf(id); return !s || E.skillReady(ST.data, s); } });

export function courseInfo() {
  syncSk();
  E.srSeed(ST.data, { practiced: (id) => E.isPracticed(ST.data, id) });
  const units = E.srCourse(ST.data, srOpts());
  const pp = srPoolNow();
  return { units, sel: S.srSel && units.some((u) => u.id === S.srSel) ? S.srSel : E.srCurrent(ST.data, srOpts()), seen: E.srState(ST.data).intro, piece: pp ? pp.notes.length : 0 };
}

// The keys a unit plays on: three octaves around its staff (four for both clefs).
const SR_KB = { treble: [48, 83], bass: [36, 71], both: [36, 83] };

export const srKbRange = (u) => (u.kind === 'clefs' || u.kind === 'grand' || u.kind === 'octs' || u.kind === 'two' || u.kind === 'piece' || u.clefs ? SR_KB.both : SR_KB[u.clef || 'treble']);

// Notes from your piece (0.45.0): the notes the attempt engine flags in a piece (wrong keys, hints, long pauses), read
// from the logged tries of all hands. Cached by the log length so Today redraws stay cheap.
let srPoolC = { k: '', v: null };

export function srPoolOf(s) {
  try {
    const log = ST.prog.log || [], k = s.id + '|' + log.length + '|' + (log.length ? log[log.length - 1].t : 0);
    if (srPoolC.k === k) return srPoolC.v;
    const bs = E.bars(s), c = mst(s), T = { notes: [], hesBeats: [], hintSpots: [] };
    for (const h of ['R', 'L', 'B']) { const x = E.trouble(c.list, s, { hands: h, status: c.status, barList: bs }); T.notes.push(...x.notes); T.hesBeats.push(...x.hesBeats); T.hintSpots.push(...x.hintSpots); }
    srPoolC = { k, v: E.srPiecePool(s, T, bs) };
    return srPoolC.v;
  } catch (_) { return null; }
}

// The piece he played last (a real song with tries in the log).
function srPoolNow() {
  const mp = mainPiece();
  if (mp) return srPoolOf(mp);
  const log = ST.prog.log || [], real = realSongs().filter((s) => !s.songOnly);
  for (let i = log.length - 1; i >= 0; i--) { const s = real.find((x) => x.id === log[i].song); if (s) return srPoolOf(s); }
  return null;
}

export function srMountKb(range) {
  if (!ST.kb || ST.kb.lo !== range[0] || ST.kb.hi !== range[1]) mountKb(range, true);
  if (ST.kb && ST.kb.svg) { const vb = ST.kb.svg.viewBox.baseVal, h = Math.max(110, Math.min(190, window.innerHeight * 0.22)); ST.kb.svg.style.maxWidth = Math.round((h * vb.width) / vb.height) + 'px'; ST.kb.svg.style.margin = '0 auto'; }
}

// Start a unit: the explanations it still needs come first (not in a check).
export function srStart(unitId, o = {}) {
  if (unitId === 'pc' && !o.pool) { const p = srPoolNow(); if (!p || !p.notes.length) { toast('No trouble notes in your piece yet'); return; } o = { ...o, pool: p.notes.slice(0, 12) }; }
  syncSk();
  E.srSeed(ST.data, { practiced: (id) => E.isPracticed(ST.data, id) });
  const u = E.srUnit(unitId) || E.srUnit(E.srCurrent(ST.data, srOpts()));
  const due = o.check ? [] : E.srIntrosDue(E.srState(ST.data), u.id);
  if (due.length && !o.noIntro) { srIntroStart(due, { unit: u.id, o }); return; }
  srBegin(u.id, o);
}

function srBegin(unitId, o = {}) {
  const u = E.srUnit(unitId), drill = E.SR_DRILLS.includes(u.kind);
  const R = { tasks: [], day: srDay(), check: !!o.check, pool: o.pool || null, help: !o.check && drill && E.srDrillHelp(ST.data, E.srDK(u)), helpLeft: 0, streak: 0 };
  S.srSel = u.id;
  S.sr = { unit: u.id, R, total: drill ? E.SREAD.DRILL_N : o.check ? E.srCheckLen(u.id, o.n) : E.SREAD.ROUND, res: [], t: null, k: 0, errs: 0, wrong: [], wrongNow: null, shown: false, st: 'wait', tm: 0, fb: '', fbc: '', t0: 0, finished: false, sesRun: o.sesRun || sesNow || null, mix: [], ups: [], downs: [] };
  if (S.screen === 'sread') show('sread'); else go('sread');
}

// Answers that count: without help. A drill round goes on until DRILL_N of them (at most DRILL_MAX tasks).
export const srOwn = (X) => X.res.filter((r) => !(r.dep && r.dep.length));

function srDone() { const X = S.sr, u = E.srUnit(X.unit); return E.SR_DRILLS.includes(u.kind) && !X.R.check ? srOwn(X).length >= X.total || X.res.length >= E.SREAD.DRILL_MAX : X.res.length >= X.total; }

export function srNextTask() {
  const X = S.sr;
  if (!X || X.finished) return;
  clearTimeout(X.tm);
  if (S.ses.on && S.ses.over && sesOwn(X)) return sesBlockDone(); // the block's time is up: stop between two tasks
  if (srDone()) return srFinish();
  const t = E.srNext(ST.data, X.unit, X.R);
  X.R.tasks.push(t);
  Object.assign(X, { t, k: 0, errs: 0, wrong: [], wrongNow: null, shown: false, st: 'wait', fb: '', fbc: '', t0: performance.now(), got: new Map() });
  srMountKb(srKbRange(E.srUnit(X.unit)));
  srPaint();
  if (t.intro) tones([t.m]); // a new note: hear it once
}

const srName = (m, t) => (t && t.kind === 'keysig' ? t.name : t && t.kind === 'acc' ? t.names[t.ms.indexOf(m)] || E.noteName(m) : E.noteName(m));

const srLabel = (nm) => nm.replace('♮', '');

// The staff of the task as drawn now: done notes green, the wanted one in the accent once its name is shown, a wrong
// key as a red note at the height it was played, both named.
function srStaffHtml(X) {
  const t = X.t, help = t.hl <= 2 || X.shown, bad = X.wrongNow, badCol = (m) => ({ m, name: E.noteName(m, /♭/.test(srName(t.m || 0, t)) ? 'flat' : 'sharp'), cls: 'bad', shift: 20, label: E.noteName(m), labelY: undefined });
  const lab = (i, m) => (help || bad != null || X.st === 'done' || i < X.k ? srLabel(srName(m, t)) : '');
  if (t.kind === 'note' || t.kind === 'grand') {
    const col = [{ m: t.m, staff: t.clef, cls: X.st === 'done' ? 'ok' : bad != null || help ? 'tgt' : '', label: lab(0, t.m) }];
    if (bad != null) col.push({ ...badCol(bad), staff: t.clef, label: srLabel(E.noteName(bad)) });
    return DSR.srStaff({ clef: t.kind === 'grand' ? 'grand' : t.clef, cols: [col] });
  }
  if (t.kind === 'line' || t.kind === 'acc') {
    const ms = t.kind === 'line' ? t.notes.map((x) => x.m) : t.ms;
    const cols = ms.map((m, i) => { const c = [{ m, name: t.kind === 'acc' ? t.names[i] : undefined, cls: i < X.k || X.st === 'done' ? 'ok' : i === X.k && (bad != null || help) ? 'tgt' : '', label: lab(i, m) }]; if (i === X.k && bad != null && X.st !== 'done') c.push(badCol(bad)); return c; });
    return DSR.srStaff({ clef: t.clef, cols, caret: X.st === 'done' ? null : X.k });
  }
  if (t.kind === 'octs') {
    const cols = t.ms.map((m, i) => { const c = [{ m, staff: E.clefOf(m), cls: i < X.k || X.st === 'done' ? 'ok' : i === X.k && (bad != null || help) ? 'tgt' : '', label: lab(i, m) }]; if (i === X.k && bad != null && X.st !== 'done') c.push({ ...badCol(bad), staff: E.clefOf(bad) }); return c; });
    return DSR.srStaff({ clef: 'grand', cols, caret: X.st === 'done' ? null : X.k, aria: 'The same note in several octaves' });
  }
  if (t.kind === 'two') {
    const col = t.parts.map((p) => ({ m: p.m, staff: p.clef, cls: X.st === 'done' || X.got.has(p.m) ? 'ok' : help || bad != null ? 'tgt' : '', label: help || bad != null || X.st === 'done' ? E.noteName(p.m) : '' }));
    if (bad != null && X.st !== 'done') col.push({ ...badCol(bad), staff: E.clefOf(bad) });
    return DSR.srStaff({ clef: 'grand', cols: [col], aria: 'A note in each clef' });
  }
  if (t.kind === 'chord') {
    const col = t.ms.map((m) => ({ m, cls: X.st === 'done' || X.got.has(m) ? 'ok' : help || bad != null ? 'tgt' : '', label: '' }));
    if (bad != null && X.st !== 'done') col.push(badCol(bad));
    return DSR.srStaff({ clef: t.clef, cols: [col], aria: 'Notes at once' }) + (help || bad != null || X.st === 'done' ? `<div class="srnames">${t.ms.map((m) => E.noteName(m)).join(' · ')}</div>` : '');
  }
  if (t.kind === 'keysig') {
    const col = [{ m: t.shown, name: E.noteName(t.shown), cls: X.st === 'done' ? 'ok' : bad != null || help ? 'tgt' : '', label: help || bad != null || X.st === 'done' ? t.name : '' }];
    if (bad != null) col.push(badCol(bad));
    return DSR.srStaff({ clef: t.clef, key: t.key, cols: [col] });
  }
  // dir and move: the first note (known), the second to read
  const a = { m: t.a.m, cls: t.kind === 'move' ? 'tgt' : '', label: t.kind === 'move' || X.st === 'done' ? E.noteName(t.a.m) : '' };
  const b = [{ m: t.b.m, cls: X.st === 'done' ? (X.errs ? 'bad' : 'ok') : bad != null ? 'tgt' : '', label: X.st === 'done' || bad != null ? E.noteName(t.b.m) : '' }];
  if (bad != null && X.st !== 'done') b.push(badCol(bad));
  return DSR.srStaff({ clef: t.clef, cols: [[a], b] });
}

const ORD = { 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', 6: '6th', 7: '7th', 8: 'octave' };

const MOVE_WORD = (t) => (t.what === 'interval' ? E.ivlRule(t.n, null, t.up, 'second') : t.what === 'repeat' ? 'The same key again' : (t.what === 'step' ? 'A step ' : 'A skip ') + (t.up ? 'up' : 'down') + (t.what === 'step' ? ': the next white key' : ': over one white key'));

export function srPaint() {
  const X = S.sr;
  if (S.screen !== 'sread' || !X || !X.t) return;
  const t = X.t, help = t.hl <= 2 || X.shown, nm = t.m != null ? srName(t.m, t) : '';
  const say = t.piece && t.kind === 'grand' ? 'From your piece · play this note' : t.piece ? 'From your piece · a new line, left to right' : t.check || t.cold ? 'Check · play this note, no help' : t.kind === 'note' ? (t.intro ? 'New note: ' + nm : t.hl === 1 ? 'Play ' + nm + ' · the lit key' : t.hl === 2 ? 'Play ' + nm : 'Play this note')
    : t.kind === 'grand' ? 'Play this note · grand staff' : t.kind === 'line' ? 'Play the line, left to right' : t.kind === 'chord' ? 'Play the notes together' : t.kind === 'octs' ? 'The same note name in every octave: play them left to right' : t.kind === 'two' ? 'Play both at once: treble with the right hand, bass with the left'
      : t.kind === 'dir' ? 'The second note: higher, lower or the same?' : t.kind === 'move' ? 'From the lit ' + E.noteName(t.a.m) + ': play the second note'
        : t.kind === 'acc' ? 'Play it · mind the ♯ ♭ ♮' : 'Play it in the key · mind the ' + (t.key === 'G' ? '♯' : t.key === 'Gm' ? '♭♭' : '♭') + ' after the clef';
  $('sk').textContent = say;
  const rec = t.nk && E.srNote(E.srState(ST.data), t.nk);
  $('slv').innerHTML = (t.kind === 'note' || t.kind === 'grand') && rec ? DSR.levelDots(rec.lv || 1) + `<span class="meta">${esc2(E.SR_LEVELS[rec.lv || 1])}</span>` : '';
  $('sst').innerHTML = srStaffHtml(X);
  const sub = t.kind === 'note' && t.hl <= 2 ? 'It sits on ' + E.whereText(t.m, t.clef) : t.kind === 'move' && (help || X.st === 'done') ? MOVE_WORD(t)
    : t.kind === 'dir' && help ? 'Is it further up the staff, further down, or on the same line or space?' : t.kind === 'keysig' && help ? E.SR_KEYS[t.key].help
      : t.kind === 'line' ? 'No clock: read, then play. A wrong key waits for the right one' : t.kind === 'octs' && help ? 'All ' + E.noteName(t.ms[0]).replace(/\d/, '') + ': the same place in the staff, one octave apart' : '';
  $('ss').textContent = sub;
  const f = $('sf'); f.className = 'fb ' + X.fbc; f.textContent = X.fb || ' ';
  $('sdir').hidden = t.kind !== 'dir' || X.st === 'done';
  // keys: the wanted key lit while its help is on or after a wrong key; the wrong key red; played ones green
  const want = E.srKeys(t), marks = {}, labels = {};
  if (t.kind === 'move') { marks[t.a.m] = 'tgt'; labels[t.a.m] = E.noteName(t.a.m).replace(/\d/, ''); }
  if (t.hl === 1 || X.shown || X.wrongNow != null) for (const [i, m] of want.entries()) if (t.kind === 'chord' || t.kind === 'two' || i === X.k) { marks[m] = 'tgt'; labels[m] = srLabel(srName(m, t)).replace(/\d/, ''); }
  if (X.wrongNow != null) { marks[X.wrongNow] = 'bad'; labels[X.wrongNow] = E.noteName(X.wrongNow).replace(/\d/, ''); }
  want.slice(0, X.st === 'done' ? want.length : X.k).forEach((m) => { marks[m] = 'ok'; });
  if (t.kind === 'chord' || t.kind === 'two') X.got.forEach((_, m) => { if (want.includes(m)) marks[m] = 'ok'; });
  if (ST.kb) ST.kb.paint(marks, labels);
  $('sshow').disabled = X.st === 'done' || X.shown || t.hl <= 1 || t.kind === 'dir';
  $('snext').hidden = X.st !== 'done';
  const own = srOwn(X), n = X.res.length;
  $('pbar').style.width = Math.min(100, (E.SR_DRILLS.includes(E.srUnit(X.unit).kind) && !X.R.check ? own.length : n) / X.total * 100) + '%';
  $('pcount').textContent = Math.min(n + (X.st === 'done' ? 0 : 1), Math.max(X.total, n + 1)) + ' of ' + X.total;
  $('sAcc').textContent = own.length ? own.filter((r) => r.ok).length + ' of ' + own.length : '—';
  const u = E.srUnit(X.unit);
  $('snotes').innerHTML = DSR.notesList(u.kind === 'notes' ? u.notes.map((m) => { const nk = E.nkOf(u.clef, m); return { name: E.noteName(m), lv: E.srLevel(E.srState(ST.data), nk) }; }) : []);
}

const esc2 = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function srKey(m, on, t) {
  const X = S.sr;
  if (!on || !X || X.finished || !X.t || X.st === 'done' || S.screen !== 'sread') return;
  const task = X.t, want = E.srKeys(task);
  if (task.kind === 'dir') return; // answered with the buttons
  if (task.kind === 'chord' || task.kind === 'two') {
    X.got.set(m, t);
    if (!want.includes(m)) return srWrong(m, want[0]);
    for (const [k, at] of X.got) if (t - at > 1500) X.got.delete(k); // keys struck within 1.5 s count as together
    if (want.every((k) => X.got.has(k))) return srRight(t);
    return srPaint();
  }
  if (m === want[X.k]) {
    X.k++; X.wrongNow = null;
    if (X.k >= want.length) return srRight(t);
    X.fb = ''; X.fbc = '';
    return srPaint();
  }
  srWrong(m, want[X.k]);
}

function srWrong(m, w) {
  const X = S.sr;
  X.errs++; X.wrong.push(m); X.wrongNow = m; X.mix.push([w, m]);
  const nm = srLabel(srName(w, X.t));
  X.fb = E.srWrongText(w, m, nm) + '. Play ' + nm; X.fbc = 'bad';
  srPaint();
}

function srShow() {
  const X = S.sr;
  if (!X || X.st === 'done' || X.shown) return;
  X.shown = true; X.fb = 'Here it is. Play it'; X.fbc = 'warn';
  srPaint();
}

function srDir(v) {
  const X = S.sr;
  if (!X || !X.t || X.t.kind !== 'dir' || X.st === 'done') return;
  const ok = v === X.t.ans;
  if (!ok) X.errs++;
  tones([X.t.a.m, X.t.b.m], 450);
  X.fb = (ok ? 'Right: ' : 'Not quite: ') + (X.t.ans === 'same' ? 'the same note' : 'the second note is ' + (X.t.ans === 'up' ? 'higher' : 'lower') + ', ' + Math.abs(E.srSteps(X.t.a.m, X.t.b.m)) + (Math.abs(E.srSteps(X.t.a.m, X.t.b.m)) === 1 ? ' step' : ' steps'));
  X.fbc = ok ? 'ok' : 'bad';
  srRight(performance.now(), true);
}

// The task is done (the last key right, or the direction answered): log it, move the note's stage, go on.
function srRight(tEnd, dirAnswered = false) {
  const X = S.sr, t = X.t, ms = tEnd - X.t0, ok = !X.errs && !X.shown;
  const shownT = X.shown && t.hl > 2 ? { ...t, hl: 2 } : t;
  const att = E.srAttempt({ t: shownT, now: Date.now(), ms, errs: X.errs, wrong: X.wrong });
  E.logAttempt(ST.data, att);
  const dep = att.dep || [];
  // single staff notes also feed the Read notes stats (weak spots, Progress)
  const notes = t.kind === 'note' || t.kind === 'grand' ? [t.m] : t.kind === 'line' ? t.notes.map((x) => x.m) : [];
  for (const m of notes) if (!(t.clef === 'bass' && m > 60) && E.isReadKey('staff:' + m)) E.recordAnswer(ST.data.items, 'staff:' + m, { ms: notes.length > 1 ? ms / notes.length : ms, errs: X.mix.some(([w]) => w === m) ? 1 : 0, hints: shownT.hl <= 2 ? 1 : 0, skipped: false, wrong: [], dep: dep.length ? dep : null });
  const ch = E.srAnswer(ST.data, shownT, { ok, day: srDay(), now: Date.now(), R: X.R }); // ok = no wrong key; the stage rule knows which help it had
  X.res.push({ key: att.key, ok: ok && shownT.hl >= 3, dep, ms, kind: t.kind });
  if (ch && ch.up) X.ups.push({ nk: ch.nk, lv: ch.lv }); if (ch && ch.down) X.downs.push({ nk: ch.nk, lv: ch.lv });
  touch('task');
  X.st = 'done';
  if (!dirAnswered) {
    const name = ch ? srLabel(E.noteName(E.nkMidi(ch.nk))) : '';
    X.fb = ok ? (shownT.hl >= 3 ? 'Right' : 'Right · with help, it does not count yet') + (ch && ch.up ? ' · ' + name + ': ' + E.SR_LEVELS[ch.lv].toLowerCase() + (ch.lv === 5 && t.kind === 'line' ? ' · check tomorrow' : '') : '')
      : 'Done · not first try' + (ch && ch.down ? ' · ' + name + ': the help comes back' : '');
    X.fbc = ok ? 'ok' : 'warn';
  }
  srPaint();
  const mine = X;
  X.tm = setTimeout(() => { if (S.sr === mine && S.screen === 'sread' && mine.st === 'done') srNextTask(); }, ok ? SR_GO.ok : SR_GO.bad);
}

function srClose() {
  const X = S.sr;
  if (X) { clearTimeout(X.tm); X.finished = true; }
  if (ST.sessDirty || (X && X.res.length)) saveData();
  S.ptab = 'read';
  go('practice');
}

function srFinish() {
  const X = S.sr;
  clearTimeout(X.tm);
  X.finished = true;
  const r = E.srFinish(ST.data, X.unit, X.res, Date.now());
  if (r.entry) E.logAttempt(ST.data, r.entry); // a drill round (a check too) is one result of its series
  ST.data.rounds.push({ t: Date.now(), kind: 'sread', unit: X.unit, n: r.n, ok: r.ok, ni: r.n, oki: r.ok, med: E.median(X.res.map((x) => x.ms)) });
  ST.data.rounds = ST.data.rounds.slice(-300);
  saveData();
  const changes = syncSk(true);
  const u = E.srUnit(X.unit), st = E.srState(ST.data);
  const nameOf = (nk) => E.noteName(E.nkMidi(nk)) + (nk[0] === 'b' && E.nkMidi(nk) === 60 ? ' (bass clef)' : '');
  const mixN = new Map();
  for (const [w, g] of X.mix) { const k = E.noteName(w) + '>' + E.noteName(g); mixN.set(k, (mixN.get(k) || 0) + 1); }
  const practiced = changes.some((c) => c.id === u.skill && c.to === 'P');
  const next = practiced ? E.srCurrent(ST.data, srOpts()) : X.unit;
  const verdict = practiced ? 'Practiced: ' + u.t + '.' : r.n && r.share >= 0.9 ? 'Steady. The help keeps fading.' : r.n ? 'The help stays where you need it.' : 'Next round: less help.';
  S.srSum = {
    unit: X.unit, n: r.n, ok: r.ok, share: r.share, helped: X.res.length - r.n, med: E.median(X.res.map((x) => x.ms)), verdict, next,
    ups: X.ups.map((x) => ({ name: nameOf(x.nk), lv: x.lv })), downs: X.downs.map((x) => ({ name: nameOf(x.nk), lv: x.lv })),
    wait: Object.entries(st.n).filter(([, v]) => v.lv === 5 && v.w === srDay()).map(([nk]) => nameOf(nk)),
    mix: [...mixN.entries()].map(([k, n]) => { const [want, got] = k.split('>'); return { want, got, n }; }).sort((a, b) => b.n - a.n),
    notes: u.kind === 'notes' ? u.notes.map((m) => ({ name: E.noteName(m), lv: E.srLevel(st, E.nkOf(u.clef, m)) })) : [],
  };
  if (sesOwn(X)) return sesDrillDone('Staff course: ' + (r.n ? r.ok + ' of ' + r.n + ' first try' : X.res.length + ' with help'));
  go('sreaddone');
}


// ---- explanation cards ----
// Each card is a few steps; a step waits for a tap on the staff, a key, or a line of keys.
function introSteps(id) {
  const n = (m, o = {}) => ({ m, ...o });
  switch (id) {
    case 'staff': return [
      { say: 'Tap the five lines from the bottom up: 1, 2, 3, 4, 5', clef: 'treble', taps: 'lines', seq: ['L1', 'L2', 'L3', 'L4', 'L5'], nums: true, noClef: true },
      { say: 'A note sits on a line or in a space between two lines. Tap the note in a space', clef: 'treble', cols: [[n(64)], [n(65)]], taps: 'notes', tap: 'N1' },
      { say: 'Now tap the note on a line', clef: 'treble', cols: [[n(69)], [n(71)]], taps: 'notes', tap: 'N1' },
    ];
    case 'updown': return [
      { say: 'Listen, then tap the note that sounds higher', clef: 'treble', cols: [[n(62)], [n(69)]], taps: 'notes', tap: 'N1', play: [62, 69] },
      { say: 'Higher on the staff = higher sound. Tap the higher note', clef: 'treble', cols: [[n(71)], [n(65)]], taps: 'notes', tap: 'N0', play: [71, 65] },
      { say: 'And on the piano higher = further right. Play the two lit keys, the lower one first', clef: 'treble', cols: [[n(60, { label: 'C4' })], [n(67, { label: 'G4' })]], keys: [60, 67], lit: true },
    ];
    case 'ledger': return [
      { say: 'Short ledger lines carry notes just below or above the staff. Tap the note on a ledger line', clef: 'treble', cols: [[n(64)], [n(60)], [n(67)]], taps: 'notes', tap: 'N1' },
      { say: 'The same above the staff. Tap the note on a ledger line', clef: 'treble', cols: [[n(77)], [n(81)], [n(74)]], taps: 'notes', tap: 'N1' },
    ];
    case 'treble': return [
      { say: 'The treble clef curls around line 2. Every note on that line is G4. Tap line 2', clef: 'treble', taps: 'lines', tap: 'L2', hiLine: 4 },
      { say: 'Play G4, the lit key', clef: 'treble', cols: [[n(67, { label: 'G4' })]], keys: [67], lit: true, hiLine: 4 },
    ];
    case 'c4': return [
      { say: 'Middle C (C4): one ledger line under the treble staff. On the piano, the C just left of the two black keys in the middle. Play it', clef: 'treble', cols: [[n(60, { label: 'C4' })]], keys: [60], lit: true },
    ];
    case 'tokb': return [
      { say: 'One step up the staff (line, space, line) = the next white key up. Play C D E F G', clef: 'treble', cols: [60, 62, 64, 65, 67].map((m) => [n(m, { label: E.noteName(m) })]), keys: [60, 62, 64, 65, 67], lit: true },
      { say: 'Now down, no lit keys: read each note and play it', clef: 'treble', cols: [67, 65, 64, 62, 60].map((m) => [n(m)]), keys: [67, 65, 64, 62, 60] },
    ];
    case 'bass': return [
      { say: 'The bass clef: its two dots sit around line 4. Every note on that line is F3. Tap line 4', clef: 'bass', taps: 'lines', tap: 'L4', hiLine: -4 },
      { say: 'Play F3, the lit key', clef: 'bass', cols: [[n(53, { label: 'F3' })]], keys: [53], lit: true, hiLine: -4 },
      { say: 'Middle C in the bass clef: one ledger line above the staff. The same key as in the treble clef. Play C4', clef: 'bass', cols: [[n(60, { label: 'C4' })]], keys: [60], lit: true },
    ];
    case 'grand': return [
      { say: 'The grand staff: treble on top (right hand), bass below (left hand). C4 sits between them, on its own ledger line, in either staff. Play C4', clef: 'grand', cols: [[n(60, { staff: 'treble', label: 'C4' })], [n(60, { staff: 'bass', label: 'C4' })]], keys: [60], lit: true },
      { say: 'Play G4, then F3', clef: 'grand', cols: [[n(67, { staff: 'treble' })], [n(53, { staff: 'bass' })]], keys: [67, 53] },
    ];
    case 'acc': return [
      { say: '♯ sharp: play the next key up (here a black key). Play F♯4', clef: 'treble', cols: [[n(66, { name: 'F♯4', label: 'F♯4' })]], keys: [66], lit: true },
      { say: '♭ flat: the next key down. Play B♭4', clef: 'treble', cols: [[n(70, { name: 'B♭4', label: 'B♭4' })]], keys: [70], lit: true },
      { say: '♮ natural: back to the white key for the rest of the bar. Play F♯4, then F4', clef: 'treble', cols: [[n(66, { name: 'F♯4' })], [n(65, { name: 'F♮4' })]], keys: [66, 65] },
    ];
    case 'keysig': return [
      { say: 'A ♯ right after the clef, on the F line, is the key signature: every F is F♯. Play this F', clef: 'treble', key: 'G', cols: [[n(65, { name: 'F4' })]], keys: [66], lit: true },
      { say: 'One ♭ on the B line: every B is B♭. Play this B', clef: 'treble', key: 'F', cols: [[n(71, { name: 'B4' })]], keys: [70] },
    ];
    case 'ivl': return [
      { say: 'An interval is counted by the notes you cover, the first one included. Line to the next line is a 3rd. Play C4, then the 3rd above it', clef: 'treble', cols: [[n(60, { label: 'C4' })], [n(64)]], keys: [60, 64], lit: true },
      { say: 'A 5th covers five notes: line, space, line, space, line. Play G4, then the 5th below it', clef: 'treble', cols: [[n(67, { label: 'G4' })], [n(60)]], keys: [67, 60] },
    ];
    case 'keymin': return [
      { say: 'Two ♭ after the clef, B♭ and E♭, is G minor: every B is B♭ and every E is E♭. Play this E', clef: 'treble', key: 'Gm', cols: [[n(64, { name: 'E4' })]], keys: [63], lit: true },
      { say: 'One ♭ on the B line is F major, or D minor. Play this B', clef: 'treble', key: 'Dm', cols: [[n(71, { name: 'B4' })]], keys: [70] },
    ];
  }
  return [];
}

function srIntroStart(ids, { unit = null, o = {} } = {}) {
  S.sri = { ids, k: 0, unit, o, sesRun: o.sesRun || sesNow || null, finished: false };
  srIntroStep(0);
  if (S.screen === 'srintro') show('srintro'); else go('srintro');
}

function srIntroStep(si) {
  const I = S.sri;
  I.steps = introSteps(I.ids[I.k]); I.si = si; I.step = I.steps[si];
  Object.assign(I, { got: [], kk: 0, done: false, fb: '', fbc: '', bad: null });
}

export function srIntroPaint() {
  const I = S.sri;
  if (S.screen !== 'srintro' || !I || !I.step) return;
  const st = I.step;
  $('ik').textContent = (I.steps.length > 1 ? 'Step ' + (I.si + 1) + ' of ' + I.steps.length + ' · ' : '') + (E.SR_INTROS.find((x) => x.id === I.ids[I.k]) || {}).text;
  const nums = st.nums ? I.got.map((v) => +v.slice(1)) : [];
  const cols = (st.cols || []).map((c, i) => c.map((x) => ({ ...x, cls: st.keys && i < I.kk ? 'ok' : st.keys && i === I.kk && st.lit ? 'tgt' : I.done && st.tap === 'N' + i ? 'ok' : x.cls || '' })));
  if (I.bad != null && st.keys) { const i = Math.min(I.kk, cols.length - 1); cols[i] = [...cols[i], { m: I.bad, cls: 'bad', shift: 20, label: E.noteName(I.bad), staff: (st.cols[i][0] || {}).staff }]; }
  $('ist').innerHTML = DSR.srStaff({ clef: st.clef, key: st.key, cols, taps: I.done ? null : st.taps, nums, hiLine: st.hiLine, hiStaff: st.clef === 'bass' ? 'bass' : 'treble', width: st.cols ? 3 : 2, caret: st.keys && !I.done && cols.length > 1 ? I.kk : null });
  $('ii').textContent = st.say;
  const f = $('if'); f.className = 'fb ' + I.fbc; f.textContent = I.fb || ' ';
  $('ikb').hidden = !st.keys;
  $('ilisten').hidden = !(st.cols && st.cols.length);
  $('inext').disabled = !I.done;
  $('inext').textContent = I.si + 1 < I.steps.length ? 'Next' : I.k + 1 < I.ids.length ? 'Next: ' + (E.SR_INTROS.find((x) => x.id === I.ids[I.k + 1]) || {}).t : I.unit ? 'Start the notes' : 'Done';
  if (st.keys) {
    const lo = st.clef === 'bass' ? SR_KB.bass : st.clef === 'grand' ? SR_KB.both : SR_KB.treble;
    if (!ST.kb || ST.kb.lo !== lo[0] || ST.kb.hi !== lo[1]) srMountKb(lo);
    const marks = {}, labels = {};
    st.keys.slice(0, I.kk).forEach((m) => { marks[m] = 'ok'; });
    if (!I.done && (st.lit || I.bad != null)) { const m = st.keys[I.kk]; marks[m] = 'tgt'; labels[m] = E.noteName(m, /♭/.test((st.cols[I.kk] || [{}])[0].name || '') ? 'flat' : 'sharp').replace(/\d/, ''); }
    if (I.bad != null) { marks[I.bad] = 'bad'; labels[I.bad] = E.noteName(I.bad).replace(/\d/, ''); }
    if (ST.kb) ST.kb.paint(marks, labels);
  }
}

function srIntroOk() {
  const I = S.sri;
  I.done = true; I.bad = null; I.fb = 'Yes'; I.fbc = 'ok';
  srIntroPaint();
  const mine = I, si = I.si, k = I.k;
  setTimeout(() => { if (S.sri === mine && S.screen === 'srintro' && mine.si === si && mine.k === k && mine.done) srIntroNext(); }, 900);
}

function srIntroTap(v) {
  const I = S.sri;
  if (!I || I.done || S.screen !== 'srintro') return;
  const st = I.step;
  if (st.seq) {
    if (v === st.seq[I.got.length]) { I.got.push(v); I.fb = ''; if (I.got.length >= st.seq.length) return srIntroOk(); } else { I.fb = v[0] === 'S' ? 'That is a space. Lines first: line ' + (I.got.length + 1) + ' is the next one up' : 'Count from the bottom line: line ' + (I.got.length + 1) + ' next'; I.fbc = 'warn'; }
    return srIntroPaint();
  }
  if (v === st.tap) return srIntroOk();
  I.fb = st.taps === 'lines' ? (v[0] === 'S' ? 'That is a space. Count the lines from the bottom' : 'That is line ' + v.slice(1) + '. Count from the bottom') : 'Not that one. Look again'; I.fbc = 'warn';
  if (st.play) tones(st.play, 450);
  srIntroPaint();
}

export function srIntroKey(m, on) {
  const I = S.sri;
  if (!on || !I || I.done || S.screen !== 'srintro' || !I.step.keys) return;
  const want = I.step.keys[I.kk];
  if (m === want) { I.kk++; I.bad = null; I.fb = ''; if (I.kk >= I.step.keys.length) return srIntroOk(); } else { I.bad = m; I.fb = E.srWrongText(want, m); I.fbc = 'bad'; }
  srIntroPaint();
}

function srIntroNext() {
  const I = S.sri;
  if (!I) return;
  if (I.si + 1 < I.steps.length) { srIntroStep(I.si + 1); return srIntroPaint(); }
  E.srState(ST.data).intro[I.ids[I.k]] = Date.now();
  saveData();
  if (I.k + 1 < I.ids.length) { I.k++; srIntroStep(0); return show('srintro'); }
  I.finished = true;
  if (I.unit) { const run = I.sesRun; srBegin(I.unit, { ...I.o, sesRun: run }); return; }
  S.ptab = 'read'; go('practice');
}

function srIntroListen() { const I = S.sri; if (I && I.step && I.step.cols) tones(I.step.cols.map((c) => c[0].m), 500); }

export function srAct(a, v) {
  switch (a) {
    case 'sr-start': srStart(v); return true;
    case 'sr-unit': S.srSel = v; show('practice'); return true;
    case 'sr-intro': srIntroStart([v]); return true;
    case 'sr-close': srClose(); return true;
    case 'sr-show': srShow(); return true;
    case 'sr-next': srNextTask(); return true;
    case 'sr-dir': srDir(v); return true;
    case 'sr-back': S.ptab = 'read'; go('practice'); return true;
    case 'sr-tap': srIntroTap(v); return true;
    case 'sr-inext': srIntroNext(); return true;
    case 'sr-ilisten': srIntroListen(); return true;
    case 'sr-iclose': if (S.sri) S.sri.finished = true; saveData(); S.ptab = 'read'; go('practice'); return true;
  }
  return false;
}
