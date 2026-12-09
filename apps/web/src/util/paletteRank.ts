/**
 * How the command palette matches and orders what is typed. Only the title
 * (and a command's own keywords) is searched, never its section heading, so
 * "op" does not match every row under "Open". Lower scores rank higher: a
 * whole word of the title, then a whole keyword, then the start of a word in
 * the title ("compile" is Typeset's keyword before it is the start of
 * "compiler" in Project settings).
 */

export interface Rankable { title: string; group?: string; keywords?: string; detail?: string }
export interface Section<T> { group: string; items: T[] }

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();
const isWordStart = (t: string, i: number) => i === 0 || !/[\p{L}\p{N}]/u.test(t[i - 1]);
const isWordEnd = (t: string, i: number) => i >= t.length || !/[\p{L}\p{N}]/u.test(t[i]);
/** A whole word of the title scores under 1 (its offset / 1000), a whole
 *  keyword 1, the start of a title word from 2. */
const WHOLE_KEYWORD = 1;
const WORD_PREFIX = 2;
/** Every word typed, some in the title and some in the keywords: below a scattered match. */
const SPLIT_WORDS = 300;

/** The sum of the gaps of the tightest in-order match that starts at a word, or null. */
function subsequence(q: string, t: string): number | null {
  let best: number | null = null;
  for (let start = t.indexOf(q[0]); start >= 0; start = t.indexOf(q[0], start + 1)) {
    if (!isWordStart(t, start)) continue;
    let gaps = 0;
    let at = start;
    let ok = true;
    for (let k = 1; k < q.length; k++) {
      const next = t.indexOf(q[k], at + 1);
      if (next < 0) { ok = false; break; }
      gaps += next - at - 1;
      at = next;
    }
    if (ok && (best === null || gaps < best)) best = gaps;
  }
  return best;
}

function textScore(q: string, text: string): number | null {
  const t = fold(text);
  let best: number | null = null;
  for (let at = t.indexOf(q); at >= 0; at = t.indexOf(q, at + 1)) {
    const s = (isWordStart(t, at) ? (isWordEnd(t, at + q.length) ? 0 : WORD_PREFIX) : 10) + at / 1000;
    if (best === null || s < best) best = s;
  }
  if (best !== null) return best;
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => t.includes(w))) return 20 + words.reduce((n, w) => n + t.indexOf(w), 0) / 1000;
  const compact = q.replace(/\s+/g, '');
  const gaps = compact ? subsequence(compact, t) : null;
  return gaps === null ? null : 100 + gaps;
}

/** How well `query` matches: 0 for nothing typed, null for no match. */
export function matchScore(query: string, title: string, keywords?: string): number | null {
  const q = fold(query.trim());
  if (!q) return 0;
  const s = textScore(q, title);
  const k = keywords ? textScore(q, keywords) : null;
  const viaKeyword = k === null ? null : k < 1 ? WHOLE_KEYWORD : 50 + k;
  if (s === null && viaKeyword === null && keywords) {
    // the words split between the title and its keywords ("hide lines changed")
    const words = q.split(/\s+/).filter(Boolean);
    const all = fold(`${title} ${keywords}`);
    // each word where a word of the title or keywords starts, so "lines" never matches inside "splines"
    const atWord = (w: string) => {
      for (let i = all.indexOf(w); i >= 0; i = all.indexOf(w, i + 1)) if (i === 0 || !/[\p{L}\p{N}]/u.test(all[i - 1])) return true;
      return false;
    };
    return words.length > 1 && words.every(atWord) ? SPLIT_WORDS : null;
  }
  if (s === null) return viaKeyword;
  return viaKeyword === null ? s : Math.min(s, viaKeyword);
}

/**
 * Matching commands in sections. A section ranks by its best match; on a tie
 * (always, before anything is typed) `groupOrder` decides, then the order in
 * which sections first appear. Within a section, the better match first.
 *
 * At most `limit` rows in all, and every section keeps a few of them, so a
 * long first section cannot push the others out. Before anything is typed a
 * section shows at most `idleSectionLimit` rows.
 */
