import { describe, it, expect } from 'vitest';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { steadyDispatch } from '../steadyScroll';

/** The order in which updates and layout reads reach the view. */
function run(...specs: TransactionSpec[]): string[] {
  const calls: string[] = [];
  let state = EditorState.create({ doc: 'text' });
  const view = { update: (trs: { docChanged: boolean }[]) => calls.push(trs[0].docChanged ? 'edit' : 'mark'), elementAtHeight: () => calls.push('measure') } as unknown as EditorView;
  const dispatch = steadyDispatch();
  for (const spec of specs) { const tr = state.update(spec); state = tr.state; dispatch([tr], view); }
  return calls;
}
const edit = { changes: { from: 0, insert: 'x' } };

describe('steadyDispatch', () => {
  it('measures between somebody else’s edit and whatever follows it', () => {
    expect(run(edit, {}, {})).toEqual(['edit', 'measure', 'mark', 'mark']);
    expect(run(edit, edit, {})).toEqual(['edit', 'measure', 'edit', 'measure', 'mark']);
  });
  it('costs one’s own typing nothing', () => {
    expect(run({ ...edit, userEvent: 'input.type' }, {})).toEqual(['edit', 'mark']);
  });
});
