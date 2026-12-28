/**
 * Typesetting a document that is not the project's main one.
 *
 * - The request names it (`rootFile`); a path outside the project, in .git or
 *   .aldine-out, or of anything but a .tex file with a \documentclass is
 *   refused before the compiler hears of it.
 * - Its runs are remembered beside the main document's, never in their place:
 *   compile-status, SyncTeX, Home's typeset mark and the main document itself
 *   stay what they were.
 * - Documents it names in \externaldocument are typeset first, and a problem
 *   with one of them is a warning on this run.
 *
 * Real routes and collab on a throwaway datastore, auth off; the compiler is
 * a mock that writes the PDF it reports.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { check, eq } from './assert.mjs';
import { checkLinear } from './growth.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-typeset-document-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_PDF_CHECK = 'off';
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];

const calls = [];
/** Root file → the labels its runs write, and the .aux files they read. */
const labels = new Map();
const reads = new Map();
/** Root file → .aux files besides its own that its runs write. */
const writes = new Map();
/** As TeX and latexmk do: the .aux file, the files opened, their checksums. A
 *  .aux file that is not there is only named in the log. */
function leave(root, rootFile) {
  const dir = path.join(root, path.dirname(rootFile));
  const base = path.basename(rootFile, '.tex');
  const out = (ext) => path.join(dir, '.aldine-out', `${base}.${ext}`);
  const wanted = (reads.get(rootFile) ?? []).map((n) => `.aldine-out/${n}.aux`);
  const found = wanted.filter((f) => fs.existsSync(path.join(dir, f)));
  fs.writeFileSync(out('aux'), `\\relax\n${typeof labels.get(rootFile) === 'function' ? labels.get(rootFile)() : labels.get(rootFile) ?? ''}\n\\gdef\\run{${Math.random()}}\n`);
  for (const n of writes.get(rootFile) ?? []) fs.writeFileSync(path.join(dir, '.aldine-out', `${n}.aux`), '\\newlabel{far}{{7}{3}}\n');
  fs.writeFileSync(out('fls'), [`PWD ${dir}`, `INPUT ${base}.tex`, ...(wanted.length ? ['INPUT /texlive/xr-hyper.sty'] : []), ...found.map((f) => `INPUT ${f}`), `INPUT .aldine-out/${base}.aux`, ...(writes.get(rootFile) ?? []).map((n) => `OUTPUT .aldine-out/${n}.aux`), ''].join('\n'));
  fs.writeFileSync(out('fdb_latexmk'), [`${base}.tex`, ...found].map((f) => `  "${f}" 1.5 ${fs.statSync(path.join(dir, f)).size} ${crypto.createHash('md5').update(fs.readFileSync(path.join(dir, f))).digest('hex')} ""\n`).join(''));
  fs.writeFileSync(out('log'), 'log');
  return wanted.filter((f) => !found.includes(f)).map((f) => `No file ${path.basename(f)}\n`).join('');
}
/** Root file → what its next run answers instead of a clean one. */
const next = new Map();
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    if (req.method === 'POST') calls.push({ url: req.url, ...body });
    let answer = { ok: true, records: [] };
    if (req.url === '/compile') {
      const dir = path.posix.join(path.posix.dirname(body.rootFile), '.aldine-out');
      const pdf = path.posix.join(dir, `${path.posix.basename(body.rootFile, '.tex')}.pdf`);
      const abs = path.join(process.env.DATA_DIR, body.projectDir, pdf);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, '%PDF-1.5');
      const missing = leave(path.join(process.env.DATA_DIR, body.projectDir), body.rootFile);
      answer = { ok: true, pdf, pdfFresh: true, synctex: pdf.replace(/pdf$/, 'synctex.gz'), synctexFresh: true, log: `ok\n${missing}`, errors: [], durationMs: 5, ...next.get(body.rootFile) };
      next.delete(body.rootFile);
    }
    const buf = Buffer.from(JSON.stringify(answer));
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': buf.length });
    res.end(buf);
  });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
process.env.COMPILER_URL = `http://127.0.0.1:${mock.address().port}`;

