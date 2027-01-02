import type { AccessiblePdfJob } from '../api';
import type { Wrote } from './questions';
import type { Head } from './tables';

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
  /** What is chosen for a question and not saved (questions.ts questionKeys). */
  picks?: Record<string, Pick>;
  /** Answers to questions of `job` written since; null: taken out. */
  answers?: Record<string, string | null>;
  /** Questions that are shown again although they have an answer. */
  asking?: Record<string, true>;
  /** Questions of `job` left open on purpose: nothing is written for them. */
  left?: Record<string, true>;
  /** All questions are shown, not only the first. */
  allAsked?: boolean;
  /** What is ticked in the picture of a table and not saved (tables.ts tableKeys `id`). */
  ticks?: Record<string, Head>;
  /** Answers that were written for a table because it is built like another one. */
  copied?: Record<string, true>;
  /** Answers about tables that were taken out of the source since: one given again stands above its table, and not where the report has it. */
  takenOut?: Record<string, true>;
  /** Where an older answer about a table stands that was changed since. */
  wrote?: Record<string, Wrote>;
  /** The list of tables is open. */
  tablesOpen?: boolean;
}
/** An option's answer; `own`: in the author's words; `ticks`: as ticked in the picture of the table; null: left open. */
export type Pick = { value: string | null } | { own: string } | { ticks: Head };

const sessions = new Map<string, AccessibleSession>();
const keyOf = (projectId: string, branch: string) => JSON.stringify([projectId, branch]);
export const sessionOf = (projectId: string, branch: string): AccessibleSession => sessions.get(keyOf(projectId, branch)) ?? { job: null, drafts: {}, done: {} };
export function keepSession(projectId: string, branch: string, s: AccessibleSession): void { sessions.set(keyOf(projectId, branch), s); }
/** Signing out: the next person here is shown none of it. */
export const clearAccessibleSessions = (): void => sessions.clear();
