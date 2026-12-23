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
  one change, as in History. A merge counts through the commits it brought.
  An edit that was taken back is no change.
- **New comments, replies and decisions** by others count beside the text.
- Your own edits alone, a first visit, and nothing new show no line.

## What "looked" means

Aldine keeps one mark per person, project and branch: a commit and a time.
Up to there you have seen everything. The mark moves only when

1. you press **Mark as seen**: to what the line showed, not to what arrived
   after it;
2. the page finds nothing by others since the mark; or
3. you are at the page with nothing unseen, and something lands while you
   watch. At the page means: the tab is visible, its window has the focus,
   and you used it within the last two minutes.

So a tab opened for a second, or left in the background, never hides a
change, and a reload brings the line back. If changes arrive while you look
at another window for less than ten minutes, no line comes up in the middle
of your work; it comes up the next time you return. The mark is on the server, so
tabs and devices agree the next time each is used. It never moves backwards.

**When the commit is gone.** If the branch was deleted, its marks went with
it, and a new branch of that name is a first visit. If the history was
replaced (a reset, combined commits), the line says so; the files are
compared with what you saw, without names. If the commit is not in the
project at all, the line says that nothing can be compared. An assistant gets
the same answers in words.

## Storage and privacy

The mark is a row in the existing `project_visits` table (`visits.json`),
under the key `since:<branch>`, which no branch can be called. The schema
does not change, and an older version ignores the row. Nobody else can see
it: no route, tool, owner or administrator page returns it, and access tokens
are refused. It is deleted with the account, the project or the branch, and
when your access ends (at once when someone removes it, within a day when a
share link expires).

## Without accounts

The line stays off. Without accounts an autosave has no name, so Aldine could
not tell your changes from anyone else's. The notice about an assistant's
edits works as before, and so does `changes_since`, which starts from a
commit. Guests have no account and see no line either; neither does a
read-only showcase.

## Limits

- One autosave can hold several people's typing, and a file you changed too
  is shown with your edits in it. The dialog says so.
- A save whose names were lost in a crash is not reported: it may be yours.
- Names come from git. Someone who pushes under your address, or an account
  with exactly your name and no commit email, reads as you.
- After you change your name or commit email, your commits from before the
  change read as someone else's until you mark them as seen.
- With "Commit by hand", edits nobody committed are not listed.
- Resolving a comment, or editing one, leaves no time and is not listed.
- One answer reads the newest 1,000 commits ("More than 900 changes"), lists
  200 files and 50 comments, and does not compare files over 1 MB or files
  that are not text.
- `changes_since` returns at most 60 KB of patches, 8 KB for one file unless
  it is asked for alone, 50 changes and 200 files, and says what it cut.
