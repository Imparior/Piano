// js/app/minutecheck.js: One-minute check.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import { rangeForWidth } from '../keyboard.js';
import * as V from '../views.js';
import * as DV from '../drillviews.js';
import { $, S, cfg, saveData, toast } from './store.js';
import { go, mountKb, show } from './screens.js';
import { ST } from './state.js';
import { touch } from './hub.js';

/* Notes Classic · one-minute check: first try only, no hints, Skip only; every answer is an independent attempt. */
const CK_MS = 60000, CK_OK = 350, CK_SHOW = 1400;

function ckPool() {
  const nz = cfg.notes.zone === 'new';
  if (nz) { const out = []; for (let m = 36; m < 96; m++) { const o = E.octaveOf(m); if (o === 2 || o === 6 || !E.isWhite(m)) out.push('pitch:' + m); } return out; }
  return E.poolFor('note', { ...cfg, notes: { ...cfg.notes, hands: 'One', prompt: 'Letter' } });
}

const ckZone = (key, nz) => {
  if (key.startsWith('note:')) return E.isWhite(+key.slice(5)) ? 'White keys' : 'Black keys';
  const m = +key.slice(6), o = E.octaveOf(m);
  if (nz) return o === 2 ? 'Octave 2' : o === 6 ? 'Octave 6' : 'Black keys · octaves 3–5';
  return 'Octave ' + o;
};

export function ckStart() {
  ckStop();
  const pool = ckPool();
  if (!pool.length) { toast('Nothing to check. Turn on at least one option.'); return; }
  S.ck = { pool, nz: cfg.notes.zone === 'new', res: [], task: null, avoid: null, seen: new Set(), t0: 0, start: 0, last: 0, tm: 0, st: 'wait', fb: '', fbc: '', marks: {}, done: false };
  if (S.screen === 'check') show('check'); else go('check');
}

let ckClock = 0;

export function ckStop() { clearInterval(ckClock); ckClock = 0; if (S.ck) clearTimeout(S.ck.tm); }

export function ckMount() {
  const C = S.ck;
  if (!C.start) C.start = performance.now();
  C.last = performance.now();
  clearInterval(ckClock);
  ckClock = setInterval(ckTick, 250);
  if (!C.task) ckNext(); else { ckKb(); ckPaint(); }
}

// The minute is practice time, not wall time: while the app is hidden (a call, another app) or the ticks stop for more
// than CK_GAP, the clock stands (start moves on by the time away). Until 0.22.4 the minute ran out while he was away
// and the check was stored with the few answers given.
// Also with the screen on: a note left without a key for CK_IDLE stops the clock until a key comes (0.23.1; the minute
// ran out with nobody at the piano and was stored as a check of 2 notes).
const CK_GAP = 2000, CK_IDLE = 10000;

function ckSync() {
  const C = S.ck, now = performance.now();
  if (document.hidden) return false; // C.last stays: the whole time away becomes one gap
  const gap = C.last ? now - C.last : 0;
  if (gap > CK_GAP) { C.start += gap; if (C.st === 'wait') C.t0 += gap; }
  else if (C.st === 'wait' && now - C.t0 > CK_IDLE) C.start += gap; // nobody plays: the minute stands (the answer time does not)
  C.idle = C.st === 'wait' && now - C.t0 > CK_IDLE;
  C.last = now;
  return true;
}

function ckTick() {
  const C = S.ck;
  if (!C || C.done || S.screen !== 'check') { clearInterval(ckClock); return; }
  if (!ckSync()) return;
  const left = Math.max(0, CK_MS - (performance.now() - C.start));
  const el = $('ckclock'); if (el) el.textContent = left > 59000 ? '1:00' : '0:' + String(Math.ceil(left / 1000)).padStart(2, '0');
  const pb = $('pbar'); if (pb) pb.style.width = ((CK_MS - left) / CK_MS) * 100 + '%';
  const f = $('tf'); if (f && C.st === 'wait' && !C.fb) { f.className = 'fb' + (C.idle ? ' warn' : ''); f.textContent = C.idle ? 'No key for 10 s: the minute waits for you' : ' '; }
  if (left <= 0 && C.st === 'wait') ckFinish();
}

