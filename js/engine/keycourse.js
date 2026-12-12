// Keyboard course (0.32.0, Viktor 2026-12-12 "Изучение клавиатуры"): the keyboard taught step by step from zero.
// Steps in his order: the groups of two and three black keys, C and F, C4 to G4, up to C5, the white keys in every
// octave, a note with its octave, the black keys with sharps and flats; the last step (without looking) is By feel.
// Every new item is first shown (name + the key lit + one line where it is), then the help fades per item:
//   1 show   name + the key lit (a teaching step: logged dep 'teach', never mastery)
//   2 name   name only, the on-screen keys without a light
//   3 place  name only, no keys on the screen; an any-octave item must be found in another octave than last time
//   4 mixed  among the items learned before; this is what the skill map's control series reads
// Two right first tries move an item up one level; a miss takes it one level down (help comes back for a while).
// A Hint (Show) lights the key: dep 'hint', the try never counts. No time limit anywhere; the time is shown at level 4
// only (speed is the skill map's business once the keys are right: kb.white and kb.exact keep their medians).
// What he already knows is not taught again: placement from the item stats and the skill map (kcPlace).
// Pure: no DOM, no clock. State in data.kc = { it: { [key]: { lv, run, n, ok, t, oct } }, v: 1 }.

import { SHARP, FLAT, isWhite, octaveOf, pcOf } from './theory.js';
import { dayOf } from './session.js';
import { skillOf } from './skills.js';

const WHITE = [0, 2, 4, 5, 7, 9, 11];
const LETTER = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const whitesIn = (lo, hi) => { const o = []; for (let m = lo; m <= hi; m++) if (WHITE.includes(m % 12)) o.push(m); return o; };

export const KC = { UP: 2, ROUND: 12, KNOWN_N: 3, KNOWN_ACC: 0.8, MAX_ROW: 2 };
export const KC_LEVELS = ['', 'Shown', 'Name only', 'Another place', 'Mixed'];

// fam = which items mix as fillers (an any-octave C next to an exact C4 is a different question: they stay apart)
export const KC_STEPS = [
  { id: 'groups', skill: 'kb.grp', t: 'Black key groups', text: 'Groups of two and three black keys: the map of the keyboard', fam: 'note', items: ['kgrp:2', 'kgrp:3'] },
  { id: 'cf', skill: 'kb.landmarks', t: 'C and F', text: 'C left of the two black keys, F left of the three', fam: 'note', items: ['note:0', 'note:5'] },
  { id: 'c4g4', skill: 'kb.c4g4', t: 'C4 D4 E4 F4 G4', text: 'Five keys from middle C, one by one', fam: 'pitch', items: [60, 62, 64, 65, 67].map((m) => 'pitch:' + m) },
  { id: 'c5', skill: 'kb.c5', t: 'Up to C5', text: 'A4, B4 and C5: one octave from middle C', fam: 'pitch', items: [69, 71, 72].map((m) => 'pitch:' + m) },
  { id: 'white', skill: 'kb.white', t: 'White keys in every octave', text: 'D E G A B by name, found in several octaves', fam: 'note', items: [2, 4, 7, 9, 11].map((pc) => 'note:' + pc), keep: ['note:0', 'note:5'] },
  { id: 'exact', skill: 'kb.exact', t: 'A note with its octave', text: 'Octave 3 left of middle C, octave 5 to the right', fam: 'pitch', items: [...whitesIn(48, 59), ...whitesIn(74, 83)].map((m) => 'pitch:' + m) },
  { id: 'black', skill: 'kb.black', t: 'Black keys: sharps and flats', text: 'C♯ = D♭: one key up is sharp, one key down is flat', fam: 'note', items: [10, 6, 1, 3, 8].map((pc) => 'note:' + pc) },
];
// The step after the course: finding keys without looking (By feel ladder, its own screen).
export const KC_AFTER = { skill: 'kb.feel.r4', t: 'Without looking', text: 'By feel: one note per beat, eyes on the screen, no keys shown' };

