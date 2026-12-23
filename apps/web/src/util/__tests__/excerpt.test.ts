import { describe, expect, it } from 'vitest';
import { excerpt } from '../excerpt';

describe('excerpt', () => {
  it('reads LaTeX as text', () => {
    expect(excerpt('And where do the 12 \\% come from? The number falls', 80)).toBe('And where do the 12 % come from? The number falls');
    expect(excerpt('at 10\\,cm, see Table~\\ref{tab:a} and \\textbf{\\emph{bold}}\\\\ next % a note', 80)).toBe('at 10 cm, see Table tab:a and bold next');
    expect(excerpt('the set \\{a, b\\} in {\\it one}', 80)).toBe('the set {a, b} in one');
    expect(excerpt('\\begin{answer}{R1.5}\nText', 80)).toBe('R1.5 Text');
  });
  it('cuts what is long and never comes out empty', () => {
    expect(excerpt('abcdef', 3)).toBe('abc…');
    expect(excerpt('\\maketitle', 80)).toBe('\\maketitle');
  });
});
