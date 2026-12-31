// Small parts every screen of the new design shares (0.104.0): line icons, the escape, the body of a plate that is a sheet.
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Text for a row: escaped, with the dash between bar numbers the planner's reasons write as a hyphen
export const txt = (s) => esc(s).replace(/(\d)-(\d)/g, '$1–$2');
const svg = (d, cls = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"${cls ? ` class="${cls}"` : ''}>${d}</svg>`;
export const ICON = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 'li'),
  right: svg('<path d="M9 5l7 7-7 7"/>', 'li'),
  down: svg('<path d="M7 10l5 5 5-5"/>', 'li'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>', 'li'),
  ok: svg('<path d="M5 12.5l4.500 4.500L19 7.500"/>', 'li'),
  more: svg('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>', 'dots3'),
};
// The head of a sheet: its title and ×
export const plateBody = (id, title, body) => `<div class="ms-h"><h2 class="h2">${title}</h2><span class="sp"></span><button class="ib" data-act="sheet" data-v="" aria-label="Close">${ICON.x}</button></div><div class="shb" id="sh-${id}">${body}</div>`;

// A sheet closes the same way everywhere: × beside its title, no wide Close button at the end (2026-12-31)
const CLOSE = '<button class="btn" data-act="sheet" data-v="">Close</button>';
export const closeX = (h) => (h.includes(CLOSE)
  ? h.replace(CLOSE, '').replace(/<div class="h2">([\s\S]*?)<\/div>/, `<div class="ms-h"><h2 class="h2">$1</h2><span class="sp"></span><button class="ib" data-act="sheet" data-v="" aria-label="Close">${ICON.x}</button></div>`) : h);
