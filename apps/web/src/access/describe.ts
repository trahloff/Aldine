/**
 * Puts the description of a figure into the source, in a form that typesets
 * with or without Aldine, on an older TeX Live too. An empty one says that the
 * picture is only decoration.
 *
 *   \includegraphics[alt={…}]{…}          graphicx from September 2021 on
 *   \begin{tikzpicture}[alt/.try={…}]     PGF skips a key it does not know;
 *                                         LaTeX's own tagging takes it
 *   % !alt = …                            above the line, for all other
 *                                         pictures; plain words, not LaTeX
 *
 * `% !alt 2 = …` is about the second picture the line puts in, and
 * `% !alt figure = …` above \begin{figure} about all pictures of it. The compiler
 * reads the same forms (apps/compiler/access/README.md).
 */
export interface TextChange { from: number; to: number; insert: string }

export interface PicturePlace {
  /** 1-based; the text may have moved since the report. */
  line: number;
  /** The argument of \includegraphics as written. */
  graphic: string | null;
  kind: 'includegraphics' | 'drawing' | 'other';
  /** Which picture of its line, from 1; 0 is the whole figure that begins there. */
  nth: number;
  /** The line as it was typeset. */
  source: string | null;
  /** Which of the lines that read the same it is: many a paper has twenty times \begin{figure}[t]. */
  twin?: { nth: number; of: number } | null;
}
/** Options that would stop the paper (server accessible.ts). */
export type Avoid = Array<'graphicx' | 'tikz'>;

export type DescribePlan =
  | { changes: TextChange[]; line: number }
  /** gone: neither the picture nor its line is (still) in this file. already: it has a description, or is marked as decoration. */
  | { refused: 'gone' | 'already' };

const ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
  '{': '\\{', '}': '\\}', '%': '\\%', '#': '\\#', '&': '\\&', '_': '\\_', $: '\\$',
};

