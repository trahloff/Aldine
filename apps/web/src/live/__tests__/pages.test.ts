import { describe, expect, it } from 'vitest';
import { LiveBook, parseFrame } from '../pages';
import { pagesInView } from '../../util/pdfPages';

const page = (page: number, rev: number) => ({ page, rev });

describe('LiveBook', () => {
  it('shows a page only over a PDF that lacks its revision', () => {
    const book = new LiveBook<{ page: number; rev: number }>();
    book.put(page(3, 7));
    expect(book.at(3, 6)?.rev).toBe(7);
    expect(book.at(3, 7)).toBeNull();
    expect(book.at(2, 0)).toBeNull();
  });

  it('gives back the page that is not needed any more, also when it is the late one', () => {
    const book = new LiveBook<{ page: number; rev: number }>();
    const [five, seven, six] = [page(1, 5), page(1, 7), page(1, 6)];
    expect(book.put(five)).toBeNull();
    expect(book.put(seven)).toBe(five);
    expect(book.put(six)).toBe(six);
    expect(book.at(1, 0)).toBe(seven);
  });

  it('counts pages past the end once none is missing before them', () => {
    const book = new LiveBook<{ page: number; rev: number }>();
    book.put(page(12, 4));
    expect(book.count(10, 3)).toBe(10);
    book.put(page(11, 4));
    expect(book.count(10, 3)).toBe(12);
    expect(book.count(10, 4)).toBe(10);
  });

  it('takes pages off the end and puts them back', () => {
    const book = new LiveBook<{ page: number; rev: number }>();
    book.put(page(11, 4));
    book.settle({ rev: 5, pages: 9 });
    expect(book.count(10, 3)).toBe(9);
    book.settle({ rev: 6, pages: 11 });
    expect(book.count(10, 3)).toBe(11);
    book.settle({ rev: 4, pages: 2 });
    expect(book.count(10, 3)).toBe(11);
    // some of the new pages have not been sent
    book.settle({ rev: 6, pages: 14 });
    expect(book.count(10, 3)).toBe(14);
    // the next typeset holds all of it
    expect(book.count(12, 6)).toBe(12);
  });

  it('counts a page newer than the last count', () => {
    const book = new LiveBook<{ page: number; rev: number }>();
    book.settle({ rev: 5, pages: 10 });
    book.put(page(11, 6));
    expect(book.count(10, 3)).toBe(11);
  });

  it('drops what a typeset holds, and keeps newer pages', () => {
    const book = new LiveBook<{ page: number; rev: number }>();
    const [a, b] = [page(1, 4), page(2, 6)];
    book.put(a); book.put(b);
    expect(book.drop(5)).toEqual([a]);
    expect(book.at(2, 5)).toBe(b);
  });

  it('follows a server that counts from the start again', () => {
    const book = new LiveBook<{ page: number; rev: number }>();
    book.put(page(1, 900));
    book.clamp(3);
    expect(book.put(page(1, 4))?.rev).toBe(3);
  });
});

it('reads a frame', () => {
  const head = new TextEncoder().encode(JSON.stringify({ type: 'page', rev: 3, page: 2, errors: 1, message: 'Ungültig' }));
  const data = new Uint8Array(4 + head.length + 3);
  new DataView(data.buffer).setUint32(0, head.length);
  data.set(head, 4);
  data.set([1, 2, 3], 4 + head.length);
  const f = parseFrame(data.buffer, 5);
  expect([f.rev, f.page, f.message, f.got, [...f.pdf]]).toEqual([3, 2, 'Ungültig', 5, [1, 2, 3]]);
});

describe('pagesInView', () => {
  const box = (i: number) => ({ top: i * 110, height: 100 });
  it('names the first and last page with a part on screen', () => {
    expect(pagesInView(10, box, 0, 100)).toEqual([1, 1]);
    expect(pagesInView(10, box, 50, 100)).toEqual([1, 2]);
    expect(pagesInView(10, box, 105, 300)).toEqual([2, 4]);
    expect(pagesInView(10, box, 5000, 100)).toBeNull();
    expect(pagesInView(0, box, 0, 100)).toBeNull();
  });
});
