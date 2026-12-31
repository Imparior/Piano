// Today, the kinds of a lesson and the two end screens (0.104.0, new design stage 3, mockup approved by Viktor 2026-12-28 "Да, как в
// макете"): two halves without boxes, headings with a line. Pure HTML from app/today.js todayInfo(), kindsInfo() and
// app/guided.js gdDoneInfo().
import * as E from './engine/index.js';
import { esc, ICON, plateBody, txt } from './frameparts.js';

const songName = (t) => String(t || '').split(',')[0].split(' (')[0];
export const sec = (t, right = '') => `<div class="sech"><h2>${t}</h2>${right}</div>`;
export const two = (a, b) => `<div class="scroll two"><div class="pn">${a}</div><div class="pn">${b}</div></div>`;
const link = (t, attrs) => `<button class="tlink" ${attrs}>${t}</button>`;

/* ---------- Today ---------- */
export const KINDS = [
  ['full', 'Full lesson', 'Keys, reading, rhythm, chords and your song'],
  ['song', 'Only your song', 'A short look back, then new bars'],
  ['flow', 'Without stopping', 'Bars you know: the places where you wait'],
  ['light', 'Easy, nothing new', 'For a tired evening'],
];
const kindName = (k, song) => (k === 'song' && song ? 'Only ' + song : (KINDS.find((x) => x[0] === k) || KINDS[0])[1]);
// k = kindsInfo(): { cur, song }
export const vKinds = (k) => plateBody('kind', 'Kind of lesson', `<div class="plrows">${KINDS.map(([v, , s]) => `<button class="prow2 pick${k.cur === v ? ' n' : ''}" data-act="les" data-v="kind:${v}" aria-pressed="${k.cur === v}"><span class="g"><span class="t">${esc(kindName(v, k.song))}</span><span class="meta">${s}</span></span>${k.cur === v ? `<span class="okc">${ICON.ok}</span>` : ''}</button>`).join('')}</div>`);

const lens = (list, cur, attrs) => `<div class="seg lens" role="group" aria-label="Minutes">${list.map((n, i) => `<button aria-pressed="${n === cur}" ${attrs(n)}${n == null ? ' aria-label="No limit"' : ''}>${n == null ? '∞' : i ? n : n + ' min'}</button>`).join('')}</div>`;

// One row of "What is in it": what and which part of it; a tap shows why it is there
const inRow = (r, i, open) => `<button class="prow2 ${r.st || ''}${r.no ? ' no0' : ''}" data-act="les" data-v="row:${i}" aria-expanded="${open}"><span class="no">${r.st === 'd' ? (r.no ? ICON.x : ICON.ok) : i + 1}</span><span class="g"><span class="t">${txt(r.t)}</span><span class="meta">${txt(open && r.why ? r.why : r.s)}</span>${open && r.role ? `<span class="meta">${esc(r.role)}</span>` : ''}</span><span class="meta num">${r.min}</span></button>`;

// The bars of a song as a line: the higher, the better known; copper = goes wrong lately
const LV = { 'not-started': 10, learning: 30, attention: 45, notes: 52, memorized: 66, connected: 78, rhythm: 90, ready: 100 };
export const ribs = (words) => `<div class="ribs" aria-hidden="true">${words.map((w, i) => `<i class="${w === 'attention' ? 'w' : w === 'not-started' ? 'z' : ''}${(i + 1) % 4 ? '' : ' x'}" style="height:${LV[w] || 10}%"></i>`).join('')}</div>`;
export function wordsLine(words) {
  const n = (f) => words.filter(f).length, bad = n((w) => w === 'attention'), none = n((w) => w === 'not-started'), learn = n((w) => w === 'learning'), good = words.length - bad - none - learn;
  if (none === words.length) return `${words.length} bars, nothing played yet.`;
  return `${good} of ${words.length} bars go well.${bad ? ` ${bad} ${bad === 1 ? 'goes' : 'go'} wrong lately.` : ''}${learn ? ` ${learn} in work.` : ''}${none ? ` ${none} not started.` : ''}`;
}

