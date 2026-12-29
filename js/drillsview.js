// Drills: one list by subject; the right half is the picked drill with Start and its settings (new look, stage 5).
// On a phone the list is one page and the drill opens over it (S.det).
import * as E from './engine/index.js';
import * as DV from './drillviews.js';
import * as RV from './rcview.js';
import * as HV from './harmonyview.js';
import * as KV from './keysview.js';
import * as SRV from './sreadview.js';
import { seg, sw } from './views.js';
import { ICON } from './frameparts.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const row = (t, m, right) => `<div class="row"><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</div>`;
const settings = (rows) => `<div class="blk flush"><p class="cap">Settings</p>${rows}</div>`;

const GROUPS = [
  ['Keyboard', ['learnk', 'find', 'feel', 'moves', 'shifts', 'min']],
  ['Reading', ['read', 'readp', 'btn']],
  ['Rhythm', ['rc', 'basics', 'piece', 'random']],
  ['Chords', ['build', 'ivl', 'steps', 'chg', 'cfeel', 'free']],
  ['More', ['mix', 'lhm', 'warm']],
];
const TITLE = {
  learnk: 'Learn the keys', find: 'Find notes', feel: 'Find keys by feel', moves: 'Moves', shifts: 'Shifts', min: 'One-minute check',
  read: 'Staff course', readp: 'Phrases on the piano', btn: 'Name the note',
  rc: 'Rhythm course', basics: 'Basic patterns', piece: 'Shchedryk rhythm', random: 'Random rhythm',
  build: 'Build a chord', ivl: 'All intervals', steps: 'Chord steps', chg: 'Chord changes', cfeel: 'Chords by feel', free: 'Any chord',
  mix: 'Mixed round', lhm: 'Left hand memory', warm: 'Warm-ups',
};
// What picking a row sets: the tab of the old Practice screen and its mode. The engine and the saved settings are the same as before.
export const PICK = {
  learnk: ['notes', { 'notes.mode': 'course' }],
  find: ['notes', { 'notes.mode': 'classic', 'notes.len': '20' }],
  feel: ['notes', { 'notes.mode': 'feel', 'feel.kind': 'notes' }],
  moves: ['notes', { 'notes.mode': 'feel', 'feel.kind': 'moves' }],
  shifts: ['notes', { 'notes.mode': 'shift' }],
  min: ['notes', { 'notes.mode': 'classic', 'notes.len': '1min' }], // the check itself asks names, one hand
  read: ['read', { 'read.input': 'Course' }],
  readp: ['read', { 'read.input': 'Piano' }],
  btn: ['read', { 'read.input': 'Buttons' }],
  rc: ['rhythm', { 'rhythm.src': 'course' }],
  basics: ['rhythm', { 'rhythm.src': 'basics' }],
  piece: ['rhythm', { 'rhythm.src': 'piece' }],
  random: ['rhythm', { 'rhythm.src': 'random' }],
  build: ['build', { 'harmony.bmode': 'build' }],
  ivl: ['build', { 'harmony.bmode': 'int' }],
  steps: ['chords', { 'harmony.cmode': 'steps' }],
  chg: ['chords', { 'harmony.cmode': 'changes' }],
  cfeel: ['chords', { 'harmony.cmode': 'feel' }],
  free: ['chords', { 'harmony.cmode': 'free' }],
  mix: ['mix', {}],
  lhm: ['lhm', {}],
};

const isMin = (cfg) => cfg.notes.len === '1min';
export function drillOf(S, cfg) {
  switch (S.ptab) {
    case 'notes': return cfg.notes.mode === 'course' ? 'learnk' : cfg.notes.mode === 'feel' ? (cfg.feel.kind === 'moves' ? 'moves' : 'feel') : cfg.notes.mode === 'shift' ? 'shifts' : isMin(cfg) ? 'min' : 'find';
    case 'read': return cfg.read.input === 'Course' ? 'read' : cfg.read.input === 'Piano' ? 'readp' : 'btn';
    case 'rhythm': return ['basics', 'piece', 'random'].includes(cfg.rhythm.src) ? cfg.rhythm.src : 'rc';
    case 'build': return cfg.harmony.bmode === 'int' ? 'ivl' : 'build';
    case 'chords': return { changes: 'chg', feel: 'cfeel', free: 'free' }[cfg.harmony.cmode] || 'steps';
    case 'lhm': return 'lhm';
    default: return 'mix';
  }
}

