import * as Y from 'yjs';

/**
 * Where a comment's text is now. The rule, in this order:
 *
 * 1. The document's own history (Yjs) names the first and last character the
 *    comment was made on. They still enclose the quote: that is the place,
 *    whatever was typed, pulled or copied around it.
 * 2. The history says those characters went, or knows nothing of them (a
 *    renamed file, a lost snapshot, a comment of an older version): the
 *    text stored on either side decides, among all places alike, and a place
 *    counts only when it is clearly the one. Two that fit alike, neither.
 *
 * The one rule for the editor's highlights, the comment list, line numbers,
 * the MCP tools and Accept. apps/web/src/util/anchors.ts is a byte-for-byte
 * copy (the two apps build separately); anchors.test.mjs fails when they
 * differ. All texts here use LF only, as the editor holds them.
 */

export interface Anchor {
  from: number;
  to: number;
  /** The commented text; cut at a cap when long, see `quoteHash`. */
  quote: string;
  /** Up to CONTEXT characters before and after the text, as it was commented on. */
  before?: string;
  after?: string;
  /** How well the most similar other place matched then, 0 to 1. */
  twin?: number;
  /** Hash of the whole file's text then: unchanged, the offsets hold. */
  textHash?: string;
  /** Lines right above and below that repeated the commented ones. After a pull
   *  nothing tells which of them is which, so a place counts while they stay as they were. */
  repeats?: [number, number];
  /** The Yjs ids of the first and last character. */
  start?: CharId;
  end?: CharId;
  /** Hash of the whole commented text, when `quote` holds only its start. */
  quoteHash?: string;
}

export interface CharId { client: number; clock: number }

/** `gone`: the text was changed or deleted. `unclear`: it cannot be told from a similar place.
 *  `partial`: only the start of a long text is known, enough to show and not to replace. */
export type Place = { from: number; to: number; partial?: true } | { lost: 'gone' | 'unclear' };

export const CONTEXT = 400;
/** What a place must keep of the difference between the commented one and its closest twin. */
const KEEP = 0.4;
/** How far, of that difference, it must be ahead of every other place. */
const LEAD = 0.2;
/** Context counts by nearness: half as much at this many characters away. */
const HALF = 50;
const PROBE = 24;
const PROBE_AT = [0, 40, 110, 230];
/** Occurrences compared in full; past it, those whose nearest text fits best. */
const MAX_SCORED = 200;

/** 53-bit string hash (cyrb53): tells texts apart, no secret. */
export function hashText(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + '.' + s.length.toString(36);
}
let hashed = { text: '', hash: hashText('') };
/** Every comment of a file asks for the same text's hash. */
const fileHash = (text: string) => (hashed.text === text ? hashed : (hashed = { text, hash: hashText(text) })).hash;

type Token = { t: string; w: number };
/** Words and single symbols from the quote outwards. Spacing is left out, so rewrapped lines still match. */
function tokens(side: string, backwards: boolean): Token[] {
  const out: Token[] = [];
  for (const m of side.matchAll(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu)) {
    const away = backwards ? side.length - m.index - m[0].length : m.index;
    out.push({ t: m[0], w: m[0].length / (1 + away / HALF) });
  }
  if (backwards) out.reverse();
  // Compared in pairs: single common words line up in any two texts.
  return out.map((x, i) => ({ t: `${x.t} ${out[i + 1]?.t ?? ''}`, w: x.w }));
}
const weight = (ts: Token[]) => ts.reduce((n, x) => n + x.w, 0);

/** The weight of `a`'s tokens found in `b` in the same order. */
function common(a: Token[], b: Token[]): number {
  const seen = new Map<string, number[]>();
  b.forEach((y, j) => { const at = seen.get(y.t); if (at) at.push(j); else seen.set(y.t, [j]); });
  // best[j]: the most weight of a's tokens so far that end at or before b[j]
  const best = new Float64Array(b.length + 1);
  for (const x of a) {
    const at = seen.get(x.t);
    if (!at) continue;
    for (let n = at.length - 1; n >= 0; n--) {
      const j = at[n];
      const got = best[j] + x.w;
      for (let k = j + 1; k <= b.length && best[k] < got; k++) best[k] = got;
    }
  }
  return best[b.length];
}

/** Whether the whole commented text stands at `i`. */
function isQuote(text: string, a: Anchor, i: number): boolean {
  if (!text.startsWith(a.quote, i)) return false;
  const len = a.to - a.from;
  return len === a.quote.length || (!!a.quoteHash && hashText(text.slice(i, i + len)) === a.quoteHash);
}

interface Spot { from: number; to: number; has: boolean; score: number }

