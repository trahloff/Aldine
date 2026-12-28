import type { Applied, Comment } from './db/types.js';
import { anchorAt, commentText, type CommentText } from './collab.js';
import { CONTEXT, type Anchor, type CharId, type Place } from './anchors.js';
import { MAX_COMMENT_TEXT, MAX_QUOTE, capped, isText } from './comments.js';

/** Where a listed comment's text is now (`line` counts from 1), or why no place can be named; neither for one that is on no passage or was not searched for. */
export type Placed = Comment & ({ at: { from: number; to: number; line: number }; guess?: true; changed?: true } | { lost: 'gone' | 'unclear' } | { at?: undefined; lost?: undefined });

/** Longest stretch of placing comments before the server's other work gets a turn. */
const SLICE_MS = 20;

/** `fn` for each comment, with its file on its own branch and that file's line numbers read once. */
export async function eachInFile<T>(projectId: string, list: Comment[], fn: (c: Comment, file: CommentText | null, line: (offset: number) => number) => T): Promise<T[]> {
  const files = new Map<string, { file: CommentText | null; line: (offset: number) => number }>();
  const out: T[] = [];
  let since = performance.now();
  for (const c of list) {
    if (performance.now() - since > SLICE_MS) {
      await new Promise((r) => setImmediate(r));
      for (const [path, { file }] of files) if (file?.live) files.delete(path);
      since = performance.now();
    }
    const key = `${c.branch}::${c.file}`;
    let at = files.get(key);
    if (!at) {
      const file = commentText(projectId, c.branch, c.file);
      files.set(key, at = { file, line: lineIn(file?.text ?? '') });
    }
    out.push(fn(c, at.file, at.line));
  }
  return out;
}

/** Matches past which a resolved comment is not told apart from them: each costs a comparison, for a thread nothing waits on. */
const MAX_MATCHES = 200;
const repeated = (text: string, quote: string) => {
  let i = -1;
  for (let n = 0; n <= MAX_MATCHES; n++) if ((i = text.indexOf(quote, i + 1)) === -1) return false;
  return true;
};

/** Where a comment's text is; a file that is not there has none of it. */
export const placeOf = (c: Comment, file: CommentText | null): Place => {
  if (!file) return { lost: 'gone' };
  const seen = c.resolved ? file.glance(c.anchor) : null;
  return seen ?? (c.resolved && repeated(file.text, c.anchor.quote) ? { lost: 'unclear' } : file.place(c.anchor));
};

/** The same for a list that is read often. A resolved comment is not searched for, as nothing
 *  waits on it and a file collects them: null when only a search would tell. */
export const shownAt = (c: Comment, file: CommentText | null): Place | null =>
  (c.resolved && file ? file.glance(c.anchor) : placeOf(c, file));

/** A thread attached to other words that were since changed into the ones it was made on: it is on those again. */
export function onItsWords(c: Comment, file: CommentText | null): Comment {
  if (c.madeOn === undefined || c.resolved || !file) return c;
  const at = file.place(c.anchor);
  if ('lost' in at || !at.changed) return c;
  const quote = file.text.slice(at.from, at.to);
  if (!isText(quote, c.madeOn, c.madeOnHash)) return c;
  const { madeOn: _, madeOnHash: __, ...rest } = c;
  // not the hash of the file's text: it vouches for the old offsets
  const { textHash: ___, quoteHash: ____, ...anchor } = c.anchor;
  return { ...rest, anchor: capped({ ...anchor, from: at.from, to: at.to, quote }) };
}

/** `list` with the place of each comment, by the one rule (anchors.ts). */
export const withPlaces = (projectId: string, list: Comment[]): Promise<Placed[]> =>
  eachInFile(projectId, list, (stored, file, line): Placed => {
    const c = onItsWords(stored, file);
    if (c.decision?.project) return c; // on no passage, so none is lost
    const at = shownAt(c, file);
    if (!at) return c;
    return 'lost' in at ? { ...c, lost: at.lost } : { ...c, at: { from: at.from, to: at.to, line: line(at.from) }, ...(at.guess ? { guess: true } : {}), ...(at.changed ? { changed: true } : {}) };
  });

/** The line (from 1) of an offset in `text`. */
export function lineIn(text: string): (offset: number) => number {
  let breaks: number[] | null = null;
  return (offset) => {
    if (!breaks) { breaks = []; for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) breaks.push(i); }
    let lo = 0, hi = breaks.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (breaks[m] < offset) lo = m + 1; else hi = m; }
    return lo + 1;
  };
}

/** Whether Accept may change the text at `at`: it is the commented text, all of it. */
export const isCertain = (at: Place): at is { from: number; to: number; partial?: undefined; guess?: undefined; changed?: undefined } => !('lost' in at) && !at.partial && !at.guess && !at.changed;

export const ALREADY_RESOLVED = 'This suggestion was already applied, or its thread was resolved. Nothing was changed; reopen the thread to apply it.';

/** Why the suggestion of a thread that was attached to other words is not applied to them, or a tracked change not undone there. */
export const madeForOtherWords = (tracked = false): string => (tracked
  ? 'This change was made in other words than the ones it is attached to now, so nothing was undone.'
  : 'This suggestion was written for other words than the ones its comment is attached to now, so nothing was applied.');

