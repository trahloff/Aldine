# Accessible PDF and web page from real LaTeX papers

**Status:** being built since 27 December 2026. Issue: [#636](https://github.com/trahloff/Aldine/issues/636). Please comment
there before starting on the same thing.

## Goal

At least 95 of 100 real, existing papers become a PDF and a web page that a
screen reader reads correctly: headings, reading order, tables, formulas and
figure descriptions. The author's source and the look of the pages stay as they
are. In use before 26 April 2027, when
[US rules for larger public bodies](https://www.federalregister.gov/documents/2026/04/20/2026-07663/),
state universities among them, take effect.

## How it is measured

A paper counts only if all of this holds:

1. The pages look the same, and no word, link or bookmark is lost.
2. The file claims PDF/UA and veraPDF finds nothing.
3. The tags are true to the LaTeX source: heading levels, whole paragraphs in
   order, every table cell with its header, one figure per picture, captions
   with their float, every formula with MathML or a spoken text.
4. A reader (pdf.js) announces the headings and reads the words.

A figure the author never described is reported to the author. A description is
never made up. 100 papers are kept away from the people building it. Blind and
low-vision readers have to test the result; no checker replaces that.

## Known so far

- **veraPDF alone proves little.** Of 30 copies of a good test paper, each
  broken in one way, it passed 24, one with a hollow structure among them.
- **Papers use parts the LaTeX Project lists as not yet compatible** with
  tagging: 53 of 66 random arXiv papers did, most often `multirow`,
  `subcaption` and `caption`. This was a lookup, not a test run.
- **Switching on LaTeX's own tagging changes the pages** (first results, TeX
  Live 2026): `\DocumentMetadata` replaces the code for lists, headings,
  floats and the contents page. No paper of 26 tried kept all its pages.
- **Two routes that leave the page alone work on first papers:** marking a
  second, invisible copy typeset by LuaLaTeX and carrying the tags over to the
  original PDF; and a pdfTeX that records what each piece is while it typesets,
  with a separate program writing the tags. They are being compared.
- pdf.js ignores `ActualText` and drops soft hyphens. Chromium's PDF viewer
  passes on only headings, links, pictures and paragraphs.

## Constraints

- Work on a throwaway copy, as `apps/server/src/submission.ts` does.
- PDFs are untrusted: read them only inside the compiler container
  (`apps/compiler/pdfcheck.js`).
- Aldine runs no model of its own. A person's assistant may suggest a figure
  description; the author approves it.
