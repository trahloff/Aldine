import { describe, expect, it } from 'vitest';
import { foldSignOffs, isSignOff, STOPPED, STOPPED_NO_PDF } from './errorHints';

describe('isSignOff', () => {
  it('knows TeX’s sign-off lines', () => {
    expect(isSignOff('Emergency stop')).toBe(true);
    expect(isSignOff('Emergency stop.')).toBe(true);
    expect(isSignOff('! Emergency stop.')).toBe(true);
    expect(isSignOff('==> Fatal error occurred, no output PDF file produced!')).toBe(true);
    expect(isSignOff('  Fatal error occurred, no output PDF file produced!')).toBe(true);
  });

  it('leaves real errors alone', () => {
    expect(isSignOff('Undefined control sequence')).toBe(false);
    expect(isSignOff("LaTeX Error: File `x.sty' not found.")).toBe(false);
    expect(isSignOff('Package biblatex Error: Emergency stop requested')).toBe(false);
  });
});

describe('foldSignOffs', () => {
  const e = (message: string, type = 'error') => ({ type, message });

  it('says the sign-off on the last real error before it, and drops it', () => {
    const first = e('Undefined control sequence');
    const last = e("LaTeX Error: File `x.sty' not found.");
    const warn = e('Citation `a\' undefined', 'warning');
    const { problems, stopped } = foldSignOffs([first, warn, last, e('Emergency stop.'), e('==> Fatal error occurred, no output PDF file produced!')]);
    expect(problems).toEqual([first, warn, last]);
    expect(stopped.get(last)).toBe(STOPPED_NO_PDF);
    expect(stopped.has(first)).toBe(false);
  });

  it('claims no missing PDF when the sign-off does not say so', () => {
    const err = e('Undefined control sequence');
    const { stopped } = foldSignOffs([err, e('Emergency stop.')]);
    expect(stopped.get(err)).toBe(STOPPED);
  });

  it('keeps a sign-off that no real error comes before', () => {
    const lone = e('Emergency stop.');
    const later = e('Undefined control sequence');
    const { problems, stopped } = foldSignOffs([lone, later]);
    expect(problems).toEqual([lone, later]);
    expect(stopped.size).toBe(0);
  });

  it('leaves warnings alone', () => {
    const w = e('Emergency stop.', 'warning');
    expect(foldSignOffs([w]).problems).toEqual([w]);
  });
});
