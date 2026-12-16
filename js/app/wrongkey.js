// js/app/wrongkey.js: The wrong key: pill, texts and cards.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as SV from '../songview.js';
import * as STF from '../staffview.js';
import { FINGER, nm, stepNames } from './songrun.js';
import { barAt, sbars, smode, sview, timed } from './songcore.js';
import { ST } from './state.js';

// ---- the wrong key (0.28.0, design "Show the wrong key", approved by Viktor 2026-12-11) ----
// Live: the key played stays red on the keyboard until the next right key (P.wrongM, P.wrongH = hand of its note).
// After a run: P.wk = { groups, extras } (wrongkeys.js), one group per note with the keys played for it; P.wkSel = the
// card row whose keys light the keyboard. Pills on the timeline name the keys; Performance keeps its blank box.
// 0.40.3: the pill starts with ✗ so it never reads like a note to play (Viktor 2026-12-13 took "B♭3" on the chord for a key to press)
export const wkPill = (g) => { const two = g.played.slice(0, 2); return '✗ ' + two.map(nm).join(' ') + (g.count > two.length ? ' ×' + g.count : ''); };

export function wkMake(P) {
  // Keep Going: notes and extra keys inside a loss are one event, never wrong keys one by one
  P.wk = timed() ? (P.kg ? E.pairExtras(P.T.states.filter((x) => x.kgx === undefined), P.keys.filter((k) => !(k[5] === 0 && P.T.inLoss(k[0] + P.t0))), { t0: P.t0, beatMs: P.bm }) : E.pairExtras(P.T.states, P.keys, { t0: P.t0, beatMs: P.bm })) : { groups: E.wrongGroups(P.keys, P.steps), extras: [] };
  P.wkSel = 0; P.wkOpen = false; // folded after every try: the screen does not jump (2026-12-15)
  return P.wk;
}

export const wkOn = (P) => !!(P.wk && (P.wk.groups.length || P.wk.extras.length) && (timed() ? P.rs === 'done' : !P.live));

export function wkCardHtml(P) {
  if (!wkOn(P)) return '';
  const G = P.wk.groups, X = P.wk.extras, bs = sbars();
  const rows = G.map((g) => ({ bar: barAt(g.t), no: E.noteInBar(P.song.notes, bs, g.n), h: g.h, want: nm(g.want), played: g.played.map(nm), count: g.count, far: g.played.length === 1 ? E.howFar(g.played[0], g.want, nm).short : 'different keys' }));
  const extra = !X.length ? '' : X.length <= 3 ? 'Extra: ' + X.map((x) => nm(x.m) + (x.beat != null ? ' in bar ' + (barAt(x.beat) + 1) : '')).join(', ') : X.length + ' extra keys (no note was due there)';
  return SV.wkCard({ rows, keys: G.reduce((a, g) => a + g.count, 0), notes: G.length, sel: P.wkSel, open: !!P.wkOpen, both: P.hands === 'B', loop: G.length && P.to - P.from > 1 && smode() !== 'rhythm' ? E.worstBar(G, barAt) : null, extra }); // Rhythm has its own Loop bar button
}

// The live line after a wrong key in Learn (Timeline): the key played and how far it was. Since 0.44.0 it never names the
// note that was wanted (Viktor 2026-12-14: letters only by the eye); warm-ups keep their lines (the key names are their task).
// nx (0.40.3): the run has moved on: the step that comes now (null = the run is over).
function farWords(m, want) {
  const f = E.howFar(m, want, nm);
  if (f.d) return f.short;
  return 'the same note name, the key just ' + (m > want ? 'left' : 'right');
}

