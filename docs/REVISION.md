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
   on screen is a **Point** (needs an answer), **Text without an answer**, a
   **Heading**, or left out. You can merge blocks, split one at any sentence or
   line, rename and renumber, or start a new reviewer. All of it works with the
   mouse, the keyboard and a finger, and **Undo** takes back each step.
3. **Write response-1.tex.** Nothing is written before this.

All of the pasted text is on screen in step 2, also what Aldine did not take
for a point. Common English forms are recognised best; headings in German,
French, Spanish, Italian, Portuguese, Russian, Chinese and Japanese are known
too. In any other language numbers and paragraphs still split.

The letter goes next to the main document, with its style file
`aldine-response.sty`. The next round is `response-2.tex`; the first stays.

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
- It is **open** otherwise, also when its answer is missing or has lost its
  `\end{answer}`.

The PDF says "No answer yet" in red where an answer is empty.

## The Revision panel

A project with a letter has a **Revision** tab in the sidebar. It lists the
points by reviewer with their state and takes you to the answer. It reads the
letter each time, so what an assistant or a coauthor writes there shows up.
What it cannot read, such as a missing `\end{answer}` or one number on two
points, it lists with the line. With several rounds it opens the latest.

With accounts, **Assign** says who answers a point. This is an ordinary comment
on the point in the letter, assigned to that person: they are told as for any
comment and find it on Home. Resolve the comment to take it off.

## Page and line of a change

`\changedat{label}` in an answer prints where the paper changed:

- `\changedat{sec:method}` prints the page of that `\label`.
- `\changedat{line:interval}` prints page and line. Set the place in the paper
  with `\linelabel{line:interval}`, which needs `\usepackage{lineno}` and
  `\linenumbers`. The name has to start with `line:`.

The numbers are those of the paper's last typeset, so typeset the paper first
and the letter after it. To typeset the letter, make it the main document for a
moment (right-click it in the file tree), then switch back.

A wrong number would look like any other number, so the letter guards against
the cases it can see:

- A label the paper does not have prints **[place not found: …]**, never `??` or
  an old number, and the panel names it before you typeset.
- If a file of the paper changed after its last typeset, the letter starts with
  a red note that page and line may be old, and its log says which file.
- A `line:` name on an ordinary `\label` would print a section number as a line.
  LaTeX cannot tell the two apart, so only the panel says so.

## The PDF with changes

**Typeset changes since a version…** (in the Revision panel's menu and the
command palette) makes the marked-up PDF many journals ask for. It starts from a
git tag or a named checkpoint; if you tagged the version you submitted, that is
the first choice. History shows tags at their versions. Aldine reads tags and
does not make them: `git tag submitted` in your own clone, push it, and it
arrives with the next pull. Without one, name a checkpoint when you submit.

## Assistants

An assistant needs no special tool. It reads the letter with `read_file`, writes
answers with `edit_file`, or proposes them as suggestions in comments, and finds
the labels for `\changedat` with `list_labels`.
