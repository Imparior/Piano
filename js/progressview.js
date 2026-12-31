// Progress (new look, stage 6, mockup approved by Viktor 2026-12-28 "Да, как в макете"): time at the piano and the days at
// the left, what is hardest now and the skills at the right. Back up, restore, export and the older numbers sit behind ⋯.
// Pure HTML; the data comes from app/progressinfo.js. What time counts is in engine/session.js practiceReport.
import * as E from './engine/index.js';
import { ICON, plateBody, esc } from './frameparts.js';
import { sec, two } from './todayview.js';
import { dur, fmt, KIND_LABEL, when } from './views.js';

const DAY_MS = 86400000;
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
export const dayTitle = (day, today) => {
  const n = Math.round((Date.parse(today) - Date.parse(day)) / DAY_MS);
  const nm = new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  return n === 0 ? 'Today · ' + nm : n === 1 ? 'Yesterday · ' + nm : nm;
};
const short = (day, today) => dayTitle(day, today).replace(/^(Today|Yesterday) · /, '');
const bare = (label) => label.replace(/^(Today|Yesterday) · /, '');

// One row of a day: what was done, how much of it at the piano, the time
function dayRow(x, today) {
  const parts = [], cnt = x.tasks || x.n || 0;
  if (cnt) parts.push(plural(cnt, 'task') + (x.n ? ' · ' + Math.round((x.ok / x.n) * 100) + '%' : ''));
  if (x.runs) parts.push(x.runs + (x.runs === 1 ? ' finished song try' : ' finished song tries'));
  if (x.lessons) parts.push(plural(x.lessons, 'lesson'));
  const split = x.splitMs ? ' · piano ' + dur(x.pianoMs) + (x.splitMs > x.pianoMs ? ' · app ' + dur(x.splitMs - x.pianoMs) : '') + (x.ms > x.splitMs ? ' · ' + dur(x.ms - x.splitMs) + ' not split' : '') : '';
  return `<button class="prow2 pick dayrow" data-go="history"><span class="g"><span class="t">${esc(dayTitle(x.day, today))}</span><span class="meta">${(parts.length ? parts.join(' · ') : x.keys ? 'Keys only' : 'No exercises') + split}</span></span><span class="num dtime">${x.estMs ? '~' : ''}${dur(x.ms)}</span></button>`;
}

// Total, the week, days in a row, the last 14 days, the days
export function timeHtml(S, rep, today) {
  if (rep.days.every((x) => !x.ms && !x.keys && !x.tasks && !x.n && !x.runs && !x.lessons)) return `${sec('Time at the piano')}<p class="meta tnote">Play something and the time you practise is counted here, day by day.</p>`;
  const tn = Date.parse(today);
  const byDay = new Map(rep.days.map((x) => [x.day, x]));
  const last = [];
  for (let i = 13; i >= 0; i--) { const day = new Date(tn - i * DAY_MS).toISOString().slice(0, 10); last.push(byDay.get(day) || { day, ms: 0 }); }
  const mx = Math.max(60000, ...last.map((x) => x.ms));
  // one bar per day: piano time, app-only time, time before the split was measured (0.25.0), bottom to top
  const seg = (x) => { const p = x.pianoMs || 0, a = (x.splitMs || 0) - p, u = x.ms - (x.splitMs || 0), f = (v) => (x.ms ? (v / x.ms) * 100 : 0).toFixed(1);
    return (p > 0 ? `<b class="sp" style="height:${f(p)}%"></b>` : '') + (a > 0 ? `<b class="sa" style="height:${f(a)}%"></b>` : '') + (u > 0 ? `<b class="su" style="height:${f(u)}%"></b>` : ''); }; // column-reverse: first = bottom
  const tip = (x) => (x.splitMs ? ` · piano ${dur(x.pianoMs)} · app ${dur(x.splitMs - x.pianoMs)}` : '');
  const bars = last.map((x) => `<div class="db${x.day === today ? ' now' : ''}" title="${esc(dayTitle(x.day, today))} · ${dur(x.ms)}${tip(x)}"><i style="height:${x.ms ? Math.max(4, Math.round((x.ms / mx) * 100)) : 0}%">${x.ms ? seg(x) : ''}</i><span>${+x.day.slice(8)}</span></div>`).join('');
  const anySplit = rep.splitMs > 0;
  const legend = anySplit ? `<div class="dleg meta"><span><i class="sp"></i>Piano</span><span><i class="sa"></i>App only</span>${last.some((x) => x.ms > (x.splitMs || 0)) ? '<span><i class="su"></i>Not split</span>' : ''}</div>` : '';
  const split = anySplit ? `<p class="meta ptsplit">Piano <b class="num">${dur(rep.pianoMs)}</b> · app only <b class="num">${dur(rep.splitMs - rep.pianoMs)}</b>${rep.totalMs > rep.splitMs ? ` · ${dur(rep.totalMs - rep.splitMs)} not split` : ''}</p>` : '<p class="meta ptsplit">Piano and app time are split from now on</p>';
  const week = rep.weekMs ? `${dur(rep.weekMs)} in the last 7 days, about ${dur(Math.round(rep.weekMs / 7))} a day` : 'Nothing in the last 7 days';
  const streak = `${plural(rep.streak, 'day')} in a row${rep.today ? ', including today' : rep.streak ? ', practise today to keep it' : ''}`;
  const shown = S.daysAll ? rep.days : rep.days.slice(0, 14);
  const more = rep.days.length > 14 ? `<div class="btns tgo"><button class="btn" data-act="days-all">${S.daysAll ? 'Show last 14 days' : 'Show all ' + rep.days.length + ' days'}</button></div>` : '';
  return `<div class="ptime"><p class="meta">Time at the piano</p><div class="hero num" id="ptTotal">${dur(rep.totalMs)}</div>
    <p class="meta">since ${esc(short(rep.since, today))}, ${plural(rep.activeDays, 'day')}. ${streak}.</p><p class="meta ptweek">${week}.</p>${split}${rep.estimatedMs ? `<p class="meta">${dur(rep.estimatedMs)} of it is an estimate (~ = before time was measured)</p>` : ''}
    <div class="dbars" role="img" aria-label="Practice minutes per day, last 14 days">${bars}</div>${legend}</div>
    <div class="pdays">${sec('Days')}<div class="plrows">${shown.map((x) => dayRow(x, today)).join('')}</div>${more}</div>`;
}

