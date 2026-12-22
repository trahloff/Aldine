import { describe, it, expect } from 'vitest';
import { nextTabOut, TAB_INDENTS, tabLeaves, type TabOutEvent } from '../tabOut';

const after = (...events: TabOutEvent[]) => tabLeaves(events.reduce(nextTabOut, TAB_INDENTS));
/** `input`: the key press it belongs to. */
const byKey = (input = 1): TabOutEvent => ({ type: 'focus', pointer: false, input });
const byPointer: TabOutEvent = { type: 'focus', pointer: true, input: 1 };
const used = (input = 2): TabOutEvent => ({ type: 'used', input });
const placed: TabOutEvent = { type: 'placed' };
const escape: TabOutEvent = { type: 'escape' };
const toggle: TabOutEvent = { type: 'toggle' };
const leave: TabOutEvent = { type: 'blur', window: false };
const switchWindow: TabOutEvent = { type: 'blur', window: true };

describe('Tab out of the text', () => {
  it('starts with focus that came without a pointer', () => {
    expect(after(byKey())).toBe(true);
    expect(after(byPointer)).toBe(false);
    expect(after(byPointer, placed)).toBe(true);
  });

  it('ends once the text is used, and with focus', () => {
    expect(after(byKey(), used())).toBe(false);
    expect(after(byKey(), leave)).toBe(false);
    expect(after(byKey(), leave, byPointer)).toBe(false);
  });

  it('does not start with the focus that follows an edit from outside the text', () => {
    // the formula editor, Select all matches: one key edits, then hands focus back
    expect(after(used(3), byKey(3))).toBe(false);
    // a dialog that takes focus once more on its way out
    expect(after(used(3), byKey(3), leave, byKey(3))).toBe(false);
    // a later key is an arrival again
    expect(after(used(3), byKey(4))).toBe(true);
    expect(after(used(3), byKey(3), leave, byKey(5))).toBe(true);
    // a page load says so itself
    expect(after(used(0), byKey(0), placed)).toBe(true);
  });

  it('an Escape starts it, and focus elsewhere or an edit ends it', () => {
    expect(after(byPointer, escape)).toBe(true);
    expect(after(byKey(), escape, used())).toBe(false);
    expect(after(byPointer, escape, leave, byPointer)).toBe(false);
  });

  it('the toggle stays on until toggled again', () => {
    expect(after(byPointer, toggle)).toBe(true);
    expect(after(byPointer, toggle, used(), leave, byPointer)).toBe(true);
    expect(after(byPointer, toggle, leave, byKey(3), used(4))).toBe(true);
    expect(after(byPointer, toggle, leave, byKey(3), toggle)).toBe(false);
    expect(after(byPointer, toggle, escape, used(), toggle)).toBe(false);
    // where Tab leaves anyway, the toggle makes it indent
    expect(after(byKey(), toggle)).toBe(false);
  });

  it('a switch to another window and back changes nothing', () => {
    expect(after(byKey(), used(), switchWindow, byKey(3))).toBe(false);
    expect(after(byKey(), switchWindow, byKey(3))).toBe(true);
    expect(after(byPointer, escape, switchWindow, byKey(3))).toBe(true);
  });

  it('focus that arrives after the return counts anew', () => {
    expect(after(byKey(), used(), switchWindow, byKey(3), leave, byKey(4))).toBe(true);
    // focus had moved off the text while the window was away
    expect(after(byKey(), used(), switchWindow, leave, byKey(4))).toBe(true);
  });
});
