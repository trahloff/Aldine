/**
 * A git host URL a user chooses (a self-hosted GitLab, any Gitea or Forgejo)
 * is reached only at public addresses: a name or IP address that is
 * loopback, private, link-local or a metadata address is refused before a
 * connection is made, IPv4-mapped IPv6 included, and a redirect may stay on
 * the instance's own origin only. The instances the operator configured, and
 * hosts on ALDINE_PRIVATE_GIT_HOSTS, are not checked. The connect route says
 * why in a 400.
 *
 * Loopback stubs; ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS stands in for "this
 * address is public" where a stub has to answer.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { check, eq } from './assert.mjs';

function stub(handler) {
  const s = http.createServer((req, res) => { s.hits.push(req.url); handler(req, res); });
  s.hits = [];
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r(s)));
}
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const internal = await stub((_req, res) => json(res, 200, { secret: 'internal' }));
const IN = internal.address().port;
const host = await stub((req, res) => {
  if (req.url === '/away') { res.writeHead(302, { location: `http://127.0.0.1:${IN}/meta` }); return res.end(); }
  if (req.url === '/moved') { res.writeHead(301, { location: '/api/v1/user' }); return res.end(); }
  json(res, 200, { login: 'gitea-user' });
});
const H = host.address().port;

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-git-host-ssrf-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PUBLIC_URL', 'ALDINE_BASE_PATH', 'REMOTE_PROVIDERS', 'ALDINE_PRIVATE_GIT_HOSTS', 'ALDINE_TEST_ALLOW_LOOPBACK_CIMD', 'ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS',
  'GITHUB_URL', 'GITLAB_URL', 'GITEA_URL', 'GITHUB_API_BASE', 'GITLAB_API_BASE', 'GITEA_API_BASE']) delete process.env[k];

const { initDb, closeDb } = await import('../src/db/index.ts');
await initDb();
const { jsonRequest, BlockedHostError, RemoteApiError, operatorHosts } = await import('../src/remote-types.ts');
const remotes = await import('../src/remotes.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

async function refusal(url) {
  try { await jsonRequest(url, {}, 'Gitea'); } catch (err) { return err; }
  return null;
}

try {
  // ---- blocked before any connection ----
  for (const url of [
    `http://127.0.0.1:${IN}/x`,
    `http://localhost:${IN}/x`,
    `http://[::1]:${IN}/x`,
    `http://[::ffff:127.0.0.1]:${IN}/x`,
    `http://2130706433:${IN}/x`,
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/x',
    'http://192.168.1.1/x',
    'http://[fd00::1]/x',
    'http://[::7f00:1]/x',
    'http://[::127.0.0.1]/x',
    'http://[2002:7f00:1::]/x',
    'http://[2001:0:4136:e378:8000:63bf:80ff:fffe]/x',
    'http://[fec0::1]/x',
    'http://[64:ff9b:1::a00:1]/x',
    'http://192.88.99.1/x',
  ]) {
    const err = await refusal(url);
    check(err instanceof BlockedHostError, `${url} is refused as a private address (${err?.message})`);
  }
  eq(internal.hits.length, 0, 'the internal service received nothing');

  // ---- redirects stay on the instance's origin ----
  process.env.ALDINE_TEST_ALLOW_LOOPBACK_CIMD = '1'; // the CIMD switch does not open git hosts
  check((await refusal(`http://127.0.0.1:${H}/moved`)) instanceof BlockedHostError, 'ALDINE_TEST_ALLOW_LOOPBACK_CIMD leaves the git-host check on');
  delete process.env.ALDINE_TEST_ALLOW_LOOPBACK_CIMD;
  process.env.ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS = '1'; // the stubs count as public from here
  const away = await refusal(`http://127.0.0.1:${H}/away`);
  check(away instanceof RemoteApiError && /redirected to 127\.0\.0\.1:\d+, another host/.test(away.message), `a redirect to another host is refused (${away?.message})`);
  eq(internal.hits.length, 0, 'and the redirect target received nothing');
  eq((await jsonRequest(`http://127.0.0.1:${H}/moved`, {}, 'Gitea')).login, 'gitea-user', 'a redirect on the same origin is followed');
  delete process.env.ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS;

  // ---- what the operator configured, or allowed, is not checked ----
  check(operatorHosts({}).has('github.com') && operatorHosts({}).has('gitlab.com'), 'the public default instances are known');
  const allowed = operatorHosts({ GITEA_URL: 'https://Git.Example.org/sub', ALDINE_PRIVATE_GIT_HOSTS: 'gitlab.internal, https://10.1.2.3:8443/x, [fd00::5]' });
  for (const h of ['git.example.org', 'gitlab.internal', '10.1.2.3', 'fd00::5']) check(allowed.has(h), `${h} is an operator host`);
  process.env.ALDINE_PRIVATE_GIT_HOSTS = '127.0.0.1';
  eq((await jsonRequest(`http://127.0.0.1:${IN}/x`, {}, 'Gitea')).secret, 'internal', 'a host on ALDINE_PRIVATE_GIT_HOSTS is reached');
  delete process.env.ALDINE_PRIVATE_GIT_HOSTS;
  internal.hits.length = 0;

  // ---- through the connect and import routes: a 400 that says why ----
  for (const url of ['/api/remotes/gitea/connect', '/api/remotes/gitlab/connect']) {
    const res = await app.inject({ method: 'POST', url, payload: { token: 'x', baseUrl: `https://127.0.0.1:${IN}` } });
    eq(res.statusCode, 400, `${url} with a loopback instance is refused`);
    check(/private or local network address/.test(res.json().error) && /ALDINE_PRIVATE_GIT_HOSTS/.test(res.json().error), `and names the setting (${res.json().error})`);
  }
  const imp = await app.inject({ method: 'POST', url: '/api/remotes/gitea/import', payload: { token: 'x', baseUrl: `https://localhost:${IN}`, fullName: 'a/b' } });
  eq(imp.statusCode, 400, `an import with a loopback instance is refused (${imp.body})`);
  eq(internal.hits.length, 0, 'the internal service received nothing from the routes');
  eq(await remotes.getConnection('local', 'gitea'), null, 'and no connection was stored');

  console.log('git host SSRF: ALL PASSED');
} finally {
  await app.close();
  await closeDb();
  internal.close();
  host.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
