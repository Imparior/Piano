// Guided Learning runner rules (plan "Guided learning", thread E; Viktor 2026-12-16 "Как советуешь": Start Learning in
// place of the Lesson button, three session types, a wrong key waits only on the first passes of a new fragment and in
// Memory). Pure: no DOM, no clock. guide.js plans the blocks; this file turns one block into the song-screen runs it is
// played as (its steps), says what a finished run does inside the block, and what the More menu changes.
//
//   blockSteps(block, song, bs) -> [step]       step = { id, title, sub, from, to, hands, mode, win?, need, stage, wait, once?, aid? }
//                                               mode: listen | understand | notes | recall | rhythm | perf | break
//   stepAfter(block, step, tries, o) -> { act: pass | next | again | cut | offer | end, cut?, offers?, timeUp?, ok? }
//   tryTrouble(e, song, bs) -> [{ bar, beat, wrong, ms }]   where a run went wrong or stopped
//   cutOf(step, tries) -> { from, to, bar } | null    after 3 tries not clean: the 1-2 bars that stop him (tries: { ok, tr })
//   withCut(steps, si, cut) / wholeAgain(steps, si)    those bars in front of the step / his tap on Whole again
//   withOffer(steps, si, offer) -> { steps, si }      smaller | letters | hands: easier steps put in front of this one
//   easierOffers(step) / gBlockLine(block) / sitRows(done) / sitLine(rec)
//   stepWords(block, step) -> { title, goal }   the task as a sentence and what counts (the lesson's header, 0.104.0)
//   cleanLine(block, step, next)                the line after a clean try
//
// The in-block cadence is guide.js blockStep (one clean run: next; 3 failed in a row and every 3 more: one offer; block
// time is a guide). Every step passes on one clean run (Viktor 2026-12-23: no playing the same bars 3 times in every
// mode). Only the old Tempo block (off) asks for two.

import { blockStep, GUIDE } from './guide.js';
import { rtBlockSteps } from './rtplan.js';
import { FLOWSIT, spotIdOf } from './flowsit.js';
import { readAttempt } from './attempts.js';
import { lhBars, lhJump } from './lhmap.js';
import { seamWindow, bars as barList, sliceNotes } from './song.js';

export const KIND_TITLE = { cold: 'Cold check', recheck: 'Recheck', seam: 'Transitions', lh: 'Left hand order', join: 'Join hands', learn: 'Go on', new: 'New material', tempo: 'Tempo', rhythm: 'Rhythm', control: 'Control', break: 'Break', flow: 'Connection', flowknown: 'Known part', flowlisten: 'Listen and play', flowlong: 'Longer part', flowplay: 'Play freely' };
export const STEP_TITLE = { listen: 'Listen', rtlisten: 'Listen', rttap: 'Tap', rtguided: 'Play with the click', understand: 'Understand', R: 'Right hand', L: 'Left hand', B: 'Both hands', memory: 'Memory', rhythm: 'Rhythm', connect: 'Connect', mem: 'From memory', play: 'Play', jump: 'Jump' };
export const TYPES = [['normal', 'Full lesson', 'A short look back, then new bars.'], ['flow', 'Without stopping', 'Bars you know: the places where you wait.'], ['light', 'Easy, nothing new', 'Bars you know, for a tired evening.'], ['song', 'Only this song', 'Only this song, no general drills.']];
export const OFFER_TITLE = { smaller: 'Fewer bars', letters: 'With notes', hands: 'Hands apart' };
export const HAND_WORD = { R: 'right hand', L: 'left hand', B: 'both hands' };

export const barsLabel = (from, to) => (to - from === 1 ? `Bar ${from + 1}` : `Bars ${from + 1}–${to}`);
const low = (s) => s[0].toLowerCase() + s.slice(1);

// "Bar 17 into 18" | "Into beat 2 of bar 17", from a block's spot or the stored spot id ('16>17' | '17@2')
export function spotWords(b) {
  const id = spotIdOf(b) || '';
  let m = /^(\d+)>(\d+)$/.exec(id);
  if (m) return `Bar ${m[1]} into ${m[2]}`;
  m = /^(\d+)@([\d.]+)$/.exec(id);
  return m ? `Into beat ${m[2]} of bar ${m[1]}` : barsLabel(b.from, b.to);
}

