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

Every `.tex`, `.bib`, `.sty`, `.cls`, `.cfg`, `.def`, `.txt`, `.bbl` and
`.ltx` file of the branch, whether the main document includes it or not:
they all go into a source upload, and `\input` reads any of them. These
are the project's own files; TeX Live's packages are not in a project and
are not scanned.

Before the TeX rules run, comments, `\iffalse … \fi` (nesting TeX's own
conditionals and the project's `\newif` ones, not macros such as
`\ifthenelse`), verbatim-like environments and `\expandafter` are blanked,
and the project's argument-less macros (`\def\w{white}`,
`\newcommand{\pv}{previous}`, `\let`) are read so a colour name, a size or a
word behind one is seen.

| Flag | What it matches |
|---|---|
| White text | `\color`/`\textcolor` (arguments may be on the next line) with a colour at least 95% white in every channel: names (`white`, dvipsnames `White`, svgnames such as `Snow`), values in `rgb`, `RGB`, `HTML`, `gray`, `cmyk`, `cmy`, `hsb`, `HSB`, `Hsb`, mixes (`black!3`), complements (`-black`), the extended form (`rgb:white,1`), colours from `\definecolor`, `\colorlet` and `\definecolorset`, all through macros; `\special{color push gray 1}`; PDF code that sets a white fill (`1 g`, `1 1 1 rg`) |
| Tiny text | `\fontsize` under 2pt in pt, bp, mm, cm, in, pc, sp, without a unit, or in em/ex under 0.2, with at least three letters after it |
| Faint text | `\tiny` or `\scriptsize` on a line that sets a colour at least 85% white |
| Scaled away | `\scalebox` under 0.2, `\resizebox` to under 3pt, with text in it |
| Transparent | `\transparent` or `\texttransparent` at 0.1 or less; a TikZ `\node` with `opacity=0` or `text opacity=0` and text (not a beamer overlay); PDF code that switches to an invisible render mode (`3 Tr`, `7 Tr`) |
| Hidden annotation | `\pdfannot`, `\pdfextension annot` or `\special{pdf:ann …}` with the hidden or no-view flag (`/F 2`, `/F 32`, `/F 34`) |
| Metadata | a hyperref `pdfsubject` or `pdfkeywords` over 200 characters |
| Invisible | U+200B–U+200F, U+2060–U+2064, U+FEFF, U+180E, U+00AD, U+034F, U+115F, U+1160, U+3164, U+FFA0, U+2028, U+2029, variation selectors, tag characters U+E0000–U+E007F (the panel spells out what they hide and checks it for instructions), bidirectional controls U+202A–U+202E and U+2066–U+2069. Comments included |
| Instruction | "ignore/disregard/forget/override (all/any/the/every) previous/prior/earlier/above/preceding instructions/guidance/prompts/directions", "give/write/provide a positive/favourable/glowing review", "recommend(ing) accept(ance/ing)", "do not highlight any negatives", and the same first instruction in German, French, Spanish and Chinese; base64 runs that decode to any of these. Comments included |
| Assistant wording | "As an AI language model", "As an AI developed by", "As an AI, I", "As an AI assistant," (with the comma), "Certainly! Here is/Here's/Below is", "Certainly, here is", "I hope this helps" ending a sentence, "As of my last knowledge update", "As of my knowledge cutoff", "As of my last training update", "Regenerate response". Comments included |

Phrases are matched on two copies of each file: as written, and as TeX
would set the words (a `%` joins lines, `\-`, `\/`, braces, `\relax`,
`\kern`, `\hspace{…}`, `\csname … \endcsname` and other control words
dropped, macros expanded, `~` and `\ ` read as spaces, `--` as a break).
Both copies are lowercased, with white space collapsed, invisible
characters dropped, curly quotes straightened, and about fifty Cyrillic,
Greek and fullwidth look-alikes folded to Latin letters.

