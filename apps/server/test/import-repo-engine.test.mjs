/**
 * A repository imported from a git host typesets with the engine it asks
 * for, as an imported ZIP does (detect.ts): a paper that needs XeLaTeX or
 * LuaLaTeX fails under pdfLaTeX with an error that does not say why.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-import-engine-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_TEST_HOOKS = '1'; // file:// repositories
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL']) delete process.env[k];

const sh = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
const doc = (preamble) => `\\documentclass{article}\n${preamble}\n\\begin{document}\nTea.\n\\end{document}\n`;
const repos = {
  plain: { 'main.tex': doc('') },
  fonts: { 'paper/main.tex': doc('\\usepackage{fontspec}'), 'notes.tex': 'x\n' },
  rc: { 'main.tex': doc(''), '.latexmkrc': '$pdf_mode = 4;\n' },
  empty: { 'README.md': 'nothing to typeset yet\n' },
};
for (const [name, files] of Object.entries(repos)) {
  const work = path.join(tmp, `${name}-work`);
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(work, f)), { recursive: true }); fs.writeFileSync(path.join(work, f), c); }
  sh(work, 'init', '-q', '-b', 'main');
  sh(work, 'add', '.');
  sh(work, '-c', 'user.name=T', '-c', 'user.email=t@example.org', 'commit', '-qm', 'init');
  sh(tmp, 'clone', '-q', '--bare', work, path.join(tmp, `${name}.git`));
}
const host = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/user') return res.end(JSON.stringify({ id: 7, username: 'ada', name: 'Ada' }));
  const name = decodeURIComponent(req.url).split('/').pop();
  if (!repos[name]) { res.statusCode = 404; return res.end('{}'); }
  res.end(JSON.stringify({ id: 1, name, path: name, path_with_namespace: `grp/${name}`, namespace: { full_path: 'grp' }, visibility: 'private', default_branch: 'main', http_url_to_repo: `file://${tmp}/${name}.git`, web_url: `http://localhost/grp/${name}` }));
});
await new Promise((r) => host.listen(0, '127.0.0.1', r));
process.env.GITLAB_API_BASE = `http://127.0.0.1:${host.address().port}`;

const { initDb } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);

const post = (url, payload) => app.inject({ method: 'POST', url, payload });
eq((await post('/api/remotes/gitlab/connect', { token: 'any' })).statusCode, 200, 'setup: connected');
for (const [name, root, engine] of [['plain', 'main.tex', 'pdf'], ['fonts', 'paper/main.tex', 'xelatex'], ['rc', 'main.tex', 'lualatex'], ['empty', '', 'pdf']]) {
  const res = await post('/api/remotes/gitlab/import', { fullName: `grp/${name}` });
  check(res.statusCode === 200, `${name} imports (${res.statusCode} ${res.body})`);
  eq([res.json().rootFile, res.json().engine], [root, engine], `${name}: main document and engine`);
}

await app.close();
host.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('import-repo-engine: ok');
process.exit(0);
