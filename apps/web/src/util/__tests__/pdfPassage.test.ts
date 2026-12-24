import { describe, expect, it } from 'vitest';
import { findPassage, PAGE_END, placePassage, type Spot } from '../pdfPassage';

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
  const at = findPassage(TEX, { before, text, after }, [line]);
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
    const at = findPassage(TEX, { before: 'The field was cold. The ', text: 'wall', after: ' was old.' }, [4])!;
    expect(TEX.slice(at.from, at.from + 12)).toBe('wall was old');
    const near = findPassage(TEX, { before: 'was warm. The field was cold. ', text: 'The', after: ' wall was old' }, [8])!;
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
  const at = (text: string, near: string, before: string, after: string) => findPassage(PAPER, { before, text, after }, [lineOf(near)]);
  const f = (source: string, text: string, line: number | null = 1, before = '', after = '') => {
    const r = findPassage(source, { before, text, after }, line === null ? [] : [line]);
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

  describe('beside a note that is switched off', () => {
    const before = 'The plants were watered daily and stood in the open field. ', after = ' in every plot at noon. The stems were tied to a stake.';
    const s = (note: string) => `The plants were watered daily and stood in the open field. We measured the angle ${note} in every plot at noon. The stems were tied to a stake.`;
    it('finds the words, before it, behind it and across it', () => {
      const t = s('\\ownernote{ask Bea}');
      expect(f(t, 'We measured the angle', 1, before, after)).toBe('We measured the angle');
      expect(f(t, 'in every plot', 1, `${before}We measured the angle `, ' at noon. The stems were tied to a stake.')).toBe('in every plot');
      expect(f(t, 'the angle in every', 1, `${before}We measured `, ' plot at noon. The stems were tied to a stake.')).toBe('the angle \\ownernote{ask Bea} in every');
    });
    it('refuses with too few words beside it, and when it turns the sentence round', () => {
      expect(f('Red walls \\ownernote{ask Bea} lean.', 'Red walls', 1, '', ' lean.')).toBeNull();
      expect(f(s('\\new{was not}'), 'We measured the angle', 1, before, after)).toBeNull();
    });
    it('takes no copy that says more in a command, when the words themselves are gone', () => {
      const copy = 'We measured the \\new{upper} angle in every plot at noon.';
      expect(f(`The plants were watered daily.\n\nShade had no effect. ${copy} We went home.`, 'We measured the angle', 1, 'The plants were watered daily. ', ' in every plot at noon. The stems were tied to a stake.')).toBeNull();
    });
  });

  it('never lands in comments, labels, keys or file names', () => {
    const twice = '\\begin{comment}\nThe wall was warm.\n\\end{comment}\nText.\nThe wall was warm.';
    expect(findPassage(twice, { before: '', text: 'The wall was warm.', after: '' }, [2])!.from).toBe(twice.lastIndexOf('The'));
    expect(f('Row one \\\\% old wall text\nnew text', 'wall')).toBeNull();
    for (const s of ['\\section{Data}\\label{sec:wall}\nText.', 'See \\cite{smith2020wall}.', '\\input{wall}', '\\includegraphics{wall}', 'See \\ref{wall}.']) expect(f(s, 'wall'), s).toBeNull();
  });

  it('without a line from SyncTeX, only the words around tell the place', () => {
    const s = 'Then one two three four five six seven eight nine ten eleven.';
    expect(f(s, 'three four five six', null)).toBeNull();
    expect(f(s, 'three four five six', null, 'Then one two ', ' seven eight nine ten eleven')).toBe('three four five six');
  });

  it('refuses words that fit two places alike', () => {
    expect(f('It is so.\n\nIt is so.', 'It is so', null)).toBeNull();
    const two = 'Red blue green pink.\n\nRed blue green pink.';
    expect(findPassage(two, { before: '', text: 'Red blue green pink', after: '' }, [3])!.from).toBe(two.lastIndexOf('Red'));
    // the empty line behind a paragraph is its end
    expect(findPassage(two, { before: '', text: 'Red blue green pink', after: '' }, [2])!.from).toBe(0);
    expect(f(two, 'Red blue green pink', null)).toBeNull();
  });

  it('is quick in a long file', () => {
    const words = Array.from({ length: 60000 }, (_, i) => `w${(i * 7919) % 5003}`), big = words.join(' ').replace(/((?:\S+ ){12})/g, '$1\n');
    const text = words.slice(20000, 20400).join(' '), from = performance.now();
    findPassage(big, { before: words.slice(19980, 20000).join(' ') + ' ', text, after: ` ${words.slice(20400, 20420).join(' ')}` }, [1700]);
    expect(performance.now() - from).toBeLessThan(5000);
  });
});

