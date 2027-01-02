# What 1.0 promises

People keep their papers in Aldine. This page says what a 1.x release will
not break, what an upgrade will need from you (nothing beyond pulling the
new images), and what the promise leaves out. It is written for the person
who runs the instance.

Aldine 1.0 came out on 25 October 2026, and the promise holds from that
release on. Before 1.0, a minor release could change behaviour or the on-disk
layout (see the [CHANGELOG](../CHANGELOG.md)). The last section says which
check backs each part of the promise.

## Versions

From 1.0, versions follow [SemVer](https://semver.org/) for everything this
page lists as covered:

| Release | What it may do |
|---|---|
| Patch (1.2.0 to 1.2.1) | Fix bugs. Nothing covered changes shape. |
| Minor (1.2 to 1.3) | Add settings, MCP tools, parameters, result fields and plugin API members. Deprecate, never remove. |
| Major (1.x to 2.0) | Remove what an earlier minor deprecated. The release notes say what and how to move. |

A change counts as breaking when an instance that worked before needs a
manual step after the upgrade: data it cannot read, a setting that stops
working or changes meaning, an MCP tool call or a plugin that stops working.

Releases go out once a week, with security fixes and data-loss fixes in
between ([CONTRIBUTING.md](../.github/CONTRIBUTING.md#releasing)). Every release
publishes immutable `x.y.z` images. The `x.y` tag (the newest patch of that
minor) and `latest` move only after the maintainer approves the release.
The quick-start compose file pins `ALDINE_VERSION`, so nothing changes under
a running instance until you change the pin. The promise covers tagged
releases, not a build of `main`.

## Your data

### Where it lives

| What | Where | Format |
|---|---|---|
| Projects | `DATA_DIR/projects/<id>`: one git repository per project, with `main` checked out | git |
| Other branches | `DATA_DIR/worktrees/<id>/<branch>`: a git worktree each | git |
| Compile output, the page-1 thumbnail included (`.<root>.thumb.jpg` and `.json`) | `.aldine-out/` beside the root file, kept out of git | rebuilt on the next typeset |
| Accounts, sessions, tokens, project settings, comments, usage, each person's project list and tags, each project's last edit and typesets, and invitations (SQLite, the default from 1.7) | `META_DIR/aldine.db`, with `aldine.db-wal` and `aldine.db-shm` beside it while it is open | SQLite, tables Aldine creates |
| The same, with `ALDINE_DATASTORE=json` (the default before 1.7) | `META_DIR`: `users.json`, `sessions.json`, `tokens.json` and the other flat files (`opens.json`, `activity.json`, `invitations.json` among them), `meta/<id>.json`, `comments/<id>.json` | JSON |
| The same, with `DATABASE_URL` set | the Postgres database | tables Aldine creates |
| Collaboration state | `META_DIR/yjs/`, one `.ybin` file per document | Yjs binary update |
| Saves under way, so that one cut off by a crash is finished at the next start | `META_DIR/yjs/`, a `.saving` file beside the `.ybin`, gone when the save is done | a JSON line and the file as it was before; an older version ignores it |
| What a deleted or renamed file's document held, for 24 hours (at most 128 MB in all), so Undo brings it back without doubling its text in open tabs | `META_DIR/kept-docs/<id>/`, a directory per branch (hashed name), one `.ybin` file per path | a JSON header and a Yjs binary update, experimental and safe to delete at any time: a missing file means the restored file loads from its text |
| Which files were renamed, moved or deleted in the last 7 days (at most 500 per project) and by whom, so an open tab can follow its file | `META_DIR/moved-files/<id>.json` | JSON, experimental and safe to delete at any time: a tab then says that its file is gone and offers its edits |
| The last reference check of each branch | `META_DIR/refcheck/<id>/`, one file per branch | JSON, experimental: rebuilt by the next check |
| Digests of the names an account had before, so that its commits from then still count as its own | `META_DIR/meta/earlier-names/<id>.json` | JSON, experimental and safe to delete: older commits then read as someone else's |
| Signing secret for PDF links and sign-in device cookies | `META_DIR/output-signing-secret`, unless `ALDINE_SIGNING_SECRET` is set | text |
| Attestation key for marks and sign-offs (keep it: marks attested with a key the server no longer has stop counting) | `META_DIR/attestation-secret`, unless `ALDINE_ATTESTATION_SECRET` is set; the ids of the keys used in `META_DIR/attestation-keys` | text |
| The typeset-PDF checks, one file per PDF hash (at most 2000), each branch's last typeset and check, and each project's SyncTeX lines for them | `CACHE_DIR/pdf-check/` | JSON, experimental: a missing file means the PDF is checked again |
| Caches | `CACHE_DIR`: template-repository checkouts, downloaded venue kits | disposable |

The project repositories are plain git: you can clone, read and back them up
without Aldine running. The compose files put `DATA_DIR` (`/data`) on the
`aldine-data` volume and `META_DIR` (`/secrets`) on `aldine-secrets`. The
compiler mounts only the first, which is why the two must stay apart.
`deploy/backup.sh` archives both volumes, and with the bundled Postgres a
dump of the database (one outside the stack is backed up with its own
tools). From 1.0 the image names (`ghcr.io/trahloff/aldine-app`,
`aldine-compiler`, `-full` for all of TeX Live), the volume names and these
two paths stay as they are within 1.x.

### How each part migrates today

- **Git repositories.** Nothing rewrites them. Aldine keeps `.aldine-out/`
  (and `.papyr-out/`, the name before the rename) in the repository's
  exclude file and takes either out of the index on the next commit. Where a
  project's `.gitignore` lets them back in, a `.gitignore` of their own inside
  the folder keeps them out.
- **JSON files.** There is no schema version. Readers treat a missing field
  as absent, and an older shape is converted where it is read: `usage.json`
  from before July 2026, and a project's `github` link, which becomes
  `remote` on its next write. Metadata from the old location
  (`DATA_DIR/meta`) is moved to `META_DIR` at start.
  An account without `emailPending` (the `email_pending` column in Postgres)
  counts as having a confirmed address, so accounts written before 1.0 need
  no step. Likewise an account without `disabledAt` (`disabled_at`) is
  enabled. An account whose `disabledAt` is exactly its `createdAt` waits
  for an administrator's approval (`ALDINE_SIGNUP=approval`); no column is
  added for it, and an account disabled on `/admin` never has that value, so
  turning approval on changes no existing account.
  A session without `createdAt` (`created_at`), the time of its sign-in,
  began 30 days before its expiry, as every session did before sessions
  were extended with use (1.9).
- **SQLite.** The schema version is the file's `user_version` (1 in 1.7; 3
  from 1.9, which adds `sessions.created_at` and the sign-in links table; 4
  from 1.11, which adds `users.commit_email`; the newest, 11, adds
  `users.group_admin`, for administrators named by a directory). A
  later release that changes the tables migrates the file at start; a file
  with a higher version than the running release knows is refused, naming
  it. The first start without `aldine.db` copies a JSON datastore in
  `META_DIR` into it, every record in one transaction, and leaves the JSON
  files as they were. A JSON file that cannot be read stops that start
  before `aldine.db` exists.
- **Postgres.** At every start Aldine runs `CREATE TABLE IF NOT EXISTS` and
  `ADD COLUMN IF NOT EXISTS` for its tables. There is no version table and no
  down-migration.
- **Invitations.** `invitations.json` (the `invitations` table) starts empty
  on an upgrade. A project's share list stays what it was: an address on it
  keeps its access and needs no invitation.
- **Project list state.** `opens.json` and `activity.json` (the
  `project_opens` and `project_activity` tables) start empty on an upgrade.
  A project without a recorded last edit gets one from its git history, the
  newest commit on any branch, without a name; a branch's typeset shows after
  its next typeset.
- **Comments.** From 1.29 a comment also stores the text around its passage
  and where the passage sits in the document's Yjs history (`before`, `after`,
  `start`, `end` and others in `anchor`). Earlier releases ignore these.
  A comment without them is placed only while its text occurs once in the
  file, and its suggestion is applied only while that is where it was made.
  A comment attached to other words stores the first ones in `madeOn` (with `madeOnHash` when long), and an
  accepted suggestion stores what takes it back in `applied`. An earlier
  release ignores both, and would apply a suggestion attached to other words
  to those.
  A comment that asks for a decision also stores it in `decision`. An
  earlier release ignores that field and shows the question with its options
  as an ordinary comment, and the answer as a reply; resolving or reopening
  such a thread there does not change the stored answer.
- **Assistants accepting suggestions.** From 1.29 every new project stores
  `agentAccept: false`. A project without the field was created by an earlier
  release and allows it; nothing writes the field into it until its owner
  uses the switch. Earlier releases ignore the field and keep it.
- **Yjs snapshots.** Not versioned: each file is what Yjs 13 writes for a
  document's state. The `.tex` file on disk is the source of truth. A
  snapshot that does not match the file is brought in line with it, and one
  that cannot be read is dropped and the document starts from the file.
- **Switching to or from Postgres** is not a migration. Nothing copies
  one into the other, so choose the backend before people use the instance.
  The one copy Aldine makes is JSON files into SQLite, described above.
  Setting `ALDINE_DATASTORE=json` after that runs on the JSON files as they
  were at the copy.

### The upgrade promise

From 1.0: **any 1.x release starts on data written by an earlier 1.x, or by
0.14 or later, with no manual step.** That covers every row of the table
above, with any of the three datastores.

The upgrade check in the release workflow backs this
(`.github/workflows/lifecycle.yml`). It starts the previous release, and the
oldest release the promise covers (0.14.4, `OLDEST_SUPPORTED` in that file),
on a fresh instance, fills it through the API (accounts, projects with
several files, commits, a branch, review comments, a share, a personal
access token), then starts the candidate on the same volumes and checks that
all of it is still there and still works, typeset included, on SQLite, on
JSON files and on Postgres. The oldest supported release wrote JSON files, so
on SQLite the copy into `aldine.db` is part of that check. A failure stops the release before `latest`
moves. The same check runs on pull requests that change how data is stored.
It covers what it seeds, not everything an instance can hold, so back up
before an upgrade all the same.

Not promised: going back to an earlier release. Releases so far have added
fields and columns rather than changing them, but nothing checks a
downgrade. Back up before you upgrade, and restore that backup to go back.

## Settings

**Stable from 1.0:** every variable in the main table of
[deploy/README.md, "All configuration"](../deploy/README.md#all-configuration).
Within 1.x a stable variable keeps its name and its meaning. A minor release
may add new ones, and a changed default is listed under "Changed" in the
CHANGELOG. Added since 1.0, stable from the release that adds it:
`ALDINE_SESSION_MAX_DAYS`, `ALDINE_SESSION_IDLE_DAYS`,
`ALDINE_TOKENS_NEED_SIGNIN_DAYS`,
`ALDINE_SIGNUP` (`open` or `approval`), `ALDINE_DATASTORE` (`sqlite` or
`json`), `ALDINE_OAUTH_REGISTRATION` (`open` or `closed`),
`ALDINE_OUTSIDE_SERVICES` (`on` or `off`),
`ALDINE_PRIVACY_URL`, `ALDINE_LEGAL_URL`, `ALDINE_TERMS_URL`,
`ALDINE_ACCESSIBILITY_URL`,
`ALDINE_SIGNIN_LOG_ADDRESS` (`short`, `full` or `none`),
`ALDINE_CSP` (`on`, `report` or `off`) and `ALDINE_CSP_ALLOW`.

`ALDINE_SECRETS_KEY` and `ALDINE_SECRETS_KEY_OLD` are stable from the release
that adds them too, and so is the way back to readable keys.

**Not covered:** the variables under "Tests and internals" in the same file.
They exist for the test suites and for tuning, and may change in any release.

**Experimental:** the runner's settings (`ALDINE_RUNNER_SOCKET`,
`ALDINE_RUNNER_USERS`, `ALDINE_RUNNER_TIMEOUT_S`, `RL_RUNNER_BURST`,
`RL_RUNNER_REFILL_PER_MIN`), its compose overlay
`deploy/docker-compose.runner.yml` and its image `aldine-runner`
([RUNNER.md](RUNNER.md)). Other experimental features are switched on per
browser, from the command palette (`aldine.experimental.*` flags:
`agentPresence`, the agent's edit highlights; `runner`, the Run panel;
`visualJoin`, paragraph joining in Visual mode). [Accessible PDF](ACCESSIBLE_PDF.md)
is a beta: on for everybody, `accessiblePdf` switches it off in a browser. All of
these may change or disappear in any release.

`DATABASE_URL` and `REDIS_URL` are stable settings, but running more than
one app node with them is not a supported topology
([SCALING.md](SCALING.md)).

## Agent API (MCP tools)

The MCP endpoint (`ALDINE_MCP=1`, [AGENT_API.md](AGENT_API.md)) serves 29
tools, 32 with `ALDINE_MCP_SYNC=1`. The schema a client reads from `tools/list` is the contract:

| Tools | Parameters |
|---|---|
| `ping`, `list_projects` | none |
| `project_structure`, `compile`, `get_pdf_url`, `list_citations`, `list_labels`, `wordcount` | `project?`, `branch?` |
| `changes_since` | `project?`, `branch?`, `since?`, `path?` |
| `export_submission` | `project?`, `branch?`, `shrinkImages?`, `flat?` |
| `read_file` | `project?`, `branch?`, `path`, `from_line?`, `to_line?` |
| `edit_file` | `project?`, `branch?`, `path`, `edits[]` of `{quote, replacement, occurrence?}`, `base_version?`, `message?` |
| `write_file` | `project?`, `branch?`, `path`, `content`, `base_version?`, `message?` |
| `batch_write` | `project?`, `branch?`, `files[]` of `{path, content \| edits, base_version?}`, `message` |
| `commit` | `project?`, `branch?`, `message` |
| `references_add` | `project?`, `branch?`, `query`, `bibFile?` |
| `create_project` | `name`, `template?` |
| `trash_project` | `project` |
| `list_comments` | `project?`, `branch?`, `path?`, `include_resolved?`, `decisions?` |
| `ask_decision` | `project?`, `branch?`, `path?`, `quote?`, `occurrence?`, `question`, `why`, `options[]` of `{label, consequence}`, `recommended?`, `waiting?` |
| `add_comment` | `project?`, `branch?`, `path`, `quote`, `occurrence?`, `body`, `suggestion?` |
| `reply_comment` | `project?`, `comment_id`, `body` |
| `resolve_comment` | `project?`, `comment_id`, `resolved?` |
| `assign_comment` | `project?`, `comment_id`, `to` |
| `edit_comment` | `project?`, `comment_id`, `reply_index?`, `body?`, `suggestion?` |
| `delete_comment` | `project?`, `comment_id` |
| `accept_suggestion` | `project?`, `comment_id`, `message?`, `force?`, `undo?` |
| `list_people` | `project?` |
| `check_references` (experimental, below) | `project?`, `branch?` |
| `sync_status`, `push`, `pull` (with `ALDINE_MCP_SYNC=1`) | `project?` |

From 1.0, within 1.x: no tool is removed or renamed; no parameter is removed,
renamed or made required; no result field is removed; the error names
`version_conflict`, `stale_anchor` and `ambiguous_anchor` stay. A minor
release may add tools, optional parameters and result fields. Tool
descriptions are wording for Claude and may change.

From 1.29 `accept_suggestion` answers the error `person_accepts` in projects
created from then on, until their owner turns on **Let assistants accept
suggestions**. In a project created by an earlier release it works as before.
A script that creates a project and then accepts suggestions in it needs that
switch turned on once per project, by the signed-in owner. This is a
deliberate exception to the rule under [Versions](#versions) that a minor
release stops no tool call that worked: it was made so that a person decides
on suggestions by default, and it touches no project that existed before.

**Experimental:** `check_references` and the shape of its result (the
reference check, [REFERENCE_CHECK.md](REFERENCE_CHECK.md)) may change or go
in any release until the maintainer declares them stable.

## Plugin API

A plugin is a folder with a `manifest.json` (`id`, `name`, `version`,
`entry`, and optionally `description`, `icon`, `slots`, `enabled`) and an
ES module whose default export has `activate(aldine)`. The `aldine` object says
`version: 1` and has:

- `project`: `id`, `branch`, `activeFile()`, `lastCompile()` (`ok`,
  `errors`, `log`, `explicit`: someone asked for that typeset, and
  `startedAt`: when this browser asked for it, as `Date.now()`, absent for a
  run it did not start), `refreshFiles()`, `refresh()`, `onFilesChanged(listener)` (called each
  time the editor re-reads the file list; returns a function that stops it)
- `editor.insertAtCursor(text)`, `editor.insertCitation(key)` (into the
  citation at the cursor, else a new `\cite{key}`; answers `'inserted'`,
  `'added'`, `'present'`, or `false` with no TeX file open), `compile()`,
  `toast(text, kind?)`, `fetch(url, init?)`
- `ui.registerSidebarPanel({ id, title, render(el, head), onShow? })` (`render`
  runs once, when the panel is first shown; `onShow()` each time it comes
  into view, since 1.9.1; since 1.27.0 the app draws the panel's head with
  `title`, `el` is its inset body, and `head.actions` is the head's element
  for the panel's own 24 px glyph buttons, so a plugin draws no heading of
  its own and no outer padding),
  `ui.showPanel(id, { reveal? })` (`reveal: false` leaves a hidden sidebar
  hidden), `ui.registerErrorsAction({ id, label, title?, run() })` (a button
  in the errors list's header while the last typeset failed),
  `ui.registerCommand({ id, title, group?, keywords?, run() })` (a command
  in the editor's palette),
  `ui.confirm({ title, body?, confirmLabel, cancelLabel?, danger? })` (asks
  in the app's own dialog; resolves `true` or `false`; since 1.9.1)

From 1.0 these keep working across 1.x. A change that breaks a plugin raises
`aldine.version` and ships in a major release. The routes a plugin reaches
with `fetch()` are the REST API, which is not covered (below), and neither
is the page around a panel: its markup and styles. The `panel__*` and `btn`
classes the bundled plugins use are the app's own CSS, offered as a
convenience: they may change in a minor release, and a plugin that must
look the same across upgrades brings its own styles.

## REST API

The `/api` routes are the web app's own and are not documented. They are not
covered and may change in a minor release. Personal access tokens work
against them, but a script that should survive upgrades uses the MCP tools.
One exception: `GET /api/health` keeps answering `{"ok":true,"name":"aldine"}`
while the app is up, because healthchecks rely on it. When its datastore
cannot be read it answers 503 with `"ok":false`.

## Deprecation

From 1.0, a stable setting or MCP tool that a minor release deprecates keeps
working for at least one further minor release, logs a warning when it is
used, and is listed under "Deprecated" in the CHANGELOG with what replaces
it. It goes away no earlier than the next major release.

A renamed setting is read with `envWithFallback(new, [old])` from
`apps/server/src/config.ts`: the new name wins, the old one keeps working,
and each old name in use logs one warning per process that names both. No
setting has been renamed so far, so nothing logs this warning today.

## Not covered

- The web interface: layout, wording, default keyboard shortcuts.
- Experimental features and everything under "Tests and internals".
- The REST API, apart from `/api/health`.
- TeX Live. A release may move to a newer snapshot, and a package update can
  change how a document typesets. Pin `ALDINE_VERSION` to keep the TeX Live
  you have.
- More than one app node, builds of `main`, and downgrades.

## How each promise is checked

| Promise | Check | Today |
|---|---|---|
| Upgrades start on older data, JSON and Postgres | the upgrade check in the release workflow (`lifecycle.yml`), from the previous release and from 0.14.4 | in place |
| Both datastores behave the same | the datastore conformance suite, in CI on every pull request and release | in place |
| Released images boot and typeset | the smoke test in the release workflow, against the published digests | in place |
| MCP tool names and parameters | `apps/server/test/mcp-contract.test.mjs` compares `tools/list` with the snapshot in `test/fixtures/mcp-contract.json` and fails on a removed or renamed tool or parameter, a parameter made required or a changed type; it also calls the tools for the three error names | in place |
| Plugin API | `apps/e2e/tests/06-plugins.spec.ts` loads the fixture plugin in `apps/e2e/fixtures/plugins/api-probe` and checks every member listed above by what it does | in place |
| Stable settings keep their names | `apps/server/test/stable-settings.test.mjs` reads the main table of `deploy/README.md` and fails on a variable that the server, the compiler or (for the deployment's own) the compose files no longer read | in place |
| Deprecations warn | settings: `apps/server/test/env-fallback.test.mjs` checks that an old name read through `envWithFallback` still works and warns once. MCP tools: none, no tool is deprecated | in place for settings |
