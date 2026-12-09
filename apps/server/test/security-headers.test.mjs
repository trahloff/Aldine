/**
 * Every response says nosniff; an instance whose cookies are Secure (served
 * over https) also sends HSTS. COOKIE_SECURE is read once at import, so this
 * process tests the https case and a child process the plain one.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const plain = process.argv[2] === 'plain';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-security-headers-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.WEB_DIST = path.join(tmp, 'dist');
for (const k of ['AUTH_ENABLED', 'ALDINE_BASE_PATH', 'ALDINE_PUBLIC_URL', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_MCP', 'SENTRY_DSN', 'COOKIE_SECURE']) delete process.env[k];
if (!plain) process.env.COOKIE_SECURE = '1';
fs.mkdirSync(path.join(tmp, 'dist', 'assets'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'dist', 'index.html'), '<!doctype html><html><body><div id="root"></div></body></html>');
fs.writeFileSync(path.join(tmp, 'dist', 'assets', 'index-abc.js'), 'console.log("app")');

const { initDb } = await import('../src/db/index.ts');
await initDb();
const { buildApp } = await import('../src/app.ts');
const app = await buildApp();
try {
  for (const url of ['/', '/assets/index-abc.js', '/api/health', '/api/no-such-route']) {
    const res = await app.inject({ method: 'GET', url });
    eq(res.headers['x-content-type-options'], 'nosniff', `${url}: nosniff`);
    if (plain) eq(res.headers['strict-transport-security'], undefined, `${url}: no HSTS on plain http`);
    else eq(res.headers['strict-transport-security'], 'max-age=15552000', `${url}: HSTS behind https`);
  }
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (!plain) {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.resolve('tsx/cli')), fileURLToPath(import.meta.url), 'plain'], { stdio: 'inherit' });
  check(r.status === 0, 'the plain-http case passes');
  console.log('security-headers: ok');
}