export function wrongLearnText(P, st, m, nx) {
  const n = (P.wrongN && st.notes.includes(P.wrongN) && P.wrongN) || E.nearestNote(st.notes, m), far = E.howFar(m, n.m, nm);
  const now = () => ' Now ' + st.notes.map((x) => nm(x.m) + (st.notes.length > 1 ? ' (' + (x.h === 'L' ? 'left' : 'right') + ' hand)' : ': ' + (x.h === 'L' ? 'left' : 'right') + ' hand' + (E.fOf(x) ? ', ' + FINGER[E.fOf(x)] : ''))).join(' + ') + '.';
  if (nx !== undefined) {
    if (P.song.warm) {
      const was = far.d === 0 ? far.short : far.short + ', it was ' + nm(n.m);
      return 'You played ' + nm(m) + ' (red) · ' + was + '.' + (nx ? ' Next: ' + stepNames(nx) + '.' : '');
    }
    if (sview() === 'staff') return staffWrongText(m, n, nx);
    return 'You played ' + nm(m) + ' (red) · ' + farWords(m, n.m) + '.' + (nx ? ' Play on.' : '');
  }
  // warm-ups name every key of the step with its hand and finger (as before 0.26.0), in both views
  if (P.song.warm) return 'You played ' + nm(m) + ' (red) · ' + far.short + '.' + now();
  if (sview() === 'staff') return staffWrongText(m, n); // the staff says it in steps on the staff
  return 'You played ' + nm(m) + ' (red) · ' + farWords(m, n.m) + '.' + (st.notes.length > 1 ? ' Play all keys of the chord.' : ' Try again.');
}

// Circle progression: what each hand plays in the chord of the current bar.
export function chordText(P, ci) {
  const s = P.song, b = sbars()[ci], inBar = s.notes.filter((n) => n.t >= b.t - 1e-6 && n.t < b.t + b.len - 1e-6).sort((a, c) => a.t - c.t);
  const L = inBar.filter((n) => n.h === 'L'), R = inBar.filter((n) => n.h === 'R'), [r, t, f] = s.chordTones[ci];
  const low = s.level === 2 ? 'left hand plays ' + L.map((n) => nm(n.m)).join(' ') : 'left hand holds ' + nm(L[0].m);
  const rm = [...new Set(R.map((n) => n.m))];
  const hi = 'right hand plays ' + rm.map(nm).join(' and ') + ' in turn' + (s.level === 2 ? '' : ', ' + R.length + ' times');
  return s.chords[ci] + ' = ' + r + ' · ' + t + ' · ' + f + ' — ' + (P.hands === 'L' ? low : P.hands === 'R' ? hi : low + ', ' + hi);
}

// First line of a phrase that has not been played yet. It never names the note (letters only by the eye, 0.44.0).
export function startLine(cur) {
  const n = cur.notes.length === 1 ? cur.notes[0] : null;
  return (n ? 'Play the first note to start.' : 'Play the first notes together to start.') + ' No rush: the next note waits for you.' + (n && !E.isWhite(n.m) ? ' It is a black key.' : '');
}

// Staff view (0.26.0, as in the mockup): the first line says where the first note sits on the staff, not its name (0.44.0)
export function startLineStaff(cur) {
  const n = cur.notes.length === 1 ? cur.notes[0] : null;
  if (!n) return 'Play the first notes together to start. The next notes wait for you.';
  const p = STF.parseName(nm(n.m));
  const where = n.h === 'R' ? (p.st === 6 ? 'the middle line of the top staff' : p.st === 4 ? 'the G line' : p.st === 0 ? 'the short line under the top staff (middle C)' : p.st > 0 && p.st < 12 ? (p.st % 2 === 0 ? 'a line of the top staff' : 'a space of the top staff') : 'a short line outside the top staff') : p.st === -4 ? 'the F line' : p.st === 0 ? 'the short line over the bottom staff (middle C)' : 'the bottom staff';
  return `The first note sits on ${where}${E.isWhite(n.m) ? '' : ', a black key'}. Play it to start.`;
}

// Staff view: a wrong key is told as a distance on the staff (steps = white keys), never as the note that was wanted
function staffWrongText(m, n, nx) {
  const a = STF.parseName(nm(n.m)), b = STF.parseName(nm(m)), d = b.st - a.st, k = Math.abs(d);
  const kind = a.alt === -1 ? 'the note is flat: the black key just left' : a.alt === 1 ? 'the note is sharp: the black key just right' : 'the note is a white key';
  if (!d) return `${nm(m)} (red): right place on the staff, but ${kind}.${nx !== undefined ? (nx ? ' Play on.' : '') : ' Try again.'}`;
  return `${nm(m)} is ${k === 1 ? 'one step' : k + ' steps'} ${d > 0 ? 'higher' : 'lower'} on the staff (red) than the written note.${nx !== undefined ? (nx ? ' Play on.' : '') : ' Try again.'}`;
}

// Hints stay on until the phrase was played clean twice in this mode (a lesson may ask for hidden hints from the start).
export const playedClean = (id, from, to, hands) => { const m = E.modeStat(ST.prog, id, E.rangeKey(from, to), hands); return !!(m && m.clean >= 2); };
