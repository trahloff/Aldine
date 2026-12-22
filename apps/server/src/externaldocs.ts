import path from 'node:path';
import { documentFiles } from './wordcount.js';

/** Typeset before the document that names them, each a run of its own: more
 *  than this many would let one request hold a typeset slot for long. */
export const MAX_EXTERNAL_DOCUMENTS = 3;

const EXTERNAL_RE = /\\z?externaldocument\*?\s*(?:\[[^\]]*\]\s*)*\{([^{}\\]+)\}/g;

/**
 * The project's documents that `rootFile` reads labels from through xr,
 * xr-hyper or zref-xr, in the order it names them. `here` are those in its own
 * folder, whose .aux files TeX finds in the output directory they share;
 * `elsewhere` are in another one, where it does not. A name that is no .tex
 * file of the project (an .aux kept by hand) is in neither.
 */
export function externalDocuments(rootFile: string, read: (path: string) => string | null): { here: string[]; elsewhere: string[] } {
  const dir = path.posix.dirname(rootFile);
  const here = new Set<string>();
  const elsewhere = new Set<string>();
  for (const file of documentFiles(rootFile, read)) {
    const active = (read(file) ?? '').replace(/(^|[^\\])%.*$/gm, '$1');
    for (const m of active.matchAll(EXTERNAL_RE)) {
      const doc = path.posix.join(dir, `${m[1].trim()}.tex`);
      if (doc === rootFile || doc.startsWith('../') || read(doc) === null) continue;
      (path.posix.dirname(doc) === dir ? here : elsewhere).add(doc);
    }
  }
  return { here: [...here], elsewhere: [...elsewhere] };
}
