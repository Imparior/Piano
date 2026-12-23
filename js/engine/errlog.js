// Error diary (big check F2): what broke, on which version and screen, and when. The newest MAX rows are kept.
// No key presses and no tokens go in: only the error's own text and where it was thrown, with anything that looks
// like a key, a token or an address query cut out.
export const ERR_KEY = 'piano.errors';
export const ERR_MAX = 50;
const TEXT_MAX = 300;

export const scrub = (text) => String(text == null ? '' : text)
  .replace(/(github_pat_|gh[pousr]_)[A-Za-z0-9_]+/g, '[token]')
  .replace(/\b(bearer|authorization:?|token)(\s+|=)(\[token\]|[A-Za-z0-9._~+/-]{12,}=*)/gi, '$1$2[token]')
  .replace(/[?#][^\s:)]*/g, '')
  .replace(/[A-Za-z0-9_-]{40,}/g, '[long]');

// "TypeError: x is not a function @ rjudge.js:112:9"
export function errText(err) {
  if (!err || typeof err !== 'object') return scrub(err || 'unknown error').slice(0, TEXT_MAX);
  const head = (err.name ? err.name + ': ' : '') + (err.message || String(err));
  const at = String(err.stack || '').split('\n').map((l) => /([\w.-]+\.m?js(?:\?[^:\s)]*)?:\d+:\d+)/.exec(l)).find(Boolean);
  return scrub(head + (at ? ' @ ' + at[1] : '')).slice(0, TEXT_MAX);
}

// A new row, or one more of the last one when the same error repeats on the same screen (an error in a frame loop
// must not push the older rows out)
export function addError(list, row) {
  const out = Array.isArray(list) ? list.filter((x) => x && x.msg).slice(-ERR_MAX) : [];
  const last = out[out.length - 1];
  if (last && last.msg === row.msg && last.scr === row.scr && last.v === row.v) out[out.length - 1] = { ...last, t: row.t, n: (last.n || 1) + 1 };
  else out.push(row);
  return out.slice(-ERR_MAX);
}
