# Revision rounds

After a journal's decision you paste the reviewers' comments, check how they
were split into points, and get a response letter as one LaTeX file. That file
is also the only list of what is still open: there is no second list to keep in
step, and nothing about the round is stored anywhere else.

Start one with **Start a revision round…** in the **Typeset options** menu (the
arrow next to Typeset), in **More** in the toolbar, or in the command palette.

## From the e-mail to the letter

1. Paste everything at once, as it is in the e-mail or the journal's system.
2. Check the split. Aldine looks for reviewers ("Reviewer #1:", "R2",
   "Associate Editor") and for their numbers, bullets or paragraphs. Each block
   on screen is a **Point** (needs an answer), **Text, needs no answer** (a
   greeting, a summary, a signature), a **Heading**, or left out. Requests in an
   editor's letter or above a numbered list become points of their own. A passage
   that only might ask for something says so, and **Show the next passage** goes to
   those first. A point with several requests in it offers to split them; what is
   cut off "3." is numbered R1.3b, so the reviewer's own numbers stay. Every paragraph of a reviewer is a point, a
   farewell or a form's rating too: a point too many is one click, a request that
   was missed is found by nobody. You can merge
   blocks, split one after any sentence, rename and renumber, or start a new reviewer. All of it works with the
   mouse, the keyboard and a finger, and **Undo** takes back each step.
3. **Write response-1.tex.** Nothing is written before this.

While you work on this, your browser keeps a draft: closing the dialog or
reloading the page loses nothing. The draft ends when the letter is written,
when you choose **Discard draft**, or when you sign out. It is not in the project, so your co-authors
do not see it.

All of the pasted text is on screen in step 2, also what Aldine did not take
for a point. Only ruled lines (`-----`) between blocks are dropped. The letter
quotes each block word for word, however you split it. Common English forms are recognised best; headings in German,
French, Spanish, Italian, Portuguese, Russian, Chinese and Japanese are known
too. In any other language numbers and paragraphs still split.

With a block selected, `↑` and `↓` go to the next one, `M` merges it with the
one above, `S` splits it, `R` starts a new reviewer there, and `P`, `T`, `H` and
`X` make it a point, text, a heading or left out.

The letter has the paper's title when all of it is sure to print without the
paper's packages, and the project's name otherwise. It has the authors when every
one of them can be read, else none, for example when a line below a name may be
another author: fill in `\title` and `\author` there.

The letter goes next to the main document, with its style file
`aldine-response.sty`. The next round is `response-2.tex`; the first stays. A
`response-1.tex` that is no letter of Aldine's is left alone: the letter is then
called `reviewer-response-1.tex`. An `aldine-response.sty` that is another
package has to be renamed first, and the dialog says so.

The reviewers' words are indented, sans serif and dark grey, your answers are not,
so the two stay apart on a printer without colour. A point's number or "Answer"
never stands alone at the foot of a page; long comments and answers run on across
pages. Aldine does not change a style file that
is already in the project, not for a next round either.

## The file

```latex
\begin{point}{R1.1}
The sampling interval is not stated.
\end{point}
\begin{answer}{R1.1}
We now give it at \changedat{line:interval}.
\end{answer}
```

The letter needs TeX Live and the style file and nothing of Aldine, so a
coauthor can edit it anywhere. The reviewers' words are quoted exactly: `%`,
`&`, `_`, braces and formulas print as they were typed. pdfLaTeX has no font for
some characters (Chinese, emoji) and prints their number, `[U+4E2D]`, with a
warning; XeLaTeX or LuaLaTeX with a suitable font print them.

- A point is **answered** when its answer has text. Comments do not count.
- It is **started** while the answer has a `\todo{…}` in it. That counts as open.
- It is **open** otherwise, also when its answer is missing, has lost its
  `\end{answer}`, or holds the `<<<<<<<` and `>>>>>>>` of an unfinished merge.

The PDF says "No answer yet" in red where an answer is empty.

## The Revision panel

A project with a letter has a **Revision** tab in the sidebar. It lists the
points by reviewer with their state and takes you into the answer, ready to type. It reads the
letter each time, so what an assistant or a coauthor writes there shows up.
What it cannot read, such as a missing `\end{answer}`, an unfinished merge or
one number on two points, it lists with the line. With several rounds it opens the latest.

