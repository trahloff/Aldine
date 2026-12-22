import { Annotation } from '@codemirror/state';

/**
 * Whether Tab leaves the text instead of indenting it: after an Escape nothing
 * else used, or after focus that came without a pointer (a page load, Tab, a
 * skip link, F6, a closed dialog), until the text is used. CodeMirror's own
 * toggle (Ctrl-M, Alt-Shift-M on a Mac) stays on until it is toggled again.
 */
export interface TabOut {
  pinned: boolean;
  mode: false | 'escape' | 'focus';
  /** The whole window lost focus while the text had it: coming back changes nothing. */
  away: boolean;
  /** The key or pointer press (util/modality's inputCount) that last worked in the text.
   *  A formula, a find or a dialog edits before focus is back: that focus is no arrival. */
  usedAt: number | null;
}

export type TabOutEvent =
  | { type: 'focus'; pointer: boolean; input: number }
  /** Focus the person did not ask for (a page load), on a text that may have it already. */
  | { type: 'placed' }
  /** `window`: another window took focus, the text is still the page's focused element. */
  | { type: 'blur'; window: boolean }
  | { type: 'escape' }
  | { type: 'toggle' }
  /** Edited or caret moved from here, also while the focus is elsewhere; clicked; or a
   *  completion list opened that Tab accepts from. */
  | { type: 'used'; input: number };

export const TAB_INDENTS: TabOut = { pinned: false, mode: false, away: false, usedAt: null };

/** On a jump into the text from outside it (the outline, a search result): the caret it
 *  places is where the person arrives, not work in the text. */
export const arrival = Annotation.define<boolean>();

export const tabLeaves = (s: TabOut) => s.pinned || !!s.mode;

export function nextTabOut(s: TabOut, e: TabOutEvent): TabOut {
  switch (e.type) {
    case 'focus': return { ...s, mode: s.away || s.mode ? s.mode : e.pointer || s.usedAt === e.input ? false : 'focus', away: false };
    case 'placed': return { ...s, mode: s.mode || 'focus' };
    case 'blur': return e.window ? { ...s, away: true } : { ...s, mode: false, away: false };
    case 'escape': return { ...s, mode: 'escape' };
    case 'toggle': return { ...s, pinned: !tabLeaves(s), mode: false };
    case 'used': return { ...s, mode: false, usedAt: e.input };
  }
}
