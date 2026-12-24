import { describe, expect, it } from 'vitest';
import { findPassage } from '../pdfPassage';

const TEX = String.raw`\documentclass{article}
\begin{document}
\section{Introduction}\label{sec:intro}
Gardeners have long suspected that sunflowers lean towards warm walls. Few have measured it.
% Few have measured it, says the reviewer.
One row stood \emph{next to a brick wall}, the other in the open. We measured the angle $\theta$ of each stem.
As Section~\ref{sec:intro} suggests, warmth may explain the efficient growth. M\"uller agrees with the others.
The wall was warm. The field was cold. The wall was old.
\end{document}
`;
const find = (text: string, line = 1, before = '', after = '') => {
  const at = findPassage(TEX, { before, text, after }, line);
  return at && TEX.slice(at.from, at.to);
};

describe('findPassage', () => {
  it('finds plain words, across line breaks of the page', () => {
    expect(find('long suspected that\nsunflowers lean', 4)).toBe('long suspected that sunflowers lean');
  });
  it('takes a word that is only partly selected as a whole', () => {
    expect(find('ong suspected that sunfl', 4, 'Gardeners have l', 'owers lean towards')).toBe('long suspected that sunflowers');
  });
  it('joins a word hyphenated at the end of a line', () => {
    expect(find('that sun-\nflowers lean', 4, 'Gardeners have long suspected ', ' towards warm walls')).toBe('that sunflowers lean');
  });
  it('reads past commands, formulas and references', () => {
    expect(find('stood next to a brick wall, the other', 6)).toBe(String.raw`stood \emph{next to a brick wall}, the other`);
    expect(find('the angle θ of each stem', 6)).toBe(String.raw`the angle $\theta$ of each stem`);
    expect(find('As Section 1 suggests, warmth', 7)).toBe(String.raw`As Section~\ref{sec:intro} suggests, warmth`);
  });
  it('reads ligatures and accents', () => {
    expect(find('the eﬃcient growth. Müller agrees', 7)).toBe(String.raw`the efficient growth. M\"uller agrees`);
  });
  it('keeps the punctuation the selection ends with, and never lands in a comment', () => {
    expect(find('Few have measured it.', 5)).toBe('Few have measured it.');
  });
  it('tells equal words apart by what is around them', () => {
    const at = findPassage(TEX, { before: 'The field was cold. The ', text: 'wall', after: ' was old.' }, 4)!;
    expect(TEX.slice(at.from, at.from + 12)).toBe('wall was old');
    const near = findPassage(TEX, { before: 'was warm. The field was cold. ', text: 'The', after: ' wall was old' }, 8)!;
    expect(TEX.slice(near.from, near.from + 12)).toBe('The wall was');
    expect(near.from).toBe(TEX.indexOf('The wall was old'));
  });
  it('gives up on text the source does not hold', () => {
    expect(find('References and further reading', 4)).toBeNull();
    expect(find('θ = 4', 4)).toBeNull();
    expect(find(' . ', 4)).toBeNull();
  });
});

const PAPER = String.raw`\documentclass[twocolumn]{article}
\newcommand{\sys}{Heliotrack}
\newcommand{\result}[1]{42}
\begin{document}
\title{Sunflowers and warm walls}
\maketitle
\begin{abstract}
We show that sunflowers near a wall lean by 12 degrees. The effect is not significant in shade.
\end{abstract}
\section{Introduction}\label{sec:wall}
Gardeners suspect that sunflowers lean towards warm walls~\cite{mueller2020wall}. The effect is significant in sun. We counted \result{plants} plants with \sys{} in 3 plots.
\sys{} is cheap. The method of Smith is slow.
\section{Method}
The effect is not significant in shade. We repeat it in 7 plots over 12 weeks.
See the references for earlier work on plant growth.
\begin{figure}\caption{The effect is significant in sun, as the wall shows.}\label{fig:wall}\end{figure}
\bibliography{refs}
\end{document}
`;

