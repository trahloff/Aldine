import { isLineLabel } from './letter';

/**
 * "Refer to this place in the letter": a label at the cursor in the paper, for
 * \changedat. A label in the wrong place stops the paper from typesetting or
 * is printed as text, so it goes only where TeX surely takes one: after a
 * word of a paragraph, outside every argument, formula and table. What is not
 * known to be such a paragraph is refused.
 */

/** Whether the paper numbers its lines, by its main file or `text`. */
export const hasLineNumbers = (...texts: string[]): boolean => {
  const all = texts.join('\n').replace(/(^|[^\\])%.*/gm, '$1');
  return !/\\nolinenumbers\b/.test(all) && (/\\(?:documentclass|usepackage)\s*\[[^\]]*\b(?:lineno|linenumbers)\b[^\]]*\]/.test(all)
    || (/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{[^{}]*\blineno\b[^{}]*\}/.test(all) && /\\(?:pagewise|running|switch)?linenumbers\b/.test(all)));
};

export type Refer = { label: string; at: number; insert: string } | { refused: string };

const LISTS = /^(?:itemize|enumerate|description)\*?$/;
/** Environments that hold paragraphs like the page itself does. A theorem of the paper's own does too (known). */
const RUNNING = /^(?:document|quote|quotation|proof|linenumbers)$/;
/** Classes may set this one in a box, where a \linelabel is an error and a \label is none. */
const BOXED = /^abstract$/;
const RAW = /^(?:verbatim|Verbatim|lstlisting|minted|comment|filecontents|alltt)\*?$/;
/** What follows these is no text, or is not read as it stands. */
const LOW_LEVEL = /^(?:[hvm]skip|kern|[hv]box|vtop|vcenter|[egx]?def|let|futurelet|catcode|char|chardef|hangindent|hangafter|parshape|halign|valign|noalign|omit|span|cr|crcr|csname|expandafter|read|write|openout|special|loop|repeat|[a-z]*skip|[a-z]*penalty|hsize|vsize|advance|count|dimen|toks|twocolumn|onecolumn|obeylines)$/;
const HEADING = /^(?:part|chapter|section|subsection|subsubsection|paragraph|subparagraph)$/;
const WORD = /\p{L}[\p{L}\p{M}\p{N}’'-]*[.,;:!?)\]”’'"]*/uy;

const IN_SENTENCE = 'Put the cursor in a sentence of the running text, where the change is.';
export const TWICE = 'The paper reads this file more than once, so a label in it would have no one page. Put the cursor in a sentence of another file.';
export const NOT_HERE = 'A label for the letter cannot stand here. Put the cursor in a sentence of the running text; for a table, a figure or a formula, use its own \\label in \\changedat.';

/** A stretch of text that is one paragraph or less. */
interface Stretch { from: number; to: number; safe: boolean; boxed: boolean; spots: number[]; labels: Array<{ at: number; name: string; line: boolean }> }

/** After the balanced group that `text[at]` opens, or -1. */
function closing(text: string, at: number, raw = false): number {
  const [open, close] = text[at] === '[' ? ['[', ']'] : ['{', '}'];
  let depth = 0;
  let braces = 0;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (c === '%' && !raw) { const nl = text.indexOf('\n', i); if (nl < 0) return -1; i = nl; continue; }
    if (open === '[') {
      if (c === '{') braces++; else if (c === '}') { if (--braces < 0) return -1; }
      if (braces) continue;
    }
    if (c === open) depth++; else if (c === close && --depth === 0) return i + 1;
  }
  return -1;
}

/** Whether paragraphs in the environment `name` are the page's own, by what `source` defines: a \newtheorem, or a
 *  standard one that nothing there redefines or puts a frame around. */
function known(name: string, source: string): boolean {
  const it = `\\s*(?:\\[[^\\]]*\\]\\s*)?\\{${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`;
  if (new RegExp(`\\\\(?!newtheorem|begin|end|item|label|ref)[a-zA-Z]*(?:env|Env|frame|theorem|tcolorbox|tcb)[a-zA-Z]*\\*?${it}`).test(source)) return false;
  return RUNNING.test(name) || BOXED.test(name) || LISTS.test(name) || new RegExp(`\\\\newtheorem\\*?${it}`).test(source);
}

/** `text` in stretches from where its words begin. It ends where it can no longer be followed. `main`: the main
 *  file, for what it defines. */
