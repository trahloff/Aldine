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
    expect(find('that sun-\nflowers lean', 4)).toBe('that sunflowers lean');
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
