import { describe, it, expect, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import * as Y from 'yjs';
import { yCollab } from 'y-codemirror.next';
import { keepOneDescription } from '../../access/joined';
import { textChanges } from '../docCache';
import { readOnlyDoc, toShared } from '../readOnly';
import { undoKeymap } from '../undo';

describe('readOnlyDoc', () => {
  it('refuses every change made here, typed or programmatic', () => {
    const ydoc = new Y.Doc();
    const state = EditorState.create({ doc: 'Hello', extensions: readOnlyDoc(ydoc) });
    expect(state.readOnly).toBe(true);
    const typed = state.update({ changes: { from: 5, insert: ' world' }, userEvent: 'input.type' }).state;
    expect(typed.doc.toString()).toBe('Hello');
    const inserted = state.update(state.replaceSelection('\\begin{figure}')).state;
    expect(inserted.doc.toString()).toBe('Hello');
  });

  it('lets through what the collab binding applies for a remote update', () => {
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText('content');
    let state = EditorState.create({ doc: '', extensions: readOnlyDoc(ydoc) });
    // what y-codemirror does: mirror a Yjs change into the editor from its observer
    ytext.observe((e) => {
      let pos = 0;
      for (const d of e.delta) {
        if (typeof d.insert === 'string') { state = state.update({ changes: { from: pos, insert: d.insert } }).state; pos += d.insert.length; }
        else if (d.retain) pos += d.retain;
      }
    });
    const server = new Y.Doc();
    server.getText('content').insert(0, 'From the server');
    Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(server));
    expect(state.doc.toString()).toBe('From the server');

    // the gate closes again with the transaction
    expect(state.update({ changes: { from: 0, insert: 'x' } }).state.doc.toString()).toBe('From the server');
    // and a transaction of this client's own never opens it
    ytext.insert(0, 'Local ');
    expect(state.doc.toString()).toBe('From the server');
  });

  it('listens on a doc once, however many editors it is opened in', () => {
    const ydoc = new Y.Doc();
    const on = vi.spyOn(ydoc, 'on');
    readOnlyDoc(ydoc);
    const again = readOnlyDoc(ydoc);
    expect(on).toHaveBeenCalledTimes(2); // beforeObserverCalls and afterTransaction
    let state = EditorState.create({ doc: '', extensions: again });
    ydoc.getText('content').observe((e) => {
      const insert = e.delta.find((d) => typeof d.insert === 'string')?.insert as string | undefined;
      if (insert) state = state.update({ changes: { from: 0, insert } }).state;
    });
    const server = new Y.Doc();
    server.getText('content').insert(0, 'Shared');
    Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(server));
    expect(state.doc.toString()).toBe('Shared');
  });
  it('shows a description that is taken out of the shared text', () => {
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText('content');
    keepOneDescription(ytext, () => true);
    let state = EditorState.create({ extensions: readOnlyDoc(ydoc) });
    ytext.observe((e) => { state = state.update({ changes: textChanges(e.delta, ytext.length) }).state; });
    const server = new Y.Doc();
    server.getText('content').insert(0, '\\includegraphics[alt={a}][alt={b}]{x}');
    Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(server));
    expect([ytext.toString(), state.doc.toString()]).toEqual(Array(2).fill('\\includegraphics[alt={b}]{x}'));
  });
});

describe('undo and redo', () => {
  const doc = () => {
    const ytext = new Y.Doc().getText('content');
    const undoManager = new Y.UndoManager(ytext);
    ytext.insert(0, 'Typed');
    const press = (key: string, readOnly: boolean) => {
      const state = EditorState.create({ doc: ytext.toString(), extensions: [readOnly ? readOnlyDoc(ytext.doc!) : [], yCollab(ytext, null, { undoManager })] });
      return undoKeymap.find((b) => b.key === key)!.run!({ state } as never);
    };
    return { ytext, press };
  };
  it('leave the shared text alone while the editor is read-only, and take the key', () => {
    const { ytext, press } = doc();
    expect(press('Mod-z', true)).toBe(true);
    expect(ytext.toString()).toBe('Typed');
    press('Mod-z', false);
    expect(ytext.toString()).toBe('');
    for (const key of ['Mod-y', 'Mod-Shift-z']) expect(press(key, true)).toBe(true);
    expect(ytext.toString()).toBe('');
    press('Mod-y', false);
    expect(ytext.toString()).toBe('Typed');
  });
});

describe('toShared', () => {
  const run = (shown: string, shared: string) => {
    const c = toShared(shown, shared);
    return c && EditorState.create({ doc: shown }).update({ changes: c }).state.doc.toString();
  };
  it('turns the shown text into the shared one, and nothing when they are the same', () => {
    for (const [a, b] of [['abc', 'aXc'], ['aa', 'aaa'], ['aaa', 'aa'], ['', 'x'], ['x', ''], ['one two', 'one zq two']]) expect(run(a, b)).toBe(b);
    expect(toShared('a\nb', 'a\r\nb')).toBeNull();
    expect(toShared('aba', 'abXa')).toEqual({ from: 2, to: 2, insert: 'X' });
  });
});
