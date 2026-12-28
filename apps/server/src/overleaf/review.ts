import crypto from 'node:crypto';
import { CONTEXT, hashText, locator, type Anchor } from '../anchors.js';
import { MAX_COMMENT_TEXT, MAX_QUOTE } from '../comments.js';
import type { Comment, Reply, Tracked } from '../db/types.js';
import type { BsonDoc } from './bson.js';
import { breathe } from './pause.js';
import { iso, str, type Room, type SourceDoc } from './source.js';

/**
 * Overleaf's comments and tracked changes as review threads.
 *
 * A tracked change is in Overleaf's text already when somebody inserted
 * something, and out of it when somebody deleted something; that text is what
 * Overleaf typesets, and the files here hold the same. So the thread is marked
 * `tracked`: Keep leaves the text as it is, Undo applies the suggestion, which
 * is the text without the change.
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

/** How long (ms) one project's anchors may be compared with every other passage like theirs.
 *  A text made of one word over and over takes half a second for each of them. */
const COMPARING_MS = 30_000;

type AnchorOf = (from: number, to: number) => Anchor;

/** Makes the anchors of one text. It is read once for all of them. */
function anchorsOf(text: string, time: { left: number }): AnchorOf {
  const file = locator(text);
  let hash: string | undefined;
  return (from, to) => {
    const began = performance.now();
    // The short way is found by the history of its characters, or where nothing around it changed: `twin` 1 allows no other place.
    const a = time.left > 0 ? file.anchor(from, to) : {
      from, to, quote: text.slice(from, to), before: text.slice(Math.max(0, from - CONTEXT), from), after: text.slice(to, to + CONTEXT),
      twin: 1, textHash: hash ??= hashText(text),
    };
    time.left -= performance.now() - began;
    return a.quote.length > MAX_QUOTE ? { ...a, quote: a.quote.slice(0, MAX_QUOTE), quoteHash: hashText(a.quote) } : a;
  };
}
/** For counting: only the offsets. */
const offsets: AnchorOf = (from, to) => ({ from, to, quote: '' });
const clip = (s: string) => { const line = s.replace(/\s+/g, ' ').trim(); return line.length > 200 ? `${line.slice(0, 199)}…` : line; };

/** Positions count in a text with LF only, as the editor holds it. */
export function lines(raw: string): { text: string; at(p: number): number } {
  if (!raw.includes('\r')) return { text: raw, at: (p) => p };
  // Where a character is left out: the CR of each CRLF. A position between the two is after the break.
  const cut: number[] = [];
  for (let i = raw.indexOf('\r\n'); i !== -1; i = raw.indexOf('\r\n', i + 2)) cut.push(i + 1);
  return {
    text: raw.replace(/\r\n?/g, '\n'),
    at: (p) => {
      let lo = 0, hi = cut.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cut[mid] < p) lo = mid + 1; else hi = mid; }
      return Math.min(p, raw.length) - lo;
    },
  };
}

