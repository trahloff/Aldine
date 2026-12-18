/**
 * The submission cleaner (texclean.ts): what it takes out of a .tex file and
 * what it must leave alone. Every case states the TeX meaning it keeps.
 */
import { eq, check } from './assert.mjs';
import { cleanTex, loadsCommentPackage } from '../src/texclean.ts';

const clean = (src, opts = { notes: true, commentEnv: true }) => cleanTex(src, opts).text;

// ---- comments and the end of the line ----
eq(clean('a % note\nb\n'), 'a\nb\n', 'a space before the % stands for the end of line, so the comment goes with it');
eq(clean('a% note\nb\n'), 'a%\nb\n', 'a % right after the text keeps a bare %, or a space would appear');
eq(clean('\\newcommand{\\x}{%\n  y%\n}\n'), '\\newcommand{\\x}{%\n  y%\n}\n', 'bare line-end % in a definition stay as they are');
eq(clean('% header\n% more\n\\documentclass{article}\n'), '\\documentclass{article}\n', 'lines that were only comments go');
eq(clean('para one\n% between\npara one, still\n'), 'para one\npara one, still\n', 'a comment line inside a paragraph goes without splitting it');
eq(clean('a\n\n% c\n\nb\n'), 'a\n\nb\n', 'no double blank line where a comment line stood between two');
eq(clean('a\n   % indented\nb\n'), 'a\nb\n', 'an indented comment line goes too');
eq(clean('50\\% of it % says who\n'), '50\\% of it\n', '\\% is a percent sign, not a comment');
eq(clean('line\\\\% c\n'), 'line\\\\%\n', 'after \\\\ (a line break) the % does start a comment');
eq(clean('a\\%\\%b % c\n'), 'a\\%\\%b\n', 'two escaped percents in a row');
eq(clean('x\r\n% c\r\ny % d\r\n'), 'x\r\ny\r\n', 'CRLF files stay CRLF');

// ---- verbatim and URLs ----
const verb = '\\begin{verbatim}\n% shown in the paper\n50% x\n\\end{verbatim}\n';
eq(clean(verb), verb, 'verbatim bodies are copied as they are');
eq(clean('\\begin{lstlisting}[language=Python]\nx = 1 % 2\n\\end{lstlisting}\n'), '\\begin{lstlisting}[language=Python]\nx = 1 % 2\n\\end{lstlisting}\n', 'lstlisting too');
eq(clean('\\begin{minted}{python}\nprint("%d" % 3)\n\\end{minted}\n'), '\\begin{minted}{python}\nprint("%d" % 3)\n\\end{minted}\n', 'minted too');
eq(clean('\\verb|50%| off % c\n'), '\\verb|50%| off\n', '\\verb arguments keep their %');
eq(clean('\\verb*!%!\n'), '\\verb*!%!\n', '\\verb* with another delimiter');
eq(clean('\\lstinline{a%b} % c\n'), '\\lstinline{a%b}\n', '\\lstinline with braces');
eq(clean('\\mintinline{c}|x%y|\n'), '\\mintinline{c}|x%y|\n', '\\mintinline');
eq(clean('\\url{https://x.org/a%20b} % c\n'), '\\url{https://x.org/a%20b}\n', '\\url keeps an encoded space');
eq(clean('\\href{https://x.org/%7Eme}{my page % comment\n}\n'), '\\href{https://x.org/%7Eme}{my page\n}\n', '\\href: the URL is kept, its text is cleaned');