// The two lines of a task in a list: what to do, as a sentence with its bars (new design, hand-off section 2, approved by
// Viktor 2026-12-28 "Да, как в макете"), and how. No planner words: he read "Transitions · bar 12 into 13" and did not know what to do.
export function gBlockLine(b) {
  const bars = barsLabel(b.from, b.to), l = low(bars), j = b.bar != null ? `bars ${b.bar} and ${b.bar + 1}` : l;
  const title = {
    cold: `Do you still know ${l}?`,
    recheck: `${bars} from memory, once more`,
    control: `Check: ${l}`,
    seam: `Join ${j}`,
    lh: `Left hand: positions in ${l}`,
    join: `${bars}, hands together`,
    learn: `${bars}: keep going`,
    new: `New: ${l}`,
    tempo: b.bpm ? `${bars} at ${b.bpm} bpm` : `${bars} in time`,
    rhythm: `Rhythm of ${l}`,
    break: 'Take a break',
    flow: `${spotWords(b)} without a wait`,
    flowknown: `${bars} once through`,
    flowlisten: `Listen, then play ${l}`,
    flowlong: `${bars} in one go`,
    flowplay: `Play ${l} as you like`,
  }[b.kind] || bars;
  const sub = {
    cold: b.mode === 'learn' ? 'With the notes, one try' : 'From memory, one try',
    recheck: 'One try',
    control: b.mode === 'learn' ? 'With the notes, one try' : 'From memory, one try',
    seam: b.once ? 'One try' : [b.lhFirst ? 'Left hand first' : '', b.tries ? `up to ${b.tries} tries` : ''].filter(Boolean).join(', ').replace(/^u/, 'U') || 'Over the bar line without a stop',
    lh: 'From memory, one after another',
    join: 'Slowly, with the notes',
    learn: 'The next steps',
    new: 'Listen, look what changes, then play',
    tempo: 'With the click',
    rhythm: `First listen, tap the rhythm, then play it with the click${b.bpm ? ` at ${b.bpm} bpm` : ''}`,
    break: 'Stand up, stretch, then go on',
    flow: 'One time across and you move on',
    flowknown: b.mode === 'memory' ? 'From memory, one try' : 'With the notes, one try',
    flowlisten: 'The app plays first',
    flowlong: 'One try, nothing stops you',
    flowplay: 'Nothing is judged',
  }[b.kind] || '';
  return { title, sub, why: b.why || '' };
}

// The task of the step on screen (the header of the lesson): the sentence, and one line with the hands, what counts and
// how many times.
const HANDS_GO = { R: 'Right hand', L: 'Left hand', B: 'Both hands' };
export function stepWords(b, s) {
  const title = s && s.mine ? `${barsLabel(s.from, s.to)} from memory` : gBlockLine(b).title;
  if (!s) return { title, goal: gBlockLine(b).sub };
  const h = HANDS_GO[s.alone || s.hands] || 'Both hands', need = Math.max(1, s.need || 1), part = s.from !== b.from || s.to !== b.to ? `, only ${low(barsLabel(s.from, s.to))}` : '';
  const count = s.once ? 'One try.' : need > 1 ? `${need} clean tries in a row.` : 'One clean try without stops.';
  const goal = s.mode === 'break' ? 'Stand up, stretch, shake out the hands.'
    : s.mode === 'listen' ? 'Listen once. The bars play by themselves.'
    : s.mode === 'understand' ? 'What stays and what changes. Read it, then play.'
    : s.rt === 'listen' ? 'Listen once, with the click and the count.'
    : s.rt === 'tap' ? `Tap the rhythm on any key, no notes. ${count}`
    : s.mode === 'flow' ? (s.spot ? `${h}. Play it once across without a wait.` : s.free ? 'Play them as you like. Nothing is judged.' : `${s.recall ? 'From memory' : h}. One time through, nothing stops you.`)
    : s.cut ? `${h}. Only ${low(barsLabel(s.from, s.to))} now, then the whole again.`
    : s.mode === 'rhythm' ? `${h}${part}, in time with the click. ${count}`
    : s.seam != null && s.id === 'lvL' && s.win ? `Left hand alone: the last sound of bar ${s.seam}, then the first of bar ${s.seam + 1}.`
    : s.seam != null && s.id === 'connect' ? `${h}, ${low(barsLabel(s.from, s.to))}.${s.from < s.seam ? ` Bar ${s.seam} only leads in: a slip there does not count.` : ` ${count}`}`
    : s.seam != null && s.win ? `${h}. The last beat of bar ${s.seam}, then the first of bar ${s.seam + 1}.`
    : s.seam != null ? `${h}. ${s.once ? 'One try,' : 'Play it once'} without stopping${s.to - s.from > 1 ? ' at the bar line' : ''}.`
    : s.mode === 'recall' ? `${s.hands === 'L' && b.kind === 'lh' ? 'Left hand from memory' : 'From memory'}${part}. ${count}`
    : `${h}${part}${s.once ? ', with the notes' : ''}. ${count}`;
  return { title, goal };
}

