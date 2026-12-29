/**
 * Which branches git is rewriting under their open documents right now
 * (collab.rewriteUnderDocs). Until it is done the files are neither the old
 * nor the new version and no document is stored. A write in between would be
 * built on text people have typed past, or be overwritten by git, so
 * store.writeFile, deleteFile and renameFile refuse it. Code that holds the
 * repo lock never meets a rewrite; everything else writes through
 * `betweenRewrites`.
 */
const running = new Map<string, { done: Promise<void>; since: number; shut: Shut | null }>();
/** Why nobody can say how long a rewrite takes: a git of the server before this
 *  one still runs, or what a cut-off one left cannot be put right yet (pull.ts). */
export interface Shut {
  message: string;
  /** Somebody waits for the project. */
  tryNow?: () => void;
  /** The project is deleted for good: nothing is put right any more. Absent while a git is at work. */
  giveUp?: () => void;
}
/** Told when the project becomes shut. */
const onShut = new Map<string, Set<() => void>>();
export const GIT_AT_WORK = 'The server was stopped while new commits were coming into this project, and git is still at work on its files. The project opens by itself once that is done.';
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
 *  whether files changed. */
export function beginRewrite(projectId: string, branch: string, shut: Shut | boolean = false): (changed?: boolean) => void {
  const key = keyOf(projectId, branch);
  if (running.has(key)) throw new Error(`${key} is already being rewritten`); // callers hold the repo lock
  let finish = () => {};
  running.set(key, { done: new Promise<void>((r) => { finish = r; }), since: Date.now(), shut: shut === true ? { message: GIT_AT_WORK } : shut || null });
  return (changed = true) => {
    if (changed) rewrites.set(key, (rewrites.get(key) ?? 0) + 1);
    running.delete(key);
    finish();
  };
}

/** beginRewrite for a project that has to stay shut. A rewrite that is running
 *  on the branch becomes the shut one, and ends as it would have. */
export function shutRewrite(projectId: string, branch: string, shut: Shut): () => void {
  const r = running.get(keyOf(projectId, branch));
  let finish = () => {};
  if (r) r.shut = shut; else finish = beginRewrite(projectId, branch, shut);
  for (const tell of [...onShut.get(projectId) ?? [], ...onShut.get('') ?? []]) tell();
  return finish;
}

const shutOf = (projectId: string): Shut | null => [...running].find(([key, r]) => r.shut && key.startsWith(`${projectId}::`))?.[1].shut ?? null;
/** Whether the project is shut until further notice. */
export const outlivedRewrite = (projectId: string): boolean => !!shutOf(projectId);
/** Whether a shut project may be deleted for good: no git moves its files. */
export const mayGiveUp = (projectId: string): boolean => !!shutOf(projectId)?.giveUp;
/** Before a project's files go for good: ends what is tried to put them right. */
export async function giveUpShut(projectId: string): Promise<void> {
  const shut = shutOf(projectId);
  if (!shut?.giveUp) return;
  shut.giveUp();
  await branchesSettled(projectId);
}

/** `p`, for someone who waits for an answer: rejects with ProjectShutError when the project is or becomes shut first. */
export function unlessShut<T>(projectId: string, p: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const all = onShut.get(projectId) ?? new Set();
    onShut.set(projectId, all);
    // in the next step: by then the reason is known
    const tell = () => queueMicrotask(() => reject(new ProjectShutError(shutOf(projectId)?.message)));
    all.add(tell);
    if (outlivedRewrite(projectId)) tell();
    p.then(resolve, reject).finally(() => { all.delete(tell); if (!all.size && onShut.get(projectId) === all) onShut.delete(projectId); });
  });
}

/** Somebody opens the project: what keeps it shut is tried again soon. */
export const wantsOpen = (projectId: string): void => shutOf(projectId)?.tryNow?.();

/** Resolves once no branch of the project is being rewritten, however long it
 *  is shut: whoever waits for an answer uses settledOrShut. Without a
 *  project, for a stop: nothing waits for a shut one, which the next start
 *  goes on with. */
export async function branchesSettled(projectId?: string): Promise<void> {
  for (;;) {
    const next = [...running].find(([key, r]) => (projectId ? key.startsWith(`${projectId}::`) : !r.shut));
    if (!next) return;
    if (projectId) { await next[1].done; continue; }
    const any = onShut.get('') ?? new Set();
    onShut.set('', any);
    let tell = () => {};
    try { await Promise.race([next[1].done, new Promise<void>((r) => { tell = r; any.add(tell); })]); } finally { any.delete(tell); }
  }
}

/** Runs `fn` in one tick in which no branch of the project is being
 *  rewritten: flush, read, write and refresh all belong inside it. */
export async function betweenRewrites<T>(projectId: string, fn: () => T extends Promise<unknown> ? never : T): Promise<T> {
  while (rewriting(projectId)) await settledOrShut(projectId);
  return fn();
}

/** For what reads files over several ticks: runs `fn` again when a rewrite of
 *  the branch came in between, so what it read is one version. Not for code
 *  inside a rewrite, which would wait for itself. */
export async function readSettled<T>(projectId: string, branch: string, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    await settledOrShut(projectId);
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

/** Nobody can say for how long. */
export class ProjectShutError extends FilesBusyError {
  readonly code = 'project-shut';
  constructor(message = GIT_AT_WORK) { super(message); }
}

/** For a step that may fail without harm: only the refusal of a shut project goes on. */
export const unlessShutError = (err: unknown): void => { if (err instanceof ProjectShutError) throw err; };

let shutWaitMs = 3000;
/** Overridable for tests. */
export function _setShutWait(ms: number): void { shutWaitMs = ms; }

/** branchesSettled for someone who waits for an answer: throws ProjectShutError
 *  when the project is shut and not open after a short wait, or becomes shut. */
export async function settledOrShut(projectId: string, ms = shutWaitMs): Promise<void> {
  if (outlivedRewrite(projectId)) {
    wantsOpen(projectId);
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((r) => { timer = setTimeout(r, ms); });
    try { await Promise.race([branchesSettled(projectId), late]); } finally { clearTimeout(timer); }
    const shut = shutOf(projectId);
    if (shut) throw new ProjectShutError(shut.message);
  }
  if (rewriting(projectId)) await unlessShut(projectId, branchesSettled(projectId));
}

export function assertSettled(projectId: string, branch: string): void {
  if (isRewriting(projectId, branch)) throw new FilesBusyError();
}
