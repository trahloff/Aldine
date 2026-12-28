import { ApiError, type LeftPlace } from '../api';

/** What a revert could not take back. `title` says what was asked for and how it went. */
export interface RevertLeft { title: string; body: string; places: LeftPlace[] }

const places = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'place' : 'places'}`;

/** `did`: what happened to the rest ("The assistant’s edits are reverted"); without it nothing was changed and `failed` says what could not be done. */
export function revertLeft(list: LeftPlace[], say: { did?: string; failed: string }): RevertLeft {
  return say.did
    ? { title: `${say.did}, except in ${places(list.length)}`, body: 'These passages were edited or moved since, or what stays depends on them, so they stay as they are. Everything else was taken back. Choose a place to open it.', places: list }
    : { title: say.failed, body: 'These passages were edited or moved since, or what stays depends on them, so nothing was changed. Choose a place to edit it by hand.', places: list };
}

/** The places a refused revert named, if it did. */
export function leftOf(err: unknown): LeftPlace[] | null {
  const left = err instanceof ApiError ? err.body?.left : null;
  return Array.isArray(left) && left.length ? left as LeftPlace[] : null;
}

/** Why a place stays. */
export function whyLeft(p: LeftPlace): string {
  switch (p.why) {
    case 'edited':
    case 'near': {
      const what = p.why === 'edited' && p.text ? 'This passage was edited since' : 'Text in or beside this paragraph was edited, moved or taken out since';
      return p.back ? `${what}. Before the change: “${p.back}”` : `${what}. The change had added this text`;
    }
    case 'not-back': return `This, or something very like it, was moved, taken out or written since, so not put back${p.back ? `: “${p.back}”` : ''}`;
    case 'together': return `It shares words or a file with a change that stays${p.back && !p.text ? `. Removed text not put back: “${p.back}”` : ''}`;
    case 'needed': return 'Text that stays uses it, or may need it';
    case 'moved': return 'Moved or written here since the change';
    case 'file-changed': return 'This file was edited since, so all of it stays';
    case 'file-gone': return 'This file is no longer in the project';
    case 'file-taken': return 'Another file has the earlier name now';
    case 'file-moved': return 'This file was renamed since, so it keeps its name';
  }
}

/** Whether the place is the whole file, not words in it. */
export const isWholeFile = (p: LeftPlace) => p.why.startsWith('file-') || (!p.text && !p.back);

/** Where the place is in `doc` now: its words nearest to its line, else the line. */
export function findLeft(doc: string, p: LeftPlace): { line: number; at?: number } {
  let start = 0;
  for (let l = 1; l < p.line; l++) { const nl = doc.indexOf('\n', start); if (nl < 0) break; start = nl + 1; }
  const lineOf = (at: number) => doc.slice(0, at).split('\n').length;
  if (!p.text) return { line: lineOf(start) };
  const after = doc.indexOf(p.text, start), before = doc.lastIndexOf(p.text, start);
  const at = after < 0 ? before : before < 0 || after - start <= start - before ? after : before;
  return at < 0 ? { line: lineOf(start) } : { line: lineOf(at), at };
}
