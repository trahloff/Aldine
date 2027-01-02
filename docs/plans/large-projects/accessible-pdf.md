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
2. veraPDF finds nothing, but for the missing label in a file that does not
   claim PDF/UA-1. It claims that only when Aldine's own check found nothing
   that falls short of it.
3. The tags are true to the LaTeX source: heading levels, whole paragraphs in
   order, every table cell with its header, one figure per picture, captions
   with their float, every formula with MathML or a spoken text.
4. A reader (pdf.js) announces the headings and reads the words.

A figure the author never described is reported to the author. A description is
never made up. 100 papers are kept away from the people building it. Blind and
low-vision readers have to test the result; no checker replaces that.

## First result

December 2026: arXiv papers that had not been used to build it, each read
whole, by software and not by people. One misleading place anywhere, in a formula, a table, a note
or a label, counts against the whole paper.

| | Until the third round | Fourth round | Fifth round | Sixth round | Seventh round | Eighth round | Ninth round | Tenth round | Eleventh round | Twelfth round |
|---|---|---|---|---|---|---|---|---|---|---|
| Papers in English, by lot, without a misleading place | 34 of 97 | 20 of 42 | 23 of 48 | 16 of 48 | 14 of 24 | 23 of 48 | 25 of 48 | 25 of 48 | 25 of 48 | 34 of 48 |
| Papers with four tables or more without one | not counted apart | 9 of 11 | not counted again | not counted again | not counted again | not counted again | not counted again | not counted again | not counted again | not counted again |
| Papers in other languages without one | not counted | 5 of 18 | 0 of 8 | not counted | 0 of 8 | 4 of 16 | 3 of 12 | 1 of 15 | 6 of 15 | 5 of 13 |
| Papers that get an accessible PDF, in another count | 450 of 450 | 450 of 450 | 170 of 170 | 170 of 170 | 170 of 170 | 450 of 450 | 450 of 450 | not counted again | not counted again | not counted again |
| Letters lost in those | none | none | none | none | none | none | not counted again | not counted again | not counted again | not counted again |

The fifth round was counted while it was being built: its first versions had 7
of 18, its last two 16 of 24 from all fields and none of 6 in pure mathematics.
In pure mathematics 31 in 1,000 formulas misled at first, now 6. The seventh was
counted on its finished version: papers of April to November 2026, typeset by
pdfLaTeX, up to 80 pages. The version before had 11 of the same 24.

The eighth was counted the same way on more papers, and a doubtful place counted
against the paper. Of the 48, 23 had nothing that misleads, 7 were doubtful and
18 were not free. For the version before, only the places that differ were
judged, by someone who knew which version was which: it had 20 of the same 48,
a number less sure than the others. Two more groups were
counted apart: 12 of 24 outside mathematics and physics, and 8 of 24 in pure
mathematics, where 49 of 27,342 formulas misled. Of 96 faults put in on purpose
93 were found, so the numbers are rather too high than too low. That the seventh
round had 14 of 24 and the eighth 23 of 48 is within chance.

