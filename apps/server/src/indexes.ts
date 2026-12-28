import * as store from './store.js';
import { flushBranchDocs, contentVersion } from './collab.js';
import { parseBib, type BibEntry } from './bib.js';
import { latexWordCount, documentFiles } from './wordcount.js';
import { isHiddenPath } from './util.js';
import { betweenRewrites } from './rewriting.js';

/**
 * Per-branch derived indexes (\cite keys, \label targets, document word
 * count) shared by the REST routes and the MCP tools — one implementation,
 * never two copies (SECURITY.md: shared functions). Each walks the whole
 * branch (readdir + read + parse every .bib/.tex), so results are cached per
 * branch keyed by the content version that every write path bumps: a hit
 * costs a Map lookup, a miss exactly one walk. Every entry point flushes open
 * documents first so pending live edits count.
 */

const bibIndexCache = new Map<string, { v: number; entries: BibEntry[] }>();
const labelIndexCache = new Map<string, { v: number; labels: LabelEntry[] }>();
const wordCountCache = new Map<string, { v: number; body: WordCount }>();

/** `line`: a \linelabel, whose reference is a line number and not a section's or figure's. */
export interface LabelEntry { label: string; file: string; line?: true }
export interface WordCount { rootFile: string; total: number; files: Record<string, number> }

function versionKey(projectId: string, branch: string): { key: string; v: number } {
  flushBranchDocs(projectId, branch); // may bump the version (pending edits reach disk)
  return { key: `${projectId}::${branch}`, v: contentVersion(projectId, branch) };
}

export function bibIndex(projectId: string, branch: string): BibEntry[] {
  const { key, v } = versionKey(projectId, branch);
  const hit = bibIndexCache.get(key);
  if (hit && hit.v === v) return hit.entries;
  const entries: BibEntry[] = [];
  for (const f of store.listFiles(projectId, branch)) {
    if (f.type === 'file' && f.path.endsWith('.bib')) {
      try {
        entries.push(...parseBib(store.readFile(projectId, branch, f.path).toString('utf8'), f.path));
      } catch { /* skip broken bib */ }
    }
  }
  bibIndexCache.set(key, { v, entries });
  return entries;
}

export function labelIndex(projectId: string, branch: string): LabelEntry[] {
  const { key, v } = versionKey(projectId, branch);
  const hit = labelIndexCache.get(key);
  if (hit && hit.v === v) return hit.labels;
  const labels: LabelEntry[] = [];
  // A label behind a % is none.
  const re = /\\(line)?label(?<!(?<!\\)%.*)\{([^}]+)\}/g;
  for (const f of store.listFiles(projectId, branch)) {
    if (f.type !== 'file' || !f.path.endsWith('.tex')) continue;
    try {
      const text = store.readFile(projectId, branch, f.path).toString('utf8');
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) labels.push({ label: m[2], file: f.path, ...(m[1] ? { line: true as const } : {}) });
    } catch { /* skip */ }
  }
  labelIndexCache.set(key, { v, labels });
  return labels;
}

/** Whole-document count over the root file's \input/\include graph — a
 *  per-file count misleads on multi-file projects (the root is mostly
 *  preamble and \input lines). */
export async function wordCount(projectId: string, branch: string): Promise<WordCount> {
  const meta = await store.readMeta(projectId);
  return betweenRewrites(projectId, () => countWords(projectId, branch, meta.rootFile));
}

function countWords(projectId: string, branch: string, rootFile: string): WordCount {
  const { key: branchKey, v } = versionKey(projectId, branch);
  // The root file is project metadata, not branch content: switching it
  // (PATCH /api/projects/:id) does not bump the version, so it is part of
  // the key — a stale hit would count the previous root's graph.
  const key = `${branchKey}::${rootFile}`;
  const hit = wordCountCache.get(key);
  if (hit && hit.v === v) return hit.body;
  const read = (p: string): string | null => {
    if (isHiddenPath(p)) return null;
    try { return store.readFile(projectId, branch, p).toString('utf8'); } catch { return null; }
  };
  const files: Record<string, number> = {};
  let total = 0;
  for (const f of documentFiles(rootFile, read)) {
    const n = latexWordCount(read(f) ?? '');
    files[f] = n;
    total += n;
  }
  const body = { rootFile, total, files };
  wordCountCache.set(key, { v, body });
  return body;
}