export const kcStepOf = (key) => KC_STEPS.findIndex((s) => s.items.includes(key));
export const kcSkillStep = (skillId) => KC_STEPS.findIndex((s) => s.skill === skillId);

// ---------- names and words ----------
const isGrp = (key) => key.startsWith('kgrp:');
const midiOf = (key) => (key.startsWith('pitch:') ? +key.slice(6) : null);
const pcOfKey = (key) => (key.startsWith('note:') ? +key.slice(5) : key.startsWith('pitch:') ? pcOf(+key.slice(6)) : null);
// spell: '#' or 'b' for a black key (both names are taught; level 3 and 4 ask one of them)
export function kcName(key, spell = null) {
  if (isGrp(key)) return key === 'kgrp:2' ? 'Group of 2' : 'Group of 3';
  const m = midiOf(key), pc = pcOfKey(key);
  const nm = isWhite(pc) ? LETTER[pc] : spell === '#' ? SHARP[pc] : spell === 'b' ? FLAT[pc] : SHARP[pc] + ' / ' + FLAT[pc];
  return m === null ? nm : nm + octaveOf(m);
}
const WHERE = {
  0: 'just left of the two black keys', 2: 'between the two black keys', 4: 'just right of the two black keys',
  5: 'just left of the three black keys', 7: 'between the 1st and 2nd of the three black keys', 9: 'between the 2nd and 3rd of the three black keys', 11: 'just right of the three black keys',
  1: 'the 1st of the two black keys', 3: 'the 2nd of the two black keys', 6: 'the 1st of the three black keys', 8: 'the 2nd of the three black keys', 10: 'the 3rd of the three black keys',
};
// The one-line explanation shown with the lit key the first time (and again on Show).
export function kcExplain(key) {
  if (key === 'kgrp:2') return 'Black keys come in groups of two and three. This is a group of two. Press either of its black keys, anywhere on the piano.';
  if (key === 'kgrp:3') return 'Next to the two come three black keys together. Press any black key of a group of three.';
  const m = midiOf(key), pc = pcOfKey(key);
  if (!isWhite(pc)) {
    const up = LETTER[(pc + 11) % 12], dn = LETTER[(pc + 1) % 12];
    return `${SHARP[pc]} and ${FLAT[pc]} are one key: ${WHERE[pc]}. ♯ sharp = one key up from ${up}, ♭ flat = one key down from ${dn}.`;
  }
  if (m === null) return `${LETTER[pc]} sits ${WHERE[pc]}. Every octave has one: any ${LETTER[pc]} counts.`;
  if (m === 60) return 'C4 is middle C: the fourth C from the left of the piano, just left of the two black keys in the middle.';
  if (m === 72) return 'C5 is the next C above C4: eight white keys up, the same place by the two black keys.';
  const o = octaveOf(m);
  if (m >= 60 && m < 72) return `${LETTER[pc]}${o} sits ${WHERE[pc]}, in the octave that starts at middle C (C4).`;
  return `${LETTER[pc]}${o} is in octave ${o}: ${o < 4 ? 'left of middle C' : 'right of C5'}. It sits ${WHERE[pc]}; octave ${o} starts at C${o}.`;
}
// What a group key accepts: the pcs of that group's black keys.
const GRP_PCS = { 'kgrp:2': [1, 3], 'kgrp:3': [6, 8, 10] };
// The key to light (level 1, Show, after a miss). near = a key played before: the target in that octave if it fits.
export function kcTarget(key, near = 60) {
  const m = midiOf(key);
  if (m !== null) return [m];
  const base = Math.floor((near || 60) / 12) * 12;
  if (isGrp(key)) return GRP_PCS[key].map((pc) => base + pc);
  return [base + pcOfKey(key)];
}
// Judges one key: 'ok', 'place' (right note, but level 3 wants another octave than last time), 'bad'.
export function kcJudge(key, m, { lv = 2, oct = null } = {}) {
  const tm = midiOf(key);
  if (tm !== null) return m === tm ? 'ok' : 'bad';
  const ok = isGrp(key) ? GRP_PCS[key].includes(pcOf(m)) : pcOf(m) === pcOfKey(key);
  if (!ok) return 'bad';
  return lv === 3 && oct !== null && octaveOf(m) === oct ? 'place' : 'ok';
}
const keyWord = (d) => (d === 1 ? 'one key' : d === 2 ? 'two keys' : d + ' keys');
const NAME = (m) => LETTER[pcOf(m)] + octaveOf(m);
// Why it was wrong, in one line: what was played, where the right key is from there.
export function kcWrongText(key, m, near = null) {
  const played = NAME(m);
  if (isGrp(key)) return `You played ${played}, ${isWhite(pcOf(m)) ? 'a white key' : 'a black key of the group of ' + (GRP_PCS['kgrp:2'].includes(pcOf(m)) ? 'two' : 'three')}. The lit keys are a group of ${key === 'kgrp:2' ? 'two' : 'three'}.`;
  const tm = midiOf(key);
  if (tm === null) {
    const want = kcTarget(key, near != null ? near : m)[0];
    const d = want - m;
    return `You played ${played.replace(/-?\d+$/, '')}. ${kcName(key)} is ${keyWord(Math.abs(d))} ${d > 0 ? 'up' : 'down'} from there: ${WHERE[pcOfKey(key)]}.`;
  }
  const d = tm - m;
  if (isWhite(pcOf(m)) && isWhite(pcOf(tm)) && pcOf(m) !== pcOf(tm)) {
    const w = whitesIn(Math.min(m, tm), Math.max(m, tm)).length - 1;
    return `You played ${played}. ${NAME(tm)} is ${w === 1 ? 'one white key' : w + ' white keys'} ${d > 0 ? 'up' : 'down'}, ${WHERE[pcOf(tm)]}.`;
  }
  if (pcOf(m) === pcOf(tm)) return `You played ${played}: the right note, ${Math.abs(d) === 12 ? 'one octave' : Math.abs(d) / 12 + ' octaves'} too ${d > 0 ? 'low' : 'high'}. ${NAME(tm)} is ${d > 0 ? 'up' : 'down'} from there.`;
  return `You played ${played}. ${NAME(tm)} is ${keyWord(Math.abs(d))} ${d > 0 ? 'up' : 'down'}, ${WHERE[pcOf(tm)]}.`;
}