// The feedback line after the try that passed a step. next = the step that opens now, null = the task is done.
export function cleanLine(b, s, next = null) {
  if (s.cut) return `Clean. Now the whole again, ${low(barsLabel(next ? next.from : b.from, next ? next.to : b.to))}.`;
  if (next) return `Clean. Next: ${low(next.title)}.`;
  if (b.kind === 'seam' && b.bar != null) return `Clean. Bars ${b.bar} and ${b.bar + 1} are joined.`;
  if (['cold', 'recheck', 'control'].includes(b.kind)) return `Clean. You still know ${low(barsLabel(b.from, b.to))}.`;
  return `Clean. ${barsLabel(b.from, b.to)} done.`;
}

// A playing step with the block's wrong-key rule: 'wait' holds on a wrong key (first passes of a new fragment, memory),
// else the run moves on (0.40.3).
function play(block, o) {
  const wait = o.wait != null ? o.wait : block.wrongKey === 'wait';
  return { need: 1, stage: 'practice', hands: block.hands || 'B', ...o, wait: !!wait && o.mode !== 'rhythm' && o.mode !== 'perf' };
}

// The steps of a block.
export function blockSteps(block, song, bs = barList(song)) {
  const fin = block.hands || 'B', from = block.from, to = block.to, n = bs.length;
  const k = block.kind;
  if (k === 'break') return [{ id: 'break', title: 'Break', sub: 'A short break', mode: 'break', from, to, hands: fin, need: 0 }];
  // a control try on bars whose notes are not learned is played with the notes (big check F5, L5-4 / z19: never from memory first)
  if ((k === 'control' || k === 'cold') && block.mode === 'learn') return [play(block, { id: 'notes', title: STEP_TITLE[fin] || 'Play', sub: barsLabel(from, to) + ' with the notes, one try', from, to, hands: fin, mode: 'notes', need: 1, once: true, wait: true })];
  if (k === 'cold' || k === 'recheck' || k === 'control') return [play(block, { id: 'mem', title: STEP_TITLE.mem, sub: barsLabel(from, to) + ', one try', from, to, hands: fin, mode: 'recall', need: 1, once: true, wait: true })];
  // Flow steps (flowsit.js): mode 'flow' = one Free Flow pass on the song screen, nothing waits
  const flow = (o) => ({ need: 1, stage: 'practice', hands: fin, from, to, mode: 'flow', wait: false, ...o });
  if (k === 'flow') return [flow({ id: 'join', title: 'Across', sub: `${spotWords(block)}: play it without stopping`, win: block.win || null, spot: block.spot })];
  if (k === 'flowknown') return [flow({ id: 'known', title: block.mode === 'memory' ? STEP_TITLE.mem : 'With notes', sub: barsLabel(from, to) + ', one try', recall: block.mode === 'memory', once: true })];
  if (k === 'flowlisten') return [{ id: 'listen', title: STEP_TITLE.listen, sub: barsLabel(from, to) + ', as written', from, to, hands: fin, mode: 'listen', need: 0 }, flow({ id: 'play', title: STEP_TITLE.play, sub: barsLabel(from, to) + ', straight through', once: true })];
  if (k === 'flowlong') return [flow({ id: 'long', title: 'Longer part', sub: barsLabel(from, to) + ' in one go', once: true })];
  if (k === 'flowplay') return [flow({ id: 'free', title: 'Play freely', sub: barsLabel(from, to) + ', as you like', once: true, free: true })];
  if (k === 'lh') return [play(block, { id: 'L', title: 'Left hand from memory', sub: barsLabel(from, to) + ': positions in order', from, to, hands: 'L', mode: 'recall', wait: true, once: !!block.once })];
  if (k === 'join') return [play(block, { id: 'B', title: STEP_TITLE.B, sub: barsLabel(from, to) + ', slowly, with the notes', from, to, hands: 'B', mode: 'notes' })];
  if (k === 'tempo') return [play(block, { id: 'rhythm', title: 'In time', sub: barsLabel(from, to) + (block.bpm ? ` in time at ${block.bpm} bpm` : block.tempo ? ` in time at ${block.tempo} %` : ' in time with the click'), from, to, hands: fin, mode: 'rhythm', need: GUIDE.tempo.per, tempo: block.tempo || null })];
  if (k === 'rhythm') {
    // the Rhythm Trainer for memorized bars (stage W3-F): Listen once, Tap on one key until 2 clean, then the Rhythm run with the click
    const sub = { rtlisten: ' with the click and the count: hear where the notes sit', rttap: ' on one key, any key: only the rhythm, no notes', rtguided: ' with the click, at your tempo' };
    return (block.steps && block.steps.length ? block.steps : rtBlockSteps(null)).map((s) => play(block, {
      id: s.id, title: STEP_TITLE[s.id], sub: barsLabel(from, to) + sub[s.id], from, to, hands: fin, mode: 'rhythm', need: s.need, tempo: block.tempo || null,
      rt: s.rt, // 0.70.0 (stage G P1 5): the click step is the trainer's Guided stage too (lane, early / late marks, Learning stop)
    }));
  }
  if (k === 'seam') {
    const bar = block.bar != null ? block.bar : from + 1;
    // 0.101.0: a join is taught: the left hand alone over the bar line when it changes there, then both hands over the
    // join, up to block.tries tries each; one clean one is enough. The bar before only leads in (lead: see leadOnly)
    if (block.tries) {
      const jump = fin === 'B' ? lhJump(song, bar, bs, lhBars(song, bs)) : null, base = { from: Math.max(0, bar - 1), to: Math.min(n, bar + 1), mode: 'notes', seam: bar, max: block.tries };
      return [...(jump ? [play(block, { ...base, id: 'lvL', title: STEP_TITLE.L, sub: `Left hand alone: the last sound of bar ${bar}, then the first of bar ${bar + 1}`, hands: 'L', win: jump.win, then: true })] : []),
        play(block, { ...base, id: 'lvB', title: STEP_TITLE[fin] || 'Play', sub: `${barsLabel(base.from, base.to)}, over the join`, hands: fin, lead: bar })];
    }
    const lad = block.ladder && block.ladder.length ? block.ladder : [{ from, to }];
    const out = [];
    const lvl = (x, hands, i) => {
      if (x.win) {
        const w = seamWindow(song, bar, 0, bs);
        return play(block, { id: 'jump', title: 'Jump', sub: `Last beat of bar ${bar} into the first of bar ${bar + 1}`, from: w.from, to: w.to, win: w.win, hands, mode: 'notes', level: i, seam: bar });
      }
      return play(block, { id: 'lv' + i, title: barsLabel(x.from, x.to).replace(/^Bars? /, ''), sub: barsLabel(x.from, x.to) + ', ' + HAND_WORD[hands], from: Math.max(0, x.from), to: Math.min(n, x.to), hands, mode: 'notes', level: i, seam: bar });
    };
    // a review of an old seam: the two bars around it, one try (no ladder)
    if (block.once) return [{ ...lvl(lad[1] || { from, to }, fin, 1), once: true, sub: barsLabel((lad[1] || { from }).from, (lad[1] || { to }).to) + ', one try' }];
    if (block.lhFirst && fin === 'B' && lad[1]) out.push({ ...lvl(lad[1], 'L', 1), id: 'lvL', title: 'Left hand', sub: barsLabel(lad[1].from, lad[1].to) + ', left hand first' });
    lad.forEach((x, i) => out.push(lvl(x, fin, i)));
    return out;
  }
  // learn / new (and an unfinished one of those): the steps guide.js listed, each skipped by its measure there
  const fresh = k === 'new';
  const st = block.steps && block.steps.length ? block.steps : [{ id: fin }, ...(GUIDE.memory ? [{ id: 'memory' }] : [])];
  const out = [];
  // one hand rests in these bars (Shchedryk bars 1-4: the left hand): no hands-apart steps, the both-hands step is that
  // hand alone and is stored under the piece's own hands, so the bars move on the map
  const has = { R: sliceNotes(song, from, to, 'R', bs).length > 0, L: sliceNotes(song, from, to, 'L', bs).length > 0 };
  const one = fin === 'B' && has.R !== has.L ? (has.R ? 'R' : 'L') : null;
  const list = one ? st.filter((s) => s.id !== 'R' && s.id !== 'L').map((s) => (s.id === 'B' ? { ...s, alone: one } : s)) : st;
  if (one && !list.some((s) => s.id === 'B') && st.some((s) => s.id === 'R' || s.id === 'L')) list.splice(list.findIndex((s) => !['listen', 'understand'].includes(s.id)) < 0 ? list.length : list.findIndex((s) => !['listen', 'understand'].includes(s.id)), 0, { id: 'B', alone: one });
  for (const s of list) {
    if (s.id === 'listen') out.push({ id: 'listen', title: STEP_TITLE.listen, sub: barsLabel(from, to) + ', both hands, as written', from, to, hands: fin, mode: 'listen', need: 0 });
    else if (s.id === 'understand') { if (block.understand && block.understand.length) out.push({ id: 'understand', title: STEP_TITLE.understand, sub: 'What stays, what changes', from, to, hands: fin, mode: 'understand', need: 0, lines: block.understand }); }
    else if (s.id === 'R' || s.id === 'L' || s.id === 'B') out.push(play(block, { id: s.id, ...(s.alone ? { alone: s.alone } : {}), title: STEP_TITLE[s.alone || s.id], sub: barsLabel(from, to) + (s.confirm ? ': one confirming pass, you play it clean elsewhere' : ', with the notes'), from, to, hands: s.id, mode: 'notes', stage: fresh ? 'explore' : 'practice', wait: fresh }));
    else if (s.id === 'memory') out.push(play(block, { id: 'memory', title: STEP_TITLE.memory, sub: barsLabel(from, to) + ' from memory', from, to, hands: fin, mode: 'recall', wait: true }));
    else if (s.id === 'rhythm') out.push(play(block, { id: 'rhythm', title: STEP_TITLE.rhythm, sub: barsLabel(from, to) + ' in time with the click, at your tempo', from, to, hands: fin, mode: 'rhythm', need: 2 }));
    else if (s.id === 'connect') out.push(play(block, { id: 'connect', title: STEP_TITLE.connect, sub: `Bar ${s.bar} into ${s.bar + 1}: ${low(barsLabel(s.from, s.to))}${s.from < s.bar ? `. Bar ${s.bar} only leads in: a slip there does not count, play on` : ''}`, from: s.from, to: s.to, hands: fin, mode: 'notes', seam: s.bar, lead: s.bar }));
  }
  return out.length ? out : [play(block, { id: fin, title: STEP_TITLE[fin] || 'Play', sub: barsLabel(from, to), from, to, hands: fin, mode: 'notes' })];
}

