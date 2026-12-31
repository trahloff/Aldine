# Accessible PDF

The PDF LaTeX makes says where each letter goes, and little about what it is.
A screen reader needs more: this is a heading, that is a table, here is a
figure and this is what it shows. **Download accessible PDF** makes a copy of
your PDF that says so, and tells you what only you can add.

It is experimental and off. Switch it on for your browser in the command
palette: **Enable experimental accessible PDF**.

## Make one

Choose **Download accessible PDF…** in the Download menu over the PDF, or in
the command palette. Aldine typesets a copy of your project, marks its parts
and compares each page with your usual PDF. That can take a few times as long
as a typeset. Your source stays as it is, and so do the pages. If a page
would look different, you get no PDF, and the dialog names the page.

When TeX reports errors but still makes a whole PDF, you get the accessible one
too. The dialog says how many errors there are and where the first is, as
something may be missing in both.

The same run makes a web page of the paper, see [below](#the-web-page).

The dialog then says in one sentence whether the PDF is ready, and lists what
is open. You can download it either way. The check is automatic and does not
replace a test by someone who uses a screen reader.

## How well it reads

Many papers still have a place that misleads: about half of those in English,
and most in pure mathematics and in other languages. At the end of December
2026, arXiv papers that had not been used to build this were read from the
first word to the last and held against their source:

| Papers | Nothing that misleads |
|---|---|
| In English, from all fields, drawn by lot | 25 of 48 |
| In English, outside mathematics and physics (version before) | 12 of 24 |
| In English, pure mathematics (version before) | 8 of 24 |
| In French, Spanish, Portuguese and German | 3 of 12 |

One such place anywhere, in a formula, a table or a note, counts against the
whole paper, and so does a doubtful one. In pure mathematics about 2 in 1,000
formulas misled. The version before, judged by the places that differ, had 23 of
the same 48. Of the same 12 it had 4. So on whole papers the two are level.

The reading was done by software. No person has listened to these papers yet.

The most common fault in English is a raised label told as a power, such as the
a in m^a: 7 of the 48. Next come names of several letters, such as CV, told
letter by letter: 6 of the 48. Most papers that fail in other languages do so
in one place.

All 60 papers of the last count got their accessible PDF. In another count of
450 papers each got one too, and in the version before none of them lost a
letter.

The kinds of fault found there are mended round by round. What is left shows
only in papers nobody has read yet, so the count goes on.

Nobody who uses a screen reader every day has tested it yet. So listen to your
formulas and tables before you share the PDF, above all where a sign means
something of your own.

## Languages

In a paper in German, French, Spanish, Portuguese or Italian, formulas,
drawings and signs are read in that language. If a word of a formula has no
translation, the whole formula is read in English and marked as English, so
that the screen reader changes its voice. In all other languages formulas are
read in English.

## The web page

**Download web page** in the same dialog saves the paper as one HTML file, with
its pictures and formulas inside. It has the same headings, tables, formulas
and descriptions as the PDF. Its text fits the width of the screen, so it
reads better on a phone and in large print, and most screen readers do more
with it than with a PDF.

It opens in any browser, also without a connection. It holds no scripts and
loads nothing from the internet. Put it on your own website or send it along;
it needs no other file. When the page cannot be made, the dialog says so and
you still get the PDF.

## Describe your figures

Most papers have one thing open: figures nobody described. Aldine never makes
a description up. For each figure the dialog shows the picture, its caption
and its place, with a field for the description. Press the picture to see it
larger.

Say what a reader should learn from the picture. The caption is read aloud
anyway, so do not repeat it.

| Instead of | write |
|---|---|
| Plot of speed | Speed rises steadily until minute 20, then stays at 12 km/h. |
| Diagram of the method | Three steps in a row: collect, clean, count. An arrow leads from count back to collect. |

Write plain words, no LaTeX. **Add description** puts them into your source:

```latex
\includegraphics[alt={Speed rises until minute 20.}, width=8cm]{speed}
```

This is an edit like any other: your co-authors see it, and Undo takes it
back. **Change** shows the field again; saved empty, it takes the description out
of the source. It does not show on the page. When you are done, press **Make it again**.

**Only decoration** is for a picture that says nothing, such as a logo or an
ornament. It writes an empty description, `alt={}`, and screen readers skip
the picture.

### Figures with several pictures

Aldine asks for one description for the whole figure and shows its pictures
beside the field. The words go above the line where the figure begins:

```latex
% !alt figure = Four plots, one for each mill. In all of them speed rises.
\begin{figure}
```

A listener hears them once. If the figure's parts have names, such as (a) and
(b), the first part carries the words and the others refer to it.
**Describe each picture** gives every picture a field of its own instead, and
a picture with its own description keeps it.

### Drawings and commands of your own

A drawing made with TikZ gets its description in its options:

```latex
\begin{tikzpicture}[alt/.try={An arrow leads from count back to collect.}, scale=2]
```

Any other picture gets it in a comment line right above the line that puts it
in. That is the case for a command of your own, and for drawings with
packages such as `forest` or `tikz-cd`:

```latex
% !alt = Speed rises until minute 20.
\myfigure{speed}
```

A comment holds plain words, with no backslashes before signs like %. If the
line puts in two pictures, `% !alt 2 = …` describes the second. No other
comment is ever read aloud.

A command that makes the same drawing in many places is asked about once. Its
description goes above its definition, and holds wherever the drawing stands:

```latex
% !alt = a wire with a dot
\newcommand{\wire}{\tikz{\draw (0,0)--(.6,0); \fill (.3,0) circle (1.5pt);}}
```

A comment above one of the places says something else for that place alone.
Until there is a description, a formula says the command's name: "drawing:
wire". Aldine writes nothing into a class or a package: then it asks for each
place.

You can write all of these by hand as well.

### Your source still typesets everywhere

Nothing Aldine writes needs Aldine. `alt/.try` and `% !alt` typeset with old
versions of LaTeX too. `alt={…}` on a picture needs LaTeX of November 2021 (TeX
Live 2022) or later: an older one stops with "alt undefined".

LaTeX can tag PDFs itself, a feature it is still building. It takes `alt` and
`alt/.try` too. It does not read `% !alt`, and it asks for a description
where `alt` is empty.

If you wrote the key `artifact` for decoration yourself, Aldine respects it.
It needs LaTeX of June 2025; TeX Live 2023 stops at it.

**Download for submission** takes comments out, `% !alt` among them. The
paper typesets as before.

## What else it can list

Each entry says what you can do, and leads to the line when it is known.

- LaTeX errors: how many there are, and the first. Sources that are cited and
  not in the list, when BibTeX or Biber stopped.
- A table whose header row was not recognised, with a link to the line. Say
  what it has in a comment line above the table: `% !header = none`,
  `% !header = first row` or `% !header = first column`.
- A table whose caption or note says that italics marks something, or a colour
  Aldine cannot tell for sure. A listener does not hear that, so say it in the
  text too. Bold, underlined and coloured entries are read as such where the
  caption or a note says what that means.
- A heading that was not found on the page.
- Drawings around or over the letters of a formula or a line, which have no
  words. They are one entry with their number.
- Drawings kept in a box and shown by `\copy` or `\box`. Use `\usebox`.
- A figure that uses a font without containing it. If a similar free font can
  stand in, the page may look slightly different. If not, export the figure
  again with its fonts embedded.
- Signs whose font does not say what they mean. They cannot be read aloud.
  Characters a font does not have, which the page does not show either.
- The language, when the source does not name one. Load `babel` with yours.
- Words that are read in another place than the page has them.
- Slides. This is made for papers, so listen to the PDF before you share it.
- Places where the PDF and its page do not agree. Those are faults in Aldine;
  read them in the PDF before you share it.

Small signs such as the ORCID mark need no description. The dialog says what
they are read as.

## When there is no PDF

The dialog says why, and what helps:

| Reason | What to do |
|---|---|
| The document gives no complete PDF | Fix the first error. The dialog names its line |
| A page would look different | Nothing: the fault is in Aldine |
| Text from right to left, with pdfLaTeX | Choose LuaLaTeX or XeLaTeX in the project settings. A few words are fine |
| The marks and a package do not get along (LuaLaTeX, XeLaTeX) | Leave out the package or command the dialog names, or typeset with pdfLaTeX |
| Boxes, tables or formulas stand in each other too deeply | Take some levels out |
| Too large, or it took too long | Make one of each part, see [below](#long-papers-and-books) |
| Another one is being made | Try again in a minute. You see this only where several servers share one compiler |
| The server ran out of memory | Try again when nobody else is typesetting. A paper of more than 300 pages may need more than the server has: make one of each part, see [below](#long-papers-and-books) |
| The server is short of disk space | Tell whoever runs the server |

## Long papers and books

About 1200 full pages of text and formulas can be done at once, more when the
pages are emptier. A paper of 300 pages takes about half a minute on a quiet
server, one of 1000 one to three minutes. If your book is too large, the dialog
says how many of its pages would do. Make an accessible PDF of each part then,
with `\includeonly` for example.

## Who can make one

Everyone who can typeset the project, with "Can view" too; only people who can
edit can add descriptions. It counts as a typeset toward the server's limits.
A server makes one at a time, and the others wait in line in the order they were
asked for. While you wait you can go on typesetting, and **Cancel**, or closing the
tab, gives up your place. The PDF is made from the text as it is when your turn comes.
Guests on a share link cannot typeset. They download the accessible PDF and
the web page made last on the branch, and see when they were made and whether the project
has changed since.

## On your server

The app asks the compiler service, which needs an image that can make
accessible PDFs. With an older one the dialog says so. The interface is in
`apps/compiler/access/README.md`.

| Variable | Default | |
|---|---|---|
| `ALDINE_ACCESSIBLE_TIMEOUT_MS` | `420000` | App container. How long the app waits for the compiler. Keep it above the compiler's own limit, `ACCESSIBLE_TIMEOUT_MS` |
| `ALDINE_ACCESSIBLE_KEEP_FREE_MB` | `200` | App container. Disk space that is never used for this. Below it the dialog says that the server is short of disk space |
| `ACCESSIBLE_TIMEOUT_MS` | `300000` | Compiler container. How long one accessible PDF may take |
| `ACCESSIBLE_MEM_MB` | `1536` | Compiler container. How much memory writing one may take; a paper that needs more gets none, and the dialog says so |
| `ACCESSIBLE_KEEP_FREE_MB` | `200` | Compiler container. As `ALDINE_ACCESSIBLE_KEEP_FREE_MB`, for the files it makes on the way |

`deploy/docker-compose.full.yml` passes all of them through from `.env`.

Nobody's typeset waits for an accessible PDF. It is made beside them, one at a
time, with what they leave of the processor, so on a busy server it takes
longer. When there is not enough memory, the accessible PDF is given up, not a
typeset, and the dialog says so. What a killed server left of a run, in
`accessible-work`, is cleared away when it starts.

How long a paper may be depends on the memory the compiler container can have.
As a rule it needs 0.4 GB, and 0.8 GB more for each 1000 full pages:

| Memory for the compiler | Full pages at once |
|---|---|
| 0.7 GB | 300 |
| 0.9 GB | 600 |
| 1.3 GB | 1000 |
| 1.6 GB | 1500 |

A server with 2 GB in all has about 1.3 to 1.5 GB left for the compiler while
nobody typesets. On a slow processor the time ends first: with half a core,
800 pages took four minutes, and 1000 did not fit into `ACCESSIBLE_TIMEOUT_MS`.
