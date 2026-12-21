import { describe, it, expect } from 'vitest';
import { nextTabOut, TAB_INDENTS, type TabOutEvent } from '../tabOut';

const after = (...events: TabOutEvent[]) => events.reduce(nextTabOut, TAB_INDENTS).mode;
const byKey: TabOutEvent = { type: 'focus', pointer: false };
const byPointer: TabOutEvent = { type: 'focus', pointer: true };
const used: TabOutEvent = { type: 'used' };
const leave: TabOutEvent = { type: 'blur', window: false };
const switchWindow: TabOutEvent = { type: 'blur', window: true };

describe('Tab out of the text', () => {
  it('starts with focus that came without a pointer', () => {
    expect(after(byKey)).toBe('focus');
    expect(after(byPointer)).toBe(false);
    expect(after(byPointer, { type: 'placed' })).toBe('focus');
  });

  it('ends once the text is used, and with focus', () => {
    expect(after(byKey, used)).toBe(false);
    expect(after(byKey, leave)).toBe(false);
    expect(after(byKey, leave, byPointer)).toBe(false);
  });

  it('an Escape starts it, also over the one focus started', () => {
    expect(after(byPointer, { type: 'escape' })).toBe('escape');
    expect(after(byKey, { type: 'escape' })).toBe('escape');
    expect(after(byKey, { type: 'escape' }, { type: 'placed' })).toBe('escape');
  });

  it('a switch to another window and back changes nothing', () => {
    expect(after(byKey, used, switchWindow, byKey)).toBe(false);
    expect(after(byKey, switchWindow, byKey)).toBe('focus');
    expect(after(byPointer, { type: 'escape' }, switchWindow, byKey)).toBe('escape');
  });

  it('focus that arrives after the return counts anew', () => {
    expect(after(byKey, used, switchWindow, byKey, leave, byKey)).toBe('focus');
    // focus had moved off the text while the window was away
    expect(after(byKey, used, switchWindow, leave, byKey)).toBe('focus');
  });
});
