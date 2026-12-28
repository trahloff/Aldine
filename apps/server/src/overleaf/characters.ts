import fs from 'node:fs';
import * as Y from 'yjs';
import { charIds } from '../anchors.js';
import type { Comment } from '../db/types.js';
import { TEXT_KEY, YJS_DIR, docName, savePath, snapPath, typedPath } from '../docFiles.js';
import { replaceFileDurable } from '../durable.js';
import { diffSpans } from '../textdiff.js';

/**
 * Names the characters each thread stands on, as a comment made in Aldine
 * has them: its text is then found after any edit around it, also between
 * passages that read alike. The names are those of the document the file
 * loads as, so the file's snapshot is written here, before the threads are
 * stored. `text` gives a file as the editor holds it. `ours`: this run wrote
 * the files, so a snapshot with an older text is brought up to it; otherwise
 * somebody may have written on, and such a file's threads stay without names.
 */
export function nameCharacters(projectId: string, branch: string, threads: Comment[], text: (file: string) => string | undefined, ours: boolean): void {
  const files = new Map<string, Comment[]>();
  for (const c of threads) if (c.anchor.textHash && c.anchor.quote) files.set(c.file, [...files.get(c.file) ?? [], c]);
  for (const [file, list] of files) {
    const now = text(file);
    const name = docName(projectId, branch, file);
    if (!now || fs.existsSync(savePath(name)) || fs.existsSync(typedPath(name))) continue;
    const doc = new Y.Doc();
    const ytext = doc.getText(TEXT_KEY);
    let held: string | null = null;
    try {
      const snap = fs.readFileSync(snapPath(name));
      Y.applyUpdate(doc, snap);
      held = ytext.toString();
    } catch (err: any) { if (err?.code !== 'ENOENT') continue; }
    if (held !== null && held !== now && !ours) continue;
    if (held !== now) {
      doc.transact(() => {
        for (const s of diffSpans(held ?? '', now).reverse()) {
          if (s.to > s.from) ytext.delete(s.from, s.to - s.from);
          if (s.insert) ytext.insert(s.from, s.insert);
        }
      });
      fs.mkdirSync(YJS_DIR, { recursive: true });
      replaceFileDurable(snapPath(name), Y.encodeStateAsUpdate(doc));
    }
    for (const c of list) Object.assign(c.anchor, charIds(ytext, c.anchor.from, c.anchor.to));
    doc.destroy();
  }
}
