/** Plain-English hints for the most common LaTeX errors. */

/** pdfLaTeX's error for a character its input encoding cannot typeset (a Greek letter, ≤). */
const UNICODE_CHAR = /Unicode character (\S+) \(U\+[0-9A-F]+\)/i;

const HINTS: Array<{ re: RegExp; hint: string }> = [
  { re: UNICODE_CHAR, hint: 'pdfLaTeX can’t typeset “$1”. Typeset with XeLaTeX and a font that has it, or write it as a LaTeX command (pasting in Visual mode does this for you).' },
  { re: /Missing character: There is no (\S+) /, hint: 'The font has no “$1”, so the PDF leaves it out. Choose a font that has it with \\setmainfont (fontspec), or write it as a LaTeX command.' },
  { re: /Undefined control sequence/i, hint: 'A command isn’t defined — check its spelling, or add the \\usepackage that provides it.' },
  { re: /Missing \$ inserted/i, hint: 'Math content outside math mode — wrap symbols like _ ^ \\alpha in $…$.' },
  { re: /File `?([^']+?)\.sty'? not found/i, hint: 'The package “$1” isn’t in this server’s TeX Live image (or is misspelled in \\usepackage). Self-hosting? Add “RUN tlmgr install $1” to a derived compiler image (README: “Need a package it does not have?”), or set ALDINE_TEXLIVE=-full and pull again to get all of TeX Live.' },
  { re: /File `?([^']+?)\.cls'? not found/i, hint: 'The document class “$1” isn’t in this server’s TeX Live image — upload the .cls into the project, add “RUN tlmgr install $1” to a derived compiler image (README: “Need a package it does not have?”), or set ALDINE_TEXLIVE=-full and pull again to get all of TeX Live.' },
  { re: /File `?([^']+?)'? not found/i, hint: 'The file isn’t in the project — check the path in \\input, \\include, or \\includegraphics.' },
  { re: /Environment .* undefined/i, hint: 'The \\begin{…} environment isn’t defined — load the package that provides it.' },
  { re: /\\begin\{.*\} on input line .* ended by \\end\{.*\}/i, hint: 'Mismatched \\begin/\\end pair — every \\begin{x} must close with \\end{x}.' },
  { re: /Missing \\begin\{document\}/i, hint: 'Content appears before \\begin{document} — move text after it (or a stray character sits in the preamble).' },
  { re: /Runaway argument/i, hint: 'An argument never closed — look for a missing closing brace }.' },
  { re: /Extra \}, or forgotten/i, hint: 'Brace mismatch — an extra } or a missing { earlier in the line.' },
  { re: /Citation .* undefined|Empty bibliography/i, hint: 'The citation key isn’t in a .bib the document loads — check the key, and that \\addbibresource or \\bibliography names its .bib.' },
  { re: /Reference .* undefined/i, hint: 'No matching \\label — typeset twice or fix the label name.' },
  { re: /Overfull \\hbox/i, hint: 'A line is too wide — often a long word or URL; consider \\sloppy or breaking it manually.' },
  { re: /Package biblatex Error: Please \(re\)run Biber/i, hint: 'The bibliography needs another pass — typeset again.' },
  { re: /Paragraph ended before .* was complete/i, hint: 'A command argument spans a blank line — remove the blank line or close the argument.' },
  { re: /Emergency stop/i, hint: 'TeX gave up here; the log says what it read last.' },
];

/** With TeX in the browser (browsertex/) a missing file is not this server's
 *  install gap: everything in TeX Live is fetched on demand. */
const BROWSER_TEX_HINTS: Array<{ re: RegExp; hint: string }> = [
  { re: /File `?([^']+?)\.sty'? not found/i, hint: 'The package “$1” isn’t in TeX Live, or is misspelled in \\usepackage — this server fetches every TeX Live package on demand, unless it cannot reach its TeX Live mirror. A package from elsewhere: upload its .sty into the project.' },
  { re: /File `?([^']+?)\.cls'? not found/i, hint: 'The document class “$1” isn’t in TeX Live, or is misspelled — this server fetches every TeX Live class on demand, unless it cannot reach its TeX Live mirror. A class from a publisher: upload its .cls into the project.' },
];
let browserTex = false;
/** Set once the server says it hands out TeX for the browser. */
export function setBrowserTexHints(on: boolean): void { browserTex = on; }

export function hintFor(message: string): string | null {
  for (const { re, hint } of browserTex ? [...BROWSER_TEX_HINTS, ...HINTS] : HINTS) {
    const m = re.exec(message);
    if (m) return hint.replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? '');
  }
  return null;
}

/** TeX's own sign-off after a real error ("Emergency stop", "==> Fatal error
 *  occurred, no output PDF file produced!"): nothing to fix on its own line. */
const SIGN_OFF = /^(?:!\s*)?(?:Emergency stop|(?:==>\s*)?Fatal error occurred)/i;

export function isSignOff(message: string): boolean {
  return SIGN_OFF.test(message.trim());
}

/** A problem as the errors list holds it: what the folding needs of one. */
interface Problem { type: string; message: string }

/**
 * Drops each sign-off that follows a real error and names, for that error,
 * what the sign-off said: TeX stopped there, and with "no output PDF file
 * produced" that there is no PDF. A sign-off with no real error before it
 * stays in the list, since it is then the only word on why the run failed.
 * Relies on `problems` being in log order, as the compiler reports them
 * (apps/compiler/server.js parseLog; a .blg's errors come after the log's).
 */
export function foldSignOffs<T extends Problem>(problems: T[]): { problems: T[]; stopped: Map<T, string> } {
  const kept: T[] = [];
  const stopped = new Map<T, string>();
  let last: T | null = null;
  for (const p of problems) {
    if (p.type === 'error' && isSignOff(p.message)) {
      if (last) {
        const noPdf = /no output PDF/i.test(p.message) || stopped.get(last) === STOPPED_NO_PDF;
        stopped.set(last, noPdf ? STOPPED_NO_PDF : STOPPED);
        continue;
      }
    } else if (p.type === 'error') last = p;
    kept.push(p);
  }
  return { problems: kept, stopped };
}

export const STOPPED = 'TeX stopped at this error.';
export const STOPPED_NO_PDF = 'TeX stopped at this error and produced no PDF.';

/** Whether the error is one another engine fixes: pdfLaTeX stopping at a Unicode character. */
export function offersUnicodeEngine(message: string): boolean {
  return UNICODE_CHAR.test(message);
}
