import { describe, expect, it } from 'vitest';
import { makeSafeStore } from '../safeStorage';
import { isDocument, otherTargets, rememberPreviewDocument, storedPreviewDocument } from '../previewDocument';

describe('the document in the preview', () => {
  it('is kept per project and branch, and forgotten for the main one', () => {
    const m = new Map<string, string>();
    const store = makeSafeStore(() => ({
      get length() { return m.size; },
      clear: () => m.clear(),
      key: (i: number) => [...m.keys()][i] ?? null,
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => { m.set(k, String(v)); },
      removeItem: (k: string) => { m.delete(k); },
    }));
    expect(storedPreviewDocument('p', 'main', store)).toBeNull();
    rememberPreviewDocument('p', 'main', 'response.tex', store);
    expect(storedPreviewDocument('p', 'main', store)).toBe('response.tex');
    expect(storedPreviewDocument('p', 'draft', store)).toBeNull();
    rememberPreviewDocument('p', 'main', null, store);
    expect(storedPreviewDocument('p', 'main', store)).toBeNull();
  });

  it('tells a document from a part of one', () => {
    expect(isDocument('% banner\n\\documentclass[12pt]{article}')).toBe(true);
    expect(isDocument('% \\documentclass{article}\nText')).toBe(false);
    expect(isDocument('\\section{One}')).toBe(false);
  });

  it('offers nothing in a project with one document', () => {
    expect(otherTargets({ shown: null, main: 'main.tex', open: 'main.tex', openIsDocument: true })).toEqual([]);
    expect(otherTargets({ shown: null, main: 'main.tex', open: 'chapter.tex', openIsDocument: false })).toEqual([]);
    expect(otherTargets({ shown: null, main: 'main.tex', open: 'my.cls', openIsDocument: true })).toEqual([]);
  });

  it('offers the open document, and the way back', () => {
    expect(otherTargets({ shown: null, main: 'main.tex', open: 'response.tex', openIsDocument: true })).toEqual(['response.tex']);
    expect(otherTargets({ shown: 'response.tex', main: 'main.tex', open: 'response.tex', openIsDocument: true })).toEqual(['main.tex']);
    expect(otherTargets({ shown: 'response.tex', main: 'main.tex', open: 'main.tex', openIsDocument: true })).toEqual(['main.tex']);
    expect(otherTargets({ shown: 'response.tex', main: 'main.tex', open: 'cover.tex', openIsDocument: true })).toEqual(['cover.tex', 'main.tex']);
  });
});
