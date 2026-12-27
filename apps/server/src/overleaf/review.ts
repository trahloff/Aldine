import crypto from 'node:crypto';
import { hashText, makeAnchor, type Anchor } from '../anchors.js';
import { MAX_COMMENT_TEXT, MAX_QUOTE } from '../comments.js';
import type { Comment, Reply } from '../db/types.js';
import type { BsonDoc } from './bson.js';
import { iso, str, type Room, type SourceDoc } from './source.js';

/**
 * Overleaf's comments and tracked changes as review threads.
 *
 * A tracked change is in Overleaf's text already when somebody inserted
 * something, and out of it when somebody deleted something; that text is what
 * Overleaf typesets, and the files here hold the same. A suggestion here is a
 * replacement that is not in the text yet. So the thread of a tracked change
 * offers the way back: Accept undoes the change, resolving the thread keeps it.
 */

export interface Person { id?: string; name: string }
/** Something with no place in a project here; it goes into the project's file of kept things. */
export interface Kept { what: string; why: string; file?: string; by?: string; at?: string | null; text?: string; data?: unknown }

export interface Review {
  threads: Comment[];
  kept: Kept[];
  counts: { comments: number; messages: number; resolved: number; unplaced: number; insertions: number; deletions: number };
}

const MAX_THREADS = 2000;
const MAX_REPLIES = 500;

export const threadId = (source: string, ...of: string[]) => crypto.createHash('sha256').update([source, ...of].join('\0')).digest('base64url').slice(0, 11);

const anchorOf = (text: string, from: number, to: number): Anchor => {
  const a = makeAnchor(text, from, to);
  return a.quote.length > MAX_QUOTE ? { ...a, quote: a.quote.slice(0, MAX_QUOTE), quoteHash: hashText(a.quote) } : a;
};
const clip = (s: string) => { const line = s.replace(/\s+/g, ' ').trim(); return line.length > 200 ? `${line.slice(0, 199)}…` : line; };

/** Positions count in a text with LF only, as the editor holds it. */
function lines(raw: string): { text: string; at(p: number): number } {
  if (!raw.includes('\r')) return { text: raw, at: (p) => p };
  const lf = (s: string) => s.replace(/\r\n?/g, '\n');
  return { text: lf(raw), at: (p) => lf(raw.slice(0, p)).length };
}

