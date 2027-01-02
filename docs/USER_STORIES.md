# Aldine — User Story Inventory

The behaviors Aldine promises, written as user stories. This is the QA
contract: every story should be demonstrably true in a running instance.
Stories are grouped by domain; IDs are stable (`DOMAIN-n`) so test reports and
issues can cite them.

Each domain names the suite that automates most of it. The mapping is at the
domain level on purpose: a story with no dedicated assertion is not a bug in
this file, it is a gap in the suite, and per-story claims would hide that.
Suites live in `apps/e2e/tests/` (main), `apps/e2e/auth-tests/` (auth),
`apps/e2e/base-path-tests/` (served under a path prefix), `apps/e2e/remote-tests/` (a
deployed instance) and `apps/server/test/` (API-level integration).

Legend: **[auth]** needs `AUTH_ENABLED=1`; everything else works in the
default single-tenant deploy.

---

## Onboarding & projects (PROJ)

*Automated in `01-home.spec.ts`; PROJ-3 in `20-blank-project.spec.ts`, PROJ-6
in `21-zip-import.spec.ts`, PROJ-8 in `107-project-tags.spec.ts` and
`apps/server/test/project-tags.test.mjs`.*

- **PROJ-1** — As a new visitor, I land on the home screen and see a first-run
  onboarding overlay that I can dismiss, and it stays dismissed on return.
- **PROJ-2** — I create a project from a template (article, IAC paper, beamer,
  report) and land in the editor with the template's files seeded.
- **PROJ-3** — I create a blank project: it has no files, and the first
  `.tex` file I add becomes its main document.
- **PROJ-4** — I rename a project inline from the toolbar; the name persists.
- **PROJ-5** — I delete a project from the home screen; it disappears from the
  list and stays restorable from the trash for `ALDINE_TRASH_DAYS` (30 by
  default) before it is purged. `?permanent=1` skips the trash.
- **PROJ-6** — I import an existing project from an Overleaf/generic ZIP; its
  files and folder structure arrive intact.
- **PROJ-7** — My project list shows all my projects with names and opens the
  right one on click.
- **PROJ-8** — I tag projects from their "…" menu (Edit tags…, up to 10 tags
  of up to 40 characters, my other tags offered as I type). The tags show
  under each project; a tag chip over the list shows only the projects with
  that tag (`?tag=` in the address, so Back returns to it), and the search
  finds a project by its tags. The chip's "…" renames or deletes a tag on
  all my projects. Tags are mine alone: someone the project is shared with
  never sees them and has their own. They stay through archive, trash and
  restore and go when the project is deleted for good.
- **PROJ-9** [auth] — As an administrator I move our self-hosted Overleaf with
  `overleaf-import`. `plan` changes nothing and says what would move, what
  cannot, and the time and disk it takes. `move` brings people (matched by
  confirmed address), rights, files, history, labels, comments and tracked
  changes. After a crash, or when I run it again, it brings only what is new
  and leaves work done in Aldine as it is. What could not be read before is
  brought once it can be, and who lost access, or their account, in Overleaf
  meanwhile loses it here. The report compares both sides and names each
  account here whose address has another name in Overleaf
  ([OVERLEAF_MOVE.md](OVERLEAF_MOVE.md)). *Automated in
  `apps/server/test/overleaf-import.test.mjs`, `overleaf-odd.test.mjs` and
  `overleaf-reader.test.mjs`.*
- **PROJ-10** [auth] — As an administrator I can go back: `overleaf-export`
  writes every project as a ZIP that Overleaf takes by upload, tells what was
  changed in Aldine from what Overleaf still has, and lists what a ZIP cannot
  carry. *Automated in `apps/server/test/overleaf-export.test.mjs`.*

## Templates (TPL)

*Automated in `28-template-gallery.spec.ts`, `29-venue-kits.spec.ts`,
`32-template-repos.spec.ts` and `apps/server/test/template-repos.test.mjs`.*

- **TPL-1** — As an operator, I list a git repository laid out like
  `templates/` in `TEMPLATE_REPOS`; after the boot sync its templates appear
  in the gallery grouped under the repository's label.
- **TPL-2** — I create a project from one of them; `{{PROJECT_NAME}}`,
  `{{AUTHOR}}` and `{{DATE}}` are substituted in the text files (LaTeX-escaped
  in `.tex`), binaries arrive byte-identical, and neither `template.json` nor
  `LICENSE` is copied into the project.
