/**
 * Words in LaTeX prose. The server and the editor each hold this file, byte
 * for byte (wordcount.test.mjs): edit src/latexwords.ts and copy it to
 * apps/web/src/util/latexwords.ts.
 *
 * What is no word follows texcount, which cannot run here, as the editor
 * counts while you type: keys and file names, and all of a drawing, the text
 * in its nodes included. In doubt a name is counted, never text left out.
 */

/** Comments, and what is printed as it stands: a command in either is none. */
const LITERAL = /\\%|%.*|\\(?:verb\*?|lstinline(?:\[[^\][]*\])?)([^a-zA-Z\s*{[])(.*?)\1|\\begin\{(verbatim|Verbatim|lstlisting|minted|comment)(\*?)\}/g;

/** Pictures drawn by code. */
const DRAWING = /\\begin\{(tikzpicture|tikzcd|circuitikz|pgfpicture|pspicture|picture)(\*?)\}|\\(tikz|tikzset|pgfplotsset)(?![a-zA-Z@])/g;
/** What follows a \tikz that draws up to the next semicolon. */
const DRAWS = /^\\(?:draw|fill|filldraw|shade|shadedraw|path|node|coordinate|clip|matrix|foreach|pattern|graph|pic)(?![a-zA-Z@])[^;]*;/;
/** The longest such drawing. */
const MAX_INLINE = 5000;

/** Commands whose argument is a key or a file, not text. \href and \hyperref are not here: theirs is text. */
const NAMES = [
  '(?:line)?label', 'bibitem', 'tikzmark', 'changedat',
  '(?:|eq|page|auto|autopage|[nN]ame|[cC]|[cC]page|labelc|labelcpage|namec|nameC|lcnamec|[vV]|vpage|[fF]|full|sub|title|pretty|th|z|zc|zcpage|line)ref',
  '(?:no|full|footfull|[pP]aren|[fF]oot|[tT]ext|[sS]mart|[aA]uto|[sS]uper)?[cC]ite(?:[pt](?:alias)?|al[pt]|num|(?:full)?author|year(?:par)?|title|url|date|s|A|N|NP|(?:author|year)NP)?',
  'input', 'include', 'includeonly', 'subfile', 'includegraphics', 'includepdf', 'includesvg', 'externaldocument',
  'documentclass', 'usepackage', 'RequirePackage', 'usetikzlibrary', '(?:this)?pagestyle',
  'bibliography', 'bibliographystyle', 'addbibresource',
].join('|');
const KEY = String.raw`\s?\{[^{}]*\}`;
// A second group belongs to a range alone: after any other command it is text in braces.
const NAMED = new RegExp(String.raw`\\(?:[cCvV](?:page)?refrange\*?${KEY}${KEY}|(?:${NAMES})(?![a-zA-Z@])\*?(?:\s*\[[^\][]*\])*${KEY})`, 'g');

/** `find` for each kind of end; one that is missing once is not looked for again, as each search reads to the end of the text. */
function ends() {
  const missing = new Set<string>();
  return (what: string, find: () => number) => {
    if (missing.has(what)) return -1;
    const end = find();
    if (end === -1) missing.add(what);
    return end;
  };
}

/** `src` without comments, and with only the words of what is printed as it stands. */
function withoutLiterals(src: string): string {
  const words = (s: string) => ` ${s.replace(/[^\p{L}\p{N}'’\-\n]/gu, ' ')} `;
  const endOf = ends();
  let out = '';
  let kept = 0;
  LITERAL.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = LITERAL.exec(src));) {
    let put = '';
    let end = LITERAL.lastIndex;
    if (m[0] === '\\%') continue;
    if (m[1]) put = words(m[2]);
    else if (m[3]) {
      const close = `\\end{${m[3]}${m[4]}}`;
      const at = endOf(close, () => src.indexOf(close, end));
      if (at === -1) continue;
      put = words(src.slice(end, at));
      end = at + close.length;
    }
    out += src.slice(kept, m.index) + put;
    kept = LITERAL.lastIndex = end;
  }
  return out + src.slice(kept);
}

/** Where the group that opens at `at` ends; -1 when it does not. */
function groupEnd(src: string, at: number, open: string, close: string): number {
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === open) depth++;
    else if (src[i] === close && --depth === 0) return i + 1;
  }
  return -1;
}

/** Where the environment whose \begin ends at `at` ends, others of its name in it included; -1 when it does not. */
function environmentEnd(src: string, at: number, name: string): number {
  const open = `\\begin{${name}}`, close = `\\end{${name}}`;
  let begin = src.indexOf(open, at);
  let i = at;
  for (let depth = 1; depth > 0;) {
    const end = src.indexOf(close, i);
    if (end === -1) return -1;
    if (begin !== -1 && begin < end) {
      depth++;
      i = begin + open.length;
      begin = src.indexOf(open, i);
    } else {
      depth--;
      i = end + close.length;
    }
  }
  return i;
}

function withoutDrawings(src: string): string {
  const endOf = ends();
  let out = '';
  let kept = 0;
  DRAWING.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = DRAWING.exec(src));) {
    let end = DRAWING.lastIndex;
    if (m[1]) end = endOf(m[1] + m[2], () => environmentEnd(src, end, m![1] + m![2]));
    else {
      const next = () => { while (/\s/.test(src[end] ?? '')) end++; return src[end]; };
      if (next() === '[') end = endOf(']', () => groupEnd(src, end, '[', ']'));
      if (end === -1) continue;
      if (next() === '{') end = endOf('}', () => groupEnd(src, end, '{', '}'));
      else {
        const drawn = m[3] === 'tikz' && DRAWS.exec(src.slice(end, end + MAX_INLINE));
        if (!drawn) continue;
        end += drawn[0].length;
      }
    }
    if (end === -1) continue;
    out += `${src.slice(kept, m.index)} `;
    kept = DRAWING.lastIndex = end;
  }
  return out + src.slice(kept);
}

export function latexWordCount(src: string): number {
  const stripped = withoutDrawings(withoutLiterals(src))
    .replace(NAMED, ' ')
    .replace(/\\begin\{[^}]*\}|\\end\{[^}]*\}/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g, ' EQN ') // math counts as one word
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]{0,2000}\])*/g, ' ') // commands (keep brace contents)
    .replace(/[{}~]/g, ' ');
  const words = stripped.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu);
  return words ? words.length : 0;
}
