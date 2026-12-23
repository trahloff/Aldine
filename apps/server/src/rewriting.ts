/**
 * Which branches git is rewriting under their open documents right now
 * (collab.rewriteUnderDocs). Until it is done the files are neither the old
 * nor the new version and no document is stored. A write in between would be
 * built on text people have typed past, or be overwritten by git, so
 * store.writeFile, deleteFile and renameFile refuse it. Code that holds the
 * repo lock never meets a rewrite; everything else writes through
 * `betweenRewrites`.
 */
const running = new Map<string, { done: Promise<void>; since: number }>();
const keyOf = (projectId: string, branch: string) => `${projectId}::${branch}`;

export function rewriting(projectId?: string): boolean {
  if (!projectId) return running.size > 0;
  for (const key of running.keys()) if (key.startsWith(`${projectId}::`)) return true;
  return false;
}

/** When the rewrite of the project that runs longest began; null when none does. */
export function rewritingSince(projectId: string): number | null {
  let since: number | null = null;
  for (const [key, r] of running) if (key.startsWith(`${projectId}::`)) since = Math.min(since ?? r.since, r.since);
  return since;
}

/** Marks the branch until the returned function is called. */
export function beginRewrite(projectId: string, branch: string): () => void {
  const key = keyOf(projectId, branch);
  if (running.has(key)) throw new Error(`${key} is already being rewritten`); // callers hold the repo lock
  let finish = () => {};
  running.set(key, { done: new Promise<void>((r) => { finish = r; }), since: Date.now() });
  return () => { running.delete(key); finish(); };
}

/** Resolves once no branch of the project is being rewritten. */
export async function branchesSettled(projectId?: string): Promise<void> {
  for (;;) {
    const next = [...running].find(([key]) => !projectId || key.startsWith(`${projectId}::`));
    if (!next) return;
    await next[1].done;
  }
}

/** Runs `fn` in one tick in which no branch of the project is being
 *  rewritten: flush, read, write and refresh all belong inside it. */
export async function betweenRewrites<T>(projectId: string, fn: () => T extends Promise<unknown> ? never : T): Promise<T> {
  while (rewriting(projectId)) await branchesSettled(projectId);
  return fn();
}

export class FilesBusyError extends Error {
  readonly statusCode = 503;
  constructor(message = 'New commits are just coming into this project. Try again in a moment.') { super(message); }
}

export function assertSettled(projectId: string, branch: string): void {
  if (running.has(keyOf(projectId, branch))) throw new FilesBusyError();
}
