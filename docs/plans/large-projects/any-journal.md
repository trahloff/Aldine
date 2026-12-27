# One LaTeX file, everything a journal asks for

**Status:** not started. Issue: [#639](https://github.com/trahloff/Aldine/issues/639).

## Goal

From one project: the journal's own layout, a clean source ZIP, an accessible
PDF, a web page and JATS XML. 100 journals of at least 10 publishers, and 95 of
100 unseen papers pass the journal's upload checks without edits by hand.

## First version

"Move this paper to another journal" for five common journals, with JATS and
HTML for one small journal that already works in LaTeX. Nothing is submitted
without the author.

## Known so far

- 25 publisher kits work for new projects; Elsevier's CAS kit, SAGE and PLOS
  did not make it ([venue-kits-spec.md](../../venue-kits-spec.md)). Aldine does
  not convert an existing paper.
- A generic converter is not enough: Pandoc 3.1.3 turned 22 of 27 arXiv papers
  into a Word file, and 9 of those kept formulas as raw TeX.
- One LaTeX journal runs for [$705 a year plus $1 an
  article](https://arxiv.org/pdf/2504.10424), so a small journal can work this way.
- The accessible PDF and the web page come from [accessible-pdf.md](accessible-pdf.md).

## Constraints

Kits come from the publisher when a project is created; the repository
redistributes none. Only the server downloads, only from a fixed list.

## Hard parts

Authors define their own commands, so meaning has to be recovered from what TeX
does. Journal rules sit in prose and change. Two columns break wide formulas
and tables; the author must see each such place.
