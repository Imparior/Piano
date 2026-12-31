// What the Songs screen shows (songsview.js), from the songs and their history: the list, the picked song, its ⋯ sheet.
import * as E from '../engine/index.js';
import * as SV from '../songview.js';
import { openCuts } from '../barmap.js';
import { S, findSong, realSongs } from './store.js';
import { mainPiece, tzNow } from './today.js';
import { PV, finH, scored } from './songcore.js';
import { facetsOf, songWords } from './songpaint.js';
import { gdBarInfo, gdLive, gdNextLine } from './guided.js';
import { lhBase, patStates, songLhLine } from './accomp.js';
import { songPerfLine } from './songact.js';
import { takesOf } from './takes.js';

const short = (t) => String(t || '').split(' (')[0].split(',')[0];
const alias = (t) => { const m = /\((.+)\)/.exec(String(t || '')); return m ? m[1] : ''; };
const HANDS = [['B', 'Both'], ['R', 'Right'], ['L', 'Left']];

const pickId = (list) => {
  const ok = (id) => list.some((s) => s.id === id);
  if (S.sgSel && ok(S.sgSel)) return S.sgSel;
  const main = mainPiece();
  return main && ok(main.id) ? main.id : (list[0] || {}).id;
};

// The changed fingers of a song (n.pf): where, what, the written one
export function fingerRows(s) {
  const bs = E.bars(s), of = (n) => Math.max(0, bs.findIndex((b) => n.t >= b.t - 1e-6 && n.t < b.t + b.len - 1e-6));
  return s.notes.filter((n) => n.pf).map((n) => { const bar = of(n); return { bar, hands: n.h, title: `Bar ${bar + 1}, ${n.h === 'R' ? 'right' : 'left'} hand: ${E.songLabel(s, n.m)}`, sub: `Finger ${n.pf}, written ${n.f || 'none'}` }; });
}

// The next step the piece engine offers, as the data of its button (songact 'go')
function nextOf(s) {
  const nx = E.nextStep(s, PV(s), Date.now(), { tzMin: tzNow() });
  if (!nx) return null;
  const w = SV.stepWords(nx);
  return { title: w.title, why: nx.why, data: { id: s.id, mode: nx.mode, from: nx.from, to: nx.to, hands: nx.hands, ...(nx.tempo ? { tempo: nx.tempo } : {}), ...(nx.kind === 'loop' ? { loop: 1 } : {}) } };
}

function selected(s) {
  const bs = E.bars(s), n = bs.length, fin = finH(s), F = facetsOf(s), W = songWords(s), md = E.stripModel(s, PV(s));
  const has = (h) => md.count[h] && md.count[h].bars > 0;
  const two = fin === 'B' && has('R') && has('L');
  const hands = two && ['R', 'L', 'B'].includes(S.sgHands) ? S.sgHands : fin;
  const cut = openCuts(F, hands);
  const bars = Array.from({ length: n }, (_, b) => { const w = W[hands][b]; return { word: w || 'none', name: w ? E.WORD_NAME[w] : 'no notes for this hand', mark: W.marks[hands][b] || '', cut: cut.has(b) }; });
  const gl = scored(s) && !s.warm, base = s.base || s.id;
  const info = gdBarInfo(s, hands, S.sgBar);
  const lh = songLhLine(s), lb = lhBase(s), pat = lb ? patStates(s).find((x) => x.id === s.pat) : null;
  const nx = nextOf(s), gn = gl ? gdNextLine(s) : null;
  const advice = gl ? (gn ? { title: gn.title, why: gn.why } : { title: 'Nothing due right now', why: 'Play freely, or come back later.' })
    : nx ? { title: nx.title, why: nx.why } : { title: 'Nothing due', why: 'The whole song is learned. Play it in Perform whenever you like.' };
  const summary = [['R', 'Right hand'], ['L', 'Left hand'], ['B', 'Both hands']].filter(([h]) => (h === 'B' ? fin === 'B' : has(h))).map(([h, l]) => {
    const words = md.rows[h].map((c, b) => (c.lv < 0 ? null : W[h][b] || 'not-started'));
    const pats = h === 'B' ? '' : ` (${md.count[h].patterns} ${md.count[h].patterns === 1 ? 'pattern' : 'patterns'} in ${md.count[h].bars} bars)`;
    return `${l}${pats}: ${E.wordSummary(words) || 'not started'}`;
  });
  const sig = s.sigs[0], name = alias(s.title);
  const pr = info && info.d && (info.d.reasons || []).length ? E.practiceRange(info.bar, n) : info && { from: info.bar, to: Math.min(n, info.bar + 1) };
  // Loop bars: the tapped bar with its neighbour, kept inside its phrase (the loop goes back to the phrase)
  const at = info ? info.bar : 0, ph = info && s.phrases.find((p) => p.from <= at && p.to > at);
  const lf = ph ? Math.max(ph.from, Math.min(at - 1, ph.to - 2)) : 0, lt = ph ? Math.min(ph.to, lf + 2) : 0;
  return {
    id: s.id, base, title: short(s.title), n, fin,
    sub: [[name, s.composer].filter(Boolean).join(', '), [s.keyName, sig.num + '/' + sig.den, Math.round(s.bpm) + ' bpm'].filter(Boolean).join(', ')].filter(Boolean).join('. ') + '.',
    main: !!mainPiece() && mainPiece().id === base, gl, live: gdLive(s.id), nx, advice,
    lhNext: lh && lh.next ? lh.next : '', lhLine: lh ? lh.line : '',
    perf: songPerfLine(s).replace(/^Performance: /, '').replace(/^./, (c) => c.toUpperCase()), takes: takesOf(s).length,
    hands, handTabs: two ? HANDS : null, bars, bar: info ? info.bar : null, detail: info && info.d,
    practice: info && info.d ? { id: s.id, mode: 'notes', from: pr.from, to: pr.to, hands } : null,
    loop: info && info.d && ph ? { id: s.id, mode: 'notes', from: lf, to: lt, hands, loop: 1 } : null,
    summary, pattern: pat ? pat.name : '', leftHand: !s.songOnly && !s.warm && !s.scale && s.notes.some((x) => x.h === 'L'),
    fingers: fingerRows(s),
  };
}

export function songsInfo() {
  const list = realSongs().map((s) => findSong(s.id));
  const id = pickId(list);
  if (id !== S.sgSel) { S.sgSel = id; S.sgBar = null; S.sgHands = ''; }
  const main = mainPiece();
  const rows = list.map((s) => {
    const bs = E.bars(s), W = songWords(s)[finH(s)];
    return { id: s.id, title: short(s.title), meta: [s.keyName, bs.length + ' bars'].filter(Boolean).join(', '), main: !!main && main.id === (s.base || s.id), words: bs.map((_, b) => W[b] || 'not-started') };
  });
  const s = list.find((x) => x.id === id);
  return { rows, sel: s ? selected(s) : null };
}

// The picked song as the ⋯ sheets need it
export function songSheetInfo() {
  const s = findSong(S.sgSel);
  return s ? selected(s) : null;
}
