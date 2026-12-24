/**
 * The submission cleaner (texclean.ts): what it takes out of a .tex file and
 * what it must leave alone. Every case states the TeX meaning it keeps.
 */
import { eq, check } from './assert.mjs';
import { cleanTex, projectTex } from '../src/texclean.ts';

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
// a \\todo of the project's own: every argument goes, or the note itself would be printed
const own = (def, use) => { const src = `${def}\n`; const p = projectTex([src]); return cleanTex(use, { notes: true, noteArgs: p.noteArgs }).text; };
const twoArgs = '\\newcommand{\\todo}[2]{\\ifdraft TODO (#1): #2\\fi}';
eq(own(twoArgs, 'Tea \\todo{Ada}{is this the {right} tea?} is hot.\n'), 'Tea is hot.\n', 'a \\todo with two arguments goes with both');
eq(own(twoArgs, '\\todo{Ada}%\n  {over two lines}\nnext\n'), 'next\n', 'also with a line end between them');
eq(own(twoArgs, '\\todo{Ada}\n\nA paragraph.\n'), 'A paragraph.\n', 'one that is not followed by both goes as far as it is there');
eq(own('\\newcommand{\\todo}[2][Ada]{#1: #2}', 'a \\todo[Bo]{x} b {c}\n'), 'a b {c}\n', 'an optional first argument is not a mandatory one');
eq(own('\\newcommand\\todo{TODO}', '\\todo {\\bf bold}\n'), '\\todo {\\bf bold}\n', 'a \\todo without arguments takes no text with it');
eq(own('\\NewDocumentCommand{\\todo}{o m m}{}', 'x \\todo[a]{b}{c} y\n'), 'x y\n', '\\NewDocumentCommand');
eq(own('\\def\\todo#1#2{}', 'x \\todo{b}{c} y\n'), 'x y\n', '\\def');
// However \\todo is defined, what it is given never stays.
for (const [def, use] of [
  ['\\newcommand{\\todo}{\\textcolor{red}}', '\\todo{SECRET}'],
  ['\\newcommand{\\todo}[1]{\\textbf{#1: }\\footnote}', '\\todo{me}{SECRET}'],
  ['\\def\\todo{\\marginpar}', '\\todo{SECRET}'],
  ['\\let\\todo\\note\n\\newcommand{\\note}[2]{#1#2}', '\\todo{me}{SECRET}'],
  ['\\newcommand\\todo{\\@ifnextchar[{\\todo@a}{\\todo@b}}\n\\def\\todo@a[#1]#2{}\n\\def\\todo@b#1#2{}', '\\todo{me}{SECRET}'],
  ['\\NewDocumentCommand{\\todo}{O{} m}{}', '\\todo{SECRET}'],
  ['\\NewDocumentCommand\\todo{s O{} m}{}', '\\todo*[x]{SECRET}'],
  ['\\NewDocumentCommand\\todo{m O{} m}{}', '\\todo{me}[SECRET]{SECRET}'],
  ['\\NewDocumentCommand\\todo{>{\\SplitList{,}} m D(){x} +m o}{}', '\\todo{me}(SECRET){SECRET}[SECRET]'],
  ['\\newcommandx{\\todo}[3][1=a, 3=b]{}', '\\todo[x]{SECRET}[SECRET]'],
  ['\\newcommand{\\todo}[1][]{}', '\\todo[SECRET]'],
  ['\\newcommand{\\todo}%\n  [2]{}', '\\todo{me}{SECRET}'],
  ['\\def\\todo #1#2{}', '\\todo{me}{SECRET}'],
  ['\\def\\todo[#1](#2)#3{}', '\\todo[me](SECRET){SECRET}'],
  [twoArgs, '\\todo A{SECRET}'],
  [twoArgs, '\\todo{me}% x\n  % y\n {SECRET}'],
  [twoArgs, '\\todo{me}{\\url{x%20y} SECRET}'],
  ['\\ifdraft\\newcommand{\\todo}[2]{}\\else\\newcommand{\\todo}{}\\fi', '\\todo{me}{SECRET}'],
  ['', '\\todo*{SECRET}'],
  ['', '\\todo\n  {SECRET}'],
]) eq(own(def, `a ${use} b\n`), 'a b\n', `${def} … ${use}`);
eq(own(twoArgs, 'a \\todo{x} [1] b\n'), 'a [1] b\n', 'brackets after a note are the paper\'s');
eq(own('\\begin{verbatim}\n\\newcommand{\\todo}[2]{}\n\\end{verbatim}', 'x \\todo{b} {c}\n'), 'x {c}\n', 'a definition shown in a listing does not count');
const left = cleanTex('% gone\n\\todo later\n\\newcommand{\\todo}[1]{}\n\\iffalse\nx\n\\else\n\\todo me\n\\fi\n\\verb|\\todo|\n', { notes: true });
eq(left.stats.notesLeft, [{ line: 2, command: '\\todo' }, { line: 7, command: '\\todo' }], 'a note that could not be removed is named by its line in the source');
eq(own('% \\newcommand{\\todo}[2]{}', 'x \\todo{b} {c}\n'), 'x {c}\n', 'a commented-out definition does not count');
const s = cleanTex('% a\nb % c\n\\iffalse\nz\n\\fi\n\\todo{t}\n', { notes: true }).stats;
eq(s, { comments: 2, blocks: 1, notes: 1, notesLeft: [], trailing: false }, 'stats count what went');

