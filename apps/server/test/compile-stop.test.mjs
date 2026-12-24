/**
 * Stopping a typeset, and the other ways a run ends without a PDF to show.
 *
 * - POST /api/projects/:id/compile/stop asks the compiler to stop the named
 *   branch's directory only, and ends the branch's typesets still queued on
 *   this node without sending them; one asked for afterwards runs.
 * - A stopped or timed-out run was killed wherever it was: its PDF is not
 *   shown, the previous one stays with pdfStale.
 * - A compiler that does not answer is a 503 with a sentence, not "fetch
 *   failed".
 * - A typeset that waits for a pull says so on the signal document (`w`), ends
 *   at once when it is stopped or has waited too long, and never starts after.
 * - Every finished run is announced on the branch's signal document: an
 *   agent's as `td`, anyone else's as `r`.
 *
 * Real routes and collab on a throwaway datastore, auth off; the compiler is
 * a mock that answers what the test queues, or holds a typeset until a stop.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-compile-stop-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
// the stand-in compiler answers every request as a typeset: no PDF check after one
process.env.ALDINE_PDF_CHECK = 'off';
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];

const queue = [];
/** What latexmk noted of the files, and whether each run found it. */
let notes = '';
const knew = [];
const compiles = [];
const stops = [];
let holdNext = false;
let held = null;
let answer = 'json';
const send = (res, code, body) => {
  const buf = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, { 'content-type': typeof body === 'string' ? 'text/html' : 'application/json', 'content-length': buf.length });
  res.end(buf);
};
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    if (req.url === '/compile') knew.push(fs.existsSync(notes));
    const body = JSON.parse(raw || '{}');
    if (answer === 'proxy-error') return send(res, 502, '<html>Bad gateway</html>');
    if (req.url === '/stop') {
      stops.push(body);
      const was = held;
      held = null;
      if (was) send(was.res, 200, { ok: false, stopped: true, exitCode: -1, pdf: '.aldine-out/main.pdf', pdfFresh: true, log: '', errors: [], durationMs: 3 });
      return send(res, 200, { ok: true, stopped: was ? 1 : 0 });
    }
    compiles.push(body);
    if (holdNext) { holdNext = false; held = { res, body }; return; }
    send(res, 200, queue.shift() ?? { ok: false, error: 'mock queue empty' });
  });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
process.env.COMPILER_URL = `http://127.0.0.1:${mock.address().port}`;

