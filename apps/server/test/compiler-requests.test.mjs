/**
 * What the compile service accepts from a request, before TeX runs:
 *  - projectDir is a relative directory strictly inside DATA_DIR: an absolute
 *    path (also one beside DATA_DIR that shares its prefix), `..` and DATA_DIR
 *    itself are refused, on /stop, /synctex and /compile alike
 *  - SyncTeX positions are numbers before they reach the command line
 *  - /compile, /synctex and /stop read at most 64 KB of body
 *  - run from a checkout it listens on loopback only; COMPILER_BIND widens it
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const compilerJs = path.resolve(here, '../../compiler/server.js');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-compiler-requests-')));
const dataDir = path.join(tmp, 'data');
fs.mkdirSync(path.join(dataDir, 'projects', 'a'), { recursive: true });
fs.mkdirSync(path.join(tmp, 'data-beside'), { recursive: true });

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const children = [];
async function start(env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, [compilerJs], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ALDINE_PREAMBLE_CACHE: '0', COMPILER_BIND: '', ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 20_000).unref();
  });
  return port;
}
const lanAddress = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
const reachable = (host, port) => new Promise((resolve) => {
  const s = net.connect({ host, port });
  s.setTimeout(2000);
  s.on('connect', () => { s.destroy(); resolve(true); });
  s.on('error', () => resolve(false));
  s.on('timeout', () => { s.destroy(); resolve(false); });
});

try {
  const port = await start();
  const post = async (route, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  // ---- projectDir ----
  let r = await post('/stop', { projectDir: 'projects/a' });
  eq(r.status, 200, 'a project directory inside DATA_DIR is accepted');
  for (const [projectDir, why] of [
    [path.join(tmp, 'data-beside'), 'an absolute path beside DATA_DIR that shares its prefix'],
    [path.join(dataDir, 'projects', 'a'), 'an absolute path, even inside DATA_DIR'],
    ['../data-beside', 'a path up and out'],
    ['.', 'DATA_DIR itself'],
    ['', 'an empty path'],
  ]) {
    for (const route of ['/stop', '/synctex', '/compile']) {
      r = await post(route, { projectDir, rootFile: 'main.tex', direction: 'inverse', page: 1, x: 1, y: 1 });
      eq(r.status, 400, `${route} refuses ${why}`);
    }
  }

  // ---- SyncTeX positions ----
  for (const [body, why] of [
    [{ direction: 'forward', line: '1:0:x -o /etc/passwd', column: 0 }, 'a forward line that is not a number'],
    [{ direction: 'forward', line: 3, column: 'x' }, 'a column that is not a number'],
    [{ direction: 'inverse', page: '1', x: 1, y: 1 }, 'a page given as text'],
    [{ direction: 'inverse', page: 1, x: '1:2', y: 1 }, 'an x that is not a number'],
    [{ direction: 'inverse', page: 0, x: 1, y: 1 }, 'page 0'],
  ]) {
    r = await post('/synctex', { projectDir: 'projects/a', rootFile: 'main.tex', ...body });
    eq(r.status, 400, `/synctex refuses ${why}`);
    eq(r.body.error, 'invalid synctex position', `and says why (${why})`);
  }

  // ---- body size ----
  r = await post('/stop', JSON.stringify({ projectDir: 'projects/a', pad: 'x'.repeat(70 * 1024) }));
  eq(r.status, 400, 'a body over 64 KB is refused');
  eq(r.body.error, 'request too large', 'with its reason');

  // ---- listening address ----
  check(await reachable('127.0.0.1', port), 'loopback reaches the compiler');
  if (lanAddress) {
    check(!(await reachable(lanAddress, port)), `the LAN address ${lanAddress} does not, by default`);
    const wide = await start({ COMPILER_BIND: '0.0.0.0' });
    check(await reachable(lanAddress, wide), 'COMPILER_BIND=0.0.0.0, as the image sets it, listens on every interface');
  } else {
    console.log('compiler-requests: no LAN interface here; the bind check is skipped');
  }
} finally {
  for (const c of children) c.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('compiler-requests: ok');
