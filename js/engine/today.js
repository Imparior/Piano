// Today screen and the generated session (redesign stage 3, W2-L): turns the generator's parts into things the app
// runs (task rounds, Read notes, By feel, song runs) and builds what the Today, summary, skill map and history
// screens show. Pure: no DOM, no clock (callers pass `now` and the time zone offset in minutes).

import { DAY } from './adaptive.js';
import { dayOf } from './session.js';
import { bars } from './song.js';
import { baseKey } from './tasks.js';
import { SKILLS, TRACKS, MAP_STEPS, SERIES, COLD_GAP, skillOf, allSkills, skillState, isPracticed, waitsFor, coldDue, trackTitle, patOk } from './skills.js';
import { barsText, unitText, blockPlayed } from './generator.js';
import { H_BUILD, H_CHORDS } from './harmony.js';
import { MOVE_STEPS } from './moves.js';
import { rangeChips } from './songmodes.js';
import { srUnit, srText, srCheckLen } from './sread.js';
import { BASICS, patPassed, randomPattern, piecePatterns } from './patterns.js';
import { SHIFT_STEPS } from './shifts.js';
import { ladderRun, ladderStart, ladderLine } from './ladder.js';
import { gBlockLine } from './guiderun.js';
import { READP_STEPS } from './read.js';
import { rcForSkill, rcLearned } from './rcourse.js';

// ---------- what a block runs ----------
// A run is one thing the app starts:
//   { type: 'round', keys, teach }            the task trainer with a fixed list (notes, intervals, chords)
//   { type: 'read', keys }                    Read notes with these staff notes
//   { type: 'feel', step }                    one By feel round on a step of the ladder
//   { type: 'song', song, from, to, hands, mode, hide, metro, max }   song runs; max = stop after that many runs
//   { type: 'round', h: { kind: 'chord' | 'build', id, step }, teach }   a Harmony round: chord step 1-4 or Build a chord
//   { type: 'beat', bt: 'pair' | 'chain', arg: [chords] }   Harmony › Changes on the beat (the pair's own tempo ladder)
//   { type: 'pattern', pat, drop, p }         one Rhythm patterns run (drop = the click drops out); p = the pattern itself
//                                             when it is not one of the Basics (a random one, a bar rhythm of a piece)
//   { type: 'shift', step }                   one Shifts round on a step of its ladder
//   { type: 'readp', step, n }                Read notes on the piano: a round on a step (n = only that many phrases)
//   { type: 'readp', step: 0, keys }          Read notes on the piano with these staff notes, one note at a time
//   { type: 'moves', step }                   one Moves round (By feel › Moves, 0.24.1) on a step of its ladder
//   { type: 'chfeel', step, also }            one Chords by feel round; also = chords the map has Practiced by name
//   { type: 'rc', tags, pick, ex, mode, check }   one run of the rhythm course (0.32.0): pick 'skill' = the exercise
//                                             rcForSkill gives for these tags when it starts, 'review' = a learned one
//                                             to repeat; ex = this exercise; mode 'drop' = the click drops out
//   a scale is a song run: Learn with fingers, Rhythm, then Performance without keys, one hand at a time (scaleRun)
// Song modes are the song screen's names: notes, rhythm, and recall / perf once the Songs modes are built.
export const SONG_MODE = { n: 'notes', r: 'rhythm', c: 'recall', p: 'perf' };
const MAKES = /^(note:|pitch:|int:|chord:|staff:)/; // item keys the trainers can make today
const WHITE = [0, 2, 4, 5, 7, 9, 11];
const BASIC_CHORDS = ['major:C', 'major:F', 'major:G', 'minor:A'];
const KIND_OF = (k) => (/^(note|pitch):/.test(k) ? 'notes' : k.startsWith('chord:') ? 'chords' : k.startsWith('int:') ? 'intervals' : 'read');
const shuffle = (a, rnd) => { const o = [...a]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };

// Never the same item twice in a row (a repeat is not an independent try), in a random order. An item with more
// copies left than half of what remains goes first, so the list never ends in a run of one item.
export function spread(keys, rnd = Math.random) {
  const left = new Map();
  for (const k of shuffle(keys, rnd)) { const b = baseKey(k); if (!left.has(b)) left.set(b, []); left.get(b).push(k); }
  const out = [];
  let prev = null;
  while (out.length < keys.length) {
    const groups = [...left.entries()].filter(([, v]) => v.length), rem = keys.length - out.length;
    const other = groups.filter(([b]) => b !== prev);
    const must = other.filter(([, v]) => v.length * 2 > rem);
    const pool = must.length ? must : other.length ? other : groups;
    const [b, v] = pool[Math.floor(rnd() * pool.length) % pool.length];
    out.push(v.shift());
    prev = b;
  }
  return out;
}

// The item keys a drill asks for (only those the trainers can make).
export function targetKeys(skill, drill) {
  const c = skill.check || {};
  let keys = [];
  if (drill.kind === 'notes') keys = drill.pcs ? drill.pcs.map((p) => 'note:' + p) : (c.keys || []);
  else if (drill.kind === 'chords') keys = (drill.keys || []).map((k) => 'chord:' + k);
  else if (drill.kind === 'intervals') keys = (c.keys || []).filter((k) => k.startsWith('int:') && (drill.semis || []).includes(Math.abs(+k.slice(4))));
  else if (drill.kind === 'read' || (drill.kind === 'readplay' && (drill.notes || drill.stage))) keys = drill.notes ? drill.notes.map((m) => 'staff:' + m) : (c.keys || []).filter((k) => k.startsWith('staff:'));
  // exact keys: the white ones (kb.white is what the skill builds on); a black key is asked by its own skill
  return keys.filter((k) => MAKES.test(k) && (!k.startsWith('pitch:') || WHITE.includes(+k.slice(6) % 12)));
}

// Known items of the same kind to mix the target with: a series needs three different items. With rnd the known
// ones come in a random order, the three practiced last at the end, then the rest, so the next series takes others.
// Items he has not met come after all known ones, in teaching order (never at random). Staff notes stay in the clef
// of the targets.
const isKnown = (data, k) => { const it = data.items && data.items[k]; return !!(it && it.ind && it.ind.n); };
function fillers(kind, targets, data, rnd = null) {
  const known = (k) => isKnown(data, k);
  let pool = [];
  if (kind === 'notes') pool = targets[0] && targets[0].startsWith('pitch:') ? [] : WHITE.map((p) => 'note:' + p);
  else if (kind === 'chords') pool = BASIC_CHORDS.map((k) => 'chord:' + k);
  else if (kind === 'intervals') pool = ['int:+2', 'int:+4', 'int:+3', 'int:+7', 'int:+5'];
  else if (kind === 'read') {
    const clefs = new Set(targets.map((k) => (+k.slice(6) >= 60 ? 't' : 'b')));
    pool = ['staff:60', 'staff:67', 'staff:53', 'staff:64', 'staff:62', 'staff:55', 'staff:48'].filter((k) => clefs.size !== 1 || clefs.has(+k.slice(6) >= 60 ? 't' : 'b'));
  }
  pool = pool.filter((k) => !targets.includes(k));
  const last = (k) => (data.items && data.items[k] && data.items[k].last) || 0;
  const mix = (a) => {
    if (!rnd) return a;
    // the three practiced last (the series before) go to the end when there are others; the rest in a random order
    const recent = a.length >= 6 ? [...a].sort((x, y) => last(y) - last(x)).slice(0, 3).filter((k) => last(k)) : [];
    return [...shuffle(a.filter((k) => !recent.includes(k)), rnd), ...shuffle(recent, rnd)];
  };
  return [...mix(pool.filter(known)), ...pool.filter((k) => !known(k))];
}

