// A GitHub repository in memory behind a fetch(), for the backup sync (engine/sync.js): refs, commits, trees and blobs of
// the Git Data API with the same answers and status codes the sync reads. Blob shas are real git shas.
import { gitBlobSha } from '../../js/engine/sync.js';

export function ghMock({ token = 'tok', repo = 'Imparior/Piano-Data', branch = 'main' } = {}) {
  const blobs = new Map(), trees = new Map(), commits = new Map();
  let n = 0;
  const id = (p) => p + (++n).toString(16).padStart(38, '0');
  const t0 = id('t'), c0 = id('c');
  trees.set(t0, new Map([['README.md', 'r0']]));
  blobs.set('r0', '# Piano-Data\n');
  commits.set(c0, { tree: t0, parents: [], message: 'Initial commit' });
  const m = { ref: c0, calls: [], down: false, failMove: 0, blobs, trees, commits, token };
  const json = (status, o) => ({ ok: status < 300, status, json: async () => o, text: async () => JSON.stringify(o) });
  m.fetch = async (url, opt = {}) => {
    if (m.down) throw new TypeError('Failed to fetch');
    const u = new URL(url), method = opt.method || 'GET';
    m.calls.push(method + ' ' + u.pathname);
    if ((opt.headers || {}).Authorization !== 'Bearer ' + m.token) return json(401, { message: 'Bad credentials' });
    const pre = '/repos/' + repo;
    if (!u.pathname.startsWith(pre)) return json(404, { message: 'Not Found' });
    const p = u.pathname.slice(pre.length), body = opt.body ? JSON.parse(opt.body) : null;
    let r;
    if (method === 'GET' && (r = /^\/git\/ref\/heads\/(.+)$/.exec(p))) return r[1] === branch ? json(200, { object: { sha: m.ref } }) : json(404, { message: 'Not Found' });
    if (method === 'GET' && (r = /^\/git\/commits\/(\w+)$/.exec(p))) { const c = commits.get(r[1]); return c ? json(200, { sha: r[1], tree: { sha: c.tree } }) : json(404, {}); }
    if (method === 'GET' && (r = /^\/git\/trees\/(\w+)$/.exec(p))) { const t = trees.get(r[1]); return t ? json(200, { tree: [...t].map(([path, sha]) => ({ path, sha, type: 'blob', mode: '100644' })), truncated: false }) : json(404, {}); }
    if (method === 'GET' && (r = /^\/git\/blobs\/(\w+)$/.exec(p))) { const b = blobs.get(r[1]); return b != null ? { ok: true, status: 200, text: async () => b, json: async () => ({ content: b }) } : json(404, {}); }
    if (method === 'POST' && p === '/git/blobs') { const sha = await gitBlobSha(body.content); blobs.set(sha, body.content); return json(201, { sha }); }
    if (method === 'POST' && p === '/git/trees') { const base = trees.get(body.base_tree); if (!base) return json(422, { message: 'Invalid tree' }); const t = new Map(base); for (const e of body.tree) t.set(e.path, e.sha); const sha = id('t'); trees.set(sha, t); return json(201, { sha }); }
    if (method === 'POST' && p === '/git/commits') { const sha = id('c'); commits.set(sha, { tree: body.tree, parents: body.parents, message: body.message }); return json(201, { sha }); }
    if (method === 'PATCH' && (r = /^\/git\/refs\/heads\/(.+)$/.exec(p))) {
      const c = commits.get(body.sha);
      if (m.failMove > 0) { m.failMove--; m.onRace && (await m.onRace()); }
      if (!c || !c.parents.includes(m.ref)) return json(422, { message: 'Update is not a fast forward' });
      m.ref = body.sha; return json(200, { object: { sha: body.sha } });
    }
    return json(404, { message: 'Not Found' });
  };
  // the files of the branch now: path -> text
  m.files = () => { const t = trees.get(commits.get(m.ref).tree); return new Map([...t].map(([p, s]) => [p, blobs.get(s)])); };
  m.log = () => { const out = []; let c = m.ref; while (c) { const x = commits.get(c); out.push(x.message); c = x.parents[0]; } return out; };
  return m;
}
