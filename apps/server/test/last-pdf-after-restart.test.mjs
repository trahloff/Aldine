/**
 * A server that has restarted remembers no run, but the PDF is still there:
 * compile-status names it (`lastPdf`), of the branch and document asked for,
 * and only when the compiler recorded it as a finished, shown one.
 *
 * The real routes and compiler script, with a latexmk on PATH that ends each
 * run the way the test asks for. A restart is the server's memory of the
 * project's runs dropped; e2e/auth-tests/reader-start.spec.ts restarts a real one.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-last-pdf-')));
const bin = path.join(tmp, 'bin');
const how = path.join(tmp, 'how');
const dataDir = path.join(tmp, 'data');
fs.mkdirSync(bin);
fs.mkdirSync(dataDir);
fs.writeFileSync(path.join(bin, 'latexmk'), `#!/bin/sh
for a in "$@"; do case "$a" in *.tex) base=$(basename "$a" .tex); cd "$(dirname "$a")";; esac; done
out=.aldine-out; mkdir -p "$out"; log=$out/$base.log; pdf=$out/$base.pdf
set -- $(cat "$ALDINE_TEST_HOW")
write() { printf '%%PDF-1.5\\n%s\\n%%%%EOF\\n' "$1" > "$pdf"; echo 'Output written on x.pdf (1 page, 9 bytes).' > "$log"; }
case "$1" in
  good) write "$2";;
  errors) write "$2"; printf './main.tex:3: Undefined control sequence.\\nl.3 \\\\\\\\x\\n' >> "$log"; exit 12;;
  cuts) printf '%%PDF-1.5\\nhalf' > "$pdf"; printf './main.tex:3:  ==> Fatal error occurred, no output PDF file produced!\\n' > "$log"; exit 12;;
esac
`, { mode: 0o755 });

const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => resolve(p)); }); });
Object.assign(process.env, { DATA_DIR: dataDir, META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), COMPILER_URL: `http://127.0.0.1:${port}`, ALDINE_PDF_CHECK: 'off' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'BASE_PATH', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN', 'REMOTE_PROVIDERS']) delete process.env[k];
const compiler = spawn(process.execPath, [path.resolve(here, '../../compiler/server.js')], {
  env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, PORT: String(port), ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0', COMPILE_SANDBOX: 'off', ALDINE_TEST_HOW: how },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((resolve, reject) => {
  compiler.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
  compiler.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
});

const { initDb, closeDb } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const { forgetPdfUrls } = await import('../src/compile.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);
await app.ready();
const post = async (url, payload) => {
  const res = await app.inject({ method: 'POST', url, payload });
  check(res.statusCode < 300, `${url}: ${res.statusCode} ${res.body}`);
  return res.json();
};

try {
  const DOC = '\\documentclass{article}\n\\begin{document}\nx\n\\end{document}\n';
  const { id } = await post('/api/projects', { name: 'Restart', files: { 'main.tex': DOC, 'letters/reply.tex': DOC } });
  const restart = () => forgetPdfUrls(id);
  await post(`/api/projects/${id}/branches`, { name: 'draft', from: 'main' });
  const typeset = async (what, more = {}) => {
    fs.writeFileSync(how, what);
    await new Promise((r) => setTimeout(r, 30)); // newer than the last file, whatever the clock
    return post(`/api/projects/${id}/compile`, { branch: 'main', ...more });
  };
  const status = async (branch = 'main', rootFile = '') => (await app.inject(`/api/projects/${id}/compile-status?branch=${branch}${rootFile && `&rootFile=${encodeURIComponent(rootFile)}`}`)).json();
  const words = async (lastPdf) => (await app.inject(lastPdf.pdfUrl)).body.split('\n')[1];

  eq((await status()).lastPdf, undefined, 'nothing was typeset yet');
  await typeset('good first');
  const known = await status();
  check(known.result && !('lastPdf' in known), 'a run the server remembers is the whole answer');
  await typeset('good letter', { rootFile: 'letters/reply.tex' });
  restart();

  let st = await status();
  eq([st.result, st.running, st.finishedAt], [null, false, null], 'the run itself is forgotten, and that is still said');
  eq([st.lastPdf.rootFile, st.lastPdf.pdfStale, st.lastPdf.pdfErrors], ['main.tex', false, false], 'the PDF is the last run’s, without errors');
  eq(await words(st.lastPdf), 'first', 'and its link serves it');
  eq((await status()).lastPdf, st.lastPdf, 'everyone who asks gets the same link');
  eq(await words((await status('main', 'letters/reply.tex')).lastPdf), 'letter', 'another document has its own');
  eq((await status('draft')).lastPdf, undefined, 'a branch that was never typeset has none');
  eq((await status('nowhere')).lastPdf, undefined, 'nor one that does not exist');
  for (const bad of ['../main.tex', 'letters/../main.tex', '.git/config', 'main.pdf', 'gone.tex']) eq((await status('main', bad)).lastPdf, undefined, `nor ${bad}`);

  // the next run is what counts again
  const run = await typeset('errors second');
  st = await status();
  eq([st.result.runId, 'lastPdf' in st], [run.runId, false], 'a run since the restart is the answer');
  restart();
  st = await status();
  eq([st.lastPdf.pdfStale, st.lastPdf.pdfErrors, await words(st.lastPdf)], [false, true, 'second'], 'a PDF with errors says so');

  await typeset('good third');
  await typeset('cuts');
  restart();
  st = await status();
  eq([st.lastPdf.pdfStale, st.lastPdf.pdfErrors, await words(st.lastPdf)], [true, false, 'third'], 'after a failed run it is the earlier one, called that');

  // what a run that died with the service leaves
  const findOut = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.aldine-out/main.pdf') && !f.includes('draft'));
  const [rel] = findOut(dataDir);
  const pdf = path.join(dataDir, rel);
  const mark = path.join(path.dirname(pdf), '.main.shown');
  const [whole, said] = [fs.readFileSync(pdf), fs.readFileSync(mark, 'utf8')];
  const { atime, mtime } = fs.statSync(pdf);
  const none = async (msg) => eq((await status()).lastPdf, undefined, msg);
  fs.writeFileSync(pdf, whole.subarray(0, 12));
  await none('a PDF being written has another date than the record');
  fs.utimesSync(pdf, atime, mtime);
  await none('and half a PDF is none, whatever its date');
  fs.writeFileSync(pdf, whole);
  await none('nor is one that no run has shown');
  fs.utimesSync(pdf, atime, mtime);
  check((await status()).lastPdf, 'control: with its own date it is there again');

  // what a document can put there itself
  fs.rmSync(mark);
  execFileSync('mkfifo', [mark]);
  await none('a pipe in the record’s place is not waited for');
  fs.rmSync(mark);
  fs.writeFileSync(mark, said);
  fs.renameSync(pdf, `${pdf}.real`);
  fs.symlinkSync(`${pdf}.real`, pdf);
  await none('a link in the PDF’s place is not followed');
} finally {
  compiler.removeAllListeners('exit');
  compiler.kill('SIGKILL');
  await app.close();
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