// How many tries make a series of this skill (the control series of skills.js).
const seriesSize = (skill) => { const c = skill.check || {}; return c.of || (c.type === 'tasks' ? 10 : 6); };
// Fillers for a series: up to `want` known ones; items he has not met only as far as three different items need them.
function pickFill(kind, targets, data, rnd, want) {
  const all = fillers(kind, targets, data, rnd), known = all.filter((k) => isKnown(data, k)).slice(0, want);
  const need = Math.max(0, 3 - new Set(targets.map(baseKey)).size - known.length);
  return [...known, ...all.filter((k) => !isKnown(data, k)).slice(0, need)];
}
// `size` of the skill's own items, the ones practiced longest ago first (so every item comes in its turn over the
// series of a block and over the days), each once before any comes twice.
function ownItems(targets, data, size, rnd) {
  const last = (k) => (data.items && data.items[k] && data.items[k].last) || 0;
  const out = [];
  while (out.length < size) out.push(...shuffle(targets, rnd).sort((x, y) => last(x) - last(y)).slice(0, size - out.length));
  return out;
}
// The task list of one practice series.
function seriesKeys(skill, kind, targets, data, rnd) {
  const size = Math.max(6, seriesSize(skill));
  const keys = [];
  // one item: every other task is a known one (a repeat right after itself is not an independent try), each known
  // one once, drawn at random from all known items, so a block's series differ (2026-12-11: B♭, C, B♭, D, B♭, C ...
  // for four minutes)
  if (targets.length === 1) {
    const fill = pickFill(kind, targets, data, rnd, Math.ceil(size / 2)), off = rnd() < 0.5 ? 1 : 0;
    for (let i = 0; keys.length < size; i++) keys.push((i + off) % 2 ? fill[((i / 2) | 0) % fill.length] || targets[0] : targets[0]);
    return keys;
  }
  // two items: every third task is a known one; three or more: the skill's own items only, all of them in turn
  const fill = targets.length < 3 ? pickFill(kind, targets, data, rnd, 2) : [];
  const own = ownItems(targets, data, fill.length ? size - Math.floor(size / 3) : size, rnd);
  for (let i = 0, f = 0; keys.length < size; i++) keys.push(fill.length && i % 3 === 2 ? fill[f++ % fill.length] : own.shift());
  return spread(keys, rnd);
}

// ---------- keyboard without looking (0.24.1) ----------
// Moves up to a fifth is one skill for both hands (steps 3 and 4 of the ladder): the step whose last round did not pass
// the series, the one never played first, else the one played longest ago.
export function movesStepOf(steps, data = {}) {
  const key = (i) => 'moves:' + (MOVE_STEPS[i] || {}).key, c = SERIES.moves;
  const last = (i) => { const l = data.log || []; for (let j = l.length - 1; j >= 0; j--) if (l[j] && l[j].kind === 'drill' && l[j].key === key(i)) return l[j]; return null; };
  const good = (e) => e.n >= c.n && e.bpm >= c.bpm && (e.ok || 0) >= e.n - c.miss;
  const ls = steps.map((i) => ({ i, e: last(i) }));
  const todo = ls.find((x) => !x.e) || ls.find((x) => !good(x.e));
  return (todo || ls.sort((a, b) => a.e.t - b.e.t)[0]).i;
}
// Chords the map has Practiced by name (ha.name.major:C ...): a Today session runs Chords by feel with them even where
// the Harmony chord steps did not reach step 5 (chfeel.js chfPracticed `also`).
export const mapChords = (data = {}) => H_CHORDS.filter((c) => { const st = ((data.skills || {})['ha.name.' + c.type + ':' + c.root] || {}).s; return st === 'P' || st === 'R'; }).map((c) => c.id);
// Where a scale is for one hand: right hand first, then left. Per hand the song screen's own path of the whole scale
// (songmodes.js rangeChips): Learn with fingers until two clean runs in a row, Rhythm two passes at 80 % (piece.js
// SCALE_RHYTHM, shorter than a piece's ladder since 2026-12-11), then Performance (no keys) until two passes in a row
// (skills.js check 'scale'). Both hands done: Performance of the hand played longest ago. { hands, mode, done, tempo }
// tempo = the least tempo % the run must have to count (Rhythm: the ladder's, Performance: SERIES.perf.tempo).
export function scaleRun(song, prog) {
  const total = bars(song).length;
  const stage = (h) => {
    const ch = rangeChips(song, prog, 0, total, h);
    if (ch.perf.streak >= 2) return null;
    if (ch.rhythm.done || ch.perf.runs) return { mode: 'perf', tempo: SERIES.perf.tempo };
    return ch.learn >= 2 ? { mode: 'rhythm', tempo: ch.rhythm.tempo } : { mode: 'notes' };
  };
  for (const h of ['R', 'L']) { const m = stage(h); if (m) return { hands: h, ...m, done: false }; }
  const lastT = (h) => Math.max(0, ...((prog && prog.log) || []).filter((r) => r && r.song === song.id && r.hands === h).map((r) => r.t || 0));
  return { hands: lastT('R') <= lastT('L') ? 'R' : 'L', mode: 'perf', tempo: SERIES.perf.tempo, done: true };
}