const rowOf = (tries, ok) => { let n = 0; for (let i = tries.length - 1; i >= 0 && !!tries[i].ok === ok; i--) n++; return n; };
export const cleanRow = (tries) => rowOf(tries, true);

// After a counted run of a step. tries = this step's runs, oldest first ({ ok }); o = { elapsedMin (in the block), more }.
//   pass: the step's clean runs in a row are reached (the runner opens the next step, or ends the block after the last)
//   end:  a one-try step (cold, recheck, control), or the block's time is over and the last run was clean (why 'time',
//         ok null: the steps were not all played, so it is not a clean block; saved as end 'time' and offered again)
//   offer: three failed in a row (and every three more): one line with one tap each; never a silent change
export function stepAfter(block, step, tries = [], o = {}) {
  const n = tries.length;
  if (!n) return { act: 'again' };
  if (step.once) return { act: 'end', ok: !!tries[n - 1].ok };
  // a connection: one good try passes it; after FLOWSIT.tries, or when the time is up, it waits for another day
  if (step.mode === 'flow') {
    if (cleanRow(tries) >= Math.max(1, step.need || 0)) return { act: 'end', ok: true, why: 'clean' };
    return n >= FLOWSIT.tries || (o.elapsedMin != null && !o.more && o.elapsedMin >= block.minutes) ? { act: 'end', ok: false, why: 'enough' } : { act: 'again' };
  }
  // 0.70.1 (Viktor 2026-12-18, a Transition block on bars he plays: "Непонятно что оно и так выходит?"): a Transition block
  // whose first two tries were both clean ends there (o.btries = every try of the block, oldest first).
  const bt = o.btries || tries;
  if (block.kind === 'seam' && bt.length >= 2 && bt.every((t) => t.ok)) return { act: 'end', ok: true, why: 'clean' };
  if (cleanRow(tries) >= Math.max(1, step.need || 0)) return { act: 'pass' };
  // a step of a join: after its last try the lesson goes on (then = the block has a step after it)
  if (step.max && !o.more && n >= step.max) return step.then ? { act: 'next' } : { act: 'end', ok: false, why: 'tries' };
  // 0.101.0 (Viktor 2026-12-28 "Все пять", point 1; bars 57-60 played 40 times whole, wrong at bar 60 almost each time, "An easier
  // step?" never tapped): after 3 tries in a row not clean the app itself takes the 1-2 bars that stop him, then the whole
  // step again. Never twice in a row for a step: after it, 3 more tries bring the offer first
  const bad = rowOf(tries, false);
  if (!step.max && bad && bad % CUT.after === 0 && !(step.wasCut && (bad / CUT.after) % 2)) {
    const cut = cutOf(step, tries);
    if (cut) return { act: 'cut', cut };
  }
  // the cadence of guide.js, read on this step's bars, hands and mode
  const like = { kind: block.kind, from: step.from, to: step.to, hands: step.hands, mode: step.mode === 'recall' ? 'memory' : 'learn', minutes: o.more ? Infinity : block.minutes };
  const r = blockStep(like, tries, { elapsedMin: o.elapsedMin });
  if (r.act === 'offer') {
    const offers = easierOffers(step);
    if (offers.length) return { act: 'offer', offers };
  }
  // the step wants more clean runs than it has (More: two more) and the block's time is over: a clean one ends it
  const over = o.elapsedMin != null && o.elapsedMin >= like.minutes;
  if (r.act === 'next' && over && tries[n - 1].ok) return { act: 'end', ok: null, why: 'time' };
  return r.timeUp ? { act: 'again', timeUp: true } : { act: 'again' };
}

