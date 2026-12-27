# Move a whole Overleaf server to Aldine

**Status:** being built since 27 December 2026. Issue: [#637](https://github.com/trahloff/Aldine/issues/637). Please
comment there before starting on the same thing.

## Goal

Move a self-hosted Overleaf with 10,000 projects within 12 hours: people,
access, files, history, comments and tracked changes. Nothing lost silently,
every project's PDF compared, and a tested way back. Overleaf's
[own export](https://docs.overleaf.com/on-premises/maintenance/data-and-backups/exporting-projects)
leaves out history, comments, tracked changes, collaborators and settings.

## First version

A command an administrator runs beside the shipped images:

- a dry run that changes nothing and says what would move, what cannot and how
  long it takes;
- the move, which can be stopped, continued and run again, and never writes to
  Overleaf;
- a comparison of both sides at the end.

Community Edition comes first. Server Pro's own code is not public, so its
comments and tracked changes are built from the parts of Overleaf that are
open and need a check on a real Server Pro.

## How it is measured

An importer and a comparer made independently of each other: every person,
right, file, version, comment and tracked change is counted and compared on
both sides, and each project's PDF before and after. A second server with 200
odd projects is kept away from the people building it. A rehearsal by a
university's own IT, on a copy of their server, has to follow.

## Known so far

- A real Overleaf Community Edition runs in the test setup. A first importer
  has moved a few of its projects, and 1,501 made-up ones with 415,000 versions
  in under three minutes. Neither says much about real servers yet.
- It reads a `mongodump` and the data folder, so no database driver and no
  connection to a running Overleaf are needed.
- Overleaf's history text still contains words deleted under track changes;
  they have to be filtered out.
- Aldine has suggestions, but no record of every keystroke. What it has no
  place for is listed per project and kept in a file.
- Passwords are not carried over.

## Also needed for a university

- SAML and LDAP sign-in; Aldine has OpenID Connect ([OIDC.md](../../OIDC.md)).
- Load: [SCALING.md](../../SCALING.md) supports one app server.
- A security and data-protection file for reviewers. `.github/SECURITY.md`
  still says "pre-1.0".
- overleaf.com offers no full export; a route for it is not part of this.
