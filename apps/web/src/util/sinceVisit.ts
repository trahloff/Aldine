import type { Comment, CommentCounts, SinceComment, SinceFile, SinceVisit } from '../api';
import type { PatchLine } from './patch';
import { clockTime, shortDate } from './dates';

/** Something by someone else to show. Saves that name nobody and may be the person's own are listed with it, and are none by themselves. */
export const hasNews = (s: SinceVisit | null): boolean =>
  !!s && !s.first && (s.state !== 'ok' || (s.count > 0 && !s.maybeYours) || s.commentCounts.comments + s.commentCounts.decisions > 0);

const weekday = new Intl.DateTimeFormat('en', { weekday: 'long' });

/** "10:42 AM" today, "yesterday", "Tuesday" within the last six days, else "Oct 3". */
export function sinceWhen(iso: string, now = Date.now()): string {
  const t = new Date(iso);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(new Date(now)) - midnight(t)) / 864e5);
  if (days <= 0) return clockTime(iso);
  if (days === 1) return 'yesterday';
  return days < 7 ? weekday.format(t) : shortDate(iso, now);
}

const n = (count: number, one: string) => `${count.toLocaleString('en-US')} ${one}${count === 1 ? '' : 's'}`;
const listed = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

const commentParts = ({ comments, decisions, open = 0 }: CommentCounts, fresh = ''): string[] => [
  ...(comments ? [n(comments, `${fresh}comment`)] : []),
  ...(decisions > open ? [n(decisions - open, `${fresh}decision`)] : []),
  ...(open ? [n(open, 'open question')] : []),
];

/** "3 changes, 1 comment and 1 open question" */
export function sinceCounts(s: SinceVisit): string {
  return listed([...(s.count ? [`${s.capped ? 'More than ' : ''}${n(s.count, 'change')}`] : []), ...commentParts(s.commentCounts)]);
}

/** A paper's line on Home: "2 new comments, 1 open question"; empty for nothing new. */
export const newsLine = (c: CommentCounts | null | undefined): string => (c ? commentParts(c, 'new ').join(', ') : '');

/** "Ada", "Ada and an assistant", "Ada, Ben and 2 assistants", "someone": an
 *  assistant's own name and whom it worked for are in the dialog. */
export function sinceWho(s: SinceVisit): string {
  const known = new Set(s.assistants);
  const people = [...s.people];
  for (const c of s.comments) {
    if (/ \(for .+\)$/.test(c.author) || c.author === 'Assistant') known.add(c.author);
    else if (!people.includes(c.author)) people.push(c.author);
  }
  const bots = known.size === 1 ? 'an assistant' : known.size ? `${known.size} assistants` : '';
  const shown = people.length + (s.more ?? 0) > 3 ? people.slice(0, 2) : people;
  const rest = people.length - shown.length + (s.more ?? 0);
  return listed([...shown, ...(rest ? [n(rest, 'other')] : []), ...(bots ? [bots] : []), ...(s.unnamed ? ['someone'] : [])]) || 'someone';
}

/** Who changed one file. */
export function fileWho(f: SinceFile): string {
  const names = [...f.people, ...f.assistants];
  return listed([...names, ...(f.more ? [n(f.more, 'other')] : []), ...(f.unnamed || !names.length ? ['someone, perhaps you'] : [])]);
}

/** The line over the editor. */
export function sinceLine(s: SinceVisit, branch: string, now = Date.now()): string {
  const when = s.since ? ` since ${sinceWhen(s.since, now)}` : '';
  if (s.state !== 'ok') return `The history of ${branch} was replaced${when}, so Aldine can’t tell who changed what`;
  const who = sinceWho(s);
  return `${sinceCounts(s)}${who ? ` by ${who}` : ''}${when}`;
}

export const FILE_STATUS: Record<SinceFile['status'], string> = { added: 'New file', modified: '', deleted: 'Deleted', renamed: 'Renamed' };

// ---------- from a change to its place in the text ----------

/** A line of the newer version, and what it says: it may have moved since. */
export interface ChangePlace { line: number; text: string | null }

/** Where the first change after the `@@` row at `i` is in the newer version. */
export function hunkPlace(rows: PatchLine[], i: number): ChangePlace | null {
  const m = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(rows[i].text);
  if (!m) return null;
  let line = Math.max(1, Number(m[1]));
  let removed = false;
  for (let k = i + 1; k < rows.length && rows[k].kind !== 'hunk' && rows[k].kind !== 'file'; k++) {
    const { kind, text } = rows[k];
    if (kind === 'del') { removed = true; continue; }
    if (kind === 'add' || removed) return { line, text: text.startsWith('\\') ? null : text.slice(1) };
    if (!text.startsWith('\\')) line++;
  }
  // a removal at the very end: the last line there is
  return { line: Math.max(1, removed ? line - 1 : line), text: null };
}

/** The line in `doc` nearest to `at.line` that still reads as it did, else that line number. */
export function placeInText(doc: string, at: ChangePlace): { line: number } {
  const lines = doc.split('\n');
  const want = at.text?.trim();
  const start = Math.min(at.line, lines.length);
  if (!want) return { line: start };
  for (let d = 0; d < lines.length; d++) {
    for (const l of d ? [start - d, start + d] : [start]) if (lines[l - 1]?.trim() === want) return { line: l };
  }
  return { line: start };
}

// ---------- when the person has looked ----------

