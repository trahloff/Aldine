import { isLineLabel } from './letter';

/**
 * "Refer to this place in the letter": a label at the cursor in the paper, for
 * \changedat. A \linelabel where the paper prints line numbers and TeX can
 * take one, else a \label, whose page the letter prints.
 */

/** Whether the paper numbers its lines, by its main file or `text`. */
export const hasLineNumbers = (...texts: string[]): boolean => {
  const all = texts.join('\n').replace(/(^|[^\\])%.*/gm, '$1');
  return /\\(?:documentclass|usepackage)\s*\[[^\]]*\b(?:lineno|linenumbers)\b[^\]]*\]/.test(all)
    || (/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{[^{}]*\blineno\b[^{}]*\}/.test(all) && /\\(?:pagewise|running|switch)?linenumbers\b/.test(all));
};

export type Refer = { label: string; at: number; insert: string } | { label: string; at: number; insert: '' } | { refused: string };

const MATHS = /^(?:equation|align|alignat|gather|multline|eqnarray|displaymath|math|flalign|split|cases|[pbvBV]?matrix|array)\*?$/;
const RAW = /^(?:verbatim|lstlisting|minted|comment|filecontents|tikzpicture)\*?$/;
/** Boxes: lineno has no line for what is inside them. */
const BOXED = /^(?:figure|table|tabular|tabularx|longtable|minipage|algorithm|wrapfigure|sidewaystable|sidewaysfigure|abstract|tcolorbox)\*?$/;
const IN_SENTENCE = 'Put the cursor in a sentence of the paper, where the change is.';

/** Where a label for `pos` goes in `text` and its name, unlike those in `taken`. `lines`: hasLineNumbers. */
export function referHere(text: string, pos: number, lines: boolean, taken: ReadonlySet<string>): Refer {
  const start = text.search(/\\begin\s*\{document\}/);
  const end = text.search(/\\end\s*\{document\}/);
  if ((start >= 0 && pos < start + 16) || (end >= 0 && pos > end) || (start < 0 && /\\documentclass/.test(text))) return { refused: IN_SENTENCE };
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  const lineEnd = (text.indexOf('\n', pos) + 1 || text.length + 1) - 1;
  const line = text.slice(lineStart, lineEnd);
  if (!line.trim() || /(^|[^\\])%/.test(text.slice(lineStart, pos)) || /^\s*%/.test(line)) return { refused: IN_SENTENCE };

  const code = text.slice(0, pos).replace(/((?:^|[^\\])(?:\\\\)*)(%.*)/gm, (_m, a: string, c: string) => a + ' '.repeat(c.length));
  const open: string[] = [];
  for (const m of code.matchAll(/\\(begin|end)\s*\{([^{}]*)\}/g)) {
    if (m[1] === 'begin') open.push(m[2]);
    else if (open.lastIndexOf(m[2]) >= 0) open.splice(open.lastIndexOf(m[2]), 1);
  }
  if (open.some((e) => MATHS.test(e) || RAW.test(e))) return { refused: 'A label for the letter cannot stand here. Put the cursor in the sentence before or after.' };

  // from here on in this paragraph
  const para = Math.max(code.lastIndexOf('\n\n') + 2, code.lastIndexOf('\\begin{document}') + 16, 0);
  let depth: number[] = [];
  let maths = false;
  for (let i = para; i < pos; i++) {
    if (code[i] === '\\') { if (code[i + 1] === '[' || code[i + 1] === '(') maths = true; else if (code[i + 1] === ']' || code[i + 1] === ')') maths = false; i++; continue; }
    if (code[i] === '$') { if (code[i + 1] === '$') i++; maths = !maths; } else if (code[i] === '{') depth.push(i);
    else if (code[i] === '}') depth = depth.slice(0, -1);
  }
  if (maths) return { refused: 'A label for the letter cannot stand in a formula. Put the cursor in the sentence before or after.' };

  let at = pos;
  let boxed = open.some((e) => BOXED.test(e));
  if (depth.length) {
    const command = /\\([a-zA-Z]+)\*?(?:\[[^\]]*\]|\{[^{}]*\})*\s*$/.exec(code.slice(0, depth[0]))?.[1] ?? '';
    let level = depth.length;
    while (at < text.length && level > 0) { if (text[at] === '\\') at++; else if (text[at] === '{') level++; else if (text[at] === '}') level--; at++; }
    if (level > 0) return { refused: IN_SENTENCE };
    boxed ||= !/^(?:emph|text\w+|underline|added|replaced|deleted|cite\w*|\w*ref|hl|enquote)$/.test(command);
  } else {
    // not inside a command's name or a word
    const word = /\\?[\p{L}\p{N}*@'’-]*$/u.exec(text.slice(lineStart, pos))![0];
    at += /^[\p{L}\p{N}*@'’-]*/u.exec(text.slice(pos, lineEnd))![0].length;
    if (word.startsWith('\\') || text[pos] === '\\') {
      const rest = /^[a-zA-Z]*\*?(?:\s*\[[^\]\n]*\])?(?:\{[^{}\n]*\})*/.exec(text.slice(text[pos] === '\\' ? pos + 1 : pos, lineEnd))![0].length;
      if (text[pos] === '\\') at = pos; else at = pos + rest;
    }
  }

  const same = [...line.matchAll(/\\(linelabel|label)\s*\{([^{}]*)\}/g)].map((m) => ({ line: m[1] === 'linelabel', name: m[2], near: Math.abs(lineStart + m.index - at) }))
    .filter((m) => (m.line ? isLineLabel(m.name) : m.name.startsWith('place:')) && m.near < 60).sort((a, b) => a.near - b.near)[0];
  if (same) return { label: same.name, at, insert: '' };

  const words = text.slice(Math.max(para, at - 120), at).replace(/\\[a-zA-Z]+\*?|\$[^$]*\$/g, ' ').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z][a-z0-9]{2,}/g) ?? [];
  const name = words.filter((w) => !/^(?:the|and|was|were|are|for|with|that|this|from|has|had|have|not|but)$/.test(w)).slice(-2).join('-').slice(0, 30) || 'change';
  const prefix = lines && !boxed ? 'line:' : 'place:';
  let label = `${prefix}${name}`;
  for (let n = 2; taken.has(label); n++) label = `${prefix}${name}-${n}`;
  return { label, at, insert: `\\${lines && !boxed ? 'linelabel' : 'label'}{${label}}` };
}
