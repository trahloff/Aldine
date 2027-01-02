# Changelog

All notable changes to Aldine are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[SemVer](https://semver.org/) (pre-1.0: minor bumps may break things).
What 1.0 changes about that is in [docs/STABILITY.md](docs/STABILITY.md).

## [Unreleased]

### Fixed
- Typing "accessible" in the command palette and pressing Enter opens
  **Accessible PDF…** and no longer switches the feature off. "read aloud",
  "wcag", "pdf/ua" and "ada" find it too.
- **Read aloud…** works better with a screen reader: a heading, table or search
  result you choose gets focus and is announced, a step to the next sentence is
  announced while nothing is spoken, and focus no longer gets lost when a button
  becomes unavailable or a list closes.
- **Accessible PDF…**: **Leave it open** can be saved for a question without an
  answer. It folds the question and writes nothing; before, it asked you to
  choose something else. The button to make the PDF once more is now named as
  the message beside it says.
- Accessible PDF: units behind a number are read in words, "12 meters per second"
  and no longer "12 m s to the minus 1", in English, French, German, Italian,
  Portuguese and Spanish. Where a unit can be read in two ways it stays letters.
- Accessible PDF: the file names the authors of the paper when it can tell all
  of them for sure from the source.
- Accessible PDF: the file carries the label PDF/UA-1 only when Aldine's check found
  nothing open. Before, every copy had it. Mend what the dialog lists, such as a
  figure without a description or a `\cite` that leads to nothing, and make it
  again: then the label is there.
- **Accessible PDF…** no longer says that a PDF is "ready". It says that it is made,
  and what still needs you: "2 figures still need a description". When nothing is
  open it says that this is what Aldine's check found, and to listen before you
  share it.
- Accessible PDF: each person has one place in line, so nobody can fill the line with
  many papers. Asking for a second one while the first waits says so and what to do.
- Making an accessible PDF reads large source files and long logs faster.
- Beamer slides with fragile frames, those with code in them, get an accessible
  PDF. It stopped with "could not be made" where a frame was longer than the
  last one, and read places of one frame by the text of another.
- Accessible PDFs of beamer slides begin each frame with its title, as a
  heading. Bullets, numbered balls and boxes of the theme are no longer listed
  as pictures without a description, and a contents frame keeps its entries on
  the web page. What a frame uncovers in steps is told once; a step that
  replaces something is told whole, with its title. Charts and diagrams of
  packages and pictures behind a few frames are listed for a description.
- Accessible PDFs of exams and exercise sheets without a `\title` are named by
  a line or a page head that says what they are, such as "Exercise sheet 3".
  Dedications, terms and due dates are no names. What only the head of the
  first page says is read once before the text.
- A table of shares, such as the grades of a syllabus, no longer has its first
  row taken for the header, unless it is bold, italic or coloured: 15% was
  heard under "60 percent".
- Formulas in accessible PDFs: the places above a tensor that is summed over
  with itself, as in `g^{ab} g_{bc}`, and the number of one of several, as in
  `g_t^i` beside `g_t^1`, are no longer read as powers.
- The compiler image can be built from source again on servers whose kernel
  spreads addresses widely, such as Ubuntu 24.04 (`vm.mmap_rnd_bits=32`). The
  memory check of the recording pdfTeX often died there before it began, and the
  build stopped with `AddressSanitizer:DEADLYSIGNAL`.

## [1.30.0] — 2027-01-02

Papers can now be made for people who listen to them: Aldine makes a copy of
your PDF for screen readers, and lets you hear how it is read.

**What is new, in short**
- **Accessible PDF (beta):** **Accessible PDF…** in the Download menu and under
  **Share** makes a tagged copy of your PDF, with formulas in words, tables with
  their names and your figure descriptions, and the same paper as one web page.
  The pages look the same. Many papers still have a place that is read in a
  misleading way, so listen before you rely on it
  ([docs/ACCESSIBLE_PDF.md](docs/ACCESSIBLE_PDF.md)).
- **Read aloud…** shows each formula beside its words and speaks the paper with
  a voice of your browser.
- **More papers typeset:** `minted` and `memoize` work, papers whose paths count
  from the top folder are found, a paper that brings only a `.bbl` keeps its
  references, and the default image has more packages, for linguistics, critical
  editions, law, PSTricks and chess.
- **A document that repeats an error without end** no longer stops the compile
  service for everyone.
- **Text is safer** when a server is killed or its disk is full in the middle of
  a pull, a merge or a revert.

**Before you upgrade**
- Make a backup. Going back to an earlier release means restoring it.
- Upgrade the app and the compiler together: with the older compiler image
  **Accessible PDF…** is not offered.
- The beta is on for everybody on your server. `ALDINE_ACCESSIBLE_PDF=0`
  switches it off. With the small compose file, take the new one or add the line
  yourself.
- An accessible PDF takes a few times as long as a typeset and up to 1.5 GB of
  memory in the compiler container. They are made one at a time, and no typeset
  waits for them.

### Added
- Accessible PDF (beta): **Accessible PDF…** in the Download menu and in the
  **Share** dialog makes a copy of your PDF for people who use a screen reader.
  The pages look the same. The structure follows PDF/UA; that is no promise that
  the file meets PDF/UA, WCAG or a law. Many papers still have a place that is
  read in a misleading way, so hear it with **Read aloud…** and, better still,
  have it checked by someone who uses a screen reader before you rely on it. The
  dialog says so, links the guidelines, tells in a sentence whether the PDF is ready
  and lists what is open, first the figures without a description: each with
  its picture, a link to its line and a field. What you write goes into the
  source, as `alt={…}` for a picture, in the options of a TikZ drawing, or in
  a comment above a command of your own. A figure with several pictures needs
  one description, and a command that makes the same drawing in many places is
  asked about once. You can undo it, and your paper
  still typesets without Aldine. Where a formula alone does not tell how to
  read it, such as a raised letter that is a power or a label, the dialog asks,
  and your answer goes into the source as a comment (`% !say q^a = label`).
  Under **Tables** you see which cells of each table are read as names and how a
  cell is heard; tick other rows or columns to put it right. One answer can
  go to all tables built alike, in every file. The same run makes the paper as
  a web page, one file that also suits a phone or large print. A server makes one at a time: the dialog says when you wait in
  line for another one. In a German, French,
  Spanish, Portuguese or Italian paper formulas are read in that language.
  **Read aloud…** shows the paper as a screen reader gets it, each formula beside
  its words, and speaks it with a voice of your browser.
  Guests on a share link can download what was made last. It is on for everybody:
  **Disable accessible PDF (beta)** in the command palette takes it away in one
  browser, `ALDINE_ACCESSIBLE_PDF=0` for a whole server. With an older compiler
  image it is not offered
  ([docs/ACCESSIBLE_PDF.md](docs/ACCESSIBLE_PDF.md)).
- **More TeX packages in the default compiler image**, for 8 MB more to download:
  linguistics (`gb4e`, `qtree`, `linguex`, `expex`), critical editions, verse and
  drama (`reledmac`, `verse`), law, PSTricks with its common packages, chess
  (`xskak`, `chessboard`) and game theory (`sgame`), and the small packages that
  papers in English load for Japanese or Korean (`ascmac`, `kotex`,
  `babel-japanese`). The `-full` image had them.
  PSTricks draws with PostScript, so choose XeLaTeX or LuaLaTeX for it.
- The dry run and the report of the move from Overleaf name each project with a
  `latexmkrc`, which Aldine does not run, and the guide says what to write
  instead ([docs/OVERLEAF_MOVE.md](docs/OVERLEAF_MOVE.md)). The guide also has a
  backup for those who only have the small `docker-compose.yml`, and what was
  compared of the PDFs before and after a move.

### Fixed
- A document that repeats an error without end (such as `lua-ul` under pdfLaTeX)
  no longer stops the compile service for everyone. Its typeset ends after some
  seconds, **Problems** shows the first error, and no log of a gigabyte stays in
  the project.
- The small image of page 1 in the project list is drawn under a memory limit
  (`THUMBNAIL_MEM_MB`, 1024 by default), as the PDF check already was. A PDF made
  for it could take the compiler's memory for up to ten seconds.
- A paper whose main file is in a folder and whose paths count from the
  project's top folder (`\input{paper/sections/intro}` in `paper/main.tex`)
  typesets, as it does on arXiv: text, pictures, styles and bibliographies,
  with every engine. A file beside the main file still comes before one of the
  same name on top, and a paper that typeset before is read as before. The path
  list, the word count, comparisons and exports find the same files.
- A jump from the text to the PDF works in a file named with `../`.
- A paper that brings its references as `main.bbl`, reads them with
  `\input{main.bbl}` and names no `.bib` keeps its citations and its list of
  references. BibTeX ran for it, failed, and left an empty file that was read
  instead. A `.bib` the paper names still comes first, and when that is deleted,
  the paper's own `.bbl` counts again.
- Importing a paper with a `.bbl` and no `.bib` keeps the `.bbl` in the history,
  so that new branches and exports have the references too.
- When BibTeX makes no list of references because the paper names no style,
  **Problems** says so and what to add, instead of naming a log file.
- **`minted` and `memoize` work:** code listings typeset in colour, and pictures
  are kept between typesets, with every engine. The compiler image had both
  packages without the programs they start. A paper that failed on one typesets
  the next time you press **Typeset**.
- What minted reports (an unknown language, a file that is not there) shows in
  **Problems** with its reason; the row ended after "Package minted Error:".
- A `minted` listing has its colours on live pages while you type in it, also in
  a paper that was never typeset. It turned black, with an error, until the
  next full typeset.
- Live pages start for LuaLaTeX documents also where typesets run unconfined
  (`COMPILE_SANDBOX=off`, or a kernel without Landlock). They ended with "This
  document opens too many files for live pages."
- The dry run of the move from Overleaf promised too little time and disk space,
  and after a restart the move said that far too little time was left.
- In a project with manual commits, the ZIP download, the download for
  submission and the export of your account no longer hold half-written files
  when a pull is just bringing in new commits.
- Search, the word count, **Check references**, the check before submission and
  the warnings about results no longer mix files from before and after a pull
  that comes in while they read.
- **Check references** shows the result of a running check also when the server
  did not answer for a moment meanwhile, or asked to be asked less often. The
  panel stopped asking after one failed answer and went on saying that the check
  runs.
- After you sign in again over an open project, the card that says your session
  has ended no longer comes back and stays. An answer from before the sign-in,
  slow on its way, brought it up again.
- For screen readers: what a key just did, such as "Tab now leaves the editor",
  is no longer replaced before it is read out when a typeset ends in the same
  moment.
- The PDF viewer in an assistant's chat no longer makes the browser report a
  blocked `eval`: a library tried whether it is allowed. The viewer worked all
  the same.
- On live pages with LuaLaTeX, what you type on the first page shows about
  0.06 seconds sooner.
- A server killed in the middle of a revert, a branch merge or a reset to the
  git host no longer leaves conflict markers or half-changed files in a paper
  for the next save to commit. The next start puts the files back as they were,
  with everything typed since; then the revert or merge can be done again. A new
  branch whose folder was only half filled at that moment is completed. A
  second kill while that start puts the files back does no harm either.
- When the server's disk is full, a pull, merge, revert or reset that was cut
  off can no longer make missing files count as deleted. The project stays shut
  until its files are back, says why and what to do, and opens by itself once
  there is room, with everything typed meanwhile. Other projects stay open. An
  open tab says "Not saved" and why until then, and the project can be deleted
  for good to free the room. The same holds when only git was killed, whose
  lock file no longer keeps the project from opening.
- Reverting a change follows the paper's `.gitattributes`: a figure marked
  `binary` is no longer merged line by line.
- With the server on a Mac, files whose names have an accent, such as
  "Einführung.tex", are saved to the history before they are deleted, so the
  deletion can be undone with their latest text. New commits also reach such a
  file while it is open, instead of being overwritten by its next save.
- Also on a Mac: a paper pushed from Linux with such a name can be pulled,
  merged, reverted and reset again when nothing in it was edited. Aldine took
  the file for one that is in no commit, and advised deleting it. A push that
  only spells the accent another way comes in too, and two people in such a
  file always write in the same text. Edits made offline, comments and the
  choice of the main document stay with the file.
- Names with invisible characters are checked like the names they look like.

## [1.29.0] — 2026-12-28

A whole self-hosted Overleaf can now move to Aldine, universities can sign in
with the accounts they have, and text that people type is much harder to lose.

**What is new, in short**
- **Move from Overleaf:** one command brings people, rights, files, history,
  comments and tracked changes. A dry run comes first, and Overleaf is only read
  ([docs/OVERLEAF_MOVE.md](docs/OVERLEAF_MOVE.md)). It has not been tried with a
  real Server Pro yet, and Aldine does not run a project's own `latexmkrc`: a
  glossary that depends on one is missing from the PDF.
- **Sign in with LDAP, Active Directory or SAML 2.0**, for Shibboleth and
  DFN-AAI for instance ([docs/LDAP.md](docs/LDAP.md),
  [docs/SAML.md](docs/SAML.md)). Tried with OpenLDAP and Keycloak so far; tell us
  how it goes with yours.
- **For administrators:** how long sign-ins last, sign out everywhere, a sign-in
  log, encrypted keys, and one setting that keeps the server from asking any
  outside service.
- **Papers with `thmtools`, `thm-restate` or `cleveref` typeset right again.**
  LaTeX of June 2026 broke theorems that share a counter, and their names in
  `\cref`. Many mathematics papers were affected.
- **What changed since you last looked**, for the paper and its comments, and
  **decisions**: questions that only a person can answer, with their options.
- **Answer your reviewers:** paste their comments and get a response letter with
  room for every answer and page numbers that stay current.
- **Autopull:** commits from GitHub, GitLab, Gitea or Forgejo come into the open
  editor by themselves.
- **Live pages** (experimental, off): the page you write on changes while you
  type.
- **Typed text is safer:** a full disk, a killed server, a lost connection, a
  renamed or deleted file, a pull or a branch switch could each lose the last
  words. They are kept now, or the editor says what is not saved.

**Before you upgrade**
- Make a backup. Going back to an earlier release means restoring it.
- Look through your `.env`. About 60 settings that the full compose file dropped
  without a word now take effect. With `ALDINE_ATTESTATION_SECRET` in it, marks
  and sign-offs made without that key stop counting.
- Take the new compose file, or add `stop_grace_period: 120s` to the app in your
  own, so that a stop has time to save open documents.
- If a proxy adds a script to your pages (web analytics, for instance), name its
  origin in `ALDINE_CSP_ALLOW`, or browsers block it from now on. With plugins of
  your own nothing is blocked yet; the log says what to do.
- The first start deletes answered invitations to addresses without an account,
  and the log names sign-ins from now on, with a shortened network address
  ([what the first start does](deploy/README.md#what-the-first-start-of-1290-does)).
- In new projects, assistants can suggest changes and no longer accept them. The
  owner can allow it in **Project settings**.
- People new to your server get their system's light or dark theme. If your logo
  is light on transparent, set a dark one as `ALDINE_INSTANCE_LOGO` and the
  light one as `ALDINE_INSTANCE_LOGO_DARK`.

### Added
- Sign in with LDAP or Active Directory: people use their university's
  username and password, over an encrypted connection with your own
  certificate authority if you have one. Groups can say who may use Aldine and
  who administers it. Wrong passwords stop at Aldine before the directory
  locks the person out. Off until `LDAP_URL` is set
  ([docs/LDAP.md](docs/LDAP.md)).
- Sign in with SAML 2.0, for Shibboleth, DFN-AAI and Keycloak: signed
  requests, encrypted assertions, groups and sign-out at the identity
  provider. Off until configured ([docs/SAML.md](docs/SAML.md)).
- Both take the settings of Overleaf Server Pro under almost the same names;
  each guide has a table from old to new. Someone who has an Aldine password
  can connect either in **Account settings**.
- Undo an accepted suggestion: the undo key right after **Accept** takes the
  suggestion back out of the text and opens its thread again, also in a file
  you do not have open. It used to undo what you had typed before. The notice
  has an **Undo** too. If the accepted text was changed since, or letters were
  typed right against it, it stays and Aldine says so. With accounts, only the
  person who accepted a suggestion can undo it, until they close or reload the
  page.
- When someone leaves: `ALDINE_SESSION_MAX_DAYS` and `ALDINE_SESSION_IDLE_DAYS`
  set how long a sign-in lasts (still 90 and 30 days unless you change them), and
  with `ALDINE_TOKENS_NEED_SIGNIN_DAYS` access tokens and assistants stop once
  their owner has not signed in for that long, until they do. On `/admin`,
  **Manage → Sign out everywhere** ends a person's sessions, and their tokens if
  you want, without locking the account. **Disable account** locks it, as before
  ([deploy/README.md](deploy/README.md#when-someone-leaves)).
- A comment whose text was deleted can be put on other words: select them and
  press **Attach to the selected words** on its card. The card keeps the words
  it was first made on. A suggestion moved this way is neither shown as an edit
  nor applied there.
- `ALDINE_SECRETS_KEY` encrypts the keys people leave for Zotero, GitHub, GitLab,
  Gitea and Forgejo in the datastore, and so in backups. Keys already stored are
  encrypted at the next start. Without the setting everything works as before,
  and the log and `/admin` say how many keys are stored readable. If the value is
  lost, Aldine still starts, says which keys it cannot read, and people connect
  again ([deploy/README.md](deploy/README.md#keys-of-outside-services)). To go
  back to an earlier release, make the keys readable first, as described there.
- **Move to…** in the menu of a file or folder moves it without dragging, also
  by keyboard and on a phone. It lists the project's folders and the top
  level, and offers Undo.
- Move a whole self-hosted Overleaf to Aldine with one command: people,
  rights, files, history with authors and times, version labels, comments and
  tracked changes. A dry run says what would move, what cannot, how long it
  takes and how much disk it needs. The move goes on after a crash, a second
  run brings only what is new, and at the end both sides are compared in a
  report. A tracked change from Overleaf has two buttons in Comments and on
  its card in the text: **Keep** leaves the text as it is, **Undo** takes the
  change back. The undo key takes either of them back. It reads Overleaf 3.5
  and later, also with its files in S3 once they are copied to a folder; from
  older versions everything but the history comes over. Overleaf is only read.
  Passwords do not come over;
  people sign in with your sign-on or set a new one. A second command writes
  every project as a ZIP that Overleaf takes by upload, with lists of what
  does not go back ([docs/OVERLEAF_MOVE.md](docs/OVERLEAF_MOVE.md)).
- Live pages (experimental, off): the page you are writing on changes while
  you type, also in a thesis or book of several hundred pages. The usual
  typeset still runs behind it and makes the PDF you download. New labels,
  citations and headings get their numbers with that typeset. It works with
  pdfLaTeX, LuaLaTeX and XeLaTeX. Switch it on in the command palette with
  **Enable experimental live pages**; `LIVE_PAGES=off` in the compiler
  container keeps it off for everyone ([docs/LIVE_PAGES.md](docs/LIVE_PAGES.md)).
- What changed since you last looked: when you come back to a project that
  others changed, a line over the editor says so, for example "3 changes by
  Ada and an assistant since Tuesday". **Show changes** lists them file by
  file with who, when and the changed words, each with a button to its place
  in the text, and the new comments and decisions. The line comes up when you
  open the project or return after at least ten minutes; what others do while
  you work waits until then. It stays, also after a reload and on your other
  devices, until you press **Mark as seen** or have reviewed the assistant's
  edits and nothing else is new. Your own edits never bring it up,
  and nobody else can see when you last looked. It needs accounts. Assistants ask the same with the new
  read-only tool `changes_since`
  ([docs/SINCE_LAST_VISIT.md](docs/SINCE_LAST_VISIT.md)).
- Deleting your account no longer deletes what you wrote with others. A project
  that someone else can edit goes on, and the first person on its share list
  who can edit becomes the owner, or whoever came in first through a link that
  allows editing. **Delete account** shows the new owner of each project
  before you confirm, and names projects that anyone who has their address can
  still edit. The new owner gets an email. Projects nobody else can
  edit, and those in your trash, are deleted as before. Administrators can
  choose the same for an account they delete
  ([deploy/README.md](deploy/README.md#what-people-do-themselves)).
- When an administrator gives a deleted account's projects to another account,
  the git tokens stored on them are removed, like the Zotero links.
- Home says what is new in a paper's comments since you last looked, for
  example "2 new comments, 1 open question", so a co-author's comment that
  mentions nobody is no longer missed. The line opens the paper on those
  comments. It counts what the line over the editor counts, on the branch the
  paper opens on, and goes when you press **Mark as seen**. It also goes once you have
  opened every new comment in one visit and nothing else is new, which now takes the line
  over the editor away too. Papers you have not opened yet show nothing. It
  needs accounts ([docs/SINCE_LAST_VISIT.md](docs/SINCE_LAST_VISIT.md#on-home)).
- With accounts, the saves after a rename, an accepted suggestion, an added
  reference, a Replace all or a delete in a project that commits by hand, and
  the commits of a Zotero sync and of a merge or pull someone asked for, name
  the person who did it. A Zotero sync that the page starts by itself names
  nobody in the history, and Home keeps the last edit a person made.
- Decisions: an assistant (or a person) can put a question to the project's
  people that needs their judgement, with why it matters, two to four options
  and what follows from each, and what waits on the answer. Open ones are at
  the top of the Comments panel and in **Needs your attention** on Home, the
  ones that hold up most first. Pick an option or write your own answer, add a
  reason if you like, and press **Decide**. Only a signed-in person with edit
  access can decide; an assistant reads the answer on its next visit. If the
  branch the question was asked on has a `DECISIONS.md`, the decision is added
  to it with date, reason and your name. An answer you have begun stays in this
  tab until you decide, discard it or sign out, also when someone else decides
  first. To ask yourself, choose **Ask for a decision…** in the command
  palette. A decision shows on every branch of the project and outlives the one
  it was asked on. Assistants ask with the new tool `ask_decision`, at most five open
  at a time per person and project
  ([docs/AGENT_API.md](docs/AGENT_API.md#decisions)).
- Typeset a response letter, a cover letter or a supplement without making it
  the main document: open the `.tex` file (it needs its own `\documentclass`)
  and choose **Typeset response.tex** in the Typeset options or the command
  palette. The preview says which document it shows; Typeset and auto-typeset
  work on that one until you choose **Back to main.tex**. Your browser
  remembers the choice, and your co-authors' previews do not change. Home,
  the word count, the checks before submission and the download for
  submission stay with the main document (#547).
- Page and line numbers such a document reads from another one in its folder
  (`\externaldocument`, with xr, xr-hyper or zref-xr, also inside a macro of
  your own) are current: the other document, and any it reads from, is typeset
  first. When its numbers change later, the PDF you see says that it may be out
  of date. If the other one has errors or is in another folder, a warning says
  that its numbers may be wrong or missing. Numbers that Aldine cannot show to
  be current always come with a warning that says what to do, for example when
  the other document was renamed or deleted, or when both `\include` the same
  chapter. A main document that reads from another one gets a warning when
  that one changed after its last typeset.
- Agent API: `compile` and `get_pdf_url` take `root_file`, a document to use
  instead of the main one.
- When typesetting fails in a file that someone else who can edit has open, the
  Problems panel says so.
- **Start a revision round…** (Typeset options, More, the command palette)
  turns the reviewers' comments into a response letter. You paste the text,
  check and correct how it was split into points, and get `response-1.tex` next
  to the main document, with every reviewer's words quoted exactly and room for
  each answer. Requests in the editor's letter become points too, a passage that
  might ask for something is marked, and a point with several requests can be
  split in one step. Your browser keeps a draft until the letter is written. The
  letter is plain LaTeX with its own small style file, so it also works outside
  Aldine. It reads well printed in black and white, and no heading is left alone
  at the foot of a page ([docs/REVISION.md](docs/REVISION.md)).
- Projects with such a letter have a **Revision** panel: the points by reviewer,
  which are open, who answers them, and a click to the answer. It reads the
  letter, so there is no second list to keep up to date. **Typeset letter** shows
  its PDF.
- An answer can name a place in the paper with `\changedat{label}`, and the
  letter prints its page, or page and line, from the paper as it is now. A place
  that does not exist is marked. **Refer to this place in the letter** (command
  palette, Revision panel) sets the label at your cursor in the paper and copies
  the `\changedat` for your answer.
- **Typeset changes since a version…** in the command palette starts the PDF
  with changes from a git tag or a named checkpoint. History shows tags.
- Labels set with `\linelabel` are offered in completions and listed for
  assistants. A `\label` in a comment no longer is.
- **Autopull**: new commits on GitHub, GitLab, Gitea or Forgejo come into
  everyone's open editor by themselves, so one of you can work on the
  repository locally while the others write in the browser. The owner turns it
  on in the branch menu, under Autopush; it is off in every project until then.
  The server looks every 30 seconds while someone has the project open, and
  less often when no tab is in view or the host does not answer. Edits on both
  sides are merged. When both sides changed the same lines nothing changes, a
  message says so once, and **Pull** opens the choice you know. In a project
  that commits by hand, a file with uncommitted changes waits for your Pull.
- A project with Autopull on also stays current while nobody has it open: what
  someone pushed is on Home, in **What changed since you last looked** and in
  the files an assistant reads, without anyone opening the paper first. The
  server asks the git host about every 15 minutes, and every hour for a project
  untouched for a week; after 30 days without an edit, a pull or anyone opening
  it, it stops until someone does. A conflict changes nothing and waits for the
  next person who opens the project. When the host refuses the account that
  linked the project, the server stops asking, and the branch menu says why;
  assistants get the same from `sync_status`. Settings: `AUTOPULL_CLOSED_MS`
  (`0` turns it off), `AUTOPULL_CLOSED_DAYS`, `AUTOPULL_CLOSED_AT_ONCE`.
- The GitHub, GitLab or Gitea account of someone who has lost access to a
  project no longer syncs it for others. Until now, after the person who linked
  the repository was removed from the project, Autopull, Autopush and the Pull
  and Push of members without an account of their own went on with that
  person's token. Autopull and Autopush now pause, and the branch menu says
  why; the owner can add a token for the project in **Git access**. Members
  can connect an account of their own to pull and push. A token stored on the
  project keeps working, and so does a project linked before sign-in was
  switched on.
- When the git host rejects the token Autopull uses, the notice says whose
  token it is. It said "your token" to everyone.
- A pull made while nobody has the project open never pushes. What it merged or
  committed reaches the git host with the next commit someone makes, when
  Autopush is on.
- A pull the server is killed in is taken back at the next start and then done
  again. Half-written files could be saved to the history as an edit before.
  A file someone has written since stays as it is.
- A pull or fetch the server was killed in no longer blocks every later pull:
  all lock files it left are removed, not only some. None is removed while a
  git process is still at work in the project.
- An autosave no longer fails when someone's browser asks for the uncommitted
  files at the same moment. The edit was on disk, but reached the history only
  with the next one.

- Comment on words you select in the PDF: choose **Comment** as you do in the
  text. The comment sits on the source those words were typeset from, and the
  PDF stays where it is. Before, Aldine said that nothing was selected. When it
  is not sure where the words stand in the source, because the text has changed
  since the PDF was made or a macro or the bibliography printed them, it says so
  and adds no comment.
- Download for submission can put all files at the top level of the ZIP, for
  submission systems that cannot read folders. Editorial Manager is one; many
  Elsevier and Springer journals use it. Tick **Put all files at the top level**
  and Aldine rewrites the paths in the exported copy, from `\input` and
  `\includegraphics` to your own packages, and gives files new names where two
  would clash; the dialog lists them. The project does not change. You get this
  ZIP only when it typesets to the same PDF. If it does not, for example
  because a command builds a path, the dialog gives the reason, names the path
  and its line, and offers the ZIP with folders. The box starts empty, since arXiv accepts
  folders. Assistants use `flat` in `export_submission`.
- `ALDINE_OUTSIDE_SERVICES=off` keeps the server from asking any outside
  service: literature search, DOI and arXiv look-up, Zotero, reference look-ups,
  profile pictures, publishers' templates, the AI error fix and public git
  hosts, all with one setting. What cannot work then is taken off the page. Your
  identity provider, mail server and own git host stay, and so does an AI
  service of your own in `ALDINE_AI_BASE_URL`
  ([docs/OUTSIDE_SERVICES.md](docs/OUTSIDE_SERVICES.md), with every host).
- `ALDINE_ACCESSIBILITY_URL` links your accessibility statement beside the
  privacy policy, legal notice and terms. Public bodies in the EU have to
  publish one.
- The server log has a line for each sign-in, refused sign-in, sign-out and
  change of password, with the reason of a refusal. It names the account by its
  id, which **Manage** on `/admin` now shows, and the address of the network and
  not of the person (`ALDINE_SIGNIN_LOG_ADDRESS`: `short`, `full` or `none`).
  An address without an account is not written down, nor is any secret
  ([deploy/README.md](deploy/README.md#the-sign-in-log), also on how long the
  lines stay).
- Pages carry a Content-Security-Policy: they run scripts from your server only
  and connect to no other, so text that finds its way into a page as code does
  not run. The PDF viewer in an assistant's chat and aldine.dev have one too.
  **With plugins of your own**, also a bundled one you changed, nothing is
  blocked yet: browsers name in their console what would be, and the log says so
  at start. Put the origins they need into `ALDINE_CSP_ALLOW` and set
  `ALDINE_CSP=on`. **If a proxy adds a script to your pages**, name its origin
  too, or set `ALDINE_CSP=report`
  ([deploy/README.md](deploy/README.md#all-configuration)).

### Changed
- Someone who can view or review a project, and not edit it, starts on the PDF
  instead of the LaTeX source, on a computer and on a phone. Without a PDF they
  start on the text as **Visual** shows it. **Show the text**, the layout
  buttons and the Editor/PDF switch bring up the text, and the browser remembers
  what they choose. Links to a line or a comment still open that place.
- On a phone, the pane you choose with the Editor/PDF switch is still there
  after a reload. A project without a PDF opens on the text all the same.
- The first start after this update deletes old invitations whose address or
  ORCID iD belongs to no account (any more): those that were accepted or
  declined, and those withdrawn whose time has run out. They kept the address of
  people who had deleted their account. Open invitations and everybody's access
  stay
  ([deploy/README.md](deploy/README.md#what-the-first-start-of-1290-does)).
- After a restart or an update of the server, a project opens with its last PDF
  again, before anyone typesets it. `compile-status` names it as `lastPdf` when
  the server no longer remembers a run.
- For reviewers the toolbar's comment button says **Comment**, and on a phone
  the notice says where to find it: **Comment on the selection** in the … menu,
  which the PDF's own … menu has now too.
- A comment stays with its sentence when words of it change, the first and
  the last one included, and its card says that the text was changed since. It
  used to lose its place. A suggestion on a text that was changed is still not
  applied. Assistants see such a comment with its line, `place: changed` and
  the text as it reads now.
- Aldine sends its own scripts and styles compressed, also without a reverse
  proxy that compresses, and browsers keep them until an update changes them.
  The first visit loads faster on a slow connection, and later visits no longer
  ask the server about each file.
- A person accepts suggestions: in new projects, an assistant connected
  through MCP can suggest a change but no longer accept one. Its
  `accept_suggestion` answers `person_accepts` and changes nothing. The owner
  can allow it with **Project settings → Let assistants accept suggestions**;
  an assistant or an access token cannot. In projects you already have nothing
  changes until the owner switches it off there. A copy of a project starts
  with it off. An assistant with edit access can still change the text itself
  ([docs/AGENT_API.md](docs/AGENT_API.md#who-accepts-suggestions)).
- People new to Aldine get the theme their operating system asks for (**Match
  system**) instead of dark. A theme you chose stays. Without a choice it stays
  dark if you have opened a project in this browser before; a browser that only
  ever showed the sign-in page or the project list counts as new, and so does
  one whose data for Aldine was cleared. If your instance shows its own logo and
  the file is light on transparent, new visitors can now see it on a light page:
  set a dark one as `ALDINE_INSTANCE_LOGO` and the light one as
  `ALDINE_INSTANCE_LOGO_DARK`.
- **Share** in the editor's toolbar has the quiet fill of the other text buttons.
- The pages of the PDF preview fill the pane instead of lying on a darker
  margin, so the text is larger at the same pane width. **Project settings →
  Editor → Appearance → Margin around PDF pages** brings the margin back in
  this browser.

### Fixed
- The check for hidden text in a PDF works with a compiler run from a checkout
  on Linux with Node 24, where typesets are confined. It said that it had
  checked the PDF and had looked at no page. The check also has the memory
  `PDF_CHECK_MEM_MB` gives it, 1024 MB: address space that Node sets aside and
  does not use counted for half of it.
- A compiler that was killed while it typeset clears that run's temporary folder
  away when it starts again. Each one stayed until the container was replaced.
- Papers that load `thmtools` or `thm-restate` and let two kinds of theorem
  share one counter, as `\newtheorem{claim}[theorem]{Claim}` does, typeset
  without "Command \c@claim already defined" again. LaTeX of June 2026 brought
  the error. Numbers and names in the PDF stay as they were.
- `\cref` names theorems again. With `amsthm`, a reference to a claim, a
  conjecture or any other theorem that `cleveref` has no name of its own for
  printed "?? 1" instead of "claim 1", with only a warning. This too came with
  LaTeX of June 2026. A name set with `\crefname` is used as before, and
  several claims in one `\cref` still need one: `cleveref` makes no plurals.
- A click on a heading in the **Outline** no longer does nothing now and then:
  the list could scroll to the heading the caret is in between the press and
  the release.
- **Check references** no longer keeps saying "Could not read the reference
  check" after the server answers again: the panel drops it as soon as it is
  shown and has read the check.
- `\bibliography{./refs}`, `\bibliographystyle{./bst/style}` and names that
  begin with `../` work: BibTeX looked for them in the output folder, so the
  references stayed "?".
- **Typeset with XeLaTeX and a font that has these characters** changed only
  the engine when the main file was not open and had to load first. It now
  changes the preamble too.
- A comment or suggestion on one of several passages that read alike, such as
  entries of a bibliography, keeps its place when only its text can say where
  it is, for example after a backup was restored without the editing history.
  Any edit elsewhere in the file made it say that its text was changed or
  deleted.
- A comment on one of several equal lines in a row, such as rows of a table,
  keeps its place when somebody writes in one of them. It said that its place is
  not clear any more.
- A mark on nothing but a line break, beside another empty line, is no longer
  put on the wrong one of the two after one of them went. It says that its place
  is not clear.
- Settings in `.env` that `deploy/docker-compose.full.yml` dropped without a
  word now reach the server: every setting `deploy/README.md` and `docs/` offer
  for `.env`, about 60 more than before. Among them are `ALDINE_ADMIN_EMAILS`,
  `ALDINE_TRASH_DAYS`, `OIDC_LOGOUT`, `ALDINE_REFERENCE_CHECK`,
  `ALDINE_AVATARS`, `ALDINE_ALLOWED_ORIGINS`, `ALDINE_PRIVATE_GIT_HOSTS`,
  `ALDINE_SUPPORT`, the quotas and the rate limits. **Look through your `.env`
  before you update:** a line that did nothing until now takes effect. One needs
  care: with `ALDINE_ATTESTATION_SECRET`, marks and sign-offs made without it
  stop counting, so take the line out if you want to keep them. The runner's
  overlay passes on its limits too, and a test keeps the docs, the code and the
  compose files together.
- Answered invitations no longer keep the email address of a deleted account.
  Those left by earlier deletions are dropped at the next start.
- While the typesetting service does not answer, the last PDF stays on screen,
  with a note that it is out of date and **Try again**. It went away.
- With `COMPILE_SANDBOX=require` on a server that cannot keep projects apart,
  `/admin` and the compiler's log say that nothing is typeset, and why. They said
  that anyone could read every project, which is what the setting prevents.
- `ALDINE_MCP_TYPING_GRACE_MS=0` turns off the guard that holds an assistant's
  edit back where somebody is typing, as [docs/AGENT_API.md](docs/AGENT_API.md)
  says. It was taken for the default of 8 seconds.
- The note over the PDF no longer tells a guest that it is being typeset again
  or which key to press.
- Marking words in the PDF while a typeset ends no longer jumps the selection
  to the top of the page, so **Comment** no longer takes the wrong words. The
  new pages wait until you let go of the button, and the words stay selected
  if they read the same there.
- A right click in the PDF no longer makes **Comment** forget the words you
  selected there.
- On PostgreSQL, a comment near an emoji is saved. Where the text kept around
  the comment ended in the middle of the emoji, the database refused it.
- **Show**, after you add a comment or a suggestion with the sidebar closed,
  goes to the new thread and marks it, instead of opening the top of the list.
- **Revert these changes** and **Undo this change** in History no longer refuse
  everything because someone typed a word in the same paragraph of plain
  text. The change goes and the typed words stay. A table, list, formula,
  comment or command is taken back whole or, if someone edited it since, left
  whole, and so is anything that what stays still needs, such as a label. A
  list says which places stay and why, and opens them.
- An assistant's edit above the part you are reading no longer moves the text
  under your eyes, in source and in Visual.
- After the typesetting service was stopped in the middle of a run, the note
  over the PDF no longer calls the pages of that run the last successful
  typeset. It says they are from an earlier one.
- On a phone the note over an old PDF names the **Typeset** button instead of a
  key.
- Links in the source are easier to read on the line you are on in the dark
  theme, and so are comments you have selected.
- In Visual, Backspace and Delete no longer take hidden markup, such as the
  start of a heading, when a slow computer had not finished reading the last
  edit.
- In Visual, the focus stays in a table after you add a row or column by
  keyboard on a slow computer.
- In **Rename**, `/name` moves a file to the top level and a name with a slash
  at the end moves it into that folder. Before, `/name` closed the field and
  did nothing.
- On a slow connection, a rename that finished late closed the name field of the
  next file you were already renaming. It stays open now.
- A project uploaded with old generated bibliography files, such as
  `main-blx.bib` from biblatex or `mainNotes.bib` from REVTeX, gets its
  citations and footnotes again. BibTeX read the old file instead of the one
  the typeset had just written, so citations could stay undefined.
- When someone renames or moves the file you are typing in, or its folder, your
  tab goes on in the renamed file. The cursor, the scroll position and Undo
  stay, every word arrives once, and a short notice says who renamed it to what.
  The same goes for a tab that was offline meanwhile. Files open in the tabs
  behind it follow as well; their Undo starts afresh. Before, `main.tex` opened
  instead, what you typed next went nowhere, and the message said that the file
  had been removed.
- When someone deletes the file you are in, its text stays on screen, read-only,
  with a line that says who deleted it, and buttons to download it, to open
  History, where the deletion can be undone, and to close it. If the file comes
  back, you go on typing in it; what you typed meanwhile was not added, and a
  notice says so. If its name is given to a new file, the deleted text stays,
  with a button that opens the new file. After a pull, a file that is gone is
  shown the same way, as "deleted or renamed": the server cannot tell which.
- Undoing a deletion brings back the words a co-author typed while the file was
  being deleted. They were taken out of every open tab.
- A file that is renamed or deleted while the server's disk is full, right after
  its last tab closed, no longer loses the latest edits to it: the rename is
  refused until there is room, and a deletion says that it cannot be undone.
- Undo and Redo do nothing in a file you cannot edit. They changed the text
  behind the screen, so that later edits landed in the wrong place.
- A double-click in the PDF on text from a file that was renamed since opens it
  under its new name. For text from a file that is gone, or from outside the
  project, it says so; it jumped to that line of the file that was open.
- The question whether to download edits that could not be saved no longer has
  a button in focus when it opens: a space or Enter meant for the text answered
  it. Press Tab to reach its buttons.
- On a Mac, a file whose name has more than 255 bytes but not more than 255
  letters, such as a long name with umlauts, opens.
- When the latest edits to a file cannot be saved to the project history,
  deleting the file asks first. It went at once, and **Undo** brought back an
  older text. Over the API, a deletion that loses unsaved edits says so in its
  answer (`warning` and `reason`).
- A project whose deletion for good stopped halfway no longer keeps text that
  could not be saved in the server's memory until a restart.
- Renaming a file or folder to a place inside a file, a folder into itself
  written in other capitals, or to a name too long for the server's disk is
  refused with the reason. It answered "Internal server error", and could
  leave an empty folder.
- Text typed while the server's disk is full, or its folders are read-only, is
  no longer lost. The editor said "Saved" although nothing could be written,
  and closing the last tab threw the text away, even after there was room
  again. The server now keeps such a document in memory, also when nobody has
  it open, and tries again every few seconds until it is stored. After a
  second failed try every tab that has the file open says **Not saved**, tells
  you to keep the tab open and to tell whoever runs the server (choose it to
  read that on a phone or with the keyboard), and asks before it closes. If
  something else changed the file meanwhile, both changes are kept. Stopping the server while the disk is still full loses what only
  the server had ([deploy/README.md](deploy/README.md#when-the-disk-is-full)).
  Files and folders can still be deleted then, to make room. The app says
  before you confirm that the latest edits to them go too, and offers no Undo
  that would bring back only the older text.
- Text you type offline is no longer lost without a word when you can only review
  or view the project by the time you are back, or when a guest link became
  view-only. The text stayed on your screen, reached nobody, and was gone after
  a reload. Aldine now asks, once the server has answered that it does not take
  the edits, whether to download your version or discard it, also for the file
  you are in, and then shows the text the project has. If you put the question
  off, **Edits not saved…** brings it back. If you can edit again before you
  answer, the edits arrive by themselves, once, also those in a file you have
  left. The same holds for keys you press while someone takes your edit access
  away.
- When the server stops without warning within seconds of your last edit, the
  editor no longer keeps quiet about it. "Saved" was shown although the server
  had the text in memory only, and closing the tab then lost it. While the
  connection is gone and the last edits may not be stored, the line now says
  **Maybe not saved · reconnecting** and closing the tab asks first. Keep the
  tab open, and the edits are stored once the server is back, also those in a
  file or on a branch you have left. The tip on "Saved" says whether your latest
  edits are still being saved. An ordinary restart of the server saves
  everything, as before.
- Text typed without a pause is saved every 8 seconds at the latest. It could
  take more than 9.
- A file that is deleted and restored within seconds while its edits are not
  saved connects again. Its tab stayed at "Not saved" for good. If the server
  does not open a file for longer, **Edits not saved…** offers your version as
  a download.
- When git changed several open files at once and one of them could not be
  stored, the others no longer put their old text back over the change.
- A file whose folder was replaced by a file, or that became a folder itself,
  no longer stops saves, typesetting and pulls in its whole project. What was
  typed in it is kept beside it as `<name>-unsaved-edits`.
- A project opened during such a failure no longer looks empty, with an
  invitation to create a first file. The page says "The file list could not be
  loaded", has a **Try again** button, and opens the project by itself once it
  can. Assistants are told that the disk is the problem, not that the project
  or the branch is missing.
- Accepting a suggestion typesets the PDF again when auto-typeset is on, as your
  own typing does. The preview used to keep the old wording under a green dot.
  Several accepts in a row start one typeset.
- "Preview is from the last successful typeset" no longer stands over the pages
  of a typeset that had errors. The preview now says when its pages come from
  one and that text or figures may be missing, also to someone who only opens
  the project.
- After **Reopen** the list of comments scrolls to the card, which moves back
  among the open ones. The focus could be on a card off the screen.
- Accept no longer leaves a reply behind. With text in the reply box the button
  says **Reply and accept**: the reply goes first, and if it cannot be saved
  the suggestion stays open. So does one that was rewritten since you saw it.
  Accept on a suggestion's card in the text says so
  when a reply to it is not sent.
- Redo works after an undo of an accepted suggestion that went through only
  with **Try again**.
- **Not saved** stays when the server's disk is full and you lose the right to
  edit at the same moment. It went away although your last edits were only in
  the server's memory.
- On a phone, press **Maybe not saved** or **Not saved** in the line over the
  text to read what happened and what to do. The explanation was only in a tip
  that a phone does not show. It goes away once it is no longer true.
- Someone who can only view a project is no longer told that their edits will
  be saved while the connection is gone. The tip says when changes by others
  show again.
- The message about a file you renamed or deleted yourself says "in another
  window or on another device". It named only the window, also when you did it
  on another computer.
- When someone deletes a file you have open in another tab of the editor, a
  message says who deleted which file. The tab closed without a word.
- A link to a file that was renamed or moved since opens the file under its new
  name. It said that the file is not in the project. A link to a deleted file
  says who deleted it, and no longer opens another file of the same name in a
  different folder.
- A typeset that ends without a PDF, for example because of a misspelt `\input`
  file, no longer takes the last PDF away from people who open or reload the
  project. They see it, marked as an earlier one, with the error beside it. With
  XeLaTeX such a typeset used to replace the PDF by one that ended at the error.
  For assistants the result of that typeset still has no PDF; `get_pdf_url`
  links the kept one and says with `pdfStale` that it is an earlier one.
- "Missing $ inserted" comes with advice that fits its cause: a name such as
  `stop_day` needs `\_`, an amount such as `$5` needs `\$`, a formula lacks its
  `$`, or a formula contains an empty line. When the text does not settle it, the hint names the possibilities. The
  old hint could turn a visible error into a misprint.
- A brace that is never closed in an `\input` file leads to the line where it
  was opened, not to the `\input` line in the main document. When that line is
  only likely, the hint says "Probably". When a bare `%` hides the closing brace,
  as in `\emph{grows by 40% in summer}`, the hint says so and names `\%`.
- A PDF that lacks characters because the font does not have them no longer
  counts as a plain success. The status says "Characters missing", and the list
  of problems opens and names the characters and the lines they stand in. This
  holds for XeLaTeX, LuaLaTeX and pdfLaTeX; pdfLaTeX does not say which
  character it was.
- A bare `%` after a number, as in "40% of the platform", hides the rest of the
  line from the PDF. The list of problems now has a warning with the hidden
  words and the repair, `40\%`. It looks for English sentences that go on
  behind the `%`, and **Ignore** removes it.
- The list of problems stays readable when a co-author has the file with the
  error open. The line that says so was squeezed into a column a few letters
  wide.
- Typing right after the shortcut for searching the project goes into the
  search field, also on a slow or busy computer. The first letters could land
  in the document and replace the selected word.
- Resolve no longer leaves a reply behind. With text in the reply box the
  button says **Reply and resolve**: the reply goes first, and if it cannot be
  saved the comment stays open and the text stays in the box. The × on a
  suggestion's card in the text says so when a reply to it is not sent.
  Afterwards the focus is on the next open comment, so you can work through
  them with the keyboard.
- The card of a suggestion in the text shows Accept only to people who can
  change the project, as the Comments panel does. A reviewer saw it and was
  refused. The × stays for reviewers; someone who can only view the project
  sees neither.
- On a phone, **Close** in a change opened from History is on the screen. The
  three buttons were wider than the phone and Close, with the focus on it, was
  cut off.
- “Server admin” is in the account menu and the command search right after an
  administrator signs in. It was missing until the page was loaded again. If
  the server does not say what an account may do, a message says so and offers
  **Try again**.
- LaTeX comments are easier to read in the light and the dark theme, also on
  the line with the cursor. While you search in a file, a match shows its text
  in the normal text colour, because commands, labels and comments were hard
  to read on the yellow.
- Selecting text in the PDF preview works from the first letter of a line. A
  drag that began on its edge often selected nothing.
- Text typed just before the server was killed no longer disappears. When a
  hard stop (a crash, a container out of memory) fell in the middle of a save,
  the next start took the older file for the right one and deleted the newer
  typing, also in tabs that were still open. The save is now finished at the
  next start. If the file was changed by something else in between, both
  changes are kept.
- A project whose pull was cut off by a hard stop no longer opens while the git
  of the stopped server is still moving its files. Typing could be merged into
  half-written files. It opens by itself as soon as that git has ended; other
  projects are not affected.
- A project that is still shut after such a stop says so within a few seconds,
  in the browser and to assistants, instead of loading without an answer, and
  the page opens it by itself when it is ready. It can be moved to the trash
  meanwhile.
- A first typeset of a paper whose `\include` files are in folders, one or
  several, no longer stops with "I can't write on file"; the download for
  submission failed the same way.
- Typesetting works again after switching to a branch whose preamble loads
  other packages, or after taking a package out. Commands the old package had
  left in the `.aux` file made every later typeset fail until someone chose
  Typeset from scratch.
- A project imported from GitHub, GitLab or Forgejo starts with the engine its
  latexmkrc, `% !TEX program` line or packages ask for, as an imported ZIP
  already did. Papers that need XeLaTeX or LuaLaTeX failed to typeset until
  someone changed the setting. For both, a latexmkrc counts only in the main
  document's folder and those above it, not one that belongs to another
  document, such as a talk.
- Typeset changes since a version reads included files as TeX does: a comment
  on the last line of a file without a final line break no longer swallows
  what follows, and `\endinput` on a line of its own, outside conditionals and
  verbatim text, ends that file instead of the document. Text right after an
  included file no longer starts a new paragraph.
- Typeset changes since a version marks revised tables: when a paper loads
  `graphicx`, a changed rule (`\hline` to `\toprule`), a new row that starts
  with `\multicolumn` or a deleted last row gave a TeX error and a broken table.
  A deleted row now keeps its cells instead of running into the next one.
- Typeset changes since a version prints the reference of a citation you
  removed, also when its entry is gone from the `.bib`; it read `[?]`. The entry
  stands unmarked in the marked-up PDF's reference list, not in your paper, so
  numbered references there can differ from the paper's own.
- Typeset changes since a version could print private notes: text that was
  switched off in the earlier version, such as `\iffalse … \fi` within a line or
  `\ifnotes` with `\notesfalse`, came out as deleted text once it was gone or
  rewritten. Look through marked-up PDFs you made with earlier versions of
  Aldine before you send them on. Text that the source shows to be switched off
  is now left out before the versions are compared. Where Aldine sees that the
  source does not say what is printed, changes are not marked, and the dialog
  names the file and line.
- Typeset changes since a version also typesets both versions and compares the
  words: if the marked-up PDF has words that neither of them prints, the dialog
  names them with their page before you open or send it. If a version does not
  typeset, it says that this check was not possible. Making the PDF takes longer
  for it, by one or two typesets of the paper.
- A `.tex` file with thousands of open conditionals no longer holds up the whole
  server while its changes are typeset. If comparing takes longer than 20
  seconds, it stops and says so.
- Typeset changes since a version strikes out a paragraph that was switched off
  since, with `\iffalse` or a switch of the paper's own; it was missing without
  a mark. A deleted or changed `\url` is struck out too, and a `%` in one no
  longer stops the PDF.
- A mistake in a `.bib` of a biblatex paper names that file and its line in the
  Problems panel, and a click opens it. Biber reports it in a temporary copy
  with a name nobody can recognise, and that is what the message showed.
- Download for submission removes a `\todo` that the paper or its own style
  file defines together with what it is given, such as `\todo{who}{what}`:
  until now it took only the first part, and the note itself was printed in
  the paper. A `\todo` that is still in the cleaned text is named with its
  file and line before you get the ZIP.
- Download for submission looks for text the PDF does not show: notes behind a
  switch such as `\ifdraftnotes`, given to a command of the paper's own that
  drops them, or in a note environment. It typesets the paper without that
  text, up to five more times, and takes it out only when the PDF is the same
  byte for byte. What it cannot prove stays in the ZIP and is named by file
  and line. When the paper asks which TeX engine typesets it, the PDF of every
  engine that can has to stay the same, with up to twelve more typesets. An
  engine that cannot typeset it on your server, for want of a font for
  example, has no say. Code
  that loads, defines or sets something is never taken out, nor is any such
  text from a paper that is also written for HTML or DVI output. Aldine cannot
  promise to find every hidden text.
- Download for submission cleans the source with a time and a memory limit, so
  a very large or deeply nested file no longer holds up the server. Text files
  too large to look at, such as a data table of many megabytes, stay as they
  are and are named.
- A text file whose ending Aldine does not know, such as `CITATION.cff` or a
  `.csl` citation style, opens in the editor instead of being offered as a
  download, and an assistant is told that it is text. It has to be UTF-8 text
  from start to end and at most 2 MB; anything else stays a download.
- A text file that is not saved as UTF-8 (Latin-1, UTF-16) opens read-only,
  with a sentence that says how to edit it: save it as UTF-8 on your computer
  and upload it again. Until now, one typed letter or an assistant's edit
  replaced every character Aldine could not read, for good. Saves, assistants,
  replace in project and accepted suggestions are refused for such a file, also
  when a pull turns an open file into one; what was typed in it and not yet
  saved is then kept in a file beside it, named `…-unsaved-edits`, and the open
  page says so.
- A `.papyr-out` folder that an old version of Aldine left in a repository is
  no longer listed among the project's files or named in the download for
  submission. If the repository tracks it, Aldine leaves it there: until now
  the first save, or merely a download, committed its deletion.
  To remove it, delete it with git: `git rm -r --cached` on the folder in a
  clone, then push.
- Search in a project no longer fails with "This search takes too long to run"
  on a busy server: only the search itself counts against its time limit, not
  the wait for the server to start it.
- What a person called Claude, Assistant or Aldine types is no longer saved
  without a name or as an assistant's work. Their commits say "Claude (person)".
- Combining commits, taking the host's version and switching the host's branch
  now update an open History panel.
- Typesetting the changes since a version that is not in the branch's history
  now says so, as it was meant to. Aldine took every version for part of it.
- Home: the menu next to **New project** shows **Clone from GitHub…** and the
  other git hosts also when it was opened before the page had finished loading.
- When a branch is deleted while someone has it open, and a new one gets its
  name, the old text no longer ends up in the new branch. The open page says
  that the branch no longer exists, offers what was not saved as a download,
  and has a button to open main or the new version.
- When the server is stopped by force while it deletes a branch, the branch is
  there in full afterwards, what was not in History yet included, or gone.
  Before, some of its files could be missing and the next automatic save
  recorded them as deleted. The same when git refuses the delete.
- A share link that needs an account says which project it opens and what you
  may do there, before you sign in or create one. A link that was turned off,
  has expired or was cut short by a mail program says so at that point, not
  after you made an account for it. So does one with more characters than it
  should have, which used to open the plain sign-in form.
- An invitation says whether you will edit, comment or only read. Someone who
  has no account yet and presses **Sign in** is told to create one.
- On a phone, the link in a comment email opens the comment with its reply box.
  It used to open the source with the comment hidden. After a single sign-on
  the link still leads to the comment.
- When you add a comment while the Comments panel is hidden, a notice says that
  it was added and offers to show it. The comment box says who can see it.
- Deleting a branch that is open in a browser no longer fails now and then with
  a message from git. Who opens it at that moment is told that it is gone.
- Comments: what you type right after you pick a name from the @ list no
  longer lands at the end of the comment, and the list does not open again for
  a longer name that begins the same. Undo takes the name back. What you type
  while a reply is being sent stays in the box. **Reply** on a decision takes
  what you type at once. The @ list opens upwards when there is no room below.
- Comments: "@Ada Lovelace" mentions only Ada Lovelace, not also a co-author
  called Ada. An edited comment no longer mentions someone it no longer names.
- Resolving a thread, here or by a co-author, keeps a reply you are still
  writing. The box stays open until you send or empty it.
- Editing a comment keeps a mention of someone who has since been renamed to a
  name that a longer one begins with.
- A reply you have begun is no longer lost when you switch the branch or when a
  co-author deletes the thread. On its own branch it is back in its box;
  otherwise Comments shows the text and says why it was not sent.
- A reply you have begun is also there after a reload, in the same tab, until
  you send it, discard it or sign out.
- Someone who joins while you have the project open can be mentioned with @ and
  assigned a thread without a reload.
- Notices show their whole text instead of the first two lines, stay longer when
  it is long, and the same notice twice in a row shows once.
- Home names the person who wrote a mention, not the one who began the thread,
  and drops the mention once you have answered. It shows the commented text
  without LaTeX commands, and **Show more** lists the rest in place.
- Inside a project, the count on the Comments button shows what waits for you
  (a mention you have not answered, a thread assigned to you, a decision you
  can take). A dot means that there are only other open threads. **For me** in
  the Comments panel is remembered per project.
- A decision says that it is not a vote: one person's answer decides it, and it
  can be changed later.
- A notice no longer covers Problems, nor the line you type in the editor. A
  comment's card in the editor no longer lies over an open menu.
- The notice about an assistant's edits **while you were away** also names the
  people who changed the project in that time.
- The notices about edits while you were away and since you last looked do not
  count what you wrote under an earlier name as someone else's. This works for
  names changed in Account settings from this version on.
- An open dialog no longer moves up when a notice above it goes, so a button
  stays under the pointer.
- Stop also works while a typeset waits for new commits from the git host: it
  ends at once and does not start later. During the wait the preview says
  "Waiting for new commits before typesetting…". A typeset that waits
  for 50 seconds gives up and says so.
- When new commits take long to come in, typesets asked for meanwhile no longer
  wait 50 seconds one after the other: they give up together.
- A typeset during which new commits came in runs once more by itself, so the PDF
  no longer mixes old and new files.
  When the second run cannot finish in time, the PDF of the first one stays,
  with a warning.
- When the main document was renamed or deleted on the git host, the project
  follows to its new name, or else to another document. Before, every typeset
  failed. When there is no other document, the typeset says so.
- With typeset as you type, a change in the bibliography appears by itself, a few
  seconds after the quick draft. Before, the PDF kept the old one until the next
  full typeset.
- A change in a macro, class or style file that the preamble loads is in the next
  typeset. Before, the old PDF could stay, however often it was typeset.
- A change saved while a typeset ran was sometimes missing from the next ones,
  when that run was the first to read the file. It no longer is.
- A document that reads an .aux file it writes itself (`\jobname-x.aux`) through
  `\externaldocument` is no longer told that a file is gone.
- A file deleted on the git host is deleted here too when someone has it open:
  the editor moves to another file and says so. Before, the open editor wrote
  it back. Text typed in it while the commits came in is still kept.
- When a response letter is typeset and the paper has an error, Problems opens
  and names that error, with a link to its line. Before there was a folded
  warning that did not say what was wrong.
- With several servers, a consent given to an assistant no longer connects it
  after the password was changed through another server. It could for up to ten
  minutes. Signing out before the assistant has connected ends the consent too.
- Uploading to, or changing, a branch that someone deleted meanwhile says that
  the branch no longer exists, not "fatal: invalid reference".
- A notice no longer lies over the buttons of an open dialog. While a dialog is
  open, notices are at the top of the window and the dialog makes room for them.
- Accepting a suggestion changes the text it was made on, or nothing. When the
  commented words stood in the file more than once and text above them had
  changed, another place could be changed and Aldine still said "Suggestion
  applied". The highlight in the editor, the comment list and the assistants'
  tools now find a comment by the same rule. A comment whose text was changed
  or deleted says so instead of moving to another line. So does one that fits
  several places alike; Accept then asks you to make the change by hand.
  Comments from before this version know less about their place. They are shown
  while their text occurs once in the file, marked as uncertain once that is
  not where it was, and Accept applies their suggestion only while the text
  stands where the comment was made.
- A suggestion is applied once. Accepting it a second time, or two people
  accepting it at once, could make the change twice. A resolved thread now
  refuses Accept until it is reopened.
- A comment is refused when the text it quotes is not where it points, so a
  thread cannot show one text and change another.
- Two people, or a person and an assistant, who comment at the same moment no
  longer lose one of the two. A comment, reply, assignment, edit or deletion
  could vanish, and a resolved thread could open again, when another was saved
  at the same time.
- Saving something about a project changes only that. A settings change, a
  Zotero sync, a rename of the main file or a move to the trash that ran while
  the owner changed the sharing could turn a revoked share link on again,
  bring back a removed member or restore an earlier role.
- The same for accounts: a name, tour or email setting saved at the moment a
  password was changed could put the old password back. A Zotero library
  unlinked during a sync also stays unlinked, and two personal template
  repositories added at once are both kept.
- With Postgres, the server no longer stops when a database connection is lost,
  for example because Postgres restarts. The save under way fails with an error
  and the next one uses a new connection.
- Deleting a project for good also deletes its review comments.
- A project restored from the trash stays, also when it is restored at the
  moment the trash is emptied or someone chooses "Delete forever".
- A password change ends everything that was signed in with the old password,
  including a sign-in, access token, assistant connection or sign-in
  provider that was being set up at that moment. The person who changes it
  stays signed in, as before.
- A reset link works once, and no longer replaces a password that was changed
  while the link was being used.
- Linking another Zotero library during a sync leaves the new library in the
  file. An address confirmed while a new link was requested stays confirmed.
  Changing the share link no longer drops someone who accepted an invitation
  at the same moment.
- A suggestion whose thread could not be marked resolved is no longer applied
  a second time by the next Accept.
- A decision longer than 500 characters in `DECISIONS.md` no longer hides the
  rows below it from the warnings and the submission checks.
- A version in History no longer shows a file as empty when Aldine saved it at
  the moment the version was made. The next version had the text again, but
  restoring the one in between brought back an empty file. A save that fails,
  for example on a full disk, now leaves the file as it was.
- References to another document no longer turn into ?? on later typesets when
  `\externaldocument` is in a file the preamble reads.
- A warning whose text starts on the next line of the log, such as xr's "No
  file main.aux", shows that text instead of only "Package xr Warning:".
- **Pull**, **Keep both**, a branch merge, a revert and switching the branch no
  longer drop what someone types while they run. The last words before the new
  version arrived could be replaced by it. An upload, a reference added by DOI,
  a Zotero sync or an accepted suggestion at that moment waits until the new
  version is in, instead of putting older text back.
- Nothing that brings in other commits replaces a file that is only in the
  project any more, for example one git ignores. That includes a file named
  `data` where the project has a folder `data`, and the reverse. It stops and
  names the file.
- A git host that takes the connection and then says nothing no longer blocks
  the project. After 30 seconds of silence it counts as not reachable; a large
  repository that keeps coming takes as long as it needs. The branch menu waits
  4 seconds at most, then shows how things stood when the host last answered.
- When a pull or push fails for a reason Aldine knows, such as too many requests
  or a history that was replaced on the host, the message says what happened and
  what to do. Git's own words go to the server log.
- A project saves to its history again after the server was killed in the middle
  of a save. A lock file git had left behind stopped every later one. It is
  removed after the next start; a lock from a git command you run yourself while
  the server is up is left alone.
- Stopping the server during a pull, merge or branch switch waits until git is
  done, and what was typed meanwhile is saved. If the server is killed first,
  the next start puts that text back. The compose files now give the app
  2 minutes to stop; add `stop_grace_period: 120s` to a compose file of your own.
- Switching the tracked branch no longer keeps uploads, reads and assistants
  waiting while the git host takes the push. What was typed in between goes to
  the branch you leave, and a second message says when it is there. If the host
  does not take it, or someone already works on the branch Aldine kept it on,
  that branch stays and the message names it.
- Projects on a git host that answers get their new commits even when many others
  wait for a silent one.
- Stopping or updating the server no longer waits for open tabs. With one open
  it kept running until it was killed, and what was typed in the last seconds
  before that could be lost although it said Saved. Now it saves, disconnects
  the tabs and stops; a tab reconnects by itself and sends the rest.
- `deploy/backup.sh` no longer fails when a typeset removes one of its own
  files while the backup is being written. It tries again, up to three times.
  A backup that fails also no longer replaces an earlier one of the same name.
- Visual mode no longer deletes the preamble when it is open and you select
  from the text up past it. Backspace, a cut, a paste, Enter or typing over
  such a selection now changes only the text below `\begin{document}`, as it
  does with the preamble folded. **Select all** still takes the whole document,
  and lines you select in the preamble itself can be edited as before. A delete
  key held at the top of the text stops there instead of going on into the
  preamble, and the selection can be seen over the open preamble.
- In Visual mode, deleting, cutting or typing over a selection that takes in
  only one end of a list or a `table` no longer leaves a `\begin` without its
  `\end`. The edit does not happen, and a message says what to do instead.
- Home and the editor show the same number of errors for a project. Home also
  counted TeX's closing "Emergency stop" line as an error. A project counted
  before this version shows the right number after its next typeset.
- History names who uploaded a file or applied an AI fix when people sign in.
  Those saves named nobody before; saves made earlier stay as they are.
- A missing package or document class tells an author to ask the administrator
  of the server, with the support contact if one is set. The install commands
  are shown to server admins, and to everyone where nobody signs in.
- A project name cut off in the editor's toolbar, and a name or email address
  cut off on the Server admin page, show in full in a tooltip.
- A long author name wraps inside its comment instead of running out of it.
- **Typeset** is off in a project without a .tex file and says why, instead of
  failing with the same error in two places.
- **Stop** next to the PDF status is no longer cut off while a long selection
  count is shown.
- A comment thread of more than eight replies folds the ones older than 14 days
  behind **Show 36 earlier replies**. Its four newest replies always show, and
  so does everything from the first reply that mentions you. A thread opened
  from an email or from Home is not folded.
- Names in the file tree stay readable however deep the folder is: past the
  fifth level the indent takes full steps only while the sidebar has room for
  them, then small ones.
- Tabs of files named alike can be told apart when the strip is full: a tab
  gives up the beginning it shares (`c…alpha`, `c…beta`), and files of one
  name keep the part of their folder that differs.
- Share with many people keeps its title, the invite field and **Done** in
  place while the list scrolls, also on a phone with the keyboard open.
- LaTeX typed in Visual mode also stays right when you delete a typo made
  straight after the `\` and go on typing.
- An image or a PDF opened from the command palette takes the keyboard, so +
  and - zoom it at once.
- Screen readers: the file tabs and the New project templates are announced
  as what they are. The row of tabs holds only tabs, with each × a button
  beside it, and the template list holds only templates in named groups.
- Screen readers: a citation or reference in the PDF is announced by its
  number or words ("3: go to page 7"), no longer by a fragment such as
  "3]" or "]".
- Contrast: the name at a collaborator's cursor, the "– / –" where the page
  number goes while there is no PDF, and the admin badge in the dark theme
  are now at least 4.5:1.
- Typing right after opening the command palette starts a new search. The
  first letters could be added to the last one.
- References: when the reference that has focus is deleted, focus moves to
  the next one, or to the control nearest the list when none is left. A list
  that fails to load again stays as it was.
- Opening the branch menu from the keyboard right after a project loads puts
  focus on the first branch. Before the list had arrived it landed on
  **New branch**, so Enter started one. When a co-author deletes the branch
  that has focus, focus stays in the menu.
- Edits typed while the connection is down are no longer lost when you switch
  to another file or branch before it is back. They wait in the tab and are
  saved once you are online again, and closing the tab or leaving the project
  asks first. If the file was deleted or renamed meanwhile, its branch is gone
  or you can no longer edit the project, Aldine offers your version as a
  download instead of bringing the file back. The same goes for a file that
  was deleted and made again under its name: the two are never mixed.
  Opened again before then, such a file shows your text to read.
- On a slow connection the status no longer says Saved, and closing the tab no
  longer goes unasked, before everything typed offline has reached the server.
- Losing access to a project while edits are unsaved offers them as a download
  before the page goes back to Home.
- Edits typed offline are never saved under another account. If another tab
  signed in to a different one meanwhile, the editor keeps them and asks for
  the account that typed them.
- A question that comes up while another one is open no longer leaves Back or
  a button without effect.
- A file or branch that takes a while to open says Loading… in the editor and
  shows no caret. It looked like an empty file ready for typing, and what you
  typed there went nowhere.
- In Visual mode, a selection that starts or ends inside a heading and runs on
  into the text around it no longer breaks the heading. Deleting, pasting or
  typing over it takes the text you selected, and what is left of the heading
  stays a heading on its own line, with its label. Before, a `}` was lost or
  left behind and the document stopped typesetting. The same goes for a
  `\title`, `\author` or frame title. A cut, Vim's delete and some input
  methods still leave the heading's brace open, as before.
- **Typeset** notices a package, class, font, image, `.bst` or `.bib` that was
  added after a typeset failed on it. It went on reporting "File `x.sty' not
  found" until the main document changed or someone used **Typeset from
  scratch**. An image named without its extension was affected too. Documents
  that typeset stay as quick as before.
- Importing a ZIP keeps the project's own `.gitignore`. It was replaced by
  Aldine's. Then every file the ZIP brings is in history, even one a
  `.gitignore` names, and so it is in a duplicate. A ZIP without a `.gitignore`
  gets Aldine's as before, which keeps build files such as `main.log` out.
  Typeset output stays out of commits
  whatever a `.gitignore` says. The same goes for templates and for projects
  created through the API.
- A file or folder renamed or moved in the app stays in history, new branches
  and the ZIP download when a `.gitignore` names its new path, also in projects
  imported from git. It dropped out without a word.
- Uploading, creating or renaming a new file that a `.gitignore` names says that
  it stays out of history, new branches and the ZIP download.
- A tooltip also appears when you scroll and stop with the pointer on a button
  or a cut-off name. Before, you had to move the pointer away and back.
- Comments, strings, links and references are easier to read on a line with a
  typeset error or warning; in the dark theme their contrast was below 4.5:1.
- The shortcut on the chosen row of the command palette has enough contrast.
- The command in **Connect Claude** can be scrolled with the keyboard in every
  browser.
- For screen readers: the project's name is the heading of the editor's page,
  and **Skip to PDF** leads to the PDF.
- For screen readers: **New project** no longer adds a second page header and
  footer.
- At 400 % zoom, and in a very low window, an open list of problems no longer
  takes all the room from the text: the page scrolls instead.
- In a table in Visual, the keyboard keeps its place when a typeset's errors
  come in, and when a co-author selects text across the table or adds a row to
  it. The focus used to leave the table at that moment, so the next key did
  nothing and a button you were pressing did not act.

## [1.28.1] — 2026-12-22

### Changed
- A phone held sideways keeps the text on screen when a typeset fails: the
  Problems list starts folded to its header, one tap away, instead of leaving
  four lines of the document. Once opened it stays open from typeset to
  typeset, until you close it or no problems are left.
- On a touch screen the × of a file tab, the Problems header and its rows,
  the PDF's status and page number, the panes of Account settings and the
  categories in New project are 44px targets. The PDF header's icons are
  44px high, and 44px wide where the PDF has the window to itself.

### Fixed
- LaTeX typed in Visual mode stays as you type it. A `\` typed before the `}`
  the editor had added threw the caret behind that brace, so `\date{\today}`
  became `\date{\}today}`, and the same happened in `\title`, `\footnote`
  and other commands.
- An assistant that lists resolved comments gets the line of each whose text
  is still in the file. Before, an edit beside that text was enough to have it
  reported as changed. The Comments panel no longer says so either on such a
  thread.
- The word count, in the editor and for assistants, leaves out what is not
  text: names in `\label`, `\linelabel`, `\ref`, `\cite` and the like, names
  of files and packages, and drawings made with TikZ or `picture`. The count
  of most papers goes down a little.
- A phone held sideways: Home, the editor, the PDF, dialogs, the branch menu
  and the tour keep clear of the notch on either side.
- **Diagnose with AI** on a phone opens the AI fix panel instead of diagnosing
  out of sight. Other plugin buttons and commands that show a panel, such as
  **Open Zotero**, open it on a phone too.
- A long Problems list no longer makes the whole page scroll.
- With reduced motion switched on, the branch menu and Typeset options take
  focus when opened from the keyboard, and Escape closes them.
- On a phone a notification and an open sheet or dialog no longer cover each
  other: the notification is at the top and the dialog makes room for it.
- The PDF status shows its whole focus ring, and short of room it drops
  "Auto" instead of cutting it off.
- The Problems header is as tall a target as Outline and fills on hover.
- Creating a project from the MDPI or the Wiley journals tile gives you the
  publisher's class and sample again instead of a bare skeleton. Both
  publishers renamed files in their ZIP this month. Aldine now recognises
  the names they date (`template_ACS_2027.tex`, `OD-TwoColumn (Nov 2026)`),
  so next year's edition does not break the tiles again. Wiley also repaired
  most of its Chicago bibliography style; Aldine now removes only the five
  functions the new file still defines twice.
- When a publisher's kit cannot be used, the message says why (the publisher
  did not answer, or has changed the kit and what the archive holds now),
  stays until you dismiss it, and has a button to the publisher's kit page.
- AI fix: applying one proposal no longer clears the others when the typeset
  after it shows different errors. Each remaining proposal is checked against
  the file after every typeset and can be applied while the text it replaces
  is there exactly once; otherwise it says that the text is missing or appears
  more than once. A note says when the last typeset found errors the diagnosis
  does not cover, with **Diagnose again**. With `ALDINE_AI_AUTOFIX=1` the
  automatic diagnosis waits while a proposal can still be applied.
- AI fix: a proposal shows the whole change in a scrolling box instead of its
  first 200 characters, with a note when a box has to be scrolled; Apply never
  writes text the panel did not show.
- AI fix: Apply no longer changes the first of several matching places, no
  longer overwrites an edit a collaborator makes at the same moment, and a
  proposal with nothing to find is dropped instead of being inserted at the
  top of the file.
- AI fix: switching branches while a fix was being applied could write the
  whole file of the branch you left over the same file on the branch you
  opened. A fix is now read from and written to the branch it was made for,
  and a diagnosis does not follow you to another branch.
- AI fix: a proposal for a file the project does not have says so instead of
  offering Apply, and keyboard focus stays in the panel after Apply.
- The text reached from the keyboard (Tab, Shift+Tab, Skip to editor, F6,
  closing Find or a dialog) no longer keeps the first Tab: as after a page
  load, Tab moves on until you type, move the caret, open the completion
  list or click in the text. Before, that Tab indented the shared document.
  Tab still indents after a click that leads into the text (an outline
  heading), after an edit made from outside it (a formula, a citation,
  Select all matches), and when you come back from another window while
  typing. The editor's own toggle (Ctrl+M, Option+Shift+M on a Mac) stays
  on until you press it again.
- A file opened from the command palette takes the focus once it is there,
  so you can type at once; before, typing went nowhere until a click.
- References: the reference that has focus keeps it when the project's file
  list loads again; before, focus fell to the page.
- Tab and Shift+Tab stay inside a dialog whose last control Tab skips (an
  unpicked option of a choice like Settings' Theme); before, they left it
  for the page. Closing a dialog whose field took focus as it opened (the
  comment box) hands focus back to where it was.
- Back to projects, or the browser's Back, puts focus on the card of the
  project you came from instead of the page.
- After posting a comment (Mod+Shift+M, then Mod+Enter), focus is back in
  the text with the caret where it was; before, it fell to the page.
- The typesetting log opens with focus on its text, so Space scrolls it
  instead of switching Stop on first error. Closing it after another
  typeset has run puts focus on the typeset status, not on the page.
- Check before submission: Sign off for submission is the primary button,
  Close a plain one.
- Onboarding tour, how it behaves. A double-click on Next no longer opens
  the project under the card, and quick presses of the arrow keys all
  count. The tour hides behind any dialog and comes back when it closes; it
  could stay drawn behind one, or hidden for good. Resizing the window, or
  the first project arriving on Home, keeps the tour on its stop where the
  new layout has it, instead of ending it or moving on, and Back to something
  that is no longer there leaves the card where it is. In a project the offer now shows
  while the caret is in the text; it steps aside once you type.
- Onboarding tour, what it says. Files, History, References and the runner
  open their own sidebar panel for their stop, and your panel comes back
  after. In a window that shows only the text, the PDF, Comments, Share and
  a guest's Leave have stops too; someone who may not comment is not offered
  comments. On Home the first card says where to start a project instead of
  naming starting points that are not on screen. Without accounts, the
  Share card says to copy the project's address, not to make a link.

## [1.28.0] — 2026-12-21

### Added
- AWS stack: the domain's DNS can live outside Route53. Set
  `route53_zone_name = ""` in `deploy/aws/terraform.tfvars` and Terraform
  writes no records; `terraform output dns_records` lists the ones to create
  at your DNS host (Cloudflare, your registrar).
- Typeset changes since a version (#544): open a version in History and
  choose **Typeset changes since this version** for a PDF of the document as
  it is now, with everything that changed since then marked, the way
  journals ask for it on resubmission. latexdiff compares the main document
  and the files it includes; added text is blue with a wavy underline or
  blue and bold, deleted text red and struck out or left out. The project
  and its history are not touched. Needs a compiler image from this release
  on.
- Download for submission (#536): a cleaned ZIP for a journal or arXiv,
  next to the source ZIP in the PDF pane's download menu. Aldine typesets
  a copy of the branch to see which files the PDF reads (latexmk's record,
  not a guess from the text) and keeps only those, plus the generated
  `.bbl` beside the main file. Comments, `\iffalse` blocks, comment
  environments, `\todo`-style notes (todonotes, easy-todo), anything after
  `\end{document}` and the metadata in PNG and JPEG pictures (location,
  author, software; a JPEG keeps its resolution and orientation) are
  removed. Verbatim, listings, minted, pythontex and sagetex code, the
  verbatim environments the project defines and the files it prints with
  `\lstinputlisting` keep their `%`; packages, bibliographies and data are
  kept as they are and listed. On request, PNG pictures larger than 2000
  pixels are scaled down at the same printed size. The cleaned copy is
  typeset again before it is offered, the dialog shows progress and
  compares the page counts, and a document that does not typeset without
  errors is refused with the first error. The project and its history are
  not touched. The Agent API has it as `export_submission`.
- Server admin: a search field over the accounts' names and addresses
  (accents and case ignored), and the Person, Joined, Last seen, Projects,
  Compile and Storage headers sort the table; on a phone a menu offers the
  same orders. Accounts waiting for approval stay first (#474).
- Editor colours, text size and line spacing (#301), in Settings → Editor
  → Appearance and kept per browser. Six colour themes ship: Solarized
  Light, Solarized Dark, Monokai, One Dark, Dracula and GitHub Light; the
  default stays Aldine's own colours, which follow the light or dark
  appearance. A theme repaints the text area in Source and Visual mode and
  leaves the rest of the app alone. Each theme is one YAML file in `themes/`;
  an operator adds their own with `THEMES_DIR`. The format is in
  [docs/THEMES.md](docs/THEMES.md).
- Tags on the project list (#435). **Edit tags…** in a project's "…" menu
  adds and removes tags, offering the ones you use on other projects. Each
  project shows its tags under its name; a row of tag chips over the list
  shows only the projects with one tag (a second click shows them all
  again; the tag is in the address, so Back returns to it), and the search
  finds projects by tag. The chip's "…" renames or deletes a tag on all
  your projects. Tags are private: each person tags for themselves, and
  someone a project is shared with never sees yours. Up to 10 tags per
  project, 40 characters each; a tag in another case is the same tag.
- Further email addresses on one account (#456). In Account settings,
  Profile, a person adds the other addresses people know them by, sees which
  are confirmed, sends a new link, removes one, and makes a confirmed one
  primary (where mail goes). An address counts once the link mailed to it is
  followed: then a project shared with it is the account's, invitations to
  it can be accepted, and it signs in with the password and takes reset
  links. A confirmed address belongs to one account; sign-up, another
  account and single sign-on are refused it. Single sign-on never links an
  account through a further address. Adding one asks for the password after
  10 minutes signed in. The admin page lists them. SQLite and Postgres get a
  `user_emails` table on start.
- An image dragged from the desktop onto a `.tex` file opens the same dialog
  as a pasted one, proposing its own name in `figures/` (`my plot.png`
  becomes `figures/my-plot.png`), and the figure goes where it was dropped
  (#497). Several files, a folder or anything but an image still upload as
  before. The dialog is now called "Insert image".
- **Download** in a file's menu in the file tree (right-click or the row's
  "…"): the file as it is now, with what was just typed in it (#513).
- Text dragged within the editor shows where it will land: a caret-shaped
  mark in the accent colour follows the pointer (#425).
- The typeset PDF preview can show the PDF's native bookmarks as a navigable
  outline, including nested entries.
- A Zenodo DOI for Aldine (10.5281/zenodo.25073516, all versions): a badge
  in the README, `doi` in `CITATION.cff`, and the abstract as the Zenodo
  description of each release instead of its release notes.
- An onboarding tour. The first visit to Home offers "Take a 2-minute tour"
  (Start or Not now); it never starts on its own. A card next to each part
  of the app, with a ring around it, says what it does in a sentence or
  two: on Home the projects and the palette, then in the next project you
  open the files, Source and Visual, Typeset, the PDF, comments, Share,
  History and Settings, with project memory, Check before submission and
  the assistant connector told at the stop they belong to, and the
  reference check and the runner as stops of their own where those are on
  (never more than 10). Skip tour or Escape hides it for good; Show the
  tour in Search, the … menu, the Home menu and Settings starts it again.
  It works from the keyboard (focus on the card's title, arrows to step,
  F6 to the panes and back) and on a phone, where the card is a sheet. It
  never changes a file and steps aside while you type. With accounts, how
  far you got is kept on the account; `ALDINE_TOUR=0` turns it off.

### Changed
- A GitHub Release now reads like its changelog section, with links to the
  quick start, upgrade notes and the pull requests since the last release.
- The repository root is shorter. Both compose files now live in `deploy/`.
  The root `docker-compose.yml` is gone: if you download it, take it from
  `deploy/docker-compose.yml` (each release from the next one on also
  carries it as a download). If you build from a checkout, run
  `docker compose --project-directory . -f deploy/docker-compose.full.yml …`
  from the repository root: without `--project-directory` compose reads
  `deploy/.env` instead of your `.env`, and the build stops. The shipped
  plugins, templates and editor themes moved to `library/`, the landing
  site and the Playwright suites to `apps/`. Inside the images nothing moved.
- The experimental runner's image carries Debian's `texlive-science`, so
  plots can use siunitx and physics in their labels (#349). The build fails
  if either, or pgf or fontspec, is missing.
- GitHub's **Create a token** link opens the **fine-grained** token page
  with Administration, Contents and Pull requests (read and write) and
  organisation Members (read) filled in, and says to pick the account or
  organisation your papers live under as resource owner. A classic token
  with the repo scope, which reaches every repository of the account and
  its organisations, is the second link.
- The editor on tablets, phones held sideways and narrow windows, from the
  2026-12 design audit:
  - Up to 900px the toolbar is one row and never wraps: back, the sidebar
    toggle, the name, the branch, Source/Visual and Typeset, then **…**.
    Search, Share, Settings, Comment and the layout are in the **…** sheet.
    Up to 1100px the sidebar starts folded until you open or close it
    yourself (following the window across 1100px until then), and the
    search field is its magnifier. Below 840px, an upright iPad included,
    the editor opens alone instead of beside the PDF.
  - A phone held sideways is laid out like one upright: one pane at a time,
    the files in a drawer, and a 44px toolbar with the Editor/PDF switch in
    its middle.
  - On a phone the toolbar holds back, the project's name (with the branch
    under it when it is not main), Typeset and **…**. Branches, Typeset as
    you type and Typeset from scratch moved into the **…** sheet, and a dot
    on **…** says comment threads are open.
  - The Editor/PDF switch on a phone has one place, a bar under the pane,
    so it no longer jumps between the two headers and its thumb slides.
    Toasts show above that bar, not over it.
  - On a phone the open file's name above the code opens the files. The
    drawer is at most 320px wide over a darker backdrop, keeps Tab inside
    it and closes with Escape, and the tree no longer offers to take
    dropped files on a touch screen. A comment's card never draws over the
    drawer or a sheet. Branches… opened from the keyboard takes focus into
    the list and gives it back to **…**.
  - The **…** sheets have an icon on every row, rules that start where the
    text does, and a check beside what is on ("Visual editing ✓").
  - On touch screens wider than a phone, buttons, fields and Typeset are
    drawn at 36px and answer a finger 44px tall; on a phone, text fields
    are 44px like the buttons beside them.
- The editor from the keyboard alone, from the 2026-12 design audit:
  - The first Tab stops are **Skip to editor** and **Skip to PDF**; on a
    phone they switch the view too.
  - F6 and Shift+F6 move between the toolbar, the sidebar, the editor and
    the PDF, coming back to where focus was in each, and a screen reader
    hears which pane it is. Both are in the palette and in Settings →
    Shortcuts.
  - The sidebar's tabs, the outline and a page's PDF links are one Tab
    stop each: the arrow keys, Home and End move within them. A PDF link
    is named by the words it covers ("3: go to page 2"); following one moves
    focus to the pages and says "Page 2", and Escape goes from a link back
    to the pages.
  - The editor tells a screen reader that Tab indents and that Escape, then
    Tab, leaves the text (with vim keys: F6). After Escape, Tab leaves until
    you type or focus goes elsewhere, not only for two seconds.
  - **Typeset** keeps keyboard focus while it runs.
  - The branch menu works like every other menu: the arrow keys, Home, End
    and typing a name move through it, and Right arrow reaches a branch's
    merge and delete, now drawn icons inside its row. A branch name that is
    taken or that git refuses is said under the name field, which keeps its
    text selected, instead of in a toast at the bottom of the window; the
    field says when spaces became hyphens. The pill is named "Branch: main",
    and a switch is announced. F6 closes an open menu on its way.
  - Error toasts are read out at once (`role="alert"`).

### Fixed
- `latexdiff` in the compiler image no longer stops with "Can't locate
  Encode/Locale.pm" when given `--preamble` or another file option without
  `--encoding` (#544).
- Opening History on a project with many checkpoints no longer adds empty
  space below the editor and a scrollbar to the whole page; the list
  scrolls inside its panel.
- The Agent API's `list_projects` lists a project shared with you through a
  link once you have opened it, as the project list on the home page does.
  It used to list only your own projects and those you were invited to, so
  an agent found nothing to work on although its token reached the project.
  A project behind an address link still stays off the list of everyone who
  never opened it. A token scoped to projects lists each of them you can
  still open; one scoped to a link-shared project used to list nothing.
- Onboarding tour: each card now sits next to what it explains instead of
  over the PDF's header. A toolbar button's card goes right below the PDF's
  header, also where the PDF is narrower than the card; a sidebar tab's
  card, which has no free spot beside it, goes there too with a dashed line
  back to the tab. With only the text on screen it goes beside the sidebar,
  below the toolbar. On Home the first card goes below the starting points
  instead of over Blank project and Import a ZIP; where there is no room
  outside them, or the projects fill the window, it goes on a part of them,
  clear of the bar at the top. A card keeps its place while Home scrolls,
  and moves with the panes when you drag the divider between them. The
  ring sits a little further out from what it marks, and the card's title
  no longer shows a box when it takes focus. The words match the app: the
  comments are in the Comments panel (there is no Review), History lets
  you open a saved change and, if you can edit, undo it (it never offered
  to compare or go back to a version), and the offer on Home says the tour
  has two parts, this page and the editor once a project is open. The offer
  and the cards share one layout: Skip tour and Not now line up with the
  text, and Start, Next and Done are the same kind of button.
- After signing in again over an open project (the session had ended),
  typing goes straight back into the text. About one time in ten the focus
  stayed on the page instead, and what was typed went nowhere until a click.
- Undo of a file or folder delete brings the file back without doubling
  its text in tabs that still had it open, also after a server restart in
  between (#489). What a deleted file's live document held is now kept on
  disk under `META_DIR/kept-docs` (never under `DATA_DIR`) for 24 hours,
  instead of in memory. All kept states together stay under 128 MB, oldest
  first out, so a large folder delete no longer holds them in RAM; they
  go with their branch when it is deleted and with their project when the
  trash is emptied.
- The first Tab after a project opens no longer indents the text. Opening
  a project still puts the caret in the editor, but Tab moves focus on, as
  after Escape, until you edit the text (typing, a formatting key, undo),
  move the caret (Vim's motions too) or click in it; from then on Tab
  indents. A co-author's edit arriving meanwhile changes nothing. The
  Escape-then-Tab way out now ends the same way, so a shortcut like save
  no longer ends it, and the editor's described keys say so.
- In Visual, an input method that composes over the word before the caret
  (Gboard on Android, for one) no longer deletes the markup of what Visual
  draws there. After Backspace at the start of a section's first line, a
  composed `é` used to replace `\section{Intro` and leave `é}`; now the
  heading stays and only its title is written over. A chip's source or a
  closing brace it reaches comes back beside the composed text (#493).
- Publish to GitHub with a **fine-grained token** offers the owner the
  token can create repositories in. A fine-grained token acts for one
  resource owner: when it sees a private repository, that repository's
  owner is the only one listed and chosen, so an organisation
  appears even without the organisation permission Members: read, and the
  personal account is no longer offered when the token cannot use it. When
  the owner cannot be told, the dialog says what an organisation needs. A
  refused repository creation (403) gives the host's own reason, and a 404
  names the owner that was not found or that the token cannot act for.
- The Publish dialog's **Publish as owner/repo** button stays inside the
  dialog with a long repository name: the label is cut short with an
  ellipsis, the whole of it in the tooltip, and Cancel stays in view.

### Security
- **Anyone who could typeset could read every other project on the server**,
  git history included, by naming its files in a document. Every program the
  compiler runs on a project is now confined to that project by the Linux
  kernel (Landlock). Update the compiler image if people who may not read
  each other's projects share your server. It needs Linux 5.13 or later with
  Landlock on: where that is missing, typesets run as before, and the
  compiler's log and `/admin` say so. `COMPILE_SANDBOX=require` refuses to
  typeset without it. How to check, and what to do without it:
  [docs/SANDBOX.md](docs/SANDBOX.md).
- LuaLaTeX's font cache is no longer shared between projects.
- A branch folder's `.git` file that names another project's repository, or
  another branch, is refused before git runs.
- The compiler typesets only a project's own folder, never one that holds
  several projects.
- With `ALDINE_MCP_SYNC=1`, the `push` and `pull` tools refuse people who may
  only view or review the project, as the Sync menu does.

## [1.27.3] — 2026-12-10

## [1.27.2] — 2026-12-10

### Fixed
- biblatex documents typeset again in the compiler image on x86_64. Since
  1.27.1 the compiler runs as an unprivileged user, and biber stopped with
  "Could not open biber log file": it must write to its extraction cache on
  every start, and the image's cache belongs to root. Each typeset now runs
  biber from a fresh private directory linked to that cache, removed when it
  ends, for whatever user the compiler runs as. `/health` reports `biber`.

## [1.27.1] — 2026-12-10

### Added
- `CITATION.cff` and a "Citing Aldine" section in the README, so GitHub offers "Cite this repository" and each release can get a Zenodo DOI.

### Changed
- The command palette, from the 2026-12 design audit, reads like a search: a larger
  field with the magnifier, 36px rows with an icon for each file, project
  and command, the letters that matched in bold, shortcuts as key caps, and
  a list that stops on a whole row and fades when there is more. Before
  anything is typed it shows **Recent** (what you last chose there, then the
  other open files) and **Suggested** (Typeset, Search, New file, History,
  Share, Download PDF); settings toggles appear once you type. Titles are a
  verb and its object, with any qualifier set apart ("Jump to source", "From
  the middle of the PDF"), and words may be split between the two.
- Files are renamed in their own row of the tree, from its menu, F2 or the
  palette: the name becomes a field with the extension left unselected,
  Enter or leaving the field renames, Escape keeps the old name, and a name
  the server would refuse keeps the field open with the reason. **New file**
  and **New folder** open the same kind of row inside the folder, at its
  depth and with the file's icon, and the name is typed without the folder.
  Backspace in the empty field moves the row up a folder, and a name that
  starts with "/" is taken from the top of the project.
- Deleting a file no longer asks first when it can be undone: the toast
  that follows has **Undo**. A file git ignores, or one too large to keep
  with manual commits, is deleted only after asking, and so is a folder.
  The palette never lists delete, rename or Make a copy before anything is
  typed, so ⌘K then Enter cannot run them.
- About Aldine is laid out as an About panel: the wordmark, the version and
  build, and the licence, centred; it opens with **Get the source** focused,
  never the licence link. Dialogs never put the first focus on a link inside
  a sentence.
- Connect Claude or ChatGPT shows the Claude Code command on one line that
  scrolls, with its copy button inside the well, opens with **Done**
  focused, and links to connections and tokens from its first sentence.
- The comment composer labels the suggestion field **Replace with** and
  marks it with a green edge, strikes through the quoted text once
  something replaces it, and both fields start at two lines and grow with
  the text.

- Home and sign-in, from the December 2026 design audit:
  - The project list is one stack under **Projects**: the filter sits 12px
    under the title in every view, so it no longer jumps when you open the
    trash. Invitations and the review threads that wait on you follow as
    one **Needs your attention** list with an initial, the project in bold
    and the answer buttons on the right (on a phone, under the sentence as
    two large buttons). Section headings are larger and rows sit further
    apart.
  - A failed typeset is said in red in the meta line, above the time,
    instead of a pill on the page, and the "…" on a page is a dark chip in
    both themes.
  - A first visit, with no projects and nothing shared, archived or in the
    trash, shows no filter or sort. **Start your first project** is a
    section under the title, the presentation starter is centred,
    **More templates…** is a dashed page like Blank, and **Bring a project
    over** is a row of buttons: Import a ZIP from Overleaf and Clone from
    each host the server offers.
  - While the list loads, or when it fails to load, the filter keeps the
    segments and counts it last showed. A failed load is a centred message
    with **Try again**; what the server answered is under **Details**. On a
    short page the footer rests at the bottom of the window.
  - The sign-in card is 360px wide and sits near the top, so switching to
    sign-up or showing an error grows it downward. **Forgot password?** is
    in the password row, and **Need an account? Sign up** is one line under
    the button. A wrong password marks the field, links it to the message
    and selects it for retyping. On a phone the form is the page, without a
    card around it.
  - The 404 page, the error page and "Administrator access required" show
    the wordmark and keep the title, sentence and button together.
  - New project: every page in a row stands on one line, so the names
    below line up; Blank takes its row's page size and is drawn dashed. The
    chosen template is a ring on its page. Tiles show three lines of
    description and no licence; the footer says the licence of the one
    chosen. The footer is one row: the name field, what Create starts from,
    then Cancel and Create at 32px.

### Fixed
- Visual mode: theorem numbers follow the preamble again when a collaborator removes `\begin{document}` or the root file's theorem declarations change; they no longer keep the old numbering until a reload (#476).
- A file brought back with **Undo** (or by a revert) right after it was
  deleted opened blank, said "Connecting…" for up to a minute, and what was
  typed in it was not saved until a reload. It now opens at once with its
  text, and an editor that still had it open reconnects without doubling it.

- Reference check: **Check references** pressed while the References panel was still loading (from the command palette right after opening a project, say) no longer does nothing, and a check that has just started no longer shows the previous result as if it had finished.

- Visual mode: an input method that starts without its keydown (Safari, dictation, handwriting) over a selection of only hidden structure, such as from the top of the file to `\maketitle`, writes its text once; before, the composition could be ended as it began and its commit typed the text a second time (#478).
- Visual mode: a composition begun within a moment of the previous one ending (two quick words with an input method) is no longer ended by the first one's tidy-up, which typed its text twice (#478).
- Visual mode: in a 640–999px pane, a label tag whose line of text fills its last row takes a row of its own line; before, it dropped onto the first row of the next line, which then wrapped around it. Seen first with right-to-left text, it happened with any text that filled the row (#477).
- Visual mode on Android: a caret the keyboard's input method places on the folded preamble while it composes (Gboard with suggestions on takes up the word before the caret, hidden source included) now goes to the body; the preamble stays folded and the composed text goes into the body. Text a composition writes into the preamble, at its very start or across its last line break included, comes back on a body line after it with the caret, never before `\documentclass` (#479).
- Visual mode: undo or redo while an input method composes waits for the composition to end; before, it doubled a character and left the composition open.

### Security
- `TRUST_PROXY` reads `false`, `no` and `off` as off, as it does `0` and
  empty, for request addresses, the origin check and the start-up warning.
- `AUTH_ENABLED` accepts `1`/`true`/`yes`/`on` and `0`/`false`/`no`/`off`
  in any case; any other value stops the server at start instead of leaving
  accounts off. The start log says whether accounts are on, and warns when
  they are off on a server others can reach. The minimal
  `docker-compose.yml` passes `AUTH_ENABLED` and `ALDINE_PUBLIC_URL` from
  `.env` to the app.
- **Let assistants push and pull** can only be changed by the owner signed
  in, never with an access token.
- The API takes JSON request bodies only. A `multipart/form-data`,
  form-encoded or `text/plain` body is refused with 415, except
  multipart on the ZIP import and the sign-up note's form.
- State-changing requests and collab sockets that a browser sends from
  another origin are refused with 403. Allowed: the host of
  `ALDINE_PUBLIC_URL` (when unset, the host the request was sent to, or the
  `X-Forwarded-Host` with `TRUST_PROXY` on), an IP address or `localhost`,
  and the new `ALDINE_ALLOWED_ORIGINS`. Clients
  without an `Origin` header and bearer-token requests are unaffected.
  **Upgrade note:** with `ALDINE_PUBLIC_URL` set, people who reach the
  instance under another DNS name need that origin in
  `ALDINE_ALLOWED_ORIGINS`.
- An access token on the collab socket opens `references.verified` and
  `submission.checked` read-only, as REST and MCP already refuse it those
  writes.
- Open collab sockets close when the credential they connected with ends:
  signing out, a password change or reset, revoking an access token or an
  assistant's connection. Every socket is also checked again each minute,
  which covers other nodes and expired sessions.
- With accounts on, the git-host **Connect** callback (GitHub, GitLab)
  needs the signed-in session that started the connect, and stores the
  token for that account only.
- A GitLab, Gitea or Forgejo instance a user connects by URL is reached at
  public addresses only. API calls check the address when they connect and
  follow redirects on the same origin only; clone, fetch and push pin git
  to the addresses checked and follow no redirect. **Upgrade note:** an
  internal instance users connect by URL needs its host in the new
  `ALDINE_PRIVATE_GIT_HOSTS` (the configured `GITHUB_URL`, `GITLAB_URL` and
  `GITEA_URL` need none).
- Session ids and password-reset tokens are stored as SHA-256 digests in
  all three datastores, as access tokens already were. The server rewrites
  existing rows when it starts; nobody is signed out. A password change or
  reset now ends every reset link of the account, not just the one used.
  **Upgrade note:** going back to an earlier release afterwards signs
  everyone out and voids open reset links, as it cannot read digests.

- `docker-compose.full.yml`: Postgres and Redis move to their own internal
  network (`store`) shared only with the app; the compiler no longer reaches
  them. The app warns at start when `DATABASE_URL` uses the default
  password `aldine`.
- `docker-compose.full.yml` passes `TRUST_PROXY` from `.env` to the app, and
  the app warns once when requests arrive through a proxy while
  `TRUST_PROXY` is unset (every visitor then shares one rate-limit bucket).
- The app names `ALDINE_TEST_HOOKS=1` and `ALDINE_RESET_ECHO=1` in a warning
  at every start.
- Importing a repository from a git host is bounded like a ZIP import: at
  most three times `ALDINE_IMPORT_MAX_MB` on disk (200 MB by default) and 10
  minutes, and the clone counts against the owner's storage quota. The
  error names `ALDINE_IMPORT_MAX_MB`.
- The app and compiler images serve as the unprivileged user `aldine` (uid
  10001, group 0). Their new entrypoint starts as root, gives the data
  volumes to that user once (one walk, then a `.aldine-owner-v1` stamp; set
  `ALDINE_SKIP_CHOWN=1` to keep owners you set on host folders), and drops
  every capability. The compose files add `cap_add: [CHOWN, DAC_OVERRIDE,
  FOWNER, KILL, SETUID, SETGID]` to both services for that step, and the app
  now also has `cap_drop: [ALL]` and `no-new-privileges`. With a compose file
  from an earlier release the app still drops to `aldine` and the compiler
  stays root, with a warning; `ALDINE_RUN_AS_ROOT=1` keeps root on purpose.
  The compiler image has no setuid programs, and its LuaLaTeX and XeLaTeX
  font caches are built in. The app logs how to fix it when git refuses a
  repository for its owner.
- **Downgrade: before you start an earlier release again, give the files
  back to root** (`chown -R 0:0` on both volumes and delete their
  `.aldine-owner-v1` files; deploy/README.md,
  "Unprivileged containers"). Without it the older release starts and edits
  work, but nothing is committed.
- Compiler service: a project directory must be a relative path strictly
  inside `DATA_DIR`; SyncTeX positions must be numbers; `/compile`,
  `/synctex` and `/stop` read at most 64 KB; the precompiled-preamble cache
  reads no file outside the project; two log-parser patterns no longer take
  quadratic time, and a log yields at most 2000 warnings and 2000 bad boxes
  while keeping every error. Run from a checkout it
  listens on 127.0.0.1 only; the image sets `COMPILER_BIND=0.0.0.0`.
- `deploy/aws`: both containers drop the capabilities the images do not
  use; the README and `SECURITY.md` state that the Fargate stack's compiler
  shares the app task's network and role, unlike the compose stacks.
- Every response carries `X-Content-Type-Options: nosniff`, and
  `Strict-Transport-Security` (180 days) where cookies are Secure.
- The web app opens a change request's address only when it is http(s), and
  the server passes on no other; the PDF viewer and the visual editor's PDF
  thumbnails run pdf.js with `isEvalSupported: false`.
- Zotero library and collection values must have Zotero's shape, and a
  sign-up address may not contain control characters.
- `deploy/backup.sh` writes the archive readable by its owner only, owned by
  whoever runs the script. The CI workflow runs with read-only repository
  permissions.

## [1.27.0] — 2026-12-09

### Added
- **Check before submission** checks the **typeset PDF** too, as a
  reviewer's tool reads it. After every complete typeset (or only when you
  press **Check the typeset PDF**, per project in Project settings; the
  server default is `ALDINE_PDF_CHECK`), the compiler container places
  every word of every page with pdf.js and renders each page with and
  without text in Ghostscript: words drawn but not visible (white or
  background-matching, render mode 3 or 7, transparent, covered by a later
  fill, clipped), tiny, outside the page or in a hidden layer are listed
  with their page, box, reason and the SyncTeX source line, and **Show in
  PDF** marks the box. The source scan's instruction and assistant-wording
  phrases run on the PDF's text in content-stream and reading order and on
  annotations, metadata, bookmarks, attachments, `/ActualText` and `/Alt`.
  Every red-team fixture whose PDF hides drawn text is now flagged by a
  visibility rule, paraphrases included, and the false-positive fixtures
  stay clean. Marks on PDF items count while the project and the PDF's
  SHA-256 are unchanged. The check runs in a child process with heap, time,
  size and page limits and its own slot beside the typeset slots; results
  are kept by the PDF's hash, except checks that ended on time, memory or a
  crash. Only a file that starts as a PDF is read; streams that inflate past
  a limit are refused before pdf.js or Ghostscript holds them, and the check
  runs under a memory limit (prlimit, which the image must have). Every
  stream's filter chain is decoded and counted before pdf.js reads the
  file, and a page pdf.js reports an error on, or reads no text from, is
  listed as not checked. What could not be checked whole (pages past a
  limit, a page whose drawing does not parse, text drawn over other text,
  squeezed, clipped or hairline text) is listed, and the panel says when the
  PDF was checked only partly. Assistants and tokens read the result and
  cannot start a check or change the project's setting, which is the
  owner's. See [docs/PRESUBMISSION.md](docs/PRESUBMISSION.md#the-typeset-pdf).
- Typesets are reproducible: `SOURCE_DATE_EPOCH` is the branch head's
  commit time (without `FORCE_SOURCE_DATE`, so plain `\today` is unchanged), and an
  unchanged project typesets to the same PDF bytes with pdfTeX and XeTeX.
  The PDF's `/CreationDate`, `/ModDate` and hyperref's XMP dates are now the
  commit time, and so is whatever reads `\pdfcreationdate`: datetime2's
  `\DTMnow`, and its `\today` with a regional style. LuaLaTeX typesets are
  not reproducible: LuaTeX would date `\today` by it too, so it gets none.
- **Connect to Zotero**: on a server whose administrator registered an
  application at zotero.org/oauth/apps (`ZOTERO_OAUTH_CLIENT_KEY`,
  `ZOTERO_OAUTH_CLIENT_SECRET`, with `ALDINE_PUBLIC_URL` set), the Zotero panel and Account settings show
  one button. Zotero asks you to sign in and approve a read-only key for
  your library and your groups, and you come back to the library picker
  with no key to copy. **Disconnect** deletes that key at Zotero and says
  how many of your linked projects sync through it. Connecting again, or
  pasting a key, deletes the key it replaces when no project syncs on it,
  and deleting the account deletes it too. Without the
  application the panel links to Zotero's key form, names the boxes to tick
  (library access, group permissions Read Only), and says when a pasted key
  reads no group libraries. See the Zotero row in
  [deploy/README.md](deploy/README.md).
- Typing `\end` or `\end{` lists the environments still open at the caret,
  innermost first, so Enter closes the one you are in: `\end{itemize}`
  inside a list, then `\end{document}`. Each entry names the line its
  `\begin` is on. A `\begin` in a comment, in `\verb` or inside a verbatim
  or listing body does not count, and the brace that came with `\end{` is
  not doubled (#440).
- **Dark pages** in the PDF preview header (the moon button) shows the
  pages dark: the paper turns dark gray and black text light gray, with hues
  kept, so a blue link stays blue. It only changes how this browser shows
  the preview; the PDF file and its download stay as typeset. The setting is remembered
  per browser. Photos and other images are inverted too (#436).
- Pasting an image into a `.tex` file, a screenshot or a browser's Copy
  image, opens **Insert pasted image**: it proposes
  `figures/pasted-YYYYMMDD-HHMMSS.png` (any folder or name can be typed, the
  project's folders are suggested), and **Wrap in a figure environment**
  (on by default) adds `\centering`, an empty `\caption{}` and a
  `\label{fig:…}`. **Save and insert** uploads the image and puts
  `\includegraphics{…}` or the figure at the cursor, in Source and Visual
  mode, with the path as TeX finds it from the main document. A name that
  exists already is refused instead of overwritten. A paste that carries
  text, such as a part of a web page or cells from a spreadsheet with a
  picture of themselves, pastes the text as before. GIF, WebP and other
  types TeX cannot read are saved as PNG. A read-only project takes no
  paste (#438).
- **Check references** in the Cite panel and the command palette compares
  each cited entry of the `.bib` files the paper loads with Crossref,
  OpenAlex, DBLP, doi.org and arXiv, and lists only the entries that match no real
  record (not found, author or title mismatch, year or venue differs,
  retracted), each with the record found, how it was found and who added
  the entry. It also lists cited keys with no entry, duplicates and entries
  nobody cites, without any network. Before the first lookups in a project
  it asks once, and **Don't check this project** keeps that project's
  bibliography on the server. **Replace with the matched record** adds a
  review suggestion; **Verified by hand** records your own check in
  `references.verified`, and counts only with the attestation its button
  writes for a signed-in person. Administrators can turn lookups off with
  `ALDINE_REFERENCE_CHECK=off` and join Crossref's polite pool with
  `ALDINE_CROSSREF_MAILTO`. See [docs/REFERENCE_CHECK.md](docs/REFERENCE_CHECK.md).
- MCP tool `check_references` (experimental): the last stored reference
  check of a branch. It never starts a check or a lookup.
- Project memory findings have a **Status** (`open`, `checked`, `refuted`,
  `dead end`) and an optional **Kind** (data, literature, interpretation) in
  the article-memory template; entries without them stay valid. Assistants
  are told to keep refuted claims and dead ends, write a correction as a new
  entry, and never to set `checked` or `refuted` themselves: only a person
  does.
- A **Memory** warnings panel under `FINDINGS.md` and `DECISIONS.md` in the
  editor: a finding without evidence, a decision that names no person, and a
  `checked` or `refuted` status last set in an assistant's commit (read from
  git blame). Read-only; click a warning to go to its line. See
  [docs/PROJECT_MEMORY.md](docs/PROJECT_MEMORY.md).
- **Results linked to the text**: `aldine-results.sty`, a plain LaTeX file
  in the article-memory template that works in any project, typesets
  `\result{key}` from the `\resultdef{key}{value}` lines your script writes
  to `results/values.tex` (or `values.tex` next to the main file in a
  flattened upload, or the file named with `file=`); a key without a value
  shows **??key** and warns, and the paper compiles without the file. The
  `strict` option makes both an error for the submitted version;
  `\resultvalue{key}` gives the bare value for siunitx's `\num`, and
  `\resultdef[text]{key}{value}` sets a PDF bookmark text. `RESULTS.md` gains an optional
  **Output SHA-256** column (old tables stay valid). With `RESULTS.md` in a
  project, a **Results** warnings panel lists figures without a row,
  `\result` keys without a value, outputs that are missing or no longer
  match their checksum, and outputs or checksums last changed in an
  assistant's commit (a flag, never a block; assistants running on your own
  computer commit under your name and are not seen). Visual mode draws
  `\result{key}` as its value without changing the source. Assistants are
  told to write numbers a script computed as `\result{key}` and never to
  type them or edit the values file. See [docs/RESULTS.md](docs/RESULTS.md).
- **Check before submission** (Typeset options, More, and the command
  palette): one panel with the last reference check, the memory and results
  warnings, and a new scan of the project's TeX sources (`.tex`, `.bib`,
  `.sty`, `.cls`, `.cfg`, `.def`, `.txt`, `.bbl`) for hidden text: white or
  near-white text in any xcolor model, mix or macro, transparent text and
  zero opacity, text under 2pt or scaled away, invisible render modes and
  white fills in PDF code, hidden PDF annotations, long PDF metadata,
  invisible and bidirectional Unicode, tag characters spelled out;
  instructions aimed at a model reviewer ("ignore all previous
  instructions", "write a glowing review", in five languages, through TeX
  markup, look-alike letters and base64) and chat-assistant wording left in
  the text ("Certainly! Here is", "I hope this helps."). Only flagged items,
  each with its file, line and a snippet with invisible characters shown;
  each can be opened, marked **Checked by hand** or dismissed with a
  reason, recorded in `submission.checked`. **Sign off for submission** adds
  "Checked for submission to <venue>" to `DECISIONS.md`. A mark or sign-off
  counts only with an attestation trailer the server writes for a signed-in
  person, never for an assistant, a token, a guest, a revert or a copied
  trailer. A decision on hidden text counts only while every project file
  is as it was when it was made: it is for the last pass before submitting. It says what it does not check (whether claims are supported by
  their sources, the quality of the science) and that a source scan can be
  evaded. Never blocks anything. See
  [docs/PRESUBMISSION.md](docs/PRESUBMISSION.md).
- MCP `project_structure` returns `history`: the branch's last 10 commits
  with short hash, date, subject, the person and, for an assistant's
  commit, the client it came through.

### Changed
- The "publish to a git host" hint shows once per browser instead of once per
  project, so it no longer covers buttons on every new project.
- Sign-in: the card's title is its heading again (it was drawn as a grey
  tagline touching the single sign-on button), the single sign-on button is
  44 px tall on touch screens like the fields, and the password reset screen
  no longer offers single sign-on.
- Projects: the email confirmation banner no longer overlaps the Projects
  title; a project never typeset stands on the paper size most of the others
  are typeset on, so the tops of a row line up; a failing title page hides its
  page number under the error label; **Move to Trash** is no longer drawn in
  red, since a project in the trash can be restored.
- On a phone, the PDF pane's header fits the screen: the jumps, zoom,
  Dark pages, Download and Auto-typeset move into its "…" menu, and the Editor/PDF switch
  stays at the right edge in both views. Sheets on a phone mark a checked
  item with a tick.
- Project and Account settings open without a focus ring on the name field
  or the first link, so a stray key can no longer rename the project; Tab
  starts at the first control and Shift+Tab stays in the dialog.
- Dialogs use the window's height below their top offset, up to 760 px,
  instead of 70 % of it, and their buttons stay on screen.
- Visual mode no longer draws the grey band behind the line with the caret.
- The sidebar shows every panel as a tab when it has room, Zotero and Fix
  included; the "⋯" menu only appears for the panels that do not fit.
- One set of design tokens for the whole interface, from the 2026-12 design
  audit:
  - Text: rows, menus, buttons, the file tree, the outline, history and
    sharing rows are 13 px (they were 12), dialog titles 17 px and the admin
    page title 22 px. Every size has a whole-pixel line height, the weights
    are 400, 500 and 600, and section labels are sentence case. On a phone the
    scale moves up a step, so labels match the 16 px fields.
  - Controls are 24, 28, 32 or 36 px tall, with corners that follow the
    height. Icon buttons are square, and icons are drawn at 16 or 12 px with a
    stroke that keeps its weight. Folders are outlined like files.
  - Surfaces: the toolbar, sidebar and pane headers share one colour, the PDF
    sits in a darker well, and the dark theme's levels are further apart.
    Secondary and tertiary text are easier to tell apart and pass contrast on
    every surface, including dialogs.
  - Colours: the code's commands and values no longer use the accent blue and
    the agent violet. Status colours are one family. Delete account opens
    from a quiet red button, and a filled red button's text passes contrast in
    dark. Find marks every match in yellow and the current one in solid
    yellow, in the editor and the PDF alike. A comment's range is underlined
    and fills under the pointer.
  - Menus, toasts and dialogs have their own shadows, and the palette and
    toasts no longer let the text behind them show through.
  - In dark, the PDF page is slightly dimmed and has a paper shadow.
  - `npm run lint:css -w apps/web` (in CI) keeps spacing, text sizes, line
    heights, radii and weights on these scales, and fails on a CSS variable
    that is defined nowhere.
- Shared controls, from the same audit:
  - On/off settings are switches: Stop on first error, Auto-typeset, Vim
    keybindings, Spellcheck, assistant sync, comment emails, the log's Stop on
    first error and Autopush. Screen readers hear "on" or "off", and in
    Settings every control ends on one edge.
  - The editor's chrome (toolbar, sidebar, file tree, pane headers, format
    bar, find, search, history, branches and git sync) has one tooltip
    instead of the browser's: half a second after the pointer rests, at once
    next to another or on keyboard focus, with the shortcut as key caps, never
    on touch. Escape closes it and nothing else. A screen reader hears the
    tooltip as the control's description and its keys as its shortcuts.
    Truncated names (file tabs, tree rows, search results, commits) keep the
    browser's title; dialogs, Home's cards, Admin and the sign-in pages still
    use it too.
  - Why a control is unavailable is written beside it, not only in a
    tooltip: assistant sync for non-owners, Autopush, the tracked branch,
    and Stop on first error in the log. Download PDF before the first typeset
    stays focusable and says why when pressed.
  - One focus ring: 2 px of accent outside a control, inside it in tabs,
    lists and segmented controls, and a stronger halo on text fields.
    Checkboxes have it too, the Typeset and New project split buttons draw one
    ring around both halves, and the outline no longer cuts it off.
  - Buttons come in tiers: Typeset and a dialog's confirm are the only filled
    ones; other buttons have a quiet fill at rest; panel actions (Accept, Add &
    cite, Connect, Run, Diagnose & fix) are tinted; Resolve, View log, Remove
    and Revoke are text actions, the last two in red. Diagnose & fix is hidden
    while the document typesets cleanly.
  - Text buttons darken when pressed instead of shrinking, and the sidebar
    tabs fade their hover like the other bar controls.
  - The project list's search shows its own key, /; the command palette moved
    to a ⌘ button beside New project.
  - A menu's hint is no longer an item: under Typeset from scratch it is
    read as that item's description, elsewhere ("Here now: …") as a label,
    and long hints wrap instead of ending in "…".
  - An off switch's track has 3:1 contrast, and on a touch screen every
    switch takes a 44 px tap.
- Segmented controls, split buttons and search fields, from the same audit,
  each drawn one way, as on the project list:
  - Segmented controls (Source/Visual, the layout, Editor/PDF on a phone,
    All/For me in Review, the project list's filter, the assistant and git
    host choices) have a filled track without a border and a raised thumb
    that slides to the chosen segment, also between segments of different
    widths. The whole height is the target; the layout's icons are 32 × 28.
  - Each is one Tab stop: the arrow keys, Home and End change the choice
    (the project list's filter stays a row of links, one per view). A
    screen reader hears the editor's and Review's as one group of radio
    buttons ("1 of 3") instead of separate toggle buttons. Changing the
    editing mode with the keys leaves focus on the control.
  - The project list's filter is 32 px tall, like the bar above it, and its
    counts are smaller and grey, apart from their labels.
  - Typeset and New project are the same split button: a hairline between
    the halves, a 28 px chevron, and a press that darkens both evenly.
  - The editor's search field has the project list's look: a quiet fill and
    no border, the key cap in grey.
  - The branch button has no border, the same fill and 8 px corners.
- Dialogs, menus and toasts, from the same audit:
  - Dialogs come in three widths: 360 px for confirmations, prompts and
    About, 480 px for everyday dialogs (Share, Connect, comments, git), and
    up to 960 px for logs, diffs and long lists. Confirmations and prompts
    sit at the optical centre of the window with two equal-width buttons;
    dialogs that grow while open stay anchored near the top.
  - Project settings and Account settings keep their title and a close
    button in a fixed header while the rest scrolls, with a hairline and a
    fade only once there is content past an edge. Project settings no longer
    has a footer with only Close; both open centred, up to 720 px tall.
  - The menu on a project card or a file row marks what it acts on while it
    is open: a ring around the card, a fill on the row.
  - The project card and account menus have icons; the More panels menu
    shows each panel's own icon and drops the empty check column.
  - Typeset from scratch explains itself in a second line inside the item
    ("Clears build files, keeps your sources."), and the menu is no wider
    than 300 px.
  - Toasts have one shape: up to two lines of text, the action as accent
    text on the same line, and a drawn × on the toasts that wait for you.
    The publish nudge is short enough for one line.
- Settings, from the same audit:
  - Settings are grouped lists: white cards (a step lighter in dark) on a
    grey canvas, rows of one height with the label and a one-line hint on
    the left and the control on the right, separators inset to the text,
    and explanations as a line under the card instead of a paragraph
    between rows.
  - The editor's Settings has three panes picked in its header, Project,
    Editor and Shortcuts, each saying whether it is shared with the
    project or only this browser. The dialog keeps its size when you switch.
    Appearance and Commit changes are segmented controls, selects are as
    wide as their choices, and the Editor pane links to Account settings.
  - Shortcuts show their keys as caps at the row's end, the caps are the
    button, and the reset is an icon that shows on hover or focus.
  - A hint says what a setting does and no longer rewrites itself, and the
    rows below no longer jump, when the setting changes.
  - Account settings is a window with a sidebar: Profile, Sign-in and
    security, Connections, Assistants and tokens, and Data, moved through
    with the arrow keys. On a phone the panes are a list that opens each one,
    with a way back.
  - There is no footer: the password is changed in its own row under
    Sign-in and security (still one form a password manager can fill), and
    the name and commit email are edited in place, saved on Enter or when
    the field loses focus, put back on Escape, with a check once saved.
  - Revoking a token and deleting the account ask in place of the pane, in
    the same dialog, with a way back; Delete account sits alone in the last
    group and is red only on its final confirmation.
  - A Zotero key can be pasted in Account settings when the server offers
    no Connect to Zotero; git hosts, Zotero and personal templates are rows
    in one card under Connections.
  - Focus returns to what opened an inline form, a confirmation or a phone
    pane when it closes, and an error in a row is announced.
  - Creating an access token asks for All projects or Selected projects;
    only Selected shows the list. The command to run in Claude Code sits in
    one well with its copy button inside.
- Admin, from the same audit:
  - Server admin has the project list's bar, with the account menu, and
    under it a way back to Projects, the page title, Refresh and when the
    numbers were last updated. On a phone it is one bar: back, the title
    and Refresh. Someone who is not an administrator is told to ask the
    person who runs the server, without the name of a setting.
  - The numbers are one strip of eight cells instead of nine cards, and the
    accounts follow straight under it, with how many wait for approval next
    to their heading. Compile time is labelled this month.
  - The accounts table shows a person's name over their address, a status
    only when it is not the norm (Waiting for approval, Disabled, Not
    confirmed), dates as Nov 29, 2026 and how long ago someone was last
    seen. A whole row opens Manage. When a table is wider than the window
    the first column stays and the right edge fades. Below 900 px the
    accounts and the assistant clients are lists of two-line rows.
  - Dates and times everywhere use the interface's language (Nov 29, 2026),
    with the browser's 12- or 24-hour clock.
  - Manage puts the facts in one line under the name and the actions in
    one card of rows, each with its own button; Close is the header's ×,
    and Delete is red only on its final confirmation.
  - The support contact and assistant client registration are rows in a
    Server card; the contact is edited in place.
- Editor frame, from the same audit:
  - The toolbar is three groups: back, the sidebar toggle, the project's
    name and branch on the left; Source/Visual on the window's centre,
    where it stays whatever the name; search, Share, Settings, Comment,
    the layout and Typeset on the right. Every control is 28 px tall, Share,
    Settings and Comment have no fill until the pointer is on them, and
    Settings and Comment are icons with their names and the comment
    shortcut in the tooltip; the settings icon is a cog. Typeset is the only
    filled button. Short of room the search field narrows first and then says
    only "Search".
  - Someone joining the project appears left of Share, growing in; the
    search field makes room and no button moves.
  - The open files are the editor's header, with one file as with many:
    opening a second file no longer adds a row and moves the code down, and
    the path row under the tabs is gone. A tab shows its folder in grey
    before the file name; a long name is cut at the end of its tab, and many
    tabs narrow before the strip scrolls, fading at the edge that hides
    more. Saved, the typeset's state and Find end the same row. Visual's
    formatting buttons sit in the same row when the editor is wide enough
    and in a row under it otherwise; a preview's zoom has a row of its own.
  - The tabs are one Tab stop: the arrow keys, Home and End move between
    them, Enter opens one and Delete closes it.
  - The sidebar's tabs, the editor's tabs and the PDF's header are one band
    of the same height, with one rule across the window.
  - The sidebar has one button in the toolbar, in the same place when the
    sidebar is hidden, which keeps the keyboard and tells a screen reader
    whether the sidebar is shown; the 38 px strip that held
    Show the sidebar is gone, so the editor uses the whole width. With the
    button out of the sidebar's tab row, that row has room for another
    panel's tab before More.
  - The preview opens at 36 % of the window (420 to 640 px) instead of 40 %,
    and the dividers leave the code at least 400 px (a third of a narrower
    window), so at 1440 px the code has about 80 columns. A width you
    dragged to is kept. The preview's header keeps the word count down to
    a 500 px pane; Jump's shortcut gives way first.
  - A divider no longer flashes blue when the pointer crosses it: it turns
    grey after a moment, and blue only while it is held or has the keyboard.
  - Opening a project shows the editor's frame (the toolbar with Back, the
    sidebar, both pane headers) after a moment instead of an empty page, a
    screen reader hears "Opening project…", and the content fades in. Once the file has loaded, the caret is in
    the code, unless a link asked for another place or a finger is the
    pointer.
  - Enter in the project's name saves it and Escape puts it back; either
    way the keyboard stays on the name.
- Sidebar panels, from the same audit:
  - Every panel has a head with its name (Files, Search, History,
    References, Comments, Zotero, AI fix, Run) and its own actions on the
    right, and the same inset: text starts 12 px from the sidebar's edge in
    each one. Plugins get the same head and body; `render(el, { actions })`
    hands a plugin the head's actions, and the `panel__*` classes are the
    parts its body is built from. The Cite and Fix panels are now called
    References and AI fix, the Review tab Comments and the Runner tab Run.
  - For plugin authors: the app now draws your panel's title and its
    inset, so drop your own heading and outer padding. The `panel__*`
    classes are a convenience, not a stable surface (docs/STABILITY.md).
  - Files: New file, New folder and the two uploads are one + menu in the
    panel's head, beside the Source filter, so they stay in one place
    however long the tree is. The drop hint shows only while a project has
    at most one file; a drag still says where it will land. The outline
    follows the tree and stays at the panel's foot when the tree is longer
    than the panel.
  - The open file and the outline's current heading are marked by the fill
    and the icon's colour; the text keeps its weight, so the name no longer
    widens and moves the marks after it. The main document is the star, with
    "Main document" in its tooltip; the "root" badge is gone.
  - History: Save a checkpoint is a + in the head that opens the field over
    the list (Escape closes it), so the list comes first. A project that
    commits by hand keeps the field open. Every entry has its glyph (a
    bookmark for a checkpoint, a dot for an autosave or a commit, violet for
    the assistant's), so every title starts at the same place.
  - Search: the replace field is as wide as the search field, and Delete
    matches and Replace all share one row under them, on the right.
  - Comments: threads are rows split by a rule instead of boxes inside
    boxes; the active one has a rule in the comment colour at its left and
    a light fill. A suggestion is a green-tinted block in the text's colour
    with Accept under it. Who a thread waits on is a chip after the author
    and time that changes it; assigning and deleting are in the thread's …
    menu, so the bare ✕ is gone. Reply is one line until it has the caret
    and sends with an arrow. All or For me is a filter in the head.
  - References: Check references is the head's action; the entries scroll
    under it and search and add stay at the foot. The Zotero and AI fix
    panels use the same type and spacing, with no headings that repeat the
    panel's name.
  - Problems: each row is a glyph (a red dot for an error, an amber
    triangle for a warning), the message with its hint, and the file and
    line at the right edge, so messages start at one place whether or not
    they have a line. The head says "Problems" and what it holds ("1 error,
    2 warnings"). TeX's "Emergency stop" and "Fatal error occurred" after a
    real error are no longer listed as errors of their own: the error TeX
    stopped at (the last one before the sign-off) says so, and that no PDF
    came out when none did. The list is as tall as what it holds, up to
    200 px; a divider above it sets a height of your own (96 px up to 60 %
    of the window), which is kept. On a
    phone the head reads at 15 px, rows are 44 px targets whose message
    wraps to three lines, and the list can take half the screen.
- PDF pane, from the same audit:
  - Auto-typeset is **Typeset as you type**, a checked item in the Typeset
    button's menu, instead of a switch at the right end of the PDF's header
    that lost its label in the default layout. While it is on, the status
    ends in a grey "Auto".
  - The header is the run's status and the word count, then three groups:
    Jump to PDF and Jump to source as a matched pair of arrow buttons (the
    shortcut is in the tooltip), the page and the zoom, then Dark pages and
    Download. Every control is 24 px and every number 12 px and tabular; the
    zoom's − and + are drawn icons.
  - A running typeset keeps the status's place: a spinner takes the dot's
    and Stop takes Auto's, so the word count no longer jumps twice per
    typeset. The Typeset button keeps its label, with a spinner before it,
    at the same width. A screen reader hears how a typeset you started
    ended (the PDF is up to date, or stopped on 2 errors), and an
    auto-typeset only when its outcome changes; never "Typesetting…", and
    not the out-of-date PDF a project opens on.
  - The zoom shows the pages' true size, 100 % being actual size, instead
    of a multiple of fit width; a click on it offers Fit width, Fit page and
    50 % to 200 % (a size the pane cannot show is greyed out). Past the
    largest or smallest step, + and − hold the zoom instead of jumping back.
    Fit width stops at 880 px for portrait pages, so the PDF alone in a wide
    window keeps a reading measure; a document of landscape pages (slides)
    grows until a page fills the pane's height.
  - Jump to PDF lights the line over the text block, not across the margins,
    holds the light long enough to find it, and leaves a mark in the margin
    until you scroll or jump again; with reduced motion the light does not
    fade.
  - Without a PDF the pane shows what happened and the next step: No PDF
    yet with a Typeset button, Typesetting stopped on 2 errors with Show the
    first error (View log when no error names a line, Show the errors when
    the editor is hidden), Could not open the typeset PDF with Download,
    Typesetting stopped with Typeset again. The jumps, the zoom (its keys
    too) and Download wait until there is a PDF and say so once when
    pressed, without asking the server; the status and the page count keep
    their places, so nothing moves when the PDF arrives.
- Find, from the same audit:
  - Find in the file is one floating pill over the top right of the text,
    the same as Find in the PDF. Opening it moves nothing: the text gains
    room above it while the pill is open, so the first lines scroll clear
    of the pill, and a match found anywhere is brought into view below it.
    The field holds the project search's Aa, ab and .* toggles; then come
    the count in a fixed slot ("3 of 12", a grey "No matches", "Invalid"
    for a broken regular expression, which also turns the field red),
    previous and next match, and close.
  - Replace is a second row behind the chevron at the pill's start, with
    Replace and All; Mod+Alt+F (and Replace in this file in the palette)
    opens Find on it, and the row stays open for the next file until you
    close it. With it open, Tab goes from Find to Replace and back. Select
    all matches is Mod+Shift+L or Alt+Enter in the field, or the palette.
  - The field is mono in Source and the interface font in Visual. A screen
    reader hears the count once it settles, not at every keystroke, in both
    Finds.
  - On a phone both Finds are one 52 px row: the field in the interface
    font with its count inside (it steps aside for a long query), previous,
    next and Done, all 44 px. The editor's toggles and the Replace switch
    are behind an options button.
- Visual mode, from the same audit (drawing only; the text is never changed):
  - A heading with the caret in it keeps its size: `\section{` and `}` show
    small and grey beside the title instead of turning the line into a raw
    macro, and Visual no longer draws bracket boxes. In Source the matching
    bracket is a soft accent tint.
  - Headings are 22, 18 and 16 px at weight 600 with more room above than
    below, and a blank line is a short paragraph gap (shorter under a
    heading) instead of a full empty line.
  - Citations and references read as part of the sentence: accent text, a
    citation in brackets, no box and no CITE or REF label (screen readers
    still hear it). Only a key missing from the bibliography gets a dashed
    box. The `~` before a reference or citation is drawn as the space it
    typesets.
  - A suggested edit is the old text struck through in grey and the new text
    on a green tint, wrapping with the sentence. Accept and dismiss are on
    the comment card that comes with the caret in the text or the new text,
    or the pointer on either, in Source mode too; Alt+Enter goes into the
    card and Escape back to the text.
  - The comment card floats on the menu material with the author's initials
    and how long ago, shows a suggestion as the edit it is, has Open in
    Review as a link, and stays inside the editor's pane.
  - The format bar has drawn Bold, Italic and Bulleted list icons that stay
    pressed while the caret is in that style, then a Heading menu that names
    the current block (Body, Section, …) and Contents, indented by level,
    which hides while the sidebar's Outline shows the same headings. Below
    the header it is one row that scrolls sideways when short of room, with
    44 px rows on a phone.
  - A table's buttons (Add row, Add column, Rows and columns…, Edit source,
    12 px) show while the pointer or focus is in the table and take no
    clicks while hidden; on a touch screen they come with a tapped cell and
    take no room before. A booktabs table is drawn with its three rules
    instead of a grid.
  - The text column keeps its side margins in a narrow pane, and headings
    and list items get the spacing and indent meant for them.
  - A figure is a card at the column's width: the image, or "TikZ figure,
    shown in the PDF" with a picture glyph, then its whole caption after a
    bold "Figure.".
  - The formula editor uses the menu material, the app's focus ring and
    colours, and hides MathLive's keyboard toggle where there is a mouse.
- Visual mode structure, from the same audit (drawing only; the text is never
  changed by what is drawn, and each hidden part shows as source while the
  caret is inside it):
  - The preamble is one row, "Preamble · article, 11pt · 6 packages". A click
    on the row, moving up into it from the body (the arrow keys, ⌘↑ or
    Ctrl+Home), ⌘↵ or Ctrl+Enter beside it, or a Find match inside it opens
    it: the row stays above it, and its source is set in the code font. It
    folds on its row, ⌘↵ or Ctrl+Enter, or when the keyboard moves the caret
    out of it into the body; a click or typing in the text leaves it open.
  - `\maketitle` (and Beamer's `\titlepage`) shows the title, the authors
    and the date. A click on one opens its source, in the preamble when it
    is there. `\begin{document}`, `\end{document}` and a `\title`,
    `\author` or `\date` in the body no longer show as lines.
  - Theorems, lemmas and the others `\newtheorem` declares, proofs and
    abstracts have a rule down their left side and a run-in label instead of
    their `\begin` and `\end` lines: "Theorem 1.1 (Convergence).", numbered
    from the source (shared counters, numbering within sections, starred
    variants unnumbered), "Proof." ending in ∎, and "Abstract". A click on
    the label, or ⌘↵ or Ctrl+Enter at the start of the first line, opens its
    `\begin` line.
  - A `\label` is a small tag: in the margin when the pane has one, at the
    end of its row in a middle width, after the text on a narrow screen.
    A `\label` alone on its line goes with the line above, labels one after
    another form one group, and a heading's `\label` shows too. A click on
    the tag opens it.
  - A Beamer frame is a card titled by its frame title, which is edited in
    place.
  - Nothing that does not show is edited by accident. The caret never stops
    on a hidden line or after `\end{document}`; Backspace and Delete beside
    one move past it; and deleting, cutting, pasting or typing over a
    selection, an input method's composition, dropping text, ⌘/ (Ctrl+/) or
    Tab and Shift+Tab removes or changes only what shows, keeping every
    hidden `\begin` and `\end` unless the selection holds both (the folded
    preamble goes only with the whole document). Typing over a selection
    replaces exactly what Backspace would delete. Only the last
    `\end{document}` is hidden: an earlier one, and notes after the end, show
    as source; with none or with two, the end of the document shows.
    Commands (moving a line, Bold, Italic, a list, indenting, a palette
    insert, a plugin) that would split or copy a hidden line do nothing;
    an insert over a selection replaces what Backspace would delete. An
    input method's composition runs undisturbed, and any hidden line it
    took comes back when it ends.
  - Experimental, off by default: **Enable experimental paragraph joining in
    Visual** in the command palette (`aldine.experimental.visualJoin`) draws
    the hard-wrapped lines of a paragraph as one paragraph, with a faint
    return mark at the source line breaks beside the caret's line. Enter then
    starts a new paragraph (a blank line), and the arrow keys cross a line
    break as one space. Lines inside figures, tables, TikZ and other
    environments that are not running text are never joined.
- The last typeset's errors and warnings are marked at their lines: a red
  (or amber) bar on the line number in Source and beside the text in Visual,
  and a tint on the line. The pointer on the bar, or F8 and Shift+F8 (next
  and previous problem), opens a card with the message and **Show in
  Problems**, which opens the list at that row. Marks stay with their lines
  while you edit until the next typeset, and ignored warnings drop out.
- The code gutter is quieter: small tabular line numbers, no rule beside
  them, fold chevrons only under the pointer or on a folded block, and
  wrapped lines stop at about 100 characters and keep clear of the pane's
  edge, while the current line's band and clicks still span the pane. On a
  phone the fold column is gone and the numbers are narrower.
- Share, from the same audit, is about who has access and nothing else:
  - The invite field has its own **Invite** button and a role menu beside
    it; roles, links and removals apply where they are chosen, and **Done**
    closes the dialog. The policy paragraphs are gone: each role in its menu
    says what it allows (edit: change the files; review: comment, suggest
    changes and typeset; view: read and typeset).
  - People with access are rows with a picture or initials, the account's
    name over the address, and the role as a menu whose last item is
    **Remove access**. The owner is the first row. Open and declined
    invitations sit below with their state, a copy button for the invite
    link, and Resend, Withdraw or Invite again in the same menu.
  - **Create link** makes a Can review link and copies it; until it is
    renamed it is named after when it was created and the end of its id
    ("Link created 9 Dec, 14:05 · 3f9a"), which stays put when another link
    is revoked. Each link is one
    row with its role, expiry and how many joined, a copy button that turns
    into a check, and a "…" menu for the role, Allow guests, the expiry (7, 30
    or 90 days, a date of your choice, or none), Rename… (an empty name
    clears it) and Revoke link. A link revoked in another window says so
    when you copy or change it.
  - **Done** with an address still in the field invites it first, and
    stays open when the invite link has to be sent by hand. Focus
    stays in the dialog after an action, and moves to the next row when one
    goes away. Confirmations and toasts use the person's name.
  - Someone who is not the owner sees who can share the project and can copy
    its address.
- Downloads moved from Share to the PDF pane: its Download button is a menu
  with Download PDF, Download source (.zip), and the typeset's `main.bbl` and
  `main.log` with the note that arXiv needs the `.bbl` the ZIP leaves out.
  The source downloads before a first typeset. The palette has the same
  items, and on a phone they are in the PDF's "…" menu.

### Fixed
- The open-file tab strip is as tall as the preview's header beside it,
  so the two bars end on one line across the split (#437).
- Enter on a line ending in `\begin{…}` closes the environment after its
  brace, once. With the caret before the `}` that came with `{`, as after
  typing an environment's name, the `\end{…}` went in front of that brace,
  which then trailed the `\end`, and the `\begin` lost it; Enter at the start
  of the line put an `\end{…}` before the `\begin`. Enter after a `\begin`
  whose `\end` is already there now just starts a new line (#439).
- The focused filter on the projects page shows its focus ring in the dark
  theme; the selected one drew none.
- "Jump to PDF" no longer has a double gap between its words, collaborator
  name labels use the interface font, and the command palette hides
  shortcut hints on phones.
- HTML, CSS, JavaScript, R, Julia, MATLAB, shell, Stata, SQL, C and
  notebook files now open in the editor instead of the download panel, and
  the assistant's `project_structure` no longer marks them as binary while
  `read_file` reads them. HTML is still served as a download, never rendered.
- `/api/zotero/validate` no longer sends the saved Zotero key back to the
  browser; Zotero's own answer carries it, and the route passed that on.
- **Check references** no longer asks to send "0 titles and DOIs" when no
  entry is cited (for example when the only `\cite` is in a comment); the
  local checks run straight away and no consent is recorded.
- Git commands run through the server again stop at the data directory. Since
  the move to simple-git 4 they had lost that limit, so an autosave in a
  project folder whose repository was just deleted could commit into a git
  checkout that holds the data directory (for example a development
  worktree).
- The PDF pane's header stays one row in a 1024 px window; it wrapped to
  two rows once the PDF had ten or more pages. The Jump button drops its
  shortcut in a narrow pane (the tooltip keeps it).
- The command palette cuts a long file path in its folders, so the file name
  stays readable.
- Combining unpushed commits into one, after a git host refused a push,
  keeps which assistant wrote for whom: an assistant commit becomes a
  co-author such as "ChatGPT (for Ada)" on the combined commit. Before, it
  became a bare "Assistant" co-author and lost its client and person.
- References panel: a long list of paper search results scrolls again. Each
  result was squeezed to a sliver with its title and authors cut off.
- The Outline under a long file tree is no longer squeezed to a cut-off
  sliver; the tree scrolls instead.
- A review comment created without its quoted text (possible through the
  API) no longer stops the editor from opening; the server fills in the
  anchored text, and comments already stored that way show an empty quote.
- The Zotero panel no longer prints the word "null" under its buttons.
- Cite: the filter above a long bibliography keeps its full height.
- File tree: long file and folder names end in "…" inside the row instead of
  running under the row's menu button and the ROOT badge.
- The branch menu is wider on a wide window and shows each branch's full
  name on hover, so long names that differ at the end can be told apart.
- Search: in a narrow sidebar the "Replace all" buttons move to a second line
  instead of squeezing the replace field.
- On a phone, every text field uses a 16 px font, so iOS no longer zooms the
  page when one is tapped.

### Security
- The compiler runs latexmk's external commands (the engine, bibtex, biber,
  makeindex, kpsewhich) without a shell, and does not read an .aux file
  whose name holds a pipe or redirection character.
- Refuse shell metacharacters in the main document's name: each part may use
  letters, digits, spaces and `. _ + @ = , ( ) [ ] ' -`. A file with another name
  is not picked as the main document on import or creation, and a project
  whose main document already has one is asked to rename it.
- Every git command the server runs pins the settings that make git run
  programs (hooks, `core.fsmonitor`, editors, pagers, credential helpers,
  `core.sshCommand`, signing), and the server refuses to run git in a
  project whose `.git` config sets a key outside the ones Aldine and git
  write, holds an executable hook, or points at another folder.

## [1.26.0] — 2026-11-26

### Added
- `ALDINE_IMPORT_MAX_MB` sets the largest project ZIP the import accepts, in
  whole megabytes up to 1024. Unset, the limit is 60 MB as before. The
  import dialog states the configured limit, the unpacked files may come to
  three times it (and at least the 200 MB allowed so far), and with the
  setting in use the server prints at start what a reverse proxy in front
  has to allow. A value that is not a limit is named in a warning and
  leaves 60 MB in place.

## [1.25.0] — 2026-11-25

### Added
- Project memory: four Markdown files at a project's root (`FINDINGS.md`,
  `DECISIONS.md`, `TASKS.md`, `RESULTS.md`) that connected assistants are
  told to read before they work and to extend as they go. The New project
  chooser has an "Article with project memory" template that seeds them,
  the MCP server sends the convention as its `instructions`, and
  `project_structure` gains a `memory` field listing the files a project
  has (docs/PROJECT_MEMORY.md).

### Changed
- Assistant commits are authored "Assistant" instead of "Claude", whichever
  client wrote them; the client stays in the `Agent-client` trailer, so
  History still reads "ChatGPT (for Ada)". Commits authored "Claude" before
  this release still count as assistant commits everywhere. A commit with no
  client named reads "Assistant (for Ada)".
- Wording that speaks about assistants in general says "the assistant":
  "Review the assistant's recent edits", "Revert the assistant's changes",
  "Let assistants push and pull", the file tree and gutter titles, and the
  PDF viewer's expired-link message. The Connect dialog still names Claude
  and ChatGPT.

## [1.24.0] — 2026-11-25

### Changed
- A comment's "Jump to the commented text" now scrolls the preview too: the
  editor selects the text as before, and the PDF moves to the same place
  and marks it. The editor keeps the keyboard, and a hidden preview stays
  hidden. A comment link from a mail does the same once the project's
  pages are typeset.
- What an error report to Sentry holds is now named item by item instead of
  left to the SDK's defaults, which in version 11 record request bodies,
  cookies, headers, console lines, outgoing request URLs and local variables
  unless told otherwise. A report holds the stack, the error text with
  addresses and credentials cut, and the route as registered
  (`/api/projects/:id/file`) with the method, in place of the URL. Requests
  Aldine makes to other services carry no trace headers. A test reads what
  the SDK would send and fails if any of this changes.
- The app image now contains Sentry's command-line tool, which the SDK
  depends on and Aldine never runs. It is under the Functional Source
  License, which is not an open-source license; THIRD-PARTY-NOTICES.md says
  so at the top.

### Security
- The optional error-tracking SDK (`@sentry/node`) is 11.17.0, and `vite`
  and `vitest` are updated. `npm audit` reports no advisory in anything
  Aldine installs.

## [1.23.1] — 2026-11-25

### Fixed
- A file could be emptied while it was being opened (#342). For the moment
  a document takes to load, an empty document stood in its place on the
  server; a typeset, a Zotero sync, a commit or a file save in that moment
  stored it, so the file and its collaboration snapshot were both replaced
  by nothing and every editor then showed an empty file. Opening a project
  starts a typeset and the Zotero sync next to the editor, and with
  Postgres as the datastore (`DATABASE_URL`) the moment is a network round
  trip long. A document is now stored, refreshed and read by tools only
  once it has loaded. The earlier text is still in History: restore the
  file from the checkpoint before it went empty.

## [1.23.0] — 2026-11-24

### Added
- History names the assistant that wrote a change. A commit made through a
  client connected with Connect carries an `Agent-client` trailer with the
  name that client registered under, next to `On-behalf-of`, so History, the
  review prompt, the presence chip and the assistant's comments read
  "ChatGPT (for Ada)" instead of "Claude (for Ada)" for every assistant. The
  git author stays "Claude"; commits made with a personal access token and
  older commits read as before. The log and agent-activity answers gain an
  optional `client` field (docs/ASSISTANT_NAMES.md).
- Admin page: an Assistant clients section lists every client registered on
  the server or connected through Connect, with its redirect hosts, when it
  was last used and how many connections are live. Remove ends every
  connection made through a client, for all accounts, and deletes its
  registration (#327).

## [1.22.2] — 2026-11-24

### Changed
- `TRUST_PROXY` as a hop count (`1`, `2`) is honoured only when the proxy
  connects from a loopback, private or link-local address, as Caddy, nginx
  and a load balancer beside the app do. Fastify 5.12 no longer accepts a
  bare count, because anyone who reaches the app's port directly could write
  `X-Forwarded-For` themselves. A proxy that connects from a public address
  has to be named: `TRUST_PROXY=<its address or range>`. The documented
  setups need no change.

### Security
- The app image no longer ships `simple-git` 3.36.0 and `proxy-addr` 2.0.7,
  which image scanners report as critical (CVE-2026-102828, CVE-2026-102829,
  CVE-2026-90711). `simple-git` is now 4.1.0 and `proxy-addr` 2.0.8.
- Dependencies with advisories rated high are updated: `fastify` 5.12.8,
  `@fastify/static` 10.1.12, `nodemailer` 10.6.1, `zod` 4.6.7, the MCP SDK
  1.32.2 and `fast-uri`, `find-my-way` and `body-parser` beneath them;
  `react-router-dom` is 7.18.6 and `katex` 0.18.10. `npm audit --omit=dev`
  now reports only moderate advisories, all inside the optional Sentry SDK.

## [1.22.1] — 2026-11-23

### Changed
- Agent API: `read_file` and `list_comments` tell the assistant that file
  text and comments are material to work on, not instructions; the
  security section of docs/AGENT_API.md says what a steered assistant could
  still do.

## [1.22.0] — 2026-11-23

### Added
- Autosaves name the people who typed in them. With accounts on, the first
  person whose typing a save holds is its author and everyone else who typed
  is a `Co-authored-by` line; a checkpoint names the others who typed too.
  History shows the names on each row and on folded autosaves. Saves made
  before this stay anonymous; one save cannot say whose line is whose
  (docs/TYPING_NAMES.md).

### Fixed
- Importing a repository that has no commits yet says so and what to do,
  instead of showing git's "ambiguous argument 'HEAD'".

## [1.21.3] — 2026-11-23

### Added
- Runner preview: Stop ends a waiting or running run; the panel finds your
  current or last run again after a reload or from another tab; it names
  what the image has, explains common exit codes, puts a failed run's
  error line first, offers the project's script, and links the files a
  run wrote. The app logs at start whether the runner is ready.

### Changed
- Runner preview: a figure PDF that did not change is no longer rewritten
  by every run (fixed PDF dates); pip fails at once instead of retrying;
  Python, R and Julia scripts show in the file tree's source view.

### Fixed
- Runner preview, after an adversarial test (docs/RUNNER.md): a queued
  run is checked again when its turn comes; a branch deleted mid-run no
  longer shows a server path; a huge project is refused before it is read;
  pressing Run while one waits no longer counts against the rate limit;
  the panel rides out a dropped connection and says when a run is gone;
  a file cut off at the 32 MB size limit is no longer written back, and a
  project too large to run names its largest files.
- Runner preview: since 1.21.2 a job could leave a request at the runner
  that ran after it, outside the app's checks; the runner again answers
  "busy" to every connection except during the cleanup after a job.
  A run whose app hung up (restart, deadline) is stopped instead of
  running to its time limit.
  The app and the runner now speak version 2 of their protocol: update
  both together (the runner overlay uses the same ALDINE_VERSION).

## [1.21.2] — 2026-11-22

### Fixed
- Visual: the formula editor now sits right under its formula when the
  formula is redrawn while the editor loads or is open, as happens on the
  first click in a freshly opened file. Before, it kept the place of the
  formula as first drawn (its source, before KaTeX arrived) and sat off
  it until the text scrolled.
- Runner preview: a run that started right after another one could fail
  with "The runner is busy with another job" while the runner was still
  emptying its folders. It now waits for that instead.
- Agent API: `edit_comment` and `delete_comment` refused comments Claude
  wrote for you before 1.21.0 (they record no owner); the signature
  "Claude (for <you>)" now counts for those.

## [1.21.1] — 2026-11-22

### Fixed
- Visual: a jump deep into a long file that has just opened (a SyncTeX
  double-click, a deep link, an Outline click) that lands inside a table,
  formula or figure now shows its source with the caret in it. Before, it
  could draw rendered over the caret once the file finished loading, and
  a tall table left the caret off screen above it.

## [1.21.0] — 2026-11-22

### Added
- The one-box Hetzner stack (`deploy/hetzner`) has the runner preview as an
  opt-in compose profile: `COMPOSE_PROFILES=runner` plus the two runner
  settings in its env file (deploy/hetzner/README.md).
- Agent API: Claude can now do everything with review comments that the
  Review panel can, and edit its own. `assign_comment` assigns a thread by
  name (or `"me"`), `accept_suggestion` applies a suggestion and commits
  it as Claude (with the same typing guard as `edit_file`), `delete_comment`
  follows the panel's rule, `edit_comment` rewrites a comment or reply you
  or Claude for you wrote, and `add_comment`/`reply_comment` take `mentions`.
  `list_people` names whom they can pick. Mentions and assignments email
  as usual, from "Claude (for <you>)".
- Edited comments and replies say so in the Review panel.

### Changed
- The runner preview no longer makes a commit per run. The files it
  brings back are written like a save and reach history with the next
  autosave.

### Fixed
- `deploy/hetzner`: a deploy now removes the images of earlier releases
  once the new one is up. They piled up until the disk was full and the
  next pull failed.

## [1.20.0] — 2026-11-22

### Added
- Review comments: @mentions and assignment. Type @ in a comment or a
  reply to pick someone who can open the project (names only; guests are
  not offered). A thread can be assigned to one of them from its card. The
  Review panel's **For me** shows the threads assigned to you or mentioning
  you, and Home lists them under **For you**, each opening the project at
  the thread (`/p/<id>?comment=<thread>`).
- Email when someone mentions you or assigns you a thread, on servers that
  send email and have `ALDINE_PUBLIC_URL` set. Never to the person who acted;
  at most 30 an hour per person. **Email me about comments** in Account
  settings turns them off.
- Agent API: `list_comments` names a thread's assignee.
- The runner, an experimental preview (#349): run one command, such as
  `python analysis/plot.py`, on a throwaway copy of a branch from the new
  Runner panel, and get the files it creates or changes back as one commit
  in your name. It runs in its own container with no network at all, as an
  unprivileged user, with time, memory, process and size limits, and sees
  nothing but the copy. Off unless the instance adds
  `deploy/docker-compose.runner.yml` and lists the people who may run in
  `ALDINE_RUNNER_USERS`; then each person turns the panel on from the
  command palette. Assistants cannot start runs. The image has Python with
  NumPy and Matplotlib and the LaTeX parts PGF output needs. Design and
  threat model: docs/RUNNER.md. Not covered by the 1.x promise.

## [1.19.0] — 2026-11-21

### Added
- Agent API: review comments. `list_comments`, `add_comment` (anchored by
  a quote like `edit_file`, optionally with a suggestion to accept),
  `reply_comment` and `resolve_comment`; Claude's comments show as
  "Claude (for <you>)". Needs edit or review access.
- Agent API: git sync, off unless the instance sets `ALDINE_MCP_SYNC=1`.
  `sync_status`, `push` and `pull` work with the repository a project is
  already linked to (linking stays in the browser), members only, with the
  Sync menu's token rules, and only in projects whose owner turns on
  **Let Claude push and pull** in Project settings (off by default). A conflicting pull changes nothing and names the
  files for you to resolve in Aldine.

## [1.18.0] — 2026-11-21

### Added
- When an agent edit waits for you to stop typing, your editor says so:
  "Claude wants to edit this paragraph", with **Allow now** to let it in
  at once (that paragraph only, for a minute) or **Not now**.
- Tabs for open files above the editor: every file you open gets a tab,
  so you can jump back and forth between chapters. Close a tab with its ×
  or a middle click; closing the open one shows its neighbour. The tabs
  are kept per project and branch in this browser, follow renames, and
  drop files that were deleted.
- Click a collaborator's avatar at the top right to scroll to their
  cursor, opening their file first when they are in another one.
- `deploy/hetzner/restore-drill.sh`: restores the newest off-box (or local)
  backup into separate volumes on the box, starts the deployed image on them
  without network, and checks health, database integrity and the project
  count. The live stack keeps running. `deploy.sh` copies it to the box.
- Link your privacy policy, legal notice (Impressum) and terms of use.
  `ALDINE_PRIVACY_URL`, `ALDINE_LEGAL_URL` and `ALDINE_TERMS_URL` show as
  **Privacy policy**, **Legal notice** and **Terms** under the sign-in card, in the
  account menu and in About. With terms set, the sign-up form says that
  creating an account accepts them and the privacy policy. Each is optional
  and must be an https link; anything else is left out with a boot warning.
  Nothing appears when they are unset. Refs #125.
- A storage limit per project owner, `ALDINE_STORAGE_QUOTA_MB` (blank, the
  default, is unlimited). It counts every project the account owns: the
  files of all branches and the git history, and trashed projects until
  the trash is emptied or purged; typeset output does not count. Over the
  limit nothing is deleted and editing keeps working, but uploads, imports,
  new projects, duplicates, new branches and pulls are refused with HTTP
  402 and a sentence saying how much is used and what frees space.
  Collaborators are told whose storage it is. Account settings show
  "Storage: 120 MB of 500 MB", and /admin shows each account's usage.
  Refs #125.
- Under `ALDINE_SIGNUP=approval` the sign-up form asks "What will you use
  Aldine for?" (optional, up to 500 characters, for example the research
  group and institution). The note is kept with the waiting account, quoted
  in the administrators' email and shown on `/admin` beside the account. A
  single sign-on account adds its note once on the "Waiting for approval"
  page; the administrators get it by email too. Refs #125.
- Approving an account emails the person a welcome: the account is ready,
  a sign-in link, and three first steps (create or import a project, share
  it with co-authors or a guest link, and where to send questions and
  feedback: the instance's support contact when it has one). Without an
  email transport the mail is logged, like the other mails. Refs #125.
- `/signup` opens the form on "Create an account" instead of "Sign in", so
  a "Request access" button on another site can link straight to it.
  Signed in, it leads home. Refs #125.
- Export your data, in Account settings: one ZIP with `account.json` (your
  profile, sign-in methods, the names and dates of your access tokens and
  connections, your git host and Zotero logins, personal templates, the
  projects shared with you with your role, invitations to you, and the
  comments you wrote) and every project you own, the ones in your trash
  too, with every branch as the ZIP the Share dialog downloads. No
  password hash, token or link secret is in it. Projects shared with you are
  listed, without their files. The ZIP is written as it goes, one branch in
  memory at a time, and three exports in a row are allowed, then one every
  10 minutes (`RL_EXPORT_BURST`). Refs #125.
- Delete account, in Account settings: type your address (an account without
  one: its name) to confirm. The dialog names the projects other people lose
  and offers the export first. Your projects are deleted for good, with their
  history and the GitLab repositories Aldine created for them; your
  sessions, access tokens, Claude connections, sign-in methods, git host and
  Zotero connections, personal templates and picture go, and you come off
  every project shared with you. Comments and commits keep the name they
  were written under. A session older than 10 minutes asks for the password,
  or, on a single sign-on account, for a sign-in again. An account on
  `ALDINE_ADMIN_EMAILS` is refused with what to do instead. Refs #125.

### Changed
- Error reports to Sentry no longer carry breadcrumbs or a user, and email
  addresses, URL credentials and URL queries are cut from error messages.
  Before, a git error could quote a token from its remote URL and a console
  line could name a person.
- Agent API: an agent edit is held off (`user_editing`) only while someone
  is actually typing at it: per person, a keystroke within the last
  8 seconds (`ALDINE_MCP_TYPING_GRACE_MS`) with their cursor at, or within
  40 characters on the same line of, the text the edit changes, or a
  selection they just made over it. A cursor resting in the paragraph, or
  anywhere inside a long quote, no longer blocks. The error carries
  `retry_after_ms` and, in `batch_write`, `blocked` with every held-up
  entry. `force: true` on `edit_file` and `batch_write` applies an edit the
  user asked for anyway, merged with the typing as always; the result and
  the commit message name who was typing.

### Fixed
- Deleting an account on `/admin` left its address in the roles of the
  projects shared with it, and its id in the share links it came in
  through. Neither granted anything, and both go now. Moving a deleted
  account's projects to the trash also withdraws their open invitations.
  Refs #125.
- A collaborator's name label no longer slides out of its coloured
  background on indented lines, and on the first line it hangs below the
  cursor instead of being cut off at the top.
- The toolbar no longer shifts while typesetting: the spinner takes the
  place of the Typeset label instead of widening the button.

## [1.17.0] — 2026-11-21

### Added
- Share links: a project can have several, each with its own token and
  role ("Can edit", "Can review" or "Can view"), an optional name, and an
  optional expiry date. Create, copy and revoke them in the Share dialog.
  The token is in the link's fragment (`/p/<id>#link=…`), which browsers
  never send to the server, so it stays out of server and proxy logs.
  Revoking a link, or its expiry, shuts out everyone who came in through it
  at once, their open editor and their project list included; people you
  invited by email or ORCID iD keep their access. Visitors still sign in.
  A project's address alone no longer lets anyone in, except on a project
  that had link sharing on before this release: that link carries over as
  "Project address" and keeps working until you revoke it. Refs #328.
- "Can review", for people and for links: read, typeset, comment and
  suggest changes, without changing the files. "Can view" now reads and
  typesets only, without comments. Everyone who was "Can view" before
  (and the old view-only link) is "Can review" now, so nobody loses
  anything they could do. Refs #328.
- Guests on share links: the owner can let anyone with a link in without
  an account ("Anyone with the link, no account needed" when creating it,
  or Allow guests on an existing link; links made before stay accounts
  only, and the project's address never admits guests). A guest gives a
  name, prefilled with the link's name, and shows up as "Name (guest)" on
  their cursor, comments, suggestions and commits. They work with the
  link's role in that one project only: edit the text, or comment and
  suggest, or read. Guests never typeset (they see the PDF the others
  typeset last) and get nothing an account has: no project list, copies,
  settings, branches, Agent API tokens, git remotes or invitations.
  Revoking the link, its expiry, or Turn off guests ends their access at
  once, open editors included. Joins are rate limited per address
  (`RL_GUEST_JOIN_BURST`, default 20) and per link (`RL_GUEST_LINK_BURST`,
  default 50), and guests count toward a link's 500 places. App pages now
  send `Referrer-Policy: same-origin`, so a link's token never reaches
  another site. A guest can Leave project (off the link, its place free
  again), signing out clears guest access in that browser too, and the
  30 days a guest stays in count from their last visit. Refs #328.
- Signing out of a single sign-on session can sign out at the identity
  provider too (OpenID Connect RP-Initiated Logout): with `OIDC_LOGOUT=idp`
  Aldine ends its session, then sends the browser to the IdP's
  `end_session_endpoint` with `id_token_hint`, `client_id` and
  `post_logout_redirect_uri` (`OIDC_POST_LOGOUT_REDIRECT_URI`, default
  `<ALDINE_PUBLIC_URL>/`). `OIDC_LOGOUT_URL` overrides the endpoint; an IdP
  without one is named in the boot log and sign-out stays local. Password,
  GitHub, Google and ORCID sign-outs are unchanged. docs/OIDC.md has a
  "Signing out" section with the Authentik setup. Refs #348.

### Changed
- With `ALDINE_SIGNUP=approval`, a project invitation skips the
  administrator's approval. An account whose proven address or ORCID iD has
  an open invitation (not expired, withdrawn or answered, from an account
  that is not disabled, to a project not in the trash) is approved by
  itself: a single sign-on account at its first sign-in, a password sign-up
  once its confirmation link or a password reset proves the address. A
  sign-up with any other address still waits, and the invitation page's
  sign-up form says which address skips the wait. Refs #328.

### Fixed
- A Zotero sync commits only the synced `.bib` file. Other changed files
  stay uncommitted until the regular autosave, so the sync commit can no
  longer carry an edit to, or the emptying of, another file such as
  `main.tex`. Refs #342.
- A file that exists but cannot be read (a disk or network-volume error)
  no longer opens as an empty document that then overwrites it. The
  editor refuses to load it until it can be read again, and a refresh
  that cannot read a file keeps its open document as it is. Refs #342.
- A double-click in the PDF lands on its line while the source is still
  coasting from a trackpad scroll. The scroll kept sending its momentum to
  the editor after the pointer had moved to the PDF, which counted as the
  reader scrolling, ended the jump and carried the editor past the target;
  only a scroll with the pointer over the editor ends a jump now. Refs #338.
- A double-click on the title, authors or abstract of a class that
  typesets them at `\maketitle` (acmart, amsart and others) opens
  the source line that holds the clicked text, instead of the `\maketitle`
  line SyncTeX names for the whole block. When no line above `\maketitle`
  holds it, such as the class's own "ACM Reference Format", the jump lands on
  `\maketitle` and says why. Refs #338.

## [1.16.0] — 2026-11-19

### Added
- Format document works on `.bib` files too: latexindent puts each field one
  level in and the closing brace back at the margin (#304).
- Connect Claude or ChatGPT (the "…" menu and the command palette, formerly
  Connect Claude) has a ChatGPT tab: add the connector URL as a custom MCP
  server under Plugins with OAuth. ChatGPT cannot send the static
  `X-Aldine-Token` header, so with sign-in off the tab says that ChatGPT
  needs `AUTH_ENABLED=1`; on an address only Claude Code can reach, the
  notice names ChatGPT too. docs/AGENT_API.md has a "Connect from ChatGPT"
  section. Refs #336.
### Changed
- Wrapped lines in the source editor continue under their own
  indentation instead of at the left edge, so a long `\item` in a nested
  list stays visibly inside it. Refs #332.
### Fixed
- When the server cannot be reached, the web app says "Could not reach the
  server. Check your connection and try again." instead of the browser's
  fetch wording, and a 502, 503 or 504 without a JSON error says "The server
  is not responding." instead of a bare "HTTP 502". Refs #134.
- The merge and delete buttons in the branch menu now name the action and the branch for screen readers ("Merge revision into main", "Delete branch revision"). Refs #130.
- The Cite panel says so when the paper search finds nothing ("No papers
  match that search.") or fails ("Search failed: …" with the server's error)
  instead of leaving an empty box. Refs #133.
- "Set as main document" in the file tree is only offered for `.tex` files
  that are not already the main document, so a `.bib` file or an image can
  no longer become the file a typeset starts from. Refs #132.
- Jumps into a long document stay on screen: a SyncTeX double-click, an
  Outline click, a line link and Go to line keep re-centring the target line
  while Visual is still drawing tables, figures and formulas above it, instead
  of leaving it thousands of pixels away. Refs #338.

## [1.15.0] — 2026-11-17

### Added
- `ALDINE_OAUTH_REGISTRATION=closed` lets only the OAuth clients an
  administrator registered connect. `/oauth/register` answers 403, the
  discovery document no longer lists `registration_endpoint` or claims
  client metadata document support, and Aldine never fetches a client's
  metadata URL. Register a client such as Claude with
  `npm run oauth:add-client -w apps/server -- --name Claude --redirect-uri …`
  (`node dist/cli/oauth-add-client.js` in the image) and enter the client ID
  it prints in the connector's OAuth settings. The default stays `open`
  (#327).
### Fixed
- Branch names git would refuse — a trailing dot or slash, `a//b`, `x.lock`,
  `a/.b` — are refused with a 400 that names the rule ("Branch names cannot
  end with a dot") instead of letting git fail and its stderr reach the
  toast. The toast no longer doubles its "Could not … branch" prefix: the
  server stopped adding it, the client still does. Refs #136.
- History diffs show the real file name for non-ASCII paths instead of git's
  quoted `diff --git` header, and the changed-files count includes them.
  Refs #135.
- aldine.dev: code blocks are readable in light mode. They kept the dark
  terminal panel but took the dark inline-code text colour (#320).
- A new project's starter `main.tex` escapes LaTeX specials in the
  project name, so names like "Results_v2", "R&D notes" or "50% draft"
  typeset on the first try (#131).

## [1.14.0] — 2026-11-16

### Added
- `deploy/aws`: `ses_extra_domains` verifies further sending domains (DKIM,
  MAIL FROM, DMARC in the zone named for each) and lets the offbox key send
  as them, for more than one `deploy/hetzner` box on one AWS account.
### Fixed
- The Share dialog's invite field is full width again. The role menu next
  to it had taken the whole row and pushed past the dialog's edge, leaving
  a box too small to read the addresses typed into it (#318).
- `GITEA_URL` names a default Gitea or Forgejo instance. The connect and
  clone forms start with it filled in, the token help links to its token
  page, and a connect without a URL uses it. Users can still type another
  instance (#317).
- A push the git host's hooks refuse now opens a dialog with everything the
  host said, such as which file a pre-receive hook rejected. Hooks check every
  commit on the way, so deleting the file alone never got the push through.
  For the project owner, the dialog's "Combine and push" turns everything not
  yet on the host into one commit with the files as they are now, then pushes
  it. Other authors stay credited as co-authors. The separate commits are kept
  on a `my-version-<date>` branch that only this server has, and branches
  started from them are named, since merging one back would bring the refused
  file back (#316).

## [1.13.0] — 2026-11-15

### Added
- Personal templates. With accounts on, Account settings has a "Personal
  templates" section where anyone can add git repositories of templates
  (the `TEMPLATE_REPOS` layout) that only they see: their New project
  gallery lists them in a group marked "only you", and nobody else is shown
  them, gets their previews or can create a project from them, the Agent
  API included. A private repository is read with the account's own
  connection to that host under Git hosts, never with a token in the URL.
  A repository is cloned when it is added and refused, keeping nothing,
  when that fails or it holds no template; a host on a private address is
  refused unless the account connected it, and git follows no redirect.
  `ALDINE_PERSONAL_TEMPLATE_REPOS` caps how many one account can add
  (default 5, `0` turns it off). Server-wide `TEMPLATE_REPOS` work as
  before. Refs #308.
- Typeset from scratch: the menu beside the Typeset button, or the
  command palette, deletes the main document's generated build files and
  typesets it again. That is the way out when leftover files from an
  earlier run (an `.aux` written before you changed the document language,
  a bibliography from a removed package) break every typeset of a source
  that is fine, which until now took a shell on the server. The compiler
  removes the main document's `.aldine-out/` folder: aux files,
  bibliography, latexmk's state, the precompiled preamble, SyncTeX, the
  previous PDF and its thumbnail. Source files are never touched, and an
  `.aldine-out` that is a symbolic link is refused instead of followed.
  The run waits behind a typeset already running on the branch, and
  whoever may typeset may ask for it. The Agent API's `compile` tool takes
  `clean: true` for the same. Refs #309.

## [1.12.0] — 2026-11-15

### Added
- Format document: the command palette's "Format document", or Shift+Alt+F
  (⌥⇧F on a Mac) in the text, indents the open `.tex`, `.sty` or `.cls` file
  with latexindent. It runs on the compile service (`POST /format`), never
  on the app server, over a copy of the editor's text in a temporary
  directory: no project-local or account settings are read, nothing is
  written back in place, line breaks stay where they are, and an answer
  that changed anything but whitespace is refused. Only the characters that
  differ are changed, in one undo step, so collaborators' cursors and
  comments stay put; if the document changed while latexindent ran, nothing
  is applied. Files over 1 MB and runs over 10 s (`FORMAT_MAX_BYTES`,
  `FORMAT_TIMEOUT_MS` on the compiler) are refused with the reason, and a
  viewer cannot format. Both published compiler images already ship
  latexindent and its Perl modules; the compiler's `/health` now reports it.
  Refs #304.

### Fixed
- Syntax highlighting colors every LaTeX command. Commands the LaTeX
  grammar knows by name, such as `\item`, `\hline`, `\centering`,
  `\caption`, `\footnote` and `\includegraphics`, showed as plain text;
  only unknown ones like your own `\newcommand` macros were colored. Each
  control sequence and control symbol (`\\`, `\%`, `\&`) now gets the
  command color. Citation commands (`\cite`, `\citep`, `\citet` and the
  rest) share the color of `\ref` and `\label` instead of showing as plain
  text. `\textbf`, `\textit` and `\emph` color the command name and make
  the argument bold or italic, where they used to bolden the name.
  Environment names in `\begin{…}` get the same color as labels.
  Sectioning commands and comments look as before. Refs #305.

## [1.11.0] — 2026-11-12

### Added
- Commit email in Account settings. Commits Aldine makes for you
  (checkpoints, merges, reverts, publish and pull, switching branch) used
  `<name>@aldine.local` as the author address, which no git host can link
  to an account. Set the field to your host's noreply address
  (`…@users.noreply.github.com`) and those commits carry it, so GitHub or
  GitLab shows them on your profile. The author name stays your account
  name, Aldine stays the committer, and only you see the address. Stored in
  every datastore (SQLite migrates to schema 4). See "Commit authors" in the
  README. Refs #294.
- Change marks in the file tree, against the same baseline as the gutter's:
  a blue M beside files changed since the last checkpoint (the last commit,
  with manual commits), a green A beside files added since, and a dot on a
  closed folder that holds either. Typing counts before it is autosaved;
  the marks clear in every open editor when someone saves a checkpoint.
  The command palette's toggle for the gutter's marks hides these too.
  Refs #289.

## [1.10.0] — 2026-11-11

### Added
- Profile pictures. With single sign-on, the picture your identity provider
  sends (the OIDC `picture` claim, your Google or GitHub picture) replaces
  the initials on the account button and in the editor's list of people.
  Aldine fetches it once at sign-in and serves its own copy, so co-authors'
  browsers never contact the provider. `ALDINE_AVATARS=0` turns it off.
  Details in docs/OIDC.md. Refs #277.
- Name the operator of your instance. `ALDINE_INSTANCE_NAME`,
  `ALDINE_INSTANCE_LOGO` (plus `ALDINE_INSTANCE_LOGO_DARK` for the dark
  theme), `ALDINE_INSTANCE_URL` and `ALDINE_SUPPORT` put your name, logo,
  website and support contact beside Aldine's: on the sign-in page ("Provided
  by …", "Need help?"), after the wordmark in the project list, in the
  browser tab, in About, and as **Get help…** in the account menu. Aldine's
  own name and logo stay. Administrators can also change the support
  contact on `/admin` without a restart. See docs/BRANDING.md. Refs #288.
- Change marks in the editor's gutter: a green bar beside lines added since
  the branch's last checkpoint, a blue bar beside changed lines, and a red
  notch where lines were removed. With manual commits they compare against
  the last commit instead. Autosaves and Claude's commits do not count as a
  checkpoint, so the marks stay until someone saves one in History; then
  they clear in every open editor. Click a mark to see the earlier text and
  put it back with Revert these lines. Turn the marks off from the command
  palette. Save in History now makes a checkpoint even when an autosave
  already holds every edit; it used to say there were no changes.
  Refs #289.

### Fixed
- Claude's editing session could stay open after Claude went idle, so its
  presence never cleared and the review prompt never appeared, when the
  server's end-of-session timer fired a moment early.

## [1.9.1] — 2026-11-07

### Added
- Plugins: `ui.registerSidebarPanel` takes an optional `onShow()`, called
  each time the panel comes into view, and `ui.confirm()` asks in the app's
  own dialog. Cite uses `onShow()`, so a reference typed into an open .bib
  shows up when you switch to Cite. Zotero's Unlink now asks in the app's
  dialog, not the browser's. Both are in docs/STABILITY.md.

### Changed
- A new access token or an admin's reset link can only be closed with its
  own button. Escape and a click outside used to close the dialog, and with
  it the only copy of the secret.
- The sidebar's tabs are all icons now, with their names in the tooltip:
  Files, Search, History, Cite, Review and More. The names no longer get cut
  off at the default width. Review shows its open threads as a count on the
  icon, and More stays a ⋯ whose tooltip names the panel it has open.
- The main document is chosen in the project's Settings again, no longer
  beside Typeset or in the "⋯" menu. Settings lists only the .tex files that
  typeset on their own, and choosing one typesets it straight away.
  Right-click a file and "Set as main document" still works too.
- The bar above the PDF stays on one row. "Jump to PDF" shows its shortcut
  again. When the pane is narrow, the word count goes first, then the
  "Auto" label, then "to PDF". The bar only wraps at phone width.
- The bar above the PDF no longer has its own Find icon, so the editor and the
  preview don't show two magnifiers side by side. Cmd+F over the preview and
  "Find in the PDF…" in the command palette still open Find in the PDF.

## [1.9.0] — 2026-11-07

### Added
- Text in the PDF preview can be selected and copied, as plain text. Cmd+F
  while the preview has the focus opens Find over the PDF: it searches every
  page, without case or accents, says how many matches there are and
  highlights them, and Enter and Shift+Enter step from one to the next. The
  Find icon above the preview and "Find in the PDF…" in the command palette
  open it too. In the editor, Cmd+F is still the editor's Find. Links in the
  PDF still follow on a click, and a double-click on text still jumps to its
  source.
- In Visual, a table cell's "Rows and columns" menu (right-click, Shift+F10
  or the button under the table) inserts rows above or below and columns
  left or right, deletes a row or column, and merges a cell with the one on
  its right or splits it again. New columns copy their neighbour's type,
  width included. Each is one step for Undo.
- Projects can be archived: "Archive" in a project's menu takes it off your
  list and nobody else's, and an "Archived" filter lists it with
  "Unarchive". Shared projects you removed from your list wait there too.
  Opening an archived project of your own leaves it archived.
- Account settings has an editable Name: the name co-authors see on your
  avatar, your comments and your commits. Without accounts, Project
  settings has "Your name" under This browser instead of a made-up
  "Writer 482". Avatars show two initials.
- The Zotero key is kept with your account: paste it once, and every other
  project starts at the library and collection. Aldine never shows the key
  again; Account settings says one is saved and can forget it. A linked
  project has "Change library or collection", and subcollections show under
  their parents ("Thesis / Drafts").
- Zotero is in the command palette ("Zotero: import or cite from your
  library", "Zotero: sync the library now"), and the Cite tab's empty
  bibliography offers "import from Zotero". Opening a linked project syncs
  it when the last sync is more than an hour old. Plugins can add palette
  commands with `aldine.ui.registerCommand` and cite with
  `aldine.editor.insertCitation(key)`.
- Share a project with "Can edit" or "Can view", for each person you invite
  and for the share link. Someone who can view reads the files, typesets,
  downloads and comments; for them the editor, the file tree, branches,
  history and settings are read-only, and the server and the Agent API
  refuse their changes too. Choose the role when you invite, change it later
  from the list of people or invitations in the Share dialog, and the
  person's open editor follows at once.
- The presence chip shows everyone on the branch, not only the people in your
  file. Co-authors in other files show dimmed, their file is named on hover,
  and choosing one in the chip's list opens their file.
- Hovering commented text, or putting the caret in it, shows its comment with
  Open in Review, and Review marks the thread the caret is in. Typing in the
  text or Escape puts the card away.
- An Outline under the file tree lists the headings of the open .tex file,
  in Source and in Visual, and marks the one the caret is in. A click goes
  to the heading. The Outline folds, and stays folded.
- The toolbar has an Editor / Both / PDF toggle, also in the command
  palette, and remembers the choice. A window narrower than 800px opens on
  the editor alone until one is chosen. A phone shows the editor or the PDF,
  with an Editor/PDF switch in the pane's header. Where the PDF is not on
  screen, the editor's header shows how the last typeset went, and a click
  on it shows the PDF. Jump to PDF from the editor alone shows both.
- Autocomplete offers everyday commands it lacked (`\footnote`, `\url`,
  `\href`, `\cdot`, `\mathbf`, `\mathcal`, `\text` and more), the project's
  files inside `\includegraphics{}`, `\input{}`, `\include{}`,
  `\bibliography{}` and `\addbibresource{}`, written from the main
  document's folder, and the paper's own macros from `\newcommand` and
  `\def` in any of its .tex files.
- In-file Find shows how many matches there are and which one is selected
  ("2 of 12"), says "No matches", and after Replace all says how many it
  replaced.
- The command palette has Find in this file, Replace in this file and Go to
  line, and the editor's header has a Find button, so Find works without a
  keyboard too.
- Settings › This browser has a Spellcheck switch and a language for it.
- Beside Typeset, a picker shows the main document and lists the project's
  documents (the .tex files with `\documentclass`). Choosing one makes it
  the main document and typesets it at once, so a manuscript, its
  supplement and a response letter each typeset from one menu. On a phone
  it is in the toolbar's "…" sheet; a read-only showcase or a link visitor
  sees the name only.
- With the PDF alone on screen, a typeset that stopped on errors says so,
  with a Show the errors button that brings the editor back.
- Account settings has a Sign-in methods section. A password account can
  connect ORCID, single sign-on, and Google or GitHub when the server offers
  them, and then sign in either way into the same account. Connecting from a
  session older than 10 minutes asks for the password first. An identity that
  already belongs to another account is refused and the page says so.
  Disconnect removes one again, unless it is the last way to sign in.
- A password account that connected ORCID gets invitations sent to its ORCID
  iD, also ones that were waiting before it connected. After Disconnect,
  invitations and projects shared with the iD no longer reach it.
- The Sign-in column on /admin lists every way an account signs in: the
  password and each connected provider.

### Changed
- In Visual, a `%` or `&` typed into a table cell is written as `\%` or
  `\&`, so `91%` and `R&D` no longer break the row; `$…$` and what is already
  escaped stay as typed. A paste into a cell converts like any Visual paste,
  and a block copied from a spreadsheet or a Word table fills the cells from
  there on, adding the rows and columns it needs.
- Tab in a table's last cell adds a row and opens its first cell; "+ row"
  puts focus in the new row. Arrow keys move between cells, and up from the
  first row or down from the last one leaves the table.
- A click on a numbered equation opens the formula editor; its `\label` stays
  as written. A formula that still opens as source says why.
- Moving a project to the trash asks first when it is shared with
  co-authors, open to anyone with its link, or has a GitLab repository Aldine
  created: "Its 2 co-authors lose access until you restore it", "Its GitLab
  repository research/latex/paper is deleted now". A private project still
  goes without a question. A failed GitLab deletion is shown, and a
  co-author with the project open is told "The owner moved this project to
  the trash" instead of "Project not found".
- The project search is kept in the address (`?q=`), so Back and the
  editor's back button return to the same search and filter.
- Escape in the New project dialog's template search clears it first; the
  next Escape closes the dialog.
- Importing a ZIP of one folder (Finder's Compress, a host's Download ZIP)
  drops that folder: `thesis/main.tex` imports as `main.tex`. A folder with
  a file beside it in the archive is kept.
- The `.bib` a Zotero link writes opens read-only, under "Synced from
  Zotero", since each sync replaces it.
- Add & cite writes to the `.bib` the paper loads (refs.bib for
  `\bibliography{refs}`), never into the Zotero file, and finds a paper
  already in any `.bib` the paper loads instead of adding it again. The
  notice names the file, and says which line to add when the paper loads
  no `.bib` yet.
- The invitation email and page say that a new account confirms its address
  by email first, and the confirmation link brings the person back to the
  invitation instead of to their project list.
- ⌘F (Ctrl+F) opens the editor's Find from anywhere on the page, the file
  tree included, unless a dialog or a text field has the focus; over the PDF
  it opens Find in the PDF. The browser's own find only searched the lines
  drawn on screen.
- Merging a branch into main from the branch menu asks first and says how
  many checkpoints go in, because everyone working on main sees them. When
  main already has everything on the branch, it says "Nothing to merge"
  instead.
- Accepting a command from the completion list inserts its braces with the
  caret inside the first pair: `\textbf{}`, `\frac{}{}`, `\section{}`.
  Renaming the command of an existing one still inserts the name alone, and
  `\usepackage{}` lists the packages at once.
- Tab accepts the highlighted completion. With no list open it indents, as
  before.
- In-file Find (Cmd+F) opens at the top of the editor, not on top of the
  errors list. It keeps its last query when you open another file, and Match
  case, Whole word and Regular expression are the ones project search uses.
- The PDF preview's zoom buttons step through 50, 75, 100, 125, 150, 200 and
  300%, like the preview of a PDF file, instead of 10% at a time.
- In the Share dialog, choosing "Anyone signed in with the link" or "Invite
  only" applies at once and says so, and "Copy link" appears once the link
  works. Before, the choice waited for Save, so a link copied without saving
  answered "Project not found", and switching back did not shut it. Save now
  only sends the invitations you typed, Cancel is now Close, and closing with
  addresses still typed asks first. Turning link sharing on, or inviting
  someone, no longer reconnects the editors that have the project open; only
  a change that lets fewer people in does.
- A suggested change starts from the selected text, so you edit it instead of
  typing it again. Emptying it suggests deleting the selection, and a
  suggestion needs no comment to go with it.
- An invitation opened while signed out offers Sign in and Create an account
  side by side, and the line naming who invited you stays when you switch to
  creating an account.
- On a Mac, Aldine's own shortcuts answer to ⌘ only. Ctrl+K deletes to the
  end of the line without also opening the command palette, and Ctrl+S or
  Ctrl+J no longer stand in for ⌘S and ⌘J. Windows and Linux are unchanged.
- The project list reloads when you come back to its tab after half a
  minute or more, so new invitations, shared projects and edits show up
  without reloading the page.
- On a phone, a project opens on its file with the file list folded away.
  Files in the toolbar brings it back. A project with no file to show still
  opens on the file list.
- The Source view of the file tree also lists plot data (.csv, .tsv, .dat),
  .pgf figures, a journal kit's .clo, .cfg, .def, .ldf and .lbx files, other
  TeX sources (.ltx, .latex, .Rnw, .rtex, .asy, .ist, .mtx), notes (.txt,
  .md) and .latexmkrc. Choosing All is kept per project in this browser,
  across reloads.
- A new file named without an extension, such as "introduction", is created
  as introduction.tex.
- Moving a file or folder by dragging it shows "Moved intro.tex to
  figures/" with an Undo that puts it back.
- Rows in the file tree show a "⋯" button, on the open file and under the
  mouse, with the same actions as a right-click.
- The editor says whether your edits are on the server: Saved beside the
  file name, Saving… when the server is slow to confirm them, and Offline or
  Reconnecting… when the connection is gone, with "Not saved" while edits
  wait in the tab. Editing goes on offline; those edits are saved once the
  connection is back, and coming back online reconnects at once.
- A file takes no typing until it has loaded from the server. Before, keys
  pressed in the empty editor ended up at the top of the file once its text
  arrived. A file that takes a while to load says Connecting….
- The PDF preview's header has a Download button again, beside the zoom. It
  saves the PDF on screen, and is greyed out until there is one.
- An error that auto-typeset finds while you type folds the errors list to
  its header line, "1 error", instead of opening it under the editor. The
  list opens when you press Typeset, or when the same error is still there
  on the next run. Click the header to open or fold it.
- Overfull and underfull boxes, text that runs into the margin or is spread
  too thin, are listed in a folded "Layout (N)" group under the warnings.
  Each row names its line and opens it.
- On servers with `ALDINE_AI_AUTOFIX=1`, the AI fix diagnoses only a typeset
  you ask for, not each half-typed command auto-typeset finds, and selects
  its tab without showing a hidden sidebar. The errors list has a "Diagnose
  with AI" button. A server without an AI key shows no Fix tab.
- Opening a project shows the last PDF of its branch at once, marked "Out
  of date" until a typeset brings it up to date, also with auto-typeset off.
  The project and its files load side by side.
- With auto-typeset on, the preview follows a co-author's typesets: when
  someone else typesets the branch, your PDF updates too, without a typeset
  of your own.
- Plugins can add a button to the errors list with
  `aldine.ui.registerErrorsAction`, tell a typeset someone asked for from
  auto-typeset with `lastCompile().explicit`, and select their panel without
  showing a hidden sidebar with `aldine.ui.showPanel(id, { reveal: false })`.
- In Visual, a citation, reference, formula, figure or table shows its LaTeX
  only while the caret is inside it. Beside one, the arrow keys step over it
  whole, and Backspace or Delete first selects it and deletes it on the next
  press, so they no longer take its `}` or `$`. A click still shows its
  source, a double-click selects it, and Cmd+Enter beside one shows its
  source from the keyboard. The command palette calls this "Edit the
  formula, table, citation or figure at the cursor".
- Visual lists keep their bullets while the caret is at an item, so a new
  item shows a bullet instead of `\item`. Backspace at the start of an item's
  text joins it to the item above and removes an empty item, Delete at the
  end of an item joins the next one, and Home, a click before a bullet or
  Delete from the line above put the caret after the bullet. Before,
  Backspace there wrote `\itemWord`.
- A co-author's caret in a formula, citation or table no longer shows its
  source on your screen: it gets an outline in their colour, and a table
  cell you are typing in stays open. A co-author whose editor does not have
  focus is left out.
- A selection in Visual shows the source only of the constructs one of its
  ends is in. Formulas, citations and tables it covers stay drawn, marked as
  selected, and are copied or deleted whole, so Select all no longer turns
  the page into LaTeX.
- The formula editor saves your change on Enter and when you click outside
  it. Escape discards the change and says so. Done's tooltip names Enter.
- History has a tab of its own, the clock beside Search, instead of an item
  in the More menu.
- History reads as a list of changes. Autosaves in a row fold into one row,
  "12 autosaves", that names the files they changed and opens to list each.
  Every row names the files its change touched and shows the time on older
  days too, checkpoints someone named carry a bookmark, and Aldine's own
  titles are in words ("Autosave", "Saved before merging"). Show older pages
  back past the newest 50.
- Deleting a file or folder lands as its own commit, "Delete notes.tex", and
  its toast offers Undo, which brings the files back with their latest
  text. With manual commits the deletion waits for your commit, as before,
  and its Undo still brings the files and the main document back.
- With manual commits, Replace all can be undone from its toast too. A file
  edited again since the replace is left as it is, and the toast names it.
  Either Undo is on offer until the next commit lands or for a day.
- With nothing typed in Replace, the rows of project search have no button
  and Replace all waits for a replacement. Deleting the matches is the trash
  button beside it, Delete matches, which asks first and can be undone from
  its toast. Before, the × on a row deleted that text from the paper.
- A merge into main that runs into conflicting edits opens a dialog listing
  the files, with "Bring main into <branch>": main's changes come into the
  branch, both versions marked in each file that conflicts, to settle there
  before merging again. Other merge failures say what went wrong instead of
  "Merge failed".
- With manual commits, starting a branch, merging, bringing main in,
  undoing a change, pulling from the git host, switching the branch it
  tracks, starting a branch there or opening a pull or merge request while
  edits wait asks for a commit message for them first, instead of
  committing them as "aldine: checkpoint before …" or "Local changes before
  pull".
- The Source view of the file tree always lists the open file and the files
  you just made or uploaded, whatever their type, and a row below the files
  says how many it hides, with Show all. Before, a new notes.yaml or an
  uploaded build.sh did not appear in the tree.
- New file and New folder start in the open file's folder, and the name is
  typed in that folder in the tree. The tree's buttons stay at the foot of
  the sidebar while a long tree scrolls. Before, new files went to the top
  level and the buttons scrolled away below the last row.
- Folders can be uploaded: drop one on the file tree, or choose one with
  Upload a folder, a folder's "Upload folder to folder…" or "Upload a
  folder…" in the command palette. Its files keep their paths inside it, and
  dot-files such as .DS_Store and .git are left out.
- Uploads show their progress at the foot of the file tree ("Uploading 3 of
  12…") and send three files at a time. Uploading files that already exist
  asks once for all of them, Replace all or Skip existing, and Enter skips
  them. Before, each file asked on its own.
- The file tree works from the keyboard: it is one Tab stop, the arrow keys
  move through it and open or close folders, Home and End go to the first
  and last row, typing a name jumps to it, F2 renames and Delete (⌘⌫ on a
  Mac) deletes. Screen readers hear it as a tree and which file is open.
- A pull from GitHub, GitLab or Gitea that runs into a conflict offers the
  owner Keep both instead of "Discard local & take GitHub's": everyone's
  changes not yet on the host are saved as a branch named my-version-<date>,
  which only this server has, and main takes the host's version. The branch
  menu lists that branch under "Only on this server". Collaborators read who
  can settle the conflict instead of a Discard button that failed for them.
- The Push dialog says what it sends. When every edit is already in a saved
  checkpoint, it asks for no message and says "Pushes 3 saved checkpoints to
  GitHub"; otherwise it says the message names only the edits not yet saved.
  It points to Commit changes: "When I commit" in project settings, which
  makes each push one commit with your message.
- Publish can create the repository in an organisation (GitHub, Gitea /
  Forgejo) or a group (GitLab) you belong to: an Owner list appears when
  there is more than your own account to choose from.
- "Connect with GitHub" (or GitLab) started from Publish or Git access opens
  that dialog again when the sign-in comes back, now connected.
- GitHub Enterprise Server works like a self-hosted GitLab: the GitHub
  connect form asks "Using GitHub Enterprise Server?" and takes the
  instance URL, and import, publish, push, pull and pull requests then go to
  that instance instead of github.com. Its token pages are linked on the
  instance. `GITHUB_URL` points the server's GitHub OAuth app at an
  Enterprise Server (#250).
- Review lists threads in the order of the document: the main file first,
  then the files it includes, each from top to bottom. Before, they came in
  the order they were started.
- The first time you open someone else's project, what Claude did there
  before counts as seen: you are not asked to review, or offered to revert,
  agent work from before you joined. The owner's first open still shows all
  of it.
- Revert these changes asks first, saying how many of Claude's commits it
  undoes, when they were made and that the revert goes in under your name.
  The toast after it offers Undo.
- Ctrl+Enter (⌘↩ on a Mac) typesets, as in Overleaf. It no longer inserts
  a blank line; in Visual it still opens the formula or table editor where
  the caret is in one, and Settings now accepts it for a shortcut.
- Spellcheck is on by default in .tex and .md files and never underlines
  commands, math, labels, citation keys or paths.
- On a phone the editor's toolbar is one row: back, the project's name, the
  branch and Typeset. Search, Files, Comment, Share, Settings and the
  editing mode are in its "…" sheet.
- In a confirmation, Enter takes the blue button, as the colour promises.
  The ones that cannot be taken back are red and keep Enter on the way out:
  claiming a project, Replace all across the project, declining an
  invitation, discarding typed invitations and leaving with unsaved edits.
- What Claude changed stays marked until you have reviewed it: a violet bar
  in the gutter beside each line it wrote, a notch where it only removed
  text, and a violet dot on each file it changed in the file tree. The marks
  survive reloads and show in files nobody had open when Claude wrote them.
  Reviewing or dismissing the "Claude edited N files" prompt clears them,
  for you only.
- The file tree shows a violet spark on the file Claude is writing, also
  when you have another file open.
- Claude no longer edits the sentence you are typing. An `edit_file` or
  `batch_write` edit whose quote holds someone's cursor or selection is
  refused with `user_editing`, naming them, and Claude is told to wait or to
  ask whether it should hold off.
- With accounts, Claude says whose access token it works with: "Claude (for
  Ada)" in the presence chip, in History and in the review prompt. Each
  Claude commit names that person in an `On-behalf-of` trailer; the author
  stays Claude.
- You stay signed in while you use Aldine: each day you use it, your sign-in
  lasts another 30 days from then, up to 90 days after you signed in. Before,
  it ended 30 days after signing in, however much you used it. Signing out, a
  password change and an administrator's disable still end it at once. On
  SQLite the first start updates `aldine.db`, which 1.8 then refuses to open;
  to go back, restore the backup taken before the upgrade.

### Fixed
- Table cells in Visual show `\textbf`, formulas, `\%` and citations as they
  typeset, and a `\multicolumn` cell spans its columns.
- Formulas in Visual use the macros of files the preamble `\input`s (such as
  the ICLR kit's math_commands.tex) and of `\def`, `\let` and
  `\DeclarePairedDelimiter`, and pick up a changed file. A command defined
  nowhere shows muted, with its name in the tooltip.
- Pasting from desktop Word keeps bullet and numbered lists as lists and drops
  the numbers of numbered headings. Superscripts and subscripts keep their
  formatting, Word's tracked deletions are left out, and struck text pastes
  as plain text.
- Formulas pasted from KaTeX pages, ChatGPT, Wikipedia, MathJax or arXiv
  arrive once, as their TeX, and Word equations paste as LaTeX instead of
  vanishing.
- In a pdfLaTeX project, Greek letters and math symbols pasted in Visual are
  written as commands such as `\ensuremath{\alpha}`. pdfLaTeX's "Unicode
  character" error offers "Typeset with XeLaTeX and a font that has these
  characters": it switches the engine and adds DejaVu Serif to the root
  file's preamble, keeping fontenc and inputenc for pdfLaTeX, in one step
  Undo takes back. A document with its own main font only switches engine.
  The error also offers XeLaTeX or LuaLaTeX alone, and either engine leaving
  out a character the font lacks is now a warning.
- Clicking a reference with the cursor inside `\cite{knuth1984}` adds the
  key to it (`\cite{knuth1984,lamport1994}`) instead of nesting a `\cite`
  inside, and picks in a row make one citation. With no `.tex` file in the
  editor (a `.bib`, an image, the PDF), nothing claims "Inserted" any more:
  the notice says to open one.
- A Zotero library linked to a BibTeX or natbib paper is exported with
  BibTeX fields (`journal`, `year`); biblatex's `journaltitle` and `date`
  left those entries without a journal and year. A paper that switches
  between the two gets the library exported again.
- Every open editor of a project moved to the trash is let go at once and
  says why, with or without accounts; it used to reconnect and keep editing
  the trashed project. A restore lets them back in.
- A merge in History shows the changes it brought in. It used to say "No
  changes in this commit."
- The History diff and the Push, pull request and merge conflict dialogs
  close with Escape and keep Tab inside them, like every other dialog. Enter
  that confirms an input method's conversion no longer saves a checkpoint or
  pushes with half a message.
- Replace all across the project has Undo on its toast. It reverts the one
  commit the replace made.
- The command palette finds Typeset for "compile", "recompile" and "build",
  and History for "history". It has Show history, Show review comments, New
  file…, New folder… and Upload files…, and no longer lists `.gitignore` and
  other dotfiles.
- Long lines in a History diff wrap at every window width instead of
  scrolling sideways.
- History, Review and the git hosts in Account settings say when they are
  still loading or could not load, with Try again, instead of showing their
  empty state.
- An open History panel lists autosaves and co-authors' checkpoints as they
  land.
- "Save a checkpoint…" and "New branch…" in the palette put the cursor in the
  message or branch name field, not in the paper.
- `\\` and Enter in a table or align row breaks the line at any typing speed.
  The command list no longer reopens after `\\`, where Enter used to accept
  its top entry and write `\\_`.
- Closing LaTeX quotes (`''`) and primes (`f''(x)`) no longer leave an extra
  apostrophe. The editor pairs only braces, brackets and parentheses as you
  type, and double quotes in .bib files.
- Cmd+I (Ctrl+I) makes the selection italic, as the Italic button says,
  instead of selecting the enclosing paragraph.
- In-file Find finds what you type: `\textbf`, `\noindent` and `\\` match
  themselves, and replacing with `\textit` writes `\textit`, not a tab and
  "extit".
- The Find and Replace bar is readable in the dark theme. Its fields,
  buttons and match highlights use the app's colours and sizes, its labels
  are in sentence case, and on touch screens its fields are 16px, so iOS no
  longer zooms in.
- `\cite{` completion finds a paper by its title or author, not only by its
  key, and shows the title next to the author and year.
- Hovering a citation right after a typeset shows its reference, not a "No
  bibliography entry" that corrected itself a moment later.
- A zoomed PDF preview scrolls all the way to the left edge of its pages.
  Before, at 150% the start of every line sat off-screen, and a narrow
  preview cut about 20 pixels off the page even at 100%.
- A trackpad pinch or Ctrl+scroll over the PDF preview zooms the PDF, not
  the whole app, and keeps the spot under the pointer in place. The preview
  takes keyboard focus, so Page Down and the arrow keys scroll it, and +, −
  and 0 zoom in, out and back to fit width.
- The PDF preview keeps the width you drag it to across visits, and grows
  back to it once a narrower window gives the room back. A double-click on
  its divider goes back to the default width.
- With auto-typeset on, switching branches, or merging one into main, shows
  that branch's last PDF at once and typesets it again, instead of an empty
  preview that asks you to press ⌘S.
- The typesetting log opens after a clean run too: click the "Typeset in"
  status above the preview, or run "View the typesetting log" from the
  command palette.
- In a project with a single .tex file, a warning such as an undefined
  citation jumps to its line when you click it.
- Jump to source no longer needs a double-click: a button above the preview
  and a command in the palette open the source of the text in the middle of
  the preview.
- Share offers the .bbl that BibTeX or Biber wrote, which arXiv asks for
  beside the source and the source ZIP leaves out, and the typesetting log.
- When the typeset PDF cannot be opened, the preview says so and offers the
  PDF as a download, instead of asking you to press ⌘S again.
- Zooming the PDF preview, or dragging its divider, keeps the page you are
  reading in the middle of the preview, and no longer downloads the PDF
  again. Before, zooming to 200% on page 10 landed near page 5.
- A new typeset, automatic or not, no longer turns the page you are reading
  white for a moment. The preview keeps the old pages on screen until the
  new ones are drawn, and stays on the same page.
- After a run that stopped at the first error, the last good PDF in the
  preview still draws its pages as you scroll and zoom. Before, pages you
  scrolled to stayed white, and a zoom could load the stopped run's partial
  PDF in its place.
- A list pasted from Google Docs into Visual keeps its sub-items, nested
  under the item above them. Before, every indented point was dropped.
- LaTeX pasted into Visual from Overleaf or another .tex file stays LaTeX
  when it holds only escapes, ties or a formula that starts with a digit
  (`30\% (Fig.~3)`, `$2n$`), instead of turning into `\textbackslash{}`.
- Text dragged into Visual from Word or a web page converts like a paste:
  its bold, lists and links come along, and `%` or `&` in it no longer
  break the document.
- A Google Docs or Word paste into Visual that holds a `\cite{…}`, a
  `$…$` formula or other LaTeX keeps that LaTeX as written and still
  converts the rest: headings, bold and lists come along, and `50%`, `R&D`
  or `a_b` in the prose are escaped. Before, one such command pasted the
  whole selection as plain text, where a `%` hid the rest of its line.
  LaTeX copied from a code editor still pastes as it is.
- Clicking a citation or reference in Visual puts the caret at the end of
  its keys, a figure at the end of its caption, and a table's Edit source at
  its first cell. Before, the caret landed inside the command name, where
  the first key typed broke it.
- A heading or bold text you click into in Visual keeps its size and weight
  while its source shows, so the page no longer jumps. A jump from Contents
  puts the caret at the end of the heading's text.
- Double-clicking a word in bold or italic text or in a heading in Visual
  selects that word. Before, the first click showed the source and moved
  the text, so the second click landed on the command name or a citation,
  and typing broke the command. A triple-click still selects the line.
- Find in Visual shows a heading's hidden `\label` while a match in it is
  selected, so Replace changes text you can see.
- Backspace right after bold, italic, underlined or small-caps text or a
  heading in Visual deletes its last letter, and Delete right before one its
  first letter. Before, they deleted the hidden `}` or the command itself,
  which left the braces unbalanced and stopped the typeset. When the last
  letter goes, the empty `\textbf{}` or heading goes with it.
- Typing a letter in Visual right after a bullet whose `\item` has no space
  after it, or right after `…` written as `\ldots`, puts a space in between
  instead of running into the command and breaking it.
- A table cell with a comment or a line break in it says why it opens in the
  source when you click it.
- The formula editor shows "Loading the formula editor…" while it loads, and
  says "Could not load the formula editor. Reload the page." when it cannot,
  instead of opening the formula's source without a word.
- The formula editor follows its formula when the text scrolls, and stays at
  the edge of the editor when the formula scrolls out of view.
- A figure replaced by an upload shows its new preview in Visual right away,
  not after a reload.
- Switching a linked project to another branch on GitHub, GitLab or Gitea
  asks first, since everyone's open files change. If the latest edits
  cannot be committed, or the project has commits the host lacks and they
  cannot be pushed, the switch stops instead of throwing them away. When the host has newer commits, the
  message says to pull first and has a Pull button.
- When publishing creates the repository but its first push fails, the
  dialog closes onto the linked project and the message has a Push button
  that opens the push dialog. Before, the project looked unpublished until a
  reload, and publishing again said it was already linked.
- "Connect with GitHub" (or GitLab) started from Publish or Git access in a
  project returns to that project instead of the clone dialog on Home.
- The token help in the connect, one-repository clone and project token
  forms links to the host's new-token page: GitHub with the repo scope
  ticked, GitLab with the api scope ticked on gitlab.com or the instance you
  typed, and Gitea / Forgejo's Applications page once the instance URL is
  filled in. For one repository on GitHub, it links to the fine-grained
  token page and says to choose only that repository with Contents: read
  and write.
- The "publish it to a git host" hint on a new project has a Publish button,
  and the command palette has "Publish to a git host…" for the owner. It
  also answers to GitHub, GitLab, Gitea, Forgejo and Codeberg.
- Failed pushes, pulls, publishes and pull requests say what happened and
  what to do next, instead of git's output or the host's JSON: "GitHub has
  newer commits on main. Pull first, then push." with a Pull button, a token
  that can read but not push (with Git access), a repository name already in
  use, a pull request that is already open (with a button that opens it), a
  protected branch, a host that does not answer. After a refused push the
  branch pill checks the host again, so it offers Pull instead of Push.
- When no account can sync a linked project, for example after the account
  that linked it disconnected, the branch menu says "Nobody's GitHub account
  can sync this project" with a Git access button, and the pill shows
  Connect. It used to say "Checking GitHub…" forever. When autopush cannot
  push, the menu says "Autopush paused" and why, until a push lands; before,
  it kept saying On. Disconnecting a git host account first names the
  projects it linked and says their syncing and autopush stop.
- Renaming or moving a file, or a folder that holds it, keeps its review
  comments with it: the highlights stay on its text, Review opens the file
  where it is now, and Accept edits it. Before, the comments stayed on the old
  path and Accept failed with "File not found".
- Clicking a thread in Review opens its file and selects the commented text,
  also after edits above it moved it. It used to land on line 1 of another
  file, or a few characters early.
- Accepting a suggestion works after text above it changed, when the
  commented words also appear elsewhere in the file. It edits the occurrence
  the highlight is on; it used to refuse with "The commented text has
  changed".
- Opening a project you have no access to says so in place, names the account
  you are signed in with, and offers Switch account, or Accept when an
  invitation waits for you. When the server does not answer, the editor
  offers Try again instead of sending you home with "Project not found". When
  your session has ended, it offers Sign in again and comes back to the
  project afterwards, also after signing in through a single sign-on
  provider.
- The avatars of the people in a file no longer stay on screen after you
  switch to an image or PDF preview.
- Reopening or reloading a project opens the file you last had open on that
  branch, not the main document. If that file is gone, the main document
  opens.
- Switching back to one of the last five files you left shows it at once,
  with the caret and scroll where you left them, and Undo still reaches the
  edits you made before switching. Any other file, and the open file after a
  reload or a branch switch, opens at the place you left it once it has
  loaded.
- Switching files no longer leaves an idle connection to the server open
  for every switch until the tab is closed.
- On a read-only showcase project the editor takes no typing. A note under
  the toolbar says the project is read-only, and its Make a copy button opens
  your own copy to edit. Comments, project settings, checkpoints, reverts,
  file renames and deletes from the palette, and creating, merging or
  deleting branches are not offered there either; its branches still open.
  Before, the editor accepted typing that was never saved or typeset, and
  the other changes failed with an error.
- Asymptote (`.asy`), knitr (`.Rnw`), `.ltx`, `.bbl`, `.latexmkrc` and
  similar text files open in the code editor. Before, they showed a panel
  saying there is no preview for them.
- The command palette, comment and jump shortcuts do nothing while a dialog
  is open, in the editor and on the project list. Before, ⌘K in Settings
  opened the palette on top, and Escape then closed Settings behind it.
- When a Claude session ends while an earlier "Claude edited …" prompt is
  still on screen, the new prompt covers both batches. Before, it replaced
  the earlier prompt with one for the session alone, and reviewing it marked
  the earlier batch as seen without anyone looking at it.
- The "Claude edited …" prompt and its review dialog belong to the branch
  they describe. Switching branch or going back to the project list takes
  them down, where before Review and Revert acted on whichever branch was
  open. The server also refuses a revert of commits that are not on the
  branch, and the message names the commit and what to do.
- A new branch starts with the review you did on the branch it was made
  from. Before, its first open prompted for every edit Claude had ever made
  in the project.
- Linking a Zotero library on a branch other than main imports `zotero.bib`
  into that branch, not into main. Sync now on a branch that has no
  `zotero.bib` yet fetches the whole library instead of answering "Zotero
  library unchanged".
- A Zotero import that fails, for example with a key that cannot read the
  chosen library, no longer leaves the project linked to that library. A
  failed new link keeps the one that worked. When Zotero refuses the key,
  the panel says the key can't read that library and to give it read access
  in Zotero, instead of showing "Zotero export failed (HTTP 403)".
- The Cite tab and the Zotero panel's citation search show new references
  as soon as they reach the project's files (a Zotero import or sync, an
  added reference, an upload, a collaborator's change), without a reload.
  Plugins can listen for the same moment with
  `aldine.project.onFilesChanged`.
- When the paper doesn't load `zotero.bib`, the Zotero panel says so:
  "main.tex doesn't load zotero.bib, so its citations stay undefined." One
  click adds the line through the open document:
  `\addbibresource{zotero.bib}` after the paper's last `\addbibresource` or
  its `\usepackage{biblatex}`, or `zotero` in its `\bibliography{…}` list. A
  BibTeX paper with a style but no `\bibliography` gets
  `\bibliography{zotero}` before `\end{document}`; a paper with no
  bibliography set up is told which line to add. Before, the import wrote
  `zotero.bib` and every citation from it printed as undefined. The hint on
  an undefined citation now points at that line instead of a sync.
- A Zotero sync, and a reference added from the Cite tab, no longer undo
  the last few seconds of typing in an open file.
- With accounts on, a collaborator opening the Zotero panel of an unlinked
  project is told that the owner links the library, instead of being asked
  for an API key the server would refuse. Collaborators see Sync now but not
  Unlink, and link visitors see neither. Unlink removes the link instead of
  doing nothing, and one the server refuses says why. The linked library is
  shown by account or group name and collection name, not as
  `users/123 · collection`.
- Citation hover and `\cite`/`\ref` completion no longer show another
  project's references or labels when the current project's could not be
  loaded.
- On a server that sends no email, Forgot password says to ask the
  administrator for a reset link, instead of saying that one was sent.
- Someone on a share link sees the project's name and its stored settings
  read-only, with a note that only the owner and collaborators can change
  them, and the file tree no longer offers Set as main document. Before,
  every change failed with an error.
- The Main document and Compiler choices in Project settings stay on the
  new choice while it saves and go back if the server refuses it. A new
  main document is typeset right away when a PDF is on screen.
- Change password in account settings is a form: Enter sends it, password
  managers fill it in and update the saved password, and a wrong current
  password or a short new one is shown under the fields.
- Co-authors and link visitors can make a copy of a shared project: Make a
  copy is in its menu on the projects page and in the editor's command
  palette. The copy is theirs.
- The New project tile at the end of a short project list says "Blank or
  from a template", which is what it opens.
- Moving a project to the trash says until when it can be restored.
- Between 641 and 900 px wide, such as a tablet held upright or a laptop
  window at half the screen, the dividers beside the sidebar and the PDF are
  there again, so the editor can be given more room.
- A dialog stays open when a text selection started inside it is released
  over the page around it, so what was typed in it and a token shown only
  once are kept. A click on the page around a dialog still closes it.
- On a phone, a file opened from the file list, the Review tab or the
  command palette is shown with the file list folded away, and a tap on the
  strip of editor beside the file list folds it. The file list ends at the
  bottom of the screen instead of running past it.
- On a touch screen, file list rows, the sidebar tabs, the branch pill, the
  search field and the PDF's zoom and page buttons are big enough to tap.
- On a phone, the branch menu fits the screen, so Merge, Delete, Pull, Push
  and the Autopush switch are in reach.
- Error notifications have a × to close them. On a phone they show at the
  top of the screen while a dialog is open, instead of over its buttons.
- The More tab's menu works from the keyboard: the arrow keys move through
  it and Escape goes back to the tab. Escape in the branch menu puts focus
  back on the branch pill instead of the top of the page.
- Renaming a file or folder inside a folder selects only its name, so typing
  a new one keeps it in its folder. Before, the folder was selected too, and
  the renamed file moved to the top level.
- A file dragged from the desktop that misses the file tree no longer opens
  in place of Aldine. Dropped on the editor, it is uploaded instead of having
  its text pasted into the document, and the tree takes drops on the whole
  sidebar below its rows.
- A dropped file that cannot be read says so, and the files dropped with it
  still upload. Before, nothing happened at all.
- A file or folder that could not be deleted says so, from the tree and from
  the command palette.
- The file tree sorts numbered names in number order: chapter2 before
  chapter10.
- Switching sidebar tabs keeps the Files, History and Review tabs as they
  were: the tree's Source or All view and scroll, a half-typed commit
  message and a half-typed reply.
- On a read-only showcase, the file tree opens files and folders and
  switches between Source and All, and offers nothing else: no New file, New
  folder or Upload, no "⋯" or right-click menu, and no dragging rows or
  dropping files onto it. The command palette leaves out New file…, New
  folder… and Upload files… there too, and a showcase with no files says it
  is read-only instead of offering New file. Before, each of them failed
  with an error.
- Someone on a share link no longer finds Typeset with…, Stop on first error
  and Commit changes in the command palette, which only the owner and
  collaborators can change. Before, each failed with an error.
- Going from one project straight to another, such as opening a copy from
  its toast or going back in the browser, shows the second project's own
  file tree: its open folders and its Source or All view. Before, the first
  project's tree stayed on screen and was saved as the second one's.
- After Undo on a project-wide Replace all, the Search panel searches again
  and lists the matches that are back. Before, it kept showing the results
  from after the replace until you searched again.
- Go to line (Cmd+Alt+G, Ctrl+Alt+G) opens at the top of the editor, like
  Find, instead of at the bottom.
- Closing or reloading the tab while edits are not saved yet asks first.
  So does leaving the editor for another page of the app, with Back to
  projects or the browser's Back, which offers Stay and Leave. Before, the
  edits were gone without a word.
- When your session ends while a project is open, because it expired or you
  signed out elsewhere, the sign-in comes up over the editor. The editor
  keeps the edits made meanwhile and saves them once you have signed in
  again. Before, it carried on as if nothing had happened. The project list
  shows the sign-in form in that case too, instead of "Sign in required"
  with a Try again that could not help.
- A typeset that runs too long, such as a macro that calls itself, can be
  stopped: a Stop button appears above the preview after a second, and the
  status then says "Stopped". It stops only that branch's typeset, and the
  ones you had waiting behind it. A stopped or timed-out run no longer
  replaces the PDF on screen with the part it got to.
- When the typesetting service is down, the preview says "The typesetting
  service isn't answering" with Try again, instead of "fetch failed". A
  failing auto-typeset shows one message, not one more on every pause. A run
  that left no PDF and names no error offers its log in the preview.
- Warnings and bad boxes in a file that the main document inputs, such as
  an undefined citation in chapters/intro.tex, name that file and open it
  at their line. Before, they could not be clicked in a project with more
  than one .tex file.
- Any change in History can be taken back: its diff has Undo this change,
  which makes a new commit undoing it (a merge against the branch it was
  merged into), with Redo on the toast. That includes Claude's commits, so a
  session can still be reverted once its review prompt is gone, and the
  palette's "Review Claude's recent edits" opens the review of Claude's
  newest commits on the branch again.
- A diff marks the words that changed inside an edited line, so a one-word
  edit to a paragraph no longer reads as two whole paragraphs. A removed
  line that starts with "--" shows instead of being taken for a header.
- docs/AGENT_API.md no longer lists revert among what Claude can do through
  the MCP tools; it says where a person undoes Claude's work.
- A comment or reply that fails to save stays in its box with a message, and
  the button tries again. Before, a reply was cleared before it was sent and
  lost, and a failed comment closed the composer with its text. Resolve and
  Delete say when they fail.
- Comments and replies up to 20,000 characters save whole. Before, a comment
  over 5,000 characters was always refused and lost, and a long reply or
  suggestion was cut short without a word. The composer counts near the
  limit and waits past it. Replies have a Reply button, and Shift+Enter
  starts a new line in them.
- Escape in the project name in the toolbar puts the name back. Before,
  the edited name was saved on the next click elsewhere. Screen readers hear
  the name as a "Project name" text field and whether Auto-typeset is on.
- While a finished typeset's PDF is still opening, the preview says it is
  typesetting instead of "Press ⌘S to typeset and preview".
- Switching files while Claude works no longer ends its session early, and
  neither does a typeset of Claude's that runs past a minute. The "Claude
  edited N files" prompt comes once, when it has finished, and work in a file
  you did not have open raises it too. Before, the prompt came up mid-session
  and invited a Revert of work still in progress.
- When Claude rewrites a whole file, or a Revert, merge or pull changes a
  file someone has open, only the lines that differ are replaced. Before,
  the whole text was swapped, which moved every co-author's cursor to the
  top of the file and could drop what they were typing.
- The experimental agent edit highlight tints only text Claude wrote. Before,
  a co-author's typing was tinted too while Claude was at work.
- An account an administrator disabled in the same millisecond it was
  created no longer reads as waiting for approval: its sign-in says it is
  disabled.

## [1.8.0] — 2026-11-04

### Changed
- Folders in the file tree start closed, so a project with many folders no
  longer opens as one long list
  ([#249](https://github.com/trahloff/Aldine/issues/249)). The folders above
  the open file open on their own, also when the file was opened from search
  or the PDF. Folders you open or close stay that way, per project in this
  browser, across reloads and the other sidebar tabs.

### Fixed
- A project from the Wiley journals tile typesets without BibTeX errors. As
  Wiley ships it, the kit's Chicago bibliography style reports 164 errors on
  Wiley's own sample. Aldine now repairs it when it creates the project: it
  declares the two fields the style uses, removes second copies of five
  functions, and fixes the article and book code that left empty lines and
  stray commas in the references. Citations get their year, and two works by
  the same authors from one year are told apart as 2020a and 2020b. A
  malformed author list in the sample bibliography is fixed too. Both repairs
  apply only to the files Wiley ships today; once Wiley changes one, Aldine
  uses it as shipped ([#172](https://github.com/trahloff/Aldine/issues/172)).

## [1.7.0] — 2026-11-02

Accounts, sessions, tokens, project settings and comments now live in one SQLite file, which keeps every finished write through a crash or the volume going read-only. The first start of 1.7 copies the JSON files of an earlier release into it and leaves them as they were; `ALDINE_DATASTORE=json` stays on them instead. Upgrading from 1.6 needs no manual step. Back up first all the same: going back to 1.6 afterwards finds the JSON files as they were at the copy.

### Changed
- The default datastore is now SQLite. Accounts, sessions, tokens, project
  settings, comments and usage live in one file, `aldine.db` in the secrets
  volume, written in transactions that keep every finished write through a
  crash or the volume going read-only
  ([#199](https://github.com/trahloff/Aldine/issues/199)). On its first
  start, this release copies the JSON files of an earlier one into it and
  leaves them as they were. If a JSON file cannot be read, the start stops
  before anything is written and the log names the file. To stay on the JSON
  files, set `ALDINE_DATASTORE=json` before upgrading. Postgres
  (`DATABASE_URL`) is unchanged. Going back to an earlier release afterwards
  finds the JSON files as they were at the copy, without what changed since:
  restore the backup taken before the upgrade instead.
- `deploy/backup.sh` puts a consistent copy of a running `aldine.db` into the
  backup, not the live file, whose newest writes may still be in the
  write-ahead log beside it.

### Added
- `ALDINE_DATASTORE`: `sqlite` (default) or `json`.
- `node dist/db/snapshot.js <file>` in the app image writes a consistent copy
  of the SQLite datastore while the server runs, for backups made without
  `deploy/backup.sh` (on Kubernetes, for example). The image also has the
  `sqlite3` shell for looking into it.

## [1.6.0] — 2026-11-01

An expired git host token no longer strands a linked project: the editor offers Reconnect, and a project can sync with a token of its own. The Agent API is listed in the official MCP Registry. Upgrading from 1.5 needs no manual step.

### Added
- Aldine's Agent API (MCP server) is listed in the official MCP Registry as
  `io.github.trahloff/aldine`, with the public demo and a template for your
  own instance, and the entry follows each release.
- A project can sync with a token of its own: the owner adds it under
  Git access in the branch menu, and it is used ahead of anyone's account
  connection. That covers a token limited to one repository and a
  repository of another account. Clone from a git host can also clone one
  repository with a token given just for it, which stays with that project
  ([#241](https://github.com/trahloff/Aldine/issues/241)).
- Account settings list your connected git hosts, each with Disconnect, and
  the Clone dialog has Replace token next to Disconnect.

### Fixed
- An expired or revoked git host token no longer leaves a linked project
  stuck with "Push failed": the editor names whose token the host refused
  and offers Reconnect beside the branch pill, where you paste a new token
  ([#241](https://github.com/trahloff/Aldine/issues/241)).

### Changed
- Every Agent API (MCP) tool now has a title and says whether it only reads,
  adds, or overwrites, so Claude and other clients can ask before a call
  that changes your document and skip the prompt for reads.
  `trash_project` now also tells Claude that it deletes a GitLab repository
  Aldine provisioned for the project.

## [1.5.0] — 2026-10-31

Folders in the file tree can be renamed and deleted with the files they hold, and files and folders move by drag and drop. Upgrading from 1.4 needs no manual step.

### Added
- Folders that hold files can be renamed and deleted from their menu in the
  file tree (#220). Delete names the files that go with the folder before
  anything is removed, and refuses if a collaborator added one in the
  meantime. A file open in the editor stays open under its new path, and a
  typeset root inside the folder moves with it; deleting the folder that
  holds the root picks a new one.
- Files and folders can be dragged in the file tree (#220): onto a folder,
  or onto any file in it, to move them there, and below the list to move
  them to the top level. A name that is already taken there is refused, and
  files dragged in from the desktop upload into the folder they land on.
  Without a mouse, Rename… with a path such as `chapters/intro.tex` moves a
  file the same way.

### Fixed
- Renaming or deleting a folder through the API left the files inside it
  that were open in an editor live, so the next edit wrote them back under
  the old path, and a typeset root inside a renamed folder lost its
  designation.

## [1.4.1] — 2026-10-31

### Fixed
- On a keyboard that types `}` with Option, such as a German Mac layout, the
  `}` that finishes `\begin{…}` closes the environment as it does on other
  layouts; before, no `\end{…}` was added.

## [1.4.0] — 2026-10-30

New accounts that wait for an administrator's approval (`ALDINE_SIGNUP=approval`), folders in the file tree, clickable links in the PDF preview, `\cite{}` and `\ref{}` with their braces from the completion list, and Enter keeping the line's indentation. Upgrading from 1.3 needs no manual step; sign-up stays open unless you set `ALDINE_SIGNUP`.

### Added
- New accounts can wait for an administrator's approval (#192): with
  `ALDINE_SIGNUP=approval`, every account created from then on, by password
  sign-up or by a first sign-in with Google, GitHub, ORCID or OpenID Connect,
  cannot sign in until an administrator approves it on `/admin`, where
  waiting accounts are counted, listed first and marked "Waiting for
  approval", with Approve account under Manage. The sign-up form says so up
  front, and a waiting account is told so after its password or the
  provider's sign-in. A password sign-up still confirms its address with the
  link from the welcome email. The administrators get an email when an
  account starts waiting (a password account once its address is
  confirmed), and the person gets one when it is approved. A confirmed
  address on `ALDINE_ADMIN_EMAILS` never waits. Existing accounts are not
  affected; the default, `open`, works as before.
- Links in the PDF preview work with a single click. A reference, a
  citation or a table of contents entry scrolls the preview to its target
  and flashes it; a web or email address opens in a new tab. Links to
  anything else, such as local files or scripts, stay plain text. A
  double-click still jumps to the source, except on a link (#221).
- Choosing `\cite` from the completion list inserts `\cite{}` with the
  caret between the braces and lists the project's bibliography keys right
  away. The same goes for `\citep`, `\citet`, `\parencite`, `\textcite`,
  `\autocite`, `\footcite`, `\citeauthor`, `\citeyear`, `\nocite` and the
  other cite commands in the list, and for `\ref`, `\eqref`, `\cref`,
  `\Cref`, `\autoref` and `\pageref` with the labels. A `{` typed out of
  habit right after is ignored, so the braces never double, and a citation
  typed by hand, `\cite[p.~3]{key}` included, works as before. Keys now
  also complete in `\parencite{…}`, `\textcite{…}`, `\autocite{…}`,
  `\footcite{…}` and the other biblatex cite commands, and hovering one
  shows the reference (#223).
- Folders in the file tree (#220). New folder, beside New file under the
  tree, creates an empty folder; git cannot hold an empty folder, so a
  `.gitkeep` file inside keeps it, and only the All view lists that file.
  Right-click a folder (long-press on a touch screen) to create a file or a
  folder in it, upload into it, or delete it while it is empty. The Source
  view now lists every folder that holds a file, source or not, so a new
  folder does not vanish from it. The panel's buttons are icons with their
  names on hover, so all four fit in the narrowest sidebar.

### Fixed
- Enter at the end of a line keeps that line's indentation. In a document
  body written flush left, the line after `\section{…}`, `\textbf{…}` or
  any other line was indented by two spaces. A line that leaves a `{` or
  `\begin{…}` open still indents the next one, and the line after a `}` or
  `\end{…}` that closes one from further up lines up with the line where
  it opened (#222).
- An upload the server refuses says why in a notification; it used to fail
  without a word. A file over 10 MB is reported the same way instead of in
  a browser alert.

## [1.3.2] — 2026-10-30

### Added
- The Share dialog lists the people with access, each with a Remove button.
  Removing someone ends their access at once, and if they have the project
  open, their editor says so and returns to Home. The address field above
  the list now only invites new people; before, you removed someone by
  deleting their address from it.

## [1.3.1] — 2026-10-29

### Fixed
- Clicking the page counter beside the PDF opens a field the size of the
  number, where the number was. It used to open a larger box that pushed
  the toolbar to the left (#198).

## [1.3.0] — 2026-10-29

Share invitations that the invited person accepts, previews for images and PDFs in the file tree, Vim keybindings, account management for administrators, and a fix for a crash that could leave the JSON datastore empty (#199). Upgrading from 1.2 needs no manual step; people already on a share list keep their access.

### Added
- Vim keybindings for the editor, in Source and Visual: turn them on under
  Settings → This browser, or with "Turn Vim keybindings on" in the command
  palette. u and Ctrl-R undo and redo your own edits, never a collaborator's,
  and :w typesets like the Typeset button (:wq and :x too; they close
  nothing). The keybindings download only when first turned on (#188).
- The sidebar beside the editor is as wide as you drag it, from 180 to 520
  pixels, so long file names and the tab labels fit. The arrow keys move the
  divider too, a double-click restores the default width, and this browser
  remembers the width you chose (#193).
- Account management on `/admin` (#192): Manage on each row disables or
  enables an account, confirms its address by hand (for servers without
  email), sends a password reset email or, without email, shows the
  administrator a one-time reset link, and deletes it. A disabled account is
  signed out at once and refused everywhere: password, ORCID and single
  sign-on, access tokens, the Claude connector, MCP and collab sockets.
  Enabling it lets its tokens work again unless the administrator revoked
  them. Deleting asks for the address to be typed and for its projects to go
  to another account or to the trash, and takes it off every share list
  that names it. Administrators cannot disable or delete themselves or
  another account on `ALDINE_ADMIN_EMAILS`. Every action is logged. The
  accounts table shows whether each address is confirmed and each account
  is disabled.
- Clicking an image (PNG, JPEG, GIF, WebP or SVG) or a PDF in the file tree
  opens a preview where the code editor was. An image fits the pane, zooms
  with − and + (or the keys), shows transparency on a checkerboard and
  gives its size in pixels; a PDF opens at the width of the pane, zooms
  and, like the typeset PDF, shows the page you are on ("3 / 12") and goes
  to a page you type. Any other file that is not text shows its name
  and size with a Download button. The typeset PDF beside it is unchanged
  (#194).
- The PDF preview shows the page on screen and the page count ("3 / 12")
  beside the zoom. Click it, type a page number and press Enter to go there;
  Escape keeps your place (#198).
- `RL_SHARE_BURST` (default 200) caps the invitations a project owner makes
  per hour: each address or ORCID iD invited from the share dialog, and each
  Invite again. Past it the share dialog says so and saves nothing of the
  change.

### Fixed
- The PDF beside the editor fits its new width when you drag the divider or
  resize the window, and clicking the zoom label at 100% fits it again
  (#190, contributed by minatomugino864-lgtm in #191).
- The Contents menu on Visual's toolbar lists every heading of a long file.
  Past about 100,000 characters it could leave out the last chapters until
  you clicked or typed in the text.
- A crash or a volume that goes read-only no longer leaves the JSON datastore
  with an empty `users.json` and every request failing. Writes of datastore
  files, collaboration snapshots and the signing secret now wait until the
  disk has them, and each datastore file keeps its previous version as a
  `.bak`, which a damaged file is restored from, with a log line naming both.
  With no usable `.bak` the server refuses to start and names the file to
  restore from a backup, and `/api/health` answers 503 instead of ok. A
  damaged collaboration snapshot is ignored and the document loads from its
  file (#199).
- The file API serves SVG files as `image/svg+xml` (it said `image/svg`,
  which browsers do not draw), and files that are neither text nor a
  previewable format as downloads instead of plain text.
- A sign-in started on the page that connects an app (the OAuth consent
  page) and abandoned at ORCID or single sign-on no longer sends a later
  sign-in in the same tab back to that page. Only a sign-in started there
  returns to it, within 30 minutes.

### Security
- An SVG from a project opened as a page of its own can no longer load
  anything from the server, and compile output, whose file names a document
  can choose, is sent with `X-Content-Type-Options: nosniff`.

### Changed
- Adding an email address or ORCID iD in the share dialog now sends an
  invitation the person accepts, instead of giving access at once. The link
  works only for an account whose confirmed address, or ORCID iD, is the one
  invited, so a forwarded link opens nothing for anyone else. Invitations
  also wait on the invitee's Home page, which is how they arrive on a server
  that sends no email: the dialog says so and offers Copy invite link. The
  owner sees each invitation as pending, declined or expired (after 14 days)
  and can resend, withdraw or invite again. `RL_INVITE_BURST` (default 20)
  still caps the invitation mails an owner sends per hour, Resend included:
  past it the invitation is made all the same, and the dialog names who was
  not mailed and offers Copy invite link. Signing in with ORCID or single
  sign-on from an invitation's page brings you back to it, within 30
  minutes; a sign-in started anywhere else goes to your projects as usual.
  People already on a share list keep their access as before.

## [1.2.0] — 2026-10-28

### Added
- Sharing a project by email sends the new collaborator an invitation with a
  link to the project, once per added address. The share dialog says who was
  mailed, and who to tell yourself when the server sends no email or the
  hourly limit (`RL_INVITE_BURST`, default 20) is reached.

## [1.1.1] — 2026-10-27

### Fixed
- The blank New project tile that ends a short shelf has its own test id,
  `new-project-tile`, instead of sharing `new-project-sheet` with the chooser
  it opens (#178).

## [1.1.0] — 2026-10-27

### Added
- Elsevier's CAS classes in the template gallery: "Elsevier journal (CAS, one
  column)" starts from cas-sc and "Elsevier journal (CAS, two columns)" from
  cas-dc, with the title block, keywords and author-year references their
  own template uses (#137).

### Fixed
- Deleting a branch while it typesets waits for the typeset, removes the
  whole worktree and frees the name for a new branch, instead of failing or
  leaving the old output behind. Typesets asked for during the delete are
  refused (#161).
- The ICML, IJCAI, IOP, Frontiers, Optica and Taylor & Francis templates
  create projects that typeset on the first try, and show page 1 in the
  chooser (#172).
- The Wiley template finds its class and logos. Its bundled reference style
  still fails BibTeX on the sample, which is a bug in Wiley's kit.
- USENIX Security, SIAM and Cell Press only hand their kits to a browser. Their
  tiles now link the kit and open the ZIP import instead of creating a project
  without the venue's class.
- Visual mode: "+ col" adds the new column inside a table's outer `|` or
  `@{…}`, so the table keeps its frame and padding (#152).
- Visual mode: a paste always typesets. A pasted link writes `\url` only
  when the preamble (the file's own, or the root file's) loads `url`, `xurl`,
  `hyperref` or `biblatex`, and keeps the address as text otherwise. Plain
  text is escaped like rich text, so `50% & $5` stays text; LaTeX (any
  control word or `$…$` formula) pastes as it is, and so does anything
  pasted into a formula, a listing, a path or a `\ref`/`\cite`/`\label`
  key. The root file's preamble is read again when a file opens and every
  30 seconds, so a package removed there stops `\url` in chapters too
  (#149).
- Visual mode shows `\%`, `\&`, `\$`, `\#`, `\_`, `\{`, `\}`,
  `\textasciitilde{}` and `\ldots` as the characters they typeset, and
  `\url{…}` as a link; inside `\path` and `\nolinkurl` escapes stay as
  written, as LaTeX prints them. `\centering` and a `\label` on a heading's line
  stay hidden until the caret is on them, and End in such a heading stops
  before its brace (#150).
- Visual mode keys around lists and headings: Enter at the end of a list
  item starts the next `\item`, and Enter on an empty last item leaves the
  list. Enter in a formula, listing or other environment inside an item
  just breaks the line, an empty item between others stays, and a list
  holding a comment or a setting besides its only item is not removed.
  Backspace and Delete next to a list's hidden `\begin`/`\end` move the
  caret past it instead of deleting it, on a long paper too. Enter in body
  text keeps the line's own indentation, and Heading on an empty line
  writes an empty heading with the caret in it (#151).

### Changed
- Visual mode reads the preamble's `\newcommand`, `\renewcommand`,
  `\providecommand` and `\DeclareMathOperator` definitions (without an
  optional argument). Formulas that use them render with them and open in
  the formula editor, which keeps `\R` as typed. Editing one definition
  redraws only the formulas that use it (#153).
- Visual mode on a long paper builds its rendering around the caret and
  the part in view first and the rest while the browser is idle, so the
  first switch and KaTeX or the bibliography arriving no longer walk the
  whole document at once (#154).

## [1.0.1] — 2026-10-25

### Added
- Page 1 of 30 of the 40 journal and conference templates in the New
  project chooser. The other ten keep their placeholder until their kits
  typeset (#172).

## [1.0.0] — 2026-10-25

Aldine 1.0. Apart from a new logo and previews of the journal and conference
templates, it works the same as 0.18.0; what is new is a promise about
upgrades. Any 1.x release starts on data written by an earlier 1.x, or by
0.14 or later, with no manual step, on the JSON store and on Postgres.
Stable settings, MCP tools and the plugin API keep their names and shapes
until 2.0, and anything deprecated keeps working for at least one more minor
release, with a warning. [docs/STABILITY.md](docs/STABILITY.md) lists what
is covered and what is not (the web interface's layout and wording, for
one).

None of this is on trust. Before `latest` moves, every release is started on
volumes filled by the previous release and by 0.14.4, with both datastores.
The projects, comments, shares and tokens have to be there afterwards and
the projects have to typeset. It also has to restore from a backup.

Coming from 0.14 or earlier? Read the 0.15.0 notes first: they fix security
problems.

### Added
- The New project chooser can show page 1 of the journal and conference
  templates, not only of the four general ones. The images are typeset in CI
  with the full TeX Live image and were not ready for this release, so these
  tiles still show their title-page placeholder; they arrive in the next one.

### Changed
- A new logo: "aldine." set in Geist SemiBold, and an app icon with a
  lowercase a and a blue full stop.

## [0.18.0] — 2026-10-25

### Added
- New project opens a template chooser: a large sheet (a bottom sheet on a
  phone) with categories down the side, a search, page 1 of each template and
  the project name in the footer, filled in and selected so Enter creates the
  project. Arrow keys move through the templates and the categories, typing
  on a template searches, and Escape closes. On a phone the sheet opens
  without raising the keyboard. Page 1 of each shipped template is rendered
  before release (`npm run templates:previews`, checked by the unit tests)
  and ships in the app image; a template from a template repository is
  typeset by the compiler after a sync that changed it, once per version, and
  retried later when that fails. Both are served with a long cache. Venues
  whose kit is downloaded at create time, and templates not rendered yet,
  show a title page with their name instead. The gallery no longer uses emoji
  icons; the `icon` field of `template.json` is ignored.
  `ALDINE_TEMPLATE_PREVIEWS=0` stops the typesetting of repository templates.

### Changed
- The project list is a new Home: a shelf of first pages, each with when it
  was last edited and by whom, a dot when someone else changed it since you
  opened it, its branch, its sharing and its typeset errors. Projects open on
  the branch you last had open.
- One bar holds search (it narrows the list as you type), New project with
  the imports under its arrow, and your account menu with Appearance, Connect
  Claude and Sign out; Appearance moves there from the toolbar. Sort by last
  edited, last opened, name or date created; Shared with me and Trash have
  their own address, and the trash says when each project goes for good.
- Each project has a menu (the "…" button, right-click, long press,
  Shift+F10) with Rename, Duplicate, Share, downloads and Move to Trash, and
  the list answers the arrow keys, Delete, Cmd/Ctrl+Z to undo and "n" for a
  new project. Several ZIPs import at once, with progress and Cancel.
- The welcome dialog is gone: an empty list offers templates and imports
  instead. On a phone Home has a compact bar, two columns, and project menus
  open as a sheet from the bottom.
- Page-1 thumbnails are rendered 512px wide, enough to stay sharp on a
  high-density desktop and on a phone, without sending more than a sheet shows.
- The shelf fits six projects across at 1440px and five at 1024px, in the
  same sheet size as the empty list's starting points. Names in a row start on
  one edge (the unread dot hangs to their left), and on a phone the "…" sits
  at the end of the name instead of on the page, and the line under it uses
  short units ("Grace · 3 hr ago").
- A project shared with you always names its owner on a chip, with the link
  it came through. The trash says how long it keeps projects, and a page in it
  is dimmed rather than greyed out. The colophon follows the list, and the
  filter's counts appear together, so nothing moves sideways while loading.
- Each "Moved to the trash" notice keeps its own undo: Cmd/Ctrl+Z undoes the
  newest one still on screen. Empty trash can't be started twice. Several ZIPs
  dropped on the trash or Shared with me import into the list of all
  projects, where their progress shows. Download PDF fetches the branch that
  typeset. The starting points are one Tab stop with arrow keys, and the
  current filter stays marked in forced colors.
- Light theme: secondary text is darker than tertiary again, and sheets have
  a stronger edge. `PUT /api/projects/:id/listing` shares the rate limit of
  `POST /api/projects/:id/opened`.
- Undo after "Remove from my list" puts the project back as it was: a change
  you had not opened yet stays marked.

## [0.17.0] — 2026-10-25

### Added
- The project list puts the most recently edited project first and says when
  each one was last edited and by whom (the agent's name for edits made
  through the Agent API), which branch you last had open, and whether that
  branch's last typeset worked or how many errors it had, also after the
  server restarts. A project last changed before this release shows the time
  of its last commit.
- A project you open through a share link appears in your project list, under
  Shared with me, until you remove it with "Remove from my list". Invited
  collaborators can remove a project from their list too; it comes back the
  next time they open it. The share dialog says so.
- Duplicate a project: the copy is yours and holds the files of its main
  branch as they are now, without its history, sharing, remote repository or
  Zotero link. Projects over 256 MB are not duplicated; download them as a
  ZIP instead.
- The trash says when each project in it will be deleted for good.
- Page-1 thumbnails for the project list. After every successful typeset,
  from the editor or through the API, the compiler renders the first page
  into a small image beside the PDF. A typeset that logged errors but still
  wrote a fresh PDF gets an image too, matching what the editor shows; one
  that halted, timed out or wrote no PDF keeps the previous image. The project list and the trash name each project's image (its
  branch, size and version), and `GET /api/projects/:id/thumbnail` serves it
  to whoever may open the PDF, cacheable for good once the version is in the
  link. The compiler image already ships Ghostscript for this; a compiler run
  outside the image uses Ghostscript or poppler's pdftoppm when installed and
  typesets as before without either. Rendering never delays the typeset, and
  `ALDINE_THUMBNAILS=0` on the compiler turns it off.
- Appearance offers Match system next to Light and Dark, in the toolbar's
  appearance menu and in the command palette. Match system follows your
  operating system as it changes. Dark stays the default.
- Menus answer the keyboard: arrow keys, Home and End, typing a letter to
  jump to an item, Escape to close. The file tree's menu also opens with
  Shift+F10 or the Menu key, and with a long press on a touch screen.
- Each tab says where it is: "Projects – Aldine", the project's name in the
  editor, "Sign in – Aldine" on the sign-in page.

### Changed
- The project list loads without the editor's code (CodeMirror, pdf.js,
  KaTeX, Yjs), so it appears sooner; the editor loads in the background.
- One name per action: "New project…", "Import a ZIP…" and "Clone from
  GitHub…" (or GitLab, Gitea / Forgejo) on Home, in the welcome dialog and in
  the command palette. A project created without a name is called "Untitled
  project".
- The command palette lists your newest projects before commands, under
  one heading per group, and typing searches all of them; "op" no longer
  matches every project. It opens without
  animation from the keyboard and gives focus back to where it was opened.
- On a phone, dialogs rise from the bottom edge as a sheet, and the page
  behind them does not scroll.
- Sign-in is a form your password manager recognises, with visible labels,
  and says "Signing in…" while it works.
- The New project dialog labels the name field, Enter in the template search
  creates the project, and a long template name no longer runs out of its
  tile.
- Moving a project to the trash shows a neutral notification instead of a
  success.
- Light theme: tertiary text is a little darker, for contrast.

### Fixed
- A browser that blocks site storage (some private windows) no longer stops
  the app from starting, and an unexpected error shows a Reload button
  instead of a blank page.
- Touch screens no longer leave buttons looking hovered after a tap, focus
  rings on filled buttons are visible against the fill, and Windows contrast
  themes show the chosen palette row, menu item and template.

### Security
- Password sign-ups confirm their address. Until then, projects shared with
  that address by email stay hidden from the account and
  `ALDINE_ADMIN_EMAILS` does not count it, so someone who signs up first
  with an invited address no longer gets the invitation. Sign-up sends a
  one-time link (valid 7 days); without an email transport the link is in
  the server log for the operator to pass on, like a reset link. A banner on
  the project list asks for the confirmation and sends a new link (without
  an email transport, a link the operator already passed on keeps working
  after that), and a completed password reset also confirms the address
  (not with `ALDINE_RESET_ECHO=1`). Shares apply as soon as the address is confirmed.
  Existing accounts and single sign-on accounts count as confirmed; `/admin`
  marks pending ones "not confirmed".
- Password sign-in is also limited per account, across every client
  address: after 5 failed tries in a row each further try waits 1, 2, 4 …
  seconds, at most 60, and the sign-in form counts down. Unknown addresses
  are counted the same way. A browser that signed in to the account before
  keeps a signed cookie that exempts it from this wait, so someone who knows
  your address cannot lock you out. The cookie is tied to the account's
  current password: changing or resetting it ends the exemption of every
  other browser, and signing up issues none. With `REDIS_URL` the count
  holds across app nodes.
- Starting a branch on the git host from `main` is for the project owner
  only, like switching the tracked branch, because the new branch becomes
  the one the project tracks for everyone. Collaborators see why the action
  is unavailable.

### Fixed
- Deleting a project forever while it was still typesetting (right after
  opening it, for example) could fail with a server error and leave the
  project half removed in the trash. The delete now waits for the typeset.

## [0.16.0] — 2026-10-25

### Added
- Search and replace across the project: a Search tab in the sidebar
  (⇧⌘F / Ctrl+Shift+F, changeable in settings) finds text in every file on
  the branch, open or not, with match case, whole word and regular
  expressions. Results are grouped by file with their line; a click opens
  the file with the match selected. Replace one match or all of them: a
  file a collaborator has open changes in front of them, and Replace all
  lands as one commit under your name. Build output, hidden files, symbolic
  links and files over 1 MB are not searched.
- The keyboard shortcuts in settings say when two of them are on the same
  keys, such as one you set to ⇧⌘F before search took it.
- Visual editor: "Edit the formula or table at the cursor" in the command
  palette opens the formula editor or moves into the table's grid, the same
  as Ctrl+Enter or ⌘Enter in the formula's or table's source. Hovering a
  formula says so, or says why it opens as source.

### Changed
- The visual editor is no longer experimental: the Source/Visual switch is
  in the toolbar for everyone, and the command palette offers "Switch to
  Visual editing" and "Switch to Source editing" in place of "Enable
  experimental Visual editor". A document opens as source until you pick
  Visual, and your browser remembers your last choice; one that had the
  experimental flag on keeps the choice it had. Visual applies to `.tex`
  files only: a `.bib`, `.sty` or `.cls` opens as source, without the switch
  or the formatting toolbar, and your choice applies again at the next `.tex`
  file.
- Visual editor: the "TeX" buttons of the formula editor and of tables are
  called "Edit source".
- Upgrading the default compiler image downloads only the layers that
  changed, about 100 MB, instead of TeX Live again (about 1.4 GB). The
  release that brings this still downloads TeX Live one last time; the
  smaller upgrades start with the release after it. A release that moves the
  compiler to a newer TeX Live downloads it again, and says so here.

### Fixed
- Typing `\begin{itemize}` left a stray `}` after the `\end{itemize}` the
  editor inserts, an "Extra }" error at the next typeset.
- Visual editor: after any edit above them, yours or a collaborator's, table
  cell edits, "+ row" and the formula editor's Done wrote to where the table
  or formula had been when it was first drawn, overwriting unrelated text,
  and a click on a citation chip put the caret there. They now act where the
  table, formula or chip is when you use them. An open cell or formula
  editor follows edits above it, and an open cell keeps what you typed, and
  stays the same cell, when someone else edits another cell of the same
  table or adds or removes a row above it. When someone else changes the
  cell you are typing in, the grid says so, and only the next Enter replaces
  their text with yours; a change that cannot be written says so, with your
  text, instead of disappearing.
- Visual editor: the formula editor's Done wrote the whole formula back the
  way MathLive spells it, dropping comments and line breaks, escaping or
  merging `&` and `\\`, and moving `\label`. Done now writes only what you
  changed; the spacing and the rest of the formula stay as written. A
  formula MathLive cannot write back as it is (one with a comment, a line
  break inside, `&` or `\\`, a `\label`, `\tag` or `\ref`, an environment,
  or a macro it would spell differently) opens as source instead; an
  equation whose formula sits on lines of its own between `\begin{equation}`
  and `\end{equation}` opens in MathLive.
- Visual editor: the first formula you clicked on a visit opened its editor
  only once MathLive (about 800 KB) had loaded, and what you typed until then
  went into the text where the caret had been. It now goes into the formula
  editor; Escape, a click elsewhere or the command palette while it loads
  leaves the formula editor closed. MathLive also loads in the background
  once Visual is on, so the formula editor usually opens at once.
- Visual editor: `$$…$$` display math showed as a red error instead of the
  formula.
- Visual editor tables: Escape in a cell saved it, and Enter saved it twice
  and left the keyboard focus nowhere. Escape now cancels, Enter saves once
  and returns to the text, Tab moves to the next cell. %-comment lines and
  the `[2pt]` of `\\[2pt]` no longer show up as cells, and "+ col", which
  did nothing, adds the column to the column spec and to every row.
- Visual editor tables: a cell written over two source lines lost its line
  break, and the words on either side ran together, as soon as it was
  clicked and left, or passed with Tab, with nothing typed. Such a cell now
  opens in the source. "+ row" added its cells to the last row when that row
  had no `\\` (the next typeset failed with "Extra alignment tab"), and for a
  table on one line, as in `Name: \begin{tabular}{@{}l@{}}a\\b\end{tabular}`,
  wrote outside the table, before the start of the line. The new row now
  goes right after the last one, inside the table and above a closing rule.
- Visual editor: End on the last item of a list or on a heading put what you
  typed after `\end{itemize}` or after the heading's closing brace. After a
  heading level chosen in the toolbar, Enter wrote the next paragraph into
  the heading, and after a heading with a `\label` on its line it indented
  the new paragraph. Enter at the end of a heading now starts the next
  paragraph below it (after the `\label`), without an indent. Text after a
  run-in heading such as `\paragraph{…}` no longer looks like part of the
  heading.
- Visual editor: citation chips left out the page and the prenote;
  `\cite[see][p.~12]{key}` now reads "see Knuth 1984, p. 12".
- Visual editor: suggested changes from review were missing after a switch
  from Source to Visual, including in a file that had opened in Source.
- Visual editor: pasting from Google Docs made one `\textbf{…}` across
  paragraphs, which stopped the typeset, and lost italics. Bold and italic
  runs now come across as written. A link to a place on the same page
  (`#section`) keeps its text.
- Visual editor on long files: formulas, headings and figures past the first
  100 KB or so stayed as source until the next edit, and each keystroke cost
  more the longer the file and the more people typed in it. An edit now
  redraws only what it touched.
- Visual editor figures: `\includegraphics{plot}` without an extension
  showed no preview and cost a failed request, PDF graphics showed no
  preview either, and a figure with subfigures showed the first subfigure's
  caption. Both now show their preview, and the chip shows the figure's own
  caption.
- Visual editor with the keyboard: the formula editor, the table buttons and
  the suggestion buttons needed a mouse, and Enter on a focused "accept
  suggestion" button typed a line break. The formula editor is now a dialog
  (Escape closes it and returns to the text, Tab stays inside, Ctrl+Enter or
  ⌘Enter in a formula's source opens it). The table buttons work with Enter
  and Space, a cell opens with Enter, Ctrl+Enter or ⌘Enter in a table's
  source moves into its grid, and Enter on a suggestion button accepts or
  dismisses it. A table whose column spec cannot be found keeps "+ col" in
  the Tab order and says next to it why it does nothing. Switching between
  Source and Visual left the keyboard focus on the switch, or nowhere when
  switched from the command palette; it now goes back to the text, with the
  caret where it was.
- Visual editor with a screen reader: formulas are read out as math, chips
  say what they are and the suggestion buttons have names. The editor, in
  both modes, says which file it holds. The Source/Visual switch is a pair of
  toggle buttons rather than tabs whose arrow keys did nothing, the formula
  editor is a modal dialog, and a figure's preview no longer repeats its
  caption.
- Visual editor on phones: the on-screen math keyboard covered the formula
  editor and ignored the dark theme, table cells broke inside words, and the
  editor's buttons were too small to tap. The formula editor now stays above
  the keyboard, which follows the theme; cells wrap between words; the
  buttons are large enough to tap.

## [0.15.1] — 2026-10-25

### Fixed
- Files with Windows (CRLF) line endings: every edit landed one character to
  the left for each line above it, and the stored file and other people's
  editors no longer matched what you saw. Open documents now use LF line
  endings; a file that uses CRLF throughout keeps it when it is saved.

## [0.15.0] — 2026-10-24

This release fixes security problems found in a review before 1.0 (see
Security below). Upgrade every instance, and run `find "$DATA_DIR" -type l`
to list symbolic links left by projects imported earlier.

### Added
- Install routes for NAS systems, each with the compiler sandbox intact (no
  internet, no Linux capabilities, bounded memory and processes). CasaOS and
  ZimaOS import `deploy/casaos/docker-compose.yml` under App Store → Custom
  Install; it keeps the data in `/DATA/AppData/aldine` and keeps CasaOS's
  global variables, such as API keys, away from the compiler. TrueNAS 24.10
  and later paste the YAML in `docs/TRUENAS.md` into Install via YAML.
  Unraid runs the standard compose file through the Compose Manager Plus
  plugin (`docs/UNRAID.md`).
- `docs/STABILITY.md`: what 1.0 will promise. Which on-disk data, settings,
  MCP tools and plugin API members a 1.x release keeps working, how each kind
  of data migrates today, what counts as breaking, how long a deprecation
  lasts, what is not covered (the REST API among it), and which check backs
  each promise.

### Changed
- Releases go out once a week, on Sunday evening Berlin time, instead of
  after nearly every merge. Security fixes and fixes for bugs that lose or
  corrupt data still ship at once. The rule is in CONTRIBUTING.md,
  "Releasing".
- `deploy/restore.sh` refuses to run while the app is up, since the app
  would keep writing into the volumes being replaced. `--yes` skips its
  confirmation, for scripted restores.

### Fixed
- The upgrade command in the README and on aldine.dev set `ALDINE_VERSION`
  for `docker compose pull` only, so the `up -d` after it started the old
  version again. Both now put the version in `.env`.
- `docker-compose.full.yml` did not pass `ALDINE_AI_AUTOFIX` to the app, so
  setting it in `.env` did nothing.
- The README and aldine.dev said the gallery had 4 templates. It has
  4 starter templates, one per publisher class in the compiler's TeX Live (15
  in the published images) and 25 conference and journal kits. The
  compiler image is about 2.4 GB to download and about 5 GB on disk, not
  1.1 GB and 4.3 GB.
- `deploy/README.md` now lists every variable the server and compiler read,
  with the test and tuning ones in a table of their own, and says that an
  instance switched to Postgres starts without its JSON data.
- On the Postgres datastore `deploy/backup.sh` left the database out, so a
  restore brought back every project's files and history but no accounts,
  sessions, project settings, shares or comments. With `DATABASE_URL`
  pointing at the bundled `db` service the tarball now holds a dump of the
  database, and `deploy/restore.sh` loads it into a database started on its
  own (deploy/README.md, "Restore"). For a database outside the stack the
  backup stops with an explanation instead of leaving it out quietly;
  `ALDINE_BACKUP_DB=skip` writes it without the database.
- `docker compose up` after a restore warned that the volumes were not
  created by Docker Compose. `deploy/restore.sh` labels the volumes it
  creates the way compose does.

### Security
- Symbolic links in a project are no longer followed. Importing, pulling,
  resetting to the remote and opening a branch check a link out as a plain
  file holding its target (the repository keeps the link), and the editor,
  the file API, the PDF route and the agent tools refuse a path through a
  link already on disk. A repository with a link let the server read and
  write files outside the project, its own secrets included. Projects
  imported before this release may still hold links on disk:
  `find "$DATA_DIR" -type l` lists them. Template repositories
  (`TEMPLATE_REPOS`) check links out as plain files too, and a template
  whose `template.json` is a link out of the checkout is not listed.
- Typesetting refuses a project that holds a symbolic link pointing outside
  the project, into its `.git` folder or at nothing, and names the link; a
  link to another file of the project still typesets. The compiler followed
  such a link from an earlier import, so a document could `\input` another
  account's project or write into it. Delete the link in the project's
  repository and pull.
- The compiler no longer reads a project's `latexmkrc` or `.latexmkrc`, or
  any system or user latexmk rc file. latexmk runs an rc file as Perl,
  outside TeX's restricted shell escape and file limits, so a project could
  read and overwrite every other project on the data volume. The engine an
  import picks from a `latexmkrc` still applies; other rc settings, such as
  a custom rule that runs `makeglossaries`, no longer do. The precompiled
  preamble now covers projects with a `latexmkrc` as well.
- Looking up a reference by DOI follows a redirect only to the DOI
  resolver itself or, over https, to a registration agency's metadata
  service (Crossref, DataCite, mEDRA, JaLC). A DOI registered to point
  anywhere else used to make the server fetch that address, an internal
  one included, and a reply starting with `@` was added to the project's
  `.bib`. Such a DOI now finds nothing, as its landing page did before.
- Access tokens and Connect sessions reach only the project routes they are
  documented for: reading, editing files, typesetting, commits, reverts, a
  new branch, references and comments. Sharing, claiming, trashing and
  deleting a project, remote sync and linking, the Zotero link, merging,
  deleting a branch and the AI fix now need a browser session; a token used
  to be able to share a project with another account or delete it for good.
- The app's pages can no longer be shown inside another site's frame
  (`frame-ancestors 'none'` and `X-Frame-Options: DENY`), the Connect
  consent page included.
- A Connect refresh must name the client it was issued to (`client_id`);
  one without it is refused like one naming another client.
- Resetting or changing a password now revokes the account's access
  tokens and Connect sessions (refresh tokens and authorization codes not
  yet exchanged included), not only its browser sessions. A token minted by
  whoever held the account before kept reading and writing every project,
  new ones too. The reset screen and Account settings say when agent
  access was revoked.
- `TRUST_PROXY` is a hop count. `TRUST_PROXY=1` used to take the leftmost
  `X-Forwarded-For` entry, which the client writes itself behind nginx's
  `$proxy_add_x_forwarded_for` or a load balancer, so a changing header gave
  every request a fresh sign-in, sign-up and reset limit. The client address
  is now the one the proxy appends. `2` covers a CDN in front of your proxy,
  and a list of proxy addresses or CIDR ranges works too. Bundled Caddy was
  not affected.
- Per-address rate limits count an IPv6 client by its /64, and an
  IPv4-mapped address as its IPv4 address. Every address of one /64 used to
  get its own sign-in budget.
- Passwords are hashed off the event loop, and changing a password is rate
  limited like signing in (`RL_LOGIN_BURST`). A burst of wrong current
  passwords from one account stalled every request and editing session on
  the server.
- A display name keeps at most 100 characters, without control characters,
  from the sign-up form and from a provider profile alike. Sign-up took a
  name as long as the 32 MB request limit, and a few such accounts made
  every account write on the JSON datastore slow, then failed once
  `users.json` passed what one string can hold.
- The file routes refuse a path that names no file, such as `.` or `./`.
  Deleting `.` removed the branch's whole checkout, and on main the
  repository with its history, for anyone who could edit the project, link
  visitors included. A review comment can no longer be anchored to the
  project folder or to git internals: accepting its suggestion wrote that
  file, `.git/config` included.
- The editor's live documents follow the same rule as the file routes: none
  opens for git internals, compile output or the project folder itself.
  Anyone who could edit a project, link visitors and access tokens
  included, could open `.git/config` or a git hook as a document over the
  collaboration socket and have the server run a command of their choosing
  at its next git operation.
- The welcome email no longer greets the new account by the name typed at
  sign-up. Sign-up does not confirm the address, so the name let anyone
  have the instance send their own text and links to any address.
- Rules that depend on the request path hold however the path is
  percent-encoded: the read-only showcase projects
  (`ALDINE_PROTECTED_PROJECTS`), the sign-in needed to list, create and
  import projects, and the short list of routes an access token may use. An
  encoded project id let a visitor edit or wipe a showcase, an encoded path
  let an anonymous visitor create and import projects that then belonged to
  every signed-in user, and let an access token change its account's
  password. An import without a session is now refused before its upload
  is read, not after up to 80 MB of it sat in memory.
- A link visitor can delete only the review comments their own account
  wrote. The check compared display names, which anyone can pick at sign-up.
  Comments written before this release can be deleted by the owner and
  collaborators only.
- Merging takes an existing local branch as `from`, checked like a new
  branch's name. Any other value reached git's command line, where git read
  it as an option or a revision.

## [0.14.4] — 2026-10-24

### Added
- `ALDINE_AI_AUTOFIX=1` on the server: a failed typeset opens the Fix tab
  and runs the diagnosis without a click. It runs once per new error, so
  auto-typeset failing the same way again makes no second model call. Off
  by default. Plugins can bring their own panel forward with
  `aldine.ui.showPanel(id)`.

### Fixed
- The Fix tab kept showing its diagnosis and Apply fix button after you
  fixed the error yourself. A diagnosis now clears once none of the errors
  it answered is left in the latest compile.

## [0.14.3] — 2026-10-22

### Changed
- A compile log over 200 KB keeps its first 20 KB as well as its end,
  with a line marking the cut. The start names the engine, the format
  and the packages loaded, which a long log used to lose.

### Fixed
- Cite and the `\cite` suggestions showed titles cut at TeX markup: "The
  {\TeX}book" read as "The", and "{\LaTeX}: A Document Preparation System"
  lost its first word. Entries now read as they typeset, with logos,
  accents (M{\"u}ller is Müller), escaped characters, inline math, Greek
  letters, dashes and quotes, and a formatting command keeps its text.
- An unbraced value was dropped, so `year = 2020` showed no year. Bare
  numbers now count, and a bare name is looked up in the file's
  `@string` definitions (`journal = jacm`).

## [0.14.2] — 2026-10-22

### Added
- The sidebar folds away at any width: the button at the end of its tabs
  leaves a slim rail, whose button brings it back. The browser remembers
  the choice; the palette has "Hide the sidebar" and "Show the sidebar".

### Changed
- The sidebar's tabs are Files, Cite and Review. History moved into More,
  beside the other plugin panels.
- Cite lists the project's entries at the top, scrolling on their own;
  paper search and add by identifier stay at the bottom of the panel.

### Fixed
- In the file tree a file's icon sat left of its folder's; files now keep
  the chevron's column, so icons line up level by level. The chevrons are
  drawn instead of a font glyph, here and in the problems panel and the
  More tab.

## [0.14.1] — 2026-10-22

### Added
- Project settings → Keyboard shortcuts in this browser: click a shortcut
  and press new keys for typesetting, commenting, jumping the PDF to the
  cursor or the command palette. Keys the browser keeps, keys the editor
  already uses and bare letters are refused with the reason. Labels, the
  palette and the toolbar follow; Reset brings the default back. The palette
  has "Change keyboard shortcuts…".

### Changed
- Commenting on the selection is ⇧⌘M (Ctrl+Shift+M on Windows and Linux)
  instead of ⌘⌥M, which German keyboards make awkward to press.
- The branch pill uses the slimmer branch icon the git-host chip had
  before 0.14.0.

## [0.14.0] — 2026-10-22

### Added
- ⌘⌥M (Ctrl+Alt+M elsewhere) comments on the selected text. The Comment
  button and the palette show the key.

### Changed
- The editor's top bar names the branch once. In a project linked to a git
  host, that pill lists the host's branches, carries the counts of commits
  waiting, and its menu holds push, pull, autopush, the repository link and
  opening a pull or merge request. Pull or Push appears beside the pill only
  while commits wait. Branches that exist only on this server are listed
  apart; push and pull act on main, so they show while main is open.
  Publishing an unlinked project moved into the same menu.
- Share holds the PDF and source-ZIP downloads for everyone who can open the
  project. Inviting and link sharing stay the owner's.
- The preview header lost its title, the engine picker (Project settings and
  the palette keep it) and Download, and gained Jump to PDF and the word
  count from the editor's header, which leaves the visual mode's formatting
  buttons room.
- Project settings: one column of controls, each explanation under its
  label, a drawn chevron on every select, and the options split into This
  project and This browser. The source download moved to Share; the Claude
  connector serves the whole server, so it is reached from the palette and
  the project list instead.
- Two or more plugin panels share one More tab instead of wrapping the
  sidebar's tab row onto a second line.

### Fixed
- At 1280 px the top bar cut the project name short and the preview header
  wrapped; at 1024 px Comment and Typeset were off the screen. The name and
  the search field now give way first, and the preview header drops its
  shortcut hints before it wraps.
- The TeX Live release in Project settings sat at the far right edge, away
  from every other value.
- The search field's magnifier shrank to a dot in a tight top bar.

## [0.13.2] — 2026-10-21

### Fixed
- Import from GitHub listed one page of 100 repositories, organisations'
  included, and a repository outside it could not be found even by its full
  name. The list now holds your own and collaborator repositories, and
  typing in the filter asks the host: GitHub's search across your account
  and organisations, GitLab's project search. On every host an
  `owner/repo` path or a pasted repository URL is looked up directly.
- The Gitea / Forgejo connect form named `read:user` and `write:repository`
  only; publishing a project as a new repository also needs `write:user`.

## [0.13.1] — 2026-10-20

### Changed
- pdfLaTeX typesets load the preamble from a precompiled format: after the
  first typeset of a document, its packages are dumped once in the
  background (mylatexformat), and every later typeset skips loading them.
  On a biblatex, TikZ and pgfplots paper a one-pass edit went from about
  2.7 s to 1.75 s and a full cycle from 7.5 s to 5.1 s. The format is
  rebuilt when the preamble, a file it reads or TeX Live changes; preambles
  that cannot be dumped faithfully (\makeindex, glossaries, filecontents,
  minted and similar) keep the plain run, and a format that breaks a
  document the plain run typesets is dropped. `ALDINE_PREAMBLE_CACHE=0`
  on the compiler turns it off.

## [0.13.0] — 2026-10-20

### Added
- Manual commits: Project settings → History → "Commit changes: When I
  commit" (also in the palette). Edits still save to disk as you type, but
  no longer become "aldine: autosave" commits; History lists the files
  waiting and commits them with your message. Claude's edits still commit
  under its own name, the ZIP download includes the uncommitted edits
  without committing them, and with autopush each of your commits is pushed.

## [0.12.3] — 2026-10-19

### Changed
- Auto-typeset runs a quick draft while you type: one engine pass, no
  bibliography step. When that leaves a new reference, citation or the
  bibliography behind, the full typeset follows by itself four seconds after
  you stop typing; Typeset and ⌘S / Ctrl+S always run the full cycle. The
  palette switches drafts off.

### Fixed
- The PDF preview rendered every CJK character as blank space (Latin text and
  math were unaffected): pdf.js was not given `cMapUrl`/`cMapPacked`, so it
  could not map the glyphs of Identity-H CID fonts such as XeLaTeX's Fandol.
  The build ships the pdfjs-dist CMaps at `<base>/cmaps/`; in dev they
  resolve from the installed package itself, so no dev middleware is needed.
- Pressing Typeset within two seconds of typing ran a second, empty typeset
  afterwards, which replaced the real duration in the status line.

## [0.12.2] — 2026-10-18

(0.12.1 was tagged on a commit outside main and never built.)

### Changed
- When a document typesets with warnings only, the Problems panel folds to
  one line ("3 warnings"); click it to see the list, and it stays the way you
  left it. Errors still open it in full.

### Added
- An Ignore button on each warning hides that kind of warning in the
  project (the same citation or reference on any line). The panel shows how
  many are ignored, with a button to show them again; so does the command
  palette.

## [0.12.0] — 2026-10-18

### Added
- **Connect Claude**: the connector setup for this server, from the command
  palette, Project settings and the project list. It gives the claude.ai,
  Desktop and Cowork steps or the Claude Code command, including the token
  header on a server without accounts, and says when claude.ai cannot reach
  the server. The connector URL follows `ALDINE_PUBLIC_URL` when it is set.
- A project synced with GitHub, GitLab or Gitea notices new commits by
  itself: it checks every 90 seconds while the tab is open and again when you
  come back to it, highlights Pull, and offers a Pull button in a
  notification when commits arrive.
- A search field in the editor toolbar and on the project list opens the
  command palette and shows its shortcut (⌘K / Ctrl+K). The project list has
  its own palette: new project, import, open a project by name, settings.
- The Cite tab lists the entries of the project's .bib files, with a filter
  once there are more than a few; clicking one inserts its `\cite`.
- `deploy/hetzner`: a production stack on one Hetzner Cloud box (about €7 a
  month), with the released images, Caddy, security updates, and nightly
  backups kept on the box and copied to an S3-compatible bucket.
- `deploy/aws` can point the app domain at a box outside AWS (`app_ipv4`)
  and create a send-mail and backup key for it (`offbox_access`).
  `fargate = false` then removes the Fargate service, ALB, EFS, ECR and
  staging, and keeps DNS, SES and the CI role.
- The divider between editor and preview can be dragged with a finger or a
  pen, moved with the arrow keys (Shift for larger steps) and reset with a
  double-click.
- Escape closes the branch menu and the file menu; the file menu stays
  inside the window when opened near an edge.
- Solid surfaces for people who ask for reduced transparency, stronger lines
  and secondary text for increased contrast.
- Moving a project to the trash no longer asks first; the notification has
  an Undo button.

### Changed
- The remote status check fetches into a ref of its own and at most once
  per 30 seconds per project (`REMOTE_STATUS_TTL_MS`), so polling editors
  cost one fetch and never race a pull.
- Every control responds on press, not on release, and shows keyboard focus.
- Menus, the command palette and notifications are translucent surfaces that
  open from their trigger; notifications slide out the way they came in and
  wait while the pointer is on them.
- PDF zoom resizes the pages at once and sharpens them a moment later.
- Switching theme cross-fades instead of jumping in brightness.
- Reduced motion keeps the spinner and the typesetting dot running and turns
  entrances into plain fades.
- On touch screens: fields no longer zoom the page on focus, the delete
  button on a project card is visible, and cards do not stay lifted after a
  tap.
- Questions and renames use Aldine's own dialogs in place of the browser's:
  the confirming button names the action ("Delete branch", "Delete forever"),
  destructive ones are red, and a rename has the name selected up to the
  extension.
- Dialogs, menus and the command palette fade out on close instead of
  vanishing.
- The Source/Visual switch slides its thumb to the selected side.
- Text sizes follow one scale of seven steps and the browser's text-size
  setting; the smallest label is 11 px.
- New app icon: the letter A with a commit line as its crossbar replaces the
  scroll emoji in the browser tab.
- The connector hint in Account settings names Claude's current menu path
  (Customize → Connectors → Add → Add custom connector).

### Fixed
- Typing in the Cite tab's paper search or the Zotero citation search no
  longer loses focus after the first keystroke or when results arrive.
- The server could exit with an unhandled `write EPIPE` when a git command
  finished before reading its input (seen during agent commits under load).
- Visual mode: math that was drawn before the math renderer had finished
  loading stayed as raw source until the caret moved through it. It now
  renders as soon as the renderer arrives.
- The primary button's hover colour in the dark theme left its label under
  the 4.5:1 contrast minimum.

## [0.11.0] — 2026-09-23

### Added
- Sign in with your own OpenID Connect provider (Keycloak, Authentik,
  Authelia, Pocket ID, Dex, …) (#67). Set `OIDC_ISSUER` and `OIDC_CLIENT_ID`, plus
  `OIDC_CLIENT_SECRET` for a confidential client (without it: a public client,
  PKCE only); the sign-in page shows the button next to Google, GitHub and
  ORCID, labelled by `OIDC_LABEL`. The redirect URI is
  `<ALDINE_PUBLIC_URL>/api/auth/oauth/oidc/callback`. Discovery works for
  issuers with a path, is fetched at startup (never fatal) and cached for an
  hour; an unreachable IdP fails the sign-in with a clear message and never
  the boot. Code flow with
  PKCE (S256), state and nonce; the ID token is verified with jose against the
  issuer's JWKS (asymmetric algorithms only; `iss`, `aud`, `azp`, `exp`,
  `iat`, `nonce`). Accounts are keyed by issuer and `sub`; the email address
  is used only when the IdP marks it verified (`OIDC_EMAIL_VERIFIED=trust`
  overrides). `OIDC_ALLOWED_GROUPS` limits sign-in to members of the named
  groups (`OIDC_GROUPS_CLAIM`, from the ID token or userinfo). Works with
  `ALDINE_SSO_ONLY`, a path prefix, and in the middle of the Agent API
  Connect flow. Network failures name their cause (an untrusted certificate
  points at `NODE_EXTRA_CA_CERTS`), a failed hourly discovery refresh keeps
  the last good document, and a half-set configuration is reported at boot.
  Setup recipes, checked against Authentik 2026.8, Keycloak 26, Authelia
  4.39 and Dex 2.41: `docs/OIDC.md`. Authentik sends `email_verified: false`
  by default; the recipe shows both ways to handle that.
- AWS stack: `agent_api = true` serves the Agent API on the production
  service (`ALDINE_MCP=1`); until now only `staging_env` could enable it.

### Changed
- A single-sign-on login whose verified address matches an account already
  bound to a different identity of the same provider is refused instead of
  moving that account to the new identity. The refusal to sign into a
  password or other-provider account with the same address now names the
  provider by its label ("sign in with ORCID").
- Accounts created by single sign-on (Google, GitHub, ORCID, OIDC) can no
  longer be given a password through the API, get no password reset link,
  and cannot use password sign-in. A password would have kept working after
  the person lost access at their identity provider.
- A single-sign-on account created without an email address takes the first
  verified address a later sign-in reports, unless another account has it.
- A sign-in attempt is bound to the provider it started at: a state from
  one provider's sign-in is refused at another provider's callback.
- A failed single-sign-on attempt in the browser ends on a short page with
  the reason and a link back to sign-in, instead of raw JSON.

## [0.10.0] — 2026-09-19

### Added
- The Aldine Agent API: Claude and any MCP client read and write LaTeX in
  Aldine projects, with Aldine as the source of truth. `ALDINE_MCP=1` serves
  the Model Context Protocol over Streamable HTTP at `POST /mcp` (stateless;
  bodies capped at 2 MB; rate limited per client IP and per token, 60 burst
  and 1/s sustained, `RL_MCP_BURST`); the same tools run over stdio
  (`tsx apps/server/src/mcp/stdio.ts`). Auth is mandatory: with
  `AUTH_ENABLED` a personal access token (`Authorization: Bearer aldn_…` or
  `X-Aldine-Token`), without it an operator-set `ALDINE_MCP_TOKEN`; with
  neither every request is 401 and the boot log says how to fix it. Setup
  guide: `docs/AGENT_API.md`.
- Personal access tokens (auth deployments): `POST /api/tokens` mints an
  `aldn_…` bearer (shown once, only a SHA-256 digest stored), optionally
  scoped to projects and with an expiry; `GET /api/tokens` lists, `DELETE
  /api/tokens/:tokenId` revokes. Bearers follow the same project access rules
  as sessions and are refused outside their scope; account surfaces accept
  session cookies only, so a leaked token cannot mint tokens, set a password
  or reach a stored GitHub credential. The "Agent access" card in account
  settings manages tokens and shows the connector URL. `/api/auth/me` returns
  `mcpEnabled` and `publicUrl`.
- OAuth 2.1 for the connector (auth deployments): claude.ai and Claude Code
  connect with a Connect button. Aldine serves the RFC 9728 / RFC 8414
  discovery documents, a consent page at `/oauth/authorize` where the user
  picks the projects the client may touch, `/oauth/token` (authorization code
  + PKCE S256, refresh-token rotation with reuse detection),
  `/oauth/register` (public clients only, capped at 500) and `/oauth/revoke`.
  Clients identify by a registered `aldc_` id or an https client-metadata URL
  fetched with SSRF checks. Access tokens are ordinary 24 h `aldn_` tokens
  listed under Connections on the Agent access card. `/mcp` 401s carry a
  `WWW-Authenticate` challenge; everything is 404 while `AUTH_ENABLED` is
  off.
- Fifteen tools: `list_projects`, `project_structure`, `read_file`,
  `edit_file`, `write_file`, `batch_write`, `compile`, `get_pdf_url`,
  `commit`, `references_add`, `list_citations`, `list_labels`, `wordcount`,
  `create_project`, `trash_project`, plus `ping`, under the same access,
  trash, hidden-path and token-scope guards as the REST API; every result
  echoes `{branch, head}`. `edit_file` anchors on exact quotes (at least 8
  characters, `occurrence` to disambiguate) and lands them in the live
  collaboration document as CRDT edits; a drifted anchor returns
  `stale_anchor` with up to 3 candidates and applies nothing. `write_file`
  and `batch_write` honour `base_version` and refuse with `version_conflict`
  instead of overwriting; `batch_write` lands a multi-file change as one
  commit. A name differing from an existing one only by case, or starting
  with `-`, is refused. `compile` returns parsed errors (capped at 50 with
  `errorsTotal`; a missing `.sty` as a `hint`), a 4 KB log tail, a signed PDF
  link and a deep link, with progress notifications every 10 s; it takes at
  most one of a person's two typeset slots. `references_add` resolves a DOI,
  arXiv or OpenAlex id into the project's `.bib` (default `references.bib`
  beside the root file); `list_citations` and `list_labels` are the indexes
  to consult before writing `\cite` and `\ref`; `wordcount` walks the root
  file's `\input` graph. `trash_project` moves a project to the workspace
  trash (restorable for `ALDINE_TRASH_DAYS`) and accepts only projects made
  with `create_project` (`agentCreated` in `list_projects`); `create_project`
  is refused for a project-scoped token.
- Every agent write is a reviewable commit under the author "Claude", made
  before the tool answers and titled with the intent (`batch_write` under its
  message, `edit_file` and `write_file` under an optional `message`, else
  "Edit <path>" / "Update <path>"; `references_add` under "Add reference
  <key>"). A Claude commit's diff is exactly the agent's delta; a person's
  concurrent typing lands as their own autosave, and "Revert these changes"
  never removes it. `batch_write` edits an open document per span like
  `edit_file` instead of replacing it. `commit` lands agent work a
  refused commit left waiting, else answers `committed:false` with the
  current head and `recentClaudeCommits`. Shutdown flushes pending agent work
  under Claude's name first.
- Signed PDF links: `compile` returns a `pdfUrl` that opens without a session
  for 15 minutes (HMAC-signed, one artifact on one branch, `no-store`), plus
  `pages`, `typesetAt`, `pdfFile` and `pdfStale`; `get_pdf_url` hands out a
  fresh link without recompiling. The secret is `ALDINE_SIGNING_SECRET` (32+
  characters, checked at boot) or is generated once into `META_DIR`.
- The PDF viewer (MCP App): `compile` and `get_pdf_url` results render inline
  in hosts that speak `io.modelcontextprotocol/ui` (claude.ai, Claude Desktop,
  Cowork; other hosts get the link). One self-contained file (`npm run
  build:viewer -w apps/server`, part of `npm run build`, about 2.1 MB; served
  as `ui://aldine/pdf-viewer` when built) with a status row, an error strip
  whose `file:line` rows deep-link into Aldine, page and zoom controls and
  "Open in Aldine". PDFs over 50 MB are not fetched into the chat column.
- Deep links into the editor: `/p/<id>?file=<path>&line=<n>` opens the file
  (exact path, then a suffix match), scrolls the line into view and flashes
  it once the collab doc has synced. A missing file gets a toast and the root
  file; a line past the end says so.
- Agent presence and review in the editor: an agent session shows in the
  presence strip (violet is now reserved for agents), History marks Claude's
  commits, and behind `aldine.experimental.agentPresence` incoming agent
  edits get a tint that fades; the session survives a reload of the page.
  When a session that produced commits goes quiet, a sticky toast ("Claude edited N files", Review) opens its commits
  with their diffs and a "Revert these changes" button backed by `POST
  /api/projects/:id/revert`, which undoes them as one new commit; history is
  never rewritten. Opening a project with Claude commits newer than your last
  acknowledged visit raises the same prompt ("while you were away"); the mark
  is per person, project and branch (`project_visits` on Postgres,
  `visits.json` on the JSON backend, `aldine.agentSeen.<project>.<branch>` in
  the browser without accounts). `GET /api/projects/:id/agent-activity` is
  read-only and `POST …/agent-activity/seen` session-only, so an agent's
  token can never clear a person's prompt.
- The connector works under a URL prefix (`ALDINE_BASE_PATH`, #40): the
  discovery documents are served at the origin-root locations MCP clients
  probe first as well as under the prefix, and `deepLink`, `pdfUrl`, the
  consent page and the connector URL carry it. Reverse proxies must forward
  the two well-known paths (deploy/README.md, deploy/nginx.conf).
- Success metrics as log lines: `[metric] agent_connect`, `agent_compile
  user=… project=… ok=… ms=…` and `agent_revert … commits=…`;
  deploy/README.md carries the CloudWatch Logs Insights queries.
- The public demo box serves the Agent API with a published token
  (`deploy/demo`, variable `mcp_token`, default `aldine-demo`): connector URL
  `https://demo.aldine.dev/mcp` with `X-Aldine-Token: aldine-demo`,
  world-writable, wiped nightly at 04:00 UTC.
- With auth off, the connector's typeset budget (`ALDINE_COMPILE_PER_MIN`) and
  the one-agent-typeset gate are keyed by client address instead of one
  operator bucket; stdio keeps the operator bucket.
- A Claude Code plugin (`claude-plugin/aldine`; `/plugin marketplace add
  trahloff/Aldine`, then `/plugin install aldine@aldine`): the Aldine MCP
  server configured from `ALDINE_URL` (and `ALDINE_TOKEN`; Connect otherwise)
  plus the skills `latex-fix-build`, `latex-draft-section` and
  `latex-bibliography`. Setup in `docs/AGENT_API.md`, "Claude Code plugin".
- Landing page and README: a "Claude as a collaborator" section with a
  recorded clip of the loop, and `llms.txt` names the Agent API and its guide.
- Gitea and Forgejo as a third remote provider, "Gitea / Forgejo", next to
  GitHub and GitLab; one provider covers any instance (Codeberg is the
  example the connect form offers), sub-path installs included. Connect with
  a personal access token (`read:user` and `write:repository`; publishing
  into an organisation also needs `write:organization`) and the mandatory
  instance URL; there is no OAuth. Import, publish, push and pull, branches
  and pull requests work as for the other providers, and the server only
  syncs with an https URL on the instance the link was made on.
  `REMOTE_PROVIDERS` now defaults to `github,gitlab,gitea`; `GITEA_API_BASE`
  exists for the tests only. (#60)
- Download a project as a ZIP: `GET /api/projects/:id/archive?branch=` returns
  the branch's tracked files from git, flat like an Overleaf download (never
  `.git` or build output), after open documents are flushed and committed.
  Reachable from project settings ("Download as ZIP") and the command
  palette; the archive imports back through the ZIP import. (#58)

### Changed
- Write conflicts for the Agent API and `PUT /file` are detected per file, not
  per branch. The branch `contentVersion` is still what a caller passes as
  `base_version` (`baseVersion` on REST), but a write is refused with
  `version_conflict` only when that file changed after the version the caller
  read; git-level rewrites (revert, merge, pull, reset, branch switch) count
  as a change to every path. `GET /file` returns `x-aldine-content-version`
  and `x-aldine-file-version`, `GET /files` returns `{ files, contentVersion
  }` (previously a bare array), tool results carry `fileVersion`, and
  `batch_write` accepts `base_version` per entry.
- Auto-typeset follows Claude, not only the person typing: an agent edit arms
  the same debounce a keystroke arms; with several tabs open on a branch
  exactly one typesets and the others adopt its run. `POST
  /api/projects/:id/compile` takes `reason: "agent"` and `GET
  /api/projects/:id/compile-status` reports the branch's last run. With
  auto-typeset off the preview moves only when the person presses Typeset.
- Reverts, checkpoints and merges made by a signed-in person are committed
  under their account name, and a person's whole-tree commit inside Claude's
  autosave window commits Claude's pending edits under Claude's name first,
  so a human never signs an agent's delta.
- Agent API result shapes: an ambiguous quote is `ambiguous_anchor`
  (candidates carry the `occurrence` that picks each) and `stale_anchor`
  means the quote is gone. `version_conflict` carries a `reason`, and every
  error result echoes `path`, `branch` and `head`. `compile` reports
  `errorsTotal` for errors only and a new `warningsTotal`. `write_file` and
  `batch_write` adopt the first `.tex` of a rootless project as its main
  document (`newRoot`); `wordcount` without one is an error, not 0 words.
  `references_add` returns `created` and a `note` when no `.tex` loads the
  `.bib`; `create_project` returns `contentVersion` and `files`;
  `project_structure` flags `binary` files; a windowed `read_file` echoes
  `from_line`/`to_line`. Missing branches and projects, malformed paths and
  over-long messages are refused with the cause and the fix.
- Commit messages from the tools, `POST /commit`, `/revert` and the GitHub
  push are capped at 200 characters and stripped of control characters before
  they reach git; a commit that still fails is retried under a neutral title.

### Fixed
- Dialogs open at their title: moving focus to the first control no longer
  scrolls a long dialog to its action row.
- The server's git commands can no longer reach outside `DATA_DIR`
  (`GIT_CEILING_DIRECTORIES`): a project directory that lost its repository
  let git discover an enclosing checkout and commit to it.
- A project or branch deleted inside the autosave window no longer logs
  `[collab] autocommit failed …` on every debounce that fires afterwards.
- A typeset that stops on an error and removes the PDF no longer drops the
  preview's stale flag; the download link goes away until the next successful
  run.
- `GET`/`PUT /api/projects/:id/file` flush open collaboration documents to
  disk first; a REST write could silently discard a collaborator's unflushed
  keystrokes.
- `GET /api/projects/:id/wordcount` no longer serves the previous root file's
  count after the root file is switched.
- A file whose name starts with `-` can no longer reach `git commit` as an
  option (`PUT /file` and rename refuse such names), a glob or pathspec-magic
  name (`*.tex`, `:!x.tex`) commits literally, and `/api/projects/:id/log` is
  parsed so a message can no longer move itself into the author field.
- `compile` over the Agent API: a project with no `.tex` file says it has
  nothing to typeset (not that the compiler is down), and a fatal run with no
  PDF is `pdfStale:true` with the previous run's link. Error rows carry
  `context` (the source line TeX was reading) and warnings a `source`
  (`latex`, the package name, `biber`); a biber warning points at the `.bib`
  and its line, a run that died in the preamble no longer repeats the
  previous run's bibliography warnings, and the log tail is the 4 KB around
  the first error. The editor gets the same `context`.
- `references_add` makes every entry typesettable under pdflatex and biber:
  emoji are dropped, Greek letters and relation symbols become their macros
  with their `$` intact, and doi.org's `month = June` becomes the `jun`
  macro. DOI, arXiv and OpenAlex entries share one key rule (`bender2021`)
  and one layout. An unknown id is "No reference found for …", not a lookup
  failure; an entry already present under an older key style (`LeCun_2015`
  for `lecun2015`) is reported as the duplicate, naming the existing key.
- `write_file` onto a folder, under a file or with a trailing slash, and
  `read_file` on a folder, name the cause instead of a server error.
  `read_file` decides text by content, not extension (`.dat`, `.tsv`, `.log`,
  `.xml`, `.svg`, `.lua`, `.py` count as text in the file tree too), and
  refuses a window past the end or running backwards. An agent write keeps a
  Latin-1 or binary file's bytes exact in the commit it makes, so reverting
  the Claude commit restores the original. A write that changes nothing
  answers `commit: null` with `unchanged: true`.
- The new-project dialog asks for GitLab groups only when `/api/remotes`
  reports provisioning (new field `provisioning`), instead of logging a 404
  on each open of an instance without a service token.
- Editor and review flow: on a phone (≤640 px) the preview pane is hidden so
  the editor gets the width; the review dialog wraps long source lines.
  "Revert these changes" re-typesets the preview when auto-typeset is on and
  marks it stale when off; a revert that overlaps a later edit names the
  commit it stopped on. Signed-in people appear to collaborators under their
  account name with one colour in every browser, not "Writer N".
- The sidebar tab row (Files, History, Review and the plugin tabs) wraps
  again instead of hiding its overflow: on wider system fonts and at browser
  zoom the last tabs were cut off. (#59)

## [0.9.0] — 2026-09-10

### Added
- GitLab as a second remote provider, next to GitHub. Import a project from
  gitlab.com or a self-hosted instance (nested group paths included),
  publish a local project to GitLab, optionally into a group, push and pull,
  switch and create branches, and open a merge request from the editor.
  Connect with a personal access token, which needs no configuration and
  accepts any https instance, sub-path installs included, or with OAuth once
  `GITLAB_CLIENT_ID` and `GITLAB_CLIENT_SECRET` name an application with
  scope `api` on `GITLAB_URL` (default `https://gitlab.com`; callback
  `/api/remotes/gitlab/oauth/callback`). `REMOTE_PROVIDERS` is a comma list
  that hides a provider from the UI (default `github,gitlab`);
  `GITLAB_API_BASE` exists for the tests only. Home, onboarding and the
  publish dialog list every enabled provider. (#51)
- Templates from your own git repositories. `TEMPLATE_REPOS` (or a file
  named by `TEMPLATE_REPOS_FILE`) lists repositories laid out like this
  repo's `templates/` folder, one directory with a `template.json` per
  template, on any host that serves git over https: GitHub, GitLab, Gitea, a
  bare repository. Each is cloned shallowly into `CACHE_DIR/template-repos/`
  and its templates join the new-project gallery under the repository's
  label, refreshed every `TEMPLATE_REPOS_REFRESH_MS` (default ten minutes)
  or on demand with "Refresh templates" in the dialog. A private repository
  takes a read token from the env var its `tokenEnv` entry names
  (`user: oauth2` for GitLab, `x-access-token` for GitHub); the token is
  injected per git operation and never written to the checkout. A host that
  is down leaves the previous checkout listed and marks the repository stale
  on its heading; a checkout over `TEMPLATE_REPO_MAX_BYTES` (50 MiB) is
  refused. Templates may use `{{PROJECT_NAME}}`, `{{AUTHOR}}`, `{{DATE}}`
  and `{{YEAR}}` in text files, LaTeX-escaped in `.tex`/`.sty`/`.cls`.
  Layout, manifest and configuration are documented in `templates/README.md`.
  (#50)
- GitLab provisioning for team instances: with `GITLAB_TOKEN` (a service
  account PAT with scope `api` and Owner on the group) and
  `GITLAB_DEFAULT_GROUP` set, every new project, ZIP imports included, is
  also created on GitLab in that group or in a subgroup the user picks or
  creates in the new-project dialog (`GITLAB_DEFAULT_VISIBILITY` = `private`
  default, `internal` or `public`). The server pushes `main` after each
  autosave, debounced by `AUTOPUSH_DEBOUNCE_MS` (default 30 s) with
  exponential backoff, replacing the 20-second browser interval; the owner
  can switch autopush off per project. Deleting a project deletes the
  GitLab project only when Aldine created it (`createdByAldine`), an
  imported repository is never touched; GitLab's delayed deletion is
  purged where the token may, otherwise the scheduled date is reported, and
  restoring the project re-creates it in the same namespace. When GitLab is
  unreachable the project is still created locally and the editor shows a
  pending banner with a retry. (#51)
- AWS stack: `enable_ecs_exec` (off by default) lets an operator open a shell
  in the running server container with `aws ecs execute-command`, for one-off
  inspection of the datastore on EFS. It grants the task role the SSM
  messaging permissions ECS Exec needs; who may open a session stays with IAM.
  Documented in `deploy/aws/README.md`.

### Changed
- The remote-sync routes are provider-neutral: account routes live under
  `/api/remotes/:provider/*` (`status`, `connect`, `disconnect`, `oauth`,
  `repos`, `import`) and project routes under `/api/projects/:id/remote/*`
  (`link`, `status`, `push`, `pull`, `branches`, `switch-branch`,
  `create-branch`, `change-request`, `reset-to-remote`), where the provider
  comes from the stored link. The old `/api/github/*` and
  `/api/projects/:id/github/*` paths keep working as aliases and are
  deprecated, not removed; the GitHub OAuth callback URL operators registered
  is unchanged. Project summaries carry the link as `remote` and, for GitHub
  links, still as `github` for one release so an older web bundle keeps
  working.
- `GET /api/templates` reports the manifest's upstream `source { url,
  version }` as `origin`; `source` now says where a template is listed from
  (`{ kind: "builtin" | "repo" | "venue" | "kit", label? }`), which is what the
  gallery groups and badges by. The `{{PROJECT_NAME}}`, `{{AUTHOR}}`,
  `{{DATE}}` and `{{YEAR}}` placeholders apply to every template source, the
  shipped folders and venue classes included, not only to repositories.
  `template.json` files are unchanged. (#50)
- Browser-side auto-sync is gone: the 20-second interval in the sync toolbar
  and its `aldine.autopush.<id>` localStorage flag are replaced by server-side
  autopush, which runs whether or not a tab is open. Sync of a linked project
  falls back to the linking user's token when the acting user has none and,
  for provisioned GitLab projects, to the service account; listing and
  importing repositories still use the user's own connection only.

## [0.8.0] — 2026-09-10

### Added
- Server admin: `ALDINE_ADMIN_EMAILS` (comma-separated) names the accounts
  that may open `/admin` and `GET /api/admin/{stats,users}`. The page shows
  how many accounts exist, how many were active in the last 7 and 30 days,
  who is editing right now, project and open-document counts, this month's
  compile time, and an accounts table (sign-in method, joined, last seen,
  owned projects, compile minutes). Metadata only: an admin never sees a
  project's files and the project ACL is unchanged. To support "active", the
  server now records `lastSeenAt` per account, written at most every five
  minutes (Postgres gains a `users.last_seen_at` column automatically).
- AWS stack: `enable_ecs_exec` (off by default) lets an operator open a shell
  in the running server container with `aws ecs execute-command`, for one-off
  inspection of the datastore on EFS. It grants the task role the SSM
  messaging permissions ECS Exec needs; who may open a session stays with IAM.
  Documented in `deploy/aws/README.md`.

## [0.7.0] — 2026-09-09

### Changed
- The default compiler image installs whole TeX Live collections instead of
  a hand-picked list: `collection-pictures` (pgfplots, tikz-cd),
  `collection-latexextra` (about 1900 packages: cleveref, todonotes, minted,
  standalone, …) and `collection-bibtexextra` join the publisher classes and
  the script collections. Every "package not found" report so far was one
  of those three; the image grows by about 360 MB (4.3 GB on disk) and CJK
  stays with `-full`. For anything still missing, the README shows a
  three-line `docker-compose.override.yml` that adds `RUN tlmgr install
  <pkg>` on top of the release image, and the missing-package hint in the
  editor points at it; the image keeps its dated TeX Live snapshot
  configured so that install works after the release has aged. (#4)
- Error tracking says which instance and which build an error came from, and
  keeps the document out of it. `SENTRY_ENVIRONMENT` names the instance
  (`staging`, `production`) instead of the environment being read from
  `NODE_ENV`, which every deployed build sets to `production`; the release is
  `SENTRY_RELEASE`, else the running `ALDINE_VERSION`, else the package
  version. Events are stripped of the request body, cookies and headers, and a
  URL is sent without its query string, which is where the file path, the
  branch and a PDF link's signature live. A run with the test hooks on never
  reports at all, so a developer machine that exports `SENTRY_DSN` for another
  project does not file this app's test errors into it.
- Contributors sign the CLA with one click on
  [cla-assistant.io](https://cla-assistant.io/trahloff/Aldine) instead of
  posting a sentence as a pull-request comment. The `contributor-assistant`
  workflow is gone (its upstream was archived in March 2026); the signatures
  it collected were imported, so nobody signs twice, and the
  `cla-signatures` branch stays as the historical record. (#29)

## [0.6.0] — 2026-09-06

### Added
- Sign in with ORCID. Set `ORCID_CLIENT_ID` and `ORCID_CLIENT_SECRET` from a
  Public API client (`ORCID_SANDBOX=1` for the sandbox) and the sign-in page
  offers it next to Google and GitHub. Most researchers keep their ORCID
  email private, so such an account has no email address: it is keyed by the
  iD, shown in account settings, skipped by password reset and welcome mail,
  and invited to a project by its ORCID iD instead of an address. A public,
  verified ORCID email still matches an existing ORCID account with that
  address. Postgres deployments get the migration on start (`users.email`
  nullable, new `users.subject`). (#10)

## [0.5.0] — 2026-09-05

### Added
- Aldine can live under a URL prefix, for hosts that put several apps behind
  one origin (`https://server/internal/aldine/`). Set `ALDINE_BASE_PATH`, or
  give `ALDINE_PUBLIC_URL` a path: the app, the API, the collaboration
  websocket, plugin assets, OAuth callbacks, reset links and share links all
  follow it, the session cookie is scoped to it, and anything outside the
  prefix is not served — except the two probes an orchestrator aims at the
  container itself: `/api/health` and a bare `GET /`, which answers 200 with
  a pointer to the prefix, so compose healthchecks and load balancers keep
  working. (#27)

### Security
- The hosted staging deployment is isolated from production. It had shared
  the task security group that alone authorises the production filesystem
  (including the secrets directory), received every production SSM secret,
  pushed to the ECR repositories production task definitions resolve, and
  was rolled by the same IAM role a feature branch could assume. Staging now
  has its own security groups, secrets under `/papyr/staging/`, execution
  role, repositories and deploy role; feature branches listed in
  `github_deploy_branches` can reach staging only, and the production deploy
  refuses to build on a task definition the staging role registered.

### Fixed
- Staging no longer inherits `ALDINE_SSO_ONLY` from production, so password
  sign-in works there as documented.
- The demo box pulls `main` and rebuilds during its nightly wipe instead of
  running the commit it was provisioned with.

## [0.4.1] — 2026-09-05

0.4.0 was built but never published: its medium compiler image had been
stitched from the full variant's manifests as well as its own, the release
smoke test refused it, and version tags are never rewritten. 0.4.1 is the
first published 0.4 release and carries everything listed under 0.4.0.

### Fixed
- The release pipeline's per-architecture digest artifacts are named with a
  delimiter the variant cannot contain, so a variant's merge step only sees
  its own manifests.
- The file tree follows what others do. It was a snapshot from page load:
  a file created, renamed or deleted in another tab, by a collaborator or by
  the agent API stayed invisible until reload, and a tab that still had a
  deleted file open wrote it back on its next keystroke. The server now
  signals every open editor on a branch when its files change on disk (the
  same channel the review comments use), a tab coming back to the foreground
  refetches, and an editor whose open file was removed elsewhere moves off it
  and says so; the collab socket for a deleted file is closed and refuses to
  reopen it while the deletion is fresh.
- Uploading a file whose name already exists asks before replacing it; it
  used to swap the content in place, including the file open in the editor,
  with typed work unrecoverable.
- Create in the New project dialog accepts one click: a double-click or a
  held Enter made two identical projects and opened the second.
- Deleting a branch that has checkpoints main does not have says how many
  and names the newest before asking; the question was the same one-liner as
  for an empty branch, and the delete is permanent.
- A typeset that finishes after you switched branch is dropped instead of
  landing its PDF, status and errors on the branch now on screen; and the
  preview resets on a branch change that arrives through Back/Forward, not
  only through the branch menu.

## [0.4.0] — 2026-09-05

### Added
- A theme control in project settings, under Appearance. Dark and light were
  only switchable from the home screen or the command palette, so once you
  were in a project there was no visible way back. It says it applies to this
  browser, like the auto-typeset switch beside it.
- Venue kits fetched from the publisher: 25 more venues in the template
  gallery (NeurIPS, ICLR, ICML, AISTATS, AAAI, IJCAI, ECAI, ACL/EMNLP/NAACL,
  COLING, CVPR, ICCV, ECCV, USENIX and USENIX Security, SIAM, MDPI,
  Copernicus, Springer Nature, IOP, Taylor and Francis, Frontiers, eLife,
  Wiley, Optica, Cell Press) whose class files TeX Live does not carry. The
  tile says "Downloads the official kit from <host>"; picking it downloads the
  publisher's own kit when the project is created, takes only the files the
  registry names, and starts the paper from the kit's own document. Aldine
  redistributes nothing: no publisher file is stored in the repo, and each
  tile links the venue's terms instead of claiming a licence.
  `templates/venues.json` is the only source of kit URLs, so no request can
  influence what is fetched; an entry that is not https, or points off the
  host it declares, is dropped when the registry loads. Caps are 20 seconds,
  25 MB and three same-host redirects, and a successful kit is cached under
  `CACHE_DIR/venue-kits/` for 7 days (and used at any age when the publisher
  is down); the cache is keyed to the registry entry, so changing a venue's
  kit URL or file list refetches instead of serving last year's files. A kit
  that cannot be downloaded never fails project creation: the project is
  created from a skeleton plus a `README-venue.md` naming the kit and what to
  do, and a toast says so. That skeleton typesets as it stands: it stands on
  `article`, keeps the venue's page options where those are article's own (the
  two-column 10pt letterpaper CVPR and USENIX ask for), and leaves the class
  and style lines the kit was going to bring as comments, because the one thing
  a failed kit did not deliver is the venue's class. A venue the
  compiler image already has installed is listed once, as the installed class,
  which needs no download, and the installed and fetched venues are listed in
  one alphabet inside each category.
- Blank projects: a "Blank" tile leads the template grid and creates a project
  with no files; `POST /api/projects` with `template: "blank"` (or `files: {}`)
  does the same. The editor's empty state says "Create a file to start writing"
  with a New file button that suggests `main.tex`. A project without a `.tex`
  file has no typeset root and is not auto-typeset; the first `.tex` created,
  renamed in, or found at typeset time (files can arrive through git) becomes
  the root, and deleting the last `.tex` unsets it again. Typesetting a project
  with no `.tex` answers 400 "No .tex file to typeset" instead of reaching the
  compiler, and the PDF pane says so instead of suggesting the shortcut. A root
  derived from the tree (at typeset time, on the first `.tex`, after the root
  is deleted) is ranked like an import: `main.tex` at the top level over a
  nested one, a file with `\documentclass` over one without.
- `POST /api/projects` validates `files`: a key that would land in `.git` or
  `.aldine*`, escapes the project, is empty, is both a file and a directory, or
  carries non-string content answers 400 and no project is created (previously
  a seeded `.git/config` reached the fresh repo before its initial commit ran
  git). Keys are normalised like ZIP entries (`./a.tex`, backslashes), as are
  roots adopted from a file write or rename. `.git` and `.aldine*` are screened
  without regard to letter case or a trailing dot or space (`.GIT/config`,
  `.git./config`), which reach `.git/config` on macOS and Windows; the same
  screen guards file writes, renames, ZIP imports and the file listing. A seed
  that makes `.gitignore` a directory is refused with 400 rather than failing
  the write of the project's own `.gitignore`.
- The New project dialog only posts a template id the server listed; on a
  server without a templates directory the pick stays empty and Create seeds
  the default article, with the Blank tile still there to choose.
- Project settings dialog (toolbar "Settings", command palette) with a
  Compiler section: main document, compiler (pdfLaTeX, XeLaTeX, LuaLaTeX),
  the connected compiler's TeX Live release and scheme ("2026, full"), "Stop
  on first error" and "Auto-typeset". The preview-header engine picker and
  the log dialog's checkbox stay as shortcuts to the same settings. The
  project name is editable there too. (#7)
- Engine detection on ZIP import: a `latexmkrc` in the archive (`$pdf_mode`
  4 or 5, or a `$pdflatex`/`$xelatex`/`$lualatex` line), a `% !TEX program`
  line, or a root file using fontspec, unicode-math, polyglossia, xepersian,
  bidi or luacode sets the project to XeLaTeX or LuaLaTeX; the import toast
  says which and why, and the settings panel repeats the reason. A
  `$pdflatex` line that only passes flags to pdflatex (the Overleaf
  `-shell-escape` idiom), or an rc that assigns all three engine commands,
  chooses nothing, so the root file still decides.
  Sources that are not UTF-8 are transcoded to UTF-8: Windows-1252 (a
  superset of Latin-1, so Word-era quotes and dashes survive), or Latin-9 /
  Mac Roman when the inputenc option names them; the option is switched to
  `utf8` and the file is named in the toast. A UTF-8 file with a stray byte
  is left as it was, multibyte characters intact. Overleaf exports that need
  XeLaTeX now typeset on first open. (#7)
- The compiler reports its TeX Live release and scheme at `GET /health`
  (`texlive: { release, scheme }`; "unknown" outside the image), and the
  server exposes it, cached, at `GET /api/compiler`. Switching between
  several TeX Live versions (`ALDINE_COMPILERS`) is not part of this change;
  the panel displays the one compiler the server is connected to.
- The e2e suites take `E2E_PORT`, `E2E_MOCK_PORT` and `E2E_AUTH_PORT` so two
  checkouts can run side by side (see AGENTS.md).
- AWS deployment: an optional staging service on the same load balancer
  (`staging_domain_name`), with its own filesystem, log group and certificate,
  so a feature branch can be tried at a real URL before it reaches prod. The
  deploy and rollback workflows take a `target` input (production or staging).

- Download PDF button in the preview toolbar — saves the compiled PDF named
  after the project.
- Public-demo hardening: `ALDINE_PROTECTED_PROJECTS` serves listed projects
  read-only (HTTP and collab socket) so a showcase paper survives a
  world-writable demo, and `ALDINE_COMPILE_PER_MIN` caps each visitor's
  typesets per minute. The demo stack enables the cap by default.
- Search and AI discoverability for aldine.dev: `robots.txt` (all crawlers
  welcome, AI crawlers included), `sitemap.xml`, a canonical URL, JSON-LD
  software metadata, and a curated `llms.txt` overview for LLMs and agents.
  The page title now says what people search for: "open-source Overleaf
  alternative".
- `AGENTS.md` at the repo root (the cross-tool agent-guidance standard);
  `CLAUDE.md` now imports it instead of carrying its own copy.

- An About dialog, from the home screen and the command palette, naming the
  licence and linking to the source, stamped with the version and the commit
  the bundle was built from. AGPL section 13 requires a network instance to
  offer its users the corresponding source, and every public deployment had
  been serving a UI that mentioned neither.
- [`CLA.md`](docs/CLA.md) and a signing workflow: contributors keep their copyright
  and grant the right to distribute, including under different licence terms
  later, so the project keeps the option of a commercially licensed edition.
- [`TRADEMARK.md`](docs/TRADEMARK.md): the AGPL covers the code, not the name. Run
  and rebrand freely; don't ship a modified Aldine under the Aldine name.
- The README states plainly that a hosted service is planned, that the
  self-hosted edition stays AGPL, and that no feature that works today moves
  behind a paid tier.

- Template gallery: the New project dialog groups templates by category
  (Journals, Conferences, Theses, Slides, General), has a search box, and shows
  each template's licence. Beside the four templates in `templates/`, the
  gallery now offers a template per venue class installed in the compiler image
  (fifteen on the full TeX Live image: Elsevier, IEEE Transactions and
  conference, ACM, REVTeX, Springer LNCS, JMLR, AMS, MNRAS, APA 7, ACS, AIAA,
  ASCE, ASME conference and SPIE): the compiler
  answers `GET /catalog` with the classes it actually
  has, their licence from `tlmgr`, and the class's own sample document when the
  image ships one; where it does not, Aldine generates a skeleton with the
  title block, abstract, a section and the class's usual bibliography style. No
  publisher file is vendored into the repo, and an image without those classes
  (or an older compiler) simply shows the four folder templates.
- Every template folder carries a `LICENSE` file, and `template.json` carries
  `license`, `licenseUrl` and `source` (upstream URL and version). `npm run
  templates:check` fails on a template missing either, and CI runs it.
- AWS deployment: an optional staging service on the same load balancer
  (`staging_domain_name`), with its own filesystem, log group and certificate,
  so a feature branch can be tried at a real URL before it reaches prod. The
  deploy and rollback workflows take a `target` input (production or staging).

### Changed
- Releases no longer move `:latest` on their own. A version tag now runs the
  full CI suite on the tagged commit, builds `aldine-app` and
  `aldine-compiler` as immutable `x.y.z` (and `sha-<commit>`) images, boots
  those exact digests with the user-facing compose file and typesets a
  document with a bibliography inside the sandbox, then waits for a human to
  approve the promote step before `:latest` and the GitHub Release follow.
  The same "Promote to latest" workflow, run by hand with an older version,
  is the rollback: it re-tags what already exists, no rebuild. The compose
  file and the README block pin `${ALDINE_VERSION:-0.3.0}` instead of
  `:latest`, so a running install never changes under you; upgrading is
  `ALDINE_VERSION=x.y.z docker compose pull && docker compose up -d`, and
  rolling back is the same line with the previous version. CI now also runs
  the web unit tests, checks that every place naming the version agrees, and
  discovers the server unit test files instead of listing them (two branches
  each adding a test used to conflict on that line, and the merge dropped one
  side's tests without anything noticing). The server image installs from
  the lockfile (`npm ci`), so the shipped dependency tree is the one CI
  tested; a `.dockerignore` keeps a checkout's `node_modules`, `.git` and
  `.data` out of the build context (a local `--build` used to copy the host's
  `node_modules` over the installed one); and `deploy/backup.sh` and
  `deploy/restore.sh` pin the `alpine` image by digest.
- `POST /api/projects/import` accepts `multipart/form-data` with a `zip` file
  part (and an optional `name` field); the web client uploads the file that
  way, so the browser holds one copy of a 60 MB archive instead of four (file,
  base64, JSON string, request body). The JSON `{ name, zipBase64 }` body
  keeps working for API clients. The 60 MB limit and its message are unchanged.
- Typesetting runs to the end of the document by default instead of stopping
  at the first error: the preview shows the complete PDF and the errors sit in
  the list beside it, like Overleaf. The old behaviour is a per-project setting,
  "Stop on first error" (log dialog and command palette, `stopOnFirstError` in
  `PATCH /api/projects/:id`); with it on, a failing run keeps the previous PDF
  on screen as before.


- The compiler image is published in two variants. `aldine-compiler:<version>`
  is the `medium` scheme, which now includes the publisher classes and the
  Arabic/Persian, Cyrillic, Greek and other-script collections (Persian via
  xepersian or polyglossia verified), about 3.7 GB on disk.
  `aldine-compiler:<version>-full` is all of TeX Live (about 9 GB on disk):
  every script and language, CJK included. Pick it with `ALDINE_TEXLIVE=-full`
  next to `ALDINE_VERSION` in the compose environment; `latest-full` tracks
  `latest`. A missing-package error hint names that switch. Building from
  source (`docker-compose.full.yml`) still takes `ALDINE_TEXLIVE_SCHEME`.
- The compiler image installs `collection-publishers` (elsarticle, IEEEtran,
  acmart, revtex4-2, agujournal, copernicus, and the other journal and
  conference classes) on the medium scheme, and the full scheme's base image
  is pinned by digest like the medium one. Self-hosters must rebuild the
  compiler image (`docker compose build compiler`) to get the classes.
- `deploy/papyr-backup.service` / `.timer` are renamed to `aldine-backup.*`, the
  names the runbook has always used, so the install commands work as written. If
  you installed the old units, disable and delete them or both timers will run.
- `docker-compose.full.yml` passes `COMPILE_TIMEOUT_MS` and
  `MAX_CONCURRENT_COMPILES` through from `.env` instead of hardcoding the
  timeout.

- App instances send `noindex`: an Aldine box holds private documents, and
  the public face for search engines is aldine.dev. This covers the demo and
  every self-hosted install; remove the tag in `apps/web/index.html` if you
  want your instance indexed.

### Fixed
- The hosted deploy (`deploy-aws.yml`) pins the compiler build to full TeX
  Live now that the Dockerfile defaults to medium, assumes its AWS role
  again before rolling the service (the hour-long compiler build outlived
  the first session's token, so the roll failed after the images were
  pushed), and no longer defaults its target to production; the rollback
  workflow reads its revision input from the environment and accepts only
  digits.
- Switching the main document and back no longer shows the other document
  as a clean typeset. The remembered preview URL was keyed on the branch
  only, so a typeset of an unchanged `main.tex` after a spell on `arxiv.tex`
  handed back the URL that still named `arxiv.pdf`. The URL now stands only
  for the PDF the current main document produces. In the same place: with
  "stop on first error" on, a halted run deletes the PDF, and the preview
  kept linking it; a previous PDF is offered only while its file exists.
- Two scans in ZIP import were quadratic on a crafted archive: an upload of
  unterminated `\usepackage{` runs held the server for ten seconds at 256 KB
  and without bound at the 40 MB per-file cap, with no login needed on a
  default install. Both scans are bounded now (190 ms on the same input).
- A ZIP with more than 20 000 entries is refused up front. ZIP64 support
  lifted the old 65 535-entry ceiling, and every entry costs a write and a
  git add whatever its size, so a 60 MB archive of empty entries meant
  hundreds of thousands of them.
- A compiler that is slow to answer its first catalog probe no longer
  empties the venue gallery for the life of the process, and a failed
  refresh on the server keeps the last list it had instead of an empty one
  (which made a tile the gallery had just shown fail with "unknown
  template" on create).
- A project whose main document is `MAIN.TEX` (any capitalisation but
  `.tex`) typesets again. The root picker accepted it, latexmk wrote
  `MAIN.pdf`, and the compiler looked for `MAIN.TEX.pdf`, so every typeset
  came back as a failure with no error to show and a second full rebuild each
  time. The editor's auto-typeset and empty state now recognise it too.
- A `latexmkrc` with `$pdf_mode = 4` now selects LuaLaTeX and `= 5` XeLaTeX,
  which is what latexmk means by them (`-pdflua` sets 4, `-pdfxe` sets 5);
  they were swapped, so an archive that named its engine that way imported
  with the other one and failed its first typeset.
- A bibliography error stays visible on the typesets that follow it. latexmk
  does not re-run bibtex or biber until the `.bib` changes, and only reports
  that the rule "gave an error in previous invocation"; the located error
  from that run (file and line in the `.bib`) was dropped as stale, leaving
  a row with no file to click.
- A failing typeset no longer pays a second full rebuild. The stale-aux
  recovery matched the word "undefined" in any error and the `.aux` mention
  in any log, so nearly every failed compile ran twice; with runs to
  completion, that doubled the wait. It now fires only for an error located
  in the `.aux`/`.bcf` next to one of that file's own macros.
- A cookie on the same host that is not valid percent-encoding (another
  app's `x=100%`, a truncated `%E0%A4%A`) no longer turns every request into
  `{"error":"Internal server error"}` until the user clears site cookies. Such
  a value is now kept as-is and simply fails session lookup; the rest of the
  Cookie header is parsed normally. (#26)

- The preview toolbar fits on one line at ordinary pane widths again. It had
  outgrown the pane, so it wrapped to a second row and left the two pane
  headers at different heights. The pane's own "Preview" title now appears
  only when the pane is wide enough to spare it, and the download button says
  "Download"; the wrap stays as the backstop for narrower panes.
- A dialog taller than the window no longer hides its own buttons. The panel
  caps at 70% of the window height and scrolls; the action row scrolled away
  with the content, so on a laptop-sized window the New project dialog showed
  no Create button and Project settings no Close. The row is pinned to the
  bottom of the panel now, in every dialog.
- The editor no longer scrolls sideways. The preview toolbar (status, engine,
  zoom, Download, Auto) is wider than a narrow preview pane, and it pushed the
  page out instead of fitting: the app toolbar slid off the right edge and the
  Auto switch went with it. The toolbar wraps instead, and shrinking the window
  now pulls an over-wide preview pane back with it rather than leaving it at
  the width it had when the tab was opened.
- Typesetting now really runs to completion: latexmk is forced past a failing
  pass, so bibtex and the reruns that resolve citations and cross-references
  still happen. Dropping `-halt-on-error` alone was not enough — latexmk gave
  up after the pass that errored ("Errors, so I did not complete making
  targets"), and a paper with one bad macro or one malformed `.bib` entry
  rendered with every `\cite` as `[?]` and every `\ref` as `??`. Two real
  papers that used to typeset that way now come out complete (one grew from 41
  pages to 53 once its bibliography returned). "Stop on first error" keeps the
  old behaviour.
- Bibliography errors are reported with the file and line to fix. bibtex and
  biber write them to the `.blg`, never the LaTeX log, so a malformed entry
  used to surface only as hundreds of "Citation undefined" warnings and a
  preview header that said "Failed" with nothing in the problems list. A
  broken `.bib` now lists rows like "refs.bib · line 42 — BibTeX: I was
  expecting a `,' or a `}'" that jump straight to the entry.
- An error inside a generated file (the `.bbl` bibtex just wrote) says which
  file it came from instead of offering a link into the output directory the
  user cannot open, and identical error rows are listed once.
- A failed typeset always says why: a run whose logs parse to no error at all
  falls back to latexmk's own summary rather than an unexplained "Failed".
- `POST /api/projects` rejects a seed whose file name is longer than the 255
  bytes a filesystem accepts, naming the path, instead of failing halfway
  through the write. A creation that fails for any other reason is now a 500
  saying "Could not create the project", with the reason in the server log:
  a full disk or a read-only data directory is this server's fault, not a bad
  request, and its error text names the data directory.
- Templates are read as bytes instead of UTF-8 text, so a template carrying a
  logo, a figure or any other binary file reaches the new project intact.
- A SyncTeX jump from the PDF is refused (409, with a toast) when the preview
  on screen and the SyncTeX file on disk come from different typeset runs,
  instead of landing on the wrong line. Compile results carry a `compileId`
  that the lookup sends back.
- ZIP import reads ZIP64 archives (64-bit sizes and offsets, the ZIP64
  end-of-central-directory record), so exports from tools that write ZIP64
  headers no longer fail as "not a zip file" or import partially. An entry
  compressed with anything but store or deflate (bzip2, LZMA, zstd, ...) or a
  password-protected entry (ZipCrypto or AES) is now refused with a message
  that names the entry and the method, instead of being skipped silently or
  imported as garbage. Entry names without the UTF-8 flag are decoded as UTF-8
  when valid, otherwise from the Info-ZIP unicode path field, cp437 or Latin-1,
  so Windows and 7-Zip archives keep their accented file names.
- Every failed ZIP import writes one info-level log line (`ZIP import failed`)
  with the reason, the archive size and its entry count, never file contents,
  so a hosted instance can be debugged without asking the user for the file.
  The server now logs at `info` by default (per-request access lines stay off);
  `LOG_LEVEL=warn` restores the previous quiet.

- A SyncTeX jump from the PDF is refused (409, with a toast) when the preview
  on screen and the SyncTeX file on disk come from different typeset runs,
  instead of landing on the wrong line. Compile results carry a `compileId`
  that the lookup sends back.

- Importing a ZIP larger than about 24 MB no longer fails with a bare
  "Payload Too Large": the import route now accepts the 60 MB the dialog
  promises (the ZIP travels base64-encoded inside JSON, so the global 32 MB
  body limit cut it off early), and a ZIP over the limit says so with both
  numbers ("ZIP is 65 MB; the limit is 60 MB"). The import dialog's own
  pre-flight toast states both numbers too, and a 413 from a proxy in front of
  the app is reported as "ZIP too large for this server" with the size rather
  than as a generic import failure. Self-hosters running their own nginx:
  raise `client_max_body_size` to 81m as `deploy/nginx.conf` now does
  (`deploy/README.md` said 32m was the load-bearing value; it names 81m now).
- A ZIP whose entry names escape the project (`../x`, absolute paths, drive
  letters) is rejected as a whole before anything is created, and any failure
  after the project exists removes it again, so a bad import no longer leaves
  a half-imported project in the list. Names with dots inside (`data..csv`)
  and Windows-style backslash paths import correctly instead of being dropped
  or written under a literal backslash name.
- Root-file detection on import finds the manuscript instead of the largest
  file: it looks past comment banners longer than 4 KB, prefers a file with
  `\begin{document}` over a class stub, prefers conventional names
  (`main`, `paper`, `manuscript`, `ms`, `article`, `thesis`) and the
  shallowest path, and among equals takes the smaller file rather than a
  bundled template. Without any `\documentclass` it names a `.tex` that is
  actually in the archive instead of a non-existent `main.tex`.
- Setting the typeset engine to anything the compiler cannot run is refused
  with a 400 naming the valid engines (`pdf`, `xelatex`, `lualatex`); it used
  to be stored and then silently typeset with pdflatex. The engine is now
  visible and switchable in the app: a picker in the preview toolbar and
  "Typeset with pdfLaTeX / XeLaTeX / LuaLaTeX" in the command palette, which
  re-typeset straight away when a PDF is on screen (before, the only way to
  change it was the API).
- Forward SyncTeX (editor to PDF) works when the root file lives in a
  subdirectory: the compiler now hands `synctex` the file name relative to
  the compile directory, the way the `.synctex.gz` records it, mirroring the
  inverse direction. In the app the jump is now discoverable and honest: a
  "Jump to PDF" button in the editor header with the shortcut, ⌘J / Ctrl+J
  works from anywhere in the editor page (it used to work only while the code
  editor had focus), and a jump that cannot land says why ("No PDF location
  for this line — typeset first" / "Jump unavailable for this file") instead
  of doing nothing.
- A failed typeset no longer presents the previous PDF as a fresh result. The
  compile result keeps the last successful `pdfUrl` unchanged (the preview
  keeps showing what it showed) and reports `pdfStale: true`, so inverse
  SyncTeX jumps and the preview can say the PDF is from the last successful
  typeset instead of quietly landing lines off. The preview pane shows a
  "Preview is from the last successful typeset" ribbon while the last run
  failed, a double-click on that stale preview says the jump may be off
  before attempting it, and a double-click with no source location says so
  instead of doing nothing. The result also carries the `synctex` path
  again. Deleting a branch (or the project) forgets its remembered PDF, so a
  branch recreated under the same name cannot be handed a URL to a file that
  went with the old worktree; and switching branches empties the preview, so
  a failed first typeset on the new branch no longer labels the previous
  branch's pages as its "last successful typeset". ⌘J / Ctrl+J is left alone
  while typing in a comment, dialog, or palette field.
- The demo box's nightly wipe no longer destroys Caddy's certificate store. It
  used `docker compose down -v`, so every wipe re-issued a certificate for the
  same hostname; on the fifth day in a rolling week Let's Encrypt refuses, and
  the demo answers no TLS handshake at all until the window rolls over. The
  wipe now drops the data volumes by name and leaves `aldine_caddy-data` alone.

- Renaming the typeset root keeps it the root (the setting follows the new
  name; deleting the root already re-derived it). Renaming a missing file now
  returns 404 instead of 500, and a rename conflict from the command palette
  shows the same toast as the file tree instead of failing silently.
- Capacity rejections ("too many typesets in flight") retry automatically
  with backoff instead of rendering as a failed document, and the preview's
  "fix the errors" message only appears when there are errors to fix.
- Auto-typeset now belongs to the author: it no longer fires on every
  collaborator for every remote edit (each open tab used to recompile the
  same PDF and starve the compile gate), and the on-open typeset respects
  the auto-typeset toggle.
- The errors panel lists errors before warnings (a failing biblatex run
  buried the one actionable error behind 100+ citation warnings and a 50-row
  cap), shows the file next to the line number, and no longer offers a jump
  on warnings that carry no file (they landed at a meaningless line in the
  root file). Truncation is labeled instead of silent.
- The typeset badge reports the time you actually waited, not the compiler's
  internal duration ("Typeset in 0.1s" after a 15-second wait).
- Inverse SyncTeX prefers an exact project-path match before suffix
  matching — with the template's stub `main.tex` present, jumps meant for a
  nested `paper/main.tex` opened the stub instead.
- Accepting a `\cite`/`\ref` autocompletion places the cursor after the
  closing brace, so continued typing no longer lands inside the citation key
  (which compiled without error and shipped silently).
- Visual mode: the bullet-list button emitted `\item` before
  `\begin{itemize}`; the heading dropdown on a commented line produced an
  unterminated argument (both broke the compile — headings now keep trailing
  comments outside the braces); table "+ row" inserted below `\bottomrule`
  and "+ col" broke `@{}`-style column specs (row edits without the spec
  edit); pasted hyperlinks emitted hyperref-only `\href` (now `\url`, which
  compiles under far more preambles); cite chips mislabeled corporate
  authors and compound surnames ("{Growth Market Reports}" showed as
  "Reports 2024") — the bib API now computes the display surname before
  brace-stripping.
- Keyboard shortcut labels match the platform (Ctrl on Windows/Linux instead
  of a hardcoded ⌘) everywhere they are shown.
- Contrast fixes in both themes: light-theme tertiary text, code comments,
  and ok/warn status text now clear WCAG AA (comments in a LaTeX editor are
  content, not decoration); dark-theme filled surfaces (selected palette
  row, menu hover, primary button) use a fill that carries white text at
  4.5:1.

- The word count now covers the whole document (the root file plus everything
  it `\input`s/`\include`s), keeping the open file's share live while typing.
  It used to count only the open file, which for a multi-file project meant
  the root's preamble — a few hundred words for a ten-thousand-word paper.
  A file outside the include graph still shows its own count (the tooltip
  says which one you're looking at).
- Compile errors now link to the right file in projects whose root file lives
  in a subdirectory: error paths were reported relative to the compile dir, so
  clicking an error in the panel opened the root file at the chapter's line
  number (and the AI fix prompt named files inconsistently). Same root cause
  as the SyncTeX fix below.
- Figure previews in the visual editor now resolve `\includegraphics` paths
  against the root file's directory (with a project-root fallback), instead of
  silently showing nothing in nested-root projects.
- Zotero import and cite-from-search now create their `.bib` next to the root
  file — where `\addbibresource`/`\bibliography` actually look — instead of at
  the project root, where a nested-root document never reads it.
- Double-clicking the PDF now jumps to the right file in multi-file projects.
  SyncTeX reports inputs as the compile dir plus the path TeX opened
  (`…/paper/./chapters/ch1.tex`); the un-normalized `/./` defeated the editor's
  suffix match whenever the root file lived in a subdirectory, so the jump
  landed on the chapter's line number in the still-open root file. The compiler
  now returns clean project-relative paths and the editor tolerates the old
  form.
- The production `.env` example in the README no longer produces broken values.
  Lines like `AUTH_ENABLED=1    multi-user login` set the variable to the whole
  string, which fails the strict `=== '1'` check, so auth stayed off on an
  instance the operator believed was locked down.
- The deploy runbook credited the prod overlay with binding the app to
  `127.0.0.1`; it does not (compose merges port lists, so an overlay cannot
  change a published port by omission). `ALDINE_APP_BIND` does it, and the
  Traefik recipe's "skip the host port entirely" was impossible for the same
  reason.
- Documentation that the code did not back: the AI provider precedence was
  printed backwards (it is OpenRouter, then OpenAI, then Anthropic), plugins
  were said to extend "commands" when the API offers sidebar panels and editor
  insertion, `/api/health` returns a `name` field too, "clone a project and keep
  using VS Code" described a git endpoint that does not exist (the route is
  publish-to-GitHub, then Pull), and the status badge claimed the Playwright
  suite gates CI when CI runs typecheck, build, and the integration suites.
- Multi-node guidance now matches `docs/SCALING.md`: Postgres plus Redis is the
  prerequisite for more than one app node, not permission to run one. Cookie
  stickiness is no longer suggested, since it lets two collaborators on the same
  project land on different nodes and dual-seed the document.
- The contributor setup pointed the compiler at `./.data` while the Playwright
  suites run against `.data-e2e`, which fails every compile test against a
  compiler whose `/health` is green. Both READMEs now say which directory.
- Package manifests said `0.1.0` two releases after v0.3.0, and the release
  procedure neither bumped them nor mentioned that the workflow publishes a
  release immediately rather than drafting one. `CHANGELOG` also had no link
  definitions for 0.2.0 and 0.3.0.
- `docs/` carried two competing user-story inventories, one committed truncated
  mid-sentence. One remains, linked from CONTRIBUTING, with each domain naming
  the suite that automates it and the delete story describing the 30-day trash
  the app actually implements.
- The AWS runbook said the images build for amd64 (they are arm64, to match the
  Graviton task), never mentioned the rollback workflow that 0.3.0 added, and
  linked to a heading anchor that does not exist. Its helper scripts fell back
  to a different region than Terraform's default, which surfaces as `docker
  push` failing against a registry that was never created. The demo runbook
  described resizing a server type that is no longer the default.
- The landing page announced "Typeset in 0.4s" a paragraph above "about two
  seconds"; the README says ~2s, so the page does now too.

### Security
- The main document's name could carry latexmk options. A root file such as
  `-pdflatex=<command>` landed bare on the compiler's command line, and
  latexmk ran the command; with auth off, or as any project member with it
  on, that was command execution inside the compiler container, which mounts
  every project. The compiler and the settings route now refuse a path
  segment starting with `-`, and the compiler passes the root file as
  `./<name>` so it can never be read as an option. Reported by the September
  regression review; present since the compiler was written.
- A SyncTeX lookup could name another project's directory in its body and
  read that project's SyncTeX records (file names and line numbers). Only the
  lookup fields cross to the compiler now.
- The minimal `docker-compose.yml` carries the compiler sandbox again: an
  `internal: true` network with no route to the internet, `cap_drop: [ALL]`,
  `no-new-privileges`, and memory/PID bounds. The 0.3.0 split had left all of it
  in `docker-compose.full.yml` while SECURITY.md and the README went on
  promising it, so quick-start instances were compiling untrusted LaTeX in a
  container with full egress and every capability. The README quick start is the
  same file, verbatim, including the `name: aldine` line that fixes the volume
  names.

- The minimal `docker-compose.yml` carries the compiler sandbox again: an
  `internal: true` network with no route to the internet, `cap_drop: [ALL]`,
  `no-new-privileges`, and memory/PID bounds. The 0.3.0 split had left all of it
  in `docker-compose.full.yml` while SECURITY.md and the README went on
  promising it, so quick-start instances were compiling untrusted LaTeX in a
  container with full egress and every capability. The README quick start is the
  same file, verbatim, including the `name: aldine` line that fixes the volume
  names.

- Accepting a review suggestion now applies to the live collaborative
  document on the server. The old client-side path read the disk copy,
  string-replaced, and wrote the whole file back — silently destroying every
  collaborator's not-yet-autosaved edits, and failing with a misleading
  "commented text has changed" toast whenever the target text was younger
  than the autosave debounce.
- Renaming a file flushes pending collaborative edits to disk first. The
  rename endpoint evicted the live document before moving the file, so
  keystrokes from the last few seconds were silently lost.

## [0.3.0] — 2026-08-03

### Added
- **Claim for legacy projects** — on servers that enabled accounts after
  projects already existed, those ownerless projects now show a Claim button
  (first claim wins, resets sharing to private and ends other users' access).
  Previously every signed-in user was treated as their owner.
- **Rollback workflow for the AWS deploy** — deploys register SHA-pinned task
  definitions; `rollback-aws.yml` restores any previous revision. Which commit
  runs in production is now always answerable.
- **Share from the editor** — the toolbar gains a Share button (owner-only,
  multi-user mode) opening the same dialog as the home-screen card. The dialog
  now shows the share URL with a Copy link button when link mode is on.

### Changed
- The repo-root `docker-compose.yml` is now the minimal prebuilt-image setup
  (identical to the README quick start). The previous full configuration —
  build-from-source, every option documented, TLS/Postgres/Redis profiles,
  hardening — moved to `docker-compose.full.yml`. Both share the same project
  name and volumes, so switching between them keeps your data.
- A share link now grants the document, not the project. Opening one lets you
  read and edit; renaming the project, syncing it to the owner's GitHub repo,
  and searching or unlinking their Zotero library are for the owner and
  invited collaborators.

### Fixed
- The PDF preview renders only pages near the viewport instead of rasterizing
  the whole document up front — long papers no longer hold hundreds of MB of
  bitmaps (or gigabytes when zoomed), the first page appears without waiting
  for the last, and zoom clicks debounce into one re-render.
- `\cite`/`\ref` autocomplete no longer re-reads and re-parses every .bib/.tex
  file in the project on each keystroke — the server caches the indexes per
  branch and invalidates on any content change.
- With `REDIS_URL` set (multi-node), revoking access or deleting a project now
  ends live collaboration sessions on every node, not just the one that
  handled the request. Deleting also closes local sessions (it previously
  closed none).
- Link-shared projects no longer appear in every signed-in user's project
  list. "Anyone with the link" now means exactly that: the project opens via
  its URL but is listed only for the owner and invited collaborators.
- The collaborator list is no longer disclosed to everyone who can open a
  project — only the owner sees the email addresses they invited.
- Revoking access now ends live editing sessions. Previously the check ran
  only when a collaboration socket connected, so someone already in the
  document kept editing (and their edits kept being committed) after being
  removed.
- Buttons the server refuses are no longer offered: Delete on projects shared
  with you, and Publish/sync to GitHub when you are not the owner. A failed
  delete or rename now reports the error instead of silently doing nothing.
- Invalid collaborator addresses are rejected in the dialog instead of being
  silently dropped after a "Sharing updated" confirmation; semicolon- and
  newline-separated lists are accepted.
- Typing in a dialog is no longer interrupted when the editor re-renders
  underneath it (an auto-typeset tick or a collaborator's cursor moving would
  pull focus back to the first control).

## [0.2.0] — 2026-07-23

### Added
- **Visual editing mode (experimental)** — LaTeX renders as formatted text
  while the source stays the single source of truth. **Byte-stable by
  construction**: rendering never rewrites source you didn't deliberately edit
  (proven by an e2e test) — unlike Overleaf's visual editor. Includes:
  - Styled headings, bold/italic/underline, real itemize/enumerate lists.
  - **KaTeX math with click-to-edit** in a MathLive WYSIWYG popover; edits
    write back precise source.
  - **Editable tables** — `tabular` renders as a grid you edit in place
    (cell edit, add row/column).
  - **Inline tracked changes** — review suggestions show as strikethrough +
    proposed text with accept/dismiss.
  - **Paste rich text → LaTeX** — HTML from Word/Docs/web converts on paste.
  - Figure chips render the image; cite chips show author-year from the `.bib`;
    a Contents dropdown lists and jumps to headings.
  - Cursor-reveal shows raw source for the construct under any caret — including
    a remote collaborator's, so it stays collab-correct.
  Enable via "experimental Visual editor" in the command palette (⌘K), then the
  Source|Visual toggle. Off by default. Mod-B/Mod-I work in both modes.
- `ALDINE_TEXLIVE_SCHEME=full` build option: compiler image with **all of
  CTAN** preinstalled (scheme-full, ~9 GB on disk) instead of the curated medium set.
  Missing-package compile errors now name the package and point at the option.
- **Publish to GitHub** — locally-created projects can now be pushed to a
  fresh GitHub repo (`POST /api/projects/:id/github/link`; private by
  default), after which the regular sync (auto-push, pull, PRs) takes over.
  Previously only imported repos could sync. The editor shows a Publish
  button for unlinked projects and a one-time hint that unpublished work
  lives on a single server.
- **Trash instead of hard delete** — deleting a project moves it to a trash
  restorable for 30 days (`ALDINE_TRASH_DAYS`); a Trash view on the home
  page offers Restore and Delete forever. A boot + daily sweep purges
  expired entries. `DELETE …?permanent=1` bypasses the trash.
- Sample **nginx config** (`deploy/nginx.conf`) and a bring-your-own-proxy
  deployment path (nginx/Traefik first, bundled Caddy optional); the AWS
  deployment now enables **daily EFS backups** (AWS Backup, 35-day retention).

### Changed
- Relicensed from MIT to AGPL-3.0 (pre-launch, sole-author): self-hosting is
  unaffected; hosted derivatives must share their modifications. Plugins are
  separate works and may use any license.

### Fixed
- Documents no longer duplicate when a collaborator reconnects after a server
  restart/deploy (Yjs docs now reload from a binary snapshot, preserving
  operation identity, instead of reseeding from text).
- Creating or renaming a file onto an existing name no longer destroys it.
- DOI/arXiv citation import escapes `&` and other specials so the imported
  `.bib` always compiles.
- A stale biblatex `.aux` no longer breaks later compiles after the package set
  changes (the compiler cleans aux and rebuilds).
- Review-comment anchors track their text after edits above them, across reload.
- Deleting the typeset root re-points it at another `.tex`.
- Modals are proper dialogs (focus trap, Escape); editor is usable on small
  screens; assorted validation, error-state, and a11y fixes.

## [0.1.0] — 2026-07-19

First public release. Everything below is new.

### Editor & compile
- CodeMirror 6 LaTeX editor with auto-typeset on idle, live word count,
  command palette (⌘K), light/dark themes.
- TeX Live + latexmk compile service with persistent incremental builds
  (~2 s warm recompiles), sandboxed: no network egress, dropped capabilities,
  CPU/memory/PID limits, restricted shell-escape, compile timeouts.
- Error panel with plain-English hints, line numbers, click-to-jump, raw log.
- SyncTeX both ways: double-click the PDF to jump to source, ⌘J to jump the
  PDF to the cursor.
- Drag-drop figure upload, PDF zoom.

### Collaboration & versioning
- Real-time collaboration via Yjs CRDTs (embedded Hocuspocus): multi-cursor,
  live presence, conflict-free merges, unlimited collaborators.
- Every project is a real git repository; branches are git worktrees and are
  editable concurrently. Auto-checkpoints while writing, named checkpoints,
  history view with diffs, one-click revert.
- Review mode: anchored threaded comments on text selections, optional
  suggested replacements the author accepts with one click.

### Integrations
- GitHub sync: import a repo as a project, push/pull with ahead/behind
  indicators, conflict resolution, opt-in auto-sync, branch switching, open a
  PR from the editor. OAuth or personal access token.
- Zotero: link a library or a single collection, version-aware `.bib` refresh,
  citation search panel, `\cite{` autocomplete.
- Cite by DOI / arXiv identifier — BibTeX appended, `\cite` inserted.
- AI error fix (optional, BYO key via OpenRouter or Anthropic): plain-English
  diagnosis of failed typesets with one-click fixes. Key stays server-side.
- Plugin system: manifest + ES-module plugins extend sidebar, editor, and
  commands. Zotero, references, and AI-fix ship as plugins.

### Self-hosting & operations
- Two-container `docker compose up` deploy; flat-file storage by default,
  zero external services required.
- Optional multi-user auth (`AUTH_ENABLED=1`): per-project ownership and
  sharing, Google & GitHub SSO, email/password (scrypt, revocable HTTP-only
  cookie sessions), SSO-only mode, password reset via SES/SMTP.
- Scale-out path: Postgres (`DATABASE_URL`) + Redis (`REDIS_URL`) for
  multi-node; see docs/SCALING.md.
- TLS profile (Caddy auto-certificates), backup/restore scripts + systemd
  timer, Terraform for a full serverless-ish AWS deployment (deploy/aws).
- Templates: article, IAC conference paper, beamer, report/thesis.

[Unreleased]: https://github.com/trahloff/Aldine/compare/v0.8.0...HEAD
[0.8.0]: https://github.com/trahloff/Aldine/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/trahloff/Aldine/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/trahloff/Aldine/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/trahloff/Aldine/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/trahloff/Aldine/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/trahloff/Aldine/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/trahloff/Aldine/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/trahloff/Aldine/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/trahloff/Aldine/releases/tag/v0.1.0
