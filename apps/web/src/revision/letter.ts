import { locate, type Anchor } from '../util/anchors';
import { pastedWidth, type Group } from './split';
import { isSoftBreak, normalizeNewlines } from './text';

/**
 * The response letter: one LaTeX file with every reviewer point and its
 * answer. It is also the only list of what is open, so buildLetter writes it
 * once and parseLetter reads it back however people have edited it since.
 */

export const STYLE_FILE = 'aldine-response.sty';
/** The line that makes a document a letter. */
const LETTER_RE = /\\usepackage\s*(?:\[[^\]]*\])?\s*\{[^{}]*\baldine-response\b[^{}]*\}/;
const inDir = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
export const roundFile = (dir: string, round: number) => inDir(dir, `response-${round}.tex`);
/** For a round whose usual name is taken by a file that is no letter of ours. */
export const spareRoundFile = (dir: string, round: number) => inDir(dir, `reviewer-response-${round}.tex`);
/** The round a file's name stands for. Whether the file is a letter, only its text says (isLetter). */
export const roundOf = (path: string): number | null => { const m = /(?:^|\/)(?:reviewer-)?response-(\d{1,3})\.tex$/i.exec(path); return m ? Number(m[1]) : null; };
/** Whether a style file of that name is the letter's own, of any version, and not another package. */
export const isLetterStyle = (text: string) => /^\s*\\ProvidesPackage\{aldine-response\}/m.test(text) && /\\newenvironment\{point\}/.test(text) && /\\changedat\b/.test(text);

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

const SPECIAL: Record<string, string> = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '%': '\\%', '#': '\\#', _: '\\_',
  '^': '\\textasciicircum{}', '~': '\\textasciitilde{}',
};

/** Characters that print nothing and break a run: control characters, byte
 *  order marks, direction marks. The joiners stay after letters of scripts
 *  that spell with them. */
const invisible = (s: string) => s
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f\u00ad\u200b\u2060\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
  .replace(/(?<![\p{L}\p{M}])[\u200c\u200d]|(?<=[\p{Script=Latin}])[\u200c\u200d]/gu, '');

/** Someone's words as LaTeX that prints exactly them: every special character
 *  escaped, maths and commands included, and no two characters joined into a
 *  third one (-- into a dash, ?` into ¿). */