export const CUT = { after: GUIDE.inBlock.offerAfter };

// Where a stored run went wrong or stopped (attempts.js events).
export function tryTrouble(e, song, bs = barList(song)) {
  const a = e && song ? readAttempt(e, { song, barList: bs }) : null;
  return ((a && a.events) || []).filter((x) => x.bar != null && (x.problem || x.hes)).map((x) => ({ bar: x.bar, beat: x.beat, wrong: !!x.problem, ms: x.hes || 0 }));
}
// Every slip of the run is in the bar that only leads in (Connect and the joins: 9 of 10 tries of 52-56 broke off in bar 52, not
// in the new bars): the run counts as clean.
export const leadOnly = (step, tr) => step.lead != null && tr.length > 0 && tr.every((x) => x.bar < step.lead);

// The 1-2 bars most of the last tries went wrong or stopped in, always less than the step itself. The bar that stops him is
// entered from the one before (73 % of his lost time is at the entry of a bar).
export function cutOf(step, tries) {
  if (!step || step.cut || step.win || !['notes', 'recall'].includes(step.mode) || step.to - step.from < 2) return null;
  const n = new Map(), cost = new Map();
  for (const t of tries.slice(-CUT.after)) {
    const tr = (t.tr || []).filter((x) => x.bar >= Math.max(step.from, step.lead ?? 0) && x.bar < step.to);
    for (const b of new Set(tr.map((x) => x.bar))) n.set(b, (n.get(b) || 0) + 1);
    for (const x of tr) cost.set(x.bar, (cost.get(x.bar) || 0) + Math.min(5000, x.ms) + (x.wrong ? 1000 : 0));
  }
  if (!n.size) return null;
  const bar = [...n.keys()].reduce((m, b) => (n.get(b) > n.get(m) || (n.get(b) === n.get(m) && cost.get(b) > cost.get(m)) ? b : m));
  let from = bar > step.from ? bar - 1 : bar, to = bar + 1;
  if (bar === step.from && (n.get(bar + 1) || 0) >= 2 && bar + 2 < step.to) to = bar + 2;
  if (from === step.from && to === step.to) from = bar;
  return { from, to, bar };
}
export const cutLine = (c) => `Bar ${c.bar + 1} stops you, only ${low(barsLabel(c.from, c.to))} now`;
export function withCut(steps, si, cut) {
  const s = steps[si];
  if (!s || !cut) return { steps, si };
  const add = { ...s, id: s.id + ':c', title: barsLabel(cut.from, cut.to), sub: cutLine(cut), from: cut.from, to: cut.to, aid: 'cut', cut, once: false, need: 1, lead: s.lead != null && s.lead > cut.from ? s.lead : null, seam: null, wasCut: false };
  return { steps: [...steps.slice(0, si), add, { ...s, wasCut: true }, ...steps.slice(si + 1)], si };
}
export const wholeAgain = (steps, si) => (steps[si] && steps[si].cut ? { steps: steps.filter((_, i) => i !== si), si } : { steps, si });