What spoiled the 18: names of several letters told letter by letter (9, the only
cause in 7), an upper index told as a power (4), a sign that means something else
there (3), a label told as "transpose" (2), a condition after "for all" (1) and
rows of data told as heads of a table (1). Some had several. Five of the 12
in other languages failed by one kind. One had no accessible PDF at all, for an
interval written ]a, f(x)[; that is mended.

The ninth was counted on 48 new papers in English and 12 in other languages. Of
the 48, 25 had nothing that misleads, 3 were doubtful and 20 were not free.
Of 96 faults put in on purpose 93 were found, and the other three were taken for
harmless. The version before was judged by the kinds of places that differ,
without knowing which version was which: it had 23 of the same 48, 6 were
doubtful and 19 not free. The 12 were read whole in both versions, and the one
before had 4 of them. Both differences are within chance.
With 48 papers the true share may be anywhere from 38 to 66 %.

What spoiled the 20: an upper index told as a power (7), names told letter by
letter (6), a sign that means something else there (4), tables and their notes
(3), a raised number told as if it stood on the line (1), two letters taken for
a name (1), conditions told after both of their values (1) and two rows of a
table told as one (1). Some had several. The last was new in this version and
is mended since; the number is the one from before.

The tenth was counted on 48 new papers in English, 14 in other languages and
one more in English among those. The rule is stricter: a head of a table that
is not marked as one, and a "continued" line told as a row, count as faults
now. Of the 48, 25 had nothing that misleads, 4 were doubtful and 19 were not
free. The version before, judged by the places that differ, had 25, 5 and 18.
Of these, 24 were read whole in both versions: 11 each. Without the two new
kinds of fault it is 29 of 48, and 28 before. So this number must not be set
beside the 25 of the ninth round. Of 96 faults put in on purpose 94 were found.
Of the 15, one had nothing that misleads, and two in the version before; at the
65 places judged apart the new version was better in 24 and worse in 6. Readers
of the other version and a program that reads the tables from the LaTeX source
found faults in three more papers, the same in both versions: with all that is
known it is 22 of the 48 for both. Of 50 drawings typed in new papers 18 misled
or were wrong; the count before had 16 of 60. 596 test papers, which this was
built with, were typeset again, 95 of them with all three engines: each got its
PDF and none lost a letter.

The count also showed steps back against the version before, among them heads
lost in a second column of names and axes of a chart one panel too far. They are
mended since; the numbers are those from before.

So this round made places better in other languages, and no more papers free.

The eleventh was counted on 48 new papers in English and 15 in other languages,
by the rule of the tenth. Of the 48, 25 had nothing that misleads, 2 were
doubtful and 21 were not free. The version before has 20 of the same 48. Five
papers are free only in the new version and none only in the old one. Of 104
kinds of places that differ, judged without knowing which version was which, 16
were wrong only in the old version and none only in the new one. Of the 15, six
had nothing that misleads, and the same six in the version before. Of 96 faults
put in on purpose 91 were found, so the numbers are rather too high than too
low. That the tenth and the eleventh both have 25 says nothing of the gain
between them: the papers are others.

What spoiled the 21: names told letter by letter (8), a raised label told as a
power or as "transpose" (8), a head of a table that is not marked or two rows
under one (5), a sign that means something else there (5), and three kinds in
one paper each. Some had several. In other languages: names told letter by
letter (5), and a whole diagram told in English (3).

This is the first version that asks the author. The same papers were told again
with the first five questions answered as the paper means it: 25 and 6 again.
One paper was won, and one became doubtful, because a raised circle with a 2 was
told clumsily. In 29 of the 48 papers there was a question, 66 in all. So the
questions do no harm and free next to nothing yet: of 22 names told by letters,
16 were not asked about. What is asked has to come from the same weighing that
decides how a name or a raised letter is told. That is the next step.

The twelfth was counted on 48 new papers in English and 13 in other languages,
by the same rule. Of the 48, 34 had nothing that misleads, 3 were doubtful and
11 were not free. The version before has 32 of the same 48: three papers are
free only in the new version, one only in the old one. So these papers were
easier than those of the eleventh round, and most of the step from 25 to 34
comes from them. Of the kinds of places that differ, judged without knowing
which version was which, 8 were wrong only in the old version and 2 only in the
new one, both a raised label told as a power. Of the 13, five had nothing that
misleads, and four in the version before; one gets no PDF from either, as a page
would look different. Of 96 faults put in on purpose 95 were found. In one of the 34 a fault was found afterwards, an index told letter by
letter. With 48 papers the true share may be anywhere from 57 to 82 %.

The answers of an author help now. With the first five questions answered as the
paper means it 38 of the 48 had nothing that misleads, with all questions 38 too,
and with every table ticked 40. In other languages it was 6 of 13 each time. No
answer made a right place wrong. These numbers are rather too high: only the
places that changed and the known faults were looked at again, and who answered
had the source and the pages before them, but did not write the paper. 38 of 65
answers only confirmed what was told already.

What spoiled the 14: a name of a row or a column that is not told as one (5), a
name or an index told letter by letter (4), a slash or a bar that means something
else there (4), a raised label told as a power (2, in the round before 8), and a
sign told as "equivalent" (1). Some had several. The two labels are mended
since; the number is the one from before.

This version weighs names, raised letters and tables by what many papers show.
In 172 tables of 84 papers kept aside 40 were wrong (23 %), and 49 by the rules
before. In 62 tables of 27 more papers 13 were wrong, and 16 in the version
before, which is within chance; 12 of the 13 are asked about, and with the
author's ticks all 62 were right. Fewer than one in ten is not reached without
the author. Weighing signs the same way made more of them wrong, so signs keep
their rules.

Another round of the same kind would bring little. What is next is the test by
people who use a screen reader every day.

The automatic check passes more papers than a reader does, so its number alone
says too little. Most faults were upper indices told as powers and signs that
mean something else in one paper than in most. So a sign or an index gets a
meaning only where the paper gives a reason for it, and else its plain name.
Each new paper still brings a kind nobody has seen. So names, raised letters
and tables are now weighed by what many papers show, and no longer by one rule
for each kind.
The goal is 95 of 100.

## Known so far

- **veraPDF alone proves little.** Of 30 copies of a good test paper, each
  broken in one way, it passed 24, one with a hollow structure among them.
- **Papers use parts the LaTeX Project lists as not yet compatible** with
  tagging: 53 of 66 random arXiv papers did, most often `multirow`,
  `subcaption` and `caption`. This was a lookup, not a test run.
- **Switching on LaTeX's own tagging changes the pages** (first results, TeX
  Live 2026): `\DocumentMetadata` replaces the code for lists, headings,
  floats and the contents page. No paper of 26 tried kept all its pages.
