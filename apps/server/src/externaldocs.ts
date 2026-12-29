import path from 'node:path';
import { documentFiles } from './wordcount.js';
import { fromFolderOrTop } from './topfolder.js';

/** Typeset before the document that names them, each a run of its own: more
 *  than this many would let one request hold a typeset slot for long. */
export const MAX_EXTERNAL_DOCUMENTS = 3;

/** Names looked up in one document; the runs show the rest (auxfiles.ts). */
const MAX_NAMES = 50;

const EXTERNAL_RE = /\\z?externaldocument\*?\s*(?:\[[^\]]{0,200}\]\s*){0,3}\{([^{}\\]{1,300})\}/g;

/**
 * The project's documents that `rootFile` reads labels from through xr,
 * xr-hyper or zref-xr, in the order it names them. `here` are those in its own
 * folder, whose .aux files TeX finds in the output directory they share;
 * `elsewhere` are in another one, where it does not. A name that is no .tex
 * file of the project (an .aux kept by hand) is in neither.
 */
export function externalDocuments(rootFile: string, read: (path: string) => string | null): { here: string[]; elsewhere: string[] } {
  const dir = path.posix.dirname(rootFile);
  const tried = new Set<string>();
  const here = new Set<string>();
  const elsewhere = new Set<string>();
  for (const file of documentFiles(rootFile, read)) {
    const active = (read(file) ?? '').replace(/(^|[^\\])%.*$/gm, '$1');
    for (const m of active.matchAll(EXTERNAL_RE)) {
      if (tried.size >= MAX_NAMES) return { here: [...here], elsewhere: [...elsewhere] };
      const name = `${m[1].trim()}.tex`;
      const doc = fromFolderOrTop(dir, name, (p) => read(p) !== null);
      if (tried.has(doc)) continue;
      tried.add(doc);
      if (doc === rootFile || doc.startsWith('../') || read(doc) === null) continue;
      (path.posix.dirname(name) === '.' && path.posix.dirname(doc) === dir ? here : elsewhere).add(doc);
    }
  }
  return { here: [...here], elsewhere: [...elsewhere] };
}
