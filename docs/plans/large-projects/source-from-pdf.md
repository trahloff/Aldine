# The LaTeX of a paper from its PDF alone

**Status:** not started. Issue: [#643](https://github.com/trahloff/Aldine/issues/643).

## Goal

Drop in a PDF whose source is lost and get an editable project that prints the
same pages. On 9 in 10 unseen papers every letter, number and symbol matches,
and on 95% of the pages each sits within 0.1 pt of the original. Differences are
marked. Sections, citations, labels, tables and formulas are real ones; a page
of letters at fixed places does not count.

## Known so far

One dense column of a two-column paper, typed again by an assistant from the
page image and its text, without seeing the source:

- 614 of 648 words (95%) sat within 0.05 pt horizontally on the first try. The
  other 34 belonged to one paragraph that broke differently.
- Vertically only 52 matched, because one column alone was not stretched to the
  page.

Whole papers, tables and figures are untested.

## Constraints

PDFs are read only inside the compiler container. If reading a page takes a
model, the person's own assistant does it and Aldine compares the result.

## Hard parts

One wrong line break moves everything below it. Vertical space stretches,
figures float, the class may be unknown. Scans are harder still.
