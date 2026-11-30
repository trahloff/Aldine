import { useLayoutEffect, useRef } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { safeLinkUrl } from '../util/pdfLinks';

export type PdfOutlineItem = NonNullable<Awaited<ReturnType<PDFDocumentProxy['getOutline']>>>[number];

type Props = {
  items: PdfOutlineItem[];
  onNavigate(dest: NonNullable<PdfOutlineItem['dest']>): void;
  onOpenLink(): void;
  onClose(): void;
};

function Entries({ items, onNavigate, onOpenLink }: Omit<Props, 'onClose'>) {
  return (
    <ol className="pdf-outline__list">
      {items.map((item, index) => {
        const title = item.title.trim() || 'Untitled bookmark';
        const dest = item.dest;
        const url = safeLinkUrl(item.url);
        const children = item.items ?? [];
        return (
          <li className="pdf-outline__row" key={`${index}-${title}`}>
            {dest != null ? (
              <button
                type="button"
                className="pdf-outline__entry"
                title={title}
                aria-label={`Go to ${title}`}
                data-testid="pdf-outline-item"
                onClick={() => onNavigate(dest)}
              >
                {title}
              </button>
            ) : url ? (
              <a
                className="pdf-outline__entry"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onOpenLink}
                title={title}
                data-testid="pdf-outline-item"
              >
                {title}
              </a>
            ) : (
              <span className="pdf-outline__entry pdf-outline__entry--label" title={title}>
                {title}
              </span>
            )}
            {children.length > 0 && <Entries items={children} onNavigate={onNavigate} onOpenLink={onOpenLink} />}
          </li>
        );
      })}
    </ol>
  );
}

export default function PdfOutline({ onClose, ...entries }: Props) {
  const panel = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    (panel.current?.querySelector<HTMLElement>('button.pdf-outline__entry, a.pdf-outline__entry') ?? close.current)?.focus();
  }, []);

  return (
    <aside
      ref={panel}
      id="pdf-outline"
      className="pdf-outline"
      aria-label="PDF bookmarks"
      data-testid="pdf-outline"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="pdf-outline__header">
        <span className="pdf-outline__title">PDF bookmarks</span>
        <button
          ref={close}
          type="button"
          className="pdf-outline__close"
          aria-label="Close PDF bookmarks"
          title="Close PDF bookmarks"
          data-testid="pdf-outline-close"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <nav className="pdf-outline__tree" aria-label="Bookmark navigation">
        <Entries {...entries} />
      </nav>
    </aside>
  );
}
