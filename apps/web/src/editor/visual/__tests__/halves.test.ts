import { describe, it, expect } from 'vitest';
import { Annotation, EditorSelection, EditorState } from '@codemirror/state';
import type { Extension, Transaction } from '@codemirror/state';
import { deleteGroupBackward, deleteGroupForward } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { ySyncFacet, type YSyncConfig } from 'y-codemirror.next';
import { latex } from 'codemirror-lang-latex';
import { atomicField } from '../atomicField';
import { composeSnapshot, structGuard, structInvariant, structProtect, structWhole } from '../guard';
import { halfGuard } from '../halves';
import { revealField } from '../reveal';
import { parsedState } from './parsedState';

const DOC = [
  '\\documentclass{article}',
  '\\begin{document}',
  '\\section{First}',
  'Plain \\emph{one two} three and \\textbf{fast \\emph{enough} now} end.',
  '\\begin{itemize}',
  '  \\item Aaa bbb.',
  '\\end{itemize}',
  '\\begin{itemize}',
  '  \\item Ccc ddd.',
  '\\end{itemize}',
  'Between.',
  '\\begin{enumerate}',
  '  \\item Eee.',
  '\\end{enumerate}',
  'Tail.',
  '\\end{document}',
  '',
].join('\n');

const conf = {} as YSyncConfig;
/** Marks a change as one from a collaborator. */
const fromPeer = Annotation.define<unknown>();

const openDoc = (doc: string, filters: Extension, ...ranges: Array<[number, number]>) => parsedState({
  doc,
  selection: EditorSelection.create(ranges.map(([a, h]) => EditorSelection.range(a, h))),
  extensions: [latex(), EditorState.allowMultipleSelections.of(true), ySyncFacet.of(conf), revealField, atomicField, composeSnapshot, filters, structProtect, structWhole, structInvariant, structGuard],
});

const open = (...ranges: Array<[number, number]>) => openDoc(DOC, halfGuard, ...ranges);

/** From the start of `a` to the end of `b`. */
const span = (a: string, b: string): [number, number] => { const from = DOC.indexOf(a); return [from, DOC.indexOf(b, from) + b.length]; };
const cutOut = ([from, to]: [number, number], insert = '') => DOC.slice(0, from) + insert + DOC.slice(to);

function edit(range: [number, number], insert: string, userEvent?: string, selection = range): string {
  const s = open(selection);
  return s.update({ changes: { from: range[0], to: range[1], insert }, ...(userEvent ? { userEvent } : {}) }).state.doc.toString();
}

const HALF_LIST = span('three', 'Aaa');

describe('an edit that would leave half of a list', () => {
  it('does not happen, whichever way it is made', () => {
    for (const range of [HALF_LIST, span('Ccc', 'Betw'), span('bbb', 'Eee')]) {
      for (const [insert, event] of [['', 'delete.selection'], ['', 'delete.cut'], ['x', 'input.type'], ['\n', 'input'], ['two words', 'input.paste']]) {
        expect(edit(range, insert, event), `${event} over ${DOC.slice(...range)}`).toBe(DOC);
        expect(edit(range, insert, event, [range[1], range[0]])).toBe(DOC);
      }
    }
  });
});

