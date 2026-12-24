import { describe, expect, it } from 'vitest';
import { unsavedEditsFile } from './filePreview';

describe('unsavedEditsFile', () => {
  const f = (path: string, mtime: number, notUtf8?: true) => ({ path, type: 'file' as const, mtime, notUtf8 });
  it('names the file written after the one that was replaced', () => {
    const files = [f('a/old.tex', 50, true), f('a/old-unsaved-edits.tex', 10), f('a/old-unsaved-edits-2.tex', 51), f('a/old-unsaved-edits-x.tex', 90), f('old-unsaved-edits-3.tex', 90)];
    expect(unsavedEditsFile(files, 'a/old.tex')).toBe('a/old-unsaved-edits-2.tex');
  });
  it('names none from an earlier time, and none for a file that is UTF-8', () => {
    expect(unsavedEditsFile([f('old.tex', 50, true), f('old-unsaved-edits.tex', 10)], 'old.tex')).toBeNull();
    expect(unsavedEditsFile([f('old.tex', 5), f('old-unsaved-edits.tex', 10)], 'old.tex')).toBeNull();
  });
  it('a name without an ending', () => {
    expect(unsavedEditsFile([f('README', 5, true), f('README-unsaved-edits', 6)], 'README')).toBe('README-unsaved-edits');
  });
});
