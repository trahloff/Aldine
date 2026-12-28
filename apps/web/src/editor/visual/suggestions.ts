import { StateField, type Text } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { setComments, CommentRange } from '../commentsEffect';
import { trackedText } from '../../util/tracked';

/**
 * Inline tracked changes: an unresolved review comment carrying a suggestion
 * renders as the original text struck through plus the proposed replacement,
 * Word-style track changes over LaTeX. Accept and dismiss are on the
 * comment's card over the text (commentTips.ts), which shows with the caret
 * in the text or the pointer on it, and go through the same API as Review.
 * A tracked change is in the text already, so there only what it took out is
 * drawn, struck through, where it stood.
 */
class SuggestionWidget extends WidgetType {
  constructor(readonly id: string, readonly text: string, readonly gone = false) {
    super();
  }

  eq(other: SuggestionWidget): boolean {
    return other.id === this.id && other.text === this.text && other.gone === this.gone;
  }

  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-vis-suggest';
    el.setAttribute('data-testid', 'vis-suggest');
    const ins = document.createElement(this.gone ? 'del' : 'ins');
    ins.className = this.gone ? 'cm-vis-strike' : 'cm-vis-suggest__ins';
    ins.textContent = this.text;
    el.appendChild(ins);
    return el;
  }

  /** A click on the new text lands at its end, inside the suggestion, so its card opens. */
  ignoreEvent(): boolean {
    return false;
  }
}

const strike = Decoration.mark({ class: 'cm-vis-strike', tagName: 'del' });

/**
 * The review-comment ranges the pane last pushed, mapped through every edit
 * since. Lives outside the mode compartment (CodePane includes it in Source
 * mode too), so switching to Visual finds the suggestions already there.
 */
export const commentRangesField = StateField.define<CommentRange[]>({
  create: () => [],
  update(ranges, tr) {
    for (const e of tr.effects) if (e.is(setComments)) ranges = e.value;
    if (!tr.docChanged) return ranges;
    // Ranges can arrive before the Yjs doc has synced (doc still empty);
    // leave anything that doesn't fit the pre-change doc unmapped — build()
    // only renders ranges valid for the current doc, so they light up once
    // the content lands instead of crashing the changeset mapping.
    // Typing at either end stays outside, like the comment highlight's marks.
    const startLen = tr.startState.doc.length;
    return ranges.map((r) => {
      if (r.from > startLen || r.to > startLen) return r;
      const from = tr.changes.mapPos(r.from, 1);
      return { ...r, from, to: Math.max(from, tr.changes.mapPos(r.to, -1)) };
    });
  },
});

function build(ranges: CommentRange[], doc: Text): DecorationSet {
  const docLen = doc.length;
  const active = ranges
    .filter((r) => !r.resolved && !r.guess && !r.changed && r.suggestion != null && (r.from < r.to || (!!r.tracked && !docLen)) && r.to <= docLen)
    .sort((a, b) => a.from - b.from);
  const decos = [];
  for (const r of active) {
    if (r.tracked) {
      const { out, at } = trackedText(r.tracked.kind, doc.sliceString(r.from, r.to, '\n'), r.suggestion!);
      if (out) decos.push(Decoration.widget({ widget: new SuggestionWidget(r.id, out, true), side: -1 }).range(r.from + at));
      continue;
    }
    decos.push(strike.range(r.from, r.to));
    if (r.suggestion) decos.push(Decoration.widget({ widget: new SuggestionWidget(r.id, r.suggestion), side: 1 }).range(r.to));
  }
  return Decoration.set(decos, true);
}

export const suggestField = StateField.define<{ ranges: CommentRange[]; deco: DecorationSet }>({
  create(state) {
    const ranges = state.field(commentRangesField, false) ?? [];
    return { ranges, deco: build(ranges, state.doc) };
  },
  update(value, tr) {
    const ranges = tr.state.field(commentRangesField, false) ?? [];
    if (ranges === value.ranges) return value;
    return { ranges, deco: build(ranges, tr.state.doc) };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});
