import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as gitops from './gitops.js';
import { branchDir, readMeta } from './store.js';
import { branchArchive } from './archive.js';
import { unzip } from './unzip.js';
import { guessRoot } from './root.js';
import { CompilerUnavailableError, pagesFromLog } from './compile.js';
import { ZipStream } from './zipstream.js';
import { cleanTex, loadsCommentPackage } from './texclean.js';
import { isPng, shrinkPng, stripImageMetadata } from './imageclean.js';

/**
 * "Download for submission": the branch's source as a journal or arXiv
 * should get it. Which files the paper needs is not guessed from the text:
 * the source is typeset in a throwaway copy and latexmk's record of every
 * file TeX opened (the .fls) and of the bibliography databases bibtex/biber
 * read (the .fdb_latexmk) decides, so a picture included through a macro
 * stays and a draft chapter nothing \inputs goes. The copy is then cleaned
 * (texclean.ts, imageclean.ts), typeset again, and handed out only when
 * that typeset succeeds. The project, its files and its history are not
 * touched; the ZIP lands in the branch's output folder like a PDF.
 */

export const SUBMISSION_FILE = 'submission.zip';
/** Longest side a shrunk picture keeps: sharp at full text width on paper. */
export const SHRINK_MAX_SIDE = 2000;
const TYPESET_TIMEOUT_MS = Number(process.env.ALDINE_SUBMISSION_TIMEOUT_MS || 300_000);

export interface SubmissionOptions { shrinkImages?: boolean }

export interface SubmissionSummary {
  /** Files in the ZIP. */
  files: string[];
  /** Files of the source left out because the typeset never read them. */
  omitted: string[];
  comments: number;
  /** \iffalse and comment-environment blocks. */
  blocks: number;
  notes: number;
  /** Pictures whose metadata went. */
  imagesStripped: number;
  /** Pictures made smaller (PNG only). */
  imagesShrunk: number;
  /** The generated bibliography added beside the main file, if any. */
  bbl: string | null;
  pagesBefore: number | null;
  pagesAfter: number | null;
}

/** Something about the document keeps it from being exported; the message is for the person. */
export class SubmissionError extends Error {}

interface Typeset { pages: number | null; outDir: string; base: string; ok: boolean; firstError: string | null; hasPdf: boolean }

const workRoot = () => path.join(config.dataDir, 'submission-work');

/** Typeset `files` in a fresh directory and hand the result to `use` before the directory goes. */
async function typesetCopy<T>(files: Record<string, Buffer>, root: string, engine: string | undefined, use: (t: Typeset) => T): Promise<T> {
  const work = path.join(workRoot(), crypto.randomBytes(8).toString('hex'));
  try {
    for (const [rel, bytes] of Object.entries(files)) {
      const abs = path.join(work, rel);
      if (!abs.startsWith(work + path.sep)) continue;
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, bytes);
    }
    let res: Response;
    try {
      res = await fetch(`${config.compilerUrl}/compile`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectDir: path.relative(config.dataDir, work), rootFile: root, ...(engine ? { engine } : {}) }),
        signal: AbortSignal.timeout(TYPESET_TIMEOUT_MS),
      });
    } catch { throw new CompilerUnavailableError(); }
    if (res.status >= 500) throw new CompilerUnavailableError();
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; pdf?: string | null; pdfFresh?: boolean; log?: string; error?: string; errors?: { type?: string; message?: string }[] };
    const firstError = (body.errors ?? []).find((e) => e.type === 'error')?.message ?? body.error ?? null;
    const rootDir = path.posix.dirname(root);
    return use({
      pages: pagesFromLog(body.log ?? ''),
      outDir: path.join(work, rootDir, '.aldine-out'),
      base: path.posix.basename(root).replace(/\.tex$/i, ''),
      ok: body.ok === true && !firstError,
      firstError,
      hasPdf: !!body.pdf && body.pdfFresh !== false,
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Project-relative paths in latexmk's records. Paths there are relative to
 * the main file's folder (latexmk -cd) or absolute in the compiler's view of
 * the volume, which the .fls names on its PWD line; TeX's own files are
 * absolute elsewhere and drop out, as does anything in the output folder.
 */
export function readRecords(fls: string, fdb: string, rootDir: string): Set<string> {
  const pwd = /^PWD (.*)$/m.exec(fls)?.[1]?.trim() ?? null;
  const projectRoot = pwd === null ? null
    : rootDir === '.' ? pwd
      : pwd.endsWith(`/${rootDir}`) ? pwd.slice(0, -(rootDir.length + 1)) : null;
  const out = new Set<string>();
  const add = (p: string) => {
    let rel: string;
    if (p.startsWith('/')) {
      if (!projectRoot || !p.startsWith(projectRoot + '/')) return;
      rel = path.posix.normalize(p.slice(projectRoot.length + 1));
    } else rel = path.posix.normalize(path.posix.join(rootDir, p));
    if (rel.startsWith('..') || rel.split('/').includes('.aldine-out')) return;
    out.add(rel);
  };
  for (const m of fls.matchAll(/^INPUT (.+)$/gm)) add(m[1].trim());
  // .fdb_latexmk: per rule, its source files, then "(generated)" and the files it wrote
  let sources = false;
  for (const line of fdb.split('\n')) {
    if (line.startsWith('[')) { sources = true; continue; }
    if (/^\s*\((generated|rewritten before read)\)/.test(line)) { sources = false; continue; }
    const m = sources ? /^\s+"([^"]+)"/.exec(line) : null;
    if (m) add(m[1]);
  }
  return out;
}

