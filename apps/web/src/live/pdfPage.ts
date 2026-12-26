import type { PageViewport, PDFDocumentLoadingTask, PDFPageProxy, PDFWorker } from 'pdfjs-dist';
import type { TextContent } from 'pdfjs-dist/types/src/display/api';
import { cMapUrl, pdfjs } from '../util/pdfjs';
import type { LiveFrame } from './pages';

/** A page of its own that stands in for one of the typeset PDF. */
export interface LivePage {
  rev: number;
  page: number;
  /** At scale 1; null until it was opened once. */
  view: PageViewport | null;
  open(): Promise<PDFPageProxy>;
  text(): Promise<TextContent>;
  /** Lets go of what pdf.js holds; `open` reads it again. */
  close(): void;
}

let worker: PDFWorker | null = null;
/** One worker for all live pages, apart from the typeset PDF's own, whose drawing would hold them up. Starting it takes longer than drawing a page. */
export const liveWorker = (): PDFWorker => (worker && !worker.destroyed ? worker : (worker = new pdfjs.PDFWorker()));

export function livePage(frame: LiveFrame): LivePage {
  let task: PDFDocumentLoadingTask | null = null;
  let opened: Promise<PDFPageProxy> | null = null;
  const self: LivePage = {
    rev: frame.rev,
    page: frame.page,
    view: null,
    open() {
      if (!opened) {
        // pdf.js takes the buffer away
        const mine = task = pdfjs.getDocument({ data: frame.pdf.slice(), worker: liveWorker(), cMapUrl, cMapPacked: true, isEvalSupported: false, disableFontFace: true });
        opened = mine.promise.then((pdf) => pdf.getPage(1)).then((page) => { self.view = page.getViewport({ scale: 1 }); return page; });
      }
      return opened;
    },
    text: () => self.open().then((page) => page.getTextContent()),
    close() {
      const mine = task;
      task = opened = null;
      void mine?.destroy().catch(() => { /* already gone */ });
    },
  };
  return self;
}
