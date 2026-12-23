import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { isDocument } from './root.js';
import { isHiddenPath } from './util.js';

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

const documentAt = async (root: string, tex: string, b: Budget) => !tex.startsWith('../') && !isHiddenPath(tex) && isDocument(await textWithin(root, tex, b));

/**
 * The documents `doc`'s last run read labels from, with the .aux file each
 * came from. With `log`, that run's log, also those whose .aux file it looked
 * for and did not find (`aux` is null).
 */
export async function documentsRead(root: string, doc: string, log = ''): Promise<Array<{ doc: string; aux: string | null }>> {
  const b = budget();
  const dir = path.posix.dirname(doc);
  const fls = await textWithin(root, outputOf(doc, 'fls'), b);
  const cwd = fls.match(/^PWD (.+)$/m)?.[1] ?? '';
  const known = new Set((await auxTree(root, outputOf(doc, 'aux'), b)).keys());
  const found: Array<{ doc: string; aux: string | null }> = [];
  for (const [, name] of fls.matchAll(/^INPUT (.+\.aux)$/gm)) {
    if (b.spent) break;
    // the compiler may see the project under another path than this server
    const aux = path.posix.join(dir, path.posix.isAbsolute(name) ? path.posix.relative(cwd, name) : name);
    if (aux.startsWith('../') || known.has(aux)) continue;
    // a chapter with a \documentclass of its own is part of the document whose .aux names it
    for (const f of (await auxTree(root, aux, b)).keys()) known.add(f);
    const from = path.posix.dirname(aux);
    const tex = path.posix.join(path.posix.basename(from) === OUT ? path.posix.dirname(from) : from, `${path.posix.basename(aux, '.aux')}.tex`);
    if (tex !== doc && await documentAt(root, tex, b)) found.push({ doc: tex, aux });
  }
  for (const [, name] of log.matchAll(/^No file (.{1,1000})\.aux\.?$/gm)) {
    if (b.spent) break;
    const tex = path.posix.join(dir, `${name}.tex`);
    if (tex === doc || known.has(path.posix.join(dir, OUT, `${name}.aux`)) || found.some((f) => f.doc === tex)) continue;
    if (await documentAt(root, tex, b)) found.push({ doc: tex, aux: null });
  }
  return found;
}

/** What another document can read from `doc`, as a hash: the labels its last
 *  run wrote. The rest of an .aux file may differ from run to run. Never the
 *  same twice when there is too much to read: such numbers count as changed. */
export async function labelsHash(root: string, doc: string): Promise<string> {
  const b = budget();
  const h = crypto.createHash('sha1');
  for (const text of (await auxTree(root, outputOf(doc, 'aux'), b)).values()) {
    for (const [line] of text.matchAll(/^\\(?:newlabel|zref@newlabel|bibcite|@input|XR@).*$/gm)) h.update(`${line}\n`);
  }
  return b.spent ? crypto.randomUUID() : h.digest('hex');
}

/** latexmk's record of the project files `doc`'s last run read, as [path, size, MD5]; null without one. */
async function recorded(root: string, doc: string): Promise<Array<[string, number, string]> | null> {
  const fdb = await textWithin(root, outputOf(doc, 'fdb_latexmk'), budget());
  if (!fdb) return null;
  const dir = path.posix.dirname(doc);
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

/** The documents `doc` reads labels from, each with whether its .aux file is
 *  another one since: what the files say, for a server that does not remember the run. */
export async function readsOnDisk(root: string, doc: string): Promise<Array<{ doc: string; changed: boolean }>> {
  const files = await recorded(root, doc) ?? [];
  const b = budget();
  const out: Array<{ doc: string; changed: boolean }> = [];
  for (const d of await documentsRead(root, doc)) {
    const f = files.find(([file]) => file === d.aux);
    out.push({ doc: d.doc, changed: !!f && await differs(root, f, b) });
  }
  return out;
}