describe('every other edit is as it was', () => {
  it('a construct removed whole, or only text inside it', () => {
    for (const range of [span('Plain', 'three'), span('three', '\\end{itemize}'), span('ne tw', 'ne tw'), span('aa bb', 'aa bb'), span('Plain', '\\end{enumerate}')]) {
      expect(edit(range, '', 'delete.selection')).toBe(cutOut(range));
      expect(edit(range, 'x', 'input.type')).toBe(cutOut(range, 'x'));
    }
  });

  it('words and lines deleted from a caret, beside a style, a heading and a list', () => {
    const doc = '\\documentclass{article}\n\\begin{document}\n\\section{Two words}\nsee \\textbf{one two} and \\emph{it} or \\url{http://a.b} here.\n\\begin{itemize}\n  \\item Aaa.\n\\end{itemize}\nTail.\n\\end{document}\n';
    const run = (filters: Extension, at: number, command: (v: EditorView) => boolean) => {
      let s = openDoc(doc, filters, [at, at]);
      const seen: string[] = [];
      for (let i = 0; i < 5; i++) {
        const view = Object.create(EditorView.prototype, { state: { value: s }, dispatch: { value: (tr: Transaction) => { s = tr.state; } } }) as EditorView;
        command(view);
        seen.push(s.doc.toString());
      }
      return seen;
    };
    for (const command of [deleteGroupBackward, deleteGroupForward]) {
      for (let at = doc.indexOf('\\section'); at < doc.indexOf('Tail.'); at++) expect(run(halfGuard, at, command), `at ${at}`).toEqual(run([], at, command));
    }
    // some 2,000 edits: seconds on a busy machine
  }, 60_000);

  it('an edit that repairs a list without its partner', () => {
    const [begin, end] = ['\\begin{itemize}\n', '\\end{itemize}\n'];
    const body = (text: string) => `\\documentclass{article}\n\\begin{document}\n${text}plain end\n\\end{document}\n`;
    const list = `Intro text:\n${begin}  \\item One two.\n`;
    const docs = { 'no end': list, 'a begin above': `${begin}${list}${end}`, 'a begin below': `${list}${begin}${end}`, 'another end above': `\\end{enumerate}\n${list}` };
    for (const [name, text] of Object.entries(docs)) {
      const doc = body(text);
      const [from, to] = [doc.indexOf('text:'), doc.indexOf('wo.')];
      const got = openDoc(doc, halfGuard, [from, to]).update({ changes: { from, to }, userEvent: 'delete.selection' }).state.doc.toString();
      expect(got, name).toBe(doc.slice(0, from) + doc.slice(to));
    }
    // a second \\end: the first list pairs with it once its own is gone
    const doc = body(`${list}${end}Between.\n${end}`);
    const [from, to] = [doc.indexOf('two.'), doc.indexOf('tween')];
    expect(openDoc(doc, halfGuard, [from, to]).update({ changes: { from, to }, userEvent: 'delete.selection' }).state.doc.toString()).toBe(doc.slice(0, from) + doc.slice(to));
  });

  it('two lists joined; not a list with one of another kind', () => {
    const joined = span('\n\\end{itemize}', '\\begin{itemize}');
    expect(edit(joined, '', 'delete.selection')).toBe(cutOut(joined));
    const kinds: [number, number] = [DOC.indexOf('\n\\end{itemize}\nBetween'), DOC.indexOf('\\begin{enumerate}') + '\\begin{enumerate}'.length];
    expect(edit(kinds, '', 'delete.selection')).toBe(DOC);
  });

  it('text put over a selection that brings the other half with it', () => {
    const copy = DOC.slice(...HALF_LIST);
    expect(edit(HALF_LIST, copy, 'input.paste')).toBe(DOC);
    expect(edit(HALF_LIST, `new ${copy}`, 'input.paste')).toBe(cutOut(HALF_LIST, `new ${copy}`));
  });

  it('a style that shows as source because the selection ends in it', () => {
    for (const range of [span('two', 'three'), span('ough', 'now} e'), span('irst', 'Plain')]) expect(edit(range, '', 'delete.selection')).toBe(cutOut(range));
  });

  it('several selections, Replace, a completion, a composition, a command, a remote change, undo', () => {
    const s = open(HALF_LIST, span('Tail', 'Tail'));
    expect(s.update({ changes: { from: HALF_LIST[0], to: HALF_LIST[1] }, userEvent: 'delete.selection' }).state.doc.toString()).toBe(cutOut(HALF_LIST));
    for (const event of ['input.replace', 'input.type.compose', 'undo', 'redo', undefined]) expect(edit(HALF_LIST, '', event), event).toBe(cutOut(HALF_LIST));
    const caret: [number, number] = [HALF_LIST[1], HALF_LIST[1]];
    expect(edit(HALF_LIST, 'x', 'input.complete', caret)).toBe(cutOut(HALF_LIST, 'x'));
    const remote = open(HALF_LIST).update({ changes: { from: HALF_LIST[0], to: HALF_LIST[1] }, userEvent: 'delete', annotations: fromPeer.of(conf) });
    expect(remote.state.doc.toString()).toBe(cutOut(HALF_LIST));
  });

  it('text typed or pasted at a caret, a half of a construct too', () => {
    const at = DOC.indexOf('three');
    for (const text of ['x', '}', '\\emph{', '\\end{itemize}']) for (const event of ['input.type', 'input.paste']) expect(edit([at, at], text, event)).toBe(cutOut([at, at], text));
  });
});
