// Check of 2026-12-31 (looks.md 1, 2, 3, 6-8, 9a): letters have room of their own, a wrong key covers no note to come and
// moves nothing, and a range of more than one line shows the line he plays and the next one on the open Fold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { NUVOLE } from '../js/songs/nuvole.js';
import { bars } from '../js/engine/song.js';
import { songLabel } from '../js/engine/accomp.js';
import { songStaff } from '../js/staffview.js';
import { phraseStaff } from '../js/drillviews.js';

const FOLD = { widthPx: 808, fitH: 502 }, PHONE = { widthPx: 336, fitH: 528 }, IPAD = { widthPx: 1100, fitH: 618 };
const lay = (song, from, to, x = {}) => songStaff({ song, bars: bars(song), label: (m) => songLabel(song, m), from: from - 1, to, hands: 'B', rows: 2, names: false, fingers: true, guides: true, eye: true, show: 'all', mode: 'learn', ...FOLD, ...x });
const LETW = { A: 0.69, B: 0.62, C: 0.71, D: 0.69, E: 0.57, F: 0.55, G: 0.72 };
// what is drawn on each staff: letters, heads and signs as boxes (units)
function boxes(html) {
  const lf = +html.match(/--lf:([\d.]+)px/)[1], [notes, eye] = html.split('<g class="eyl"');
  const parts = (s) => s.split('<g transform="translate(0 ').slice(1);
  const N = parts(notes), L = parts(eye);
  return N.map((n, i) => ({
    heads: [...n.matchAll(/<path class="nh[^"]*" transform="translate\(([-\d.]+),([-\d.]+)\)/g)].map((m) => ({ x0: +m[1], x1: +m[1] + 11.8, y: +m[2], h: 4 })).concat([...n.matchAll(/<ellipse class="nh o[^"]*" cx="([-\d.]+)" cy="([-\d.]+)"/g)].map((m) => ({ x0: +m[1] - 5.5, x1: +m[1] + 5.5, y: +m[2], h: 4 }))),
    signs: [...n.matchAll(/<path class="acc na" transform="translate\(([-\d.]+),([-\d.]+)\)/g)].map((m) => ({ x0: +m[1], x1: +m[1] + 9, y: +m[2], h: 12 })),
    letters: [...L[i].matchAll(/<text class="eyt( lf)?[^"]*" data-n="([A-G])([♭♯]?)" x="([-\d.]+)" y="([-\d.]+)"/g)].map((m) => { const w = (LETW[m[2]] + (m[3] ? 0.47 : 0)) * lf, x = +m[4]; return { n: m[2] + m[3], x0: m[1] ? x - w : x, x1: m[1] ? x : x + w, y: +m[5] - lf * 0.36, h: lf * 0.3 }; }),
  }));
}
const hit = (a, b) => a.x0 < b.x1 - 0.6 && b.x0 < a.x1 - 0.6 && Math.abs(a.y - b.y) < a.h + b.h - 1;

for (const [name, song, from, to] of [['Shchedryk 57-60', SHCHEDRYK, 57, 60], ['Shchedryk 1-69', SHCHEDRYK, 1, 69], ['Nuvole 1-102', NUVOLE, 1, 102]]) for (const [dev, size] of [['Fold', FOLD], ['phone', PHONE], ['iPad', IPAD]]) {
  test(`letters: none lies under a note or a sign: ${name}, ${dev}`, () => {
    const bad = [];
    for (const q of lay(song, from, to, size).systems) for (const b of boxes(q.html)) for (const l of b.letters) for (const o of [...b.heads, ...b.signs]) if (hit(l, o)) bad.push(`bars ${q.first + 1}-${q.last + 1} ${l.n} at ${l.x0.toFixed(0)}`);
    assert.deepEqual(bad.slice(0, 5), []);
  });
}

test('letters: the two of a third do not touch, however small the notes', () => {
  const lane = { blocks: [{ i: 0, t: 36, d: 1 }], counts: [] };
  for (const o of [{ fitH: 442, ribbon: [], arcs: [{ from: 40, to: 41, s: 'ok' }] }, { widthPx: 336, fitH: 400, ribbon: [], arcs: [{ from: 40, to: 41, s: 'ok' }] }, { lane }, {}]) for (const q of lay(SHCHEDRYK, 13, 20, o).systems) {
    const lf = +q.html.match(/--lf:([\d.]+)px/)[1];
    for (const { letters } of boxes(q.html)) letters.forEach((a, i) => letters.slice(i + 1).forEach((b) => { if (a.x0 < b.x1 - 0.6 && b.x0 < a.x1 - 0.6 && a.y !== b.y) assert.ok(Math.abs(a.y - b.y) >= lf * 0.73, `bars ${q.from + 1}: ${Math.abs(a.y - b.y)} of ${lf * 0.73}`); }));
  }
});

test('letters: one look at every size, beside the note', () => {
  for (const size of [FOLD, PHONE, IPAD]) for (const to of [58, 60, 64]) assert.ok(!/class="eyt in/.test(lay(SHCHEDRYK, 57, to, size).systems[0].html));
});

test('a wrong key: on what he has played, never on the next note, never past the end; the staff stays', () => {
  const bs = bars(SHCHEDRYK), t0 = bs[56].t, last = SHCHEDRYK.notes.filter((n) => n.h === 'R' && n.t < bs[60].t - 1e-6).at(-1).t;
  const plain = lay(SHCHEDRYK, 57, 60).systems[0];
  for (const t of [t0, t0 + 0.5, t0 + 1, last]) for (let m = 58; m <= 82; m++) {
    const q = lay(SHCHEDRYK, 57, 60, { curT: t, wrong: { m, h: 'R', t } }).systems[0], g = q.html.match(/<g class="wrg">.*?<\/g>/)[0];
    assert.equal(q.html.match(/viewBox="[^"]+"/)[0], plain.html.match(/viewBox="[^"]+"/)[0], 'the staff moved for ' + m);
    const right = Math.max(...[...g.matchAll(/translate\(([-\d.]+),/g)].map((x) => +x[1] + 11.8));
    assert.ok(right <= q.colAt(t).x + 11 + 6.1, `key ${m} at beat ${t}: reaches ${right}, its note stands at ${q.colAt(t).x + 11}`);
    assert.ok(right < q.box.w);
  }
});

test('from memory: the staff stands still while the notes come out', () => {
  const ns = SHCHEDRYK.notes.filter((n) => n.t >= 60 && n.t < 72), vb = (show) => lay(SHCHEDRYK, 21, 24, { mode: 'recall', show, fingers: false }).systems.map((q) => q.html.match(/viewBox="[^"]+"/)[0]).join();
  for (const k of [0, 3, 9, ns.length]) assert.equal(vb(new Set(ns.slice(0, k))), vb(new Set()));
});

test('more than one line on the open Fold: the next line is in view (Viktor 2026-12-31)', () => {
  const lane = { blocks: [{ i: 0, t: 36, d: 1 }], counts: [] };
  for (const [a, b] of [[13, 20], [17, 24], [57, 64], [29, 36], [1, 69]]) {
    assert.equal(lay(SHCHEDRYK, a, b).rows, 2, `Learn ${a}-${b}`);
    assert.equal(lay(SHCHEDRYK, a, b, { lane, mode: 'rhythm' }).rows, 2, `Rhythm ${a}-${b}`);
  }
  assert.ok(lay(SHCHEDRYK, 13, 20).scale > 0.95, 'as big as two lines allow');
  assert.equal(lay(SHCHEDRYK, 13, 20, { rows: 1 }).rows, 1, 'with the keyboard on the screen: one line');
});

test('Flow result on a phone: all four bars', () => {
  const r = lay(SHCHEDRYK, 21, 24, { widthPx: 336, fitH: 400, ribbon: [], arcs: [{ from: 65, to: 66, s: 'ok' }], fingers: true });
  assert.equal(r.rows, 2); assert.equal(r.systems.length, 2);
});

test('Phrases: a black key pressed by mistake has its sign', () => {
  const ns = [{ m: 53, name: 'F3' }, { m: 50, name: 'D3' }];
  assert.match(phraseStaff(ns, 0, 61, [], false, 'bass'), /class="acc wr"[^>]*>♯</);
  assert.match(phraseStaff(ns, 0, 54, [], false, 'bass'), /class="acc wr"[^>]*>♯</);
  assert.ok(!/acc wr/.test(phraseStaff(ns, 0, 52, [], false, 'bass')));
});
