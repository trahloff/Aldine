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