// ---------- which rhythm pattern a run plays ----------
// A rhythm skill is Practiced after two different patterns in a row at 85 % on the beat (skills.js SERIES.pattern), so a
// block must not play one pattern over and over (2026-12-11 review: one Basics pattern per tag = the series could never
// pass). After a good run the next one is another pattern with the same rhythm: another Basics pattern, a random one made
// of what he passed, or a bar rhythm of a piece that uses nothing he has not passed. After a run that was not good, the
// Basics pattern again.
const patRuns = (data, pred) => (data.log || []).filter((e) => e && e.kind === 'drill' && typeof e.key === 'string' && e.key.startsWith('pat:') && pred(e.tags || [], e));
const patLastT = (data, id) => ((((data.pat || {})[id] || {}).last || {}).t) || 0;
const realPiece = (s) => !s.warm && !s.drill && !s.alias && Array.isArray(s.notes);
export function nextRhythm(tags, { data = {}, songs = [], rnd = Math.random } = {}) {
  const fade = tags.includes('fade');
  const runs = patRuns(data, (t, e) => (fade ? !!e.drop : t.some((x) => tags.includes(x))));
  const last = runs[runs.length - 1] || null, lastId = last ? last.key.slice(4) : '';
  const lastOk = !!last && patOk({ n: last.n, hits: last.ok, pass: last.pass });
  const oldest = (list) => [...list].sort((a, b) => patLastT(data, a.id) - patLastT(data, b.id))[0] || null;
  if (fade) {
    // the click drops out in a pattern he can already play; never the pattern of the last such run when there is another
    const own = BASICS.filter((p) => patPassed(data, p.id));
    if (!own.length) return BASICS[0];
    return oldest(own.filter((p) => p.id !== lastId)) || own[0];
  }
  const own = BASICS.filter((p) => p.tags.some((t) => tags.includes(t)));
  if (!own.length) return null;
  const todo = own.find((p) => !patPassed(data, p.id));
  if (!lastOk) return todo || oldest(own);
  if (todo && todo.id !== lastId) return todo;
  const other = oldest(own.filter((p) => p.id !== lastId && patPassed(data, p.id)));
  if (other) return other;
  for (let i = 0; i < 60; i++) { const p = randomPattern(data, rnd); if (p && p.id !== lastId && p.tags.some((t) => tags.includes(t))) return p; }
  // a bar rhythm of a piece: only rhythm he has passed in the Basics, plus the one this skill is about
  const can = new Set([...tags, ...BASICS.filter((p) => patPassed(data, p.id)).flatMap((p) => p.tags)]);
  const fromPieces = songs.filter(realPiece).flatMap((s) => piecePatterns(s)).filter((p) => p.id !== lastId && p.tags.some((t) => tags.includes(t)) && p.tags.every((t) => can.has(t)));
  return oldest(fromPieces) || todo || own[0];
}

// The runs of one drill of a skill. cold = a first-try check of `n` tries; otherwise a practice series.
// avoid = base keys other checks of the same round already ask (cold only).
export function drillRuns(skill, drill, { data = {}, songs = [], cold = false, n = 1, rnd = Math.random, avoid = null, prog = null } = {}) {
  if (!drill) return [];
  const kind = drill.kind;
  if (kind === 'feel') return [{ type: 'feel', step: drill.step || 0, ...(cold ? { max: 1 } : {}) }]; // a practice round is judged like every drill: it ends on a passed series
  if (kind === 'keys') {
    // keyboard course (0.33.0): a cold check of note keys is a first try in the merged task round (the plain trainer);
    // the black key groups have no task there, so their check is a short course round with no help (check)
    if (cold) { const alt = skill.drills.find((d) => d.kind === 'notes'); if (alt) return drillRuns(skill, alt, { data, songs, cold, n, rnd, avoid }); return [{ type: 'keys', step: drill.step || 0, check: true, n: Math.max(2, n) }]; }
    return [{ type: 'keys', step: drill.step || 0, ...(drill.keys ? { keys: [...drill.keys] } : {}) }];
  }
  // the Staff course (0.31.0): one round of the unit; a check is a round of first tries without help
  if (kind === 'sread') return [{ type: 'sread', unit: drill.unit, ...(cold ? { check: true, n: srCheckLen(drill.unit, n) } : {}) }];
  if (kind === 'moves') return [{ type: 'moves', step: drill.steps ? movesStepOf(drill.steps, data) : drill.step || 0, ...(cold ? { check: true } : {}) }];
  if (kind === 'chfeel') return [{ type: 'chfeel', step: drill.step || 0, also: mapChords(data), ...(cold ? { check: true } : {}) }];
  if (kind === 'scale') {
    const s = songs.find((x) => x.id === drill.song);
    if (!s) return [];
    const st = scaleRun(s, prog), total = bars(s).length;
    // a cold check is one Performance run of a hand that has passed (or the one under way)
    const mode = cold ? 'perf' : st.mode, tempo = cold ? SERIES.perf.tempo : st.tempo;
    return [{ type: 'song', song: s.id, from: 0, to: total, hands: st.hands, mode, hide: mode === 'perf', metro: mode === 'rhythm', ...(tempo ? { tempo } : {}), ...(cold ? { max: 1 } : {}) }];
  }
  if (kind === 'steps' || kind === 'build') {
    // a cold check is a first try among other items: the plain trainer of the same skill makes it (chord by name, interval)
    if (cold) { const alt = skill.drills.find((d) => d.kind === 'chords' || d.kind === 'intervals'); return alt ? drillRuns(skill, alt, { data, songs, cold, n, rnd, avoid }) : []; }
    if (kind === 'build') { const step = H_BUILD.findIndex((b) => b.id === drill.what) + 1; return step ? [{ type: 'round', h: { kind: 'build', id: null, step } }] : []; }
    const now = (((data.harmony || {}).ch || {})[drill.chord] || {}).now || 1;
    // tones and shape are taught (keys shown, not scored); by name = step 3 until it passed, then mixed (step 4).
    // Once the shape steps are done the block goes on to the chord by name, it does not teach the shape again.
    if (drill.stage === 'shape' && now <= 2) return [...(now <= 1 ? [{ type: 'round', h: { kind: 'chord', id: drill.chord, step: 1 }, teach: true }] : []), { type: 'round', h: { kind: 'chord', id: drill.chord, step: 2 }, teach: true }];
    return [{ type: 'round', h: { kind: 'chord', id: drill.chord, step: now >= 4 ? 4 : 3 } }];
  }
  if (kind === 'changes') return drill.seq && drill.seq.length > 1 ? [{ type: 'beat', bt: drill.seq.length === 2 ? 'pair' : 'chain', arg: [...drill.seq], ...(cold ? { check: true } : {}) }] : [];
  if (kind === 'rcourse') {
    // the course decides the exercise when the run starts (its ladder moves after every run): new, a learned one to
    // repeat, new again; a cold check is one run of the skill's exercise to the click only
    const tags = drill.tags || [], fade = tags.includes('fade');
    if (cold) { const ex = rcForSkill(data, tags); return [{ type: 'rc', ex, tags, check: true, ...(fade && rcLearned(data, ex) ? { mode: 'drop' } : {}) }]; }
    if (fade) return [{ type: 'rc', tags, pick: 'skill', mode: 'drop' }, { type: 'rc', tags, pick: 'skill', mode: 'drop' }];
    return [{ type: 'rc', tags, pick: 'skill' }, { type: 'rc', tags, pick: 'review' }, { type: 'rc', tags, pick: 'skill' }];
  }
  if (kind === 'patterns') {
    const tags = drill.tags || [], p = nextRhythm(tags, { data, songs, rnd });
    return p ? [{ type: 'pattern', pat: p.id, drop: tags.includes('fade'), ...(BASICS.some((x) => x.id === p.id) ? {} : { p }), ...(cold ? { check: true } : {}) }] : [];
  }
  if (kind === 'shifts') {
    // the step of the ladder that logs this skill's key (pos: the C/F/G step once C/G opened it; bass, then the roots)
    const open = (data.shift && data.shift.open) || 1, at = (key) => SHIFT_STEPS.map((x, i) => (x.key === key ? i : -1)).filter((i) => i >= 0);
    const steps = drill.id === 'bass' ? [...at('bass'), ...at('roots')] : at(drill.id || 'pos');
    const step = steps.filter((i) => i < open).pop() ?? steps[0];
    return step === undefined ? [] : [{ type: 'shift', step, ...(cold ? { check: true } : {}) }];
  }
  if (kind === 'readplay' && !(drill.notes || drill.stage)) {
    // phrases of 2 to 4 notes: step 1 (2 notes) until step 2 opened, then step 2; a cold check is 2 phrases
    const open = (data.readp && data.readp.open) || 1, step = Math.max(1, Math.min(open - 1, 2, READP_STEPS.length - 1));
    return [{ type: 'readp', step, ...(cold ? { n: Math.max(2, n), check: true } : {}) }];
  }
  if (kind === 'song' || kind === 'recall' || kind === 'perf') {
    const s = songs.find((x) => x.id === drill.song);
    if (!s) return [];
    const total = bars(s).length, c = skill.check || {};
    const rhythm = skill.track === 'rh' || drill.mode === 'r' || c.type === 'pattern';
    const mode = drill.mode ? SONG_MODE[drill.mode] || 'notes' : rhythm ? 'rhythm' : 'notes';
    return [{ type: 'song', song: s.id, from: drill.from || 0, to: drill.to || total, hands: drill.hands || c.hands || s.hands || 'R', mode, hide: !!drill.hide, metro: mode === 'rhythm', ...(cold ? { max: 1 } : {}) }];
  }
  const targets = targetKeys(skill, drill);
  if (!targets.length) return [];
  // single staff notes are played on the piano (Read notes on the piano, one note at a time): a letter button names a
  // note, it does not play it, so those answers never count for a Reading skill
  const run = kind === 'readplay' ? { type: 'readp', step: 0 } : { type: kind === 'read' ? 'read' : 'round' };
  if (cold) {
    // first tries: items no other check of this round asks, as far as there are such
    const free = shuffle(targets.filter((k) => !(avoid && avoid.has(baseKey(k)))), rnd), rest = shuffle(targets.filter((k) => avoid && avoid.has(baseKey(k))), rnd);
    return [{ ...run, keys: spread([...free, ...rest].slice(0, Math.max(1, n)), rnd), check: true }];
  }
  if (drill.stage === 'shape') return [{ ...run, keys: [...targets, ...targets, ...targets], teach: true }]; // tones and shape: taught, with help
  return [{ ...run, keys: seriesKeys(skill, kind === 'readplay' ? 'read' : kind, targets, data, rnd) }];
}

