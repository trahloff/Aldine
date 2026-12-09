import { StateEffect, StateField } from '@codemirror/state';

/** Ends a hold: the composition is over and its repair, if any, is in. */
export const composeOver = StateEffect.define<null>();

/** Whether an input method is composing: the caret it places stays where it put it. */
export const composeHold = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    if (tr.effects.some((e) => e.is(composeOver))) return false;
    if (tr.isUserEvent('input.type.compose')) return true;
    return value;
  },
});

/** An input method's composition began (true) or ended (false). */
export const imeComposing = StateEffect.define<boolean>();

/**
 * Whether an input method has a composition open, from its start, before
 * it has written anything: a caret it places then is its own, not the
 * person's (Gboard takes up the word before the caret, in the source the
 * edit context holds, hidden lines included).
 */
export const imeOpen = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(imeComposing)) return e.value;
    if (tr.effects.some((e) => e.is(composeOver))) return false;
    return value;
  },
});