describe('findPassage: rather no comment than one on other words', () => {
  const lineOf = (s: string) => PAPER.slice(0, PAPER.indexOf(s)).split('\n').length;
  const at = (text: string, near: string, before: string, after: string) => findPassage(PAPER, { before, text, after }, lineOf(near));
  const f = (source: string, text: string, line: number | null = 1, before = '', after = '') => {
    const r = findPassage(source, { before, text, after }, line);
    return r && source.slice(r.from, r.to);
  };

  it.each([
    ['a citation number', '3', 'Gardeners', 'suspect that sunflowers lean towards warm walls [', ']. The effect is significant in sun. We counted 42 plants'],
    ['the number a macro prints', '42', 'Gardeners', 'in sun. We counted ', ' plants with Heliotrack in 3 plots.'],
    ['such a number that also stands in the text', '12', 'Gardeners', 'in sun. We counted ', ' plants with Heliotrack in 3 plots.'],
    ['the word a macro prints, which its definition holds', 'Heliotrack', 'Gardeners', 'We counted 42 plants with ', ' in 3 plots.'],
    ['a macro and the word after it', 'Heliotrack is', 'is cheap', 'in 3 plots. ', ' cheap. The method of Smith'],
    ['an equation number', '(3)', 'repeat it', 'in shade. ', ' We repeat it in 7 plots'],
    ['the heading of the bibliography', 'References', '\\bibliography', 'earlier work on plant growth.\n', '\n[1] J. Mueller. Plant growth near a wall. 2020.'],
    ['a title in the bibliography', 'Plant growth', '\\bibliography', 'References\n[1] J. Mueller. ', ' near a wall. Journal of Plants 7, 2020.'],
    ['an author in the bibliography', 'Smith', '\\documentclass', 'References\n[1] J. Mueller. Plant growth near a wall. 2020. [2] ', '. The slow method. 2019'],
    ['a longer title there', 'The effect of shade on sunflowers', '\\documentclass', '[2] Smith. ', '. Journal of Plants 7, 2020.'],
    ['a label', 'wall', '\\documentclass', '', ''],
    ['a caption number', 'Figure 1', 'caption', 'earlier work on plant growth.\n', ': The effect is significant in sun, as the wall shows.'],
    ['a page number', '7', 'caption', '', ''],
    ['words that stand twice, with neighbours of neither', 'effect is not significant', 'Gardeners', 'walls. The ', ' in the dark'],
    ['a sentence rewritten since', 'The effect was not clear in shade', 'repeat it', 'Method\n', ' We repeat it in 7 plots'],
  ])('refuses %s', (_name, text, near, before, after) => {
    expect(at(text, near, before, after)).toBeNull();
  });

  it('takes the one of two equal sentences whose neighbours match', () => {
    const s = 'The effect is not significant in shade.';
    expect(at(s, 'We show', 'Method\n', ' We repeat it in 7 plots')!.from).toBe(PAPER.lastIndexOf(s));
    expect(at(s, 'repeat it', 'lean by 12 degrees. ', '\n1 Introduction Gardeners')!.from).toBe(PAPER.indexOf(s));
    expect(at('all', 'We show', 'We show that sunflowers near a w', ' lean by 12 degrees.')!.from).toBe(PAPER.indexOf('wall lean'));
  });

  it('refuses when the text has changed since the PDF was made', () => {
    expect(f('Intro.\nThe effect is significant in sun.', 'The effect is not significant in sun.', 2)).toBeNull();
    expect(f('The effect is not significant in sun.', 'The effect is significant in sun.', 1)).toBeNull();
    expect(f('We saw a gain of 7 percent in mice.', 'We saw a gain of 12 percent in rats', 1)).toBeNull();
    expect(f('Alpha beta gamma delta epsilon.', 'Alpha beta gamma delta (Smith 2020)', 1)).toBeNull();
    expect(f(String.raw`The gain is $12$ percent in all mice.`, 'The gain is 7 percent in all mice.', 1)).toBeNull();
    expect(f(String.raw`The gain is $12$ percent in all mice.`, 'The gain is 12 percent in all mice.', 1)).toBe('The gain is $12$ percent in all mice.');
  });

  it('refuses a macro whose own words the PDF does not show', () => {
    expect(f(String.raw`The effect is \deleted{not} significant in sun.`, 'The effect is significant in sun.')).toBeNull();
    expect(f(String.raw`The effect is \hl{highly} significant in sun.`, 'The effect is highly significant in sun.')).toBe(String.raw`The effect is \hl{highly} significant in sun.`);
  });

  it('reads through a macro inside the selection, and keeps out of definitions', () => {
    const s = 'We counted 42 plants with Heliotrack in 3 plots.';
    const r = at(s, 'Gardeners', 'The effect is significant in sun. ', ' Heliotrack is cheap')!;
    expect(PAPER.slice(r.from, r.to)).toBe(String.raw`We counted \result{plants} plants with \sys{} in 3 plots.`);
    expect(f('\\newcommand{\\a}{one two three four five}\n\\begin{document}\nText.\n\\end{document}', 'one two three four five')).toBeNull();
  });

  it('never drops what was selected before a heading', () => {
    const s = 'The root is $x$ here.\n\\section{Method}\nWe repeat it in many plots.';
    expect(f(s, 'so 2 Method\nWe repeat it', 2, 'The root is x here. It is ', ' in many plots.')).toBeNull();
    expect(f(s, '4\n2 Method\nWe repeat it', 2, 'The root is x = ', ' in many plots.')).toBeNull();
    expect(f(s, '2 Method\nWe repeat it', 2, 'The root is x here.\n', ' in many plots.')).toBe('Method}\nWe repeat it');
  });

  it('finds the title in the preamble', () => {
    expect(f('\\documentclass{article}\n\\title{Sunflowers and warm walls}\n\\author{Olive Owner}\n\\begin{document}\n\\maketitle\n\\end{document}', 'Sunflowers and warm', 5, '', ' walls\nOlive Owner')).toBe('Sunflowers and warm');
    expect(f('\\documentclass{article}\n\\title{Sunflowers and warm walls}\n\\author{Olive Owner}\n\\begin{document}\n\\maketitle\n\\end{document}', 'Sunflowers and warm walls', 5, '', '\nOlive Owner\nDecember 24, 2026')).toBe('Sunflowers and warm walls');
  });

  it('finds words with a hyphen or an accent at the end of a line', () => {
    expect(f('This is a well-known result here', 'well-\nknown', 1, 'This is a ', ' result here')).toBe('well-known');
    expect(f('Der Autor Müller sagt das', 'M¨\nuller', 1, 'Der Autor ', ' sagt das')).toBe('Müller');
  });

  it('never lands in comments, labels, keys or file names', () => {
    const twice = '\\begin{comment}\nThe wall was warm.\n\\end{comment}\nText.\nThe wall was warm.';
    expect(findPassage(twice, { before: '', text: 'The wall was warm.', after: '' }, 2)!.from).toBe(twice.lastIndexOf('The'));
    expect(f('Row one \\\\% old wall text\nnew text', 'wall')).toBeNull();
    for (const s of ['\\section{Data}\\label{sec:wall}\nText.', 'See \\cite{smith2020wall}.', '\\input{wall}', '\\includegraphics{wall}', 'See \\ref{wall}.']) expect(f(s, 'wall'), s).toBeNull();
  });

  it('without a line from SyncTeX, only the words around tell the place', () => {
    const s = 'One two three four five six seven eight.';
    expect(f(s, 'three four five six', null)).toBeNull();
    expect(f(s, 'three four five six', null, 'one two ', ' seven eight')).toBe('three four five six');
  });

  it('refuses words that fit two places alike', () => {
    expect(f('It is so.\n\nIt is so.', 'It is so', null)).toBeNull();
    const two = 'Red blue green pink.\n\nRed blue green pink.';
    expect(findPassage(two, { before: '', text: 'Red blue green pink', after: '' }, 3)!.from).toBe(two.lastIndexOf('Red'));
    expect(f(two, 'Red blue green pink', 2)).toBeNull();
  });

  it('is quick in a long file', () => {
    const words = Array.from({ length: 60000 }, (_, i) => `w${(i * 7919) % 5003}`), big = words.join(' ').replace(/((?:\S+ ){12})/g, '$1\n');
    const text = words.slice(20000, 20400).join(' '), from = performance.now();
    findPassage(big, { before: words.slice(19980, 20000).join(' ') + ' ', text, after: ` ${words.slice(20400, 20420).join(' ')}` }, 1700);
    expect(performance.now() - from).toBeLessThan(5000);
  });
});
