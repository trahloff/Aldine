import { useEffect, useLayoutEffect, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import { tip } from './Tooltip';
import { IconChevronDown, IconChevronUp, IconX } from './Icons';
import { useMediaQuery } from '../util/useMediaQuery';
import { crowdsCount } from '../util/findFit';

/** A screen reader hears the count this long after it last changed (as in findPanel.ts). */
const ANNOUNCE_MS = 400;

/** The phone shell's query (Editor.tsx): Find is one 52px row with Done there. */
const PHONE = '(max-width: 640px)';

interface Props {
  query: string;
  onQuery(query: string): void;
  /** What the count says (pdfFind's findCount). */
  count: string;
  /** Whether there is a match to step to. */
  canStep: boolean;
  onStep(dir: 1 | -1): void;
  onClose(): void;
  inputRef: RefObject<HTMLInputElement | null>;
  barRef: RefObject<HTMLDivElement | null>;
  style?: CSSProperties;
}

/** Find in the PDF preview, over its top right corner: the editor's Find pill (findPanel.ts) without toggles or Replace. */
export default function PdfFindBar({ query, onQuery, count, canStep, onStep, onClose, inputRef, barRef, style }: Props) {
  const phone = useMediaQuery(PHONE);
  // the visible count is immediate and hidden from screen readers; the status they hear settles first
  const [said, setSaid] = useState(count);
  useEffect(() => {
    const t = window.setTimeout(() => setSaid(count), ANNOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [count]);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    setLong(phone && !!inputRef.current && crowdsCount(inputRef.current));
  }, [phone, query, inputRef]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Enter' && e.target === inputRef.current) {
      e.preventDefault();
      onStep(e.shiftKey ? -1 : 1);
    }
  };
  return (
    <div ref={barRef} className="find-pill pdf-find" role="search" aria-label="Find in the PDF" style={style} onKeyDown={onKeyDown} data-testid="pdf-find">
      <div className="find__row">
        <span className="find-pill__field">
          <span className={`find__box${long ? ' find__box--long' : ''}`}>
            <input
              ref={inputRef}
              className="input find-pill__input"
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              placeholder="Find in the PDF"
              aria-label="Find in the PDF"
              spellCheck={false}
              autoComplete="off"
              data-testid="pdf-find-input"
            />
          </span>
          <span className="find-pill__count" aria-hidden="true" data-testid="pdf-find-count">{count}</span>
          <span className="search__live" role="status" data-testid="pdf-find-status">{said}</span>
        </span>
        <button className="btn btn--ghost btn--small btn--icon" onClick={() => onStep(-1)} disabled={!canStep} {...tip('Previous match', { mod: false, shift: true, alt: false, key: 'Enter' })} aria-label="Previous match" data-testid="pdf-find-prev"><IconChevronUp /></button>
        <button className="btn btn--ghost btn--small btn--icon" onClick={() => onStep(1)} disabled={!canStep} {...tip('Next match', 'Enter')} aria-label="Next match" data-testid="pdf-find-next"><IconChevronDown /></button>
        {phone
          ? <button className="btn btn--ghost btn--small find-pill__close" onClick={onClose} aria-keyshortcuts="Escape" data-testid="pdf-find-close">Done</button>
          : <button className="btn btn--ghost btn--small btn--icon find-pill__close" onClick={onClose} {...tip('Close Find', 'Escape')} aria-label="Close Find" data-testid="pdf-find-close"><IconX /></button>}
      </div>
    </div>
  );
}
