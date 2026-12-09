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
