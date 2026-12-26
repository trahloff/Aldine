/** Which pages of the typeset PDF a live page stands in for, and how many pages the document has now. */

/** A page as the server sends it: u32be length of the header, the header as JSON, the PDF. */
export interface LiveFrame {
  /** Every change of the text up to this revision is in it. */
  rev: number;
  /** 1-based. */
  page: number;
  /** TeX errors met on the way to it, and the first of them. */
  errors: number;
  message?: string;
  /** What the compiler's steps took. */
  ms?: Record<string, number>;
  /** When the app server passed it on, by its clock (epoch ms). */
  at?: number;
  /** From the server sending the edit to the compiler until the page was back. */
  waited?: number;
  pdf: Uint8Array;
  /** When it arrived here (performance.now()). */
  got: number;
}

export function parseFrame(data: ArrayBuffer, got: number): LiveFrame {
  const n = new DataView(data).getUint32(0);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))) as Omit<LiveFrame, 'pdf' | 'got'>;
  return { ...head, pdf: new Uint8Array(data, 4 + n), got };
}

export interface Settled { rev: number; pages: number }

/** The latest live page of each number. A page counts over a PDF only while
 *  its revision is past the one that PDF holds (`rev` below). */
export class LiveBook<P extends { rev: number; page: number }> {
  private pages = new Map<number, P>();
  private end: Settled | null = null;

  /** Takes a page in; returns the one that is not needed any more. */
  put(p: P): P | null {
    const old = this.pages.get(p.page) ?? null;
    if (old && old.rev > p.rev) return p;
    this.pages.set(p.page, p);
    return old;
  }

  at(page: number, rev: number): P | null {
    const p = this.pages.get(page);
    return p && p.rev > rev ? p : null;
  }

  remove(p: P): void {
    if (this.pages.get(p.page) === p) this.pages.delete(p.page);
  }

  settle(s: Settled): void {
    if (!this.end || s.rev >= this.end.rev) this.end = s;
  }

  /** The document's page count over a PDF of `base` pages. Until the typesetter
   *  has said how many there are, a page past the end counts once every page
   *  before it is there to be shown. */
  count(base: number, rev: number): number {
    if (!this.end || this.end.rev <= rev) {
      let n = base;
      while (this.at(n + 1, rev)) n++;
      return n;
    }
    let last = this.end.pages;
    // a page of a newer revision than the last count
    for (const p of this.pages.values()) if (p.rev > this.end.rev && p.page > last) last = p.page;
    return Math.max(1, last);
  }

  /** A typeset holds everything up to `rev`: the pages it replaces. */
  drop(rev: number): P[] {
    const gone = [...this.pages.values()].filter((p) => p.rev <= rev);
    for (const p of gone) this.pages.delete(p.page);
    return gone;
  }

  /** The server counts from the start again: what is held is at most of `rev`. */
  clamp(rev: number): void {
    for (const p of this.pages.values()) p.rev = Math.min(p.rev, rev);
    if (this.end) this.end = { ...this.end, rev: Math.min(this.end.rev, rev) };
  }

  clear(): P[] {
    const gone = [...this.pages.values()];
    this.pages.clear();
    this.end = null;
    return gone;
  }
}