// T = todayInfo()
export function vToday(S, T, banner = '') {
  const on = T.ses.on, W = T.wait, P = T.piece, K = T.kind, sit = T.sit;
  let head;
  const paused = (line, resume, end) => `<div class="big">Lesson paused</div><p class="meta tsub">${txt(line)}. Everything so far is saved.</p><div class="btns tgo"><button class="btn pri" ${resume}>Continue</button><button class="btn" ${end}>End lesson</button></div>`;
  if (on) head = paused(`Step ${Math.min(T.ses.block + 1, T.rows.length)} of ${T.rows.length}, ${T.left}`, 'data-act="ses-resume"', 'data-act="ses-end"');
  else if (W) head = paused(`${W.song}: step ${W.n} of ${W.of}, ${W.left}`, 'data-act="gd" data-x="resume"', 'data-act="gd" data-x="finish"');
  else {
    const kindBtn = P ? `<button class="btn pickb" data-act="sheet" data-v="leskind" id="lesKind" aria-haspopup="dialog">${esc(kindName(T.lesKind, P.title))}${ICON.down}</button>` : '';
    head = `<div class="big">Lesson</div>
      ${sit ? lens(E.GUIDE.lengths, sit.len, (n) => `data-act="gd" data-x="len" data-v="${n == null ? '' : n}"`) : lens(E.SESSION_LENGTHS, T.len, (n) => `data-act="cfg" data-p="lesLen" data-v="${n}"`)}
      <div class="btns tgo">${sit ? `<button class="btn pri lg" data-act="gd" data-x="start" data-v="${esc(P.song)}" ${sit.rows.length ? '' : 'disabled'}>Start</button>` : `<button class="btn pri lg" data-act="ses-start" ${T.rows.length ? '' : 'disabled'}>Start</button>`}${kindBtn}</div>`;
  }
  const rows = W && !on ? W.rows : sit && !on ? sit.rows : T.list;
  const note = on || W ? '' : sit ? (sit.prev || (sit.len == null ? 'No limit: the next step is chosen when one ends. This is the first half hour.' : '')) : K.note || '';
  const empty = sit && !on ? sit.empty : 'Nothing to plan yet. Pick a song.';
  const left = `${head}${note ? `<p class="meta tnote">${esc(note)}</p>` : ''}
    ${sec('What is in it')}<div class="plrows" id="planRows">${rows.length ? rows.map((r, i) => inRow(r, i, S.lesRow === i)).join('') : `<p class="meta tnote">${esc(empty)}</p>`}</div>
    <p class="meta tnote">Sit tall, wrists level, fingers curved. Stop before you get tired.</p>`;
  const main = !P ? '' : `<button class="tlink mainbtn${P.main ? ' on' : ''}" data-act="sg" data-x="main" data-id="${esc(P.song)}" aria-pressed="${!!P.main}" title="${P.main ? 'Lessons follow this song. Tap to go back to the one played last' : 'Lessons follow the song played last. Tap to make them follow this one'}">${P.main ? '★ Main song' : '☆ Make main'}</button>`;
  const song = !P ? `${sec('Your song')}<p class="meta tnote">No song yet. Pick one, the lesson follows it.</p><div class="btns"><button class="btn" data-go="songs">Choose a song</button></div>`
    : `${sec('Your song', main + link('Change', 'data-go="songs"'))}<button class="tsong" id="pieceCard" data-act="song-open" data-id="${esc(P.song)}"><span class="big">${esc(P.title)}</span><span class="meta">${esc(wordsLine(P.words))}</span>${ribs(P.words)}</button>${P.lesson || on || W ? '' : '<div class="btns"><button class="btn" data-act="piece-go">Continue the song</button></div>'}`;
  const max = Math.max(20, ...T.week.map((d) => d.min));
  const week = `${sec('This week', link('All days', 'data-go="history"'))}<div class="wbars" id="weekBars">${T.week.map((d, i) => `<div class="${i === T.week.length - 1 ? 'on' : ''}"><span>${d.min || ''}</span><i style="height:${Math.round((d.min / max) * 60)}px"></i><span>${d.name}</span></div>`).join('')}</div>`;
  const skills = `${sec('Next skills', link('Skill map', 'data-act="map"'))}<div class="plrows">${T.tracks.map((t) => `<button class="prow2 trow" data-act="map" data-v="${t.id}"><span class="g"><span class="t">${esc(t.title)}</span><span class="meta">${esc(t.text)}</span></span>${ICON.right}</button>`).join('')}</div>`;
  return banner + two(left, song + week + skills);
}