// The runs of a generator part (see buildSession in generator.js).
export function partRuns(part, { data = {}, songs = [], rnd = Math.random, prog = null } = {}) {
  if (part.part === 'cold' || part.part === 'check') {
    // task checks are merged into one round of first tries (one per trainer); the rest run one by one after it
    const round = [], read = [], readp = [], other = [], seen = new Set();
    for (const it of part.items || []) {
      const s = skillOf(it.skill);
      if (!s) continue;
      const rs = drillRuns(s, it.drill, { data, songs, cold: true, n: it.n || 1, rnd, avoid: seen, prog });
      for (const r of rs) {
        (r.type === 'round' && !r.h ? round : r.type === 'read' ? read : r.type === 'readp' && r.keys ? readp : other).push(r);
        for (const k of r.keys || []) seen.add(baseKey(k));
      }
    }
    // no item twice in a check; fewer than three different items would be a teaching repeat, never a check: items he
    // knows fill up (ones he has not met only when there is nothing else, in teaching order)
    const full = (keys) => {
      const uniq = keys.filter((k, i) => keys.findIndex((x) => baseKey(x) === baseKey(k)) === i), have = uniq.map(baseKey);
      if (have.length >= 3) return uniq;
      const kind = KIND_OF(have[0]);
      return [...uniq, ...fillers(kind, have, data, rnd).filter((k) => !have.includes(baseKey(k))).slice(0, 3 - have.length)];
    };
    const out = [];
    if (round.length) out.push({ type: 'round', keys: spread(full(round.flatMap((r) => r.keys)), rnd), check: true });
    if (read.length) out.push({ type: 'read', keys: spread(full(read.flatMap((r) => r.keys)), rnd), check: true });
    if (readp.length) out.push({ type: 'readp', step: 0, keys: spread(full(readp.flatMap((r) => r.keys)), rnd), check: true });
    return [...out, ...other];
  }
  if (part.part === 'tech') {
    const s = skillOf(part.skill), rs = s ? drillRuns(s, part.drill, { data, songs, rnd, prog }) : [];
    // the piece brings new bars today (0.34.0): the rhythm course repeats learned exercises, no new one on top
    const out = part.calm ? rs.map((r) => (r.type === 'rc' && r.pick === 'skill' ? { ...r, pick: 'review' } : r)) : rs;
    // the Reading block ends with the notes of the piece that stopped him (0.45.0), in new lines and one by one
    return part.sec === 'read' && part.pool && part.pool.length ? [...out, { type: 'sread', unit: 'pc', pool: part.pool }] : out;
  }
  // a piece lesson (0.26.0): the app runs its ladder step by step (app.js ladGo); this is its first run
  if (part.part === 'piece' && part.ladder) {
    const r = ladderRun(part.ladder, ladderStart());
    if (r && r.mode === 'key') return [{ type: 'pattern', pat: r.pat.id, p: r.pat, lad: true }];
    return r ? [{ type: 'song', song: part.song, from: r.from, to: r.to, hands: r.hands, mode: r.mode === 'listen' ? 'notes' : SONG_MODE[r.mode] || 'notes', hide: !!r.hide, metro: false, lad: true, ...(r.mode === 'listen' ? { listen: true } : {}) }] : [];
  }
  if (part.part === 'piece' || part.part === 'free') {
    return [{ type: 'song', song: part.song, from: part.from, to: part.to, hands: part.hands || 'R', mode: SONG_MODE[part.mode] || 'notes', hide: !!part.hide, metro: part.mode === 'r', ...(part.part === 'free' ? { max: 1 } : { eng: true }) }];
  }
  return [];
}