export function rankCommands<T extends Rankable>(
  commands: readonly T[],
  query: string,
  groupOrder: readonly string[] = [],
  limit = 60,
  idleSectionLimit = Infinity,
): Section<T>[] {
  const groups = new Map<string, { best: number; first: number; rows: { c: T; score: number; i: number }[] }>();
  commands.forEach((c, i) => {
    const score = matchScore(query, c.title, c.detail ? `${c.keywords ?? ''} ${c.detail}` : c.keywords);
    if (score === null) return;
    const name = c.group ?? '';
    const g = groups.get(name) ?? { best: Infinity, first: i, rows: [] };
    g.best = Math.min(g.best, score);
    g.rows.push({ c, score, i });
    groups.set(name, g);
  });
  const rank = (name: string) => { const at = groupOrder.indexOf(name); return at < 0 ? Infinity : at; };
  const ordered = [...groups.entries()].sort(([an, a], [bn, b]) => (a.best - b.best) || (rank(an) - rank(bn)) || (a.first - b.first));
  const idle = !query.trim();
  const sections = ordered.map(([group, g]) => ({
    group,
    rows: g.rows.sort((a, b) => (a.score - b.score) || (a.i - b.i)).slice(0, idle ? idleSectionLimit : undefined).map((r) => r.c),
  }));
  const floor = sections.length ? Math.min(3, Math.floor(limit / sections.length)) : 0;
  const kept = sections.map((s) => Math.min(s.rows.length, floor));
  let left = limit - kept.reduce((n, k) => n + k, 0);
  const out: Section<T>[] = [];
  sections.forEach((s, n) => {
    const extra = Math.min(s.rows.length - kept[n], left);
    left -= extra;
    const items = s.rows.slice(0, kept[n] + extra);
    if (items.length) out.push({ group: s.group, items });
  });
  return out;
}

/** The title folded letter by letter, with where each folded letter came from:
 *  a letter whose diacritic folds away stays one letter. */
function foldMapped(title: string): { t: string; at: number[] } {
  let t = '';
  const at: number[] = [];
  let i = 0;
  for (const ch of title) {
    const f = fold(ch);
    for (let k = 0; k < f.length; k++) { t += f[k]; at.push(i); }
    i += ch.length;
  }
  return { t, at };
}

/**
 * Which letters of `title` the query matched, as [start, end) ranges in the
 * title, for the palette to set in bold; empty when only a keyword matched.
 * The same order of tries as textScore: the best whole run, every word, the
 * tightest in-order letters from a word start.
 */
export function matchedRanges(query: string, title: string): [number, number][] {
  const q = fold(query.trim());
  if (!q) return [];
  const { t, at } = foldMapped(title);
  const charEnd = (i: number) => i + (title.codePointAt(i)! > 0xffff ? 2 : 1);
  const span = (from: number, len: number): [number, number] => [at[from], charEnd(at[from + len - 1])];
  let best: { at: number; s: number } | null = null;
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + 1)) {
    const s = isWordStart(t, i) ? (isWordEnd(t, i + q.length) ? 0 : WORD_PREFIX) : 10;
    if (!best || s < best.s) best = { at: i, s };
  }
  if (best) return [span(best.at, q.length)];
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => t.includes(w))) return merge(words.map((w) => span(t.indexOf(w), w.length)));
  const compact = q.replace(/\s+/g, '');
  let pick: number[] | null = null;
  let gapsBest = Infinity;
  for (let start = t.indexOf(compact[0]); start >= 0; start = t.indexOf(compact[0], start + 1)) {
    if (!isWordStart(t, start)) continue;
    const got = [start];
    let gaps = 0;
    for (let k = 1; k < compact.length; k++) {
      const next = t.indexOf(compact[k], got[k - 1] + 1);
      if (next < 0) { gaps = Infinity; break; }
      gaps += next - got[k - 1] - 1;
      got.push(next);
    }
    if (gaps < gapsBest) { gapsBest = gaps; pick = got; }
  }
  return pick ? merge(pick.map((i) => span(i, 1))) : [];
}

function merge(ranges: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const r of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

export interface IdleCommand extends Rankable { id: string; setting?: boolean; noRecent?: boolean }

/**
 * The palette before anything is typed: what was run from it last (newest
 * first, at most `recentMax`), then the suggested verbs not already listed.
 * Settings toggles wait for a query: a row that flips a setting is not a
 * place to start from. Neither is one marked `noRecent` (it deletes, renames
 * or acts on what is open): ⌘K ↵ must never run it.
 */
export function idleSections<T extends IdleCommand>(commands: readonly T[], recent: readonly string[], suggested: readonly string[], recentMax = 5): Section<T>[] {
  const byId = new Map(commands.map((c) => [c.id, c]));
  const pick = (ids: readonly string[], skip: Set<string>, max: number) => {
    const out: T[] = [];
    for (const id of ids) {
      const c = byId.get(id);
      if (!c || c.setting || c.noRecent || skip.has(id) || out.length >= max) continue;
      skip.add(id);
      out.push(c);
    }
    return out;
  };
  const seen = new Set<string>();
  const sections: Section<T>[] = [
    { group: 'Recent', items: pick(recent, seen, recentMax) },
    { group: 'Suggested', items: pick(suggested, seen, Infinity) },
  ];
  return sections.filter((s) => s.items.length);
}

/** `id` first in a recent list, without repeats, at most `max` long. */
export function pushRecent(list: readonly string[], id: string, max = 20): string[] {
  return [id, ...list.filter((x) => x !== id)].slice(0, max);
}
