import * as Y from 'yjs';
import { doubledOptions } from './describe';

/** Not one an UndoManager follows: what is taken out here is no step of anybody's Undo. */
export const ORIGIN = 'aldine-one-description';

/**
 * Keeps one description for each picture of a shared text (describe.ts
 * doubledOptions). It looks when a description came from someone else or from
 * Undo or Redo, never at what is being typed here. While `mayWrite` says no it
 * waits; what this returns looks again.
 */
export function keepOneDescription(ytext: Y.Text, mayWrite: () => boolean): () => void {
  let isDue = false;
  ytext.observe((e) => {
    const { local, origin } = e.transaction;
    if (local && !(origin instanceof Y.UndoManager)) return;
    isDue ||= e.delta.some((d) => typeof d.insert === 'string' && /\[\s*(?:alt|artifact)/.test(d.insert));
  });
  const look = () => {
    if (!isDue || !mayWrite()) return;
    isDue = false;
    const doubled = doubledOptions(ytext.toString());
    if (doubled.length) ytext.doc!.transact(() => { for (const { from, to } of doubled.reverse()) ytext.delete(from, to - from); }, ORIGIN);
  };
  // once everyone who observes the text has been told of it: a change in between would shift the places they are told
  ytext.doc!.on('afterAllTransactions', look);
  return look;
}
