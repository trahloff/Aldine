import fs from 'node:fs';
import { applySpans, diffSpans, type TextSpan } from './textdiff.js';

/**
 * A save puts the document's snapshot in place first and its file second.
 * While both are under way, a record beside the snapshot says so. Without it,
 * a process killed in between leaves a snapshot and a file that differ, which
 * looks exactly like a file git or a person changed since, and then the file
 * wins and the typing is gone.
 *
 * Layout: <META_DIR>/yjs/<sha1(document name)>.saving, one line of JSON and
 * then the bytes of the file the save replaces. An older version ignores it.
 *
 * Not flushed to disk. After a power cut the record may be missing or cut
 * short; it then counts as none, and the file wins as it does without records.
 */
export interface UnfinishedSave {
  name: string;
  /** sha1 of each snapshot the record speaks for. With any other in place it says nothing. */
  states: string[];
  /** The file the save replaces; null when there was none. */
  base: Buffer | null;
  /** sha1 of what a failed write in place left at the file: `base` in pieces, not a change anyone made. */
  torn?: string;
}

export function writeSaveRecord(file: string, r: UnfinishedSave): void {
  const head = JSON.stringify({ v: 1, name: r.name, states: r.states, base: r.base?.length ?? null, ...(r.torn ? { torn: r.torn } : {}) });
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, `${head}\n`);
    if (r.base?.length) fs.writeFileSync(fd, r.base);
  } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

/** The record at `file`; null when there is none, or none that can be read. */
export function readSaveRecord(file: string): UnfinishedSave | null {
  let bytes: Buffer;
  try { bytes = fs.readFileSync(file); } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
  const end = bytes.indexOf(10);
  try {
    const h = JSON.parse(bytes.subarray(0, end).toString()) as { v: number; name: string; states: string[]; base: number | null; torn?: unknown };
    const base = bytes.subarray(end + 1);
    if (h.v !== 1 || typeof h.name !== 'string' || !Array.isArray(h.states) || base.length !== (h.base ?? 0)) return null;
    return { name: h.name, states: h.states, base: h.base === null ? null : base, ...(typeof h.torn === 'string' ? { torn: h.torn } : {}) };
  } catch { return null; }
}

const size = (spans: TextSpan[]) => spans.reduce((n, s) => n + s.to - s.from + s.insert.length, 0);

/**
 * `file` was changed by something else after a save of `mine` over `base` was
 * cut off. Null when that save had reached the file, which is then `mine` with
 * the change made to it. Otherwise both changes in one text: what either side
 * added stays, also where they touched the same words.
 */
export function mergeCutOffSave(base: string, mine: string, file: string): string | null {
  const theirs = diffSpans(base, file);
  if (size(diffSpans(mine, file)) < size(theirs)) return null;
  return mergeBoth(base, mine, file);
}

/** The same where the save is known not to have reached the file. */
export function mergeBoth(base: string, mine: string, file: string): string {
  const theirs = diffSpans(base, file);
  const ours = diffSpans(base, mine);
  /** Where offset `p` of `base` is in `mine`; behind our text when we replaced what was there. */
  const at = (p: number) => {
    let shift = 0;
    for (const s of ours) {
      if (p < s.from) break;
      if (p < s.to) return s.from + shift + s.insert.length;
      shift += s.insert.length - (s.to - s.from);
    }
    return p + shift;
  };
  const spans: TextSpan[] = [];
  for (const t of theirs) {
    if (ours.some((s) => s.from === t.from && s.to === t.to && s.insert === t.insert)) continue;
    spans.push({ from: at(t.from), to: at(t.from), insert: t.insert });
    // Of what they took out, the parts we still have.
    let from = t.from;
    for (const s of [...ours, { from: t.to, to: t.to, insert: '' }]) {
      if (s.to < from) continue;
      const to = Math.min(s.from, t.to);
      if (to > from) spans.push({ from: at(from), to: at(from) + to - from, insert: '' });
      from = Math.max(from, s.to);
      if (from >= t.to) break;
    }
  }
  return applySpans(mine, spans);
}
