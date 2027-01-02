# Accessible PDF

Makes a tagged copy of a paper's PDF: headings, paragraphs, lists, tables,
figures, notes, links and formulas, in reading order. The author's source and
the look of the pages stay as they are. On request it also makes a web page of
the same paper, from the same structure ([The web page](#the-web-page)).

```
source ──> the ordinary typeset ──────────────> the original PDF
       └─> a second run that records ──> record ┐       │
                                                v       v
                                        writer (tag.js) ──> tagged PDF
                                                                │
                      comparison, page by page (original, tagged) ──> report
```

Two engine sides, one record, one writer:

| Document uses | Who records | The PDF the writer marks |
|---|---|---|
| pdfLaTeX | a pdfTeX that notes what each piece is (`pdftex/`) | that run's PDF |
| LuaLaTeX | a second typeset with marks, the same characters one by one (`lua/`) | the original PDF |
| XeLaTeX | a typeset with LuaLaTeX and marks, its characters matched to the original | the original PDF |

The ordinary typeset always runs the stock engine. The recording run is only
used for this download, in a throwaway copy, in the folder the ordinary one ran
in. memoize is off in both: a drawing it has kept would be a picture of which
nobody knows the letters or the place in the source.
`settings/memoize.cfg` says so: that folder stands first on `TEXINPUTS` in these
runs, and its files read the author's own of the same name before. Nothing is
written beside the paper.

## `POST /accessible`

Called as the submission typeset calls `/compile`: on a throwaway copy of the
project, whose folder the caller deletes afterwards.

```json
{ "projectDir": "accessible-work/ID", "rootFile": "main.tex", "engine": "pdf",
  "sourceDateEpoch": 1735689600, "fixedClock": true }
```

Two fields are optional:

- `web`: `true` asks for the web page too.
- `fontsOf`: the project the copy was made from, relative to `DATA_DIR` as
  `projectDir` is (`projects/ID`, `worktrees/ID/branch`). LuaLaTeX's font
  cache is taken from its `.aldine-out` and what is new in it brought back, so
  that only the first run builds it. Without it, or without the sandbox,
  everything works, but each run builds the cache again. Name only the project
  the copy is of: a font cache is code to LuaTeX.

`engine` is `pdf`, `lualatex` or `xelatex`, as for `/compile`. The request does
the ordinary typeset itself; nothing has to be typeset before. It takes none of
the typesets' places (`MAX_CONCURRENT_COMPILES`) but one of its own, and its
programs give way to theirs: they run at nice 10 and are the first the kernel
ends when memory runs out. `POST /stop` ends it, and so does a caller that hangs
up. It may take several times as long as a typeset, and longer while others
typeset; the limit is `ACCESSIBLE_TIMEOUT_MS` (300 s). While it works, the
service sends a blank every minute, so that a caller which gives up on a silent
connection does not.

The answer is HTTP 200 whenever the request was understood:

```json
{
  "ok": true,
  "reason": null,
  "error": null,
  "pdf": ".aldine-out/main.accessible.pdf",
  "web": null,
  "report": { }
}
```

`ok`: there is a tagged PDF and it may be handed out. `pdf` is relative to
`projectDir`, and null unless `ok`. `web` is the page's file in the same way,
`.aldine-out/main.accessible.html`; null when it was not asked for or could not
be made. `error` is a sentence for the reader.

| `reason` | |
|---|---|
| `typeset` | The document gave no whole PDF. `errors` holds why as `/compile` does (`[{type, message, file, line}]`). Errors in spite of which TeX went to the end become a note (`errors`, those of BibTeX or Biber `sources`) |
| `changed` | The tagged PDF does not look like the original. `report.pages.different` names the pages. The PDF is not given out |
| `limit` | Too large, nested too deeply (depth.js), or out of time or memory. When it is the size, `pages` is there, and `fit` when it is known: how many pages like these can be done. `nested` is true when it is the depth |
| `memory` | The kernel ended it because the container ran out of memory: it is the first to go, before any typeset. `pages` is there when the document was typeset before that |
| `disk` | It would take the disk space that has to stay free (`ACCESSIBLE_KEEP_FREE_MB`, 200), or a file could not be written |
| `busy` | Another accessible PDF was being made for longer than this one could wait |
| `stopped` | `/stop` ended it |
| `unavailable` | This compiler cannot do it (an image without the recording engine, a missing program) |
| `direction` | pdfTeX set more than a few words from right to left, and its PDF does not tell their order. LuaLaTeX and XeLaTeX do |
| `failed` | Anything else, a fault of ours |
| `marks` | The second run of a LuaLaTeX or XeLaTeX document has errors the first had not: the marks and a package do not get along. `errors` holds the first one, as for `typeset` |

A malformed request gets 400 with `{ "error": "…" }`, as `/compile` does.
`GET /health` has under `accessible` for which engines this compiler can do it.
`ACCESSIBLE_MEM_MB` (1536) and `ACCESSIBLE_HEAP_MB` (1024) limit the writer.
One document is made accessible at a time, because two writers may take more
than a small container has; the next one waits up to `ACCESSIBLE_WAIT_MS`
(110 s).

### The report

Present when `ok`, and with `reason: "changed"`. Lists are never missing; they
are empty. `file` is relative to `projectDir`; `file` and `line` are null when
unknown. Pages count from 1.

```json
{
  "version": 1,
  "engine": "pdf",
  "standard": null,
  "passed": false,
  "title": { "text": "A paper", "from": "source" },
  "language": { "tag": "en-US", "from": "default" },
  "pages": { "total": 12, "equal": 11, "standIn": [4], "different": [] },
  "figures": [
    { "file": "main.tex", "line": 88, "nth": 1, "page": 4, "kind": "includegraphics", "graphic": "plots/speed.pdf",
      "label": "Figure 2", "part": 1, "parts": 2, "caption": "Speed over time" }
  ],
  "described": 3,
  "named": [ { "text": "ORCID", "times": 2 } ],
  "decorative": 0,
  "fonts": [ { "name": "Helvetica", "standIn": "NimbusSanL-Regu", "pages": [4], "graphic": "plots/speed.pdf" } ],
  "symbols": [ { "font": "txsym", "code": 17, "page": 7, "file": "main.tex", "line": 210 } ],
  "untagged": [ { "page": 9, "text": "words no tag holds" } ],
  "notes": [ { "kind": "table", "text": "No header row was recognised in this table. If …", "mend": "If its first row names …", "open": true, "file": "main.tex", "line": 140, "page": 6 } ],
  "doubts": [],
  "open": { "more": 3, "ask": [ { "kind": "script", "tex": "\\rho^N", "notation": "ρ^N", "file": "main.tex", "line": 96, "page": 3, "times": 8,
    "now": "rho superscript capital N", "options": [ { "answer": "power", "told": "rho to the capital N" }, { "answer": "label", "told": "rho superscript capital N" } ] } ] },
  "decisions": [ { "kind": "script", "notation": "ρ^N", "readings": ["power", "label"], "took": "neither", "basis": "nothing", "times": 8, "page": 3 } ],
  "counts": { "headings": 14, "paragraphs": 95, "lists": 2, "tables": 3, "figures": 4, "formulas": 210, "links": 60, "notes": 5 }
}
```

- `standard`: `"PDF/UA-1"` when the file says so in its metadata, else null. It
  does exactly where `passed` is true. Questions (`open`) and doubts do not count.
- `passed`: no figure, symbol, word outside a tag, font or note below is open. It is this program's own
  check, no certificate.
- `language.from`: `document`; `words` when the document names none and its
  words are clearly of one language; `default` when neither tells: English,
  with a note unless the words are English.
  A paragraph of 25 words or more that are clearly of another language, such as
  an abstract, says so itself. The words of formulas and drawings are those of
  the passage around them in German, French, Spanish, Portuguese and Italian
  (`tongue.js`, with a table for each), and English in every other language. A
  formula with one word that has no translation is English as a whole, and marked
  so (`counts.formulas` tells whether there are any formulas).
- `figures`: the figures **without** a description, one entry per picture. The
  author adds it to the source: `\includegraphics[alt={…}]{…}`, with LaTeX's
  escapes (`\%`, `\&`, `\textbackslash{}` …), which are turned back. One picture of several under one caption has `part` of
  `parts`. `kind` is `includegraphics`, `drawing` (TikZ and the like) or
  `other`; `graphic` is the argument of `\includegraphics` as written, else
  null. `line` is where the call stands in the text, not inside the macro that
  makes it, when that is known. A description is never made up; the tag says
  that it is missing. `described` counts the figures that have one.
- A drawing without words inside a formula is no figure of its own: its
  description, or that there is none, is said at its place in the formula. It is
  listed here all the same.
- A drawing that one of the author's commands makes takes its description from
  the command's definition as well: from the options of the TikZ picture in
  it, else from `% !alt = …` above it. What is said at the place itself goes
  before both. An empty one there makes the drawings in the text decoration,
  not those in formulas. Without any, a formula says the command's name where
  that is a word, "drawing: wire"; it stays undescribed. Which command it was
  is told by the source (`drawncalls.js`): only where a formula, or a line,
  types as many drawings as TeX made there, and only by the definition that is
  surely in force there. One that makes the same drawing at several places has
  a single entry: `command`, its name (`begin{gate}` for an environment),
  `times`, `inFormula` when some of them stand in formulas, and as `file` and
  `line` those of its definition. There is an entry per place where its
  arguments differ, and where the definition is in a class or a package or
  shares its line with another.
- A drawing typed in TeX without a description is told by the words in it
  (`drawings.js`): up to 20 different labels, or 30 short ones, of more only how
  many. A node is
  one label, with all its lines. The axes of pgfplots have their names, title
  and legend as the author typed them, and from which number to which each
  goes (`plots.js`); other numbers in a row or below each other are counted. A
  tree typed with forest, tikz-qtree or the `child` of TikZ says what is under
  what (`trees.js`), one of single nodes and lines does not, nor a mindmap, one
  that does not hang from the top down, or one with arrows of its own. A sign alone in a
  node is told by its look ("cross"). Nothing is said of what is shown.
- A picture put in from a PDF file without a description is told by what is
  written in it (`written.js`; `graphics.js` reads the file, `lettering.js` its
  lines, `charts.js` the plots), "picture with x axis: Day, numbers 0 to 15".
  The numbers of an axis are three or more that stand evenly by their worth or
  by its powers beside a straight edge, its name is the one line in the middle
  of that edge. A legend is words behind samples that stand alike, at one
  distance and in the frame of its plot; one more word or sample among them
  that was not made out, and there is no legend. The looks of its samples are told
  when each has one of its own. Of several plots each is told
  by its letter, (a), (b), or without letters by its place when they stand in
  even rows, "on the left", "at the top right"; and none at all when an axis, a plot
  or a drawing beside them was not made out: what is told of one would be taken
  for all. "The words" are those of a picture without plots, or beside one that
  stands alone, 40 of them at most, and all or none; the letters of its parts
  alone, "(a), (b)", are none. A sign is what the name of its drawing in the font
  and the file's own word for it agree on (`readsigns.js`): "1" from a font of
  signs is the ∞ with this code, or nothing. A name with such a sign, one that
  begins with "=", and one beside or in which something is drawn that is as large
  as a letter is not told at all, "x axis: name not told". Nothing is said of text
  that is covered or cut off and of a file past the bounds in `graphics.js`. Where
  words can be seen that are not told, this is said, "other words are not told",
  "the legend is not told", and "there may be more words" beside a bitmap or rows
  of outlines. It stays without a description in the report.
- What the author typed is told besides the words (`links.js`, `plots.js`): a
  path or an edge of TikZ from one named node to another, "arrow from Rye to
  Mill, labelled two sacks", up to 16 of them, of more how many; also one from
  a place to another where nodes are typed with the very same numbers, after a
  shift or a scale that is typed too (`places.js`), never where they are near;
  and through which other nodes a straight line goes, "line from A to B through
  C", where another line begins there; an arrow typed with numbers and a word
  at its end, "arrow upwards, with h at its end"; the lines, bars and points of
  an axis, with their values where these are typed and few. Loops over a typed
  list are written out, "{0,...,5}" and "evaluate" too, and sums of typed
  numbers reckoned, never by chance. A command of the author that draws is
  written out when it is defined once, and the cells of a `matrix of nodes` have
  their names, m-1-2.
  Of an automaton the arrow at its start and the states typed as `accepting` are
  told, and those with a double border where the paper speaks of final states.
  What is drawn but not told is said, with the number of the arrows where that
  is certain, "3 other arrows are not told"; "the lines are not told" where
  what is typed is not found or not understood. Bars of fractions and frames
  round a label are no such lines.
  A box around others (`fit`) is told by a label of its own or not at all, as
  its arrows are not those of what stands in it.
  A style that is not known makes two things "joined". Drawings beside or below
  each other in one have their labels apart, "on the left", "row 1", and their
  arrows too when the same labels are in both; a label
  that comes twice is told once, with "(2 times)".
- `tikzpicture` and `circuitikz` take the same among their options, as
  `alt={…}` or, for PGF without LaTeX's tagging, `alt/.try={…}`.
- Any picture without such a key can have its description in a comment above
  the line it is reported with: `% !alt = Plain words, no LaTeX.` With several
  on one line, `% !alt 2 = …` is for the second. `nth` is that number: which
  picture of its file and line it is, all pictures counted. Only comment lines
  may stand between.
- What a notation means, where the formula and the paper do not tell:
  `% !say m^a = label` (or `power`), `% !say AGE = name` (or `product`), and for a
  sign its meaning, `% !say | = divides`, or words of the author's own,
  `% !say \sim = has the distribution` (60 characters, no LaTeX; they are not
  translated). It stands anywhere in the paper, one to a line, and holds for all
  of it: for the letter in this style with this above it, whatever index it has,
  and for a sign between two things, unless the formula shows what it means, as
  in P(A | B). It beats all rules. One that fits nothing is a note in the report.
- One description for a figure of several pictures: `% !alt figure = Plain words.`
  above the line of its `\begin`, only comment lines between, or a
  `\Description` for the float. An `alt` on one of the pictures counts for all of
  them when they have no names of their own, (a) or a caption. Pictures without
  names become one `Figure`, heard once; those with names, and those on another
  page, say that the first one has the description. A picture's own description
  stays with it.
- `groups`: the figures of several pictures that one such comment could
  describe: `group`, its number, which the entries of its pictures in `figures`
  have too, `label`, `caption`, `file` and `line` of its `\begin`, and `parts`,
  how many pictures it has. None where the `\begin` stands in a macro, or where
  one float has two figures with numbers of their own.
- A table whose first row was not recognised as its header stands in `notes`
  until the author says what it has, in a comment line in the table or above
  it: `% !header = none`, `first row`, `2 rows` (up to 3), `first column`,
  `2 columns` (up to 3), or both, as `first row, first column`; heads further
  down and names further right by their numbers, `rows 1, 7 and 13`,
  `columns 1 and 3`. It goes before what the writer
  finds, and says all: `first column` alone means no other column and no row.
  Tables with two readings are questions to the author (`sure.js`).
- Which columns name the rows is decided by points (`score.js`): what the rules
  in `tables.js` found is one observation among others, such as numbers behind
  it, decimals in it, or that the columns before it tell all rows apart already.
  The weights come from tables of papers that two people each had read. Numbers
  at the left name the rows, whether they rise or not, and so does a later
  column of sizes that starts again below each name; a column near the line is a
  question to the author (`sure.js`).
- `tables`: every table, at most 60, in the order they are read, for an author
  who goes through them: `{ "file": "main.tex", "line": 31, "page": 4,
  "name": "Table 2: Gains", "cells": [["Mill", "May"], ["Oak", "4"]],
  "spans": [], "rows": 9, "columns": 2, "head": { "rows": [1], "columns": [1] },
  "said": false, "build": "..." }`. `cells` has the first 8 rows and 12 columns,
  40 characters each, a span in its first cell and `null` in the others;
  `spans` has `[row, column, rows, columns]` for each. `head` has the numbers of
  the rows that are heads and of the columns that name the rows. All numbers
  count from 1. `tablesMore` is how many tables there are beyond the 60. A comment line above `line` changes them, `% !header =`
  with `none`, `first row`, `2 rows`, `rows 1, 7`, `first column`, `2 columns`,
  `columns 1, 3`, or rows and columns joined by `and`. `said`: one decides it
  already, that at `saidAt`. Tables with the same `build` are made alike.
- `named`: pictures without a description that say what they are: signs such as
  `\usym{2713}`, and small ones in a line that are a link, called "ORCID",
  "E-mail" or the host it leads to. Nothing is open for these.
- A small line, square, circle or triangle of one colour beside words, as a
  legend has it, is no figure: it is said as "red square" where it stands, and
  the author is not asked. Greys, underlines and grounds of words say nothing.
- An empty description, or the key `artifact` (`artifact/.try`), says that the
  picture is decoration: not tagged, not listed, counted in `decorative`.
- `fonts`: fonts a figure uses and does not contain. The original leaves them
  to the reader's program; the tagged PDF holds a free font of the same
  widths, so the figure may look slightly different on `pages.standIn`.
  `standIn` null: no free font is known, and the figure has to be exported
  again with its fonts.
- `symbols`: characters whose meaning is unknown. A screen reader cannot say
  them; in the file they stand as U+FFFD, in a formula's words as "unknown
  symbol".
- `untagged`: words of the page that ended up outside every tag, in 50 places at
  most and 200 characters of each, with the number of those that follow.
- `notes`: what else needs a look. `text` says what is wrong and `mend` what the
  author can do about it, empty when `text` says that too; both are sentences
  without their last stop, for the app to show as they are. What is found at
  several places is one note (`notes.js`): `places` has all of them, as
  `[{ file, line, page }]`, and `file`, `line` and `page` are those of the first.
  `open`: false when nothing has to be done, and such a note keeps no PDF from
  passing: the author's own choice (`decoration`), a title taken from the page,
  numbers in bold that no caption explains to those who see them either, and a
  picture whose caption tells its parts apart by colour. `kind`: `title`, `heading`, `table`,
  `language`, `slides` (to be listened to first), `order` (a few words pdfTeX
  set from right to left, more of which are refused, reason `direction`), `glyph`
  (fonts do not have characters of the text: one note for all of them; also a ×
  typed as itself in a formula, which LaTeX leaves out), `decoration` (the only
  picture of a figure with a caption has an empty description), `advice` (no
  fault: the caption of a table says that bold, italics, a line below or a
  colour marks something, which a listener does not hear), `sources`
  (BibTeX or Biber reported an error and citations have no entry), `errors`
  (LaTeX reported errors and went on: how many, and the first), `drawing`
  (lines and shapes that stand around or over the letters of a formula, or in
  the text without an environment of their own, told once with their number:
  tags have no words for them), `copied` (drawings kept in a box and shown by
  `\copy` or `\box` instead of `\usebox`: read elsewhere or not at all, told
  once), `unsure` ([the second reading](#the-second-reading)
  does not agree with the tags, or could not be made; also words and pictures
  the second typeset of LuaLaTeX or XeLaTeX does not have: words between others
  are read with these; and what is told more plainly because
  [a rule throws](#a-rule-that-throws)).
- `pages.equal`: pages that look like those of the original: drawn by
  Ghostscript at 100 dpi, no pixel is further than one from its place.
  A page that differs is drawn once more by itself: Ghostscript uses a letter
  again it has drawn for a page before.
  `different` is only non-empty with `reason: "changed"`.
- `web`: only when the page was asked for: `{ "error": null, "bytes": 1475554,
  "pictures": { "svg": 4, "png": 1, "jpeg": 0, "missing": 0 },
  "references": { "linked": 189, "lost": 2 } }`. `error` is `limit` (out of time,
  or larger than the page may be) or `failed`; the PDF is there all the same.
  `missing`: figures nothing could be drawn of; their description stands in
  their place. `lost`: links to a place the PDF does not have or to an address
  that is not allowed; their words stay.

## What a formula says

Each formula has its words, as the tag's alternative text, and its MathML. Both
are written from one tree, and both have to say the same.

```
TeX's list ──> mathlist.js ──> tree ──> meaning.js ──> clarify.js ──> paper.js ──> speech.js, mathml.js
               mathchars.js,            a sign and     the whole      the whole
               mathsigns.js             its row        formula        paper
```

The three steps in the middle add what a sign means where it stands, each from
more than the one before:

- `meaning.js`: a sign among those beside it. The bar of P(t | S) is "given".
- `clarify.js`: a sign in its formula. Whether a raised letter is an index or a
  power, and [A] an amount or an argument.
- `paper.js`: a sign in the paper, when the document is finished. |F| is no
  absolute value where another formula has x ∈ F.

Behind all of them `unitwords.js` says the units behind a number in words: 12 m s⁻¹
is "12 meters per second". All signs of the unit have to be known, upright and
readable in one way only, or all stay letters: W/mK, ms⁻¹, 2 A without a gap, and a
letter the paper sets upright for something else. So do the letters of g C m⁻², where
C is carbon, and of h km s⁻¹ Mpc⁻¹, whatever packages are loaded. A capital, g or h
by itself needs a package for units or a longer unit of the paper that has it. A unit with no number before it
stays letters too, as does what is plain text and no formula: that is read as it
stands. The names of the units in the other languages are in `units` of each table.

`brackets.js` finds for all of them which brackets and bars belong together, in
one pass over a row. What none of them can tell for certain is said as the sign
it is: a wrong name is worse than none.

## The second reading

`audit.js` reads the finished document once more and holds it against what the
writer did not go by. The writer builds the tags from the order in which TeX
made things; the audit looks where the characters stand on the page, in which
font, which lines are drawn there, and what LaTeX has written into the `.aux`
file. Where the two disagree there is a note, in words the author can act on.
It changes nothing.

| Looked at | Against |
|---|---|
| letters, digits and signs in the MathML of a formula, what is raised and lowered | the characters on the page |
| the words of a formula | the letters and numbers of its MathML, in the same order; signs without a name, words read letter by letter |
| cells of a table | the column and row where their words stand; words inside a table that are in no cell |
| the head of a table | the first line across the table, bold type |
| headings, captions | the lists in the `.aux`; the fonts of the other headings and of the text |
| items, entries of the references | the recorded calls of `\item` and `\bibitem` |
| notes | their mark; headings and further pages inside them |
| words | read twice, not at all, cut between two elements, parted where the page has no gap |
| paragraphs | their place on the page, indents, ends of sentences |
| links with a number | the number their label has in the `.aux` |

A check that cannot tell says nothing: an author who is sent to look for faults
that are none stops looking. So a document without notes is not proven right.
The checks must not share code with what they check, or both are wrong together.

`decisions` lists what was told one way although another was possible (open.js),
one entry for a notation: what it may be, what it was told as, and the `basis`
of that, `author`, `place` (the formula shows it), `paper` (something else in the
paper does) or `nothing` (the plain name, "superscript", "vertical bar"). In 193
papers half had two entries or fewer that rest on nothing.

Whether x^k is "x to the k" or "x superscript k" is told in two steps. First the
rules, powers.js and what runs before it: what they prove, one way or the other,
stands. What they leave open is weighed in raised.js, by one table of points for
all that is seen of the notation in the paper, and gets one name throughout.
"Superscript" is never false, so a power must be likely three to one. On 164
papers nobody had fitted it to, powers that are told "superscript" fell from 108
places to 78. To change a point, mark places first and fit anew: a point moved
by hand mends one paper and breaks the next.

Two things a paper shows outweigh all that speaks for a power: a letter with two
places above it beside the same letter with one of them below, g^{ab} g_{bc}, and
a letter with an index whose first is there, h_t^i beside h_s^1 and h_s^i. A label
of several letters, the 2h of a grid in v^{2h} and A^{2h}, shows neither: A^{2k}
beside x^{2k} looks the same and is a power.

Last comes surelabels.js, for what no letter of a paper can change: 0^m and the
vector 0^d, ℝ^{+∗}, a word of bits as 110^n1, m^{1S} where the text has 1S, δ³(x)
in a paper with Dirac's function, and ³He, whose number TeX hangs on the letter
before it. It only ever takes a power back.

`open.ask` are the questions for the author made of it: at most twenty, of what
rests on nothing and stands twice or in a display, and `more` says how many were
left out. They stand in one order, whatever they are about: how often it is
heard, times the chance that it is told wrongly, times what that costs, three
for a false sense and one for a clumsy word. The app shows the first five,
at most two of them about tables where there is anything else. Raised letters are asked about where the points
say neither, one question for the same above several letters. Tables with the
same names of their columns are one question too, asked of the largest, and
`also` has the places of the others, `[{ file, line }]`: the comment goes above
each. `told` is how each answer would sound, in the language of the paper.
Behind them stands what has been answered, with its `answer` and the comment it
is from, `said`, `{ file, line, tex }`, `tex` as the author typed it. Questions
and answers of no use change nothing of `passed`. An answer is a
comment in the paper, `% !say TEX = ANSWER`; for a table it is `comment`,
`% !header = ANSWER`, above it.

What a check on trial finds (`ON_TRIAL` in audit.js) stands in the report's
`doubts`, `[{ check, text, file, line, page }]`, and says nothing about
`passed`: it is for those who mend the writer, and the app
does not show it. So do words that are read in
another place than the page has them (`place`, order.js): in 73 papers and 1,230
made-up documents every one was read where it belongs, as the letters of
`tasks` or a cell broken over two rows.

## The web page

One HTML file with its pictures, its style and its formulas' font inside. It
is written from the elements the PDF's tags are written from, in the same
process and after the PDF, so nothing is worked out twice and nothing about
the page can cost the PDF.

```
tag.js ──> elements ──> tags in the PDF
               └──> web.js ──> HTML    pictures.js, svg.js   figures
                                       targets.js            where links go
                                       pagemath.js           formulas: mathml.js and
                                                             what a browser needs
                                       mathfont.js           the font's subset
```

- Headings, paragraphs, lists, quotations, code; tables with `scope`; notes at
  the end with a link back from each; references with links to where they are
  cited; a contents list and a skip link; `lang` on the page and on passages
  in another language, from babel's and polyglossia's commands in the source,
  else from the script. The page's own headings and labels, and the
  names of links in the PDF, are in the paper's language where `tongue.js` has
  it, else English and, on the page, marked so. So are formulas and drawings, in
  the language of their passage.
- Formulas are MathML with the words of the PDF's description beside it.
- A figure drawn with lines and text is an SVG, made here from drawing
  operators alone: paths, plain colours, clips. Anything else (a photograph, a
  shading, transparency it cannot express) is a PNG with two pixels to one of
  the page, or a JPEG where that is much smaller. A picture without a
  description says so in its alternative text.
- It follows the reader's light or dark setting, wraps down to 320 pixels
  (wide tables and formulas scroll by themselves and can be reached with the
  keyboard), and prints.

The paper is untrusted, so the page takes only text from it. All of it is
escaped, and control and direction characters are dropped. Links are followed
to `http`, `https` and `mailto` only. Pictures are `data:` addresses in `<img>`,
where an SVG can neither run nor load anything, and the SVG is built from
numbers and colours, never copied. The page has no script, loads nothing, and
its Content-Security-Policy forbids both. Serve it as a download or from an
origin without cookies, as any file of a project.

Limits: a paper without `hyperref` has no links in its PDF, so its page has
none for citations and references either. What the PDF's structure gets wrong
the page gets wrong too.

## The record

A text file, one entry a line, bytes as the source has them; control
characters, DEL and the backslash of names are `\xHH`. The engine side writes
it, `record.js` reads it. It describes the PDF the writer marks.

A **moment** is a number that grows by one with each thing the engine does.
Every piece on a page carries the moment at which it was made. So a piece
belongs to what was open at that moment, and the order of the moments is the
order of reading, wherever a float went.

```
aldine-tags 1 pdftex            first line: format version, engine
N 3 ./main.tex                  file 3; relative to the main file's folder
E 41 V 0 3 88 14 figure         moment 41: an environment begins, at file 3, line 88, column 14
T 57 [{"t":"ord", …}]           the formula that began at moment 57, as TeX holds it
B 1 12                          what follows is in stream object 12, a page (0: a form)
G 523 60 3 91 7 21 65 0         at byte 523: a character made at moment 60
S 527 60                        a space
F 21 cmr10                      font 21
U 21 65 A                       what character 65 of font 21 means, when the engine knows
M 60 21 7779                    a character (Unicode) font 21 does not have: made at moment 60, on no page
K 57 58                         a link was typed between these moments (`lua/`; pdfTeX tells it by `L` and `W`); `1` behind them: no letter is in it
Z                               the last line; a record without it is not complete
```

Order: `N`, `E` and `T` come before the first piece that uses them; `F`, `U`, `M`
and `K` anywhere. The writer refuses a record without `Z`.

After a change to `pdftex/record.c`, run `pdftex/record-fuzz.sh`: it calls the
recorder with states no paper should bring about, under the sanitizers of the C
compiler.

### `E moment code argument file line column [text]`

File, line and column say where the engine was reading; 0 when it does not
know. The column is that of the last character read. An `E` line's moment is one
more than the last one's.

| Begins, ends | |
|---|---|
| `P` `p` | paragraph |
| `M` `m` | formula in the text (`m` also ends `Q`) |
| `D` `d` | displayed formula; `Q` its number |
| `A` `a` | alignment; `R` `r` row; `C` `c` cell; `s`: the cell goes on over the next column |
| `V` `v` | environment; the text is its name. A `\tikz` or another drawing of PGF without one is `pgfpicture` |
| `I` `i` | insertion; argument: its class (255: `\vadjust`) |
| `O` `o` | output routine: heads and feet of the page. What repeats there is not read, a line only one page has is |
| `U` | `\usebox` shows a box: what happened after the moment in the argument until the one in the text happens again, under the moments after this one. What began before and ended after it does not, but for what began at the very moment in the argument. The box's pieces carry those. The record of `lua/` has no `U`: it holds the events a second time |
| `Y` `y` | a region whose role the engine side knows; the text is a call name of the next table |

They need not nest cleanly: a list begun in a paragraph outlives it.

`X` marks a call by its name. The text is the call name and, when the arguments
do not follow in the file at that place (the call stands in a macro), a space
and the arguments as TeX holds them: `H2 *{Results}`, `G [width=3cm]{a.pdf}`.

| Text | Call |
|---|---|
| `H0` … `H6` | part, chapter, section … subparagraph |
| `K`, `KO`, `SF` | `\caption`; `\captionof`; a subfigure |
| `T`, `title …` | `\maketitle`; the title |
| `L`, `I`, `B` | a list; `\item`; `\bibitem` |
| `G` | `\includegraphics`, `\adjincludegraphics` |
| `GI` | `\adjustimage`: options and file, both in braces |
| `MR` | `\multirow` |
| `FN` | `\footnote`, `\thanks` |
| `MP` | `\marginpar`, `\marginnote` |
| `URL` | the formula that begins next is what `\url` or `\path` makes of its words |
| `UL` | `\underline`; outside a formula, the one that begins next is what it makes of its words |
| `lang …` | the language, as babel or polyglossia calls it |

An engine side gives a heading or caption in one of two ways: `X` with a place
in the source or with the arguments, and the writer finds the words; or `Y` …
`y` around the words. `Y` wins.

### `T moment list`

TeX's math list as JSON, every macro expanded, before it is typeset. The moment
is that of the `M`, `D` or `Q` that holds it, or that of a `$` node in it.
An item is

- a character `{"c":code,"f":font}`, with `"h":1` a hyphen TeX put in at a
  line's end;
- a noad `{"t":kind,"n":field,"u":field,"b":field}`, kinds `ord op bin rel open
  close punct inner over under vc acc rad`; `n` is the nucleus, `u` the
  superscript, `b` the subscript; `acc` has the accent's character in `a`; `rad` has
  its sign in `s`, null when none is drawn (mathtools cramps with such a root),
  and may have its degree in `g`; `op` has its limits setting in `s`;
- `frac` with `w` (thickness; 0: no bar), `n`, `d`, and the delimiters `L`, `R`;
- `left`, `mid`, `right` with the delimiter in `n`;
- `ch` (`\mathchoice`, the branch that is used) and the boxes `hb`, `vb` with
  their list in `l`;
- `sp` (`w` width in sp), `kern` (`w`), `style` (`s`), `rule`, `disc`;
- `lit`: something drawn, or an image; `n` is its moment;
- `$` (`n` the moment, `s` 0 where a formula inside begins, 1 where it ends).

A field is null, `{"c":code,"f":font,"k":family}`, `{"m":list}` or
`{"x":list}` (a box). A delimiter may carry `"L":1`: the character is of the
font's large variant.

### Pieces

An offset counts bytes in the stream before compression. For a character it is
any byte of its code, or of the operator that shows it when it is the first
there.

| Line | |
|---|---|
| `G offset moment file line column font code soft [language]` | a character; `soft` 1: a hyphen TeX put in at a line's end; `language`: babel's name of the language, where TeX says one that is not the document's |
| `A offset` | the character before this line was not found by the engine side; the author is told of it |
| `C offset count text` | what the next `count` characters read as together, in reading order; for scripts whose glyphs are no letters |
| `S offset moment` | a space between words |
| `R offset moment` | a rule |
| `W offset moment kind` | 14 an image, 12 a form, 7 a literal, 17 the end of a link, 256 and more the emoji of that number, others ignored |
| `J number text` | an emoji that a font draws as a picture |
| `L offset moment object` | a link annotation. pdfTeX gives a link that goes on over the page one above the float at the head of the next: what was made before or after the link is not in it |

A character of the page with no `G` of its own belongs to the piece before it
(two codes made from one character). An engine side that cannot place a
character writes `G` with moment -1: the writer gives it to its neighbours when
both agree, and reports it as untagged otherwise.

### The record of LuaLaTeX and XeLaTeX (`lua/`)

`marks.tex` and `marks.lua` are read before the document. Every note is a
`\directlua` that expands to nothing, and characters carry the number of the
last note as an attribute, so nothing moves: the marked run of a LuaLaTeX
document gives the same page streams. For XeLaTeX, `xetex/as-xetex.tex` lets
the document believe it runs in XeTeX, and `align.js` finds each character of
the PDF in the run; when fewer than 99.5 of 100 letters are found (97 where no more than 10 are missing) it refuses, for either
engine.
A character's line is the one it was typed in, as the engine keeps it for
SyncTeX, or that of the end of the argument it stood in; an event has the line
TeX read then. There is no column: 0. No SyncTeX file is written for it.
`record.js` then writes the record above.

LuaTeX tells lines and no columns. `columns.js` finds those of formulas: where a
line has as many typed as TeX has made of it, and their letters agree, each gets
the column pdfTeX would tell. `raised.js` reads the raised letters that a font has
as signs of their own (²ⁿᵈ) as they were typed.

## A file that TeX writes again

beamer writes the text of every fragile frame into the same `.vrb`, so the lines
the record tells of are gone when the writer reads them. index.js finds such
files in the log (`\openout` more than once); every `.vrb` is one too, for it is
no file of the author's. `rewritten.js` then looks for each place where the
author typed it, in the frame, and takes it only when the words that were set
there stand in those lines. Any other place becomes file 0, "not known": the
words are told, without what the source would have said about them.

## A name without `\title`

The title is then the largest text of the first page, a cover's included; else
the one line in `center` above all other text, or the bold line the text begins
with, where a word in it says what this is (Exercise sheet, Final exam); else
such a line of the page's head, or one that is more than a name. A dedication,
a term and a day when something is due are no names (`NO_NAME`). Without any of
these the first heading names the PDF.
The head itself (`headOfFirstPage`) is told before the text, each line once, as
far as no heading and none of the first paragraphs says the same; on the other
pages it is a running head and silent. A document with `\title` or `\maketitle`
goes another way: there a head is told only when no other page repeats it
(`findNotices`). What stands at the foot of every page is told nowhere.

## Slides

`slides.js` is for beamer only; powerdot, seminar and ltx-talk go the way of
papers and get a note that says so. beamer sets each slide as
`beamer@frameslide`, in it the frame (`beamer@framepauses`) and behind that the
title, whatever the theme looks like. So the title needs no guess by size or
place: it is a heading, below those of sections, and goes first. Nothing else of
a deck becomes a heading except a slide that shows a section's name alone.

What a theme draws is known by how it is called and where. `\begin{pgfpicture}`
of beamer shows up twice in the record, `\tikz` of an author or a package once.
In the body of a frame only such a double one is the theme's, and only as the
label of an entry, in a block, in the contents or as a button; where the
project itself types `pgfpicture`, such drawings stay pictures. So a chart or a
diagram of a package is always listed. What stands between `\item` and its first
word is a bullet, unless `\includegraphics` or a drawing of the author's put it
there; behind a ball of the theme a sign is the first word of the entry. Words
in such drawings, the number on a ball, stay words. A picture behind or around
fewer than half of the frames is the author's and is told after the title of
the first.

A frame in steps is several slides from one place. Covered text stands beside
the page and is no part of its step (`hideCovered`). A step is left out only
when the next one shows all of its letters, lines and pictures in the same
places, or each of its parts (title, text, footnotes) moved as a whole (`join`).
Otherwise both are told whole: what is mixed from two steps was on no slide. A
picture that is told again is asked for once. The contents (`TOC`) of slides are
shown on the web page too, since most decks name their sections nowhere else.

## A rule that throws

costs the formula, table or drawing it was about, not the paper (`guard.js`).
The paper is made again from its files, so that nothing of the rule's work is
left, and the thing is put aside: a formula first from the rules that need the
whole paper, then it is told as it is typed; a table as paragraphs; a drawing
without its words. The report has a note of the kind `unsure` for each way, the
log a line with the rule and its place, never with words of the document. When
a rule throws behind all formulas, so that nobody can say at which one, or at
more than three, all are told without the rules of the paper.

Only the compiler's own process (`child.js`) calls `tagAnyway()`. `tag()`, which
the tests and the tools call, throws.

## What the writer never does

- change a page's drawing: it splits text operators, adds marks and spaces of
  no width, and shows a character that has to read as another one (a hyphen at
  a line's end, an i that gets an accent) with a copy of its font;
- make up a description, a header cell or the meaning of a symbol;
- replace a listing's text by the author's description of it. The description
  is kept beside the code; that of a table is its summary.

Both the engine and the writer read untrusted input. They run confined
(`docs/SANDBOX.md`), the writer in a process of its own with limits on time and
memory.