describe('findPassage: a sentence that stands twice', () => {
  /** `pdf`: the page, the selection in [[ ]]; `near`: how the paragraph SyncTeX names begins. */
  const at = (pdf: string, source: string, near: string | null) => {
    const [, before, text, after] = /^([\s\S]*)\[\[([\s\S]*)\]\]([\s\S]*)$/.exec(pdf)!;
    const r = findPassage(source, { before, text, after }, near === null ? [] : [source.slice(0, source.indexOf(near)).split('\n').length]);
    return r && source.slice(r.from, r.to);
  };

  it.each<[string, string, string, string | null]>([
    ['edited since', 'In the first group, plants were watered daily. [[The difference was not significant.]] We then repeated the test in shade.\nIn the second group, plants were left dry. The difference was not significant. We then moved them indoors.',
      'In the first group, plants were watered daily. The difference was significant. We then repeated the test in shade.\n\nIn the second group, plants were left dry. The difference was not significant. We then moved them indoors.', 'In the first'],
    ['deleted since', 'We measured height. [[There was no effect of light.]] In the next trial we measured width.\nWe measured mass. There was no effect of light. In the last trial we measured colour.',
      'We measured height. In the next trial we measured width.\n\nWe measured mass. There was no effect of light. In the last trial we measured colour.', 'We measured height'],
    ['deleted since, its twin in the same paragraph', 'We tied the stems. Shade had [[no effect]] on the growth of the leaves in our plots. It rained. Shade had no effect on the growth of the leaves in our plots. The wall was warm.',
      'We tied the stems. It rained. Shade had no effect on the growth of the leaves in our plots. The wall was warm.', 'We tied'],
    ['one word, edited since', 'Leaves in the first plot were green and [[healthy]] in the summer months. Roots in the second plot were green and healthy in the winter.',
      'Leaves in the first plot were green and vital in the summer months.\n\nRoots in the second plot were green and healthy in the winter.', 'Leaves'],
    ['a cell of a table, edited since', 'Treatment Lean Height\nSun 12 40\nShade [[3]] 40\nDark 12 40',
      '\\begin{tabular}{lrr}\nTreatment & Lean & Height\\\\\nSun & 12 & 40\\\\\nShade & 5 & 40\\\\\nMoon & 3 & 40\\\\\nDark & 12 & 40\\\\\n\\end{tabular}', 'Shade'],
    ['edited since, one of three in a row', 'A dry winter shows a dry leaf. Shade had no effect on the growth of the leaves in our plots. Shade had no effect on the growth of the leaves in our [[plots. Shade]] had no effect on the growth of the leaves in our plots. A small summer.',
      'A dry winter shows a dry leaf. Shade had no effect on the growth of the leaves in our plots. Shade had no effect on the growth of the leaves in our plots. Shade not had no effect on the growth of the leaves in our plots. A small summer.', 'A dry'],
    ['in a note to the authors', 'Warm walls help. [[The effect is small in shade.]] We go on to discuss it.',
      '\\todo{The effect is small in shade. We must check.}\nWarm walls help. \\new{The effect is} tiny \\new{in shade.} We go on to discuss it.', 'Warm walls'],
    ['in a branch that is never printed', 'Warm walls help. [[The effect is small in shade.]] We go on.',
      '\\iffalse\nWarm walls help. The effect is small in shade. We go on.\n\\fi\nWarm walls help. \\result{x} in shade. We go on.', 'Warm walls help. \\result'],
    ['in the bibliography', '[3] A. Smith. [[The effect of shade on sunflowers.]] Journal of Plants.', 'As Smith says, the effect of shade on sunflowers is small. Journal of Plants agrees.', null],
    ['with other words behind it', '[[The method is slow and hard]] to use in the field.', 'Our method is good.\n\nThe method is slow and hard. To use in the lab.', 'Our'],
    ['in the list of figures', 'List of Figures\n1 [[The lean of a stem in sun.]] . . . 3\n2 The lean of a stem in shade . . 4',
      '\\listoffigures\nText.\n\\begin{figure}\\caption{The lean of a stem in sun.}\\end{figure}\n\\begin{figure}\\caption{The lean of a stem in shade.}\\end{figure}', null],
  ])('refuses it when it was %s', (_name, pdf, source, near) => {
    expect(at(pdf, source, near)).toBeNull();
  });

  const BETWEEN = 'All procedures followed the guidelines of the university and were approved in advance. Participants were recruited online and paid five euros. They gave their consent before the study began. Each session took twenty minutes and was supervised by one of the authors. Nobody was told the purpose of the study until the very end.';
  it('refuses the copy of a whole paragraph when its own one was edited since', () => {
    const picked = BETWEEN.replace('their consent before', '[[their consent before]]');
    const source = `\\section{Experiment 1}\n${BETWEEN.replace('their consent', 'written consent')}\n\n\\section{Experiment 2}\n${BETWEEN}`;
    expect(at(`1 Experiment 1\n${picked}\n2 Experiment 2\n${BETWEEN}`, source, 'All procedures')).toBeNull();
    // SyncTeX a paragraph off is no reason to refuse words that stand once
    expect(at(`1 Experiment 1\n${picked}`, `\\section{Experiment 1}\n${BETWEEN}\n\nIt rained.`, 'It rained')).toBe('their consent before');
  });
  it('compares on behind a formula or a citation when the words stand twice', () => {
    const twin = 'The untied stems were measured every day at noon by two people using a wooden protractor.';
    const pdf = `The rows ran from north to south. ${twin.replace('protractor', '[[protractor]]')}\n1${PAGE_END}Leaves were counted once a week. The plots were watered at a distance of x = 12. ${twin}\n2`;
    const source = (first: string, what: string) => `The rows ran from north to south. ${first}\n\n\\newpage\nLeaves were counted once a week. The plots were watered at a distance ${what}.\n${twin}`;
    for (const what of ['of $x = 12$', 'of a metre~\\cite{smith}']) {
      expect(at(pdf, source('It rained.', what), 'The rows')).toBeNull();
      const s = source(twin, what), r = findPassage(s, { before: pdf.slice(0, pdf.indexOf('[[')), text: 'protractor', after: pdf.slice(pdf.indexOf(']]') + 2) }, [1]);
      expect(r?.from ?? s.indexOf('protractor')).toBe(s.indexOf('protractor'));
    }
  });

  it('takes the sentence an own command stands in', () => {
    expect(at('They found that [[the old method fails in shade]] most of the time.', 'They found that the \\sys{} fails in shade most of the time.', 'They')).toBe('the \\sys{} fails in shade');
  });
  it('reads on behind \\fi and \\else', () => {
    expect(at('One two. [[Three four five six.]] Seven eight.', 'One two. \\iffalse a \\ifx b c \\fi d \\else\nThree four five six. \\fi Seven eight.', 'One')).toBe('Three four five six.');
  });
});

