// Nuvole Bianche (0.50.0): built in for Songs only, never in lessons.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NUVOLE } from '../js/songs/nuvole.js';
import { validSong, bars } from '../js/engine/song.js';
import { readFileSync, readdirSync } from 'node:fs';

test('Nuvole Bianche is a valid song with fingers and phrases', () => {
  assert.ok(validSong(NUVOLE));
  assert.equal(NUVOLE.id, 'nuvole-bianche');
  assert.ok(NUVOLE.notes.length > 1500);
  assert.ok(NUVOLE.notes.every((n) => n.f >= 1 && n.f <= 5 && n.d > 0));
  assert.ok(NUVOLE.phrases.length > 20);
  assert.ok(bars(NUVOLE).length > 150);
  assert.ok(NUVOLE.notes.filter((n) => n.h === 'R').every((n) => n.m >= 60));
  assert.ok(NUVOLE.notes.filter((n) => n.h === 'L').every((n) => n.m < 60));
});

test('Nuvole Bianche stays out of lessons: flagged songOnly and filtered in app.js', () => {
  // 0.60.1: app.js was split into js/app/*.js; the source is every file of the app
  const app = ['app.js', ...readdirSync(new URL('../js/app/', import.meta.url)).map((f) => 'app/' + f)].map((f) => readFileSync(new URL('../js/' + f, import.meta.url), 'utf8')).join('\n');
  assert.match(app, /NUVOLE\.songOnly = true/);
  // 0.55.0: except the one he made his main piece himself (plan "Lessons from the main piece": Songs only pieces can be chosen)
  assert.match(app, /planSongs = \(\) => allSongs\(\)\.filter\(\(s\) => !s\.songOnly \|\| s\.id === cfg\.mainSong\)/);
  assert.ok(!/songs: allSongs\(\)/.test(app), 'engine calls must use planSongs()');
});
