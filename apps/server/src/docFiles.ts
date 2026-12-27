import crypto from 'node:crypto';
import path from 'node:path';
import { config } from './config.js';

/** Names of the collaborative documents and of their files: for collab.ts, and for the importer, which runs without a server. */

export function docName(projectId: string, branch: string, filePath: string): string {
  return `${projectId}::${branch}::${filePath}`;
}
/** The shared text of a document. */
export const TEXT_KEY = 'content';
/**
 * Yjs binary snapshots (one per doc), stored OUTSIDE the git worktree so they
 * never reach git or the compiler. Reloading a doc from its snapshot preserves
 * CRDT operation identity; reseeding from plain text instead would mint fresh
 * operations that a reconnecting client's copy MERGES — duplicating the whole
 * document on every server restart/deploy. The .tex file on disk stays the
 * source of truth for git/compile; the snapshot only carries collab identity.
 */
export const YJS_DIR = path.join(config.metaRoot, 'yjs');
export const snapPath = (name: string) => path.join(YJS_DIR, crypto.createHash('sha1').update(name).digest('hex') + '.ybin');
/** What was typed and is not in the file yet, and the record of a save under way. */
export const typedPath = (name: string) => snapPath(name).replace(/\.ybin$/, '.typed');
export const savePath = (name: string) => snapPath(name).replace(/\.ybin$/, '.saving');
