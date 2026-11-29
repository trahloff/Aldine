# Reference check

**Check references** in the Cite panel (or in the command palette) compares
each cited entry of your bibliography with the public scholarly indexes and
lists only the entries that do not match a real record. With each one it
shows the record it found, how it found it, and who added the entry. It uses
no language model and no paid service.

It checks that a reference exists and that its fields match the record. It
does not check that the cited work supports the sentence that cites it. That
is still the authors' job.

## What it checks

**Which files.** The `.bib` files the document loads (`\addbibresource`,
`\bibliography`, from any `.tex` on the branch open in the editor), in the
order it loads them. Other `.bib` files in the project, such as a full
Zotero export, are listed as "Not loaded, not checked". A file the document
names but the project does not have is listed too.

**Which entries.** Entries the document cites, with `\cite`, `\citep`,
`\citet`, `\parencite`, `\textcite`, `\autocite`, `\footcite` and the other
natbib and biblatex citation commands: starred, with optional arguments,
several keys per command, and the multicite forms (`\cites[..]{a}[..]{b}`),
plus `\nocite{key}`. With `\nocite{*}` every entry counts as cited.
Commented-out citations are ignored. Uncited entries are listed, but never
looked up.

**Parsing.** BibTeX and biblatex: `@string` macros and `#`, quoted and
braced values, `year` or `date`, `journal` or `journaltitle`, and fields
inherited through `crossref` and `xdata`. An entry that cannot be read is
reported with its file and line under "Cannot read". A citation of it is not
also reported as a missing key.

### Lookups, in this order

1. **DOI** (the `doi` field, or a `doi.org` URL): Crossref's REST API
   (structured JSON), then OpenAlex, which also has DataCite DOIs.
2. **arXiv id**, new style (`2401.01234`) or old style (`hep-th/9901001`),
   from `eprint`, a URL, or "arXiv:…" in `journal` or `note`: the arXiv API.
3. **No identifier:** a title search on Crossref (title and first author),
   then OpenAlex, then DBLP for computer science (conference papers, and
   venues that name a conference, proceedings, ACM, IEEE, LNCS and the like).

The first record found is compared with the entry. Semantic Scholar is not
used in this version, because its unauthenticated shared limit is low.

### Comparison

The rules are deterministic:

- **Title.** Both titles are normalised: TeX markup and braces removed,
  accents folded (`{\"U}ber` and `Über` both become `uber`), lowercase,
  punctuation dropped. They match when their character-bigram (Dice)
  similarity is at least 0.9; a subtitle that one side leaves out is
  forgiven. A title search hit is accepted as the entry's record from 0.8.
- **First author.** The family name of the entry's first author (or editor)
  against the record's first author. Particles and compound names are
  forgiven (`van der Berg` and `Berg`).
- **Year.** Equal to any year the record gives (issued, print, online),
  within ±1 when either side is a preprint.
- **Venue.** Only when both have one, and not for arXiv records. Equal, one
  inside the other, one abbreviating the other (`Phys. Rev. Lett.` and
  `Physical Review Letters`), or similar.
- **Non-English or translated titles** (a `langid` or `language` other than
  English, an `origtitle`, or a title that is mostly not Latin script) are
  checked by identifier only: the title is not compared, and without an
  identifier the entry cannot be checked.

### Results

Flagged, one entry each:

| Class | Meaning |
|---|---|
| not found | No index has the DOI, the arXiv id or the title. A DOI no index has is "not found" even when the entry's arXiv id resolves. |
| title mismatch | The identifier leads to a record with another title. |
| author mismatch | The record's first author is someone else. |
| retracted | Crossref (or OpenAlex) marks the work as retracted. |
| year or venue differs | Title and author match, the year or venue does not. |

Counted, not listed: **ok**; **cannot be checked** (`@misc`, `@online`,
`@techreport`, `@report`, `@standard`, `@manual`, `@unpublished` and similar
without a DOI or arXiv id, entries with neither title nor identifier, and
conference papers without a DOI that no index has); **not checked** (a lookup
failed, or the run reached its lookup budget).

Local checks, which need no network: cited keys with no entry, duplicate
entries (the same key twice, the same DOI, or near-identical titles), and
entries nobody cites (not reported with `\nocite{*}`).

**Who added it** comes from `git blame` of the entry's first line: the
person, or "Assistant (for Ada)" for a commit an assistant made on Ada's
access.

The result is stored per branch (in `META_DIR/refcheck/`), so the panel and
the `check_references` MCP tool show the last run with the time it ran.

## What it sends, and where

Before the first run in a project the panel asks once: "This sends N titles
and DOIs to Crossref, OpenAlex and DBLP, and arXiv ids to arXiv. Run?",
with **Don't check this project** beside it. A whole bibliography can reveal
what a paper is about, so this is a per-project decision.

- **Crossref** gets DOIs and, for entries without one, the title with the
  first author's surname. It gets the instance's contact address when the
  administrator set `ALDINE_CROSSREF_MAILTO` (the polite pool); otherwise
  nothing identifies the instance.
- **OpenAlex** gets DOIs Crossref did not have, and titles.
- **DBLP** gets titles of computer-science entries no other index found.
- **arXiv** gets arXiv ids.

Nothing else leaves the server: no abstract, no text of the paper, no name
of the project or of its people. Only entries the document cites are sent.
Answers are cached on the server for a week
(`ALDINE_REFERENCE_CHECK_CACHE_HOURS`), so a second run asks again only for
what changed.

Requests go one at a time per index, with a pause between them. A 429 or
503 answer is retried after the time the index names, or after 1, 2 and 4
seconds; after that the index is left alone for the rest of the run. An
index that cannot be reached is tried once. When neither Crossref nor
OpenAlex answers, the run stops looking up and says so in one line; the
local checks still run.

**Switches.**

- `ALDINE_REFERENCE_CHECK=off` turns lookups off for the whole instance:
  the check runs only the local checks and says so. The default is `on`.
- **Don't check this project** turns them off for one project, and
  **Allow lookups** turns them back on. Any editor of the project can do
  either.
- Only a person signed in to Aldine can run a check. The `check_references`
  MCP tool and access tokens read the last stored result and cannot start
  a run, so an assistant can never send the bibliography anywhere.

## Fixing a flagged entry

- **Replace with the matched record** adds a review suggestion on the whole
  entry: the record's title, authors, year or venue where they differ, and
  its DOI or arXiv id where the entry lacks them, under the same key and the
  entry's own field names. The rest of the entry is kept as written. The
  `.bib` changes only when someone accepts the suggestion.
- **Verified by hand** is for an entry you checked yourself (a book chapter
  no index has, a local report). It writes one line to `references.verified`
  at the project root: the key, a hash of the entry's fields, your name and
  the date. That line is committed under your name, and the `.bib` is not
  touched, so a Zotero or Better BibTeX export that rewrites the `.bib` keeps
  the mark.

A mark counts only while:

- the commit that last wrote its line was made by a person, not by an
  assistant (a line an assistant writes is ignored);
- the line is committed;
- the entry's hash still matches. Editing the entry voids the mark.

**Limits of "verified by hand".** A mark is a record, not proof. An
assistant running on someone's own machine (Claude Code with a local
checkout, for example) commits under that person's name, so its line looks
like theirs. A self-hosted history can also be rewritten by whoever controls
the repository.

## What it does not check

- That a cited work says what the citing sentence claims.
- Book chapters, theses, reports, standards, web pages and software without
  an identifier, beyond counting them as "cannot be checked".
- Page numbers, volume and issue.
- Entries the document does not cite.
