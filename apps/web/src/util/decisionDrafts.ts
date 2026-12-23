import { useSyncExternalStore } from 'react';
import type { Comment } from '../api';
import { safeSession } from './safeStorage';

/**
 * Answers to decisions that are begun and not sent: for this tab, by project,
 * decision and person, so that one outlives its card, the project and a
 * reload, and nobody else who signs in here is shown it. Signing out clears
 * them all (api.logout).
 */
export interface DecisionDraft {
  pick: number | 'own';
  own: string;
  reason: string;
  /** `at` of the answer that stood when this one was begun, '' for none. */
  begun: string;
}
type Drafts = Record<string, DecisionDraft>;

const KEY = 'aldine.decisionDrafts';
const valid = (v: unknown): v is Drafts => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((d) =>
  !!d && (d.pick === 'own' || Number.isInteger(d.pick)) && [d.own, d.reason, d.begun].every((s) => typeof s === 'string'));

let drafts: Drafts | null = null;
const listeners = new Set<() => void>();
const all = (): Drafts => (drafts ??= safeSession.getJSON<Drafts>(KEY, {}, valid));
function store(next: Drafts) {
  drafts = next;
  if (Object.keys(next).length) safeSession.setJSON(KEY, next); else safeSession.remove(KEY);
  for (const fn of listeners) fn();
}

export const draftKey = (projectId: string, decisionId: string, person = ''): string => JSON.stringify([projectId, decisionId, person]);
export function setDraft(key: string, draft: DecisionDraft | null): void {
  const { [key]: _, ...rest } = all();
  store(draft ? { ...rest, [key]: draft } : rest);
}
export const clearDecisionDrafts = (): void => store({});

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
/** Every draft of this tab; look one up with draftKey. */
export const useDecisionDrafts = (): Drafts => useSyncExternalStore(subscribe, all);

/** The draft is what now stands, sent by this person: its answer arrived before the draft was cleared. */
export function draftSent(c: Comment, d: DecisionDraft | undefined, person = ''): boolean {
  const a = c.decision?.answer;
  if (!a || !d || d.begun === a.at || (a.byId ?? '') !== person) return false;
  return (d.pick === 'own' ? a.option === undefined && a.text === d.own.trim() : a.option === d.pick) && (a.reason ?? '') === d.reason.trim();
}

/** Someone else answered, or closed it, since the draft was begun. */
export const draftOvertaken = (c: Comment, d: DecisionDraft | undefined, person = ''): boolean =>
  !!c.decision && !!d && !draftSent(c, d, person) && (d.begun !== (c.decision.answer?.at ?? '') || (!c.decision.answer && c.resolved));