/** Every place that may be the commented one: where the quote is, and where the text around it is without it. */
function spots(text: string, a: Anchor, before: string, after: string): Spot[] {
  const len = a.to - a.from;
  const at: number[] = [];
  for (let i = a.quote ? text.indexOf(a.quote) : -1; i !== -1; i = text.indexOf(a.quote, i + 1)) {
    if (isQuote(text, a, i)) at.push(i);
  }
  const chosen = new Set<number>();
  const bare = new Set<number>();
  /** `hits` are where the quote would start (or end) judged by a piece of its context. */
  const claim = (hits: number[], starts: boolean) => {
    const own = new Map<number, number>();
    const best = new Map<number, number>();
    hits.forEach((h, n) => {
      let near = -1;
      for (const i of at) {
        const d = starts ? i - h : h - (i + len);
        if (d >= -PROBE && d <= 2 * CONTEXT && (near === -1 || d < (starts ? near - h : h - (near + len)))) near = i;
      }
      if (near === -1) return;
      const d = Math.abs(starts ? near - h : h - (near + len));
      if (!best.has(near) || d < best.get(near)!) { best.set(near, d); own.set(near, n); }
    });
    const taken = new Set(own.values());
    for (const i of own.keys()) chosen.add(i);
    hits.forEach((h, n) => { if (!taken.has(n)) bare.add(h); });
  };
  const probe = (piece: string, shift: number, starts: boolean) => {
    if (piece.trim().length < PROBE / 2) return;
    const hits: number[] = [];
    for (let i = text.indexOf(piece); i !== -1 && hits.length < MAX_SCORED; i = text.indexOf(piece, i + 1)) {
      const h = i + shift;
      if (h >= 0 && h <= text.length) hits.push(h);
    }
    claim(hits, starts);
  };
  for (const d of PROBE_AT) {
    const b = before.slice(Math.max(0, before.length - d - PROBE), Math.max(0, before.length - d));
    probe(b, b.length + d, true);
    probe(after.slice(d, d + PROBE), -d, false);
  }
  if (at.length <= MAX_SCORED) at.forEach((i) => chosen.add(i));
  else {
    const run = (i: number) => {
      let n = 0, m = 0;
      while (n < before.length && before[before.length - 1 - n] === text[i - 1 - n]) n++;
      while (m < after.length && after[m] === text[i + len + m]) m++;
      return n + m;
    };
    at.map((i) => ({ i, n: run(i) })).sort((x, y) => y.n - x.n).slice(0, MAX_SCORED).forEach((x) => chosen.add(x.i));
  }
  const b = tokens(before, true), f = tokens(after, false);
  const total = weight(b) + weight(f);
  const score = (from: number, to: number) => (total === 0 ? 1
    : (common(b, tokens(text.slice(Math.max(0, from - 2 * CONTEXT), from), true)) + common(f, tokens(text.slice(to, to + 2 * CONTEXT), false))) / total);
  return [
    ...[...chosen].map((i) => ({ from: i, to: i + len, has: true, score: score(i, i + len) })),
    ...[...bare].map((i) => ({ from: i, to: i, has: false, score: score(i, i) })),
  ];
}

/** The ids that name text[from, to) in `ytext`'s history. */
export function charIds(ytext: Y.Text, from: number, to: number): { start: CharId; end: CharId } | null {
  const id = (index: number, assoc: number) => Y.createRelativePositionFromTypeIndex(ytext, index, assoc).item;
  const start = id(from, 0), end = id(to, -1);
  return start && end ? { start: { client: start.client, clock: start.clock }, end: { client: end.client, clock: end.clock } } : null;
}

/** Whether two items were written as one stretch of text. */
const joined = (a: Y.Item, b: Y.Item) => a.id.client === b.id.client
  && (a.id.clock + a.length === b.id.clock || b.id.clock + b.length === a.id.clock);

/** Where a document's history puts an anchor: the stretch from its first to its last
 *  character, and, when both went, the bounds of what may have replaced it. */
export interface Trail { from: number; to: number; lo: number; hi: number }

/** `a` in `ytext`'s history; null when that history does not hold it. */
export function trail(ytext: Y.Text, a: Anchor): Trail | null {
  const { doc } = ytext;
  if (!doc || !a.start || !a.end) return null;
  // Not following undone deletions: only the tab that undid knows of them, and every reader must agree.
  const at = (id: CharId, assoc: number) => Y.createAbsolutePositionFromRelativePosition(
    new Y.RelativePosition(null, null, Y.createID(id.client, id.clock), assoc), doc, false);
  let first, last;
  try { first = at(a.start, 0); last = at(a.end, -1); } catch { return null; }
  if (!first || !last || first.type !== ytext || last.type !== ytext) return null;
  const from = first.index, to = Math.max(from, last.index);
  if (to > from) return { from, to, lo: from, hi: to };
  // Text a revert, an undo or a pull put in its place is one insertion beside
  // what was deleted, however long. Text older than that is another place.
  const gone = Y.getItem(doc.store, Y.createID(a.start.client, a.start.clock)) as Y.Item;
  const reach = (side: 'left' | 'right') => {
    let n = 0;
    let old = gone;
    let run: Y.Item | null = null;
    for (let it = gone[side]; it; it = it[side]) {
      if (!run && joined(it, old)) { if (!it.deleted) return 0; old = it; }
      if (it.deleted || !it.countable) continue;
      if (run && !joined(it, run)) return n;
      n += it.length;
      run = it;
    }
    return n;
  };
  return { from, to, lo: from - reach('left'), hi: from + reach('right') };
}