const hardRow = (r) => `<div class="prow2 hard"><span class="g"><span class="t">${esc(r.t)}</span><span class="meta">${esc(r.why)}</span></span><button class="btn sm" data-act="${r.act}"${Object.entries(r.data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}>Practice</button></div>`;
const skillRow = (t) => `<button class="prow2 skl" data-act="map" data-v="${esc(t.id)}"><span class="g"><span class="t">${esc(t.title)}</span></span><span class="mtr" aria-hidden="true"><i style="width:${t.total ? (t.known / t.total) * 100 : 0}%"></i></span><span class="meta num skn">${t.known} of ${t.total}</span></button>`;

// x = progressInfo(): { rep, today, hard: [{ t, why, act, data }], tracks: [{ id, title, known, total }] }
export function vProgress(S, x) {
  const hard = x.hard.length ? x.hard.map(hardRow).join('') : '<p class="meta tnote">Nothing weak yet.</p>';
  const left = timeHtml(S, x.rep, x.today);
  const right = `${sec('Hardest now')}<div class="plrows" id="hardest">${hard}</div>
    ${sec('Skills', '<button class="tlink" data-act="map">Skill map</button>')}<div class="plrows">${x.tracks.map(skillRow).join('')}</div>`;
  return `<div class="top"><h1>Progress</h1><button class="ib" data-act="sheet" data-v="progmore" aria-label="More" title="Back up, restore, export, answers" aria-haspopup="dialog">${ICON.more}</button></div>${two(left, right)}`;
}

const act = (t, m, data) => `<button class="prow2 pick" ${data}><span class="g"><span class="t">${t}</span>${m ? `<span class="meta">${m}</span>` : ''}</span>${ICON.right}</button>`;
export const moreSheet = () => plateBody('progmore', 'Your data', `<div class="plrows">${act('Back up progress', 'Copy as JSON', 'data-act="sheet" data-v="export"')}${act('Restore', 'Adds to what is here, deletes nothing', 'data-act="sheet" data-v="import"')}${act('Export all statistics', 'Every attempt and setting as JSON', 'data-act="export-stats"')}${act('Answers and rounds', 'First try, notes, weak points, the last rounds', 'data-act="sheet" data-v="progans"')}</div>
  <p class="meta tnote">Time counts only when you are active: keys or taps in any mode. A pause over 1 min between them, or the app in the background, is not counted. Piano = time between keys of the real piano; app only = the rest (taps, on-screen keys, reading). Time from before the two were measured apart counts as piano. Each day is by this device's clock. ~ = estimated from saved answers and tries.</p>`);

