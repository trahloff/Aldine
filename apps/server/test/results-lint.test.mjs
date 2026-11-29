/**
 * Results linked to the text (docs/RESULTS.md): figures without a RESULTS.md
 * row, \result keys without a value, outputs that do not exist or no longer
 * match their Output SHA-256, and outputs or checksums an assistant changed.
 *
 * In-memory MCP transport against real stores; env is set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-results-lint-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_PUBLIC_URL', 'REMOTE_PROVIDERS', 'TEMPLATE_REPOS']) delete process.env[k];

const { initDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const gitops = await import('../src/gitops.ts');
const { scanTex, outputPaths, resultsRows, lintResultsText, graphicFile, resultsWarnings, sha256Of } = await import('../src/results-lint.ts');
const { createMcpServer } = await import('../src/mcp/server.ts');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');

// ---- the TeX scan ----
const TEX = [
  '\\graphicspath{{figures/}{img/}}',
  '\\includegraphics[width=\\linewidth]{fig1}',
  '\\includegraphics*[trim={0 0 1cm 0}, clip]{plots/fig2.png} % \\includegraphics{commented}',
  'Accuracy \\result{acc} and \\result {n_test}; \\results{not-a-use} \\resultdef{local}{1\\,\\%}',
  '\\verb|\\result{verb}| \\begin{verbatim}',
  '\\includegraphics{inside-verbatim}',
  '\\end{verbatim} 50\\% \\result{after-percent}',
  '\\includegraphics',
  '  {split-line}',
  '\\includegraphics{\\figdir/x.pdf}',
].join('\n');
const scan = scanTex(TEX);
eq(scan.graphics, [{ line: 2, target: 'fig1' }, { line: 3, target: 'plots/fig2.png' }, { line: 8, target: 'split-line' }], 'figures: options, star, a line break; not in comments, \\verb or verbatim; a macro path is skipped');
eq(scan.results, [{ line: 4, key: 'acc' }, { line: 4, key: 'n_test' }, { line: 7, key: 'after-percent' }], 'results: \\result only, not \\results or \\resultdef, and an escaped % is no comment');
eq([...scan.defs], [['local', { line: 4, value: '1\\,\\%' }]], 'a \\resultdef in the text counts as a definition');
eq(scan.graphicspath, ['figures/', 'img/'], '\\graphicspath folders');

// linear whatever the input looks like
for (const text of [
  '\\result{'.repeat(50_000), '\\resultdef{a}{'.repeat(30_000), `\\includegraphics[${'{'.repeat(200_000)}`,
  `\\begin{${'x'.repeat(200_000)}`, '%'.repeat(200_000), `\\verb|${'a'.repeat(200_000)}`, `${'\\\\'.repeat(100_000)}`,
]) {
  const t0 = performance.now();
  scanTex(text);
  const ms = performance.now() - t0;
  check(ms < 150, `a hostile ${text.length}-character file scans in under 150 ms (took ${ms.toFixed(1)} ms)`);
}

// ---- RESULTS.md ----
eq(outputPaths('Figure 1 (`figures/fig1.pdf`)'), ['figures/fig1.pdf'], 'backticks name the file');
eq(outputPaths('[fig](./figures/a.png), table.csv'), ['figures/a.png'], 'a link target, when there are no backticks');
eq(outputPaths('Table 2, out/table.csv; ../escape.pdf'), ['out/table.csv'], 'bare words with an extension; nothing out of the project');
eq(outputPaths('Headline numbers'), [], 'a description names no file');
const OLD = '| Output | Made by | Inputs | Raw data (location, SHA-256) |\n|---|---|---|---|\n| `fig1.pdf` | plot.py | data.csv | s3://x, ' + 'a'.repeat(64) + ' |\n';
eq(resultsRows(OLD), [{ line: 3, outputs: ['fig1.pdf'], sha: '', checksums: ['a'.repeat(64)] }], 'an old table without Output SHA-256 still reads');
const NEW = '| Output | Output SHA-256 | Made by |\n|---|---|---|\n| `fig1.pdf` | `' + 'B'.repeat(64) + '` | plot.py |\n| | | |\n';
eq(resultsRows(NEW), [{ line: 3, outputs: ['fig1.pdf'], sha: 'B'.repeat(64), checksums: ['b'.repeat(64)] }], 'the Output SHA-256 column, in backticks or not');
eq(resultsRows('```\n| Output |\n|---|\n| `x.pdf` |\n```\n'), [], 'a table in a code block is an example');

// ---- the text checks ----
const files = new Set(['main.tex', 'figures/fig1.pdf', 'plots/fig2.png', 'results/values.tex', 'img/logo.jpg']);
const exists = (p) => files.has(p);
eq(graphicFile('fig1', '', ['figures/', 'img/'], exists), 'figures/fig1.pdf', 'a name without extension, through \\graphicspath');
eq(graphicFile('logo', '', ['figures/', 'img/'], exists), 'img/logo.jpg', 'the next folder and extension');
const results = '| Output | Made by |\n|---|---|\n| `figures/fig1.pdf` | plot.py |\n| fig2.png | plot.py |\n| `out/gone.csv` | stats.R |\n| `figures/fig1.pdf` (wrong) | x |\n';
let w = lintResultsText({
  tex: new Map([['main.tex', '\\graphicspath{{figures/}{img/}}\n\\includegraphics{fig1}\n\\includegraphics{plots/fig2.png}\n\\includegraphics{logo}\n\\result{acc} \\result{missing}\n'],
    ['results/values.tex', '\\resultdef{acc}{93.2\\,\\%}\n']]),
  results, rootDir: '', files,
});
eq(w, [
  { path: 'main.tex', line: 4, message: 'Figure img/logo.jpg has no row in RESULTS.md: add the script or command that makes it' },
  { path: 'main.tex', line: 5, message: 'Result “missing” is not defined in results/values.tex: run the script that writes it, or check the key' },
  { path: 'RESULTS.md', line: 5, message: 'Output out/gone.csv is not in the project: make it, or fix the path' },
], 'a figure without a row, an undefined key, a missing output; the path, a bare file name and a missing extension match a row');
w = lintResultsText({ tex: new Map([['main.tex', '\\result{acc}\n']]), results: '', rootDir: '', files: new Set() });
eq(w.map((x) => x.message), ['Result “acc” has no value: results/values.tex does not exist yet; run the script that writes it'], 'without values.tex, every key says so');
w = lintResultsText({ tex: new Map([['paper/main.tex', '\\includegraphics{figs/a}\n']]), results: '| Output |\n|---|\n| `figs/a.pdf` |\n', rootDir: 'paper', files: new Set(['paper/figs/a.pdf']) });
eq(w, [], 'paths from the root file\'s folder, for the figure and the output');
w = lintResultsText({ tex: new Map(), results: '| Output | Output SHA-256 |\n|---|---|\n| `a.pdf` | abc |\n', rootDir: '', files: new Set(['a.pdf']) });
eq(w.map((x) => x.message), ['This Output SHA-256 is not a checksum: write the 64 characters `shasum -a 256 <file>` prints'], 'a checksum cell that is no checksum');

// ---- hashing is cached by size and mtime ----
const hf = path.join(tmp, 'h.bin');
fs.writeFileSync(hf, 'one');
const t = new Date('2026-01-01T00:00:00Z');
fs.utimesSync(hf, t, t);
const h1 = await sha256Of(hf);
eq(h1.hash, crypto.createHash('sha256').update('one').digest('hex'), 'the SHA-256 of the bytes');
fs.writeFileSync(hf, 'two');
fs.utimesSync(hf, t, t);
eq((await sha256Of(hf)).hash, h1.hash, 'same size and mtime: the kept hash, the file is not read again');
fs.utimesSync(hf, new Date(), new Date());
eq((await sha256Of(hf)).hash, crypto.createHash('sha256').update('two').digest('hex'), 'a new mtime reads it again');

// ---- through the server ----
const ada = await auth.register('ada@example.com', 'password123', 'Ada');
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await createMcpServer({ user: { id: ada.id, email: ada.email, name: ada.name }, tokenScope: { tokenId: 't-ada', projectIds: null, clientName: 'Claude Code' } }, '').connect(serverSide);
const client = new Client({ name: 'results-lint-test', version: '0.0.0' });
await client.connect(clientSide);
const call = async (name, args) => {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content[0].text;
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { isError: !!res.isError, body };
};

let r = await call('create_project', { name: 'Egg results', template: 'article-memory' });
const id = r.body.id;
const wt = await gitops.ensureWorktree(id, 'main');
check(fs.existsSync(path.join(wt, 'aldine-results.sty')) && fs.existsSync(path.join(wt, 'results/values.tex')), 'the template ships the package and a values file');
check(/\| Output \| Output SHA-256 \|/.test(fs.readFileSync(path.join(wt, 'RESULTS.md'), 'utf8')), 'and the Output SHA-256 column');
eq(await resultsWarnings(id, 'main'), [], 'a fresh project from the template has no results warnings');

const person = (msg) => execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', 'commit', '-qam', msg], { cwd: wt });
const add = (rel, data) => { fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true }); fs.writeFileSync(path.join(wt, rel), data); execFileSync('git', ['add', rel], { cwd: wt }); };
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
add('figures/brine.png', 'PNG-1');
add('tables/eggs.csv', 'egg,floats\n1,yes\n');
const main = fs.readFileSync(path.join(wt, 'main.tex'), 'utf8').replace('\\section{Conclusion}', '\\includegraphics{figures/brine}\n\\section{Conclusion}');
fs.writeFileSync(path.join(wt, 'main.tex'), main);
person('Figure and table');
const figLine = main.split('\n').indexOf('\\includegraphics{figures/brine}') + 1;
w = await resultsWarnings(id, 'main');
eq(w, [{ path: 'main.tex', line: figLine, message: 'Figure figures/brine.png has no row in RESULTS.md: add the script or command that makes it' }], 'the figure without a row');

const resultsPath = path.join(wt, 'RESULTS.md');
const rows = `| \`figures/brine.png\` | ${sha('PNG-1')} | plot.py | eggs.csv | |\n| \`tables/eggs.csv\` | ${sha('egg,floats\n1,yes\n')} | count.py | lab notes | |\n`;
fs.writeFileSync(resultsPath, fs.readFileSync(resultsPath, 'utf8') + rows);
person('Results rows');
eq(await resultsWarnings(id, 'main'), [], 'rows with matching checksums: no warnings');
const rl = fs.readFileSync(resultsPath, 'utf8').split('\n');
const figRow = rl.findIndex((l) => l.includes('figures/brine.png')) + 1;
const csvRow = rl.findIndex((l) => l.includes('tables/eggs.csv')) + 1;

fs.writeFileSync(path.join(wt, 'figures/brine.png'), 'PNG-2');
w = await resultsWarnings(id, 'main');
eq(w, [{ path: 'RESULTS.md', line: figRow, message: 'figures/brine.png no longer matches its Output SHA-256: rerun its script and update the checksum, or find out what changed it' }], 'a changed output is flagged before anyone commits it');
fs.writeFileSync(resultsPath, fs.readFileSync(resultsPath, 'utf8').replace(sha('PNG-1'), sha('PNG-2')));
person('Rerun plot.py');
eq(await resultsWarnings(id, 'main'), [], 'the person reruns and updates the checksum');

// an assistant changes an output, then a checksum
r = await call('write_file', { project: id, path: 'tables/eggs.csv', content: 'egg,floats\n1,yes\n2,yes\n', message: 'Add egg 2' });
check(!r.isError, `the assistant writes the output (got ${JSON.stringify(r.body)})`);
w = await resultsWarnings(id, 'main');
eq(w.map((x) => [x.line, x.message.replace(/ in [0-9a-f]{7}:/, ' in <c>:')]), [
  [csvRow, 'tables/eggs.csv no longer matches its Output SHA-256: rerun its script and update the checksum, or find out what changed it'],
  [csvRow, 'tables/eggs.csv was last changed by an assistant (Claude Code) in <c>: check it came from its script'],
], 'the assistant-changed output is flagged, and it no longer matches');
r = await call('edit_file', { project: id, path: 'RESULTS.md', edits: [{ quote: sha('egg,floats\n1,yes\n'), replacement: sha('egg,floats\n1,yes\n2,yes\n') }], message: 'Update the checksum' });
check(!r.isError, `the assistant updates the checksum (got ${JSON.stringify(r.body)})`);
w = await resultsWarnings(id, 'main');
eq(w.map((x) => [x.line, x.message.replace(/ in [0-9a-f]{7}:/, ' in <c>:')]), [
  [csvRow, 'tables/eggs.csv was last changed by an assistant (Claude Code) in <c>: check it came from its script'],
  [csvRow, 'A checksum in this row was written by an assistant (Claude Code) in <c>: check it against the file yourself'],
], 'a checksum an assistant wrote is flagged; the file matches it now');
r = await call('edit_file', { project: id, path: 'RESULTS.md', edits: [{ quote: '| plot.py | eggs.csv |', replacement: '| plot.py | eggs.csv, run 2 |' }], message: 'Name the run' });
check(!r.isError, 'the assistant edits another cell of a row a person checksummed');
eq((await resultsWarnings(id, 'main')).filter((x) => x.line === figRow), [], 'an assistant editing another cell leaves the person\'s checksum theirs');

// the person regenerates and commits: the warnings go
fs.writeFileSync(path.join(wt, 'tables/eggs.csv'), 'egg,floats\n1,yes\n2,yes\n');
fs.writeFileSync(resultsPath, fs.readFileSync(resultsPath, 'utf8').replace('| count.py |', '| count.py (Ada) |'));
execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', 'commit', '-q', '--allow-empty', '-am', 'Rerun count.py'], { cwd: wt });
fs.appendFileSync(path.join(wt, 'tables/eggs.csv'), '');
execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', 'commit', '-q', '--allow-empty', '-m', 'noop'], { cwd: wt });
w = await resultsWarnings(id, 'main');
eq(w.map((x) => x.message.slice(0, 30)), ['tables/eggs.csv was last chang'], 'an empty commit does not change who last changed the file');
fs.writeFileSync(path.join(wt, 'tables/eggs.csv'), 'egg,floats\n1,yes\n2,yes\n\n');
fs.writeFileSync(resultsPath, fs.readFileSync(resultsPath, 'utf8').replace(sha('egg,floats\n1,yes\n2,yes\n'), sha('egg,floats\n1,yes\n2,yes\n\n')));
person('Rerun count.py');
eq(await resultsWarnings(id, 'main'), [], 'once the person writes the output and its checksum, nothing is flagged');

// a result key the text uses and values.tex lacks
fs.writeFileSync(path.join(wt, 'main.tex'), fs.readFileSync(path.join(wt, 'main.tex'), 'utf8').replace('\\section{Conclusion}', 'We found \\result{n-eggs} eggs.\n\\section{Conclusion}'));
w = await resultsWarnings(id, 'main');
eq(w.map((x) => [x.path, x.message]), [['main.tex', 'Result “n-eggs” is not defined in results/values.tex: run the script that writes it, or check the key']], 'an undefined key');
fs.rmSync(path.join(wt, 'RESULTS.md'));
eq(await resultsWarnings(id, 'main'), [], 'no RESULTS.md, no results checks');

await client.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Results lint: ALL PASSED');
process.exit(0);