// ---------- words ----------
export const PART_TAG = { cold: 'Review', tech: 'Technique', check: 'Check', piece: 'Piece', free: 'Play through' };
export const PART_CHIP = { cold: 'Review', check: 'Check', piece: 'Piece', free: 'Play' };
// What a technique block is in the lesson (0.34.0, Viktor 2026-12-12: every lesson has review, new material explained,
// practice, a check without help, music, a summary): a skill not started = New (the course shows it first), started =
// Practice, Practiced = Review.
export const SEC_TAG = { notes: 'Keys', read: 'Staff', rhythm: 'Rhythm', hands: 'Hands' };
export const roleOf = (p, data = {}) => (p.part !== 'tech' ? PART_TAG[p.part] : p.src === 'review' ? 'Review' : !skillState(data, p.skill) ? 'New' : isPracticed(data, p.skill) ? 'Review' : 'Practice');
const short = (t) => String(t || '').split(' (')[0].split(' · ')[0];
const songTitle = (songs, id) => short((songs.find((s) => s.id === id) || { title: id || '' }).title);
const HAND = { R: 'right hand', L: 'left hand', B: 'hands together' };
const capFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const modeText = (p) => (p.mode === 'c' ? 'from memory' : p.mode === 'r' ? 'in rhythm' : p.mode === 'p' ? 'without stops' : p.hide ? 'hints hidden' : 'with the timeline');
const DRILL_TEXT = {
  keys: 'Step by step: shown first, then the help fades',
  notes: 'Find the keys by name, mixed with known ones',
  chords: 'By name, root position, mixed with two others',
  intervals: 'From a note, mixed with known ones',
  read: 'Notes on the staff, letter buttons',
  feel: 'One note per beat, without looking',
  steps: 'By name, root position, then mixed with others',
  build: 'Build it from a note in one go, different roots',
  changes: 'Chord changes to the click, left hand',
  patterns: 'The rhythm on one key with the click',
  rcourse: 'Rhythm course: the next step, with the click',
  shifts: 'Move the hand without looking, a move every 2 beats',
  readplay: 'Short phrases from the staff, played on the piano',
  readnote: 'Notes on the staff, played on the piano, exact octave',
  sread: 'Staff course: on the piano, help fades as you get it',
};
function drillText(p, songs) {
  const d = p.drill || {};
  if ((d.kind === 'chords' || d.kind === 'steps') && d.stage === 'shape') return 'Learn the tones and the shape, with help';
  if (d.kind === 'rcourse' && (d.tags || []).includes('fade')) return 'Rhythm course: the click drops out for two bars';
  if (d.kind === 'patterns' && (d.tags || []).includes('fade')) return 'On one key; the click drops out for two bars';
  if (d.kind === 'readplay' && (d.notes || d.stage)) return DRILL_TEXT.readnote;
  if (d.kind === 'sread') { const u = srUnit(d.unit); return (u && srText(u)) || DRILL_TEXT.sread; }
  if (d.kind === 'song') { const s = songs.find((x) => x.id === d.song); return (s ? short(s.title) : 'Play') + (p.track === 'rh' ? ', in rhythm with the click' : p.track === 'co' ? ', hands together' : ''); }
  return DRILL_TEXT[d.kind] || 'Practice';
}

// One plan row per part: { part, tag, track, title, text, why, min, isNew, skill }.
// A piece step in the session strip: "Bars 7–8, from memory" (the block's step after it moved on, as the plan row).
export const stepText = (p) => capFirst(barsText(p.from, p.to)) + ', ' + (p.hands === 'B' ? '' : HAND[p.hands] + ', ') + modeText(p);

export function planRows(session, { songs = [], data = {} } = {}) {
  return ((session && session.parts) || []).map((p) => {
    const row = { part: p.part, tag: PART_TAG[p.part], track: p.track ? trackTitle(p.track) : '', min: p.min, why: p.why || '', skill: p.skill || '' };
    if (p.part === 'cold' || p.part === 'check') {
      const names = (p.items || []).map((x) => short(x.title));
      // ("E♭ +3" read as an interval: the rest is "and 3 more"; the count is what the check really asks: partRuns
      // drops doubles and fills up to three items, a piece or a drill is one try)
      const tries = partRuns(p, { data, songs }).reduce((a, r) => a + (r.keys ? r.keys.length : r.n || 1), 0);
      return { ...row, title: names.slice(0, 3).join(' · ') + (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : ''), text: tries + (tries === 1 ? ' first try' : ' first tries') + ', only the first try counts', role: roleOf(p, data) };
    }
    if (p.part === 'tech') return { ...row, title: p.title, text: drillText(p, songs), isNew: !skillState(data, p.skill), role: roleOf(p, data), ...(p.sec ? { sec: SEC_TAG[p.sec] } : {}) };
    const where = capFirst(barsText(p.from, p.to));
    if (p.part === 'piece' && p.ladder) return { ...row, lesson: true, tag: 'Piece lesson', title: songTitle(songs, p.song) + ', ' + barsText(p.from, p.to), text: ladderLine(p.ladder) };
    if (p.part === 'piece') return { ...row, title: songTitle(songs, p.song), text: stepText(p) };
    return { ...row, title: songTitle(songs, p.song) + ', ' + barsText(p.from, p.to), text: p.mode === 'p' ? 'Without stops, no hints' : 'With the timeline, key names hidden' };
  });
}

// What kind of day this is, for the plan's caption and note.
export function dayKind({ data = {}, prog = null, now = 0, tzMin = 0, songs = [] } = {}) {
  const hist = (data.lessons || []).filter((x) => x && Number.isFinite(x.t));
  const times = [...(data.log || []).map((e) => e.t), ...((prog && prog.log) || []).map((r) => r.t), ...hist.map((x) => x.t)].filter(Number.isFinite);
  if (!times.length) return { kind: 'first', cap: 'First lesson', note: 'No data yet. Each new thing is shown first, then the help fades; the check before the piece shows what stayed, and the next lesson adapts to you.' };
  const today = dayOf(now, tzMin);
  const doneToday = hist.filter((x) => x.course === 2 && dayOf(x.t, tzMin) === today);
  if (doneToday.length) {
    // only the technique: the piece goes on where it stopped (the note said "does not repeat them" and the plan below
    // it had the same piece and bars again)
    const done = [...new Set(doneToday.flatMap((x) => (x.blocks || []).filter((b, i) => blockPlayed(x, i) && b.skill).map((b) => short((skillOf(b.skill) || { title: '' }).title))).filter(Boolean))];
    return { kind: 'second', cap: doneToday.length === 1 ? 'Second lesson today' : 'Lesson ' + (doneToday.length + 1) + ' today', note: (done.length ? 'Done today: ' + done.slice(0, 5).join(', ') + (done.length > 5 ? ' and ' + (done.length - 5) + ' more' : '') + '. This lesson takes other technique' : 'This lesson') + ', its check only skills not checked today, and the piece goes on where you stopped.' };
  }
  const last = Math.max(...times.filter((t) => t <= now));
  const gap = today - dayOf(last, tzMin);
  if (gap >= 7) return { kind: 'brk', cap: 'Back after ' + gap + ' days', gap, last, note: 'Last lesson was ' + gap + ' days ago. The check comes first: what stayed decides the rest. A skill that fails it goes back to Practiced; nothing is lost.' };
  const days = new Set(times.filter((t) => now - t < 7 * DAY && t <= now).map((t) => dayOf(t, tzMin))).size;
  return { kind: 'normal', cap: 'Built from your last ' + (days === 1 ? 'day' : days + ' days') };
}

