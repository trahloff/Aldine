import crypto from 'node:crypto';
import { isHiddenPath, overlongPath } from '../util.js';

/**
 * The path a file from Overleaf gets here. Nearly always its own. A name that
 * git, the file system or the typesetter would take for something else (`.git`,
 * `..`, a leading dash) is changed, the same way every time, and every change
 * is listed for the report.
 */

const digest = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);

function cut(name: string, max: number): string {
  if (Buffer.byteLength(name) <= max) return name;
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(name)?.[0] ?? '';
  let head = '';
  for (const c of name) { if (Buffer.byteLength(head + c) > max - 9 - ext.length) break; head += c; }
  return `${head}-${digest(name)}${ext}`;
}

/** What HFS+ leaves out when it compares two names. */
const UNSEEN = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g;
/** A name that git on Windows or macOS would take for its own folder; git writes none of them into a history (verify_path). */
const isGitsOwn = (s: string) => /^(\.git|git~\d+)[ .]*(:|$)/i.test(s.replace(UNSEEN, ''));

function segment(raw: string): string {
  let s = raw.replace(/[\u0000-\u001f\u007f\\]|\p{Surrogate}/gu, '_');
  if (!s || s === '.' || s === '..') s = '_'.repeat(Math.max(1, s.length));
  if (s.startsWith('-') || isHiddenPath(s) || isGitsOwn(s) || /^[A-Za-z]:/.test(s)) s = `_${s}`;
  return cut(s, 255);
}

export class Paths {
  private to = new Map<string, string>();
  private taken = new Set<string>();
  /** The current files whose path had to change: for its own sake, or because of another file or folder. */
  readonly changed: Array<{ from: string; to: string; twin: boolean }> = [];

  /** The path of a file of an earlier version. */
  past(from: string): string {
    let to = this.to.get(from);
    if (to === undefined) this.to.set(from, to = Paths.plain(from));
    return to;
  }

  static plain(from: string): string {
    const to = from.split('/').map(segment).join('/');
    return overlongPath(to) ? `long-paths/${digest(from)}-${cut(to.slice(to.lastIndexOf('/') + 1), 200)}` : to;
  }

  /** Paths for the files there are now: no two alike, and none also a folder. */
  current(files: string[]): string[] {
    const folders = new Set<string>();
    const plain = files.map((f) => Paths.plain(f));
    for (const p of plain) for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) folders.add(p.slice(0, i));
    return files.map((from, k) => {
      let to = plain[k];
      const dot = to.lastIndexOf('.') > to.lastIndexOf('/') + 1 ? to.lastIndexOf('.') : to.length;
      for (let n = 2; this.taken.has(to) || folders.has(to); n++) to = `${plain[k].slice(0, dot)} (${n})${plain[k].slice(dot)}`;
      this.taken.add(to);
      if (!this.to.has(from)) this.to.set(from, to);
      if (to !== from) this.changed.push({ from, to, twin: to !== plain[k] });
      return to;
    });
  }
}
