/**
 * What an export for submission takes and leaves out (submission.ts), with a
 * stand-in for the compiler: it "typesets" by recording main.tex and the
 * files it \inputs as TeX's own record (.fls) does.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-subexport-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_DATASTORE = 'json';
delete process.env.AUTH_ENABLED;

const compiler = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const { projectDir, rootFile } = JSON.parse(raw);
    const dir = path.join(process.env.DATA_DIR, projectDir, path.dirname(rootFile));
    const out = path.join(dir, '.aldine-out');
    fs.mkdirSync(out, { recursive: true });
    const text = fs.readFileSync(path.join(dir, path.basename(rootFile)), 'utf8');
    const read = [path.basename(rootFile), ...[...text.matchAll(/\\input\{([^}]+)\}/g)].map((m) => `${m[1]}.tex`)];
    fs.writeFileSync(path.join(out, 'main.fls'), [`PWD ${dir}`, ...read.map((f) => `INPUT ${f}`), ''].join('\n'));
    fs.writeFileSync(path.join(out, 'main.pdf'), '%PDF-1.5\n');
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true, pdf: '.aldine-out/main.pdf', pdfFresh: true, log: 'Output written on main.pdf (1 page, 10 bytes).', errors: [] }));
  });
});
await new Promise((r) => compiler.listen(0, '127.0.0.1', r));
process.env.COMPILER_URL = `http://127.0.0.1:${compiler.address().port}`;

const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const { unzip } = await import('../src/unzip.ts');
const { startSubmission } = await import('../src/submission.ts');

const meta = await store.createProject('Tea', {
  'paper/main.tex': '\\documentclass{article}\n\\input{setup}\n\\begin{document}\nTea \\todo{Ada}{is this the right tea?} is hot.\n\\end{document}\n',
  'paper/setup.tex': '\\newcommand{\\todo}[2]{\\textbf{#1: #2}}\n',
  'paper/unused.tex': 'left over\n',
});
await store.updateMeta(meta.id, (m) => ({ ...m, rootFile: 'paper/main.tex' }));
const dir = store.branchDir(meta.id, 'main');
fs.mkdirSync(path.join(dir, 'paper/.papyr-out'));
fs.writeFileSync(path.join(dir, 'paper/.papyr-out/main.pdf'), 'typeset by a version from before the rename');
const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
git('add', '-f', 'paper/.papyr-out/main.pdf');
git('-c', 'user.name=t', '-c', 'user.email=t@example.org', 'commit', '-qm', 'old output');
check(git('ls-files', 'paper/.papyr-out').includes('main.pdf'), 'setup: the old output is tracked');

const job = startSubmission(meta.id, 'main', {}, 'someone');
await job.done;
eq(job.state, 'done', `the export finishes (${job.error ?? ''})`);
eq(job.summary.files, ['paper/main.tex', 'paper/setup.tex'], 'it holds what the document reads');
check(job.summary.omitted.includes('paper/unused.tex'), 'a file the document does not read is named as left out');
check(!job.summary.omitted.some((f) => f.includes('.papyr-out')), 'typeset output from before the rename is not named among them: it is no file of the person’s');
check(git('ls-files', 'paper/.papyr-out').includes('main.pdf') && git('log', '--oneline').trim().split('\n').length === 2, 'and stays in the repository as it was: an export commits no deletion');
eq(job.summary.notes, 1, 'the note is counted');
const zip = unzip(fs.readFileSync(path.join(dir, job.rel)));
eq(zip['paper/main.tex'].toString().includes('right tea?'), false, 'no part of a \\todo with two arguments is left in the text');

compiler.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('submission export: ok');
process.exit(0);