/** Plain words as LaTeX source on one line. */
export const altSource = (words: string): string =>
  // eslint-disable-next-line no-control-regex
  words.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().replace(/[\\~^{}%#&_$]/g, (c) => ESCAPES[c]);

interface Picture {
  kind: 'includegraphics' | 'tikz';
  /** After the command's name, star and overlay: where options would begin. */
  after: number;
  /** Inside the brackets; null without any. */
  options: { from: number; to: number } | null;
  /** What stands in each pair of brackets. */
  groups: Array<{ from: number; to: number }>;
  /** Two pairs of brackets: the corners of the picture, as the older graphics package takes them. No key can go in. */
  corners: boolean;
  /** Of \includegraphics. */
  argument: string | null;
  /** The lines it is on. */
  line: number;
  lastLine: number;
}

/** The end of a comment or a verbatim passage beginning at `i`, or -1. */
export function skipped(text: string, i: number): number {
  if (text[i] === '%') { const end = text.indexOf('\n', i); return end < 0 ? text.length : end; }
  if (text[i] !== '\\') return -1;
  const verb = /^\\verb\*?([^A-Za-z\s*])/.exec(text.slice(i, i + 8));
  if (verb) { const end = text.indexOf(verb[1], i + verb[0].length); return end < 0 ? text.length : end + 1; }
  const env = /^\\begin\{(verbatim\*?|Verbatim\*?|lstlisting|minted|comment|filecontents\*?)\}/.exec(text.slice(i, i + 32));
  if (env) { const close = `\\end{${env[1]}}`; const end = text.indexOf(close, i); return end < 0 ? text.length : end + close.length; }
  return -1;
}

/** The place after the bracket that closes the one at `i`, or -1. */
function closing(text: string, i: number): number {
  const close = text[i] === '[' ? ']' : '}';
  let depth = 0;
  for (let k = i + 1; k < text.length; k++) {
    const c = text[k];
    if (c === '\\') { k++; continue; }
    if (c === '%') { k = skipped(text, k) - 1; continue; }
    if (c === close && depth === 0) return k + 1;
    if (c === '{') depth++;
    else if (c === '}') { if (!depth) return -1; depth--; }
  }
  return -1;
}

/** Past spaces, one line end and comments, as TeX looks for the next argument. */
function pastBlank(text: string, i: number): number {
  for (;;) {
    const m = /^[ \t]*(?:\r?\n[ \t]*)?/.exec(text.slice(i, i + 400))!;
    i += m[0].length;
    if (text[i] !== '%') return i;
    i = skipped(text, i) + 1;
  }
}

/** The pictures whose options can be told from the text: \includegraphics, and the TikZ environments LaTeX gives an `alt`. */
export function picturesIn(text: string): Picture[] {
  const out: Picture[] = [];
  let line = 1;
  let counted = 0;
  const lineAt = (i: number) => { for (; counted < i; counted++) if (text[counted] === '\n') line++; return line; };
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\\' && text[i] !== '%') continue;
    const past = skipped(text, i);
    if (past >= 0) { i = past - 1; continue; }
    const tikz = /^\\begin\{(?:tikzpicture|circuitikz)\}/.exec(text.slice(i, i + 24));
    if (!tikz && (!text.startsWith('\\includegraphics', i) || /[A-Za-z@]/.test(text[i + 16] ?? ''))) { i++; continue; }
    let at = i + (tikz ? tikz[0].length : 16);
    if (!tikz) {
      if (text[at] === '*') at++;
      const overlay = /^<[^<>\n]*>/.exec(text.slice(at, at + 80));
      if (overlay) at += overlay[0].length;
    }
    const after = at;
    const groups: Picture['groups'] = [];
    let to = at;
    at = pastBlank(text, at);
    // what follows the options of a drawing after a space is the drawing
    while (text[at] === '[' && (!tikz || !groups.length || at === to)) {
      const end = closing(text, at);
      if (end < 0) break;
      groups.push({ from: at + 1, to: end - 1 });
      to = end;
      at = pastBlank(text, end);
    }
    let argument: string | null = null;
    if (!tikz) {
      if (text[at] !== '{') { i++; continue; }
      to = closing(text, at);
      if (to < 0) { i++; continue; }
      argument = text.slice(at + 1, to - 1);
    } else if (text[at] === '[' && !groups.length) { i++; continue; }
    out.push({ kind: tikz ? 'tikz' : 'includegraphics', after, options: groups[0] ?? null, groups, corners: !tikz && groups.length > 1, argument, line: lineAt(i), lastLine: lineAt(to) });
    i = to - 1;
  }
  return out;
}

/** The keys written here. */
const OWN_KEY = /^(alt|artifact)(\/\.try)?$/;
interface Key { from: number; to: number; name: string; value: string }
/** The options' keys, each from its first character to its last. */
function keysOf(text: string, from: number, to: number): Key[] {
  const out: Key[] = [];
  let start = from;
  let equals = -1;
  let depth = 0;
  const bare = (a: number, b: number) => text.slice(a, b).replace(/(^|[^\\])%[^\n]*(?:\n|$)/g, '$1');
  const push = (end: number) => {
    let a = start;
    for (;;) { const s = pastBlank(text, a); if (s === a || s >= end) break; a = s; }
    let b = end;
    while (b > a && /\s/.test(text[b - 1])) b--;
    const name = bare(a, equals < 0 ? end : equals).trim();
    if (name) out.push({ from: a, to: b, name, value: equals < 0 ? '' : bare(equals + 1, end).trim() });
    start = end + 1; equals = -1;
  };
  for (let k = from; k < to; k++) {
    const c = text[k];
    if (c === '\\') k++;
    else if (c === '%') k = skipped(text, k) - 1;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '=' && !depth && equals < 0) equals = k;
    else if (c === ',' && !depth) push(k);
  }
  push(to);
  return out;
}

const same = (a: string, b: string) => a.replace(/\s+/g, '') === b.replace(/\s+/g, '');
/** Commands and signs, and no words: no description, and no sign of decoration either. */
const wordless = (value: string) => /[^\s{}]/.test(value) && !/[\p{L}\p{N}]/u.test(value.replace(/\\[A-Za-z@]+/g, ''));
/** A line without the keys written here, which may have been added since it was typeset. */
const bareLine = (line: string) => line
  .replace(/(?:\balt(?:\/\.try)?=\{(?:[^{}\\]|\\.|\{[^{}]*\})*\}|\bartifact\/\.try)(?:,[ \t]*)?/g, '')
  .replace(/\[\s*\]/g, '').replace(/\s+/g, '');

/** The lines (from 0) that read as the one reported at `place`: that one alone when it can be told from its twins. */
export function linesOf(lines: string[], place: Pick<PicturePlace, 'source' | 'twin'>): number[] {
  const wanted = place.source === null ? '' : bareLine(place.source);
  const alike = wanted ? lines.flatMap((l, i) => (bareLine(l) === wanted ? [i] : [])) : [];
  // the nearest is another one once descriptions above have moved the lines
  return place.twin && place.twin.of === alike.length ? [alike[place.twin.nth - 1]] : alike;
}

