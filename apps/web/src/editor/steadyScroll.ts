import { Transaction } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/**
 * Keeps the line being read where it is when somebody else's edit lands above
 * it. CodeMirror holds a line in place from an update to the measuring that
 * follows in the next frame, but every update in between starts that anew,
 * from heights that already count the new lines. An edit by an assistant is
 * always followed at once by the update that marks it, one by a co-author
 * often by their caret, so the measuring is brought forward: any read of the
 * layout does that.
 */
export function steadyDispatch(): (trs: readonly Transaction[], view: EditorView) => void {
  let unmeasured = false;
  return (trs, view) => {
    if (unmeasured) {
      unmeasured = false;
      view.elementAtHeight(0);
    }
    view.update(trs);
    // what the person does here names itself; what y-sync brings does not
    if (trs.some((tr) => tr.docChanged && tr.annotation(Transaction.userEvent) === undefined)) unmeasured = true;
  };
}
