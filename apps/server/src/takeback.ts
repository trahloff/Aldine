import { matchLines, splitLines } from './textdiff.js';

/**
 * Taking a change back out of a text that was edited since, word by word.
 *
 * `after` is the text the change left, `before` the one it found, `now` what
 * the text says today. git answers per line, and a paragraph is one line in
 * most papers, so one word typed anywhere in it blocks the whole undo.
 *
 * The result is `now` with unedited words replaced and nothing else: what was
 * typed since is never part of a replaced range, so it cannot be lost. A
 * passage whose own words were edited since is left as it is.
 */

/** `after`[from, to) was `insert` before the change. */
export interface Part { from: number; to: number; insert: string }

/** Token edit distance past which a run of changed lines is one part. */
const MAX_TOKEN_EDITS = 1000;
const MAX_LINE_EDITS = 1000;

const TOKEN = /\\[\p{L}@]+\*?|\\[^\n]|[\p{L}\p{N}\p{M}_]+(?:(?:[-'’]|\.(?=\p{N}))[\p{L}\p{N}\p{M}_]+)*|\r?\n|[^\S\r\n]+|[^]/gu;
const tokens = (s: string): string[] => s.match(TOKEN) ?? [];
const WORD = /[\p{L}\p{N}\p{M}_]/u;
/** The words of a text, commands included. */
export const wordsOf = (s: string): string[] => tokens(s).filter((t) => WORD.test(t));

type Match = (a: string[], b: string[]) => Array<[number, number]> | null;
const matcher = (cap: number): Match => (a, b) => {
  const ids = new Map<string, number>();
  const id = (t: string) => { let v = ids.get(t); if (v === undefined) ids.set(t, v = ids.size); return v; };
  return matchLines(a.map(id), b.map(id), cap);
};

/** The runs of pieces that differ, as parts at `base` + their offset; one for all of it past the cap. */
function runs(a: string[], b: string[], base: number, match: Match): Part[] {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const x = a.slice(p, a.length - s), y = b.slice(p, b.length - s);
  if (!x.length && !y.length) return [];
  const out: Part[] = [];
  let i = 0, j = 0, at = base + a.slice(0, p).reduce((n, t) => n + t.length, 0);
  const flush = (toI: number, toJ: number) => {
    const len = x.slice(i, toI).reduce((n, t) => n + t.length, 0);
    if (toI > i || toJ > j) out.push({ from: at, to: at + len, insert: y.slice(j, toJ).join('') });
    at += len;
  };
  for (const [mi, mj] of (x.length && y.length && match(x, y)) || []) {
    flush(mi, mj);
    at += x[mi].length;
    i = mi + 1;
    j = mj + 1;
  }
  flush(x.length, y.length);
  return out;
}

const size = (a: string, h: Part) => Math.max(wordsOf(a.slice(h.from, h.to)).length, wordsOf(h.insert).length);

/** Changed words past which a sentence that keeps no more than it changes counts as rewritten. */
const REWRITTEN = 4;

/**
 * A rewritten sentence keeps an "of" or a "the" by chance. Undoing the words
 * around it one by one would leave a sentence nobody wrote. So parts with no
 * word between them, or few words between long parts, are one passage, and so
 * are all those of a sentence in which more words changed than stayed.
 */
function joined(a: string, parts: Part[]): Part[] {
  const paragraphEnds = (x: Part, y: Part) => /\n[^\S\n]*\n/.test(a.slice(Math.max(0, x.to - 1), y.from));
  const one = (group: Part[]): Part => group.reduce((x, y) => ({ from: x.from, to: y.to, insert: x.insert + a.slice(x.to, y.from) + y.insert }));
  let list: Part[] = [];
  let group: Part[] = [];
  const close = () => {
    const changed = group.reduce((n, h) => n + size(a, h), 0);
    const kept = group.slice(1).reduce((n, h, i) => n + wordsOf(a.slice(group[i].to, h.from)).length, 0);
    if (group.length > 1 && changed >= REWRITTEN && changed >= kept) list.push(one(group));
    else list.push(...group);
  };
  for (const h of parts) {
    const last = group[group.length - 1];
    if (last && (paragraphEnds(last, h) || /[.!?]\s/.test(a.slice(last.to, h.from)))) { close(); group = []; }
    group.push(h);
  }
  close();
  for (;;) {
    const out: Part[] = [];
    for (const h of list) {
      const last = out[out.length - 1];
      const words = !last || paragraphEnds(last, h) ? Infinity : wordsOf(a.slice(last.to, h.from)).length;
      if (words === 0 || (words <= 3 && words * 2 <= Math.min(size(a, last), size(a, h)))) out[out.length - 1] = one([last, h]);
      else out.push(h);
    }
    if (out.length === list.length) return out;
    list = out;
  }
}

const tokenAt = (s: string, at: number): string => { TOKEN.lastIndex = at; const m = TOKEN.exec(s); return m && m.index === at ? m[0] : ''; };

/** An addition or a removal often fits at several offsets; the last one is taken, for both sides alike. */
function settled(a: string, parts: Part[]): Part[] {
  const out = [...parts];
  for (let i = out.length - 1; i >= 0; i--) {
    let h = out[i];
    const end = out[i + 1]?.from ?? a.length;
    if (h.insert && h.to > h.from) continue;
    for (;;) {
      const next = tokenAt(a, h.to);
      if (!next || h.to + next.length > end || next !== tokenAt(h.insert || a, h.insert ? 0 : h.from)) break;
      h = { from: h.from + next.length, to: h.to + next.length, insert: h.insert && h.insert.slice(next.length) + next };
    }
    out[i] = h;
  }
  return out;
}

/** What turns `a` into `b`, by words, ascending and disjoint, in `a`'s offsets. */
export function partsBetween(a: string, b: string): Part[] {
  if (a === b) return [];
  const byWord = runs(splitLines(a), splitLines(b), 0, matcher(MAX_LINE_EDITS))
    .flatMap((r) => runs(tokens(a.slice(r.from, r.to)), tokens(r.insert), r.from, matcher(MAX_TOKEN_EDITS)));
  return settled(a, joined(a, byWord));
}

export interface TakenBack {
  text: string;
  /** What was replaced, in `now`'s offsets. */
  edits: Part[];
  /** Parts that stay, by index, with their place in `text`. `moved`: the words are elsewhere now. */
  left: Array<{ part: number; from: number; to: number; moved?: true }>;
  /** Parts taken back here; one that was undone already is in neither list. */
  done: number[];
}

/** Words a moved text needs before it is looked for. */
const MOVED_WORDS = 4;

/** `now` with `parts` (undoing a change that left `after`) taken back where nobody edited them since. `keep`: parts to leave. */
export function takeBack(after: string, parts: Part[], now: string, keep: (part: number) => boolean = () => false): TakenBack {
  const since = partsBetween(after, now);
  const edits: Part[] = [];
  const left: TakenBack['left'] = [];
  const done: number[] = [];
  /** Where after[at] is in `now`; an addition right at `at` comes before it when `past`. */
  const place = (at: number, past: boolean): number => {
    let shift = 0;
    for (const o of since) {
      if (o.to > at || (o.to === at && o.from === at && !past)) break;
      shift += o.insert.length - (o.to - o.from);
    }
    return at + shift;
  };
  parts.forEach((u, part) => {
    let { from, to } = u;
    let blocked = keep(part), gone = false;
    const touching: Part[] = [];
    for (const o of since) {
      if (o.to < from || o.from > to) continue;
      if (o.from === u.from && o.to === u.to && o.insert === u.insert) { gone = true; break; }
      const adds = o.from === o.to;
      if (from === to) {
        if (adds ? o.from === from : o.from < from && from < o.to) { blocked = true; touching.push(o); }
      } else if (adds) {
        if (o.from === from && !u.insert && !o.insert.endsWith('\n')) {
          // what was typed in front of an added line needs the line end the addition brought
          const space = /\s*$/.exec(after.slice(from, to))![0];
          if (space.includes('\n')) to -= space.length;
        }
        if (o.from <= from || o.from >= to) continue;
        // typed before or after all the words of an addition: only the space around it is shared
        if (!u.insert && !after.slice(o.from, to).trim()) to = o.from;
        else if (!u.insert && !after.slice(from, o.from).trim()) from = o.from;
        else { blocked = true; touching.push(o); }
      } else if (Math.max(from, o.from) < Math.min(to, o.to)) {
        if (!u.insert && !o.insert && o.from <= from && o.to >= to) { gone = true; break; }
        blocked = true;
        touching.push(o);
      }
    }
    if (gone) {
      const words = u.insert ? '' : after.slice(u.from, u.to).trim();
      const at = wordsOf(words).length >= MOVED_WORDS ? now.indexOf(words) : -1;
      if (at >= 0) left.push({ part, from: at, to: at + words.length, moved: true });
      return;
    }
    const start = place(from, true), end = start + (to - from);
    if (!blocked) {
      const l = now[start - 1] ?? '', r = now[end] ?? '';
      const fuses = (x: string, y: string) => WORD.test(x) && WORD.test(y);
      const met = l !== (after[from - 1] ?? '') || r !== (after[to] ?? '');
      if (met && (u.insert ? fuses(l, u.insert[0]) || fuses(u.insert[u.insert.length - 1], r) : fuses(l, r))) blocked = true;
    }
    if (!blocked) { edits.push({ from: start, to: end, insert: u.insert }); done.push(part); return; }
    const first = Math.min(u.from, ...touching.map((o) => o.from)), last = Math.max(u.to, ...touching.map((o) => o.to));
    const at = place(first, false);
    left.push({ part, from: at, to: Math.max(at, place(last, true)) });
  });
  return { text: applied(now, edits), edits, left: left.map((l) => ({ ...l, from: movedBy(edits, l.from), to: movedBy(edits, l.to) })), done };
}

function applied(text: string, edits: Part[]): string {
  let out = '', at = 0;
  for (const e of edits) { out += text.slice(at, e.from) + e.insert; at = e.to; }
  return out + text.slice(at);
}

/** Where an offset is once `edits` are made. */
export function movedBy(edits: Part[], at: number): number {
  let shift = 0;
  for (const e of edits) {
    if (e.from >= at) break;
    if (e.to > at) return e.from + shift;
    shift += e.insert.length - (e.to - e.from);
  }
  return at + shift;
}

/** What a piece of LaTeX opens and does not close: half of a pair must not be undone without the other. */
function opens(s: string): string {
  const plain = s.replace(/\\\\/g, '');
  const n = (re: RegExp) => (plain.match(re) ?? []).length;
  return [n(/(?<!\\)\{/g) - n(/(?<!\\)\}/g), n(/(?<!\\)\$/g) % 2, n(/\\begin\b/g) - n(/\\end\b/g), n(/\\\[/g) - n(/\\\]/g), n(/\\\(/g) - n(/\\\)/g)].join();
}
export const isHalf = (gone: string, back: string): boolean => opens(gone) !== opens(back);

/** Whether two texts are one that was moved: nearly all words of the shorter are in the longer. */
export function sameWords(a: string, b: string): boolean {
  const [x, y] = [wordsOf(a), wordsOf(b)].sort((p, q) => p.length - q.length);
  if (x.length < MOVED_WORDS || (x.length < 8 && x.length * 2 < y.length)) return false;
  const have = new Map<string, number>();
  for (const w of y) have.set(w, (have.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of x) { const n = have.get(w) ?? 0; if (n) { common++; have.set(w, n - 1); } }
  return common >= x.length * 0.8;
}

/** Whether `text` loads the file at `path`: \input{ch/intro}, \includegraphics{plot.pdf}. */
export function loads(text: string, path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const stem = name.lastIndexOf('.') > 0 ? name.slice(0, name.lastIndexOf('.')) : name;
  const quoted = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`[{,/]\\s*${quoted}(\\.\\w+)?\\s*[},]`).test(text);
}