const readText = (buf: Buffer): string | null => {
  const s = buf.toString('utf8');
  return Buffer.from(s, 'utf8').equals(buf) ? s : null;
};

export async function buildSubmission(projectId: string, branch: string, opts: SubmissionOptions, author?: gitops.CommitAuthor): Promise<{ rel: string; summary: SubmissionSummary }> {
  const meta = await readMeta(projectId);
  await gitops.ensureWorktree(projectId, branch);
  const files = unzip(await branchArchive(meta, branch, author));
  const root = meta.rootFile && files[meta.rootFile] ? meta.rootFile : guessRoot(files);
  if (!root) throw new SubmissionError('There is no main .tex file to typeset. Pick the main document first.');
  const rootDir = path.posix.dirname(root);

  const first = await typesetCopy(files, root, meta.engine, (t) => {
    if (!t.ok || !t.hasPdf) return { error: t.firstError } as const;
    const read = (ext: string) => { try { return fs.readFileSync(path.join(t.outDir, t.base + ext)); } catch { return null; } };
    return { pages: t.pages, fls: read('.fls')?.toString('utf8') ?? '', fdb: read('.fdb_latexmk')?.toString('utf8') ?? '', bbl: read('.bbl'), base: t.base } as const;
  });
  if ('error' in first) {
    throw new SubmissionError(`The document does not typeset without errors${first.error ? ` (${first.error})` : ''}. Fix that first: a journal or arXiv would stop at the same error.`);
  }
  if (!first.fls) throw new SubmissionError('The typesetting service did not record which files the document reads, so the export cannot tell what to keep.');

  const used = readRecords(first.fls, first.fdb, rootDir);
  // epstopdf converts a picture before TeX opens it; TeX's record names the PDF it made.
  for (const u of [...used]) { const m = /^(.*)-eps-converted-to\.pdf$/.exec(u); if (m) used.add(`${m[1]}.eps`); }
  used.add(root);
  const keep = Object.keys(files).filter((f) => used.has(f)).sort();
  const omitted = Object.keys(files).filter((f) => !used.has(f)).sort();

  const texts = keep.filter((f) => /\.tex$/i.test(f)).map((f) => readText(files[f])).filter((t): t is string => t !== null);
  const commentEnv = loadsCommentPackage(texts);
  const summary: SubmissionSummary = { files: [], omitted, comments: 0, blocks: 0, notes: 0, imagesStripped: 0, imagesShrunk: 0, bbl: null, pagesBefore: first.pages, pagesAfter: null };
  const cleaned: Record<string, Buffer> = {};
  for (const f of keep) {
    let data = files[f];
    if (/\.tex$/i.test(f)) {
      const text = readText(data);
      if (text !== null) {
        const r = cleanTex(text, { commentEnv, notes: true });
        summary.comments += r.stats.comments; summary.blocks += r.stats.blocks; summary.notes += r.stats.notes;
        data = Buffer.from(r.text, 'utf8');
      }
    } else if (/\.(png|jpe?g)$/i.test(f)) {
      if (opts.shrinkImages && isPng(data)) {
        const small = shrinkPng(data, SHRINK_MAX_SIDE);
        if (small && small.length < data.length) { data = small; summary.imagesShrunk++; }
      }
      const s = stripImageMetadata(data);
      if (s.changed) summary.imagesStripped++;
      data = s.data;
    }
    cleaned[f] = data;
  }
  if (first.bbl) {
    const bblRel = path.posix.join(rootDir, `${first.base}.bbl`).replace(/^\.\//, '');
    cleaned[bblRel] = first.bbl;
    summary.bbl = bblRel;
  }

  const second = await typesetCopy(cleaned, root, meta.engine, (t) => t);
  if (!second.ok || !second.hasPdf) {
    throw new SubmissionError(`The cleaned copy does not typeset${second.firstError ? ` (${second.firstError})` : ''}, so it is not offered. The source itself is fine; please report this, with the main file if you can share it.`);
  }
  summary.pagesAfter = second.pages;
  summary.files = Object.keys(cleaned).sort();

  const zip = new ZipStream();
  const chunks: Buffer[] = [];
  zip.stream.on('data', (c: Buffer) => chunks.push(c));
  const ended = new Promise<void>((resolve, reject) => { zip.stream.once('end', resolve); zip.stream.once('error', reject); });
  for (const f of summary.files) await zip.add(f, cleaned[f]);
  await zip.finish();
  await ended;

  const rel = path.posix.join(rootDir === '.' ? '' : rootDir, '.aldine-out', SUBMISSION_FILE);
  const abs = path.join(branchDir(projectId, branch), rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, Buffer.concat(chunks));
  fs.renameSync(tmp, abs);
  return { rel, summary };
}
