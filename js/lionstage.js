// The lion on black and the "Mane wave" (Viktor 2026-11-05, "В хочу"). A port of Imparior packages/ui/brand/lion-stage.ts
// (brain modules/code/imparior/packages/ui/brand/lion-stage.ts): same numbers and keyframes, without the launch-only parts (mini lion, glints, shine).
import { LION } from './lion.js';

export const CX = 627, CY = 680;
export const SNAP = 'cubic-bezier(.3,1.35,.45,1)';
export const T = (x = 0, y = 0, r = 0, s = 1) => `translate(${x}px,${y}px) rotate(${r}deg) scale(${s})`;
export const S = (s) => `scale(${s})`;

/** the stage's rules under `sel`: the mark is min(100vw, 62vh, 520 px), in the middle, the two words lines under it */
export const stageCss = (sel) => `${sel} .imp-l-mark{position:absolute;left:50%;top:50%;width:var(--m);height:var(--m);margin:calc(var(--m) / -2) 0 0 calc(var(--m) / -2);pointer-events:none;transform-origin:50% 50%}`
  + `${sel}{--m:min(100vw,62vh,520px)}${sel} svg{display:block;width:100%;height:100%;overflow:visible}`
  + `${sel} .p{transform-box:fill-box;transform-origin:center}${sel} .all{transform-origin:627px 622px}`
  + `${sel} .imp-u-words{position:absolute;left:0;right:0;top:calc(50% + var(--m) * .34);display:flex;flex-direction:column;align-items:center;gap:calc(var(--m) * .022);padding:0 12px;text-align:center;pointer-events:none}`
  + `${sel} .imp-u-w1{color:#E9D6CC;font:600 max(15px,calc(var(--m) * .05))/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.02em}`
  + `${sel} .imp-u-w2{color:#9A8C84;font:500 max(12px,calc(var(--m) * .034))/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;min-height:1.3em}`;

export function lionSvg() {
  const lion = LION.map(([k, , , d]) => `<path class="p ${k}" d="${d}"/>`).join('');
  return `<svg viewBox="-365 -370 1984 1984" aria-hidden="true"><g class="all"><g class="lion" fill="#C38C76" fill-rule="evenodd">${lion}</g></g></svg>`;
}

export const WAVE_MS = 1600;
export const WAVE_LIFT = 34, WAVE_TURN = 14, WAVE_GROW = 1.08;

/** one strand's keyframes: still until its turn comes round (by its angle from the top, clockwise), then out and back in 20% of the round */
export function waveFrames(x, y) {
  const ang = (Math.atan2(y - CY, x - CX) / (2 * Math.PI) + 1.25) % 1, vx = x - CX, vy = y - CY, d = Math.hypot(vx, vy) || 1;
  const up = T(vx / d * WAVE_LIFT, vy / d * WAVE_LIFT, WAVE_TURN, WAVE_GROW);
  const o1 = ang * 0.8, o2 = o1 + 0.1, o3 = o1 + 0.2;
  const kf = [{ offset: 0, transform: T() }, { offset: o1, transform: T(), easing: 'ease-out' }, { offset: o2, transform: up, easing: 'ease-in-out' }, { offset: Math.min(o3, 1), transform: T() }];
  if (o3 < 1) kf.push({ offset: 1, transform: T() });
  return kf;
}

/** the wave round the mane in `root` (the face stays, the whole lion breathes 1.02), endless. At the start of a round every strand is at rest. */
export function maneWave(root, at = 0) {
  const out = [];
  const paths = root.querySelectorAll('.lion .p');
  const opt = { duration: WAVE_MS, iterations: Infinity, easing: 'linear', fill: 'none' };
  LION.forEach(([k, x, y], i) => { if (k === 'mane' && paths[i]) out.push(paths[i].animate(waveFrames(x, y), opt)); });
  const all = root.querySelector('.all');
  if (all) out.push(all.animate([{ transform: S(1) }, { transform: S(1.02) }, { transform: S(1) }], { ...opt, easing: 'ease-in-out' }));
  const t = ((at % WAVE_MS) + WAVE_MS) % WAVE_MS;
  for (const a of out) a.currentTime = t;
  return out;
}
