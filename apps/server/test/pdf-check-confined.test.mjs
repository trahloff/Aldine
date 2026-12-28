/**
 * The typeset-PDF check from a checkout, confined as on a server (Landlock):
 * its process may read the compiler's folder and the PDF, and that must be
 * enough for Node to start. run-unit.mjs switches the confinement off for the
 * other tests. Skipped where the kernel has none, or prlimit is missing. Without
 * Ghostscript no page is rendered, and the check says it is not complete.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { eq } from './assert.mjs';

delete process.env.COMPILE_SANDBOX;
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const sandbox = require('../../compiler/sandbox.js');
const pdfcheck = require('../../compiler/pdfcheck.js');

const { available, error } = sandbox.status();
if (!available || !(await pdfcheck.probePrlimit())) console.log(`pdf-check-confined: skipped (${error || 'no prlimit'})`);
else {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-pdfcheck-confined-')));
  try {
    const clean = path.join(here, 'fixtures/hidden-text/pdf/fp');
    fs.mkdirSync(path.join(project, '.aldine-out'));
    fs.copyFileSync(path.join(clean, fs.readdirSync(clean).filter((f) => f.endsWith('.pdf')).sort()[0]), path.join(project, '.aldine-out/main.pdf'));
    const res = await pdfcheck.check(project, { pdf: '.aldine-out/main.pdf' });
    eq([res.ok, res.pages > 0, res.checkedPages === res.pages, res.complete || !res.renderer], [true, true, true, true], `every page is checked (got ${JSON.stringify(res).slice(0, 400)})`);
    eq(res.memoryLimitBytes, 1024 * 1024 * 1024, 'with the memory it is given, the address space V8 sets aside not counted');
    console.log('pdf-check-confined: ok');
  } finally { fs.rmSync(project, { recursive: true, force: true }); }
}
