import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { isDocument } from './root.js';
import { isHiddenPath } from './util.js';
import { typesetFolder } from './topfolder.js';

/**
 * What a run left in .aldine-out says about the documents it read labels from
 * (xr, xr-hyper, zref-xr), however the source names them: TeX's own record of
 * the files it opened (.fls) and latexmk's checksums of them (.fdb_latexmk).
 * `root` is the branch directory, every other path is relative to it.
 *
 * A document decides what is in these files, so each question reads a bounded
 * number of files and bytes, one after the other and never synchronously.
 */
const OUT = '.aldine-out';
const MAX_FILES = 500;
const MAX_BYTES = 16 * 1024 * 1024;

interface Budget { files: number; bytes: number; spent: boolean }
const budget = (): Budget => ({ files: MAX_FILES, bytes: MAX_BYTES, spent: false });

async function readWithin(root: string, rel: string, b: Budget): Promise<Buffer | null> {
  const abs = path.join(root, rel);
  // A file that is not there costs a look as well.
  if (b.files-- <= 0) { b.spent = true; return null; }
  let size: number;
  try { size = (await fsp.stat(abs)).size; } catch { return null; }
  if (size > b.bytes) { b.spent = true; return null; }
  b.bytes -= size;
  try { return await fsp.readFile(abs); } catch { return null; }
}
const textWithin = async (root: string, rel: string, b: Budget) => (await readWithin(root, rel, b))?.toString('utf8') ?? '';
const outputOf = (doc: string, ext: string) => path.posix.join(path.posix.dirname(doc), OUT, `${path.posix.basename(doc).replace(/\.tex$/i, '')}.${ext}`);

/** An .aux file and those it takes in (one per \include), with their text. */
async function auxTree(root: string, aux: string, b: Budget): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const names = new Set([aux]);
  for (const file of names) {
    const text = await textWithin(root, file, b);
    out.set(file, text);
    for (const m of text.matchAll(/^\\@input\{([^}\n]{1,1000})\}/gm)) {
      if (names.size >= MAX_FILES) { b.spent = true; break; }
      const rel = path.posix.join(path.posix.dirname(aux), m[1]);
      if (!rel.startsWith('../')) names.add(rel);
    }
  }
  return out;
}

const exists = (root: string, rel: string) => fsp.stat(path.join(root, rel)).then(() => true, () => false);

export interface DocumentRead {
  /** The .tex file the .aux file belongs to. */
  doc: string;
  /** Null: the run looked for it and did not find it. */
  aux: string | null;
  /** `gone`: there is no such .tex file any more. `part`: an \include of some document, never typeset itself. */
  is: 'document' | 'gone' | 'part';
  /** .aux files that belong to both documents: a chapter both \include. */
  shared: string[];
}

/**
 * What `doc`'s last run read labels from: every .aux file that is not its own,
 * whatever is known about it. With `log`, that run's log, also the documents
 * whose .aux file it did not find. `complete` is false when there was more to
 * read than the budget allows. A file outside .aldine-out without a .tex file
 * is a source someone keeps in the project, and left out.
 */