- **TPL-3** — I push a new template folder to the repository; it shows up
  after "Refresh templates" or the next refresh interval, without restarting
  Aldine.
- **TPL-4** — The git host becomes unreachable; the gallery keeps the last
  good listing and projects can still be created, and the repository's
  heading is marked stale with the time of its last successful refresh.
- **TPL-5** — A private repository works with a read token named by
  `tokenEnv`; the token is used per git operation and never lands in the
  checkout's `.git/config`, the logs, or an API response.

## Editing & files (EDIT)

*Automated in `07-features.spec.ts`, `08-stretch.spec.ts`,
`12-subdir-tree.spec.ts`.*

- **EDIT-1** — I edit `.tex` source in a CodeMirror editor with LaTeX syntax
  highlighting; changes persist without an explicit save.
- **EDIT-2** — I create, rename, and delete files and folders from the file
  tree; the tree reflects each change.
- **EDIT-3** — I open a subdirectory file (`chapters/intro.tex`) and the tree
  shows nested structure correctly.
- **EDIT-4** — I upload a figure by drag-drop or the upload button; it lands in
  the project and can be `\includegraphics`'d.
- **EDIT-5** — Live word count updates as I type and reflects a selection.
- **EDIT-6** — The command palette (⌘K) opens, filters commands, and runs the
  chosen one.
- **EDIT-7** — `\cite{` and `\ref{` autocomplete from the project's
  bibliography and labels.
- **EDIT-8** — Hovering a `\cite` key shows a reference preview tooltip.
- **EDIT-9** — Spellcheck can be toggled and underlines prose in `.tex`/`.md`.
- **EDIT-10** — Format document (palette, or Shift+Alt+F in the text) indents
  the open `.tex`, `.sty` or `.cls` file with latexindent, changing only
  whitespace; one undo takes it back, and a file that is already formatted
  says so (`83-format-document.spec.ts`).

## Compile & preview (COMP)

*Automated in `02-compile.spec.ts` and `89-pdf-outline.spec.ts`; SyncTeX in
`07-features.spec.ts`, COMP-9 in `121-typeset-document.spec.ts`.*

- **COMP-1** — I press ⌘S (or Typeset) and get a rendered PDF in the preview
  pane within a few seconds.
- **COMP-2** — Auto-typeset recompiles a couple of seconds after edits settle,
  and can be turned off.
- **COMP-3** — A compile error surfaces in the Problems panel with a line
  number and a plain-English hint; clicking it jumps to the source line.
- **COMP-4** — I can view the raw compile log.
- **COMP-5** — I zoom the PDF and the setting holds.
- **COMP-6** — SyncTeX: double-clicking the PDF jumps the editor to the source
  line; ⌘J jumps the PDF to my cursor with a flash.
- **COMP-7** — A missing-package error names the package and says how to add
  it: one `tlmgr install` line in a derived compiler image, or
  `ALDINE_TEXLIVE=-full`.
- **COMP-8** — I can open the PDF's native bookmarks in the typeset preview as
  a nested outline; selecting an entry jumps to its destination.
- **COMP-9** — I open a response letter, a cover letter or a supplement (any
  `.tex` file with a `\documentclass`) and pick **Typeset response.tex** in
  the Typeset options. The preview shows it, and Typeset and auto-typeset work
  on it until I go back; the main document stays the main document, and my
  co-authors' previews stay where they are. Line numbers it reads from the
  paper through `\externaldocument` are current: the paper is typeset first.
- **COMP-10** — With live pages switched on in the command palette, the page
  I am editing is drawn again while I type, without a typeset. A half-typed
  command keeps the last good page, and the PDF I download comes from the
  full typeset (`130-live-pages.spec.ts`).
- **COMP-11** — From the Download menu or the Share dialog I download a copy of
  my PDF for screen readers, a beta. It says what I can rely on, links the
  guidelines, and is not offered where it cannot be made; I can switch it off in
  the command palette. A dialog says whether it is
  ready and lists the figures without a description, TikZ drawings too. A
  figure with several pictures asks for one description, or on request for
  one each. I write each one there, or mark the picture as decoration, and find it in my
  source; Undo takes it back. Where the paper alone does not tell how to read a
  formula or a table, a few questions ask me; each answer is a comment in my
  source that I can change or take out. I can go through every table, tick
  the rows and columns that hold names, read how a cell is heard then, and use
  one answer for all tables built alike. The same paper downloads as a web
  page in one file. A guest downloads the one made last and sees
  whether the project has changed since
  (`131-accessible-pdf.spec.ts`).
