import { markerOf, normalizeNewlines, wrapWidth, type Group } from './split';

/**
 * The response letter: one LaTeX file with every reviewer point and its
 * answer. It is also the only list of what is open, so buildLetter writes it
 * once and parseLetter reads it back however people have edited it since.
 */

export const STYLE_FILE = 'aldine-response.sty';
/** The labels the letter reads from the paper, as \externaldocument names them. */
const LETTER_RE = /\\usepackage\s*(?:\[[^\]]*\])?\s*\{[^{}]*\baldine-response\b[^{}]*\}/;
export const roundFile = (dir: string, round: number) => `${dir ? `${dir}/` : ''}response-${round}.tex`;
export const roundOf = (path: string): number | null => { const m = /(?:^|\/)response-(\d{1,3})\.tex$/i.exec(path); return m ? Number(m[1]) : null; };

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
 *  program wrapped the whole paste, 0 when it did not. */
export function layout(text: string, width: number): string {
  const lines = normalizeNewlines(text).split('\n').map((l) => l.trimEnd());
  const out: string[] = [];
  lines.forEach((line, i) => {
    const prev = lines[i - 1];
    if (prev?.trim() && line.trim()) {
      const word = line.trimStart().split(/\s/, 1)[0];
      // The next word had room on that line, so the break was meant.
      if (!width || markerOf(line) || prev.length + 1 + word.length <= width) out.push('');
    }
    if (line.trim() || out[out.length - 1] !== '') out.push(line);
  });
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out.join('\n');
}

const oneLine = (s: string) => escapeTex(normalizeNewlines(s).replace(/\s+/g, ' ').trim());

export interface LetterInput {
  round: number;
  title: string;
  /** The paper's file, without its folder; null when the project has no main document yet. */
  paper: string | null;
  groups: Group[];
  ids: Map<number, string>;
}

export function buildLetter({ round, title, paper, groups, ids }: LetterInput): string {
  const base = paper?.replace(/\.tex$/i, '') ?? null;
  const width = wrapWidth(groups.flatMap((g) => g.blocks.map((b) => b.text)).join('\n\n'));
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
      `% \\changedat also takes a \\label and prints its page. Typeset ${base}.tex`,
      '% before this file, or the numbers are those of its last run.',
    ] : [
      '% To print pages and lines of the paper with \\changedat{label}, add',
      '% \\externaldocument[paper-]{main} below, with the name of its .tex file.',
    ]),
    '\\documentclass[11pt]{article}',
    '\\usepackage{aldine-response}',
    ...(base ? [`\\externaldocument[paper-]{${base}}`] : []),
    `\\title{Response to the reviewers${title.trim() ? `\\\\[4pt]\\large ${oneLine(title)}` : ''}}`,
    '\\author{}',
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
      const words = escapeTex(layout(b.text, width));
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

/** answered: the answer has text. started: it has text and a \todo. open: neither, or the file is damaged there. */
export type PointState = 'open' | 'started' | 'answered';

export interface LetterPoint {
  id: string;
  /** The reviewer's words, shortened, as they were pasted. */
  words: string;
  state: PointState;
  /** Line of \begin{point}, and of the answer where there is one. */
  line: number;
  answerLine: number | null;
  /** Offsets of the point with its answer, for the comments on it. */
  from: number;
  to: number;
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
  interface Raw { point: LetterPoint; answered: boolean; broken: boolean }
  const all: Raw[] = [];
  const byId = new Map<string, Raw>();
  let open: { env: 'point' | 'answer'; id: string; at: number; body: number } | null = null;

  const closeAt = (end: number, after: number, broken: boolean) => {
    if (!open) return;
    const { env, id, at, body } = open;
    open = null;
    const inner = text.slice(body, end);
    if (env === 'point') {
      const raw: Raw = {
        point: { id, words: shorten(unescapeTex(inner)), state: 'open', line: lineAt(at), answerLine: null, from: at, to: after, places: [] },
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

export const lettersPoints = (l: Letter): LetterPoint[] => l.reviewers.flatMap((r) => r.points);
/** Whether \changedat prints a line for this label, and so needs a \linelabel. */
export const isLineLabel = (label: string) => label.startsWith('line:');

// ---------------------------------------------------------------------------
// Comments on a point
// ---------------------------------------------------------------------------

/** The text a point's own comment is anchored to: once in the file, whatever is written around it. */
export const pointAnchor = (id: string) => `\\begin{point}{${id}}`;

/** The point a comment is about: the one its quote names, else the one its text is in. */
export function pointOfComment(anchor: { from: number; quote?: string }, source: string, points: LetterPoint[]): LetterPoint | null {
  const quote = anchor.quote ?? '';
  const named = /\\begin\{(?:point|answer)\}\{([^{}]*)\}/.exec(quote)?.[1];
  if (named) { const p = points.find((x) => x.id === named); if (p) return p; }
  let at = anchor.from;
  if (quote && source.slice(at, at + quote.length) !== quote) {
    let best = -1;
    for (let i = source.indexOf(quote); i >= 0; i = source.indexOf(quote, i + 1)) if (best < 0 || Math.abs(i - at) < Math.abs(best - at)) best = i;
    if (best < 0) return null;
    at = best;
  }
  return points.find((p) => at >= p.from && at < p.to) ?? null;
}