/* ---------- the end of a lesson ---------- */
export const endRow = (r) => `<div class="prow2"><span class="no ${r.ok ? 'okc' : r.ok === false ? 'noc' : ''}">${r.ok ? ICON.ok : r.ok === false ? ICON.x : ''}</span><div class="g"><div class="t">${txt(r.t)}</div>${r.s ? `<div class="meta">${txt(r.s)}</div>` : ''}</div>${r.btn || (r.res ? `<span class="meta num rres">${esc(r.res)}</span>` : '')}</div>`;
const group = (cap, rows) => (rows.length ? sec(cap) + `<div class="plrows">${rows.map(endRow).join('')}</div>` : '');
export const heroMin = (min, of) => (of ? `${min} of ${of} min` : `${min} min`);

// A sitting. x = gdDoneInfo(): { title, min, of, left (minutes to go on with, 0 = none), line, good, bad, rest: [{ t, s, i }], changes, map }
export function vSitEnd(x) {
  const go = x.left ? `<button class="btn pri" data-act="gd" data-x="ten" data-v="${x.left}" id="gdGoOn">Go on, ${x.left} min</button><button class="btn" data-act="gd" data-x="home">Done</button>`
    : `<button class="btn pri" data-act="gd" data-x="home">Done</button>${x.more ? '<button class="btn" data-act="gd" data-x="ten" data-v="10">Another 10 min</button>' : ''}`;
  const again = (r) => ({ ...r, ok: false, btn: `<button class="btn sm" data-act="gd" data-x="retry" data-v="${r.i}">Try now</button>` });
  return two(`<div class="hero">${heroMin(x.min, x.of)}</div><p class="tline">${txt(x.line)}</p><div class="btns tgo">${go}</div>
      ${group('Clean', x.good.map((r) => ({ ...r, ok: true })))}${group('Not yet', x.bad.map(again))}${group('Not finished', x.rest)}
      ${group('What changed', x.changes)}`,
  `${sec(esc(x.title) + ' now')}${x.map}`);
}

// "5 of 6 first try" is a tick, "1 of 3" is none
const well = (t) => { const m = /^(\d+) of (\d+)/.exec(t); return m && +m[1] / +m[2] >= 0.8 ? true : undefined; };
// A lesson from Today (or a past one from History). rec = its record, rows = E.recordRows, name = the song of a piece-only lesson
export function vSesEnd(rec, rows, { fresh, moved, when = '' }) {
  const sum = rec.sum || {}, min = Math.max(1, Math.round((rec.ms || 0) / 60000)), of = rec.min && rec.min !== min ? rec.min : 0, piece = rec.kind === 'piece', lad = rec.ladder;
  const done = rows.filter((r) => r.res !== 'not reached' && r.res !== 'skipped').length;
  const line = `${when ? when + '. ' : ''}${done === rows.length ? (rows.length === 1 ? 'The step is done.' : `All ${rows.length} steps done.`) : `${done} of ${rows.length} steps done.`}${sum.next ? ' ' + String(sum.next).replace(/\.?$/, '.') : ''}`;
  const facts = [...(sum.fresh ? [{ t: 'New today', s: sum.fresh }] : []), { t: 'Worked', s: E.sumText(sum.good), ok: true }, { t: 'Not yet', s: sum.bad, ok: /^Nothing/.test(sum.bad || '') ? undefined : false }].filter((r) => r.s);
  return two(`<div class="hero">${heroMin(min, of)}</div><p class="tline">${txt(line)}</p>
      <div class="btns tgo"><button class="btn pri" data-go="home">Done</button>${!fresh ? '' : piece ? `<button class="btn" data-act="gd" data-x="open" data-v="${esc(rec.song || (lad && lad.song) || '')}">Start lesson</button>` : '<button class="btn" data-act="ses-again">Another 10 min</button>'}</div>
      ${group('How it went', facts)}${group('Steps', rows.map((r) => ({ t: r.title, s: r.sub.replace(' · ', ', '), res: r.res.replace(' · ', ', '), ok: well(r.res) })))}`,
  `${lad ? group(lad.lessons > 1 ? `The song, ${lad.lessons} lessons` : 'The song, step by step', lad.rows.map((r) => ({ t: r.t, s: r.sub, ok: r.k === 'done' ? true : undefined }))) : ''}
      ${sec('Skills that moved')}${moved.length ? `<div class="plrows">${moved.map((m) => endRow({ t: m.title, s: m.track, res: m.text })).join('')}</div>` : '<p class="meta tnote">None this time. A skill moves after a round without help goes well, or a first try on a later day.</p>'}`);
}
export { songName };
