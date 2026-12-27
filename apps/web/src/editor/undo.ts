import { Facet } from '@codemirror/state';
import type { EditorView, KeyBinding } from '@codemirror/view';
import { yUndoManagerKeymap } from 'y-codemirror.next';
import type { Direction } from './acceptSteps';

/** Asked before the text's own history: true when it took the step (acceptSteps.ts). `again` is the same press once more. */
export const undoFirst = Facet.define<(dir: Direction, again: () => void) => boolean>();

/** Undo and redo. They change the shared text and not the editor's, so nothing
 *  that keeps an editor read-only stops them: done there, text and screen part. */
export const undoKeymap: readonly KeyBinding[] = yUndoManagerKeymap.map((b) => {
  const dir: Direction = b.key === 'Mod-z' ? 'undo' : 'redo';
  const run = (view: EditorView): boolean => view.state.readOnly || view.state.facet(undoFirst).some((take) => take(dir, () => { if (view.dom.isConnected) run(view); })) || b.run!(view);
  return { ...b, run };
});
