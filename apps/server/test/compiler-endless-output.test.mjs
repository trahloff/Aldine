/**
 * A document can repeat an error without end. The compile service then ends
 * the typeset long before its time limit, names the first problem, leaves no
 * huge log in the project, and goes on serving the others.
 *
 * The real compiler script, with a latexmk on PATH that only prints.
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
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-compiler-endless-')));
const dataDir = path.join(tmp, 'data');
const bin = path.join(tmp, 'bin');
fs.mkdirSync(bin);
// Both to the log and to the terminal, as TeX does; in the project "log" to the log alone, then it ends.
fs.writeFileSync(path.join(bin, 'latexmk'), `#!${process.execPath}
const fs = require('fs');
const isLogOnly = process.cwd().endsWith('/log');
const log = fs.openSync('.aldine-out/main.log', 'w');
const lines = 'main.tex:3: Undefined control sequence.\\nl.3 \\\\nothing\\n\\n'.repeat(20_000);
fs.writeSync(log, 'main.tex:2: LaTeX Error: The first one.\\nl.2 \\\\first\\n\\n');
for (let i = 0; !isLogOnly || i < 30; i++) {
  fs.writeSync(log, lines);
  if (!isLogOnly) fs.writeSync(1, lines);
}
fs.writeSync(log, 'main.tex:9: LaTeX Error: The last one.\\nl.9 \\\\last\\n\\n');
process.exit(12);
`, { mode: 0o755 });
for (const name of ['both', 'log']) {
  fs.mkdirSync(path.join(dataDir, 'projects', name), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'projects', name, 'main.tex'), '\\documentclass{article}\\begin{document}x\\end{document}\n');
}

const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => resolve(p)); }); });
const child = spawn(process.execPath, [compilerJs], {
  env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, PORT: String(port), DATA_DIR: dataDir, ALDINE_PREAMBLE_CACHE: '0', COMPILE_TIMEOUT_MS: '100000', COMPILE_SANDBOX: 'off' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
try {
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 20_000).unref();
  });
  const typeset = async (name) => (await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: `projects/${name}`, rootFile: 'main.tex' }) })).json();
  const sizeOf = (name) => fs.statSync(path.join(dataDir, 'projects', name, '.aldine-out', 'main.log')).size;

  const both = await typeset('both');
  check(both.ok === false && both.timedOut === true && both.durationMs < 90_000, `an endless typeset is cut short before the time limit (${both.durationMs} ms)`);
  eq(both.errors.map((e) => [e.line, e.message.split('.')[0]]), [[2, 'LaTeX Error: The first one'], [3, 'Undefined control sequence'], [null, 'Typesetting was stopped: TeX repeated its messages without end']], 'the first problem comes first, a repeated one once, and why it stopped last');
  check(sizeOf('both') <= 1_000_000, 'no huge log stays in the project');

  const log = await typeset('log');
  check(log.timedOut === false && log.errors.some((e) => e.message.includes('The first one')) && log.log.includes('The last one'), 'of a huge log both ends are read');
  check(sizeOf('log') <= 1_000_000, 'and it is cut on the disk');
  console.log('compiler-endless-output: OK');
} finally {
  child.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
}
