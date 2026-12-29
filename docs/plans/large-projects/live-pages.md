# Live pages: the page changes while you type

**Status:** first stage done and in `main` since 27 December 2026 ([#631](https://github.com/trahloff/Aldine/issues/631)),
experimental and off by default. How it works and what it costs a server:
[LIVE_PAGES.md](../../LIVE_PAGES.md). Issue: [#634](https://github.com/trahloff/Aldine/issues/634), open points: [#635](https://github.com/trahloff/Aldine/issues/635).

## Goal

After an edit the changed page is on screen in under 0.1 s, also in documents
of 500 pages and more. The finished PDF stays what a full `latexmk` run makes.

## What was built

- `apps/compiler/live.c`: a small layer loaded into the unmodified pdfTeX,
  LuaTeX, XeTeX and xdvipdfmx. It leaves sleeping copies of the engine behind
  while it typesets; an edit wakes the last copy before the changed line.
- `apps/compiler/live.js`, `livedoc.js`: one helper process per document,
  outside the sandbox. `livepdf.js`, `livexdv.js` cut single pages.
- `apps/server/src/live.ts`: who may watch and who may start.
- `apps/web/src/live/`: draws the page over the typeset PDF.
- Tests: `apps/server/test/compiler-live.test.mjs` compares live pages with an
  ordinary pass; `apps/e2e/tests/130-live-pages.spec.ts` types in a browser.

## Measured

Key to visible page in Chromium, on one machine with four cores:

| Document | Live pages, median | Aldine 1.28.1 |
|---|---|---|
| Book, 727 pages | 0.08 s | 6.6 s |
| Thesis, 580 pages | 0.10 s | not measured |
| Thesis, 342 pages, heavy figures | 0.14 s | not measured |

On 40 arXiv papers and theses kept away from the people building it (26
pdfLaTeX, 9 XeLaTeX, 5 LuaLaTeX; 17 of 100 pages or more), 1,000 edits:

- All 2,918 live pages equal an ordinary pass, pixel for pixel, links aside.
- The finished PDF is byte-identical to a clean run in 31 of 40. In the other
  9, two clean runs differ from each other too.
- Without the browser's drawing (0.03 to 0.06 s more), a key takes 0.03 s in
  pdfLaTeX and 0.08 to 0.10 s in XeLaTeX and LuaLaTeX, half of them less. The
  first key at a new place takes 0.06 s and about 0.15 s.
- One document holds 140 to 370 MB; two long ones together peaked at about
  1 GB for the whole compiler container.

## Learned on the way

Worth knowing before changing this code:

- One edit at a time. When every key cancelled the page before it, fast typing
  showed no page at all. The next edit now waits until the page of the last
  one is out, with a limit.
- The caret tells where the next edit comes. A copy placed there before the
  first key saves most of its time.
- A position in a file is only known while the engine reads it line by line.
  Pictures are read with `getc` and seeks; treating them as text lost a JPEG.
- XeTeX writes no PDF. A sleeping xdvipdfmx makes each page; it needs a time
  limit of its own, or one heavy picture ends the session.
- `pdftotext` may list the words of two equal pages in another order. Compare
  pages as pixels and words as sets.
- An edit near the beginning makes everything after it outdated. A late edit
  right after an early one waits for the pages in between (up to 18 s in the
  heaviest paper). No way around this is known; the PDF header says
  "typesetting…".
- LuaTeX reads its font map at the first page, 60 ms, and did so again with
  every key on page 1. pdfTeX's was read before the first copy already.

- What the engine writes is in a folder per run, so a program TeX starts does
  not find it. For minted, `liveminted.py` puts the files where its program looks
  and gives them back; it also stays loaded, since a new start costs 0.26 to
  0.36 s per key. Most of what is left of a listing's time is Pygments building
  the rules of a language, so they are kept too.
- Without a cache minted only marks the place of a listing and colours all at
  the end of the pass, for the next one. A live page would show the mark until
  the next full typeset, so live pages ask it to colour at once: 25 ms for each
  listing, in the first pass only. minted also sets itself up in the first
  listing, after its text is read and so where no copy can sleep; done at the
  beginning of the document, a key there takes 0.08 s instead of 0.13 (pdfLaTeX).
- LuaTeX looks for a file with `__xstat64`, pdfTeX and XeTeX with `__xstat`.
- In a paper with ten listings, a key in a listing takes 0.05 to 0.06 s with
  pdfLaTeX, 0.11 to 0.12 s with XeLaTeX and 0.06 s with LuaLaTeX, without the
  browser's drawing. In LuaLaTeX a letter new to one of the fonts takes 0.17 s:
  the engine writes the font again, as it does for text.

## Not done

See [#635](https://github.com/trahloff/Aldine/issues/635). The same speed without a server belongs to [browser.md](browser.md).
