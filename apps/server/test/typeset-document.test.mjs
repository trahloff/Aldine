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
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-typeset-document-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_PDF_CHECK = 'off';
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];

const calls = [];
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
      answer = { ok: true, pdf, pdfFresh: true, synctex: pdf.replace(/pdf$/, 'synctex.gz'), synctexFresh: true, log: 'ok', errors: [], durationMs: 5, ...next.get(body.rootFile) };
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
  eq(response.reads, ['main.tex'], 'the run says whose numbers it read');
  eq(again.reads, undefined, 'the main document\'s says nothing of the kind');
  eq(response.durationMs, 10, 'both count towards the time used');
  check(compileStatus(p.id, 'main').result.runId > again.runId, 'whoever shows the paper can take over its run');
  next.set('main.tex', { ok: false, errors: [{ type: 'error', line: 1, message: 'x' }] });
  const doubtful = (await typeset({ rootFile: 'response.tex' })).json();
  check(doubtful.ok && doubtful.errors.length === 1 && doubtful.errors[0].type === 'warning' && /numbers from main\.tex may be wrong or old/.test(doubtful.errors[0].message), `errors in the paper are a warning on the letter (${JSON.stringify(doubtful.errors)})`);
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
