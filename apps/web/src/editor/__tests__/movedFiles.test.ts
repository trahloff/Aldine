import { describe, it, expect, vi, afterEach } from 'vitest';
import { api, ApiError } from '../../api';
import { goneSentence, movedSentence, whereIs } from '../movedFiles';

afterEach(() => { vi.restoreAllMocks(); });

describe('whereIs', () => {
  it('knows nothing where the server does not take the question, and says when there is no answer', async () => {
    const ask = vi.spyOn(api, 'fileMoved');
    for (const status of [403, 404]) {
      ask.mockRejectedValueOnce(new ApiError('no', status));
      expect(await whereIs('p', 'main', 'a.tex')).toEqual({ known: false, now: null });
    }
    ask.mockRejectedValueOnce(new ApiError('down', 503));
    await expect(whereIs('p', 'main', 'a.tex')).rejects.toThrow('down');
  });
});

describe('what is said about one’s own account', () => {
  it('holds for a window beside this one and for another computer', () => {
    const w = { known: true, now: null, by: 'Ada', mine: true as const };
    expect(goneSentence('a.tex', 'main', w)).toBe('a.tex was deleted in another window or on another device.');
    expect(movedSentence('a.tex', 'b.tex', w, true)).toBe('a.tex was renamed to b.tex in another window or on another device');
    expect(goneSentence('a.tex', 'main', { ...w, mine: undefined })).toBe('Ada deleted a.tex.');
  });
});
