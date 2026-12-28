# Move from Overleaf

One command moves a whole self-hosted Overleaf to Aldine: people, projects,
rights, files, history, comments and tracked changes. It is written for
Overleaf Community Edition. Server Pro stores its data in the same form as far
as its public code and documentation show, and data made in that form moves; it
has not been tested against a real Server Pro. The Community Editions 3.5.13,
4.2.9, 5.0.7, 5.5.8 and 6.4 were each run, written in, moved and compared.

It reads the data of Overleaf 3.5 and later. Nobody has to upgrade Overleaf
first. From older versions the files, comments and rights come over, but not
the history; see [Older versions of Overleaf](#older-versions-of-overleaf).

To move a single project, no administrator is needed: download the ZIP in
Overleaf and import it in Aldine.

- Overleaf is only read. The importer never connects to it. It reads a dump of
  the database and the data folder, both mounted read-only.
- A dry run says what would move, what cannot, how long it takes and how much
  disk it needs. It changes nothing.
- The move can be stopped, can crash, and can be repeated. A second run brings
  only what is new.
- At the end both sides are counted again and a report is written.

## Before you decide: what does not come over

- **Passwords.** Everybody signs in with your sign-on, or sets a new password
  by a link. See [Passwords](#passwords).
- **Links to Overleaf.** Its addresses and share links do not lead to Aldine.
  A list has the new link for each old one.
- **Project chat, project descriptions, the place a linked file came from, and
  who resolved a comment and when.** They are written to a file for each
  project, beside the report.
- **Colours of tags, spelling settings and personal dictionaries, the TeX Live
  version of a project.**
- **Published templates, groups, and access tokens for Git.** The project behind
  a template does come over.
- **What a `latexmkrc` does.** The file comes over, but it is a program, and
  Aldine runs none that a project brings. The dry run and the report name these
  projects. See [Projects with a latexmkrc](#projects-with-a-latexmkrc).
- **Connections** to GitHub, Dropbox, Mendeley or Zotero. Each person connects
  those again.
- **Administrator rights.** Aldine takes them from `ALDINE_ADMIN_EMAILS`.
- **Projects and accounts deleted in Overleaf.**

The dry run and the report say so too.

## Before you decide: the way back

Overleaf stays as it was. If you decide against Aldine, start it again. Keep
its data folder and the dump until you are sure.

To take what was moved out of Aldine again, restore
[the backup of Aldine that you make before the move](#a-backup-before-the-move).
Everything that anybody did in Aldine after that backup is then lost.

After the move, do not go back to an older version of Aldine without that
backup. A version from before this importer shows an imported tracked change as
an ordinary suggestion, and **Accept** there would undo the change.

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

Each run makes a folder of its own there, `overleaf-back-<time>`.

| In that folder | What it is |
|---|---|
| `changed/<owner>/` | Projects that somebody changed or made in Aldine. Each owner uploads theirs. They become new projects beside the old ones. |
| `unchanged/<owner>/` | Projects whose files are as they came. The old Overleaf still has them, with their history and comments. |
| `projects.csv` | For each project: whom to share it with again, and what to set by hand, such as the compiler or the main document. |
| `stays-behind.csv` | For each project: what does not go back. |
| `comments.csv` | All comments, suggestions and replies, with file, line, author and date, to read. |

Overleaf takes 20 uploads a minute from one person, then says “Rate limit
reached”. Wait a minute and go on.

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

## 1. Set up Aldine

People have to be able to sign in to the accounts that are made for them.
That needs one of these, and it has to be there before the move:

- **Sign-on** with your university's or company's account: OpenID Connect
  ([OIDC.md](OIDC.md)), SAML ([SAML.md](SAML.md)) or LDAP ([LDAP.md](LDAP.md)).
  The last two take the settings your Overleaf has. People then need no new
  password.
- **Email**, so that **Forgot password** can send a link.
- An **administrator**, who makes such a link for each person on the
  administration page and passes it on. This works for a few people.

With `deploy/docker-compose.full.yml` the settings go into `.env`. The small
`docker-compose.yml` hands only the first two of these to Aldine. Put a file
`docker-compose.override.yml` beside it, which `docker compose` reads by itself,
with the lines you need:

```yaml
services:
  app:
    environment:
      AUTH_ENABLED: "1"
      ALDINE_PUBLIC_URL: https://aldine.uni.example
      ALDINE_ADMIN_EMAILS: you@uni.example
      # sign-on
      OIDC_ISSUER: https://sso.uni.example/realms/uni
      OIDC_CLIENT_ID: aldine
      OIDC_CLIENT_SECRET: "…"
      # or email
      SMTP_HOST: smtp.uni.example
      SMTP_FROM: Aldine <aldine@uni.example>
```

Then run `docker compose up -d` and sign in once yourself. All settings are in
[deploy/README.md](../deploy/README.md). The dry run says when nobody could
sign in, or when `ALDINE_PUBLIC_URL` is missing, which the new share links need.

## 2. Try it first

You can take a dump while Overleaf runs, and try the whole move on a second
Aldine or with one person's projects. Edits of the last minutes may be missing
from such a dump, so take a new one for the real move.

```sh
mkdir -m 700 -p /srv/overleaf-export && chown 10001 /srv/overleaf-export
docker exec mongo mongodump --quiet --db sharelatex --archive > /srv/overleaf-export/mongo.archive
```

The dump holds everybody's password hash. The folder above is closed to other
users of the server; 10001 is the user the importer runs as.

`mongo` is the name of the container in Overleaf's own compose file. With the
Overleaf Toolkit, `bin/docker-compose exec -T mongo mongodump …` does the same.
A dump made with `--gzip`, and a dump folder made with `--out`, work as well.

The importer also needs Overleaf's data folder, the one that Overleaf mounts at
`/var/lib/overleaf`. It is `~/sharelatex_data` in the example compose file and
`data/overleaf` in the Toolkit. If it is on another server, copy it
(`rsync -a`). It needs `data/history`; `data/compiles` and `data/output` are
not used. A copy has to be complete: what is missing in it is missing in
Aldine, until you complete it and run the move again.

### Overleaf with S3 or another cloud storage

If Overleaf keeps history and files in buckets, copy each bucket into the data
folder first, with the tool of your storage. The keys in a bucket are the paths
in the folder. This was tested with a local S3 server, not with a cloud
provider.

| The bucket named in | goes to |
|---|---|
| `OVERLEAF_HISTORY_CHUNKS_BUCKET` | `data/history/overleaf-chunks` |
| `OVERLEAF_HISTORY_PROJECT_BLOBS_BUCKET` | `data/history/overleaf-project-blobs` |
| `OVERLEAF_HISTORY_BLOBS_BUCKET` | `data/history/overleaf-global-blobs` |
| `OVERLEAF_FILESTORE_USER_FILES_BUCKET_NAME`, before version 6 | `data/user_files` |

Before Overleaf 5 these names begin with `SHARELATEX_`. Do not use
`--history-lost` in place of the copy: it leaves the history behind.

### Older versions of Overleaf

Before version 3.5, Overleaf kept the history in another form, which the
importer does not read. A later Overleaf still has it for each project whose
history was never migrated. The dry run and the report name these projects.
Their files, comments and rights come over, their older versions do not. Keep
that Overleaf until you have them, or do not need them.

To bring them, let Overleaf convert its own history.

1. Upgrade the server itself to 3.5.13, with its database, Redis and data
   folder, one main version after the other, as its release notes ask. Older
   versions keep the newest edits in Redis: a new server with only the database
   dump in it has lost them. Make a backup of all three before.
2. Run Overleaf's
   [history migration](https://github.com/overleaf/overleaf/wiki/Full-Project-History-Migration)
   until it says `Projects failed: 0`.
3. Take the dump and the data folder from this Overleaf. If you moved before,
   run the move again: each such project gets its whole history. One that
   somebody has worked on in Aldine gets it on a branch.

## 3. The dry run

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

If the importer may not read Overleaf's folder, allow it for this one user:
`setfacl -R -m u:10001:rX ~/sharelatex_data`. That does not open it to
everybody, and Overleaf keeps its rights.

**Read the list “Is it the same person?”** An account in Aldine gets the
projects and comments of whoever has its address in Overleaf. In Overleaf
Community Edition anybody can enter any free address in their account settings,
also yours. So the dry run and the report name each account that was in Aldine
and has another name in Overleaf. If it is somebody else, correct the address
in Overleaf before the move.

## 4. The move

Decide first how people sign in, because new accounts are made for that:

| `--sign-in` | New accounts |
|---|---|
| `sso` | Open at the first sign-in with your OpenID Connect provider, when it sends the same address. The default when `OIDC_ISSUER` is set ([OIDC.md](OIDC.md)). |
| `saml` | The same with your SAML identity provider ([SAML.md](SAML.md)). The default when that is what is set up. |
| `ldap` | Open at the first sign-in with the person's directory password, when their entry has the same address ([LDAP.md](LDAP.md)). The default when that is what is set up. |
| `google`, `github` | The same with these providers. |
| `password` | Have no password. **Forgot password** sends a link to the address, and the person sets one. The default otherwise. Without email, an administrator makes the links on the administration page. |

An account belongs to one sign-on. If Aldine has several, say which.

The address is what connects a person's Overleaf account to their sign-on, also
where Overleaf used LDAP or SAML. If the sign-on sends another address, correct
it in Overleaf before the move.

1. Tell people when Overleaf closes.
2. Stop Overleaf, not its database: `docker stop -t 600 sharelatex`. It writes
   everything it still holds in memory to the database when it is stopped
   this way. Do not kill it.
3. Take the dump again, as above.
4. Make [a backup of Aldine](#a-backup-before-the-move). It is the only way to
   take the move out of Aldine again.
5. Open `tmux` or `screen`, so that the run does not end with your connection.
   With thousands of projects it takes hours.
6. Run the move. It is the same command as the dry run, with `move`:

```sh
docker compose run --rm --no-deps \
  -v /srv/overleaf-export/mongo.archive:/overleaf/mongo.archive:ro \
  -v ~/sharelatex_data:/overleaf/overleaf:ro \
  app node dist/cli/overleaf-import.js move --from /overleaf
```

7. Read the report, below. Then tell people the new address.
8. Leave Overleaf stopped. Whoever still wrote there would write into the old
   copy. To keep Overleaf from starting with the server, run `docker update --restart=no
   sharelatex`.

Aldine may keep running, except with `ALDINE_DATASTORE=json`. Accounts have to
be on (`AUTH_ENABLED=1`). Each project appears for its people once it is
complete. No email is sent to anybody.

To begin small, add `--owner ada@uni.example` or `--project <Overleaf id>`.
Only the people of these projects get accounts. `--without <Overleaf id>` leaves
one project out.

If the run stops, run the same command again. It goes on with the next project.
Press Ctrl-C to stop after the project at hand, and once more to stop at once.

Exit codes: `0` all moved and both sides agree, `1` it did not run, `3` look at
the report, `4` it stopped early.

### A backup before the move

If you have the repository and its backups
([deploy/README.md](../deploy/README.md#4-backups-systemd-timer)), use those.
With Postgres they are the only way, because the database is not in the folders
below. With only a `docker-compose.yml`, run this beside it. Aldine is stopped
while the backup is made:

```sh
mkdir -m 700 -p /srv/aldine-backup
docker compose stop
docker compose run --rm --no-deps -v /srv/aldine-backup:/backup --entrypoint sh app \
  -c 'umask 077 && tar czf /backup/before-overleaf.tar.gz -C / data secrets'
docker compose start
```

The file holds everybody's projects and secrets. To go back to it, which
deletes everything done in Aldine since:

```sh
docker compose stop
docker compose run --rm --no-deps -v /srv/aldine-backup:/backup:ro --entrypoint sh app \
  -c 'tar tzf /backup/before-overleaf.tar.gz >/dev/null && find /data /secrets -mindepth 1 -delete && tar xzf /backup/before-overleaf.tar.gz -C /'
docker compose start
```

## 5. The report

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

Run the same command as often as you like. A project that did not change in
Overleaf is left alone. For one that did:

- Nobody has opened it in Aldine: its new versions, files, comments and rights
  come over.
- Somebody has opened or changed it: main stays as it is. Overleaf's new
  versions go to a branch called `overleaf-<date>`, which you can merge. With
  `--app-stopped`, a project that was opened but not changed gets them in main.
  Stop Aldine first: an open editor would write its older text over them.
- A project, comment, tag or right that somebody deleted or changed in Aldine
  stays that way.

If something could not be read at the first run, complete the data folder and
run the move again: such a project is looked at anew each time.

People follow Overleaf too. Who lost access to a project there loses it here. An
account that the move made is disabled when Overleaf has deleted or suspended
that person since; the report names it. When Overleaf takes that back, or the
person signs up there again with the same address, the account here stays
disabled until an administrator enables it; the report names it too. A project
deleted in Overleaf since stays in Aldine, and the report names it.

## What comes over

| In Overleaf | In Aldine |
|---|---|
| Account | The account with the same address, if that address is confirmed in Aldine. Otherwise a new one. A suspended account is disabled. Of two with the same address, only the older one gets an account; the report names the other. |
| Owner, editor, reviewer, viewer | Owner, can edit, can review, can view. |
| Link sharing | A new link with the same right. Who came in by the old link is in by the new one. |
| Open invitation | An open invitation with the same end date. |
| Archived, trashed | Archived, for the same people. A trashed project also gets the tag “Overleaf trash”. It is not put in Aldine's trash, which is emptied after 30 days and for everybody. Somebody who came in by a link has it on their normal list. |
| Tag | Tag, for the same person. |
| Files and folders | The same, byte for byte. |
| Main document, compiler | The same. LaTeX with DVI becomes pdfLaTeX. |
| History | Git commits with author and time. |
| Version label | Version label. Git allows no spaces in one, so “Sent to journal” is called `Sent-to-journal`. One called “main” becomes `version-main`: that name is taken. |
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

If a part of Overleaf's history is damaged or missing, the rest comes over and
the report names the gap. If no file of the history is in the data folder, the
move does not begin. With `--history-lost` it brings the current files alone;
use that only when the history is lost for good, and not when it is in
[another storage](#overleaf-with-s3-or-another-cloud-storage).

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

### The PDF

Documents under free licences and theses made for the test were put into an
Overleaf 6.4 and moved. Then both sides were typeset with the TeX Live of
Aldine, and compared page by page:

| | Documents | Pages | The same on every page, in text and picture | Not the same |
|---|---|---|---|---|
| Small and medium | 187 | 946 | 184 | 1 differs each time it is typeset, 1 typesets on neither side, 1 had no main document in Overleaf |
| Large: 57 to 589 pages, with parts, own fonts, Biber, index | 20 | 3,310 | 18 | 1 prints the time of typesetting, 1 needs its `latexmkrc` |

The files were the same byte for byte in all 207, and so were the compiler and
each main document that was set in Overleaf, also where it is not the one
Overleaf would guess.

This does not say that a PDF from Aldine is the same as the one Overleaf made.
Aldine has one TeX Live for all projects. A project that was set to another year
there gets the packages of this one, and may look different. The documents
were also chosen because Aldine's TeX Live can typeset them: one that needs
other packages or fonts can fail.

### Projects with a latexmkrc

What such a file did in Overleaf has to be written in the document:

| The `latexmkrc` was there for | In Aldine |
|---|---|
| A glossary | `\makenoidxglossaries` in place of `\makeglossaries`, and `\printnoidxglossary` in place of `\printglossary`. The option `automake` does not help. |
| Styles or pictures in a subfolder (`TEXINPUTS`) | The folder in the name, as in `\usepackage{styles/thesis}`. For pictures, `\graphicspath`. |
| A list of symbols with `nomencl` | Not possible. A glossary can take its place. |
| The compiler | The project's own setting. |

A glossary that is missing is not an error: the PDF is made without it. An index
with `\makeindex` and a bibliography with BibTeX or Biber need no `latexmkrc`.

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

## Safety

Names, paths and contents come from Overleaf's users and are not trusted. A
path that would leave its project, or that git or the typesetter would
misread, is changed and listed. Each file's content is checked against its hash.
The move stops while 1000 MB are left on the disk (`--keep-free`).
