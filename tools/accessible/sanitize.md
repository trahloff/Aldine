# Sanitizing the recording pdfTeX

How to build the accessible-PDF recording engine (`apps/compiler/access/pdftex/`
— `record.c`, `record.ch`) under AddressSanitizer + UndefinedBehaviorSanitizer
and exercise it, so a memory-safety fault in the recorder is caught before it
ships. `$WORK` and `$TL` stand for your own folders.

The recorder runs only for the **pdfLaTeX** accessible path. LuaLaTeX/XeLaTeX use
a separate marking path (`apps/compiler/access/lua/`, `lua/record.js`); this
recipe does **not** cover it (it is JS + luatex's own Lua/C).

## 1. Standalone harness (fast, no TeX install)

`record.c` is compiled directly with stubbed TeX globals and driven at hostile
states. Seconds to run; the first line of defence.

```sh
CC=gcc apps/compiler/access/pdftex/record-fuzz.sh
```

It fails on any SEGV/OOB. Cases live in `record-fuzz.c`: a deeply nested math
list (the `aldlist` recursion depth cap) and an out-parameter token whose input
level carries a hostile limit field (the `aldwalk` parameter-stack bound).

## 2. Full engine under ASan+UBSan (real levels, parameter bases, freed nodes)

The stubs cannot show the invariants of the live engine, so also build the whole
recording pdfTeX. Build like `apps/compiler/access/pdftex/build.sh` but add the
sanitizer flags to the TeX Live source configure:

```sh
SAN="-fsanitize=address,undefined -fno-omit-frame-pointer -g -O1 -fno-sanitize-recover=undefined"
$SRC/configure --disable-all-pkgs --enable-pdftex --disable-shared \
  --disable-native-texlive-build --without-x \
  CFLAGS="$SAN" CXXFLAGS="$SAN" LDFLAGS="-fsanitize=address,undefined"
# then build kpathsea, libs (zlib libpng xpdf), web2c, finally: make -C texk/web2c pdftex
```

Two build notes:
- xpdf's `SecurityHandler.o` keeps a `typeinfo for PDFCore` reference that the
  optimizer drops at the default `-O2` but keeps at `-O1`; provide it with a
  tiny stub (`class PDFCore { public: virtual ~PDFCore(); }; PDFCore::~PDFCore(){}`)
  on the final link. The code path never runs in pdfTeX.
- TeX Live's build tools (web2c, tangle) are instrumented too and leak a few
  bytes; run `make` with `ASAN_OPTIONS=detect_leaks=0` so they do not abort.

Run the engine against a normal TeX Live tree (e.g. copied out of the
`texlive/texlive:*-medium` image) by placing the built `pdftex` in that tree's
`bin/<arch>/` so kpathsea finds `texmf.cnf` and the `pdflatex.fmt`. Invoke as the
compiler does:

```sh
ALDINE_TAGS=out.tags pdftex -fmt=pdflatex -progname=pdflatex -interaction=batchmode main.tex
```

A complete record ends with a line that is exactly `Z`.

## 3. Corpus and fuzz

- **Corpus (once each):** `apps/server/test/fixtures/accessible/*/main.tex` and
  `tools/accessible/small/*/src/main.tex`. Typeset each in isolation; a run that
  writes a `Z`-terminated tags file exercised the recorder to completion.
- **Fuzz (>= the budget you want):** generate extreme-but-parseable LaTeX aimed at
  what the recorder walks — deep `^{}`/`\frac`/`\sqrt`/`\left`/matrix nesting
  (`aldmlist`/`aldlist`/`alditem`/`aldfield`), nested `\hbox`/`\vbox`
  (`aldusebox`), macros with `#1..#9` (`aldwalk`), `\href`/`\hyperref`
  (`aldship`) — plus byte-level mutation of the corpus seeds.

Classify by: AddressSanitizer error, or a UBSan `runtime error:` whose stack
names `record.c`/`record.h`. Only those two are recorder faults. Everything else
below is stock pdfTeX.

## 4. Seeing past the upstream alarms

Stock pdfTeX trips the sanitizers in its own font and PDF-image code, unrelated
to the recorder. Under `-fno-sanitize-recover` these abort and can stop a
document before the recorder finishes. To drive every pdfLaTeX document to `Z`,
rebuild with UBSan **recoverable** (`-fsanitize-recover=undefined`) so the benign
upstream UB prints and continues, while ASan stays fatal; optionally compile
`writet1.c` with `-fsanitize=undefined` only (ASan off) so the font case below
does not abort at shutdown. A real recorder fault is still caught: ASan heap
errors still abort with a `record.c` frame, and a recorder UB still prints a
`record.c` frame.

**Prove detection is still alive in that build:** plant one fault of each kind in
a recorder function that always runs (e.g. `aldstart`) and confirm each is
reported with a `record.c` frame:
- heap: `char *q=malloc(8); volatile int k=40; q[k]=1;` → ASan heap-buffer-overflow, fatal.
- UB:   `volatile int v=2147483647; v=v+1;` → UBSan signed-overflow, printed (recoverable).
Use a **runtime** index for the heap case; a compile-time-known index is caught
by UBSan's object-size check (also recoverable) instead of ASan's shadow check.
Remove the planted code afterwards.

## 5. Inventory of upstream (non-recorder) alarms

These are stock pdfTeX / xpdf, present in every pdfTeX; none has a `record.c`/
`record.h` frame. A sanitizer report at a site **not** in this list, or one that
does name the recorder, is new and must be looked at.

| Site | Sanitizer | What |
| --- | --- | --- |
| `writet1.c:338`,`:345`,`:352`,`:359` | UBSan | signed-integer-overflow (Type-1 font hashing) |
| `writet1.c:1191` | UBSan | left-shift of a negative value (font) |
| `writet1.c:774`,`:840` (`t1_builtin_enc`) | ASan | heap-buffer-overflow — an ASan **format-width false positive**: `sscanf(..,"%255s",t1_buf_array)` where `t1_buf_array` is sized to `t1_line_limit`; the real write is capped at 255 and the buffer is sized to the whole `/Encoding` line, so there is no real overflow (verified: a 2000-char token writes 255 bytes into a 2016-byte buffer). ASan flags the `%255s` max width against a buffer that is <256 for short lines. |
| `XRef.cc:1258` (xpdf) | UBSan | load of an invalid enum value for `CryptAlgorithm` (parsing an included PDF's xref/encrypt dict) |
| `utils.c:1326` | UBSan | null pointer passed as a nonnull argument (PDF image inclusion) |

Reached only via Type-1 font subsetting at shutdown or `\includegraphics` of a
PDF, after the recorder's `aldend` has written its record.
