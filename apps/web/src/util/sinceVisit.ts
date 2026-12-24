import type { SinceFile, SinceVisit } from '../api';
import type { PatchLine } from './patch';
import { clockTime, shortDate } from './dates';

/** Something by someone else to show. */
export const hasNews = (s: SinceVisit | null): boolean =>
  !!s && !s.first && (s.state !== 'ok' || s.count > 0 || s.commentCounts.comments + s.commentCounts.decisions > 0);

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

/** "3 changes and 1 comment" */
export function sinceCounts(s: SinceVisit): string {
  const { comments, decisions } = s.commentCounts;
  return listed([
    ...(s.count ? [`${s.capped ? 'More than ' : ''}${n(s.count, 'change')}`] : []),
    ...(comments ? [n(comments, 'comment')] : []),
    ...(decisions ? [n(decisions, 'decision')] : []),
  ]);
}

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
  return listed([...names, ...(f.more ? [n(f.more, 'other')] : [])]) || 'someone';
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

/** Without a key, click or scroll for this long nobody is taken to be watching. */
export const WATCH_IDLE_MS = 2 * 60_000;
/** Back after this long, the line comes up at once; before it, what is new
 *  waits for one more return, so a glance at another window brings no notice. */
export const AWAY_MS = 10 * 60_000;
/** Asked again at least this often while someone is at the page, so "since" is when they were last here. */
const REFRESH_MS = 5 * 60_000;
/** A line that changed this short a time ago may not have been read: a press on it means what it said before. */
export const UNREAD_MS = 2_000;

interface WatchDeps {
  ask(): Promise<SinceVisit>;
  mark(seen: { head: string; asOf: string }): Promise<unknown>;
  /** What to show now; null takes the line away. */
  show(s: SinceVisit | null): void;
  /** The file whose text is on screen, if any. */
  inView?(): string | null;
  now?(): number;
}

/**
 * Decides when the person's mark may move without them saying so. It moves
 * only to an answer of the server, and only when that answer has nothing by
 * others in it, or nothing but changes to the one file whose text was on
 * screen, with the person at the page (visible, focused, used within
 * WATCH_IDLE_MS), all the time since the last such answer. Being at the page
 * alone is not having seen it. Everything else is kept for the next return,
 * and stays until the person marks it.
 */
export function createSinceWatch({ ask, mark, show, inView = () => null, now = Date.now }: WatchDeps) {
  let here = false;
  let opened = false;
  /** Everything up to the last answer has been seen. */
  let clear = false;
  /** The one file on screen since then; null when it changed, or none was. */
  let view: string | null = null;
  /** No file was open yet at the last answer: the first to open takes the place. */
  let waiting = false;
  let shown: SinceVisit | null = null;
  /** What the line said before `shown`, and until when a press still means it. */
  let before: { s: SinceVisit; until: number } | null = null;
  /** News may come up at the next look: it was held back, or that look got no answer. */
  let owed = false;
  /** The last look has not been answered. */
  let unanswered = false;
  let lastUse = 0;
  let leftAt = 0;
  let asked = 0;
  let landed = false;
  let seq = 0;
  let stopped = false;

  const follow = () => {
    const f = inView();
    if (f === view) return;
    view = waiting ? f : null;
    waiting = false;
  };
  const put = (s: SinceVisit | null) => {
    before = s && shown ? { s: before && now() < before.until ? before.s : shown, until: now() + UNREAD_MS } : null;
    shown = s;
    show(s);
  };
  const watched = (s: SinceVisit) => here && view !== null && inView() === view && s.state === 'ok' && !s.capped
    && s.commentCounts.comments + s.commentCounts.decisions === 0
    && s.fileCount === s.files.length && s.files.every((f) => f.path === view && f.status === 'modified');
  const seenUpTo = (s: SinceVisit) => {
    clear = true;
    view = inView();
    waiting = view === null;
    void mark({ head: s.head, asOf: s.asOf }).catch(() => {});
  };
  /** null: it could not be asked. undefined: a later look, or the end, took over. */
  const look = async (mayShow: boolean, following = false): Promise<SinceVisit | null | undefined> => {
    const mine = ++seq;
    if (!following) clear = false;
    if (mayShow) owed = true;
    unanswered = true;
    landed = false;
    asked = now();
    let s: SinceVisit;
    try { s = await ask(); } catch { return mine === seq ? null : undefined; }
    if (mine !== seq || stopped) return undefined;
    unanswered = false;
    if (hasNews(s)) {
      if (following && clear && watched(s)) { seenUpTo(s); return s; }
      clear = false;
      if (shown || (owed && !following)) put(s);
      owed = true;
      return s;
    }
    owed = false;
    if (shown) put(null);
    // left while it was asked: nothing is lost, and the time stays when they were last here
    if (here) seenUpTo(s);
    return s;
  };
  const leave = (at: number) => {
    if (!here) return;
    here = false;
    leftAt = at;
    clear = false;
  };
  const markSeen = async (s: SinceVisit, rest: boolean) => {
    await mark({ head: s.head, asOf: s.asOf });
    if (stopped) return;
    put(null);
    owed = false;
    await look(rest);
  };

  return {
    /** The page is visible and focused: at the start, on return, and with every use. Resolves the first look. */
    use(): Promise<SinceVisit | null | undefined> | void {
      const t = now();
      if (here && t - lastUse > WATCH_IDLE_MS) leave(lastUse);
      lastUse = t;
      if (here) return;
      here = true;
      const first = !opened;
      opened = true;
      return look(first || t - leftAt >= AWAY_MS);
    },
    away() { leave(now()); },
    /** A commit landed on the branch. */
    committed() { landed = true; },
    /** Another file, or none, is on screen. */
    viewChanged: follow,
    tick() {
      if (!here) return;
      const t = now();
      if (t - lastUse > WATCH_IDLE_MS) { leave(lastUse); return; }
      if (unanswered) void look(false, clear);
      else if (clear && (landed || t - asked >= REFRESH_MS)) void look(false, true);
    },
    /** The answer as it is now, for the dialog. */
    refresh: () => look(true),
    /** The person says so: what `s` showed is seen, what came after it is not. */
    markSeen: (s: SinceVisit) => markSeen(s, false),
    /** The same from the line: what it said when it could be read. */
    async markLine(): Promise<SinceVisit | null> {
      if (!shown) return null;
      const older = before && now() < before.until ? before.s : null;
      const s = older ?? shown;
      await markSeen(s, !!older);
      return s;
    },
    stop() { stopped = true; seq++; },
  };
}
export type SinceWatch = ReturnType<typeof createSinceWatch>;
