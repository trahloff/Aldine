import type { KeyBinding } from '@codemirror/view';
import { yUndoManagerKeymap } from 'y-codemirror.next';

/** Undo and redo. They change the shared text and not the editor's, so nothing
 *  that keeps an editor read-only stops them: done there, text and screen part. */
export const undoKeymap: readonly KeyBinding[] = yUndoManagerKeymap.map((b) => ({ ...b, run: (view) => view.state.readOnly || b.run!(view) }));