/** The same in one word, for a client. */
export const whyNot = (at: Place): 'gone' | 'unclear' | 'long' | 'old' => ('lost' in at ? at.lost : at.changed ? 'gone' : at.partial ? 'long' : 'old');

export const ALREADY_UNDONE = 'This change was already undone. Nothing was changed.';

/** Why a suggestion was not applied, or a tracked change not undone, for people and assistants. */
export function notApplied(at: Place, tracked = false): string {
  if (tracked) {
    return whyNot(at) === 'gone' ? 'The text of this change was edited or deleted since, so nothing was undone.'
      : 'It cannot be told for certain where the text of this change is now, so nothing was undone.';
  }
  if (!('lost' in at)) {
    if (at.changed) return 'The commented text was changed since the suggestion was made, so nothing was applied.';
    return at.partial ? `The commented text is longer than ${MAX_QUOTE.toLocaleString('en-US')} characters and only its start was kept, so nothing was applied.`
      : 'This suggestion is from an older version of Aldine, and the text has moved since. It cannot be told for certain which words it was made on, so nothing was applied.';
  }
  return at.lost === 'gone'
    ? 'The commented text was changed or deleted since the suggestion was made, so nothing was applied.'
    : 'The commented text now fits more than one place in the file, so nothing was applied.';
}

const charId = (v: unknown): CharId | undefined => {
  const { client, clock } = (v ?? {}) as Partial<CharId>;
  return Number.isSafeInteger(client) && Number.isSafeInteger(clock) && client! >= 0 && clock! >= 0 ? { client: client!, clock: clock! } : undefined;
};
const context = (v: unknown): v is string => typeof v === 'string' && v.length <= CONTEXT;

/**
 * The anchor to store for one a client sent: the place it names in the
 * server's own text, with everything that finds it again read here. A client
 * says where its text is, never what counts as the text: what a thread
 * quotes is what Accept replaces. The editor sends its ids and context, as
 * its text may be ahead of or behind the server's; a script may send offsets
 * and a quote. Throws (409) when the quote has no one place here.
 */
export function anchorFrom(projectId: string, branch: string, file: string, sent: Partial<Anchor> & { from: number; to: number }): Anchor {
  const { from, to } = sent;
  const now = commentText(projectId, branch, file);
  const quote = typeof sent.quote === 'string' ? sent.quote.replace(/\r\n?/g, '\n') : now?.text.slice(from, to) ?? '';
  if (now && quote) {
    let at: Place = { lost: 'gone' };
    if (context(sent.before) && context(sent.after) && quote.length === to - from) {
      const start = charId(sent.start), end = charId(sent.end);
      const rows = sent.repeats;
      at = now.place({
        from, to, quote, before: sent.before, after: sent.after,
        ...(typeof sent.twin === 'number' && sent.twin >= 0 && sent.twin <= 1 ? { twin: sent.twin } : {}),
        ...(Array.isArray(rows) && rows.length === 2 && rows.every((n) => Number.isSafeInteger(n) && n >= 0) ? { repeats: [rows[0], rows[1]] as [number, number] } : {}),
        ...(sent.alone === true ? { alone: true as const } : {}),
        ...(typeof sent.textHash === 'string' ? { textHash: sent.textHash } : {}),
        ...(start && end ? { start, end } : {}),
      });
    } else if (now.text.startsWith(quote, from)) at = { from, to: from + quote.length };
    else at = now.place({ from, to: from + quote.length, quote });
    const anchor = 'lost' in at || at.changed ? null : anchorAt(projectId, branch, file, at.from, at.to);
    if (anchor) return anchor;
  }
  throw Object.assign(new Error('The selected text is not in the file as it is now. Select it again, then add the comment.'), { statusCode: 409 });
}

const letterAt = (s: string | undefined, end: 'first' | 'last') => (end === 'first' ? /^[\p{L}\p{N}]/u : /[\p{L}\p{N}]$/u).exec(s ?? '')?.[0];
/** Whether a letter or digit now touches text[from, to), what a suggestion put in, that did not then: taking the text out would leave half a word. */
export function touched(text: string, { from, to }: { from: number; to: number }, { anchor, gap }: Pick<Applied, 'anchor' | 'gap'>): boolean {
  const before = (anchor.before ?? '') + anchor.quote.slice(0, gap ?? 0), after = (gap === undefined ? '' : anchor.quote.slice(gap)) + (anchor.after ?? '');
  const left = letterAt(text.slice(Math.max(0, from - 2), from), 'last'), right = letterAt(text.slice(to, to + 2), 'first');
  return (!!left && left !== letterAt(before, 'last')) || (!!right && right !== letterAt(after, 'first'));
}

/** What finds `text`, just put in at `from` in place of `was`, for taking it back out; null when nothing would. */
export function appliedAt(projectId: string, branch: string, file: string, from: number, text: string, was: string): Omit<Applied, 'token' | 'by'> | null {
  if (was.length > MAX_COMMENT_TEXT) return null;
  if (text) {
    const anchor = anchorAt(projectId, branch, file, from, from + text.length);
    return anchor && { anchor: capped(anchor), was };
  }
  const left = Math.min(from, 1), right = Math.min((commentText(projectId, branch, file)?.text.length ?? 0) - from, 1);
  const anchor = anchorAt(projectId, branch, file, from - left, from + right);
  return anchor && { anchor, gap: left, was };
}
