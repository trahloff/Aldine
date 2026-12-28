import * as Y from 'yjs';

/**
 * Where a comment's text is now. The rule, in this order:
 *
 * 1. The document's own history (Yjs) names the first and last character the
 *    comment was made on. They still enclose the quote: that is the place,
 *    whatever was typed, pulled or copied around it.
 * 2. They do not enclose the quote, but text that still is mostly the quote:
 *    words of it were changed. That is the place too, marked `changed`: enough
 *    to show the comment, never to replace the text.
 * 3. The history says those characters went, or knows nothing of them (a
 *    renamed file, a lost snapshot): the
 *    text stored on either side decides, among all places alike, and a place
 *    counts only when it is clearly the one. Two that fit alike, neither.
 *
 * A comment of an older version has neither: it is shown where its text occurs
 * once, and Accept takes it only where that is also where it was.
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
  /** No other place would have the text of `before` and `after` around it if this one were deleted. */
  alone?: true;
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
 *  `partial`: only the start of a long text is known. `guess`: a comment from before the context was
 *  stored, whose text occurs once, but not where it was. `changed`: words of the text were changed
 *  since; what stands there is no longer the quote. All three are enough to show and not to replace. */
export type Place = { from: number; to: number; partial?: true; guess?: true; changed?: true } | { lost: 'gone' | 'unclear' };

export const CONTEXT = 400;
/** What a place must keep of the difference between the commented one and its closest twin. */
const KEEP = 0.4;
/** How far, of that difference, it must be ahead of every other place. */
const LEAD = 0.2;
/** Context counts by nearness: half as much at this many characters away. */
const HALF = 50;
const PROBE = 24;
const PROBE_AT = [0, 40, 110, 230];
/** What a changed text must keep of the commented one's words to pass for it, by their length. */
const SAME_WORDS = 0.4;
/** The same in letters, for a text of a word or two, where one word is most of it. */
const SAME_LETTERS = 0.65;
const SHORT = 40;
/** Room for text added beside a comment, when what stood there is counted. */
const SLACK = 100;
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

