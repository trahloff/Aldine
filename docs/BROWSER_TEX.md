# TeX in the browser

With `ALDINE_TYPESET=browser` Aldine runs without its compiler container.
The app server hands each browser TeX Live compiled to WebAssembly, and
typesetting happens in the browser. A deployment is one image, and it needs
no 2.4 GB TeX Live pull.

The default (`ALDINE_TYPESET` unset) is unchanged: the compiler container
typesets.

## How it works

- **The engine** is [TeXlyre's BusyTeX build](https://github.com/TeXlyre/texlyre-busytex-build)
  (TeX Live 2026: pdfLaTeX, XeLaTeX, LuaLaTeX, BibTeX, Biber, makeindex,
  SyncTeX). It is licensed AGPL-3.0, like Aldine. The server fetches a
  pinned release on first start, checks each file's sha256, and serves the
  files from its own origin. Browsers keep them in their cache.
- **Every tab with TeX typesets its own PDF**, on every change: your edits,
  a co-author's and an agent's. The PDF is shown from memory, and SyncTeX
  runs in the tab. Error rows come from the compiler's own log parser, which
  the tab runs too.
- **Some runs are published to the server**: runs whose PDF is final (a
  full typeset, or a quick draft that left no references behind), from one
  tab per branch, at most every 10 seconds, and never twice for the same
  source. What reads the PDF on the server works as before: the
  project list's thumbnail and download, share links, the agent's
  `get_pdf_url`, and the PDF a reopened project shows first.
- **Phones don't download TeX.** They show the PDF that other people's
  browsers publish. "Typeset in this
  browser" in the command palette opts a device in, and "Stop typesetting
  in this browser" opts it out.
- **Packages beyond the profile are fetched on demand.** When TeX misses a
  file, the server looks it up in TeX Live's package database
  (`texlive.tlpdb`), downloads that package from a TeX Live mirror once,
  checks it against the database's sha512, and serves it from its cache.
- **An agent's or an API caller's typeset** (`compile` over MCP,
  `POST /api/projects/:id/compile`) is run by an open Aldine tab on the
  branch. With no tab open, the call fails with a message saying so.
- **Viewers typeset in their own browser** but cannot publish. The PDF
  everyone else sees always comes from someone who may edit.

## Run it

```bash
docker compose -f docker-compose.browser.yml up -d
```

The first start downloads the TeX build into the cache volume, about 270 MB
for the `recommended` profile with Biber. Typesetting reports "TeX for the
browser is still being prepared" until the download finishes. Each browser
then downloads its profile once from your server:

| `ALDINE_BROWSER_TEX_PROFILE` | Per browser | Covers |
|---|---|---|
| `basic` | ~125 MB | LaTeX base; everything else on demand |
| `recommended` (default) | ~235 MB | Most papers without fetching anything |
| `extra` | ~375 MB | Close to the compiler image's TeX Live |

### Without internet access

Bake the build into an image, so nothing is downloaded at start:

```bash
docker build -f deploy/browser-tex/Dockerfile \
  --build-arg BROWSER_TEX_PROFILE=recommended -t aldine-app:browser .
```

Use that image in `docker-compose.browser.yml`. The image carries the build's
license texts (TeXlyre's AGPL-3.0 and NOTICE) beside it. Then do one of these:

- Point `ALDINE_TEXLIVE_MIRROR` at a TeX Live 2026 tlnet inside your
  network, so on-demand packages still work.
- Set `ALDINE_TEXLIVE_ONDEMAND=0`. The profile is then everything browsers
  have, so choose `extra`.

### Another build or a mirror of it

The server knows the build only as files named in a manifest with their
sha256 (`apps/server/src/browsertex/manifest.ts`). To serve a newer release,
a mirror of it, or your own build, write a JSON file of the same shape and
set `ALDINE_BROWSER_TEX_MANIFEST` to it. The manifest's `version` must
change whenever a file does: browsers cache everything under it as
immutable.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ALDINE_TYPESET` | `server` | `browser` turns this mode on |
| `ALDINE_BROWSER_TEX_PROFILE` | `recommended` | `basic`, `recommended` or `extra` |
| `ALDINE_BROWSER_TEX_BIBER` | on | `0` leaves Biber out (saves ~32 MB per browser; biblatex then needs `backend=bibtex`) |
| `ALDINE_BROWSER_TEX_DIR` | — | A directory with the build already in it (`<dir>/<version>/<file>`), as baked by `deploy/browser-tex/Dockerfile` |
| `ALDINE_BROWSER_TEX_MANIFEST` | the pinned TeXlyre release | A JSON manifest naming another build |
| `ALDINE_TEXLIVE_ONDEMAND` | on | `0` turns on-demand packages off |
| `ALDINE_TEXLIVE_MIRROR` | `https://mirror.ctan.org/systems/texlive/tlnet` | The tlnet on-demand packages come from. It must be the build's TeX Live release, 2026; once TeX Live 2027 is out, use a historic archive's `2026/tlnet-final` |
| `ALDINE_TEXLIVE_CACHE_MAX_MB` | `4096` | Packages fetched on demand stop being added beyond this |
| `ALDINE_BROWSER_UPLOAD_MAX_BYTES` | 50 MB | Largest published run (PDF, SyncTeX, log), in bytes. Each upload is held in memory while it arrives, so raise it only as far as the server's memory allows: a thesis with a PDF beyond 50 MB still typesets in its tabs, but is not published until this is raised. A proxy in front needs `client_max_body_size` at least this |
| `ALDINE_BROWSER_GUEST_TYPESET` | `1` | `0` keeps TeX from guests on share links; they then see the PDFs the others publish |
| `ALDINE_BROWSER_TYPESET_MAX_BYTES` | 256 MB | Largest project a browser is given to typeset |
| `ALDINE_BROWSER_CLAIM_MS` | `20000` | How long an agent's or API caller's typeset waits for a tab to take it |
| `ALDINE_BROWSER_TYPESET_TIMEOUT_MS` | `300000` | How long a tab may take with a run it took for an assistant or an API caller |

With accounts on (`AUTH_ENABLED=1`), only signed-in people can download the
build and on-demand packages.

## What this mode trusts

With the compiler, the server makes every PDF itself. Here it does not, and
an operator should know what stands in for that.

- **A published PDF is what an editor's browser sent.** Anyone who may edit
  a project may publish its PDF, log and thumbnail, and the server cannot
  tell whether they were typeset from the project's files. Someone who may
  edit could already change the document; what this adds is a PDF that does
  not match the source, shown to viewers, share-link visitors, the project
  list and an assistant's `get_pdf_url`. Viewers, guests and access tokens
  cannot publish.
- **Guests are handed TeX.** Someone who came in through a share link that
  admits guests typesets in their own browser, for themselves only. That
  costs the server the download of the build and the packages their document
  asks for. `ALDINE_BROWSER_GUEST_TYPESET=0` keeps TeX from guests, who then
  see the PDFs the others publish, as with the compiler.
- **Check before submission cannot check the typeset PDF.** That check runs
  in the compiler, which this mode does not have.
- **On-demand packages are as trustworthy as the mirror.** A package is
  checked against the sha512 in the mirror's own package database, which
  guards against a broken download, not against a mirror that serves a
  changed database. TeX code from it runs in every browser that typesets.
  For a mirror you do not trust, set `ALDINE_TEXLIVE_MIRROR` to one you run,
  or set `ALDINE_TEXLIVE_ONDEMAND=0` and serve the `extra` profile. A mirror
  given as `https` is never followed to plain `http`.
- **The engine is pinned.** Each file of the build is checked against the
  sha256 in the manifest before it is served.
- **A typeset has no time limit.** A document that never finishes keeps a
  tab busy until its person presses Stop. The compiler stops a run after
  `COMPILE_TIMEOUT_MS`.

## What differs from the compiler

- **A run with an error shows no new PDF.** The build stops at the first
  error, as "Stop on first error" does with the compiler, and the previous
  PDF stays on screen. With the compiler, a document with errors still
  typesets to the end by default.
- **No shell escape.** `minted`, `\write18` and EPS conversion do not work.
  The compiler allows a restricted list.
- **Fonts are those in TeX Live.** XeLaTeX and LuaLaTeX cannot see fonts
  installed on the computer. Upload a font file into the project to use it.
- **Large documents meet the browser's memory.** The engine has a fixed
  512 MB heap.
- **The first typeset on a device waits for the download.** The PDF pane
  shows "Loading TeX… n%". Later visits load TeX from the browser's cache in
  a second or two.
- **Venue templates come from TeX Live's package list.** The gallery offers
  each allowlisted journal class that TeX Live 2026 carries (REVTeX,
  elsarticle, IEEEtran, acmart, amsart, llncs, MNRAS and others), with a
  generated starter document rather than the class's own sample. Publisher
  kits work as with the compiler. Template-repository previews are not
  rendered.
