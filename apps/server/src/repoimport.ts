import { cloneRepo } from './gitops.js';
import { repoDir } from './store.js';
import { treeBytes } from './storage.js';
import { IMPORT_LIMIT } from './importlimit.js';

/**
 * Importing a repository from a git host, bounded the way a ZIP import is:
 * the clone (working files and the whole `.git`) may not grow past the
 * unpacked allowance of ALDINE_IMPORT_MAX_MB (importlimit.ts), and it must
 * finish within IMPORT_CLONE_TIMEOUT_MS. git has no size limit of its own, so
 * the directory is measured while git writes it and the clone is stopped
 * once it is over. The caller removes the directory when this throws.
 */

export const IMPORT_CLONE_TIMEOUT_MS = 10 * 60 * 1000;
const POLL_MS = 1000;

export class ImportTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`the repository is larger than the ${Math.round(maxBytes / (1024 * 1024))} MB an import may take (three times ALDINE_IMPORT_MAX_MB, which the server administrator sets)`);
  }
}

export class ImportTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`the repository did not finish downloading within ${Math.round(timeoutMs / 60_000)} minutes`);
  }
}

export interface CloneLimits {
  maxBytes?: number;
  timeoutMs?: number;
  pollMs?: number;
}

/** cloneRepo within the import limits; resolves with what cloneRepo returns plus the clone's size. */
export async function cloneWithinLimits(id: string, tokenUrl: string, limits: CloneLimits = {}): Promise<{ remoteBranch: string; bytes: number }> {
  const maxBytes = limits.maxBytes ?? IMPORT_LIMIT.unpackedBytes;
  const timeoutMs = limits.timeoutMs ?? IMPORT_CLONE_TIMEOUT_MS;
  const dir = repoDir(id);
  const ctl = new AbortController();
  let stopped: Error | null = null;
  const stop = (err: Error) => { if (!stopped) { stopped = err; ctl.abort(err); } };
  const deadline = setTimeout(() => stop(new ImportTimeoutError(timeoutMs)), timeoutMs);
  let measuring = false;
  const poll = setInterval(() => {
    if (measuring) return;
    measuring = true;
    treeBytes(dir).then((n) => { if (n > maxBytes) stop(new ImportTooLargeError(maxBytes)); }, () => {}).finally(() => { measuring = false; });
  }, limits.pollMs ?? POLL_MS);
  try {
    const { remoteBranch } = await cloneRepo(id, tokenUrl, { signal: ctl.signal });
    if (stopped) throw stopped;
    const bytes = await treeBytes(dir);
    if (bytes > maxBytes) throw new ImportTooLargeError(maxBytes);
    return { remoteBranch, bytes };
  } catch (err) {
    throw stopped ?? err;
  } finally {
    clearTimeout(deadline);
    clearInterval(poll);
  }
}
