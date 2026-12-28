import { StateEffect } from '@codemirror/state';
import type { Anchor } from '../util/anchors';
import type { Tracked } from '../api';

/** Review-comment ranges pushed into the editor (shared by source + visual layers). */
export interface CommentRange {
  id: string;
  from: number;
  to: number;
  resolved: boolean;
  suggestion?: string;
  tracked?: Tracked;
  quote?: string;
  /** Drawn where its text probably is (util/anchors): marked as such, and not offered as an edit in the text. */
  guess?: true;
  /** Words of its text were changed since it was made on `quote`: not offered as an edit in the text either. */
  changed?: true;
  /** What the commented text's card shows (editor/commentTips). */
  author?: string;
  body?: string;
  replies?: number;
  /** When it was written (ISO). */
  at?: string;
  /** Whether this person may accept an open suggestion (or settle a tracked change), and dismiss it. */
  canAccept?: boolean;
  canDismiss?: boolean;
}

/** A comment of the open file as the page hands it over: the editor finds its range. */
export type AnchoredComment = Omit<CommentRange, 'from' | 'to' | 'quote'> & { anchor: Anchor };

/** Where each comment of the open file is now, by id. */
export type CommentPlaces = Map<string, { from: number; to: number; guess?: true; changed?: true } | { lost: 'gone' | 'unclear' }>;

export const setComments = StateEffect.define<CommentRange[]>();
