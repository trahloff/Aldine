import { afterEach, describe, it, expect, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import type { TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { ensureSyntaxTree, syntaxTreeAvailable } from '@codemirror/language';
import { latex } from 'codemirror-lang-latex';
import { catchUp } from '../catchUp';

const DOC = `\\begin{document}\n${'Some \\emph{text} here.\n\n'.repeat(3000)}\\end{document}\n`;

afterEach(() => { vi.restoreAllMocks(); });

/** A document open at its end, on a computer where the parser's time is up whenever it looks (`slow`). */
function opened() {
  let time = 0;
  let reads = 0;
  const computer = { slow: true };
  vi.spyOn(Date, 'now').mockImplementation(() => { reads++; return computer.slow ? (time += 1000) : time; });
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  let state = EditorState.create({ doc: DOC, selection: { anchor: DOC.length }, extensions: [latex()] });
  const view = Object.create(EditorView.prototype, {
    state: { get: () => state },
    viewport: { get: () => ({ from: DOC.length - 1000, to: state.doc.length }) },
    dispatch: { value: (spec: TransactionSpec) => { state = state.update(spec).state; } },
  }) as EditorView;
  return {
    computer,
    wait: (ms: number) => { now += ms; },
    /** The parser gets there without a key. */
    parse: () => { computer.slow = false; ensureSyntaxTree(state, state.doc.length, 1e6); computer.slow = true; },
    /** Whether the parser was given time. */
    press: () => { const before = reads; catchUp(view); return reads > before; },
    backspace: () => view.dispatch({ changes: { from: state.doc.length - 1, to: state.doc.length } }),
    parsed: () => syntaxTreeAvailable(state, state.doc.length),
  };
}

describe('the parser catching up before a delete key', () => {
  it('waits once, not at every press, when it is too far behind', () => {
    const doc = opened();
    expect(Array.from({ length: 25 }, () => { const waited = doc.press(); doc.backspace(); doc.wait(40); return waited; })).toEqual([true, ...Array(24).fill(false)]);
    expect(doc.parsed()).toBe(false);
    // later it is worth another try
    doc.wait(2000);
    expect([doc.press(), doc.press()]).toEqual([true, false]);
  });

  it('gets there at every press when it can, and again once the parser was there by itself', () => {
    const doc = opened();
    doc.press();
    doc.parse();
    expect(doc.parsed()).toBe(true);
    doc.press();
    doc.backspace();
    expect(doc.parsed()).toBe(false);
    doc.computer.slow = false;
    doc.press();
    expect(doc.parsed()).toBe(true);
  });
});
