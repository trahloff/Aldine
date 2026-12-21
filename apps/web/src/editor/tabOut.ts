/**
 * Whether Tab leaves the text instead of indenting it: after an Escape nothing
 * else used, or after focus that came without a pointer (a page load, Tab, a
 * skip link, F6, a closed dialog), until the text is used.
 */
export interface TabOut {
  mode: false | 'escape' | 'focus';
  /** The whole window lost focus while the text had it: coming back changes nothing. */
  away: boolean;
}

export type TabOutEvent =
  | { type: 'focus'; pointer: boolean }
  /** Focus the person did not ask for (a page load), on a text that may have it already. */
  | { type: 'placed' }
  /** `window`: another window took focus, the text is still the page's focused element. */
  | { type: 'blur'; window: boolean }
  | { type: 'escape' }
  /** Edited, caret moved, clicked, or a completion list opened that Tab accepts from. */
  | { type: 'used' };

export const TAB_INDENTS: TabOut = { mode: false, away: false };

export function nextTabOut(s: TabOut, e: TabOutEvent): TabOut {
  switch (e.type) {
    case 'focus': return { mode: s.away || s.mode ? s.mode : e.pointer ? false : 'focus', away: false };
    case 'placed': return { ...s, mode: s.mode || 'focus' };
    case 'blur': return e.window ? { ...s, away: true } : TAB_INDENTS;
    case 'escape': return { ...s, mode: 'escape' };
    case 'used': return { ...s, mode: false };
  }
}
