# Live pages

With live pages on, the page you are writing on changes while you type, also
in a thesis or book of several hundred pages. The usual typeset still runs
behind it as before and makes the PDF you download.

It is experimental and off. Switch it on for your browser in the command
palette: **Enable experimental live pages**.

## What you see

- The changed page, typically within a tenth of a second, with XeLaTeX and
  LuaLaTeX within a fifth. The first keystroke at a new place takes a little
  longer.
- A wait when you change something near the beginning and then type near the
  end straight away: the pages in between are typeset first. That takes up to
  as long as a typeset of the document. The PDF header says "typesetting…"
  until the page is there.
- The rest of the document as soon as you stop typing for a moment.
- While a command is half typed, the last good page stays for 0.7 seconds
  before the broken one is shown.

A live page is one pass of LaTeX over your text with the references of the
last full typeset. A new `\label`, citation or heading therefore gets its
number, and its line in the contents, with the next full typeset. Links on a
live page work again after that typeset too.

It works with pdfLaTeX, LuaLaTeX and XeLaTeX.

## How it works

The compiler runs the ordinary engine with a small layer
(`apps/compiler/live.c`) loaded into it. While the engine works through the
document the layer leaves sleeping copies of it behind. An edit wakes the
last copy that has not read the changed line yet; that copy typesets on from
there with the new text. When the page is done, its bytes are taken out of
the unfinished PDF and sent to the browser as a PDF of one page. XeTeX writes
no PDF itself: there a sleeping copy of xdvipdfmx makes one of each page
(`apps/compiler/livexdv.js`).

Code that `minted` colours is coloured by a program TeX starts, and starting
it takes a quarter of a second. On live pages it stays loaded beside the engine
(`apps/compiler/liveminted.py`), so a listing you type in keeps its colours and
its page takes about 0.03 to 0.05 seconds longer than one of text. The engine
starts it, so it is confined as the engine is, and it ends with the session.

A session works in a temporary folder of its own. It reads the project and
the files of the last full typeset, and writes to neither. It runs under the
same confinement as every typeset ([SANDBOX.md](SANDBOX.md)), and may write
even less: not the project. What it wrote is read by a helper process for
that document alone (`apps/compiler/livedoc.js`), so a document whose PDF is
too large or made to do harm ends its own live pages and no typeset waits.

A document goes back to normal typesetting, with the reason shown, when a
pass takes longer than three minutes, when it needs more than twice its share
of memory, or when it writes more than 64 MB of reference files. A page of
more than 15 MB appears with the full typeset.

## On your server

Each live document takes a sleeping process per copy, up to about 55 with its helper,
and up to about 350 MB plus 80 MB for the helper. That fits the limits in
`docker-compose.yml` next to the normal typesets. LuaLaTeX needs three times
that, about 1.1 GB for a document of 160 pages, so such a document counts as
two of `LIVE_SESSIONS`. When memory runs out, the kernel ends live pages first.

| Variable | Default | Compiler container |
|---|---|---|
| `LIVE_PAGES` | `on` | `off`: nobody can switch live pages on |
| `LIVE_SESSIONS` | `2` | Documents live at the same time. With one more, the one that has gone longest without an edit goes back to normal typesetting |
| `LIVE_COPIES` | `40` | Sleeping copies per document. More makes the first keystroke at a new place faster |
| `LIVE_MEMORY_MB` | `350` | Memory the copies of one document may hold; above it there are fewer copies. LuaLaTeX gets three times as much |

A document with `minted` takes one process and about 25 MB more.

Give the container more memory and processes (`mem_limit`, `pids_limit`)
before you raise them: 1 GB and 64 processes for every two further documents.

`GET /health` on the compiler says under `live` whether live pages are
available, and if not, why.
