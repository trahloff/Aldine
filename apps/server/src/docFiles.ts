import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { hasOtherForms, nameKey } from './util.js';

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
const fileOf = (name: string) => path.join(YJS_DIR, crypto.createHash('sha1').update(name).digest('hex'));
const looked = new Set<string>();
/** One for all forms of a name that are one file: git on macOS can give the
 *  file another form while nobody has it open, or while the server is down. */
function stem(name: string): string {
  const own = fileOf(nameKey(name));
  if (!hasOtherForms(name) || looked.has(name)) return own;
  looked.add(name);
  // Until 1.28 each form had files of its own.
  const at = (f: string) => { try { return fs.statSync(`${f}.ybin`).mtimeMs; } catch { return -1; } };
  for (const old of new Set([name, name.normalize('NFD')].map(fileOf))) {
    if (old === own || at(old) <= at(own)) continue;
    for (const ext of ['.typed', '.saving', '.ybin']) try { fs.renameSync(old + ext, own + ext); } catch { /* has none */ }
  }
  return own;
}
export const snapPath = (name: string) => `${stem(name)}.ybin`;
/** What was typed and is not in the file yet, and the record of a save under way. */
export const typedPath = (name: string) => `${stem(name)}.typed`;
export const savePath = (name: string) => `${stem(name)}.saving`;