// What is easier than this step: a smaller piece (2+ bars), the notes back (from memory / in time), hands apart (both).
export function easierOffers(step) {
  if (!step || ['listen', 'understand', 'break', 'flow'].includes(step.mode)) return []; // Flow: Skip is the only way out
  if (step.rt && step.rt !== 'guided') return step.to - step.from >= 2 && !step.win ? ['smaller'] : []; // Listen / Tap: nothing but a smaller piece is easier
  const out = [];
  if (step.to - step.from >= 2 && !step.win) out.push('smaller');
  if (step.mode !== 'notes') out.push('letters');
  if (step.hands === 'B' && !step.alone) out.push('hands'); // not where one hand rests: its step would have no notes
  return out;
}

// Easier steps put in front of step si (the step itself stays, it is played again after them).
export function withOffer(steps, si, offer, song = null) { // song: a hand with one or two notes here gets no step alone
  const s = steps[si];
  if (!s || !easierOffers(s).includes(offer)) return { steps, si };
  const aid = (o) => ({ ...s, ...o, aid: offer, once: false, need: 1, max: 0, then: false, cut: null, wasCut: false });
  let add = [];
  if (offer === 'smaller') {
    const mid = s.from + Math.ceil((s.to - s.from) / 2);
    add = [aid({ id: s.id + ':a', title: barsLabel(s.from, mid), sub: barsLabel(s.from, mid) + ', a smaller piece', to: mid, win: null, lead: null }), aid({ id: s.id + ':b', title: barsLabel(mid, s.to), sub: barsLabel(mid, s.to) + ', a smaller piece', from: mid, win: null, lead: null })];
  } else if (offer === 'letters') {
    add = [aid({ id: s.id + ':n', title: 'With notes', sub: barsLabel(s.from, s.to) + ' with the notes', mode: 'notes', wait: false })];
  } else if (offer === 'hands') {
    add = ['R', 'L'].filter((h) => !song || sliceNotes(song, s.from, s.to, h).length > GUIDE.fewNotes).map((h) => aid({ id: s.id + ':' + h, title: STEP_TITLE[h], sub: barsLabel(s.from, s.to) + ', ' + HAND_WORD[h], hands: h }));
  }
  if (!add.length) return { steps, si };
  return { steps: [...steps.slice(0, si), ...add, ...steps.slice(si)], si };
}