describe('findPassage: what interrupts the text of a page', () => {
  const source = String.raw`\title{How far apart}
The stems were tied to a stake.\footnote{The stake was made of hazel and reached the shoulder.} This is important, as a stem bends under its own weight.
\begin{figure}\caption{The lean of the stem falls with the distance.}\end{figure}
\section{Method}
Each plot held twelve plants in two rows, and the mean $\bar{\theta}_i$ was taken twice.`;
  const page = `The stems were tied to a stake.1 This is important, as a stem\n1The stake was made of hazel and reached the\nshoulder.\n3${PAGE_END}bends under its own\nFigure 1: The lean of the stem falls with the dis-\ntance.\nweight.\n2 Method\nEach plot held twelve plants in two rows, and the\nmean ¯θi was taken twice.\n4`;
  const at = (text: string, line: number) => {
    const i = page.indexOf(text), r = findPassage(source, { before: page.slice(0, i), text, after: page.slice(i + text.length) }, [line]);
    return r && source.slice(r.from, r.to);
  };

  it('finds a whole footnote', () => {
    expect(at('The stake was made of hazel and reached the\nshoulder.', 2)).toBe('The stake was made of hazel and reached the shoulder.');
  });
  it('finds a whole caption', () => {
    expect(at('The lean of the stem falls with the dis-\ntance.', 3)).toBe('The lean of the stem falls with the distance.');
  });
  it('finds text beside and across footnotes, floats and page numbers', () => {
    expect(at('This is important', 2)).toBe('This is important');
    expect(at('bends under', 2)).toBe('bends under');
    expect(at('Each plot held', 5)).toBe('Each plot held');
    expect(at(page.slice(page.indexOf('This is'), page.indexOf('bends under') + 11), 2)).toBe('This is important, as a stem bends under');
  });
  it('keeps an accent over a formula apart from the word before it', () => {
    expect(at('two rows, and the\nmean ¯θi was taken', 5)).toBe(String.raw`two rows, and the mean $\bar{\theta}_i$ was taken`);
  });
  it.each<[string, string]>([
    ['Fran\\c{c}ois', 'François'], ['Fran\\c cois', 'Fran¸cois'], ['Fran{\\c c}ois', 'François'], ['Dvo\\v{r}\\\'ak', 'Dvořák'], ['Erd\\H{o}s', 'Erd˝os'], ['Erd\\H os', 'Erdős'],
    ['Stra{\\ss}e', 'Straße'], ['Stra\\ss e', 'Straße'], ['Gro\\ss{}mann', 'Großmann'], ['\\AE r{\\o}', 'Ærø'], ['{\\L}\\\'od\\\'z', 'Łódź'], ['na\\"{\\i}ve', 'na¨ıve'], ['\\c{S}ahin', 'Şahin'], ['\\AA rhus', 'Århus'],
  ])('reads %s', (tex, pdf) => {
    const s = `We met ${tex} there in the garden.`;
    expect(findPassage(s, { before: 'We ', text: `met ${pdf} there`, after: ' in the garden.' }, [1])).toEqual({ from: 3, to: s.indexOf(' in') });
    expect(findPassage(s, { before: `We met ${pdf} `, text: 'there', after: ' in the garden.' }, [1])).not.toBeNull();
  });
  it('keeps the word behind a letter command apart when a blank is printed', () => {
    expect(findPassage('The Stra{\\ss}e and wall.', { before: 'The Straße ', text: 'and wall', after: '.' }, [1])).toEqual({ from: 15, to: 23 });
  });
  it('reads the ligatures of a font without names', () => {
    const r = findPassage('It is a significant effect of flat walls.', { before: 'It is a ', text: 'signi\x1ccant e\x1bect', after: ' of \x1dat walls.' }, [1]);
    expect(r).toEqual({ from: 8, to: 26 });
  });
  it('ends a citation where its bracket ends', () => {
    const s = 'It was a dry summer in the garden. The plants were watered daily~\\cite{a}.\n\n\\section{Discussion}\nIt rained.';
    expect(findPassage(s, { before: 'It was a dry summer in the garden. The plants were ', text: 'watered daily [1].\n5 Discussion', after: '\nIt rained.' }, [1, 3])).toMatchObject({ to: s.indexOf('}\nIt') });
  });
});