const COMMENT = /^\s*%+\s*!alt(?:\s+(\d+|figure))?\s*=/;
const nthOf = (m: RegExpExecArray) => (m[1] === 'figure' ? 0 : Number(m[1] ?? 1));
/** The pictures of line `at` (from 0) that a comment above it is about. */
function commented(lines: string[], at: number): Set<number> {
  const out = new Set<number>();
  for (let i = at - 1; i >= 0 && /^\s*%/.test(lines[i]); i--) {
    const m = COMMENT.exec(lines[i]);
    if (m) out.add(nthOf(m));
  }
  return out;
}

interface Found {
  /** The line that puts the picture in (from 0); null when it is not there. */
  line: number | null;
  lines: string[];
  /** Null when one of the author's own commands makes it. */
  picture: Picture | null;
  described: boolean;
}
/** What `place` is about in the text as it is now: the picture nobody described yet or, `isDone`, one that has a description. */
function find(text: string, place: PicturePlace, isDone = false): Found {
  const lines = text.split('\n');
  const near = <T,>(list: T[], lineOf: (x: T) => number) => list.reduce<T | null>((x, y) => (x === null || Math.abs(lineOf(y) - place.line) < Math.abs(lineOf(x) - place.line) ? y : x), null);
  const matching = linesOf(lines, place);
  const all = picturesIn(text);
  const on = (i: number) => all.filter((p) => p.line <= i + 1 && p.lastLine > i);
  const has = (p: Picture) => {
    const keys = p.options ? keysOf(text, p.options.from, p.options.to) : [];
    if (keys.some((k) => /^artifact(\/\.try)?$/.test(k.name) || (/^alt(\/\.try)?$/.test(k.name) && !wordless(k.value)))) return true;
    for (let i = p.line - 1; i < p.lastLine; i++) if (commented(lines, i).has(on(i).indexOf(p) + 1)) return true;
    return false;
  };

  const kind = place.kind === 'drawing' ? 'tikz' : place.kind === 'includegraphics' && place.graphic !== null ? 'includegraphics' : null;
  const fits = all.filter((p) => p.kind === kind && (p.argument === null || (same(p.argument, place.graphic!) && !p.argument.includes('#'))));
  const exact = fits.filter((p) => matching.some((i) => p.line <= i + 1 && p.lastLine > i));
  // only its line is there: one of the author's own commands puts it in
  const from = exact.length ? exact : !matching.length && kind === 'includegraphics' ? fits : [];
  if (from.length) {
    const open = from.filter((p) => has(p) === isDone);
    const list = open.length ? open : from;
    let picture = near(list, (p) => p.line)!;
    const line = matching.find((i) => picture.line <= i + 1 && picture.lastLine > i) ?? picture.line - 1;
    // of several on the line the one reported, unless that one is done
    const nth = on(line)[place.nth - 1];
    if (nth && list.includes(nth)) picture = nth;
    return { line, lines, picture, described: !open.length };
  }
  const open = matching.filter((i) => commented(lines, i).has(place.nth) === isDone);
  return { line: near(open.length ? open : matching, (i) => i + 1), lines, picture: null, described: !open.length };
}

/** The line of the picture reported at `place` as the text is now. */
export const lineNow = (text: string, place: PicturePlace): number => {
  const { line } = find(text, place);
  return line === null ? place.line : line + 1;
};

/** The key `keys[at]` with one comma or, when it is the only one, with the brackets: what goes, and comes back by Undo, as a whole. */
function wholeKey(options: { from: number; to: number }, keys: Key[], at: number): { from: number; to: number } {
  if (keys.length === 1) return { from: options.from - 1, to: options.to + 1 };
  return at + 1 < keys.length ? { from: keys[at].from, to: keys[at + 1].from } : { from: keys[at - 1].to, to: keys[at].to };
}

/**
 * What to take out so that no picture has a pair of brackets for a description
 * beside another pair, which LaTeX stops at. Each such pair is put in whole
 * (describePlan), and the shared text joins two when two people describe a
 * picture at once, or one of them presses Redo later. Of descriptions alone the
 * last one stays. Only whole pairs go, so it does no harm that everyone who has
 * the text open takes out the same ones.
 */