const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
const roundRow = (r) => `<div class="prow2"><span class="g"><span class="t">${KIND_LABEL[r.kind] || r.kind}</span><span class="meta">${when(r.t) + (r.ni !== undefined && r.ni < r.n ? ` · ${r.n - r.ni} not on your own` : '')}</span></span><span class="meta num">${r.ni !== undefined ? pct(r.oki, r.ni) : pct(r.ok, r.n)}</span><span class="meta num" style="width:48px;text-align:right">${r.med ? fmt(r.med) : '—'}</span></div>`;

// The older numbers (answers of the drills, notes, what is weak, the last rounds): d = the stored data
export function answersSheet(d, cfg) {
  const now = Date.now();
  const wk = d.rounds.filter((r) => now - r.t < 7 * 86400000);
  // First try on your own: only answers that were not a retry, a repeat of the task before, hinted or a teaching repeat (log dep)
  const wlog = (d.log || []).filter((a) => now - a.t < 7 * 86400000 && a.mode !== 'feel' && a.kind !== 'drill'), ind = wlog.filter((a) => !(a.dep && a.dep.length));
  const acc = ind.filter((a) => a.first).length, tot = ind.length;
  // the same answers as the first-try KPI: By feel rounds (0.9 s at a fast beat) are not mixed into this median (0.23.1)
  const med = E.median(wk.filter((r) => r.med && r.kind !== 'feel').map((r) => r.med));
  const other = !tot && (wk.length || (d.log || []).some((a) => now - a.t < 7 * 86400000)); // only By feel or drills this week
  const empty = !d.rounds.length;
  const last = d.rounds.filter((r) => (r.ni ?? r.n) > 0).slice(-8), rOk = (r) => (r.ni !== undefined ? r.oki : r.ok), rN = (r) => (r.ni !== undefined ? r.ni : r.n);
  const pts = last.map((r, i) => `${last.length < 2 ? 150 : 4 + (i * 288) / (last.length - 1)},${52 - (rOk(r) / rN(r)) * 46}`);
  const colr = ['var(--key)', 'var(--neg)', 'var(--acc)', 'var(--pos)'];
  const heat = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((pc) => `<div style="background:${colr[E.mastery(d.items['note:' + pc])]}">${E.SHARP[pc]}</div>`).join('');
  const kinds = [['note', 'Notes'], ['interval', 'Intervals'], ['chord', 'Chords']].map(([k, l]) => {
    const all = E.poolFor(k, { ...cfg, notes: { keys: 'All' }, intervals: { max: 12, dir: 'Both' }, chords: { major: true, minor: true, dom7: !!cfg.chords.dom7 } });
    return `<div class="prow2"><span class="g"><span class="t">${l}</span></span><span class="meta num">${all.filter((x) => E.mastery(d.items[x]) === 3).length} of ${all.length} solid</span></div>`;
  }).join('');
  // Weak points: only items that are weak on their own answers (under 90 % first try, none yet, or slow)
  const weak = E.weakest(d.items, 40).filter((k) => isWeak(d.items[k])).slice(0, 6);
  return plateBody('progans', 'Answers and rounds', `
  ${sec('First try on your own · 7 days')}<div class="hero num" id="indAcc">${pct(acc, tot)}</div><p class="meta">${tot ? `${acc} of ${tot} tasks` + (wlog.length > tot ? ` · ${wlog.length - tot} retries, repeats and hinted tasks not counted` : '') : other ? 'Counts Notes, Read notes, Intervals and Chords tasks: none this week. By feel and the drills show in their own results.' : 'Play a round to see it.'}</p><svg class="spark" viewBox="0 0 300 56">${last.length ? `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--acc)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>` : ''}</svg>
  ${sec('Median time · 7 days')}<p class="meta tnote">${empty ? 'Play a round to see it.' : med ? `${fmt(med)} per answer, the tasks of the number above` : 'No task rounds this week'}</p>
  ${sec('Rounds')}<p class="meta tnote">${d.rounds.length} in all, ${wk.length} this week</p>
  ${sec('Notes · mastery')}${empty && !Object.keys(d.items).length ? '<p class="meta tnote">Notes appear here after your first round.</p>' : `<div class="heat">${heat}</div><p class="meta heatkey">Grey new · red weak · amber learning · green solid</p>`}
  ${sec('Coverage')}<div class="plrows">${kinds}</div>
  ${sec('Weak points')}<div class="plrows">${weak.length ? weak.map((k) => { const s = d.items[k], i = s.ind || { n: 0, first: 0 }; return `<div class="prow2"><span class="g"><span class="t">${esc(E.itemLabel(k, cfg.blackNames))}</span><span class="meta">${i.n ? `${i.first} of ${i.n} first try on your own` : 'no answer on your own yet'}</span></span><span class="meta num">${pct(i.first, i.n)} · ${s.avg ? fmt(s.avg) : '—'}</span></div>`; }).join('') : '<p class="meta tnote">Nothing weak yet.</p>'}</div>
  ${sec('History')}<div class="plrows">${empty ? '<p class="meta tnote">No rounds yet.</p>' : d.rounds.slice(-10).reverse().map(roundRow).join('')}</div>`);
}

