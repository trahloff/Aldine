import { describe, it, expect } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import type { StateCommand, Transaction } from '@codemirror/state';
import { deleteCharBackward, deleteGroupBackward, insertNewlineKeepIndent } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { latex } from 'codemirror-lang-latex';
import { atomicField } from '../atomicField';
import { backspaceHiddenLine, itemBackspace } from '../commands';
import { composeSnapshot, compositionRepair, edgeInput, preambleCaret, structGuard, structInvariant, structProtect, structStop, structWhole } from '../guard';
import { revealField, setPreambleOpen } from '../reveal';
import { parsedState } from './parsedState';

const BODY = 'First words here.\n\n\\section{Next}\nMore text.\n\\end{document}\n';
const DOCS: Record<string, string> = {
  plain: `\\documentclass{article}\n\\usepackage{x}\n\\begin{document}\n${BODY}`,
  'title fields': `\\documentclass{article}\n\\title{A Title}\n\\author{Ada}\n\\begin{document}\n\\maketitle\n${BODY}`,
  'comments and blank lines first': `% !TEX root\n\n% note\n\\documentclass{article}\n\n\\begin{document}\n${BODY}`,
  'a blank line below': `\\documentclass{article}\n\\begin{document}\n\n${BODY}`,
};

function open(doc: string, anchor: number, head = anchor, preambleOpen = true): EditorState {
  const s = parsedState({
    doc, selection: { anchor: Math.max(0, doc.indexOf('First')) },
    extensions: [latex(), EditorState.allowMultipleSelections.of(true), revealField, atomicField, composeSnapshot, structProtect, structWhole, structInvariant, preambleCaret, structStop, structGuard, edgeInput],
  });
  const t = s.update({ effects: setPreambleOpen.of(preambleOpen) }).state;
  return t.update({ selection: EditorSelection.single(anchor, head), userEvent: 'select.pointer' }).state;
}

/** One command, as a keymap runs it on a view. */
function press(s: EditorState, ...chain: unknown[]): EditorState {
  let next = s;
  const view = Object.create(EditorView.prototype, { state: { value: s }, dispatch: { value: (tr: Transaction) => { next = 'newDoc' in tr ? tr.state : s.update(tr).state; } } }) as EditorView;
  for (const cmd of chain as StateCommand[]) if (cmd(view)) break;
  return next;
}

const put = (insert: string, userEvent: string) => (s: EditorState) => s.update({ ...s.replaceSelection(insert), userEvent }).state;
const EDITS: Record<string, (s: EditorState) => EditorState> = {
  Backspace: (s) => press(s, deleteCharBackward),
  cut: put('', 'delete.cut'),
  type: put('x', 'input.type'),
  paste: put('some words', 'input.paste'),
  'paste of the lines it covers': (s) => put(s.sliceDoc(s.selection.main.from, s.selection.main.to), 'input.paste')(s),
  Enter: (s) => press(s, insertNewlineKeepIndent),
  command: (s) => s.update(s.replaceSelection('$z$')).state,
};

