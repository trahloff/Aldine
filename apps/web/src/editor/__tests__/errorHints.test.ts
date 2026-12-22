import { describe, it, expect } from 'vitest';
import { hintFor } from '../errorHints';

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
});
