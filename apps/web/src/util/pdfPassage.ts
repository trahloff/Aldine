/**
 * From a passage selected in the PDF to its place in the source. SyncTeX
 * names a line at best, and a paragraph is often one line, so the words
 * decide: the source is read without its commands, and the PDF without its
 * line breaks, ligatures and hyphens. What only one side has (a formula, a
 * reference's number, a \label) is skipped over.
 */

/** Selected text of the PDF, with what stands around it on the page. */
export interface Passage { before: string; text: string; after: string }

interface Word { w: string; from: number; to: number }

/** Words on each side that tell two equal passages apart. */
const AROUND = 12;
/** How many words of the source may lie between two that follow each other in the PDF. */
const GAP = 8;
/** What part of the selected words must be in the source, in their order. */
const ENOUGH = 0.6;
const MAX_TRIES = 200;

const plain = (s: string) => s.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

/** A word of the PDF, one hyphenated at the end of a line included. */
const PDF_WORD = /[\p{L}\p{N}\p{M}]+(?:[-\u00ad\u2010]\s*\n\s*\p{Ll}[\p{L}\p{N}\p{M}]*)?/gu;
/** A word of the source, an accent written as a command included. */
const TEX_WORD = /(?:\{?\\["'`^~=.]\{?\p{L}\}?\}?|[\p{L}\p{N}\p{M}])+/gu;

function words(text: string, re: RegExp): Word[] {
  const out: Word[] = [];
  for (const m of text.matchAll(re)) {
    const w = plain(m[0]);
    if (w) out.push({ w, from: m.index, to: m.index + m[0].length });
  }
  return out;
}

/** The source with its comments and command names blanked, every offset kept. */
const readable = (source: string) => source
  .replace(/(^|[^\\])%[^\n]*/g, (all, lead: string) => lead + ' '.repeat(all.length - lead.length))
  .replace(/\\[A-Za-z@]+\*?/g, (c) => ' '.repeat(c.length));

/** The range of `source` that `p` was typeset from, nearest to `line` (1-based)
 *  where several fit alike; null when it is not there. Whole words only. */
export function findPassage(source: string, p: Passage, line: number): { from: number; to: number } | null {
  const start = p.before.length, end = start + p.text.length;
  const all = words(p.before + p.text + p.after, PDF_WORD);
  const first = all.findIndex((x) => x.to > start && x.from < end);
  if (first === -1) return null;
  let last = first;
  while (last + 1 < all.length && all[last + 1].from < end) last++;
  const lo = Math.max(0, first - AROUND);
  const want = all.slice(lo, last + 1 + AROUND);
  const a = first - lo, b = last - lo;

  const src = words(readable(source), TEX_WORD);
  const at = new Map<string, number[]>();
  src.forEach((x, i) => { const list = at.get(x.w); if (list) list.push(i); else at.set(x.w, [i]); });
  let offset = 0;
  for (let n = 1; n < line && offset !== -1; n++) offset = source.indexOf('\n', offset) + 1 || -1;
  const home = offset === -1 ? source.length : offset;
  const far = (i: number) => Math.abs(src[i].from - home);

  /** Where in the source the words of `want` beyond `k` are, going `step` from the source word `i`. */
  const walk = (k: number, i: number, step: 1 | -1, hits: Map<number, number>) => {
    let j = i;
    for (let n = k + step; n >= 0 && n < want.length; n += step) {
      for (let g = 1; g <= GAP; g++) {
        const s = src[j + g * step];
        if (!s) break;
        if (s.w !== want[n].w) continue;
        // a short word a few words on is likely another one: its neighbour has to follow
        if (g > 1 && s.w.length < 5 && want[n + step] && src[j + (g + 1) * step]?.w !== want[n + step].w) continue;
        j += g * step;
        hits.set(n, j);
        break;
      }
    }
  };

  const keys = Array.from({ length: b - a + 1 }, (_, n) => a + n)
    .filter((k) => at.has(want[k].w))
    .sort((x, y) => at.get(want[x].w)!.length - at.get(want[y].w)!.length)
    .slice(0, 3);
  let best: { from: number; to: number; score: number; far: number } | null = null;
  for (const k of keys) {
    for (const i of [...at.get(want[k].w)!].sort((x, y) => far(x) - far(y)).slice(0, MAX_TRIES)) {
      const hits = new Map([[k, i]]);
      walk(k, i, 1, hits);
      walk(k, i, -1, hits);
      const own = [...hits].filter(([n]) => n >= a && n <= b).map(([, j]) => j);
      if (own.length < ENOUGH * (b - a + 1)) continue;
      const score = 2 * own.length + (hits.size - own.length);
      if (best && (score < best.score || (score === best.score && far(i) >= best.far))) continue;
      best = { from: src[Math.min(...own)].from, to: src[Math.max(...own)].to, score, far: far(i) };
    }
  }
  if (!best) return null;
  const stop = /[.,;:!?]$/.exec(p.text.trimEnd())?.[0];
  return { from: best.from, to: best.to + (stop && source[best.to] === stop ? 1 : 0) };
}
