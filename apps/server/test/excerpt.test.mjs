/** The commented passage as Home shows it (excerpt.ts). */
import { eq } from './assert.mjs';
import { excerpt } from '../src/excerpt.ts';

eq(excerpt('And where do the 12 \\% come from?'), 'And where do the 12 % come from?', 'an escape is its character');
eq(excerpt('M\\"uller, Ng\\~{o} and Dvo\\v{r}\\\'ak in Stra\\ss e'), 'Müller, Ngõ and Dvořák in Straße', 'accents are letters');
eq(excerpt('at 10\\,cm, see Table~\\ref{tab:a} and \\textbf{\\emph{bold}}\\\\[2pt] next % a note'), 'at 10 cm, see Table tab:a and bold next', 'commands go, their arguments stay');
eq(excerpt('the set \\{a, b\\} in \\includegraphics[width=1cm]{one}'), 'the set {a, b} in one', 'braces and options');
eq(excerpt('\\begin{answer}{R1.5}\nText'), 'R1.5 Text', 'an environment');
eq(excerpt('\\maketitle'), '\\maketitle', 'never empty');
console.log('excerpt: ok');
