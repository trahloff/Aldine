/** Errors of a volume that takes no more bytes, whatever the path. */
const FULL = new Set(['ENOSPC', 'EDQUOT']);
/** Errors that can end without anyone touching the file: a full, read-only,
 *  failing or absent volume, a refused permission, a server short of handles.
 *  Any other (a folder where the file belongs, a name too long) stays. */
const DISK = new Set([...FULL, 'EROFS', 'EIO', 'EACCES', 'EPERM', 'EBUSY', 'ETXTBSY', 'ENOENT', 'ENODEV', 'ENXIO', 'ESTALE', 'ETIMEDOUT', 'EAGAIN', 'EINTR', 'EMFILE', 'ENFILE', 'ENOMEM', 'ENOTCONN', 'EHOSTDOWN', 'EHOSTUNREACH', 'EXDEV', 'EFBIG']);
const code = (err: unknown) => (err as NodeJS.ErrnoException | undefined)?.code ?? '';

/** Whether a write that failed with `err` can work later at the same place. */
export const isDiskError = (err: unknown): boolean => DISK.has(code(err));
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
