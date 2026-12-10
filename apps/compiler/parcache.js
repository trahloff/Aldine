/**
 * biber is a PAR-packed program: every start opens PAR_GLOBAL_TEMP/inc.lock
 * for writing, and the first use of each of its compiled modules writes that
 * module into the same directory. The image extracts biber there once, as
 * root, so a first typeset does not spend ~90 s unpacking; the service then
 * runs as another user (aldine, or whatever uid CI picks) who cannot write it.
 *
 * Each typeset gets a fresh directory of its own (open): links to everything
 * the image extracted, room for its own inc.lock and modules, removed when the
 * typeset ends (close). Nothing one typeset writes there reaches another, and
 * the image's copy stays root's and unchanged.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * A new directory under `base` linked to the extracted copy `shared`.
 * Throws with the reason when it cannot be made.
 */
function open(shared, base = os.tmpdir()) {
  const entries = fs.readdirSync(shared);
  if (!entries.includes('inc')) throw new Error(`${shared} holds no extracted biber (no inc directory)`);
  const dir = fs.mkdtempSync(path.join(base, 'aldine-par-'));
  try {
    // mkdtemp makes a new name; check it is this user's private directory all the same.
    const st = fs.lstatSync(dir);
    if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077) !== 0) {
      throw new Error(`${dir} is not a private directory of this user`);
    }
    for (const name of entries) {
      if (name !== 'inc.lock') fs.symlinkSync(path.join(shared, name), path.join(dir, name));
    }
    return dir;
  } catch (e) {
    close(dir);
    throw e;
  }
}

/** Removes a directory open() made; the links go, what they point at stays. */
function close(dir) {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}

/** Whether typesets can give biber a directory: { available, error? }. */
function probe(shared, base = os.tmpdir()) {
  if (!shared) return { available: true, cache: 'per-user' };
  try {
    close(open(shared, base));
    return { available: true, cache: shared };
  } catch (e) {
    return { available: false, error: String(e && e.message || e) };
  }
}

module.exports = { open, close, probe };
