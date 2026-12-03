import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

/**
 * The thumb of a `.seg` track: it is drawn by the track's ::before at the
 * active segment's offset and width (`--x`, `--w`), so segments may be as wide
 * as their labels and the thumb slides between them. `key` is whatever
 * changes when the selection or a label changes. Until it is measured the
 * active segment carries its own fill (`.seg:not([data-thumb])`), which is
 * also what a track without this hook shows.
 */
export function useSegThumb(ref: RefObject<HTMLElement | null>, key: unknown) {
  // the selection or a label changed
  useLayoutEffect(() => { if (ref.current) placeThumb(ref.current); }, [ref, key]);
  // the track changed size: a count arrived, a font loaded, a hidden pane came back
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => placeThumb(el));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
}

function placeThumb(el: HTMLElement) {
  const active = el.querySelector<HTMLElement>(':scope > .seg__btn--active');
  // not laid out (a hidden pane): measured again when it shows
  if (!active || active.offsetWidth === 0) { delete el.dataset.thumb; return; }
  el.style.setProperty('--x', `${active.offsetLeft}px`);
  el.style.setProperty('--w', `${active.offsetWidth}px`);
  // set in the same frame as the first position, so the thumb appears in place instead of sliding in from the left edge
  el.dataset.thumb = '';
}

export interface SegOption<T extends string> {
  value: T;
  label: ReactNode;
  /** The name when the label is an icon. */
  ariaLabel?: string;
  testId?: string;
  /** Extra props for the segment: a tooltip from `tip()`. */
  extra?: Record<string, string | undefined>;
}

/**
 * One segmented control. As radios (the default) it is one Tab stop: the
 * arrow keys, Home and End move the selection, which applies at once, since
 * every choice here is instant and can be taken back. `kind="tab"` gives the
 * same keys with tab semantics, for a choice that swaps the content below.
 */
export default function Segmented<T extends string>({
  value, options, onChange, label, labelledBy, kind = 'radio', className, testId, disabled,
}: {
  value: T | null;
  /** Typed by `value`, so a literal here is checked against it. */
  options: SegOption<NoInfer<T>>[];
  /** `keyboard`: the choice came from a key, so focus stays on the control. */
  onChange(next: NoInfer<T>, keyboard: boolean): void;
  label?: string;
  /** The id of visible text that names it, instead of `label`. */
  labelledBy?: string;
  kind?: 'radio' | 'tab';
  disabled?: boolean;
  className?: string;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useSegThumb(ref, `${value}|${options.map((o) => (typeof o.label === 'string' ? o.label : o.value)).join('|')}`);
  const current = options.findIndex((o) => o.value === value);
  const stop = current < 0 ? 0 : current;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = options.length;
    const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>(':scope > .seg__btn') ?? [])];
    const focused = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const at = focused >= 0 ? focused : options.findIndex((o) => o.value === value);
    const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown';
    const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp';
    // with nothing chosen, forward starts at the first segment and back at the last
    const next = forward ? (at < 0 ? 0 : (at + 1) % n)
      : back ? (at < 0 ? n - 1 : (at - 1 + n) % n)
        : e.key === 'Home' ? 0
          : e.key === 'End' ? n - 1
            : -1;
    if (disabled || next < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    onChange(options[next].value, true);
    buttons[next]?.focus();
  };

  return (
    <div
      ref={ref}
      className={`seg${className ? ` ${className}` : ''}`}
      role={kind === 'tab' ? 'tablist' : 'radiogroup'}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-disabled={disabled || undefined}
      onKeyDown={onKeyDown}
      data-testid={testId}
    >
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role={kind === 'tab' ? 'tab' : 'radio'}
            aria-checked={kind === 'tab' ? undefined : on}
            aria-selected={kind === 'tab' ? on : undefined}
            aria-label={o.ariaLabel}
            tabIndex={i === stop ? 0 : -1}
            disabled={disabled}
            className={`seg__btn${on ? ' seg__btn--active' : ''}`}
            onClick={(e) => onChange(o.value, e.detail === 0)}
            data-testid={o.testId}
            {...o.extra}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
