// What the image smokes typeset and how they read the result: smoke-image.mjs
// through a running stack, smoke-compiler.mjs straight against a compiler
// container. One copy, so both gates hold a compiler to the same documents.

/** biblatex with the biber backend, two pages, one citation that must resolve. */
export const biblatexMain = String.raw`\documentclass{article}
\usepackage[backend=biber,style=numeric]{biblatex}
\addbibresource{refs.bib}
\begin{document}
\title{Release smoke}\author{Aldine CI}\maketitle
A citation that must resolve: \cite{smoke2026}.
\newpage
Second page, so the PDF has more than one.
\printbibliography
\end{document}
`;

export const biblatexRefs = `@article{smoke2026,
  author  = {Smoke, Test},
  title   = {A reference that only exists in this test},
  journal = {Journal of Release Checks},
  year    = {2026},
}
`;

/** pdfLaTeX alone: no bibliography tool, no packages beyond the format's own. */
export const plainMain = String.raw`\documentclass{article}
\begin{document}
\section{Plain}
A document that needs nothing but pdf\LaTeX.
\end{document}
`;

/** A heading, a formula and a table: what an accessible PDF has tags for. */
export const accessibleMain = String.raw`\documentclass{article}
\usepackage[english]{babel}
\title{Sacks of rye}
\author{A. Miller}
\begin{document}
\maketitle
\section{Weights}
A sack weighs $w = 12$ stones.

\begin{tabular}{lr}
Sack & Weight \\ \hline
First & 12 \\
Second & 11
\end{tabular}
\end{document}
`;

/**
 * Theorems that share a counter, declared both ways, under amsthm and thmtools
 * (apps/compiler/thmtools-sibling.sh). The log gets the numbers: a lemma after
 * Theorem 1 is Lemma 2, and a reference calls Claim 3 "Claim", not "Theorem".
 */
export const theoremsMain = String.raw`\documentclass{article}
\usepackage{amsthm,thmtools}
\usepackage{hyperref}
\newtheorem{theorem}{Theorem}
\newtheorem{claim}[theorem]{Claim}
\declaretheorem[sibling=theorem]{lemma}
\begin{document}
\begin{theorem}\label{t}One.\end{theorem}
\begin{lemma}\label{l}Two.\end{lemma}
\begin{claim}\label{c}Three.\end{claim}
\autoref{t}, \autoref{l}, \autoref{c}.
\makeatletter
\typeout{SHARED \@ifundefined{r@c}{}{\getrefnumber{t}\getrefnumber{l}\getrefnumber{c} \claimautorefname}}
\end{document}
`;

/** What theoremsMain's last run writes to the log. */
export const THEOREM_NUMBERS = 'SHARED 123 Claim';

/**
 * cleveref's names for amsthm's theorems (apps/compiler/cleveref-names.sh): one
 * with a shared counter, one with its own, and one named by hand, which wins.
 */
export const crefMain = String.raw`\documentclass{article}
\usepackage{amsthm}
\usepackage{hyperref}
\usepackage{cleveref}
\crefname{fact}{truth}{truths}
\newtheorem{theorem}{Theorem}
\newtheorem{claim}[theorem]{Claim}
\newtheorem{assumption}{Assumption}
\newtheorem{fact}{Fact}
\begin{document}
\begin{claim}\label{c}One.\end{claim}
\begin{assumption}\label{a}Two.\end{assumption}
\begin{fact}\label{f}Three.\end{fact}
\cref{c}, \Cref{a}, \cref{f}.
\makeatletter
\typeout{BYHAND \csname cref@fact@name\endcsname}
\end{document}
`;

/** What crefMain writes to the log, and what cleveref writes for a name it does not have (it prints "??"). */
export const CREF_BY_HAND = 'BYHAND truth';
export const MISSING_CREF_NAME = /cref reference format for|undefined references/i;

