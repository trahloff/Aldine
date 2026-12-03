import { useState } from 'react';

interface Props {
  /** Width of the pane it resizes, in px (its height for a horizontal divider). */
  value: number;
  min: number;
  max: number;
  /** 1 when the pane is on the divider's left (dragging right widens it),
   *  -1 when it is on the right; for a horizontal divider, above and below. */
  side: 1 | -1;
  /** 'horizontal': a divider between a pane and one under it (the Problems list). */
  orientation?: 'vertical' | 'horizontal';
  label: string;
  testId: string;
  className?: string;
  /** A new width, already clamped; `done` once a drag ends or a key moved it. */
  onResize(width: number, done: boolean): void;
  /** Double-click: the pane's default width. */
  onReset(): void;
  /** While held, the workspace keeps the resize cursor and its panes ignore the pointer. */
  onDragging?(dragging: boolean): void;
}

/** A divider between two panes: drag it, nudge it with the arrow keys
 *  (Shift for bigger steps), double-click it to reset. */
export default function Splitter({ value, min, max, side, orientation = 'vertical', label, testId, className, onResize, onReset, onDragging }: Props) {
  const across = orientation === 'horizontal';
  const [dragging, setDragging] = useState(false);
  const clamp = (w: number) => Math.min(Math.max(min, w), Math.max(min, max));
  return (
    <div
      className={`resizer${across ? ' resizer--h' : ''}${className ? ` ${className}` : ''}${dragging ? ' resizer--drag' : ''}`}
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={Math.max(min, max)}
      tabIndex={0}
      data-testid={testId}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const el = e.currentTarget;
        // Capture keeps the drag alive over the PDF canvas, the editor and
        // outside the window, and it works for a finger or a pen.
        el.setPointerCapture(e.pointerId);
        const startX = across ? e.clientY : e.clientX;
        const start = value;
        let last = value;
        setDragging(true);
        onDragging?.(true);
        const move = (ev: PointerEvent) => { last = clamp(start + side * ((across ? ev.clientY : ev.clientX) - startX)); onResize(last, false); };
        const up = () => {
          setDragging(false);
          onDragging?.(false);
          if (last !== start) onResize(last, true);
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
          el.removeEventListener('pointercancel', up);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 80 : 16;
        // The arrow moves the divider; which pane that widens depends on the side.
        const dir = e.key === (across ? 'ArrowDown' : 'ArrowRight') ? 1 : e.key === (across ? 'ArrowUp' : 'ArrowLeft') ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        onResize(clamp(value + side * dir * step), true);
      }}
    />
  );
}