export function review(source: string, projectId: string, branch: string, docs: Array<{ doc: SourceDoc; path: string | null }>, rooms: Room[], person: (id: string) => Person): Review {
  const out: Review = { threads: [], kept: [], counts: { comments: 0, messages: 0, resolved: 0, unplaced: 0, insertions: 0, deletions: 0 } };
  const by = (id: string) => { const p = person(id); return { author: p.name, ...(p.id ? { authorId: p.id } : {}) }; };
  const threads = new Map(rooms.filter((r) => r.threadId).map((r) => [r.threadId!, r]));
  const seen = new Set<string>();

  const discussion = (r: Room, file: string, anchor: Anchor): Comment => {
    const [first, ...rest] = r.messages;
    const cut = (m: { content: string }) => {
      if (m.content.length > MAX_COMMENT_TEXT) out.kept.push({ what: 'A comment in full', why: `A comment here holds at most ${MAX_COMMENT_TEXT} characters; it was cut there.`, file, text: m.content });
      return m.content.slice(0, MAX_COMMENT_TEXT);
    };
    if (rest.length > MAX_REPLIES) out.kept.push({ what: `${rest.length - MAX_REPLIES} replies`, why: `A thread here holds at most ${MAX_REPLIES} replies.`, file, data: rest.slice(MAX_REPLIES) });
    const replies = rest.slice(0, MAX_REPLIES).map((m): Reply => ({ ...by(m.userId), body: cut(m), createdAt: m.at, ...(m.editedAt ? { editedAt: m.editedAt } : {}) }));
    out.counts.messages += r.messages.length;
    out.counts.comments++;
    if (r.resolved) {
      out.counts.resolved++;
      out.kept.push({ what: 'Who resolved a comment', why: 'A thread here is resolved or not; it does not say by whom and when.', file, by: person(r.resolved.userId).name, at: r.resolved.at, text: clip(first.content) });
    }
    return { id: threadId(source, projectId, 'thread', r.threadId!), branch, file, anchor, ...by(first.userId), body: cut(first), resolved: !!r.resolved, createdAt: first.at, replies, ...(first.editedAt ? { editedAt: first.editedAt } : {}) };
  };

  for (const { doc, path } of docs) {
    if (path === null) continue;
    const { text, at } = lines((doc.lines ?? []).join('\n'));
    const comments: BsonDoc[] = Array.isArray(doc.ranges.comments) ? doc.ranges.comments : [];
    for (const c of comments) {
      const id = String(c.op?.t ?? c.id);
      const room = threads.get(id);
      if (seen.has(id) || !room?.messages.length) continue; // a mark without a word: Overleaf does not show it either
      seen.add(id);
      const quote = str(c.op?.c).replace(/\r\n?/g, '\n');
      const from = at(Number(c.op?.p) || 0);
      let place = quote && text.startsWith(quote, from) ? from : -1;
      if (quote && place < 0) { const only = text.indexOf(quote); if (only >= 0 && text.indexOf(quote, only + 1) < 0) place = only; }
      if (place < 0) out.counts.unplaced++;
      out.threads.push(discussion(room, path, place < 0 ? { from: Math.min(from, text.length), to: Math.min(from, text.length) + quote.length, quote: quote.slice(0, MAX_QUOTE) } : anchorOf(text, place, place + quote.length)));
    }
    tracked(doc, path, text, at);
  }

  function tracked(doc: SourceDoc, file: string, text: string, at: (p: number) => number): void {
    const raw: BsonDoc[] = Array.isArray(doc.ranges.changes) ? doc.ranges.changes : [];
    const times = new Map<string, number>();
    const changes = raw.map((c) => {
      const id = String(c.id);
      const n = times.get(id) ?? 0; // copies of a text can carry the same id
      times.set(id, n + 1);
      const ins = typeof c.op?.i === 'string';
      return { id: n ? `${id} ${n}` : id, ins, s: str(ins ? c.op.i : c.op?.d).replace(/\r\n?/g, '\n'), p: at(Number(c.op?.p) || 0), user: String(c.metadata?.user_id ?? ''), ts: iso(c.metadata?.ts) };
    }).filter((c) => c.s).sort((a, b) => a.p - b.p || Number(b.ins) - Number(a.ins)); // an insertion looks for its deletion first
    const inserted = changes.filter((c) => c.ins && text.startsWith(c.s, c.p));
    const inside = (p: number) => inserted.some((c) => p >= c.p && p < c.p + c.s.length);
    const joined = new Set<unknown>();
    const add = (c: (typeof changes)[number], from: number, to: number, suggestion: string, body: string) => {
      out.threads.push({ id: threadId(source, projectId, 'change', doc.id, c.id), branch, file, anchor: anchorOf(text, from, to), ...by(c.user), body, suggestion, resolved: false, createdAt: c.ts ?? new Date(0).toISOString(), replies: [] });
    };
    const keep = (c: (typeof changes)[number], why: string) => out.kept.push({ what: c.ins ? 'A tracked insertion' : 'A tracked deletion', why, file, by: person(c.user).name, at: c.ts, text: c.s, data: { position: c.p } });
    for (const c of changes) {
      if (joined.has(c)) continue;
      if (c.ins) {
        out.counts.insertions++;
        if (!inserted.includes(c)) { keep(c, 'Its text is not where Overleaf says it is.'); continue; }
        // What the same person took out right beside it is one replacement.
        const swap = changes.find((d) => !d.ins && !joined.has(d) && d.user === c.user && (d.p === c.p + c.s.length || d.p === c.p) && d.s.length <= MAX_COMMENT_TEXT);
        if (swap) { joined.add(swap); out.counts.deletions++; }
        add(c, c.p, c.p + c.s.length, swap?.s ?? '', swap
          ? `Tracked change from Overleaf: replaced “${clip(swap.s)}” with this text. Accept puts the earlier text back. To keep the change, resolve this thread.`
          : 'Tracked change from Overleaf: added this text. Accept takes it out again. To keep it, resolve this thread.');
      } else {
        out.counts.deletions++;
        if (c.p > text.length) { keep(c, 'Its place is not in the text any more.'); continue; }
        // A thread needs some text to stand on: the word before, or the one after.
        let from = c.p, to = c.p;
        const before = /\S+[^\S\n]*$/.exec(text.slice(Math.max(0, c.p - 40), c.p))?.[0] ?? '';
        const after = /^[^\S\n]*\S+/.exec(text.slice(c.p, c.p + 40))?.[0] ?? '';
        if (before && !inside(c.p - 1)) from -= before.length;
        else if (after && !inside(c.p)) to += after.length;
        else if (before) from -= before.length;
        else if (after) to += after.length;
        else if (c.p > 0) from = Math.max(0, c.p - 1);
        else to = Math.min(text.length, 1);
        if (from === to) { keep(c, 'The file is empty now, so there is no text a suggestion could stand on.'); continue; }
        if (/[\ud800-\udbff]$/.test(text.slice(0, from))) from--;
        if (/^[\udc00-\udfff]/.test(text.slice(to))) to++;
        const suggestion = text.slice(from, c.p) + c.s + text.slice(c.p, to);
        if (suggestion.length > MAX_COMMENT_TEXT) { keep(c, `It is longer than the ${MAX_COMMENT_TEXT} characters a suggestion can hold.`); continue; }
        add(c, from, to, suggestion, `Tracked change from Overleaf: deleted “${clip(c.s)}” here. Accept puts it back. To leave it out, resolve this thread.`);
      }
    }
  }

  for (const r of rooms) {
    if (!r.messages.length || (r.threadId && seen.has(r.threadId))) continue;
    out.kept.push(r.threadId
      ? { what: 'A comment thread', why: 'No file of the project has its text any more; Overleaf does not show it either.', data: r.messages.map((m) => ({ by: person(m.userId).name, at: m.at, text: m.content })) }
      : { what: 'The project\'s chat', why: 'Aldine has no chat.', data: r.messages.map((m) => ({ by: person(m.userId).name, at: m.at, text: m.content })) });
  }

  if (out.threads.length > MAX_THREADS) {
    // Open discussions first, then open suggestions, then what is settled.
    const rank = (c: Comment) => (c.resolved ? 2 : c.suggestion === undefined ? 0 : 1);
    const order = [...out.threads].sort((a, b) => rank(a) - rank(b));
    for (const c of order.slice(MAX_THREADS)) out.kept.push({ what: c.suggestion === undefined ? 'A comment thread' : 'A tracked change', why: `A project here holds at most ${MAX_THREADS} threads.`, file: c.file, by: c.author, at: c.createdAt, text: c.body, data: c });
    out.threads = order.slice(0, MAX_THREADS);
  }
  out.threads.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return out;
}
