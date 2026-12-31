/**
 * The engine side of LuaLaTeX and XeLaTeX documents: typesets the document once
 * more with marks; record.js makes the shared record of them.
 *
 * LuaLaTeX: the marks add nothing to the page, so the run gives the same PDF and
 * its characters are those of the original one by one. XeLaTeX has no way to
 * mark a piece; LuaLaTeX typesets the document again and the characters of the
 * two are matched. Too few matches: refused.
 */
const fs = require('fs');
const path = require('path');
const { Refused, Unmarked } = require('./refused.js');

const HERE = __dirname + path.sep;
/** So much of two messages has to agree for one error: what stands behind it is told in other words here and in /compile's list. */
const SAME = 60;
/** What stands before a message from a file TeX made, as the .aux (server.js). */
const GENERATED = /^\S+ \(generated\)(?: line \d+)?: /;

/** TeX's date and time for the second typeset: those of the first, for \today. With SOURCE_DATE_EPOCH the engine has taken that one's already. */
function dateOf(file) {
  const t = fs.lstatSync(file, { throwIfNoEntry: false })?.mtime;
  if (!t) return '';
  return `\\directlua{if not os.getenv('SOURCE_DATE_EPOCH') then tex.year=${t.getFullYear()} tex.month=${t.getMonth() + 1} tex.day=${t.getDate()} tex.time=${t.getHours() * 60 + t.getMinutes()} end}`;
}

/**
 * base: the main file's name without `.tex`; main: its path from the folder
 * `run` starts programs in; outAbs: where the ordinary typeset
 * left its files, which this one reads and writes over; original: its PDF, now
 * under another name; known: the errors of that typeset, as /compile
 * lists them; run(command, args): starts a program: a promise of { code, out },
 * its exit code and what it printed.
 *
 * Resolves with the path of the marks, for writeRecord (record.js). Rejects
 * with Refused. Nothing the document made is read here: the marks and the PDF
 * are for a confined process.
 */
async function markWithLua({ base, main, engine, outAbs, original, known = [], run }) {
  const marks = path.join(outAbs, 'aldine-marks.txt');
  fs.rmSync(marks, { recursive: true, force: true });
  const before = engine === 'xelatex' ? '\\input{\\aldinedir xetex/as-xetex.tex}' : '';
  const { code, out } = await run('lualatex', [
    '-no-shell-escape', '-interaction=nonstopmode', '-file-line-error',
    `-jobname=${base}`, `-output-directory=${outAbs}`,
    `${dateOf(original)}\\def\\aldinedir{${HERE}}${before}\\input{\\aldinedir marks.tex}\\input{${main}}`,
  ]);
  if (!fs.lstatSync(marks, { throwIfNoEntry: false })?.isFile()) {
    throw new Refused('The document could not be typeset a second time with LuaLaTeX.');
  }
  // errors the ordinary typeset did not have: marks beside them say things that are not so, and the pages, which are that one's, do not show it
  if (code !== 0) {
    const errors = [...(out || '').replace(/^! /gm, '!: ').matchAll(/^(?:(?:\.\/)?(.+?):(\d+)|!): (.+)/gm)].map(([, file, line, message]) => ({ message, file: file || null, line: Number(line) || null }));
    const isKnown = ({ message, line }) => known.some((k) => {
      const said = String(k.message).replace(GENERATED, '').slice(0, SAME);
      return (message.startsWith(said) || said.startsWith(message)) && (!k.line || k.line === line);
    });
    const added = errors.find((e) => !isKnown(e));
    if (added || !errors.length) throw new Unmarked(added ? { ...added, message: added.message.slice(0, 300) } : null, known.length > 0);
  }
  return marks;
}

module.exports = { markWithLua, Refused, Unmarked };