// The plan's headline.
export function planTitle(session, kind, songs = []) {
  if (kind === 'first') return 'First sounds';
  if (kind === 'brk') return 'What stayed after the break';
  const p = session && session.parts.find((x) => x.part === 'piece');
  if (!p) { const t = session && session.parts.find((x) => x.part === 'tech'); return t ? short(t.title) : 'Practice'; }
  if (p.ladder) return songTitle(songs, p.song) + ' ' + barsText(p.from, p.to);
  return songTitle(songs, p.song) + ' ' + (p.mode === 'c' ? 'from memory' : p.mode === 'r' ? 'in rhythm' : p.mode === 'p' ? 'in one go' : barsText(p.from, p.to));
}

// ---------- the piece card ----------
const MODES_MEM = ['c', 'p'];
const stat = (prog, id, b) => (((prog && prog.songs && prog.songs[id]) || {}).bars || {})[b] || null;
const cleanIn = (st, modes) => !!st && Object.values(st).some((h) => h && modes.some((m) => h[m] && h[m].clean >= 1));
// Bars of a piece: 'm' clean from memory (Recall or Performance), 'l' clean with the timeline, '' not yet.
export function barMarks(song, prog) {
  return bars(song).map((_, b) => { const st = stat(prog, song.id, b); return cleanIn(st, MODES_MEM) ? 'm' : cleanIn(st, ['n', 'r']) ? 'l' : ''; });
}
// "Bars 1–8 from memory · 9–16 with the timeline · 17–24 not started"
export function barLine(marks) {
  const word = { m: 'from memory', l: 'with the timeline', '': 'not started' };
  const out = [];
  for (let i = 0; i < marks.length;) {
    let j = i; while (j < marks.length && marks[j] === marks[i]) j++;
    out.push((out.length ? (j - i === 1 ? '' + (i + 1) : i + 1 + '–' + j) : capFirst(barsText(i, j))) + ' ' + word[marks[i]]);
    i = j;
  }
  return out.join(' · ');
}
export function pieceCard(session, { songs = [], prog = null } = {}) {
  const p = session && session.parts.find((x) => x.part === 'piece');
  if (!p) return null;
  const song = songs.find((s) => s.id === p.song);
  if (!song) return null;
  const marks = barMarks(song, prog);
  const mode = { n: p.hide ? 'with the timeline, hints hidden (Learn)' : 'with the timeline (Learn)', c: 'from memory', r: 'in rhythm (Rhythm)', p: 'in one go (Performance)' }[p.mode] || '';
  if (p.ladder) return { song: song.id, title: short(song.title), long: song.title, step: 'Next lesson: ' + p.ladder.goal.replace(/^Today: /, ''), why: p.why || '', marks, from: p.from, to: p.to, line: barLine(marks), part: p, lesson: true };
  return { song: song.id, title: short(song.title), step: 'Next step: ' + barsText(p.from, p.to) + (p.hands !== 'B' ? ', ' + HAND[p.hands] : '') + ' ' + mode, why: p.why || '', marks, from: p.from, to: p.to, line: barLine(marks), part: p };
}

