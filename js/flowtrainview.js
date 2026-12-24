// The Transition Trainer screen (Flow stage F8). Pure string builders, no DOM. t = trainModel (js/app/flowtrain.js):
//   list  { spot: null, hands, list (null = being read) | { weak, done }, all, pick (bar index), pickOk, result, from, to }
//   one   { spot, hands, bars, step, k, click, rec, ready, msg (engine judgeTry), range: { from, to, win }, beats, lead,
//           bpm, listening, running, result }
//   trainTitle, trainMeta, trainList, trainHead (steps and dots above the staff), trainLine (the words under it), trainCard (what is
//   suggested next), trainDock (the buttons)
import * as E from './engine/index.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HAND = { R: 'right hand', L: 'left hand', B: 'both hands' };
const sec = (ms) => (Math.max(100, ms) / 1000).toFixed(1) + ' s';
const act = (v, t, cls = 'btn', extra = '') => `<button class="${cls}" data-act="flow" data-v="tr:${esc(v)}"${extra}>${t}</button>`;
const nBeats = (n) => (n === 1 ? '1 beat' : n + ' beats');

// "Bar 16 → 17", or "Bar 17, beat 2" for a move inside a bar
export function spotName(bars, s) {
  if (s.line) return `Bar ${s.fromBar + 1} → ${s.bar + 1}`;
  const B = bars[s.bar], at = (s.at - B.t) / E.beatLen(B), n = Math.floor(at + 1e-3) + 1, rest = at - (n - 1);
  return `Bar ${s.bar + 1}, ` + (rest < 0.05 ? 'beat ' + n : Math.abs(rest - 0.5) < 0.05 ? 'the “and” after beat ' + n : 'after beat ' + n);
}

export const trainTitle = (t) => (t.spot ? spotName(t.bars, t.spot) : 'Transitions');
export const trainMeta = (t) => HAND[t.hands];

/* ---------- the list ---------- */
const ctxText = (rec) => (rec && rec.ctx && rec.ctx.length ? `In the piece: ${rec.ctx.filter(Boolean).length} of ${rec.ctx.length} without a pause` : '');
const stepText = (rec) => (rec ? `Step ${rec.step} of ${E.TRAIN.steps.length}` : '');

function item(t, w) {
  const found = w.of ? `Pause of about ${sec(w.pause)}, in ${w.halts} of your last ${w.of} tries` : ctxText(w.rec) || 'Not played inside the piece yet';
  const more = [w.of ? ctxText(w.rec) : '', stepText(w.rec), w.passed ? '' : 'The notes of these bars are still new'].filter(Boolean).join(' · ');
  return `<button class="fltri" data-act="flow" data-v="tr:open:${esc(w.id)}"><span><b>${esc(spotName(t.bars, w.spot))}</b><small>${esc(found)}</small>${more ? `<small>${esc(more)}</small>` : ''}</span><span class="go">Practice</span></button>`;
}

const SHOW = 5;
export function trainList(t) {
  const L = t.list, pick = `<h3>Any two bars</h3><div class="fltrpick">${act('pick:-1', '−', 'btn sq', ' aria-label="Bar before"')}<b class="num">Bar ${t.pick} → ${t.pick + 1}</b>${act('pick:1', '+', 'btn sq', ' aria-label="Next bar"')}${act('picked', 'Practice', 'btn', t.pickOk ? '' : ' disabled')}</div>`;
  if (!L) return `<h2>Weak connections</h2><p class="meta">Reading your earlier tries…</p>${pick}`;
  const weak = t.all ? L.weak : L.weak.slice(0, SHOW);
  const rows = weak.length ? weak.map((w) => item(t, w)).join('') : '<p class="meta">No connection keeps stopping you with these hands. A few Flow passes tell more; you can also pick one below.</p>';
  const more = L.weak.length > SHOW ? act('all', t.all ? 'Show fewer' : `Show all ${L.weak.length}`, 'btn ghost') : '';
  const done = L.done.length ? `<h3>Worked on</h3>${L.done.map((w) => item(t, w)).join('')}` : '';
  return `<h2>Weak connections</h2>${rows}${more}${done}${pick}`;
}

/* ---------- one connection ---------- */
// what is played, in words
function partText(t) {
  const { k, spot, range } = t;
  if (k === 'longer') return `Bars ${range.from + 1} and ${range.to} whole`;
  if (k === 'piece') return `Bars ${range.from + 1}–${range.to}`;
  if (spot.line && spot.prev < spot.at - t.beats * E.beatLen(t.bars[spot.fromBar]) - 1e-6) return `From the last note of bar ${spot.fromBar + 1}, first ${nBeats(t.beats)} of bar ${spot.bar + 1}`;
  if (t.lead) return `From bar ${range.from + 1}, to ${nBeats(t.beats)} after the connection`;
  return spot.line ? `Last ${nBeats(t.beats)} of bar ${spot.fromBar + 1}, first ${nBeats(t.beats)} of bar ${spot.bar + 1}` : `${nBeats(t.beats)} before and after, in bar ${spot.bar + 1}`;
}