function ckNext() {
  const C = S.ck;
  clearTimeout(C.tm);
  if (!ckSync()) { C.tm = setTimeout(() => { if (S.ck === C && !C.done) ckNext(); }, 400); return; } // hidden: the next note waits
  if (performance.now() - C.start >= CK_MS) return ckFinish();
  // a check is a sample: no key comes a second time while others were not asked yet (weak and skipped keys weigh more,
  // so a skipped key was back two notes later although the screen said it would not come back)
  let pool = C.pool.filter((k) => !C.seen.has(k));
  if (!pool.length) { C.seen.clear(); pool = C.pool; }
  const key = E.pickItem(pool, ST.data.items, { avoid: C.avoid, unlock: false });
  C.seen.add(key);
  C.avoid = key;
  const exact = key.startsWith('pitch:'), id = exact ? +key.slice(6) : +key.slice(5);
  C.task = { key, exact, m: exact ? id : null, pc: exact ? id % 12 : id };
  C.st = 'wait'; C.fb = ''; C.fbc = ''; C.marks = {};
  C.t0 = performance.now();
  ckKb();
  ckPaint();
}

function ckKb() {
  const C = S.ck, host = $('kbw');
  if (!host) return;
  let [lo, hi] = rangeForWidth(host.clientWidth || 360);
  if (C.task && C.task.exact) { const oct = Math.round((hi - lo + 1) / 12), m = C.task.m; lo = Math.max(24, Math.floor(m / 12) * 12 - 12 * Math.floor((oct - 1) / 2)); hi = lo + oct * 12 - 1; if (hi < m) { hi = Math.floor(m / 12) * 12 + 11; lo = hi - oct * 12 + 1; } }
  if (!ST.kb || ST.kb.lo !== lo || ST.kb.hi !== hi) mountKb([lo, hi], true);
}

const ckName = (T) => E.pcName(T.pc, cfg.blackNames).replace(' / ', '/');

const keyWord = (d) => (d === 1 ? 'one key' : d === 2 ? 'two keys' : d + ' keys');

function ckWrong(T, m) {
  const played = E.noteName(m, cfg.blackNames === 'flat' ? 'flat' : 'sharp');
  if (!T.exact) return `You played ${played.replace(/-?\d+$/, '')}. ${ckName(T)} is shown on the keys`;
  const d = T.m - m, tn = ckName(T) + E.octaveOf(T.m), kind = E.isWhite(T.m) ? 'the white key' : 'the black key';
  if (m % 12 === T.pc) return `You played ${played}. ${tn} is an octave ${d > 0 ? 'up' : 'down'}`;
  if (Math.abs(d) <= 2) return `You played ${played}. ${tn} is ${keyWord(Math.abs(d))} ${d > 0 ? 'up' : 'down'}, ${kind}`;
  return `You played ${played}. ${tn} is ${keyWord(Math.abs(d))} ${d > 0 ? 'up' : 'down'}`;
}

function ckRecord(res) {
  const C = S.ck, T = C.task;
  E.recordAnswer(ST.data.items, T.key, res);
  E.logAttempt(ST.data, E.attemptEntry({ task: { kind: 'note', key: T.key, steps: [{ ids: [T.exact ? T.m : T.pc], exact: T.exact }] }, res, trace: [], shownAt: C.t0, now: Date.now(), mode: 'check' }));
  C.res.push({ key: T.key, title: ckName(T) + (T.exact ? E.octaveOf(T.m) : ''), ok: !res.errs && !res.skipped, ms: res.ms, skipped: !!res.skipped, wrong: res.wrong, zone: ckZone(T.key, C.nz) });
  touch('task');
}

