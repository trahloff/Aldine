import type { Transaction } from '@codemirror/state';
import { ySyncFacet } from 'y-codemirror.next';

/** An update from a collaborator, the server or the shared undo history: it arrives already made. */
export function remote(tr: Transaction): boolean {
  const conf = tr.startState.facet(ySyncFacet) as unknown;
  if (!conf) return false;
  const list = (tr as unknown as { annotations?: Array<{ value: unknown }> }).annotations ?? [];
  return list.some((a) => a.value === conf);
}
