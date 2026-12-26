import { INSTANCE } from '../instance';
import type { CompileError } from '../api';

/** Plain-English hints for the most common LaTeX errors. */

/** pdfLaTeX's error for a character its input encoding cannot typeset (a Greek letter, ≤). */
const UNICODE_CHAR = /Unicode character (\S+) \(U\+[0-9A-F]+\)/i;

/** With the support contact the operator set (ALDINE_SUPPORT, or on /admin). */
const ADMINISTRATOR = `the administrator of this server${INSTANCE?.support ? ` (${INSTANCE.support.value})` : ''}`;

/** `author`: what someone who cannot change the server reads instead, whom to ask first. */
const HINTS: Array<{ re: RegExp; hint: string; author?: string }> = [
  { re: UNICODE_CHAR, hint: 'pdfLaTeX can’t typeset “$1”. Typeset with XeLaTeX and a font that has it, or write it as a LaTeX command (pasting in Visual mode does this for you).' },
  { re: /Missing character: There is no (\S+) /, hint: 'The font has no “$1”, so the PDF leaves it out. Choose a font that has it with \\setmainfont (fontspec), or write it as a LaTeX command.' },
  { re: /Undefined control sequence/i, hint: 'A command isn’t defined — check its spelling, or add the \\usepackage that provides it.' },
  { re: /Missing \$ inserted/i, hint: 'A formula starts or ends where TeX did not expect it. Check four things here and just above: an _ in a name needs a backslash (\\_), a dollar sign in an amount of money needs one too (\\$), a formula needs a $ at both ends, and a formula must not contain an empty line.' },
  { re: /File `?([^']+?)\.sty'? not found/i, hint: 'The package “$1” isn’t in this server’s TeX Live image (or is misspelled in \\usepackage). Add “RUN tlmgr install $1” to a derived compiler image (README: “Need a package it does not have?”), or set ALDINE_TEXLIVE=-full and pull again to get all of TeX Live.',
    author: `Ask ${ADMINISTRATOR} to install the package “$1”, or check its spelling.` },
  { re: /File `?([^']+?)\.cls'? not found/i, hint: 'The document class “$1” isn’t in this server’s TeX Live image — upload the .cls into the project, add “RUN tlmgr install $1” to a derived compiler image (README: “Need a package it does not have?”), or set ALDINE_TEXLIVE=-full and pull again to get all of TeX Live.',
    author: `Ask ${ADMINISTRATOR} to install the document class “$1”, or upload its .cls into the project.` },
  { re: /File `?([^']+?)'? not found/i, hint: 'The file isn’t in the project — check the path in \\input, \\include, or \\includegraphics.' },
  { re: /Environment .* undefined/i, hint: 'The \\begin{…} environment isn’t defined — load the package that provides it.' },
  { re: /\\begin\{.*\} on input line .* ended by \\end\{.*\}/i, hint: 'Mismatched \\begin/\\end pair — every \\begin{x} must close with \\end{x}.' },
  { re: /Missing \\begin\{document\}/i, hint: 'Content appears before \\begin{document} — move text after it (or a stray character sits in the preamble).' },
  { re: /Runaway argument|File ended while scanning/i, hint: 'An argument never closed — look for a missing closing brace }.' },
  { re: /Extra \}, or forgotten/i, hint: 'Brace mismatch — an extra } or a missing { earlier in the line.' },
  { re: /Citation .* undefined|Empty bibliography/i, hint: 'The citation key isn’t in a .bib the document loads — check the key, and that \\addbibresource or \\bibliography names its .bib.' },
  { re: /Reference .* undefined/i, hint: 'No matching \\label — typeset twice or fix the label name.' },
  { re: /Overfull \\hbox/i, hint: 'A line is too wide — often a long word or URL; consider \\sloppy or breaking it manually.' },
  { re: /Package biblatex Error: Please \(re\)run Biber/i, hint: 'The bibliography needs another pass — typeset again.' },
  { re: /Paragraph ended before .* was complete/i, hint: 'A command argument spans a blank line — remove the blank line or close the argument.' },
  { re: /Emergency stop/i, hint: 'TeX gave up here; the log says what it read last.' },
];

/** `admin`: the reader runs this server, so a missing package says how to install it. */
export function hintFor(message: string, admin: boolean): string | null {
  for (const { re, hint, author } of HINTS) {
    const m = re.exec(message);
    if (m) return (admin ? hint : author ?? hint).replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? '');
  }
  return null;
}

/** What a row of the Problems list advises: what the server read from the sources, else what the message alone allows. */
export const adviceFor = (e: CompileError, admin: boolean) => e.hint ?? hintFor(e.message, admin);

/** Whether the PDF leaves out characters its font lacks: no plain success, whatever TeX says. */
export const dropsCharacters = (errors: CompileError[]) => errors.some((e) => e.open && e.message.startsWith('Missing character: '));

/** What an error says when TeX gave up at it (CompileError.stopped). */
export const STOPPED = { here: 'TeX stopped at this error.', 'no-pdf': 'TeX stopped at this error and produced no PDF.' } as const;

/** Whether the error is one another engine fixes: pdfLaTeX stopping at a Unicode character. */
export function offersUnicodeEngine(message: string): boolean {
  return UNICODE_CHAR.test(message);
}
