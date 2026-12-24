/**
 * The check on a finished changes PDF (changes.ts, printedwords.ts): both
 * versions are typeset too, and a word of the marked-up PDF that neither has
 * is reported with its page. What cannot be checked is said, and never holds
 * the PDF back. A file written to take long stops at the limit, while other
 * requests are answered.
 *
 * A stand-in compiler answers; its "PDFs" are their text. The real one is
 * covered by pdf-check-compiler.test.mjs and e2e 125.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-changes-check-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_PDF_CHECK = 'off';
process.env.ALDINE_CHANGES_COMPARE_MS = '3000';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'AUTH_ENABLED', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_PUBLIC_URL', 'REMOTE_PROVIDERS', 'TEMPLATE_REPOS']) delete process.env[k];

const { unknownWords } = await import('../src/printedwords.ts');

// ---- words ----
const unknown = (marked, ...others) => unknownWords([].concat(marked), others.map((o) => [].concat(o)))?.map((p) => [p.page, ...p.words]);
const OLD = 'The kiln was heated slowly.';
const NEW = 'The oven was heated overnight.';
eq(unknown('The kiln oven was heated slowly overnight.', OLD, NEW), [], 'words of either version are known');
eq(unknown(['The kiln oven.', 'Ask Beatrix about the kiln.'], OLD, NEW), [[2, 'Ask', 'Beatrix', 'about']], 'others are named, with their page');
for (const [what, marked, ...others] of [
  ['hyphenated in the marked-up PDF', 'It was heat-\ned overnight', OLD, NEW],
  ['hyphenated in the version', 'It was heated', 'It was hea-\nted'],
  ['a hyphen of its own at a line end', 'a well-\nknown kiln', 'a well-known kiln'],
  ['a word broken over two pages', ['the ther-', 'mometer reads'], 'the thermometer reads'],
  ['a word broken over two pages of the version', 'the thermometer reads', ['the ther-', '12\nmometer reads']],
  ['a ligature', 'the ﬁne eﬀect', 'the fine effect'],
  ['an accent of its own', 'Go\u0308rlitz', 'Görlitz'],
  ['capitals', 'RESULTS', 'Results'],
  ['a deleted word that touches the new one', 'kilnoven', OLD, NEW],
  ['a deleted word that touches the new ones on both sides', 'heatedkilnoven', OLD, NEW],
  ['a short one set again', 'the RFRF/baseband', 'the RF/baseband'],
  ['short ones in capitals', 'an RFIF chain', 'an RF chain', 'an IF chain'],
  ['numbers, missing references and formulas', '12.7 [?] ?? xβ z2 (b)', 'x'],
  ['a note letter before its text', 'bhttps://example.org', 'ahttps://example.org'],
  ['a note letter after a word', 'the kilna was', 'the kiln was'],
  ['letters set apart in the version', 'thermocouple', 'thermo couple'],
  ['the rest of a word on another line', 'thermo\ncouple grid', 'thermocouple grid'],
]) eq(unknown(marked, ...others), [], what);
eq(unknown('some onto', 'me so to on'), [[1, 'some', 'onto']], 'two short words do not make a third');
eq(unknown('A \u4e00\u4e8c\u4e09\u4e00\u4e8c\u4e09\u4e00\u4e8c\u4e09 kiln', 'kiln'), undefined, 'a script without blanks is not judged');
eq(unknown(Array.from({ length: 30 }, (_, n) => `zq${'abcdefghij'[n % 10]}x${'klm'[n % 3]}`).join(' '), 'Other words entirely'), undefined, 'text that means nothing is not judged');
eq([unknown('', OLD, NEW), unknown('\u0001\u0002 12', OLD, NEW), unknown('The kiln', OLD, '')], [undefined, undefined, undefined], 'a PDF without a readable word is not called clean');

// ---- the stand-in compiler ----
/** What the PDF of a copy ('new', 'earlier', 'current') says; null: it does not typeset. */
let says = {};
let reads = (pdf) => ({ ok: true, complete: true, pages: 1, text: [{ n: 1, text: pdf }] });
const typeset = [];
let onCompile = () => {};
const compilerServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : {};
    const send = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const dir = path.join(process.env.DATA_DIR, body.projectDir ?? '');
    if (req.url === '/latexdiff') { fs.copyFileSync(path.join(dir, body.new), path.join(dir, body.out)); return send({ ok: true }); }
    if (req.url === '/compile') {
      const copy = path.basename(dir);
      typeset.push(copy);
      onCompile(copy);
      const text = says[copy];
      if (text === null) return send({ ok: false, pdf: null, errors: [{ type: 'error', message: 'Broken' }], log: '' });
      const pdf = `.aldine-out/${path.basename(body.rootFile, '.tex')}.pdf`;
      fs.mkdirSync(path.join(dir, '.aldine-out'), { recursive: true });
      fs.writeFileSync(path.join(dir, pdf), text);
      return send({ ok: true, pdf, pdfFresh: true, pdfComplete: true, log: '', errors: [], durationMs: 1 });
    }
    if (req.url === '/pdf-check') {
      check(body.text === true, 'only the text is asked for');
      return send(reads(fs.readFileSync(path.join(dir, body.pdf), 'utf8')));
    }
    send({ ok: true });
  });
});
await new Promise((r) => compilerServer.listen(0, '127.0.0.1', r));
process.env.COMPILER_URL = `http://127.0.0.1:${compilerServer.address().port}`;

