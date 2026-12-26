import { constants } from 'node:os';

/** Errors of a volume that takes no more bytes, whatever the path. */
const FULL = new Set(['ENOSPC', 'EDQUOT']);
/** Errors that stay until someone changes what is at the path: something else
 *  where the file or its folder belongs, a link (safeJoin), a name too long. */
const PERMANENT = new Set(['ENOTDIR', 'EISDIR', 'EEXIST', 'ENOTEMPTY', 'ENAMETOOLONG', 'ELOOP']);
/** Node has no name for some errors (EDQUOT, ESTALE): their code is
 *  "Unknown system error -122", and the number differs between systems. */
const NAMES = new Map(Object.entries(constants.errno).map(([name, n]) => [n, name]));
const code = (err: unknown): string => {
  const { code: c, errno } = (err ?? {}) as NodeJS.ErrnoException;
  if (typeof c === 'string' && !c.startsWith('Unknown system error')) return c;
  return (typeof errno === 'number' && NAMES.get(Math.abs(errno))) || c || '';
};

/** Whether a write that failed with `err` fails at the same place for good. */
export const isPermanent = (err: unknown): boolean => PERMANENT.has(code(err));
/** Whether the system refused the write, for a reason that can pass. */
const isDiskError = (err: unknown): boolean => /^(E(?!RR_)|Unknown system error)/.test(code(err)) && !isPermanent(err);
/** Whether `err` is about the space on the volume, not about one file. */
export const isVolumeFull = (err: unknown): boolean => FULL.has(code(err)) || code(err) === 'EROFS';

/** What a person or an assistant can be told about a write that failed; no path, no errno. */
const told = (err: unknown) => `${FULL.has(code(err)) ? 'The server’s disk is full, so it cannot save files.' : isDiskError(err) ? 'The server cannot write to its disk.' : 'The server could not save an open file.'} Tell whoever runs the server.`;

/** Open documents could not be written before a read or a change of the
 *  files: the files are older than what people see, so nothing may be
 *  answered from them, least of all with a content version. `files`: which. */
export class NotStoredError extends Error {
  constructor(cause: unknown, readonly files: string[] = []) { super(told(cause), { cause }); }
}

/** The sentence for `err` when the disk is the reason, else null. A refused
 *  permission counts only where the caller knows it was a file of ours. */
export function diskTrouble(err: unknown): string | null {
  if (err instanceof NotStoredError) return err.message;
  return isVolumeFull(err) ? told(err) : null;
}