type Token = { t: string; next: string; w: number };
/** One side of a place in the text: its tokens outwards, by Words.id. */
type Side = Int32Array;
/** What the comments of one text have in common, read once for all of them. */
interface Shared { found: Map<string, number[]>; before: Map<number, Side>; after: Map<number, Side>; words: Words }
const shared = (text: string): Shared => ({ found: new Map(), before: new Map(), after: new Map(), words: words(text) });
function kept<K, V>(m: Map<K, V>, k: K, make: () => V): V {
  let v = m.get(k);
  if (v === undefined) m.set(k, v = make());
  return v;
}
const WORDS = /[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu;
const LETTERS = /\S/gu;
/** Words and single symbols from the quote outwards. Spacing is left out, so rewrapped lines still match. */
function tokens(side: string, backwards: boolean): Token[] {
  const out: Token[] = [];
  for (const m of side.matchAll(WORDS)) {
    const away = backwards ? side.length - m.index - m[0].length : m.index;
    out.push({ t: m[0], next: '', w: m[0].length / (1 + away / HALF) });
  }
  if (backwards) out.reverse();
  // Compared in pairs: single common words line up in any two texts.
  out.forEach((x, i) => { x.next = out[i + 1]?.t ?? ''; });
  return out;
}
const weight = (ts: Token[]) => ts.reduce((n, x) => n + x.w, 0);

/** The tokens of a text, read a block at a time and only where a place is. */
interface Words {
  id(token: string): number;
  /** tokens(text.slice(from, to), backwards) */
  side(from: number, to: number, backwards: boolean): Side;
}
const BLOCK = 256;
const high = (c: number) => c >= 0xd800 && c < 0xdc00;
const low = (c: number) => c >= 0xdc00 && c < 0xe000;
function words(text: string): Words {
  const ids = new Map<string, number>([['', 0]]);
  const id = (w: string) => { let n = ids.get(w); if (n === undefined) ids.set(w, n = ids.size); return n; };
  /** Whether `i` is between the halves of one character. */
  const halved = (i: number) => i > 0 && i < text.length && low(text.charCodeAt(i)) && high(text.charCodeAt(i - 1));
  /** The end of the word that goes on at `i` from before it, at most `most` characters on; `i` when none does. */
  const rest = (i: number, most: number) => {
    if (i <= 0 || i >= text.length || !/[\p{L}\p{N}]$/u.test(text.slice(halved(i - 1) ? i - 2 : i - 1, i))) return i;
    return i + (/^[\p{L}\p{N}]+/u.exec(text.slice(i, i + most))?.[0].length ?? 0);
  };
  /** Start, end and id of each token that starts in a block. */
  const blocks = new Map<number, number[]>();
  const block = (n: number) => kept(blocks, n, () => {
    const out: number[] = [];
    const first = n * BLOCK + (halved(n * BLOCK) ? 1 : 0);
    WORDS.lastIndex = rest(first, BLOCK + 2);
    for (let m; WORDS.lastIndex < (n + 1) * BLOCK && (m = WORDS.exec(text)) && m.index < (n + 1) * BLOCK;) out.push(m.index, m.index + m[0].length, id(m[0]));
    WORDS.lastIndex = 0;
    return out;
  });
  const within = (from: number, to: number): number[] => {
    if (halved(from) || halved(to)) return tokens(text.slice(from, to), false).map((x) => id(x.t));
    const out: number[] = [];
    const cut = rest(from, to - from);
    if (cut > from) out.push(id(text.slice(from, cut)));
    for (let n = Math.floor(from / BLOCK); n * BLOCK < to; n++) {
      const b = block(n);
      for (let i = 0; i < b.length && b[i] < to; i += 3) if (b[i] >= from) out.push(b[i + 1] > to ? id(text.slice(b[i], to)) : b[i + 2]);
    }
    return out;
  };
  return {
    id,
    side: (from, to, backwards) => {
      const w = within(from, to);
      return new Int32Array(backwards ? w.reverse() : w);
    },
  };
}

/** A comment's own context, for comparing it with one place after the other. A slot is a pair of tokens. */
interface Context { list: Array<{ slot: number; w: number }>; slots: number; /** For a token: each that follows it, and their slot. */ after: Map<number, number[]> }
function context(ts: Token[], { id }: Words): Context {
  const after = new Map<number, number[]>();
  let slots = 0;
  const slot = (x: Token) => {
    const next = id(x.next), to = kept(after, id(x.t), () => []);
    for (let i = 0; i < to.length; i += 2) if (to[i] === next) return to[i + 1];
    to.push(next, slots);
    return slots++;
  };
  return { list: ts.map((x) => ({ slot: slot(x), w: x.w })), slots, after };
}

/** The weight of `a`'s tokens found in `b` in the same order. */
function common(a: Context, b: Side): number {
  const { length } = b;
  /** Where in `b` each of `a`'s pairs stands. */
  const seen = new Array<number[] | undefined>(a.slots).fill(undefined);
  let any = false;
  for (let j = 0; j < length; j++) {
    const to = a.after.get(b[j]);
    if (!to) continue;
    const next = j + 1 < length ? b[j + 1] : 0;
    for (let i = 0; i < to.length; i += 2) if (to[i] === next) { (seen[to[i + 1]] ??= []).push(j); any = true; break; }
  }
  if (!any) return 0;
  // best[j]: the most weight of a's tokens so far that end at or before b[j]
  const best = new Float64Array(length + 1);
  for (const x of a.list) {
    const at = seen[x.slot];
    if (!at) continue;
    for (let n = at.length - 1; n >= 0; n--) {
      const j = at[n];
      const got = best[j] + x.w;
      for (let k = j + 1; k <= length && best[k] < got; k++) best[k] = got;
    }
  }
  return best[length];
}

const units = (s: string, re: RegExp): Token[] => Array.from(s.matchAll(re), ([t]) => ({ t, next: '', w: t.length }));

/** Whether `now` still is the text `quote`, with words of it changed. A `cut` quote is only the start of its text. */
function isEdited(quote: string, now: string, cut: boolean): boolean {
  if (now.length > 3 * quote.length + 100 && !cut) return false;
  const kept = (re: RegExp, least: number) => {
    const was = units(quote, re), is = units(cut ? now.slice(0, 2 * quote.length) : now, re), all = words('');
    // each on its own, not in pairs: nothing follows any of them
    return common(context(was, all), Int32Array.from(is.flatMap((x) => [all.id(x.t), 0]))) >= least * (re === LETTERS ? Math.max(weight(was), weight(is)) : weight(was));
  };
  if (!quote.trim() || !now.trim()) return false;
  return kept(WORDS, SAME_WORDS) || (quote.length <= SHORT && now.length <= SHORT && kept(LETTERS, SAME_LETTERS));
}

/** Where `quote` stands in `text`. */
function occurrences(text: string, quote: string): number[] {
  const all: number[] = [];
  for (let i = quote ? text.indexOf(quote) : -1; i !== -1; i = text.indexOf(quote, i + 1)) all.push(i);
  return all;
}

/** Whether the whole commented text stands at `i`. */
function isQuote(text: string, a: Anchor, i: number): boolean {
  if (!text.startsWith(a.quote, i)) return false;
  const len = a.to - a.from;
  return len === a.quote.length || (!!a.quoteHash && hashText(text.slice(i, i + len)) === a.quoteHash);
}

/** Whether the shorter of two texts is the end (or the start) of the other. */
const alike = (a: string, b: string, ends: boolean): boolean => (a.length > b.length ? alike(b, a, ends) : ends ? b.endsWith(a) : b.startsWith(a));

/** Whether `known`, a stretch of the old text that may be cut off, starts (or ends) with `now`, as far as it is known. */
const reads = (known: string, now: string, cut: boolean, ends: boolean): boolean => (cut || known.length >= now.length) && alike(known, now, ends);

interface Spot { from: number; to: number; has: boolean; score: number }

/** Every place that may be the commented one: where the quote is, and, unless `quoted`, where the text around it is without it. */
function spots(text: string, a: Anchor, before: string, after: string, use: Shared, quoted = false): Spot[] {
  const len = a.to - a.from;
  const quotes = kept(use.found, a.quote, () => occurrences(text, a.quote));
  const at = len === a.quote.length ? quotes : quotes.filter((i) => isQuote(text, a, i));
  /** The first of `at` that is `min` or later, as an index into it. */
  const first = (min: number) => {
    let lo = 0, hi = at.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (at[m] < min) lo = m + 1; else hi = m; }
    return lo;
  };
  const chosen = new Set<number>();
  const bare = new Set<number>();
  /** `hits` are where the quote would start (or end) judged by a piece of its context. */
  const claim = (hits: number[], starts: boolean) => {
    const own = new Map<number, number>();
    const best = new Map<number, number>();
    hits.forEach((h, n) => {
      const near = starts ? at[first(h - PROBE)] : at[first(h - len + PROBE + 1) - 1];
      if (near === undefined || (starts ? near - h : h - (near + len)) > 2 * CONTEXT) return;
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
  if (!quoted || at.length > MAX_SCORED) for (const d of PROBE_AT) {
    const b = before.slice(Math.max(0, before.length - d - PROBE), Math.max(0, before.length - d));
    probe(b, b.length + d, true);
    probe(after.slice(d, d + PROBE), -d, false);
  }
  // Nothing was taken out of the middle of the quote where it stands, however
  // well the text around it fits: only where what comes before and after the
  // comment would read as the quote there can another one have stood.
  for (const h of bare) for (let n = first(h - len); n < at.length && at[n] <= h; n++) {
    if (!alike(before, text.slice(at[n], h), true) || !alike(after, text.slice(h, at[n] + len), false)) { bare.delete(h); break; }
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
  const above = context(b, use.words), below = context(f, use.words);
  const score = (from: number, to: number) => (total === 0 ? 1
    : (common(above, kept(use.before, from, () => use.words.side(Math.max(0, from - 2 * CONTEXT), from, true))) + common(below, kept(use.after, to, () => use.words.side(to, Math.min(text.length, to + 2 * CONTEXT), false)))) / total);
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
 *  character, and, when both went, the bounds of what may have replaced it.
 *  `cutStart`, `cutEnd`: that character itself was deleted. */
export interface Trail { from: number; to: number; lo: number; hi: number; cutStart?: boolean; cutEnd?: boolean }

/** Where each item of `ytext` starts. Yjs finds one by walking there, for every comment again. */
export function itemStarts(ytext: Y.Text): Map<Y.Item, number> {
  const at = new Map<Y.Item, number>();
  let n = 0;
  for (let it = ytext._start; it; it = it.right) {
    at.set(it, n);
    if (!it.deleted && it.countable) n += it.length;
  }
  return at;
}

/** `a` in `ytext`'s history; null when that history does not hold it. */
export function trail(ytext: Y.Text, a: Anchor, starts = itemStarts(ytext)): Trail | null {
  const { doc } = ytext;
  if (!doc || !a.start || !a.end) return null;
  const { store } = doc;
  // Undone deletions are not followed: only the tab that undid knows of them, and every reader must agree.
  const at = (id: CharId, after: boolean) => {
    if (Y.getState(store, id.client) <= id.clock) return null;
    const it = Y.getItem(store, Y.createID(id.client, id.clock)) as Y.Item;
    const start = starts.get(it);
    if (start === undefined) return null;
    const cut = it.deleted || !it.countable;
    return { cut, pos: cut ? start : start + id.clock - it.id.clock + (after ? 1 : 0) };
  };
  const first = at(a.start, false), last = at(a.end, true);
  if (!first || !last) return null;
  const from = first.pos, to = Math.max(from, last.pos);
  if (to > from) return { from, to, lo: from, hi: to, cutStart: first.cut, cutEnd: last.cut };
  // Text a revert, an undo or a pull put in its place is one insertion beside
  // what was deleted, however long. Text older than that is another place.
  const gone = Y.getItem(store, Y.createID(a.start.client, a.start.clock)) as Y.Item;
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
export function makeAnchor(text: string, from: number, to: number, use = shared(text)): Anchor {
  const a: Anchor = { from, to, quote: text.slice(from, to), before: text.slice(Math.max(0, from - CONTEXT), from), after: text.slice(to, to + CONTEXT) };
  const twin = spots(text, a, a.before!, a.after!, use).reduce((n, s) => (s.from === from && s.has ? n : Math.max(n, s.score)), 0);
  const others = kept(use.found, a.quote, () => occurrences(text, a.quote)).filter((i) => i !== from);
  // One further up would have this one's surroundings once this one is deleted, had it the same text before it; one further down, after it.
  const alone = !others.some((i) => (i < from ? text.endsWith(a.before!, i) : text.startsWith(a.after!, i + to - from)));
  return { ...a, twin: Math.round(twin * 1000) / 1000, ...(alone ? { alone } : {}), repeats: repeats(text, from, to), textHash: fileHash(text) };
}

/** The lines text[from, to) is on: where they start and end. */
function linesOf(text: string, from: number, to: number): [number, number] {
  // the line breaks at the ends of what was commented on belong to no further line
  const blank = !text.slice(from, to).trim();
  while (to > from && text[to - 1] === '\n') to--;
  if (!blank) while (text[from] === '\n') from++;
  const nl = text.indexOf('\n', to);
  return [text.lastIndexOf('\n', from - 1) + 1, nl === -1 ? text.length : nl];
}

/** How many lines right above and right below the lines of text[from, to) repeat them. */
function repeats(text: string, from: number, to: number): [number, number] {
  const [start, end] = linesOf(text, from, to);
  const lines = text.slice(start, end);
  const step = lines.length + 1;
  // after the last line break is no further empty line
  const ends = lines ? [undefined, '\n'] : ['\n'];
  let above = 0, below = 0;
  while (start - step * (above + 1) >= 0 && text.startsWith(`${lines}\n`, start - step * (above + 1))
    && (start === step * (above + 1) || text[start - step * (above + 1) - 1] === '\n')) above++;
  while (text.startsWith(`\n${lines}`, start + lines.length + step * below)
    && ends.includes(text[start + lines.length + step * (below + 1)])) below++;
  return [above, below];
}

/** Whether the lines of the anchor at `at`, which repeated each other, still stand one for one between
 *  the same two lines, with words of them changed: then each is the one it was. None came or went. */
function sameRow(text: string, a: Anchor, at: number, [above, below]: [number, number]): boolean {
  if (!above && !below) return false;
  const { before = '', after = '', quote } = a;
  if (a.to - a.from !== quote.length) return false;
  const old = before + quote + after;
  const [start, end] = linesOf(old, before.length, before.length + quote.length);
  const [nowStart, nowEnd] = linesOf(text, at, at + quote.length);
  const lines = old.slice(start, end), step = lines.length + 1, rows = lines.split('\n').length;
  const top = start - step * above, bottom = end + step * below;
  // what stood around them has to be known, or to be the file's edge
  if (top < 0 || bottom > old.length || (!top && before.length === CONTEXT) || (bottom === old.length && after.length === CONTEXT)) return false;
  const copies: string[] = [text.slice(nowStart, nowEnd)];
  /** Where each row below ends and each above starts, the nearest first. */
  const ends = [nowEnd], starts = [nowStart];
  let up = nowStart, down = nowEnd;
  for (let n = 0; n < above; n++) {
    const was = up;
    for (let r = 0; r < rows; r++) { if (!up) return false; up = text.lastIndexOf('\n', up - 2) + 1; }
    copies.push(text.slice(up, was - 1));
    starts.push(up);
  }
  for (let n = 0; n < below; n++) {
    const was = down;
    for (let r = 0; r < rows; r++) { if (down >= text.length) return false; const nl = text.indexOf('\n', down + 1); down = nl === -1 ? text.length : nl; }
    copies.push(text.slice(was + 1, down));
    ends.push(down);
  }
  if (top > 0 !== up > 0 || bottom < old.length !== down < text.length) return false;
  // text typed at the edge of the commented lines may stand on the line beside them
  const over = top > 0 ? old.slice(top > 1 ? old.lastIndexOf('\n', top - 2) + 1 : 0, top - 1) : '';
  const under = old.slice(bottom + 1, (old.indexOf('\n', bottom + 1) + 1 || old.length + 1) - 1);
  const nowOver = up > 0 ? text.slice(up > 1 ? text.lastIndexOf('\n', up - 2) + 1 : 0, up - 1) : '';
  const nowUnder = text.slice(down + 1, (text.indexOf('\n', down + 1) + 1 || text.length + 1) - 1);
  // Where rows went, what stood past them moved up to them, and reads as rows that were changed.
  const past = old.slice(bottom), ahead = old.slice(0, top);
  const nowPast = down + 1 + nowUnder.length, nowBefore = up - 1 - nowOver.length;
  if (bottom < old.length && ends.slice(0, -1).some((i) => reads(past, text.slice(i, nowPast), after.length === CONTEXT, false))) return false;
  if (top > 0 && starts.slice(0, -1).some((i) => reads(ahead, text.slice(nowBefore, i), before.length === CONTEXT, true))) return false;
  // A line longer than what is kept of it is compared as far as it is known.
  const cutOver = before.length === CONTEXT && !old.slice(0, top - 1).includes('\n') && over.length >= PROBE;
  const cutUnder = after.length === CONTEXT && !old.includes('\n', bottom + 1) && under.length >= PROBE;
  const beside = (then: string, now: string, meets: boolean) => then === now || (!!then.trim() && meets);
  return beside(over, nowOver, nowOver.startsWith(over) || (cutOver && nowOver.endsWith(over))) && beside(under, nowUnder, nowUnder.endsWith(under) || (cutUnder && nowUnder.startsWith(under))) && (!lines.trim() || copies.every((c) => isEdited(lines, c, false)));
}

/** Where the comments of one text are. Holds what it read of the text and its history, so it serves one state of both. */
export interface Locator {
  /** Where `a`'s text is, or why it cannot be named. Never a guess: when two places fit alike, neither is returned. */
  place(a: Anchor): Place;
  /** The same answer when it takes no search through the text, else null. */
  glance(a: Anchor): Place | null;
  /** makeAnchor for this text. */
  anchor(from: number, to: number): Anchor;
}

/** `history` gives the document that holds `text`, and is asked only when the text alone does not settle it. */
export function locator(text: string, history: () => Y.Text | null = () => null): Locator {
  const use = shared(text);
  let ytext: Y.Text | null | undefined;
  let starts: Map<Y.Item, number>;
  /** `held`: the history itself names the place. Without it, two copies may have changed places. */
  const settle = (a: Anchor, from: number, held = false): Place => {
    const len = a.to - a.from;
    const now = repeats(text, from, from + len), then = a.repeats ?? now;
    return (now[0] === then[0] && now[1] === then[1]) || (held && sameRow(text, a, from, then)) ? { from, to: from + len } : { lost: 'unclear' };
  };
  const inHistory = (a: Anchor) => {
    if (!a.start || !a.end) return { known: null, held: -1 };
    if (ytext === undefined) { ytext = history(); if (ytext) starts = itemStarts(ytext); }
    const known = ytext && trail(ytext, a, starts);
    return { known, held: known && known.to - known.from === a.to - a.from && isQuote(text, a, known.from) ? known.from : -1 };
  };
  /** Whether the quote stands somewhere it could have been put back between `lo` and `hi`. */
  const within = (a: Anchor, lo: number, hi: number) => {
    const min = Math.max(0, lo - (a.to - a.from) + 1);
    const part = text.slice(min, hi + a.quote.length - 1);
    for (let i = part.indexOf(a.quote); i !== -1; i = part.indexOf(a.quote, i + 1)) if (isQuote(text, a, min + i)) return true;
    return false;
  };

  /** The commented text with words of it changed, where the history has it; `gone` when what stands there is another text. */
  const changed = (a: Anchor, known: Trail | null | undefined): Place => {
    if (!known || known.to <= known.from) return { lost: 'gone' };
    let { from, to } = known;
    // A new first or last word stands beside the old one's remains, inside or
    // outside them: it reaches to the text that stood around the comment. Where
    // that is gone as well, nothing says where the changed text ends.
    const far = Math.min(CONTEXT / 2, Math.max(SHORT, (a.to - a.from) / 2));
    if (known.cutStart) {
      const edge = a.before!.slice(-PROBE / 2);
      const near = text.slice(Math.max(0, from - far - edge.length), from);
      const i = near.lastIndexOf(edge);
      if (edge ? i === -1 : from > far) return { lost: 'gone' };
      from -= edge ? near.length - i - edge.length : from;
    }
    if (known.cutEnd) {
      const edge = a.after!.slice(0, PROBE / 2);
      const near = text.slice(to, to + far + edge.length);
      const i = near.indexOf(edge);
      if (edge ? i === -1 : text.length - to > far) return { lost: 'gone' };
      to += edge ? i : text.length - to;
    }
    if (known.cutStart) while (from < to && /\s/.test(text[from])) from++;
    if (known.cutEnd) while (to > from && /\s/.test(text[to - 1])) to--;
    const now = text.slice(from, to);
    if (!isEdited(a.quote, now, a.to - a.from !== a.quote.length)) return { lost: 'gone' };
    // One of two similar passages deleted, as a comparison of two texts tells
    // it, reads as the first turned into the second. The second stood beside
    // it before, and would stand there still if the first had been changed.
    const beside = occurrences(a.before!, now).length + occurrences(a.after!, now).length;
    if (beside && occurrences(text.slice(Math.max(0, from - CONTEXT - SLACK), to + CONTEXT + SLACK), now).length <= beside) return { lost: 'gone' };
    return { from, to, changed: true };
  };

  const glance = (a: Anchor): Place | null => {
    const len = a.to - a.from;
    // an empty file has one place, and only while it is empty
    if (!text && !a.quote && !len && a.textHash === fileHash('')) return { from: 0, to: 0 };
    if (!a.quote || len <= 0) return { lost: 'gone' };
    if (a.textHash && isQuote(text, a, a.from) && fileHash(text) === a.textHash) return { from: a.from, to: a.to };
    if (a.before === undefined || a.after === undefined || (len !== a.quote.length && !a.quoteHash)) return null;
    const { known, held } = inHistory(a);
    if (held !== -1) {
      return a.before.slice(-PROBE) === text.slice(Math.max(0, held - PROBE), held).slice(-a.before.length || PROBE)
        && text.startsWith(a.after.slice(0, PROBE), held + len) ? settle(a, held, true) : null;
    }
    return known && !within(a, known.lo, known.hi) ? changed(a, known) : null;
  };

  const place = (a: Anchor): Place => {
    const seen = glance(a);
    if (seen) return seen;
    const len = a.to - a.from;
    const { before, after } = a;
    if (before === undefined || after === undefined || (len !== a.quote.length && !a.quoteHash)) {
      // stored before the context was: only a text that occurs once has one place, and
      // where it is not where it was, the one commented on may as well be gone
      const found = kept(use.found, a.quote, () => occurrences(text, a.quote));
      if (found.length !== 1) return { lost: found.length ? 'unclear' : 'gone' };
      const from = found[0];
      return { from, to: from + a.quote.length, ...(len !== a.quote.length ? { partial: true as const } : {}), ...(from !== a.from ? { guess: true as const } : {}) };
    }
    const { known, held } = inHistory(a);
    const all = spots(text, a, before, after, use, held !== -1);
    const twin = a.twin ?? 0;
    if (held !== -1) {
      // A pull is told to the document as a comparison of two texts, which can
      // take new text for the old beside it: no other place may fit better, and
      // better than any did when the comment was made.
      const here = Math.max(all.find((s) => s.has && s.from === held)?.score ?? 0, twin + (1 - twin) * LEAD);
      return all.some((s) => s.has && s.from !== held && s.score >= here) ? { lost: 'unclear' } : settle(a, held, true);
    }
    if (!known && a.alone) {
      // Its neighbours may be as good as alike. The text on either side is there to the letter
      // in one place, was in no other then, and no other place fits better than any did.
      const most = twin + (1 - twin) * LEAD;
      const same = all.filter((s) => s.has && text.endsWith(before, s.from) && text.startsWith(after, s.to));
      // With only blanks between, a place without the text is no other one: the text around it is the same.
      const beside = (s: Spot, { from, to } = same[0]) => !s.has && !text.slice(Math.min(to, s.from), Math.max(from, s.to)).trim();
      if (same.length === 1 && !all.some((s) => s !== same[0] && s.score > most && !beside(s))) return settle(a, same[0].from);
    }
    const near = (s: Spot) => !known || (s.from < known.hi && s.to > known.lo);
    const best = all.reduce<Spot | null>((m, s) => (s.has && near(s) && (!m || s.score > m.score) ? s : m), null);
    if (!best) return changed(a, known);
    const keep = twin > 0 ? KEEP : KEEP / (1 + len / 100);
    const rival = all.reduce<Spot | null>((m, s) => (s !== best && (!m || s.score > m.score) ? s : m), null);
    if (best.score < twin + (1 - twin) * keep) return { lost: all.filter((s) => s.has).length > 1 && twin > 0 ? 'unclear' : 'gone' };
    if (rival && best.score - rival.score <= (1 - twin) * LEAD) return { lost: rival.has || twin > 0 ? 'unclear' : 'gone' };
    return settle(a, best.from);
  };
  return { place, glance, anchor: (from, to) => makeAnchor(text, from, to, use) };
}

/** One comment's place in `text` (Locator.place). */
export const locate = (text: string, a: Anchor, history?: () => Y.Text | null): Place => locator(text, history).place(a);