function stretches(text: string, main = ''): Stretch[] {
  const source = `${main}\n${text}`.replace(/(^|[^\\])%.*/gm, '$1');
  const out: Stretch[] = [];
  const begin = /^[^%\n]*\\begin\s*\{document\}/m.exec(text);
  if (!begin && /^[^%\n]*\\documentclass/m.test(text)) return [];
  let i = begin ? begin.index + begin[0].length : 0;
  const envs: Array<{ name: string; items: boolean }> = [];
  let conditions = 0;
  let command = false;
  let now: Stretch;
  const start = (at: number) => {
    const safe = conditions === 0 && envs.every((e) => (!LISTS.test(e.name) || e.items) && known(e.name, source));
    now = { from: at, to: at, safe, boxed: envs.some((e) => BOXED.test(e.name)), spots: [], labels: [] };
    command = false;
  };
  const end = (at: number) => { now.to = at; out.push(now); start(at); };
  start(i);
  /** Skips arguments from `at`; -1 when one does not end. */
  const args = (at: number, raw = false): number => {
    for (;;) {
      const gap = /^[ \t]*\n?[ \t]*/.exec(text.slice(at, at + 200))![0].length;
      const next = text[at] === '[' || text[at] === '{' ? at : text[at + gap] === '{' ? at + gap : -1;
      if (next < 0) return at;
      const after = closing(text, next, raw);
      if (after < 0) return -1;
      at = after;
    }
  };
  while (i < text.length) {
    const c = text[i];
    if (c === '%') { const nl = text.indexOf('\n', i); if (nl < 0) break; i = nl; continue; }
    if (c === '\n') {
      const blank = /^\n[ \t]*(?=\n|$)/.exec(text.slice(i, i + 400));
      if (blank) { end(i); i += blank[0].length; start(i); now!.from = i; } else i++;
      continue;
    }
    if (c === '$') {
      const mark = text[i + 1] === '$' ? '$$' : '$';
      let k = i + mark.length;
      while (k < text.length && !text.startsWith(mark, k)) k += text[k] === '\\' ? 2 : 1;
      if (k >= text.length || /\n[ \t]*\n/.test(text.slice(i, k))) break;
      i = k + mark.length;
      command = false;
      continue;
    }
    if (c === '{') { const after = closing(text, i); if (after < 0) break; i = after; command = false; continue; }
    if (c === '}') break;
    if (/[&#^_]/.test(c)) { now!.safe = false; i++; continue; }
    if (c !== '\\') {
      WORD.lastIndex = i;
      const word = /[\s(“‘"`~]/.test(text[i - 1] ?? ' ') ? WORD.exec(text)?.[0] : undefined;
      if (word) {
        i += word.length;
        if (!command && (i >= text.length || /[\s~]/.test(text[i]))) now!.spots.push(i);
        command = false;
      } else i++;
      continue;
    }
    const name = /^[a-zA-Z@]+/.exec(text.slice(i + 1, i + 60))?.[0];
    if (!name) {
      const sign = text[i + 1];
      if (sign === '[' || sign === '(') {
        const k = text.indexOf(sign === '[' ? '\\]' : '\\)', i);
        if (k < 0) break;
        i = k + 2;
      } else if (sign === '\\') { i += 2; if (text[i] === '*') i++; if (text[i] === '[') { const k = closing(text, i); if (k < 0) break; i = k; } } else i += 2;
      command = false;
      continue;
    }
    let after = i + 1 + name.length;
    if (name === 'verb' || name === 'lstinline' || name === 'mintinline' || name === 'path') {
      if (text[after] === '*') after++;
      if (name !== 'verb' && text[after] === '[') after = closing(text, after);
      if (name === 'mintinline' && after > 0 && text[after] === '{') after = closing(text, after);
      if (after < 0) break;
      const stop = text[after] === '{' && name !== 'verb' ? closing(text, after, true) : text.indexOf(text[after], after + 1) + 1;
      if (stop <= after || text.slice(after, stop).includes('\n')) break;
      i = stop;
      command = false;
      continue;
    }
    if (name === 'begin' || name === 'end') {
      const env = /^\s*\{([^{}]*)\}/.exec(text.slice(after, after + 100));
      if (!env) break;
      after += env[0].length;
      if (name === 'end') {
        end(i);
        if (env[1] === 'document' || envs.pop()?.name !== env[1]) return out;
        i = after;
        start(i);
        continue;
      }
      end(i);
      envs.push({ name: env[1], items: false });
      start(i);
      if (RAW.test(env[1])) {
        const stop = text.indexOf(`\\end{${env[1]}}`, after);
        if (stop < 0) break;
        i = stop;
        continue;
      }
      i = args(after);
      if (i < 0) break;
      continue;
    }
    if (name === 'item' || name === 'par' || HEADING.test(name) || name === 'input' || name === 'include') {
      end(i);
      if (name === 'item' && envs.length) envs[envs.length - 1].items = true;
      start(i);
      if (text[after] === '*') after++;
      if (name === 'item') { const gap = /^\s*/.exec(text.slice(after))![0].length; if (text[after + gap] === '[') after = closing(text, after + gap); } else after = args(after);
      if (after < 0) break;
      if (name !== 'item' && name !== 'par') { i = after; end(i); } else i = after;
      // \input chapter
      command = name.startsWith('in');
      continue;
    }
    if (/^if/.test(name) && !/^if(?:f|thenelse)$/.test(name)) { conditions++; now!.safe = false; } else if (name === 'fi') { conditions = Math.max(0, conditions - 1); now!.safe = false; } else if (LOW_LEVEL.test(name) || name === 'else') now!.safe = false;
    if (text[after] === '*') after++;
    const stop = args(after, /^(?:url|href|nolinkurl)$/.test(name));
    if (stop < 0) break;
    const label = /^(?:line)?label$/.test(name) ? /^\s*\{([^{}]*)\}$/.exec(text.slice(after, stop)) : null;
    if (label) now!.labels.push({ at: i, name: label[1], line: name === 'linelabel' });
    // a word right after a command may be its argument
    command = stop === after;
    i = stop;
  }
  // What comes after a place that cannot be followed is not known to be text.
  now!.to = Math.min(i < 0 ? text.length : i, text.length);
  if (i >= 0 && i < text.length) now!.safe = false;
  out.push(now!);
  return out;
}

/** How the main file reads `file`: as running text, inside an abstract, more than once, or where no label may
 *  stand, such as a table's cell. As text when it does not read it itself. */
export function readAs(root: string, file: string): 'text' | 'abstract' | 'twice' | 'other' {
  const stem = (f: string) => f.trim().replace(/\.(?:tex|ltx)$/i, '').split('/').pop();
  let as: 'text' | 'abstract' = 'text';
  let times = 0;
  for (const m of root.matchAll(/^[^%\n]*?\\(?:input|include|subfile)\s*\{([^{}]*)\}/gm)) {
    if (stem(m[1]) !== stem(file)) continue;
    const at = m.index + m[0].length;
    const around = stretches(root).find((s) => s.safe && at >= s.from && at <= s.to);
    if (!around) return 'other';
    if (around.boxed) as = 'abstract';
    times++;
  }
  return times > 1 ? 'twice' : as;
}

/** Where a label for `pos` goes in `text` and its name, unlike those in `taken`. `lines`: hasLineNumbers. `main`:
 *  the main file, when `text` is another. */
export function referHere(text: string, pos: number, lines: boolean, taken: ReadonlySet<string>, main = ''): Refer {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  const line = text.slice(lineStart).split('\n', 1)[0];
  if (!line.trim() || /(?:^|[^\\])(?:\\\\)*%/.test(text.slice(lineStart, pos))) return { refused: IN_SENTENCE };
  const all = stretches(text, main);
  if (!all.length || pos < all[0].from) return { refused: IN_SENTENCE };
  const here = all.filter((s) => pos >= s.from && pos <= s.to);
  const s = here.find((x) => x.safe && x.spots.length > 0 && pos < x.to) ?? here.find((x) => x.safe && x.spots.length > 0);
  if (!s) return { refused: here.some((x) => x.safe) ? IN_SENTENCE : NOT_HERE };

  // The end of the word the cursor is in, else of the last one before it, else of the paragraph's first.
  const next = s.spots.find((x) => x >= pos);
  const inWord = next !== undefined && /^[\p{L}\p{M}\p{N}’'.,;:!?)\]”"-]*$/u.test(text.slice(pos, next));
  const at = (inWord ? next : [...s.spots].reverse().find((x) => x <= pos) ?? next)!;

  const lineLabel = lines && !s.boxed && !/\\(?:pagewise|running|switch)?linenumbers\b/.test(text.slice(at));
  const same = s.labels.filter((l) => (l.line ? isLineLabel(l.name) : l.name.startsWith('place:')) && Math.abs(l.at - at) < 60)
    .sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
  if (same) return { label: same.name, at, insert: '' };

  const words = text.slice(Math.max(s.from, at - 120), at).replace(/\\[a-zA-Z]+\*?|\$[^$]*\$/g, ' ').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z][a-z0-9]{2,}/g) ?? [];
  const name = words.filter((w) => !/^(?:the|and|was|were|are|for|with|that|this|from|has|had|have|not|but)$/.test(w)).slice(-2).join('-').slice(0, 30) || 'change';
  const prefix = lineLabel ? 'line:' : 'place:';
  let label = `${prefix}${name}`;
  for (let n = 2; taken.has(label); n++) label = `${prefix}${name}-${n}`;
  return { label, at, insert: `\\${lineLabel ? 'linelabel' : 'label'}{${label}}` };
}
