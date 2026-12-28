import { Prec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { forceParsing, syntaxTreeAvailable } from '@codemirror/language';

const DELETES = new Set(['Backspace', 'Delete']);
/** The deletions a Mac has on Ctrl: h, d, k and w. */
const CTRL_DELETES = new Set(['h', 'd', 'k', 'w']);
const MAX_WAIT_MS = 100;
const PAUSE_MS = 2000;

/** When the parser last had all of MAX_WAIT_MS and did not get there. */
const ranOut = new WeakMap<EditorView, number>();

/**
 * An edit gives the parser 20 ms. When that is not enough (a slow or busy
 * computer), what it did not reach shows as source until it catches up, and
 * the next press of a held delete key would take hidden markup with the text:
 * a heading's command, a style's brace, the line of a \begin. So the parser
 * goes on to the end of what is on screen before such a key acts. Costs
 * nothing when it is there already. Far behind, in a long file just opened, it
 * would take the whole wait at every press and still not get there: after one
 * such wait the keys go on without, until the parser is there by itself or
 * PAUSE_MS have passed.
 */
export function catchUp(view: EditorView): void {
  const { main } = view.state.selection;
  const upto = Math.max(view.viewport.to, view.state.doc.lineAt(main.to).to);
  if (performance.now() - (ranOut.get(view) ?? -Infinity) < PAUSE_MS && !syntaxTreeAvailable(view.state, upto)) return;
  if (forceParsing(view, upto, MAX_WAIT_MS)) ranOut.delete(view);
  else ranOut.set(view, performance.now());
}

export const parsedBeforeDelete = Prec.highest(EditorView.domEventHandlers({
  keydown(e, view) {
    // a transaction in the middle of a composition could end it
    if (e.isComposing || view.composing) return false;
    if (DELETES.has(e.key) || (e.ctrlKey && CTRL_DELETES.has(e.key))) catchUp(view);
    return false;
  },
}));