// The line under each name in the list. Reading a status never creates stored data: a part nobody opened has its plain line.
const STATUS = {
  learnk: (c) => { const n = E.kcCourse(c.data).length, o = E.kcOpen(c.data); return o >= n ? 'All steps open to mix' : 'Step ' + (o + 1) + ' of ' + n; },
  find: (c) => c.cfg.round + ' notes with hints',
  feel: (c) => { const l = E.feelLadder(c.data.feel, c.cfg.feel.keys); return 'Step ' + l.open + ' of ' + E.LADDER.length + ' · ' + E.feelStep(l, l.open - 1).bpm + ' bpm'; },
  moves: (c) => { const l = E.moveLadder(c.data.feel); return 'Step ' + l.open + ' of ' + E.MOVE_STEPS.length + ' · ' + E.moveStep(l, l.open - 1, c.data.feel).bpm + ' bpm'; },
  shifts: (c) => { const l = E.shiftLadder(c.data.shift); return 'Step ' + l.open + ' of ' + E.SHIFT_STEPS.length + ' · ' + E.shiftStep(l, l.open - 1).bpm + ' bpm'; },
  min: () => '1 minute, first try only',
  read: (c) => { if (!c.data.sread) return 'From zero, note by note'; const u = E.srCourse(c.data, { skillState: (id) => E.skillState(c.data, id) }); return u.filter((x) => x.state === 'done').length + ' of ' + u.length + ' units practiced'; },
  readp: (c) => { const l = E.readpLadder(c.data.readp); return 'Step ' + l.open + ' of ' + E.READP_STEPS.length; },
  btn: (c) => 'Letter buttons · ' + c.cfg.read.len + ' notes',
  rc: (c) => { const u = E.rcUnit(E.rcCurrent(c.data)); return u ? 'Theme ' + u.n + ' of ' + E.RC_UNITS.length : 'From zero'; },
  basics: (c) => { const st = E.basicsState(c.data); return st.filter((x) => x.st === 'pass').length + ' of ' + st.length + ' passed'; },
  piece: () => '3/4, bars of the song',
  random: () => 'From passed patterns',
  build: (c) => (c.X.h ? 'Step ' + Math.min(c.X.h.build.now, E.H_BUILD.length) + ' of ' + E.H_BUILD.length : 'Two or three keys at once'),
  ivl: (c) => 'Up to ' + ({ 2: 'a 2nd', 4: 'a 3rd', 7: 'a 5th', 12: 'an octave' }[c.cfg.intervals.max] || 'an octave'),
  steps: (c) => (c.X.h ? c.X.h.chords.filter((x) => x.state === 'Practiced').length + ' of ' + c.X.h.chords.length + ' practiced' : 'Six steps each chord'),
  chg: () => 'To the metronome',
  cfeel: (c) => { if (!c.data.harmony) return 'Opens after ' + E.CHF.NEED + ' chords'; const o = E.chfOpen(c.data); if (!o.open) return 'Opens after ' + E.CHF.NEED + ' chords'; const l = E.chfLadder(c.data); return 'Step ' + l.open + ' of ' + E.CHF_STEPS.length; },
  free: (c) => (c.cfg.chords.mode === 'Progression' ? 'Progression' : 'One chord at a time'),
  mix: () => 'Notes, intervals and chords',
  lhm: () => 'The left hand of your piece',
  warm: () => 'Listen and play',
};
const statusOf = (id, c) => { try { return STATUS[id](c); } catch { return ''; } };

const clefRow = (cfg, sub) => row('Clef', sub, seg('read.clef', E.READ_CLEFS.map((c) => [c, c]), cfg.read.clef));
const blackRow = (cfg) => row('Black key names', '', seg('blackNames', [['sharp', '♯'], ['flat', '♭'], ['both', 'Both']], cfg.blackNames));
const octaveRows = (cfg) => row('Octave', cfg.notes.octave === 'Exact' ? 'Find the key in the right octave, e.g. C4 or B6' : 'Any octave counts', seg('notes.octave', [['Any', 'Any'], ['Exact', 'Exact']], cfg.notes.octave))
  + (cfg.notes.octave === 'Exact' ? row('Range', 'Middle C is C4', seg('notes.span', [['near', 'C3–B5'], ['wide', 'C2–B6'], ['full', 'All 88']], cfg.notes.span)) : '');