const { default: Fastify } = await import('fastify');
const { initDb, closeDb } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const gitops = await import('../src/gitops.ts');
const { activitySnapshot } = await import('../src/activity.ts');
const { compileProject, compileStatus, forgetPdfUrls } = await import('../src/compile.ts');
const { externalDocuments } = await import('../src/externaldocs.ts');

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const doc = (preamble = '') => `\\documentclass{article}\n${preamble}\n\\begin{document}Hi\\end{document}\n`;
const p = await store.createProject('Documents', {
  'main.tex': doc(),
  'cover.tex': doc(),
  'response.tex': doc('\\usepackage{xr-hyper}\n\\externaldocument[ms:]{main}'),
  'part.tex': '% \\documentclass{article}\nNot a document.\n',
  'notes.txt': '\\documentclass{article}',
  'paper/main.tex': doc(),
  'letter.tex': doc('\\externaldocument{paper/main}'),
});
const typeset = (payload) => app.inject({ method: 'POST', url: `/api/projects/${p.id}/compile`, payload: { branch: 'main', ...payload } });
const roots = () => calls.filter((c) => c.url === '/compile').map((c) => c.rootFile);
const signal = await collab.hocuspocus.openDirectConnection(collab.docName(p.id, 'main', collab.FILES_SIGNAL), {});
const stamp = (k) => signal.document.getMap('signal').get(k) || 0;

