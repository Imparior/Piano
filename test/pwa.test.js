import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { APP_VERSION } from '../js/views.js';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('VERSION, APP_VERSION and sw.js agree', () => {
  const v = read('VERSION').trim();
  assert.equal(APP_VERSION, v);
  assert.match(read('sw.js'), new RegExp(`const VERSION = '${v.replace(/\./g, '\\.')}'`));
});

test('every precached file exists and manifest is relative', () => {
  const files = [...read('sw.js').matchAll(/^ {2}'([^']+)',$/gm)].map((m) => m[1]).filter((f) => f !== './');
  assert.ok(files.length > 15);
  for (const f of files) assert.ok(existsSync(new URL('../' + f, import.meta.url)), f);
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  for (const i of m.icons) assert.ok(existsSync(new URL('../' + i.src, import.meta.url)), i.src);
});

test('every script of the app is in the offline cache (a module missing there breaks the app offline)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const walk = (d) => readdirSync(new URL('../' + d, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]));
  for (const f of walk('js').filter((f) => f.endsWith('.js'))) assert.ok(sw.includes(`'${f}',`), f + ' is not in sw.js');
});