// ---- blocks ----
eq(clean('\\iffalse\nold text\n\\fi\nnew text\n'), 'new text\n', '\\iffalse … \\fi goes with its lines');
eq(clean('\\iffalse\na \\ifx\\x\\y b\\else c\\fi d\n\\fi\nkept\n'), 'kept\n', 'nested conditionals end at the matching \\fi');
eq(clean('\\iffalse\n% \\fi in a comment does not end it\nstill hidden\n\\fi\nkept\n'), 'kept\n', 'a \\fi inside a comment is not the end');
eq(clean('\\iffalse\nA\n\\else\nB % note\n\\fi\nC\n'), 'B\nC\n', '\\iffalse … \\else keeps the else branch, cleaned');
eq(clean('\\if0\ngone\n\\fi\nkept\n'), 'kept\n', '\\if0 is a false block');
eq(clean('\\if00 stays\\fi\n'), '\\if00 stays\\fi\n', '\\if00 is true and stays');
eq(clean('\\let\\ifdraft\\iffalse\n'), '\\let\\ifdraft\\iffalse\n', 'an \\iffalse that is not at the start of a line is a value, not a block');
eq(clean('\\iffalse\nno end\n'), '\\iffalse\nno end\n', 'without its \\fi nothing is removed');
eq(clean('\\ifthenelse{x}{y}{z}\n\\iffalse\n\\ifthenelse{a}{b}{c}\n\\fi\nk\n'), '\\ifthenelse{x}{y}{z}\nk\n', '\\ifthenelse is no conditional to nest on');
eq(clean('\\begin{comment}\nnot for the reviewers\n\\end{comment}\nafter\n'), 'after\n', 'comment environments go when the package loads');
eq(cleanTex('\\begin{comment}\nvisible\n\\end{comment}\n', { notes: true }).text, '\\begin{comment}\nvisible\n\\end{comment}\n', 'a comment environment the document defines itself is text');

// ---- notes ----
eq(clean('Text \\todo{check this} more.\n'), 'Text more.\n', 'an inline \\todo goes, with one space left');
eq(clean('\\todo[inline,color=red]{a {nested} note}\nnext\n'), 'next\n', 'a \\todo with options and nested braces, on its own line');
eq(clean('\\todo{spans\n% a comment with }\ntwo lines}\nafter\n'), 'after\n', 'a note over several lines, a } in a comment does not end it');
eq(clean('\\missingfigure{plot}\n\\listoftodos\n\\listoftodos[Notes]\nx\n'), 'x\n', '\\missingfigure and \\listoftodos');
eq(clean('a\\todoi{inline}b\n'), 'ab\n', 'easy-todo \\todoi');
eq(clean('\\newcommand{\\todo}[1]{}\n\\renewcommand\\todo[1]{\\relax}\n\\let\\oldtodo\\todo\n'), '\\newcommand{\\todo}[1]{}\n\\renewcommand\\todo[1]{\\relax}\n\\let\\oldtodo\\todo\n', 'definitions of \\todo stay');
eq(clean('\\usepackage{todonotes}\n'), '\\usepackage{todonotes}\n', 'the package line stays, so nothing else breaks');
eq(clean('\\todolist\n'), '\\todolist\n', 'only whole command names: \\todolist is not \\todo');
eq(cleanTex('x \\todo{y}\n', { notes: false }).text, 'x \\todo{y}\n', 'notes stay when not asked for');

// ---- after \end{document} ----
eq(clean('x\n\\end{document}\nscratch notes\n\\section{old}\n'), 'x\n\\end{document}\n', 'whatever follows \\end{document} goes');
check(cleanTex('x\n\\end{document}\nscratch\n').stats.trailing, 'and the stats say so');

// ---- counts ----
const s = cleanTex('% a\nb % c\n\\iffalse\nz\n\\fi\n\\todo{t}\n', { notes: true }).stats;
eq(s, { comments: 2, blocks: 1, notes: 1, trailing: false }, 'stats count what went');

// ---- which documents have a comment environment to drop ----
check(loadsCommentPackage(['\\usepackage{amsmath,comment}']), 'comment in a list');
check(loadsCommentPackage(['\\usepackage[x]{verbatim}']), 'verbatim with options');
check(!loadsCommentPackage(['\\newenvironment{comment}{}{}']), 'a defined environment is not the package');

console.log('texclean: ok');
