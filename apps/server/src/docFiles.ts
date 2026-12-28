import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { listedName } from './store.js';
import { readSaveRecord } from './unfinishedSaves.js';
import { formsOf, hasOtherForms, nameKey } from './util.js';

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
const exists = (name: string, ext: string) => fs.existsSync(fileOf(name) + ext);
/** What was typed or saved last is in these alone, and they speak for the snapshot beside them only. */
const PENDING = ['.typed', '.saving'] as const;
const pending = (name: string) => exists(name, '.ybin') && PENDING.some((ext) => exists(name, ext));
function savedAt(name: string): number {
  try { return fs.statSync(`${fileOf(name)}.ybin`).mtimeMs; } catch { return -1; }
}
/** The document that the file `ext` of `name` was written for. */
function writtenFor(name: string, ext: (typeof PENDING)[number]): string | undefined {
  const file = fileOf(name) + ext;
  try {
    if (ext === '.saving') return readSaveRecord(file)?.name;
    const bytes = fs.readFileSync(file);
    return bytes.subarray(0, bytes.indexOf(10)).toString();
  } catch { return undefined; }
}

/** Whether the record at `name` was written for the snapshot beside it. */
function speaksForItsOwn(name: string): boolean {
  try {
    const hash = crypto.createHash('sha1').update(fs.readFileSync(`${fileOf(name)}.ybin`)).digest('hex');
    return !!readSaveRecord(`${fileOf(name)}.saving`)?.states.includes(hash);
  } catch { return false; }
}
/** A form whose files were being moved to `own` when the process was killed: the snapshot goes last. */
const halfMoved = (own: string, others: string[]) => (speaksForItsOwn(own) ? undefined
  : others.find((n) => exists(n, '.ybin') && PENDING.some((ext) => writtenFor(own, ext) === n && !exists(n, ext))));

const looked = new Set<string>();
/** One for all forms of a name that are one file: git on macOS can give the
 *  file another form while nobody has it open, or while the server is down. */
function stem(name: string): string {
  if (hasOtherForms(name) && !looked.has(name)) takeOver(name);
  return fileOf(nameKey(name));
}

/**
 * Up to 1.29.0 each form of a name had a snapshot, a `.typed` and a `.saving`
 * of its own. One set goes on for all forms: one with something pending, else
 * that of the listed form, which is the document open tabs have, else the
 * newest. A second set with something pending stays until the first is
 * settled (`inPlace`), and typing without a snapshot until it is kept
 * elsewhere (`withoutSnapshot`).
 */
function takeOver(name: string): void {
  const own = nameKey(name);
  const forms = formsOf(name);
  for (const n of forms) looked.add(n);
  const others = forms.filter((n) => n !== own && ['.ybin', ...PENDING].some((ext) => exists(n, ext)));
  if (!others.length) return;
  const begun = halfMoved(own, others);
  const chosen = begun ?? [own, ...others].find(pending) ?? best([own, ...others]);
  const move = (n: string, ext: string) => {
    try {
      if (n === chosen) fs.renameSync(fileOf(n) + ext, fileOf(own) + ext);
      else fs.rmSync(fileOf(n) + ext, { force: true });
    } catch { /* has none */ }
  };
  if (chosen !== own && !begun) {
    if (exists(own, '.typed')) return;
    move(own, '.saving'); // without a snapshot it speaks for nothing
  }
  for (const n of others) {
    if (n !== chosen && pending(n)) continue;
    for (const ext of [...PENDING, '.ybin']) if (n === chosen || ext !== '.typed') move(n, ext);
  }
}
function best(forms: string[]): string {
  const saved = forms.filter((n) => exists(n, '.ybin'));
  if (saved.length < 2) return saved[0] ?? forms.find((n) => PENDING.some((ext) => exists(n, ext)))!;
  const [id, branch] = saved[0].split('::', 2);
  const at = `${id}::${branch}::`;
  const listed = at + listedName(id, branch, saved[0].slice(at.length));
  return saved.includes(listed) ? listed : saved.reduce((a, b) => (savedAt(b) > savedAt(a) ? b : a));
}

/** Whether the `.typed` at `file` has no snapshot while another form of `name`
 *  has one. That one is another document: merged into it, the text would be there twice. */
export function withoutSnapshot(name: string, file: string): boolean {
  const at = (n: string) => path.basename(fileOf(n)) === path.basename(file, '.typed');
  const forms = formsOf(name), own = nameKey(name);
  const others = forms.filter((n) => !at(n));
  return !forms.some((n) => at(n) && exists(n, '.ybin')) && others.some((n) => exists(n, '.ybin')) && !(at(own) && halfMoved(own, others));
}
/** For the start: whether `file` is where the document `name` has its files, now that others may be settled. */
export function inPlace(name: string, file: string): boolean {
  if (hasOtherForms(name)) takeOver(name);
  return path.basename(file, path.extname(file)) === path.basename(stem(name)) || !fs.existsSync(path.join(YJS_DIR, file));
}
export const snapPath = (name: string) => `${stem(name)}.ybin`;
/** What was typed and is not in the file yet, and the record of a save under way. */
export const typedPath = (name: string) => `${stem(name)}.typed`;
export const savePath = (name: string) => `${stem(name)}.saving`;