describe('placePassage', () => {
  const files: Record<string, string> = {
    'intro.tex': '\\section{Introduction}\nThe effect was significant in the first year. We measured it in every plot of the garden.\n',
    'method.tex': '\\section{Method}\nThe stems were tied to a stake. The effect was significant in the first year. We measured it at noon.\n',
  };
  const p = { before: '1 Introduction\n', text: 'The effect was significant in the first year.', after: ' We measured it in every plot of the garden.\n2 Method\nThe stems were tied to a stake. The effect was significant in the first year.' };
  const place = (start: Spot | null, inside: (Spot | null)[], open: string | null = null) => placePassage(p, start, inside, open, async (f) => files[f] ?? null);

  it('goes by the middle of the lines, not by their start', async () => {
    expect(await place({ file: 'method.tex', line: 2 }, [{ file: 'intro.tex', line: 2 }])).toMatchObject({ file: 'intro.tex', from: files['intro.tex'].indexOf('The effect') });
  });
  it('refuses when the text of that file does not match, and points there', async () => {
    expect(await place({ file: 'intro.tex', line: 2 }, [{ file: 'method.tex', line: 2 }])).toEqual({ file: null, near: { file: 'method.tex', line: 2 } });
  });
  it('lets the text decide between files, and points nowhere when it cannot', async () => {
    expect(await place(null, [{ file: 'method.tex', line: 2 }, { file: 'intro.tex', line: 2 }])).toMatchObject({ file: 'intro.tex' });
    files['copy.tex'] = files['intro.tex'];
    expect(await place(null, [{ file: 'copy.tex', line: 2 }, { file: 'intro.tex', line: 2 }])).toEqual({ file: null, near: null });
  });
  it('says when only a command whose words are not in the PDF is in the way', async () => {
    const at = (tex: string) => placePassage({ before: 'We measured the angle in ', text: 'every plot', after: ' at noon. The stems were tied.' }, { file: 'a.tex', line: 1 }, [], null, async () => tex);
    expect(await at('We measured the angle in every plot \\todo{why not earlier} at noon. The stems were tied.')).toMatchObject({ file: null, hidden: true });
    const plain = await at('We measured the angle in every plot at dusk. The stems were tied.');
    expect(plain.file).toBeNull();
    expect(plain).not.toHaveProperty('hidden');
  });
  it('searches the open file only when SyncTeX names nothing', async () => {
    expect(await place(null, [null], 'intro.tex')).toMatchObject({ file: 'intro.tex' });
    expect(await place({ file: null, line: 4 }, [{ file: null, line: 4 }], 'intro.tex')).toEqual({ file: null, near: null });
  });

  it('a long run of commands beside a passage does not hold the page up', () => {
    const words = Array.from({ length: 120 }, (_, i) => `w${String.fromCharCode(97 + (i % 26), 97 + ((i * 7) % 26), 97 + Math.floor(i / 26))}`);
    const run = words.map((w) => `\\acrodef{${w}x}{${w}y ${w}z}\n`).join('');
    const p = { before: `${words.slice(0, 40).join(' ')} `, text: words.slice(40, 80).join(' '), after: ` ${words.slice(80).join(' ')}` };
    const t = performance.now();
    findPassage(`${words.slice(0, 60).join(' ')}\n${run}${words.slice(60).join(' ')}\n`, p, [1]);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});
