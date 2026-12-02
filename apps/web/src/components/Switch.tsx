import type { ReactNode } from 'react';

/**
 * An on/off setting that applies at once: a button with the switch role, so
 * assistive tech announces "on" or "off" rather than "pressed". A `<label
 * htmlFor={id}>` names it and toggles it on click, like a checkbox's label.
 * `size="s"` is the 26×16 switch of pane headers and menus; the default is
 * 32×18. `children` is visible text after the track (the PDF bar's "Auto",
 * Autopush's "On").
 */
export default function Switch({
  checked, onChange, id, disabled, size = 'm', label, labelledBy, describedBy, testId, className, tip, children,
}: {
  checked: boolean;
  onChange(next: boolean): void;
  id?: string;
  disabled?: boolean;
  size?: 's' | 'm';
  /** The accessible name when no `<label htmlFor>` and no visible text names it. */
  label?: string;
  /** The id of visible text that names it (the visible name, so speech input finds it). */
  labelledBy?: string;
  describedBy?: string;
  testId?: string;
  className?: string;
  /** A tooltip (Tooltip.tsx) for a switch whose label is not on screen. */
  tip?: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      disabled={disabled}
      className={`switch switch--${size}${checked ? ' switch--on' : ''}${className ? ` ${className}` : ''}`}
      onClick={() => onChange(!checked)}
      data-tip={tip}
      data-testid={testId}
    >
      <span className="switch__track" aria-hidden="true"><span className="switch__knob" /></span>
      {/* named otherwise, the text beside the track is decoration (a state word, a short form) */}
      {children !== undefined && <span className="switch__text" aria-hidden={label || labelledBy ? true : undefined}>{children}</span>}
    </button>
  );
}
