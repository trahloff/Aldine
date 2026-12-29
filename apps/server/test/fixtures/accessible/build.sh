#!/bin/sh
# Makes main.pdf and main.record of every folder here (or of those named) with
# the recording pdfTeX of the compiler image:
#   docker run --rm --network none -v "$PWD":/papers --entrypoint sh IMAGE /papers/build.sh
# Then run lighten.mjs with the same names: it leaves out the letters' drawings.
# The .outline files are what the writer makes of them; look at a change before
# you keep it (compiler-accessible-writer.test.mjs, UPDATE=1).
set -eu
cd "$(dirname "$0")"
export SOURCE_DATE_EPOCH=1700000000 FORCE_SOURCE_DATE=1
engine="$(dirname "$(readlink -f "$(command -v pdftex)")")/aldine-pdftex"
[ $# -gt 0 ] || set -- */
for d; do
  d=${d%/}
  tmp=$(mktemp -d)
  cp "$d"/* "$tmp"
  # a paper TeX goes through in spite of its errors
  case $d in errors-*) may=true ;; *) may=false ;; esac
  (cd "$tmp" && for _ in 1 2; do pdflatex -interaction=batchmode main || $may; done) >/dev/null
  (cd "$tmp" && ALDINE_TAGS=main.record "$engine" -fmt=pdflatex -progname=pdflatex -jobname=main -interaction=batchmode '\pdfgentounicode=1 \input{glyphtounicode}\input{main.tex}' || $may) >/dev/null
  cp "$tmp/main.pdf" "$tmp/main.record" "$d/"
  rm -r "$tmp"
done
