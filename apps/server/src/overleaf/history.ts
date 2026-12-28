import type { BsonDoc } from './bson.js';
import { breathe } from './pause.js';
import { blobHash, iso, str, time, type Label, type OverleafSource } from './source.js';

/**
 * Overleaf's history, replayed: a chunk holds a snapshot of the project and
 * the changes after it, each a list of operations on whole files or on the
 * characters of one. The rules are those of libraries/overleaf-editor-core.
 *
 * Text that a tracked change deleted is still in the history's content, with
 * a mark. Overleaf does not typeset it and does not put it in a download, so
 * it is left out of every version written here.
 */

/** A tracked range of a file's text, `from` to `to`. */
export interface Range { from: number; to: number; type: 'insert' | 'delete'; user: string; at: string }

/** A file at one version: a blob, and once it was edited its text. */
export interface HistoryFile {
  hash: string | null; rangesHash: string | null; text: string | null; ranges: Range[];
  /** What contents() gave for this state. */
  made?: Contents;
}

const MAX_TEXT = 16 * 1024 * 1024;

const range = (pos: number, length: number, t: BsonDoc): Range => ({ from: pos, to: pos + length, type: t.type === 'delete' ? 'delete' : 'insert', user: str(t.userId), at: iso(t.ts) ?? '' });
export const rangesOf = (raw: unknown): Range[] => (Array.isArray(raw) ? raw : [])
  .filter((c) => Number.isSafeInteger(c?.range?.pos) && Number.isSafeInteger(c?.range?.length) && c.range.length > 0 && c.tracking)
  .map((c) => range(c.range.pos, c.range.length, c.tracking)).sort((a, b) => a.from - b.from);

/** `text` as Overleaf shows it outside the review: without what is marked as deleted. */
export function shown(text: string, ranges: Range[]): string {
  let out = '';
  let at = 0;
  for (const r of ranges) {
    if (r.type !== 'delete') continue;
    if (r.from > at) out += text.slice(at, r.from);
    at = Math.max(at, r.to);
  }
  return at ? out + text.slice(at) : text;
}

/** Applies one text operation: keep n characters, insert, or take n away. */
export function applyText(text: string, ranges: Range[], ops: unknown[]): { text: string; ranges: Range[] } {
  const parts: string[] = [];
  const next: Range[] = [];
  let used = 0;
  let made = 0;
  let r = 0;
  const wrong = (): never => { throw new Error('a change does not fit the text before it'); };
  for (const op of ops) {
    const o = op as any;
    if (typeof o === 'string' || typeof o?.i === 'string') {
      const s: string = typeof o === 'string' ? o : o.i;
      parts.push(s);
      if (o.tracking) next.push(range(made, s.length, o.tracking));
      made += s.length;
    } else if (typeof o === 'number' && o < 0) {
      used -= o;
      if (used > text.length) wrong();
    } else {
      const n: number = typeof o === 'number' ? o : o?.r;
      if (!Number.isSafeInteger(n) || n < 0 || used + n > text.length) wrong();
      parts.push(text.slice(used, used + n));
      const tracking = typeof o === 'number' ? null : o.tracking;
      if (!tracking) {
        while (r < ranges.length && ranges[r].to <= used) r++;
        for (let k = r; k < ranges.length && ranges[k].from < used + n; k++) {
          const from = Math.max(ranges[k].from, used), to = Math.min(ranges[k].to, used + n);
          if (to > from) next.push({ ...ranges[k], from: from - used + made, to: to - used + made });
        }
      } else if (tracking.type !== 'none') next.push(range(made, n, tracking));
      used += n;
      made += n;
    }
    if (made > MAX_TEXT) throw new Error('a file grows past what Overleaf itself allows');
  }
  if (used !== text.length) wrong();
  const merged: Range[] = [];
  for (const x of next) {
    const last = merged[merged.length - 1];
    if (last && last.to === x.from && last.type === x.type && last.user === x.user && last.at === x.at) last.to = x.to;
    else if (x.to > x.from) merged.push(x);
  }
  return { text: parts.join(''), ranges: merged };
}

