/**
 * TeX's sign-off after a real error is no error of its own: the run's result
 * drops it and marks the error TeX stopped at, so Home (the count the
 * datastore keeps) and the editor (the rows it lists) agree.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { check, eq } from './assert.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-signoffs-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'secrets');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_PDF_CHECK = 'off';
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;

const e = (message, type = 'error') => ({ type, line: null, message });
const rows = [e('Undefined control sequence'), e("Citation `a' undefined", 'warning'), e("LaTeX Error: File `x.sty' not found."), e('Emergency stop.'), e('==> Fatal error occurred, no output PDF file produced!')];
const mock = http.createServer((req, res) => {
  req.resume();
  req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false, exitCode: 12, pdf: null, log: '', errors: rows, durationMs: 5 })); });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
process.env.COMPILER_URL = `http://127.0.0.1:${mock.address().port}`;

const { foldSignOffs, isSignOff } = await import('../src/signoffs.ts');

for (const m of ['Emergency stop', 'Emergency stop.', '! Emergency stop.', '==> Fatal error occurred, no output PDF file produced!', '  Fatal error occurred, no output PDF file produced!']) check(isSignOff(m), `a sign-off: ${m}`);
for (const m of ['Undefined control sequence', "LaTeX Error: File `x.sty' not found.", 'Package biblatex Error: Emergency stop requested']) check(!isSignOff(m), `a real error: ${m}`);

eq(foldSignOffs(rows), [rows[0], rows[1], { ...rows[2], stopped: 'no-pdf' }], 'the sign-offs go and the last real error before them says there is no PDF');
eq(foldSignOffs([rows[0], rows[3]]), [{ ...rows[0], stopped: 'here' }], 'no missing PDF is claimed when the sign-off does not say so');
eq(foldSignOffs([rows[3], rows[0]]), [rows[3], rows[0]], 'a sign-off no real error comes before is kept');
eq(foldSignOffs([e('Emergency stop.', 'warning')]), [e('Emergency stop.', 'warning')], 'warnings are left alone');

const { initDb, closeDb } = await import('../src/db/index.ts');
const store = await import('../src/store.ts');
const { compileProject } = await import('../src/compile.ts');
const { activitySnapshot } = await import('../src/activity.ts');
await initDb();
try {
  const meta = await store.createProject('Sign-offs');
  const run = await compileProject(meta.id, 'main');
  const listed = run.errors.filter((x) => x.type === 'error').length;
  eq(listed, 2, 'the editor lists the two real errors');
  eq((await activitySnapshot()).get(meta.id)?.compile.main.errors, listed, 'and Home counts the same');
} finally {
  mock.close();
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('signoffs: ok');
