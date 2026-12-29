// Songs (new look, stage 6, mockup approved by Viktor 2026-12-28 "Да, как в макете"): the list at the left, the picked song at
// the right (Start lesson, Play it myself, its bar map and the picked bar, what was performed). On a phone the list is one
// page and the song opens over it (S.sgDet). Pure HTML from app/songscreen.js songsInfo().
import { barGrid, barLegend } from './barmap.js';
import { barsText } from './engine/index.js';
import { REASON, markLegend } from './lpview.js';
import { ICON, plateBody, esc, txt } from './frameparts.js';
import { ribs, sec } from './todayview.js';

const attrs = (o) => Object.entries(o).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
const rowBtn = (t, m, data, cls = '') => `<button class="prow2 ${cls}"${data}><span class="g"><span class="t">${t}</span>${m ? `<span class="meta">${m}</span>` : ''}</span>${ICON.right}</button>`;

const listRow = (r, on) => `<button class="sgrow${on ? ' on' : ''}" data-act="sg" data-x="pick" data-v="${esc(r.id)}"${on ? ' aria-current="true"' : ''}><span class="sghead"><span class="t">${esc(r.title)}</span>${r.main ? '<span class="tag">Main song</span>' : ''}<span class="meta">${esc(r.meta)}</span></span>${ribs(r.words)}</button>`;

// The bars of the picked song: one cell per bar, a tap picks it
function mapOf(x) {
  const cells = x.bars.map((b, i) => `<button class="bc w-${b.word}${b.cut ? ' cut' : ''}${x.bar === i ? ' sel' : ''}" data-act="sg" data-x="sgbar" data-v="${i}" aria-label="Bar ${i + 1}, ${esc(b.name)}"${x.bar === i ? ' aria-pressed="true"' : ''}>${i + 1}${b.mark ? `<i class="${b.mark}"></i>` : ''}</button>`);
  return barGrid(cells);
}

// The picked bar: its word, why, the four plain measures
function barInfo(x) {
  const d = x.detail;
  if (!d) return '';
  const why = (d.reasons || []).map((k) => REASON[k]).filter(Boolean).join(' ') || d.advice;
  const rows = d.rows.map((r) => `<div class="gm"><span class="gml">${esc(r.label)}</span><span class="gmb"><i class="${r.level}" style="width:${r.pct == null ? 0 : Math.max(4, r.pct)}%"></i></span><span class="meta gmv">${esc(r.text)}</span></div>`).join('');
  const seams = d.seams.map((q) => `<span>${esc(q.label)}</span><span>${esc(q.text)}</span>`).join('');
  const acts = (x.loop ? `<button class="tlink" data-act="sg" data-x="go"${attrs(x.loop)}>Loop ${barsText(x.loop.from, x.loop.to)}</button>` : '')
    + (x.practice ? `<button class="tlink on" data-act="sg" data-x="go"${attrs(x.practice)}>Practice</button>` : '');
  return `<div id="sgbar">${sec(`${esc(d.title)}: ${esc(d.name.toLowerCase())}`, acts ? `<span class="sgacts">${acts}</span>` : '')}<p class="sgwhy">${txt(why)}</p>${rows}${seams ? `<div class="kv gseams">${seams}</div>` : ''}</div>`;
}

export function vSongs(S, x) {
  const s = x.sel;
  const list = x.rows.map((r) => listRow(r, s && r.id === s.id)).join('');
  const top = `<div class="top"><h1>Songs</h1><button class="btn ghost" data-go="recs">Recordings</button><button class="ib" data-act="song-import" aria-label="Import a MIDI file" title="Import a MIDI file">${ICON.plus}</button></div>`;
  if (!s) return `${top}<div class="scroll"><p class="meta">No song yet. Import a MIDI file.</p></div>`;
  const start = s.live
    ? `<button class="btn pri" data-act="gd" data-x="resume">Resume lesson</button><button class="btn" data-act="gd" data-x="finish">Finish it</button>`
    : s.gl ? `<button class="btn pri" data-act="gd" data-x="start" data-v="${esc(s.id)}">Start lesson</button>`
      : s.nx ? `<button class="btn pri" data-act="sg" data-x="go"${attrs(s.nx.data)}>Continue</button>` : '';
  const hands = s.handTabs ? `<div class="seg sghands" role="group" aria-label="Hands">${s.handTabs.map(([v, l]) => `<button aria-pressed="${s.hands === v}" data-act="sg" data-x="sghands" data-v="${v}">${l}</button>`).join('')}</div>` : '';
  const advice = s.lhNext || `<div class="cardnx"><span class="meta">Next</span> <span class="t">${txt(s.advice.title)}</span><span class="meta why">${txt(s.advice.why)}</span></div>`;
  const marks = markLegend(s.bars.map((b) => b.mark));
  const pane = `<div class="dtitle"><button class="ib dback" data-act="sg" data-x="sgback" aria-label="Back">${ICON.back}</button><h2>${esc(s.title)}</h2><span class="sp"></span><button class="ib" data-act="sheet" data-v="songmore" aria-label="More" aria-haspopup="dialog">${ICON.more}</button></div>
    <p class="dtext">${esc(s.sub)}</p>
    <div class="dstart">${start}<button class="btn" data-act="song-open" data-id="${esc(s.id)}" data-ph="0">Play it myself</button></div>
    ${advice}
    ${s.lhLine ? `<div class="meta sglh">${s.lhLine}</div>` : ''}
    ${hands}
    <div class="sgmap">${mapOf(s)}${barLegend(s.bars.some((b) => b.cut), marks)}<div class="meta sgsum">${s.summary.map((l) => `<div>${esc(l)}</div>`).join('')}</div></div>
    ${barInfo(s)}
    <div>${sec('Performed')}<div class="plrows">${rowBtn('Perform', esc(s.perf), attrs({ act: 'sg', x: 'go', id: s.id, mode: 'p', from: 0, to: s.n, hands: s.fin }), 'pick')}${s.takes ? rowBtn('Old takes', `${s.takes} ${s.takes === 1 ? 'take' : 'takes'}`, attrs({ act: 'takes', id: s.base }), 'pick takesrow') : ''}</div></div>`;
  return `${top}<div class="dpage sgpage${S.sgDet ? ' det' : ''}"><div class="dlist" id="sglist">${list}</div><div class="dpane scroll">${pane}</div></div>`;
}

