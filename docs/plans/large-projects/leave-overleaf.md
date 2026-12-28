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

## Measured in December 2026

On a machine with 4 cores and 15 GB, with made-up projects unless it says
otherwise:

- 10,000 projects with 1,049,107 versions and 3.8 GB of pictures: 28 minutes,
  at most 242 MB of memory, 11.2 GB of disk, no growth of the time per project.
  Counted by a program that shares no code with the importer, without an error.
  Killed at a random moment and continued, the result was the same down to the
  commit hashes.
- Overleaf 6.2 replayed 1,059 versions of such projects itself: all equal to
  Aldine's commits.
- 207 real or realistic documents, 4,256 pages, typeset on both sides with
  Aldine's TeX Live: 202 the same on every page. The other five, and what
  this does not show, are in [OVERLEAF_MOVE.md](../../OVERLEAF_MOVE.md#the-pdf).

What did not work at first, and is worth a test in later work:

- PostgreSQL refuses half a surrogate pair in `jsonb`. The context of a comment
  could end in the middle of an emoji, and the project then did not move.
  SQLite takes it, so a test on SQLite alone does not show it.
- Estimating disk from one ratio for text and pictures, and time from the mean
  of a sample: one project with 5,000 versions doubled the answer.

Not measured: a real Server Pro, a real university's server, 10,000 projects on
PostgreSQL, a full disk.

## Also needed for a university

- SAML and LDAP sign-in: built, see [Sign-on](#sign-on). A university's own
  servers have not been tried.
- Load: [SCALING.md](../../SCALING.md) supports one app server.
- A security and data-protection file for reviewers. `.github/SECURITY.md`
  still says "pre-1.0".
- overleaf.com offers no full export; a route for it is not part of this.

## Sign-on

Server Pro signs people in with LDAP or SAML 2.0, so a university cannot
switch without them. Aldine has both beside OpenID Connect
([LDAP.md](../../LDAP.md), [SAML.md](../../SAML.md)), with a table from each
Overleaf setting to Aldine's. An account the importer makes for one of them
waits for its person: the first sign-in with its address gets it.

Libraries: `ldapts` for LDAP and `@node-saml/node-saml` for SAML, both optional
and loaded only when configured. Signature checks stay with node-saml, which
Server Pro uses too. Aldine adds what it leaves out: one fixed shape for the
message, recipient and destination, one use, the same browser. ldapjs is no
longer maintained; samlify had two ways round its signature check in 2025
and 2026.

What did not work, or is not there:

- Keycloak's default key encryption (`xmlenc11#rsa-oaep`) cannot be read by the
  library. The log says what to choose instead.
- Sign-in and sign-out that begin at the identity provider, a request with
  HTTP-POST, and the metadata of a whole federation.
- Two directories or two SAML identity providers on one server.
- The time an answer takes can tell an unknown LDAP name from a wrong password.

Tested in containers, with invented people:

- OpenLDAP 2.5 and Keycloak 26.4, in the end-to-end suite
  (`npm run test:e2e:signon`).
- By hand: Samba 4 as an Active Directory domain controller (service account,
  binding as the person, expired and disabled accounts, nested groups). With
  a lock-out after 8, 40 wrong passwords from 40 addresses in three spellings
  of one name put 4 through to the directory, and the account stayed open.
- By hand: Shibboleth IdP 5.3 (encrypted assertions, `pairwise-id` through the
  filter it ships, sign-out at the identity provider and back).
- 85 forged, wrapped, replayed, expired and foreign SAML answers, all refused
  (`apps/server/test/saml-attacks.test.mjs`).

Not tested: a real university's directory or identity provider, Microsoft's
Active Directory and ADFS, Entra ID, DFN-AAI itself.
