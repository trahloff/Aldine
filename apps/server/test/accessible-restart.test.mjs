/** A server killed while one accessible PDF is made and another waits in line: afterwards both are unknown, nothing of them is left, and the line is free. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-accessible-restart-'));
const dataDir = path.join(tmp, 'data');
let held = true;
const compiler = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    if (req.url !== '/accessible') { res.statusCode = 503; res.end(); return; }
    if (held) return;
    const out = path.join(dataDir, JSON.parse(raw).projectDir, '.aldine-out');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'x.pdf'), '%PDF-1.7\n');
    res.end(JSON.stringify({ ok: true, pdf: '.aldine-out/x.pdf', report: {} }));
  });
});
await new Promise((r) => compiler.listen(0, '127.0.0.1', r));
const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => r(p)); }); });
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), COMPILER_URL: `http://127.0.0.1:${compiler.address().port}`, NODE_ENV: 'test' };
for (const k of ['DATABASE_URL', 'REDIS_URL', 'AUTH_ENABLED', 'ALDINE_BASE_PATH', 'ALDINE_PROTECTED_PROJECTS']) delete env[k];

const until = async (what, fn) => { for (let i = 0; i < 1200; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 50)); } check(false, `timed out: ${what}`); };
let server;
process.on('exit', () => server?.kill('SIGKILL'));
const start = async () => {
  server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: root, env, stdio: 'ignore' });
  await until('the server to answer', () => fetch(`${base}/api/health`).then((r) => r.ok, () => false));
};
const send = async (url, body) => { const r = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); check(r.ok, `${url}: ${r.status}`); return r.json(); };
const works = () => fs.readdirSync(path.join(dataDir, 'accessible-work'));

await start();
const one = (await send('/api/projects', { name: 'One' })).id;
const two = (await send('/api/projects', { name: 'Two' })).id;
const runs = await send(`/api/projects/${one}/accessible`, {});
const waits = await send(`/api/projects/${two}/accessible`, {});
eq([runs.waiting, waits.waiting], [undefined, true], 'setup: one runs, one waits');
const three = (await send('/api/projects', { name: 'Three' })).id;
const post = (project) => fetch(`${base}/api/projects/${project}/accessible`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
const refused = await post(three);
eq([refused.status, /^An accessible PDF from your network address is already waiting in line/.test((await refused.json()).error)], [409, true], 'without sign-in an address has one place in line');
eq((await (await post(two)).json()).job, waits.job, 'and whoever asks there for the same branch gets the one that waits');
await until('the copy to be made', () => fs.existsSync(path.join(dataDir, 'accessible-work')) && works().length === 1);
await new Promise((r) => { server.on('exit', r); server.kill('SIGKILL'); });
held = false;
await start();
for (const [project, { job }] of [[one, runs], [two, waits]]) {
  const r = await fetch(`${base}/api/projects/${project}/accessible/${job}`);
  eq([r.status, (await r.json()).error], [404, 'This PDF is no longer known — make it again'], 'a restarted server says so');
}
eq(works(), [], 'the copy is cleared away');
const again = await send(`/api/projects/${two}/accessible`, {});
eq(again.waiting, undefined, 'nobody is in front any more');
await until('it is made', async () => (await (await fetch(`${base}/api/projects/${two}/accessible/${again.job}`)).json()).state === 'done');

await new Promise((r) => { server.on('exit', r); server.kill('SIGKILL'); });
compiler.closeAllConnections();
compiler.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('accessible restart: ok');
process.exit(0);
