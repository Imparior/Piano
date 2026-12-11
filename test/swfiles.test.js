import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Every module the app loads (static imports from js/app.js, followed through) must be in sw.js FILES,
// or a fresh install would not start offline (piece.js was missing for a while after 0.14.0).
const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('sw.js precaches every module js/app.js imports', () => {
  const files = new Set([...read('sw.js').matchAll(/^ {2}'([^']+)',$/gm)].map((m) => m[1]));
  const seen = new Set(), todo = ['js/app.js'];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const dir = f.split('/').slice(0, -1).join('/');
    for (const m of read(f).matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]/gm)) {
      const parts = (dir + '/' + m[1]).split('/'), out = [];
      for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); }
      todo.push(out.join('/'));
    }
  }
  const missing = [...seen].filter((f) => !files.has(f));
  assert.deepEqual(missing, [], 'not in sw.js FILES: ' + missing.join(', '));
  assert.ok(seen.size > 20);
});
