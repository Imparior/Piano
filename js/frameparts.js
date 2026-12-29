// Small parts every screen of the new design shares (0.104.0): line icons, the escape, the body of a plate that is a sheet.
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Text for a row: escaped, with the dash between bar numbers the planner's reasons write as a hyphen
export const txt = (s) => esc(s).replace(/(\d)-(\d)/g, '$1–$2');
const svg = (d, cls = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"${cls ? ` class="${cls}"` : ''}>${d}</svg>`;
export const ICON = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  right: svg('<path d="M9 5l7 7-7 7"/>', 'li'),
  down: svg('<path d="M7 10l5 5 5-5"/>', 'li'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>', 'li'),
  ok: svg('<path d="M5 12.5l4.500 4.500L19 7.500"/>', 'li'),
  more: svg('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>', 'dots3'),
};
// The head of a sheet: its title and ×
export const plateBody = (id, title, body) => `<div class="ms-h"><h2 class="h2">${title}</h2><span class="sp"></span><button class="ib" data-act="sheet" data-v="" aria-label="Close">${ICON.x}</button></div><div class="shb" id="sh-${id}">${body}</div>`;
