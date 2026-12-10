// Full-screen update state: black screen, the copper lion with a wave round its mane, and a status line.
// Pattern from Imparior packages/ui/update-screen.ts (brain modules/INDEX.md "Update screen with the lion"; Viktor picked "Mane wave", 2026-11-05).
// Piano has no wave stage file, so the wave is rebuilt here: strands move out 34 units, tilt 14 deg, grow 1.08, phase by angle, 1.6 s round.
import { LION, LION_VIEWBOX, LION_COLOR } from './lion.js';

const ID = 'upd-screen';
const WAVE_MS = 1600, MIN_MS = 1200;
const CX = 628, CY = 584;
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function lionSvg() {
  const paths = LION.map(([k, , , d], i) => `<path data-k="${k}" data-i="${i}" d="${d}" fill="${LION_COLOR}" fill-rule="evenodd"/>`).join('');
  return `<svg viewBox="${LION_VIEWBOX}" aria-hidden="true">${paths}</svg>`;
}

/** wave round the mane: every strand runs the same move, shifted by its angle round the face (the face stays) */
function startWave(root) {
  const anims = [];
  root.querySelectorAll('path[data-k="mane"]').forEach((p) => {
    const [, cx, cy] = LION[+p.dataset.i];
    const ang = Math.atan2(cy - CY, cx - CX);
    const len = Math.hypot(cx - CX, cy - CY) || 1;
    const ux = ((cx - CX) / len) * 34, uy = ((cy - CY) / len) * 34;
    const phase = (ang + Math.PI) / (2 * Math.PI);
    const out = `translate(${ux.toFixed(1)}px,${uy.toFixed(1)}px) rotate(14deg) scale(1.08)`;
    anims.push(p.animate(
      [{ transform: 'none' }, { transform: out, offset: 0.4 }, { transform: 'none' }],
      { duration: WAVE_MS, delay: -phase * WAVE_MS, iterations: Infinity, easing: 'ease-in-out' },
    ));
  });
  return anims;
}

let host = null, anims = [], shownAt = 0, waveAt = 0, hideTm = 0;

/** show the screen with a first line (and an optional second); `still` = no wave (a result, not work in progress) */
export function show(line1, line2 = '', opts = {}) {
  clearTimeout(hideTm);
  if (!host) {
    host = document.createElement('div');
    host.id = ID;
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    host.innerHTML = `<div class="upd-mark">${lionSvg()}</div><div class="upd-w1"></div><div class="upd-w2"></div>`;
    for (const t of ['pointerdown', 'pointerup', 'click', 'contextmenu', 'wheel', 'touchmove']) host.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
    document.activeElement?.blur?.();
    document.body.appendChild(host);
    shownAt = performance.now();
    if (!calm()) host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
  }
  host.classList.remove('out');
  set(line1, line2);
  if (opts.still) stopWave();
  else if (!anims.length && !calm()) { anims = startWave(host); waveAt = performance.now(); }
}

/** change the words */
export function set(line1, line2 = '') {
  if (!host) return;
  host.querySelector('.upd-w1').textContent = line1;
  host.querySelector('.upd-w2').textContent = line2;
}

function stopWave() { anims.forEach((a) => a.cancel()); anims = []; }

export const isOn = () => !!host;

/** resolves when a reload may happen under the screen: at least MIN_MS after it came, and where a wave round ends */
export function readyToReload() {
  if (!host || document.visibilityState === 'hidden') return Promise.resolve();
  const now = performance.now();
  let t = Math.max(now, shownAt + MIN_MS);
  if (anims.length) t = waveAt + Math.max(1, Math.ceil((t - waveAt) / WAVE_MS)) * WAVE_MS;
  return new Promise((ok) => setTimeout(ok, t - now));
}

/** take it away with a short fade */
export function hide() {
  clearTimeout(hideTm);
  const h = host;
  if (!h) return;
  host = null;
  const end = () => { anims.forEach((a) => a.cancel()); anims = []; h.remove(); };
  if (calm()) return end();
  h.style.pointerEvents = 'none';
  h.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'forwards' }).onfinish = end;
}

/** show a result with the lion at rest, then fade after `ms` */
export function result(line1, line2 = '', ms = 1800) {
  show(line1, line2, { still: true });
  clearTimeout(hideTm);
  hideTm = setTimeout(hide, ms);
}
