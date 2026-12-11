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
