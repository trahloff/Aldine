import fs from 'node:fs';
import path from 'node:path';

/**
 * Where a document's paths count from: the main file's folder, or, for one
 * written as arXiv typesets it, the project's top folder. The compiler decides
 * (apps/compiler/topfolder.js) and notes it beside the PDF.
 */

/** Whether the last typeset of `doc` ran in the top folder of the branch at `dir`. */
export function countsFromTop(dir: string, doc: string): boolean {
  const folder = path.posix.dirname(doc);
  if (folder === '.') return false;
  try { return JSON.parse(fs.readFileSync(path.join(dir, folder, '.aldine-out', `.${path.posix.basename(doc).replace(/\.tex$/i, '')}.top`), 'utf8')).on === true; } catch { return false; }
}

/** The folder TeX ran in for `doc`, '.' for the project's top. */
export const typesetFolder = (dir: string, doc: string): string => (countsFromTop(dir, doc) ? '.' : path.posix.dirname(doc));

/** The first of the places a path in the source can mean that is there: from the main file's folder, then from the project's top. */
export function fromFolderOrTop(rootDir: string, name: string, exists: (p: string) => boolean): string {
  const [own, top] = [rootDir, '.'].map((d) => path.posix.normalize(path.posix.join(d || '.', name)));
  return !exists(own) && !top.startsWith('..') && exists(top) ? top : own;
}

/** How the source of `rootFile` names the project file `target`. */
export const pathInSource = (rootFile: string, target: string, fromTop: boolean): string => {
  const p = path.posix.normalize(target);
  return fromTop ? p : path.posix.relative(path.posix.dirname(rootFile || 'main.tex'), p);
};