describe('a selection across the end of the open preamble', () => {
  for (const [name, doc] of Object.entries(DOCS)) {
    const end = doc.indexOf('\\begin{document}') + '\\begin{document}'.length;
    it(`is edited as over the folded one: ${name}`, () => {
      for (const to of [end + 1, doc.indexOf('First') + 3, doc.indexOf('More') + 2]) {
        for (const [key, edit] of Object.entries(EDITS)) {
          const folded = open(doc, to, 0, false);
          expect(folded.field(revealField).preambleOpen).toBe(false);
          const want = edit(folded);
          const got = edit(open(doc, to, 0));
          expect(got.doc.toString(), `${key} to ${to}`).toBe(want.doc.toString());
          expect(got.doc.toString()).toContain(doc.slice(0, end));
          expect(got.selection.main.head, key).toBe(want.selection.main.head);
        }
      }
    });

    it(`from the middle of the preamble keeps it too, either way: ${name}`, () => {
      const to = doc.indexOf('First') + 5;
      for (const from of [doc.indexOf('\\documentclass') + 5, doc.indexOf('\\begin{document}'), end]) {
        for (const [a, h] of [[from, to], [to, from]]) {
          for (const key of ['Backspace', 'cut', 'type', 'paste', 'Enter']) {
            const got = EDITS[key](open(doc, a, h)).doc.toString();
            expect(got.startsWith(`${doc.slice(0, end)}\n`), key).toBe(true);
            expect(got, key).not.toContain('First');
          }
        }
      }
    });

    it(`edits inside the open preamble, and of the whole document, are as they were: ${name}`, () => {
      const cls = doc.indexOf('\\documentclass');
      // (a hidden \\maketitle keeps the line break above it, whatever is selected)
      const lines = name === 'title fields' ? [] : [[doc.indexOf('\\begin{document}'), end + 1], [0, end + 1]];
      for (const [a, h] of [[cls, cls + 9], [0, end], ...lines, [0, doc.length]]) {
        expect(put('', 'delete.selection')(open(doc, a, h)).doc.toString()).toBe(doc.slice(0, a) + doc.slice(h));
        expect(put('x', 'input.type')(open(doc, a, h)).doc.toString()).toBe(`${doc.slice(0, a)}x${doc.slice(h)}`);
      }
      const s = open(doc, cls + 3);
      expect(press(s, deleteCharBackward).doc.toString()).toBe(doc.slice(0, cls + 2) + doc.slice(cls + 3));
      expect(open(doc, end + 1, 0).update({ changes: { from: 0, to: 4 }, userEvent: 'undo' }).state.doc.toString()).toBe(doc.slice(4));
      expect(open(doc, end + 1, 0).update({ changes: { from: cls + 1, to: cls + 9, insert: 'X' }, userEvent: 'input.replace' }).state.doc.toString()).toBe(`${doc.slice(0, cls + 1)}X${doc.slice(cls + 9)}`);
      // dropped into it from the body
      const word = doc.indexOf('First');
      expect(open(doc, word, word + 5).update({ changes: { from: cls, insert: '% note\n' }, userEvent: 'input.drop' }).state.doc.toString()).toBe(`${doc.slice(0, cls)}% note\n${doc.slice(cls)}`);
    });

    it(`a delete key repeated at the top of the body never reaches it: ${name}`, () => {
      for (const shown of [true, false]) {
        for (const key of [deleteGroupBackward, deleteCharBackward]) {
          let s = open(doc, doc.indexOf('First') + 5, undefined, shown);
          for (let i = 0; i < 12; i++) s = press(s, itemBackspace, backspaceHiddenLine, key);
          expect(s.doc.toString().startsWith(`${doc.slice(0, end)}\n`)).toBe(true);
          expect(s.doc.toString()).not.toContain('First');
          expect(s.selection.main.head).toBeGreaterThan(end);
          expect(s.field(revealField).preambleOpen).toBe(shown);
        }
      }
    });
  }

  it('a composition, and an edit Vim makes, get it back', () => {
    const doc = DOCS.plain;
    const s = open(doc, doc.indexOf('words'), 0);
    const t = s.update({ ...s.replaceSelection('é'), userEvent: 'input.type.compose' }).state;
    const got = t.update({ changes: compositionRepair(t), filter: false }).state.doc.toString();
    expect(got).toContain('\\documentclass{article}\n\\usepackage{x}\n\\begin{document}\n');
    expect(got).toContain('é');
  });

  it('a list at the top of the body: Backspace after its first bullet stays there', () => {
    const doc = '\\documentclass{article}\n\\begin{document}\n\\begin{itemize}\n  \\item One.\n\\end{itemize}\n\\end{document}\n';
    let s = open(doc, doc.indexOf('One'));
    for (let i = 0; i < 4; i++) s = press(s, itemBackspace, backspaceHiddenLine, deleteCharBackward);
    expect(s.doc.toString()).toBe(doc);
    expect(s.selection.main.head).toBe(doc.indexOf('One'));
  });

  it('text on the line of \\begin{document}: nothing is folded, and nothing changes', () => {
    const doc = '\\documentclass{article}\n\\begin{document} Text here.\n\\end{document}\n';
    expect(put('', 'delete.selection')(open(doc, doc.indexOf('here'), 5)).doc.toString()).toBe(doc.slice(0, 5) + doc.slice(doc.indexOf('here')));
  });
});
