import type { SyntaxNode } from '@lezer/common';

type Doc = { sliceString(from: number, to: number): string };

/**
 * The key of `\result{key}` or `\resultvalue{key}` (aldine-results.sty), drawn as one chip with its
 * value; null for any other command, or a \result still being typed.
 */
export function resultKey(node: SyntaxNode, doc: Doc): string | null {
  if (node.name !== 'UnknownCommand') return null;
  const seq = node.getChild('CtrlSeq');
  const name = seq && doc.sliceString(seq.from, seq.to);
  if (name !== '\\result' && name !== '\\resultvalue') return null;
  const arg = node.getChild('TextArgument');
  const open = arg?.getChild('OpenBrace');
  const close = arg?.getChild('CloseBrace');
  if (!arg || !open || !close || close.to !== node.to) return null;
  // blanks inside the braces drop, as the package drops them
  const key = doc.sliceString(open.to, close.from).replace(/\s+/g, '');
  return key && !/[\\{}]/.test(key) ? key : null;
}