// ---------- state ----------
export function kcState(data) {
  const k = data.kc && typeof data.kc === 'object' ? data.kc : (data.kc = {});
  if (!k.it || typeof k.it !== 'object') k.it = {};
  k.v = 1;
  return k;
}
export const kcLevel = (data, key) => ((((data.kc || {}).it || {})[key] || {}).lv) || 0;
const practiced = (data, id) => { const s = ((data.skills || {})[id] || {}).s; return s === 'P' || s === 'R'; };
// Known from the stats: enough independent first tries (KNOWN_N) at KNOWN_ACC or better.
const indOf = (data, key) => { const s = (data.items || {})[key]; return s && s.ind ? s.ind : null; };
const known = (data, key) => { const i = indOf(data, key); return !!i && i.n >= KC.KNOWN_N && i.first / i.n >= KC.KNOWN_ACC; };
const seen = (data, key) => { const i = indOf(data, key); return !!i && i.n >= 1 && i.first >= 1; };

// Placement: what the stats and the skill map show he can already do is not taught again.
//   a step whose skill is Practiced (or a later course step that needs it is) -> its items are level 4
//   an item known from its own independent tries -> level 4; seen right at least once -> level 2 (the light is skipped)
//   an exact key in octave 4 or 5 whose note he knows in any octave -> level 2
//   the black key groups -> level 4 once C and F (found by those groups) are known
// A step covered by a later skill that is Practiced also becomes Practiced on the skill map (by: 'place'), so no session
// sends him back to it; its first try on a later day is still checked (cold check), as for every Practiced skill.
// Only raises levels and states, never lowers. Returns the keys it changed (and the skills in out.skills).
export function kcPlace(data, { now = 0, tzMin = 0 } = {}) {
  const K = kcState(data), out = [];
  const raise = (key, lv) => { const r = K.it[key] || (K.it[key] = { lv: 0, run: 0, n: 0, ok: 0, t: 0 }); if ((r.lv || 0) < lv) { r.lv = lv; r.run = 0; r.pl = 1; out.push(key); } };
  // a later skill that covers the step: C and F by the groups; all white keys by name covers C and F; the exact keys of
  // octaves 3 to 5 cover C4 to C5
  const COVER = { groups: ['kb.landmarks', 'kb.white'], cf: ['kb.white'], c4g4: ['kb.exact'], c5: ['kb.exact'] };
  KC_STEPS.forEach((s) => {
    const cover = (COVER[s.id] || []).some((id) => practiced(data, id));
    const byMap = practiced(data, s.skill) || cover;
    if (cover && !practiced(data, s.skill) && now) {
      const sk = data.skills || (data.skills = {}), rec = sk[s.skill] || {};
      sk[s.skill] = { ...rec, s: 'P', i: rec.i || now, p: now, ok: 0, c: now, d: dayOf(now, tzMin), by: 'place' };
      delete sk[s.skill].fail;
      (out.skills || (out.skills = [])).push(s.skill);
    }
    for (const key of s.items) {
      if (byMap) { raise(key, 4); continue; }
      if (isGrp(key)) { if (known(data, 'note:0') && known(data, 'note:5')) raise(key, 4); continue; }
      if (known(data, key)) raise(key, 4);
      else if (seen(data, key)) raise(key, 2);
      else { const pc = pcOfKey(key), m = midiOf(key); if (m !== null && m >= 60 && m <= 72 && known(data, 'note:' + pc)) raise(key, 2); }
    }
  });
  markDone(data, now);
  return out;
}