/** minted's colours come from a program TeX starts (apps/compiler/latexminted.sh). */
export const mintedMain = String.raw`\documentclass{article}
\usepackage{minted}
\begin{document}
\begin{minted}{python}
def double(x):  # twice
    return 2 * x
\end{minted}
\end{document}
`;
/** TeX reading the coloured listing that program wrote. */
export const MINTED_COLOURED = /_minted\/\w+\.highlight\.minted/;

/** memoize keeps the picture as a PDF of its own; without its program (memoize-extract.pl) the typeset fails. */
export const memoizeMain = String.raw`\documentclass{article}
\usepackage{memoize}
\usepackage{tikz}
\begin{document}
\begin{tikzpicture}\fill (0,0) circle (1);\end{tikzpicture}
\end{document}
`;

/** Linguistics: numbered examples with glosses, and a tree. */
export const linguisticsMain = String.raw`\documentclass{article}
\usepackage{qtree}
\usepackage{gb4e}
\begin{document}
\begin{exe}
\ex\label{cat} \gll die Katze schl\"aft\\ the cat sleeps\\
\trans The cat sleeps.
\end{exe}
Example (\ref{cat}) has this tree: \Tree [.S [.NP die Katze ] [.VP schl\"aft ] ]
\end{document}
`;

/** PSTricks, for XeLaTeX and LuaLaTeX, and a chess board, which needs fonts of its own. */
export const pstricksMain = String.raw`\documentclass{article}
\usepackage{pstricks,pst-node,pst-plot}
\begin{document}
\begin{pspicture}(0,0)(4,3)
\psframe[fillstyle=solid,fillcolor=red](0,0)(1,1)
\rput(3,2){\circlenode{a}{A}}\rput(1,2){\circlenode{b}{B}}\ncline{->}{a}{b}
\psplot{0}{4}{x 90 mul sin}
\end{pspicture}
\end{document}
`;
export const chessMain = String.raw`\documentclass{article}
\usepackage{xskak,chessboard,sgame}
\begin{document}
\newchessgame\mainline{1. e4 e5 2. Nf3}\par\chessboard
\begin{game}{2}{2} & $L$ & $R$\\ $T$ & $2,2$ & $0,3$\\ $B$ & $3,0$ & $1,1$ \end{game}
\end{document}
`;

/** Papers in English that load a package for Japanese or Korean, by its name. */
export const eastAsianMains = Object.fromEntries([
  ['ascmac', String.raw`\usepackage{ascmac}`, String.raw`\begin{screen}A note in a box.\end{screen}`],
  ['babel-japanese', String.raw`\usepackage[main=english,japanese]{babel}`, 'A paper in English.'],
  ['kotex', String.raw`\usepackage{kotex}`, 'A paper in English.'],
].map(([name, loads, text]) => [name, `\\documentclass{article}\n${loads}\n\\begin{document}\n${text}\n\\end{document}\n`]));

/** A log that says a citation stayed unresolved, or that biber has yet to run through. */
export const UNRESOLVED_CITATION = /undefined (references|citations)|Citation .* undefined|Please \(re\)run Biber/i;

/**
 * Pages the engine reports having written. pdfTeX compresses its object
 * streams, so the page tree is not greppable in the PDF's bytes; the engine's
 * own "Output written on … (N pages" line is.
 */
export function pagesWritten(log) {
  const written = /Output written on [^\n]*\((\d+) pages?/.exec(log || '');
  return written ? Number(written[1]) : 0;
}

/**
 * fetch() against a port that still refuses connections can leave its promise
 * unsettled (undici on Node 22/24); with nothing else on the event loop the
 * script then exits 13 ("unsettled top-level await") instead of retrying. The
 * timer must stay referenced (no AbortSignal.timeout, which unrefs its timer)
 * so the loop lives until the race settles.
 */
export function fetchWithTimeout(url, init, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`fetch ${url} timed out after ${ms} ms`)), ms);
  });
  return Promise.race([fetch(url, init), timeout]).finally(() => clearTimeout(timer));
}
