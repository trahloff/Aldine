import { describe, it, expect } from 'vitest';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { closeBrackets, CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { closeBeginBraceInput, endCompletionSource, openEnvironments } from '../beginEnv';

/** Text typed as input events, as a `}` needing Option arrives: no key
 *  binding runs, only the input handlers, then the plain insertion. */
function typeText(doc: string, text: string, extensions = [closeBeginBraceInput, closeBrackets()]) {
  let state = EditorState.create({ doc, selection: { anchor: doc.length }, extensions });
  const view = { get state() { return state; }, dispatch(spec: TransactionSpec) { state = state.update(spec).state; } };
  for (const ch of text) {
    const { from, to } = state.selection.main;
    const handled = state.facet(EditorView.inputHandler).some((h) => h(view as unknown as EditorView, from, to, ch, () => state.update({})));
    if (!handled) view.dispatch(state.replaceSelection(ch));
  }
  return state;
}

describe('closing \\begin{…} with a } typed as text', () => {
  it('closes the environment once when the } needs Option', () => {
    const s = typeText('', '\\begin{itemize}');
    expect(s.doc.toString()).toBe('\\begin{itemize}\n  \n\\end{itemize}');
    expect(s.selection.main.head).toBe('\\begin{itemize}\n  '.length);
  });

  it('keeps the indentation of the line', () => {
    const s = typeText('  ', '\\begin{enumerate}');
    expect(s.doc.toString()).toBe('  \\begin{enumerate}\n    \n  \\end{enumerate}');
  });

  it('only steps over the brace anywhere else', () => {
    expect(typeText('', '\\textbf{x}').doc.toString()).toBe('\\textbf{x}');
  });

  it('left out, closeBrackets steps over the brace and the environment stays open', () => {
    expect(typeText('', '\\begin{itemize}', [closeBrackets()]).doc.toString()).toBe('\\begin{itemize}');
  });
});

describe('\\end offers the environment still open', () => {
  const names = (text: string) => openEnvironments(text).open.map((e) => e.name);

  it('lists open environments innermost first, closed ones left out', () => {
    expect(names('\\begin{document}\n\\begin{itemize}\n\\item a\n\\begin{enumerate}\\end{enumerate}\n')).toEqual(['itemize', 'document']);
    expect(names('\\begin{figure}\\begin{center}x\\end{figure}')).toEqual([]);
    expect(names('\\begin{a}\\end{b}')).toEqual(['a']);
    expect(names('\\begin {align*} x')).toEqual(['align*']);
  });

  it('ignores comments, \\verb and verbatim bodies', () => {
    expect(names('\\begin{itemize}\n% \\begin{table}\n% \\end{itemize}\n')).toEqual(['itemize']);
    expect(names('\\begin{a} 50\\% \\begin{b}')).toEqual(['b', 'a']);
    expect(names('\\begin{a}\\verb|\\begin{x}| \\verb+\\end{a}+')).toEqual(['a']);
    expect(names('\\begin{a}\n\\begin{verbatim}\n\\begin{x}\n\\end{a}\n\\end{verbatim}\n')).toEqual(['a']);
    expect(names('\\begin{a}\n\\begin{lstlisting}\n\\begin{x}\n')).toEqual(['lstlisting', 'a']);
    expect(openEnvironments('\\begin{a} % note \\end').inComment).toBe(true);
    expect(openEnvironments('\\begin{a} \\% \\end').inComment).toBe(false);
  });

  const at = (doc: string) => {
    const res = endCompletionSource(new CompletionContext(EditorState.create({ doc }), doc.length, false)) as CompletionResult | null;
    return res && { from: res.from, labels: res.options.map((o) => o.label), filter: res.filter, detail: res.options[0]?.detail };
  };

  it('answers \\end and \\end{ with the innermost first, unfiltered by score', () => {
    const doc = '\\begin{document}\n\\begin{itemize}\n\\item a\n';
    expect(at(`${doc}\\end`)).toEqual({ from: doc.length, labels: ['\\end{itemize}', '\\end{document}'], filter: false, detail: 'opened on line 2' });
    expect(at(`${doc}\\end{`)?.labels).toEqual(['\\end{itemize}', '\\end{document}']);
    expect(at(`${doc}\\end{do`)?.labels).toEqual(['\\end{document}']);
    expect(at(`${doc}\\end{x`)).toBeNull();
  });

  it('stays out of comments, line breaks and closed documents', () => {
    expect(at('\\begin{a}\n% \\end')).toBeNull();
    expect(at('\\begin{a}\nx \\\\end')).toBeNull();
    expect(at('\\begin{a}\\end{a}\n\\end')).toBeNull();
    expect(at('\\begin{a}\n\\ending')).toBeNull();
  });

  it('accepting replaces \\end{ and the brace closeBrackets added', () => {
    const doc = '\\begin{itemize}\n\\end{}';
    let state = EditorState.create({ doc });
    const view = { get state() { return state; }, dispatch(spec: TransactionSpec) { state = state.update(spec).state; } } as unknown as EditorView;
    const res = endCompletionSource(new CompletionContext(state, doc.length - 1, false)) as CompletionResult;
    const opt = res.options[0];
    (opt.apply as (v: EditorView, c: typeof opt, f: number, t: number) => void)(view, opt, res.from, doc.length - 1);
    expect(state.doc.toString()).toBe('\\begin{itemize}\n\\end{itemize}');
    expect(state.selection.main.head).toBe(state.doc.length);
  });
});
