import fs from 'node:fs';
import path from 'node:path';
import { boundLog, readRun } from '../../../compiler/logparse.mjs';
import { branchDir } from '../store.js';
import { safeJoin } from '../util.js';
import { thumbFiles, thumbVersion } from '../thumbnail.js';
import type { RawResult } from './jobs.js';

/**
 * A browser's typeset, stored where latexmk would have left it
 * (<root dir>/.aldine-out/<base>.*) and reported in the compiler's shape, so
 * everything that reads output from disk — the PDF route, SyncTeX, the
 * thumbnail, the agent's get_pdf_url — works unchanged.
 */

// The compiler's own reading of a log (apps/compiler/logparse.mjs), which the
// tab that ran TeX uses too: a run reads the same wherever it is read.
const MAX_THUMB_BYTES = 2 * 1024 * 1024;
/** No run a tab reports took longer than a tab is given (jobs.ts RUN_MS). */
const MAX_DURATION_MS = Number(process.env.ALDINE_BROWSER_TYPESET_TIMEOUT_MS || 300_000);
const MAX_THUMB_SIDE = 4096;

export interface Upload {
  meta: { exitCode?: number; durationMs?: number; thumb?: { w?: number; h?: number } };
  pdf?: Buffer;
  synctex?: Buffer;
  log?: string;
  blg?: string;
  /** The engine's console transcript, the only account of a run that died before writing a log. */
  transcript?: string;
  thumb?: Buffer;
}

function writeAtomic(file: string, data: Buffer | string): void {
  const tmp = `${file}.upload.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

export function ingestUpload(projectId: string, spec: { branch: string; rootFile: string; draft: boolean }, up: Upload): RawResult {
  const root = spec.rootFile;
  const rootDir = path.posix.dirname(root) === '.' ? '' : path.posix.dirname(root);
  const base = path.posix.basename(root).replace(/\.tex$/i, '');
  const outRel = path.posix.join(rootDir, '.aldine-out');
  // safeJoin refuses a root under a link; the output directory itself must
  // be a directory too, never a link to somewhere else.
  const outAbs = safeJoin(branchDir(projectId, spec.branch), outRel);
  fs.mkdirSync(outAbs, { recursive: true });
  if (!fs.lstatSync(outAbs).isDirectory()) throw new Error('the output directory is not a directory');
  const rel = (name: string) => path.posix.join(outRel, name);
  const at = (name: string) => path.join(outAbs, name);

  const exitCode = Number.isInteger(up.meta.exitCode) ? up.meta.exitCode! : 1;
  const pdfOk = !!up.pdf && up.pdf.subarray(0, 5).toString('latin1') === '%PDF-';
  // gzip magic: a SyncTeX file the lookup can open.
  const synctexOk = !!up.synctex && up.synctex[0] === 0x1f && up.synctex[1] === 0x8b;
  const log = boundLog(up.log || up.transcript || '');
  writeAtomic(at(`${base}.log`), log);
  if (up.blg) writeAtomic(at(`${base}.blg`), boundLog(up.blg));
  if (pdfOk) writeAtomic(at(`${base}.pdf`), up.pdf!);
  if (synctexOk) writeAtomic(at(`${base}.synctex.gz`), up.synctex!);
  if (pdfOk && up.thumb) storeThumb(at, base, up.thumb, up.meta.thumb, at(`${base}.pdf`));

  const parsed = readRun({ log, blg: up.blg, rootFile: root, exitCode, pdf: pdfOk, draft: spec.draft });
  return {
    ok: parsed.ok,
    timedOut: false,
    exitCode,
    pdf: fs.existsSync(at(`${base}.pdf`)) ? rel(`${base}.pdf`) : null,
    pdfFresh: pdfOk,
    synctex: fs.existsSync(at(`${base}.synctex.gz`)) ? rel(`${base}.synctex.gz`) : null,
    synctexFresh: synctexOk,
    log: parsed.log,
    errors: parsed.errors,
    durationMs: Number.isFinite(up.meta.durationMs) ? Math.min(MAX_DURATION_MS, Math.max(0, Math.round(up.meta.durationMs!))) : 0,
    ...(spec.draft ? { draft: true, needsFullRun: !!parsed.needsFullRun } : {}),
  };
}

/** Page 1 as the compiler's thumbnail.js leaves it, for the project list. */
function storeThumb(at: (name: string) => string, base: string, jpeg: Buffer, dims: Upload['meta']['thumb'], pdfAbs: string): void {
  const side = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) <= MAX_THUMB_SIDE;
  if (jpeg.length > MAX_THUMB_BYTES || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return;
  if (!side(dims?.w) || !side(dims?.h)) return;
  const files = thumbFiles(`${base}.tex`);
  const jpg = at(path.posix.basename(files.jpg));
  const json = at(path.posix.basename(files.json));
  const st = fs.statSync(pdfAbs);
  writeAtomic(jpg, jpeg);
  writeAtomic(json, JSON.stringify({ v: thumbVersion(jpeg), w: dims.w, h: dims.h, pdf: { size: st.size, mtimeMs: st.mtimeMs } }));
}
