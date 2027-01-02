# Accessible PDF

The PDF LaTeX makes says where each letter goes, and little about what it is.
A screen reader needs more: this is a heading, that is a table, here is a
figure and this is what it shows. **Accessible PDF…** makes a copy of
your PDF that says so, and tells you what only you can add.

It is a beta, on for everybody. To take it out of your menus, choose **Disable
accessible PDF (beta)** in the command palette. It stays off in that browser
until you enable it there again.

## What you can rely on

The PDF is built to follow PDF/UA-1, the standard for accessible PDFs, and is
made to be read by screen readers. That does not mean that your PDF meets
PDF/UA, [WCAG](https://www.w3.org/TR/WCAG21/) or a law: nobody has shown that.

The file carries the label "PDF/UA-1" that programs look for only when Aldine's
own check found nothing open. It has no label while a figure has no description,
a table has no header row that was recognised, a `\cite` or `\ref` leads to
nothing or TeX reports errors, for example. Mend what the dialog lists and make
the PDF again: then the label is there. Only the questions about your notation
and your tables do not hold it back. The label is no proof either. Many papers still have a place that is read in a misleading way, see
[How well it reads](#how-well-it-reads). If you have to meet a rule, hear the
PDF with [Read aloud](#hear-it-in-aldine) and have it checked by someone who
uses a screen reader before you hand it in. Read aloud does not replace that
check.

The guidelines: [WCAG 2.1](https://www.w3.org/TR/WCAG21/),
[PDF/UA](https://pdfa.org/resource/iso-14289-pdfua/) and the
[PDF techniques for WCAG](https://www.w3.org/WAI/WCAG21/Techniques/#pdf).

## Make one

Choose **Accessible PDF…** in the Download menu over the PDF, in the **Share**
dialog of the open project, or in the command palette. It is made from the main
document, also while the preview shows another one. Aldine typesets a copy of
your project, marks its parts and compares each page with your usual PDF. That
can take a few times as long as a typeset. Your source stays as it is, and so
do the pages. If a page would look different, you get no PDF, and the dialog
names the page.

When TeX reports errors but still makes a whole PDF, you get the accessible one
too. The dialog says how many errors there are and where the first is, as
something may be missing in both.

The same run makes a web page of the paper, see [below](#the-web-page).

The dialog then says that the PDF is made and how much is open, such as "2 figures
still need a description", and lists it. Nothing open means that Aldine's check
found nothing, not that nothing is wrong: listen to it before you share it. You
can download it either way. The check is automatic and does not
replace a test by someone who uses a screen reader.

## How well it reads

Many papers still have a place that misleads: in the last count three in ten of
those in English, and more than half in other languages. On 2 January 2027,
arXiv papers that had not been used to build this were read from the first word
to the last and held against their source:

| Papers | Nothing that misleads | The version before |
|---|---|---|
| In English, from all fields, drawn by lot | 34 of 48 | 32 of 48 |
| In Spanish, French, Portuguese, German or Italian | 5 of 13 | 4 of 13 |

One such place anywhere, in a formula, a table or a note, counts against the
whole paper, and so does a doubtful one. A fault was found later in one of the
34. No questions were answered for this table. Of 96 faults put in on purpose 95
were found.

With the author's answers it can be more. These are best cases, as every answer
was right: 38 of the 48 had nothing that misleads with the first five questions
answered as the paper means it, and 40 with the names of every table ticked as
well. In the other languages it was 6 of 13. No answer made a right place wrong.

Do not take the 34 for a promise. The day before, 25 of 48 other papers had
nothing that misleads, and 20 in the version before that, so these papers were
easier. With 48 papers the true share may be anywhere from 57 to 82 %. Most
often a name of a row or a column is not told as one, a name is read letter by
letter, or a slash or a bar means something else in that paper.

The reading was an automated check. No person has listened to these papers yet.

Drawings typed in the paper are told by their labels and arrows. Of 50 new ones
11 misled or were wrong, most often plots. Write a description for a drawing that
matters.

Of 62 tables in new papers 13 had something wrong, mostly a name of a row or a
column that was not marked as one. The dialog asks about 12 of them. With the
right rows and columns ticked there, all 62 were right, see below.

The kinds of fault found in these counts were mended round by round. Another
round of the same kind would bring little; what is next is the test by people
who use a screen reader.

Nobody who uses a screen reader every day has tested it yet. So listen to your
formulas and tables, with [Read aloud](#hear-it-in-aldine) for example, before
you share the PDF, above all where a sign means something of your own.

## Languages

In a paper in German, French, Spanish, Portuguese or Italian, formulas,
drawings and signs are read in that language. If a word of a formula has no
translation, the whole formula is read in English and marked as English, so
that the screen reader changes its voice. In all other languages formulas are
read in English.

Units behind a number are read in words, in all six languages: `12 m s⁻¹` is
"12 meters per second". That holds for `siunitx` and for upright units typed by
hand with a small space, as in `12\,\mathrm{m\,s^{-1}}`. Where a unit could be read
in two ways, as in `W/mK` or `ms⁻¹`, or has no number before it, Aldine reads the
letters. It does the same where a letter may be an element or a constant, as in
`g C m⁻²` or `h km s⁻¹ Mpc⁻¹`. A single `K`, `T` or `g` is a unit only with a
package for units, or where the paper has it in a longer unit. Units in plain text stay as they are: your screen reader says them its
own way.

## Title and authors

The PDF carries the title of the paper. It names the authors when Aldine can tell
all of them for sure: each in an `\author` of their own or parted by `\and`, or in
a list where every name has a mark or the last one follows "and". A list with
commas alone is not enough, since "Jane Doe, New York" looks the same. Every name
must also stand on the page between the title and the abstract. Otherwise the PDF
names nobody, so a paper made for a blind review stays blind. To name them
yourself, load `hyperref` with `pdfauthor`.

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

## Hear it in Aldine

**Read aloud…** in the same dialog shows the paper as a screen reader gets it,
from the first word to the last: headings with their level, pictures with their
description or without one, notes, and each formula as it is printed with its
words beside it. So you can see a formula that is read wrong without knowing a
screen reader.

- **Play** speaks it with a voice of your browser, and what is spoken is marked.
  Press a sentence to hear it from there. Nothing is spoken before you ask.
- **Headings**, **Formulas**, **Tables** and **Figures** list what there is. Each
  formula stands there once, and single letters and numbers are left out. Search
  finds words as they are heard.
- Under a table stands how a cell is heard, with the names of its row and column.
  Point at another cell to see its own.
- **Show in source** goes to the line, where Aldine can tell it: for a table, a
  figure without a description, and text that stands only once in your source.

In the text, Space plays and pauses, the arrows left and right go sentence by
sentence, and H, F, T and G go to the next heading, formula, table and figure,
with Shift to the one before.

With a screen reader of your own: what you choose in a list or a search gets
focus, so your screen reader says it. A step to another sentence leaves focus
where it is, and the sentence is announced. While the voice of the browser
speaks, nothing is announced, and focus stays on what you pressed.

The words are those of the web page; the PDF has the same, with rare exceptions. Notes of the title page and of table
cells may come at another point than in the PDF: here each is read behind the
paragraph, the title or the table that calls for it. Screen readers differ a little:
each has its own way to say that a heading or a table begins, and some are set to
skip it. Here that part is in English, French, German, Italian, Portuguese or
Spanish. So this does not replace a test by someone who uses a screen reader.

Aldine sends the text nowhere. Some browsers also have online voices, and those
send what they speak to their maker. They are marked **(online)**, and one is only
used by itself when your device has no voice for the language of the paper. Without
any voice there is the text. Guests on a share link can read and hear the paper
too, without the way to the source.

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

If two of you describe the same picture at the same moment, one description
stays: LaTeX stops at a picture with two pairs of brackets for them. Look at the
source, and change it there if you prefer the other one.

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

## Questions about your notation

Sometimes the paper alone does not tell how to read something. Is the a in
`q^a` a power or a label? What does ~ mean here? The dialog then asks up to five
questions, the most important first. Each question shows how it would be read: "q to the a" or
"q superscript a". For a sign you can also write your own words, up to 60
characters: letters, digits and `, . - ' ( )`. They are read as they are, in
every language. You need not answer: the PDF is no less ready with open
questions. **Leave it open** and **Save answer** fold a question you do not want
to answer now. Nothing is written, and the next PDF asks it again.

**Save answer** writes a comment line into your main file, directly above
`\begin{document}`. It holds wherever the notation is used:

```latex
% !say q^a = label
% !say \sim = has the distribution
\begin{document}
```

| About | Answers |
|---|---|
| What is set high, as the a in `q^a` | `power` or `label` |
| Letters side by side, as in `AGE` | `name` or `product` |
| A sign | The words it is read with |

You can write these lines by hand too, one to a line, with a space on each side
of the `=`. One line can answer for several letters with the same letter above:
`% !say q^a, r^a = label`. `q^a` is meant with any index below it, and not in another style,
such as `\mathbf{q}^a`. Where the formula itself shows what a sign means, as in
P(A | B), that counts. A group that shares a style file can keep its answers
there: the same lines in your own `.sty` or `.cls` hold for every paper that
loads it, and a line in the paper itself beats them.

An answer about a table goes directly above the table, or
replaces the one you have for it:

```latex
% !header = first row
\begin{tabular}{ll}
```

Where tables are built alike, one answer does for all of them: the question says
how many there are, and the same line goes above each, in other files too. If
one of them cannot be written, Aldine writes the others, names the one that is
missing and keeps the question open.

It can also be `none`, `2 rows`, `first column`, `2 columns`, rows and columns as in
`first row and 2 columns`, `rows 1, 7 and 13` where there are more headers
further down, or `columns 1 and 3` where another column stands between them.

This is an edit like any other, and Undo takes it back. If someone else has
answered the same question since, your Undo leaves their answer as it is. Press
**Make it again** to hear the answers. What is answered stands below the
questions: **Change** shows the choices again, and **Leave it open** takes the
line out of the source. Both work on the line where it stands, also in another
file or with another spelling of the notation, such as a command of your own.

If `\begin{document}` is not in the main file itself, Aldine writes nothing and
shows you the line to add. If the line of an answer is no longer there, nothing
is changed: make the PDF again to renew the list.

## Check your tables

A screen reader says the names of a cell before the cell: "North, 2025: 4.1".
Aldine has to guess which rows and columns hold those names, and in a difficult
table the guess is often wrong. So look at each of them: open **Check how 7
tables are read** under Tables in the dialog.

Each table shows its first rows, up to 8, and up to 12 columns. Cells told as
names are bold and tinted. Tick above a column that names the rows, and beside
a row that names the columns. The sentence below says at once how one cell is
heard then. If cells of a column are heard with the same names, a hint says which
tick would tell them apart. It is only a hint: you can save all the same.
**Save answer** writes the comment above the table:

```latex
% !header = 2 rows and first column
\begin{tabular}{lrrr}
```

If other tables are built the same way, **Use for 3 tables like this** writes it
to them too. A table you answered for by itself is left out. **Undo my answer**
takes the line out again. A line you wrote yourself is changed where it stands,
in another file too. If Aldine no longer finds it, it changes nothing and says so.
A row of names further down than the picture goes stays one when you save.

Where one of the questions is about a table, **Something else** shows the same
picture. The answer is the same in both places. If a question stands for several
tables, you can still give one of them another answer here.

## Your source still typesets everywhere

Nothing Aldine writes needs Aldine. `alt/.try`, `% !alt`, `% !say` and `% !header`
typeset with old versions of LaTeX too. `alt={…}` on a picture needs LaTeX of
November 2021 (TeX Live 2022) or later: an older one stops with "alt undefined".

LaTeX can tag PDFs itself, a feature it is still building. It takes `alt` and
`alt/.try` too. It does not read `% !alt`, and it asks for a description
where `alt` is empty.

If you wrote the key `artifact` for decoration yourself, Aldine respects it.
It needs LaTeX of June 2025; TeX Live 2023 stops at it.

**Download for submission** takes comments out, these among them. The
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
- An answer about your notation that fits nothing in the paper, or cannot be
  read as one. Correct the comment line or take it out.
- A heading that was not found on the page.
- The name of the PDF, when the source has no `\title`. Exams and exercise
  sheets are named by the line that looks like a title, or by the head of their
  first page, and what that head says, a due date for instance, is read once
  before the text. The entry says which words were taken.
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
- Slides. In those of beamer the title of each frame is a heading and is read
  first, and bullets and boxes of the theme are silent. What a frame uncovers
  step by step is told once. A step that replaces something, with `\only<2>`
  say, is told whole with its title, so you hear again what stayed. A picture
  behind fewer than half of the frames is listed for a description; one behind
  more of them counts as the theme's and is silent, as are the words a theme
  repeats around every slide, such as the author in its footer. Names of sections are told
  where a slide shows them, as a contents frame does. Listen to the PDF before
  you share it, and more so with another class for slides: there titles may be
  read behind what they stand over. Not right yet:
  - with `show notes`, each page of notes is read before its slide, and again
    for each step;
  - a formula that is uncovered in parts is read whole from its first part on;
  - code kept with `\defverbatim` may be read before the title of its frame;
  - with LuaLaTeX the squares before the entries of a contents frame may be
    read, as "blue square".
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
| You already have one waiting in line | Try again when that one has begun, or cancel it in the tab where you asked for it. If you closed that tab, wait three minutes |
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
asked for. Each person has one place in line: while one of yours waits, you can
ask for another only when it has begun, or after you cancel it. On a server
without sign-in everyone behind one network address counts as one person. While
you wait you can go on typesetting, and **Cancel**, or closing the tab, gives up
your place. Where a tab goes without saying so, as when the browser crashes, its
place is free after three minutes. The PDF is made from the text as it is when your turn comes.
Guests on a share link cannot typeset. Once somebody has made an accessible PDF
of the branch, they can download it and its web page, and see when it was made
and whether the project has changed since. Before that they do not see
**Accessible PDF…**. The same holds for everyone in a read-only showcase, where
nobody can make one: make a copy of the project, and make one there.

In a project without a `.tex` file **Accessible PDF…** is greyed out. Where the
server cannot make one you do not see it at all, see [below](#on-your-server).

## On your server

It is on for everybody who uses the server. `ALDINE_ACCESSIBLE_PDF=0` switches it
off for all of them: the entries are gone from the menus, and a request for one
is refused. Nothing else changes.

It costs nothing until someone asks for one. Then it takes a few times as long
as a typeset of the same paper, one at a time and behind the typesets, see
[below](#what-it-takes-of-the-server).

The app asks the compiler service, which needs an image that can make
accessible PDFs. It looks at that when it starts and every few minutes. Until
the compiler has answered, with an older image, or for an engine the image
cannot do it with, people do not see **Accessible PDF…**. Someone who had the
project open sees it after a reload. The interface is in
`apps/compiler/access/README.md`.

| Variable | Default | |
|---|---|---|
| `ALDINE_ACCESSIBLE_PDF` | on | App container. `0` switches accessible PDFs off for the whole server |
| `ALDINE_ACCESSIBLE_TIMEOUT_MS` | `420000` | App container. How long the app waits for the compiler. Keep it above the compiler's own limit, `ACCESSIBLE_TIMEOUT_MS` |
| `ALDINE_ACCESSIBLE_KEEP_FREE_MB` | `200` | App container. Disk space that is never used for this. Below it the dialog says that the server is short of disk space |
| `ACCESSIBLE_TIMEOUT_MS` | `300000` | Compiler container. How long one accessible PDF may take |
| `ACCESSIBLE_MEM_MB` | `1536` | Compiler container. How much memory writing one may take; a paper that needs more gets none, and the dialog says so |
| `ACCESSIBLE_KEEP_FREE_MB` | `200` | Compiler container. As `ALDINE_ACCESSIBLE_KEEP_FREE_MB`, for the files it makes on the way |

`deploy/docker-compose.full.yml` passes all of them through from `.env`. With
`deploy/docker-compose.yml`, `ALDINE_ACCESSIBLE_PDF` passes too; add the others
under `environment:` of their service.

### What it takes of the server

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
With one core, 1250 pages with LuaLaTeX took four to five minutes and were once
cut off. For books of more than 1000 pages raise it, and
`ALDINE_ACCESSIBLE_TIMEOUT_MS` with it.
