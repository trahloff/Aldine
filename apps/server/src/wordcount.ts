/**
 * Whole-document word count: the include graph from the root file, each file
 * counted as the editor's status bar counts it.
 */
import { fromFolderOrTop } from './topfolder.js';

export { latexWordCount } from './latexwords.js';

/**
 * Project-relative paths of every file the document pulls in via
 * \input/\include, root file first, cycle-safe. Targets resolve against the
 * root file's dir (the compile cwd under latexmk -cd), or the project's top
 * folder when they are only there, with or without the .tex extension. `read` returns null for files that don't exist — those are
 * skipped, matching a compile where the missing include errors out.
 */
export function documentFiles(rootFile: string, read: (path: string) => string | null): string[] {
  const rootDir = rootFile.includes('/') ? rootFile.slice(0, rootFile.lastIndexOf('/')) : '';
  const seen = new Set<string>([rootFile]);
  const out: string[] = [];
  const queue = [rootFile];
  const INCLUDE_RE = /\\(?:input|include)\{([^{}]+)\}/g;
  while (queue.length) {
    const file = queue.shift()!;
    const src = read(file);
    if (src == null) continue;
    out.push(file);
    // strip comments first so a commented-out \input doesn't count
    const active = src.replace(/(^|[^\\])%.*$/gm, '$1');
    let m: RegExpExecArray | null;
    while ((m = INCLUDE_RE.exec(active))) {
      const raw = m[1].trim();
      if (!raw || raw.includes('\\')) continue; // macro in the argument — not resolvable statically
      const target = fromFolderOrTop(rootDir, /\.[a-z0-9]+$/i.test(raw) ? raw : `${raw}.tex`, (p) => read(p) !== null);
      if (!seen.has(target)) { seen.add(target); queue.push(target); }
    }
  }
  return out;
}