const zoneRow = (cfg, nz) => row('Notes', nz ? 'Only where you are not sure yet: black keys and octaves 2 and 6' : 'Every key of the range', DV.segH('notes.zone', [['all', 'All'], ['new', 'New zones']], nz ? 'new' : 'all'));
const keysRow = (cfg) => row('Keys', '', seg('notes.keys', [['White', 'White'], ['Black', 'Black'], ['All', 'All']], cfg.notes.keys));

function findSettings(cfg) {
  const stf = cfg.notes.prompt === 'Staff', hnd = cfg.notes.hands === 'Both', canCheck = !stf && !hnd, nz = canCheck && cfg.notes.zone === 'new';
  return settings(row('Prompt', stf ? 'A note on the staff: play that key on the piano. The same notes as Name the note' : 'The note name', seg('notes.prompt', [['Letter', 'Letter'], ['Staff', 'Staff']], cfg.notes.prompt))
    + (stf ? clefRow(cfg, 'Auto adds the bass clef as the notes settle in')
      : row('Hands', hnd ? 'The same note in two octaves at once: left hand the lower, right hand the higher' : 'One note, one hand', seg('notes.hands', [['One', 'One'], ['Both', 'Both']], cfg.notes.hands))
        + (canCheck ? zoneRow(cfg, nz) : '') + (nz ? '' : keysRow(cfg)) + (hnd || nz ? '' : octaveRows(cfg)) + blackRow(cfg)));
}
const minSettings = (cfg) => { const nz = cfg.notes.zone === 'new'; return settings(zoneRow(cfg, nz) + (nz ? '' : keysRow(cfg) + octaveRows(cfg)) + blackRow(cfg)); };

function feelSetup(S, cfg, data, feelSel) {
  const F = E.FEEL, lad = E.feelLadder(data.feel, cfg.feel.keys), sel = feelSel(S, lad), s = E.LADDER[sel], cur = E.feelStep(lad, sel), white = cfg.feel.keys !== 'All', beat = 60000 / cur.bpm;
  const steps = `<div class="blk flush"><p class="cap">Steps</p>${DV.ladderHtml(E.LADDER, lad.open, sel, 'feel-step', (i, st) => E.feelStep(lad, i).bpm + (st === 'done' ? ' bpm' : ' bpm now'))}
    <p class="meta">The next step opens after a round with at most ${F.SLIP} miss at ${F.GOAL} bpm. You can go back to any open step.</p></div>`;
  const about = `<div class="blk"><p class="cap">Step ${sel + 1} of ${E.LADDER.length} · ${esc(s.t)}</p><p class="meta">${s.range} · ${white ? 'white keys' : 'all keys'} · random order from the first note</p>
    <p class="cap">Tempo after a round</p>${DV.ruleHtml(beat)}<p class="meta">Counts for the skill Key without looking: a round with at most ${F.SLIP} miss at ${F.PRACTICED} bpm in these octaves.</p></div>`;
  const set = settings(row('Keys', white ? 'White keys only. Black keys come later' : 'White and black keys', seg('feel.keys', [['White', 'White'], ['All', 'All']], white ? 'White' : 'All')) + blackRow(cfg));
  return { text: 'Find keys without looking: one note per beat, no keys on the screen.', start: `<button class="btn pri" data-act="feel-start" data-v="${sel}">Start</button>`, note: `${cur.bpm} bpm · ${F.ROUND} notes`, body: steps + about + set };
}

const roundSetup = (kind, n, unit, text, set) => ({ text, start: `<button class="btn pri" data-act="start" data-kind="${kind}">Start</button>`, note: n + ' ' + unit, body: set });