// ---- what the project itself declares (projectTex) ----
const info = (src) => projectTex([src]);
check(info('\\usepackage{amsmath,comment}').commentEnv, 'comment in a list');
check(info('\\usepackage[x]{verbatim}').commentEnv, 'verbatim with options');
check(!info('\\newenvironment{comment}{}{}').commentEnv, 'a defined environment is not the package');
eq([...info(String.raw`\lstnewenvironment{code}[1][]{}{}
\newminted{python}{frame=single}
\newminted[shell]{bash}{}
\DefineVerbatimEnvironment{MyVerb}{Verbatim}{}
\newtcblisting{boxed}{listing only}
\NewTCBListing{Boxed}{ !O{} }{}
\newenvironment{myv}{\VerbatimEnvironment\begin{Verbatim}}{\end{Verbatim}}`).verbatimEnvs].sort(),
['Boxed', 'MyVerb', 'boxed', 'code', 'myv', 'pythoncode', 'shell'], 'verbatim environments the project defines');
const crossed = info('\\renewenvironment{proof}{\\begin{trivlist}}{\\end{trivlist}}\n\\newenvironment{myverb}{\\VerbatimEnvironment\\begin{Verbatim}}{\\end{Verbatim}}\n');
eq([...crossed.verbatimEnvs], ['myverb'], 'a \\VerbatimEnvironment in the next definition does not make the one before it verbatim');
eq([...info('\\newenvironment{code}[1][x]{\\VerbatimEnvironment\\begin{Verbatim}[#1]}{\\end{Verbatim}}').verbatimEnvs], ['code'], 'with arguments too');
eq([...info('\\newenvironment{b}{%\n  \\VerbatimEnvironment\\begin{Verbatim}}{\\end{Verbatim}}').verbatimEnvs], ['b'], 'with the begin code opening on a `{%` line end');
eq([...info('\\newif\\ifdraft \\newif\\ifanon').conditionals].sort(), ['ifanon', 'ifdraft'], '\\newif conditionals');
eq(info(String.raw`\lstinputlisting[language=C]{src/a.c} \inputminted{python}{x.py} \verbatiminput{log.txt} \VerbatimInput[frame=single]{out}`).verbatimInputs,
  ['src/a.c', 'log.txt', 'out', 'x.py'], 'files the paper prints verbatim');

// ---- verbatim the project defines: nothing in it is a comment ----
const withEnvs = (src) => { const p = projectTex([src]); return cleanTex(src, { notes: true, commentEnv: p.commentEnv, verbatimEnvs: p.verbatimEnvs, conditionals: p.conditionals }).text; };
const lst = '\\lstnewenvironment{code}{}{}\n\\begin{code}\nprintf("%d\\n", x); % shown\n\\end{code}\n';
eq(withEnvs(lst), lst, 'a \\lstnewenvironment body keeps its %');
const mintd = '\\newminted{python}{}\n\\begin{pythoncode}\nprint(7 % 3)\n\\end{pythoncode}\n';
eq(withEnvs(mintd), mintd, 'a \\newminted environment too');
for (const env of ['pycode', 'pyblock', 'pyverbatim', 'pyconsole', 'sagesilent', 'sageblock']) {
  const src = `\\begin{${env}}\nx = 7 % 3\n\\end{${env}}\n`;
  eq(clean(src), src, `pythontex and sagetex: ${env}`);
}
eq(clean('x \\Verb|50%| y % c\n'), 'x \\Verb|50%| y\n', 'fancyvrb \\Verb keeps its %');
eq(clean('\\Verb[commandchars=\\\\\\{\\}]!a%b!\n'), '\\Verb[commandchars=\\\\\\{\\}]!a%b!\n', '\\Verb with options');
eq(clean('\\mintinline{c}|a%b| % c\n'), '\\mintinline{c}|a%b|\n', '\\mintinline');

// ---- conditionals that are not TeX's: an \iffalse block around them stays ----
const etb = '\\ifanon\\else\n\\iffalse\n\\ifstrequal{a}{b}{x}{y}\n\\fi\nAcknowledgements here.\n\\fi\nEnd.\n';
check(clean(etb).includes('Acknowledgements here.'), 'etoolbox \\ifstrequal is not counted as an \\if, so nothing past its block is eaten');
eq(clean('\\iffalse\n\\iftoggle{x}{a}{b}\n\\fi\nkept\n'), 'kept\n', 'etoolbox macros take their branches as arguments');
eq(clean('\\iffalse\n\\ifreview x\\fi\n\\fi\nkept\n'), '\\iffalse\n\\ifreview x\\fi\n\\fi\nkept\n', 'a block holding an \\if… of unknown kind stays whole');
eq(cleanTex('\\iffalse\n\\ifdraft x\\fi\n\\fi\nkept\n', { conditionals: new Set(['ifdraft']) }).text, 'kept\n', 'a \\newif conditional nests');
eq(clean('\\iffalse\n\\ifx\\a\\b c\\else d\\fi\n\\fi\nkept\n'), 'kept\n', 'TeX primitives nest');

// ---- \end{document} and control spaces ----
const stop = '\\newcommand\\stop{\\end{document}}\n\\begin{document}\nHello\n\\end{document}\n';
eq(clean(stop), stop, '\\end{document} inside a definition is not the end');
eq(clean('x\\ %c\ny\n'), 'x\\ %\ny\n', 'a control space before % stays a control space');
eq(clean('x\\\\ % c\ny\n'), 'x\\\\\ny\n', 'after \\\\ the space is an ordinary one');

console.log('texclean: ok');
