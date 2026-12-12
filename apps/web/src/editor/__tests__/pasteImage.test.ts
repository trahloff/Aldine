import { describe, expect, it } from 'vitest';
import { clipboardImage, droppedImagePath, figureLabel, freePath, imagePathProblem, imageSnippet, labelsIn, lacksGraphicx, pastedImagePath, placeSnippet, uniqueLabel } from '../pasteImage';

function clipboard(data: Record<string, string>, files: Array<{ type: string }> = []) {
  const items = [
    ...Object.keys(data).map((type) => ({ kind: 'string', type, getAsFile: () => null })),
    ...files.map((f) => ({ kind: 'file', type: f.type, getAsFile: () => ({ type: f.type }) as File })),
  ];
  return { items: items as unknown as DataTransferItemList, getData: (t: string) => data[t] ?? '' };
}

describe('which pastes are images', () => {
  it('takes a screenshot or a copied image, which carry no plain text', () => {
    expect(clipboardImage(clipboard({}, [{ type: 'image/png' }]))?.type).toBe('image/png');
    // a browser's Copy image: the HTML is only the <img>
    expect(clipboardImage(clipboard({ 'text/html': '<img src="https://x/y.png">' }, [{ type: 'image/png' }]))?.type).toBe('image/png');
  });

  it('pastes text as before, even when a picture of it comes along', () => {
    expect(clipboardImage(clipboard({ 'text/plain': 'a' }))).toBeNull();
    expect(clipboardImage(clipboard({ 'text/plain': 'Revenue\t12', 'text/html': '<table>' }, [{ type: 'image/png' }]))).toBeNull();
    expect(clipboardImage(clipboard({ 'text/plain': '  ' }, [{ type: 'application/pdf' }]))).toBeNull();
  });
});

describe('the pasted image\'s name and text', () => {
  it('proposes a dated name in figures/, PNG unless it is a JPEG', () => {
    const at = new Date(2026, 10, 9, 8, 5, 3);
    expect(pastedImagePath('image/png', at)).toBe('figures/pasted-20261109-080503.png');
    expect(pastedImagePath('image/jpeg', at)).toBe('figures/pasted-20261109-080503.jpg');
    expect(pastedImagePath('image/gif', at, '')).toBe('pasted-20261109-080503.png');
  });

  it('keeps a dropped file\'s own name, in characters a TeX path reads', () => {
    const at = new Date(2026, 10, 9, 8, 5, 3);
    expect(droppedImagePath('my plot (2).png', 'image/png', at)).toBe('figures/my-plot-2.png');
    expect(droppedImagePath('scan.JPEG', 'image/jpeg', at)).toBe('figures/scan.jpg');
    expect(droppedImagePath('diagram.webp', 'image/webp', at)).toBe('figures/diagram.png');
    expect(droppedImagePath('Übersicht.png', 'image/png', at, '')).toBe('Ubersicht.png');
    expect(droppedImagePath('…', 'image/png', at)).toBe('figures/pasted-20261109-080503.png');
  });

  it('refuses paths LaTeX or the project cannot take', () => {
    expect(imagePathProblem('figures/a.png')).toBeNull();
    expect(imagePathProblem('a.JPEG')).toBeNull();
    expect(imagePathProblem('')).toMatch(/file name/);
    expect(imagePathProblem('../a.png')).toMatch(/inside the project/);
    expect(imagePathProblem('/a.png')).toMatch(/inside the project/);
    expect(imagePathProblem('.hidden/a.png')).toMatch(/inside the project/);
    expect(imagePathProblem('a.gif')).toMatch(/\.png or \.jpg/);
    expect(imagePathProblem('my plot.png')).toMatch(/spaces/);
    expect(imagePathProblem('50%.png')).toMatch(/spaces/);
  });

  it('writes \\includegraphics, or a figure with a caption and a label', () => {
    expect(imageSnippet('figures/a.png', 'figures/a.png', false)).toBe('\\includegraphics[width=0.8\\linewidth]{figures/a.png}');
    expect(imageSnippet('../fig/a b.png', 'fig/a b.png', true, '  ')).toBe([
      '\\begin{figure}[htbp]',
      '    \\centering',
      '    \\includegraphics[width=0.8\\linewidth]{../fig/a b.png}',
      '    \\caption{}',
      '    \\label{fig:a-b}',
      '  \\end{figure}',
    ].join('\n'));
    expect(figureLabel('figures/pasted-20261109-080503.png')).toBe('fig:pasted-20261109-080503');
  });

  it('gives a figure a line of its own', () => {
    const fig = imageSnippet('a.png', 'a.png', true);
    expect(placeSnippet('a.png', 'a.png', true, '', '')).toBe(fig);
    expect(placeSnippet('a.png', 'a.png', true, 'See ', ' more')).toBe(`\n${fig}\n`);
    expect(placeSnippet('a.png', 'a.png', false, 'See ', ' more')).toBe('\\includegraphics[width=0.8\\linewidth]{a.png}');
    expect(placeSnippet('a.png', 'a.png', true, '  ', '')).toBe(imageSnippet('a.png', 'a.png', true, '  '));
  });
});

describe('names, labels and graphicx', () => {
  it('picks a free name for a second paste in the same second', () => {
    const taken = new Set(['figures/pasted-1.png', 'figures/pasted-1-2.png']);
    expect(freePath('figures/pasted-1.png', (p) => taken.has(p))).toBe('figures/pasted-1-3.png');
    expect(freePath('figures/new.png', (p) => taken.has(p))).toBe('figures/new.png');
  });

  it('keeps a figure label unique in the project', () => {
    expect(uniqueLabel('fig:plot', new Set(['fig:plot', 'fig:plot-2']))).toBe('fig:plot-3');
    expect(uniqueLabel('fig:plot', new Set())).toBe('fig:plot');
    expect(labelsIn('\\label{a} % \\label{b}\n\\label{c}')).toEqual(['a', 'c']);
    expect(placeSnippet('a.png', 'a.png', true, '', '', 'fig:a-2')).toContain('\\label{fig:a-2}');
  });

  it('warns about graphicx only when it is plainly missing', () => {
    const doc = (pre: string, cls = 'article') => `\\documentclass[11pt]{${cls}}\n${pre}\n\\begin{document}\n\\usepackage{graphicx}\n\\end{document}\n`;
    expect(lacksGraphicx(doc('\\usepackage{amsmath,hyperref}'))).toBe(true);
    expect(lacksGraphicx(doc('% \\usepackage{graphicx}'))).toBe(true);
    expect(lacksGraphicx(doc('\\usepackage[final]{graphicx}'))).toBe(false);
    expect(lacksGraphicx(doc('\\usepackage{tikz}'))).toBe(false);
    expect(lacksGraphicx(doc('\\usepackage{mystyle}'))).toBe(false);
    expect(lacksGraphicx(doc('\\input{preamble}'))).toBe(false);
    expect(lacksGraphicx(doc('', 'beamer'))).toBe(false);
    expect(lacksGraphicx(doc('', 'elsarticle'))).toBe(false);
    expect(lacksGraphicx('no class at all')).toBe(false);
  });
});