export function trainHead(t) {
  const steps = E.TRAIN.steps.map((s, i) => act('step:' + (i + 1), '<i></i>', i + 1 < t.step ? 'd' : i + 1 === t.step ? 'on' : '', ` aria-label="Step ${i + 1}: ${s.name}"${i + 1 === t.step ? ' aria-current="step"' : ''}`)).join('');
  const w = t.rec.w || [], dots = [0, 1, 2].map((i) => { const v = w.slice(-3)[i]; return `<i class="${v === 1 ? 'g' : v === 0 ? 'b' : ''}"></i>`; }).join('');
  const got = w.slice(-3).filter((v) => v === 1).length;
  return `<div class="fltrsteps">${steps}</div><div class="fltrn"><span><b>${t.step}. ${E.stepOf(t.step).name}</b><span class="meta">${esc(partText(t))}</span></span>${t.k === 'listen' ? '' : `<span class="dots" role="img" aria-label="Last tries: ${got} of 3 good">${dots}</span>`}</div>`;
}

function told(t) {
  const j = t.msg, s = t.spot, where = s.line ? `before bar ${s.bar + 1}` : 'before that note';
  if (!j) return '';
  const halted = j.kind === 'pause' || j.kind === 'stop';
  if (j.why === 'notes') return '<b class="hi">A note was missed or wrong.</b> ';
  if (j.why === 'unmeasured') return '<b class="hi">Not measured</b> (the letters were shown). ';
  if (halted) return `<b class="hi">A pause of ${sec(j.ex)}</b> ${where}${j.why ? '.' : ': fine for now.'} `;
  if (j.why === 'pause') return '<b class="hi">The connection was smooth</b>, but there was a pause elsewhere. ';
  return j.good == null ? '' : '<b class="hi">Smooth.</b> ';
}

const HOW = {
  listen: 'Press Listen, then play it.',
  free: 'Play it slowly: only the notes count. Start again to repeat.',
  nopause: 'Any speed, with no stop at the connection.',
  pulse: 'Press Start: a slow click. Play only the bright notes.',
  metro: 'Press Start and play on the click.',
  longer: 'The whole bars, with no stop at the connection.',
  piece: 'A longer part, with no stop at the connection.',
};

export function trainLine(m) {
  const t = m.tr;
  if (!t.spot) return 'Found in your own playing. You do not have to do them all.';
  if (t.listening) return '<b class="hi">Listen.</b> The written notes, slowly.';
  if (m.run) return m.run.waiting ? '<b class="hi">The piano is clicking.</b> Come in on any click.' : m.run.cin ? '<b class="hi">Count-in.</b> Come in on the next ONE.' : told(t) + 'The click goes on: play it again when it comes round.';
  if (m.note) return esc(m.note);
  return told(t) + (t.msg && !t.click ? 'Start again to repeat.' : HOW[t.k]);
}

export function trainCard(m) {
  const t = m.tr;
  if (!t.spot || !t.ready) return '';
  const last = t.step >= E.TRAIN.steps.length;
  const title = t.k === 'listen' ? 'Heard it?' : t.k === 'free' ? 'Three times with the right notes' : t.k === 'piece' ? 'It holds inside the piece' : 'Three in a row without a pause';
  const tip = last ? 'Come back another day to keep it, or stay here.' : `Next: ${E.stepOf(t.step + 1).name.toLowerCase()}. Or stay here.`;
  const faster = t.k === 'metro' ? act('raise', `+${E.TRAIN.raise} bpm`) : '';
  return `<div class="blk flcard fltrcard"><div><div class="h2">${title}</div><div class="meta">${esc(tip)}</div></div><span class="btns">${faster}${act('next', last ? 'Done' : 'Next step', 'btn pri')}</span></div>`;
}

/* ---------- the dock ---------- */
export function trainDock(setup) {
  return `${act('list', 'List', 'btn', ' id="trList"')}${act('ctx', 'Context', 'btn', ' id="trCtx"')}${act('lead', 'Lead-in', 'btn', ' id="trLead"')}${act('listen', 'Listen', 'btn', ' id="trListen"')}${act('skip', 'Skip step', 'btn', ' id="trSkip"')}${setup}<span class="sp"></span><button class="btn" data-act="flow" data-v="trback" id="trBack" hidden>Back</button><span class="fltrbpm" id="trBpm" hidden>${act('bpm:-4', '−', 'btn sq', ' aria-label="Slower click"')}<b class="num" id="trBpmN"></b>${act('bpm:4', '+', 'btn sq', ' aria-label="Faster click"')}</span><button class="btn pri" data-act="flow" data-v="go" id="runBtn">Start</button>`;
}
