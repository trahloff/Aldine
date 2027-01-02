import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type * as Y from 'yjs';
import { ORIGIN } from '../access/joined';

/** One gate per doc: a doc kept across file switches gets a new editor, and
 *  this extension, on every visit. */
const gates = new WeakMap<Y.Doc, { remote: boolean }>();

function gateOf(ydoc: Y.Doc): { remote: boolean } {
  let gate = gates.get(ydoc);
  if (!gate) {
    const g = { remote: false };
    ydoc.on('beforeObserverCalls', (tr: Y.Transaction) => { g.remote = !tr.local || tr.origin === ORIGIN; });
    ydoc.on('afterTransaction', () => { g.remote = false; });
    gates.set(ydoc, g);
    gate = g;
  }
  return gate;
}

/**
 * A document this editor may not change (a read-only showcase): no typing,
 * paste or command, and no programmatic insert either (a palette snippet,
 * the Visual toolbar). Only the collab binding gets through, applying the
 * server's updates: it dispatches them while Yjs runs the observers of a
 * remote transaction, which is when the gate is open. It is for a description
 * taken out of the shared text (access/joined.ts) too: kept from the screen,
 * that would leave every later change in the wrong place.
 *
 * Listens on `ydoc` for as long as the doc lives.
 */
export function readOnlyDoc(ydoc: Y.Doc): Extension {
  const gate = gateOf(ydoc);
  return [
    EditorState.readOnly.of(true),
    EditorState.changeFilter.of(() => gate.remote),
    // the browser's own Undo, from its menu or a phone's keyboard
    EditorView.domEventHandlers({
      beforeinput(e) {
        if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return false;
        e.preventDefault();
        return true;
      },
    }),
  ];
}

/** The change that makes `shown` the shared text; null when it is. Line ends as the editor has them. */
export function toShared(shown: string, shared: string): { from: number; to: number; insert: string } | null {
  const text = shared.replace(/\r\n?/g, '\n');
  if (shown === text) return null;
  let from = 0;
  while (from < shown.length && from < text.length && shown[from] === text[from]) from++;
  let end = 0;
  while (end < shown.length - from && end < text.length - from && shown[shown.length - 1 - end] === text[text.length - 1 - end]) end++;
  return { from, to: shown.length - end, insert: text.slice(from, text.length - end) };
}