// A weak item: under 90 % first try on your own, none yet, or slow (until 0.22.5 every item not solid yet was listed, so a
// beginner saw six "weak points" at 100 %, 1 of 1 first try)
export function isWeak(s) { const a = E.indAcc(s); return a === null || a < 0.9 || s.avg > 2500; }

/* ---------- History: the lessons and the practice outside them, day by day ---------- */
const hrow = (r) => (r.plain
  ? `<div class="hrow"><span class="g"><span class="t">${esc(r.t)}</span><span class="meta">${esc(r.m)}</span></span></div>`
  : `<button class="hrow" data-act="${r.old ? 'hist-old' : 'hist-ses'}" data-v="${r.i}"><span class="g"><span class="t">${esc(r.t)}${r.old ? '<span class="tag oldc">Old course</span>' : ''}</span><span class="meta">${esc(r.m)}</span></span>${ICON.right}</button>`);
// x = { days: histInfo().days, mins: { 'Mon, Dec 28': ms } }
export function vHistory(S, x) {
  const body = x.days.length ? x.days.map((d) => `${sec(esc(d.day), x.mins[bare(d.day)] ? `<span class="meta num">${dur(x.mins[bare(d.day)])}</span>` : '')}<div class="plrows">${d.rows.map(hrow).join('')}</div>`).join('') : '<p class="meta tnote">No lessons yet.</p>';
  return `<div class="top"><button class="ib" data-go="progress" aria-label="Back to Progress">${ICON.back}</button><h1>History</h1></div><div class="scroll one">${body}<p class="meta tnote">Lessons of the old 24-lesson course stay here as they were. Their pass marks do not decide any skill: the map uses your tries.</p></div>`;
}

/* ---------- Skill map: a track at a time ---------- */
const ST_NAME = { r: 'Stays', p: 'Known', i: 'Started', n: 'Ready', w: 'Waits' };
const LEVEL = { r: 100, p: 66, i: 33, n: 0 };
const skill = (s) => `<button class="srow2${s.code === 'w' ? ' lockd' : ''}" data-act="skill" data-v="${esc(s.id)}"><span class="g"><span class="t">${esc(s.title)}${s.today ? '<span class="today-dot"></span>' : ''}</span><span class="meta"><span class="sc ${s.code}">${ST_NAME[s.code]}</span>${s.x ? '. ' + esc(s.x) : ''}</span></span>${s.code === 'w' ? ICON.lock : `<span class="mtr" aria-hidden="true"><i style="width:${LEVEL[s.code] || 0}%"></i></span>`}</button>`;
// M = mapInfo(); tab = the track shown (S.skTab)
export function vSkills(S, M) {
  const cur = M.tracks.some((t) => t.id === S.skTab) ? S.skTab : M.tracks[0].id;
  const tabs = `<div class="seg sktabs" role="group" aria-label="Track">${M.tracks.map((t) => `<button aria-pressed="${t.id === cur}" data-act="sktab" data-v="${esc(t.id)}">${esc(t.title)}</button>`).join('')}</div>`;
  const tracks = M.tracks.map((t) => `<div class="blk" id="tr-${t.id}"${t.id === cur ? '' : ' hidden'}><p class="cap">${esc(t.title)} · step ${t.cur} of 5</p>${t.steps.map((st) => `<p class="stp">Step ${st.step} · ${esc(st.title)}</p>${st.skills.map(skill).join('')}`).join('')}${t.hidden ? `<p class="meta tnote">${t.hidden} more on other steps</p>` : ''}</div>`).join('');
  return `<div class="top"><button class="ib" data-go="progress" aria-label="Back to Progress">${ICON.back}</button><h1>Skill map</h1><button class="btn ghost" data-act="map-all">${M.all ? 'Near steps' : 'All steps'}</button></div>${tabs}
    <div class="scroll one"><p class="meta tnote">A skill is known when a round without help goes well. It stays when you still know it a day later and 4 days later. Steps do not lock each other: each skill waits only for what it needs.</p><div class="mapgrid">${tracks}</div></div>`;
}