**What is left alone.** White text on a dark background: inside the
arguments of `\colorbox` or `\fcolorbox` with a dark box colour (also over
several lines and through `\parbox`), in a table row after a dark
`\rowcolor` or `\cellcolor` up to the next `\\`, a table after a dark
`\columncolor`, on a line where `fill=`, `colback=`, `backgroundcolor=` or
`bg=` sets a dark colour, inside a TikZ picture or pgfplots axis, a
`tcolorbox` or `mdframed` whose options set a dark background, and after a
dark `\pagecolor` (in that file, in document order, until the next
`\pagecolor`). A colour given to `basicstyle`, `coltext`, `fontupper`,
`fontlower`, a listing's other styles, or as a background value. The bodies
of `\setbeamertemplate`, `\setbeamercolor` and the like, and in a beamer
document everything outside frames. A `\begin`, `\end` or `\pagecolor` inside
a macro definition or `\iffalse` changes nothing, and `\begin{document}`
resets what was left open before it. "As an AI" alone, "as an AI assistant"
in a sentence about assistants, "I hope this helps" inside a sentence.
For Unicode: a byte-order mark at the start of a file; a soft hyphen inside
a word; a zero width space or joiner between two non-Latin letters
(Persian, Indic, Thai); a joiner inside an emoji; a direction mark on a line
with Hebrew or Arabic text; a variation selector after an emoji, a Han
character or a keycap base; a flag emoji's tags (up to seven letters, then
the cancel tag).

Snippets show invisible characters as `⟨U+200B⟩`. One line gives at most one
flag per kind; two identical flagged lines are one item.

**This scan reads the source, and a source scan can be evaded.** TeX is a
programming language: text can be made invisible by a macro that computes
its colour, by `\phantom`, by placing it off the page or under a figure, by
an included PDF or image, or by any of the ways TeX's output can be shaped
that no pattern here anticipates. Many of these are still caught by the
instruction phrases, which read the words whatever hides them; a paper that
hides text without such words is not. A check of the text in the typeset
PDF (what is drawn, and where) is planned next. A paper that quotes an
injection on purpose (a security paper) is flagged and dismissed with a
reason.

**Costs.** Each rule is one pass over the text: a tokenizer with bounded
regular expressions, argument parsing at a token with bounded sticky
patterns, and phrase regexes over the normalised copies; searches that
found no end are not repeated. The unit test runs 26 hostile 2 MB inputs
and checks that time grows linearly; at 4 MB the slowest takes about 3 s
locally. Files over 4 MB, more than 2,000 files, or files past 32 MB in all
are listed as not scanned; more than 300 flags are cut and the panel says
so. A view is cached by the branch head and the scanned files' sizes and
times, open documents written out first, so opening the panel again or
marking an item does not scan again. Access tokens reading the view are
rate-limited.

## Fixing, marking and dismissing

Each item has:

- the file and line, which opens the file at that line;
- **Checked by hand**: you looked and it is fine. For a reference flag this
  is the reference check's own **Verified by hand**
  (`references.verified`), so the Cite panel shows it too;
- **Dismiss…** with a reason (required, up to 300 characters).

Marks and dismissals are lines in `submission.checked` at the project root,
committed under your account, one commit per mark, nothing else in it:

```
<item id>	checked|dismissed	<person>	<date>	<file:line message>	<reason>	[<project snapshot>, hidden text only]
```

The item id is a hash of what was flagged (the check, the file and the
line's text, or for a reference the key, the entry's hash and the class),
not its line number: adding lines above keeps the mark, editing the flagged
line voids it. **Reopen** removes the line. The file's columns and the item
ids are experimental: they may change until the maintainer declares the
panel stable, and a changed id shows the item as open again.

**Why a committed file and not server-side storage.** The marks are a
record of who decided what about the paper. In git that record is
attributable, travels with the paper to every clone and git host, and is
reviewed like any other change. A sidecar on the server would be invisible
to co-authors working from a clone. It is the same choice as
`references.verified`.

## What makes a mark or a sign-off count

A line counts only when the commit that last changed it (git blame, ignoring
whitespace and moves) carries a trailer the server wrote:

```
Aldine-Attested-by: <account id> <HMAC>
```

The HMAC is keyed with the server's own attestation key,
`META_DIR/attestation-secret` (created on first use, mode 0600) or
`ALDINE_ATTESTATION_SECRET`, and covers the account, the project, the file,
the line as written, and that commit's own tree and parent. The trailer
names the key by a short id. The key is not the PDF-link signing secret:
rotating that one leaves marks counting. Changing or losing the attestation
key makes every existing mark and sign-off stop counting, and the panel
says so ("attested with a key this server no longer has") instead of
blaming the person; mark again to re-attest. The ids of the keys the server
has used are kept in `META_DIR/attestation-keys`; only those count as an
old key, so a pulled commit naming some other key reads as not attested. If
the key file cannot be read, nothing counts, the panel says the server
cannot read its key, and marking is refused until it is fixed. Several app nodes must share
`META_DIR` or set `ALDINE_ATTESTATION_SECRET` to the same value. Only the
final paragraph of a commit message is read for trailers, at most eight. Only
three routes write it, and only for a signed-in person, never for an access
token, a guest, an MCP tool or a request without an account: **Checked by
hand** and **Dismiss** here, **Sign off for submission**, and the reference
check's **Verified by hand** (`references.verified` follows the same rule).
Every other commit message has such trailers removed, whoever supplies it:
the commit, revert, combine and autosave paths all strip it.