const { default: Fastify } = await import('fastify');
const { initDb } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const { compileProject, stopTypeset, synctexLookup, typesetRequest, _setPullWait, CompilerUnavailableError } = await import('../src/compile.ts');
const { beginRewrite } = await import('../src/rewriting.ts');

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const doc = '\\documentclass{article}\\begin{document}Hi\\end{document}\n';
const p = await store.createProject('Stop', { 'main.tex': doc });
const other = await store.createProject('Other', { 'main.tex': doc });
// The previous PDF is offered only while its file is on disk.
const pdfOnDisk = path.join(store.branchDir(p.id, 'main'), '.aldine-out', 'main.pdf');
fs.mkdirSync(path.dirname(pdfOnDisk), { recursive: true });
fs.writeFileSync(pdfOnDisk, '%PDF-1.5 placeholder');
notes = path.join(path.dirname(pdfOnDisk), 'main.fdb_latexmk');
const good = { ok: true, pdf: '.aldine-out/main.pdf', pdfFresh: true, synctex: null, synctexFresh: false, log: 'ok', errors: [], durationMs: 5 };
const until = async (cond, what) => {
  const end = Date.now() + 5_000;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

const signal = await collab.hocuspocus.openDirectConnection(collab.docName(p.id, 'main', collab.FILES_SIGNAL), {});
const stamp = (k) => signal.document.getMap('signal').get(k) || 0;

try {
  queue.push({ ...good });
  const first = await compileProject(p.id, 'main');
  eq(first.ok, true, 'a first PDF to fall back on');
  check(stamp('r') > 0, 'a finished run is announced to the branch');
  const rAfterFirst = stamp('r');

  // ---- stop the running typeset, and the one queued behind it ----
  holdNext = true;
  const running = compileProject(p.id, 'main');
  const queued = compileProject(p.id, 'main');
  await until(() => held, 'the typeset to reach the compiler');
  const res = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/compile/stop`, payload: { branch: 'main' } });
  eq(res.statusCode, 200, `the stop route answers (${res.body})`);
  eq(res.json(), { ok: true }, 'with ok');
  eq(stops.map((s) => s.projectDir), [path.relative(process.env.DATA_DIR, store.branchDir(p.id, 'main'))], 'the compiler is asked to stop this branch\'s directory only');
  const stopped = await running;
  eq(stopped.stopped, true, 'the running typeset reports it was stopped');
  eq(stopped.pdfUrl, first.pdfUrl, 'the torso it left is not shown: the previous PDF stays');
  eq(stopped.pdfStale, true, 'flagged as the last successful one');
  eq(stopped.pdfTruncated, true, 'and the file behind it is marked as cut short');
  const callsBefore = compiles.length;
  const skipped = await queued;
  eq(skipped.stopped, true, 'the typeset queued behind it is stopped too');
  eq(compiles.length, callsBefore, 'without being sent to the compiler');
  eq(skipped.pdfUrl, first.pdfUrl, 'it keeps the previous PDF as well');
  check(skipped.runId > stopped.runId, 'each stopped run is a run of its own');

  // A typeset asked for after the stop runs.
  queue.push({ ...good });
  const after = await compileProject(p.id, 'main');
  eq(after.ok, true, 'the next typeset runs normally');
  check(!after.stopped, 'and is not stopped');
  check(stamp('r') > rAfterFirst, 'runs keep being announced');

  // Another project's typesets are not touched by a stop of this one.
  queue.push({ ...good });
  const elsewhere = compileProject(other.id, 'main');
  await stopTypeset(p.id, 'main');
  eq((await elsewhere).ok, true, 'another project\'s typeset runs through a stop of this one');

  // ---- a timed-out run's PDF is not this run's result either ----
  queue.push({ ...good, ok: false, timedOut: true, exitCode: -1, errors: [] });
  const timedOut = await compileProject(p.id, 'main');
  eq(timedOut.pdfUrl, after.pdfUrl, 'a timed-out run keeps the previous PDF on screen');
  eq(timedOut.pdfStale, true, 'and says so');

  // ---- an agent's run is announced as td, not r ----
  const tdBefore = stamp('td'), rBefore = stamp('r');
  queue.push({ ...good });
  await compileProject(p.id, 'main', { agent: true });
  check(stamp('td') > tdBefore, 'an agent run ends with td');
  eq(stamp('r'), rBefore, 'and no r');

  // ---- typesets that wait for a pull ----
  await store.writeFile(p.id, 'main', 'letter.tex', doc);
  const post = (url, payload) => app.inject({ method: 'POST', url: `/api/projects/${p.id}${url}`, payload });
  const soon = (promise, what) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error(`${what} waited for the pull`)), 3_000))]);
  for (const [name, payload] of [['the main document', {}], ['another document', { rootFile: 'letter.tex' }]]) {
    const sent = compiles.length;
    const pulled = beginRewrite(p.id, 'main');
    try {
      const waits = [post('/compile', { branch: 'main', ...payload }), post('/compile', { branch: 'main', ...payload })];
      await until(() => stamp('w') > 0, 'the wait to be announced');
      eq((await soon(app.inject({ method: 'GET', url: `/api/projects/${p.id}/compile-status?branch=main` }), 'the status')).statusCode, 200, 'the status answers during the wait');
      eq((await soon(post('/compile/stop', { branch: 'main' }), 'the stop')).statusCode, 200, `a stop is taken during the wait (${name})`);
      for (const w of waits) eq((await soon(w, 'a stopped typeset')).json().stopped, true, `the waiting typeset ends at once (${name})`);
      eq(stamp('w'), 0, 'nothing is shown as waiting any more');
    } finally { pulled(); }
    await new Promise((r) => setTimeout(r, 200));
    eq(compiles.length, sent, `and does not start once the commits are in (${name})`);
  }
  {
    const pulled = beginRewrite(p.id, 'main');
    queue.push({ ...good });
    const waits = post('/compile', { branch: 'main' });
    await until(() => stamp('w') > 0, 'the wait to be announced');
    pulled();
    eq((await waits).json().ok, true, 'one nobody stopped runs once the commits are in');
    eq(stamp('w'), 0, 'and no longer waits');
  }
  {
    const sent = compiles.length;
    _setPullWait(100);
    const pulled = beginRewrite(p.id, 'main');
    let late;
    try { late = await soon(post('/compile', { branch: 'main' }), 'the time limit'); } finally { pulled(); _setPullWait(50_000); }
    eq(late.statusCode, 503, 'a typeset waits only so long');
    check(/not typeset/.test(late.json().error), `and says it did not run (got ${late.json().error})`);
    await new Promise((r) => setTimeout(r, 100));
    eq(compiles.length, sent, 'nor does it afterwards');
  }
  {
    const sent = compiles.length;
    _setPullWait(1500);
    const pulled = beginRewrite(p.id, 'main');
    const from = Date.now();
    let took;
    try {
      took = await Promise.all([1, 2, 3, 4].map(() => compileProject(p.id, 'main').then(() => { throw new Error('typeset during a pull'); }, (err) => { eq(err.statusCode, 503, 'none is typeset'); return Date.now() - from; })));
    } finally { pulled(); _setPullWait(50_000); }
    check(Math.max(...took) < 2 * 1500, `typesets queued behind one another wait for the same commits once, not each in turn (${took})`);
    eq(compiles.length, sent, 'and none reached the compiler');
  }

  // ---- commits come in while TeX reads the files ----
  {
    const during = async (pull, second, one = {}) => {
      const sent = compiles.length;
      fs.writeFileSync(notes, '');
      holdNext = true;
      const run = compileProject(p.id, 'main');
      await until(() => held, 'the typeset to reach the compiler');
      pull();
      const { res } = held; held = null;
      queue.length = 0;
      if (second) queue.push(second);
      send(res, 200, { ...good, ...one });
      return { result: await soon(run, 'the typeset'), sent: compiles.slice(sent) };
    };
    const pull = (changed) => () => beginRewrite(p.id, 'main')(changed);
    const same = await during(pull(false));
    eq([same.sent.length, same.result.ok], [1, true], 'commits that change no file ask for nothing');
    const mixed = await during(pull(true), { ...good, pdfFresh: false, durationMs: 7 });
    eq(mixed.sent.length, 2, 'files that changed under TeX are typeset again');
    eq(knew.slice(-2), [true, false], 'without what latexmk noted of files that TeX read before they changed');
    eq(mixed.sent[1].spentMs, 5, 'within the time limit of the request');
    check(mixed.result.ok && mixed.result.compileId > same.result.compileId && !mixed.result.pdfStale, 'and the PDF is a new one, also when the second run had nothing to redo');
    eq([mixed.result.durationMs, mixed.result.errors], [12, []], 'both runs count, and there is nothing to warn of');
    const elsewhere = await during(() => beginRewrite(p.id, 'draft')(true));
    eq(elsewhere.sent.length, 1, 'commits on another branch are none of its business');
    let end;
    const waits = during(() => { end = beginRewrite(p.id, 'main'); setTimeout(() => end(true), 300); }, { ...good });
    eq((await waits).sent.length, 2, 'commits still coming in are waited for first');
    _setPullWait(100);
    let hung;
    try { hung = await during(() => { end = beginRewrite(p.id, 'main'); }); } finally { end(); _setPullWait(50_000); }
    const warned = (r) => r.errors.filter((e) => /may mix old and new files/.test(e.message)).length;
    const nothing = await during(() => { end = beginRewrite(p.id, 'main'); setTimeout(() => end(false), 200); });
    eq([nothing.sent.length, nothing.result.ok, nothing.result.errors], [1, true, []], 'git at work that changes no file asks for no second run and no warning');

    check(fs.existsSync(notes), 'and leaves the notes');

    // the first draft left ?? in the PDF, and the second had nothing to redo
    const draft = { draft: true, needsFullRun: true };
    const owes = await during(pull(true), { ...good, draft: true, needsFullRun: false, pdfFresh: false }, draft);
    eq(owes.result.needsFullRun, true, 'a second draft that wrote nothing leaves the full run the first one owes');
    const settled = await during(pull(true), { ...good, draft: true, needsFullRun: false }, draft);
    eq(settled.result.needsFullRun, false, 'one that wrote the PDF anew speaks for it');

    // a second run that cannot finish
    const long = await during(pull(true), { ...good }, { durationMs: 70_000, limitMs: 120_000 });
    eq([long.sent.length, long.result.ok, long.result.pdfStale, warned(long.result)], [1, true, undefined, 1], 'no second run when less time is left than the first took');
    check(!fs.existsSync(notes), 'so the next typeset must not take the files for typeset');
    const cut = async (end2, name, then = () => {}) => {
      const sent = compiles.length;
      const placed = { ...good, synctex: '.aldine-out/main.synctex.gz', synctexFresh: true };
      const before = await compileProject(p.id, 'main', (queue.push(placed), {}));
      holdNext = true;
      const run = compileProject(p.id, 'main');
      await until(() => held, 'the first run');
      pull(true)();
      const one = held; held = null; holdNext = true;
      send(one.res, 200, placed);
      await until(() => held, 'the second run');
      fs.writeFileSync(pdfOnDisk, '%PDF-1.5 tor');
      const two = held;
      if (end2) { held = null; end2(two.res); }
      await then();
      const r = await soon(run, name);
      eq(compiles.length - sent, 3, `${name}: it was tried`);
      eq(fs.readFileSync(pdfOnDisk, 'utf8'), '%PDF-1.5 placeholder', `${name}: the PDF of the first run is back`);
      return { r, before };
    };
    for (const [name, end2] of [
      ['a second run that hits the limit', (res) => send(res, 200, { ...good, ok: false, timedOut: true, exitCode: -1 })],
      ['a compiler gone during the second run', (res) => res.destroy()],
    ]) {
      const { r, before } = await cut(end2, name);
      check(r.ok && !r.timedOut && !r.pdfStale && r.compileId > before.compileId, `${name}: and is this run's result`);
      eq(warned(r), 1, `${name}: with the warning`);
    }
    const { r: halted } = await cut(null, 'a stop during the second run', () => stopTypeset(p.id, 'main'));
    eq([halted.stopped, !!halted.pdfTruncated], [true, false], 'a stop is a stop, and leaves no torso');
    eq((await synctexLookup(p.id, 'main', { compileId: halted.compileId, direction: 'forward', file: 'main.tex', line: 1 })).stale, true, 'the pages on screen are older than the positions on disk, so a jump is refused');
    check(hung.sent.length === 1 && hung.result.ok && /may mix old and new files/.test(hung.result.errors[0]?.message), `ones that never end leave the first PDF with a warning (${JSON.stringify(hung.result.errors)})`);
  }
  {
    const sent = compiles.length;
    const request = typesetRequest();
    await stopTypeset(p.id, 'main');
    eq((await compileProject(p.id, 'main', { request })).stopped, true, 'a stop during a tool call\'s checks counts');
    eq(compiles.length, sent, 'it never reaches the compiler');
  }

  // ---- a compiler that does not answer ----
  answer = 'proxy-error';
  let thrown = null;
  try { await compileProject(p.id, 'main'); } catch (err) { thrown = err; }
  check(thrown instanceof CompilerUnavailableError, `a proxy's error page is the compiler not answering (got ${thrown})`);
  const viaRoute = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/compile`, payload: { branch: 'main' } });
  eq(viaRoute.statusCode, 503, 'the compile route answers 503');
  check(/typesetting service isn’t answering/.test(viaRoute.json().error), `with a sentence (got ${viaRoute.json().error})`);
  answer = 'json';
  await new Promise((r) => mock.close(r));
  mock.closeAllConnections?.();
  const down = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/compile`, payload: { branch: 'main' } });
  eq(down.statusCode, 503, 'a compiler nothing listens for is a 503 too');
  check(!/fetch failed/.test(down.body), `not "fetch failed" (got ${down.body})`);
  const stopDown = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/compile/stop`, payload: { branch: 'main' } });
  eq(stopDown.statusCode, 503, 'stopping against a stopped compiler says so');
  const badBranch = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/compile/stop`, payload: { branch: '../x' } });
  eq(badBranch.statusCode, 400, 'a branch name that is no branch is refused');
  console.log('compile-stop: OK');
} finally {
  signal.disconnect?.();
  await app.close();
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
