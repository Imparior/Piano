// One generic answer matcher for every trainer. Pure logic, no DOM, no clock: callers pass timestamps (ms).
//
// A task is steps[]; a step is one expected answer (a note = 1 id, a chord = 3-4 ids, a sequence = several steps):
//   { ids: [..], exact: false, neutral: [..], bass: null }
//   ids     what must be played: pitch classes (any octave), or midi numbers when exact = true
//   neutral keys that are allowed but neither help nor hurt (e.g. the reference note of an interval)
//   bass    optional pitch class that must be the lowest key (chord inversions)
//   pair    the one id must be played twice, two different keys with the same pitch class (the same note in two
//           octaves, one per hand)
//   keep    keys still held from the previous step that belong to this step count as pressed (common tones of a
//           chord progression stay down; an interval is finished by adding the second note to the held first one)
//   derive  optional function(prevMidis) -> fields merged into the step when it begins. prevMidis = [the key that
//           finished the previous step]. An interval accepts its first note in any octave and derives the second
//           note from the key that was pressed. The task's steps[i] is replaced by the resolved step.
//
// Rules:
//  - Keys already held when a step starts ("ghost" keys) are ignored until released. This covers keys still held
//    from the previous task and, in a sequence, from the previous step.
//  - A key whose id is not in ids is wrong: counted, shown red while held, blocks completion while held.
//  - A step is complete when every id is covered and no wrong key is held. Covered = held now, or pressed within
//    `windowMs` of the latest press (so a quick rolled chord counts even if a finger already lifted).
//    Completion is checked on every press and release (releasing the wrong key can complete the answer).
//  - Wrong bass counts one error per attempt (until all keys are up).
//  - Echo (option echoMs, 0 = off; the song screen uses ECHO_MS): the CHORD just accepted (a step of 2+ keys) struck
//    again: two or more of its keys within windowMs of each other, before any other key of the new step and within
//    echoMs of the acceptance. The first of those keys is judged wrong when it comes (nothing tells yet); the second
//    one returns { type: 'echo', undo: first key }: that error is taken back (errs - 1, the key no longer held bad),
//    and every later key of the chord in the window is 'echo' too. The player was not sure the chord counted and played
//    it again; that is not a wrong note (plan W1-A, 2026-12-13). One key of it played again stays wrong: in a melody
//    that is a real slip (the note before instead of the next one).
//
//  - Move on (option moveOn, the song screen's Learn and Learn from memory; Viktor 2026-12-13 "ошибаешься и все оно
//    зависает и не дает дальше играть с ошибкой, убрать нахер"): a wrong key is still counted and returned as 'wrong',
//    but it also stands for the nearest note of the step not covered yet (`fill`) and never blocks while held. When every
//    note of the step is covered, by right or wrong keys, the step is over: the wrong result carries `adv` = the step /
//    done result. A key of a note just filled by a wrong key, pressed again within FIX_MS before any other key, is the
//    player fixing it: { type: 'fix' }, neither right nor wrong, and the run goes on from the next step. When the note a
//    wrong key stands for is played in the same strike after all, the wrong key stands for the nearest note still open:
//    the result says `moved` = { midi, from, to }.
//  - Left behind (moveOn; one slip must not break the run, Viktor's yes 2026-12-23): a note left out used to hold the run on
//    its chord while the player went on, and every right key after it was wrong. Keys at most SAME_MS apart, none twice,
//    are one strike. Two ways to go on, both close the steps the player has left:
//     1. leave: a key that is not in this chord but in the next one, when an earlier strike had a right key of this chord.
//        The whole strike counts in the next chord, unless one of its keys belongs to this chord only: then the key is a
//        slip inside the chord, as before.
//     2. jump: `alt` follows a second reading of the keys, one step ahead. It begins with a wrong key that belongs to the
//        next step (a step skipped, or only a slip onto that key) and with a chord struck again that is also the next
//        chord. As long as both readings hold, the run stays where it is; a key only the reading ahead can explain
//        moves the run there.
//    The key is judged in the step it belongs to, and its result carries `left` = { from, to, miss: [{ index, ids }], errs }:
//    the steps from..to-1 are closed, ids = notes nobody played, errs = the new mistakes in it: 1, or 0 when a wrong key was
//    already counted for them. A key in a chord both steps share belongs to the step that waits. For FIX_MS after a leave
//    the notes of the closed chord, played late, are 'fix'.
//  - Going back (moveOn; big check C1-1, 2026-12-23): after a slip the player may go back and play those chords again. The
//    run has moved on by then, so `backs` follows the keys through the steps behind it: one reading per step he may have
//    gone back to (at most BACK_SLIP steps to the slip, and BACK_MORE steps before it). A wrong key such a reading explains
//    is counted, but once more than that key speaks for the way back it fills nothing until the chord is over. A chord there
//    struck in full, with two keys since the reading began that are wrong in the run, makes the reading sure: those
//    mistakes are taken back (`undo` = [{ midi, wrong }], the key itself is 'fix'), and the keys are 'fix' until the player
//    is back where the run waits. The notes he left out before that stay counted. Only one wrong key can as well be a slip:
//    it stays a mistake.
//
// Results of press/release: { type: 'ok'|'wrong'|'step'|'done'|'ghost'|'neutral'|'release'|'ignored'|'echo'|'fix', errs, ... }
//   `left` can come with any of them, `undo` with 'echo' (one midi) and 'fix' (a list); `late` with 'done': the keys before
//   this one ended the run, it is no part of it;
//   wrong carries midi and id (what was pressed, for confusion stats) and reason ('note' | 'bass');
//   step carries index of the finished step (more steps follow); done means the whole task is answered.
//
// trace: every key event since startTask as [t, midi, velocity (0 = release), result type], for the attempt log.