- **COMP-12** — I open **Read aloud…** in that dialog and see my paper as a
  screen reader gets it: each formula as printed beside its words, each table
  cell with its names, each figure without a description. I play it, pause it and
  start it from any sentence, and what is spoken is marked. Lists and a search
  take me to a formula, and from there I go to its line in the source. Nothing is
  spoken by itself, a second tab stops the first, and without a voice it
  is a text to read (`137-read-aloud.spec.ts`).

## Collaboration (COLLAB)

*Automated in `03-collab.spec.ts`; offline and unsaved edits in
`66-offline.spec.ts`, a server that cannot write to its disk in
`128-disk-refuses.spec.ts`, one that dies before it has stored the last edits in
`129-server-dies.spec.ts`, edits that someone may no longer make in
`auth-tests/unsent-edits.spec.ts`, an ended session in `auth-tests/auth.spec.ts`; restart
and reconnect behaviour in the `apps/e2e/c2-shutdown.mjs` and
`apps/e2e/c3-reconnect-dup.mjs` harnesses.*

- **COLLAB-1** — Two people editing the same file see each other's changes live,
  conflict-free (CRDT), with multiple cursors.
- **COLLAB-2** — Each collaborator shows a presence indicator with name/color.
  People in the branch's other files show too, dimmed, with their file;
  choosing one in the chip's list opens that file.
- **COLLAB-3** — Concurrent edits at different positions both survive (no lost
  updates).
- **COLLAB-4** — A collaborator joining mid-session receives the current
  document state.
- **COLLAB-5** — The editor tells me whether my edits are on the server and
  when the connection is gone. Edits I make offline are saved once it is back.
  When the server stops before it has stored my last edits, it says so.
- **COLLAB-6** — Closing the tab while edits are not saved yet asks first.
  Edits the server no longer takes from me are offered as a download.
- **COLLAB-7** — When my session ends while I edit, I sign in again over the
  editor and keep the edits it holds.
- **COLLAB-8** — When the server cannot write to its disk, every tab with the
  file open says that it is not saved and what to do. My text is stored once
  the disk works again, also if I have closed the tab by then.

## Versioning & branches (GIT)

*Automated in `04-branches.spec.ts`, `11-diff.spec.ts`.*

- **GIT-1** — Every project is a git repo; auto-checkpoints happen while I write.
- **GIT-2** — I create a named checkpoint (commit) from the UI.
- **GIT-3** — I view history with diffs and can inspect a past commit.
- **GIT-4** — I create a branch, edit it independently, and switch between
  branches from the UI.
- **GIT-5** — I merge one branch into another; conflicts are reported, not
  silently lost.
- **GIT-6** — I delete a branch.

## GitHub sync (GH)

*Automated at the API level in `apps/server/test/github-sync.integration.mjs`
(hermetic, runs in CI). The editor-side flows are manual.*

- **GH-1** — I import a GitHub repo as a project (OAuth or PAT).
- **GH-2** — I push commits to GitHub with a message; ahead/behind indicators
  update.
- **GH-3** — I pull remote changes; conflicts are surfaced. As the owner I
  keep both versions: main is saved as `my-version-<date>`, a branch only
  the server has, and takes the host's version. A collaborator is told the
  owner settles it.
- **GH-4** — I open a pull request from the editor.
- **GH-5** — I switch the synced remote branch.
- **GH-6** — Owner-controlled autopush pushes each autosave from the server; manual push always pushes. When autopush cannot push, the branch menu says why.
- **GH-8** — The owner turns on Autopull, and a push from someone's own clone
  appears in every open editor without a click, typing included. A conflict
  changes nothing and is said once; Pull settles it. Off by default.
- **GH-9** — With Autopull on, a push also arrives while nobody has the
  project open: Home and assistants have the new text, and it is there once
  when I open the paper. A conflict waits for me, unchanged.
- **GH-10** — When the person who linked the repository leaves the project,
  their account stops syncing it for the others, and the branch menu says what
  the owner can do.
- **GH-7** — Auth tokens never land in the compiler-visible project dir.