/** The versions of one commit. */
export interface Step {
  /** Overleaf versions `first` to `last`, `last` being the state after the commit. */
  first: number;
  last: number;
  at: number;
  /** Overleaf ids; null is someone who was not signed in; empty: Overleaf itself. */
  authors: Array<string | null>;
  origin: string | null;
  edited: Set<string>;
  added: Set<string>;
  removed: Set<string>;
  renamed: Array<[string, string]>;
  labels: Label[];
}

export interface Contents { hash: string; bytes(): Buffer }
export interface ReplayResult {
  /** The newest version there was, read or not. */
  version: number;
  /** How many of the versions could not be read. */
  unread: number;
  changes: number;
  damage: string[];
  /** The parts whose files could not be read; a later run may find them. */
  broken: string[];
  /** Labels on versions the history does not reach. */
  labels: Label[];
  /** The files after the last version, as `commit` gets them. */
  tree(): Map<string, Contents>;
}

/** Reads a file's text only once somebody edited it: most files never are. */
class Files {
  constructor(private source: OverleafSource, private historyId: string) {}

  from(raw: BsonDoc): HistoryFile {
    if (typeof raw?.content === 'string') return { hash: null, rangesHash: null, text: raw.content, ranges: rangesOf(raw.trackedChanges) };
    const f: HistoryFile = { hash: str(raw?.hash) || null, rangesHash: str(raw?.rangesHash) || null, text: null, ranges: [] };
    for (const op of Array.isArray(raw?.operations) ? raw.operations : []) this.edit(f, op);
    return f;
  }

  open(f: HistoryFile): void {
    if (f.text !== null) return;
    f.text = this.source.blob(this.historyId, f.hash ?? '').toString('utf8');
    if (f.rangesHash) f.ranges = rangesOf(JSON.parse(this.source.blob(this.historyId, f.rangesHash).toString('utf8'))?.trackedChanges);
  }

  edit(f: HistoryFile, op: BsonDoc): boolean {
    if (!Array.isArray(op.textOperation)) return false; // comments: taken from where they are now
    this.open(f);
    const before = shown(f.text!, f.ranges);
    const next = applyText(f.text!, f.ranges, op.textOperation);
    f.text = next.text;
    f.ranges = next.ranges;
    f.hash = null;
    f.rangesHash = null;
    delete f.made;
    return next.text.length !== before.length || shown(next.text, next.ranges) !== before;
  }

  contents(f: HistoryFile): Contents {
    if (f.made) return f.made;
    if (f.text === null && !f.rangesHash) return f.made = { hash: f.hash ?? '', bytes: () => this.source.blob(this.historyId, f.hash ?? '') };
    this.open(f);
    const text = shown(f.text!, f.ranges);
    return f.made = { hash: blobHash(Buffer.from(text, 'utf8')), bytes: () => Buffer.from(text, 'utf8') };
  }
}

export interface ReplayOptions {
  /** Only versions after this one are given out. */
  after: number;
  /** A pause this long (ms) between two changes begins a new commit. */
  gapMs: number;
  /** A commit covers no more time than this (ms). */
  spanMs: number;
  labels: Label[];
}

const origin = (change: BsonDoc): string | null => str(change.origin?.kind) || null;

/**
 * Goes through the history from oldest to newest and calls `commit` for each
 * group of changes that belongs together: by the same people, without a long
 * pause, and never across a version somebody labelled. A part that cannot be
 * read is named in `damage`; what follows it goes on from the next snapshot.
 */
