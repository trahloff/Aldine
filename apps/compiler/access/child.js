/**
 * Writes and checks one tagged PDF, in a process of its own: what it reads,
 * the PDFs and the record, was made by an untrusted document. index.js starts
 * it confined, under a memory limit, and ends it at the deadline.
 *
 * Its argument is JSON: { dir, rootFile, runIn, engine, original, recorded,
 * record, out, fonts, glyphs, missing, rewritten, until, web }: `recorded` is the PDF
 * `record` describes; for LuaLaTeX and XeLaTeX `record` holds the marks of the second
 * run and `recorded` is the original. `missing` are the characters the engine's
 * log says a font dropped ({ char, font, times }), which the record does not
 * carry; `rewritten`, the files it says TeX wrote more than once; `until`, when all has to be done. `web`, when a web page is wanted:
 * { out, font }, the page's file and a font for its formulas. The last whole
 * line it prints is the answer, JSON: { ok, reason, error, report, compiled,
 * faults }, `faults` for the log (guard.js); the page comes after a first
 * answer, so that nothing about it can cost the PDF.
 */
const fs = require('fs');
const { getCompileCacheDir } = require('module');
const { tagAnyway } = require('./tag.js');
const { compareApart, TooLarge } = require('./compare.js');
const { TooDeep } = require('./depth.js');

/** Lists of the report are cut here: past this nobody reads on. */
const MAX_ROWS = 500;
const NO_PAGE = { bytes: 0, pictures: null, references: null };

/** Node says with a RangeError that a string or an array became too large, but also that calls went too deep, which is a fault here. */
const isTooLarge = (err) => err instanceof RangeError && !/call stack/.test(err.message);

/** `compiled`: whether it runs from the programs index.js names (COMPILED). Node has no folder where they are of another version or user, as it cannot make one here. */
const answer = (o) => fs.writeSync(1, `\n${JSON.stringify({ ...o, compiled: !!getCompileCacheDir?.() })}\n`);

/** The record's bytes, which nobody here holds on to: they are many. */
function recordOf(file, pdf, engine) {
  const bytes = fs.readFileSync(file);
  if (engine === 'pdf') return bytes;
  const { writeRecord } = require('./lua/record.js');
  return Buffer.from(writeRecord(bytes, pdf, { sameEngine: engine === 'lualatex' }).record, 'latin1');
}

async function main({ dir, rootFile, runIn, engine, original, recorded, record, out, fonts, glyphs, missing, rewritten, until, web }) {
  const pdf = fs.readFileSync(recorded);
  const { pdf: tagged, report, standIns, web: made, faults } = tagAnyway({ pdf, dir, rootFile, runIn, fonts, glyphs, missing, rewritten, until }, () => recordOf(record, pdf, engine));
  report.engine = engine;
  for (const key of ['figures', 'symbols', 'untagged', 'notes', 'fonts']) report[key] = report[key].slice(0, MAX_ROWS);
  fs.writeFileSync(out, tagged);

  try { report.pages = await compareApart(original, out, standIns); } catch (err) {
    // nobody knows how it looks
    fs.rmSync(out, { force: true });
    throw err;
  }
  report.passed = !['figures', 'symbols', 'untagged'].some((key) => report[key].length) && !report.notes.some((note) => note.open)
    && report.fonts.every((f) => f.standIn) && !report.pages.different.length;
  if (report.pages.different.length || !report.pages.total) {
    fs.rmSync(out, { force: true });
    const n = report.pages.different.length;
    return { ok: false, reason: 'changed', error: n ? `${n === 1 ? `Page ${report.pages.different[0]} of the accessible PDF does` : `${n} pages of the accessible PDF do`} not look like the original, so it is not offered.` : 'The accessible PDF could not be compared with the original, so it is not offered.', report };
  }
  const done = { ok: true, reason: null, error: null, report, ...(faults.length && { faults }) };
  if (!web) return done;
  report.web = { ...NO_PAGE, error: 'limit' };
  answer(done);
  try {
    const { webPage } = require('./web.js');
    const { html, report: page } = await webPage(made, web.font, () => until - Date.now());
    fs.writeFileSync(web.out, html);
    report.web = page;
  } catch (err) {
    const large = isTooLarge(err) || until < Date.now();
    report.web = { ...NO_PAGE, error: large ? 'limit' : 'failed' };
    if (!large) return { ...done, detail: `web page: ${String(err?.stack || err).slice(0, 2000)}` };
  }
  return done;
}

main(JSON.parse(process.argv[2])).then(answer, (err) => {
  const large = err instanceof TooLarge || isTooLarge(err) || ['ERR_FS_FILE_TOO_LARGE', 'ERR_STRING_TOO_LONG'].includes(err?.code);
  if (err instanceof TooDeep) answer({ ok: false, reason: 'limit', nested: true, error: 'Boxes, tables or formulas stand in each other too deeply for an accessible PDF.' });
  else if (large) answer({ ok: false, reason: 'limit', error: 'The document is too large for an accessible PDF.' });
  else if (err?.constructor?.name === 'Refused') answer({ ok: false, reason: err.reason, error: err.message });
  else answer({ ok: false, reason: 'failed', error: null, detail: String(err?.stack || err).slice(0, 2000) });
});
