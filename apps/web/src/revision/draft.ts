import { safeStorage, type SafeStore } from '../util/safeStorage';
import { reviveGroups, type Group } from './split';

/**
 * A round someone has pasted and is correcting, in this browser only: the
 * reviews are confidential, so nothing goes to the project before the letter
 * is written. It stays until then or until the person discards it.
 */
export interface Draft {
  text: string;
  /** Null before the text was split. */
  groups: Group[] | null;
  step: 'paste' | 'check';
  /** When it was last changed, in ms. */
  at: number;
}

const PREFIX = 'aldine.revisionDraft.';
export const draftKey = (projectId: string, branch: string, userId?: string) => `${PREFIX}${projectId}.${branch}${userId ? `.${userId}` : ''}`;

export function loadDraft(key: string, store: SafeStore = safeStorage): Draft | null {
  const v = store.getJSON<Partial<Draft> | null>(key, null);
  if (!v || typeof v !== 'object' || typeof v.text !== 'string' || !v.text.trim()) return null;
  const groups = v.groups ? reviveGroups(v.groups) : null;
  return { text: v.text, groups, step: v.step === 'check' && groups ? 'check' : 'paste', at: typeof v.at === 'number' ? v.at : 0 };
}

/** False when the browser cannot keep it. */
export function saveDraft(key: string, draft: Draft, store: SafeStore = safeStorage): boolean {
  if (draft.text.trim()) return store.setJSON(key, draft);
  store.remove(key);
  return true;
}

/** On sign-out: the next person at this browser must not find someone's reviews. */
export function clearRevisionDrafts(): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  } catch { /* no storage, no drafts */ }
}
