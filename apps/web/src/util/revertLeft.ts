import { ApiError, type LeftPlace } from '../api';

/** What a revert could not take back. `title` says what was asked for and how it went; `back`: it took an earlier revert back. */
export interface RevertLeft { title: string; body: string; places: LeftPlace[]; back?: boolean }

export const places = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'place' : 'places'}`;

/** `did`: what happened to the rest ("The assistant’s edits are reverted"); without it nothing was changed and `failed` says what could not be done. */
export function revertLeft(list: LeftPlace[], say: { did?: string; failed: string; back?: boolean }): RevertLeft {
  const why = 'These passages were edited or moved since, or what stays depends on them, so';
  const some = list.some(opens);
  return say.did
    ? { title: `${say.did}, except in ${places(list.length)}`, body: `${why} they stay as they are. Everything else was ${say.back ? 'brought' : 'taken'} back.${some ? ' Choose a place to open it.' : ''}`, places: list, back: say.back }
    : { title: say.failed, body: `${why} nothing was changed.${some ? ' Choose a place to edit it by hand.' : ''}`, places: list, back: say.back };
}

/** The places a refused revert named, if it did. */
export function leftOf(err: unknown): LeftPlace[] | null {
  const left = err instanceof ApiError ? err.body?.left : null;
  return Array.isArray(left) && left.length ? left as LeftPlace[] : null;
}

/** Whether there is something to open: opening a file the project does not have would create it. */
export const opens = (p: LeftPlace) => !p.missing && p.why !== 'file-gone';

/** The text that stands there, as far as it is shown. */
export const shownText = (p: LeftPlace) => `${p.text}${p.cut?.text ? '…' : ''}`;

/** Why a place of `list` stays. */
export function whyLeft(p: LeftPlace, { places: list, back }: Pick<RevertLeft, 'places' | 'back'>): string {
  const quoted = p.back ? `“${p.back}${p.cut?.back ? '…' : ''}”` : '';
  const together = list.length > 1 ? 'belongs together with another place in this list' : 'belongs together with other text that stays';
  if (p.missing && p.why !== 'file-gone') {
    const why = p.why === 'not-back' ? 'its text, or something very like it, was moved, taken out or written elsewhere since'
      : p.why === 'file-taken' ? 'a file or folder that is there now is in its way'
        : p.why === 'needed' ? 'text that stays depends on it, or may' : `it ${together}`;
    return `This file was deleted and is not put back: ${why}`;
  }
  switch (p.why) {
    case 'edited':
    case 'near': {
      const what = p.why === 'edited' && p.text ? 'This passage was edited since' : 'Text in or beside this paragraph was edited, moved or taken out since';
      if (quoted) return `${what}. ${back ? 'Before the revert' : 'Before the change'}: ${quoted}`;
      return `${what}. ${back ? 'The revert had put this text back' : 'The change had added this text'}`;
    }
    case 'not-back': return `This, or something very like it, was moved, taken out or written since, so not put back${quoted ? `: ${quoted}` : ''}`;
    case 'together': return `It ${together}${quoted && !p.text ? `. Not put back: ${quoted}` : ''}`;
    case 'needed': return 'Text that stays uses it, or may need it';
    case 'moved': return `Moved or written here since the ${back ? 'revert' : 'change'}`;
    case 'file-changed': return 'This file was edited since, so all of it stays';
    case 'file-gone': return 'This file is no longer in the project';
    case 'file-taken': return `Another file has ${back ? 'its other' : 'the earlier'} name now`;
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