// One finished block in words: Clean / Time is up / Not yet / Skipped / Ended by choice.
export function sitLine(rec) {
  if (rec.kind === 'break') return rec.end === 'skip' ? 'Skipped' : 'Done';
  if (rec.end === 'choice') return 'Ended by choice';
  if (rec.end === 'skip') return 'Skipped';
  if (rec.end === 'left') return 'Left unfinished';
  if (rec.note) return rec.note; // a Flow block says what the pass showed
  if (rec.end === 'time') return 'Time is up';
  if (rec.ok === false) return 'Not yet';
  return rec.tries ? 'Clean' : 'Done';
}

// Rows of a sitting's summary.
export function sitRows(done = []) {
  // left = the steps a time-up block did not pass (guided.js)
  return done.map((d) => {
    const line = gBlockLine(d);
    if (d.left && d.left.length) line.sub += `${line.sub ? '. ' : ''}Still to do: ${d.left.join(', ').toLowerCase()}`;
    return { ...line, res: sitLine(d), min: Math.max(0, Math.round((d.ms || 0) / 6000) / 10) };
  });
}

// The forecast's minutes per block for the start screen (guidePlan rows).
export const guideRows = (plan) => plan.blocks.map((b) => ({ ...gBlockLine(b), kind: b.kind, min: b.minutes }));

export const RUN = { listenNextMs: 400, moveMs: 1300, lengths: GUIDE.lengths };
