import { describe, expect, it } from 'vitest';
import { A4, LETTER, commonRatio } from '../components/home/ProjectSheet';

const thumb = (w: number, h: number) => ({ thumb: { w, h } as never });

describe('commonRatio', () => {
  it('is A4 when nothing is typeset', () => {
    expect(commonRatio([{ thumb: null as never }, { thumb: undefined as never }])).toBe(A4);
    expect(commonRatio([])).toBe(A4);
  });
  it('is the ratio most typeset projects share', () => {
    expect(commonRatio([thumb(612, 792), thumb(612, 792), thumb(595, 842), { thumb: null as never }])).toBeCloseTo(LETTER, 5);
    expect(commonRatio([thumb(612, 792), thumb(595, 842), thumb(595.3, 841.9)])).toBeCloseTo(A4, 2);
  });
});
