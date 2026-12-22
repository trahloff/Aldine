import { describe, expect, it, vi } from 'vitest';
import { dialogIsOpen, dialogOpened, onDialogs } from '../dialogs';

describe('dialogs', () => {
  it('stay open until the last one closes, and tell their listeners', () => {
    const run = vi.fn();
    const off = onDialogs(run);
    const first = dialogOpened();
    const second = dialogOpened();
    first();
    first(); // closing twice counts once
    expect(dialogIsOpen()).toBe(true);
    second();
    expect(dialogIsOpen()).toBe(false);
    expect(run).toHaveBeenCalledTimes(4);
    off();
    dialogOpened()();
    expect(run).toHaveBeenCalledTimes(4);
  });
});
