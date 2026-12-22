import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { IconX } from './Icons';
import { tabParts, type TabParts } from '../util/tabLabels';

/**
 * The files open in this branch, one tab each: choosing one shows it, the ×
 * (or a middle click, or Delete on the focused tab) closes it. The strip is
 * the editor's header, with one file as with many, so opening a second never
 * moves the code. A tab names its folder in grey before the file; the open
 * tab's whole path is the `active-file`. Short of room, a name that begins
 * like another open one gives up that beginning and keeps what differs.
 *
 * The strip is one Tab stop: the arrows, Home and End move between tabs,
 * Enter or Space opens the focused one (opening a file loads it, so moving
 * through the strip does not).
 */
export default function FileTabs({ tabs, active, onSelect, onClose }: {
  tabs: readonly string[];
  active: string | null;
  onSelect(path: string): void;
  onClose(path: string): void;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const ids = useId();
  const [focused, setFocused] = useState<string | null>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  /** Where the keyboard goes once a tab closed under it. */
  const refocus = useRef<string | null>(null);

  const parts = tabParts(tabs);

  const tabEl = (path: string) => stripRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`) ?? null;
  const reveal = (path: string | null) => {
    const strip = stripRef.current;
    const el = path ? tabEl(path) : null;
    if (!strip || !el) return;
    // the strip's own scroll only: scrollIntoView would scroll the panes around it as well
    if (el.offsetLeft < strip.scrollLeft) strip.scrollLeft = el.offsetLeft;
    else if (el.offsetLeft + el.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = el.offsetLeft + el.offsetWidth - strip.clientWidth;
  };
  const measureEdges = () => {
    const s = stripRef.current;
    if (!s) return;
    const start = s.scrollLeft > 1;
    const end = s.scrollLeft + s.clientWidth < s.scrollWidth - 1;
    setEdges((e) => (e.start === start && e.end === end ? e : { start, end }));
  };

  // A newly open tab comes into view; a strip someone scrolled by hand stays put otherwise.
  useLayoutEffect(() => { reveal(active); measureEdges(); }, [active, tabs]);
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    let width = strip.clientWidth;
    // the row's other items (Saved, the typeset's state) come and go: only a narrower strip can hide the open tab
    const observer = new ResizeObserver(() => {
      if (strip.clientWidth < width) reveal(active);
      width = strip.clientWidth;
      measureEdges();
    });
    observer.observe(strip);
    return () => observer.disconnect();
  }, [active]);

  useEffect(() => {
    const next = refocus.current;
    if (!next) return;
    refocus.current = null;
    tabEl(next)?.querySelector<HTMLElement>('[role="tab"]')?.focus();
  }, [tabs]);

  const stop = focused && tabs.includes(focused) ? focused : active && tabs.includes(active) ? active : tabs[0] ?? null;
  const onKey = (e: KeyboardEvent, path: string) => {
    const i = tabs.indexOf(path);
    const to = e.key === 'ArrowRight' ? tabs[(i + 1) % tabs.length]
      : e.key === 'ArrowLeft' ? tabs[(i - 1 + tabs.length) % tabs.length]
        : e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length - 1] : null;
    if (to) {
      e.preventDefault();
      setFocused(to);
      reveal(to);
      tabEl(to)?.querySelector<HTMLElement>('[role="tab"]')?.focus();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      refocus.current = tabs[i + 1] ?? tabs[i - 1] ?? null;
      setFocused(refocus.current);
      onClose(path);
    }
  };

  return (
    <div
      className={`file-tabs${edges.start ? ' file-tabs--fade-start' : ''}${edges.end ? ' file-tabs--fade-end' : ''}`}
      data-testid="file-tabs"
      ref={stripRef}
      onScroll={measureEdges}
      // leaving the strip, the Tab stop goes back to the open file
      onBlur={(e) => { if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setFocused(null); }}
    >
      {/* a tablist may hold only tabs: it takes them by id, and the × buttons stay
          beside it. First, so a screen reader reads the tabs before them */}
      {tabs.length > 0 && <div role="tablist" aria-label="Open files" aria-owns={tabs.map((_, i) => `${ids}-${i}`).join(' ')} />}
      {tabs.map((path, i) => {
        const on = path === active;
        return (
          <div key={path} role="presentation" className={`file-tab${on ? ' file-tab--active' : ''}${tabs.length === 1 ? ' file-tab--sole' : ''}${parts.get(path)?.need === null ? ' file-tab--whole' : ''}`} style={{ '--tab-need': parts.get(path)?.need ?? 0 } as React.CSSProperties} data-testid="file-tab" data-path={path} data-active={on ? 'true' : 'false'}
            onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); onClose(path); } }}>
            <button
              type="button"
              role="tab"
              id={`${ids}-${i}`}
              aria-selected={on}
              aria-keyshortcuts="Delete"
              tabIndex={path === stop ? 0 : -1}
              className="file-tab__name"
              data-testid="file-tab-name"
              title={path}
              onClick={() => onSelect(path)}
              onFocus={() => setFocused(path)}
              onKeyDown={(e) => onKey(e, path)}
            >
              <TabLabel path={path} parts={parts.get(path)} testId={on ? 'active-file' : undefined} />
            </button>
            {/* the focused tab closes with Delete; the × is for the pointer */}
            <button type="button" tabIndex={-1} className="file-tab__close" aria-label={`Close ${path}`} data-tip="Close tab" data-testid="file-tab-close" onClick={() => onClose(path)}>
              <IconX />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** The folder, cut first when the tab is short of room, then the file name. */
export function TabLabel({ path, parts, testId }: { path: string; parts?: TabParts; testId?: string }) {
  const cut = path.lastIndexOf('/') + 1;
  const { dirCut, dirKept, dirRest, baseCut, baseKept } = parts ?? { dirCut: path.slice(0, cut), dirKept: '', dirRest: '', baseCut: '', baseKept: path.slice(cut) };
  return (
    <span className="file-tab__label" data-testid={testId}>
      {dirCut && <span className="file-tab__dir">{dirCut}</span>}
      {dirKept && <span className="file-tab__dir file-tab__dir--kept">{dirKept}</span>}
      {dirRest && <span className="file-tab__dir file-tab__dir--rest">{dirRest}</span>}
      {baseCut && <span className="file-tab__shared">{baseCut}</span>}
      <span className={`file-tab__base${dirKept || baseCut ? ' file-tab__base--kept' : ''}`}>{baseKept}</span>
    </span>
  );
}
