import type { AccessiblePdfJob } from '../api';

/**
 * What the dialog keeps while it is closed, for this page load: descriptions
 * begun and not added, and the list someone left to look at a line of it.
 */
export interface AccessibleSession {
  job: AccessiblePdfJob | null;
  drafts: Record<string, string>;
  /** Figures of `job` written into the source since: the line each was on. */
  done: Record<string, { how: 'described' | 'decorative' | 'already'; line: number | null; words?: string }>;
  /** Those of them the author changes again. */
  changing?: Record<string, true>;
  /** Figures whose pictures are described one by one (report.ts groupKey). */
  apart?: string[];
}

const sessions = new Map<string, AccessibleSession>();
const keyOf = (projectId: string, branch: string) => JSON.stringify([projectId, branch]);
export const sessionOf = (projectId: string, branch: string): AccessibleSession => sessions.get(keyOf(projectId, branch)) ?? { job: null, drafts: {}, done: {} };
export function keepSession(projectId: string, branch: string, s: AccessibleSession): void { sessions.set(keyOf(projectId, branch), s); }
/** Signing out: the next person here is shown none of it. */
export const clearAccessibleSessions = (): void => sessions.clear();
