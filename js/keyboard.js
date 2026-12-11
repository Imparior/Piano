// On-screen piano keyboard (SVG). Built once, painted by toggling classes, never re-rendered during a touch.
const W = 24; // white key width in viewBox units
const WHITE = [0, 2, 4, 5, 7, 9, 11];
const isWhite = (m) => WHITE.includes(m % 12);
const SVGNS = 'http://www.w3.org/2000/svg';
const DARK = new Set(['ok', 'bad', 'tgt', 'held']);

// Choose a C-aligned range from the available width. Between 2 and 7 octaves, centred around C4.
export function rangeForWidth(px) {
  const whites = Math.max(14, Math.min(49, Math.floor(px / 28)));
  const oct = Math.max(2, Math.min(7, Math.round(whites / 7)));
  const lo = 60 - 12 * Math.floor((oct - 1) / 2);
  return [lo, lo + oct * 12 - 1];
}

export function buildKeyboard(host, lo, hi, height = 130) {
  const whites = [];
  for (let m = lo; m <= hi; m++) if (isWhite(m)) whites.push(m);
  const ix = new Map(whites.map((m, i) => [m, i]));
  const bh = height * 0.62;
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${whites.length * W} ${height}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Piano keyboard');
  svg.dataset.lo = lo;
  svg.dataset.hi = hi;
  const keys = new Map();
  const mk = (tag, attrs, parent) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    parent.appendChild(e);
    return e;
  };
  for (const m of whites) keys.set(m, { r: mk('rect', { class: 'wk', 'data-m': m, x: ix.get(m) * W, y: 0, width: W, height, rx: 3 }, svg), cx: ix.get(m) * W + W / 2, y: height - 8 });
  for (let m = lo; m <= hi; m++) {
    if (!isWhite(m) && ix.has(m - 1)) {
      const x = ix.get(m - 1) * W + W * 0.68;
      keys.set(m, { r: mk('rect', { class: 'bk', 'data-m': m, x, y: 0, width: W * 0.62, height: bh, rx: 2 }, svg), cx: x + W * 0.31, y: bh - 8 });
    }
  }
  // labels on top of all keys; a small circle with the finger number sits at the top of the lit part of the key
  for (const [m, k] of keys) {
    k.t = mk('text', { x: k.cx, y: k.y }, svg);
    k.black = !isWhite(m);
    const fy = k.black ? 11 : bh + 10;
    k.fc = mk('circle', { class: 'fc', cx: k.cx, cy: fy, r: 5.8, visibility: 'hidden' }, svg);
    k.ft = mk('text', { class: 'fn', x: k.cx, y: fy + 2.8, visibility: 'hidden' }, svg);
  }
  host.replaceChildren(svg);
  const prev = new Map();

  return {
    svg, lo, hi, height,
    // states: {midi: 'ok'|'bad'|'tgt'|'root'|'cnt'|'grp'|'held'}; labels: {midi: text}; fingers: {midi: 1..5}
    paint(states = {}, labels = {}, fingers = {}) {
      for (const [m, k] of keys) {
        const st = states[m] || '';
        const lb = labels[m] || (!k.black && m % 12 === 0 ? 'C' + (Math.floor(m / 12) - 1) : '');
        const fg = fingers[m] || '';
        const sig = st + '|' + lb + '|' + fg;
        if (prev.get(m) === sig) continue;
        prev.set(m, sig);
        k.fc.setAttribute('visibility', fg ? 'visible' : 'hidden');
        k.ft.setAttribute('visibility', fg ? 'visible' : 'hidden');
        k.ft.textContent = fg;
        k.r.setAttribute('class', (k.black ? 'bk' : 'wk') + (st ? ' ' + st : ''));
        k.t.textContent = lb;
        k.t.setAttribute('class', DARK.has(st) || (k.black && (st === 'cnt' || st === 'grp')) ? 'd' : '');
      }
    },
  };
}

// Hit test by coordinates (not by event target): works while the DOM is repainted and under CSS transforms.
export function hitKey(svg, x, y) {
  const r = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  const px = ((x - r.left) / r.width) * vb.width;
  const py = ((y - r.top) / r.height) * vb.height;
  const lo = +svg.dataset.lo, hi = +svg.dataset.hi;
  if (px < 0 || py < 0 || py > vb.height || px > vb.width) return null;
  const whites = [];
  for (let m = lo; m <= hi; m++) if (isWhite(m)) whites.push(m);
  if (py <= vb.height * 0.62) {
    for (let i = 0; i < whites.length; i++) {
      const m = whites[i] + 1;
      if (m <= hi && !isWhite(m)) {
        const x0 = i * W + W * 0.68;
        if (px >= x0 && px <= x0 + W * 0.62) return m;
      }
    }
  }
  return whites[Math.floor(px / W)] ?? null;
}

// Pointer input with capture on the persistent host element. Supports multi-touch and sliding between keys.
// getSvg() returns the current svg; key(midi, on) is called for presses and releases.
export function attachPointers(host, getSvg, key) {
  const down = new Map();
  const at = (e) => {
    const s = getSvg();
    return s ? hitKey(s, e.clientX, e.clientY) : null;
  };
  host.addEventListener('pointerdown', (e) => {
    const m = at(e);
    if (m == null) return;
    e.preventDefault();
    try { host.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    down.set(e.pointerId, m);
    key(m, true);
  });
  host.addEventListener('pointermove', (e) => {
    if (!down.has(e.pointerId)) return;
    const cur = down.get(e.pointerId), m = at(e);
    if (m != null && m !== cur) {
      key(cur, false);
      down.set(e.pointerId, m);
      key(m, true);
    }
  });
  const up = (e) => {
    if (!down.has(e.pointerId)) return;
    const m = down.get(e.pointerId);
    down.delete(e.pointerId);
    key(m, false);
  };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => host.addEventListener(ev, up));
  return {
    releaseAll() { down.forEach((m) => key(m, false)); down.clear(); },
    busy: () => down.size > 0,
  };
}

// QWERTY fallback, by physical key so it works on any layout.
export const QWERTY = { KeyA: 60, KeyW: 61, KeyS: 62, KeyE: 63, KeyD: 64, KeyF: 65, KeyT: 66, KeyG: 67, KeyY: 68, KeyH: 69, KeyU: 70, KeyJ: 71, KeyK: 72, KeyO: 73, KeyL: 74, KeyP: 75, Semicolon: 76 };
