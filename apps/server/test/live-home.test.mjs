/**
 * Where the engine of a live document (apps/compiler/livedoc.js) finds its
 * fonts: confined, in a HOME of its own with the project's font cache;
 * unconfined, in the service's HOME, where the ordinary typesets keep theirs.
 * Without one LuaLaTeX opens every font of the system and live pages end.
 * The engines are stand-ins that say their environment and stop.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

if (process.platform !== 'linux') { console.log('live-home: skipped, needs Linux'); process.exit(0); }

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-live-home-')));
const bin = path.join(tmp, 'bin'), home = path.join(tmp, 'home'), data = path.join(tmp, 'data');
const project = path.join(data, 'projects/p');
for (const d of [bin, home, path.join(project, '.aldine-out/.texmf-var-2026')]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(project, 'main.tex'), '\\documentclass{article}\n\\begin{document}\nx\n\\end{document}\n');
for (const engine of ['pdflatex', 'lualatex']) fs.writeFileSync(path.join(bin, engine), '#!/bin/sh\necho "HOME=$HOME TMPDIR=$TMPDIR TEXMFVAR=$TEXMFVAR" >&2\nexit 1\n', { mode: 0o755 });
fs.writeFileSync(path.join(bin, 'latexmk'), '#!/bin/sh\necho stand-in\n', { mode: 0o755 });
// Any library will do for the layer that these engines never use.
const lib = process.report.getReport().sharedObjects.find((f) => /\/libc[.-]/.test(f));

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

async function environments(mode) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.resolve(here, '../../compiler/server.js')], {
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: home, TEXMFVAR: '', PORT: String(port), DATA_DIR: data, LIVE_PAGES_LIB: lib, COMPILE_SANDBOX: mode, ALDINE_THUMBNAILS: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  try {
    await new Promise((resolve, reject) => {
      for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log += d; if (log.includes('listening')) resolve(); });
      child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}\n${log}`)));
      setTimeout(() => reject(new Error(`compiler did not start\n${log}`)), 30_000).unref();
    });
    const said = {};
    for (const engine of ['pdflatex', 'lualatex']) {
      const res = await fetch(`http://127.0.0.1:${port}/live/open`, { method: 'POST', signal: AbortSignal.timeout(30_000), body: JSON.stringify({ projectDir: 'projects/p', rootFile: 'main.tex', engine, rev: 0, look: { pages: [1, 1] } }) });
      const all = Buffer.from(await res.arrayBuffer()).toString('latin1');
      const m = /"reason":"HOME=(\S*) TMPDIR=(\S*) TEXMFVAR=([^\s"]*)"/.exec(all);
      check(m, `${mode}, ${engine}: the stand-in says its environment (${JSON.stringify(all)})`);
      said[engine] = { home: m[1], tmpdir: m[2], var: m[3] };
    }
    return { said, confined: /sandbox=landlock/.test(log) };
  } finally { child.kill(); }
}

const own = /\/aldine-live-[^/]+\//;
try {
  for (const mode of ['off', 'auto']) {
    const { said, confined } = await environments(mode);
    if (mode === 'off') eq(confined, false, 'off is off');
    else if (!confined) console.log('live-home: no Landlock here, so the confined half ran unconfined');
    for (const [engine, e] of Object.entries(said)) {
      check(own.test(e.tmpdir), `${mode}, ${engine}: temporary files go into the session's folder (${e.tmpdir})`);
      if (confined) {
        check(own.test(e.home), `${mode}, ${engine}: a confined engine has a HOME of its own (${e.home})`);
        if (engine === 'lualatex') check(own.test(e.var), `${mode}, ${engine}: with a copy of the project's font cache (${e.var})`);
      } else eq(e.home, home, `${mode}, ${engine}: an unconfined engine has the service's HOME`);
    }
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log('live-home: ok');