/** The line comes up on opening the project, or on a return after this long without a key, click or movement here. */
export const AWAY_MS = 10 * 60_000;
/** Without a sign of the person for this long nothing is asked, so "since" stays the time they were last here. */
export const IDLE_MS = 2 * 60_000;
/** Asked again at least this often while someone is at the page. */
const REFRESH_MS = 5 * 60_000;
/** A line that changed this short a time ago may not have been read: a press on it means what it said before. */
export const UNREAD_MS = 2_000;

interface WatchDeps {
  ask(): Promise<SinceVisit>;
  mark(seen: { head: string; asOf: string }): Promise<unknown>;
  /** What to show now; null takes the line away. */
  show(s: SinceVisit | null): void;
  /** What a look found, whichever look it was: the news, or null for none and for one that failed. */
  answered?(s: SinceVisit | null): void;
  now?(): number;
}

/**
 * When the line comes up, and when the person's mark moves: only when they
 * say so, or with an answer of the server that has nothing in it. News that
 * arrives while they work moves nothing and says nothing: it is there on the
 * next opening or return.
 */
export function createSinceWatch({ ask, mark, show, answered, now = Date.now }: WatchDeps) {
  let shown: SinceVisit | null = null;
  /** What the line said before `shown`, and until when a press still means it. */
  let before: { s: SinceVisit; until: number } | null = null;
  let lastUse: number | null = null;
  let asked = 0;
  let landed = false;
  /** The last look has no answer yet; `show`: it may bring the line up. */
  let open: { show: boolean } | null = null;
  let seq = 0;
  let stopped = false;
  /** Where the mark was at the last answer: nothing said before it can be news. */
  let marked: string | null = null;
  /** What the person has read of the news, message by message. */
  const read = new Set<string>();
  const message = (x: SinceComment) => `${x.id} ${x.kind} ${x.at}`;

  const put = (s: SinceVisit | null) => {
    before = s && shown ? { s: before && now() < before.until ? before.s : shown, until: now() + UNREAD_MS } : null;
    shown = s;
    show(s);
  };
  /** null: it could not be asked. undefined: a later look, or the end, took over. */
  const look = async (mayShow: boolean): Promise<SinceVisit | null | undefined> => {
    const mine = ++seq;
    const may = mayShow || !!open?.show;
    open = { show: may };
    landed = false;
    asked = now();
    let s: SinceVisit;
    try { s = await ask(); } catch {
      if (mine !== seq) return undefined;
      answered?.(null);
      return null;
    }
    if (mine !== seq || stopped) return undefined;
    open = null;
    marked = s.since;
    if (hasNews(s)) { if (may) put(s); answered?.(s); return s; }
    if (shown) put(null);
    answered?.(null);
    if (!s.count) void mark({ head: s.head, asOf: s.asOf }).catch(() => {});
    return s;
  };
  const markSeen = async (s: SinceVisit) => {
    await mark({ head: s.head, asOf: s.asOf });
    marked = s.asOf;
    // An answer asked for before this knows the old mark. `open` stays: the next tick asks again.
    seq++;
    if (!stopped) { put(null); answered?.(null); }
  };

  return {
    /** The person is at the page: at the start, on return (`back`), and with every use. Resolves the first look. */
    use(back = false): Promise<SinceVisit | null | undefined> | void {
      const t = now();
      const away = lastUse === null || t - lastUse >= AWAY_MS;
      lastUse = t;
      // another tab or device may have marked what this line says
      if (away || back && shown) return look(away);
    },
    /** A commit landed on the branch. */
    committed() { landed = true; },
    tick() {
      const t = now();
      if (lastUse === null || t - lastUse > IDLE_MS) return;
      if (open || landed || t - asked >= REFRESH_MS) void look(false);
    },
    /** The answer as it is now, for the dialog. */
    refresh: () => look(true),
    /** The person says so: what `s` showed is seen, what came after it is not. */
    markSeen,
    /**
     * The person opened this thread and has it in front of them as it is
     * here. With every new comment read and nothing else new, all is seen.
     * Not asked again for a thread that is older than the mark. Goes on after
     * `stop`: leaving the page does not undo the reading. True when it did.
     */
    async readThread(c: Pick<Comment, 'id' | 'createdAt' | 'replies' | 'decision'>): Promise<boolean> {
      const shownAt = [c.createdAt, ...c.replies.map((r) => r.createdAt), ...(c.decision?.answer ? [c.decision.answer.at] : [])];
      if (marked !== null && shownAt.every((at) => Date.parse(at) <= Date.parse(marked!))) return false;
      let s: SinceVisit;
      try { s = await ask(); } catch { return false; }
      for (const x of s.comments) if (x.id === c.id && shownAt.includes(x.at)) read.add(message(x));
      const total = s.commentCounts.comments + s.commentCounts.decisions;
      if (s.first || s.state !== 'ok' || s.count || s.fileCount || !total || total > s.comments.length) return false;
      if (!s.comments.every((x) => read.has(message(x)))) return false;
      await markSeen(s);
      return true;
    },
    /** Whether the line is up. */
    up: () => !!shown,
    /** `count` marks what was read elsewhere; true when nothing is new after it. */
    async reviewed(count: () => Promise<boolean>): Promise<void> {
      if (!(await count())) return;
      seq++;
      if (stopped) return;
      if (shown) put(null);
      answered?.(null);
    },
    /** markSeen from the line: what it said when it could be read. */
    async markLine(): Promise<SinceVisit | null> {
      if (!shown) return null;
      const older = before && now() < before.until ? before.s : null;
      const s = older ?? shown;
      await markSeen(s);
      if (older) await look(true);
      return s;
    },
    stop() { stopped = true; seq++; },
  };
}
export type SinceWatch = ReturnType<typeof createSinceWatch>;
