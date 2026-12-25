/** Errors of a volume that takes no more bytes, whatever the path. */
const FULL = new Set(['ENOSPC', 'EDQUOT']);
const code = (err: unknown) => (err as NodeJS.ErrnoException | undefined)?.code ?? '';

/** What a person or an assistant can be told about a write the disk refused; no path, no errno. */
const told = (err: unknown) => `${FULL.has(code(err)) ? 'The server’s disk is full, so it cannot save files.' : 'The server cannot write to its disk.'} Tell whoever runs the server.`;

/** Open documents could not be written before a read or a change of the
 *  files: the files are older than what people see, so nothing may be
 *  answered from them, least of all with a content version. */
export class NotStoredError extends Error {
  constructor(cause: unknown) { super(told(cause), { cause }); }
}

/** The sentence for `err` when the disk is the reason, else null. A refused
 *  permission counts only where the caller knows it was a file of ours. */
export function diskTrouble(err: unknown): string | null {
  if (err instanceof NotStoredError) return err.message;
  return FULL.has(code(err)) || code(err) === 'EROFS' ? told(err) : null;
}
