# Word co-authors: send a paper to Word and bring tracked changes back

**Status:** not started. Issue: [#640](https://github.com/trahloff/Aldine/issues/640).

## Goal

A LaTeX paper goes out as an ordinary .docx, is edited with Track Changes, and
every insertion, deletion and comment comes back to its place in the LaTeX, as a
suggestion. Over 1,000 unseen papers: every change accounted for, every
untouched byte of source unchanged, citations and cross-references intact.

## How it is measured

People edit real papers in Microsoft Word on Windows and Mac, and what they did
is compared with what arrived. A change that cannot be placed is shown, never
dropped. Sending and returning without edits leaves the source byte-identical.

## Known so far

27 arXiv papers from LaTeX to Word and back with Pandoc 3.1.3, default settings,
nobody editing in between:

- 22 produced a Word file; 3 failed, 2 took longer than 8 s.
- 9 of the 22 had formulas left as raw TeX, 468 in all.
- All 1,160 cross-reference commands and all 896 citations were gone on return.
- 835 labels became 672.

Conversion alone loses the paper's structure. Each piece of the Word file has to
know where in the source it came from.

## Hard parts

Matching an edited sentence to LaTeX that holds commands, citations and
formulas, after the LaTeX has moved on. Word users also edit formulas and tables,
split paragraphs, and accept changes before they send the file back.