function setupOf(id, S, cfg, data, X, feelSel) {
  switch (id) {
    case 'learnk': return KV.vKcSetup(S, data);
    case 'find': return roundSetup('note', cfg.round, 'notes', 'Find the key, with hints and the on-screen keys. Weaker notes come up more often; a miss comes back two notes later.', findSettings(cfg));
    case 'feel': return feelSetup(S, cfg, data, feelSel);
    case 'moves': return DV.vMovesSetup(S, data);
    case 'shifts': return DV.vShiftSetup(S, data);
    case 'min': { const c = DV.checkCard(cfg, data); return { ...c, body: c.body + minSettings(cfg) }; }
    case 'read': return SRV.sreadSetup(X.course);
    case 'readp': return DV.vReadPSetup(S, cfg, data);
    case 'btn': return roundSetup('read', cfg.read.len, 'notes', 'See a note on the staff, press its letter.', settings(clefRow(cfg, 'Auto starts with the treble clef and adds the bass clef as the notes settle in')
      + row('Round', 'Notes per round', seg('read.len', [[10, '10'], [20, '20'], [40, '40']], cfg.read.len))));
    case 'rc': return RV.vRcCourse(S, cfg, X.rc);
    case 'basics': case 'piece': case 'random': return DV.vRhySetup(S, cfg, X.rhy.list, X.rhy.sel, X.rhy.bpm);
    case 'build': return HV.buildSetup(S, X.h, E.H_BUILD);
    case 'ivl': { const s = HV.intervalsSetup(cfg.round); return { ...s, body: settings(row('Up to', 'First note, second note, then both together', seg('intervals.max', [[2, '2nd'], [4, '3rd'], [7, '5th'], [12, 'Octave']], cfg.intervals.max))
      + row('Direction', '', seg('intervals.dir', [['Up', 'Up'], ['Down', 'Down'], ['Both', 'Both']], cfg.intervals.dir)) + row('Show', 'Staff adds the two notes on the grand staff', seg('intervals.prompt', [['Name', 'Name'], ['Staff', 'Staff']], cfg.intervals.prompt))) }; }
    case 'steps': return HV.chordSteps(S, X.h);
    case 'chg': return HV.changesSetup(S, cfg, X.h);
    case 'cfeel': return DV.chfSetup(S, data);
    case 'free': { const prg = cfg.chords.mode === 'Progression', s = HV.freeSetup(cfg.round); return { ...s, body: settings(row('Task', prg ? 'I – IV – I – V7 – I in C, G and F, chord after chord' : 'One chord at a time', seg('chords.mode', [['Single', 'Single'], ['Progression', 'Progression']], cfg.chords.mode))
      + (prg ? '' : row('Major', '', sw('chords.major', cfg.chords.major)) + row('Minor', '', sw('chords.minor', cfg.chords.minor)) + row('Seventh', '', sw('chords.dom7', cfg.chords.dom7)) + row('Order', 'Basics first: C, F, G, Am, then G7, Dm, Em, then D, E, A; rarer chords after them', '<span class="meta">8 roots</span>'))) }; }
    case 'lhm': return { text: 'The left hand of your piece from memory: the positions by bar, then rebuild them.', start: '<button class="btn pri" data-act="lhm-piece">Start</button>', note: X.lhm || '', body: '' };
    default: return roundSetup('mix', cfg.round, 'tasks', 'Notes, intervals and chords in turn, with the settings of each drill. What is due comes first.', '');
  }
}

export function vDrills(S, cfg, data, X, feelSel) {
  const sel = drillOf(S, cfg), c = { S, cfg, data, X };
  const item = (id) => (id === 'warm'
    ? `<button class="drow" data-go="warmups"><span class="t">${TITLE[id]}</span><span class="meta">${statusOf(id, c)}</span></button>`
    : `<button class="drow${id === sel ? ' on' : ''}" data-act="drill" data-v="${id}"${id === sel ? ' aria-current="true"' : ''}><span class="t">${TITLE[id]}</span><span class="meta">${esc(statusOf(id, c))}</span></button>`);
  const list = GROUPS.map(([g, ids]) => `<p class="cap">${g}</p>${ids.map(item).join('')}`).join('');
  const s = setupOf(sel, S, cfg, data, X, feelSel);
  return `<div class="dpage${S.det ? ' det' : ''}"><nav class="dlist" aria-label="Drills">${list}</nav><section class="dpane scroll">
    <div class="dtitle"><button class="ib dback" data-act="drill-back" aria-label="Back to the list">${ICON.back}</button><h2>${TITLE[sel]}</h2></div>
    <p class="dtext">${s.text}</p>
    <div class="dstart">${s.start || ''}${s.note ? `<span class="meta">${esc(s.note)}</span>` : ''}</div>
    ${s.body || ''}</section></div>`;
}