export async function replay(source: OverleafSource, historyId: string, opts: ReplayOptions, commit: (step: Step, tree: () => Map<string, Contents>) => Promise<void>): Promise<ReplayResult> {
  const files = new Files(source, historyId);
  const labels = opts.labels.filter((l) => Number.isSafeInteger(l.version)).sort((a, b) => a.version - b.version);
  let open: Step | null = null;
  let begun = 0;
  let now = new Map<string, HistoryFile>();
  const tree = () => new Map([...now].map(([p, f]): [string, Contents] => [p, files.contents(f)]));
  const result: ReplayResult = { version: Math.max(0, opts.after), unread: 0, changes: 0, damage: [], broken: [], labels, tree };
  const close = async () => {
    if (!open) return;
    const step = open;
    open = null;
    while (labels.length && labels[0].version <= step.last) step.labels.push(labels.shift()!);
    await commit(step, tree);
  };
  const chunks = source.chunks(historyId).filter((c) => c.endVersion > opts.after || c.endVersion === 0);
  while (labels.length && labels[0].version <= opts.after) labels.shift();
  let expected = opts.after < 0 ? 0 : chunks[0]?.startVersion ?? 0;
  for (const c of chunks) {
    let version = c.startVersion;
    try {
      const raw = source.chunk(historyId, c.id);
      const history = raw.snapshot ? raw : raw.history ?? raw;
      if (version !== expected) {
        result.damage.push(`Versions ${expected} to ${version} are missing from Overleaf's history.`);
        result.unread += Math.max(0, version - expected);
      }
      await close();
      now = new Map(Object.entries(history.snapshot?.files ?? {}).map(([p, f]) => [p, files.from(f as BsonDoc)]));
      const changes: BsonDoc[] = Array.isArray(history.changes) ? history.changes : [];
      if (version > opts.after || (version === 0 && opts.after < 0)) {
        // The history begins with files in it: an import from before there was a history.
        if (now.size && c === chunks[0]) {
          const mine = labels.findIndex((l) => l.version > version);
          await commit({
            first: version, last: version, at: time(history.snapshot?.timestamp) ?? time(changes[0]?.timestamp) ?? 0, authors: [], origin: null,
            edited: new Set(), added: new Set(now.keys()), removed: new Set(), renamed: [], labels: labels.splice(0, mine < 0 ? labels.length : mine),
          }, tree);
        }
      }
      for (const change of changes) {
        await breathe();
        const at = time(change.timestamp) ?? begun;
        const listed: unknown[] = [change.v2Authors, change.authors].find((l) => Array.isArray(l) && l.length) ?? [];
        const authors = listed.map((a) => (a === null || a === 0 ? null : String(a)));
        const o = origin(change);
        const mine = version + 1 > opts.after;
        if (mine) {
          const last = open as Step | null;
          if (last && (at - last.at > opts.gapMs || at - begun > opts.spanMs || last.origin !== o || last.authors.join() !== authors.join() || (labels.length && labels[0].version <= last.last))) await close();
          if (!open) { open = { first: version + 1, last: version + 1, at, authors, origin: o, edited: new Set(), added: new Set(), removed: new Set(), renamed: [], labels: [] }; begun = at; }
        }
        const step = open as Step | null;
        for (const op of Array.isArray(change.operations) ? change.operations : []) {
          const p = str(op?.pathname);
          if (typeof op?.newPathname === 'string') {
            const f = now.get(p);
            if (!f || op.newPathname === p) continue;
            now.delete(p);
            if (op.newPathname) { now.set(op.newPathname, f); step?.renamed.push([p, op.newPathname]); } else step?.removed.add(p);
          } else if (op?.file) {
            now.set(p, files.from(op.file));
            step?.added.add(p);
          } else {
            const f = now.get(p);
            if (f && files.edit(f, op ?? {})) step?.edited.add(p);
          }
        }
        version++;
        if (mine && step) { step.last = version; step.at = Math.max(step.at, at); result.changes++; }
      }
      if (version !== c.endVersion) {
        result.damage.push(`Overleaf's history should reach version ${c.endVersion} here and ends at ${version}.`);
        result.unread += Math.max(0, c.endVersion - version);
      }
      expected = Math.max(version, c.endVersion);
      result.version = expected;
    } catch (err) {
      await close();
      result.damage.push(`${version + 1 === c.endVersion ? `Version ${c.endVersion}` : `Versions ${version + 1} to ${c.endVersion}`} of the history cannot be read: ${(err as Error).message}.`);
      result.unread += Math.max(0, c.endVersion - Math.max(version, opts.after));
      result.broken.push(c.id);
      expected = c.endVersion;
      result.version = c.endVersion;
      now = new Map();
    }
  }
  await close();
  return result;
}
