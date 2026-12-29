import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { config } from './config.js';
import { NotUtf8Error } from './util.js';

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
export const pendingDir = path.join(config.dataDir, '.pending-writes');

const code = (err: unknown) => (err as NodeJS.ErrnoException)?.code ?? '';

// What a crash in the middle of a write left behind. Another server may be
// writing into the same folder right now, hence the age.
try {
  for (const name of fs.readdirSync(pendingDir)) {
    const file = path.join(pendingDir, name);
    if (Date.now() - fs.lstatSync(file).mtimeMs > 60 * 60 * 1000) fs.rmSync(file, { recursive: true, force: true });
  }
} catch { /* no folder yet, or another server cleaned up first */ }

/** The swap is not possible here: projects on a volume of their own, a file
 *  that is a mount point, a folder that takes no new entries. */
export const SWAP_UNSUPPORTED = new Set(['EXDEV', 'EBUSY', 'EPERM', 'EACCES', 'EROFS']);
let warned = false;

/** A new folder to prepare several files in. The caller removes it; `name` says whose it is. */
export function pendingFolder(name: string): string {
  fs.mkdirSync(pendingDir, { recursive: true });
  return fs.mkdtempSync(path.join(pendingDir, name));
}

/** Replace the file at `abs` in one step, or create it; its folder must
 *  exist. An existing file keeps its permissions. `existing`: refuse with
 *  ENOENT when there is no file to replace. A link at `abs` is replaced,
 *  never followed. Text never takes the place of bytes that are not UTF-8
 *  (NotUtf8Error); an upload, a Buffer, does. */
export function writeProjectFile(abs: string, data: string | Buffer, opts: { existing?: boolean } = {}): void {
  const before = fs.lstatSync(abs, { throwIfNoEntry: false });
  if (!before && opts.existing) throw Object.assign(new Error(`ENOENT: no such file: ${path.basename(abs)}`), { code: 'ENOENT' });
  if (typeof data === 'string' && before?.isFile() && before.size && !isUtf8(fs.readFileSync(abs))) throw new NotUtf8Error(path.basename(abs));
  // The compiler can write to this volume. A new name each time, created
  // exclusively and changed through its descriptor, leaves it no link to
  // plant that would send the bytes into a file of this server.
  const pending = path.join(pendingDir, crypto.randomBytes(8).toString('hex'));
  try {
    fs.mkdirSync(pendingDir, { recursive: true });
    const fd = fs.openSync(pending, 'wx');
    try {
      fs.writeFileSync(fd, data);
      const mode = before?.isFile() ? before.mode & 0o777 : null;
      if (mode !== null && (fs.fstatSync(fd).mode & 0o777) !== mode) fs.fchmodSync(fd, mode);
    } finally { fs.closeSync(fd); }
    fs.renameSync(pending, abs);
  } catch (err) {
    fs.rmSync(pending, { force: true });
    if (!SWAP_UNSUPPORTED.has(code(err)) || before?.isSymbolicLink()) throw err;
    if (!warned) {
      warned = true;
      console.warn(`[aldine] project files are written in place, because swapping them in failed (${code(err)}). A version made during a save can record a file as empty. Check that ${pendingDir} is writable and on the same volume as the projects.`);
    }
    const old = before?.isFile() ? fs.readFileSync(abs) : null;
    try { fs.writeFileSync(abs, data); } catch (again) {
      // Emptied first, then no room: the old bytes fit where they were.
      try { if (old) fs.writeFileSync(abs, old); else if (!before) fs.rmSync(abs, { force: true }); } catch { /* the caller has the text and tries again */ }
      throw again;
    }
  }
}
