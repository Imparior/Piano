// Full-screen update state: black screen, the copper lion with a wave round its mane, and a status line.
// Pattern from Imparior packages/ui/update-screen.ts (brain modules/INDEX.md "Update screen with the lion"; Viktor picked "Mane wave", 2026-11-05).
// The lion and wave are a port of the original (js/lionstage.js).
import { lionSvg, maneWave, stageCss, S, SNAP, WAVE_MS } from './lionstage.js';

const ID = 'upd-screen';
const MIN_MS = 1200, WAVE_AT = 380;
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

let host = null, anims = [], shownAt = 0, waveAt = 0, hideTm = 0;

/** show the screen with a first line (and an optional second); `still` = no wave (a result, not work in progress) */
export function show(line1, line2 = '', opts = {}) {
  clearTimeout(hideTm);
  if (!host) {
    host = document.createElement('div');
    host.id = ID;
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    host.innerHTML = `<style>${stageCss('#' + ID)}</style><div class="imp-l-mark">${lionSvg()}</div><div class="imp-u-words"><div class="imp-u-w1"></div><div class="imp-u-w2"></div></div>`;
    for (const t of ['pointerdown', 'pointerup', 'click', 'contextmenu', 'wheel', 'touchmove']) host.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
    document.activeElement?.blur?.();
    document.body.appendChild(host);
    shownAt = performance.now();
    const mark = host.querySelector('.imp-l-mark');
    if (calm()) mark.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'both' });
    else {
      host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
      mark.animate([{ opacity: 0, transform: S(0.9) }, { opacity: 1, transform: S(1) }], { duration: 300, delay: 80, easing: SNAP, fill: 'both' });
    }
  }
  host.classList.remove('out');
  set(line1, line2);
  if (opts.still) stopWave();
  else if (!anims.length && !calm()) { const h = host; setTimeout(() => { if (host === h && !anims.length) { anims = maneWave(h); waveAt = performance.now(); } }, Math.max(0, WAVE_AT - (performance.now() - shownAt))); }
}

/** change the words */
export function set(line1, line2 = '') {
  if (!host) return;
  host.querySelector('.imp-u-w1').textContent = line1;
  host.querySelector('.imp-u-w2').textContent = line2;
}

function stopWave() { anims.forEach((a) => a.cancel()); anims = []; }

export const isOn = () => !!host;

/** resolves when a reload may happen under the screen: at least MIN_MS after it came, and where a wave round ends */
export function readyToReload() {
  if (!host || document.visibilityState === 'hidden') return Promise.resolve();
  const now = performance.now();
  let t = Math.max(now, shownAt + MIN_MS);
  const start = anims.length ? waveAt : shownAt + WAVE_AT; // the wave starts WAVE_AT after the screen
  if (!calm()) t = start + Math.max(1, Math.ceil((t - start) / WAVE_MS)) * WAVE_MS;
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
