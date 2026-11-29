import { describe, it, expect, vi } from 'vitest';
import { EditorSelection } from '@codemirror/state';
import { latex } from 'codemirror-lang-latex';

const files: Record<string, string> = {};
vi.mock('../refresh', async (orig) => ({ ...(await orig<typeof import('../refresh')>()), pokeViews: vi.fn() }));
vi.mock('../../../api', () => ({
  api: {
    bib: () => Promise.resolve([]),
    readFile: vi.fn((_p: string, _b: string, path: string) => (path in files ? Promise.resolve(files[path]) : Promise.reject(new Error('404')))),
  },
}));

import { pokeViews } from '../refresh';
import { parseResultValues, resultValue, setVisualContext, setVisualFiles } from '../context';
import { buildAtomic, withResultValues } from '../decorations';
import { resultText } from '../widgets/chips';
import { revealField } from '../reveal';
import { parsedState } from './parsedState';

const settle = () => new Promise((r) => setTimeout(r, 0));

function chips(doc: string, anchor?: number) {
  const s = parsedState({ doc, selection: anchor === undefined ? undefined : EditorSelection.single(anchor), extensions: [latex(), revealField] });
  const out: Array<{ from: number; to: number; text: string; state: string }> = [];
  buildAtomic(s, s.field(revealField).ranges).between(0, s.doc.length, (from, to, deco) => {
    const w = deco.spec.widget as { key?: string; label: string; state: string } | undefined;
    if (w?.key !== undefined) out.push({ from, to, text: w.label, state: w.state });
  });
  return { out, doc: s.doc.toString() };
}

describe('results linked to the text (R16.1)', () => {
  it('reads \\resultdef lines, comments and broken lines aside', () => {
    const values = parseResultValues([
      '% written by analysis.py',
      '\\resultdef{acc}{93.2\\,\\%}',
      '\\resultdef {speed} {\\ensuremath{3.2\\,\\mathrm{m/s}}}',
      '% \\resultdef{commented}{1}',
      '\\resultdefx{other}{2}',
      '\\resultdef{nested}{{a}{b}}',
      '\\resultdef{open}{never closed',
    ].join('\n'));
    expect([...values]).toEqual([['acc', '93.2\\,\\%'], ['speed', '\\ensuremath{3.2\\,\\mathrm{m/s}}'], ['nested', '{a}{b}']]);
  });

  it('reads a hostile values file in linear time', () => {
    for (const text of ['\\resultdef{a}{'.repeat(40_000), `\\resultdef{${'x'.repeat(300_000)}`, '\\resultdef'.repeat(50_000)]) {
      const t0 = performance.now();
      parseResultValues(text);
      expect(performance.now() - t0).toBeLessThan(200);
    }
  });

  it('shows a value as plain text', () => {
    expect(resultText('93.2\\,\\%')).toBe('93.2 %');
    expect(resultText('\\ensuremath{3.2\\,\\mathrm{m/s}}')).toBe('3.2 m/s');
    expect(resultText('$-0.41 \\pm 0.07$')).toBe('-0.41 ± 0.07');
    expect(resultText('1--3')).toBe('1–3');
  });

  it('draws \\result{key} as its value from results/values.tex, ??key without one, and the source when the caret is in it', async () => {
    files['paper/results/values.tex'] = '\\resultdef{acc}{93.2\\,\\%}\n\\resultdef{p}{0.003}\n';
    setVisualContext('p1', 'main', 'paper/main.tex');
    setVisualFiles('p1', 'main', [{ path: 'paper/main.tex', mtime: 1 }, { path: 'paper/results/values.tex', mtime: 1 }]);
    const doc = 'Accuracy \\result{acc} and \\result{gone}.';
    expect(chips(doc).out.map((c) => c.state)).toEqual(['loading', 'loading']);
    await settle();
    expect(vi.mocked(pokeViews)).toHaveBeenCalled();
    const { out } = chips(doc);
    expect(out).toEqual([
      { from: 9, to: 21, text: '93.2\u2009%', state: 'value' },
      { from: 26, to: 39, text: '??gone', state: 'missing' },
    ]);
    // the caret inside one shows its source; the other stays drawn
    expect(chips(doc, 15).out.map((c) => c.from)).toEqual([26]);
    // a formula draws the value; the document is never touched
    expect(withResultValues('p = \\result{p} + \\result {gone_x}')).toBe('p = {0.003} + \\textbf{??}\\texttt{gone\\_x}');

    // the script writes a new value: the listing's mtime moves and the file is read again
    files['paper/results/values.tex'] = '\\resultdef{acc}{94.0\\,\\%}\n';
    setVisualFiles('p1', 'main', [{ path: 'paper/main.tex', mtime: 1 }, { path: 'paper/results/values.tex', mtime: 2 }]);
    await settle();
    expect(chips(doc).out[0].text).toBe('94.0\u2009%');
    expect(resultValue('p')).toEqual({ state: 'missing', file: 'paper/results/values.tex' });
  });

  it('says ??key for every key while the project has no values file', () => {
    setVisualContext('p2', 'main', 'main.tex');
    setVisualFiles('p2', 'main', [{ path: 'main.tex', mtime: 1 }]);
    expect(resultValue('acc')).toEqual({ state: 'missing', file: 'results/values.tex' });
    expect(chips('\\result{acc}').out.map((c) => c.text)).toEqual(['??acc']);
  });
});
