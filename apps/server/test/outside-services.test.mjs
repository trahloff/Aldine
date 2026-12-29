/**
 * ALDINE_OUTSIDE_SERVICES=off sends nothing to an outside service. Every
 * function that would is used once through the real routes, or called as they
 * call it, with fetch, http(s).request, DNS and git recorded instead of
 * answered: with the setting on each one shows up, so the recording is known
 * to see it, and with it off the count is zero.
 *
 * A second part reads the source: a file that opens a connection and is not
 * known here fails, so a new one gets a decision and a line in
 * docs/OUTSIDE_SERVICES.md.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const self = fileURLToPath(import.meta.url);
const repo = path.resolve(path.dirname(self), '../../..');

if (process.argv[2] === 'run') {
  const tmp = process.env.OUT_DIR;
  let hosts = [];
  const local = (h) => /^(localhost|127\.|\[?::1)/.test(h);
  const record = (h) => { if (h && !local(h)) hosts.push(h); };
  const refused = () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('recorded, not sent'), { code: 'ECONNREFUSED' }) });
  globalThis.fetch = async (input) => { record(new URL(typeof input === 'string' ? input : input.url ?? String(input)).hostname); throw refused(); };
  for (const lib of [http, https]) {
    lib.request = (a, b) => { const o = typeof a === 'string' || a instanceof URL ? new URL(a) : a; record(o.servername || o.hostname || o.host || b?.hostname); throw refused(); };
    lib.get = lib.request;
  }
  // A look-up tells the name server who is asked for: it counts, and answers an address so that the request after it is made.
  dns.promises.lookup = async (h, o) => { record(h); const a = { address: '93.184.216.34', family: 4 }; return o?.all ? [a] : a; };
  dns.lookup = (h, o, cb) => { record(h); (cb ?? o)(null, [{ address: '93.184.216.34', family: 4 }]); };
  // git is a process of its own: a wrapper on PATH writes down what it is told to reach.
  const gitLog = path.join(tmp, 'git.log');
  fs.writeFileSync(gitLog, '');

  const { initDb, closeDb, db } = await import('../src/db/index.ts');
  await initDb();
  const auth = await import('../src/auth.ts');
  const store = await import('../src/store.ts');
  const remotes = await import('../src/remotes.ts');
  const { registerRoutes } = await import('../src/routes.ts');
  const { syncAvatar } = await import('../src/avatars.ts');
  const { resolveClient } = await import('../src/oauth/clients.ts');
  const { diagnose } = await import('../src/ai.ts');
  const { venueKits, venueKitSeed } = await import('../src/venuekits.ts');
  const gitops = await import('../src/gitops.ts');
  const Fastify = (await import('fastify')).default;
  const app = Fastify();
  await registerRoutes(app);

  const u = await auth.register('ada@example.org', 'password123', 'Ada');
  await db().setEmailPending(u.id, null);
  const cookie = `${auth.COOKIE}=${await auth.createSession(u.id)}`;
  const call = async (method, url, payload) => app.inject({ method, url, headers: { cookie }, ...(payload !== undefined ? { payload } : {}) });
  const project = async (body) => (await call('POST', '/api/projects', body)).json();
  const id = (await project({ name: 'P' })).id;
  check(id, 'a project is made');
  await call('PUT', `/api/projects/${id}/file`, { path: 'main.tex', content: '\\documentclass{article}\\begin{document}\\cite{a}\\bibliography{r}\\end{document}\n' });
  await call('PUT', `/api/projects/${id}/file`, { path: 'r.bib', content: '@article{a, title={A long enough title to search}, author={B, C}, year={2020}, doi={10.1000/xyz123}}\n' });
  const link = (host) => ({ provider: 'github', fullName: 'a/b', owner: 'a', repo: 'b', remoteBranch: 'main', cloneUrl: `https://${host}/a/b.git`, connectedBy: u.id });
  await remotes.setConnection(u.id, 'github', { token: 't', login: 'ada' });
  await db().setConnection(u.id, 'zotero', { apiKey: 'zk', userID: 7 });
  await store.updateMeta(id, (m) => ({ ...m, remote: link('github.com'), zotero: { apiKey: 'zk', userId: 7, libraryPrefix: 'users/7', bibFile: 'z.bib' } }));

  const counts = {}, said = {};
  const quiet = (p) => Promise.resolve(p).then((r) => r, (err) => ({ error: err }));
  const use = async (name, fn) => {
    hosts = []; fs.writeFileSync(gitLog, '');
    const r = await quiet(fn());
    // what a route answers at once and goes on with
    await new Promise((ok) => setTimeout(ok, name === 'reference check' ? 1500 : 60));
    const git = [...fs.readFileSync(gitLog, 'utf8').matchAll(/https?:\/\/(?:[^@/\s]*@)?([^/:\s]+)/g)].map((m) => m[1]).filter((h) => !local(h));
    counts[name] = [...new Set([...hosts, ...git])];
    said[name] = r?.error ? r.error.message : r?.statusCode ? `${r.statusCode} ${r.body.slice(0, 300)}` : '';
  };
  await use('literature search', () => call('GET', '/api/references/search?q=attention'));
  await use('DOI', () => call('POST', `/api/projects/${id}/references/add`, { query: '10.1000/xyz123' }));
  await use('arXiv', () => call('POST', `/api/projects/${id}/references/add`, { query: 'arXiv:1706.03762' }));
  await use('OpenAlex work', () => call('POST', `/api/projects/${id}/references/add`, { query: 'W2741809807' }));
  await use('reference check', async () => { const c = await call('POST', `/api/projects/${id}/references/check/consent`, { consent: true }); const r = await call('POST', `/api/projects/${id}/references/check`, { branch: 'main' }); return r.statusCode < 400 ? r : c; });
  await use('Zotero key', () => call('PUT', '/api/zotero/key', { apiKey: 'another' }));
  await use('Zotero validate', () => call('POST', '/api/zotero/validate', { apiKey: 'another' }));
  await use('Zotero collections', () => call('POST', '/api/zotero/collections', { libraryPrefix: 'users/7' }));
  await use('Zotero link', () => call('POST', `/api/projects/${id}/zotero/link`, { apiKey: 'x', libraryPrefix: 'users/7' }));
  await use('Zotero sync', () => call('POST', `/api/projects/${id}/zotero/sync`, { branch: 'main', force: true }));
  await use('Zotero search', () => call('GET', `/api/projects/${id}/zotero/search?q=abc`));
  await use('Zotero sign-in', () => call('POST', '/api/zotero/oauth/start', {}));
  await use('profile picture', () => syncAvatar(u.id, 'google', 'https://pictures.example/a.png'));
  const kit = venueKits().find((k) => !k.kit.manual);
  await use('publisher kit', () => venueKitSeed(kit));
  await use('publisher kit, new project', () => project({ name: 'K', template: `venue:${kit.id}` }));
  await use('AI error fix', () => diagnose({ rootFile: 'main.tex', files: [], errors: [], log: '' }));
  await use('assistant metadata', () => resolveClient('https://assistant.example/client.json', 'https://assistant.example/cb'));
  await use('git host: connect', () => call('POST', '/api/remotes/github/connect', { token: 't' }));
  await use('git host: typed in', () => call('POST', '/api/remotes/gitea/connect', { token: 't', baseUrl: 'https://codeberg.org' }));
  await use('git host: repositories', () => call('GET', '/api/remotes/github/repos'));
  await use('git host: import', () => call('POST', '/api/remotes/github/import', { fullName: 'a/b' }));
  await use('git host: pull', () => call('POST', `/api/projects/${id}/remote/pull`, {}));
  await use('git host: status', () => call('GET', `/api/projects/${id}/remote/status`));
  await use('git: push', () => gitops.pushToRemote(id, 'main', 'https://x:t@github.com/a/b.git'));
  await use('git: look', () => gitops.fetchTip(id, 'main', 'https://x:t@gitlab.com/a/b.git'));
  await use('own template repository', () => call('POST', '/api/templates/personal', { label: 'T', url: 'https://github.com/a/templates.git' }));
  // What the administrator named keeps working: the internal instance of the environment below.
  await use('named git host', () => call('POST', '/api/remotes/gitea/connect', { token: 't', baseUrl: 'https://git.campus.example' }));
  await use('named git host: push', () => gitops.pushToRemote(id, 'main', 'https://x:t@git.campus.example/a/b.git'));

  const me = (await call('GET', '/api/auth/me')).json();
  const out = {
    counts, said, outside: me.outside, status: (await call('GET', '/api/references/status')).json(),
    plugins: Object.fromEntries((await call('GET', '/api/plugins')).json().map((p) => [p.id, p.enabled])),
    kits: (await call('GET', '/api/templates')).json().filter((t) => t.source?.kind === 'kit').length,
    ai: (await call('GET', '/api/ai/status')).json().configured, remotes: (await call('GET', '/api/remotes')).json().map((r) => r.id),
  };
  await app.close(); await closeDb();
  console.log(`OUT ${JSON.stringify(out)}`);
  process.exit(0);
}

// ---------- the count ----------
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-outside-'));
const bin = path.join(root, 'bin');
fs.mkdirSync(bin);
const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
// Local work goes to git; a command that names an address is written down and fails.
fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nfor a in "$@"; do case "$a" in http://*|https://*) echo "$@" >> "$OUT_DIR/git.log"; echo "recorded, not sent" >&2; exit 128;; esac; done\nexec ${realGit} "$@"\n`, { mode: 0o755 });
const run = (name, setting, more = {}) => {
  const dir = path.join(root, name);
  fs.mkdirSync(dir);
  const env = { ...process.env };
  for (const k of ['DATABASE_URL', 'REDIS_URL', 'SMTP_HOST', 'SES_FROM', 'ALDINE_SSO_ONLY', 'ALDINE_SIGNUP', 'OPENROUTER_API_KEY', 'ANTHROPIC_API_KEY', 'ALDINE_AI_BASE_URL', 'REMOTE_PROVIDERS', 'ALDINE_REFERENCE_CHECK', 'ALDINE_AVATARS', 'ALDINE_TEST_HOOKS', 'ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS', 'GITHUB_URL', 'GITEA_URL', 'GITLAB_TOKEN', ...Object.keys(env).filter((k) => k.endsWith('_API_BASE'))]) delete env[k];
  Object.assign(env, {
    PATH: `${bin}:${process.env.PATH}`, OUT_DIR: dir, AUTH_ENABLED: '1', ALDINE_PUBLIC_URL: 'https://aldine.example', DATA_DIR: path.join(dir, 'data'), META_DIR: path.join(dir, 'meta'), CACHE_DIR: path.join(dir, 'cache'), COMPILER_URL: 'http://127.0.0.1:9',
    OPENAI_API_KEY: 'k', ZOTERO_OAUTH_CLIENT_KEY: 'k', ZOTERO_OAUTH_CLIENT_SECRET: 's', GITLAB_URL: 'https://gitlab.com', ALDINE_PRIVATE_GIT_HOSTS: 'git.campus.example', ALDINE_OUTSIDE_SERVICES: setting, ...more,
  });
  const r = spawnSync(process.execPath, [...process.execArgv, self, 'run'], { encoding: 'utf8', env });
  const line = r.stdout.split('\n').find((l) => l.startsWith('OUT '));
  check(line, `${name}: the run answered\n${(r.stdout + r.stderr).slice(-3000)}`);
  return JSON.parse(line.slice(4));
};
const on = run('on', '');
const off = run('off', 'off');
const unseen = Object.entries(on.counts).filter(([, h]) => !h.length).map(([n]) => `${n} (${on.said[n]})`);
eq(unseen, [], 'with outside services on, each function is seen asking its host');
const named = (n) => n.startsWith('named git host');
const sent = Object.entries(off.counts).filter(([n, h]) => h.length && !named(n));
eq(sent, [], 'ALDINE_OUTSIDE_SERVICES=off: not one request');
for (const n of Object.keys(off.counts).filter(named)) eq(off.counts[n], ['git.campus.example'], `${n}: a host in ALDINE_PRIVATE_GIT_HOSTS stays, and is the only one asked`);
for (const n of ['literature search', 'DOI']) check(/^403 .*does not connect to outside services/.test(off.said[n]), `${n} says why (${off.said[n]})`);
for (const n of ['git host: pull', 'git host: status']) check(/does not connect to github.com: outside services are switched off/.test(off.said[n]), `${n} of a linked project says why (${off.said[n]})`);
check(/outside services are switched off.*ALDINE_PRIVATE_GIT_HOSTS/.test(off.said['git: push']), `git says why (${off.said['git: push']})`);
eq([on.outside, on.status, on.plugins.zotero, on.plugins.aifix, on.ai, on.kits > 0, on.remotes], [true, { outside: true }, true, true, true, true, ['github', 'gitlab', 'gitea']], 'on: everything is offered');
eq([off.outside, off.status, off.plugins.zotero, off.plugins.aifix, off.plugins.references, off.ai, off.kits], [false, { outside: false }, false, false, true, false, 0], 'off: what cannot work is not offered');

const own = run('own', 'off', { ALDINE_AI_BASE_URL: 'https://ai.campus.example/v1' });
eq([own.counts['AI error fix'], own.ai, own.plugins.aifix], [['ai.campus.example'], true, true], 'an AI service named in ALDINE_AI_BASE_URL stays, and is the only one asked');
eq(Object.entries(own.counts).filter(([n, h]) => h.length && !named(n) && n !== 'AI error fix'), [], 'and nothing else goes out with it');

// ---------- the settings of the switch ----------
const { outsideFetch, outsideOff, outsideBootLines, ownAiHost } = await import('../src/outside.ts');
const { gitHostAllowed, providerReachable } = await import('../src/remote-types.ts');
const S = (v, more = {}) => ({ ALDINE_OUTSIDE_SERVICES: v, ...more });
eq([undefined, '', ' on ', '1', 'true', 'off', 'OFF', '0', 'false', 'no', 'of'].map((v) => outsideOff(S(v))), [false, false, false, false, false, true, true, true, true, true, true], 'unset is on; a value nobody knows is off');
eq([outsideBootLines({}).length, outsideBootLines(S('off')).length, outsideBootLines(S('of')).length], [0, 1, 2], 'and said at start');
const ai = (url, more = { OPENAI_API_KEY: 'k' }) => ownAiHost({ ALDINE_AI_BASE_URL: url, ...more });
eq([ai('https://ai.uni.example/v1'), ai(' http://10.1.2.3:11434/v1 '), ai('http://ollama:11434/v1', { OPENROUTER_API_KEY: 'k' })], ['ai.uni.example', '10.1.2.3', 'ollama'], 'an AI service of one\u2019s own is known by its address');
eq(['https://api.openai.com/v1', 'https://eu.api.openai.com./v1', 'https://OPENROUTER.ai/api/v1', 'https://api.anthropic.com', '', 'ai.uni.example', 'ftp://ai.uni.example'].map((u) => ai(u)), Array(7).fill(null), 'a public one is not, nor is what is no address');
eq([ai('https://ai.uni.example/v1', { ANTHROPIC_API_KEY: 'k' }), ai('https://notopenai.com/v1')], [null, 'notopenai.com'], 'the address counts only for a provider that uses it');
const said = outsideBootLines(S('off', { OPENAI_API_KEY: 'k', ALDINE_AI_BASE_URL: 'https://ai.uni.example/v1' }));
check(said.length === 2 && !/AI error fix/.test(said[0]) && /AI error fix stays on.*ai\.uni\.example/.test(said[1]), `the start says where the text goes (${said.join(' | ')})`);
{
  let reached = 0;
  const srv = http.createServer((req, res) => { if (req.url === '/away') { reached++; res.end('{}'); } else { res.writeHead(307, { location: '/away' }); res.end(); } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const ask = (f) => f(`http://127.0.0.1:${srv.address().port}/`, { method: 'POST', body: 'text' }).then(() => 'answered', (e) => e.code ?? 'refused');
  process.env.ALDINE_OUTSIDE_SERVICES = 'off';
  eq([await ask(outsideFetch('X', () => true)), reached, await ask(outsideFetch('X'))], ['refused', 0, 'outside-off'], 'a named host cannot send the text on to another one');
  delete process.env.ALDINE_OUTSIDE_SERVICES;
  eq([await ask(outsideFetch('X', () => true)), reached], ['answered', 1], 'with outside services on, a redirect is followed as before');
  srv.close();
}
const allowed = (h, more) => gitHostAllowed(h, S('off', more));
eq([allowed('github.com'), allowed('gitlab.com', { GITLAB_URL: 'https://gitlab.com' }), allowed('git.uni.example', { GITLAB_URL: 'https://git.uni.example/x' }), allowed('github.com', { ALDINE_PRIVATE_GIT_HOSTS: 'github.com' }), allowed('api.github.com', { ALDINE_PRIVATE_GIT_HOSTS: 'https://github.com' }), gitHostAllowed('github.com', {})], [false, false, true, true, true, true], 'public git hosts are off unless named on purpose');
const gitlab = (url) => ({ selfHosted: true, defaultInstanceUrl: () => url });
eq([providerReachable(gitlab('https://gitlab.com'), S('off')), providerReachable(gitlab('https://git.uni.example'), S('off', { GITLAB_URL: 'https://git.uni.example' })), providerReachable(gitlab('https://gitlab.com'), S('off', { ALDINE_PRIVATE_GIT_HOSTS: 'x.example' }))], [false, true, true], 'and a provider without a host left is not offered');

// ---------- who opens connections ----------
/** Outside services: behind the switch. */
const SWITCHED = ['ai.ts', 'avatars.ts', 'references.ts', 'refcheck-lookup.ts', 'venuekits.ts', 'zotero.ts', 'zotero-oauth.ts', 'oauth/cimd.ts', 'github.ts', 'gitlab.ts', 'remote-types.ts', 'templaterepos.ts'];
/** The stack's own compiler, or what the administrator names in a setting of its own. */
const NAMED = {
  'compile.ts': 'compiler', 'catalog.ts': 'compiler', 'changes.ts': 'compiler', 'pdfcheck.ts': 'compiler', 'submission.ts': 'compiler', 'templatepreviews.ts': 'compiler', 'live.ts': 'compiler', 'thumbnail.ts': 'compiler', 'accessible.ts': 'compiler',
  'oauth.ts': 'sign-in providers (GOOGLE_*, GITHUB_LOGIN_*, ORCID_*)', 'oidc.ts': 'OIDC_ISSUER', 'ldap.ts': 'LDAP_URL', 'saml.ts': 'SAML_IDP_METADATA', 'email.ts': 'SMTP_HOST, SES_FROM', 'observability.ts': 'SENTRY_DSN', 'redis.ts': 'REDIS_URL',
  'gitops.ts': 'git, whose addresses pass gitTransportConfig (remote-types.ts)', 'runner.ts': 'ALDINE_RUNNER_SOCKET, a socket on this machine', 'outside.ts': 'the switch itself',
};
const src = path.join(repo, 'apps/server/src');
const opens = /(?<![\w.])fetch\(|globalThis\.fetch|\b(?:https?|lib)\.(?:request|get)\(|\bdns\.(?:promises\.)?(?:lookup|resolve)|new Anthropic\(|createTransport\(|SESv2Client\(|import\('@sentry|(?:net|tls)\.connect\(|new WebSocket\(/;
const files = fs.readdirSync(src, { recursive: true }).map(String).filter((f) => f.endsWith('.ts'));
const found = files.filter((f) => opens.test(fs.readFileSync(path.join(src, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).join('\n'))).map((f) => f.split(path.sep).join('/'));
const unknown = found.filter((f) => !SWITCHED.includes(f) && !(f in NAMED));
eq(unknown, [], 'a file opens connections that this test does not know: put it behind outside.ts and into docs/OUTSIDE_SERVICES.md, or name the setting it belongs to');
for (const f of SWITCHED.filter((x) => x !== 'oauth/cimd.ts')) check(/from '\.\.?\/(outside|remote-types|remotes)\.js'/.test(fs.readFileSync(path.join(src, f), 'utf8')) || f === 'remote-types.ts', `${f} takes its connections from the switch`);

// The list for the firewall names every host the code knows.
const doc = fs.readFileSync(path.join(repo, 'docs/OUTSIDE_SERVICES.md'), 'utf8');
for (const h of ['api.openalex.org', 'doi.org', 'crossref.org', 'crosscite.org', 'datacite.org', 'medra.org', 'japanlinkcenter.org', 'export.arxiv.org', 'api.crossref.org', 'dblp.org', 'api.zotero.org', 'www.zotero.org', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', 'github.com', 'api.github.com', 'gitlab.com']) check(doc.includes(`\`${h}\``) || doc.includes(`\`*.${h}\``), `docs/OUTSIDE_SERVICES.md names ${h}`);
for (const e of JSON.parse(fs.readFileSync(path.join(repo, 'library/templates/venues.json'), 'utf8')).venues ?? []) if (!e.kit.manual) check(doc.includes(`\`${e.kit.host}\``), `docs/OUTSIDE_SERVICES.md names the publisher's host ${e.kit.host} (${e.id})`);

fs.rmSync(root, { recursive: true, force: true });
if (process.env.SHOW) console.log(on.counts, off.said);
console.log(`outside services: ${Object.keys(on.counts).length} functions, ${Object.values(on.counts).flat().length} hosts asked with it on, 0 with it off; ALL PASSED`);
process.exit(0);
