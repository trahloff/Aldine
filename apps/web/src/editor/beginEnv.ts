import { pickedCompletion, type Completion, type CompletionSource } from '@codemirror/autocomplete';
import { Prec, type EditorState, type TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/**
 * The `}` that finishes `\begin{name` while closeBrackets' own `}` already
 * sits after the caret: step over that brace and close the environment.
 * codemirror-lang-latex's `}` handler inserts a second brace instead, which
 * ends up stranded after `\end{name}` (an "Extra }" at the next compile).
 */
export function closeBeginBrace(view: { state: EditorState; dispatch(spec: TransactionSpec): void }): boolean {
  const { state } = view;
  if (state.selection.ranges.length > 1) return false;
  const sel = state.selection.main;
  if (!sel.empty || state.sliceDoc(sel.head, sel.head + 1) !== '}') return false;
  const line = state.doc.lineAt(sel.head);
  const m = /\\begin\{([^}]+)$/.exec(state.sliceDoc(line.from, sel.head));
  if (!m) return false;
  const indent = /^\s*/.exec(line.text)![0];
  const after = sel.head + 1;
  view.dispatch({
    changes: { from: after, insert: `\n${indent}  \n${indent}\\end{${m[1]}}` },
    selection: { anchor: after + 1 + indent.length + 2 },
    scrollIntoView: true,
    userEvent: 'input.type',
  });
  return true;
}

/**
 * closeBeginBrace for a `}` that arrives as typed text instead of through the
 * key binding: CodeMirror matches no `}` binding when the character needs
 * Option (macOS German and similar layouts), and closeBrackets' own input
 * handler would only step over its brace, leaving the environment unclosed.
 */
export const closeBeginBraceInput = Prec.high(EditorView.inputHandler.of((view, from, to, text) =>
  text === '}' && from === to && view.state.selection.main.head === from && closeBeginBrace(view)));

/** Environments whose body TeX reads as written: a `\begin` or `%` inside is text. */
const RAW_ENV = /^(?:verbatim|Verbatim|BVerbatim|LVerbatim|lstlisting|minted|comment|filecontents)\*?$/;

const TOKEN = /\\(begin|end)[ \t]*\{([^{}\n]*)\}|\\verb\*?([^a-zA-Z*\s])|\\[\s\S]|%/g;

export interface OpenEnv { name: string; from: number }

/**
 * The environments still open at the end of `text`, innermost first, and
 * whether the end lies in a comment or a \verb argument. `\begin` and `\end`
 * in comments, \verb and verbatim-like bodies do not count; an `\end` with
 * no matching `\begin` is ignored, one that skips inner environments closes
 * them too.
 */
export function openEnvironments(text: string): { open: OpenEnv[]; inComment: boolean } {
  const stack: OpenEnv[] = [];
  TOKEN.lastIndex = 0;
  for (let m; (m = TOKEN.exec(text));) {
    if (m[0] === '%' || m[3]) {
      const stop = m[3] ? text.indexOf(m[3], TOKEN.lastIndex) : -1;
      const eol = text.indexOf('\n', TOKEN.lastIndex);
      const to = stop >= 0 && (eol < 0 || stop < eol) ? stop + 1 : eol;
      if (to < 0) return { open: stack.reverse(), inComment: true };
      TOKEN.lastIndex = to;
      continue;
    }
    if (!m[1]) continue;
    const name = m[2].trim();
    if (m[1] === 'begin') {
      stack.push({ name, from: m.index });
      if (RAW_ENV.test(name)) {
        const end = text.indexOf(`\\end{${name}}`, TOKEN.lastIndex);
        if (end < 0) break;
        stack.pop();
        TOKEN.lastIndex = end + `\\end{${name}}`.length;
      }
    } else {
      let i = stack.length - 1;
      while (i >= 0 && stack[i].name !== name) i--;
      if (i >= 0) stack.length = i;
    }
  }
  return { open: stack.reverse(), inComment: false };
}

/** `\end` or `\end{…` up to the caret. */
const END_TYPED = /\\end(?:[ \t]*\{([^{}\n]*))?$/;

/**
 * `\end` offers the environments open at the caret, innermost first, ahead
 * of every other completion: filter:false keeps this order, which fuzzy
 * scores would undo (the package's bare `\end` is an exact match).
 */
export const endCompletionSource: CompletionSource = (ctx) => {
  const line = ctx.state.doc.lineAt(ctx.pos);
  const m = END_TYPED.exec(ctx.state.sliceDoc(Math.max(line.from, ctx.pos - 200), ctx.pos));
  if (!m) return null;
  const from = ctx.pos - m[0].length;
  let slashes = 0;
  while (from - slashes - 1 >= 0 && ctx.state.sliceDoc(from - slashes - 1, from - slashes) === '\\') slashes++;
  if (slashes % 2) return null;
  const { open, inComment } = openEnvironments(ctx.state.sliceDoc(0, from));
  if (inComment) return null;
  const typed = (m[1] ?? '').trimStart();
  const seen = new Set<string>();
  const options: Completion[] = [];
  for (const env of open) {
    if (seen.has(env.name) || !env.name.startsWith(typed)) continue;
    seen.add(env.name);
    options.push({
      label: `\\end{${env.name}}`,
      type: 'keyword',
      detail: `opened on line ${ctx.state.doc.lineAt(env.from).number}`,
      apply: applyEnd,
    });
  }
  return options.length ? { from, options, filter: false } : null;
};

function applyEnd(view: EditorView, completion: Completion, from: number, to: number): void {
  const end = view.state.sliceDoc(to, to + 1) === '}' ? to + 1 : to;
  view.dispatch({
    changes: { from, to: end, insert: completion.label },
    selection: { anchor: from + completion.label.length },
    annotations: pickedCompletion.of(completion),
    userEvent: 'input.complete',
  });
}