## GitLab sync (GL)

*Automated at the API level in `apps/server/test/gitlab-sync.integration.mjs`
and in `33-remotes.spec.ts` against `apps/e2e/tests/mock-gitlab.mjs`; provisioning
(GL-7 to GL-11) in `34-provisioning.spec.ts` (its own Playwright config),
`gitlab-autoprovision.integration.mjs` and `gitlab-delete.integration.mjs`.*

- **GL-1** — I connect a GitLab account with a personal access token (any
  https instance, sub-path installs included) or with OAuth.
- **GL-2** — I import a project from a nested group path
  (`group/subgroup/project`).
- **GL-3** — I publish a local project to GitLab, optionally into a group I
  pick from the Owner list (an organisation on GitHub and Gitea / Forgejo).
- **GL-4** — I push, pull and switch branches exactly as with GitHub.
- **GL-5** — I open a merge request from the editor.
- **GL-6** — As an operator I hide a provider with `REMOTE_PROVIDERS`;
  existing GitHub links and the registered OAuth callback URL keep working
  after the upgrade.
- **GL-7** — As an operator I set `GITLAB_TOKEN` and `GITLAB_DEFAULT_GROUP`;
  "New project" lands in the chosen subgroup and the first push is visible on
  GitLab within the autopush debounce.
- **GL-8** — I pick a subgroup of the root group, or create one, in the
  new-project and import dialogs; the picker remembers my last choice.
- **GL-9** — GitLab is down when I create a project: the project exists
  locally, the editor shows a banner, and retry provisions it into the
  pending namespace.
- **GL-10** — Deleting a project removes the GitLab project Aldine created;
  restoring it from the trash brings it back. A repository I imported
  survives deletion of the Aldine project.
- **GL-11** — Autopush is on by default for provisioned projects and only the
  owner can switch it off; a member without a GitLab token of their own
  still syncs a provisioned project through the service account.

## Gitea / Forgejo sync (GT)

*Automated at the API level in `apps/server/test/gitea-sync.integration.mjs`
and in `33-remotes.spec.ts` against `apps/e2e/tests/mock-gitea.mjs`. Gitea and
Forgejo (Codeberg) share one API, so one provider covers both.*

- **GT-1** — I connect a Gitea or Forgejo account with a personal access
  token and the instance URL (https, sub-path installs included); the dialog
  refuses to send a token without an instance and offers codeberg.org as the
  example. There is no OAuth.
- **GT-2** — I import an `owner/repo` repository; every repository the token
  can see is listed, most recently updated first, however small the
  instance's page size.
- **GT-3** — I publish a local project to my account, or through the API into
  an organisation (the token then also needs `write:organization`); the
  publish dialog offers the account only.
- **GT-8** — The project remembers which instance it was linked on: a
  collaborator connected to a different Gitea or Forgejo instance syncs it
  through the linker's connection, and when nobody is connected there the
  error names the instance. A clone URL the instance returns is used only if
  it is https on that same instance.
- **GT-4** — I push, pull and switch branches exactly as with GitHub; the push
  goes over https with the token as the password under my own login.
- **GT-5** — I open a pull request from the editor; the dialog says "pull
  request", never "merge request".
- **GT-6** — A revoked token gets me the reconnect prompt instead of an error
  wall, in the import dialog and in the editor.
- **GT-7** — As an operator I hide the provider with `REMOTE_PROVIDERS`; a
  project linked to it says so instead of failing.

## Git access (GA)

*Automated in `33-remotes.spec.ts` against `apps/e2e/tests/mock-gitlab.mjs`
(whose `/__revoke` makes a token expire), the connection ladder and the
refused-token check in `apps/server/test/remotes.test.mjs`, the account list
in `auth-tests/auth.spec.ts`. Issue #241.*

- **GA-1** — My token expires while a project is linked: the editor says the
  host rejected it, names whose token it was, and offers Reconnect beside the
  branch pill; a new token there brings sync back without leaving the editor.
