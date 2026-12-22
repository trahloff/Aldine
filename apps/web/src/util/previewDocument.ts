import { safeStorage, type SafeStore } from './safeStorage';

/** The document the preview shows and Typeset works on when it is not the
 *  main one, per project and branch, in this browser only. */
const key = (projectId: string, branch: string) => `aldine.previewDocument.${projectId}.${branch}`;

export function storedPreviewDocument(projectId: string, branch: string, store: SafeStore = safeStorage): string | null {
  return store.get(key(projectId, branch)) || null;
}

/** null: the main document again. */
export function rememberPreviewDocument(projectId: string, branch: string, path: string | null, store: SafeStore = safeStorage): void {
  if (path === null) store.remove(key(projectId, branch));
  else store.set(key(projectId, branch), path);
}

/** \documentclass outside a comment: the file is a document of its own. The
 *  server decides by the same rule (apps/server/src/root.ts). */
export const isDocument = (text: string): boolean => /^[^%\n]*\\documentclass\b/m.test(text);

/**
 * The documents Typeset can turn to: the open file when it is a document of
 * its own, and the main one when another is shown. Empty in a project with
 * one document.
 */
export function otherTargets(o: { shown: string | null; main: string; open: string | null; openIsDocument: boolean }): string[] {
  const now = o.shown ?? o.main;
  const out: string[] = [];
  if (o.open && o.openIsDocument && /\.tex$/i.test(o.open) && o.open !== now) out.push(o.open);
  if (o.shown && o.main && !out.includes(o.main)) out.push(o.main);
  return out;
}