export function doubledOptions(text: string): TextChange[] {
  return picturesIn(text).flatMap(({ groups }) => {
    if (groups.length < 2) return [];
    const own = groups.filter(({ from, to }) => { const keys = keysOf(text, from, to); return keys.length === 1 && OWN_KEY.test(keys[0].name); });
    return (own.length === groups.length ? own.slice(0, -1) : own).map(({ from, to }) => ({ from: from - 1, to: to + 1, insert: '' }));
  });
}

/** What to change so that the picture reported at `place` gets `words`, or counts as decoration (null). */
export function describePlan(text: string, place: PicturePlace, words: string | null, avoid: Avoid = []): DescribePlan {
  const { line, lines, picture: p, described } = find(text, place);
  if (line === null) return { refused: 'gone' };
  if (described) return { refused: 'already' };
  const options = p?.options ? keysOf(text, p.options.from, p.options.to) : [];
  // a key with a value in use says that graphicx is loaded
  const takes = p && !p.corners && (p.kind === 'tikz' ? words === null || !avoid.includes('tikz') : !avoid.includes('graphicx') || options.some((k) => k.value));
  if (p && takes) {
    const key = p.kind === 'tikz' ? (words === null ? 'artifact/.try' : `alt/.try={${altSource(words)}}`) : `alt={${words === null ? '' : altSource(words)}}`;
    const old = options.findIndex((k) => /^alt(\/\.try)?$/.test(k.name));
    if (old >= 0) {
      const whole = wholeKey(p.options!, options, old);
      const k = options[old];
      return { changes: [{ ...whole, insert: text.slice(whole.from, k.from) + key + text.slice(k.to, whole.to) }], line: line + 1 };
    }
    if (!p.options) return { changes: [{ from: p.after, to: p.after, insert: `[${key}]` }], line: line + 1 };
    // first, so that a comment or a comma at the end of the options stays where it is
    const { from } = p.options;
    return { changes: [{ from, to: from, insert: !options.length ? key : /^[ \t]*(?:%|\r?\n)/.test(text.slice(from, from + 80)) ? `${key},` : `${key}, ` }], line: line + 1 };
  }
  const from = lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0);
  // eslint-disable-next-line no-control-regex
  const said = (words ?? '').replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim();
  return { changes: [{ from, to: from, insert: `${/^[ \t]*/.exec(lines[line])![0]}% !alt${place.nth === 1 ? '' : ` ${place.nth || 'figure'}`} =${said ? ` ${said}` : ''}${lines[line].endsWith('\r') ? '\r' : ''}\n` }], line: line + 2 };
}

/** Where the description of the picture at `place` stands, with all that was written for it; null when there is none. */
function descriptionOf(text: string, place: PicturePlace): { from: number; to: number } | null {
  const { line, lines, picture: p } = find(text, place, true);
  if (line === null) return null;
  const keys = p?.options ? keysOf(text, p.options.from, p.options.to) : [];
  const at = keys.findIndex((k) => OWN_KEY.test(k.name));
  if (p?.options && at >= 0) return wholeKey(p.options, keys, at);
  for (let i = line - 1; i >= 0 && /^\s*%/.test(lines[i]); i--) {
    const m = COMMENT.exec(lines[i]);
    if (m && nthOf(m) === place.nth) {
      const from = lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0);
      return { from, to: from + lines[i].length + 1 };
    }
  }
  return null;
}

/** What to change so that the picture at `place`, which has a description, gets `words` instead or counts as decoration (null); none ('') takes what was written out of the source again. */
export function changePlan(text: string, place: PicturePlace, words: string | null, avoid: Avoid = []): DescribePlan {
  const old = descriptionOf(text, place);
  if (!old) return { refused: 'gone' };
  const bare = text.slice(0, old.from) + text.slice(old.to);
  const plan = words !== '' ? describePlan(bare, place, words, avoid) : null;
  if (!plan) return { changes: [{ ...old, insert: '' }], line: lineNow(bare, place) };
  if ('refused' in plan) return plan;
  // the new one goes in whole, never as the letters that differ: Undo takes back what its author wrote and nothing else
  const added = plan.changes[0];
  if (added.from === old.from) return { changes: added.insert === text.slice(old.from, old.to) ? [] : [{ from: old.from, to: old.to + added.to - added.from, insert: added.insert }], line: plan.line };
  const now = (i: number) => (i < old.from ? i : i + old.to - old.from);
  return { changes: [{ ...old, insert: '' }, { from: now(added.from), to: now(added.to), insert: added.insert }].sort((a, b) => a.from - b.from), line: plan.line };
}
