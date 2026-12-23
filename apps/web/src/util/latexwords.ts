/**
 * Words in LaTeX prose. The server and the editor each hold this file, byte
 * for byte (wordcount.test.mjs): edit src/latexwords.ts and copy it to
 * apps/web/src/util/latexwords.ts.
 *
 * What is no word follows texcount, which cannot run here, as the editor
 * counts while you type: keys and file names, and all of a drawing, the text
 * in its nodes included.
 */

/** Pictures drawn by code. */
const DRAWING = /\\begin\{(tikzpicture|tikzcd|circuitikz|pgfpicture|pspicture|picture)(\*?)\}|\\(tikz|tikzset|pgfplotsset)(?![a-zA-Z@])/g;

/** Commands whose argument is a key or a file, not text. \href and \hyperref are not here: theirs is text. */
const NAMED = new RegExp(String.raw`\\(?:${[
  '(?:line)?label', 'bibitem', 'tikzmark', 'changedat',
  '(?:|eq|page|auto|autopage|[nN]ame|[cC]|[cC]page|labelc|labelcpage|namec|nameC|lcnamec|[vV]|vpage|[fF]|full|sub|title|pretty|th|z|zc|zcpage|line)ref', '[cCvV](?:page)?refrange',
  '(?:no|full|footfull|[pP]aren|[fF]oot|[tT]ext|[sS]mart|[aA]uto|[sS]uper)?[cC]ite[a-zA-Z]*',
  'input', 'include', 'includeonly', 'subfile', 'includegraphics', 'includepdf', 'includesvg', 'externaldocument',
  'documentclass', 'usepackage', 'RequirePackage', 'usetikzlibrary', '(?:this)?pagestyle',
  'bibliography', 'bibliographystyle', 'addbibresource',
].join('|')})(?![a-zA-Z@])\*?(?:\s*\[[^\][]*\])*(?:\s?\{[^{}]*\})+`, 'g');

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

function withoutDrawings(src: string): string {
  let out = '';
  let kept = 0;
  // An end that is missing once is not looked for again: each search reads to the end of the text.
  const missing = new Set<string>();
  const endOf = (what: string, find: () => number) => {
    if (missing.has(what)) return -1;
    const end = find();
    if (end === -1) missing.add(what);
    return end;
  };
  const after = (i: number, piece: string) => { const at = src.indexOf(piece, i); return at === -1 ? -1 : at + piece.length; };
  DRAWING.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = DRAWING.exec(src));) {
    let end = DRAWING.lastIndex;
    if (m[1]) {
      const close = `\\end{${m[1]}${m[2]}}`;
      end = endOf(close, () => after(end, close));
    } else {
      const next = () => { while (/\s/.test(src[end] ?? '')) end++; return src[end]; };
      if (next() === '[') end = endOf(']', () => groupEnd(src, end, '[', ']'));
      if (end !== -1) {
        if (next() === '{') end = endOf('}', () => groupEnd(src, end, '{', '}'));
        else if (m[3] === 'tikz') end = endOf(';', () => after(end, ';'));
      }
    }
    if (end === -1) continue;
    out += `${src.slice(kept, m.index)} `;
    kept = DRAWING.lastIndex = end;
  }
  return out + src.slice(kept);
}

export function latexWordCount(src: string): number {
  const stripped = withoutDrawings(src.replace(/(^|[^\\])%.*$/gm, '$1')) // comments
    .replace(NAMED, ' ')
    .replace(/\\begin\{[^}]*\}|\\end\{[^}]*\}/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g, ' EQN ') // math counts as one word
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]{0,2000}\])*/g, ' ') // commands (keep brace contents)
    .replace(/[{}~]/g, ' ');
  const words = stripped.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu);
  return words ? words.length : 0;
}
