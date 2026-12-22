import type { Comment } from './db/types.js';
import { anchorAt, commentText, type CommentText } from './collab.js';
import { CONTEXT, type Anchor, type CharId, type Place } from './anchors.js';
import { MAX_QUOTE } from './comments.js';

/** Where a listed comment's text is now (`line` counts from 1), or why no place can be named. */
export type Placed = Comment & ({ at: { from: number; to: number; line: number } } | { lost: 'gone' | 'unclear' });

/** `list` with the place of each comment, by the one rule (anchors.ts). */
export function withPlaces(projectId: string, branch: string, list: Comment[]): Placed[] {
  const files = new Map<string, CommentText | null>();
  return list.map((c) => {
    if (!files.has(c.file)) files.set(c.file, commentText(projectId, branch, c.file));
    const file = files.get(c.file);
    const at = file?.place(c.anchor) ?? { lost: 'gone' as const };
    if ('lost' in at) return { ...c, lost: at.lost };
    let line = 1;
    for (let i = file!.text.indexOf('\n'); i !== -1 && i < at.from; i = file!.text.indexOf('\n', i + 1)) line++;
    return { ...c, at: { from: at.from, to: at.to, line } };
  });
}

/** Why a suggestion was not applied, for people and assistants. */
export function notApplied(at: Exclude<Place, { from: number; partial?: undefined }>): string {
  if (!('lost' in at)) return `The commented text is longer than ${MAX_QUOTE.toLocaleString('en-US')} characters and only its start was kept, so nothing was applied.`;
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
 * The anchor to store for one a client sent. The editor sends all of it, as
 * its own copy of the text read when the text was selected. Anything else
 * (a script, a tab from before an update) sends offsets and perhaps a quote:
 * the rest is taken from the file, if the quote is there.
 */
export function anchorFrom(projectId: string, branch: string, file: string, sent: Partial<Anchor> & { from: number; to: number }): Anchor {
  const { from, to } = sent;
  const now = commentText(projectId, branch, file);
  const quote = typeof sent.quote === 'string' ? sent.quote.replace(/\r\n?/g, '\n') : now?.text.slice(from, to) ?? '';
  if (context(sent.before) && context(sent.after) && quote.length === to - from) {
    const start = charId(sent.start), end = charId(sent.end);
    const rows = sent.repeats;
    return {
      from, to, quote, before: sent.before, after: sent.after,
      ...(typeof sent.twin === 'number' && sent.twin >= 0 && sent.twin <= 1 ? { twin: sent.twin } : {}),
      ...(Array.isArray(rows) && rows.length === 2 && rows.every((n) => Number.isSafeInteger(n) && n >= 0) ? { repeats: [rows[0], rows[1]] as [number, number] } : {}),
      ...(typeof sent.textHash === 'string' && sent.textHash.length <= 40 ? { textHash: sent.textHash } : {}),
      ...(start && end ? { start, end } : {}),
    };
  }
  const bare = { from, to, quote };
  if (!now) return bare;
  if (now.text.slice(from, to) === quote) return anchorAt(projectId, branch, file, from, to) ?? bare;
  const at = now.place(bare);
  return 'lost' in at || at.partial ? bare : anchorAt(projectId, branch, file, at.from, at.to) ?? bare;
}