import { pcOf } from './theory.js';

export const ECHO_MS = 1500;
export const FIX_MS = 1500;
export const SAME_MS = 150; // keys at most this far apart are one strike
export const ON_MS = 2000; // a longer wait before a key: the player looks for a key or corrects, and did not simply play on
export const REDO_MS = 5000; // a chord with a wrong or a missing key, played again to put it right, is no new mistake for this long
export const BACK_SLIP = 8; // a slip at most this many steps behind can be gone back to
export const BACK_MORE = 4; // and the player may begin this many steps before it

export function createMatcher({ windowMs = 250, echoMs = 0, moveOn = false } = {}) {
  let steps = [];
  let si = 0;
  let step = null;
  let ghost = new Set();
  let held = new Map(); // midi -> 'good' | 'bad' | 'neutral'
  let recent = []; // [{ id, midi, t }] good presses
  let errs = 0;
  let done = false;
  let bassErr = false;
  let lastGood = null;
  let trace = [];
  let filled = new Set(); // moveOn: ids of this step covered by a wrong key
  let fix = null; // moveOn: { ids, lost, t } the step before had a wrong or a missing key: its ids, and those lost to wrong keys
  let strike = []; // moveOn: [{ id, midi, t, ok }] the keys of the strike going on; ok = right in this step
  let got = new Set(); // moveOn: ids of this step played right in earlier strikes
  let slips = 0; // moveOn: wrong keys counted in this step
  let swap = null; // moveOn: { m, id } the wrong key of this strike and the note it stands for
  let spill = -Infinity; // moveOn: when a wrong key last closed a step: the other keys of that strike close no more
  let slow = false; // moveOn: the player waited longer than ON_MS before this key
  let alt = null; // moveOn: { from, i, got, miss } the reading one step ahead: where it began, its step, the ids played there, a mistake not counted yet
  let slipAt = []; // moveOn: the steps with a wrong or a left-out note
  let backs = []; // moveOn: [{ b, got, full, t0, sure }] readings behind the run: step, its ids played, chords played in full, begin, no doubt
  let tried = []; // moveOn: [{ m, id, t, wrong, at, open }] keys judged in the run while a reading behind explains them; open = a wrong key that fills nothing yet
  let backT = null, backIds = new Set(); // moveOn: the last key and the strike the readings behind follow
  let echo = null; // { ids: Set of the accepted chord's ids, t: acceptance, first, ft: its first key again and when, conf }
  const MAX_TRACE = 64;
  const note = (t, m, v, r) => {
    if (trace.length < MAX_TRACE) trace.push([t, m, v, r.type]);
    return r;
  };

  const idOf = (m) => (step.exact ? m : pcOf(m));

  function begin(i, heldNow, prev = []) {
    si = i;
    let s = steps[i];
    if (s.derive) s = steps[i] = { ...s, ...s.derive(prev), derive: undefined };
    step = { ids: s.ids, exact: !!s.exact, neutral: s.neutral || [], bass: s.bass ?? null, pair: !!s.pair };
    ghost = new Set(heldNow);
    held = new Map();
    if (s.keep && i > 0) for (const m of heldNow) if (step.ids.includes(idOf(m))) { ghost.delete(m); held.set(m, 'good'); }
    recent = [];
    bassErr = false;
    filled = new Set();
    got = new Set();
    slips = 0;
    swap = null;
    for (const k of strike) k.ok = false;
  }

  function check(now) {
    if (done) return null;
    if (!moveOn) for (const kind of held.values()) if (kind === 'bad') return null;
    const live = recent.filter((r) => now - r.t <= windowMs);
    const cov = new Set([...live.map((r) => r.id), ...filled]);
    const good = live.map((r) => r.midi);
    for (const [m, kind] of held) if (kind === 'good') { cov.add(idOf(m)); good.push(m); }
    if (!step.ids.every((i) => cov.has(i))) return null;
    if (step.pair && new Set(good).size < 2) return null;
    if (step.bass !== null) {
      const low = Math.min(...good);
      if (pcOf(low) !== pcOf(step.bass)) {
        if (bassErr) return null;
        bassErr = true;
        errs++;
        return { type: 'wrong', reason: 'bass', midi: low, id: idOf(low), errs };
      }
    }
    if (si < steps.length - 1) {
      const index = si;
      const was = new Set(step.ids);
      fix = filled.size ? { ids: new Set(step.ids), lost: new Set(filled), t: now } : null;
      begin(si + 1, [...ghost, ...held.keys()], lastGood === null ? [] : [lastGood]);
      echo = echoMs > 0 && was.size > 1 ? { ids: was, t: now, first: null, ft: 0, conf: false } : null;
      // with keep, the next step can already be complete (both notes of an interval are down)
      return (steps[si].keep && check(now)) || { type: 'step', index, errs };
    }
    done = true;
    fix = null;
    return { type: 'done', errs };
  }

  // the note of the step a wrong key stands for: the nearest one in pitch not covered yet (moveOn)
  function nearestOpen(m, now) {
    const cov = new Set(filled);
    for (const r of recent) if (now - r.t <= windowMs) cov.add(r.id);
    for (const [k, kind] of held) if (kind === 'good') cov.add(idOf(k));
    const d = (i) => (step.exact ? Math.abs(i - m) : Math.min((i - pcOf(m) + 12) % 12, (pcOf(m) - i + 12) % 12));
    let best = null;
    for (const i of step.ids) if (!cov.has(i) && (best === null || d(i) < d(best))) best = i;
    return best;
  }

  // Close the steps before step `to` and judge the key there, with the keys of its strike (`using`: the ids played there).
  function goTo(to, using, miss, add, m, id, t) {
    const from = si, ids = step.ids;
    if (add || miss.some((x) => x.ids.length)) slipAt.push(from);
    const down = new Set([...ghost, ...held.keys()]);
    const mine = strike.filter((k) => k.midi !== m && using.has(k.id) && t - k.t <= windowMs);
    errs += add;
    begin(to, [...down].filter((k) => !mine.some((x) => x.midi === k)));
    for (const x of using) if (x !== id && !mine.some((k) => k.id === x)) got.add(x);
    for (const k of mine) { k.ok = true; recent.push({ id: k.id, midi: k.midi, t: k.t }); if (down.has(k.midi)) held.set(k.midi, 'good'); }
    echo = null;
    fix = null;
    const r = right(m, id, t);
    return { r: { ...r, left: { from, to, miss: miss.filter((x) => x.ids.length), errs: add } }, ids };
  }

  const openNow = () => step.ids.filter((x) => !got.has(x) && !filled.has(x) && !strike.some((k) => k.ok && k.id === x));

  // The reading ahead takes the key: true when it still holds.
  function altTakes(id) {
    const ids = steps[alt.i].ids, next = steps[alt.i + 1];
    if (ids.includes(id) && !alt.got.has(id)) { alt.got.add(id); return true; }
    if (next && !next.derive && next.ids.includes(id) && ids.every((x) => alt.got.has(x))) { alt.i++; alt.got = new Set([id]); return true; }
    return false;
  }

  // The key joins the strike going on or begins a new one.
  function toStrike(m, id, t) {
    const last = strike[strike.length - 1];
    if (last && (t - last.t > SAME_MS || strike.some((k) => k.id === id))) { for (const k of strike) if (k.ok) got.add(k.id); strike = []; swap = null; }
    strike.push({ id, midi: m, t, ok: false });
    slow = !!last && t - last.t > ON_MS;
  }

  // "Left behind": the result of a key that belongs to a later step, or null when the key is judged in this one.
  function goOn(m, id, t) {
    toStrike(m, id, t);
    if (alt && (slow || !altTakes(id))) alt = null;
    const next = steps[si + 1];
    if (!next || next.derive || step.neutral.includes(id)) return null;
    if (step.ids.includes(id)) {
      // the chord is struck again and the keys are in the next one too: a new try, or the player is one step ahead
      const now = strike.map((k) => k.id);
      if (!alt && got.size && openNow().length && now.every((x) => next.ids.includes(x))) alt = { from: si, i: si + 1, got: new Set(now), miss: { index: si, ids: openNow() } };
      return null;
    }
    if (fix && fix.lost.has(id) && t - fix.t <= FIX_MS) return null; // a note just lost to a wrong key, played again: the fix comes first
    if (alt && alt.i > si && !(echo && echo.ids.has(id) && t - echo.t <= echoMs)) {
      const a = alt;
      alt = null;
      return goTo(a.i, a.got, [a.miss || { index: si, ids: a.from === si ? openNow() : [] }], a.miss && !slips ? 1 : 0, m, id, t).r;
    }
    // the first key of what could have been the last chord struck again was a plain wrong key: it stands for the one open note
    if (echo && echo.first != null && !echo.conf && next.ids.includes(id) && openNow().length === 1 && !(echo.ids.has(id) && echo.first !== m && t - echo.ft <= windowMs)) return goTo(si + 1, new Set(), [], 0, m, id, t).r;
    if (got.size && next.ids.includes(id) && strike.every((k) => !k.ok || next.ids.includes(k.id))) {
      for (const k of strike) k.ok = false;
      const open = openNow(), add = open.length && !slips ? 1 : 0;
      const { r, ids } = goTo(si + 1, new Set(strike.map((k) => k.id).filter((x) => next.ids.includes(x))), [{ index: si, ids: open }], add, m, id, t);
      alt = null;
      if (!done) fix = { ids: new Set(r.type === 'ok' ? ids : [...ids, id]), lost: new Set(), t };
      return r;
    }
    return null;
  }

  // "Going back": every reading behind the run takes the key or ends. Returns { behind, arrived, full }: a reading that still
  // holds behind the run, one that has caught up with it, one whose chord this key completes.
  function goBack(id, t) {
    const fresh = backT === null || t - backT > SAME_MS || backIds.has(id);
    if (fresh) backIds = new Set();
    backIds.add(id);
    backT = t;
    let arrived = false, full = false;
    const kept = [];
    for (const h of backs) {
      const ids = steps[h.b].ids;
      const over = h.sure ? h.got.size > 0 : ids.every((x) => h.got.has(x));
      if (ids.includes(id) && !h.got.has(id)) h.got.add(id);
      else if (fresh && over && h.b + 1 === si && step.ids.includes(id)) { arrived = true; continue; }
      else if (fresh && over && h.b + 1 < si && steps[h.b + 1].ids.includes(id)) { h.b++; h.got = new Set([id]); }
      else if (fresh && ids.includes(id)) h.got = new Set([id]);
      else continue;
      if (ids === steps[h.b].ids && ids.length > 1 && ids.every((x) => h.got.has(x))) { h.full++; full = true; }
      kept.push(h);
    }
    backs = kept;
    const at = slipAt.filter((i) => i >= si - BACK_SLIP);
    if (got.size || strike.length) at.push(si);
    if (fresh && at.length) {
      for (let i = Math.max(0, Math.min(...at) - BACK_MORE); i < si; i++) {
        if (steps[i].derive || !steps[i].ids.includes(id) || backs.some((h) => h.b === i && h.got.size === 1)) continue;
        backs.push({ b: i, got: new Set([id]), full: 0, t0: t, sure: false });
      }
    }
    return { behind: backs.length > 0, arrived, full };
  }

  // The keys that were wrong only because he went back: they fill a note of their step after all when the reading ends or its
  // chord is over. The result of the step they finish, or null.
  function settle(t) {
    let any = false;
    for (const k of tried) {
      if (!k.open) continue;
      k.open = false;
      if (k.at !== si) continue;
      const fill = nearestOpen(k.m, t);
      if (fill != null) { filled.add(fill); any = true; }
    }
    return any ? check(t) : null;
  }

  const forgetBack = () => { backs = []; tried = []; };

  function pressInner(m, t) {
    if (!step || done) return { type: 'ignored', errs };
    if (ghost.has(m)) return { type: 'ghost', errs };
    const id = idOf(m);
    if (!moveOn) return judge(m, id, t, false);
    const sure = backs.some((h) => h.sure);
    const { behind, arrived, full } = goBack(id, t);
    if (sure) {
      if (!arrived && backs.some((h) => h.sure)) return again(m, t);
      for (const h of backs) { h.sure = false; h.full = 0; }
      // keys of this strike taken for the chord behind belong to the step that waits
      for (const k of strike) if (!k.ok && t - k.t <= SAME_MS && k.id !== id && step.ids.includes(k.id) && held.get(k.midi) === 'neutral') { k.ok = true; held.set(k.midi, 'good'); recent.push({ id: k.id, midi: k.midi, t: k.t }); }
      tried = [];
      return judge(m, id, t, false);
    }
    const isWrong = !step.ids.includes(id);
    const wrongIn = (h) => tried.filter((k) => k.wrong && k.t >= h.t0).length + (isWrong ? 1 : 0);
    if (full) {
      const won = backs.filter((h) => steps[h.b].ids.length > 1 && steps[h.b].ids.every((x) => h.got.has(x)) && wrongIn(h) > 1);
      if (won.length) return goneBack(won, m, t);
    }
    let left = null;
    if (!behind || full) {
      const from = si, adv = settle(t);
      if (!behind) tried = [];
      if (adv && adv.type === 'done') { held.set(m, 'neutral'); return { ...adv, late: true }; }
      if (si !== from) left = { from, to: si, miss: [], errs: 0 };
    }
    const sign = backs.some((h) => h.full > 0 || h.got.size > 1); // more than this one key speaks for the way back
    const at = si, r = judge(m, id, t, sign && !full);
    if (behind && (r.type === 'ok' || r.type === 'wrong')) tried.push({ m, id, t, wrong: r.type === 'wrong', at, open: r.type === 'wrong' && !!r.wait, fill: r.fill ?? null });
    if (r.type === 'echo' && r.undo != null) tried = tried.filter((k) => k.m !== r.undo); // already taken back
    if (r.type === 'wrong') slipAt.push(at);
    delete r.wait;
    return left ? { ...r, left: r.left ? { ...r.left, from: left.from } : left } : r;
  }

  // a key of a chord played again behind the run
  function again(m, t) {
    held.set(m, 'neutral');
    toStrike(m, idOf(m), t);
    swap = null;
    alt = null;
    echo = null;
    fix = null;
    return { type: 'fix', midi: m, errs };
  }

  // The reading behind is sure: what it explains was no mistake.
  function goneBack(won, m, t) {
    const t0 = Math.min(...won.map((h) => h.t0));
    const undo = tried.filter((k) => k.t >= t0 && (k.wrong || k.at === si));
    for (const k of undo) {
      if (k.wrong) { errs--; if (k.at === si) { slips = Math.max(0, slips - 1); if (k.fill != null) filled.delete(k.fill); } }
      if (held.has(k.m)) held.set(k.m, 'neutral');
      recent = recent.filter((x) => x.midi !== k.m);
    }
    for (const h of won) h.sure = true;
    backs = won;
    tried = [];
    return { ...again(m, t), undo: undo.map((k) => ({ midi: k.m, wrong: k.wrong })) };
  }

  function judge(m, id, t, wait) {
    if (moveOn) { const on = goOn(m, id, t); if (on) return on; }
    // one wrong chord is one mistake: its other keys are wrong too, but stand for no further note (lessons check of
    // 0.107.2: three keys at once ran a short join to its end and used up a try)
    if (moveOn && t - spill <= SAME_MS && !step.ids.includes(id) && !step.neutral.includes(id) && !(fix && (fix.lost.has(id) || fix.ids.has(id))) && !(steps[si + 1] && steps[si + 1].ids && steps[si + 1].ids.includes(id))) { // (a note of the chord just closed, or of the next one, is left to the rules below)
      held.set(m, 'bad');
      errs++;
      return { type: 'wrong', reason: 'note', midi: m, id, errs };
    }
    if (fix) {
      const f = fix;
      fix = null; // any other key ends the window
      const inTime = f.lost.has(id) && t - f.t <= FIX_MS, again = f.ids.size > 1 && f.ids.has(id) && t - f.t <= REDO_MS;
      if ((inTime || again) && !step.ids.includes(id) && !step.neutral.includes(id)) { held.set(m, 'neutral'); if (f.ids.size > 1) fix = f; return { type: 'fix', midi: m, errs }; }
    }
    let cand = false; // the first key of a possible echo: judged wrong, but it fills nothing until it is known
    if (echo) {
      const e = echo;
      if (e.ids.has(id) && !step.ids.includes(id) && !step.neutral.includes(id) && t - e.t <= echoMs) {
        if (e.conf) return { type: 'echo', midi: m, errs };
        if (e.first != null && e.first !== m && t - e.ft <= windowMs) {
          e.conf = true;
          errs--;
          slips = Math.max(0, slips - 1);
          if (alt && !alt.miss) alt.miss = { index: si, ids: step.ids.slice() }; // that wrong key was the mistake of the reading ahead
          held.delete(e.first);
          return { type: 'echo', midi: m, undo: e.first, errs };
        }
        if (e.first == null) { e.first = m; e.ft = t; cand = true; } // judged wrong below; the window stays open for a second key
        else echo = null;
      } else echo = null; // any other key of the new step ends the echo window, whatever it is
    }
    if (step.neutral.includes(id) && !step.ids.includes(id)) {
      held.set(m, 'neutral');
      return { type: 'neutral', errs };
    }
    if (!step.ids.includes(id)) {
      held.set(m, 'bad');
      errs++;
      slips++;
      const r = { type: 'wrong', reason: 'note', midi: m, id, errs };
      const next = steps[si + 1];
      if (moveOn && !alt && !slow && next && !next.derive && next.ids.includes(id)) alt = { from: si, i: si + 1, got: new Set(strike.map((k) => k.id).filter((x) => next.ids.includes(x))), miss: null };
      if (wait && !cand) r.wait = true;
      else if (moveOn && !cand) {
        const fill = nearestOpen(m, t);
        if (fill != null) { filled.add(fill); swap = { m, id: fill }; r.fill = fill; const adv = check(t); if (adv && (adv.type === 'step' || adv.type === 'done')) { r.adv = adv; spill = t; } }
      }
      return r;
    }
    return right(m, id, t);
  }

  function right(m, id, t) {
    held.set(m, 'good');
    lastGood = m;
    recent = recent.filter((r) => t - r.t <= windowMs);
    recent.push({ id, midi: m, t });
    if (!moveOn) return check(t) || { type: 'ok', midi: m, errs };
    const k = strike[strike.length - 1];
    if (k) k.ok = true;
    let moved = null;
    if (swap && swap.id === id) {
      const to = nearestOpen(swap.m, t);
      if (to != null) { filled.delete(id); filled.add(to); moved = { midi: swap.m, from: id, to }; }
      swap = null;
    }
    const r = check(t) || { type: 'ok', midi: m, errs };
    return moved ? { ...r, moved } : r;
  }

  function releaseInner(m, t) {
    if (ghost.delete(m)) return { type: 'ghost', errs };
    if (!step || done || !held.has(m)) return { type: 'ignored', errs };
    held.delete(m);
    if (!held.size) bassErr = false;
    if (backT !== null && t - backT > SAME_MS) { const adv = settle(t); if (adv) return adv; } // the chord is over
    return check(t) || { type: 'release', errs };
  }

  const api = {
    // Start a whole task (all its steps). heldNow = keys held right now; they become ghosts.
    startTask(task, heldNow = [], windowOverride) {
      if (windowOverride) windowMs = windowOverride;
      steps = task.steps;
      lastGood = null;
      errs = 0;
      spill = -Infinity;
      trace = [];
      echo = null;
      fix = null;
      done = false;
      strike = [];
      slow = false;
      alt = null;
      slipAt = [];
      backT = null;
      backIds = new Set();
      forgetBack();
      begin(0, heldNow);
    },
    // Start a single step (same as a task with one step).
    start(s, heldNow = [], windowOverride) {
      api.startTask({ steps: [s] }, heldNow, windowOverride);
    },
    press(m, t, vel = 64) {
      return note(t, m, vel || 1, pressInner(m, t));
    },
    release(m, t) {
      return note(t, m, 0, releaseInner(m, t));
    },
    // Display state per held key: 'ok' | 'bad' (ghost and neutral keys are not painted).
    view() {
      const o = {};
      for (const [m, kind] of held) if (kind !== 'neutral') o[m] = kind === 'good' ? 'ok' : 'bad';
      return o;
    },
    get errs() { return errs; },
    get done() { return done; },
    get stepIndex() { return si; },
    get step() { return steps[si]; },
    get trace() { return trace; },
  };
  return api;
}