export function ckKey(m, on, t) {
  const C = S.ck;
  if (!on || !C || C.done || C.st !== 'wait' || S.screen !== 'check') return;
  const T = C.task, ok = T.exact ? m === T.m : m % 12 === T.pc, ms = Math.max(0, t - C.t0);
  ckRecord({ ms, errs: ok ? 0 : 1, hints: 0, skipped: false, wrong: ok ? [] : [m] });
  C.st = ok ? 'ok' : 'bad';
  C.marks = { [m]: ok ? 'ok' : 'bad' };
  if (!ok) { if (T.exact) C.marks[T.m] = 'tgt'; C.fb = ckWrong(T, m); C.fbc = 'bad'; } else { C.fb = V.fmt(ms); C.fbc = 'ok'; }
  ckPaint();
  C.tm = setTimeout(() => { if (S.ck === C && !C.done) ckNext(); }, ok ? CK_OK : CK_SHOW);
}

export function ckSkip() {
  const C = S.ck;
  if (!C || C.done || C.st !== 'wait') return;
  const T = C.task;
  ckRecord({ ms: 0, errs: 0, hints: 0, skipped: true, wrong: [] });
  C.st = 'skip';
  C.marks = T.exact ? { [T.m]: 'tgt' } : {};
  C.fb = T.exact ? `Skipped · ${ckName(T)}${E.octaveOf(T.m)} is shown on the keys. It does not come back in this check` : `Skipped · ${ckName(T)}. The next note comes`; C.fbc = 'warn';
  ckPaint();
  C.tm = setTimeout(() => { if (S.ck === C && !C.done) ckNext(); }, CK_SHOW);
}

function ckPaint() {
  const C = S.ck;
  if (S.screen !== 'check' || !C || !C.task) return;
  const T = C.task, own = C.res, firsts = own.filter((r) => r.ok).length, med = E.median(own.filter((r) => r.ok).map((r) => r.ms));
  $('tk').textContent = 'Check · no hints · note ' + (own.length + (C.st === 'wait' ? 1 : 0));
  $('tt').innerHTML = ckName(T) + (T.exact ? `<span style="font-size:.5em;color:var(--mut)">${E.octaveOf(T.m)}</span>` : '');
  $('ts').textContent = T.exact ? 'Exact octave' : 'Any octave';
  const f = $('tf'); f.className = 'fb ' + C.fbc; f.textContent = C.fb || ' ';
  if (ST.kb) ST.kb.paint(C.marks, {});
  $('ckskip').disabled = C.st !== 'wait';
  $('sAcc').textContent = own.length ? firsts + ' of ' + own.length + ' first try' : '';
  $('sMed').textContent = med ? 'median ' + V.fmt(med) : '';
  $('sAcc2').textContent = own.length ? firsts + ' of ' + own.length : '—';
  $('alog').innerHTML = DV.checkLog(own);
}

export function ckFinish() {
  const C = S.ck;
  ckStop();
  C.done = true;
  const rs = C.res, ok = rs.filter((r) => r.ok);
  ST.data.rounds.push({ t: Date.now(), kind: 'check', n: rs.length, ok: ok.length, med: E.median(ok.map((r) => r.ms)), ni: rs.length, oki: ok.length });
  ST.data.rounds = ST.data.rounds.slice(-300);
  saveData();
  const order = C.nz ? ['Black keys · octaves 3–5', 'Octave 2', 'Octave 6'] : [...new Set(rs.map((r) => r.zone))].sort();
  const zones = order.map((z) => { const zr = rs.filter((r) => r.zone === z), w = zr.find((r) => r.wrong && r.wrong.length); return { title: z, n: zr.length, ok: zr.filter((r) => r.ok).length, med: E.median(zr.filter((r) => r.ok).map((r) => r.ms)), mix: w ? `${w.title} played as ${E.noteName(w.wrong[0], cfg.blackNames === 'flat' ? 'flat' : 'sharp').replace(w.key.startsWith('note:') ? /-?\d+$/ : /$^/, '')}` : '' }; }).filter((z) => z.n);
  S.ckSum = { n: rs.length, ok: ok.length, med: E.median(ok.map((r) => r.ms)), skipped: rs.filter((r) => r.skipped).length, nz: C.nz, zones };
  go('checkdone');
}