- **GA-2** — As the owner I give a project a token of its own (one limited to
  that repository, or another account's); everyone who syncs the project uses
  it ahead of their own connection, and nobody can read it back. Removing it
  falls back to the account connections.
- **GA-3** — I clone one repository with a token given just for it; the token
  stays with that project and my account connection is left as it was.
- **GA-4** — I replace my account's token in place, from the Clone dialog or
  a project's Git access, and see and disconnect my git hosts in Account
  settings.

## References & Zotero (REF)

*Automated in `05-zotero.spec.ts` against `apps/e2e/tests/mock-zotero.mjs`.*

- **REF-1** — I cite by DOI or arXiv id; BibTeX is appended and `\cite`
  inserted, no account needed.
- **REF-2** — I link a Zotero library or a single collection and validate the
  connection.
- **REF-3** — My `.bib` refreshes from Zotero with version-aware sync.
- **REF-4** — I search my Zotero library and insert a citation from a panel.
- **REF-5** — When my paper doesn't load the Zotero `.bib`, the panel says so
  and adds the line for me, for biblatex or BibTeX; the citations then resolve.
- **REF-6** — I press Connect to Zotero, approve read-only access at Zotero,
  and come back to the library picker without copying a key; Disconnect
  deletes that key at Zotero. Without the server's Zotero application I get a
  prefilled key link and the boxes to tick. *(`95-zotero-connect.spec.ts`,
  against `apps/e2e/tests/mock-zotero-oauth.mjs`)*

## Review mode (REV)

*Automated in `10-review.spec.ts`.*

- **REV-1** — I select text and leave an anchored, threaded comment.
- **REV-2** — I attach a suggested replacement; the author accepts it with one
  click and the text changes.
- **REV-3** — Comments highlight in the editor; I resolve and reopen them.
- **REV-4** — Comments sync live between collaborators.
- **REV-5** — Hovering commented text, or putting the caret in it, shows its
  comment, with Open in Review; Review lists threads in document order.
- **REV-6** — A comment or reply the server refuses stays in its box for
  another try; comments and replies up to 20,000 characters save whole.
- **REV-7** — An assistant or a person asks for a decision with options; people
  with edit access see it on Home and on top of Comments and decide in one
  step. An assistant cannot decide, and reads the answer later.
- **REV-8** — I change words of a commented sentence: the comment stays on it
  and says so. One whose text is gone I attach to words I select.
- **REV-9** — Undo right after Accept takes the suggestion back and opens it
  again; my own typing stays. *(`133-comment-follow.spec.ts`)*
- **REV-10** — A tracked change that came from Overleaf shows what it added and
  took out. I keep it or undo it, in Comments or on its card in the text, also
  when it emptied the file. Accepting one, by a script or an assistant, never
  takes it out of the text. The undo key takes a Keep or an Undo back.
  *Automated in `131-tracked-changes.spec.ts` and
  `apps/server/test/comment-tracked.test.mjs`.*

## AI error fix (AI)

*Automated in `09-aifix.spec.ts` against a mock provider.*

- **AI-1** — With a key configured, a failed compile offers a plain-English
  diagnosis and one-click fixes; without a key the feature is absent.
- **AI-2** — The API key stays server-side and never reaches the browser.

## Plugins (PLUG)

*Automated in `06-plugins.spec.ts`.*

- **PLUG-1** — Built-in plugins (Zotero, references, AI-fix) load and register
  their sidebar panels.
- **PLUG-2** — A plugin can insert text at the cursor, compile, toast, and
  fetch.

## Auth & sharing (AUTH) [auth]

*Automated in `apps/e2e/auth-tests/` (its own Playwright config, port 3200):
`auth.spec.ts`, plus `oidc.spec.ts`, `oauth.spec.ts`, `tokens.spec.ts`,
`mcp.spec.ts` and `admin.spec.ts`.*

- **AUTH-1** — With auth on, I register, log in, log out, and my session
  persists; my projects are mine.
- **AUTH-2** — Google, GitHub, ORCID and OpenID Connect sign-in work;
  SSO-only mode hides passwords.
- **AUTH-2a** — I sign in with my university's username and password (LDAP):
  a wrong one is refused in words, a right one makes or finds my account, and
  a member of the administrators' group reaches the admin page. With an Aldine
  password I can connect the directory account. *(`signon-tests/ldap.spec.ts`,
  against OpenLDAP; own Playwright config.)*
- **AUTH-2b** — I sign in at my university's SAML identity provider and sign
  out there too; an answer meant for another service or another browser is
  refused. *(`signon-tests/saml.spec.ts`, against Keycloak.)*
- **AUTH-3** — I request a password reset and receive a link (email transport)
  scoped to the configured public URL.
- **AUTH-4** — Registering a password for an email that has SSO is blocked
  (anti-hijack).
- **AUTH-5** — Project sharing (invite-only or link) grants the right access;
  the collab socket is access-checked.
- **AUTH-6** — Per-user compile quota returns HTTP 402 past the limit.
- **AUTH-7** — An invitation by email or ORCID iD grants nothing until the
  invited person accepts it; its link opens nothing for another account; on
  a server without email it waits on the invitee's Home page.
- **AUTH-8** — The owner shares as "Can edit", "Can review" or "Can view",
  per person and per share link. Someone who can review reads, typesets,
  comments and suggests changes; someone who can view reads and typesets.
  The REST routes, the collab socket and the Agent API refuse their changes,
  and a role changed while they have the project open applies at once.
  Who cannot edit starts on the PDF, or on the text in Visual when there is
  none, until they choose a pane themselves, also after the server has
  restarted (`reader-start.spec.ts`).
- **AUTH-10** — A project has several share links, each with its own token,
  role, optional name and optional expiry. Someone signed in comes in only
  through a link's token, not the project's address. Revoking a link, or its
  expiry, shuts out everyone who came in through it at once, open editors
  and project lists included, and nobody the owner invited by name. Link
  sharing from before 1.17 keeps working at the project's address as one
  link the owner can revoke.
- **AUTH-11** — The owner lets a share link admit guests. Someone without an
  account opens it in a fresh browser, gives a name (the link's name filled
  in), and works with the link's role in that project only, shown to the
  others as "Name (guest)" on their cursor, comments and commits. A guest
  never typesets and reaches nothing an account has (project list, copies,
  settings, branches, tokens, remotes, invitations). Revoking the link, its
  expiry or turning guests off ends their access at once. Joins are rate
  limited per address and per link, and guests count toward the link's
  500 places.
- **AUTH-9** — Opening someone else's project for the first time puts none
  of Claude's earlier work up for review. Revert asks first, saying whose
  commits it undoes, and offers Undo.

## Visual editor (VIS)

*Automated in `13-visual.spec.ts`, including the byte-stability cursor tour
that guards VIS-9.*

- **VIS-1** — I toggle Source|Visual in the toolbar; the switch is instant with
  no flicker or lost cursor. A fresh browser opens a `.tex` file as source, and
  my last choice sticks after a reload.
- **VIS-2** — Headings, bold/italic/underline, and lists render as formatted
  text; markup hides.
- **VIS-3** — The construct under my caret reveals its raw source; leaving
  re-renders. A citation, reference, formula, figure or table reveals only
  while my caret is inside it, and beside it moves and deletes as one unit; a
  selection reveals only what its ends are in. A collaborator's caret outlines
  a construct instead of revealing it.
- **VIS-4** — Math renders via KaTeX; clicking a formula opens a MathLive
  editor that writes back only what I changed. A formula MathLive can't write
  back unchanged (a `\label`, alignment, a comment or a line break inside)
  opens as source instead. Ctrl+Enter (⌘Enter) in a formula's source opens the
  editor from the keyboard.
- **VIS-5** — Tables render as an editable grid (cell edit, add row/column);
  figures show the image; cites show author-year.
- **VIS-6** — A review suggestion renders as an inline tracked change I can
  accept or dismiss.
- **VIS-7** — Pasting rich HTML converts to clean LaTeX.
- **VIS-8** — The Contents dropdown lists headings and jumps to them.
- **VIS-9** — **The invariant**: nothing I do in visual mode rewrites source I
  didn't deliberately edit (byte-stable).

## Cross-cutting (X)

*No single suite owns these; they are asserted in passing across the others and
checked by hand before a release.*

- **X-1** — Appearance: Match system, Light or Dark, from the toolbar menu or
  the command palette. A new browser starts on Match system; one that used
  Aldine before without choosing keeps Dark. A choice
  applies instantly and persists, and Match system follows the OS as it
  changes.
- **X-2** — The UI is responsive and has no horizontal overflow at common
  widths.
- **X-3** — Keyboard access: visible focus, palette-first operation, no traps.
- **X-4** — Errors and empty states are informative, not dead ends.
- **X-5** — Rate limits guard login, AI, and reference lookups without locking
  out normal use.
- **X-6** — The compiler is sandboxed (no egress, dropped caps, restricted
  shell-escape).