const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const { registerRoutes } = await import('../src/routes.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);
const base = await app.listen({ port: 0, host: '127.0.0.1' });

const doc = (b) => `\\documentclass{article}\n\\begin{document}\n${b}\n\\end{document}\n`;
const { id } = await store.createProject('Changes check', { 'main.tex': doc(OLD) });
const save = async (text) => {
  await store.writeFile(id, 'main', 'main.tex', text);
  await gitops.commitAll(id, 'main', 'Save');
  return gitops.branchHead(id, 'main');
};
const first = await save(doc(`${OLD} One.`));
await save(doc(NEW));
const run = async (since = first) => {
  typeset.length = 0;
  const res = await fetch(`${base}/api/projects/${id}/changes-pdf`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ since }) });
  let job = await res.json();
  check(res.status === 202, JSON.stringify(job));
  while (job.state === 'running') { await new Promise((r) => setTimeout(r, 50)); job = await (await fetch(`${base}/api/projects/${id}/changes-pdf/${job.job}`)).json(); }
  return job;
};

says = { new: 'The kiln oven was heated.', earlier: OLD, current: NEW };
eq((await run()).check, { state: 'clean' }, 'nothing but words of the two versions');
eq(typeset, ['new', 'earlier', 'current'], 'both versions are typeset, one after the other');
// the branch's own PDF, typeset from a later text than the one compared
const dir = path.join(process.env.DATA_DIR, 'projects', id);
const own = (text, printed) => {
  fs.mkdirSync(path.join(dir, '.aldine-out'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.aldine-out/.aldine-run'), '');
  fs.writeFileSync(path.join(dir, '.aldine-out/main.fdb_latexmk'), `  "main.tex" 1.0 ${Buffer.byteLength(text)} ${crypto.createHash('md5').update(text).digest('hex')} ""\n`);
  fs.writeFileSync(path.join(dir, '.aldine-out/main.pdf'), printed);
};
own(doc(NEW), NEW);
eq([(await run()).check, typeset], [{ state: 'clean' }, ['new', 'earlier']], 'the PDF at hand is used');
says.new = 'The kiln oven. Ask Beatrix.';
onCompile = (copy) => { if (copy !== 'new') return; const later = doc(`${NEW} Ask Beatrix.`); fs.writeFileSync(path.join(dir, 'main.tex'), later); own(later, `${NEW} Ask Beatrix.`); };
let job = await run();
eq([job.check.state, typeset], ['unknown-words', ['new', 'earlier', 'current']], 'one typeset from another text meanwhile is not');
fs.writeFileSync(path.join(dir, 'main.tex'), doc(NEW));
own(doc(NEW), NEW);
onCompile = (copy) => { if (copy !== 'earlier') return; const later = doc(`${NEW} Ask Beatrix.`); fs.writeFileSync(path.join(dir, 'main.tex'), later); own(later, `${NEW} Ask Beatrix.`); };
job = await run();
eq([job.check.state, typeset], ['unknown-words', ['new', 'earlier', 'current']], 'nor one replaced while the earlier version is typeset');
// edited, a run begun, and put back: its first pass has written the PDF of the edit, the record is the last run's
fs.writeFileSync(path.join(dir, 'main.tex'), doc(NEW));
onCompile = (copy) => {
  if (copy !== 'earlier') return;
  fs.writeFileSync(path.join(dir, 'main.tex'), doc(NEW));
  own(doc(NEW), `${NEW} Ask Beatrix.`);
  const began = Date.now() / 1000 - 5;
  fs.utimesSync(path.join(dir, 'main.tex'), began + 2, began + 2);
  fs.utimesSync(path.join(dir, '.aldine-out/.aldine-run'), began, began);
};
job = await run();
eq([job.check.state, typeset], ['unknown-words', ['new', 'earlier', 'current']], 'nor that of a run going on whose edit was put back');
onCompile = () => {};
fs.writeFileSync(path.join(dir, 'main.tex'), doc(NEW));
fs.rmSync(path.join(dir, '.aldine-out'), { recursive: true, force: true });
job = await run();
eq(job.check, { state: 'unknown-words', pages: [{ page: 1, words: ['Ask', 'Beatrix'], more: 0 }] }, 'words of neither are reported');
check(job.state === 'done' && !!job.url, 'with the PDF');
says.earlier = null;
eq((await run()).check, { state: 'not-made', why: 'earlier' }, 'the earlier version does not typeset');
says = { new: 'The kiln.', earlier: OLD, current: null };
job = await run();
eq([job.state, job.check], ['done', { state: 'not-made', why: 'current' }], 'nor the current one');
says.current = NEW;
reads = (pdf) => ({ ok: true, complete: true, words: [], items: [], sha256: 'x', pdf });
eq((await run()).check, { state: 'not-made', why: 'text' }, 'a compiler without the text mode');
reads = () => ({ ok: true, complete: false, notChecked: 'x', pages: 2, text: [{ n: 1, text: 'The kiln.' }] });
eq((await run()).check, { state: 'not-made', why: 'text' }, 'a PDF read only in part');

// ---- a file that takes long to read ----
const hostile = await save(doc(`${Array.from({ length: 12_000 }, (_, n) => `\\newif\\ifq${String(n).replace(/\d/g, (d) => 'abcdefghij'[d])}`).join('\n')}\n`));
await save(doc(NEW));
let longest = 0;
let answered = 0;
let running = true;
const others = (async () => {
  while (running) {
    const t = Date.now();
    const res = await fetch(`${base}/api/projects/${id}/files?branch=main`);
    check(res.status === 200, 'another request is answered');
    longest = Math.max(longest, Date.now() - t);
    answered++;
  }
})();
job = await run(hostile);
running = false;
await others;
eq([job.state, typeset], ['failed', []], 'no PDF is made of it');
check(/took longer than 3 seconds, so no PDF was made/.test(job.error), `the person is told (${job.error})`);
check(answered > 10 && longest < 1500, `other requests go on (${answered} answered, ${longest} ms the longest)`);

await app.close();
compilerServer.closeAllConnections();
compilerServer.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('changes-check: ok');
process.exit(0);
