import { describe, it, expect, vi, afterEach } from 'vitest';
import { api, ApiError } from '../../api';
import { whereIs } from '../movedFiles';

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
