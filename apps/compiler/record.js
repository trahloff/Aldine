/**
 * latexmk's record of the files a document was typeset from (.fdb_latexmk):
 * a run is skipped while every file in it still has the noted checksum. It
 * notes a file it did not know before as the file is after TeX, not as TeX
 * read it, so an edit in between passes for typeset. Such a file loses its
 * checksum here, and only the rules that read it run again.
 */
const fs = require('fs');
const path = require('path');

const NOTED = /^( {2}"([^"\n]+)") \S+ (-?\d+) ([0-9a-f]{32}) (".*")$/gm;

/** Take the checksum of every noted source file `is` says yes to. latexmk
 *  trusts a checksum while time and size are the noted ones: the time goes too. */
function forget(fdb, is) {
  let text;
  try { text = fs.readFileSync(fdb, 'utf8'); } catch { return; }
  const next = text.replace(NOTED, (line, head, name, size, md5, from) => (from === '""' && is(name) ? `${head} 0 ${size} ${'0'.repeat(32)} ${from}` : line));
  if (next !== text) fs.writeFileSync(fdb, next);
}

/** Whether a file was written or put in place after `since`. The change time:
 *  a file renamed into place keeps the modification time of its writing. */
function changedAfter(file, since) {
  try { return fs.statSync(file).ctimeMs > since; } catch { return false; }
}

/** The project's files that changed while TeX ran: `cwd` is where it ran, `outAbs` where it wrote. */
function forgetChanged(fdb, { cwd, projectRoot, outAbs, since }) {
  forget(fdb, (name) => {
    const abs = path.resolve(cwd, name);
    return abs.startsWith(projectRoot + path.sep) && !abs.startsWith(outAbs + path.sep) && changedAfter(abs, since);
  });
}

/** A run on the precompiled preamble notes the format in place of the files the
 *  preamble reads. Without the format it must run, whatever they say. */
const forgetFormat = (fdb, { cwd, fmtDir }) => forget(fdb, (name) => path.resolve(cwd, name).startsWith(fmtDir + path.sep));

/** Whether every .bib file noted is there. latexmk runs no BibTeX while one is
 *  missing, in a full run neither. */
function bibsPresent(fdb, cwd) {
  let text;
  try { text = fs.readFileSync(fdb, 'utf8'); } catch { return true; }
  return [...text.matchAll(/^ {2}"([^"\n]+\.bib)" /gm)].every(([, name]) => fs.existsSync(path.resolve(cwd, name)));
}

module.exports = { bibsPresent, forgetChanged, forgetFormat, changedAfter };