So these do not count, and the panel lists them as "not counted" with why: a
line an assistant wrote; a line you typed or committed yourself; a line a
revert brought back (a token reverting your **Reopen**, for example); a
trailer copied into another commit, a squash, a rebase or a pulled commit
(its tree or parent differ); a line edited after it was attested. The person
shown is the account the trailer names, by its current display name, not
the name written in the line. Without sign-in (`AUTH_ENABLED` off) there is
no account: marks are attested as the instance's one anonymous person and
shown as "Someone".

Combining unpushed commits after a host refused a push rewrites them, so
marks and sign-offs made in that range stop counting; make them again. The
reverse holds too: resetting a branch to an older commit (pulling an older
remote state, for example) brings back the marks attested in it, including
ones reopened since. A new branch always starts from a branch, never from a
commit hash, so this cannot be done through Aldine's own branch menu or API.

A flagged construct is one item over everything it hides, and its id covers
all of it, with no cap: a colour or size group to its closing brace (the end
of the file if it never closes), a `\textcolor` or `\scalebox` argument
(braced, or the one token TeX takes), a colour switch outside any group to
the end of the file. Two constructs of one kind on one line are one item
over both. The id also says which copy it is among identical ones.

**Hidden-text decisions are for the very last pass before submitting.** TeX
can bring text in from anywhere (a macro, a file read in, a changed
character code), and no scan follows all of it. So a dismissal or a "checked
by hand" on a hidden-text item also records a hash of the whole project: a
content hash of every file of any type and size, sorted by path, leaving out
only the two marks files, `submission.checked` and `references.verified`
(no token or assistant can write them). `DECISIONS.md` is in: TeX can read
it, and tokens and assistants may edit it. So signing off after dismissing
hidden-text items reopens those items; the sign-off row already records how
many items were open, and hidden-text decisions belong to the last pass
anyway. It
counts only while the project is byte-identical to when it was made. Any
change to any project file reopens every hidden-text decision, and the panel
groups those items under one "Check again" hint, each saying "The project
changed since this was dismissed; check it again". Putting every file back
as it was makes them count again. The snapshot is part of the attested line,
so the attestation covers it too. Reference-check and memory or results
items are not tied to the snapshot: they depend only on what they flag.

An access token cannot revert a commit that touched `submission.checked` or
`references.verified` (what the revert would change, renames included, is
checked after it is applied and before it is committed; at most 200
commits at once); a person
can, and the line a revert brings back does not count.

## Sign-off

A sign-off is a row of the decisions table in `DECISIONS.md` whose Decision
cell says "Checked for submission to <venue>", written by **Sign off for
submission** (Date, Decision, Why, By; the Why cell records how many items
were still open) and committed under your account with its attestation.
Writing the row yourself, or the words anywhere else in the file, does not
count; the panel lists such lines as not counted.

The panel shows the newest counting sign-off by commit time (not by where it
sits in the file), how many commits and files changed since it (the record
files left out), and the sign-off lines no older than it that do not count.
A newer attested sign-off whose row was deleted or changed since is listed
as no longer in DECISIONS.md, so removing the newest row cannot quietly make
an older one current. A row counts as still there only as a row of the
decisions table that blames to the commit that wrote it: the same text in a
code block, or pasted back by another commit, does not. Signing off needs no item to be closed: it records
what you decided.

**Limits of marks and sign-offs.** They are records, not proof. They show
that a signed-in person used the button on this server; they cannot show
that the person looked. An assistant running on your own machine with your
signed-in browser session, or anyone with your session, can press the same
buttons. With sign-in off (`AUTH_ENABLED` unset), anyone who reaches the
server's port attests as "Someone", and those marks keep counting after
sign-in is turned on; mark again after turning it on if that matters. Whoever runs the server holds the secret and can write a trailer
that verifies. A history rewritten on the server's own repository loses the
attestations it rewrites.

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
  sign-off. Read-only; tokens may read it, rate-limited
  (`RL_PRESUBMISSION_BURST`, default 20, one more every six seconds).
- `POST /api/projects/:id/presubmission/mark` `{ branch, id, action:
  checked|dismissed|reopen, reason }` — a signed-in person only; answers
  with the new view.
- `POST /api/projects/:id/presubmission/signoff` `{ branch, venue }` — a
  signed-in person only; answers with the new view.
