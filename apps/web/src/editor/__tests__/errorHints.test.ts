import { describe, it, expect } from 'vitest';
import { adviceFor, dropsCharacters, hintFor } from '../errorHints';

describe('hintFor', () => {
  it('sends an undefined citation to the line that loads the .bib, not to a sync', () => {
    const hint = hintFor("Citation 'turing1950' on page 1 undefined on input line 12.", false);
    expect(hint).toContain('a .bib the document loads');
    expect(hint).toContain('\\addbibresource');
    expect(hint).toContain('\\bibliography');
    expect(hint).not.toMatch(/sync/i);
  });

  it('gives the install commands to whoever runs the server, and tells an author whom to ask', () => {
    for (const file of ['tikz-feynman.sty', 'neurips.cls']) {
      const message = `LaTeX Error: File \`${file}' not found.`;
      expect(hintFor(message, true)).toContain(`RUN tlmgr install ${file.split('.')[0]}”`);
      const author = hintFor(message, false);
      expect(author).toMatch(/^Ask the administrator of this server to install the /);
      expect(author).toContain(`“${file.split('.')[0]}”`);
      expect(author).not.toMatch(/tlmgr|TEXLIVE|image|README/);
    }
  });

  it('never gives one advice for "Missing $" from the message alone', () => {
    const hint = hintFor('Missing $ inserted.', false)!;
    expect(hint).toContain('\\_');
    expect(hint).toContain('$ at both ends');
    expect(hint).toContain('empty line');
  });

  it('puts what the server read from the sources first', () => {
    expect(adviceFor({ type: 'error', line: 3, message: 'Missing $ inserted.', hint: 'Write stop\\_day.' }, false)).toBe('Write stop\\_day.');
    expect(adviceFor({ type: 'error', line: 3, message: 'File ended while scanning use of \\textbf .' }, false)).toContain('}');
  });

  it('knows a PDF that lacks characters from one that lacks only what cannot be seen', () => {
    const row = { type: 'warning' as const, line: null, message: 'Missing character: There is no ≥ (U+2265) in font ec-lmr10' };
    expect(dropsCharacters([{ ...row, open: true }])).toBe(true);
    expect(dropsCharacters([row])).toBe(false);
  });
});
