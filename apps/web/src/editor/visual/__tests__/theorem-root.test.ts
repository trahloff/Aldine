import { describe, it, expect, vi } from 'vitest';

const files: Record<string, string> = {};
vi.mock('../refresh', async (orig) => ({ ...(await orig<typeof import('../refresh')>()), pokeViews: vi.fn() }));
vi.mock('../../../api', () => ({
  api: {
    bib: () => Promise.resolve([]),
    readFile: vi.fn((_p: string, _b: string, path: string) => (path in files ? Promise.resolve(files[path]) : Promise.reject(new Error('404')))),
  },
}));

import { EditorState } from '@codemirror/state';
import { setVisualContext } from '../context';
import { theoremNumbers } from '../structure';

const settle = () => new Promise((r) => setTimeout(r, 0));

const PREAMBLE = '\\documentclass{article}\n\\usepackage{amsthm}\n\\newtheorem{lemma}{Lemma}[section]\n';
const BODY = '\\section{A}\n\\begin{lemma}\n\\end{lemma}\n\\begin{lemma}\n\\end{lemma}\n\\end{document}\n';

describe('theorem numbers when the preamble changes elsewhere (#476)', () => {
  it('a root file that lost \\begin{document} numbers as a fresh load does, not from the root as last read', async () => {
    files['main.tex'] = `${PREAMBLE}\\begin{document}\n${BODY}`;
    setVisualContext('p476', 'main', 'main.tex');
    await settle();

    const withBegin = EditorState.create({ doc: files['main.tex'] });
    expect([...theoremNumbers(withBegin).values()]).toEqual(['1.1', '1.2']);

    // a collaborator deletes the \begin{document} line; the root preamble read a moment ago still has it
    const without = withBegin.update({ changes: { from: PREAMBLE.length, to: PREAMBLE.length + '\\begin{document}\n'.length } }).state;
    expect([...theoremNumbers(without).values()]).toEqual(['1', '2']);
    expect([...theoremNumbers(EditorState.create({ doc: without.doc.toString() })).values()]).toEqual(['1', '2']);
  });

  it('a file without a preamble of its own follows the root preamble when it is read again', async () => {
    files['root.tex'] = `${PREAMBLE}\\begin{document}\n\\input{chapter}\n\\end{document}\n`;
    setVisualContext('p476b', 'main', 'root.tex');
    await settle();

    const chapter = EditorState.create({ doc: BODY });
    expect([...theoremNumbers(chapter).values()]).toEqual(['1.1', '1.2']);

    files['root.tex'] = files['root.tex'].replace('[section]', '');
    setVisualContext('p476b', 'main', 'root.tex');
    await settle();
    expect([...theoremNumbers(chapter).values()]).toEqual(['1', '2']);
  });
});
