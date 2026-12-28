import { ViewPlugin } from '@codemirror/view';
import type { EditorView } from '@codemirror/view';
import type { ChangeDesc } from '@codemirror/state';
import { atomicField } from './atomicField';
import { widgetPos } from './positions';
import { TableWidget, gridWidget, rowRange, tableDomAt } from './widgets/table';

/** The cell the person came to: its place in its row, and that row as it read then, following every edit since. */
interface FocusedCell { c: number; text: string; from: number; to: number }

/** What has focus in a grid, and where that is once the update at hand is drawn. */
interface Held {
  el: HTMLElement;
  wrap: HTMLElement;
  /** the table's start */
  at: number;
  /** null for a button or an open cell's field */
  cell: FocusedCell | null;
  selection: [number | null, number | null] | null;
  /** a redraw took the focus, and the cell is not to be found yet */
  lost?: boolean;
}

const nowhere = (el: Element | null) => !el || el === document.body;

function focusedCell(el: HTMLElement, wrap: HTMLElement, was: number): FocusedCell | null {
  const widget = gridWidget(wrap);
  const range = widget && el instanceof HTMLTableCellElement && rowRange(widget.model, Number(el.dataset.r));
  return range ? { c: (el as HTMLTableCellElement).cellIndex, text: widget.source.slice(...range), from: was + range[0], to: was + range[1] } : null;
}

function follow(cell: FocusedCell, changes: ChangeDesc): FocusedCell {
  const from = changes.mapPos(cell.from, 1);
  return { ...cell, from, to: Math.max(from, changes.mapPos(cell.to, -1)) };
}

/**
 * `held`'s counterpart in the grid that now stands for its table. The next
 * key replaces a focused cell's text, so a cell counts only while its row
 * reads as it did, like focusRow's: what someone else writes in it is theirs,
 * and a row still being typed above runs into it until its `\\`.
 */
function counterpart(wrap: HTMLElement, { el, at, cell }: Held): HTMLElement | null {
  if (!cell) return el.dataset.testid ? wrap.querySelector<HTMLElement>(`button[data-testid="${el.dataset.testid}"]`) : null;
  const widget = gridWidget(wrap);
  const r = widget?.model.rows.findIndex((_row, i) => {
    const range = rowRange(widget.model, i);
    return !!range && at + range[0] === cell.from && at + range[1] === cell.to && widget.source.slice(...range) === cell.text;
  }) ?? -1;
  return r < 0 ? null : (wrap.querySelectorAll('tr')[r]?.children[cell.c] as HTMLElement | undefined) ?? null;
}

/**
 * Keeps a table's grid, and the focus in it, through updates that are not
 * about it. CodeMirror draws a replaced range anew, equal widget or not, when
 * something comes or goes right at its start (a typeset's error mark, a letter
 * typed before it), and moves its DOM when a mark is drawn around it. Either
 * takes focus to the body, so the next key press is lost. A grid with the same
 * source therefore stays the same elements, which also keeps a button pressed
 * until its key or the pointer comes up; focus that is lost all the same goes
 * back within the update, before any key can arrive.
 */
export const gridKeeper = ViewPlugin.define((view: EditorView) => {
  let held: Held | null = null;
  /** What had the focus when the person last scrolled: it may be out of sight since, so a new grid does not get it back. */
  let scrolledFrom: Element | null = null;
  const pressed = () => { if (held?.lost) held = null; };
  const scrolled = () => { pressed(); scrolledFrom = document.activeElement; };
  const focused = () => { scrolledFrom = null; };
  const listeners = { pointerdown: pressed, keydown: pressed, wheel: scrolled, touchmove: scrolled, focusin: focused };
  for (const [type, fn] of Object.entries(listeners)) window.addEventListener(type, fn, { capture: true, passive: true });
  return {
    // runs before the DOM changes: the grids still stand where they did
    update(u) {
      const el = document.activeElement;
      const before = held;
      // looked for until the person presses or the focus is somewhere
      held = before?.lost && before.cell && nowhere(el) ? { ...before, at: u.changes.mapPos(before.at, 1), cell: follow(before.cell, u.changes) } : null;
      for (const wrap of view.contentDOM.getElementsByClassName('cm-vis-table') as HTMLCollectionOf<HTMLElement>) {
        const was = widgetPos(view, wrap);
        if (was == null) continue;
        const at = u.changes.mapPos(was, 1);
        u.state.field(atomicField).deco.between(at, at, (from, _to, d) => {
          if (from === at && d.spec.widget instanceof TableWidget) d.spec.widget.keep(wrap);
        });
        if (!(el instanceof HTMLElement) || !wrap.contains(el)) continue;
        const cell = before?.el === el ? before.cell : focusedCell(el, wrap, was);
        held = {
          el, wrap, at,
          cell: cell && follow(cell, u.changes),
          selection: el instanceof HTMLInputElement ? [el.selectionStart, el.selectionEnd] : null,
        };
      }
    },
    docViewUpdate() {
      if (!held || !nowhere(document.activeElement)) return;
      if (!held.el.isConnected || widgetPos(view, held.wrap) !== held.at) {
        // an open cell's field that is gone is taken over by the new grid (adopt)
        const wrap = held.selection || held.el === scrolledFrom ? null : tableDomAt(view, held.at);
        const el = wrap && counterpart(wrap, held);
        if (!el) { held.lost = held.el !== scrolledFrom; return; }
        held = { ...held, el, wrap, lost: false };
      }
      const from = scrolledFrom;
      held.el.focus({ preventScroll: true });
      scrolledFrom = from;
      if (held.selection && held.el instanceof HTMLInputElement) held.el.setSelectionRange(...held.selection);
    },
    destroy() {
      for (const [type, fn] of Object.entries(listeners)) window.removeEventListener(type, fn, { capture: true });
    },
  };
});