export function escapeTex(text: string): string {
  return invisible(text.normalize('NFC')).replace(/\t/g, ' ')
    .replace(/[\\{}$&%#_^~]/g, (c) => SPECIAL[c])
    .replace(/-(?=-)|`(?=`)|'(?=')|[?!](?=`)|<(?=<)|>(?=>)|,(?=,)/g, (c) => `${c}\\/`);
}

/** The text of what escapeTex wrote, for showing it in the panel. */
export function unescapeTex(tex: string): string {
  const back: Record<string, string> = { textbackslash: '\\', textasciicircum: '^', textasciitilde: '~' };
  return tex.replace(/\\(textbackslash|textasciicircum|textasciitilde)(?:\{\}|\s|(?![a-zA-Z]))|\\([{}$&%#_])|\\\//g,
    (_m, name?: string, ch?: string) => (name ? back[name] : ch ?? ''));
}

/** A line per line pasted, with a blank line where one of them ended a
 *  paragraph or an item: TeX runs lines together. `width` is where the mail
 *  program wrapped the whole paste, 0 when it did not. `col`: a block cut out
 *  of the middle of a line starts there, and its first line is joined to the
 *  next, so the cut leaves no stub. */
export function layout(text: string, width: number, col = 0): string {
  let lines = normalizeNewlines(text).split('\n').map((l) => l.trimEnd());
  if (col > 0 && lines.length > 1 && isSoftBreak(lines[0], lines[1], width, col)) lines = [`${lines[0]} ${lines[1].trimStart()}`, ...lines.slice(2)];
  const out: string[] = [];
  lines.forEach((line, i) => {
    const prev = lines[i - 1];
    if (prev?.trim() && line.trim()) {
      if (!isSoftBreak(prev, line, width)) out.push('');
    }
    if (line.trim() || out[out.length - 1] !== '') out.push(line);
  });
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out.join('\n');
}

const oneLine = (s: string) => escapeTex(normalizeNewlines(s).replace(/\s+/g, ' ').trim());

export interface PaperHead { title: string | null; authors: string[] }

/** Commands a title or a name may keep: the letter loads none of the paper's packages. */
const KEEP = /^(?:emph|textit|textbf|textsc|textrm|textsuperscript|textsubscript|text|mathrm|mathit|mathbf|mathcal|ensuremath|ss|o|O|l|L|ae|AE|oe|OE|aa|AA|i|j|c|k|r|u|v|H|d|b|times|pm|cdot|leq|geq|sim|approx|to|infty|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Pi|Sigma|Phi|Psi|Omega|textendash|textemdash|LaTeX|TeX|sqrt|frac|circ|star|dagger)$/;
/** Commands that go with their argument: notes, marks, addresses. */
const DROP = /^(?:thanks|footnote|footnotemark|footnotetext|inst|orcid|orcidlink|orcidID|IEEEauthorrefmark|corref|cortext|fnref|tnoteref|tnotetext|email|affil|affiliation|address|label|index|vspace|hspace)$/;

/** The argument in braces that starts at `at`, after white space and options. */
function argument(text: string, at: number): { text: string; end: number } | null {
  let i = at;
  for (;;) {
    while (/\s/.test(text[i] ?? '')) i++;
    if (text[i] !== '[') break;
    const close = text.indexOf(']', i);
    if (close < 0) return null;
    i = close + 1;
  }
  if (text[i] !== '{') return null;
  let depth = 0;
  for (let k = i; k < text.length; k++) {
    if (text[k] === '\\') { k++; continue; }
    if (text[k] === '{') depth++;
    else if (text[k] === '}' && --depth === 0) return { text: text.slice(i + 1, k), end: k + 1 };
  }
  return null;
}

/** `tex` without notes and marks, the paper's own macros without arguments written out; null when it
 *  has a command that the letter may not know. */
function portable(tex: string, source: string, deep = 0): string | null {
  let out = '';
  for (let i = 0; i < tex.length; i++) {
    if (tex[i] !== '\\') { out += tex[i]; continue; }
    const name = /^[a-zA-Z]+\*?/.exec(tex.slice(i + 1))?.[0];
    if (!name) {
      const ch = tex[i + 1] ?? '';
      if (ch === '\\') { out += ' '; i += /^\*?(?:\s*\[[^\]]*\])?/.exec(tex.slice(i + 2))![0].length; } else out += `\\${ch}`;
      i++;
      continue;
    }
    const after = i + 1 + name.length;
    if (DROP.test(name)) { i = (argument(tex, after)?.end ?? after) - 1; continue; }
    if (KEEP.test(name)) { out += `\\${name}`; i = after - 1; continue; }
    if (/^(?:large|Large|LARGE|huge|Huge|bfseries|bf|normalfont|sffamily|rmfamily|centering|newline|linebreak|protect|quad|qquad|xspace)$/.test(name)) { out += ' '; i = after - 1; continue; }
    const own = new RegExp(`\\\\(?:re|provide)?(?:new)?command\\*?\\s*\\{?\\\\${name}\\}?\\s*(?=\\{)`).exec(source);
    const body = own && deep < 3 ? argument(source, own.index + own[0].length) : null;
    const plain = body && !body.text.includes('#') ? portable(body.text, source, deep + 1) : null;
    if (plain === null) return null;
    out += plain;
    i = after - 1 + (/^\{\}/.test(tex.slice(after)) ? 2 : 0);
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** The paper's title and authors, from its main file, as LaTeX the letter can print. */
export function paperHead(source: string): PaperHead {
  const text = blankComments(normalizeNewlines(source));
  const all = (command: string) => [...text.matchAll(new RegExp(`\\\\${command}(?![a-zA-Z])`, 'g'))]
    .map((m) => argument(text, m.index + m[0].length)?.text).filter((x): x is string => !!x?.trim());
  const placeholder = (s: string) => /^(?:your |title$|author|paper title|name$)/i.test(s) || !/\p{L}/u.test(s);
  const titles = all('title').map((t) => portable(t, text)).filter((t): t is string => !!t && !placeholder(t));
  const blocks = all('IEEEauthorblockN');
  const names = (blocks.length ? blocks : all('author'))
    .flatMap((a) => a.split(/\\(?:and|And|AND)(?![a-zA-Z])/))
    // an address stands on the lines below the name
    .map((a) => a.replace(/\\textsuperscript\s*\{[^{}]*\}/g, ''))
    .map((a) => portable(a.trim().split(/\\\\|\\newline|\n\s*\n/)[0], text))
    .map((a) => a?.replace(/\$\^?\{?[\d,*\s]*\}?\$|\s+(?=,)/g, '').replace(/^[\s,]+|[\s,]+$/g, '') ?? '')
    .filter((a) => a && !placeholder(a));
  return { title: titles[titles.length - 1] ?? null, authors: names.length > 30 ? [...names.slice(0, 30), 'and others'] : names };
}

export interface LetterInput {
  round: number;
  title: string;
  /** \title and \author of the paper as LaTeX (paperHead); the title above is used without one. */
  head?: PaperHead;
  /** What was pasted: how its lines were wrapped. */
  pasted: string;
  /** The paper's file, without its folder; null when the project has no main document yet. */
  paper: string | null;
  groups: Group[];
  ids: Map<number, string>;
}

export function buildLetter({ round, title, head, pasted, paper, groups, ids }: LetterInput): string {
  const base = paper?.replace(/\.tex$/i, '') ?? null;
  const width = pastedWidth(pasted);
  const name = head?.title ?? oneLine(title);
  const out: string[] = [
    `% Response to the reviewers${round > 1 ? `, round ${round}` : ''}.`,
    '%',
    '% The reviewers\' words are between \\begin{point} and \\end{point}. Write',
    '% your answer between \\begin{answer} and \\end{answer}. A point is open while',
    '% its answer is empty or has a \\todo{...} in it.',
    '%',
    ...(base ? [
      `% To say where the paper changed, put \\linelabel{line:name} there in ${base}.tex`,
      '% (it needs \\usepackage{lineno} and \\linenumbers) and write',
      '% \\changedat{line:name} here: it prints the page and the line.',
      '% \\changedat also takes a \\label and prints its page. The numbers come from',
      `% the last run of ${base}.tex. In Aldine, "Refer to this place in the letter" in`,
      '% the command palette does both for the place your cursor is at. Aldine',
      `% typesets ${base}.tex before this file; anywhere else, do that yourself.`,
    ] : [
      '% To print pages and lines of the paper with \\changedat{label}, add',
      '% \\externaldocument[paper-]{main} below, with the name of its .tex file.',
    ]),
    '\\documentclass[11pt]{article}',
    '\\usepackage{aldine-response}',
    ...(base ? [`\\externaldocument[paper-]{${base}}`] : []),
    `\\title{Response to the reviewers${name ? `\\\\[4pt]\\large ${name}` : ''}}`,
    `\\author{${head?.authors.join(', ') ?? ''}}`,
    '\\date{\\today}',
    '\\begin{document}',
    '\\maketitle',
    '',
  ];
  for (const g of groups) {
    const blocks = g.blocks.filter((b) => b.kind !== 'skip');
    if (!blocks.length) continue;
    out.push('', `\\reviewer{${oneLine(g.name) || 'Reviewer'}}`, '');
    for (const b of blocks) {
      const words = escapeTex(layout(b.text, width, b.col));
      if (b.kind === 'heading') out.push(`\\reviewheading{${oneLine(b.text)}}`, '');
      else if (b.kind === 'text') out.push('\\begin{remark}', words, '\\end{remark}', '');
      else {
        const id = ids.get(b.key)!;
        out.push(`\\begin{point}{${id}}`, words, '\\end{point}', `\\begin{answer}{${id}}`, '', '\\end{answer}', '');
      }
    }
  }
  out.push('\\end{document}', '');
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** answered: the answer has text. started: it has text and a \todo. open: neither, or the file is damaged there,
 *  which a merge left unfinished in it is too. */
export type PointState = 'open' | 'started' | 'answered';

export interface LetterPoint {
  id: string;
  /** The reviewer's words, shortened, as they were pasted. */
  words: string;
  state: PointState;
  /** Line of \begin{point}, and of \begin{answer} where there is one. */
  line: number;
  answerLine: number | null;
  /** The line inside the answer to write on. */
  writeLine: number | null;
  /** Offsets of the point with its answer, for the comments on it. */
  from: number;
  to: number;
  /** Offsets of the reviewer's words a comment about the point is made on. */
  quote: { from: number; to: number };
  /** What the answer names with \changedat. */
  places: Array<{ label: string; line: number }>;
}

export interface LetterReviewer { name: string; line: number; points: LetterPoint[] }
/** Something that keeps part of the letter from being read as it was meant. */
export interface LetterProblem { line: number; message: string }
export interface Letter { reviewers: LetterReviewer[]; problems: LetterProblem[] }

export const isLetter = (text: string): boolean => LETTER_RE.test(blankComments(text));

/** Comments as spaces, so offsets and lines stay. \% is no comment, \\% is one. */
function blankComments(text: string): string {
  return text.replace(/((?:^|[^\\])(?:\\\\)*)(%.*)/gm, (_m, before: string, comment: string) => before + ' '.repeat(comment.length));
}

const TOKEN = /\\reviewer\s*\{((?:[^{}\\]|\\[\s\S]|\{(?:[^{}\\]|\\[\s\S])*\})*)\}|\\(begin|end)\s*\{(point|answer)\}(?:\s*\{([^{}\n]*)\})?|\\end\s*\{document\}/g;

/** Never throws. What cannot be read is a problem with its line, and the point it is about stays open. */
export function parseLetter(source: string): Letter {
  const text = blankComments(source);
  const lineStarts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lineStarts.push(i + 1);
  const lineAt = (pos: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= pos) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };

  const reviewers: LetterReviewer[] = [];
  const problems: LetterProblem[] = [];
  const problem = (pos: number, message: string) => problems.push({ line: lineAt(pos), message });
  const conflicts = conflictsIn(text);
  for (const c of conflicts) problem(c.from, 'Two versions of the text were not merged here. Keep what is right and delete the lines that start with <<<<<<<, ======= and >>>>>>>. Until then the points here count as open.');
  const inConflict = (from: number, to: number) => conflicts.some((c) => c.from < to && c.to > from);
  interface Raw { point: LetterPoint; answered: boolean; broken: boolean }
  const all: Raw[] = [];
  const byId = new Map<string, Raw>();
  let open: { env: 'point' | 'answer'; id: string; at: number; body: number } | null = null;

  const closeAt = (end: number, after: number, broken: boolean) => {
    if (!open) return;
    const { env, id, at, body } = open;
    open = null;
    const inner = text.slice(body, end);
    broken ||= inConflict(at, after);
    if (env === 'point') {
      const raw: Raw = {
        point: { id, words: shorten(unescapeTex(inner)), state: 'open', line: lineAt(at), answerLine: null, writeLine: null, from: at, to: after, quote: firstWords(text, body, end, at), places: [] },
        answered: false, broken,
      };
      if (!reviewers.length) reviewers.push({ name: '', line: lineAt(at), points: [] });
      reviewers[reviewers.length - 1].points.push(raw.point);
      all.push(raw);
      if (id && byId.has(id)) problem(at, `Two points are numbered ${id}. Give one another number, in its answer too.`);
      else if (id) byId.set(id, raw);
      return;
    }
    // The answer names its point; without a name it belongs to the point above it.
    const before = all[all.length - 1];
    const target = (before && !before.answered && (!id || before.point.id === id) ? before : id ? byId.get(id) : undefined);
    if (!target) { problem(at, id ? `This answer is for ${id}, but there is no such point.` : 'This answer belongs to no point.'); return; }
    if (target.answered) { problem(at, `${target.point.id || 'This point'} has a second answer. Only the first one counts.`); return; }
    target.answered = true;
    target.broken ||= broken;
    const p = target.point;
    p.answerLine = lineAt(at);
    p.writeLine = p.answerLine + (/^[^\S\n]*\n/.test(source.slice(body, end)) ? 1 : 0);
    if (at >= p.from) p.to = Math.max(p.to, after);
    for (const m of inner.matchAll(/\\changedat\s*\{([^{}]*)\}/g)) p.places.push({ label: m[1].trim(), line: lineAt(body + m.index) });
    const written = inner.trim() !== '';
    p.state = !written || target.broken ? 'open' : /\\todo(?![a-zA-Z])/.test(inner) ? 'started' : 'answered';
  };

  const unfinished = (pos: number) => {
    if (!open) return;
    problem(open.at, `\\end{${open.env}} is missing after ${open.env === 'answer' ? 'the answer to ' : ''}${open.id || 'this point'}. It counts as open until it is back.`);
    closeAt(pos, pos, true);
  };

  for (const m of text.matchAll(TOKEN)) {
    const pos = m.index;
    const after = pos + m[0].length;
    if (m[2] === 'begin') {
      unfinished(pos);
      const id = (m[4] ?? '').trim();
      open = { env: m[3] as 'point' | 'answer', id, at: pos, body: after };
      if (!id && m[3] === 'point') problem(pos, 'This point has no number: write \\begin{point}{R1.1}.');
    } else if (m[2] === 'end') {
      const now = open as { env: string } | null;
      // \end{point}{…}: the braces after an \end are text, not its argument
      if (now?.env === m[3]) closeAt(pos, pos + `\\end{${m[3]}}`.length, false);
      else problem(pos, `This \\end{${m[3]}} has no \\begin{${m[3]}} before it.`);
    } else if (m[1] !== undefined) {
      unfinished(pos);
      reviewers.push({ name: unescapeTex(m[1]).trim(), line: lineAt(pos), points: [] });
    } else {
      unfinished(pos);
      break;
    }
  }
  unfinished(text.length);
  for (const r of all) if (!r.answered) problem(r.point.from, `${r.point.id || 'This point'} has no \\begin{answer} … \\end{answer}. Add it below the point.`);
  problems.sort((a, b) => a.line - b.line);
  return { reviewers: reviewers.filter((r) => r.points.length), problems };
}

const shorten = (s: string) => { const one = s.replace(/\s+/g, ' ').trim(); return one.length > 160 ? `${one.slice(0, 159).trimEnd()}…` : one; };

/** Merges left unfinished: from <<<<<<< to its >>>>>>>, and any such line on its own.
 *  A reviewer's own "<<<<<<<" is written with \/ between, so it is none. */
function conflictsIn(text: string): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = [];
  let open = -1;
  let env = '';
  for (const m of text.matchAll(/^(<{7}|>{7}|={7})(?=\s|$).*$|\\(begin|end)\s*\{(?:point|answer)\}/gm)) {
    const end = m.index + m[0].length;
    if (m[2]) { env = m[2] === 'begin' ? m[0] : ''; continue; }
    if (m[1][0] === '<') { if (open >= 0) out.push({ from: open, to: m.index }); open = m.index; }
    else if (m[1][0] === '>') { out.push({ from: open >= 0 ? open : m.index, to: end }); open = -1; }
    // A row of = in the reviewer's words is theirs.
    else if (open < 0 && env.includes('answer')) out.push({ from: m.index, to: end });
  }
  if (open >= 0) out.push({ from: open, to: /$/m.exec(text.slice(open))!.index + open });
  return out;
}

const QUOTE_MAX = 120;
/** The start of the reviewer's words, up to a line's or a word's end; a point without words is known by its \begin. */
function firstWords(text: string, body: number, end: number, at: number): { from: number; to: number } {
  const from = body + /^\s*/.exec(text.slice(body, end))![0].length;
  const line = text.slice(from, end).split('\n', 1)[0].trimEnd();
  if (!line) return { from: at, to: body };
  const words = line.length > QUOTE_MAX ? line.slice(0, QUOTE_MAX).replace(/\s+\S*$/, '') : line;
  return { from, to: from + words.length };
}

export const lettersPoints = (l: Letter): LetterPoint[] => l.reviewers.flatMap((r) => r.points);
/** Whether \changedat prints a line for this label, and so needs a \linelabel. */
export const isLineLabel = (label: string) => label.startsWith('line:');

// ---------------------------------------------------------------------------
// Comments on a point
// ---------------------------------------------------------------------------

/**
 * The point a comment is about: the one its text is in, in `text`. The
 * comment's own place may be of an earlier or later state of the file than
 * `text`, so it counts only while it fits; without one, as after a point was
 * cut and pasted, the words decide where they stand once. Never by the number
 * alone, which people change. Points with the same words are told apart by
 * place and number together: when those disagree it is none of them, for the
 * wrong person would be worse.
 */
export function pointOfComment(c: { anchor: Anchor; at?: { from: number } }, points: LetterPoint[], text: string): LetterPoint | null {
  const { quote, before } = c.anchor;
  if (!quote) return null;
  let at = c.at && text.startsWith(quote, c.at.from) ? c.at.from : -1;
  if (at < 0) {
    const now = locate(text, c.anchor);
    if (!('lost' in now)) at = now.from;
    else {
      at = text.indexOf(quote);
      if (at < 0 || text.indexOf(quote, at + 1) >= 0) {
        // Also quoted in an answer: the one point that has them as its words.
        const own = points.filter((p) => text.slice(p.quote.from, p.quote.to) === quote);
        return own.length === 1 ? own[0] : null;
      }
    }
  }
  const point = points.find((p) => at >= p.from && at < p.to) ?? null;
  if (!point || point.quote.from !== at) return point;
  const words = text.slice(point.quote.from, point.quote.to);
  if (points.filter((p) => text.slice(p.quote.from, p.quote.to) === words).length === 1) return point;
  return /\\begin\s*\{point\}\s*\{([^{}]*)\}\s*$/.exec(before ?? '')?.[1].trim() === point.id ? point : null;
}

// ---------------------------------------------------------------------------
// Finding a row's place again
// ---------------------------------------------------------------------------

/** What a row of the panel leads to. `line` is where it was when the panel read the file. */
export type LetterTarget = { line: number } & (
  | { kind: 'answer'; id: string; words: string }
  | { kind: 'place'; id: string; words: string; label: string }
  | { kind: 'reviewer'; name: string }
  | { kind: 'problem'; message: string });

/** The line of `target` in `source`, the letter as it is now: people type above it between two readings. */
export function lineOf(source: string, target: LetterTarget): number {
  const letter = parseLetter(source);
  const nearest = <T extends { line: number }>(all: T[]) => all.reduce<T | null>((m, x) => (!m || Math.abs(x.line - target.line) < Math.abs(m.line - target.line) ? x : m), null);
  if (target.kind === 'reviewer') return nearest(letter.reviewers.filter((r) => r.name === target.name))?.line ?? target.line;
  if (target.kind === 'problem') return nearest(letter.problems.filter((p) => p.message === target.message))?.line ?? target.line;
  const points = lettersPoints(letter);
  const words = points.filter((p) => p.words === target.words);
  const both = words.filter((p) => p.id === target.id);
  const p = nearest(both.length ? both : words.length ? words : points.filter((x) => x.id === target.id));
  if (!p) return target.line;
  const place = target.kind === 'place' ? nearest(p.places.filter((x) => x.label === target.label)) : null;
  return place?.line ?? p.writeLine ?? p.line;
}
