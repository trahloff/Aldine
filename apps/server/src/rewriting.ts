/**
 * Which branches git is rewriting under their open documents right now
 * (collab.rewriteUnderDocs). Until it is done the files are neither the old
 * nor the new version and no document is stored. A write in between would be
 * built on text people have typed past, or be overwritten by git, so
 * store.writeFile, deleteFile and renameFile refuse it. Code that holds the
 * repo lock never meets a rewrite; everything else writes through
 * `betweenRewrites`.
 */
const running = new Map<string, { done: Promise<void>; since: number; outlived: boolean }>();
const keyOf = (projectId: string, branch: string) => `${projectId}::${branch}`;

export function rewriting(projectId?: string): boolean {
  if (!projectId) return running.size > 0;
  for (const key of running.keys()) if (key.startsWith(`${projectId}::`)) return true;
  return false;
}

/** The same for one branch. */
export const isRewriting = (projectId: string, branch: string): boolean => running.has(keyOf(projectId, branch));

/** When the rewrite of the project that runs longest began; null when none does. */
export function rewritingSince(projectId: string): number | null {
  let since: number | null = null;
  for (const [key, r] of running) if (key.startsWith(`${projectId}::`)) since = Math.min(since ?? r.since, r.since);
  return since;
}

/** How many rewrites changed files of each branch. */
const rewrites = new Map<string, number>();
/** Grows with every rewrite that changed files of the branch. */
export const rewriteCount = (projectId: string, branch: string): number => rewrites.get(keyOf(projectId, branch)) ?? 0;

/** Marks the branch until the returned function is called, which is told
 *  whether files changed. `outlived`: the rewrite is by a git of the server
 *  before this one (pull.finishPulls), and nobody can say how long it takes. */
export function beginRewrite(projectId: string, branch: string, outlived = false): (changed?: boolean) => void {
  const key = keyOf(projectId, branch);
  if (running.has(key)) throw new Error(`${key} is already being rewritten`); // callers hold the repo lock
  let finish = () => {};
  running.set(key, { done: new Promise<void>((r) => { finish = r; }), since: Date.now(), outlived });
  return (changed = true) => {
    if (changed) rewrites.set(key, (rewrites.get(key) ?? 0) + 1);
    running.delete(key);
    finish();
  };
}

/** Whether a git of the server before this one still rewrites the project. */
export const outlivedRewrite = (projectId: string): boolean => [...running].some(([key, r]) => r.outlived && key.startsWith(`${projectId}::`));

/** Resolves once no branch of the project is being rewritten. Without a
 *  project, for a stop: no document of an outlived rewrite is open, so
 *  nothing waits for it. */
export async function branchesSettled(projectId?: string): Promise<void> {
  for (;;) {
    const next = [...running].find(([key, r]) => (projectId ? key.startsWith(`${projectId}::`) : !r.outlived));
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

/** For what reads files over several ticks: runs `fn` again when a rewrite of
 *  the branch came in between, so what it read is one version. Not for code
 *  inside a rewrite, which would wait for itself. */
export async function readSettled<T>(projectId: string, branch: string, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    await branchesSettled(projectId);
    const were = rewriteCount(projectId, branch);
    const whole = () => attempt === READS || (!isRewriting(projectId, branch) && rewriteCount(projectId, branch) === were);
    try {
      const out = await fn();
      if (whole()) return out;
    } catch (err) {
      if (whole()) throw err;
    }
  }
}
const READS = 3;

export class FilesBusyError extends Error {
  readonly statusCode = 503;
  constructor(message = 'New commits are just coming into this project. Try again in a moment.') { super(message); }
}

/** A git of the server before this one is still at work: nobody can say for how long. */
export class ProjectShutError extends FilesBusyError {
  readonly code = 'project-shut';
  constructor() { super('The server was stopped while new commits were coming into this project, and git is still at work on its files. The project opens by itself once that is done.'); }
}

let shutWaitMs = 3000;
/** Overridable for tests. */
export function _setShutWait(ms: number): void { shutWaitMs = ms; }

/** branchesSettled for someone who waits for an answer: throws ProjectShutError
 *  when an outlived rewrite is not over after a short wait. */
export async function settledOrShut(projectId: string): Promise<void> {
  if (outlivedRewrite(projectId)) {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((r) => { timer = setTimeout(r, shutWaitMs); });
    try { await Promise.race([branchesSettled(projectId), late]); } finally { clearTimeout(timer); }
    if (outlivedRewrite(projectId)) throw new ProjectShutError();
  }
  await branchesSettled(projectId);
}

export function assertSettled(projectId: string, branch: string): void {
  if (isRewriting(projectId, branch)) throw new FilesBusyError();
}