try {
  // ---- what is refused, and that the compiler never sees it ----
  for (const rootFile of ['../other/main.tex', '/etc/passwd.tex', '.git/config.tex', '.aldine-out/main.tex', 'paper/.aldine-out/x.tex', './cover.tex', 'paper//main.tex',
    'notes.txt', 'part.tex', 'gone.tex', '-pdflatex=x.tex', '$(id).tex', '', 7, ['cover.tex'], { a: 1 }]) {
    const res = await typeset({ rootFile });
    eq(res.statusCode, 400, `${JSON.stringify(rootFile)} is refused`);
    check(res.json().error.length > 10, `with a sentence (${res.json().error})`);
  }
  check(/part\.tex has no \\documentclass/.test((await typeset({ rootFile: 'part.tex' })).json().error), 'a part of a document is refused by what it lacks');
  eq(roots(), [], 'the compiler heard of none of them');
  for (const rootFile of ['../x.tex', '.git/x.tex', 'notes.txt']) {
    const res = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/synctex`, payload: { branch: 'main', direction: 'inverse', page: 1, x: 1, y: 1, rootFile } });
    eq(res.statusCode, 400, `SyncTeX refuses ${rootFile}`);
  }

  // ---- a request let in before a pull began typesets what the pull brought ----
  for (const rootFile of [undefined, 'cover.tex']) {
    const file = path.join(store.branchDir(p.id, 'main'), rootFile ?? 'main.tex');
    const text = fs.readFileSync(file);
    let run;
    await gitops.withRepoLock(p.id, () => collab.rewriteUnderDocs(p.id, 'main', async () => {
      fs.rmSync(file); // git takes it away for a moment
      run = compileProject(p.id, 'main', { rootFile });
      run.catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      eq(roots(), [], `the compiler does not see ${rootFile ?? 'the main document'} half pulled`);
      fs.writeFileSync(file, text);
      return [path.basename(file)];
    }));
    eq((await run).ok, true, 'and then typesets it');
    calls.length = 0;
  }
  forgetPdfUrls(p.id);

  // ---- the main document's state is its own ----
  const main = (await typeset({})).json();
  eq(main.rootFile, 'main.tex', 'without a name the main document is typeset');
  const mark = JSON.stringify(await activitySnapshot([p.id]));
  next.set('cover.tex', { ok: false, errors: [{ type: 'error', line: 3, message: 'Undefined control sequence', file: 'cover.tex' }] });
  const rBefore = stamp('r');
  const cover = (await typeset({ rootFile: 'cover.tex' })).json();
  eq(cover.rootFile, 'cover.tex', 'the named document is typeset');
  check(cover.pdfUrl.includes(encodeURIComponent('.aldine-out/cover.pdf')), 'and its PDF is the result');
  eq((await store.readMeta(p.id)).rootFile, 'main.tex', 'the main document stays');
  eq(compileStatus(p.id, 'main').result.runId, main.runId, 'the branch still reports the main document\'s run');
  eq(compileStatus(p.id, 'main', 'cover.tex').result.runId, cover.runId, 'and the other one\'s under its name');
  const viaRoute = await app.inject({ method: 'GET', url: `/api/projects/${p.id}/compile-status?branch=main&rootFile=cover.tex` });
  eq(viaRoute.json().result.runId, cover.runId, 'through the route too');
  eq(JSON.stringify(await activitySnapshot([p.id])), mark, 'Home does not count its errors for the project');
  check(stamp('r') > rBefore, 'the branch hears that a typeset finished');
  const again = (await typeset({})).json();
  check(again.ok && !again.pdfStale, 'the main document typesets as before');

  // ---- SyncTeX goes to the PDF on screen ----
  await app.inject({ method: 'POST', url: `/api/projects/${p.id}/synctex`, payload: { branch: 'main', direction: 'inverse', page: 1, x: 1, y: 1, compileId: cover.compileId, rootFile: 'cover.tex' } });
  eq(calls.at(-1).rootFile, 'cover.tex', 'a lookup in the other PDF names it');
  const stale = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/synctex`, payload: { branch: 'main', direction: 'inverse', page: 1, x: 1, y: 1, compileId: cover.compileId } });
  eq(stale.statusCode, 409, 'and its run is not mistaken for the main document\'s');

  // ---- the documents it reads page and line numbers from come first ----
  calls.length = 0;
  const response = (await typeset({ rootFile: 'response.tex', mode: 'draft' })).json();
  eq(roots(), ['main.tex', 'response.tex'], 'the paper is typeset before the letter that reads its numbers');
  eq(calls[0].draft, undefined, 'in full: a draft leaves its numbers behind the text');
  eq(calls[1].draft, true, 'the letter as asked');
  eq(response.errors, [], 'nothing to warn about');
  eq([calls[0].spentMs, calls[1].spentMs], [undefined, 5], 'within one time limit');
  eq(response.durationMs, 10, 'both count towards the time used');
  check(compileStatus(p.id, 'main').result.runId > again.runId, 'whoever shows the paper can take over its run');
  next.set('main.tex', { ok: false, errors: [{ type: 'error', line: 1, message: 'x' }] });
  const doubtful = (await typeset({ rootFile: 'response.tex' })).json();
  check(doubtful.ok && doubtful.errors.length === 1 && doubtful.errors[0].type === 'warning' && /numbers from main\.tex may be wrong or old/.test(doubtful.errors[0].message), `errors in the paper are a warning on the letter (${JSON.stringify(doubtful.errors)})`);
  eq([doubtful.errors[0].file, doubtful.errors[0].line, doubtful.errors[0].open], ['main.tex', 1, true], 'which leads to the error and opens the list');
  check(/reported an error: x$/.test(doubtful.errors[0].message), `and says what it is (${doubtful.errors[0].message})`);
  next.set('main.tex', { ok: false, errors: [{ type: 'warning', line: 9, message: 'w' }, { type: 'error', line: null, message: 'y' }, { type: 'error', line: 2, message: 'z', file: 'part.tex' }] });
  const several = (await typeset({ rootFile: 'response.tex' })).json().errors[0];
  check(/reported 2 errors, first: y$/.test(several.message) && several.file === 'main.tex' && several.line === null, `of several the first (${JSON.stringify(several)})`);
  next.set('main.tex', { ok: false, timedOut: true });
  check(/took too long/.test((await typeset({ rootFile: 'response.tex' })).json().errors[0].message), 'and so is a paper that timed out');

  calls.length = 0;
  const letter = (await typeset({ rootFile: 'letter.tex' })).json();
  eq(roots(), ['letter.tex'], 'a document in another folder is out of TeX\'s reach and not typeset');
  check(/same folder/.test(letter.errors[0].message), `which the run says (${letter.errors[0].message})`);

  // ---- from scratch leaves the other documents' output ----
  calls.length = 0;
  await typeset({ rootFile: 'cover.tex', clean: true });
  eq([calls[0].clean, calls[0].keepOthers], [true, true], 'the compiler is told to keep the others');
  await typeset({ clean: true });
  eq([calls[1].clean, calls[1].keepOthers], [true, undefined], 'the main document from scratch clears everything, as before');

  // ---- an agent's run of another document leaves the main one's signals alone ----
  const [ts, td, r] = [stamp('ts'), stamp('td'), stamp('r')];
  await compileProject(p.id, 'main', { agent: true, rootFile: 'response.tex' });
  eq([stamp('ts'), stamp('td')], [ts, td], 'nobody waits for a run of the main document that is not coming');
  check(stamp('r') > r, 'it is announced like anyone\'s');

  // ---- the main document changed since a client asked by name ----
  const meta = await store.readMeta(p.id);
  meta.rootFile = 'cover.tex';
  await store.writeMeta(meta);
  const nowMain = (await typeset({ rootFile: 'cover.tex' })).json();
  eq(compileStatus(p.id, 'main').result.runId, nowMain.runId, 'naming the main document is a typeset of the main document');
  eq(compileStatus(p.id, 'main', 'cover.tex').result.runId, nowMain.runId, 'found under its name too');

  forgetPdfUrls(p.id, 'main');
  eq(compileStatus(p.id, 'main', 'response.tex').result, null, 'forgetting the branch forgets every document');

  // ---- documents the source does not show: named in a macro or a package ----
  const q = await store.createProject('Hidden names', { 'main.tex': doc(), 'response.tex': doc('\\input pre'), 'cover.tex': doc(), 'supp.tex': doc(), 'chap.tex': doc() });
  const run = async (payload) => (await app.inject({ method: 'POST', url: `/api/projects/${q.id}/compile`, payload: { branch: 'main', ...payload } })).json();
  const old = (doc) => !!compileStatus(q.id, 'main', doc).numbersOld;
  labels.set('main.tex', '\\newlabel{a}{{1}{1}}\n\\@input{chap.aux}');
  reads.set('response.tex', ['main']);
  reads.set('cover.tex', ['main']);
  calls.length = 0;
  await run({ rootFile: 'response.tex' });
  eq(roots(), ['response.tex', 'main.tex', 'response.tex'], 'a document only the run shows is typeset, then the letter again');
  calls.length = 0;
  await run({ rootFile: 'response.tex' });
  eq(roots(), ['main.tex', 'response.tex'], 'from then on it comes first');

  // ---- two letters on one paper: neither makes the other old unless the paper's labels changed ----
  await run({ rootFile: 'cover.tex' });
  eq([old('response.tex'), old('cover.tex')], [false, false], 'another run of the paper with the same labels leaves both current');
  labels.set('main.tex', '\\newlabel{a}{{1}{2}}\n\\@input{chap.aux}');
  await run({ rootFile: 'cover.tex' });
  eq([old('response.tex'), old('cover.tex')], [true, false], 'new labels make the letter old that has not read them');
  const { readsOldLabels, labelsHash, documentsRead } = await import('../src/auxfiles.ts');
  const oldOnDisk = (doc) => readsOldLabels(dir, doc);
  const dir = store.branchDir(q.id, 'main');
  eq([await oldOnDisk('response.tex'), await oldOnDisk('cover.tex')], [true, false], 'which the files say as well, without this server\'s memory');
  await run({ rootFile: 'response.tex' });
  eq([old('response.tex'), old('cover.tex')], [false, false], 'and its next run settles it');

  // ---- a main document that reads from another: a warning, no run more ----
  reads.set('main.tex', ['supp', 'chap']);
  await run({ rootFile: 'supp.tex' });
  await run({ rootFile: 'chap.tex' });
  calls.length = 0;
  eq((await run({})).errors, [], 'nothing to say while the supplement is as it was typeset');
  await store.writeFile(q.id, 'main', 'supp.tex', doc('% new'));
  await store.writeFile(q.id, 'main', 'chap.tex', doc('% new'));
  const warned = await run({});
  eq(roots(), ['main.tex', 'main.tex'], 'only the main document is typeset');
  check(warned.ok && warned.errors.length === 1 && /numbers from supp\.tex may be old/.test(warned.errors[0].message), `a changed supplement is a warning, a chapter of its own is not (${JSON.stringify(warned.errors)})`);
  labels.set('supp.tex', '\\newlabel{s}{{1}{9}}');
  await run({ rootFile: 'supp.tex' });
  eq(!!compileStatus(q.id, 'main').numbersOld, true, 'the supplement was typeset with other labels: the main document on screen is out of date');
  eq((await run({})).errors, [], 'and its next typeset reads them');
  eq(compileStatus(q.id, 'main', 'cover.tex').mainDocument, 'main.tex', 'a client that shows a letter learns the main document');

  // ---- a chain: letter ← supp ← paper ----
  const g = await store.createProject('Graphs', Object.fromEntries(['main', 'a', 'b', 'c', 'd'].map((n) => [`${n}.tex`, doc(`% ${n} 0`)])));
  const gdir = store.branchDir(g.id, 'main');
  const names = ['main', 'a', 'b', 'c', 'd'];
  let graph = {};
  const version = {};
  const aux = (n) => { try { return fs.readFileSync(path.join(gdir, '.aldine-out', `${n}.aux`), 'utf8').match(/newlabel\{n\}\{(.*)\}/)?.[1] ?? '?'; } catch { return '?'; } };
  /** What a document's labels are once everything it reads is current. */
  const truth = (n) => `${n}${version[n]}(${graph[n].map(truth).join()})`;
  const setGraph = (edges) => {
    graph = edges;
    for (const n of names) {
      reads.set(`${n}.tex`, graph[n]);
      labels.set(`${n}.tex`, () => `\\newlabel{n}{${n}${version[n]}(${graph[n].map(aux).join()})}`);
    }
  };
  let edits = 0;
  const edit = (n) => { version[n] = ++edits; store.writeFile(g.id, 'main', `${n}.tex`, doc(`% ${n} ${edits}`)); };
  const ask = async (n) => (await app.inject({ method: 'POST', url: `/api/projects/${g.id}/compile`, payload: { branch: 'main', ...(n === 'main' ? {} : { rootFile: `${n}.tex` }) } })).json();
  const reset = () => { fs.rmSync(path.join(gdir, '.aldine-out'), { recursive: true, force: true }); forgetPdfUrls(g.id); names.forEach(edit); };
  setGraph({ main: [], a: ['main'], b: ['a'], c: [], d: [] });
  reset();
  await ask('b');
  edit('main');
  eq((await ask('b')).errors, [], 'the chain is brought up to date');
  eq(aux('b'), truth('b'), 'down to the numbers of the paper');
  setGraph({ main: ['a'], a: ['b'], b: [], c: ['main'], d: [] });
  reset();
  await ask('c');
  edit('b');
  eq((await ask('c')).errors, [], 'also with the main document in the middle');
  eq(aux('c'), truth('c'), 'which is current');
  edit('b');
  check(/numbers from a\.tex may be old/.test((await ask('main')).errors[0]?.message), 'the main document itself warns of what changed two documents away');

  // ---- whatever .aux file is read and not known to be current has a note ----
  setGraph({ main: [], a: ['main'], b: [], c: [], d: [] });
  reset();
  await ask('a');
  store.renameFile(g.id, 'main', 'main.tex', 'paper.tex');
  for (const clean of [false, true]) {
    const r = (await app.inject({ method: 'POST', url: `/api/projects/${g.id}/compile`, payload: { branch: 'main', rootFile: 'a.tex', clean } })).json();
    check(/numbers from main\.tex are old: the file is gone/.test(r.errors[0]?.message), `the paper was renamed, its .aux is still read${clean ? ', from scratch too' : ''} (${JSON.stringify(r.errors)})`);
  }
  reads.set('b.tex', ['b-x']);
  writes.set('b.tex', ['b-x']);
  await ask('b');
  eq((await ask('b')).errors, [], 'an .aux file the document writes itself (\\jobname-x.aux) is no other document\'s');
  reads.set('b.tex', []);
  writes.clear();
  store.renameFile(g.id, 'main', 'paper.tex', 'main.tex');
  edit('main');
  eq((await ask('a')).errors, [], 'back under its name it is typeset and current');

  store.writeFile(g.id, 'main', 'pre.tex', '\\documentclass{article}');
  const inputClass = () => { version.main = ++edits; store.writeFile(g.id, 'main', 'main.tex', `\\input{pre}\n% ${edits}\n\\begin{document}\\end{document}`); };
  inputClass();
  await ask('main');
  await ask('a');
  inputClass();
  eq((await ask('a')).errors, [], 'a paper with its \\documentclass in another file is brought up to date');
  eq(aux('a'), truth('a'), 'though only the run shows it');
  edit('main');

  labels.set('main.tex', () => `\\newlabel{n}{main${version.main}()}\n${Array.from({ length: 600 }, (_, i) => `\\@input{ch${i}.aux}`).join('\n')}`);
  await ask('a');
  edit('main');
  check((await ask('a')).errors.some((e) => /may be old/.test(e.message)), 'a paper with more .aux files than are compared has a note');

  store.writeFile(g.id, 'main', 'chap.tex', 'A chapter.');
  setGraph({ main: [], a: ['main'], b: [], c: ['chap'], d: [] });
  labels.set('main.tex', '\\newlabel{n}{x}\n\\@input{chap.aux}');
  labels.set('a.tex', () => { fs.writeFileSync(path.join(gdir, '.aldine-out', 'chap.aux'), `\\newlabel{c}{${Math.random()}}`); return '\\@input{chap.aux}'; });
  check(/may be wrong in chap\.tex: a\.tex includes it too.*use \\input/.test((await ask('a')).errors[0]?.message), 'a chapter in both says how to end that');
  check(/numbers from chap\.tex may be old: it is not typeset on its own/.test((await ask('c')).errors[0]?.message), 'a chapter named instead of its document is said to be that');
  store.deleteFile(g.id, 'main', 'chap.tex');

  // ---- any graph: a request ends, and a number that may be old has a note ----
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  let warnings = 0;
  for (let round = 0; round < 16; round++) {
    const cyclic = round % 4 === 3;
    setGraph(Object.fromEntries(names.map((n, i) => [n, names.filter((m, k) => m !== n && (cyclic || k < i) && random(2))])));
    reset();
    for (let step = 0; step < 6; step++) {
      if (random(3)) edit(names[random(5)]);
      const n = names[random(5)];
      calls.length = 0;
      const r = await ask(n);
      check(roots().length <= 7, `one request typesets a bounded number of times (${roots()})`);
      const note = r.errors.length > 0 || /No file/.test(r.log) || aux(n).includes('?'); // ?? is a note of its own
      if (note) warnings++;
      if (!cyclic && !note) eq(aux(n), truth(n), `no note, so nothing is old (round ${round}, ${JSON.stringify(graph)})`);
    }
    calls.length = 0;
    for (const n of names) compileStatus(g.id, 'main', `${n}.tex`);
    await new Promise((res) => setTimeout(res, 5));
    eq(calls.length, 0, 'and nothing is typeset that nobody asked for');
  }
  check(warnings > 5 && warnings < 80, `both cases occur (${warnings} of 96 with a note)`);

  // ---- a hostile .aux: bounded, and other requests go on ----
  const out = path.join(gdir, '.aldine-out');
  fs.writeFileSync(path.join(out, 'a.aux'), Array.from({ length: 100_000 }, (_, i) => `\\@input{x${i}.aux}\n`).join(''));
  fs.writeFileSync(path.join(out, 'b.aux'), '\\@input{\n'.repeat(200_000));
  fs.writeFileSync(path.join(out, 'c.fls'), `PWD ${gdir}\nINPUT xr.sty\n${Array.from({ length: 100_000 }, (_, i) => `INPUT .aldine-out/y${i}.aux\n`).join('')}`);
  // CPU time between two turns of the event loop: a turn that is late because the machine is busy holds nothing up
  let longest = 0;
  const cpu = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1000; };
  let last = cpu();
  const beat = setInterval(() => { const t = cpu(); longest = Math.max(longest, t - last); last = t; }, 5);
  const from = cpu();
  await Promise.all([labelsHash(gdir, 'a.tex'), labelsHash(gdir, 'b.tex'), documentsRead(gdir, 'c.tex')]);
  const took = cpu() - from;
  await new Promise((res) => setTimeout(res, 20));
  clearInterval(beat);
  check(longest < 1000, `an .aux with 100,000 inputs holds the server up for ${Math.round(longest)} ms of its ${Math.round(took)} ms at most`);
  eq([await labelsHash(gdir, 'a.tex'), (await documentsRead(gdir, 'c.tex')).complete], [null, false], 'and says that it did not read everything');
  for (const [name, source] of Object.entries({
    'never closed': (n) => '\\externaldocument['.repeat(n),
    'one after the other': (n) => Array.from({ length: n }, (_, i) => `\\externaldocument{n${i}}`).join(''),
  })) checkLinear((n) => { const text = source(n); return () => externalDocuments('x.tex', (f) => (f === 'x.tex' ? text : null)); }, 50_000, `a source with 50,000 of them, ${name}`);

  // ---- reading \externaldocument ----
  const files = {
    'r.tex': '\\input{pre}\n% \\externaldocument{off}\n\\externaldocument [a:][nocite] {main}\n\\externaldocument{main}\\externaldocument{r}\\externaldocument{gone}\\externaldocument{../x}\\externaldocument{\\jobname}\\externaldocument{sub/s}',
    'pre.tex': '\\zexternaldocument*{supp}', 'main.tex': '', 'off.tex': '', 'supp.tex': '', 'sub/s.tex': '',
  };
  eq(externalDocuments('r.tex', (f) => files[f] ?? null), { here: ['main', 'supp'].map((n) => `${n}.tex`), elsewhere: ['sub/s.tex'] }, 'options, zref-xr, included files, comments and names that are no file');
  eq(externalDocuments('sub/r.tex', (f) => ({ 'sub/r.tex': '\\externaldocument{main}\\externaldocument{../top}', 'sub/main.tex': '', 'top.tex': '' })[f] ?? null), { here: ['sub/main.tex'], elsewhere: ['top.tex'] }, 'names are relative to the document');
  console.log('typeset-document: OK');
} finally {
  signal.disconnect?.();
  await app.close();
  await closeDb();
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
