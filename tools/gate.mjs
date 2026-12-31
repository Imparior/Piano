// The gate before a merge: unit tests (without the speed tests), then the browser tests of what he opens in an evening,
// 4 at a time. Goes on after a red test, lists every red one, exits 1.
//
//   node tools/gate.mjs                 everything
//   node tools/gate.mjs song hands      only these (`unit` = the unit tests): for re-running what failed
//
// Needs python3 and playwright. Logs: <tmp>/piano-gate/<name>.log. Env: WORKERS (4), PORT (9900; pwa also takes 8124).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(os.tmpdir(), 'piano-gate');
const PORT = +(process.env.PORT || 9900), WORKERS = +(process.env.WORKERS || 4), LIMIT = 600e3;
const BROWSER = ['song', 'front', 'wrongkeys', 'clock', 'rtlane', 'guided', 'guidepaused', 'funcs1231', 'lessons1231', 'staff', 'fold', 'stagefix', 'memmodes', 'recallrun', 'today',
  'guidebars', 'archive', 'pedal', 'backupaudit', 'staffpatch', 'winrange', 'backup', 'read', 'hands', 'attempts', 'songbpm', 'lesson',
  'mainpiece', 'takes', 'recorder', 'recauto', 'reclib', 'recplayer', 'eye', 'skiprhythm', 'strips', 'breakoffer', 'w0fixes', 'nothinglost', 'pwa', 'forget', 'ownpace', 'words', 'screens', 'flowhist', 'flow', 'flowtrain', 'flowprog', 'guideflow', 'guidesession', 'lessonfive'];
const ENV = { guidebars: { W: '1000', H: '720' }, eye: { W: '882' }, strips: { W: '882' } };

const want = process.argv.slice(2);
const unknown = want.filter((n) => n !== 'unit' && !BROWSER.includes(n));
if (unknown.length) { console.error('not in the gate: ' + unknown.join(', ')); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const servers = [], site = fs.mkdtempSync(path.join(os.tmpdir(), 'piano-site-'));
process.on('exit', () => { for (const s of servers) s.kill(); fs.rmSync(site, { recursive: true, force: true }); });
process.on('SIGINT', () => process.exit(130));

async function serve(dir, port) {
  const url = `http://localhost:${port}/`;
  if (await fetch(url).then(() => true, () => false)) throw new Error(`port ${port} is taken (set PORT)`);
  servers.push(spawn('python3', ['-m', 'http.server', String(port), '-d', dir], { stdio: 'ignore' }));
  for (let i = 0; i < 50; i++) { if (await fetch(url).then(() => true, () => false)) return url; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('no server on ' + port);
}

function run(name, args, env = {}) {
  const log = path.join(OUT, name + '.log'), fd = fs.openSync(log, 'w'), t = Date.now();
  return new Promise((done) => {
    const p = spawn(process.execPath, args, { cwd: REPO, env: { ...process.env, ...env }, stdio: ['ignore', fd, fd], detached: true });
    let late = false;
    const timer = setTimeout(() => { late = true; try { process.kill(-p.pid, 'SIGKILL'); } catch { /* gone */ } }, LIMIT);
    p.on('close', (rc) => {
      clearTimeout(timer); fs.closeSync(fd);
      const fails = fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('FAIL ')); // not every test sets the exit code
      const red = late || rc !== 0 || fails.length > 0;
      console.log(`${red ? 'RED  ' : 'green'} ${name} ${Math.round((Date.now() - t) / 1000)} s` + (red ? `  (${late ? 'timeout' : 'exit ' + rc}) ${log}` + fails.slice(0, 5).map((l) => '\n      ' + l.slice(0, 200)).join('') : ''));
      done(red);
    });
  });
}

const start = Date.now(), red = [];
if (!want.length || want.includes('unit')) if (await run('unit', ['--test', '--test-skip-pattern=/speed|under .* (s|ms)/'])) red.push('unit'); // alone: nothing runs beside it
const jobs = BROWSER.filter((n) => !want.length || want.includes(n));
if (jobs.length) {
  const url = await serve(REPO, PORT);
  if (jobs.includes('pwa')) { // the pwa test ships a next version into its copy, and its port is fixed
    fs.cpSync(REPO, path.join(site, 'Piano'), { recursive: true, filter: (f) => !/[/\\](\.git|node_modules)$/.test(f) });
    await serve(site, 8124);
  }
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    for (let n; (n = jobs.shift());) if (await run(n, [`e2e/${n}.mjs`], { URL: url, SITE: site, ...ENV[n] })) red.push(n);
  }));
}
console.log(`${red.length ? 'GATE RED: ' + red.join(' ') : 'GATE GREEN'}  (${Math.round((Date.now() - start) / 1000)} s)`);
process.exit(red.length ? 1 : 0);