// A step is done when all its items reached level 4 once (data.kc.done[step id] = time). A key that slips later gets
// its help back as a filler of the next steps; the step stays done, the steps after it stay open.
export const kcStepDone = (data, i) => !!(((data.kc || {}).done || {})[KC_STEPS[i].id]) || KC_STEPS[i].items.every((k) => kcLevel(data, k) >= 4);
const markDone = (data, now) => { const K = kcState(data); K.done = K.done || {}; KC_STEPS.forEach((s) => { if (!K.done[s.id] && s.items.every((k) => kcLevel(data, k) >= 4)) K.done[s.id] = now || 1; }); };
export function kcOpen(data) {
  const i = KC_STEPS.findIndex((_, j) => !kcStepDone(data, j));
  return i < 0 ? KC_STEPS.length : i;
}
// A later step is open too when what its skill builds on is Practiced on the map (the black keys once all white keys
// are: B♭, E♭, F♯ of a piece need not wait for octaves 3 and 5).
export const kcStepOpen = (data, i) => i <= kcOpen(data) || (skillOf(KC_STEPS[i].skill) || { needs: ['-'] }).needs.every((id) => practiced(data, id));
export function kcCourse(data) {
  const open = kcOpen(data);
  return KC_STEPS.map((s, i) => ({ ...s, i, state: kcStepDone(data, i) ? 'done' : i === open ? 'now' : i < open ? 'done' : kcStepOpen(data, i) ? 'open' : 'locked', mastered: practiced(data, s.skill), items: s.items.map((k) => ({ key: k, lv: kcLevel(data, k), name: kcName(k) })) }));
}

