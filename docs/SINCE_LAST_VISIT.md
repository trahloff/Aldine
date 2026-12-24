# What changed since you last looked

When you come back to a project that others changed, a line over the editor
says so: "3 changes by Ada and an assistant since Tuesday". **Show changes**
lists them file by file, with who, when and the changed words, and leads to
the place in the text. **Mark as seen** takes the line away. Assistants ask
the same question with the tool `changes_since`
([AGENT_API.md](AGENT_API.md)).

It is a view of the history, not a second one: the commits are History's, the
names are those of [TYPING_NAMES.md](TYPING_NAMES.md) and
[ASSISTANT_NAMES.md](ASSISTANT_NAMES.md), the differences use the same view.

## What counts

- **Others** are people, assistants (your own too: you did not type it) and
  commits pulled from the git host. A commit is yours when its author has one
  of your confirmed addresses, your commit email, or your name with the
  address Aldine makes from it.
- **A change** is a commit that changed a file. Autosaves of one sitting are
  one change, as in History. A merge counts through the commits it brought;
  if it took an older version of a file back, that is its author's change.
  A merge Aldine made holds no text of its own: it counts only for a file no
  other commit changed, and for a file it was made with conflicts in. An edit that was taken back is no change.
- **A file that differs is never left out** unless you alone changed it. If
  no commit says who did, it is listed as by "someone, perhaps you". A save
  without a name within an hour of a time you were here (your mark, or a
  commit of yours) can be your own: it does not bring the line up by itself.
- **New comments, replies and decisions** by others count beside the text,
  except what came before your own last answer in the same thread. An answer
  a program wrote with your access token does not count as yours there.
- **A decision** counts once: as an open question, or with its answer. A
  question closed without an answer counts as a comment.
- **Files Aldine writes itself** (the style files of a response letter and of
  the results, the Zotero export, `references.verified`,
  `submission.checked`) are last in the list and stay folded.
- **A Zotero sync** carries the name of who pressed it. One the page starts by
  itself names nobody.
- Your own edits alone, a first visit, and nothing new show no line.

## What "looked" means

Aldine keeps one mark per person, project and branch: a commit and a time.
Up to there you have seen everything. The mark moves only when

1. you press **Mark as seen**: to what the line or the dialog showed, not to
   what arrived after it. If the line changed less than two seconds before
   the press, it means what the line said until then; the rest comes up; or
2. the page asks and nothing at all is new since the mark; or
3. you review the assistant's edits, those commits are all that is new, and
   the review showed every one of them. Anything by a person, without a name
   or in a comment keeps the mark where it is; or
4. new comments and decisions are all that is new, and in one visit
   you opened the thread of each one in the Comments panel, from the list, from Home or by pressing
   it in the text. Scrolling past a card is not opening it, nor is a caret
   passing through its text, and replies folded away do not count. A reply
   that arrives later is new again.

There is one notice for one thing. When an assistant's session ends while the
line is up, the line takes its last edits in, and the notice "Assistant edited
2 files" does not come. When the line comes up over that notice, or you mark
its edits as seen, the notice goes.

The line comes up when you open the project, and when you return after at
least ten minutes without a key, click or movement in it. What others do
while you work is kept for then, and nothing says so in the meantime. A line
that is up stays, also after a reload, until you mark it as seen. A tab
opened for a second, or left in the background, never hides a change.

While you are at the page it asks when a commit lands and every five
minutes. The mark is on the server, so tabs and devices agree the next time
each is used. It never moves backwards. **Show what others changed since you
last looked** in the command palette opens the list at any time.

**When the commit is gone.** If the branch was deleted, its marks went with
it, and a new branch of that name is a first visit. If the history was
replaced (a reset, combined commits), the line says so; the files are
compared with what you saw, without names. If you replaced it yourself, by
combining commits, taking the host's version or switching the host's branch,
with nothing unseen, your mark moves along: to the new history, or to where
the two part, so that what the host brought is still news. If the commit is not in the
project at all, the line says that nothing can be compared. An assistant gets
the same answers in words.

## On Home

Each paper on Home says what is new in its comments: "2 new comments, 1 open
question". These are the counts of the line over the editor, on the branch the
paper opens on; changes to the text are not among them, for which Home has the
dot and "Ada edited yesterday". Pressing it opens the paper with the list,
comments first. Looking at Home marks nothing as seen. A paper you have not
opened since Aldine keeps the mark says nothing, and neither does a comment on
another branch.

The counts come with the project list. The server keeps who wrote what kind of
comment when, without the texts, in memory; with several servers, a comment
made through another one can take a minute to show.

## Storage and privacy

The mark is a row in the existing `project_visits` table (`visits.json`),
under the key `since:<branch>`, which no branch can be called. The schema
does not change, and an older version ignores the row. Nobody else can see
it: no route, tool, owner or administrator page returns it, and access tokens
are refused (in the project list they get no news). It is deleted with the account, the project or the branch, and
when your access ends (at once when someone removes it, within a day when a
share link expires).

## Without accounts

The line stays off, also on Home. Without accounts an autosave has no name, so Aldine could
not tell your changes from anyone else's. The notice about an assistant's
edits works as before, and so does `changes_since`, which starts from a
commit. Guests have no account and see no line either; neither does a
read-only showcase.

## Limits

- One autosave can hold several people's typing, and a file you changed too
  is shown with your edits in it. The dialog says so.
- Every save made for a signed-in person names them. The name is lost with a
  crash or a kill before the save: that one is by "someone, perhaps you".
- Names come from git. Someone who pushes under your address reads as you, and
  so does an account with exactly your name if neither of you set a commit
  email.
- After you change your name or commit email, your commits from before the
  change read as someone else's until you mark them as seen.
- An account called Claude, Assistant or Aldine signs as "Claude (person)".
  A commit by "Claude" counts as an assistant's only with the address or the
  trailers Aldine gives an assistant's commit; otherwise it is a person's.
- With "Commit by hand", edits nobody committed are not listed.
- Resolving a comment, or editing one, leaves no time and is not listed.
- One answer reads the newest 1,000 commits ("More than 900 changes") and 32 MB of their file lists, lists
  200 files and 50 comments, and does not compare files over 1 MB or files
  that are not text.
- Of many names it lists 20, and 5 for one file, and counts the rest.
- A commit of a deleted branch can still be read by whoever knows its id and
  can open the project, here as in History, until git removes it.
- `changes_since` returns at most 60 KB of patches, 8 KB for one file unless
  it is asked for alone, 50 changes and 200 files, and says what it cut.
