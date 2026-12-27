/**
 * The built frontend's files: compressed copies go to browsers that accept
 * them, hashed names are cached for good, and nothing else is. Built with a
 * stub WEB_DIST; env is set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { check, eq } from './assert.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-static-assets-'));
const dist = path.join(tmp, 'dist');
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.WEB_DIST = dist;
for (const k of ['ALDINE_PUBLIC_URL', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP', 'SENTRY_DSN']) delete process.env[k];
process.env.ALDINE_BASE_PATH = '/tex';

const js = 'console.log("app");\n'.repeat(200);
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
fs.mkdirSync(path.join(dist, 'cmaps'));
fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><head></head><body><div id="root"></div></body></html>');
for (const name of ['index-abc.js', 'worker-abc.mjs']) {
  fs.writeFileSync(path.join(dist, 'assets', name), js);
  fs.writeFileSync(path.join(dist, 'assets', `${name}.br`), zlib.brotliCompressSync(js));
  fs.writeFileSync(path.join(dist, 'assets', `${name}.gz`), zlib.gzipSync(js));
}
fs.writeFileSync(path.join(dist, 'assets', 'font-abc.woff2'), 'font');
fs.writeFileSync(path.join(dist, 'cmaps', 'H.bcmap'), 'cmap');

const { initDb } = await import('../src/db/index.ts');
await initDb();
const { buildApp } = await import('../src/app.ts');
const app = await buildApp();
const get = (url, headers = {}, method = 'GET') => app.inject({ method, url: `/tex${url}`, headers });
const FOREVER = 'public, max-age=31536000, immutable';

for (const name of ['index-abc.js', 'worker-abc.mjs']) {
  const plain = await get(`/assets/${name}`);
  eq(plain.statusCode, 200, `${name} is served to a client that accepts no encoding`);
  eq(plain.headers['content-encoding'], undefined, `${name} is then not encoded`);
  eq(plain.body, js, `${name} is then the file itself`);
  for (const [accept, encoding, decode] of [
    ['gzip, deflate, br, zstd', 'br', zlib.brotliDecompressSync],
    ['gzip', 'gzip', zlib.gunzipSync],
  ]) {
    const res = await get(`/assets/${name}`, { 'accept-encoding': accept });
    eq(res.statusCode, 200, `${name} is served for "${accept}"`);
    eq(res.headers['content-encoding'], encoding, `${name} goes out as ${encoding} for "${accept}"`);
    eq(decode(res.rawPayload).toString(), js, `${name} as ${encoding} is the same file`);
    eq(res.headers['content-type'], plain.headers['content-type'], `${name} as ${encoding} keeps its type`);
    eq(res.headers['cache-control'], FOREVER, `${name} as ${encoding} is cached for good`);
    check(/accept-encoding/i.test(res.headers.vary), `${name} as ${encoding} tells caches that it varies`);
  }
  eq(plain.headers['cache-control'], FOREVER, `${name} is cached for good`);
  check(/accept-encoding/i.test(plain.headers.vary), `${name} unencoded tells caches that it varies`);
}

const font = await get('/assets/font-abc.woff2', { 'accept-encoding': 'gzip, br' });
eq(font.statusCode, 200, 'a file without a compressed copy is served');
eq(font.headers['content-encoding'], undefined, 'and is not called encoded');
eq(font.body, 'font', 'and is the file itself');
eq(font.headers['cache-control'], FOREVER, 'and is cached for good');

const cmap = await get('/cmaps/H.bcmap', { 'accept-encoding': 'gzip, br' });
eq(cmap.statusCode, 200, 'a file without a hash in its name is served');
check(!/immutable/.test(cmap.headers['cache-control']), 'and is not cached for good');

for (const url of ['/', '/p/abc', '/index.html', '/assets/gone-old.js']) {
  const res = await get(url, { 'accept-encoding': 'gzip, br' });
  check(res.body.includes('<div id="root">'), `${url} answers with the page`);
  eq(res.headers['cache-control'], 'no-cache', `${url} is checked again on every visit`);
}

await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('static-assets: all assertions passed');
process.exit(0);
