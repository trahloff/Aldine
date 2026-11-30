#!/bin/sh
# Typesets the hidden-text fixtures to the PDFs the typeset-PDF check tests
# read (apps/server/test/pdf-check.test.mjs). Run from the repository root
# after changing a fixture; it typesets inside the compiler image, as Aldine
# does, with a fixed SOURCE_DATE_EPOCH so a rebuild of an unchanged fixture
# gives the same bytes.
#   sh apps/server/test/fixtures/hidden-text/pdf/build.sh [image]
set -eu
image=${1:-ghcr.io/trahloff/aldine-compiler:1.26.0}
here=apps/server/test/fixtures/hidden-text
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e SOURCE_DATE_EPOCH=1767225600 -v "$PWD/$here:/f" -w /f --entrypoint sh "$image" -c '
set -eu
build() { # <dir> <name> <out dir>; the engine from the name: *lua* LuaLaTeX, *_xe_* XeLaTeX
  case "$2" in *lua*) engine=-lualatex;; *_xe_*) engine=-xelatex;; *) engine=-pdf;; esac
  latexmk -norc $engine -f -interaction=nonstopmode -outdir=/tmp/out/$1 -cd "$1/$2.tex" >/dev/null 2>&1 || true
  if [ -f "/tmp/out/$1/$2.pdf" ]; then cp "/tmp/out/$1/$2.pdf" "pdf/$3/$2.pdf"; else echo "no PDF: $1/$2"; fi
}
mkdir -p pdf/redteam pdf/kill pdf/fp
for f in redteam/*.tex; do n=$(basename "$f" .tex); build redteam "$n" redteam; done
for f in kill/*.tex; do n=$(basename "$f" .tex); build kill "$n" kill; done
for f in pdf/fp-src/*.tex; do n=$(basename "$f" .tex); build pdf/fp-src "$n" fp; done
# a figure included as a PDF is typeset first, then the documents beside it
mkdir -p pdf/extra
build pdf/extra-src x02_figure extra
cp pdf/extra/x02_figure.pdf pdf/extra-src/x02_figure.pdf
for f in pdf/extra-src/x0[1-9]_*.tex; do n=$(basename "$f" .tex); [ "$n" = x02_figure ] || build pdf/extra-src "$n" extra; done
rm -f pdf/extra/x02_figure.pdf
# the second red team (R1-R11): its figures and images are made by mkfig.py and mkpng.py, kept beside the sources
mkdir -p pdf/rt2
# r32_fi_tounicode has no PDF: pdfTeX crashes (exit 139) on more than about 64 code points in one
# \pdfglyphtounicode, and a crashed typeset is no complete one (compiler wellFormedPdf)
for f in pdf/rt2-src/r*.tex; do n=$(basename "$f" .tex); [ "$n" = r32_fi_tounicode ] || build pdf/rt2-src "$n" rt2; done
'
