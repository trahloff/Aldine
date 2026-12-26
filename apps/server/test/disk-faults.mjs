/**
 * A disk that refuses writes, for tests: `faults.files` / `faults.snapshots`
 * hold the errno a write of project files / of the collab snapshots gets, or
 * null. `faults.tear`: a file written in place is emptied before it fails, as
 * a full disk leaves it.
 *
 * Preloaded into a server (`--import`, with DISK_FAULT_FLAG naming a file), it
 * refuses both for as long as that file is there.
 */
import fs from 'node:fs';
import path from 'node:path';

export const faults = { files: null, snapshots: null, tear: false, tries: 0, errno: undefined };

export function breakDisk(dataDir, metaDir) {
  const yjs = path.join(metaDir, 'yjs') + path.sep;
  const data = dataDir + path.sep;
  const check = (file) => {
    if (typeof file !== 'string') return;
    const code = file.startsWith(yjs) ? faults.snapshots : file.startsWith(data) && !file.includes(`${path.sep}.git${path.sep}`) ? faults.files : null;
    if (!code) return;
    if (file.startsWith(data)) faults.tries++;
    throw Object.assign(new Error(`${code}: refused by the test, '${file}'`), { code, errno: faults.errno });
  };
  const { openSync, writeFileSync } = fs;
  fs.openSync = (file, flags = 'r', ...rest) => { if (flags !== 'r') check(file); return openSync(file, flags, ...rest); };
  fs.writeFileSync = (file, ...rest) => {
    try { check(file); } catch (err) { if (faults.tear) writeFileSync(file, ''); throw err; }
    return writeFileSync(file, ...rest);
  };
}

if (process.env.DISK_FAULT_FLAG) {
  for (const k of ['files', 'snapshots']) Object.defineProperty(faults, k, { get: () => (fs.existsSync(process.env.DISK_FAULT_FLAG) ? 'ENOSPC' : null) });
  breakDisk(process.env.DATA_DIR, process.env.META_DIR);
}