// ---------- a round ----------
// R = { step, focus, hist: [keys asked], n, total, intro: Set of keys shown this round, check }
// The rotation: the first item of the step not yet at level 4; the next joins once that one is at level 3 (at level 2
// when there is nothing known to mix with, so a beginner never gets one key three times in a row).
// Fillers: items at level 4 of the same family, from this step and the steps before.
export function kcRound(data, step, { focus = null, total = KC.ROUND, check = false } = {}) {
  kcState(data);
  return { step, focus: focus && focus.length ? focus : null, hist: [], n: 0, total, check, t0: 0 };
}
function poolOf(data, R) {
  const s = KC_STEPS[R.step];
  const items = R.focus || s.items;
  const fam = s.fam;
  const fill = [];
  for (let i = 0; i <= R.step; i++) {
    const st = KC_STEPS[i];
    if (st.fam !== fam) continue;
    // learned keys of this step and the steps before; a key of a done step that slipped comes too,
    // with its help back, so it is practiced again
    for (const k of [...st.items, ...(st.keep || [])]) if (!fill.includes(k) && (kcLevel(data, k) >= 4 || (i < R.step && kcStepDone(data, i) && kcLevel(data, k) >= 1))) fill.push(k);
  }
  // a focused round (a black key a piece needs): the keys of the step it is not about count as known ones only
  for (const k of items) if (kcLevel(data, k) >= 4 && !fill.includes(k)) fill.push(k);
  // the black keys: the white notes known in any octave fill in
  if (s.id === 'black') for (const pc of WHITE) { const k = 'note:' + pc; if (!fill.includes(k) && (kcLevel(data, k) >= 4 || known(data, k))) fill.push(k); }
  const open = items.filter((k) => kcLevel(data, k) < 4);
  const rot = [];
  if (!R.check && open.length) {
    rot.push(open[0]);
    const first = kcLevel(data, open[0]);
    // with fewer than two known keys to mix with, the second item joins at once: no long A B A B of two keys
    if (open[1] && (first >= 3 || fill.length < 2)) rot.push(open[1]);
  }
  // nothing to teach: the step's own items mixed (review), with the fillers
  const own = R.check || !open.length ? items : [];
  return { rot, own, fill };
}
// The next key. Never the same key three times in a row, never twice in a row when anything else can come, and an
// item that came 2 of the last 4 waits when another can come (no A B A B with three or more to choose from).
// Teaching items come about two of three times; fillers (least recently asked first) the rest.
export function kcNext(data, R, rnd = Math.random) {
  const { rot, own, fill } = poolOf(data, R);
  const all = [...new Set([...rot, ...own, ...fill])];
  if (!all.length) return null;
  const h = R.hist, last = h[h.length - 1];
  const cnt = (k, n) => h.slice(-n).filter((x) => x === k).length;
  let cands = all.filter((k) => k !== last);
  if (!cands.length) {
    // one item only (a focus of one key with nothing known yet): at most twice in a row, then the round ends
    if (h.length >= KC.MAX_ROW && h.slice(-KC.MAX_ROW).every((k) => k === all[0])) return null;
    cands = all;
  }
  const spread = cands.filter((k) => cnt(k, 4) < 2);
  if (spread.length) cands = spread;
  const lastAsked = (k) => { const i = h.lastIndexOf(k); return i < 0 ? -1 : i; };
  // no A B A B: the key two back waits while two others can come
  // (after A B A any third key comes rather than B)
  const two = h[h.length - 2], aba = h.length >= 3 && h[h.length - 1] === h[h.length - 3];
  if (two && cands.filter((k) => k !== two).length >= (aba ? 1 : 2)) cands = cands.filter((k) => k !== two);
  // the step's own keys (being taught, or mixed once all are learned) about two of three times, the rest fill in
  const mine = (k) => rot.includes(k) || own.includes(k);
  const teach = cands.filter(mine), review = cands.filter((k) => !mine(k));
  // a filler every third task (when the last two were teaching items and a filler can come)
  const needFill = review.length && (!teach.length || (h.length >= 2 && h.slice(-2).every(mine)) || (h.length > 0 && rnd() < 0.34)); // a round opens with what it teaches
  const weak = review.filter((k) => kcLevel(data, k) < 4 && !h.slice(-3).includes(k)); // a slipped key first
  const from = needFill ? (weak.length ? weak : review) : teach;
  // least recently asked first; ties at random
  const min = Math.min(...from.map(lastAsked));
  const pick = from.filter((k) => lastAsked(k) === min);
  // a key never asked in this round: teaching order (the first new key is shown first); else at random
  const key = min < 0 && from === teach ? pick[0] : pick[Math.floor(rnd() * pick.length) % pick.length];
  const lv = R.check ? 4 : Math.max(1, kcLevel(data, key) || 1);
  const intro = lv === 1 && !(((kcState(data).it[key] || {}).n) > 0);
  const pc = pcOfKey(key);
  const spell = pc !== null && !isWhite(pc) && lv >= 3 ? (rnd() < 0.5 ? '#' : 'b') : null;
  return { key, lv, intro, spell, oct: ((kcState(data).it[key] || {}).oct ?? null) };
}
// Why an attempt is not independent: level 1 is taught (keys lit), a Show is a hint, a second try or the same key
// right after itself is not a first try of its own.
export function kcDep({ lv = 2, hint = false, again = false, same = false } = {}) {
  const d = [];
  if (again) d.push('again');
  if (same) d.push('same');
  if (hint) d.push('hint');
  if (lv <= 1) d.push('teach');
  return d;
}
// Stores one answered task in data.kc and returns { from, to } levels. first = right with no wrong key and no Show.
// m = the key that was right (for an any-octave item: its octave is remembered for level 3).
export function kcAnswer(data, key, { first, hint = false, m = null, now = 0 } = {}) {
  const K = kcState(data);
  const r = K.it[key] || (K.it[key] = { lv: 1, run: 0, n: 0, ok: 0, t: 0 });
  const from = r.lv || 1;
  r.lv = from;
  r.n = (r.n || 0) + 1; r.t = now;
  if (m !== null) r.oct = octaveOf(m);
  if (first && !hint) {
    r.ok = (r.ok || 0) + 1;
    r.run = (r.run || 0) + 1;
    if (r.lv < 4 && r.run >= KC.UP) { r.lv++; r.run = 0; }
  } else {
    r.run = 0;
    if (!hint && r.lv > 1) r.lv--; // a miss: help comes back one level; a Show alone keeps the level
  }
  delete r.pl;
  markDone(data, now);
  return { from, to: r.lv };
}
// The round's result for the summary: per item the level before and after, first tries counted only where independent.
export function kcSummary(res) {
  const by = new Map();
  for (const x of res) {
    const b = by.get(x.key) || { key: x.key, name: kcName(x.key), n: 0, ok: 0, from: x.from, to: x.to, ms: [] };
    b.n++; if (x.first && !x.dep.length) b.ok++; b.to = x.to; if (x.first && x.lv >= 4) b.ms.push(x.ms);
    by.set(x.key, b);
  }
  const own = res.filter((x) => !x.dep.length);
  return { items: [...by.values()], n: own.length, ok: own.filter((x) => x.first).length, up: [...by.values()].filter((b) => b.to > b.from), down: [...by.values()].filter((b) => b.to < b.from) };
}
// Log entry of one attempt (data.log): the item key, its level (lv) and spelling, the round (rd), dep always written.
export function kcEntry({ key, lv, spell, rd, ms, errs, hint, wrong, dep, m, now }) {
  return { t: now, kind: isGrp(key) ? 'kgrp' : 'note', key, mode: 'keys', lv, ...(spell ? { sp: spell } : {}), rd, exp: [[...(midiOf(key) !== null ? [midiOf(key)] : isGrp(key) ? GRP_PCS[key] : [pcOfKey(key)])]], exact: midiOf(key) !== null ? 1 : 0,
    ms: Math.round(ms || 0), errs: errs || 0, hints: hint ? 1 : 0, listens: 0, again: 0, dep: [...dep], skip: 0, first: !errs && !hint ? 1 : 0, wrong: wrong || [], ...(m != null ? { m } : {}) };
}

// Restore: per item the record with more answers (the same count: the later one).
export function mergeKc(a, b) {
  const ok = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
  if (!ok(a) || !ok(a.it)) return ok(b) && ok(b.it) ? b : ok(a) ? a : null;
  if (!ok(b) || !ok(b.it)) return a;
  const it = { ...a.it };
  for (const [k, y] of Object.entries(b.it)) {
    if (k === '__proto__' || k === 'constructor' || !ok(y)) continue;
    const x = it[k];
    it[k] = !ok(x) ? y : (y.n || 0) > (x.n || 0) || ((y.n || 0) === (x.n || 0) && (y.t || 0) > (x.t || 0)) ? y : x;
  }
  return { ...a, it, v: 1 };
}