export async function documentsRead(root: string, doc: string, log = ''): Promise<{ reads: DocumentRead[]; complete: boolean }> {
  const b = budget();
  const dir = typesetFolder(root, doc);
  const fls = await textWithin(root, outputOf(doc, 'fls'), b);
  const external = /^INPUT (?:.*\/)?(?:xr|xr-hyper|zref-xr|xcite)\.sty$/m.test(fls);
  const cwd = fls.match(/^PWD (.+)$/m)?.[1] ?? '';
  const own = new Set((await auxTree(root, outputOf(doc, 'aux'), b)).keys());
  const known = new Set(own);
  const reads: DocumentRead[] = [];
  // the compiler may see the project under another path than this server
  const inProject = (name: string) => path.posix.join(dir, path.posix.isAbsolute(name) ? path.posix.relative(cwd, name) : name);
  // one the run writes itself (\openout\jobname-x.aux) is no other document's
  for (const [, name] of fls.matchAll(/^OUTPUT (.+\.aux)$/gm)) known.add(inProject(name));
  for (const [, name] of fls.matchAll(/^INPUT (.+\.aux)$/gm)) {
    const aux = inProject(name);
    if (aux.startsWith('../') || known.has(aux)) continue;
    if (b.spent) break;
    // the .aux files it takes in are read as part of it
    const tree = [...(await auxTree(root, aux, b)).keys()];
    for (const f of tree) known.add(f);
    const from = path.posix.dirname(aux);
    const kept = path.posix.basename(from) !== OUT;
    const tex = path.posix.join(kept ? from : path.posix.dirname(from), `${path.posix.basename(aux, '.aux')}.tex`);
    if (tex === doc) continue;
    const there = await exists(root, tex);
    if (kept && !there) continue;
    // only a document typeset itself has a log
    const is = !there ? 'gone' : await exists(root, outputOf(tex, 'log')) || isDocument(await textWithin(root, tex, b)) ? 'document' : 'part';
    // without such a package it is a chapter's, from before an edit
    if (is !== 'document' && !external) continue;
    reads.push({ doc: tex, aux, is, shared: tree.filter((f) => own.has(f)) });
  }
  for (const [, name] of log.matchAll(/^No file (.{1,1000})\.aux\.?$/gm)) {
    if (b.spent) break;
    const tex = path.posix.join(dir, `${name}.tex`);
    if (tex === doc || tex.startsWith('../') || isHiddenPath(tex) || known.has(path.posix.join(path.posix.dirname(doc), OUT, `${name}.aux`)) || reads.some((f) => f.doc === tex)) continue;
    if (isDocument(await textWithin(root, tex, b))) reads.push({ doc: tex, aux: null, is: 'document', shared: [] });
  }
  return { reads, complete: !b.spent };
}

/** What another document can read from `doc`, as a hash: the labels its last
 *  run wrote. The rest of an .aux file may differ from run to run. Null when
 *  there is too much to read. */
export async function labelsHash(root: string, doc: string): Promise<string | null> {
  const b = budget();
  const h = crypto.createHash('sha1');
  for (const text of (await auxTree(root, outputOf(doc, 'aux'), b)).values()) {
    for (const [line] of text.matchAll(/^\\(?:newlabel|zref@newlabel|bibcite|@input|XR@).*$/gm)) h.update(`${line}\n`);
  }
  return b.spent ? null : h.digest('hex');
}

/** latexmk's record of the project files `doc`'s last run read, as [path, size, MD5]; null without one. */
async function recorded(root: string, doc: string): Promise<Array<[string, number, string]> | null> {
  const fdb = await textWithin(root, outputOf(doc, 'fdb_latexmk'), budget());
  if (!fdb) return null;
  const dir = typesetFolder(root, doc);
  return [...fdb.matchAll(/^ {2}"([^"\n]+)" \S+ (\d+) ([0-9a-f]{32}) /gm)]
    .filter(([, name]) => !path.posix.isAbsolute(name))
    .map(([, name, size, md5]): [string, number, string] => [path.posix.join(dir, name), Number(size), md5])
    .filter(([file]) => !file.startsWith('../'));
}

/** Whether a file is another than the recorded one; past the budget its size decides. */
async function differs(root: string, [file, size, md5]: [string, number, string], b: Budget): Promise<boolean> {
  try { if ((await fsp.stat(path.join(root, file))).size !== size) return true; } catch { return true; }
  const content = await readWithin(root, file, b);
  return content !== null && crypto.createHash('md5').update(content).digest('hex') !== md5;
}

/** Whether `doc`'s sources are other than those its last run read; true when nothing says. */
export async function changedSinceRun(root: string, doc: string): Promise<boolean> {
  const files = await recorded(root, doc);
  if (!files) return true;
  const b = budget();
  for (const f of files) if (!isHiddenPath(f[0]) && await differs(root, f, b)) return true;
  return false;
}

/** Whether an .aux file `doc` read is another one since, or belongs to no
 *  document that could be typeset: what the files say, for a server that does
 *  not remember the run. */
export async function readsOldLabels(root: string, doc: string): Promise<boolean> {
  const { reads, complete } = await documentsRead(root, doc);
  if (!complete) return true;
  const files = await recorded(root, doc) ?? [];
  const b = budget();
  for (const d of reads) {
    const f = files.find(([file]) => file === d.aux);
    if (d.is !== 'document' || (f && await differs(root, f, b))) return true;
  }
  return false;
}
