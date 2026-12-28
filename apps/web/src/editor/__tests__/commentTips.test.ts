import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state';
import { EditorView, showTooltip } from '@codemirror/view';
import { actionsOf, commentAtCaret, commentsAt, commentTips } from '../commentTips';
import { commentRangesField } from '../visual/suggestions';
import { arrival } from '../tabOut';
import { setComments, type CommentRange } from '../commentsEffect';

const text = 'Intro text. The method works. End.';
const method: CommentRange = { id: 'm', from: 12, to: 29, resolved: false, author: 'Ada', body: 'Say which method.' };
const works: CommentRange = { id: 'w', from: 23, to: 28, resolved: false, author: 'Bo', body: 'Works how?' };

function state(at: number) {
  const s = EditorState.create({ doc: text, selection: EditorSelection.cursor(at), extensions: [commentRangesField, commentTips(() => {}, () => {})] });
  return s.update({ effects: setComments.of([method, works]) }).state;
}
const tips = (s: EditorState) => s.facet(showTooltip).filter(Boolean);

describe('commentsAt', () => {
  it('lists the comments holding a position, innermost first, and none past their end', () => {
    expect(commentsAt([method, works], 24, text.length).map((r) => r.id)).toEqual(['w', 'm']);
    expect(commentsAt([method, works], 12, text.length).map((r) => r.id)).toEqual(['m']);
    expect(commentsAt([method, works], 29, text.length)).toEqual([]);
    expect(commentsAt([{ ...method, to: 99 }], 20, text.length), 'a range the doc does not have yet').toEqual([]);
  });

  it('an open suggestion also holds its end, where its new text is drawn; a resolved one does not', () => {
    const sugg: CommentRange = { ...works, suggestion: 'runs' };
    expect(commentsAt([sugg], 28, text.length).map((r) => r.id)).toEqual(['w']);
    expect(commentsAt([{ ...sugg, resolved: true }], 28, text.length)).toEqual([]);
  });
});

describe('a tracked change', () => {
  const gone: CommentRange = { id: 't', from: 0, to: 0, resolved: false, suggestion: 'All of it', tracked: { kind: 'delete' }, canAccept: true };

  it('in an emptied file is there while the file is empty', () => {
    expect(commentsAt([gone], 0, 0).map((r) => r.id)).toEqual(['t']);
    expect(commentsAt([gone], 0, 5)).toEqual([]);
    expect(commentsAt([{ ...gone, tracked: undefined }], 0, 0), 'no other comment is').toEqual([]);
  });

  it('has Keep and Undo on its card, and only Keep once its words changed', () => {
    const change: CommentRange = { ...method, suggestion: '', tracked: { kind: 'insert' }, canAccept: true, canDismiss: true };
    expect(actionsOf(change)).toEqual(['keep', 'undo']);
    expect(actionsOf({ ...change, changed: true })).toEqual(['keep']);
    expect(actionsOf({ ...change, canAccept: false }), 'for a reviewer').toEqual([]);
    expect(actionsOf({ ...change, resolved: true })).toEqual([]);
  });

  it('is no suggestion: that has Accept and Dismiss', () => {
    const sugg: CommentRange = { ...method, suggestion: 'It', canAccept: true, canDismiss: true };
    expect(actionsOf(sugg)).toEqual(['accept', 'resolve']);
    expect(actionsOf({ ...sugg, changed: true })).toEqual(['resolve']);
    expect(actionsOf({ ...sugg, canAccept: false }), 'the reviewer who made it').toEqual(['resolve']);
    expect(actionsOf(method)).toEqual([]);
  });
});

describe('the caret card', () => {
  it('opens while the caret is in commented text', () => {
    expect(tips(state(5))).toHaveLength(0);
    const s = state(14);
    expect(commentAtCaret(s)).toBe('m');
    expect(tips(s)).toHaveLength(1);
    expect(tips(s)[0]!.pos).toBe(12);
  });

  it('goes away while typing in the comment, and comes back once the caret leaves and returns', () => {
    let s = state(14);
    s = s.update({ changes: { from: 14, insert: 'x' }, selection: EditorSelection.cursor(15), userEvent: 'input.type' }).state;
    expect(tips(s), 'typing puts it away').toHaveLength(0);
    s = s.update({ selection: EditorSelection.cursor(16), userEvent: 'select' }).state;
    expect(tips(s), 'moving within the same comment keeps it away').toHaveLength(0);
    s = s.update({ selection: EditorSelection.cursor(2), userEvent: 'select' }).state;
    s = s.update({ selection: EditorSelection.cursor(16), userEvent: 'select' }).state;
    expect(tips(s), 'back after leaving').toHaveLength(1);
  });

  it('is no caret card for a selection, but a selection of the whole comment names it', () => {
    const s = state(5).update({ selection: EditorSelection.range(12, 29) }).state;
    expect(tips(s)).toHaveLength(0);
    expect(commentAtCaret(s)).toBe(null);
    expect(commentAtCaret(s, true)).toBe('m');
  });

  it('says who moved the caret, and offers a mark that was not taken again', () => {
    const calls: [string | null, boolean][] = [];
    let take = false;
    let s = EditorState.create({ doc: text, extensions: [commentRangesField, commentTips(() => {}, (id, byHand) => { calls.push([id, byHand]); return take; })] });
    const go = (spec: TransactionSpec) => {
      const tr = s.update(spec);
      s = tr.state;
      for (const listen of s.facet(EditorView.updateListener)) listen({ state: s, transactions: [tr] } as never);
    };
    // the page puts the caret back where it was, then the comments arrive
    go({ selection: EditorSelection.cursor(14) });
    go({ effects: setComments.of([method, works]) });
    expect(calls.splice(0)).toEqual([['m', false]]);
    take = true;
    go({ selection: EditorSelection.cursor(15), userEvent: 'select' });
    expect(calls.splice(0)).toEqual([['m', true]]);
    go({ selection: EditorSelection.cursor(16), userEvent: 'select.pointer' });
    expect(calls.splice(0)).toEqual([]);
    // going to a line or heading counts as well, the page showing a passage does not
    go({ selection: EditorSelection.cursor(24), annotations: arrival.of(true) });
    go({ selection: EditorSelection.range(12, 29), annotations: arrival.of(true) });
    expect(calls).toEqual([['w', true], ['m', false]]);
  });

  it('never changes the document', () => {
    const s = state(24);
    expect(s.doc.toString()).toBe(text);
  });
});