// ⋯ of a song. x = songsInfo().sel
export function moreSheet(s) {
  if (!s) return '';
  const main = `<div class="prow2"><span class="g"><span class="t">Main song</span><span class="meta">${s.main ? 'Lessons use it' : 'Lessons use the song played last'}</span></span><button class="sw mainbtn" role="switch" aria-checked="${!!s.main}" aria-label="Main song" data-act="sg" data-x="main" data-id="${esc(s.base)}"></button></div>`;
  const rows = [
    s.gl && s.nx ? rowBtn(esc(s.nx.title), esc(s.nx.why), attrs({ act: 'sg', x: 'go', ...s.nx.data }), 'pick') : '',
    s.gl ? rowBtn('Lesson plan and length', 'What the lesson would do now', attrs({ act: 'gd', x: 'open', v: s.id }), 'pick') : '',
    s.pattern ? rowBtn('Left hand pattern', esc(s.pattern), attrs({ act: 'sg', x: 'lhlist', id: s.id }), 'pick') : '',
    s.leftHand ? rowBtn('Left hand memory', 'Positions bar by bar', attrs({ act: 'sg', x: 'sglhm', id: s.id }), 'pick') : '',
    s.fingers.length ? rowBtn('Your fingering', `${s.fingers.length} ${s.fingers.length === 1 ? 'finger' : 'fingers'} changed`, attrs({ act: 'sg', x: 'sgfing' }), 'pick') : `<div class="prow2"><span class="g"><span class="t">Your fingering</span><span class="meta">None changed. In Learn tap a finger on the staff to change it.</span></span></div>`,
    rowBtn('How songs work', '', attrs({ act: 'sg', x: 'sghow' }), 'pick'),
  ].join('');
  return plateBody('songmore', esc(s.title), `<div class="plrows">${main}${rows}</div>`);
}

export const fingersSheet = (s) => plateBody('songfing', 'Your fingering', `<div class="plrows">${s.fingers.map((f) => rowBtn(esc(f.title), esc(f.sub), attrs({ act: 'sg', x: 'go', id: s.id, mode: 'n', from: f.bar, to: f.bar + 1, hands: f.hands }), 'pick')).join('')}</div>`);

export const aboutSheet = () => plateBody('songsabout', 'How songs work', `<div class="plrows sgabout"><div class="prow2"><span class="g"><span class="t">The tabs of a song</span><span class="meta">Learn: the notes and fingers are shown, the next note waits. From memory: the same without them; a hint shows one note, and a try with a hint does not count. Flow: play through the bars you know without stopping. Rhythm: on the beat, lengths and tempo are graded. Perform: play through, nothing helps or waits.</span></span></div>
  <div class="prow2"><span class="g"><span class="t">The bars</span><span class="meta">Bars that are the same are one pattern (same letter): learned once. The word of a bar comes from your tries of that bar. A song is learned when the first Perform try of the day passes twice: the next day and 4 or more days later.</span></span></div>
  <div class="prow2"><span class="g"><span class="t">Left hand</span><span class="meta">A song keeps one melody and can take several left-hand patterns: bass note, root and fifth, chord on beat 1, chord on 1 and 3, broken chord, Alberti, and waltz in 3/4. Chords are in root position: the lowest key is the chord's name. The right hand's progress is kept for every pattern; the left hand starts fresh with a new one.</span></span></div>
  <div class="prow2"><span class="g"><span class="t">Old songs</span><span class="meta">"Ode to Joy · chords" and "Jingle Bells · broken chords" are left-hand patterns of their songs now. Their old tries stay in History.</span></span></div>
  <div class="prow2"><span class="g"><span class="t">Import</span><span class="meta">A standard MIDI file (.mid). You choose which track is the right and the left hand; phrases are suggested from bars and rests.</span></span></div></div>`);
