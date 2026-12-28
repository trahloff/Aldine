import { describe, it, expect } from 'vitest';
import { pdfNote } from '../pdfNote';

const at = { stale: false, errors: false, compiling: false, auto: false, keys: '⌘S' };

describe('pdfNote', () => {
  it('says nothing over the newest pages without errors', () => {
    expect(pdfNote(at)).toBeUndefined();
  });

  it('calls only pages of a run without errors successful', () => {
    expect(pdfNote({ ...at, stale: true })).toBe('Preview is from the last successful typeset');
    for (const stale of [true, false]) for (const outdated of [true, undefined]) for (const auto of [true, false]) {
      const note = pdfNote({ ...at, stale, outdated, auto, errors: true });
      expect(note).toMatch(/had errors/);
      expect(note).not.toMatch(/successful|without errors/);
    }
  });

  it('claims nothing about a run nobody has a record of', () => {
    expect(pdfNote({ ...at, stale: true, errors: null })).toBe('Preview is from an earlier typeset');
    expect(pdfNote({ ...at, stale: true, outdated: true, errors: null })).toBe('Out of date: the newest typeset made no PDF. This is an earlier one. Press ⌘S to typeset again.');
  });

  it('tells someone who opens the project that the pages are old and why', () => {
    expect(pdfNote({ ...at, outdated: true })).toBe('Out of date: this is the last typeset PDF. Press ⌘S to typeset it again.');
    expect(pdfNote({ ...at, outdated: true, stale: true })).toBe('Out of date: the newest typeset made no PDF. This is an earlier one without errors. Press ⌘S to typeset again.');
    expect(pdfNote({ ...at, outdated: true, stale: true, errors: true, auto: true })).toBe('Out of date: the newest typeset made no PDF. This is an earlier one, and it had errors. Typesetting again…');
    expect(pdfNote({ ...at, outdated: 'numbers' })).toMatch(/^Page and line numbers/);
  });

  it('names the Typeset button on a phone, which has no keys', () => {
    const phone = { ...at, phone: true } as const;
    expect(pdfNote({ ...phone, outdated: true })).toBe('Out of date: this is the last typeset PDF. Tap Typeset to update it.');
    expect(pdfNote({ ...phone, outdated: true, errors: true })).toBe('Out of date: this is the last typeset PDF, and that typeset had errors. Tap Typeset to update the PDF.');
    expect(pdfNote({ ...phone, outdated: 'numbers' })).toBe('Page and line numbers from another document may be old. Tap Typeset to update the PDF.');
  });

  it('never tells a guest of a typeset that is not running, or of a key they cannot use', () => {
    expect(pdfNote({ ...at, guest: true, outdated: true, auto: true })).toBe('This is the last typeset PDF. It may be older than the text.');
    expect(pdfNote({ ...at, guest: true, outdated: true, auto: true, errors: true })).toBe('This is the last typeset PDF, and that typeset had errors. It may be older than the text.');
    expect(pdfNote({ ...at, guest: true, outdated: true, stale: true })).toBe('The newest typeset made no PDF. This is an earlier one without errors.');
    expect(pdfNote({ ...at, guest: true, outdated: 'numbers' })).toBe('Page and line numbers from another document may be old.');
  });

  it('says that a request came to nothing, until the next one runs', () => {
    const failed = { ...at, failed: true, outdated: true, auto: true } as const;
    expect(pdfNote(failed)).toBe('Could not typeset. This PDF is out of date.');
    expect(pdfNote({ ...failed, stale: true, errors: true })).toBe('Could not typeset. This PDF is out of date, and its typeset had errors.');
    expect(pdfNote({ ...failed, compiling: true })).toBe('Out of date: this is the last typeset PDF. Typesetting it again…');
  });
});
