/**
 * The check on a marked-up PDF: every word in it must be in the PDF of the
 * earlier or of the current version. Reading the source (switchedoff.ts)
 * cannot prove that no switched-off note was printed; this looks at what was.
 *
 * Words are compared by their letters: without case, accents, digits and
 * punctuation, since numbers move when text does. Text from a PDF is not the
 * text that was typeset: words are hyphenated at line ends, a break can fall
 * at the end of a column or page, letters set apart come as pieces, and a
 * deleted word can touch the one that replaces it. A word counts as unknown
 * only if none of that explains it.
 */

export interface UnknownWords { page: number; words: string[] }

/** Shorter runs of letters are formulas and pieces more often than words. */
const MIN = 3;
const HYPHEN = '[-\\u2010\\u2011]';
/** Scripts that put no blanks between words. */
const NO_BLANKS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu;

const plain = (s: string) => s.replace(/\u00ad/g, '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const WORD = /\p{L}+/gu;
/** A hyphenated word at a line end in one piece. */
const joined = (s: string) => s.replace(new RegExp(`(\\p{L})${HYPHEN}[ \\t]*\\n\\s*(?=\\p{L})`, 'gu'), '$1');

interface Known {
  words: Set<string>;
  /** Words without their first letter, which may be a footnote's. */
  noted: Set<string>;
  /** First parts of words hyphenated at a line end, and what begins a line. */
  heads: Set<string>;
  tails: Set<string>;
  /** The letters of the text in one string, with where words start and end in it. */
  letters: string;
  starts: Set<number>;
  ends: Set<number>;
}

function read(pages: string[]): Known {
  const text = plain(pages.join('\n'));
  const k: Known = { words: new Set(), noted: new Set(), heads: new Set(), tails: new Set(), letters: '', starts: new Set(), ends: new Set() };
  for (const [w] of text.matchAll(WORD)) k.words.add(w);
  for (const m of text.matchAll(new RegExp(`(\\p{L}+)${HYPHEN}[ \\t]*(?=\\n|$)`, 'gu'))) k.heads.add(m[1]);
  for (const m of text.matchAll(/(?:^|\n)[ \t]*(\p{L}+)/gu)) k.tails.add(m[1]);
  const parts: string[] = [];
  let at = 0;
  for (const [w] of joined(text).matchAll(WORD)) {
    k.words.add(w);
    k.starts.add(at);
    at += w.length;
    k.ends.add(at);
    parts.push(w);
  }
  k.letters = parts.join('');
  for (const w of k.words) if (w.length > MIN) k.noted.add(w.slice(1));
  return k;
}

/** Whether `w` is one or more whole words of the text in a row, or, for a piece of a broken word, the beginning or end of one. */
function inARow(w: string, k: Known, piece: boolean): boolean {
  for (let at = k.letters.indexOf(w); at >= 0; at = k.letters.indexOf(w, at + 1)) {
    const starts = k.starts.has(at);
    const ends = k.ends.has(at + w.length);
    if ((starts && ends) || (piece && (starts || ends))) return true;
  }
  return false;
}

function splits(w: string, test: (a: string, b: string) => boolean): boolean {
  for (let n = 1; n < w.length; n++) if (test(w.slice(0, n), w.slice(n))) return true;
  return false;
}

/** Whether `w` is known words set without a blank between them: deleted text can touch what replaces it on both sides. */
function runTogether(w: string, has: (word: string) => boolean): boolean {
  if (w.length > 100) return false;
  const reached = [true];
  for (let to = MIN; to <= w.length; to++) {
    for (let from = 0; from <= to - MIN && !reached[to]; from++) reached[to] = !!reached[from] && has(w.slice(from, to));
  }
  return !!reached[w.length];
}

/**
 * The words of `marked` that neither other PDF has, by page. Null: the PDFs
 * are written in a way that says nothing about their words.
 */
export function unknownWords(marked: string[], others: string[][]): UnknownWords[] | null {
  const known = others.map(read);
  const has = (w: string) => known.some((k) => k.words.has(w));
  const explained = new Map<string, boolean>();
  const explain = (w: string, piece: boolean): boolean => {
    if (has(w)) return true;
    const key = piece ? `${w}-` : w;
    let ok = explained.get(key);
    if (ok === undefined) {
      ok = known.some((k) => inARow(w, k, piece))
        // a footnote's letter right before its text or after a word
        || (w.length > MIN && (has(w.slice(1)) || has(w.slice(0, -1)) || known.some((k) => k.noted.has(w.slice(1)))))
        || splits(w, (a, b) => known.some((k) => k.heads.has(a) && k.tails.has(b)))
        || runTogether(w, has);
      explained.set(key, ok);
    }
    return ok;
  };
  let letters = 0;
  let unread = 0;
  let checked = 0;
  let unknown = 0;
  const out: UnknownWords[] = [];
  marked.forEach((page, n) => {
    const spaced = page.replace(NO_BLANKS, () => { unread++; return ' '; });
    const shown = spaced.replace(/\u00ad/g, '').normalize('NFKC');
    const found = new Map<string, string>();
    for (const m of joined(shown).matchAll(/[\p{L}\p{M}]+/gu)) {
      const w = plain(m[0]).replace(/\P{L}/gu, '');
      letters += w.length;
      if (w.length < MIN) continue;
      checked++;
      if (explain(w, false)) continue;
      // two letters are enough where the spelling shows the seam: RF deleted and set again, RFRF, or a new word begins with a capital
      if (splits(m[0], (a, b) => a.length > 1 && b.length > 1 && (plain(a) === plain(b) || /^\p{Lu}+$/u.test(a + b) || (/\p{Ll}$/u.test(a) && /^\p{Lu}/u.test(b))) && has(plain(a)) && has(plain(b)))) continue;
      // the join may be wrong (well-known), or the rest of the word be on another line, column or page
      const i = m.index;
      const text = joined(shown);
      const edge = /(?:^|\n)[ \t]*$/.test(text.slice(Math.max(0, i - 40), i)) || new RegExp(`^${HYPHEN}?[ \\t]*(?:\\n|$)`).test(text.slice(i + m[0].length, i + m[0].length + 10));
      if (edge && explain(w, true)) continue;
      if (splits(w, (a, b) => explain(a, true) && explain(b, true) && shownBroken(shown, a, b))) continue;
      unknown++;
      if (!found.has(w)) found.set(w, m[0]);
    }
    if (found.size) out.push({ page: n + 1, words: [...found.values()] });
  });
  // glyphs without a meaning, or a script without blanks: most of the text was not compared; no words at all: nothing was
  if (unread > letters / 4 || (checked >= 20 && unknown > checked / 4) || !letters || !known.every((k) => k.words.size > 0)) return null;
  return out;
}

/** Whether `a` and `b` are the two halves of a word broken at a line end in `text`. */
function shownBroken(text: string, a: string, b: string): boolean {
  return new RegExp(`${a}${HYPHEN}[ \\t]*\\n\\s*${b}`, 'u').test(plain(text));
}
