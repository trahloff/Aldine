# Move from Overleaf

One command moves a whole self-hosted Overleaf to Aldine: people, projects,
rights, files, history, comments and tracked changes. It is written for
Overleaf Community Edition. Server Pro stores its data in the same form as far
as its public code shows; it has not been tested against a Server Pro.

Bring Overleaf to its current version first. The importer reads the data of
version 6; older versions keep history and files in other places.

To move a single project, no administrator is needed: download the ZIP in
Overleaf and import it in Aldine.

- Overleaf is only read. The importer never connects to it. It reads a dump of
  the database and the data folder, both mounted read-only.
- A dry run says what would move, what cannot, how long it takes and how much
  disk it needs. It changes nothing.
- The move can be stopped, can crash, and can be repeated. A second run brings
  only what is new.
- At the end both sides are counted again and a report is written.

## Before you decide: the way back

The move itself can be undone at any time: Overleaf is unchanged, so start it
again. Keep its data folder and the dump until you are sure.

Work done in Aldine after the move is another matter. **Only the files go
back.** Overleaf Community Edition has no way to take in history, comments,
tracked changes or people's rights. One command writes every project as a ZIP
that Overleaf takes with **New project → Upload project**:

```sh
mkdir -p /srv/overleaf-back && chown 10001 /srv/overleaf-back
docker compose stop app
docker compose run --rm --no-deps -v /srv/overleaf-back:/out app \
  node dist/cli/overleaf-export.js --to /out
```

It changes nothing in Aldine. Stopping Aldine first makes sure that the last
seconds of typing are in the files; `docker compose start app` starts it again.

| In the folder | What it is |
|---|---|
| `changed/<owner>/` | Projects that somebody changed or made in Aldine. Each owner uploads theirs. They become new projects beside the old ones. |
| `unchanged/<owner>/` | Projects whose files are as they came. The old Overleaf still has them, with their history and comments. |
| `projects.csv` | For each project: whom to share it with again, and what to set by hand, such as the compiler or the main document. |
| `stays-behind.csv` | For each project: what does not go back. |
| `comments.csv` | All comments, suggestions and replies, with file, line, author and date, to read. |

What does not go back:

- the history made in Aldine, version labels, and branches other than main
- comments, replies, suggestions, tracked changes and decisions
- who may open a project, its links, tags, and whether it is archived
- projects in Aldine's trash. Restore them first if you need them
- the compiler and, if Overleaf guesses another one, the main document. One with
  an emoji in it cannot be the main document in Overleaf; the list says so
- the project's name, if the main document has a `\title`: Overleaf takes that
- files that Overleaf leaves out of every upload, such as `.bbl`, `.log`,
  `.docx` and most names that start with a dot
- a ZIP over 50 MB, or a project with more than 2,000 files, which Overleaf
  refuses. The list says so.

## 1. Try it first

You can take a dump while Overleaf runs, and try the whole move on a second
Aldine or with one person's projects. Edits of the last minutes may be missing
from such a dump, so take a new one for the real move.

```sh
mkdir -p /srv/overleaf-export
docker exec mongo mongodump --quiet --db sharelatex --archive > /srv/overleaf-export/mongo.archive
```

`mongo` is the name of the container in Overleaf's own compose file. With the
Overleaf Toolkit, `bin/docker-compose exec -T mongo mongodump …` does the same.
A dump made with `--gzip`, and a dump folder made with `--out`, work as well.

The importer also needs Overleaf's data folder, the one that Overleaf mounts at
`/var/lib/overleaf`. It is `~/sharelatex_data` in the example compose file and
`data/overleaf` in the Toolkit. If it is on another server, copy it
(`rsync -a`). It needs `data/history`; `data/compiles` and `data/output` are
not used.

## 2. The dry run

In the folder with Aldine's `docker-compose.yml`, with the version of Aldine
that has the importer:

```sh
mkdir -p /srv/overleaf-report && chown 10001 /srv/overleaf-report
docker compose run --rm --no-deps \
  -v /srv/overleaf-export/mongo.archive:/overleaf/mongo.archive:ro \
  -v ~/sharelatex_data:/overleaf/overleaf:ro \
  -v /srv/overleaf-report:/report \
  app node dist/cli/overleaf-import.js plan --from /overleaf --report /report
```

If you build Aldine from its repository, write `docker compose
--project-directory . -f deploy/docker-compose.full.yml` in place of `docker
compose` in every command of this guide, with the other `-f` and `--profile`
options you use.

It reads every project and its whole history, writes up to 30 projects to a
temporary folder to measure time and disk, and removes them again. `--report`
is optional and writes the full report. The importer runs as uid 10001, so that
user has to be able to write there.

In a test, 10,044 projects with 382,602 versions took two hours on a busy server
and at most 0.9 GB of memory. A project that did not change since an earlier run
is only compared, in about a third of the time. With many projects, do the move
once some days before, tell nobody the address yet, and do it again when
Overleaf is closed.

If the importer cannot read the files, let uid 10001 read them, or mount a copy.

## 3. The move

Decide first how people sign in, because new accounts are made for that:

| `--sign-in` | New accounts |
|---|---|
| `sso` | Open at the first sign-in with your OpenID Connect provider, when it sends the same address. The default when `OIDC_ISSUER` is set ([OIDC.md](OIDC.md)). |
| `google`, `github` | The same with these providers. |
| `password` | Have no password. **Forgot password** sends a link to the address, and the person sets one. The default otherwise. It needs an email transport, or you pass the links on yourself from the admin page. |

