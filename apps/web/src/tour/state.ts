import type { AuthUser, TourRecord } from '../api';
import { safeSession, safeStorage } from '../util/safeStorage';

export type { TourRecord };
export type TourPart = 'home' | 'editor';
export type TourLayout = 'desktop' | 'phone';

/** What the page tells the tour about who is looking and what is on: which
 *  stops are eligible is decided from this when the tour starts, and again
 *  when the layout changes. */
export interface TourContext {
  layout: TourLayout;
  guest: boolean;
  authEnabled: boolean;
  /** Home: the git hosts this server can clone from ("GitHub", "GitLab"). */
  remotes?: string[];
  /** Editor: the person may comment (not "Can view", not a showcase). */
  canComment?: boolean;
  /** Editor: the person may change the files (not "Can view" or "Can review", not a showcase). */
  canEdit?: boolean;
  /** Editor: Share invites people, not only shows who is in. */
  canManageSharing?: boolean;
  /** Editor: the project memory files at the project's top (docs/PROJECT_MEMORY.md). */
  memoryFiles?: string[];
  /** Editor: the References panel is loaded and the project has a .bib file. */
  references?: boolean;
  /** Editor: the experimental runner is on for this account and browser. */
  runner?: boolean;
  /** Editor: the instance serves the assistant connector (ALDINE_MCP=1). */
  assistant?: boolean;
}

/** Local, reversible UI state a stop may open, and a way to put it back. */
export interface TourActions {
  /** Show the sidebar on `tab`; returns how to undo that. */
  showSidebar?(tab: string): () => void;
  /** Show this pane of a phone, which has room for one; returns how to undo that. */
  showPane?(pane: 'editor' | 'pdf'): () => void;
}

/** The tour's content version: a record for an older one may be offered what changed (stage 2). */
export const TOUR_VERSION = 1;

/** This browser's copy of the record, or the only one without accounts. A guest's lives in the tab. */
const KEY = 'aldine.tour';
/** Set when the Home part ends: the editor part follows on the next project opened in this tab. */
const RESUME_KEY = 'aldine.tourResume';
/** Asks the page on screen to start its part of the tour (palette, menus, Settings). */
const START = 'aldine:tour';

const isRecord = (v: unknown): v is TourRecord => !!v && typeof v === 'object' && typeof (v as TourRecord).version === 'number';

/** This browser's copy: the account's record as the server stamped it, or an
 *  answer given here that the account may not have yet (`pending`), with the
 *  account record's stamp it was given on top of (`base`). */
export type LocalTour = TourRecord & { pending?: boolean; base?: string | null };

/** The record that counts. Only the server's stamps are compared, never this
 *  device's clock against the server's: an answer given here holds until the
 *  account has it, unless the account changed since (another device), and on
 *  a tie the account wins. */
export function readTour(user: AuthUser | null, guest: boolean): TourRecord | null {
  if (guest) return safeSession.getJSON<LocalTour | null>(KEY, null, isRecord);
  const local = safeStorage.getJSON<LocalTour | null>(KEY, null, isRecord);
  const account = user?.tour ?? null;
  if (!account || !local) return account ?? local;
  if (local.pending) return local.base && Date.parse(account.at) <= Date.parse(local.base) ? local : account;
  return Date.parse(local.at) > Date.parse(account.at) ? local : account;
}

export function keepTour(rec: LocalTour, guest: boolean): void {
  (guest ? safeSession : safeStorage).setJSON(KEY, rec);
}

export const resumePending = () => safeSession.get(RESUME_KEY) === '1';
export const setResume = (on: boolean) => (on ? safeSession.set(RESUME_KEY, '1') : safeSession.remove(RESUME_KEY));

export function startTour(): void {
  window.dispatchEvent(new Event(START));
}

export function onStartTour(run: () => void): () => void {
  window.addEventListener(START, run);
  return () => window.removeEventListener(START, run);
}