export async function review(source: string, projectId: string, branch: string, docs: Array<{ doc: SourceDoc; path: string | null }>, rooms: Room[], person: (id: string) => Person, places = true, comparing = COMPARING_MS): Promise<Review> {
  const out: Review = { threads: [], kept: [], counts: { comments: 0, messages: 0, resolved: 0, unplaced: 0, insertions: 0, deletions: 0 } };
  const by = (id: string) => { const p = person(id); return { author: p.name, ...(p.id ? { authorId: p.id } : {}) }; };
  const time = { left: comparing };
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
    return {
      id: threadId(source, projectId, 'thread', r.threadId!), branch, file, anchor, ...by(first.userId), body: cut(first),
      resolved: !!r.resolved, createdAt: first.at, replies, ...(first.editedAt ? { editedAt: first.editedAt } : {}),
    };
  };

  for (const { doc, path } of docs) {
    if (path === null) continue;
    const { text, at } = lines((doc.lines ?? []).join('\n'));
    const anchor = places ? anchorsOf(text, time) : offsets;
    const comments: BsonDoc[] = Array.isArray(doc.ranges.comments) ? doc.ranges.comments : [];
    for (const c of comments) {
      await breathe();
      const id = String(c.op?.t ?? c.id);
      const room = threads.get(id);
      if (seen.has(id) || !room?.messages.length) continue; // a mark without a word: Overleaf does not show it either
      seen.add(id);
      const quote = str(c.op?.c).replace(/\r\n?/g, '\n');
      const from = at(Number(c.op?.p) || 0);
      let place = quote && text.startsWith(quote, from) ? from : -1;
      if (quote && place < 0) { const only = text.indexOf(quote); if (only >= 0 && text.indexOf(quote, only + 1) < 0) place = only; }
      if (place < 0) out.counts.unplaced++;
      out.threads.push(discussion(room, path, place < 0 ? { from: Math.min(from, text.length), to: Math.min(from, text.length) + quote.length, quote: quote.slice(0, MAX_QUOTE) } : anchor(place, place + quote.length)));
    }
    await tracked(doc, path, text, at, anchor);
  }

  async function tracked(doc: SourceDoc, file: string, text: string, at: (p: number) => number, anchorOf: AnchorOf): Promise<void> {
    const raw: BsonDoc[] = Array.isArray(doc.ranges.changes) ? doc.ranges.changes : [];
    const times = new Map<string, number>();
    const changes = raw.map((c) => {
      const id = String(c.id);
      const n = times.get(id) ?? 0; // copies of a text can carry the same id
      times.set(id, n + 1);
      const ins = typeof c.op?.i === 'string';
      return { id: n ? `${id} ${n}` : id, ins, s: str(ins ? c.op.i : c.op?.d).replace(/\r\n?/g, '\n'), p: at(Number(c.op?.p) || 0), user: String(c.metadata?.user_id ?? ''), ts: iso(c.metadata?.ts) };
    }).filter((c) => c.s).sort((a, b) => a.p - b.p || Number(b.ins) - Number(a.ins)); // an insertion looks for its deletion first
    const inserted = new Set(changes.filter((c) => c.ins && text.startsWith(c.s, c.p)));
    // The stretches somebody inserted, in order and without overlap.
    const stretches: Array<[number, number]> = [];
    for (const c of inserted) {
      const last = stretches[stretches.length - 1];
      if (last && c.p <= last[1]) last[1] = Math.max(last[1], c.p + c.s.length); else stretches.push([c.p, c.p + c.s.length]);
    }
    const inside = (p: number) => {
      let lo = 0, hi = stretches.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (stretches[mid][1] <= p) lo = mid + 1; else hi = mid; }
      return lo < stretches.length && stretches[lo][0] <= p;
    };
    const deletedAt = new Map<number, typeof changes>();
    for (const c of changes) if (!c.ins) { const list = deletedAt.get(c.p); if (list) list.push(c); else deletedAt.set(c.p, [c]); }
    const joined = new Set<unknown>();
    const add = (c: (typeof changes)[number], from: number, to: number, kind: Tracked['kind'], suggestion: string) => {
      out.threads.push({
        id: threadId(source, projectId, 'change', doc.id, c.id), branch, file, anchor: anchorOf(from, to), ...by(c.user), body: 'Tracked change from Overleaf.',
        suggestion, tracked: { kind }, resolved: false, createdAt: c.ts ?? new Date(0).toISOString(), replies: [],
      });
    };
    const keep = (c: (typeof changes)[number], why: string) => out.kept.push({ what: c.ins ? 'A tracked insertion' : 'A tracked deletion', why, file, by: person(c.user).name, at: c.ts, text: c.s, data: { position: c.p } });
    for (const c of changes) {
      await breathe();
      if (joined.has(c)) continue;
      if (c.ins) {
        out.counts.insertions++;
        if (!inserted.has(c)) { keep(c, 'Its text is not where Overleaf says it is.'); continue; }
        // What the same person took out right beside it is one replacement.
        let swap: (typeof changes)[number] | undefined;
        for (const list of [deletedAt.get(c.p), deletedAt.get(c.p + c.s.length)]) {
          const k = swap || !list ? -1 : list.findIndex((d) => d.user === c.user && d.s.length <= MAX_COMMENT_TEXT);
          if (k >= 0) [swap] = list!.splice(k, 1);
        }
        if (swap) { joined.add(swap); out.counts.deletions++; }
        add(c, c.p, c.p + c.s.length, swap ? 'replace' : 'insert', swap?.s ?? '');
      } else {
        out.counts.deletions++;
        if (c.p > text.length) { keep(c, 'Its place is not in the text any more.'); continue; }
        // A thread stands on some text, unless the file has none: the word before, or the one after.
        let from = c.p, to = c.p;
        const before = /\S+[^\S\n]*$/.exec(text.slice(Math.max(0, c.p - 40), c.p))?.[0] ?? '';
        const after = /^[^\S\n]*\S+/.exec(text.slice(c.p, c.p + 40))?.[0] ?? '';
        if (before && !inside(c.p - 1)) from -= before.length;
        else if (after && !inside(c.p)) to += after.length;
        else if (before) from -= before.length;
        else if (after) to += after.length;
        else if (c.p > 0) from = Math.max(0, c.p - 1);
        else to = Math.min(text.length, 1);
        if (/[\ud800-\udbff]/.test(text.charAt(from - 1))) from--;
        if (/[\udc00-\udfff]/.test(text.charAt(to))) to++;
        const suggestion = text.slice(from, c.p) + c.s + text.slice(c.p, to);
        if (suggestion.length > MAX_COMMENT_TEXT) { keep(c, `It is longer than the ${MAX_COMMENT_TEXT} characters a suggestion can hold.`); continue; }
        add(c, from, to, 'delete', suggestion);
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
    for (const c of order.slice(MAX_THREADS)) {
      out.kept.push({
        what: c.suggestion === undefined ? 'A comment thread' : 'A tracked change', why: `A project here holds at most ${MAX_THREADS} threads.`,
        file: c.file, by: c.author, at: c.createdAt, text: c.tracked ? c.suggestion || c.anchor.quote : c.body, data: c,
      });
    }
    out.threads = order.slice(0, MAX_THREADS);
  }
  out.threads.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return out;
}
