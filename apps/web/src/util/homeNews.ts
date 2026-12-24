import type { ProjectSummary } from '../api';

/**
 * Papers whose news this tab has just marked as seen: Home draws its list from
 * the tab's cache first, and its own request may overtake the mark.
 */
const marked = new Set<string>();
const underWay = new Set<Promise<unknown>>();

/** Passes on `answer`, the server's to a mark (`stored`: it moved) in the project. */
export async function noteMarking<T extends { stored: boolean }>(projectId: string, answer: Promise<T>): Promise<T> {
  underWay.add(answer);
  try {
    const r = await answer;
    if (r.stored) marked.add(projectId);
    return r;
  } finally { underWay.delete(answer); }
}

/** The cached list without the news that was marked as seen since. */
export const withoutSeen = (list: ProjectSummary[]): ProjectSummary[] => list.map((p) => (p.news && marked.has(p.id) ? { ...p, news: null } : p));

/** A list that was asked for now knows of every mark so far. */
export const listAsked = (): void => marked.clear();

/** Settles with the marks still on their way; null when there are none. */
export const marksUnderWay = (): Promise<unknown> | null => (underWay.size ? Promise.allSettled([...underWay]) : null);
