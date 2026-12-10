/**
 * The git CLI's clone, fetch and push reach a user-chosen host the way the
 * API calls do: a blocked address is refused before git runs, git follows
 * no redirect, and the host is pinned to the addresses that were checked
 * (http.curloptResolve), so git's own lookup cannot pick another. Operator
 * hosts and non-http URLs get no extra settings.
 *
 * Loopback stubs; ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS stands in for "this
 * address is public" where git has to connect.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { check, eq } from './assert.mjs';

function stub(handler) {
  const s = http.createServer((req, res) => { s.hits.push(req.url); handler(req, res); });
  s.hits = [];
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r(s)));
}
const target = await stub((_req, res) => { res.writeHead(404); res.end(); });
const redirector = await stub((req, res) => { res.writeHead(302, { location: `http://127.0.0.1:${target.address().port}${req.url}` }); res.end(); });
const R = redirector.address().port;

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-git-transport-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['ALDINE_PRIVATE_GIT_HOSTS', 'ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS', 'ALDINE_TEST_ALLOW_LOOPBACK_CIMD', 'GITHUB_URL', 'GITLAB_URL', 'GITEA_URL', 'GITHUB_API_BASE', 'GITLAB_API_BASE', 'GITEA_API_BASE']) delete process.env[k];

const { gitTransportConfig, BlockedHostError } = await import('../src/remote-types.ts');
const gitops = await import('../src/gitops.ts');

const refused = async (p) => { try { await p; return null; } catch (err) { return err; } };
const git = (cfg, args) => new Promise((resolve) => execFile('git', [...cfg.flatMap((kv) => ['-c', kv]), ...args], { env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, out, errOut) => resolve({ ok: !err, out: String(out), err: String(errOut) })));

try {
  eq(await gitTransportConfig('https://github.com/a/b.git'), [], 'an operator host gets nothing');
  eq(await gitTransportConfig('file:///tmp/x.git'), [], 'nor a non-http URL');
  for (const url of [`http://127.0.0.1:${R}/x.git`, `http://localhost:${R}/x.git`, 'https://[::ffff:10.0.0.1]/x.git', 'https://169.254.169.254/x.git']) {
    check((await refused(gitTransportConfig(url))) instanceof BlockedHostError, `${url} is refused before git runs`);
  }
  const clone = await refused(gitops.cloneRepo('blocked1', `http://user:secret@127.0.0.1:${R}/x.git`));
  check(clone instanceof BlockedHostError, `cloneRepo refuses a blocked host (${clone?.message})`);
  check(!String(clone?.message).includes('secret'), 'and names no token');
  eq(redirector.hits.length, 0, 'git never connected');

  process.env.ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS = '1';
  const cfg = await gitTransportConfig(`http://localhost:${R}/x.git`);
  check(cfg.includes('http.followRedirects=false'), `redirects are off (${cfg})`);
  check(cfg.some((kv) => new RegExp(`^http\\.curloptResolve=localhost:${R}:(\\[::1\\]|127\\.0\\.0\\.1)`).test(kv)), `the host is pinned to its checked addresses (${cfg})`);
  eq(await gitTransportConfig(`http://127.0.0.1:${R}/x.git`), ['http.followRedirects=false'], 'an IP address needs no pin');

  // git itself: the redirect is not followed.
  const ls = await git(await gitTransportConfig(`http://127.0.0.1:${R}/x.git`), ['ls-remote', `http://127.0.0.1:${R}/x.git`]);
  check(!ls.ok, 'git fails on the redirect');
  check(redirector.hits.length > 0 && target.hits.length === 0, `the redirect target got nothing (${target.hits.length})`);

  // git itself: the pin decides where it connects, whatever DNS says.
  const before = redirector.hits.length;
  const name = 'pinned-host.invalid';
  await git(['http.followRedirects=false', `http.curloptResolve=${name}:${R}:127.0.0.1`], ['ls-remote', `http://${name}:${R}/y.git`]);
  check(redirector.hits.length > before, 'a pinned name reaches the checked address');
  delete process.env.ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS;

  console.log('git transport guard: ALL PASSED');
} finally {
  redirector.close();
  target.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
