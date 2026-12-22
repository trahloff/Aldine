/**
 * How a tab names its file next to the others. The parts spell the path in
 * this order; the `Cut` and `Rest` ones are given up first when the strip is
 * short of room, the `Kept` ones hold what tells the file from the other open ones.
 */
export interface TabParts {
  dirCut: string;
  dirKept: string;
  dirRest: string;
  baseCut: string;
  baseKept: string;
  /** The room, in `ch`, that shows the name as different from every other; null for the whole path. */
  need: number | null;
}

/** A shorter shared beginning is not worth cutting. */
const SHARED_MIN = 4;
/** How far back a kept part starts to begin with a whole word. */
const WORD_BACK = 12;
/** Characters shown from the first one that differs, when what comes before it is cut. */
const PAST_DIFFERENCE = 4;
/** A cut part shrinks to a letter and its ellipsis, 1.4em. */
const CUT = 2.3;
/** The ellipsis at the end of a name with nothing cut, 1em. */
const ELLIPSIS = 1.7;

const split = (path: string): [string, string] => {
  const at = path.lastIndexOf('/') + 1;
  return [path.slice(0, at), path.slice(at)];
};

/** About how wide `text` is in a proportional UI font, in `ch`; rather too wide than too narrow. */
function widthOf(text: string): number {
  let w = 0;
  for (const c of text) w += /[MW@%mw]/.test(c) ? 1.5 : /[A-Z]/.test(c) ? 1.2 : /[fijlrt.,'|!() ]/.test(c) ? 0.62 : c > '\u024F' ? 2 : 0.98;
  return w;
}

function sharedStart(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/** `at`, or the character after it when it is between the halves of a surrogate pair. */
const wholeChar = (s: string, at: number) => (/[\uDC00-\uDFFF]/.test(s[at] ?? '') ? at + 1 : at);

/** The start of the word `at` is in, or `at` itself in a very long word. */
function wordStart(s: string, at: number): number {
  // "data.tex" beside "data.bib": the ending keeps its dot
  if (s[at - 1] === '.') return at - 1;
  // "chapter10" beside "chapter1": its number is a word too
  for (let i = at; i > 0 && at - i <= WORD_BACK; i--) if (/[-_ /]/.test(s[i - 1]) || /\D\d/.test(s.slice(i - 1, i + 1))) return i;
  if (at <= WORD_BACK) return 0;
  return /[\uDC00-\uDFFF]/.test(s[at] ?? '') ? at - 1 : at;
}

/** The start of the word before the one at `at`, else 0. */
function wordBefore(s: string, at: number): number {
  for (let i = at - 1; i > 0; i--) if (/[-_ /]/.test(s[i - 1])) return i;
  return 0;
}

const longestShared = (name: string, names: readonly string[]) => Math.max(0, ...names.map((n) => sharedStart(name, n)));

/** Where the part of `name` starts that no other of `names` has; 0 when its beginning is its own. */
function keepFrom(name: string, names: readonly string[]): number {
  const differs = longestShared(name, names);
  if (differs < SHARED_MIN) return 0;
  let start = wordStart(name, differs);
  // "1.tex" says little when more comes before it: take in the word before
  const back = wordBefore(name, start);
  if (/^[^-_./ ]{1,2}([./]|$)/.test(name.slice(start)) && back >= SHARED_MIN) start = back;
  while (start > 0 && names.some((n) => n.endsWith(name.slice(start)))) start = wordBefore(name, start);
  return start < SHARED_MIN ? 0 : start;
}

/** The last folders of `dir` that no other of `dirs` ends with. */
function folderFrom(dir: string, dirs: readonly string[]): number {
  let start = dir.length;
  do start = start > 1 ? dir.lastIndexOf('/', start - 2) + 1 : 0;
  while (start > 0 && dirs.some((d) => `/${d}`.endsWith(`/${dir.slice(start)}`)));
  return start;
}

/** The part of `dir` that tells it from `dirs`, the other folders with a file of this name: [start, end]. */
function folderPart(dir: string, dirs: readonly string[]): [number, number] {
  if (!dirs.length || !dir) return [dir.length, dir.length];
  const from = folderFrom(dir, dirs);
  const own = dir.slice(from);
  // compared from the same folder on: two folders deeper is another name
  const start = from + keepFrom(own, dirs.map((d) => d.slice(folderFrom(d, [dir, ...dirs.filter((x) => x !== d)]))));
  const kept = dir.slice(start);
  if (dirs.some((d) => d.endsWith(kept))) return [from, dir.length];
  // up to where no other folder reads the same from any of its words on
  let same = 0;
  for (const d of dirs) for (let i = 0; i < d.length; i++) if (i === 0 || /[-_ /]/.test(d[i - 1])) same = Math.max(same, sharedStart(kept, d.slice(i)));
  const end = wholeChar(kept, same + PAST_DIFFERENCE);
  // the "/" and a letter or two are no wider than the ellipsis in their place
  return [start, end > kept.length - 3 ? dir.length : start + end];
}

export function tabParts(paths: readonly string[]): Map<string, TabParts> {
  const all = paths.map(split);
  const cut = paths.map((path, i) => {
    const [dir, base] = all[i];
    const names = all.map(([, b]) => b).filter((b) => b !== base);
    const start = keepFrom(base, names);
    const [from, to] = folderPart(dir, all.filter(([d, b]) => b === base && d !== dir).map(([d]) => d));
    return { dirCut: dir.slice(0, from), dirKept: dir.slice(from, to), dirRest: dir.slice(to), baseCut: base.slice(0, start), baseKept: base.slice(start), differs: from < to && !start ? 0 : longestShared(base, names) - start };
  });
  const shown = cut.map((p) => p.dirKept + p.baseKept);
  return new Map(paths.map((path, i): [string, TabParts] => {
    const { differs, ...p } = cut[i];
    const same = longestShared(shown[i], shown.filter((_, j) => j !== i));
    const trimmed = p.dirKept || p.baseCut;
    const base = p.baseKept.slice(0, wholeChar(p.baseKept, Math.max(same - p.dirKept.length, differs, 0) + (trimmed ? PAST_DIFFERENCE : 1)));
    if (p.dirKept + base === path) return [path, { ...p, need: null }];
    const cuts = [p.dirCut && p.dirKept, p.dirRest, p.baseCut].filter(Boolean).length;
    const room = widthOf(p.dirKept + base) + cuts * CUT + (!trimmed && base !== p.baseKept ? ELLIPSIS : 0);
    return [path, { ...p, need: Math.ceil(room * 10) / 10 }];
  }));
}
