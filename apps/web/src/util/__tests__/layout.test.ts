import { describe, expect, it, vi } from 'vitest';

const stored = new Map<string, string>();
vi.mock('../safeStorage', () => ({
  safeStorage: { get: (k: string) => stored.get(k) ?? null, set: (k: string, v: string) => { stored.set(k, v); return true; } },
}));

import { LAYOUT, PHONE_PANE, readLayout, readPhonePane, rememberLayout, rememberPhonePane, revealLayout, shownLayout, startPanes } from '../layout';

describe('editor layout', () => {
  it('opens a narrow window on the editor alone until a layout is chosen', () => {
    expect(shownLayout(null, 1440)).toBe('both');
    expect(shownLayout(null, 840)).toBe('both');
    expect(shownLayout(null, 839)).toBe('editor');
    expect(shownLayout(null, 810)).toBe('editor');
    expect(shownLayout(null, 683)).toBe('editor');
    expect(shownLayout('both', 683)).toBe('both');
    expect(shownLayout('pdf', 1440)).toBe('pdf');
  });

  it('remembers the choice and ignores anything else stored under its key', () => {
    expect(readLayout()).toBeNull();
    rememberLayout('pdf');
    expect(readLayout()).toBe('pdf');
    stored.set(LAYOUT, 'sideways');
    expect(readLayout()).toBeNull();
  });

  it('shows both panes for a jump into the hidden one, and switches nothing when it shows', () => {
    expect(revealLayout('editor', 'pdf')).toBe('both');
    expect(revealLayout('pdf', 'editor')).toBe('both');
    expect(revealLayout('editor', 'editor')).toBe('editor');
    expect(revealLayout('both', 'pdf')).toBe('both');
    expect(revealLayout('pdf', 'pdf')).toBe('pdf');
  });

  it('remembers the pane chosen on a phone', () => {
    expect(readPhonePane()).toBeNull();
    rememberPhonePane('pdf');
    expect(readPhonePane()).toBe('pdf');
    stored.set(PHONE_PANE, 'both');
    expect(readPhonePane()).toBeNull();
  });
});

describe('what a project opens on', () => {
  const none = { pdf: true, link: null, layout: null, pane: null } as const;

  it('is the choice made before, else the text, for someone who can edit', () => {
    expect(startPanes({ ...none, reader: false })).toEqual({ layout: null, pane: 'editor' });
    expect(startPanes({ ...none, reader: false, layout: 'pdf', pane: 'pdf' })).toEqual({ layout: 'pdf', pane: 'pdf' });
  });

  it('is the PDF for someone who cannot edit, until they choose', () => {
    expect(startPanes({ ...none, reader: true })).toEqual({ layout: 'pdf', pane: 'pdf' });
    expect(startPanes({ ...none, reader: true, layout: 'both', pane: 'editor' })).toEqual({ layout: 'both', pane: 'editor' });
  });

  it('is never a PDF pane with nothing in it for someone who cannot edit', () => {
    expect(startPanes({ ...none, reader: true, pdf: false })).toEqual({ layout: null, pane: 'editor' });
    expect(startPanes({ ...none, reader: true, pdf: false, layout: 'pdf', pane: 'pdf' })).toEqual({ layout: null, pane: 'editor' });
    expect(startPanes({ ...none, reader: true, pdf: false, layout: 'editor' }).layout).toBe('editor');
  });

  it('is never an empty PDF pane on a phone, and stays the PDF alone in a wide window, for someone who can edit', () => {
    expect(startPanes({ ...none, reader: false, pdf: false, layout: 'pdf', pane: 'pdf' })).toEqual({ layout: 'pdf', pane: 'editor' });
  });

  it('shows the text a link points to, whatever was chosen before', () => {
    for (const reader of [true, false]) {
      expect(startPanes({ ...none, reader, link: 'text' })).toEqual({ layout: null, pane: 'editor' });
      expect(startPanes({ ...none, reader, link: 'text', layout: 'pdf', pane: 'pdf' })).toEqual({ layout: 'both', pane: 'editor' });
    }
    expect(startPanes({ ...none, reader: true, link: 'comment' })).toEqual({ layout: null, pane: 'pdf' });
  });
});
