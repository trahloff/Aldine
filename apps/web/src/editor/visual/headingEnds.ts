import type { EditorState } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { ctrlSeq, preambleInfo } from './structure';

type Range = { from: number; to: number };
/** A braced argument, and what it is the argument of (the group itself for a bare `{…}`). */
type Arg = { command: SyntaxNode; open: SyntaxNode; close: SyntaxNode };

/** What an edit over a selection becomes: the ranges it leaves, one it takes as well, and where its text goes. */
export interface HeadingEdit { keep: Range[]; take: Range | null; at: number; insert: string }

/** The arguments `pos` is in and `other` is not, innermost first. */
function argsLeft(state: EditorState, pos: number, side: 1 | -1, other: number): Arg[] {
  const out: Arg[] = [];
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) {
    const [open, close] = [n.getChild('OpenBrace'), n.getChild('CloseBrace')];
    if (!open || !close || pos < open.to || pos > close.from) continue;
    if (other >= open.to && other <= close.from) break;
    let command = n;
    while (command.name.endsWith('Argument') && command.parent) command = command.parent;
    out.push({ command, open, close });
  }
  return out;
}

/** Whether Visual draws the argument as a heading or a title. */
function isHeading(state: EditorState, { command, open }: Arg): boolean {
  if (command.name === 'BeginEnv') return open.parent?.name === 'TextArgument' && /^\\begin\s*\{frame\}/.test(state.sliceDoc(command.from, command.to));
  return ['SectioningCommand', 'Title', 'Author', 'Date'].includes(command.name)
    || (command.name === 'UnknownCommand' && ctrlSeq(command, state.doc) === '\\frametitle');
}

/** The braces of `text` without a partner in it, in order; those in comments, escapes and verbatim text are not braces, and a `%` in a link starts no comment. */
export function looseBraces(text: string): string {
  let closers = '';
  let openers = '';
  for (const [m] of text.matchAll(/\\begin\s*\{(verbatim|Verbatim|lstlisting|minted|comment)(\*?)\}[^]*?\\end\s*\{\1\2\}|\\(?:url|nolinkurl|path|href)\s*\{[^{}]*\}|\\(?:verb\*?|lstinline)([^A-Za-z\s*{[]).*?\3|\\[^]|%.*|[{}]/g)) {
    if (m === '{') openers += m;
    else if (m !== '}') continue;
    else if (openers) openers = openers.slice(1);
    else closers += m;
  }
  return closers + openers;
}

/** Whether a title has no text in `part` of it, only markup around the rest. */
const noText = (part: string) => !part.replace(/\\[A-Za-z]+\*?\{|[{}\s]/g, '');

/** The \label{…}s that belong to a heading: after its brace, or alone on the line below. */
const LABELS = /^(?:[ \t]*\n?[ \t]*\\label\s*\{[^{}]*\})*/;

/**
 * How `insert` replaces [from,to] when that crosses exactly one end of one
 * heading's braces, in source whose braces are balanced; null for any other
 * edit. The heading keeps its markup, its labels and a line of its own. With
 * all of its title and something outside it in the range it goes whole.
 */
export function headingEdit(state: EditorState, from: number, to: number, insert = ''): HeadingEdit | null {
  const { doc } = state;
  const starts = argsLeft(state, from, 1, to);
  const ends = argsLeft(state, to, -1, from);
  const crossed = [...starts, ...ends].filter((a) => isHeading(state, a));
  // (half an environment's name on the other side is no text to keep apart)
  if (crossed.length !== 1 || [...starts, ...ends].some((a) => a.open.parent?.name === 'EnvNameGroup')) return null;
  const [{ command, open, close }] = crossed;
  // the open preamble is source, its \title too
  if (command.to <= (preambleInfo(state)?.to ?? -1)) return null;
  // text that brings the braces it replaces, a copy pasted back among them
  if (looseBraces(insert) === looseBraces(doc.sliceString(from, to)) || looseBraces(doc.toString())) return null;

  const keep: Range[] = [
    ...starts.map((a) => ({ from: a.close.from, to: a.close.to })),
    ...ends.map((a) => ({ from: a.command.from, to: a.open.to })),
  ];
  const tail = close.to + LABELS.exec(doc.sliceString(close.to, close.to + 1_000))![0].length;
  const opens = starts.includes(crossed[0]);
  const outside = opens ? doc.sliceString(tail, to) : doc.sliceString(from, command.from);
  const titleGone = noText(opens ? doc.sliceString(open.to, from) : doc.sliceString(to, close.from));
  // (a frame's title is on its \begin, which its \end needs)
  if (titleGone && /[\S\n]/.test(outside) && command.name !== 'BeginEnv') {
    return opens
      ? { keep: keep.slice(starts.length), take: { from: command.from, to: from }, at: command.from, insert }
      : { keep: keep.slice(0, starts.length), take: { from: to, to: tail }, at: from, insert };
  }

  if (opens) {
    keep.push({ from: close.from, to: tail });
    // lines go below the heading: a blank one in its braces stops the typeset
    if (insert.includes('\n')) return { keep, take: null, at: tail, insert: insert.startsWith('\n') ? insert : `\n${insert}` };
    const nl = tail + outside.indexOf('\n');
    if (nl >= tail && (ends.length || doc.sliceString(to, doc.lineAt(to).to).trim())) keep.push({ from: nl, to: nl + 1 });
  } else {
    // from the heading's own start: the text is the title's
    if (!outside.trim() && !(outside + insert).includes('\n')) return { keep, take: null, at: open.to, insert };
    const nl = from + outside.lastIndexOf('\n');
    if (nl >= from && (starts.length || (!insert.endsWith('\n') && (doc.sliceString(doc.lineAt(from).from, from) + insert).trim()))) keep.push({ from: nl, to: nl + 1 });
  }
  return { keep, take: null, at: from, insert };
}

/** `ranges` without what `keep` holds. */
export function without(ranges: Range[], keep: Range[]): Range[] {
  let out = ranges;
  for (const k of keep) {
    out = out.flatMap((r) => (k.to <= r.from || k.from >= r.to ? [r] : [{ from: r.from, to: k.from }, { from: k.to, to: r.to }].filter((p) => p.to > p.from)));
  }
  return out;
}
