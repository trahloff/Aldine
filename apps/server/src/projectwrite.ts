import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

/**
 * Writes of files in a project's checkout. git and the TeX tools read the
 * checkout from other processes at any time, so a file must never be seen
 * emptied or half written: a commit that read it then records the file as
 * empty.
 *
 * The new bytes are prepared in a folder of their own beside the projects,
 * not next to the file. There, `git add -A` or a typeset could pick the
 * temporary file up, and a document could tamper with it.
 *
 * Not flushed to disk: the Yjs snapshot is (durable.ts), and these files are
 * written on every pause in typing.
 */
const pendingDir = path.join(config.dataDir, '.pending-writes');
/** Every write is synchronous, so one name per process is enough, and a
 *  crash leaves at most one file behind. */
const pendingFile = path.join(pendingDir, crypto.randomBytes(8).toString('hex'));

const code = (err: unknown) => (err as NodeJS.ErrnoException)?.code ?? '';

/** The swap is not possible here: projects on a volume of their own, a file
 *  that is a mount point, a folder that takes no new entries. */
const SWAP_UNSUPPORTED = new Set(['EXDEV', 'EBUSY', 'EPERM', 'EACCES', 'EROFS']);

/** Replace the file at `abs` in one step, or create it; its folder must
 *  exist. An existing file keeps its permissions. `existing`: refuse with
 *  ENOENT when there is no file to replace. A link at `abs` is replaced,
 *  never followed. */
export function writeProjectFile(abs: string, data: string | Buffer, opts: { existing?: boolean } = {}): void {
  const before = fs.lstatSync(abs, { throwIfNoEntry: false });
  if (!before && opts.existing) throw Object.assign(new Error(`ENOENT: no such file: ${path.basename(abs)}`), { code: 'ENOENT' });
  try {
    fs.mkdirSync(pendingDir, { recursive: true });
    fs.writeFileSync(pendingFile, data);
    if (before?.isFile()) fs.chmodSync(pendingFile, before.mode & 0o777);
    fs.renameSync(pendingFile, abs);
  } catch (err) {
    fs.rmSync(pendingFile, { force: true });
    if (!SWAP_UNSUPPORTED.has(code(err)) || before?.isSymbolicLink()) throw err;
    fs.writeFileSync(abs, data);
  }
}