- **Two routes that leave the page alone work, and both are used:** a pdfTeX
  that records what each piece is while it typesets, for pdfLaTeX; a second,
  marked copy typeset by LuaLaTeX, for LuaLaTeX and XeLaTeX. Both give the same
  record, and one program writes the tags.
- pdf.js ignores `ActualText` and drops soft hyphens, and then its search does not
  find the word: a hyphen that TeX put in is an artifact that stays "-". Chromium's PDF viewer
  passes on only headings, links, pictures and paragraphs.

## What people see

Built, a beta that is on for everybody: **Accessible PDF…** in the Download menu
and the Share dialog, and its dialog
([ACCESSIBLE_PDF.md](../../ACCESSIBLE_PDF.md)). `apps/server/src/accessible.ts`
makes the copy and checks the compiler's report,
`apps/web/src/components/AccessibleDialog.tsx` shows it, and
`apps/web/src/access/describe.ts` plans the edits to the source. Every run
makes the web page too; **Download web page** stands beside **Download PDF**.
**Read aloud…** (`AccessibleReader.tsx`, `access/reader.ts`, `access/speaker.ts`)
shows and speaks that web page, read as inert data: it has no words of its own
for formulas. In the test papers they equal the PDF's tags but for two places, which the web page
itself has otherwise. Notes of a title page or of table cells can come in another
order than in the PDF.

- **What is written into the source must typeset without Aldine.** Tried with
  pdfLaTeX, LuaLaTeX and XeLaTeX on TeX Live 2023 and 2026:
  - `\includegraphics[alt={}]` works on both. The key `artifact` stops TeX Live
    2023, so decoration is an empty `alt`. LaTeX's own tagging warns at that
    one and uses the file name.
  - `\begin{tikzpicture}[alt/.try={…}]` works on both, and LaTeX's own tagging
    takes it (2026). Without that tagging, plain `alt={…}` stops.
  - The TikZ library `overlay-beamer-styles` has an `alt` of its own, at which
    `alt/.try` stops too, and the old `graphics` package stops at any option.
    The server looks for both (`avoidIn`), and the description then goes into
    a comment.
  - `graphicx` of June 2021 stops at `alt`.
- **`% !alt = …`** above a line is for all other pictures. LaTeX has nothing
  for them yet.
- **Tried with real papers** in a browser, on two cores: four papers and a
  thesis, 6 to 109 pages with 6 to 56 pictures. One run, web page included,
  took 14 to 27 seconds, and adding a description 0.3 seconds. After every
  picture had words, the four papers had nothing open; the thesis still had
  two tables without a header row and a title page without `\title`.
- **Open:** a test of the dialog with people who use a screen reader; the same
  report as a tool for assistants.

## Constraints

- Work on a throwaway copy, as `apps/server/src/submission.ts` does.
- PDFs are untrusted: read them only inside the compiler container
  (`apps/compiler/pdfcheck.js`).
- Aldine runs no model of its own. A person's assistant may suggest a figure
  description; the author approves it.

## The compiler side

`POST /accessible` in `apps/compiler/access`; its README has the interface, the
report and the record format.

- The stock engine makes every ordinary PDF. `aldine-pdftex` lies beside it in
  the image and runs only for an accessible one. It is built from TeX Live's
  source with the change file in `access/pdftex`.
- The writer runs in its own process, confined like a typeset, with limits on
  memory and time.
- The finished PDF is compared with the original page by page. If a page
  differs beyond a stand-in font, there is no download.
- The size a paper may have is set by the writer's memory, and that by its
  letters. As an object each they took some 600 bytes, and 747 full pages were
  the most in 1.5 GB. In columns (`access/letters.js`, and `access/lua/rows.js`
  for the notes of LuaLaTeX and XeLaTeX) 1803 go in with pdfLaTeX and 1500 with
  the other two; 2105 and 1803 do not. `mostRecord()` stops 15 % below that,
  after the typeset and before the writer, and names the pages that would go.
  What is left is the pieces of text as the PDF has them (`Str`, a Buffer for
  every three letters or so) and the lists that hold the letters.
- Time is not the limit: 1500 pages take about two minutes on one processor,
  of which the writer needs 68 s, the comparison 21 s and the typeset 20 s.
- Each kind of fault found so far has a small made-up paper in
  `apps/server/test/fixtures/accessible`.

**Open:** a test on an arm64 machine; under emulation it builds and works. A figure that uses a character its font does not have cannot
pass PDF/UA; the author is told.