// ---------- last session, history ----------
const isNew = (x) => x && x.course === 2;
export const lastSession = (hist = []) => [...hist].reverse().find(isNew) || null;
const fmtDay = (t, tzMin) => new Date(t - tzMin * 60000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmtTime = (t, tzMin) => new Date(t - tzMin * 60000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
export function whenText(t, now, tzMin = 0) {
  const d = dayOf(now, tzMin) - dayOf(t, tzMin);
  return d <= 0 ? 'today, ' + fmtTime(t, tzMin) : d === 1 ? 'yesterday' : fmtDay(t, tzMin);
}
// Practice outside Today's lessons, by day (z31: History ended on the last lesson while he practiced every day in
// Start Learning and in Songs). sessions = active time (data.sessions), guide = data.guide (Start Learning steps, kept 14
// days), log = the song runs. What a lesson itself did is left out: its row is already there.
// [{ d (day number), t (last moment), ms, blocks, clean: [], bad: [], runs, songs: 'Shchedryk, bars 1–16' }], newest first.
export function practiceOutside({ lessons = [], sessions = [], guide = {}, log = [] } = {}, { songs = [], tzMin = 0 } = {}) {
  const les = lessons.filter(isNew).map((l) => ({ a: l.t, b: Math.max(l.end || 0, l.t + (l.ms || 0)), ms: l.ms || 0 }));
  const inLesson = (t) => les.some((l) => t >= l.a && t <= l.b + 1000);
  const days = new Map();
  const day = (t) => { const d = dayOf(t, tzMin); if (!days.has(d)) days.set(d, { d, t: 0, ms: 0, blocks: 0, clean: [], bad: [], runs: 0, by: new Map() }); return days.get(d); };
  for (const r of log) {
    if (!r || !Number.isFinite(r.t) || inLesson(r.t)) continue;
    const o = day(r.t), m = /^(\d+)-(\d+)$/.exec(r.range || '');
    o.runs++; o.t = Math.max(o.t, r.t);
    const id = String(r.song || '').split('~')[0], s = o.by.get(id) || { n: 0, from: Infinity, to: 0 };
    s.n++; if (m) { s.from = Math.min(s.from, +m[1]); s.to = Math.max(s.to, +m[2]); }
    o.by.set(id, s);
  }
  for (const [id, v] of Object.entries(guide || {})) {
    for (const g of Object.values((v && v.days) || {})) {
      for (const b of (g && g.blocks) || []) {
        if (!Number.isFinite(b.t) || inLesson(b.t) || b.kind === 'break') continue;
        const o = day(b.t), name = b.kind === 'cold' ? 'First try of ' + barsText(b.from, b.to) : gBlockLine(b).title;
        o.blocks++; o.t = Math.max(o.t, b.t);
        if (b.ok === true) o.clean.push(name); else if (b.ok === false) o.bad.push(name);
        if (!o.by.has(id)) o.by.set(id, { n: 0, from: b.from, to: b.to });
      }
    }
  }
  // active time of the day less the lessons' own: drills and free play show up too
  const time = new Map();
  for (const x of sessions) if (Number.isFinite(x.a) && x.ms > 0) { const d = dayOf(x.a, tzMin), e = time.get(d) || { ms: 0, b: 0 }; e.ms += x.ms; e.b = Math.max(e.b, x.b || x.a); time.set(d, e); }
  for (const l of les) { const e = time.get(dayOf(l.a, tzMin)); if (e) e.ms -= l.ms; }
  for (const [d, e] of time) if (e.ms >= 120000 && !days.has(d)) { const o = day(e.b); o.t = e.b; }
  return [...days.values()].map((o) => {
    o.ms = Math.max(0, (time.get(o.d) || { ms: 0 }).ms);
    o.songs = [...o.by.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 3).map(([id, s]) => songTitle(songs, songs.some((x) => x.id === id) ? id : id.replace(/-v\d+$/, '')) + (s.to > s.from ? ', ' + barsText(s.from, s.to) : '')).join(' · ');
    delete o.by;
    return o;
  }).sort((a, b) => b.d - a.d);
}

const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const practiceMin = (p) => (p.ms >= 30000 ? Math.max(1, Math.round(p.ms / 60000)) : 0);
const practiceCount = (p) => [p.blocks ? plural(p.blocks, 'lesson step') : '', p.runs ? p.runs + (p.runs === 1 ? ' try' : ' tries') : ''].filter(Boolean).join(' · ');

// The Home card when he practiced after the last lesson: the same three lines, from that day.
export function practiceSum(p) {
  const some = (l) => [...new Set(l)].slice(0, 3).join(', ') + (new Set(l).size > 3 ? ' and ' + (new Set(l).size - 3) + ' more' : '');
  return {
    min: practiceMin(p),
    lines: [['Played', p.songs || 'Drills and free play'], ...(practiceCount(p) ? [['Done', practiceCount(p)]] : []), ...(p.clean.length ? [['Clean', some(p.clean)]] : []), ...(p.bad.length ? [['Not yet', some(p.bad)]] : [])],
  };
}

// Records written before 0.100.1 name the check block "bars NaN–undefined": shown right, the stored line stays.
export const sumText = (s) => String(s || '').replace(/bars NaN–undefined/g, 'Check without help');

// History: newest day first. Old lessons are the old course. practice = practiceOutside(): rows that open nothing.
export function historyDays(hist = [], { now = 0, tzMin = 0, practice = [] } = {}) {
  const days = new Map();
  [...hist].map((x, i) => ({ x, i })).filter(({ x }) => x && Number.isFinite(x.t)).sort((a, b) => b.x.t - a.x.t).forEach(({ x, i }) => {
    const d = dayOf(x.t, tzMin);
    if (!days.has(d)) days.set(d, { day: (d === dayOf(now, tzMin) ? 'Today · ' : d === dayOf(now, tzMin) - 1 ? 'Yesterday · ' : '') + fmtDay(x.t, tzMin), rows: [] });
    const min = Math.max(1, Math.round((x.ms || 0) / 60000));
    if (isNew(x)) days.get(d).rows.push({ i, t: (x.min || min) + ' min lesson', m: fmtTime(x.t, tzMin) + ' · ' + (x.sum ? sumText(x.sum.good) + (x.sum.bad && !/^Nothing/.test(x.sum.bad) ? '; ' + sumText(x.sum.bad) : '') : min + ' min') });
    else days.get(d).rows.push({ i, old: true, t: 'Lesson ' + x.n + (x.title ? ' · ' + x.title : ''), m: fmtTime(x.t, tzMin) + ' · ' + min + ' min · ' + (x.extra ? 'extra' : x.passed ? 'passed' : x.done === false ? 'ended early' : 'not passed') });
  });
  const label = (d, t) => (d === dayOf(now, tzMin) ? 'Today · ' : d === dayOf(now, tzMin) - 1 ? 'Yesterday · ' : '') + fmtDay(t, tzMin);
  for (const p of practice) {
    if (!days.has(p.d)) days.set(p.d, { day: label(p.d, p.t), rows: [] });
    const min = practiceMin(p);
    days.get(p.d).rows.push({ plain: true, t: p.songs || 'Drills and free play', m: [min ? min + ' min' : '', practiceCount(p)].filter(Boolean).join(' · ') });
  }
  return [...days.entries()].sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}

// ---------- skill map ----------
const STATE_CODE = { R: 'r', P: 'p', I: 'i' };
export const SERIES_TEXT = {
  tasks: (c) => (c.med ? 'Note by name: ' + c.need + ' of ' + c.of + ' first try, median under ' + c.med / 1000 + ' s.' : c.each ? 'By name, mixed with two others: ' + c.need + ' of ' + c.of + ', each under ' + c.each / 1000 + ' s.' : c.allow ? 'Three times right without a hint.' : c.need + ' of ' + c.of + ' first try, mixed with known ones.'),
  feel: (c) => 'A By feel round of ' + c.n + ' with at most ' + c.miss + ' miss at ' + c.bpm + ' bpm.',
  drill: (c) => (c.need ? c.n + ' changes at ' + c.bpm + ' bpm, ' + c.need + ' of ' + c.n + ' on the beat.' : 'A round of ' + c.n + ' at ' + c.bpm + ' bpm with at most ' + c.miss + ' miss.'),
  pattern: (c) => (c.same ? 'Two tries in a row at 85 % on the beat.' : 'Two different patterns in a row at 85 % on the beat.'),
  runs: (c) => 'Two clean tries in a row' + (c.hands === 'B' ? ', hands together' : '') + ', no hint.',
  recall: () => 'Two clean tries from memory in a row, without Hint.',
  tempo: () => 'Two Rhythm passes at 70 % tempo.',
  perf: () => 'Performance without stops: 90 % of the notes and a rhythm pass at 80 % tempo.',
  later: () => 'Not measured by the app yet.',
};
export const seriesText = (skill) => (SERIES_TEXT[skill.check.type] || SERIES_TEXT.later)(skill.check);

// What the map shows for one skill: code r | p | i | n (ready) | w (waits), and its second line.
export function skillView(data, skill, { now = 0, tzMin = 0, inSession = [] } = {}) {
  const st = skillState(data, skill.id), rec = (data.skills || {})[skill.id];
  const waits = st ? [] : waitsFor(data, skill);
  const code = STATE_CODE[st] || (waits.length ? 'w' : 'n');
  const x = code === 'w' ? 'Needs: ' + waits.map((s) => short(s && s.title)).join(', ')
    : inSession.includes(skill.id) ? 'In today\'s lesson'
      : rec && rec.fail ? 'Missed in a check: back in the next lesson'
        : coldDue(rec, now, tzMin) ? 'Check due today'
          : code === 'n' ? (skill.check.type === 'later' ? 'Not in the app yet' : 'Ready to start') : '';
  return { id: skill.id, title: skill.title, step: skill.step, track: skill.track, code, x, today: inSession.includes(skill.id) };
}

// Tracks with their skills. all = every step; otherwise the steps around the current one (current - 1 to + 1).
export function skillMap(data, { songs = [], now = 0, tzMin = 0, inSession = [], all = false } = {}) {
  const list = allSkills(data, songs).filter((s) => s.core || (data.skills || {})[s.id]);
  return TRACKS.map((t) => {
    const mine = list.filter((s) => s.track === t.id).sort((a, b) => a.step - b.step);
    const open = mine.filter((s) => !'PR'.includes(skillState(data, s.id) || '-'));
    const cur = open.length ? Math.min(...open.map((s) => s.step)) : 5;
    const steps = [...new Set(mine.map((s) => s.step))].filter((st) => all || (st >= cur - 1 && st <= cur + 1));
    return {
      id: t.id, title: t.title, cur,
      steps: steps.map((st) => ({ step: st, title: MAP_STEPS[st - 1], skills: mine.filter((s) => s.step === st).map((s) => skillView(data, s, { now, tzMin, inSession })) })),
      hidden: mine.filter((s) => !steps.includes(s.step)).length,
    };
  });
}

// Next skill of each track for the Today card: the first that is open or ready, in step order. Not the Rhythm track:
// its separate exercises are optional (0.78.0), so Today does not point at one; the skill map still has them all.
export function nextPerTrack(data, { songs = [], now = 0, tzMin = 0, inSession = [] } = {}) {
  return skillMap(data, { songs, now, tzMin, inSession, all: true }).filter((t) => t.id !== 'rh').map((t) => {
    const all = t.steps.flatMap((s) => s.skills);
    const pick = all.find((s) => s.today) || all.find((s) => s.code === 'i') || all.find((s) => s.code === 'n') || all.find((s) => s.code === 'w');
    return { id: t.id, title: t.title, text: pick ? short(pick.title) + (pick.today ? ', in today\'s lesson' : pick.code === 'i' ? ', started' : pick.code === 'w' ? ' (waits)' : '') : 'Every skill Practiced' };
  });
}

// The ladder of one skill for its sheet: [{ c: done | now | '' | lock, t, m }].
export function skillLadder(data, skill, { now = 0, tzMin = 0 } = {}) {
  const st = skillState(data, skill.id), rec = (data.skills || {})[skill.id] || {};
  const d = (t) => fmtDay(t, tzMin);
  if (!st) {
    const waits = waitsFor(data, skill);
    if (waits.length) return [{ c: 'lock', t: 'Introduced', m: 'Needs: ' + waits.map((s) => short(s && s.title)).join(', ') }, { c: 'lock', t: 'Practiced', m: '' }, { c: 'lock', t: 'Retained', m: '' }];
    return [{ c: 'now', t: 'Introduced', m: skill.check.type === 'later' ? 'Not in the app yet' : 'Ready: what it needs is Practiced' }, { c: '', t: 'Practiced', m: '' }, { c: '', t: 'Retained', m: '' }];
  }
  const intro = { c: 'done', t: 'Introduced', m: rec.i ? d(rec.i) : '' };
  if (st === 'I') return [intro, { c: 'now', t: 'Practiced', m: 'Control series not done yet' }, { c: '', t: 'Retained', m: 'After Practiced' }];
  const prac = { c: 'done', t: 'Practiced', m: (rec.p ? d(rec.p) : '') + (rec.fail ? ' · missed a check ' + d(rec.fail) + ': the series again' : '') };
  const gap = COLD_GAP[Math.min(rec.ok || 0, COLD_GAP.length - 1)];
  const from = dayOf(Math.max(rec.cold || 0, rec.p || 0), tzMin) + gap;
  const due = coldDue(rec, now, tzMin) ? 'check due today' : 'next check from ' + fmtDay(from * DAY + tzMin * 60000 + 12 * 3600000, tzMin);
  if (st === 'R') return [intro, prac, { c: 'done', t: 'Retained', m: (rec.r ? d(rec.r) : '') + ' · ' + due }];
  return [intro, prac, { c: 'now', t: 'Retained', m: (rec.ok ? 'First check passed ' + d(rec.cold) + ' · ' : 'First try on a later day, twice · ') + (rec.fail ? 'after the series' : due) }];
}
// Skills that wait for this one.
export const opensOf = (skill) => SKILLS.filter((s) => s.needs.includes(skill.id));

// Lines for "Skills that moved" from what syncSkills returned during a session.
export function movedLines(changes = []) {
  const seen = new Map();
  for (const c of changes) {
    const s = skillOf(c.id);
    if (!s) continue;
    const m = c.to === 'P' ? 'Practiced' : c.to === 'R' ? 'Retained' : c.to === 'I' ? 'Introduced' : c.cold === true ? 'Check passed' : c.cold === false ? 'Slipped in the first try: back to Practiced' : '';
    if (m) seen.set(c.id, { id: c.id, title: s.title, track: trackTitle(s.track), text: m });
  }
  return [...seen.values()];
}

// Rows of a stored session for its summary: { title, sub, res }.
export function recordRows(rec, songs = []) {
  return ((rec && rec.blocks) || []).map((b, i) => {
    const s = b.skill ? skillOf(b.skill) : null;
    const song = b.id === 'piece' || b.id === 'free';
    const title = (rec.titles && rec.titles[i]) || (b.id === 'cold' ? 'First tries' : b.id === 'check' ? 'Check without help' : s ? s.title : b.song ? songTitle(songs, b.song) : b.id);
    const sub = (b.id === 'tech' ? trackTitle(b.track) : PART_TAG[b.id] || '') + ' · ' + b.min + ' min';
    const gone = rec.reached !== undefined && i >= rec.reached;
    const res = gone ? 'not reached' : b.n ? b.ok + ' of ' + b.n + ' ' + unitText(song ? 'clean' : b.u, b.n) + (b.closed === 'early' ? ' · closed early' : '') : b.ms > 20000 ? 'played, nothing counted' : b.closed === 'skip' ? 'skipped' : 'not reached';
    return { title, sub, res };
  });
}
// "Skills that moved" of a stored session.
export const movedOf = (rec) => ((rec && rec.moved) || []).map((m) => { const s = skillOf(m.id); return s ? { title: s.title, track: trackTitle(s.track), text: m.text } : null; }).filter(Boolean);

// ---------- Practice › Warm-ups, grouped by skill (accompaniment mockup, state 23) ----------
// Groups as in the approved mockup; each row says which skill of the map a session offers it with (from the skill table).
export const WARM_GROUPS = [
  ['For your current skills', ['walk', 'skips', 'mirror', 'harp', 'four']],
  ['Scales', ['scale', 'scale-G', 'scale-Am', 'scale-F']],
  ['Left-hand patterns', ['broken', 'alberti', 'waltz', 'canon', 'circle']],
  ['Only in Drills', ['hanon']],
];
const warmKey = (w) => (w.circle !== undefined || /^wu-circle/.test(w.id) ? 'circle' : w.id.replace(/^wu-/, ''));
// { tag, line } of a warm-up: the step of the first skill that drills it and "Offered with <skill>".
export function warmupWhy(id) {
  if (id === 'wu-hanon') return { tag: '', line: 'Never offered in a lesson' };
  const mine = (k) => k === id || (/^wu-circle/.test(id) && /^wu-circle/.test(k || ''));
  const s = SKILLS.filter((k) => k.drills.some((d) => (d.kind === 'song' || d.kind === 'scale') && mine(d.song)) || (k.check.songs || []).some(mine)).sort((a, b) => a.step - b.step)[0];
  return s ? { tag: 'Step ' + s.step, line: 'Offered with ' + s.title } : { tag: '', line: 'Not offered in a lesson yet' };
}
// list = the warm-ups shown (the Circle entry is today's key). A warm-up outside the groups goes to the first one.
export function warmupGroups(list) {
  const ws = (list || []).filter(Boolean), placed = new Set();
  const groups = WARM_GROUPS.map(([title, ids]) => ({ title, rows: ids.map((id) => ws.find((w) => warmKey(w) === id)).filter(Boolean) }));
  groups.forEach((g) => g.rows.forEach((w) => placed.add(w)));
  groups[0].rows.push(...ws.filter((w) => !placed.has(w)));
  return groups.filter((g) => g.rows.length).map((g) => ({ title: g.title, rows: g.rows.map((w) => ({ w, ...warmupWhy(w.id) })) }));
}