1. Tell people when Overleaf closes.
2. Stop Overleaf, not its database: `docker stop -t 600 sharelatex`. It writes
   everything it still holds in memory to the database when it is stopped
   this way. Do not kill it.
3. Take the dump again, as above.
4. Back up Aldine ([deploy/README.md](../deploy/README.md#4-backups-systemd-timer)).
5. Run the move. It is the same command as the dry run, with `move`:

```sh
docker compose run --rm --no-deps \
  -v /srv/overleaf-export/mongo.archive:/overleaf/mongo.archive:ro \
  -v ~/sharelatex_data:/overleaf/overleaf:ro \
  app node dist/cli/overleaf-import.js move --from /overleaf
```

Aldine may keep running, except with `ALDINE_DATASTORE=json`. Accounts have to
be on (`AUTH_ENABLED=1`). Each project appears for its people once it is
complete. No email is sent to anybody.

To begin small, add `--owner ada@uni.example` or `--project <Overleaf id>`.
Only the people of these projects get accounts.

If the run stops, run the same command again. It goes on with the next project.

Exit codes: `0` all moved and both sides agree, `1` it did not run, `3` look at
the report, `4` it stopped early.

## 4. The report

The report is in Aldine's secrets volume, because it holds names and share
links. Copy it out:

```sh
docker compose cp app:/secrets/overleaf-import ./overleaf-import
```

`<id>/reports/<time>/` has `report.html` to read, print or file, the same in
`report.json`, and three lists: `people.csv`, `projects.csv` and `links.csv`.
`<id>/kept/` has one file for each project that had something Aldine has no
place for.

`compare` in place of `move` counts both sides again at any time.

## A later run

A project that did not change in Overleaf is left alone. For one that did:

- Nobody has opened it in Aldine: its new versions, files, comments and rights
  come over.
- Somebody has opened or changed it: main stays as it is. Overleaf's new
  versions go to a branch called `overleaf-<date>`, which you can merge. With
  `--app-stopped`, a project that was opened but not changed gets them in main.
  Stop Aldine first: an open editor would write its older text over them.
- A project, comment, tag or right that somebody deleted or changed in Aldine
  stays that way.

## What comes over

| In Overleaf | In Aldine |
|---|---|
| Account | The account with the same address, if that address is confirmed. Otherwise a new one. A suspended account is disabled. |
| Owner, editor, reviewer, viewer | Owner, can edit, can review, can view. |
| Link sharing | A new link with the same right. Who came in by the old link is in by the new one. |
| Open invitation | An open invitation with the same end date. |
| Archived, trashed | Archived, for the same people. A trashed project also gets the tag “Overleaf trash”. It is not put in Aldine's trash, which is emptied after 30 days and for everybody. Somebody who came in by a link has it on their normal list. |
| Tag | Tag, for the same person. |
| Files and folders | The same, byte for byte. |
| Main document, compiler | The same. LaTeX with DVI becomes pdfLaTeX. |
| History | Git commits with author and time. |
| Version label | Version label. Git allows no spaces in one, so “Sent to journal” is called `Sent-to-journal`. |
| Comment | Comment in the same place, with replies, authors, times and whether it is resolved. |
| Tracked change | Tracked change, with **Keep** and **Undo**. See below. |

### History

Overleaf stores a version every few keystrokes. Aldine makes one commit of the
versions by the same people that follow each other without a pause of five
minutes, and of at most one hour. A labelled version always ends a commit. The
message says which files changed, and its last lines name the Overleaf versions
in it. Text that was marked as deleted by a tracked change is left out of each
version, as Overleaf leaves it out of the PDF. Versions that changed no file
are part of the next commit, with their authors.

If a part of Overleaf's history is damaged, the rest comes over and the report
names the gap.

### Tracked changes

The text comes over as Overleaf typesets it: with what was inserted and
without what was deleted. Each open tracked change stands in **Comments** under
the name of the person who made it, with two buttons for people who can edit:

- **Keep** settles it and leaves the text as it is. In Overleaf this is Accept.
- **Undo** takes an insertion out again, or puts a deletion back. In Overleaf
  this is Reject.

What was inserted has a green line in the text. Where something was deleted,
the word beside it carries the mark, and **Visual** shows the deleted text
struck through. If somebody has changed the text of a tracked change since,
**Undo** changes nothing and says so. New typing in Aldine is not tracked:
people propose a change with a suggestion on a comment.

### Passwords

Passwords do not come over. Overleaf stores bcrypt hashes and Aldine scrypt
hashes. Taking the old ones would mean a second kind of hash, with the strength
Overleaf was set to years ago, in Aldine for as long as somebody does not sign
in. The importer does not read them. They stay in the dump, so treat the dump
like a password file and delete it when you no longer need it.

### Accounts somebody else opened

If someone signed up in Aldine with an address and never confirmed it, that
account does not get the projects of the person with that address in Overleaf.
The report names it. Confirm or delete the account, then run the move again.

### What does not come over

Project chat, project descriptions, the place a linked file came from, and who
resolved a comment and when are written to the project's file under `kept`.
Tags' colours, spelling settings, the TeX Live version of a project,
templates, connections to other services, administrator rights
(`ADMIN_EMAILS` sets them in Aldine) and deleted projects are left behind. The
report says so too.

## Safety

Names, paths and contents come from Overleaf's users and are not trusted. A
path that would leave its project, or that git or the typesetter would
misread, is changed and listed. Each file's content is checked against its hash.
The move stops while 1000 MB are left on the disk (`--keep-free`).

Files in cloud storage (Overleaf's S3 settings) are not read. Copy the buckets
to a folder with the layout of `data/history` first. This has not been tested.