/** The anchor of text[from, to), with what finds it again. */
export function makeAnchor(text: string, from: number, to: number): Anchor {
  const a: Anchor = { from, to, quote: text.slice(from, to), before: text.slice(Math.max(0, from - CONTEXT), from), after: text.slice(to, to + CONTEXT) };
  const twin = spots(text, a, a.before!, a.after!).reduce((n, s) => (s.from === from && s.has ? n : Math.max(n, s.score)), 0);
  return { ...a, twin: Math.round(twin * 1000) / 1000, repeats: repeats(text, from, to), textHash: fileHash(text) };
}

/** How many lines right above and right below the lines of text[from, to) repeat them. */
function repeats(text: string, from: number, to: number): [number, number] {
  const start = text.lastIndexOf('\n', from - 1) + 1;
  const nl = text.indexOf('\n', to);
  const lines = text.slice(start, nl === -1 ? text.length : nl);
  const step = lines.length + 1;
  let above = 0, below = 0;
  while (start - step * (above + 1) >= 0 && text.startsWith(`${lines}\n`, start - step * (above + 1))
    && (start === step * (above + 1) || text[start - step * (above + 1) - 1] === '\n')) above++;
  while (text.startsWith(`\n${lines}`, start + lines.length + step * below)
    && [undefined, '\n'].includes(text[start + lines.length + step * (below + 1)])) below++;
  return [above, below];
}

/** Where `a`'s text is in `text`, or why it cannot be named. `history` gives the document
 *  that holds `text`, and is asked only when the text alone does not settle it. Never a guess: when two places fit alike, neither is returned. */
export function locate(text: string, a: Anchor, history: () => Y.Text | null = () => null): Place {
  const len = a.to - a.from;
  if (!a.quote || len <= 0) return { lost: 'gone' };
  const settle = (from: number): Place => {
    const now = repeats(text, from, from + len), then = a.repeats ?? now;
    return now[0] === then[0] && now[1] === then[1] ? { from, to: from + len } : { lost: 'unclear' };
  };
  if (a.textHash && fileHash(text) === a.textHash) return { from: a.from, to: a.to };
  const ytext = a.start ? history() : null;
  const known = ytext && trail(ytext, a);
  const held = known && known.to - known.from === len && isQuote(text, a, known.from) ? known.from : -1;
  if (len !== a.quote.length && !a.quoteHash) {
    const only = text.indexOf(a.quote);
    if (only === -1) return { lost: 'gone' };
    return text.indexOf(a.quote, only + 1) === -1 ? { from: only, to: only + a.quote.length, partial: true } : { lost: 'unclear' };
  }
  const { before, after } = a;
  if (before === undefined || after === undefined) {
    // stored before the context was: only a quote that occurs once has one place
    if (held !== -1) return settle(held);
    const only = text.indexOf(a.quote);
    if (only === -1) return { lost: 'gone' };
    return text.indexOf(a.quote, only + 1) === -1 ? { from: only, to: only + len } : { lost: 'unclear' };
  }
  if (held !== -1 && before.slice(-PROBE) === text.slice(Math.max(0, held - PROBE), held).slice(-before.length || PROBE)
    && text.startsWith(after.slice(0, PROBE), held + len)) return settle(held);
  const all = spots(text, a, before, after);
  const twin = a.twin ?? 0;
  if (held !== -1) {
    // A pull is told to the document as a comparison of two texts, which can
    // take new text for the old beside it: no other place may fit better, and
    // better than any did when the comment was made.
    const here = Math.max(all.find((s) => s.has && s.from === held)?.score ?? 0, twin + (1 - twin) * LEAD);
    return all.some((s) => s.has && s.from !== held && s.score >= here) ? { lost: 'unclear' } : settle(held);
  }
  const near = (s: Spot) => !known || (s.from < known.hi && s.to > known.lo);
  const best = all.reduce<Spot | null>((m, s) => (s.has && near(s) && (!m || s.score > m.score) ? s : m), null);
  if (!best) return { lost: 'gone' };
  const keep = twin > 0 ? KEEP : KEEP / (1 + len / 100);
  const rival = all.reduce<Spot | null>((m, s) => (s !== best && (!m || s.score > m.score) ? s : m), null);
  if (best.score < twin + (1 - twin) * keep) return { lost: all.filter((s) => s.has).length > 1 && twin > 0 ? 'unclear' : 'gone' };
  if (rival && best.score - rival.score < (1 - twin) * LEAD) return { lost: rival.has || twin > 0 ? 'unclear' : 'gone' };
  return settle(best.from);
}
