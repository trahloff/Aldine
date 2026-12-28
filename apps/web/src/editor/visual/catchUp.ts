import { Prec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { forceParsing } from '@codemirror/language';

const DELETES = new Set(['Backspace', 'Delete']);
/** The deletions a Mac has on Ctrl: h, d, k and w. */
const CTRL_DELETES = new Set(['h', 'd', 'k', 'w']);
const MAX_WAIT_MS = 100;

/**
 * An edit gives the parser 20 ms. When that is not enough (a slow or busy
 * computer), what it did not reach shows as source until it catches up, and
 * the next press of a held delete key would take hidden markup with the text:
 * a heading's command, a style's brace, the line of a \begin. So the parser
 * goes on to the end of what is on screen before such a key acts. Costs
 * nothing when it is there already.
 */
export function catchUp(view: EditorView): void {
  const { main } = view.state.selection;
  forceParsing(view, Math.max(view.viewport.to, view.state.doc.lineAt(main.to).to), MAX_WAIT_MS);
}

export const parsedBeforeDelete = Prec.highest(EditorView.domEventHandlers({
  keydown(e, view) {
    // a transaction in the middle of a composition could end it
    if (e.isComposing || view.composing) return false;
    if (DELETES.has(e.key) || (e.ctrlKey && CTRL_DELETES.has(e.key))) catchUp(view);
    return false;
  },
}));
