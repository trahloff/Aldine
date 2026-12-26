import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import type { LiveClient } from './client';

/** The answer has the same type (collab.ts). */
const LIVE_MARK = 'aldine-live-mark';
/** An edit this long after the last key was not made by it. */
const KEY_MS = 100;

interface Provider {
  sendStateless(payload: string): void;
  on(event: 'stateless', fn: (e: { payload: string }) => void): unknown;
  off(event: 'stateless', fn: (e: { payload: string }) => void): unknown;
}

/** Tells the live client of keystrokes and the caret. After the collab binding
 *  in the extensions or before it: listeners run once every plugin has seen
 *  the update, so the edit is on the socket before the question about it. */
export function liveTyping(client: () => LiveClient | null, provider: Provider, file: () => string): Extension {
  let key = -Infinity;
  const noteKey = (e: Event) => { key = e.timeStamp; return false; };
  return [
    EditorView.domEventHandlers({ keydown: noteKey, beforeinput: noteKey }),
    ViewPlugin.define(() => {
      const onAnswer = ({ payload }: { payload: string }) => {
        let m: { type?: string; n?: number; rev?: number } | null;
        try { m = JSON.parse(payload); } catch { return; }
        if (m?.type === LIVE_MARK && m.n !== undefined && m.rev !== undefined) client()?.answered(m.n, m.rev);
      };
      provider.on('stateless', onAnswer);
      return { destroy() { provider.off('stateless', onAnswer); } };
    }),
    EditorView.updateListener.of((u) => {
      const live = client();
      if (!live) return;
      if (u.docChanged && u.transactions.some((tr) => tr.docChanged && ['input', 'delete', 'move'].some((e) => tr.isUserEvent(e)))) {
        const now = performance.now();
        live.typed(now - key < KEY_MS ? key : now, (n) => provider.sendStateless(JSON.stringify({ type: LIVE_MARK, n })));
      }
      if (u.docChanged || u.selectionSet) live.cursor(file(), u.state.selection.main.head, u.docChanged);
    }),
  ];
}
