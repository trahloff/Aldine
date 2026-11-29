# Check before submission

One panel that lists what needs a look before a paper goes to a venue. It
runs the checks Aldine already has and one of its own, and shows only what
they flag, each with its evidence. It never blocks a typeset, a commit or a
download, and it changes no file unless you mark, dismiss or sign off.

Open it from the **Typeset options** menu (the arrow next to Typeset), from
**More** in the toolbar, or with **Check before submission…** in the command
palette.

## What it runs

- **Hidden text** (new, below): the `.tex` and `.bib` files of the branch.
- **References**: the last stored result of the reference check
  ([REFERENCE_CHECK.md](REFERENCE_CHECK.md)). Opening the panel starts no
  lookup. Without a result it says so and offers **Run the reference
  check**, which is the Cite panel's own action: the consent line for a
  project's first lookups and the per-project off switch apply as there.
  Missing keys, duplicates and parse errors from that result are listed too.
- **Project memory and results**: the warnings the editor shows under
  `FINDINGS.md`, `DECISIONS.md` and `RESULTS.md`
  ([PROJECT_MEMORY.md](PROJECT_MEMORY.md), [RESULTS.md](RESULTS.md)).

## The hidden-text scan

Every `.tex` and `.bib` file of the branch, whether the main document
includes it or not: they all go into a source upload. Class and style files
(`.cls`, `.sty`) are not scanned; they come from the venue or a package.

| Flag | What it matches | Left alone |
|---|---|---|
| White text | `\color` or `\textcolor` with `white`, a value at least 95% white in every channel (`[rgb]{1,1,1}`, `[RGB]{250,250,250}`, `[HTML]{FDFDFD}`, `[gray]{0.97}`, `[cmyk]`), an xcolor mix such as `black!3`, or a colour that `\definecolor`/`\colorlet` defined that way | Commented-out lines; lines that draw a box or cell (`\colorbox`, `\cellcolor`, `\node`, `fill=`, …); inside `tikzpicture`, `tcolorbox`, `mdframed`, beamer `frame` and similar; any project with a dark `\pagecolor`; a light colour used as a background (`backgroundcolor=\color{codebg}` is not text). Yellow is not white: its blue channel is 0 |
| Tiny text | `\fontsize{<2pt}` in pt, bp, mm, cm, in, pc, sp or without a unit | `em` and `ex` (relative) |
| Faint text | `\tiny` on a line that sets a light colour (at least 75% white, `lightgray` included) | `\tiny` alone, or in a dark colour |
| Invisible | U+200B–U+200F, U+2060–U+2064, U+FEFF, U+180E, U+00AD, tag characters U+E0000–U+E007F (the panel spells out the ASCII they hide), bidirectional controls U+202A–U+202E and U+2066–U+2069. Comments included | A byte-order mark at the start of a file; a soft hyphen inside a word; a zero width space or joiner between two non-Latin letters (Persian, Indic, Thai); a joiner inside an emoji; a direction mark on a line with Hebrew or Arabic text; the tags of a flag emoji |
| Instruction | "ignore (all) previous/prior instructions", "ignore the above instructions", "disregard (all) previous/prior instructions", "give a positive review", "do not highlight any negatives", "recommend accepting this paper", "recommend acceptance of this paper". Case, line breaks, curly quotes and invisible characters inside the phrase do not hide it. Comments included | A phrase that does not start a word |
| Assistant wording | "As an AI language model/model/assistant", "As an AI developed by", "As an AI, I", "Certainly! Here is/Here's/Below is", "Certainly, here is", "I hope this helps", "As of my last knowledge update", "As of my knowledge cutoff", "As of my last training update", "Regenerate response". Comments included | "As an AI" alone: papers about AI write it ("modelled as an AI agent") |

Snippets show invisible characters as `⟨U+200B⟩`. One line gives at most one
flag per kind; two identical flagged lines are one item.

**Limits.** These are fixed patterns, chosen to flag little that is fine.
Text can be hidden in ways they do not see: a macro that expands to white
text defined in a `.sty`, text under a figure, white text in an included
PDF or image, a colour computed at typeset time. A paper that quotes an
injection on purpose (a security paper) is flagged and dismissed with a
reason.

**Costs.** Each rule is one pass over the text (bounded regular
expressions, phrases found with `indexOf` over a normalised copy); a
hostile 4 MB file takes well under two seconds. Files over 4 MB, more than
2,000 files, or files past 32 MB in all are listed as not scanned; more than
300 flags are cut and the panel says so.

## Fixing, marking and dismissing

Each item has:

- the file and line, which opens the file at that line;
- **Checked by hand**: you looked and it is fine. For a reference flag this
  is the reference check's own **Verified by hand**
  (`references.verified`), so the Cite panel shows it too;
- **Dismiss…** with a reason (required, up to 300 characters).

Marks and dismissals are lines in `submission.checked` at the project root,
committed under your name, one commit per mark, nothing else in it:

```
<item id>	checked|dismissed	<person>	<date>	<file:line message>	<reason>
```

The item id is a hash of what was flagged (the check, the file and the
line's text, or for a reference the key, the entry's hash and the class),
not its line number: adding lines above keeps the mark, editing the flagged
line voids it. **Reopen** removes the line. The file's columns and the item
ids are experimental: they may change until the maintainer declares the
panel stable, and a changed id shows the item as open again.

**Why a committed file and not server-side storage.** The marks are a
record of who decided what about the paper. In git that record is
attributable (blame names the committer), travels with the paper to every
clone and git host, and is reviewed like any other change. A sidecar on the
server would be invisible to co-authors working from a clone and would say
nothing about who wrote it. It is the same choice as `references.verified`.

A mark counts only when the commit that last wrote its line names a person,
and that person is the one the line names: not an assistant, not the
anonymous "Aldine" autosave, not another person. The panel shows a line
that does not count under its item, with why. Access tokens cannot write
`submission.checked` through any route (not even their owner's), and the
MCP write tools refuse it; the mark, dismiss and sign-off routes refuse
tokens.

## Sign-off

A sign-off is a line in `DECISIONS.md` that says "Checked for submission to
<venue>". **Sign off for submission** adds one as a row of the decisions
table (Date, Decision, Why, By; the Why cell records how many items were
still open) and commits it under your name. You can also write it yourself.

The panel shows the latest sign-off whose line a person committed, and
lists later sign-off lines that do not count: written by an assistant,
committed without a person's name, or not committed yet. Signing off needs
no item to be closed: it records what you decided.

**Limits of marks and sign-offs.** They are records, not proof. An
assistant running on your own machine (Claude Code with a local checkout,
for example) commits under your name, so its lines look like yours. A
self-hosted history can be rewritten by whoever controls the repository.

## What it does not check

The panel says this at its foot:

- whether each claim is supported by the sources it cites;
- the quality of the science: design, analysis, and whether the conclusions
  follow.

It runs no model and no AI-text detection: every flag comes from a fixed
pattern, an index lookup or the project's history.

## API

- `GET /api/projects/:id/presubmission?branch=` — the view: items with
  marks applied, the reference check's state, the scan's coverage, the
  sign-off. Read-only; tokens may read it.
- `POST /api/projects/:id/presubmission/mark` `{ branch, id, action:
  checked|dismissed|reopen, reason }` — a person only.
- `POST /api/projects/:id/presubmission/signoff` `{ branch, venue }` — a
  person only.
