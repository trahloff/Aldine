import type { SinceFile, SinceVisit } from '../api';
import type { PatchLine } from './patch';
import { clockTime, shortDate } from './dates';
import { peopleSummary } from './history';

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

/** "Ada", "Ada and an assistant", "Ada, Ben and 2 assistants": an assistant's
 *  own name and whom it worked for are in the dialog. */
export function sinceWho(s: SinceVisit): string {
  const known = new Set(s.assistants);
  const people = [...s.people];
  for (const c of s.comments) {
    if (/ \(for .+\)$/.test(c.author) || c.author === 'Assistant') known.add(c.author);
    else if (!people.includes(c.author)) people.push(c.author);
  }
  const bots = known.size === 1 ? 'an assistant' : known.size ? `${known.size} assistants` : '';
  if (!bots) return peopleSummary(people);
  return people.length > 2 ? `${people.slice(0, 2).join(', ')}, ${n(people.length - 2, 'other')} and ${bots}` : listed([...people, bots]);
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
/** The mark is written at least this often while someone watches. */
const REFRESH_MS = 5 * 60_000;

interface WatchDeps {
  ask(): Promise<SinceVisit>;
  mark(seen: { head: string; asOf: string } | null): Promise<unknown>;
  /** What to show now; null takes the line away. */
  show(s: SinceVisit | null): void;
  now?(): number;
}

/**
 * Decides when the person's mark may move without them saying so. Only two
 * things move it: an answer that has nothing by others in it, and changes
 * that land while the person is at the page (visible, focused, used within
 * WATCH_IDLE_MS) and had nothing unseen when they came. Anything unseen
 * stays until markSeen.
 */
export function createSinceWatch({ ask, mark, show, now = Date.now }: WatchDeps) {
  let here = false;
  let opened = false;
  /** Everything before this stretch at the page has been seen. */
  let clear = false;
  let shown: SinceVisit | null = null;
  /** News may come up at the next look: it was held back, or that look got no answer. */
  let owed = false;
  /** The last look has not been answered. */
  let unasked = false;
  let lastUse = 0;
  let leftAt = 0;
  let marked = 0;
  let landed = false;
  let seq = 0;
  let stopped = false;

  const write = (seen: { head: string; asOf: string } | null) => { marked = now(); landed = false; return mark(seen); };
  /** null: it could not be asked. undefined: a later look, or the end, took over. */
  const look = async (mayShow: boolean): Promise<SinceVisit | null | undefined> => {
    const mine = ++seq;
    clear = false;
    if (mayShow) owed = true;
    unasked = true;
    let s: SinceVisit;
    try { s = await ask(); } catch { return mine === seq ? null : undefined; }
    if (mine !== seq || stopped) return undefined;
    unasked = false;
    if (hasNews(s)) {
      if (owed || shown) { shown = s; show(s); }
      owed = true;
      return s;
    }
    owed = false;
    if (shown) { shown = null; show(null); }
    // left while it was asked: nothing is lost, and the time stays when they were last here
    if (here) { clear = true; void write({ head: s.head, asOf: s.asOf }).catch(() => {}); }
    return s;
  };
  const leave = (at: number, watching: boolean) => {
    if (!here) return;
    here = false;
    leftAt = at;
    if (watching && clear && landed) void write(null).catch(() => {});
    clear = false;
  };

  return {
    /** The page is visible and focused: at the start, on return, and with every use. Resolves the first look. */
    use(): Promise<SinceVisit | null | undefined> | void {
      const t = now();
      if (here && t - lastUse > WATCH_IDLE_MS) leave(lastUse, false);
      lastUse = t;
      if (here) return;
      here = true;
      const first = !opened;
      opened = true;
      return look(first || t - leftAt >= AWAY_MS);
    },
    away() { leave(now(), now() - lastUse <= WATCH_IDLE_MS); },
    /** A commit landed on the branch. */
    committed() { landed = true; },
    tick() {
      if (!here) return;
      const t = now();
      if (t - lastUse > WATCH_IDLE_MS) { leave(lastUse, false); return; }
      if (unasked) { void look(false); return; }
      if (clear && (landed || t - marked >= REFRESH_MS)) void write(null).catch(() => {});
    },
    /** The answer as it is now, for the dialog. */
    refresh: () => look(true),
    /** The person says so: what `s` showed is seen, what came after it is not. */
    async markSeen(s: SinceVisit) {
      await write({ head: s.head, asOf: s.asOf });
      if (stopped) return;
      shown = null;
      owed = false;
      show(null);
      await look(false);
    },
    stop() { stopped = true; seq++; },
  };
}
export type SinceWatch = ReturnType<typeof createSinceWatch>;