With accounts, **Assign** says who answers a point: anyone who can edit the project. This is an ordinary comment
on the reviewer's words in the letter, assigned to that person: they are told as
for any comment and find it on Home. It stays with the point when you renumber
or move it. Assign the point again if
the quoted words themselves are changed, or if two points have the same words and
their order or numbers change. Resolve the comment when the point is done: an answered
point still shows who had it, an open one can be assigned again. If the person can no
longer edit the project, the point says so and offers **Assign**.

## Page and line of a change

`\changedat{label}` in an answer prints where the paper changed:

You need not type these. Put the cursor in the paper where the change is and
choose **Refer to this place in the letter** in the command palette or the
Revision panel's menu. It sets a label there and copies the `\changedat` for you
to paste into the answer. The label goes after a word of the running text, where it
cannot disturb the paper: from inside a command or a formula, after the last word
before it. In a table, a figure, a heading, an environment of the paper's own that
is no `\newtheorem`, or a file the paper reads twice, it says so and changes nothing;
name a table's or figure's own `\label` instead. If the paper has no line numbers, the letter prints
the page only.

- `\changedat{sec:method}` prints the page of that `\label`.
- `\changedat{line:interval}` prints page and line. Set the place in the paper
  with `\linelabel{line:interval}`, which needs `\usepackage{lineno}` and
  `\linenumbers`. The name has to start with `line:`.

**Typeset letter** in the Revision panel shows the letter's PDF; the paper stays
the main document. Aldine typesets the paper before the letter, so the numbers
are current, whatever file of the paper changed.

Anywhere else the numbers are those of the paper's last run: typeset the paper
first and the letter after it. A wrong number would look like any other number,
so the letter guards against the cases it can see:

- A label the paper does not have prints **[place not found: …]**, never `??` or
  an old number, and the panel names it before you typeset.
- If a file of the paper changed after its last typeset, the letter starts with
  a red note that page and line may be old, and its log says which file. This
  covers style files and figures too, but only if latexmk typeset the paper.
  With another tool the letter knows the age of the paper's main file and
  nothing else, so do not rely on the note there.
- A `line:` name on an ordinary `\label` would print a section number as a line.
  LaTeX cannot tell the two apart, so only the panel says so.

## The PDF with changes

**Typeset changes since a version…** (in the Revision panel's menu and the
command palette) makes the marked-up PDF many journals ask for. It starts from a
git tag or a named checkpoint; if you tagged the version you submitted, that is
the first choice. History shows tags at their versions. Aldine reads tags and
does not make them: `git tag submitted` in your own clone, push it, and it
arrives with the next pull. Without one, name a checkpoint when you submit.

Text that a version did not print does not show up as a change. That covers
comments, `\iffalse … \fi`, and switches such as `\ifnotes` or
`\iftoggle{notes}` as far as the source says how they are set: never turned on,
or set in the preamble outside any group or condition. Where it does not say
(a switch set by a class option, a condition of a package), the PDF shows the
text as it is now without marks, and leaves out what stood there before. The
dialog names each such place that changed, with file and line.

Reading the source cannot find every switched-off note. Aldine therefore
typesets both versions as well and compares the words: a word in the marked-up
PDF that is in neither of their PDFs is named in the dialog, with its page. The
dialog also says when this check was not possible, for example because the
earlier version does not typeset. The check compares single words of three
letters or more. A note made only of words the paper prints elsewhere, of
shorter words, of numbers or of letter-spaced text passes it.

Read the PDF before you send it. Some changes are not marked, or not well:

- A changed `\title`, `\author` or `\date` in the preamble shows the new text
  without a mark; after `\begin{document}` it is marked.
- Text deleted inside `\IfStrEq`, `\@ifundefined` or `\IfFileExists` is gone
  without a mark, and the dialog does not name the place.
- A changed entry in a displayed matrix, and a changed cell inside `\multirow`,
  show the new content without a mark.
- A row whose cells were merged with a new `\multicolumn` can give a TeX error;
  the PDF is still made.
- Deleted verbatim text is printed even if you leave deleted text out.
- The reference of a citation you removed stands unmarked in the list of
  references. Numbered references can therefore differ from those in the paper.

## Assistants

An assistant needs no special tool. It reads the letter with `read_file`, writes
answers with `edit_file`, or proposes them as suggestions in comments, and finds
the labels for `\changedat` with `list_labels`.
