# Project memory

A paper collects more than its text: what the work has shown, what the
authors decided, what is still open, and which script made which figure.
Aldine keeps that as four plain Markdown files at the root of the project,
in its git history like everything else. An assistant you connect is told
to read them before it works and to add to them as it goes, so a fresh
session starts from what is written down instead of from what you paste in.

## The files

| File | Holds |
|---|---|
| `FINDINGS.md` | What the project has established: the claim, the evidence, how sure you are, and a status (`open`, `checked`, `refuted`, `dead end`); optionally its kind (data, literature, interpretation). Newest last; a correction is a new entry, and refuted claims and dead ends stay. |
| `DECISIONS.md` | What was decided, why, by whom, and when. |
| `TASKS.md` | Open work, one line each, with an owner; ticked when done. |
| `RESULTS.md` | Where each figure, table and number comes from: the script, its inputs, the file it writes and optionally its SHA-256, and for raw data the place it lives and its SHA-256. Numbers reach the text through `\result{key}`; see [RESULTS.md](RESULTS.md). |

Only these names at the project root count. A project can have any of
them; none is required.

## Getting them

- **New project:** pick **Article with project memory** in the New project
  chooser. It is the Article template plus the four files, each with a
  short note on its format, and `aldine-results.sty` with an example
  `results/values.tex` for numbers that come from your scripts.
- **Existing project:** add the files yourself, or ask your assistant to.
  Files you already keep under these names (a `FINDINGS.md` in a repository
  you imported, for example) count as they are.

## What assistants are told

When a client connects, Aldine's MCP server sends one instruction with the
handshake (the MCP `instructions` field):

- call `project_structure` first; its `memory` field lists which of the
  four files the project has;
- read them before working, and use them instead of asking for context
  that is already written down;
- add a short dated entry to the right file when it learns, finishes or is
  told something the files track, with `edit_file`; never rewrite or delete
  what others wrote;
- record a decision only when a person made it, and name that person;
- keep refuted claims and dead ends and write a correction as a new
  entry; never set a finding's status to `checked` or `refuted`: only a
  person does (the `project_structure` description says this too);
- create the files only when the user asks;
- in a project that loads `aldine-results`, write a number a script
  computed as `\result{key}`, never type it by hand, and leave the values
  file to the person's script ([RESULTS.md](RESULTS.md)).

Clients decide whether to show the instruction to their model. Claude does;
others may not, so the same advice is in the `project_structure` tool
description.

`project_structure` also returns `history`: the branch's last 10 commits,
newest first, each with its short hash, date, subject, the person (`by`)
and, for an assistant's commit, the client it came through (`assistant`;
`by` is then the person it worked for). A fresh session sees what changed
since the newest memory entry without asking; `changes_since` with one of
these commits returns the differences.

## Status

A finding's **Status** says how far it has been tested: `open` (not yet),
`checked`, `refuted` or `dead end` (an approach that did not work, kept so
nobody tries it again). Entries without a Status, written before it
existed, stay valid. A model marking its own claim checked proves nothing,
so `checked` and `refuted` are a person's to set; an assistant may record
`open` and `dead end`.

## Decisions made in Aldine

When a person answers an open decision
([AGENT_API.md](AGENT_API.md#decisions)) and the branch it was asked on has a
`DECISIONS.md`, Aldine adds a row to its decisions table: the date (UTC),
the question with the answer, the reason the person gave (Why stays empty
without one; a table with no Why column gets it after the decision) and
their name under By. The row is committed under that
person's name. Without a table Aldine starts one at the end of the file.
When someone changes a decision, a new row says what it replaces and the
earlier row stays.

The answer is saved first and never waits for the file. When a row cannot be
added (the file is not UTF-8, holds unresolved merge conflicts or ends inside
a code block or an HTML comment), the decision says so and the file stays as it is; add the row
by hand. Aldine never creates the file.

## Warnings in the editor

When a project has `FINDINGS.md` or `DECISIONS.md`, the editor shows a
**Memory** panel with warnings for them under the file, like typesetting
warnings; clicking one jumps to its line. It checks three things:

- a finding with something under Holds and nothing under Evidence:
  "This finding has no evidence: name the number, figure or file it rests
  on";
- a decision whose By is empty or names an assistant: "This decision names
  no person: say who decided it";
- a `checked` or `refuted` status whose line was last changed in an
  assistant's commit, read from the file's git blame: "Status “checked” was
  set by an assistant (<client>) in <commit>; only a person marks a finding
  checked or refuted". A person who agrees edits the line themselves, for
  example adding their name (`checked (Ada)`); once their change is
  committed the warning goes. Blame ignores whitespace and lines moved
  within the file, so reindenting or reordering entries does not move a
  status to whoever did that.

With `RESULTS.md` at the root, the same panel (labelled **Results**) also
lists results checks under the `.tex` files and `RESULTS.md`: figures
without a row, `\result` keys without a value, outputs that are missing, no
longer match their checksum, or were last changed by an assistant. They are
described in [RESULTS.md](RESULTS.md).

The warnings are read-only: they never change a file, block a save or a
commit, and assistants are not shown them. They are worked out on the
server from the text and its history (`GET /api/projects/:id/memory/warnings`)
when the file opens and after each save.

## Limits

- The files are text the assistant reads, not a database: nothing checks
  that an entry is true, and anyone with edit access can change them. Their
  history is the project's git history, with the usual names on each change.
- Raw data does not belong in the project. `RESULTS.md` names where it is
  and its checksum, so anyone can check they have the same data.
- There are no screens for the files beyond the editor. That waits until
  the files are in use.
